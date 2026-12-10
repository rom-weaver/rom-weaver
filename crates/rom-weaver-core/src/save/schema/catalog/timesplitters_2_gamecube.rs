//! TimeSplitters 2 (GameCube `.gci`, Europe, USA, and Korea).
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/timesplitters-2/saveEditor>

use super::gamecube_card::{self, Region};
use super::*;

const CHECKED_START: usize = 0x40;
/// A CRC-32 (ISO-HDLC) over `CHECKED_START..CHECKSUM` is stored big endian here.
const CHECKSUM: usize = 0x27bc;
/// The profile starts here and its integers are big endian.
/// The PlayStation 2 release is separate.
const PROFILE: usize = 0x668;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "timesplitters-2-gamecube",
    title: "TimeSplitters 2 (GameCube)",
    description: "Edits the profile's game, kill, loss, and destruction counters in a GameCube .gci save and repairs its CRC-32 checksum. Europe, USA, and Korea.",
    prefixes: &[b"GTSP4F\xff", b"GTSE4F\xff"],
    size: gamecube_card::file_size(2),
    extra: None,
};

/// Profile counters without cross-field rules.
const COUNTERS: &[(&str, &str, usize)] = &[
    ("total_games", "Total games", 0x18f4),
    ("total_kills", "Total kills", 0x1904),
    ("total_losses", "Total losses", 0x1908),
    (
        "most_kills_without_dying",
        "Most kills without dying",
        0x190c,
    ),
    ("longest_killing_spree", "Longest killing spree", 0x1910),
    ("total_bullets_fired", "Total bullets fired", 0x1914),
    ("heads_knocked_off_1", "Heads knocked off (1)", 0x192c),
    ("heads_knocked_off_2", "Heads knocked off (2)", 0x1930),
    ("limbs_detached", "Limbs detached", 0x1934),
    ("glass_smashed", "Glass smashed", 0x1938),
    ("melons_burst", "Melons burst", 0x193c),
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = COUNTERS
        .iter()
        .map(|&(id, label, offset)| {
            catalog_field(id, label, PROFILE + offset, Storage::U32Be).max(i64::from(i32::MAX))
        })
        .collect();
    let mut game = gamecube_card::definition(&SPEC, fields);
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "timesplitters_2_checksum",
            message: "the TimeSplitters 2 checksum is invalid",
            stored: &[(CHECKSUM, Storage::U32Be)],
        },
        |_| true,
        |bytes| vec![crc32(&bytes[CHECKED_START..CHECKSUM])],
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{FieldCase, Subject, fixture, put, real_save};
    use super::*;

    const ID: &str = "timesplitters-2-gamecube";

    /// Bitwise CRC-32/ISO-HDLC.
    fn reference_crc32(bytes: &[u8]) -> u32 {
        let mut crc = !0u32;
        for byte in bytes {
            crc ^= u32::from(*byte);
            for _ in 0..8 {
                crc = (crc >> 1) ^ (0xedb8_8320 & 0u32.wrapping_sub(crc & 1));
            }
        }
        !crc
    }

    fn fix(bytes: &mut [u8]) {
        let checksum = reference_crc32(&bytes[0x40..0x27bc]);
        put(bytes, 0x27bc, 4, checksum);
    }

    fn cases() -> Vec<FieldCase> {
        COUNTERS
            .iter()
            .enumerate()
            .map(|(index, &(field, _, offset))| FieldCase {
                field,
                offset: PROFILE + offset,
                width: 4,
                value: 1000 + index as u32,
            })
            .collect()
    }

    #[test]
    fn reference_crc32_matches_its_published_check_value() {
        assert_eq!(reference_crc32(b"123456789"), 0xcbf4_3926);
    }

    #[test]
    fn edits_round_trip_and_inputs_are_validated() {
        for prefix in [b"GTSP4F\xff", b"GTSE4F\xff"] {
            let mut input = fixture(prefix, SPEC.size);
            fix(&mut input);
            Subject {
                schemas,
                id: ID,
                input: &input,
                damage: &[0x1000],
            }
            .check_fields(&cases(), fix);
        }
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for name in ["europe.gci", "korea.gci", "usa.gci"] {
            let input = real_save("timesplitters-2", name);
            let mut expected = input.clone();
            fix(&mut expected);
            assert_eq!(expected, input, "{name} checksum");
            Subject {
                schemas,
                id: ID,
                input: &input,
                damage: &[0x1000],
            }
            .check_fields(&cases(), fix);
        }
    }

    #[test]
    fn the_crc_has_the_catalogue_check_value_and_guards_exactly_its_range() {
        assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
        let mut save = gamecube_card::testing::blank(b"GTSE4F\xff", SPEC.size);
        save[0x40] = 1;
        save[0x27bb] = 2;
        // This is the CRC-32 of 0x277c bytes, computed with Python zlib.crc32.
        // Byte 0x40 is the first of them and 0x27bb the last.
        gamecube_card::testing::put(&mut save, 0x27bc, 4, 0x11f8_d0ec);
        gamecube_card::testing::Subject::of(schemas, ID, &save)
            .assert_guarded_range(0x40..0x27bc, &[0x3f]);
    }
}
