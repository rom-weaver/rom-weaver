//! Super Mario Sunshine (GameCube `.gci`, Europe, USA/Canada/Korea, and Japan).
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/super-mario-sunshine/saveEditor>

use super::gamecube_card::{self, Groups, Region, SlotField, SlotTable};
use super::*;

const SLOTS: usize = 3;
const STRIDE: usize = 0x4000;
/// Each slot has two 0x2000-byte copies.
/// This is where the first copy of slot 0 starts.
/// A copy starts with a save counter.
/// It ends in a checksum of 16-bit word sums.
/// The copy with the higher counter is current.
const FIRST_COPY: usize = 0x2040;
const COPY_LENGTH: usize = gamecube_card::BLOCK_SIZE;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "super-mario-sunshine",
    title: "Super Mario Sunshine",
    description: "Edits each used slot's lives in the current copy of a GameCube .gci save and repairs that copy's checksum. Europe, USA/Canada/Korea, and Japan.",
    prefixes: &[b"GMSP01\xff", b"GMSE01\xff", b"GMSJ01\xff"],
    size: gamecube_card::file_size(7),
    extra: None,
};

/// Fields without cross-field rules.
const SLOT_FIELDS: &[SlotField] = &[SlotField {
    id: "lives",
    label: "lives",
    offset: FIRST_COPY + 0x264,
    storage: Storage::U32Be,
    min: 0,
    max: 99,
}];

/// A slot is in use while the word at offset 4 is nonzero.
fn slot_active(bytes: &[u8], shift: usize) -> bool {
    gamecube_card::be32(bytes, FIRST_COPY + shift + 4) != 0
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = gamecube_card::definition(
        &SPEC,
        gamecube_card::slot_fields(&SlotTable {
            fields: SLOT_FIELDS,
            slots: SLOTS,
            stride: STRIDE,
            groups: Groups::PerSlot("slot_"),
            active: slot_active,
        }),
    );
    let mut groups = Vec::new();
    for slot in 0..SLOTS {
        let shift = slot * STRIDE;
        let start = FIRST_COPY + shift;
        groups.push(gamecube_card::word_sum_copies(
            &format!("slot_{}", slot + 1),
            start,
            &[start, start + COPY_LENGTH],
        ));
        gamecube_card::require_valid_copy(
            &mut game,
            start,
            "a Super Mario Sunshine slot has no copy with a valid checksum",
        );
        let checksum = start + COPY_LENGTH - 4;
        gamecube_card::integrity(
            &mut game,
            &Region {
                code: "super_mario_sunshine_checksum",
                message: "a Super Mario Sunshine slot checksum is invalid",
                stored: &[(checksum, Storage::U32Be)],
            },
            move |bytes| slot_active(bytes, shift),
            move |bytes| vec![gamecube_card::word_sum_pair(&bytes[start..checksum])],
        );
    }
    game.runtime.layout = Some(layout::Layout { groups });
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{
        FieldCase, Subject, apply, edit, fixture, put, real_save, reference_word_sum_pair,
    };
    use super::*;

    const ID: &str = "super-mario-sunshine";

    fn copy_start(slot: usize, copy: usize) -> usize {
        FIRST_COPY + slot * STRIDE + copy * COPY_LENGTH
    }

    fn fix(bytes: &mut [u8]) {
        for slot in 0..SLOTS {
            for copy in 0..2 {
                let start = copy_start(slot, copy);
                let checksum = reference_word_sum_pair(&bytes[start..start + 0x1ffc]);
                put(bytes, start + 0x1ffc, 4, checksum);
            }
        }
    }

    /// Every slot in use.
    /// Slot 1 keeps its newer copy first and slot 2 keeps it second.
    fn input() -> Vec<u8> {
        let mut input = fixture(b"GMSE01\xff", SPEC.size);
        for (slot, counters) in [(0, (9, 3)), (1, (3, 9)), (2, (5, 5))] {
            put(&mut input, copy_start(slot, 0), 4, counters.0);
            put(&mut input, copy_start(slot, 1), 4, counters.1);
            put(&mut input, copy_start(slot, 0) + 4, 4, 4);
            put(&mut input, copy_start(slot, 1) + 4, 4, 4);
        }
        fix(&mut input);
        input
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
    fn edits_patch_only_the_current_copy_of_each_slot() {
        let bytes = input();
        let lives = |slot: usize, copy: usize, field, value| FieldCase {
            field,
            offset: copy_start(slot, copy) + 0x264,
            width: 4,
            value,
        };
        let cases = [
            lives(0, 0, "slot_1.lives", 99),
            lives(1, 1, "slot_2.lives", 0),
            lives(2, 0, "slot_3.lives", 12),
        ];
        // The slot 1 damage list covers both copies of slot 1 only.
        // Check the other slots through their own subject.
        subject(&bytes).check_fields(&cases[..1], fix);
        Subject {
            damage: &[copy_start(1, 0) + 0x100, copy_start(1, 1) + 0x100],
            ..subject(&bytes)
        }
        .check_fields(&cases[1..2], fix);
        Subject {
            damage: &[copy_start(2, 0) + 0x100, copy_start(2, 1) + 0x100],
            ..subject(&bytes)
        }
        .check_fields(&cases[2..], fix);
    }

    #[test]
    fn an_unused_slot_is_not_editable() {
        let mut bytes = input();
        put(&mut bytes, copy_start(1, 0) + 4, 4, 0);
        put(&mut bytes, copy_start(1, 1) + 4, 4, 0);
        fix(&mut bytes);
        assert!(apply(schemas, ID, &bytes, &[edit("slot_2.lives", 5)]).is_err());
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_edit_and_keep_their_checksum() {
        for name in [
            "europe.gci",
            "japan.gci",
            "japan-rev1.gci",
            "korea.gci",
            "usa.gci",
        ] {
            let bytes = real_save(ID, name);
            let mut expected = bytes.clone();
            fix(&mut expected);
            assert_eq!(expected, bytes, "{name} checksums");
            let (slot, copy) = (0..SLOTS)
                .flat_map(|slot| (0..2).map(move |copy| (slot, copy)))
                .find(|&(slot, copy)| gamecube_card::be32(&bytes, copy_start(slot, copy)) != 0)
                .unwrap();
            let cases = [FieldCase {
                field: ["slot_1.lives", "slot_2.lives", "slot_3.lives"][slot],
                offset: copy_start(slot, copy) + 0x264,
                width: 4,
                value: 42,
            }];
            let damage = [copy_start(slot, 0) + 0x100, copy_start(slot, 1) + 0x100];
            Subject {
                damage: &damage,
                ..subject(&bytes)
            }
            .check_fields(&cases, fix);
        }
    }

    #[test]
    fn the_word_sum_pair_guards_exactly_each_slots_first_copy() {
        let mut save = gamecube_card::testing::blank(b"GMSE01\xff", SPEC.size);
        for slot in 0..SLOTS {
            let checksum = copy_start(slot, 0) + 0x1ffc;
            // An all-zero copy has word sum 0 and complement sum 0xf002.
            gamecube_card::testing::put(&mut save, checksum, 4, 0x0000_f002);
        }
        // Slot 1 in use: word 0x0001 at +6 makes the sum 1.
        // The complement sum is then 0xf001.
        save[copy_start(0, 0) + 7] = 1;
        gamecube_card::testing::put(&mut save, copy_start(0, 0) + 0x1ffc, 4, 0x0001_f001);
        for slot in 0..SLOTS {
            let start = copy_start(slot, 0);
            gamecube_card::testing::Subject::of(schemas, ID, &save)
                .assert_guarded_range(start..start + 0x1ffc, &[start - 1]);
        }
    }
}
