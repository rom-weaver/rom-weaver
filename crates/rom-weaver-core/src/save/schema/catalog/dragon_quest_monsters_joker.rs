//! Dragon Quest Monsters: Joker.
//!
//! The adventure log starts at 0 and the quick save at 0xA700, with one layout. The game empties
//! the quick save's magic after resuming it. A word sum covers each, and each monster has a value
//! sum.
//!
//! Japanese and other releases share this layout but not the name table, and no known save value
//! tells them apart. The names pick the profile. Both match when the names do not decide.
//!
//! Facts only:
//! - `dqmjsav.c` in <https://github.com/axx1611/dqmjse/tree/0ee8f84e9f43740e644bfa9315b6a76315a3d981>:
//!   both offsets, the sums, the monster record, and the limits. That editor also edits the quick
//!   save while it has the magic.
//! - `raw_save_data.rs` and `save_data_manager.rs` in
//!   <https://github.com/ExcaliburZero/dqmj1_save_editor/tree/013b80f>: the word sum, gold,
//!   banked gold, the monster list, and the Latin name table.
//! - `strings/encoding_na.rs` and `encoding_jp.rs` in
//!   <https://github.com/ExcaliburZero/dqmj1_rom_editor/tree/f5b4710/dqmj1_rom_util/src>: both
//!   name tables.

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
const PLAYER_NAME: usize = 0x178;
const PLAYER_NAME_LENGTH: usize = 12;
/// A capital then a small letter in the English table. Japanese reads them as Latin then hiragana.
const ENGLISH_CAPITALS: std::ops::RangeInclusive<u8> = 0x0b..=0x23;
const ENGLISH_SMALL_LETTERS: std::ops::RangeInclusive<u8> = 0x25..=0x3e;
/// Japanese kana and voicing marks. English names rarely hold two of these side by side.
const KANA: std::ops::RangeInclusive<u8> = 0x3f..=0x93;
/// Codes inside [KANA] that English names use. A real English save holds 0x8C.
const ENGLISH_CODES_AMONG_KANA: [u8; 8] = [0x55, 0x57, 0x70, 0x71, 0x87, 0x8c, 0x8d, 0x8e];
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
    le_word_sum(&bytes[start + BODY..start + BLOCK_LENGTH])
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

#[derive(Clone, Copy, PartialEq)]
enum NameTable {
    English,
    Japanese,
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut fields = vec![
        money_field("gold", "Gold", GOLD),
        money_field("bank", "Banked gold", BANK_GOLD),
    ];
    let mut stores = Vec::new();
    for index in 0..MONSTER_COUNT {
        fields.extend(monster_fields(index));
        stores.extend(monster_stores(index));
    }
    stores.push(checksum_store());
    debug!(
        fields = fields.len(),
        "built Dragon Quest Monsters: Joker save schema"
    );
    [NameTable::English, NameTable::Japanese]
        .into_iter()
        .flat_map(|table| {
            let mut game = game(table);
            game.fields.clone_from(&fields);
            game.runtime.after_edit.clone_from(&stores);
            let codecs = BTreeMap::from([("dqm_name".into(), name_codec(table))]);
            build(vec![game], codecs, false)
        })
        .collect()
}

/// Whether the player and monster names leave `table` possible.
fn names_allow(bytes: &[u8], table: NameTable) -> bool {
    let monsters = (0..MONSTER_COUNT)
        .map(monster_start)
        .filter(|start| word(bytes, start + SPECIES) != 0)
        .map(|start| &bytes[start..start + usize::from(NAME_LENGTH)]);
    let player = &bytes[PLAYER_NAME..PLAYER_NAME + PLAYER_NAME_LENGTH];
    let (mut english, mut japanese) = (false, false);
    for name in monsters.chain([player]) {
        let name = name.split(|&code| u32::from(code) == NAME_END).next();
        for pair in name.unwrap_or_default().windows(2) {
            english |=
                ENGLISH_CAPITALS.contains(&pair[0]) && ENGLISH_SMALL_LETTERS.contains(&pair[1]);
            japanese |= pair.iter().all(is_japanese_only);
        }
    }
    match table {
        NameTable::English => english || !japanese,
        NameTable::Japanese => japanese || !english,
    }
}

fn is_japanese_only(code: &u8) -> bool {
    KANA.contains(code) && !ENGLISH_CODES_AMONG_KANA.contains(code)
}

fn game(table: NameTable) -> GameDefinition {
    let (id, title) = match table {
        NameTable::English => (
            "dragon-quest-monsters-joker",
            "Dragon Quest Monsters: Joker",
        ),
        NameTable::Japanese => (
            "dragon-quest-monsters-joker-japan",
            "Dragon Quest Monsters: Joker (Japan)",
        ),
    };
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
    if let Some(recognition) = &mut runtime.recognition {
        recognition.checks.push(rules::Check::new(
            "name_table",
            "the names belong to the other release",
            move |bytes| names_allow(bytes, table),
        ));
    }
    runtime.layout = Some(single_file_layout(BLOCK_LENGTH, candidates));
    GameDefinition {
        description: "Edits gold, banked gold, and each monster's experience, skill points, \
            maximum HP and MP, and attributes. A quick save is edited instead of the adventure \
            log while one exists. Items, names, level, skills, and story progress stay unchanged. \
            Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(id.into(), title.into(), "nintendo-ds".into(), SAVE_SIZE)
    }
}

fn money_field(id: &str, label: &str, offset: usize) -> FieldDefinition {
    catalog_field(&format!("money.{id}"), label, offset, Storage::U32Le).max(GOLD_MAXIMUM)
}

fn name_codec(table: NameTable) -> text::TextCodec {
    let runs: &[(u32, &str)] = match table {
        NameTable::English => &[
            (
                0,
                "0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
            ),
            (0x55, "Ü"),
            (0x57, "á"),
            (0x70, "!?"),
            (0x87, "+"),
            (0x8d, "ⅡⅢ"),
            (0x9a, "‘’"),
            (0xac, ".&"),
            (0xcc, "-,"),
        ],
        NameTable::Japanese => &[
            (0, "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (
                0x24,
                "あぁいぃうぅえぇおぉかきくけこさしすせそたちつってとなにぬねの",
            ),
            (0x43, "はひふへほまみむめもやゃゆゅよょらりるれろわをん"),
            (
                0x5b,
                "アァイィウゥエェオォカキクケコサシスセソタチツッテトナニヌネノ",
            ),
            (0x7a, "ハヒフヘホマミムメモヤャユュヨョラリルレロワヲン"),
            (0x94, "。「」『』“”?!"),
            (0xa0, ".ー~/*()+:…"),
        ],
    };
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH.into(), NAME_END, false, "monster name"),
        &glyph_runs(runs),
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
    present_while(fields, move |bytes| word(bytes, species) != 0)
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
    valid_block_checksum_store(
        scalar(start + MONSTER_CHECKSUM, Storage::U32Le),
        move |original| {
            layout::read_u32(original, start + MONSTER_CHECKSUM)
                == monster_checksum(original, start)
        },
        move |bytes| monster_checksum(bytes, start).into(),
    )
}

/// MUST run after every other store.
fn checksum_store() -> rules::Store {
    rules::Store::new(scalar(CHECKSUM, Storage::U32Le), |bytes| {
        Ok(i64::from(checksum(bytes, 0)))
    })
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

    /// `Slime` in the English table and `スライム` in the Japanese one.
    const SLIME: &[u8] = &[0x1d, 0x30, 0x2d, 0x31, 0x29, 0xff];
    const SURAIMU: &[u8] = &[0x6c, 0x8a, 0x5d, 0x81, 0xff];

    fn write_block(bytes: &mut [u8], start: usize) {
        bytes[start..start + 0xa700].fill(0);
        put(bytes, start, b"DQM\0");
        for monster in [start + 0x65c, start + 0x65c + 99 * 0x194] {
            put(bytes, monster, SLIME);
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
        assert_eq!(values["monster_1.name"], SaveValue::Text("Slime".into()));
        assert!(!values.contains_key("monster_2.experience"));
        let unchanged: Vec<_> = values
            .iter()
            .filter(|(id, _)| !id.ends_with(".level") && !id.ends_with(".name"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(unchanged.len(), 2 + 2 * 8);
        assert_eq!(run(&save(), &unchanged).unwrap(), save());
    }

    /// Each profile's reading of monster 1's name, or `None` when the profile rejects the names.
    fn readings(names: [&[u8]; 2]) -> [Option<String>; 2] {
        let mut bytes = save();
        for (monster, name) in [0x65c, 0x65c + 99 * 0x194].into_iter().zip(names) {
            bytes[monster..monster + 11].fill(0xff);
            put(&mut bytes, monster, name);
        }
        seal(&mut bytes, 0, [SUM; 2]);
        [0, 1].map(|profile| {
            let recognition = schemas()[profile].recognize(&test_input(&bytes));
            if recognition.candidates.is_empty() {
                return None;
            }
            match &test_values(schemas, profile, &bytes)["monster_1.name"] {
                SaveValue::Text(name) => Some(name.clone()),
                value => panic!("name is not text: {value:?}"),
            }
        })
    }

    /// First and last monster names, then each profile's reading of the first.
    type NameCase = (&'static [u8], &'static [u8], [Option<&'static str>; 2]);

    #[test]
    fn names_pick_the_table_and_both_stay_open_when_unsure() {
        // `METAL`, `Rhap` with the unmapped code 0x8C, and `おに`.
        let metal: &[u8] = &[0x16, 0x0e, 0x1d, 0x0a, 0x15, 0xff];
        let rhap: &[u8] = &[0x1c, 0x2c, 0x25, 0x34, 0x0a, 0x8c, 0xff];
        let oni: &[u8] = &[0x2c, 0x3f, 0xff];
        let cases: [NameCase; 6] = [
            (SLIME, SLIME, [Some("Slime"), None]),
            (rhap, rhap, [Some("Rhap ?"), None]),
            (SURAIMU, SURAIMU, [None, Some("スライム")]),
            // One kana name settles the whole file.
            (metal, SURAIMU, [None, Some("METAL")]),
            // Nothing decides, so the user picks.
            (oni, metal, [Some("h?"), Some("おに")]),
            (SLIME, SURAIMU, [Some("Slime"), Some("Tくぉけぅ")]),
        ];
        for (first, last, expected) in cases {
            let expected = expected.map(|name| name.map(String::from));
            assert_eq!(readings([first, last]), expected, "{first:x?} {last:x?}");
        }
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
