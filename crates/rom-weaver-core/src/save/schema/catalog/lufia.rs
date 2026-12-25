//! Lufia & The Fortress of Doom (SNES).
//!
//! Sources, facts only:
//! layout, https://wiki.superfamicom.org/lufia-and-the-fortress-of-doom; checksum, KingMike's
//! trace of the game's routine in
//! https://github.com/mogue/SNES-SRM-Checksum-Fix/blob/202ac478c6bd04de176f4973da0a3df47e31bcff/Lufia_SRM_checksum_fix.py
//! The trace clears the carry before each add.
use super::marked_slots::MarkedSlots;
use super::*;

const SIZE: usize = 0x2000;
const SLOT_SIZE: usize = 0x800;
const CHECKSUM: usize = 6;
const CHECKED: std::ops::Range<usize> = 8..SLOT_SIZE;
const SEED: u16 = 0x6502;
const SIGNATURE: &[u8] = b"Estpolis Biography Neverland Co.";
const SIGNATURE_OFFSET: usize = 0x1810;
const GOLD: usize = 0x132;
const LEVELS: usize = 0x1b6;
const HP: usize = 0x1c6;
const MP: usize = 0x1ce;
const LEVEL_MAXIMUM: u8 = 99;
// The save keeps the four characters in this order.
const CHARACTERS: [(&str, &str); 4] = [
    ("hero", "Hero"),
    ("lufia", "Lufia"),
    ("aguro", "Aguro"),
    ("jerin", "Jerin"),
];
const SLOTS: MarkedSlots = MarkedSlots {
    count: 3,
    is_valid,
    checksum,
    checksum_offset: |slot| slot * SLOT_SIZE + CHECKSUM,
};

fn checksum(bytes: &[u8], slot: usize) -> u16 {
    let start = slot * SLOT_SIZE;
    bytes[start + CHECKED.start..start + CHECKED.end]
        .chunks_exact(2)
        .fold(SEED, |sum, word| {
            sum.wrapping_add(u16::from_le_bytes([word[0], word[1]]))
        })
}

/// A used slot starts with `File0` and its number. An erased slot starts with zero.
fn is_valid(bytes: &[u8], slot: usize) -> bool {
    let start = slot * SLOT_SIZE;
    let marker = [b'F', b'i', b'l', b'e', b'0', b'0' + slot as u8];
    bytes[SIGNATURE_OFFSET..].starts_with(SIGNATURE)
        && bytes[start..].starts_with(&marker)
        && bytes[start + CHECKSUM..start + CHECKED.start] == checksum(bytes, slot).to_le_bytes()
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let start = slot * SLOT_SIZE;
    let (id, name) = CHARACTERS[index];
    let field = |part: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{}.{id}.{part}", slot + 1),
            &format!("Slot {} {name} {label}", slot + 1),
            start + offset,
            storage,
        )
    };
    let fields = vec![
        field("level", "level", LEVELS + index, Storage::U8)
            .min(1)
            .max(LEVEL_MAXIMUM.into()),
        field("hp", "HP", HP + index * 2, Storage::U16Le).max(999),
        field("mp", "MP", MP + index * 2, Storage::U16Le).max(999),
    ];
    // A character outside the party has no level.
    let level = start + LEVELS + index;
    SLOTS.present_while(slot, fields, move |bytes| {
        (1..=LEVEL_MAXIMUM).contains(&bytes[level])
    })
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let runtime = SLOTS.runtime("the save has no Lufia file with a valid checksum");
    let mut fields = Vec::new();
    for slot in 0..SLOTS.count {
        let offset = slot * SLOT_SIZE + GOLD;
        fields.push(
            SLOTS
                .field(slot, "party.gold", "gold", (offset, Storage::U24Le))
                .max(9_999_999),
        );
        for index in 0..CHARACTERS.len() {
            fields.extend(character_fields(slot, index));
        }
    }
    let game = GameDefinition {
        description: "Edits the gold, and each party member's level, HP, and MP, in all three \
            files. A new level does not change the other values. Maximum HP and MP, stats, \
            items, equipment, spells, and story progress stay unchanged. Requires a game-made \
            template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "lufia-and-the-fortress-of-doom".into(),
            "Lufia & The Fortress of Doom".into(),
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
        bytes[start..start + 5].copy_from_slice(b"File0");
        bytes[start + 5] = b'0' + slot as u8;
        let sum = checksum(bytes, slot).to_le_bytes();
        bytes[start + CHECKSUM..start + CHECKED.start].copy_from_slice(&sum);
    }

    // Files 1 and 2 are used. Each party has the first two characters.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SIZE];
        bytes[SIGNATURE_OFFSET..SIGNATURE_OFFSET + SIGNATURE.len()].copy_from_slice(SIGNATURE);
        for slot in 0..2 {
            let start = slot * SLOT_SIZE;
            bytes[start + LEVELS..start + LEVELS + 2].fill(10);
            // Large words make the sum wrap.
            bytes[start + 0x700..start + 0x708].fill(0xff);
            seal(&mut bytes, slot);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn the_checksum_drops_each_carry() {
        let mut bytes = vec![0u8; SIZE];
        bytes[8..12].copy_from_slice(&[0xff, 0xff, 0x02, 0x00]);
        assert_eq!(checksum(&bytes, 0), 0x6503);
    }

    #[test]
    fn fields_write_their_offsets_and_the_file_checksum() {
        let cases = [
            ("slot_1.party.gold", 9_999_999, 0x132, 3),
            ("slot_2.party.gold", 1, 0x932, 3),
            ("slot_1.hero.level", 99, 0x1b6, 1),
            ("slot_1.lufia.level", 1, 0x1b7, 1),
            ("slot_1.hero.hp", 999, 0x1c6, 2),
            ("slot_1.lufia.mp", 999, 0x1d0, 2),
            ("slot_2.lufia.hp", 7, 0x9c8, 2),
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
            &[("slot_1.party.gold", SaveValue::U32(9_999_999))],
        )
        .unwrap();
        assert_eq!(edited[0x06..0x08], [0x1f, 0x06]);
    }

    #[test]
    fn absent_characters_and_damaged_files_have_no_fields() {
        let mut damaged = save();
        damaged[SLOT_SIZE + 0x400] ^= 1;
        let values = test_values(schemas, 0, &damaged);
        assert!(!values.contains_key("slot_1.aguro.level"));
        assert!(!values.contains_key("slot_2.party.gold"));
        assert!(!values.contains_key("slot_3.party.gold"));
        let edited = run(&damaged, &[("slot_1.party.gold", SaveValue::U32(7))]).unwrap();
        assert_eq!(edited[SLOT_SIZE..], damaged[SLOT_SIZE..]);
    }

    #[test]
    fn saves_without_a_signature_or_valid_file_are_refused() {
        let mut unsigned = save();
        unsigned[SIGNATURE_OFFSET] ^= 1;
        let mut bad = save();
        bad[0x400] ^= 1;
        bad[SLOT_SIZE + 0x400] ^= 1;
        let (handler, identity) = test_handler(schemas, 0);
        let blank = [vec![0; SIZE], vec![0xff; SIZE], vec![0xa5; SIZE]];
        for bytes in [unsigned, bad].into_iter().chain(blank) {
            assert!(handler.parse(&test_input(&bytes), &identity).is_err());
        }
    }
}
