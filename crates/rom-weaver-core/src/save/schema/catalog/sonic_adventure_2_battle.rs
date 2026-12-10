//! Sonic Adventure 2: Battle, main save (GameCube `.gci`, Europe, USA, and Japan).
//!
//! The main save stores a 16-bit big-endian byte sum of 0x2884..0x6030 at 0x2882. The upstream
//! template starts its range at the checksum itself; the stored value matches the sum without
//! those two bytes on every real save, so the checksum bytes are excluded. The Chao Garden file
//! is a different save and is not covered. Only fields without cross-field rules are exposed.
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/sonic-adventure-2-battle/saveEditor>

use super::gamecube_card::{self, Region};
use super::*;

const CHECKSUM: usize = 0x2882;
const CHECKED: std::ops::Range<usize> = CHECKSUM + 2..0x6030;
/// Directory entry byte 0x11 is the tenth byte of the file name (which starts at 0x08): the first
/// letter of the main save's name.
const MAIN_FILE_NAME_INITIAL: usize = 0x11;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "sonic-adventure-2-battle",
    title: "Sonic Adventure 2: Battle",
    description: "Edits lives and total rings in a GameCube .gci main save and repairs its 16-bit checksum. Europe, USA, and Japan; the Chao Garden save is not supported.",
    prefixes: &[b"GSNP8P\xff", b"GSNE8P\xff", b"GSBJ8P\xff"],
    size: gamecube_card::file_size(3),
    extra: Some(|bytes| bytes[MAIN_FILE_NAME_INITIAL] == b'S'),
};

fn checksum(bytes: &[u8]) -> u32 {
    bytes[CHECKED]
        .iter()
        .map(|byte| u32::from(*byte))
        .fold(0u32, u32::wrapping_add)
        & 0xffff
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = vec![
        catalog_field("lives", "Lives", 0x289d, Storage::U8).max(99),
        catalog_field("total_rings", "Total rings", 0x28b0, Storage::U32Be).max(9_999_999),
    ];
    let mut game = gamecube_card::definition(&SPEC, fields);
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "sonic_adventure_2_checksum",
            message: "the Sonic Adventure 2: Battle checksum is invalid",
            stored: &[(CHECKSUM, Storage::U16Be)],
        },
        |_| true,
        |bytes| vec![checksum(bytes)],
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{
        FieldCase, Subject, apply, edit, fixture, put, real_save, recognized,
    };
    use super::*;

    const ID: &str = "sonic-adventure-2-battle";

    fn fix(bytes: &mut [u8]) {
        let sum: u32 = bytes[0x2884..0x6030]
            .iter()
            .map(|byte| u32::from(*byte))
            .sum();
        put(bytes, CHECKSUM, 2, sum & 0xffff);
    }

    fn cases() -> Vec<FieldCase> {
        vec![
            FieldCase {
                field: "lives",
                offset: 0x289d,
                width: 1,
                value: 99,
            },
            FieldCase {
                field: "total_rings",
                offset: 0x28b0,
                width: 4,
                value: 9_999_999,
            },
        ]
    }

    fn main_save() -> Vec<u8> {
        let mut input = fixture(b"GSNE8P\xff", SPEC.size);
        input[MAIN_FILE_NAME_INITIAL] = b'S';
        fix(&mut input);
        input
    }

    #[test]
    fn edits_round_trip_and_inputs_are_validated() {
        let input = main_save();
        Subject {
            schemas,
            id: ID,
            input: &input,
            damage: &[0x3000],
        }
        .check_fields(&cases(), fix);
    }

    #[test]
    fn a_chao_garden_file_is_not_a_main_save() {
        let mut input = main_save();
        input[MAIN_FILE_NAME_INITIAL] = b'A';
        assert!(!recognized(schemas, ID, &input));
        assert!(apply(schemas, ID, &input, &[edit("lives", 3)]).is_err());
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for name in ["main-europe.gci", "main-japan.gci", "main-usa.gci"] {
            let input = real_save(ID, name);
            let mut expected = input.clone();
            fix(&mut expected);
            assert_eq!(expected, input, "{name} checksum");
            Subject {
                schemas,
                id: ID,
                input: &input,
                damage: &[0x3000],
            }
            .check_fields(&cases(), fix);
        }
        for name in ["chao-europe.gci", "chao-japan.gci", "chao-usa.gci"] {
            let input = real_save(ID, name);
            assert!(
                !recognized(schemas, ID, &input),
                "{name} is a Chao Garden save"
            );
        }
    }

    #[test]
    fn the_byte_sum_guards_exactly_its_range() {
        let mut save = gamecube_card::testing::blank(b"GSNE8P\xff", SPEC.size);
        save[MAIN_FILE_NAME_INITIAL] = b'S';
        // 1 + 2 + 4 = 7; the checksum's own bytes (0x00, 0x07) are not summed.
        for (offset, value) in [(0x2884, 1), (0x4000, 2), (0x602f, 4)] {
            save[offset] = value;
        }
        gamecube_card::testing::put(&mut save, 0x2882, 2, 7);
        gamecube_card::testing::Subject::of(schemas, ID, &save)
            .assert_guarded_range(0x2884..0x6030, &[0x6030]);
    }
}
