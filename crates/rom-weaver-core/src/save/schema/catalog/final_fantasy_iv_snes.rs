//! Final Fantasy IV (Super Famicom) and Final Fantasy II (SNES), which share one save layout.
//!
//! Sources (GPL-3.0, facts only), at
//! https://github.com/everything8215/ff4/tree/a360e2ea7ddc0dc5223bea1db74ebd1a9967280b
//! `menu/save.asm` (checksum), `menu/load.asm` (marker), `notes/ff4j-sfc-ram-map.txt` (layout), and
//! `battle/equip.asm` (modified stats).
use super::marked_slots::{MarkedSlots, current_within_maximum};
use super::*;
use rules::{ReadValue, Store};

const SLOT_SIZE: usize = 0x800;
const CHECKED: usize = 0x7fa;
const CHECKSUM: usize = 0x7fc;
const MARKER: usize = 0x7fe;
const CHARACTER_SIZE: usize = 0x40;
const PARTY_SIZE: usize = 5;
const GIL: usize = 0x6a0;
// The base stats come first. Each equipped value sits this many bytes after its base.
const FIRST_STAT: usize = 0x0f;
const EQUIPPED_STAT: usize = 5;
const STATS: [&str; 5] = ["strength", "agility", "stamina", "intellect", "spirit"];
const SLOTS: MarkedSlots = MarkedSlots {
    count: 4,
    is_valid,
    checksum,
    checksum_offset: |slot| slot * SLOT_SIZE + CHECKSUM,
};

/// The game adds the word at every byte offset, carrying into the next addition.
fn checksum(bytes: &[u8], slot: usize) -> u16 {
    let start = slot * SLOT_SIZE;
    let (sum, _) = (start..start + CHECKED).fold((0u16, false), |(sum, carry), offset| {
        let word = u16::from_le_bytes([bytes[offset], bytes[offset + 1]]);
        let (sum, first) = sum.overflowing_add(word);
        let (sum, second) = sum.overflowing_add(u16::from(carry));
        (sum, first || second)
    });
    sum
}

fn is_valid(bytes: &[u8], slot: usize) -> bool {
    let start = slot * SLOT_SIZE;
    bytes[start + MARKER..start + SLOT_SIZE] == [0xe4, 0x1b]
        && bytes[start + CHECKSUM..start + MARKER] == checksum(bytes, slot).to_le_bytes()
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let base = slot * SLOT_SIZE + index * CHARACTER_SIZE;
    let number = index + 1;
    let field = |id: &str, name: &str, offset: usize, storage: Storage| {
        SLOTS.field(
            slot,
            &format!("character_{number}.{id}"),
            &format!("character {number} {name}"),
            (base + offset, storage),
        )
    };
    let mut fields = vec![
        field("level", "level", 0x02, Storage::U8).min(1).max(99),
        field("hp", "HP", 0x07, Storage::U16Le).max(9999),
        field("max_hp", "maximum HP", 0x09, Storage::U16Le)
            .min(1)
            .max(9999),
        field("mp", "MP", 0x0b, Storage::U16Le).max(999),
        field("max_mp", "maximum MP", 0x0d, Storage::U16Le).max(999),
        field("experience", "experience", 0x37, Storage::U24Le).max(9_999_999),
    ];
    for (stat, name) in STATS.into_iter().enumerate() {
        fields.push(
            field(name, name, FIRST_STAT + stat, Storage::U8)
                .min(1)
                .max(99),
        );
    }
    // The low six bits of the first byte name the character. Zero is an empty position.
    SLOTS.present_while(slot, fields, move |bytes| bytes[base] & 0x3f != 0)
}

/// Moves the equipped value with its base stat, within the 1 to 99 the game allows.
fn equipped_stat(base: usize) -> Store {
    let equipped = base + EQUIPPED_STAT;
    Store {
        when: None,
        destination: scalar(equipped, Storage::U8),
        value: ReadValue::with_original(move |original, bytes| {
            let change = i64::from(bytes[base]) - i64::from(original[base]);
            if change == 0 {
                return Ok(bytes[equipped].into());
            }
            Ok((i64::from(original[equipped]) + change).clamp(1, 99))
        }),
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = SLOTS.runtime("the save has no Final Fantasy IV slot with a valid checksum");
    let mut stores = Vec::new();
    let mut fields = Vec::new();
    for slot in 0..SLOTS.count {
        let start = slot * SLOT_SIZE;
        fields.push(
            SLOTS
                .field(slot, "party.gil", "gil", (start + GIL, Storage::U24Le))
                .max(9_999_999),
        );
        for index in 0..PARTY_SIZE {
            let base = start + index * CHARACTER_SIZE;
            stores.push(current_within_maximum(base + 0x07, base + 0x09));
            stores.push(current_within_maximum(base + 0x0b, base + 0x0d));
            stores.extend((0..STATS.len()).map(|stat| equipped_stat(base + FIRST_STAT + stat)));
            fields.extend(character_fields(slot, index));
        }
    }
    stores.append(&mut runtime.after_edit);
    runtime.after_edit = stores;
    let game = GameDefinition {
        description: "Edits the gil, and each party member's level, HP, MP, experience, and base \
            stats, in all four slots. A new level does not change the other values. Items, \
            equipment, spells, status, and story progress stay unchanged. Requires a game-made \
            template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "final-fantasy-iv".into(),
            "Final Fantasy IV / Final Fantasy II (SNES)".into(),
            "snes".into(),
            0x2000,
        )
    };
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: usize = 0x2000;

    fn seal(bytes: &mut [u8], slot: usize) {
        let start = slot * SLOT_SIZE;
        bytes[start + MARKER..start + SLOT_SIZE].copy_from_slice(&[0xe4, 0x1b]);
        let sum = checksum(bytes, slot).to_le_bytes();
        bytes[start + CHECKSUM..start + MARKER].copy_from_slice(&sum);
    }

    // Slots 1 and 2 are used, each with characters in positions 1 and 2.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SIZE];
        for slot in 0..2 {
            let start = slot * SLOT_SIZE;
            for index in 0..2 {
                let base = start + index * CHARACTER_SIZE;
                bytes[base] = 0x41;
                bytes[base + 2] = 10;
                bytes[base + 0x07..base + 0x0f].copy_from_slice(&[50, 0, 100, 0, 5, 0, 20, 0]);
                bytes[base + 0x0f..base + 0x19]
                    .copy_from_slice(&[20, 15, 14, 13, 12, 25, 99, 14, 3, 12]);
            }
            // Unknown bytes under the checksum must survive.
            bytes[start + 0x700] = 0x5a;
            seal(&mut bytes, slot);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn the_checksum_adds_overlapping_words_with_their_carry() {
        let mut bytes = vec![0u8; SIZE];
        // Words 0xFFFF and 0x00FF carry once. The last word starts at 0x7F9.
        bytes[..2].fill(0xff);
        bytes[CHECKED] = 1;
        assert_eq!(checksum(&bytes, 0), 0x01ff);
    }

    #[test]
    fn fields_write_their_offsets_and_the_slot_checksum() {
        let cases = [
            ("slot_1.party.gil", 9_999_999, 0x6a0, 3),
            ("slot_2.party.gil", 1, 0xea0, 3),
            ("slot_1.character_1.level", 99, 0x02, 1),
            ("slot_1.character_1.hp", 100, 0x07, 2),
            ("slot_1.character_1.max_hp", 9999, 0x09, 2),
            ("slot_1.character_1.mp", 20, 0x0b, 2),
            ("slot_1.character_1.max_mp", 999, 0x0d, 2),
            ("slot_1.character_1.experience", 9_999_999, 0x37, 3),
            ("slot_2.character_2.level", 1, 0x842, 1),
        ];
        let original = save();
        for (field, value, offset, width) in cases {
            let stored = u32::to_le_bytes(value);
            let edited = run(&original, &[(field, SaveValue::U32(value))]).unwrap();
            assert_eq!(edited[offset..offset + width], stored[..width]);
            let slot = offset / SLOT_SIZE;
            let mut expected = original.clone();
            expected[offset..offset + width].copy_from_slice(&stored[..width]);
            seal(&mut expected, slot);
            assert_eq!(edited, expected, "{field}");
        }
        let edited = run(
            &original,
            &[("slot_1.party.gil", SaveValue::U32(9_999_999))],
        )
        .unwrap();
        assert_eq!(edited[0x7fc..0x7fe], [0xc6, 0x85]);
    }

    #[test]
    fn a_base_stat_moves_its_equipped_value() {
        let original = save();
        let cases = [
            ("strength", 30, 0x0f, 35),
            ("agility", 10, 0x10, 94),
            ("stamina", 99, 0x11, 99),
            ("intellect", 1, 0x12, 1),
            ("spirit", 12, 0x13, 12),
        ];
        for (stat, value, offset, equipped) in cases {
            let field = format!("slot_1.character_1.{stat}");
            let edited = run(&original, &[(&field, SaveValue::U32(value))]).unwrap();
            assert_eq!(u32::from(edited[offset]), value, "{stat}");
            assert_eq!(edited[offset + 5], equipped, "{stat}");
        }
    }

    #[test]
    fn current_values_cannot_exceed_maximums() {
        for field in ["slot_1.character_1.hp", "slot_2.character_2.mp"] {
            let result = run(&save(), &[(field, SaveValue::U32(101))]);
            assert_eq!(test_error_code(result), "save_resource_capacity");
        }
    }

    #[test]
    fn empty_positions_and_slots_have_no_fields() {
        let values = test_values(schemas, 0, &save());
        assert!(values.contains_key("slot_2.character_2.level"));
        assert!(!values.contains_key("slot_1.character_3.level"));
        assert!(!values.contains_key("slot_3.party.gil"));
    }

    #[test]
    fn a_damaged_slot_stays_unchanged() {
        let mut damaged = save();
        damaged[0x900] ^= 1;
        let edited = run(&damaged, &[("slot_1.party.gil", SaveValue::U32(7))]).unwrap();
        assert_eq!(edited[SLOT_SIZE..], damaged[SLOT_SIZE..]);
    }

    #[test]
    fn saves_without_a_valid_slot_are_refused() {
        let mut bad = save();
        bad[0x10] ^= 1;
        bad[SLOT_SIZE + 0x10] ^= 1;
        let (handler, identity) = test_handler(schemas, 0);
        for bytes in [bad, vec![0; SIZE], vec![0xff; SIZE], vec![0xa5; SIZE]] {
            assert!(handler.parse(&test_input(&bytes), &identity).is_err());
        }
    }
}
