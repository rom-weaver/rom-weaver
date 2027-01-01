//! The Legend of Zelda: The Wind Waker (GameCube `.gci`, Europe, USA/Canada/Korea, and Japan).
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/legend-of-zelda-the-the-wind-waker/saveEditor>

use super::gamecube_card::{self, SlotChecksum, SlotField, SlotGame, SlotTable};
use super::*;

const SLOTS: usize = 3;
/// Each slot is 0x770 bytes and ends in a 64-bit checksum.
/// The checksum is the byte sum, then the sum of the complemented bytes.
const STRIDE: usize = 0x770;
/// A slot is empty while its first name byte is zero.
const FIRST_NAME_BYTE: usize = 0x219f;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "legend-of-zelda-the-wind-waker",
    title: "The Legend of Zelda: The Wind Waker",
    description: "Edits each used slot's death count in a GameCube .gci save and repairs the slot's 64-bit checksum. Europe, USA/Canada/Korea, and Japan.",
    prefixes: &[b"GZLP01\xff", b"GZLE01\xff", b"GZLJ01\xff"],
    size: gamecube_card::file_size(12),
    extra: None,
};

/// Fields without cross-field rules.
const SLOT_FIELDS: &[SlotField] = &[SlotField {
    id: "death_count",
    label: "death count",
    offset: 0x219d,
    storage: Storage::U16Be,
    min: 0,
    max: 9999,
}];

fn slot_active(bytes: &[u8], shift: usize) -> bool {
    bytes[FIRST_NAME_BYTE + shift] != 0
}

static GAME: SlotGame = SlotGame {
    spec: &SPEC,
    table: SlotTable::ungrouped(SLOT_FIELDS, SLOTS, STRIDE, slot_active),
    checksums: SlotChecksum {
        code: "wind_waker_checksum",
        message: "a Wind Waker slot checksum is invalid",
        checked: 0x2048..0x27b0,
        checksum: 0x27b0,
    },
    compute: gamecube_card::byte_sum_pair,
};

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let game = gamecube_card::slot_game(&GAME);
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{
        FieldCase, Subject, fix_slots, fixture, real_save, reference_byte_sum_pair,
    };
    use super::*;

    const ID: &str = "legend-of-zelda-the-wind-waker";

    fn fix(bytes: &mut [u8]) {
        fix_slots(bytes, &GAME, reference_byte_sum_pair);
    }

    fn subject(input: &[u8]) -> Subject<'_> {
        Subject {
            schemas,
            id: ID,
            input,
            damage: &[0x2100],
        }
    }

    fn cases() -> Vec<FieldCase> {
        let case = |field, offset, value| FieldCase {
            field,
            offset,
            width: 2,
            value,
        };
        vec![
            case("slot_1.death_count", 0x219d, 9999),
            case("slot_2.death_count", 0x219d + STRIDE, 17),
            case("slot_3.death_count", 0x219d + 2 * STRIDE, 0),
        ]
    }

    #[test]
    fn edits_round_trip_and_inputs_are_validated() {
        let mut input = fixture(b"GZLE01\xff", SPEC.size);
        fix(&mut input);
        subject(&input).check_fields(&cases(), fix);
    }

    #[test]
    fn an_empty_slot_is_not_editable() {
        let mut input = fixture(b"GZLE01\xff", SPEC.size);
        input[FIRST_NAME_BYTE + STRIDE] = 0;
        fix(&mut input);
        let edit = gamecube_card::testing::edit("slot_2.death_count", 5);
        assert!(gamecube_card::testing::apply(schemas, ID, &input, &[edit]).is_err());
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        let game = "legend-of-zelda-the-the-wind-waker";
        for name in [
            "europe.gci",
            "japan.gci",
            "korea.gci",
            "usacanada.gci",
            "empty.gci",
            "deleted.gci",
        ] {
            let input = real_save(game, name);
            let mut expected = input.clone();
            fix(&mut expected);
            assert_eq!(expected, input, "{name} checksums");
        }
        for name in ["europe.gci", "japan.gci", "korea.gci", "usacanada.gci"] {
            let input = real_save(game, name);
            let used = (0..SLOTS)
                .find(|slot| input[FIRST_NAME_BYTE + slot * STRIDE] != 0)
                .unwrap();
            let cases: Vec<FieldCase> = cases().into_iter().skip(used).take(1).collect();
            let damage = [0x2100 + used * STRIDE];
            Subject {
                damage: &damage,
                ..subject(&input)
            }
            .check_fields(&cases, fix);
        }
    }

    #[test]
    fn the_sum_pair_guards_exactly_the_slot_range() {
        let mut save = gamecube_card::testing::blank(b"GZLE01\xff", SPEC.size);
        // The sum is 1 + 2 + 4 = 7.
        // The complement sum is -(length + 7) modulo 2^32.
        // Slots 2 and 3 are empty.
        for (offset, value) in [(0x2048, 1), (0x219f, 2), (0x27af, 4)] {
            save[offset] = value;
        }
        gamecube_card::testing::put(&mut save, 0x27b0, 4, 7);
        gamecube_card::testing::put(&mut save, 0x27b0 + 4, 4, 0xfffff891);
        gamecube_card::testing::Subject::of(schemas, ID, &save)
            .assert_guarded_range(0x2048..0x27b0, &[0x2047]);
    }
}
