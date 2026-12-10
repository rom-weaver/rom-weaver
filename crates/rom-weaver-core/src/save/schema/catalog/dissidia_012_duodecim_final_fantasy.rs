use super::checked_file::{Sum, runtime};
use super::*;

// Layout, fields, and the Japanese offset shifts follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/dissidia-012-duodecim-final-fantasy/saveEditor
// The PSP `SAVEDATA` file is read after it was decrypted; the file holds no checksum of its own, so a
// re-encrypting tool must sign it again. Names, characters, items, and unlocks are not exposed.
const GAME_NAME: &str = "Dissidia 012 Duodecim Final Fantasy";
const SIZE: usize = 257_224;
const JAPAN_SIZE: usize = 268_816;
const MARKER: &[u8] = b"FRNDCARD";
const MARKER_OFFSET: usize = 0x1eed0;
const JAPAN_MARKER_OFFSET: usize = 0x22294;
/// Offsets from which the Japanese save moves by the given distance, cumulative.
const JAPAN_SHIFTS: [(usize, isize); 7] = [
    (0x50, 0x76c),
    (0xe7d8, 0x1668),
    (0x1cef0, 0x15f0),
    (0x1efb4, -0x48),
    (0x1f0a8, -0x48),
    (0x38164, -0x6c0),
    (0x3d9bc, -4),
];
const PLAYTIME_SECONDS_LIMIT: i64 = 999 * 3600 + 59 * 60 + 59;

/// `(id, label, offset, storage, max)` of the fields, at their offsets in the non-Japanese save.
const FIELDS: [(&str, &str, usize, Storage, i64); 6] = [
    (
        "playtime_seconds",
        "Playtime in seconds",
        0x1eef0,
        Storage::U32Le,
        PLAYTIME_SECONDS_LIMIT,
    ),
    ("gil", "Gil", 0xfdc0, Storage::U32Le, 99_999_999),
    ("pp", "PP", 0x1cef8, Storage::U32Le, 99_999_999),
    ("kp", "KP", 0x3e6dc, Storage::U32Le, 99_999_999),
    (
        "item_drop_rate_up",
        "Item Drop Rate Up quantity",
        0x1d074,
        Storage::U16Le,
        99,
    ),
    (
        "battlegen_rate_up",
        "Battlegen Rate Up quantity",
        0x1d076,
        Storage::U16Le,
        99,
    ),
];

fn japan_offset(offset: usize) -> usize {
    JAPAN_SHIFTS
        .iter()
        .filter(|(from, _)| offset >= *from)
        .fold(offset, |shifted, (_, shift)| {
            shifted.wrapping_add_signed(*shift)
        })
}

fn game(japan: bool) -> GameDefinition {
    let (size, marker_offset) = if japan {
        (JAPAN_SIZE, JAPAN_MARKER_OFFSET)
    } else {
        (SIZE, MARKER_OFFSET)
    };
    let fields = FIELDS
        .iter()
        .map(|(id, label, offset, storage, max)| {
            let offset = if japan {
                japan_offset(*offset)
            } else {
                *offset
            };
            catalog_field(id, label, offset, *storage).min(0).max(*max)
        })
        .collect();
    let (id, name, variant) = if japan {
        (
            "dissidia-012-duodecim-final-fantasy-japan",
            format!("{GAME_NAME} (Japan)"),
            "Japan",
        )
    } else {
        (
            "dissidia-012-duodecim-final-fantasy",
            GAME_NAME.to_string(),
            "Europe, USA, Asia",
        )
    };
    GameDefinition {
        fields,
        description: "Edits the playtime, Gil, PP, KP, and rate-up quantities of a decrypted Dissidia 012 save. Names, characters, items, and unlocks are unsupported.".into(),
        runtime: runtime(
            "dissidia_012",
            GAME_NAME,
            move |bytes| bytes[marker_offset..].starts_with(MARKER),
            Vec::<Sum>::new(),
        ),
        variant: Some(SaveGameVariant {
            game: GAME_NAME.into(),
            label: variant.into(),
        }),
        ..GameDefinition::new(id.into(), name, "psp".into(), size)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game(false), game(true)], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_contract;
    use super::*;

    fn save(japan: bool) -> Vec<u8> {
        let (size, marker) = if japan {
            (JAPAN_SIZE, JAPAN_MARKER_OFFSET)
        } else {
            (SIZE, MARKER_OFFSET)
        };
        let mut bytes = vec![0u8; size];
        bytes[marker..marker + MARKER.len()].copy_from_slice(MARKER);
        bytes[size - 1] = 0x42;
        bytes
    }

    fn only(index: usize) -> Vec<SchemaSaveHandler> {
        vec![schemas().remove(index)]
    }

    #[test]
    fn contract_holds_for_the_western_save() {
        assert_contract(
            || only(0),
            &save(false),
            &[],
            &[
                ("gil", SaveValue::U32(99_999_999), 0xfdc0..0xfdc4),
                ("battlegen_rate_up", SaveValue::U32(99), 0x1d076..0x1d078),
            ],
        );
    }

    #[test]
    fn contract_holds_for_the_japanese_save() {
        let gil = japan_offset(0xfdc0);
        let kp = japan_offset(0x3e6dc);
        assert_eq!((gil, kp), (0xfdc0 + 0x76c + 0x1668, 0x3e6dc + 0x2c70));
        assert_contract(
            || only(1),
            &save(true),
            &[],
            &[
                ("gil", SaveValue::U32(1), gil..gil + 4),
                ("kp", SaveValue::U32(2), kp..kp + 4),
            ],
        );
    }
}
