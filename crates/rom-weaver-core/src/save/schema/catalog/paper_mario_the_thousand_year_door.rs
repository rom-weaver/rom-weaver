//! Paper Mario: The Thousand-Year Door (GameCube `.gci`, Europe, USA, and Japan).
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/paper-mario-the-thousand-year-door/saveEditor>

use super::gamecube_card::{self, SlotChecksum, SlotField, SlotGame, SlotTable};
use super::*;

const SLOTS: usize = 4;
/// Slots sit 0x4000 bytes apart.
const STRIDE: usize = 0x4000;
/// Each slot carries two 32-bit checksums over 0x2660 bytes: the byte sum, then its complement.
const CHECKSUM: usize = 0x16038;
/// An empty slot stores this as its first checksum.
const EMPTY_CHECKSUM: u32 = 1;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "paper-mario-the-thousand-year-door",
    title: "Paper Mario: The Thousand-Year Door",
    description: "Edits each used slot's coins, level, Star Points, Star Pieces, Shine Sprites, Piantas, and shop points in a GameCube .gci save and repairs the slot's two checksums. Europe, USA, and Japan.",
    prefixes: &[b"G8MP01\xff", b"G8ME01\xff", b"G8MJ01\xff"],
    size: gamecube_card::file_size(17),
    extra: None,
};

/// Fields without cross-field rules.
const SLOT_FIELDS: &[SlotField] = &[
    SlotField {
        id: "coins",
        label: "coins",
        offset: 0x13498,
        storage: Storage::U16Be,
        min: 0,
        max: 999,
    },
    SlotField {
        id: "level",
        label: "level",
        offset: 0x134aa,
        storage: Storage::U16Be,
        min: 1,
        max: 99,
    },
    SlotField {
        id: "star_points",
        label: "Star Points",
        offset: 0x134b6,
        storage: Storage::U16Be,
        min: 0,
        max: 99,
    },
    SlotField {
        id: "star_pieces",
        label: "Star Pieces",
        offset: 0x134ba,
        storage: Storage::U16Be,
        min: 0,
        max: 100,
    },
    SlotField {
        id: "shine_sprites",
        label: "Shine Sprites",
        offset: 0x134bc,
        storage: Storage::U16Be,
        min: 0,
        max: 42,
    },
    SlotField {
        id: "shop_points",
        label: "shop points",
        offset: 0x139d0,
        storage: Storage::U16Be,
        min: 0,
        max: 299,
    },
    SlotField {
        id: "piantas",
        label: "Piantas",
        offset: 0x1401c,
        storage: Storage::U32Be,
        min: 0,
        max: 99_999,
    },
];

fn slot_active(bytes: &[u8], shift: usize) -> bool {
    gamecube_card::be32(bytes, CHECKSUM + shift) != EMPTY_CHECKSUM
}

fn sum_and_complement(region: &[u8]) -> [u32; 2] {
    let sum = region
        .iter()
        .map(|byte| u32::from(*byte))
        .fold(0, u32::wrapping_add);
    [sum, !sum]
}

static GAME: SlotGame = SlotGame {
    spec: &SPEC,
    table: SlotTable::ungrouped(SLOT_FIELDS, SLOTS, STRIDE, slot_active),
    checksums: SlotChecksum {
        code: "thousand_year_door_checksum",
        message: "a Thousand-Year Door slot checksum is invalid",
        checked: 0x12040..0x146a0,
        checksum: CHECKSUM,
    },
    compute: sum_and_complement,
};

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let game = gamecube_card::slot_game(&GAME);
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{FieldCase, Subject, fix_slots, fixture, put, real_save};
    use super::*;

    const ID: &str = "paper-mario-the-thousand-year-door";

    fn reference(region: &[u8]) -> [u32; 2] {
        let sum = region
            .iter()
            .map(|byte| u32::from(*byte))
            .fold(0, u32::wrapping_add);
        [sum, 0xffff_ffff - sum]
    }

    fn fix(bytes: &mut [u8]) {
        fix_slots(bytes, &GAME, reference);
    }

    fn subject<'a>(input: &'a [u8], damage: &'a [usize]) -> Subject<'a> {
        Subject {
            schemas,
            id: ID,
            input,
            damage,
        }
    }

    fn cases(slot: usize) -> Vec<FieldCase> {
        let shift = slot * STRIDE;
        let number = slot + 1;
        let names = [
            ("coins", 0x13498, 2, 999),
            ("level", 0x134aa, 2, 99),
            ("star_points", 0x134b6, 2, 98),
            ("star_pieces", 0x134ba, 2, 100),
            ("shine_sprites", 0x134bc, 2, 42),
            ("shop_points", 0x139d0, 2, 299),
            ("piantas", 0x1401c, 4, 99_999),
        ];
        names
            .into_iter()
            .map(|(field, offset, width, value)| FieldCase {
                field: Box::leak(format!("slot_{number}.{field}").into_boxed_str()),
                offset: offset + shift,
                width,
                value,
            })
            .collect()
    }

    #[test]
    fn edits_round_trip_and_inputs_are_validated() {
        let mut input = fixture(b"G8ME01\xff", SPEC.size);
        for slot in 0..SLOTS {
            put(&mut input, 0x16038 + slot * STRIDE, 4, 7);
        }
        fix(&mut input);
        let all: Vec<FieldCase> = (0..SLOTS).flat_map(cases).collect();
        subject(&input, &[0x13000]).check_fields(&all, fix);
    }

    #[test]
    fn an_empty_slot_is_not_editable() {
        let mut input = fixture(b"G8ME01\xff", SPEC.size);
        put(&mut input, 0x16038 + STRIDE, 4, 1);
        put(&mut input, 0x1603c + STRIDE, 4, 0xffff_fffe);
        let edit = gamecube_card::testing::edit("slot_2.coins", 5);
        assert!(gamecube_card::testing::apply(schemas, ID, &input, &[edit]).is_err());
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for name in ["europe.gci", "japan.gci", "usa.gci"] {
            let input = real_save(ID, name);
            let mut expected = input.clone();
            fix(&mut expected);
            assert_eq!(expected, input, "{name} checksums");
            let used = (0..SLOTS)
                .find(|slot| gamecube_card::be32(&input, CHECKSUM + slot * STRIDE) != 1)
                .unwrap();
            subject(&input, &[0x13000 + used * STRIDE]).check_fields(&cases(used), fix);
        }
    }

    #[test]
    fn the_sum_and_its_complement_guard_exactly_the_slot_range() {
        let mut save = gamecube_card::testing::blank(b"G8ME01\xff", SPEC.size);
        for slot in 1..SLOTS {
            gamecube_card::testing::put(&mut save, 0x16038 + slot * STRIDE, 4, 1);
        }
        // The sum is 1 + 2 + 4 = 7, then !7.
        // Slots 2 to 4 are empty.
        for (offset, value) in [(0x12040, 1), (0x13000, 2), (0x1469f, 4)] {
            save[offset] = value;
        }
        gamecube_card::testing::put(&mut save, 0x16038, 4, 7);
        gamecube_card::testing::put(&mut save, 0x1603c, 4, 0xffff_fff8);
        gamecube_card::testing::Subject::of(schemas, ID, &save)
            .assert_guarded_range(0x12040..0x146a0, &[0x1203f]);
    }
}
