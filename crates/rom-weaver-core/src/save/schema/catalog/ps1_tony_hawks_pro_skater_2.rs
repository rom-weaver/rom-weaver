use super::playstation_card::{self, BLOCK_SIZE};
use super::*;
use rules::{Check, Condition, ReadValue, Scalar, Store};

// Offsets and linked rules come from these sources and were checked against PS1 career saves made
// by the US game. Career saves store no checksum.
// Layout and write rules (MIT):
// https://github.com/ShuaLyons/thps2-save-editor/tree/1a08592fa4ed202aa0b7729ca51cd7128945e6db
// Record fields, medal bits, goal counts and cheat order, from the PC executable (MIT):
// https://github.com/afcurtis/THPSource2/blob/1dfe2f0c5c43ad69460f63dd12cb9a1a72e3b927/re/evidence/functions/career-runtime.md
// Skater stride, stat order and cheat addresses:
// https://github.com/libretro/libretro-database/tree/f6732281e42e95caf5020b216f0af47234945901/cht
// The Europe (SLES-02908) layout matches the save templates of tonyhax (WTFPL):
// https://github.com/socram8888/tonyhax/tree/6c9d18ccbdfd3ffc3dc5f0eb373a50600199e208/entrypoints
const MARKER: usize = 0x200;
const CAREER_MARKER: [u8; 4] = [0x00, 0x28, 0x07, 0x00];
const RECORDS: usize = 0x204;
const RECORD_STRIDE: usize = 0xe4;
const GOLD_COUNT: usize = 0x03;
const CAREER_TOTAL: usize = 0x04;
const CASH: usize = 0x08;
const GOAL_WORDS: usize = 0x0c;
const DECKS: usize = 0x2c;
const STATS: usize = 0x30;
const CASH_ICONS: usize = 0x3c;
const HIGH_SCORES: usize = 0x13d4;
const SCORE_TABLE_STRIDE: usize = 0x40;
const SCORE_ENTRY_STRIDE: usize = 8;
const SCORE_ENTRIES: usize = 8;
const GAPS: usize = 0x1694;
const GAP_STRIDE: usize = 12;
const CHEATS: usize = 0x17a8;
const CREATED_SKATERS: usize = 0x18bc;
const CREATED_SKATER_STRIDE: usize = 0x80;
const CREATED_TEXT_LENGTH: u8 = 16;

/// Largest career total in completed saves.
const MAX_CASH: i64 = 150_000;
const MAX_SCORE: i64 = 9_999_999;
const PERFECT_GOAL: i64 = 0x200;
const GOAL_BITS: i64 = 0x1ff;
const GOLD_MEDAL: i64 = 0x400;
const CONTEST_CLEARED: i64 = 0x8000;
const WEIGHT_CHEAT: usize = 8;
const DEFAULT_WEIGHT: i64 = 100;

const NAME_CODEC: &str = "thps2_skater_name";
const INITIALS_CODEC: &str = "thps2_initials";

/// Skaters in record order.
const SKATERS: [(&str, &str); 20] = [
    ("tony_hawk", "Tony Hawk"),
    ("bob_burnquist", "Bob Burnquist"),
    ("steve_caballero", "Steve Caballero"),
    ("kareem_campbell", "Kareem Campbell"),
    ("rune_glifberg", "Rune Glifberg"),
    ("eric_koston", "Eric Koston"),
    ("bucky_lasek", "Bucky Lasek"),
    ("rodney_mullen", "Rodney Mullen"),
    ("chad_muska", "Chad Muska"),
    ("andrew_reynolds", "Andrew Reynolds"),
    ("geoff_rowley", "Geoff Rowley"),
    ("elissa_steamer", "Elissa Steamer"),
    ("jamie_thomas", "Jamie Thomas"),
    ("custom_1", "Created skater 1"),
    ("custom_2", "Created skater 2"),
    ("custom_3", "Created skater 3"),
    ("custom_4", "Created skater 4"),
    ("officer_dick", "Officer Dick"),
    ("private_carrera", "Private Carrera"),
    ("spider_man", "Spider-Man"),
];
const CREATED: std::ops::Range<usize> = 13..17;

const STAT_NAMES: [(&str, &str); 10] = [
    ("air", "air"),
    ("hang_time", "hang time"),
    ("ollie", "ollie"),
    ("speed", "speed"),
    ("spin", "spin"),
    ("landing", "landing"),
    ("switch", "switch"),
    ("rail_balance", "rail balance"),
    ("lip_balance", "lip balance"),
    ("manuals", "manuals"),
];

enum LevelKind {
    /// Level goals 5 to 8, after the three score goals and S-K-A-T-E.
    Goals([&'static str; 4]),
    Contest,
    Secret,
}

struct Level {
    id: &'static str,
    name: &'static str,
    kind: LevelKind,
    cash_icons: u32,
    gaps: u32,
}

const fn level(
    id: &'static str,
    name: &'static str,
    kind: LevelKind,
    cash_icons: u32,
    gaps: u32,
) -> Level {
    Level {
        id,
        name,
        kind,
        cash_icons,
        gaps,
    }
}

// Sources disagree on the order of goals 7 and 8, so each pair is named as a pair.
const LEVELS: [Level; 10] = [
    level(
        "hangar",
        "Hangar",
        LevelKind::Goals([
            "Barrel Hunt",
            "Collect 5 Pilot Wings",
            "Nosegrind Over The Pipe",
            "Hit 3 Hangtime Gaps",
        ]),
        8,
        21,
    ),
    level(
        "school_ii",
        "School II",
        LevelKind::Goals([
            "Wallride 5 Bells",
            "Collect 5 Hall Passes",
            "Kickflip TC's Roof Gap",
            "Grind 3 Roll Call Rails",
        ]),
        12,
        43,
    ),
    level("marseille", "Marseille", LevelKind::Contest, 8, 33),
    level(
        "new_york",
        "NY City",
        LevelKind::Goals([
            "Ollie the Hydrants",
            "5 Subway Tokens",
            "50-50 Joey's Sculpture",
            "Grind the Subway Rails",
        ]),
        12,
        41,
    ),
    level(
        "venice",
        "Venice",
        LevelKind::Goals([
            "Ollie the Magic Bum 5x",
            "Collect 5 Spray Cans",
            "Tailslide Venice Ledge",
            "Hit 4 VB Transfers",
        ]),
        12,
        41,
    ),
    level("skatestreet", "Skatestreet", LevelKind::Contest, 8, 36),
    level(
        "philadelphia",
        "Philadelphia",
        LevelKind::Goals([
            "Drain the Fountain",
            "Collect 5 Bells",
            "Bluntslide the Awning",
            "Liptrick 4 Skatepark Lips",
        ]),
        13,
        41,
    ),
    level("bullring", "Bullring", LevelKind::Contest, 10, 31),
    level("chopper_drop", "Chopper Drop", LevelKind::Secret, 0, 9),
    level("skate_heaven", "Skate Heaven", LevelKind::Secret, 0, 71),
];

/// Cheats in the game's cheat list order.
const CHEAT_NAMES: [(&str, &str); 17] = [
    ("mcsqueeb", "McSqueeb"),
    ("spider_man", "Spider-Man"),
    ("officer_dick", "Officer Dick"),
    ("skip_to_restart", "Skip to restart"),
    ("kid_mode", "Kid mode"),
    ("perfect_balance", "Perfect balance"),
    ("always_special", "Always special"),
    ("stud_mode", "Stud mode"),
    ("weight", "Weight"),
    ("wireframe", "Wireframe"),
    ("slow_nic", "Slow-nic"),
    ("big_head", "Big head"),
    ("sim_mode", "Sim mode"),
    ("smooth_shading", "Smooth shading"),
    ("moon_physics", "Moon physics"),
    ("disco_mode", "Disco mode"),
    ("level_flip", "Level flip"),
];

const MEDAL_CHOICES: [(&str, i64); 8] = [
    ("None", 0),
    ("Gold", 1),
    ("Silver", 2),
    ("Gold, Silver", 3),
    ("Bronze", 4),
    ("Gold, Bronze", 5),
    ("Silver, Bronze", 6),
    ("Gold, Silver, Bronze", 7),
];

fn word(bytes: &[u8], offset: usize) -> i64 {
    i64::from(u16::from_le_bytes([bytes[offset], bytes[offset + 1]]))
}

fn long(bytes: &[u8], offset: usize) -> i64 {
    i64::from(u32::from_le_bytes(
        bytes[offset..offset + 4].try_into().unwrap(),
    ))
}

fn store(
    offset: usize,
    storage: Storage,
    value: impl Fn(&[u8]) -> i64 + Send + Sync + 'static,
) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset,
            storage,
            mask: None,
        },
        value: ReadValue::new(move |bytes| Ok(value(bytes))),
    }
}

/// Keeps a level's derived bit: "100% goals and cash" needs the other nine goals and every cash
/// icon, and a contest is marked cleared once every cash icon is collected.
fn level_clear_store(record: usize, course: usize) -> Store {
    let goals = record + GOAL_WORDS + course * 2;
    let icons = record + CASH_ICONS + course * 8;
    let all_icons = (1i64 << LEVELS[course].cash_icons) - 1;
    let contest = matches!(LEVELS[course].kind, LevelKind::Contest);
    store(goals, Storage::U16Le, move |bytes| {
        let current = word(bytes, goals);
        let icons_full = word(bytes, icons) == all_icons;
        let (bit, earned) = if contest {
            (CONTEST_CLEARED, icons_full)
        } else {
            (PERFECT_GOAL, icons_full && current & GOAL_BITS == GOAL_BITS)
        };
        if earned {
            current | bit
        } else {
            current & !bit
        }
    })
}

/// The first record byte counts the goals collected over every level.
fn goal_count_store(record: usize) -> Store {
    store(record, Storage::U8, move |bytes| {
        (0..LEVELS.len())
            .map(|course| {
                let goals = word(bytes, record + GOAL_WORDS + course * 2);
                i64::from((goals & (GOAL_BITS | PERFECT_GOAL)).count_ones())
            })
            .sum()
    })
}

fn gold_count_store(record: usize) -> Store {
    store(record + GOLD_COUNT, Storage::U8, move |bytes| {
        LEVELS
            .iter()
            .enumerate()
            .filter(|(course, level)| {
                matches!(level.kind, LevelKind::Contest)
                    && word(bytes, record + GOAL_WORDS + course * 2) & GOLD_MEDAL != 0
            })
            .count() as i64
    })
}

fn money_fields(record: usize, slug: &str, name: &str, fields: &mut Vec<FieldDefinition>) {
    let total = record + CAREER_TOTAL;
    let cash = record + CASH;
    let mut field = catalog_field(
        &format!("career.{slug}.cash"),
        &format!("{name} cash"),
        cash,
        Storage::U32Le,
    )
    .max(MAX_CASH)
    .description("Raising cash above the career total raises the total with it.".into());
    field
        .behavior
        .on_edit
        .push(store(total, Storage::U32Le, move |bytes| {
            long(bytes, total).max(long(bytes, cash))
        }));
    fields.push(field);
    let mut field = catalog_field(
        &format!("career.{slug}.career_total"),
        &format!("{name} career total"),
        total,
        Storage::U32Le,
    )
    .max(MAX_CASH)
    .description("Lowering the total below the cash lowers the cash with it.".into());
    field
        .behavior
        .on_edit
        .push(store(cash, Storage::U32Le, move |bytes| {
            long(bytes, cash).min(long(bytes, total))
        }));
    fields.push(field);
}

fn level_fields(record: usize, slug: &str, name: &str, fields: &mut Vec<FieldDefinition>) {
    for (course, level) in LEVELS.iter().enumerate() {
        let id = format!("career.{slug}.{}", level.id);
        let label = format!("{name} {}", level.name);
        let goals = record + GOAL_WORDS + course * 2;
        match level.kind {
            LevelKind::Goals([fifth, sixth, seventh, eighth]) => {
                let mut field = catalog_field(
                    &format!("{id}.goals"),
                    &format!("{label} goals"),
                    goals,
                    Storage::U16Le,
                )
                .mask(GOAL_BITS as u32)
                .description(format!(
                    "Bit 0 High Score, 1 Pro Score, 2 Sick Score, 3 S-K-A-T-E, 4 {fifth}, \
                     5 {sixth}, 6 and 7 {seventh} / {eighth} (order unconfirmed), 8 Secret Tape."
                ));
                field
                    .behavior
                    .on_edit
                    .extend([level_clear_store(record, course), goal_count_store(record)]);
                fields.push(field);
            }
            LevelKind::Contest => {
                let mut field = catalog_field(
                    &format!("{id}.medals"),
                    &format!("{label} medals"),
                    goals,
                    Storage::U16Le,
                )
                .mask(0x1c00)
                .choices(choices(&MEDAL_CHOICES));
                field.behavior.on_edit.push(gold_count_store(record));
                fields.push(field);
            }
            LevelKind::Secret => continue,
        }
        let mut field = catalog_field(
            &format!("{id}.cash_icons"),
            &format!("{label} cash icons"),
            record + CASH_ICONS + course * 8,
            Storage::U16Le,
        )
        .mask((1 << level.cash_icons) - 1)
        .description(format!(
            "One bit for each of the {} cash icons.",
            level.cash_icons
        ));
        field
            .behavior
            .on_edit
            .push(level_clear_store(record, course));
        if matches!(level.kind, LevelKind::Goals(_)) {
            field.behavior.on_edit.push(goal_count_store(record));
        }
        fields.push(field);
    }
}

fn skater_fields(base: usize, fields: &mut Vec<FieldDefinition>) {
    for (skater, (slug, name)) in SKATERS.into_iter().enumerate() {
        let record = base + RECORDS + skater * RECORD_STRIDE;
        money_fields(record, slug, name, fields);
        for (stat, (stat_id, stat_name)) in STAT_NAMES.into_iter().enumerate() {
            fields.push(
                catalog_field(
                    &format!("career.{slug}.stats.{stat_id}"),
                    &format!("{name} {stat_name}"),
                    record + STATS + stat,
                    Storage::U8,
                )
                .max(10),
            );
        }
        // The decks a skater starts with stay set: the first one, or ten for a created skater.
        let (mask, description) = if CREATED.contains(&skater) {
            (0xf_fc00, "One bit for each of decks 11 to 20.")
        } else {
            (0xfe, "One bit for each of decks 2 to 8.")
        };
        fields.push(
            catalog_field(
                &format!("career.{slug}.decks"),
                &format!("{name} unlocked decks"),
                record + DECKS,
                Storage::U32Le,
            )
            .mask(mask)
            .description(description.into()),
        );
        level_fields(record, slug, name, fields);
    }
}

fn gap_fields(base: usize, fields: &mut Vec<FieldDefinition>) {
    for (course, level) in LEVELS.iter().enumerate() {
        for first in (0..level.gaps).step_by(32) {
            let count = (level.gaps - first).min(32);
            let last = first + count;
            fields.push(
                catalog_field(
                    &format!("gaps.{}.{}_{last}", level.id, first + 1),
                    &format!("{} gaps {} to {last}", level.name, first + 1),
                    base + GAPS + course * GAP_STRIDE + first as usize / 8,
                    Storage::U32Le,
                )
                .mask(u32::MAX >> (32 - count))
                .description("Shared by all skaters; one bit per gap in gap list order.".into()),
            );
        }
    }
}

fn cheat_fields(base: usize, fields: &mut Vec<FieldDefinition>) {
    for (cheat, (slug, name)) in CHEAT_NAMES.into_iter().enumerate() {
        let entry = base + CHEATS + cheat * 4;
        let locked_state = if cheat == WEIGHT_CHEAT {
            DEFAULT_WEIGHT
        } else {
            0
        };
        let mut field = catalog_field(
            &format!("cheats.{slug}"),
            &format!("{name} unlocked"),
            entry,
            Storage::Bool,
        );
        // A locked cheat holds its default state.
        field
            .behavior
            .on_edit
            .push(store(entry + 2, Storage::U8, move |bytes| {
                if bytes[entry] == 0 {
                    locked_state
                } else {
                    i64::from(bytes[entry + 2])
                }
            }));
        fields.push(field);
    }
}

fn created_skater_fields(base: usize, fields: &mut Vec<FieldDefinition>) {
    for index in 0..CREATED.len() {
        let number = index + 1;
        let entry = base + CREATED_SKATERS + index * CREATED_SKATER_STRIDE;
        for (id, label, offset) in [("name", "name", 0), ("hometown", "hometown", 16)] {
            fields.push(
                catalog_field(
                    &format!("career.custom_{number}.{id}"),
                    &format!("Created skater {number} {label}"),
                    entry + offset,
                    Storage::Ascii,
                )
                .length(CREATED_TEXT_LENGTH)
                .text_codec(NAME_CODEC),
            );
        }
    }
}

fn high_score_fields(base: usize, fields: &mut Vec<FieldDefinition>) {
    let skater_choices: Vec<(&str, i64)> = SKATERS
        .iter()
        .zip(0..)
        .map(|((_, name), index)| (*name, index))
        .collect();
    for (course, level) in LEVELS.iter().enumerate() {
        for rank in 0..SCORE_ENTRIES {
            let entry =
                base + HIGH_SCORES + course * SCORE_TABLE_STRIDE + rank * SCORE_ENTRY_STRIDE;
            let id = format!("high_scores.{}.{}", level.id, rank + 1);
            let label = format!("{} high score {}", level.name, rank + 1);
            fields.push(
                catalog_field(
                    &format!("{id}.initials"),
                    &format!("{label} initials"),
                    entry,
                    Storage::Ascii,
                )
                .length(3)
                .text_codec(INITIALS_CODEC)
                .description("Three characters; pad shorter initials with spaces.".into()),
            );
            fields.push(
                catalog_field(
                    &format!("{id}.skater"),
                    &format!("{label} skater"),
                    entry + 3,
                    Storage::U8,
                )
                .choices(choices(&skater_choices)),
            );
            fields.push(
                catalog_field(
                    &format!("{id}.score"),
                    &format!("{label} points"),
                    entry + 4,
                    Storage::U32Le,
                )
                .max(MAX_SCORE)
                .description("A level's scores MUST stay ordered from highest to lowest.".into()),
            );
        }
    }
}

fn edit_check(
    code: &str,
    message: &str,
    assert: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> Check {
    Check {
        when: None,
        assert: Condition::new(move |bytes| Ok(assert(bytes))),
        code: code.into(),
        message: message.into(),
        section_id: None,
        warning: None,
    }
}

fn rules(game: &mut GameDefinition, base: usize) {
    playstation_card::register_check(
        game,
        edit_check(
            "thps2_career_marker",
            "selected block is not a Tony Hawk's Pro Skater 2 career save",
            move |bytes| bytes[base + MARKER..base + MARKER + 4] == CAREER_MARKER,
        ),
    );
    game.runtime.edit_checks.push(edit_check(
        "thps2_high_score_order",
        "each level's high scores must be ordered from highest to lowest",
        move |bytes| {
            (0..LEVELS.len()).all(|course| {
                let table = base + HIGH_SCORES + course * SCORE_TABLE_STRIDE;
                (1..SCORE_ENTRIES).all(|rank| {
                    let score = table + rank * SCORE_ENTRY_STRIDE + 4;
                    long(bytes, score - SCORE_ENTRY_STRIDE) >= long(bytes, score)
                })
            })
        },
    ));
    game.runtime.edit_checks.push(edit_check(
        "thps2_skater_name",
        "a created skater's name cannot be empty",
        move |bytes| {
            (0..CREATED.len())
                .all(|index| bytes[base + CREATED_SKATERS + index * CREATED_SKATER_STRIDE] != 0)
        },
    ));
}

fn profile(region: &str, product: &'static str, block: usize) -> GameDefinition {
    let base = block * BLOCK_SIZE;
    let mut fields = Vec::new();
    skater_fields(base, &mut fields);
    created_skater_fields(base, &mut fields);
    cheat_fields(base, &mut fields);
    gap_fields(base, &mut fields);
    high_score_fields(base, &mut fields);
    let mut game = playstation_card::definition(
        "tony-hawk-s-pro-skater-2",
        "Tony Hawk's Pro Skater 2",
        region,
        product,
        block,
        1,
        fields,
    );
    rules(&mut game, base);
    game
}

fn codecs() -> BTreeMap<String, TextCodec> {
    BTreeMap::from([
        (
            NAME_CODEC.to_string(),
            ascii_name_codec(
                " '-.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
                usize::from(CREATED_TEXT_LENGTH) - 1,
                0,
                true,
                "skater text",
            ),
        ),
        (
            INITIALS_CODEC.to_string(),
            ascii_name_codec(
                " ABCDEFGHIJKLMNOPQRSTUVWXYZ",
                3,
                u32::from(b' '),
                false,
                "initials",
            ),
        ),
    ])
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut games = Vec::new();
    for block in 1..=15 {
        for (region, product) in [("usa", "SLUS-01066"), ("europe", "SLES-02908")] {
            games.push(profile(region, product, block));
        }
    }
    build(games, codecs(), true)
}

#[cfg(test)]
mod tests {
    use super::super::ps1_action_support::{input, lcg_fill};
    use super::*;

    const BLOCK: usize = 2;
    const BASE: usize = BLOCK * BLOCK_SIZE;

    fn handler() -> SchemaSaveHandler {
        build(vec![profile("usa", "SLUS-01066", BLOCK)], codecs(), true).remove(0)
    }

    fn put(bytes: &mut [u8], offset: usize, value: &[u8]) {
        bytes[BASE + offset..BASE + offset + value.len()].copy_from_slice(value);
    }

    /// A card whose career obeys the game's bookkeeping, with noise in every unmapped byte.
    fn template() -> Vec<u8> {
        let mut bytes = playstation_card::fixture("SLUS-01066", BLOCK);
        lcg_fill(&mut bytes[BASE + 0x204..BASE + 0x2000], 0x7495);
        put(&mut bytes, 0x200, &[0x00, 0x28, 0x07, 0x00]);
        for skater in 0..20 {
            let record = 0x204 + skater * 0xe4;
            put(&mut bytes, record, &[0]);
            put(&mut bytes, record + 3, &[0]);
            put(&mut bytes, record + 4, &5000u32.to_le_bytes());
            put(&mut bytes, record + 8, &2000u32.to_le_bytes());
            put(&mut bytes, record + 0x0c, &[0; 20]);
            put(&mut bytes, record + 0x2c, &0x3ffu32.to_le_bytes());
            put(&mut bytes, record + 0x30, &[5; 10]);
            put(&mut bytes, record + 0x3c, &[0; 80]);
        }
        for course in 0..10 {
            for rank in 0..8 {
                let entry = 0x13d4 + course * 64 + rank * 8;
                put(&mut bytes, entry, b"ABC\x01");
                put(
                    &mut bytes,
                    entry + 4,
                    &(9000 - rank as u32 * 100).to_le_bytes(),
                );
            }
        }
        for cheat in 0..17 {
            let state = if cheat == 8 { 100 } else { 0 };
            put(&mut bytes, 0x17a8 + cheat * 4, &[0, 0, state, 0]);
        }
        for skater in 0..4 {
            put(
                &mut bytes,
                0x18bc + skater * 0x80,
                b"Skater B\0\0\0\0\0\0\0\0",
            );
            put(
                &mut bytes,
                0x18cc + skater * 0x80,
                b"Town\0\0\0\0\0\0\0\0\0\0\0\0",
            );
        }
        bytes
    }

    fn apply(source: &[u8], edits: &[(&str, SaveValue)]) -> crate::Result<Vec<u8>> {
        let handler = handler();
        let identity = handler.definitions().remove(0).identity;
        let edits: Vec<SaveEdit> = edits
            .iter()
            .map(|(field, value)| SaveEdit {
                field: (*field).into(),
                value: value.clone(),
            })
            .collect();
        handler
            .apply(
                &input(source.to_vec(), &identity.id),
                &identity,
                &edits,
                false,
            )
            .map(|result| result.bytes.unwrap_or_else(|| source.to_vec()))
    }

    fn parse(bytes: &[u8]) -> Vec<SaveField> {
        let handler = handler();
        let identity = handler.definitions().remove(0).identity;
        handler
            .parse(&input(bytes.to_vec(), &identity.id), &identity)
            .unwrap()
            .fields
    }

    fn value_of(fields: &[SaveField], id: &str) -> SaveValue {
        fields
            .iter()
            .find(|field| field.id == id)
            .unwrap()
            .value
            .clone()
    }

    /// The lowest and highest values a field accepts, and values just past them.
    fn limits(field: &SaveField) -> ([SaveValue; 2], Vec<SaveValue>) {
        let constraints = &field.constraints;
        match &field.value {
            SaveValue::Bool(_) => ([SaveValue::Bool(false), SaveValue::Bool(true)], vec![]),
            SaveValue::Enum(_) => (
                [
                    SaveValue::Enum(constraints.choices[0].clone()),
                    SaveValue::Enum(constraints.choices.last().unwrap().clone()),
                ],
                vec![SaveValue::Enum("raw:999".into())],
            ),
            SaveValue::U32(_) => {
                let max = constraints.max.unwrap();
                let past = u32::try_from(max + 1).map(SaveValue::U32).ok();
                (
                    [SaveValue::U32(0), SaveValue::U32(max as u32)],
                    past.into_iter().collect(),
                )
            }
            SaveValue::Text(_) if field.id.ends_with(".initials") => (
                [SaveValue::Text("A  ".into()), SaveValue::Text("ZZZ".into())],
                vec![
                    SaveValue::Text("A".into()),
                    SaveValue::Text("ABCD".into()),
                    SaveValue::Text("a".into()),
                ],
            ),
            SaveValue::Text(_) => (
                [
                    SaveValue::Text("A".into()),
                    SaveValue::Text("Ralph D'Amato-1".into()),
                ],
                vec![
                    SaveValue::Text("Sixteen letters!".into()),
                    SaveValue::Text("x".repeat(16)),
                ],
            ),
            other => panic!("unexpected value {other:?}"),
        }
    }

    /// The bytes an edit of `id` may change, relative to the save block.
    fn owned_bytes(id: &str, offset: usize) -> Vec<usize> {
        let parts: Vec<&str> = id.split('.').collect();
        let own = |width: usize| (offset..offset + width).collect::<Vec<_>>();
        match parts[0] {
            "gaps" => own(4),
            "cheats" => vec![offset, offset + 2],
            "high_scores" => match parts[3] {
                "initials" => own(3),
                "skater" => own(1),
                _ => own(4),
            },
            _ => {
                let skater = SKATERS.iter().position(|(slug, _)| *slug == parts[1]);
                let record = 0x204 + skater.unwrap() * 0xe4;
                match parts.last().copied().unwrap() {
                    "cash" | "career_total" => (record + 4..record + 12).collect(),
                    "decks" => own(4),
                    "name" | "hometown" => own(16),
                    "goals" | "medals" | "cash_icons" => {
                        let course = LEVELS
                            .iter()
                            .position(|level| level.id == parts[2])
                            .unwrap();
                        let goals = record + 0x0c + course * 2;
                        let mut bytes = own(2);
                        bytes.extend([record, record + 3, goals, goals + 1]);
                        bytes
                    }
                    _ => own(1),
                }
            }
        }
    }

    #[test]
    fn every_field_takes_its_limits_and_preserves_every_other_byte() {
        let template = template();
        let definition = profile("usa", "SLUS-01066", BLOCK);
        let fields = parse(&template);
        assert_eq!(fields.len(), definition.fields.len());
        let handler = handler();
        let identity = handler.definitions().remove(0).identity;
        let source = input(template.clone(), &identity.id);
        for (field, spec) in fields.iter().zip(&definition.fields) {
            assert!(field.editable, "{}", field.id);
            let (accepted, rejected) = limits(field);
            // A score edit at a limit would break its table's order unless it is at the end.
            let ordered = field.id.ends_with(".score");
            let allowed = owned_bytes(&field.id, spec.offset - BASE);
            for value in accepted {
                let edit = SaveEdit {
                    field: field.id.clone(),
                    value: value.clone(),
                };
                let result = handler.apply(&source, &identity, &[edit], false);
                if ordered {
                    let fits = match value {
                        SaveValue::U32(0) => field.id.contains(".8."),
                        _ => field.id.contains(".1."),
                    };
                    assert_eq!(result.is_ok(), fits, "{}", field.id);
                    if !fits {
                        continue;
                    }
                }
                let result = result.unwrap_or_else(|error| panic!("{}: {error}", field.id));
                let after = result.bytes.unwrap_or_else(|| template.clone());
                assert_eq!(value_of(&parse(&after), &field.id), value, "{}", field.id);
                let stray: Vec<usize> = (0..after.len())
                    .filter(|index| {
                        after[*index] != template[*index] && !allowed.contains(&(index - BASE))
                    })
                    .collect();
                assert!(stray.is_empty(), "{}: {stray:x?}", field.id);
            }
            for value in rejected {
                let edit = SaveEdit {
                    field: field.id.clone(),
                    value,
                };
                assert!(
                    handler.apply(&source, &identity, &[edit], false).is_err(),
                    "{}",
                    field.id
                );
            }
        }
    }

    #[test]
    fn rewriting_every_current_value_changes_no_byte() {
        let template = template();
        let fields = parse(&template);
        let edits: Vec<(&str, SaveValue)> = fields
            .iter()
            .map(|field| (field.id.as_str(), field.value.clone()))
            .collect();
        assert_eq!(apply(&template, &edits).unwrap(), template);
    }

    #[test]
    fn edits_use_the_documented_offsets_and_keep_the_linked_values() {
        let template = template();
        let after = apply(
            &template,
            &[
                ("career.tony_hawk.cash", SaveValue::U32(150_000)),
                ("career.tony_hawk.hangar.goals", SaveValue::U32(0x1ff)),
                ("career.tony_hawk.hangar.cash_icons", SaveValue::U32(0xff)),
                (
                    "career.spider_man.marseille.medals",
                    SaveValue::Enum("Gold, Bronze".into()),
                ),
                (
                    "career.spider_man.marseille.cash_icons",
                    SaveValue::U32(0xff),
                ),
                ("career.custom_1.decks", SaveValue::U32(0x3ff)),
                ("cheats.officer_dick", SaveValue::Bool(true)),
                ("gaps.skate_heaven.65_71", SaveValue::U32(0x7f)),
            ],
        )
        .unwrap();
        let block = &after[BASE..];
        assert_eq!(block[0x208..0x20c], 150_000u32.to_le_bytes());
        assert_eq!(block[0x20c..0x210], 150_000u32.to_le_bytes());
        // Nine goals and every icon earn the tenth goal; the record counts all ten.
        assert_eq!(block[0x210..0x212], [0xff, 0x03]);
        assert_eq!(block[0x204], 10);
        let spider = 0x204 + 19 * 0xe4;
        assert_eq!(block[spider + 0x10..spider + 0x12], [0x00, 0x94]);
        assert_eq!(block[spider + 3], 1);
        let custom = 0x204 + 13 * 0xe4;
        assert_eq!(block[custom + 0x2c..custom + 0x30], [0xff, 0xff, 0x0f, 0]);
        assert_eq!(block[0x17b0], 1);
        // Skate Heaven's last seven gaps.
        assert_eq!(block[0x1694 + 9 * 12 + 8], 0x7f);
        // The unlock flags have no field, so no edit touches them.
        assert_eq!(
            block[0x1ac0..0x1ac4],
            template[BASE + 0x1ac0..BASE + 0x1ac4]
        );

        let lowered = apply(
            &after,
            &[("career.tony_hawk.career_total", SaveValue::U32(10))],
        )
        .unwrap();
        assert_eq!(lowered[BASE + 0x20c..BASE + 0x210], 10u32.to_le_bytes());
        let cleared = apply(
            &after,
            &[("career.tony_hawk.hangar.cash_icons", SaveValue::U32(0x7f))],
        )
        .unwrap();
        assert_eq!(cleared[BASE + 0x210..BASE + 0x212], [0xff, 0x01]);
        assert_eq!(cleared[BASE + 0x204], 9);
    }

    #[test]
    fn counts_only_gold_medals() {
        let template = template();
        let after = apply(
            &template,
            &[(
                "career.tony_hawk.bullring.medals",
                SaveValue::Enum("Silver, Bronze".into()),
            )],
        )
        .unwrap();
        assert_eq!(after[BASE + 0x204 + 3], 0);
    }

    #[test]
    fn locking_a_cheat_restores_its_default_state() {
        let mut template = template();
        put(&mut template, 0x17a8 + 8 * 4, &[1, 5, 140, 0]);
        let after = apply(&template, &[("cheats.weight", SaveValue::Bool(false))]).unwrap();
        assert_eq!(after[BASE + 0x17c8..BASE + 0x17cc], [0, 5, 100, 0]);
    }

    #[test]
    fn rejects_edits_that_conflict_with_a_linked_rule() {
        let template = template();
        let conflicts: [&[(&str, SaveValue)]; 2] = [
            &[
                ("career.tony_hawk.career_total", SaveValue::U32(100)),
                ("career.tony_hawk.cash", SaveValue::U32(200)),
            ],
            &[("high_scores.hangar.2.score", SaveValue::U32(9001))],
        ];
        for edits in conflicts {
            assert!(apply(&template, edits).is_err(), "{edits:?}");
        }
        assert!(
            apply(
                &template,
                &[("career.custom_1.name", SaveValue::Text(String::new()))]
            )
            .is_err()
        );
    }

    #[test]
    fn recognizes_only_an_allocated_career_save_of_its_own_product() {
        let template = template();
        assert!(apply(&template, &[]).is_ok());
        let mut park = template.clone();
        put(&mut park, 0x200, &[0x25, 0x4e, 0x00, 0x00]);
        let mut deleted = template.clone();
        deleted[BLOCK * 0x80] = 0xa1;
        deleted[BLOCK * 0x80 + 0x7f] ^= 0x51 ^ 0xa1;
        let other_region = playstation_card::fixture("SLES-02908", BLOCK);
        let mut empty = template.clone();
        empty[BASE + 0x200..BASE + 0x2000].fill(0);
        let cases = [
            ("park save", park),
            ("deleted", deleted),
            ("other region", other_region),
            ("empty block", empty),
            ("short card", template[..0x10000].to_vec()),
        ];
        for (name, bytes) in cases {
            assert!(apply(&bytes, &[]).is_err(), "{name}");
        }
    }
}
