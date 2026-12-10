//! Luigi's Mansion (GameCube `.gci`, Europe, USA, and Japan).
//!
//! The file holds two 0x2000-byte copies of three slots. Each copy starts with a save counter and
//! ends in a checksum of 16-bit word sums; the copy with the higher counter is current. A slot is
//! in use while bit 0 of its flag byte is set. Only fields without cross-field rules are exposed.
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/luigi-s-mansion/saveEditor>

use super::gamecube_card::{self, Groups, Region, SlotField, SlotTable};
use super::*;

const SLOTS: usize = 3;
const STRIDE: usize = 0x3b0;
const COPY: usize = 0x2040;
const SECOND_COPY: usize = COPY + gamecube_card::BLOCK_SIZE;
const CHECKSUM: usize = COPY + gamecube_card::BLOCK_SIZE - 4;
const SLOT_FLAGS: usize = 0x204d;
const GROUP: &str = "copy";

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "luigi-s-mansion",
    title: "Luigi's Mansion",
    description: "Edits each used slot's health, money, coins, bills, gold bars, and New Game+ count in the current copy of a GameCube .gci save and repairs that copy's checksum. Europe, USA, and Japan.",
    prefixes: &[b"GLMP01\xff", b"GLME01\xff", b"GLMJ01\xff"],
    size: gamecube_card::file_size(3),
    extra: None,
};

const SLOT_FIELDS: &[SlotField] = &[
    SlotField {
        id: "new_game_plus",
        label: "New Game+",
        offset: 0x23f3,
        storage: Storage::U8,
        min: 0,
        max: 255,
    },
    SlotField {
        id: "money",
        label: "money",
        offset: 0x23f4,
        storage: Storage::U32Be,
        min: 0,
        max: 999_999_999,
    },
    SlotField {
        id: "health",
        label: "health",
        offset: 0x2280,
        storage: Storage::U16Be,
        min: 1,
        max: 100,
    },
    SlotField {
        id: "coins",
        label: "coins",
        offset: 0x2338,
        storage: Storage::U32Be,
        min: 0,
        max: 9999,
    },
    SlotField {
        id: "bills",
        label: "bills",
        offset: 0x233c,
        storage: Storage::U32Be,
        min: 0,
        max: 9999,
    },
    SlotField {
        id: "gold_bars",
        label: "gold bars",
        offset: 0x2340,
        storage: Storage::U8,
        min: 0,
        max: 99,
    },
];

fn slot_active(bytes: &[u8], shift: usize) -> bool {
    bytes[SLOT_FLAGS + shift] & 1 != 0
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = gamecube_card::definition(
        &SPEC,
        gamecube_card::slot_fields(&SlotTable {
            fields: SLOT_FIELDS,
            slots: SLOTS,
            stride: STRIDE,
            groups: Groups::Shared(GROUP),
            active: slot_active,
        }),
    );
    game.runtime.layout = Some(layout::Layout {
        groups: vec![gamecube_card::word_sum_copies(
            GROUP,
            COPY,
            &[COPY, SECOND_COPY],
        )],
    });
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "luigis_mansion_checksum",
            message: "the Luigi's Mansion checksum is invalid",
            stored: &[(CHECKSUM, Storage::U32Be)],
        },
        |_| true,
        |bytes| vec![gamecube_card::word_sum_pair(&bytes[COPY..CHECKSUM])],
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{
        FieldCase, Subject, apply, edit, fixture, put, real_save, reference_word_sum_pair,
    };
    use super::*;

    const ID: &str = "luigi-s-mansion";

    fn fix(bytes: &mut [u8]) {
        for start in [COPY, SECOND_COPY] {
            let checksum = reference_word_sum_pair(&bytes[start..start + 0x1ffc]);
            put(bytes, start + 0x1ffc, 4, checksum);
        }
    }

    fn input(counters: (u32, u32)) -> Vec<u8> {
        let mut input = fixture(b"GLME01\xff", SPEC.size);
        put(&mut input, COPY, 4, counters.0);
        put(&mut input, SECOND_COPY, 4, counters.1);
        fix(&mut input);
        input
    }

    fn cases(copy_shift: usize) -> Vec<FieldCase> {
        let cases = [
            ("slot_1.money", 0x23f4, 4, 999_999_999),
            ("slot_1.health", 0x2280, 2, 55),
            ("slot_1.coins", 0x2338, 4, 9999),
            ("slot_1.bills", 0x233c, 4, 12),
            ("slot_1.gold_bars", 0x2340, 1, 99),
            ("slot_1.new_game_plus", 0x23f3, 1, 3),
            ("slot_3.money", 0x23f4 + 2 * STRIDE, 4, 5),
        ];
        cases
            .into_iter()
            .map(|(field, offset, width, value)| FieldCase {
                field,
                offset: offset + copy_shift,
                width,
                value,
            })
            .collect()
    }

    fn active_slots(input: &mut [u8]) {
        input[SLOT_FLAGS] |= 1;
        input[SLOT_FLAGS + 2 * STRIDE] |= 1;
        input[SLOT_FLAGS + gamecube_card::BLOCK_SIZE] |= 1;
        input[SLOT_FLAGS + 2 * STRIDE + gamecube_card::BLOCK_SIZE] |= 1;
    }

    fn subject(input: &[u8]) -> Subject<'_> {
        Subject {
            schemas,
            id: ID,
            input,
            damage: &[0x2100, 0x4100],
        }
    }

    #[test]
    fn edits_patch_only_the_current_copy() {
        for (counters, shift) in [((5, 4), 0), ((4, 5), 0x2000)] {
            let mut bytes = input(counters);
            active_slots(&mut bytes);
            fix(&mut bytes);
            subject(&bytes).check_fields(&cases(shift), fix);
        }
    }

    #[test]
    fn an_invalid_newer_copy_falls_back_to_the_valid_one() {
        let mut bytes = input((4, 5));
        active_slots(&mut bytes);
        fix(&mut bytes);
        bytes[0x4100] ^= 0xff;
        let output = apply(schemas, ID, &bytes, &[edit("slot_1.money", 77)]).unwrap();
        let mut expected = bytes.clone();
        put(&mut expected, 0x23f4, 4, 77);
        let checksum = reference_word_sum_pair(&expected[COPY..COPY + 0x1ffc]);
        put(&mut expected, COPY + 0x1ffc, 4, checksum);
        assert_eq!(output, expected);
    }

    #[test]
    fn an_unused_slot_is_not_editable() {
        let mut bytes = input((1, 0));
        bytes[SLOT_FLAGS + STRIDE] &= !1;
        fix(&mut bytes);
        assert!(apply(schemas, ID, &bytes, &[edit("slot_2.money", 5)]).is_err());
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for name in ["europe.gci", "europe-rev1.gci", "japan.gci", "usa.gci"] {
            let bytes = real_save(ID, name);
            let mut expected = bytes.clone();
            fix(&mut expected);
            assert_eq!(expected, bytes, "{name} checksums");
            let shift =
                if gamecube_card::be32(&bytes, SECOND_COPY) > gamecube_card::be32(&bytes, COPY) {
                    0x2000
                } else {
                    0
                };
            let used = (0..SLOTS)
                .find(|slot| bytes[SLOT_FLAGS + slot * STRIDE + shift] & 1 != 0)
                .unwrap();
            let case = |field: &'static str, offset, width, value| FieldCase {
                field,
                offset: offset + used * STRIDE + shift,
                width,
                value,
            };
            let numbered = |suffix: &str| -> &'static str {
                Box::leak(format!("slot_{}.{suffix}", used + 1).into_boxed_str())
            };
            let cases = [
                case(numbered("money"), 0x23f4, 4, 123_456),
                case(numbered("health"), 0x2280, 2, 42),
                case(numbered("gold_bars"), 0x2340, 1, 9),
            ];
            subject(&bytes).check_fields(&cases, fix);
        }
    }

    #[test]
    fn the_word_sum_pair_guards_exactly_the_first_copy() {
        let mut save = gamecube_card::testing::blank(b"GLME01\xff", SPEC.size);
        // An all-zero copy: word sum 0, complement sum 0xffe * 0xffff = 0xf002 modulo 0x10000.
        gamecube_card::testing::put(&mut save, CHECKSUM, 4, 0x0000_f002);
        gamecube_card::testing::Subject::of(schemas, ID, &save)
            .assert_guarded_range(COPY..CHECKSUM, &[COPY - 1]);
    }
}
