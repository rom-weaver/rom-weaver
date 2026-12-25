//! Dragon Quest Monsters: Joker 2 Professional, Japan.
//!
//! The game writes two copies 0x7100 bytes apart. One word sum covers the data and a second one
//! covers the header, the first sum included.
//!
//! Facts only:
//! - `save_converter.py` in
//!   <https://github.com/saneezore07/DQMJ2Pro_Translation/tree/65b5bc99d9bdb12d8b399795abc108a01fa6cf55>:
//!   magic, copies, both sums, and the monster record.
//! - `format-sauvegarde.md` in
//!   <https://github.com/ovcr-Darktooth/dqmj2p-save-editor/tree/1f6f27d>: the same, plus gold and
//!   banked gold, checked against game-written saves.
//! - `saves.py` in
//!   <https://github.com/ExcaliburZero/dqmj2_save_files/tree/61c0a2a7003065dd869ec77526cb118d1f181f7e>:
//!   the related Joker 2 keeps gold and banked gold at the same offsets, with these limits.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x10000;
const COPIES: [usize; 2] = [0, 0x7100];
const COPY_LENGTH: usize = 0x7100;
const MAGIC: &[u8; 4] = b"SIZ\0";
const DATA: usize = 0x90;
const DATA_LENGTH: usize = 0x1c10 * 4;
const DATA_SUM: usize = 0x88;
const HEADER_SUM: usize = 0x8c;
const GOLD: usize = 0xac;
const BANK_GOLD: usize = 0xb0;
const MONSTERS: usize = 0x1e8;
const MONSTER_STRIDE: usize = 0x84;
const MONSTER_COUNT: usize = 100;
/// Zero once a synthesis uses the monster up.
const CREATION_ID: usize = 0x14;
const SPECIES: usize = 0x18;

const GOLD_MAXIMUM: i64 = 999_999;
const BANK_GOLD_MAXIMUM: i64 = 9_999_999;
const EXPERIENCE_MAXIMUM: i64 = 9_999_999;
const STATUS_MAXIMUM: i64 = 999;

fn word_sum(bytes: &[u8]) -> u32 {
    bytes.chunks_exact(4).fold(0, |sum, word| {
        sum.wrapping_add(u32::from_le_bytes([word[0], word[1], word[2], word[3]]))
    })
}

fn data_sum(bytes: &[u8], start: usize) -> u32 {
    word_sum(&bytes[start + DATA..start + DATA + DATA_LENGTH])
}

fn header_sum(bytes: &[u8], start: usize) -> u32 {
    word_sum(&bytes[start..start + HEADER_SUM])
}

fn is_valid(bytes: &[u8], start: usize) -> bool {
    bytes[start..].starts_with(MAGIC)
        && layout::read_u32(bytes, start + DATA_SUM) == data_sum(bytes, start)
        && layout::read_u32(bytes, start + HEADER_SUM) == header_sum(bytes, start)
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = game();
    game.fields = vec![
        catalog_field("money.gold", "Gold", GOLD, Storage::U32Le).max(GOLD_MAXIMUM),
        catalog_field("money.bank", "Banked gold", BANK_GOLD, Storage::U32Le)
            .max(BANK_GOLD_MAXIMUM),
    ];
    game.fields
        .extend((0..MONSTER_COUNT).flat_map(monster_fields));
    debug!(
        fields = game.fields.len(),
        "built Dragon Quest Monsters: Joker 2 Professional save schema"
    );
    build(vec![game], BTreeMap::new(), false)
}

fn game() -> GameDefinition {
    let group = backed_up_group("file".into(), &COPIES, COPY_LENGTH, is_valid);
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "no copy has a valid magic and checksums",
        |bytes| COPIES.into_iter().any(|start| is_valid(bytes, start)),
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: vec![group],
    });
    runtime.recovery = Some(backed_up_recovery("The save"));
    runtime.after_edit = vec![
        sum_store(DATA_SUM, data_sum),
        sum_store(HEADER_SUM, header_sum),
    ];
    GameDefinition {
        description: "Edits gold, banked gold, and each monster's experience, skill points, \
            attack, defense, agility, and wisdom. HP, MP, items, names, level, and story progress \
            stay unchanged. Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(
            "dragon-quest-monsters-joker-2-professional".into(),
            "Dragon Quest Monsters: Joker 2 Professional".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    }
}

/// The data sum MUST be stored before the header sum, which covers it.
fn sum_store(offset: usize, sum: fn(&[u8], usize) -> u32) -> rules::Store {
    rules::Store {
        when: None,
        destination: scalar(offset, Storage::U32Le),
        value: rules::ReadValue::new(move |bytes| Ok(i64::from(sum(bytes, 0)))),
    }
}

fn monster_fields(index: usize) -> Vec<FieldDefinition> {
    let number = index + 1;
    let start = MONSTERS + index * MONSTER_STRIDE;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("monster_{number}.{id}"),
            &format!("Monster {number} {label}"),
            start + offset,
            storage,
        )
    };
    let status = |id: &str, label: &str, offset: usize| {
        field(id, label, offset, Storage::U16Le).max(STATUS_MAXIMUM)
    };
    let mut fields = vec![
        field("level", "level", 0x30, Storage::U8).editable(false),
        field("experience", "experience", 0x34, Storage::U32Le).max(EXPERIENCE_MAXIMUM),
        status("skill_points", "skill points", 0x3c),
        status("attack", "attack", 0x28),
        status("defense", "defense", 0x2a),
        status("agility", "agility", 0x2c),
        status("wisdom", "wisdom", 0x2e),
    ];
    let occupied = rules::Condition::new(move |bytes: &[u8]| {
        Ok(layout::read_u32(bytes, start + CREATION_ID) != 0
            && bytes[start + SPECIES..start + SPECIES + 2] != [0, 0])
    });
    for field in &mut fields {
        field.behavior.present_when = Some(occupied.clone());
        field.behavior.editable_when = Some(occupied.clone());
    }
    fields
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(bytes: &mut [u8], offset: usize, value: &[u8]) {
        bytes[offset..offset + value.len()].copy_from_slice(value);
    }

    /// Stores both sums of the copy at `start`.
    fn seal(bytes: &mut [u8], start: usize) {
        let sum = |bytes: &[u8], from: usize, words: usize| {
            (0..words).fold(0u32, |sum, word| {
                let at = start + from + word * 4;
                sum.wrapping_add(u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()))
            })
        };
        let data = sum(bytes, 0x90, 0x1c10);
        put(bytes, start + 0x88, &data.to_le_bytes());
        let header = sum(bytes, 0, 0x23);
        put(bytes, start + 0x8c, &header.to_le_bytes());
    }

    /// Two equal copies. Monsters 1 and 100 are alive. Monster 2 is used up and 3 is empty.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0; 0x10000];
        bytes[0xe200..].fill(0x5a);
        for start in [0, 0x7100] {
            put(&mut bytes, start, b"SIZ\0");
            put(&mut bytes, start + 0x70d0, &[0xa5]);
            for (monster, id, species) in [(0, 1, 9), (1, 0, 9), (2, 3, 0), (99, 2, 9)] {
                let record = start + 0x1e8 + monster * 0x84;
                put(&mut bytes, record + 0x14, &[id]);
                put(&mut bytes, record + 0x18, &[species]);
                put(&mut bytes, record + 0x30, &[12]);
            }
            seal(&mut bytes, start);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn fields_write_both_copies_at_their_literal_offsets() {
        let before = save();
        let cases: [(&str, u32, usize, &[u8]); 9] = [
            ("money.gold", 999_999, 0xac, &[0x3f, 0x42, 0x0f]),
            ("money.bank", 9_999_999, 0xb0, &[0x7f, 0x96, 0x98]),
            ("monster_1.experience", 70_000, 0x21c, &[0x70, 0x11, 1]),
            ("monster_1.skill_points", 2, 0x224, &[2]),
            ("monster_1.attack", 999, 0x210, &[0xe7, 3]),
            ("monster_1.defense", 3, 0x212, &[3]),
            ("monster_1.agility", 4, 0x214, &[4]),
            ("monster_1.wisdom", 5, 0x216, &[5]),
            ("monster_100.wisdom", 6, 0x1e8 + 99 * 0x84 + 0x2e, &[6]),
        ];
        for (field, value, offset, stored) in cases {
            let after = run(&before, &[(field, SaveValue::U32(value))]).unwrap();
            let mut expected = before.clone();
            for start in [0, 0x7100] {
                put(&mut expected, start + offset, stored);
                seal(&mut expected, start);
            }
            assert_eq!(after, expected, "{field}");
        }
    }

    #[test]
    fn reads_the_second_copy_when_the_first_is_damaged() {
        let mut bytes = save();
        bytes[0x300] ^= 1;
        let after = run(&bytes, &[("money.gold", SaveValue::U32(1))]).unwrap();
        let mut expected = save();
        for start in [0, 0x7100] {
            put(&mut expected, start + 0xac, &[1]);
            seal(&mut expected, start);
        }
        assert_eq!(after, expected);
    }

    #[test]
    fn hides_used_up_monsters_and_current_values_change_nothing() {
        let values = test_values(schemas, 0, &save());
        assert!(!values.contains_key("monster_2.attack"));
        assert!(!values.contains_key("monster_3.attack"));
        let unchanged: Vec<_> = values
            .iter()
            .filter(|(id, _)| !id.ends_with(".level"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(unchanged.len(), 2 + 2 * 6);
        assert_eq!(run(&save(), &unchanged).unwrap(), save());
    }

    #[test]
    fn rejects_bad_values_saves_and_sizes() {
        let before = save();
        for (field, value) in [
            ("money.gold", 1_000_000),
            ("money.bank", 10_000_000),
            ("monster_1.attack", 1_000),
        ] {
            assert_eq!(
                test_error_code(run(&before, &[(field, SaveValue::U32(value))])),
                "save_value_range",
                "{field}"
            );
        }
        // The magic, a header byte, both sums, and a data byte of each copy.
        for offset in [0, 0x2c, 0x88, 0x8c, 0x300] {
            let mut bytes = before.clone();
            bytes[offset] ^= 1;
            bytes[0x7100 + offset] ^= 1;
            assert_eq!(
                test_error_code(run(&bytes, &[])),
                "save_checksum",
                "{offset:#x}"
            );
        }
        for fill in [0x00, 0xff, 0xa5] {
            assert!(run(&vec![fill; 0x10000], &[]).is_err(), "{fill:#x}");
        }
        for size in [0, 0xffff, 0x10001] {
            let mut bytes = before.clone();
            bytes.resize(size, 0);
            assert!(run(&bytes, &[]).is_err(), "size {size}");
        }
    }
}
