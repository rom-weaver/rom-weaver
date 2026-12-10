use super::checked_file::{Sum, runtime};
use super::*;

// Layout, fields, and checksum follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/dragon-ball-z-budokai-tenkaichi-2/saveEditor
// This is the Wii file (`DBZT2`, or `DBZSN` in Japan).
// The Europe and Japan builds hold extra characters.
// They move every offset from 0x1f32 on by 0xaa, and from 0x28e6 on by two more.
// Upstream tells the builds apart by two marker bytes, as this port does.
// Only the Zeni counter is exposed.
// The other fields use word-swapped bit addressing this port does not translate.
// The PlayStation 2 saves are a separate port.
// Nothing in the file names the game, so the caller MUST pick it.
const SAVE_SIZE: usize = 0x4000;
const CHECKSUM_START: usize = 8;
const ZENI_BASE: usize = 0x283c;
const EXTRA_CHARACTER_SHIFT: usize = 0xaa + 2;
const ZENI_MAX: i64 = 9_999_999;

/// Europe and Japan builds hold the extra characters.
fn has_extra_characters(bytes: &[u8]) -> bool {
    bytes[0x1f4d] == 0x54 && bytes[0x1f6f] == 0x55
}

/// Sum of the big-endian words after the checksum, kept as two big-endian words:
/// the low byte of the sum, then its next byte.
fn sum(bytes: &[u8]) -> u32 {
    bytes[CHECKSUM_START..]
        .chunks_exact(2)
        .fold(0u32, |sum, word| {
            sum.wrapping_add(u32::from(u16::from_be_bytes([word[0], word[1]])))
        })
}

fn low_byte(bytes: &[u8]) -> i64 {
    i64::from(sum(bytes) & 0xff)
}

fn next_byte(bytes: &[u8]) -> i64 {
    i64::from((sum(bytes) >> 8) & 0xff)
}

fn game(extra_characters: bool) -> GameDefinition {
    let (id, name, zeni) = if extra_characters {
        (
            "dragon-ball-z-budokai-tenkaichi-2-wii-europe-japan",
            "Dragon Ball Z: Budokai Tenkaichi 2 (Wii, Europe and Japan)",
            ZENI_BASE + EXTRA_CHARACTER_SHIFT,
        )
    } else {
        (
            "dragon-ball-z-budokai-tenkaichi-2-wii-usa",
            "Dragon Ball Z: Budokai Tenkaichi 2 (Wii, USA)",
            ZENI_BASE,
        )
    };
    GameDefinition {
        fields: vec![catalog_field("zeni", "Zeni", zeni, Storage::U32Be).min(0).max(ZENI_MAX)],
        description: "Edits the Zeni of a Wii Budokai Tenkaichi 2 save and repairs its checksum. Characters, items, and Dragon Adventure progress are unsupported.".into(),
        runtime: runtime(
            "budokai_tenkaichi_2_wii",
            "Budokai Tenkaichi 2 (Wii)",
            move |bytes| has_extra_characters(bytes) == extra_characters,
            vec![
                Sum::new(0, Storage::U32Be, low_byte),
                Sum::new(4, Storage::U32Be, next_byte),
            ],
        ),
        ..GameDefinition::new(id.into(), name.into(), "wii".into(), SAVE_SIZE)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game(false), game(true)], BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_contract;
    use super::*;

    fn save(extra_characters: bool) -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        if extra_characters {
            bytes[0x1f4d] = 0x54;
            bytes[0x1f6f] = 0x55;
        }
        bytes[0x2805] = 3;
        bytes[SAVE_SIZE - 1] = 7;
        let total = sum(&bytes);
        bytes[..4].copy_from_slice(&(total & 0xff).to_be_bytes());
        bytes[4..8].copy_from_slice(&((total >> 8) & 0xff).to_be_bytes());
        bytes
    }

    fn only(index: usize) -> Vec<SchemaSaveHandler> {
        vec![schemas().remove(index)]
    }

    #[test]
    fn contract_holds_for_the_usa_layout() {
        assert_contract(
            || only(0),
            &save(false),
            &[(0, 8)],
            &[("zeni", SaveValue::U32(9_999_999), 0x283c..0x2840)],
        );
    }

    #[test]
    fn contract_holds_for_the_extra_character_layout() {
        assert_contract(
            || only(1),
            &save(true),
            &[(0, 8)],
            &[("zeni", SaveValue::U32(9_999_999), 0x28e8..0x28ec)],
        );
    }

    #[test]
    fn each_layout_rejects_the_other_regions_save() {
        let (handler, identity) = test_handler(schemas, 0);
        let input = SaveDetectionInput {
            bytes: save(true),
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        assert!(handler.apply(&input, &identity, &[], false).is_err());
    }

    #[test]
    fn checksum_matches_a_hand_computed_value() {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[7] = 0xff; // before the range
        bytes[8..10].copy_from_slice(&[0x01, 0x02]);
        bytes[SAVE_SIZE - 2..].copy_from_slice(&[0x00, 0x03]); // last word
        // words 0x0102 + 0x0003 = 0x0105, stored as 0x05 then 0x01
        assert_eq!(sum(&bytes), 0x0105);
        assert_eq!((low_byte(&bytes), next_byte(&bytes)), (0x05, 0x01));
    }
}
