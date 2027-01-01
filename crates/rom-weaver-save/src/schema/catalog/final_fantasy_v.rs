//! Final Fantasy V (Super Famicom), including its fan translations.
//!
//! Sources (GPL-3.0, facts only), at
//! https://github.com/everything8215/ff5/tree/997c87d1d8fdff2c142d91050fe400b6cb293905
//! `src/menu/menu-main.asm` (save routine and checksum) and `notes/ff5-sfc-ram-map.txt` (layout).
use super::marked_slots::{MarkedSlots, current_within_maximum};
use super::*;

const SLOT_SIZE: usize = 0x700;
const CHECKED: usize = 0x600;
// One checksum word and one marker word per slot follow the slots.
const CHECKSUMS: usize = 0x1ff0;
const MARKERS: usize = 0x1ff8;
const CHARACTER_SIZE: usize = 0x50;
const GIL: usize = 0x447;
// The save keeps the four records in this order.
const CHARACTERS: [(&str, &str); 4] = [
    ("bartz", "Bartz"),
    ("lenna", "Lenna"),
    ("galuf", "Galuf or Krile"),
    ("faris", "Faris"),
];
const SLOTS: MarkedSlots = MarkedSlots {
    count: 4,
    is_valid,
    checksum,
    checksum_offset: |slot| CHECKSUMS + slot * 2,
};

/// The game adds the slot's words, carrying into the next addition.
fn checksum(bytes: &[u8], slot: usize) -> u16 {
    let start = slot * SLOT_SIZE;
    carried_word_sum(
        bytes[start..start + CHECKED]
            .chunks_exact(2)
            .map(|word| u16::from_le_bytes([word[0], word[1]])),
    )
}

fn is_valid(bytes: &[u8], slot: usize) -> bool {
    let marker = MARKERS + slot * 2;
    let stored = CHECKSUMS + slot * 2;
    let start = slot * SLOT_SIZE;
    // Final Fantasy VI writes the same markers in the same place. A blank slot sums to 0, so
    // without this its blank areas pass as empty slots of this game.
    let is_used = bytes[start..start + CHECKED].iter().any(|byte| *byte != 0);
    is_used
        && bytes[marker..marker + 2] == [0x1b, 0xe4]
        && bytes[stored..stored + 2] == checksum(bytes, slot).to_le_bytes()
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let base = slot * SLOT_SIZE + index * CHARACTER_SIZE;
    let (id, name) = CHARACTERS[index];
    let field = |part: &str, label: &str, offset: usize, storage: Storage| {
        SLOTS.field(
            slot,
            &format!("{id}.{part}"),
            &format!("{name} {label}"),
            (base + offset, storage),
        )
    };
    vec![
        field("level", "level", 0x02, Storage::U8).min(1).max(99),
        field("experience", "experience", 0x03, Storage::U24Le).max(9_999_999),
        field("hp", "HP", 0x06, Storage::U16Le).max(9999),
        field("max_hp", "maximum HP", 0x08, Storage::U16Le)
            .min(1)
            .max(9999),
        field("mp", "MP", 0x0a, Storage::U16Le).max(999),
        field("max_mp", "maximum MP", 0x0c, Storage::U16Le).max(999),
    ]
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = SLOTS.runtime("the save has no Final Fantasy V slot with a valid checksum");
    let mut limits = Vec::new();
    let mut fields = Vec::new();
    for slot in 0..SLOTS.count {
        let start = slot * SLOT_SIZE;
        fields.push(
            SLOTS
                .field(slot, "party.gil", "gil", (start + GIL, Storage::U24Le))
                .max(9_999_999),
        );
        for index in 0..CHARACTERS.len() {
            let base = start + index * CHARACTER_SIZE;
            limits.push(current_within_maximum(base + 0x06, base + 0x08));
            limits.push(current_within_maximum(base + 0x0a, base + 0x0c));
            fields.extend(character_fields(slot, index));
        }
    }
    limits.append(&mut runtime.after_edit);
    runtime.after_edit = limits;
    let game = GameDefinition {
        description: "Edits the gil, and each character's level, experience, HP, and MP, in all \
            four slots. A new level leaves other values unchanged. The game recalculates maximum \
            HP and MP on level up. Stats come from the job, so they are not edited. \
            Items, jobs, abilities, names, and story progress stay unchanged. Requires a \
            game-made template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "final-fantasy-v".into(),
            "Final Fantasy V (SNES)".into(),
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
        bytes[MARKERS + slot * 2..MARKERS + slot * 2 + 2].copy_from_slice(&[0x1b, 0xe4]);
        let sum = checksum(bytes, slot).to_le_bytes();
        bytes[CHECKSUMS + slot * 2..CHECKSUMS + slot * 2 + 2].copy_from_slice(&sum);
    }

    // Slots 1 and 2 are used.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SIZE];
        for slot in 0..2 {
            let start = slot * SLOT_SIZE;
            for index in 0..CHARACTERS.len() {
                let base = start + index * CHARACTER_SIZE;
                bytes[base + 2] = 10;
                bytes[base + 0x06..base + 0x0e].copy_from_slice(&[50, 0, 100, 0, 5, 0, 20, 0]);
            }
            // Large words make the sum carry.
            bytes[start + 0x500..start + 0x508].fill(0xff);
            seal(&mut bytes, slot);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn the_checksum_carries_into_the_next_word() {
        let mut bytes = vec![0u8; SIZE];
        bytes[..6].copy_from_slice(&[0xff, 0xff, 0x02, 0x00, 0x00, 0x00]);
        assert_eq!(checksum(&bytes, 0), 2);
    }

    #[test]
    fn fields_write_their_offsets_and_the_slot_checksum() {
        let cases = [
            ("slot_1.party.gil", 9_999_999, 0x447, 3),
            ("slot_2.party.gil", 1, 0xb47, 3),
            ("slot_1.bartz.level", 99, 0x02, 1),
            ("slot_1.bartz.experience", 9_999_999, 0x03, 3),
            ("slot_1.lenna.hp", 100, 0x56, 2),
            ("slot_1.galuf.max_hp", 9999, 0xa8, 2),
            ("slot_1.faris.mp", 20, 0xfa, 2),
            ("slot_2.faris.max_mp", 999, 0x7fc, 2),
        ];
        let original = save();
        for (field, value, offset, width) in cases {
            let stored = u32::to_le_bytes(value);
            let edited = run(&original, &[(field, SaveValue::U32(value))]).unwrap();
            let mut expected = original.clone();
            expected[offset..offset + width].copy_from_slice(&stored[..width]);
            seal(&mut expected, offset / SLOT_SIZE);
            assert_eq!(edited, expected, "{field}");
        }
        let edited = run(
            &original,
            &[("slot_1.party.gil", SaveValue::U32(9_999_999))],
        )
        .unwrap();
        assert_eq!(edited[0x1ff0..0x1ff2], [0x7b, 0x1a]);
    }

    #[test]
    fn current_values_cannot_exceed_maximums() {
        for field in ["slot_1.bartz.hp", "slot_2.faris.mp"] {
            let result = run(&save(), &[(field, SaveValue::U32(101))]);
            assert_eq!(test_error_code(result), "save_resource_capacity");
        }
    }

    #[test]
    fn a_damaged_slot_is_hidden_and_stays_unchanged() {
        let mut damaged = save();
        damaged[SLOT_SIZE + 0x10] ^= 1;
        assert!(!test_values(schemas, 0, &damaged).contains_key("slot_2.party.gil"));
        let edited = run(&damaged, &[("slot_1.party.gil", SaveValue::U32(7))]).unwrap();
        assert_eq!(edited[SLOT_SIZE..CHECKSUMS], damaged[SLOT_SIZE..CHECKSUMS]);
        assert_eq!(edited[CHECKSUMS + 2..], damaged[CHECKSUMS + 2..]);
    }

    #[test]
    fn a_blank_slot_with_a_valid_marker_is_no_slot_of_this_game() {
        let registry = crate::SaveGameRegistry::default();
        let recognizes = |bytes: &[u8]| {
            let found = registry.detect(&test_input(bytes)).candidates;
            found
                .iter()
                .any(|game| game.identity.id == "final-fantasy-v")
        };
        // Final Fantasy VI marks all four words, and its first slot is longer than this game's.
        let mut other_game = vec![0u8; SIZE];
        other_game[..0xa00].fill(0x25);
        for slot in 0..SLOTS.count {
            other_game[MARKERS + slot * 2..MARKERS + slot * 2 + 2].copy_from_slice(&[0x1b, 0xe4]);
        }
        assert!(!recognizes(&other_game));

        let mut own = save();
        seal(&mut own, 2);
        assert!(recognizes(&own));
        let values = test_values(schemas, 0, &own);
        assert!(values.contains_key("slot_2.party.gil"));
        assert!(!values.contains_key("slot_3.party.gil"));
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
