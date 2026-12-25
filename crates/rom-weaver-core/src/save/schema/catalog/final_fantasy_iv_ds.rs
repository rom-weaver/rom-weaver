//! Final Fantasy IV (Nintendo DS).
//!
//! Facts only, from `SaveFile.cpp`, `Structs.h`, and `Main.cpp`:
//! <https://github.com/KFenole/Final-Fantasy-4-DS-Save-Editor/tree/06bf0e0a02c0aef4619bb534409e2ea25e1fd51d>.
//! That editor does not compute the slot sum. Real saves prove it.
//! The level is one byte, because real saves hold other data in the next byte.

use super::matrix_software_ds::{Format, SAVE_SIZE, SLOTS};
use super::*;

const FORMAT: Format = Format {
    magic: b"cd1000\0BABil\0",
    slot_length: 0x3dc0,
    size_word: 0x3d90,
};
/// The characters in the order of their records.
const CHARACTERS: [&str; 14] = [
    "Cecil (Dark Knight)",
    "Cecil (Paladin)",
    "Kain",
    "Rosa",
    "Rydia (child)",
    "Rydia (adult)",
    "Tellah",
    "Porom",
    "Palom",
    "Edward",
    "Yang",
    "Cid",
    "Edge",
    "FuSoYa",
];
const CHARACTER_STRIDE: usize = 0x1c0;
const LEVEL: usize = 0xa4;
const EXPERIENCE: usize = 0xa8;
const HP: usize = 0xb0;
const MAXIMUM_HP: usize = 0xb4;
const MP: usize = 0xb8;
const MAXIMUM_MP: usize = 0xbc;
const STATS: usize = 0x25a;
const STAT_NAMES: [&str; 5] = ["Strength", "Stamina", "Speed", "Intellect", "Spirit"];
const GIL: usize = 0x21e8;

fn character_base(slot: usize, character: usize) -> usize {
    FORMAT.start(slot) + character * CHARACTER_STRIDE
}

fn character_fields(slot: usize, character: usize) -> Vec<FieldDefinition> {
    let base = character_base(slot, character);
    let name = CHARACTERS[character];
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{}.{}.{id}", slot + 1, id_part(name)),
            &format!("Slot {} {name} {label}", slot + 1),
            base + offset,
            storage,
        )
    };
    let mut fields = vec![
        field("level", "level", LEVEL, Storage::U8).min(1).max(99),
        field("experience", "experience", EXPERIENCE, Storage::U32Le)
            .min(0)
            .max(9_999_999),
        field("hp", "current HP", HP, Storage::U32Le)
            .min(0)
            .max(9999),
        field("maximum_hp", "maximum HP", MAXIMUM_HP, Storage::U32Le)
            .min(1)
            .max(9999),
        field("mp", "current MP", MP, Storage::U32Le)
            .min(0)
            .max(999),
        field("maximum_mp", "maximum MP", MAXIMUM_MP, Storage::U32Le)
            .min(0)
            .max(999),
    ];
    fields.extend(STAT_NAMES.iter().enumerate().map(|(index, stat)| {
        field(
            &id_part(stat),
            &stat.to_lowercase(),
            STATS + index,
            Storage::U8,
        )
        .min(1)
        .max(99)
    }));
    fields
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field(
            &format!("slot_{}.party.gil", slot + 1),
            &format!("Slot {} gil", slot + 1),
            FORMAT.start(slot) + GIL,
            Storage::U32Le,
        )
        .min(0)
        .max(9_999_999),
    ];
    for character in 0..CHARACTERS.len() {
        fields.extend(character_fields(slot, character));
    }
    FORMAT.only_in_valid_slot(FORMAT.start(slot), fields)
}

fn resource_limits(slot: usize, character: usize) -> [rules::Store; 2] {
    let base = character_base(slot, character);
    [(HP, MAXIMUM_HP), (MP, MAXIMUM_MP)].map(|(current, maximum)| {
        within_maximum(
            scalar(base + current, Storage::U32Le),
            scalar(base + maximum, Storage::U32Le),
            "save_resource_capacity",
            "a character's current HP or MP exceeds its maximum",
        )
    })
}

fn game() -> GameDefinition {
    let limits = (0..SLOTS)
        .flat_map(|slot| (0..CHARACTERS.len()).map(move |character| (slot, character)))
        .flat_map(|(slot, character)| resource_limits(slot, character))
        .collect();
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits gil, and each character's level, experience, HP, MP, and five stats, \
            in the three save slots of a raw 64 KiB save. Items, abilities, augments, and \
            equipment are unsupported. A character who has not joined also shows. Requires a \
            game-made template."
            .into(),
        runtime: FORMAT.runtime(limits),
        ..GameDefinition::new(
            "final-fantasy-iv-ds".into(),
            "Final Fantasy IV (Nintendo DS)".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::super::matrix_software_ds::test_support::seal;
    use super::*;

    const SLOT: usize = 0x3dc0;

    // Slot 1 is used. The other slots are empty.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        for character in 0..14 {
            let base = character * 0x1c0;
            bytes[base + 0xa4] = 7;
            bytes[base + 0xa5] = 0x81;
            for (offset, value) in [(0xb0, 50u32), (0xb4, 90), (0xb8, 5), (0xbc, 9)] {
                bytes[base + offset..base + offset + 4].copy_from_slice(&value.to_le_bytes());
            }
        }
        seal(&mut bytes, FORMAT, 0);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn fields_write_their_offsets_and_the_slot_sum() {
        let cases = [
            ("slot_1.party.gil", 9_999_999, 0x21e8, 4),
            ("slot_1.cecil_dark_knight.level", 99, 0xa4, 1),
            ("slot_1.cecil_dark_knight.experience", 9_999_999, 0xa8, 4),
            ("slot_1.cecil_dark_knight.hp", 90, 0xb0, 4),
            ("slot_1.cecil_dark_knight.maximum_hp", 9999, 0xb4, 4),
            ("slot_1.cecil_dark_knight.mp", 9, 0xb8, 4),
            ("slot_1.cecil_dark_knight.maximum_mp", 999, 0xbc, 4),
            ("slot_1.cecil_dark_knight.strength", 99, 0x25a, 1),
            ("slot_1.kain.stamina", 99, 0x25b + 2 * 0x1c0, 1),
            ("slot_1.fusoya.level", 99, 0xa4 + 13 * 0x1c0, 1),
            ("slot_1.fusoya.spirit", 99, 0x25e + 13 * 0x1c0, 1),
        ];
        let original = save();
        for (field, value, offset, width) in cases {
            let output = run(&original, &[(field, SaveValue::U32(value))]).expect(field);
            assert_eq!(
                output[offset..offset + width],
                value.to_le_bytes()[..width],
                "{field}"
            );
            let mut resealed = output.clone();
            seal(&mut resealed, FORMAT, 0);
            assert_eq!(output, resealed, "{field} sum");
            let outside: Vec<_> = changed_offsets(&original, &output)
                .into_iter()
                .filter(|changed| !(offset..offset + width).contains(changed))
                .filter(|changed| !(0x1c..0x20).contains(changed))
                .collect();
            assert!(outside.is_empty(), "{field} changed {outside:?}");
        }
    }

    #[test]
    fn unchanged_and_out_of_range_edits() {
        let original = save();
        assert_eq!(run(&original, &[]).unwrap(), original);
        for (field, value) in [
            ("slot_1.party.gil", 10_000_000),
            ("slot_1.kain.level", 100),
            ("slot_1.kain.hp", 91),
            ("slot_1.kain.mp", 10),
            ("slot_1.kain.maximum_mp", 4),
            ("slot_1.kain.spirit", 0),
            ("slot_2.party.gil", 1),
            ("slot_3.kain.level", 2),
        ] {
            let result = run(&original, &[(field, SaveValue::U32(value))]);
            assert!(result.is_err(), "{field} {value}");
        }
    }

    #[test]
    fn a_damaged_slot_stays_unchanged_while_another_is_edited() {
        let mut bytes = save();
        bytes[SLOT..2 * SLOT].copy_from_slice(&save()[..SLOT]);
        bytes[SLOT + 0x21e8] ^= 1;
        assert!(!test_values(schemas, 0, &bytes).contains_key("slot_2.party.gil"));
        let output = run(&bytes, &[("slot_1.party.gil", SaveValue::U32(5))]).unwrap();
        assert_eq!(output[SLOT..], bytes[SLOT..]);
    }

    #[test]
    fn saves_without_a_valid_slot_are_refused() {
        for byte in [0x00, 0xff, 0xa5] {
            assert!(run(&vec![byte; SAVE_SIZE], &[]).is_err());
        }
        let mut bytes = save();
        bytes[0x100] ^= 1;
        assert!(run(&bytes, &[]).is_err());
        let mut long = save();
        long.push(0);
        assert!(run(&long, &[]).is_err());
    }
}
