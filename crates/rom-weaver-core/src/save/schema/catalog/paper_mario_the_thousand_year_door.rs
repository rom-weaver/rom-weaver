//! Paper Mario: The Thousand-Year Door (GameCube `.gci`, Europe, USA, and Japan).
//!
//! Four slots 0x4000 bytes apart each carry two 32-bit checksums over 0x2660 bytes: the byte
//! sum, then its complement. An empty slot stores a first checksum of 1. Only fields without
//! cross-field rules are exposed.
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/paper-mario-the-thousand-year-door/saveEditor>

use super::gamecube_card::{self, Groups, Region, SlotField, SlotTable};
use super::*;

const SLOTS: usize = 4;
const STRIDE: usize = 0x4000;
const CHECKED: std::ops::Range<usize> = 0x12040..0x146a0;
const CHECKSUM: usize = 0x16038;
const EMPTY_CHECKSUM: u32 = 1;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "paper-mario-the-thousand-year-door",
    title: "Paper Mario: The Thousand-Year Door",
    description: "Edits each used slot's coins, level, Star Points, Star Pieces, Shine Sprites, Piantas, and shop points in a GameCube .gci save and repairs the slot's two checksums. Europe, USA, and Japan.",
    prefixes: &[b"G8MP01\xff", b"G8ME01\xff", b"G8MJ01\xff"],
    size: gamecube_card::file_size(17),
    extra: None,
};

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

fn checksums(bytes: &[u8], shift: usize) -> Vec<u32> {
    let sum = bytes[CHECKED.start + shift..CHECKED.end + shift]
        .iter()
        .map(|byte| u32::from(*byte))
        .fold(0u32, u32::wrapping_add);
    vec![sum, !sum]
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = gamecube_card::definition(
        &SPEC,
        gamecube_card::slot_fields(&SlotTable {
            fields: SLOT_FIELDS,
            slots: SLOTS,
            stride: STRIDE,
            groups: Groups::None,
            active: slot_active,
        }),
    );
    for slot in 0..SLOTS {
        let shift = slot * STRIDE;
        gamecube_card::integrity(
            &mut game,
            &Region {
                code: "thousand_year_door_checksum",
                message: "a Thousand-Year Door slot checksum is invalid",
                stored: &[
                    (CHECKSUM + shift, Storage::U32Be),
                    (CHECKSUM + shift + 4, Storage::U32Be),
                ],
            },
            move |bytes| slot_active(bytes, shift),
            move |bytes| checksums(bytes, shift),
        );
    }
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{FieldCase, Subject, fixture, put, real_save};
    use super::*;

    const ID: &str = "paper-mario-the-thousand-year-door";

    fn fix(bytes: &mut [u8]) {
        for slot in 0..SLOTS {
            let shift = slot * 0x4000;
            let stored = u32::from_be_bytes(
                bytes[0x16038 + shift..0x16038 + shift + 4]
                    .try_into()
                    .unwrap(),
            );
            if stored == 1 {
                continue;
            }
            let sum = bytes[0x12040 + shift..0x146a0 + shift]
                .iter()
                .map(|byte| u32::from(*byte))
                .fold(0u32, u32::wrapping_add);
            put(bytes, 0x16038 + shift, 4, sum);
            put(bytes, 0x1603c + shift, 4, 0xffff_ffff - sum);
        }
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
    #[ignore = "reads GTC_SAVES_DIR"]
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
}
