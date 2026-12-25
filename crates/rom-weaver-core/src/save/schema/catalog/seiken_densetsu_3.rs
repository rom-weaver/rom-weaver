//! Seiken Densetsu 3 (Trials of Mana, Super Famicom), including its fan translations.
//!
//! Sources, facts only:
//! layout (GPL-3.0),
//! https://github.com/rrooij/sd3save_editor/blob/aa100500a325bc1db4d82c27b0cd2c388545a889/sd3save_editor/save.py
//! and `docs/offsets.org`; checksum, `fix_sd3` in
//! https://github.com/mikearnos/snessum/blob/5c2d71fcfc989b407f79c01eccdbae6034436824/snessum.c
use super::marked_slots::{MarkedSlots, current_within_maximum};
use super::*;

const SIZE: usize = 0x2000;
const SLOT_SIZE: usize = 0x800;
const MARKER: &[u8] = b"exist   ";
// The checksum adds the bytes after the header that the load menu shows.
const CHECKED: std::ops::Range<usize> = 0x70..0x7fe;
const CHECKSUM: usize = 0x7fe;
const LUC: usize = 0x491;
// The load menu keeps a copy of each party member's name, level, HP, and MP.
const MENU: usize = 0x10;
const MENU_STRIDE: usize = 0x20;
const CHARACTER: usize = 0x172;
const CHARACTER_STRIDE: usize = 0xff;
const PARTY_SIZE: usize = 3;
const SLOTS: MarkedSlots = MarkedSlots {
    count: 3,
    is_valid,
    checksum,
    checksum_offset: |slot| slot * SLOT_SIZE + CHECKSUM,
};

fn checksum(bytes: &[u8], slot: usize) -> u16 {
    let start = slot * SLOT_SIZE;
    bytes[start + CHECKED.start..start + CHECKED.end]
        .iter()
        .fold(0, |sum, &byte| sum.wrapping_add(byte.into()))
}

fn is_valid(bytes: &[u8], slot: usize) -> bool {
    let start = slot * SLOT_SIZE;
    bytes[start..].starts_with(MARKER)
        && bytes[start + CHECKSUM..start + SLOT_SIZE] == checksum(bytes, slot).to_le_bytes()
}

/// One party member of a slot: the saved values and their load menu copy.
#[derive(Clone, Copy)]
struct Member {
    slot: usize,
    index: usize,
}

impl Member {
    fn data(self) -> usize {
        self.slot * SLOT_SIZE + CHARACTER + self.index * CHARACTER_STRIDE
    }

    fn menu(self) -> usize {
        self.slot * SLOT_SIZE + MENU + self.index * MENU_STRIDE
    }

    /// The offsets of the level, HP, MP, maximum HP, and maximum MP, each with its copy.
    fn copies(self) -> [(usize, usize, Storage); 5] {
        let (data, menu) = (self.data(), self.menu());
        [
            (data + 0x18, menu + 0x0c, Storage::U8),
            (data, menu + 0x0d, Storage::U16Le),
            (data + 0x02, menu + 0x11, Storage::U16Le),
            (data + 0x8b, menu + 0x0f, Storage::U16Le),
            (data + 0x8d, menu + 0x13, Storage::U16Le),
        ]
    }

    fn fields(self) -> Vec<FieldDefinition> {
        let number = self.index + 1;
        let id = |part: &str| format!("slot_{}.character_{number}.{part}", self.slot + 1);
        let label = |name: &str| format!("Slot {} character {number} {name}", self.slot + 1);
        let [level, hp, mp, max_hp, max_mp] = self.copies();
        let number_field =
            |part: &str, name: &str, (offset, _, storage): (usize, usize, Storage)| {
                catalog_field(&id(part), &label(name), offset, storage)
            };
        let fields = vec![
            stored_plus_one(&id("level"), &label("level"), level.0).max(99),
            number_field("hp", "HP", hp).max(999),
            number_field("max_hp", "maximum HP", max_hp).min(1).max(999),
            number_field("mp", "MP", mp).max(99),
            number_field("max_mp", "maximum MP", max_mp).max(99),
        ];
        // A character who has not joined has no name in the load menu.
        let name = self.menu();
        SLOTS.present_while(self.slot, fields, move |bytes| {
            bytes[name..name + 2] != [0, 0]
        })
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = SLOTS.runtime("the save has no Seiken Densetsu 3 slot with a valid checksum");
    let mut stores = Vec::new();
    let mut fields = Vec::new();
    for slot in 0..SLOTS.count {
        let start = slot * SLOT_SIZE;
        fields.push(
            SLOTS
                .field(slot, "party.luc", "luc", (start + LUC, Storage::U24Le))
                .max(9_999_999),
        );
        for index in 0..PARTY_SIZE {
            let member = Member { slot, index };
            let [_, hp, mp, max_hp, max_mp] = member.copies();
            stores.push(current_within_maximum(hp.0, max_hp.0));
            stores.push(current_within_maximum(mp.0, max_mp.0));
            stores.extend(member.copies().map(|(offset, copy, storage)| {
                copied_when_changed(scalar(offset, storage), scalar(copy, storage))
            }));
            fields.extend(member.fields());
        }
    }
    stores.append(&mut runtime.after_edit);
    runtime.after_edit = stores;
    let game = GameDefinition {
        description: "Edits the luc, and each party member's level, HP, and MP, in all three \
            slots. A new level does not change the other values. Names, classes, stats, \
            experience, items, and story progress stay unchanged. Requires a game-made template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "seiken-densetsu-3".into(),
            "Seiken Densetsu 3 / Trials of Mana (SNES)".into(),
            "snes".into(),
            SIZE,
        )
    };
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seal(bytes: &mut [u8], slot: usize) {
        let start = slot * SLOT_SIZE;
        bytes[start..start + MARKER.len()].copy_from_slice(MARKER);
        let sum = checksum(bytes, slot).to_le_bytes();
        bytes[start + CHECKSUM..start + SLOT_SIZE].copy_from_slice(&sum);
    }

    // Slots 1 and 2 are used. Each has two party members.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SIZE];
        for slot in 0..2 {
            for index in 0..2 {
                let member = Member { slot, index };
                let values = [13, 50, 5, 100, 20];
                for ((offset, copy, storage), value) in member.copies().into_iter().zip(values) {
                    let width = if matches!(storage, Storage::U8) { 1 } else { 2 };
                    bytes[offset..offset + width].copy_from_slice(&[value, 0][..width]);
                    bytes[copy..copy + width].copy_from_slice(&[value, 0][..width]);
                }
                bytes[member.menu()] = b'A';
            }
            bytes[slot * SLOT_SIZE + 0x700] = 0x5a;
            seal(&mut bytes, slot);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn the_checksum_adds_the_bytes_after_the_header() {
        let mut bytes = vec![0u8; SIZE];
        bytes[0x6f] = 9;
        bytes[0x70] = 1;
        bytes[0x7fd] = 2;
        bytes[0x7fe] = 5;
        assert_eq!(checksum(&bytes, 0), 3);
    }

    #[test]
    fn fields_write_both_copies_and_the_slot_checksum() {
        let cases = [
            ("slot_1.party.luc", 9_999_999, vec![0x491], 3, 9_999_999),
            ("slot_2.party.luc", 1, vec![0xc91], 3, 1),
            ("slot_1.character_1.level", 99, vec![0x18a, 0x1c], 1, 98),
            ("slot_1.character_1.hp", 100, vec![0x172, 0x1d], 2, 100),
            ("slot_1.character_1.max_hp", 999, vec![0x1fd, 0x1f], 2, 999),
            ("slot_1.character_1.mp", 20, vec![0x174, 0x21], 2, 20),
            ("slot_1.character_1.max_mp", 99, vec![0x1ff, 0x23], 2, 99),
            ("slot_2.character_2.level", 1, vec![0xa89, 0x83c], 1, 0),
        ];
        let original = save();
        for (field, value, offsets, width, stored) in cases {
            let edited = run(&original, &[(field, SaveValue::U32(value))]).unwrap();
            let mut expected = original.clone();
            let stored = u32::to_le_bytes(stored);
            for offset in &offsets {
                expected[*offset..offset + width].copy_from_slice(&stored[..width]);
            }
            seal(&mut expected, offsets[0] / SLOT_SIZE);
            assert_eq!(edited, expected, "{field}");
        }
        let edited = run(
            &original,
            &[("slot_1.party.luc", SaveValue::U32(9_999_999))],
        )
        .unwrap();
        assert_eq!(edited[0x7fe..0x800], [0x7f, 0x03]);
    }

    #[test]
    fn the_level_reads_one_above_the_stored_byte() {
        let values = test_values(schemas, 0, &save());
        assert_eq!(values["slot_1.character_1.level"], SaveValue::U32(14));
    }

    #[test]
    fn current_values_cannot_exceed_maximums() {
        for (field, value) in [
            ("slot_1.character_1.hp", 101),
            ("slot_2.character_2.mp", 21),
        ] {
            let result = run(&save(), &[(field, SaveValue::U32(value))]);
            assert_eq!(test_error_code(result), "save_resource_capacity");
        }
    }

    #[test]
    fn absent_members_and_damaged_slots_have_no_fields() {
        let mut damaged = save();
        damaged[SLOT_SIZE + 0x700] ^= 1;
        let values = test_values(schemas, 0, &damaged);
        assert!(!values.contains_key("slot_1.character_3.level"));
        assert!(!values.contains_key("slot_2.party.luc"));
        let edited = run(&damaged, &[("slot_1.party.luc", SaveValue::U32(7))]).unwrap();
        assert_eq!(edited[SLOT_SIZE..], damaged[SLOT_SIZE..]);
    }

    #[test]
    fn saves_without_a_valid_slot_are_refused() {
        let mut bad = save();
        bad[0x700] ^= 1;
        bad[SLOT_SIZE + 0x700] ^= 1;
        let (handler, identity) = test_handler(schemas, 0);
        for bytes in [bad, vec![0; SIZE], vec![0xff; SIZE], vec![0xa5; SIZE]] {
            assert!(handler.parse(&test_input(&bytes), &identity).is_err());
        }
    }
}
