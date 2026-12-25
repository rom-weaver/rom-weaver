//! Dragon Quest IV and Dragon Quest V on the Nintendo DS.
//!
//! Both keep four banks of 0x3C00 bytes: three adventure logs and the quick save. A bank starts
//! with `arte`, a version, and a byte sum of the record.
//!
//! Facts only:
//! - `Profile.hpp` and `Profile.cpp` in
//!   <https://github.com/GoldieLeGenie/DQIV-DECOMP/tree/ab3676c> and
//!   <https://github.com/GoldieLeGenie/DQV-DECOMP/tree/16e6a94>: layout, checksum, and versions.
//!   `BasePartyStatus.cpp` there gives the money limits.
//! - `FORMAT.md` in <https://github.com/IvanFerrel/dq4-immigrant-editor/tree/b097c49>: the US and
//!   European Dragon Quest IV record, checked against real saves.
//! - Character IDs 3 to 9 follow the order of the character blocks in
//!   <https://almarsguides.com/retro/walkthroughs/nds/games/dragonquestivchaptersofthechosen/actionreplay/>.
//!   `BasePartyStatus.cpp` confirms IDs 3, 4, and 7.
//! - The Japanese Dragon Quest IV layout has no published source. A real save gave its record
//!   length and the 0x200-byte shift of the chapter and character data.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x10000;
/// Action Replay exports pad the cartridge data to 256 KiB.
const PADDED_SIZE: usize = 0x40000;
const BANK_START: usize = 0x400;
const BANK_STRIDE: usize = 0x3c00;
/// Three adventure logs, then the quick save.
const BANKS: [(&str, &str); 4] = [
    ("slot_1", "Log 1"),
    ("slot_2", "Log 2"),
    ("slot_3", "Log 3"),
    ("quick_save", "Quick save"),
];
const MAGIC: &[u8; 4] = b"arte";
/// The game erases a bank by filling its first 0x200 bytes with this.
const ERASED: [u8; 0x200] = [0xe5; 0x200];
const VERSION: usize = 4;
const CHECKSUM: usize = 8;

const GOLD_MAXIMUM: i64 = 999_999;
const BANK_GOLD_MAXIMUM: i64 = 99_999_000;
const EXPERIENCE_MAXIMUM: i64 = 9_999_999;
const POINTS_MAXIMUM: i64 = 999;
const LEVEL_MAXIMUM: u8 = 99;

#[derive(Clone, Copy, Debug)]
struct Record {
    version: u32,
    length: usize,
}

const FOURTH_WESTERN: Record = Record {
    version: 0x0bf7_ff5c,
    length: 0x3300,
};
const FOURTH_JAPAN: Record = Record {
    version: 0x0bf6_97de,
    length: 0x35c8,
};
const FIFTH: Record = Record {
    version: 0x0bf8_07ce,
    length: 0x3b50,
};

impl Record {
    fn checksum(self, bytes: &[u8], start: usize) -> u32 {
        let sum = |range: std::ops::Range<usize>| -> u32 {
            bytes[range].iter().map(|&byte| u32::from(byte)).sum()
        };
        sum(start..start + CHECKSUM) + sum(start + CHECKSUM + 4..start + self.length)
    }

    fn is_valid(self, bytes: &[u8], start: usize) -> bool {
        bytes[start..].starts_with(MAGIC)
            && layout::read_u32(bytes, start + VERSION) == self.version
            && layout::read_u32(bytes, start + CHECKSUM) == self.checksum(bytes, start)
    }

    /// Recomputes the checksum of a valid bank. MUST run after every other store.
    fn checksum_store(self, start: usize) -> rules::Store {
        let stored = scalar(start + CHECKSUM, Storage::U32Le);
        rules::Store {
            when: None,
            destination: stored.clone(),
            value: rules::ReadValue::with_original(move |original, bytes| {
                if self.is_valid(original, start) {
                    Ok(i64::from(self.checksum(bytes, start)))
                } else {
                    stored.read(bytes)
                }
            }),
        }
    }
}

fn bank_start(bank: usize) -> usize {
    BANK_START + bank * BANK_STRIDE
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = vec![
        fourth(
            "dragon-quest-iv-ds",
            "Dragon Quest IV (DS, US and Europe)",
            FOURTH_WESTERN,
            FOURTH_WESTERN_LAYOUT,
        ),
        fourth(
            "dragon-quest-iv-ds-japan",
            "Dragon Quest IV (DS, Japan)",
            FOURTH_JAPAN,
            FOURTH_JAPAN_LAYOUT,
        ),
        fifth(),
    ];
    for game in &games {
        debug!(
            game = game.id,
            fields = game.fields.len(),
            "built Dragon Quest DS save schema"
        );
    }
    build(games, BTreeMap::new(), false)
}

fn game(id: &str, name: &str, record: Record, description: &str) -> GameDefinition {
    let groups = (0..BANKS.len())
        .map(|bank| {
            let start = bank_start(bank);
            backed_up_group(
                BANKS[bank].0.into(),
                &[start],
                record.length,
                // An erased bank counts as readable, so it raises no warning.
                move |bytes, at| record.is_valid(bytes, at) || bytes[at..].starts_with(&ERASED),
            )
        })
        .collect();
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "no adventure log has a valid version and checksum",
        move |bytes| (0..BANKS.len()).any(|bank| record.is_valid(bytes, bank_start(bank))),
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout { groups });
    runtime.recovery = Some(backed_up_recovery("Bank {slot}"));
    GameDefinition {
        description: description.into(),
        padded_sizes: vec![PADDED_SIZE],
        runtime,
        ..GameDefinition::new(id.into(), name.into(), "nintendo-ds".into(), SAVE_SIZE)
    }
}

/// One bank of a game.
#[derive(Clone, Copy)]
struct Bank(usize);

impl Bank {
    fn all() -> impl Iterator<Item = Self> {
        (0..BANKS.len()).map(Self)
    }

    /// The offset of a record byte.
    fn at(self, offset: usize) -> usize {
        bank_start(self.0) + offset
    }

    fn field(self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        let (group, name) = BANKS[self.0];
        let mut field = catalog_field(
            &format!("{group}.{id}"),
            &format!("{name} {label}"),
            self.at(offset),
            storage,
        );
        field.behavior.group = Some(group.into());
        present_while(vec![field], move |bytes| self.is_used(bytes)).remove(0)
    }

    fn is_used(self, bytes: &[u8]) -> bool {
        bytes[self.at(0)..].starts_with(MAGIC)
    }

    /// Refuses a current value above its maximum.
    fn limit(self, current: usize, maximum: usize) -> rules::Store {
        within_maximum(
            scalar(self.at(current), Storage::U16Le),
            scalar(self.at(maximum), Storage::U16Le),
            "save_points_above_maximum",
            "HP and MP cannot be above their maximum",
        )
    }
}

/// Where a Dragon Quest IV release keeps its chapter and character data.
#[derive(Clone, Copy)]
struct FourthLayout {
    chapters: usize,
    characters: usize,
}

const FOURTH_WESTERN_LAYOUT: FourthLayout = FourthLayout {
    chapters: 0x774,
    characters: 0xdf0,
};
const FOURTH_JAPAN_LAYOUT: FourthLayout = FourthLayout {
    chapters: 0x974,
    characters: 0xff0,
};
const CHAPTERS: usize = 5;
const CHAPTER_STRIDE: usize = 0x14c;
const FOURTH_ROSTER: usize = 14;
const FOURTH_CHARACTER_STRIDE: usize = 0xc8;
/// One character ID for each character record.
const FOURTH_PARTY: usize = 0x10 + 0x23c;
const FOURTH_BANK_GOLD: usize = 0x10 + 0x250;
const FOURTH_MINI_MEDALS: usize = 0x10 + 0x258;
const MINI_MEDAL_MAXIMUM: i64 = 99;

/// Names by character ID. IDs 1 and 2 are the male and female hero.
fn fourth_character_names() -> Vec<FieldChoice> {
    const NAMES: [&str; 10] = [
        "none",
        "hero_male",
        "hero_female",
        "ragnar",
        "alena",
        "kiryl",
        "borya",
        "torneko",
        "meena",
        "maya",
    ];
    (0..32)
        .map(|id| FieldChoice {
            name: NAMES
                .get(id)
                .map_or_else(|| format!("guest_{id}"), |name| (*name).into()),
            value: id as i64,
        })
        .collect()
}

fn fourth(id: &str, name: &str, record: Record, layout: FourthLayout) -> GameDefinition {
    let mut game = game(
        id,
        name,
        record,
        "Edits the gold and casino coins of each chapter, banked gold, mini medals, and each \
            character's experience, HP, MP, and attributes in the three adventure logs and the \
            quick save. Items, spells, level, and story progress stay unchanged. Requires a \
            game-made template.",
    );
    for bank in Bank::all() {
        game.fields.extend(fourth_money(bank, layout));
        for index in 0..FOURTH_ROSTER {
            let base = layout.characters + index * FOURTH_CHARACTER_STRIDE;
            game.fields.extend(fourth_character(bank, index, base));
            game.runtime.after_edit.extend([
                bank.limit(base + 4, base + 8),
                bank.limit(base + 6, base + 10),
            ]);
        }
    }
    game.runtime
        .after_edit
        .extend(Bank::all().map(|bank| record.checksum_store(bank.at(0))));
    game
}

fn fourth_money(bank: Bank, layout: FourthLayout) -> Vec<FieldDefinition> {
    let mut fields: Vec<_> = (0..CHAPTERS)
        .flat_map(|chapter| {
            let base = layout.chapters + chapter * CHAPTER_STRIDE;
            let number = chapter + 1;
            [
                ("gold", "gold", base),
                ("casino_coins", "casino coins", base + 4),
            ]
            .map(|(id, label, offset)| {
                bank.field(
                    &format!("chapter_{number}.{id}"),
                    &format!("chapter {number} {label}"),
                    offset,
                    Storage::U32Le,
                )
                .max(GOLD_MAXIMUM)
            })
        })
        .collect();
    fields.push(
        bank.field(
            "money.bank",
            "banked gold",
            FOURTH_BANK_GOLD,
            Storage::U32Le,
        )
        .max(BANK_GOLD_MAXIMUM),
    );
    fields.push(
        bank.field(
            "money.mini_medals",
            "mini medals",
            FOURTH_MINI_MEDALS,
            Storage::U8,
        )
        .max(MINI_MEDAL_MAXIMUM),
    );
    fields
}

fn fourth_character(bank: Bank, index: usize, base: usize) -> Vec<FieldDefinition> {
    let number = index + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        bank.field(
            &format!("character_{number}.{id}"),
            &format!("character {number} {label}"),
            offset,
            storage,
        )
    };
    let points = |id: &str, label: &str, offset: usize| {
        field(id, label, base + offset, Storage::U16Le).max(POINTS_MAXIMUM)
    };
    let attribute =
        |id: &str, label: &str, offset: usize| field(id, label, base + offset, Storage::U8);
    let fields = vec![
        field("name", "name", FOURTH_PARTY + index, Storage::U8)
            .choices(fourth_character_names())
            .editable(false),
        field("level", "level", base + 0x15, Storage::U8).editable(false),
        field("experience", "experience", base, Storage::U32Le).max(EXPERIENCE_MAXIMUM),
        points("hp", "HP", 4),
        points("maximum_hp", "maximum HP", 8).min(1),
        points("mp", "MP", 6),
        points("maximum_mp", "maximum MP", 10),
        attribute("strength", "strength", 0x16),
        attribute("agility", "agility", 0x17),
        attribute("wisdom", "wisdom", 0x18),
        attribute("luck", "luck", 0x19),
        attribute("resilience", "resilience", 0x1a),
    ];
    let id = bank.at(FOURTH_PARTY + index);
    let level = bank.at(base + 0x15);
    present_while(fields, move |bytes| {
        bank.is_used(bytes) && bytes[id] != 0 && (1..=LEVEL_MAXIMUM).contains(&bytes[level])
    })
}

fn present_while(
    mut fields: Vec<FieldDefinition>,
    present: impl Fn(&[u8]) -> bool + Clone + Send + Sync + 'static,
) -> Vec<FieldDefinition> {
    let condition = rules::Condition::new(move |bytes| Ok(present(bytes)));
    for field in &mut fields {
        field.behavior.present_when = Some(condition.clone());
        field.behavior.editable_when = Some(condition.clone());
    }
    fields
}

const FIFTH_GOLD: usize = 0x14;
const FIFTH_BANK_GOLD: usize = 0x18;
const FIFTH_CASINO_COINS: usize = 0x1c;
const FIFTH_CASINO_MAXIMUM: i64 = 9_999_999;
const FIFTH_CHARACTERS_START: usize = 0x430;
const FIFTH_CHARACTER_STRIDE: usize = 0x44;
const FIFTH_CHARACTER_ID: usize = 0x27;
const FIFTH_LEVEL: usize = 0x41;
/// The story characters by record index. Record 7 is unused, and monsters follow record 13.
const FIFTH_CHARACTERS: [(usize, &str); 13] = [
    (0, "Hero"),
    (1, "Pankraz"),
    (2, "Bianca (child)"),
    (3, "Bianca"),
    (4, "Fairy"),
    (5, "Harry (child)"),
    (6, "Harry"),
    (8, "Nera"),
    (9, "Debora"),
    (10, "Sancho"),
    (11, "Tuppence"),
    (12, "Son"),
    (13, "Daughter"),
];

fn fifth() -> GameDefinition {
    let mut game = game(
        "dragon-quest-v-ds",
        "Dragon Quest V (DS)",
        FIFTH,
        "Edits gold, banked gold, casino coins, and each story character's experience, HP, MP, \
            and attributes in the three adventure logs and the quick save. Monsters, items, \
            spells, level, and story progress stay unchanged. Requires a game-made template.",
    );
    for bank in Bank::all() {
        game.fields.extend(
            [
                ("gold", "gold", FIFTH_GOLD, GOLD_MAXIMUM),
                ("bank", "banked gold", FIFTH_BANK_GOLD, BANK_GOLD_MAXIMUM),
                (
                    "casino_coins",
                    "casino coins",
                    FIFTH_CASINO_COINS,
                    FIFTH_CASINO_MAXIMUM,
                ),
            ]
            .map(|(id, label, offset, maximum)| {
                bank.field(&format!("money.{id}"), label, offset, Storage::U32Le)
                    .max(maximum)
            }),
        );
        for (index, name) in FIFTH_CHARACTERS {
            let base = FIFTH_CHARACTERS_START + index * FIFTH_CHARACTER_STRIDE;
            game.fields.extend(fifth_character(bank, index, name));
            game.runtime.after_edit.extend([
                bank.limit(base + 4, base + 6),
                bank.limit(base + 8, base + 10),
            ]);
        }
    }
    game.runtime
        .after_edit
        .extend(Bank::all().map(|bank| FIFTH.checksum_store(bank.at(0))));
    game
}

fn fifth_character(bank: Bank, index: usize, name: &str) -> Vec<FieldDefinition> {
    let base = FIFTH_CHARACTERS_START + index * FIFTH_CHARACTER_STRIDE;
    let group = id_part(name);
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        bank.field(
            &format!("{group}.{id}"),
            &format!("{name} {label}"),
            base + offset,
            storage,
        )
    };
    let points = |id: &str, label: &str, offset: usize| {
        field(id, label, offset, Storage::U16Le).max(POINTS_MAXIMUM)
    };
    let attribute = |id: &str, label: &str, offset: usize| field(id, label, offset, Storage::U8);
    let fields = vec![
        field("level", "level", FIFTH_LEVEL, Storage::U8).editable(false),
        field("experience", "experience", 0, Storage::U32Le).max(EXPERIENCE_MAXIMUM),
        points("hp", "HP", 4),
        points("maximum_hp", "maximum HP", 6).min(1),
        points("mp", "MP", 8),
        points("maximum_mp", "maximum MP", 10),
        attribute("strength", "strength", 0x3c),
        attribute("resilience", "resilience", 0x3d),
        attribute("agility", "agility", 0x3e),
        attribute("wisdom", "wisdom", 0x3f),
        attribute("luck", "luck", 0x40),
    ];
    let id = bank.at(base + FIFTH_CHARACTER_ID);
    let level = bank.at(base + FIFTH_LEVEL);
    present_while(fields, move |bytes| {
        let is_listed = usize::from(bytes[id]) == index + 1;
        bank.is_used(bytes) && is_listed && (1..=LEVEL_MAXIMUM).contains(&bytes[level])
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const WESTERN: usize = 0;
    const JAPAN: usize = 1;
    const FIVE: usize = 2;

    /// Stores the version and byte sum of the bank at `start`.
    fn seal(bytes: &mut [u8], start: usize, length: usize, version: u32) {
        bytes[start..start + 4].copy_from_slice(b"arte");
        bytes[start + 4..start + 8].copy_from_slice(&version.to_le_bytes());
        bytes[start + 8..start + 12].fill(0);
        let sum: u32 = bytes[start..start + length]
            .iter()
            .map(|&byte| u32::from(byte))
            .sum();
        bytes[start + 8..start + 12].copy_from_slice(&sum.to_le_bytes());
    }

    fn put(bytes: &mut [u8], offset: usize, value: &[u8]) {
        bytes[offset..offset + value.len()].copy_from_slice(value);
    }

    /// Logs 1 and 2 and the quick save are used. Log 3 was erased as the game does it.
    fn save(length: usize, version: u32, edits: &[(usize, &[u8])]) -> Vec<u8> {
        let mut bytes = vec![0xff; 0x10000];
        for start in [0x400, 0x4000, 0xb800] {
            bytes[start..start + length].fill(0);
            // Bytes that no field covers.
            bytes[start + length - 1] = 0x5a;
        }
        bytes[0x7c00..0x7e00].fill(0xe5);
        bytes[0x7e00..0xb400].fill(0x11);
        for &(offset, value) in edits {
            put(&mut bytes, offset, value);
        }
        for start in [0x400, 0x4000, 0xb800] {
            seal(&mut bytes, start, length, version);
        }
        bytes
    }

    /// Characters 1 and 3 of each release's layout in log 1, at level 7 with 20 of 30 HP.
    fn fourth_save(game: usize, extra: &[(usize, &[u8])]) -> Vec<u8> {
        let (length, version, characters) =
            [(0x3300, 0x0bf7_ff5c, 0xdf0), (0x35c8, 0x0bf6_97de, 0xff0)][game];
        let mut edits: Vec<(usize, &[u8])> = vec![(0x400 + 0x24c, &[1, 0, 3])];
        let first = 0x400 + characters;
        let third = first + 2 * 0xc8;
        for base in [first, third] {
            edits.push((base + 4, &[20, 0, 5, 0, 30, 0, 9, 0]));
            edits.push((base + 0x15, &[7]));
        }
        edits.extend_from_slice(extra);
        save(length, version, &edits)
    }

    fn fifth_save(extra: &[(usize, &[u8])]) -> Vec<u8> {
        let mut edits: Vec<(usize, &[u8])> = Vec::new();
        // The hero in record 0 and the daughter in record 13, at level 7 with 20 of 30 HP.
        for (base, id) in [(0x400 + 0x430, &[1]), (0x400 + 0x430 + 13 * 0x44, &[14])] {
            edits.push((base + 4, &[20, 0, 30, 0, 5, 0, 9, 0]));
            edits.push((base + 0x27, id));
            edits.push((base + 0x41, &[7]));
        }
        edits.extend_from_slice(extra);
        save(0x3b50, 0x0bf8_07ce, &edits)
    }

    fn run(game: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, game, &test_input(bytes), edits)
    }

    fn all_saves() -> [(usize, Vec<u8>, usize, u32); 3] {
        [
            (WESTERN, fourth_save(WESTERN, &[]), 0x3300, 0x0bf7_ff5c),
            (JAPAN, fourth_save(JAPAN, &[]), 0x35c8, 0x0bf6_97de),
            (FIVE, fifth_save(&[]), 0x3b50, 0x0bf8_07ce),
        ]
    }

    #[test]
    fn fields_write_their_literal_offsets() {
        // Game, field, value, record offset, stored bytes.
        let cases: [(usize, &str, u32, usize, &[u8]); 20] = [
            (
                WESTERN,
                "slot_1.chapter_1.gold",
                999_999,
                0x774,
                &[0x3f, 0x42, 0x0f, 0],
            ),
            (
                WESTERN,
                "slot_1.chapter_5.casino_coins",
                7,
                0x774 + 4 * 0x14c + 4,
                &[7],
            ),
            (
                WESTERN,
                "slot_1.money.bank",
                99_999_000,
                0x260,
                &[0x18, 0xdd, 0xf5, 0x05],
            ),
            (WESTERN, "slot_1.money.mini_medals", 99, 0x268, &[99]),
            (WESTERN, "slot_1.character_1.experience", 1, 0xdf0, &[1]),
            (
                WESTERN,
                "slot_1.character_1.maximum_hp",
                999,
                0xdf8,
                &[0xe7, 3],
            ),
            (WESTERN, "slot_1.character_1.mp", 9, 0xdf6, &[9]),
            (
                WESTERN,
                "slot_1.character_3.resilience",
                255,
                0xf80 + 0x1a,
                &[255],
            ),
            (JAPAN, "slot_1.chapter_2.gold", 8, 0xac0, &[8]),
            (
                JAPAN,
                "slot_1.character_1.strength",
                200,
                0xff0 + 0x16,
                &[200],
            ),
            (JAPAN, "slot_1.character_3.luck", 201, 0x1180 + 0x19, &[201]),
            (
                FIVE,
                "slot_1.money.gold",
                999_999,
                0x14,
                &[0x3f, 0x42, 0x0f, 0],
            ),
            (FIVE, "slot_1.money.bank", 1_000, 0x18, &[0xe8, 3]),
            (
                FIVE,
                "slot_1.money.casino_coins",
                9_999_999,
                0x1c,
                &[0x7f, 0x96, 0x98, 0],
            ),
            (
                FIVE,
                "slot_1.hero.experience",
                9_999_999,
                0x430,
                &[0x7f, 0x96, 0x98, 0],
            ),
            (FIVE, "slot_1.hero.hp", 30, 0x434, &[30]),
            (FIVE, "slot_1.hero.maximum_mp", 999, 0x43a, &[0xe7, 3]),
            (FIVE, "slot_1.hero.strength", 1, 0x46c, &[1]),
            (
                FIVE,
                "slot_1.daughter.wisdom",
                2,
                0x430 + 13 * 0x44 + 0x3f,
                &[2],
            ),
            (
                FIVE,
                "slot_1.daughter.luck",
                3,
                0x430 + 13 * 0x44 + 0x40,
                &[3],
            ),
        ];
        let saves = all_saves();
        for (game, field, value, offset, stored) in cases {
            let (_, before, length, version) = &saves[game];
            let after = run(game, before, &[(field, SaveValue::U32(value))]).unwrap();
            let mut expected = before.clone();
            put(&mut expected, 0x400 + offset, stored);
            seal(&mut expected, 0x400, *length, *version);
            assert_eq!(after, expected, "{field}");
        }
    }

    #[test]
    fn each_log_and_the_quick_save_are_separate_banks() {
        let before = fifth_save(&[]);
        for (group, start) in [("slot_2", 0x4000), ("quick_save", 0xb800)] {
            let field = format!("{group}.money.gold");
            let after = run(FIVE, &before, &[(&field, SaveValue::U32(5))]).unwrap();
            let mut expected = before.clone();
            expected[start + 0x14] = 5;
            seal(&mut expected, start, 0x3b50, 0x0bf8_07ce);
            assert_eq!(after, expected, "{group}");
        }
        assert_eq!(
            test_error_code(run(
                FIVE,
                &before,
                &[("slot_3.money.gold", SaveValue::U32(5))]
            )),
            "save_field_unknown"
        );
    }

    #[test]
    fn current_values_change_nothing() {
        for (game, before, ..) in all_saves() {
            let values = test_values(schemas, game, &before);
            let unchanged: Vec<_> = values
                .iter()
                .filter(|(id, _)| !id.ends_with(".level") && !id.ends_with(".name"))
                .map(|(id, value)| (id.as_str(), value.clone()))
                .collect();
            assert!(unchanged.len() > 20, "{game}");
            assert_eq!(run(game, &before, &unchanged).unwrap(), before, "{game}");
        }
    }

    #[test]
    fn shows_only_characters_in_use() {
        let values = test_values(schemas, WESTERN, &fourth_save(WESTERN, &[]));
        assert_eq!(
            values["slot_1.character_3.name"],
            SaveValue::Enum("ragnar".into())
        );
        assert!(!values.contains_key("slot_1.character_2.hp"));
        let values = test_values(schemas, FIVE, &fifth_save(&[]));
        assert!(values.contains_key("slot_1.daughter.hp"));
        assert!(!values.contains_key("slot_1.pankraz.hp"));
        assert!(!values.contains_key("slot_2.hero.hp"));
    }

    #[test]
    fn an_erased_bank_raises_no_warning_and_a_damaged_one_does() {
        let warnings = |bytes: &[u8]| {
            let (handler, identity) = test_handler(schemas, FIVE);
            handler
                .parse(&test_input(bytes), &identity)
                .unwrap()
                .warnings
        };
        let mut bytes = fifth_save(&[]);
        assert!(warnings(&bytes).is_empty());
        bytes[0x4000 + 0x3000] ^= 1;
        assert_eq!(warnings(&bytes).len(), 1);
    }

    #[test]
    fn rejects_values_above_the_limits() {
        let saves = all_saves();
        for (game, field, value, code) in [
            (
                WESTERN,
                "slot_1.chapter_1.gold",
                1_000_000,
                "save_value_range",
            ),
            (WESTERN, "slot_1.money.mini_medals", 100, "save_value_range"),
            (
                JAPAN,
                "slot_1.character_1.hp",
                31,
                "save_points_above_maximum",
            ),
            (
                JAPAN,
                "slot_1.character_1.maximum_hp",
                19,
                "save_points_above_maximum",
            ),
            (FIVE, "slot_1.money.bank", 99_999_001, "save_value_range"),
            (FIVE, "slot_1.hero.mp", 10, "save_points_above_maximum"),
            (FIVE, "slot_1.hero.maximum_hp", 1_000, "save_value_range"),
            (FIVE, "slot_1.hero.maximum_hp", 0, "save_value_range"),
            (FIVE, "slot_1.hero.level", 8, "save_field_read_only"),
        ] {
            assert_eq!(
                test_error_code(run(game, &saves[game].1, &[(field, SaveValue::U32(value))])),
                code,
                "{field} {value}"
            );
        }
    }

    #[test]
    fn current_and_maximum_points_can_change_together() {
        let edits = [
            ("slot_1.hero.hp", SaveValue::U32(40)),
            ("slot_1.hero.maximum_hp", SaveValue::U32(40)),
        ];
        let after = run(FIVE, &fifth_save(&[]), &edits).unwrap();
        assert_eq!(after[0x834..0x838], [40, 0, 40, 0]);
    }

    #[test]
    fn a_damaged_log_stays_as_it_is() {
        let mut bytes = fifth_save(&[]);
        bytes[0x4000 + 0x3000] ^= 1;
        let after = run(FIVE, &bytes, &[("slot_1.money.gold", SaveValue::U32(5))]).unwrap();
        assert_eq!(after[0x4000..0x8000], bytes[0x4000..0x8000]);
        assert_eq!(
            test_error_code(run(
                FIVE,
                &bytes,
                &[("slot_2.money.gold", SaveValue::U32(5))]
            )),
            "save_field_unknown"
        );
    }

    #[test]
    fn refuses_other_releases_damage_fill_and_sizes() {
        let saves = all_saves();
        for (game, before, ..) in &saves {
            for other in 0..3 {
                if other != *game {
                    assert!(run(other, before, &[]).is_err(), "{game} as {other}");
                }
            }
            for fill in [0x00, 0xff, 0xa5] {
                assert!(run(*game, &vec![fill; 0x10000], &[]).is_err(), "{fill:#x}");
            }
            let mut damaged = before.clone();
            for start in [0x400, 0x4000, 0xb800] {
                damaged[start + 8] ^= 1;
            }
            assert_eq!(test_error_code(run(*game, &damaged, &[])), "save_checksum");
            for size in [0, 0xffff, 0x10001] {
                let mut resized = before.clone();
                resized.resize(size, 0);
                assert!(run(*game, &resized, &[]).is_err(), "size {size}");
            }
        }
    }

    #[test]
    fn keeps_the_padding_of_a_256_kib_export() {
        let mut bytes = fifth_save(&[]);
        bytes.resize(0x40000, 0xff);
        let after = run(FIVE, &bytes, &[("slot_1.money.gold", SaveValue::U32(5))]).unwrap();
        assert_eq!(after.len(), bytes.len());
        assert_eq!(after[0x10000..], bytes[0x10000..]);
    }
}
