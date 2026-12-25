//! Dragon Quest Monsters: Joker.
//!
//! The adventure log starts at 0 and the quick save at 0xA700, with one layout. The game empties
//! the quick save's magic after resuming it. A word sum covers each, and each monster has a value
//! sum.
//!
//! Facts only:
//! - `dqmjsav.c` in <https://github.com/axx1611/dqmjse/tree/0ee8f84e9f43740e644bfa9315b6a76315a3d981>:
//!   both offsets, the sums, the monster record, and the limits. That editor also edits the quick
//!   save while it has the magic.
//! - `raw_save_data.rs` and `save_data_manager.rs` in
//!   <https://github.com/ExcaliburZero/dqmj1_save_editor/tree/013b80f>: the word sum, gold,
//!   banked gold, and the monster list.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x40000;
const QUICK_SAVE: usize = 0xa700;
const BLOCK_LENGTH: usize = 0xa644;
const MAGIC: &[u8; 4] = b"DQM\0";
const CHECKSUM: usize = 0x0c;
const BODY: usize = 0x70;
const GOLD: usize = 0x184;
const BANK_GOLD: usize = 0x188;
const MONSTERS: usize = 0x65c;
const MONSTER_STRIDE: usize = 0x194;
const MONSTER_COUNT: usize = 100;

const NAME_LENGTH: u8 = 11;
const NAME_END: u32 = 0xff;
const SPECIES: usize = 0x0c;
const LEVEL: usize = 0x72;
const CURRENT_HP: usize = 0x80;
const MAXIMUM_HP: usize = 0x82;
const CURRENT_MP: usize = 0x84;
const MAXIMUM_MP: usize = 0x86;
const EXPERIENCE: usize = 0x90;
const SKILL_POINTS: usize = 0xaa;
const MONSTER_CHECKSUM: usize = 0xf4;
/// The bytes and 16-bit values that the monster sum adds. The sex is one 32-bit value, of which
/// only the low byte is ever set.
const SUMMED_BYTES: [std::ops::Range<usize>; 6] = [
    0x10..0x11,
    0x14..0x31,
    0x32..0x70,
    0x72..0x74,
    0x9f..0xa9,
    0xac..0xf2,
];
const SUMMED_WORDS: [usize; 14] = [
    SPECIES,
    0x74,
    0x76,
    0x78,
    0x7a,
    0x7c,
    0x7e,
    MAXIMUM_HP,
    MAXIMUM_MP,
    0x88,
    0x8a,
    0x8c,
    0x8e,
    SKILL_POINTS,
];

const GOLD_MAXIMUM: i64 = 9_999_999;
const EXPERIENCE_MAXIMUM: i64 = 9_999_999;
const STATUS_MAXIMUM: i64 = 999;
/// Each shown attribute, and the base value it adds bonuses to.
const ATTRIBUTES: [(&str, &str, usize, usize); 6] = [
    ("maximum_hp", "maximum HP", MAXIMUM_HP, 0x74),
    ("maximum_mp", "maximum MP", MAXIMUM_MP, 0x76),
    ("attack", "attack", 0x88, 0x78),
    ("defense", "defense", 0x8a, 0x7a),
    ("agility", "agility", 0x8c, 0x7c),
    ("wisdom", "wisdom", 0x8e, 0x7e),
];

fn word(bytes: &[u8], offset: usize) -> u32 {
    u32::from(u16::from_le_bytes([bytes[offset], bytes[offset + 1]]))
}

fn checksum(bytes: &[u8], start: usize) -> u32 {
    bytes[start + BODY..start + BLOCK_LENGTH]
        .chunks_exact(4)
        .fold(0, |sum, word| {
            sum.wrapping_add(u32::from_le_bytes([word[0], word[1], word[2], word[3]]))
        })
}

fn is_valid(bytes: &[u8], start: usize) -> bool {
    bytes[start..].starts_with(MAGIC)
        && layout::read_u32(bytes, start + CHECKSUM) == checksum(bytes, start)
}

fn monster_checksum(bytes: &[u8], start: usize) -> u32 {
    let single: u32 = SUMMED_BYTES
        .into_iter()
        .flat_map(|range| &bytes[start + range.start..start + range.end])
        .map(|&byte| u32::from(byte))
        .sum();
    let double: u32 = SUMMED_WORDS
        .into_iter()
        .map(|offset| word(bytes, start + offset))
        .sum();
    single + double
}

fn monster_start(index: usize) -> usize {
    MONSTERS + index * MONSTER_STRIDE
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = game();
    game.fields = vec![
        money_field("gold", "Gold", GOLD),
        money_field("bank", "Banked gold", BANK_GOLD),
    ];
    for index in 0..MONSTER_COUNT {
        game.fields.extend(monster_fields(index));
        game.runtime.after_edit.extend(monster_stores(index));
    }
    game.runtime.after_edit.push(checksum_store());
    debug!(
        fields = game.fields.len(),
        "built Dragon Quest Monsters: Joker save schema"
    );
    build(
        vec![game],
        BTreeMap::from([("dqm_name".into(), name_codec())]),
        false,
    )
}

fn game() -> GameDefinition {
    let candidates = [QUICK_SAVE, 0]
        .into_iter()
        .map(|start| layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: 0,
                physical_offset: start,
                length: BLOCK_LENGTH,
            }],
            predicates: vec![rules::Condition::new(move |bytes| {
                Ok(is_valid(bytes, start))
            })],
            ..Default::default()
        })
        .collect();
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no valid magic and checksum",
        |bytes| is_valid(bytes, 0),
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(single_file_layout(BLOCK_LENGTH, candidates));
    GameDefinition {
        description: "Edits gold, banked gold, and each monster's experience, skill points, \
            maximum HP and MP, and attributes. A quick save is edited instead of the adventure \
            log while one exists. Items, names, level, skills, and story progress stay unchanged. \
            Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(
            "dragon-quest-monsters-joker".into(),
            "Dragon Quest Monsters: Joker".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    }
}

fn money_field(id: &str, label: &str, offset: usize) -> FieldDefinition {
    catalog_field(&format!("money.{id}"), label, offset, Storage::U32Le).max(GOLD_MAXIMUM)
}

fn name_codec() -> text::TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH.into(), NAME_END, false, "monster name"),
        &glyph_runs(&[(0, "0123456789"), (0x0a, "ABCDEFGHIJKLMNOPQRSTUVWXYZ")]),
    );
    codec.terminators = vec![NAME_END];
    codec
}

fn monster_fields(index: usize) -> Vec<FieldDefinition> {
    let number = index + 1;
    let start = monster_start(index);
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("monster_{number}.{id}"),
            &format!("Monster {number} {label}"),
            start + offset,
            storage,
        )
    };
    let mut fields = vec![
        name_text(
            field("name", "name", 0, Storage::Ascii),
            NAME_LENGTH,
            NAME_LENGTH,
            "dqm_name",
        )
        .editable(false),
        field("level", "level", LEVEL, Storage::U8).editable(false),
        field("experience", "experience", EXPERIENCE, Storage::U32Le).max(EXPERIENCE_MAXIMUM),
        field("skill_points", "skill points", SKILL_POINTS, Storage::U16Le).max(STATUS_MAXIMUM),
    ];
    fields.extend(ATTRIBUTES.map(|(id, label, shown, _)| {
        let minimum = i64::from(shown == MAXIMUM_HP);
        field(id, label, shown, Storage::U16Le)
            .min(minimum)
            .max(STATUS_MAXIMUM)
    }));
    let species = start + SPECIES;
    let occupied = rules::Condition::new(move |bytes| Ok(word(bytes, species) != 0));
    for field in &mut fields {
        field.behavior.present_when = Some(occupied.clone());
        field.behavior.editable_when = Some(occupied.clone());
    }
    fields
}

/// Carries an edited attribute to its base value, then repairs the monster sum.
fn monster_stores(index: usize) -> Vec<rules::Store> {
    let start = monster_start(index);
    let mut stores: Vec<_> = ATTRIBUTES
        .into_iter()
        .map(|(_, _, shown, base)| base_store(start + shown, start + base))
        .collect();
    stores.extend(
        [(CURRENT_HP, MAXIMUM_HP), (CURRENT_MP, MAXIMUM_MP)]
            .map(|(current, maximum)| lowered_with(start + current, start + maximum)),
    );
    stores.push(monster_checksum_store(start));
    stores
}

/// Moves the base value by as much as the shown value moved, so the bonus stays.
fn base_store(shown: usize, base: usize) -> rules::Store {
    let shown = scalar(shown, Storage::U16Le);
    let base = scalar(base, Storage::U16Le);
    rules::Store {
        when: None,
        destination: base.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let change = shown.read(bytes)? - shown.read(original)?;
            let value = base.read(original)? + change;
            if change != 0 && value < 0 {
                return Err(validation(
                    "save_below_monster_bonus",
                    "the value cannot be below the monster's skill and trait bonus",
                ));
            }
            Ok(if change == 0 {
                base.read(bytes)?
            } else {
                value
            })
        }),
    }
}

/// Lowers a current value to its edited maximum.
fn lowered_with(current: usize, maximum: usize) -> rules::Store {
    let current = scalar(current, Storage::U16Le);
    let maximum = scalar(maximum, Storage::U16Le);
    rules::Store {
        when: None,
        destination: current.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let value = current.read(bytes)?;
            if maximum.read(bytes)? == maximum.read(original)? {
                return Ok(value);
            }
            Ok(value.min(maximum.read(bytes)?))
        }),
    }
}

/// Recomputes the sum of a monster that had a valid one. MUST run after its other stores.
fn monster_checksum_store(start: usize) -> rules::Store {
    let stored = scalar(start + MONSTER_CHECKSUM, Storage::U32Le);
    rules::Store {
        when: None,
        destination: stored.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            if layout::read_u32(original, start + MONSTER_CHECKSUM)
                == monster_checksum(original, start)
            {
                Ok(i64::from(monster_checksum(bytes, start)))
            } else {
                stored.read(bytes)
            }
        }),
    }
}

/// MUST run after every other store.
fn checksum_store() -> rules::Store {
    rules::Store {
        when: None,
        destination: scalar(CHECKSUM, Storage::U32Le),
        value: rules::ReadValue::new(|bytes| Ok(i64::from(checksum(bytes, 0)))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(bytes: &mut [u8], offset: usize, value: &[u8]) {
        bytes[offset..offset + value.len()].copy_from_slice(value);
    }

    fn put_u32(bytes: &mut [u8], offset: usize, value: u32) {
        put(bytes, offset, &value.to_le_bytes());
    }

    /// Stores the sum of monster 1, then of monster 100, then of the block at `start`.
    fn seal(bytes: &mut [u8], start: usize, sums: [u32; 2]) {
        for (monster, sum) in [0x65c, 0x65c + 99 * 0x194].into_iter().zip(sums) {
            put_u32(bytes, start + monster + 0xf4, sum);
        }
        let mut sum = 0u32;
        for offset in (0x70..0xa644).step_by(4) {
            let word = bytes[start + offset..start + offset + 4]
                .try_into()
                .unwrap();
            sum = sum.wrapping_add(u32::from_le_bytes(word));
        }
        put_u32(bytes, start + 0x0c, sum);
    }

    /// Species 6, sex 1, level 7, base HP 40 shown as 55, and 5 skill points.
    const SUM: u32 = 6 + 1 + 7 + 40 + 55 + 5;

    fn write_block(bytes: &mut [u8], start: usize) {
        bytes[start..start + 0xa700].fill(0);
        put(bytes, start, b"DQM\0");
        for monster in [start + 0x65c, start + 0x65c + 99 * 0x194] {
            // The name `AB`.
            put(bytes, monster, &[0x0a, 0x0b, 0xff]);
            put(bytes, monster + 0x0c, &[6]);
            put(bytes, monster + 0x10, &[1]);
            put(bytes, monster + 0x72, &[7]);
            put(bytes, monster + 0x74, &[40]);
            put(bytes, monster + 0x80, &[55, 0, 55]);
            put(bytes, monster + 0xaa, &[5]);
        }
        seal(bytes, start, [SUM; 2]);
    }

    /// An adventure log with monsters 1 and 100, and no quick save.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0xff; 0x40000];
        write_block(&mut bytes, 0);
        bytes[0xa700..0x14e00].fill(0);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    /// Field, value, offset, stored bytes, and each monster's new sum.
    type OffsetCase = (&'static str, u32, usize, &'static [u8], [u32; 2]);

    #[test]
    fn fields_write_their_literal_offsets_and_both_sums() {
        let before = save();
        let cases: [OffsetCase; 6] = [
            (
                "money.gold",
                9_999_999,
                0x184,
                &[0x7f, 0x96, 0x98],
                [SUM, SUM],
            ),
            ("money.bank", 2, 0x188, &[2], [SUM, SUM]),
            // Experience is outside the monster sum.
            (
                "monster_1.experience",
                70_000,
                0x6ec,
                &[0x70, 0x11, 1],
                [SUM, SUM],
            ),
            (
                "monster_1.skill_points",
                999,
                0x706,
                &[0xe7, 3],
                [SUM + 994, SUM],
            ),
            (
                "monster_100.skill_points",
                6,
                0x65c + 99 * 0x194 + 0xaa,
                &[6],
                [SUM, SUM + 1],
            ),
            ("monster_1.attack", 9, 0x6e4, &[9], [SUM + 18, SUM]),
        ];
        for (field, value, offset, stored, sums) in cases {
            let after = run(&before, &[(field, SaveValue::U32(value))]).unwrap();
            let mut expected = before.clone();
            put(&mut expected, offset, stored);
            if field == "monster_1.attack" {
                // The base value rises with the shown one.
                put(&mut expected, 0x65c + 0x78, &[9]);
            }
            seal(&mut expected, 0, sums);
            assert_eq!(after, expected, "{field}");
        }
    }

    #[test]
    fn maximum_hp_keeps_the_bonus_and_lowers_current_hp() {
        let before = save();
        let after = run(&before, &[("monster_1.maximum_hp", SaveValue::U32(20))]).unwrap();
        let mut expected = before.clone();
        put(&mut expected, 0x65c + 0x74, &[5]);
        put(&mut expected, 0x65c + 0x80, &[20, 0, 20]);
        seal(&mut expected, 0, [SUM - 70, SUM]);
        assert_eq!(after, expected);

        let after = run(&before, &[("monster_1.maximum_hp", SaveValue::U32(60))]).unwrap();
        let mut expected = before.clone();
        put(&mut expected, 0x65c + 0x74, &[45]);
        put(&mut expected, 0x65c + 0x82, &[60]);
        seal(&mut expected, 0, [SUM + 10, SUM]);
        assert_eq!(after, expected);

        assert_eq!(
            test_error_code(run(
                &before,
                &[("monster_1.maximum_hp", SaveValue::U32(14))]
            )),
            "save_below_monster_bonus"
        );
    }

    #[test]
    fn a_quick_save_is_edited_instead_of_the_log() {
        let mut before = save();
        write_block(&mut before, 0xa700);
        let after = run(&before, &[("money.gold", SaveValue::U32(3))]).unwrap();
        let mut expected = before.clone();
        put(&mut expected, 0xa700 + 0x184, &[3]);
        seal(&mut expected, 0xa700, [SUM; 2]);
        assert_eq!(after, expected);
    }

    #[test]
    fn a_wrong_monster_sum_stays_wrong() {
        let mut before = save();
        seal(&mut before, 0, [1, SUM]);
        let after = run(&before, &[("monster_1.skill_points", SaveValue::U32(6))]).unwrap();
        let mut expected = before.clone();
        put(&mut expected, 0x65c + 0xaa, &[6]);
        seal(&mut expected, 0, [1, SUM]);
        assert_eq!(after, expected);
    }

    #[test]
    fn shows_names_and_hides_empty_monsters() {
        let values = test_values(schemas, 0, &save());
        assert_eq!(values["monster_1.name"], SaveValue::Text("AB".into()));
        assert!(!values.contains_key("monster_2.experience"));
        let unchanged: Vec<_> = values
            .iter()
            .filter(|(id, _)| !id.ends_with(".level") && !id.ends_with(".name"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(unchanged.len(), 2 + 2 * 8);
        assert_eq!(run(&save(), &unchanged).unwrap(), save());
    }

    #[test]
    fn rejects_bad_values_saves_and_sizes() {
        let before = save();
        for (field, value) in [
            ("money.gold", 10_000_000),
            ("monster_1.attack", 1_000),
            ("monster_1.maximum_hp", 0),
            ("monster_1.skill_points", 1_000),
        ] {
            assert_eq!(
                test_error_code(run(&before, &[(field, SaveValue::U32(value))])),
                "save_value_range",
                "{field}"
            );
        }
        for offset in [0, 0x0c, 0x200] {
            let mut bytes = before.clone();
            bytes[offset] ^= 1;
            assert!(run(&bytes, &[]).is_err(), "{offset:#x}");
        }
        for fill in [0x00, 0xff, 0xa5] {
            assert!(run(&vec![fill; 0x40000], &[]).is_err(), "{fill:#x}");
        }
        for size in [0, 0x10000, 0x3ffff, 0x40001] {
            let mut bytes = before.clone();
            bytes.resize(size, 0);
            assert!(run(&bytes, &[]).is_err(), "size {size}");
        }
    }
}
