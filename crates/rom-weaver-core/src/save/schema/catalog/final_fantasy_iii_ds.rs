//! Final Fantasy III (Nintendo DS).
//!
//! Facts only, from `FileStructure.h`, `SaveMgr.cpp`, `MiscEditor.cpp`, `CharMainEdiit.cpp`,
//! and the job table of `Digits.h`:
//! <https://github.com/ff3saveedit/Thundaga/tree/f1c105734a8d0708b3eb2778c7959d150ce482d5/src/Thundaga>.
//! The quick save after the three slots stays unchanged.

use super::matrix_software_ds::{Format, SAVE_SIZE, SLOTS};
use super::*;

const FORMAT: Format = Format {
    magic: b"cd1000\0EUReKa\0",
    slot_length: 0x3b10,
    size_word: 0x3b10,
};
const CHARACTERS: [&str; 4] = ["Luneth", "Arc", "Refia", "Ingus"];
const CHARACTER_START: usize = 0x70;
const CHARACTER_STRIDE: usize = 0x2ec;
const ENABLED: usize = 0x00;
const LEVEL: usize = 0x0f;
const EXPERIENCE: usize = 0x10;
const HP: usize = 0x18;
const MAXIMUM_HP: usize = 0x1c;
const JOBS_START: usize = 0x104;
const JOB_STRIDE: usize = 0x14;
const GIL: usize = 0x1928;
const JOBS: [&str; 23] = [
    "Freelancer",
    "Onion Knight",
    "Warrior",
    "Monk",
    "White Mage",
    "Black Mage",
    "Red Mage",
    "Ranger",
    "Knight",
    "Thief",
    "Scholar",
    "Geomancer",
    "Dragoon",
    "Viking",
    "Dark Knight",
    "Evoker",
    "Bard",
    "Black Belt",
    "Devout",
    "Magus",
    "Summoner",
    "Sage",
    "Ninja",
];

fn character_fields(slot: usize, character: usize, base: usize) -> Vec<FieldDefinition> {
    let name = CHARACTERS[character];
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{}.character{}.{id}", slot + 1, character + 1),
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
    ];
    fields.extend(JOBS.iter().enumerate().map(|(job, job_name)| {
        field(
            &format!("job_level_{}", id_part(job_name)),
            &format!("{job_name} job level"),
            JOBS_START + job * JOB_STRIDE,
            Storage::U8,
        )
        .min(1)
        .max(99)
    }));
    for field in &mut fields {
        field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
            Ok(bytes[base + ENABLED] != 0)
        }));
    }
    fields
}

fn character_base(slot: usize, character: usize) -> usize {
    FORMAT.start(slot) + CHARACTER_START + character * CHARACTER_STRIDE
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
        fields.extend(character_fields(
            slot,
            character,
            character_base(slot, character),
        ));
    }
    FORMAT.only_in_valid_slot(FORMAT.start(slot), fields)
}

fn hp_limit(slot: usize, character: usize) -> rules::Store {
    let base = character_base(slot, character);
    within_maximum(
        scalar(base + HP, Storage::U32Le),
        scalar(base + MAXIMUM_HP, Storage::U32Le),
        "save_resource_capacity",
        "a character's current HP exceeds its maximum",
    )
}

fn game() -> GameDefinition {
    let limits = (0..SLOTS)
        .flat_map(|slot| (0..CHARACTERS.len()).map(move |character| hp_limit(slot, character)))
        .collect();
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description:
            "Edits gil, and each character's level, experience, HP, and job levels, in the \
            three save slots of a raw 64 KiB save. Names, current jobs, equipment, magic, items, \
            and the quick save are unsupported. Requires a game-made template."
                .into(),
        runtime: FORMAT.runtime(limits),
        ..GameDefinition::new(
            "final-fantasy-iii-ds".into(),
            "Final Fantasy III (Nintendo DS)".into(),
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

    const SLOT: usize = 0x3b10;

    // Slots 1 and 2 are used. Slot 3 is empty.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        for slot in 0..2 {
            let base = slot * SLOT;
            for character in 0..4 {
                let character = base + 0x70 + character * 0x2ec;
                bytes[character] = 1;
                bytes[character + 0x0f] = 7;
                bytes[character + 0x18] = 50;
                bytes[character + 0x1c] = 90;
            }
            seal(&mut bytes, FORMAT, slot);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn fields_write_their_offsets_and_the_slot_sum() {
        let cases = [
            ("slot_1.party.gil", 9_999_999, 0x1928, 4),
            ("slot_2.party.gil", 1, SLOT + 0x1928, 4),
            ("slot_1.character1.level", 99, 0x7f, 1),
            ("slot_1.character1.experience", 9_999_999, 0x80, 4),
            ("slot_1.character1.hp", 90, 0x88, 4),
            ("slot_1.character1.maximum_hp", 9999, 0x8c, 4),
            ("slot_1.character1.job_level_freelancer", 99, 0x174, 1),
            ("slot_1.character1.job_level_ninja", 2, 0x32c, 1),
            (
                "slot_2.character4.job_level_ninja",
                99,
                SLOT + 0x32c + 3 * 0x2ec,
                1,
            ),
        ];
        let original = save();
        for (field, value, offset, width) in cases {
            let output = run(&original, &[(field, SaveValue::U32(value))]).expect(field);
            assert_eq!(
                output[offset..offset + width],
                value.to_le_bytes()[..width],
                "{field}"
            );
            let start = offset / SLOT * SLOT;
            let mut resealed = output.clone();
            seal(&mut resealed, FORMAT, offset / SLOT);
            assert_eq!(output, resealed, "{field} sum");
            let outside: Vec<_> = changed_offsets(&original, &output)
                .into_iter()
                .filter(|changed| !(offset..offset + width).contains(changed))
                .filter(|changed| !(start + 0x1c..start + 0x20).contains(changed))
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
            ("slot_1.character1.level", 0),
            ("slot_1.character1.level", 100),
            ("slot_1.character1.hp", 91),
            ("slot_1.character1.maximum_hp", 49),
            ("slot_1.character1.job_level_sage", 100),
            ("slot_3.party.gil", 1),
        ] {
            let result = run(&original, &[(field, SaveValue::U32(value))]);
            assert!(result.is_err(), "{field} {value}");
        }
    }

    #[test]
    fn current_and_maximum_hp_change_together() {
        let edits = [
            ("slot_1.character1.hp", SaveValue::U32(9999)),
            ("slot_1.character1.maximum_hp", SaveValue::U32(9999)),
        ];
        assert!(run(&save(), &edits).is_ok());
    }

    #[test]
    fn a_damaged_or_empty_slot_stays_unchanged() {
        let mut bytes = save();
        bytes[SLOT + 0x1928] ^= 1;
        let values = test_values(schemas, 0, &bytes);
        assert!(values.contains_key("slot_1.party.gil"));
        assert!(!values.contains_key("slot_2.party.gil"));
        assert!(!values.contains_key("slot_3.party.gil"));
        let output = run(&bytes, &[("slot_1.party.gil", SaveValue::U32(5))]).unwrap();
        assert_eq!(output[SLOT..], bytes[SLOT..]);
    }

    #[test]
    fn a_character_outside_the_party_has_no_fields() {
        let mut bytes = save();
        bytes[0x70 + 0x2ec] = 0;
        seal(&mut bytes, FORMAT, 0);
        let values = test_values(schemas, 0, &bytes);
        assert!(!values.contains_key("slot_1.character2.level"));
        assert!(values.contains_key("slot_1.character1.level"));
    }

    #[test]
    fn saves_without_a_valid_slot_are_refused() {
        for byte in [0x00, 0xff, 0xa5] {
            assert!(run(&vec![byte; SAVE_SIZE], &[]).is_err());
        }
        let mut bytes = save();
        bytes[0x100] ^= 1;
        bytes[SLOT + 0x100] ^= 1;
        assert!(run(&bytes, &[]).is_err());
        let mut short = save();
        short.pop();
        assert!(run(&short, &[]).is_err());
    }
}
