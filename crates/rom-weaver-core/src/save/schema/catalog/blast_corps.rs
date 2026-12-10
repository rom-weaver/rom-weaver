use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use tracing::{debug, trace};

mod flags;
use flags::{FLAG_LEVELS, FlagLevel};

// The cartridge-EEPROM layout, derived-progression rules, clear-time words, and checksum MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/blast-corps/saveEditor
// The same records live in four 0xe00-byte Controller Pak notes, one slot each in note-table order,
// with the 0x100-byte record first. Pak notes expose the record fields, medal edits with their level
// flag words, and checksums; per-level clear and vehicle times are not exposed.
const NAME_CODEC: &str = "blast_corps_name";
const EEPROM_SIZE: usize = 512;
const CHECKSUM_START: usize = 0xfc;
const CHECKSUM_END: usize = 0x100;
const PROGRESSION_BASE: usize = 0x18;
const TIME_BASE: usize = 0x100;
const SLOT_SIZE: usize = 0xe00;
const SLOTS: usize = 4;
const PAK_SAVE_FORMAT: &str = "n64_controller_pak_32k";
const NOTE_SIZE: usize = SLOT_SIZE * SLOTS;
const FLAGS_BASE: usize = 0x880;
const FLAG_BLOCK_SIZE: usize = 0x40;
const FLAG_WORDS: usize = 11;
const REGIONS: [(&str, &str, &str); 2] = [
    ("europe-usa", "Europe and USA", "NBCE"),
    ("japan", "Japan", "NBCJ"),
];
const SCIENTISTS: usize = 0x90;
const GLOBAL_PROGRESSION: usize = 0x91;
const RANK: usize = 0xc;
const POINTS: usize = 0xa;
const TIME_ATTACK_UNLOCKED: u8 = 0xb;
const TIME_CHECKSUM_KEY: u16 = 0x55aa;
const TIME_UNSET: i64 = 0xffff_ffff;
const NEW_SLOT_MARKER: &[u8] = b"NEW ";
const SHUTTLE_CLEAR: usize = 0x32;
const MOON: usize = 0x28;
const HIDDEN: u8 = 0xf;

struct Level {
    index: usize,
    kind: u8,
    communication_points: u8,
    /// Levels with a Controller Pak flag block use the main-level medal list, including "Path Cleared".
    main: bool,
    name: &'static str,
}

const fn level(
    index: usize,
    (kind, communication_points): (u8, u8),
    main: bool,
    name: &'static str,
) -> Level {
    Level {
        index,
        kind,
        communication_points,
        main,
        name,
    }
}

const LEVELS: [Level; 60] = [
    level(0x00, (0, 0), true, "Simian Acres"),
    level(0x01, (2, 0), true, "Angel City"),
    level(0x02, (1, 2), true, "Outland Farm"),
    level(0x03, (0, 2), true, "Blackridge Works"),
    level(0x04, (2, 0), true, "Glory Crossing"),
    level(0x05, (1, 1), true, "Shuttle Gully"),
    level(0x06, (3, 0), false, "Salvage Wharf"),
    level(0x07, (3, 0), false, "Skyfall"),
    level(0x08, (3, 0), false, "Twilight Foundry"),
    level(0x09, (2, 2), true, "Crystal Rift"),
    level(0x0a, (0, 2), true, "Argent Towers"),
    level(0x0b, (3, 0), false, "Skerries"),
    level(0x0c, (2, 0), true, "Diamond Sands"),
    level(0x0d, (1, 1), true, "Ebony Coast"),
    level(0x0e, (2, 1), true, "Oyster Harbour"),
    level(0x0f, (0, 2), true, "Carrick Point"),
    level(0x10, (0, 2), true, "Havoc District"),
    level(0x11, (1, 0), true, "Ironstone Mine"),
    level(0x12, (1, 1), true, "Beeton Tracks"),
    level(0x13, (3, 0), false, "J-Bomb"),
    level(0x14, (3, 0), false, "Jade Plateau"),
    level(0x15, (3, 0), false, "Marine Quarter"),
    level(0x16, (3, 1), false, "Cooter Creek"),
    level(0x17, (3, 0), false, "Gibbon's Gate"),
    level(0x18, (3, 0), false, "Baboon Catacomb"),
    level(0x19, (3, 0), false, "Sleek Streets"),
    level(0x1a, (2, 0), true, "Obsidian Mile"),
    level(0x1b, (3, 1), false, "Corvine Bluff"),
    level(0x1c, (3, 0), false, "Sideswipe"),
    level(0x1d, (1, 2), true, "Echo Marches"),
    level(0x1e, (3, 0), false, "Kipling Plant"),
    level(0x1f, (3, 0), false, "Falchion Field"),
    level(0x20, (3, 0), false, "Morgan Hall"),
    level(0x21, (1, 1), true, "Tempest City"),
    level(0x22, (3, 0), false, "Orion Plaza"),
    level(0x23, (3, 0), false, "Glander's Ranch"),
    level(0x24, (3, 1), false, "Dagger Pass"),
    level(0x25, (3, 1), false, "Geode Square"),
    level(0x26, (HIDDEN, 0), true, "Shuttle Island"),
    level(0x27, (3, 0), false, "Mica Park"),
    level(0x28, (4, 0), false, "Moon"),
    level(0x29, (3, 0), false, "Cobalt Quarry"),
    level(0x2a, (3, 0), false, "Moraine Chase"),
    level(0x2b, (4, 0), false, "Mercury"),
    level(0x2c, (4, 0), false, "Venus"),
    level(0x2d, (4, 0), false, "Mars"),
    level(0x2e, (4, 0), false, "Neptune"),
    level(0x2f, (HIDDEN, 0), true, "Introduction"),
    level(0x30, (3, 0), false, "Silver Junction"),
    level(0x31, (HIDDEN, 0), true, "Ending"),
    level(SHUTTLE_CLEAR, (4, 0), true, "Shuttle Clear"),
    level(0x33, (3, 0), false, "Dark Heartland"),
    level(0x34, (3, 1), false, "Magma Peak"),
    level(0x35, (3, 0), false, "Thunderfist"),
    level(0x36, (3, 1), false, "Saline Watch"),
    level(0x37, (3, 0), false, "Backlash"),
    level(0x38, (3, 0), false, "Bison Ridge"),
    level(0x39, (2, 0), true, "Ember Hamlet"),
    level(0x3a, (1, 0), true, "Cromlech Court"),
    level(0x3b, (3, 1), false, "Lizard Island"),
];

impl Level {
    fn is_hidden(&self) -> bool {
        self.kind == HIDDEN
    }
    fn progression_offset(&self) -> usize {
        PROGRESSION_BASE + self.index
    }
    fn time_offset(&self) -> usize {
        TIME_BASE + self.index * 4
    }
    fn id(&self) -> String {
        self.name
            .to_lowercase()
            .chars()
            .map(|character| {
                if character.is_ascii_alphanumeric() {
                    character
                } else {
                    '_'
                }
            })
            .collect()
    }
}

/// CRC-8 (polynomial `0x85`, zero init, no reflection) of one 32-byte chunk.
fn crc8(chunk: &[u8]) -> u8 {
    chunk.iter().fold(0u8, |mut crc, byte| {
        crc ^= byte;
        for _ in 0..8 {
            crc = if crc & 0x80 != 0 {
                (crc << 1) ^ 0x85
            } else {
                crc << 1
            };
        }
        crc
    })
}

/// Sums the CRC-8 of each 32-byte chunk of a block (a multiple of 32 bytes).
/// Chunk number modulo four picks one of four byte lanes.
/// The stored checksum word in the block's last four bytes counts as zero.
fn block_checksum(block: &[u8]) -> u32 {
    let mut data = block.to_vec();
    let end = data.len();
    data[end - 4..].fill(0);
    let mut lanes = [0u8; 4];
    for (chunk, data) in data.chunks(32).enumerate() {
        lanes[chunk % 4] = lanes[chunk % 4].wrapping_add(crc8(data));
    }
    let checksum = u32::from_be_bytes(lanes);
    trace!(checksum, "computed Blast Corps save checksum");
    checksum
}

/// The checksum of the 0x100-byte record at the start of `bytes`.
fn checksum(bytes: &[u8]) -> u32 {
    block_checksum(&bytes[..CHECKSUM_END])
}

fn stored_checksum(bytes: &[u8]) -> u32 {
    u32::from_be_bytes([bytes[0xfc], bytes[0xfd], bytes[0xfe], bytes[0xff]])
}

fn is_cleared(progression: u8) -> bool {
    !matches!(progression, 0 | 8)
}

/// Values the game derives from the level medals, scientists, and Time Attack unlock.
struct Derived {
    progression: u8,
    rank: u8,
    points: u16,
    introduction: u8,
    ending: u8,
    shuttle_island: u8,
}

/// Per-medal-grade level counts the derived values are computed from.
#[derive(Default)]
struct Tally {
    cleared: [u32; 4],
    medals: [u32; 4],
    earth_medals: [u32; 4],
}

fn tally_levels(bytes: &[u8]) -> Tally {
    let mut tally = Tally::default();
    for level in &LEVELS {
        let progression = bytes[level.progression_offset()];
        if level.kind <= 2 && (1..=5).contains(&progression) {
            tally.cleared[usize::from(level.kind)] += 1;
        }
        if level.index == SHUTTLE_CLEAR && (1..=5).contains(&progression) {
            tally.cleared[3] += 1;
        }
        if (1..=4).contains(&progression) {
            let slot = usize::from(progression) - 1;
            if level.kind != 4 || level.index == SHUTTLE_CLEAR {
                tally.earth_medals[slot] += 1;
            }
            tally.medals[slot] += 1;
        }
    }
    tally
}

fn derive_progression(bytes: &[u8], tally: &Tally, time_attack: bool) -> u8 {
    let Tally {
        cleared,
        medals,
        earth_medals,
    } = tally;
    if time_attack {
        return match (medals[2] + medals[3], medals[3]) {
            (57, 57) => 0xd,
            (57, _) => 0xc,
            _ => 0xb,
        };
    }
    let moon_cleared = (1..=5).contains(&bytes[PROGRESSION_BASE + MOON]);
    let stages = [
        cleared[0] == 5,
        cleared[1] == 8,
        cleared[2] == 7,
        bytes[SCIENTISTS].count_ones() == 6,
        cleared[3] == 1,
        moon_cleared,
        earth_medals[2] + earth_medals[3] == 52,
        medals[2] + medals[3] == 57,
    ];
    // Each stage only counts when every earlier one is met; the scientists stage skips value 5.
    let reached = stages.iter().take_while(|met| **met).count();
    match reached {
        0..=3 => reached as u8 + 1,
        _ => reached as u8 + 2,
    }
}

fn derive_points(tally: &Tally, time_attack: bool) -> u32 {
    let medals = &tally.medals;
    let total_cleared: u32 = tally.cleared.iter().sum();
    let mut points = total_cleared * 3 * if time_attack { 2 } else { 1 };
    points += medals[0] + medals[1] * 2 + medals[2] * 3 + medals[3] * 4;
    if points == 354 {
        points = 360;
    }
    points
}

fn derive(bytes: &[u8]) -> Derived {
    let tally = tally_levels(bytes);
    let time_attack = bytes[GLOBAL_PROGRESSION] >= TIME_ATTACK_UNLOCKED;
    let progression = derive_progression(bytes, &tally, time_attack);
    let points = derive_points(&tally, time_attack);
    let flag = |met: bool| if met { 5 } else { 0 };
    Derived {
        progression,
        rank: (points / 12) as u8,
        points: points as u16,
        introduction: 5,
        ending: flag(progression >= 5),
        shuttle_island: flag(progression >= 7),
    }
}

/// Inputs of [`derive`] that an edit can change; the derived bytes are rewritten only then.
fn derived_inputs_changed(original: &[u8], bytes: &[u8]) -> bool {
    let range = PROGRESSION_BASE..PROGRESSION_BASE + LEVELS.len();
    original[SCIENTISTS] != bytes[SCIENTISTS]
        || (original[GLOBAL_PROGRESSION] >= TIME_ATTACK_UNLOCKED)
            != (bytes[GLOBAL_PROGRESSION] >= TIME_ATTACK_UNLOCKED)
        || original[range.clone()] != bytes[range]
}

/// Recomputes a value derived from the record at `base` when one of its inputs changed.
fn derived_store(base: usize, offset: usize, storage: Storage, pick: fn(&Derived) -> i64) -> Store {
    let scalar = Scalar {
        offset: base + offset,
        storage,
        mask: None,
    };
    let current = scalar.clone();
    Store {
        when: None,
        destination: scalar,
        value: ReadValue::with_original(move |original, bytes| {
            if derived_inputs_changed(&original[base..], &bytes[base..]) {
                Ok(pick(&derive(&bytes[base..])))
            } else {
                current.read(original)
            }
        }),
    }
}

/// Medal changes flip the clear time between "no time" and zero.
/// An unchanged medal state keeps the stored time.
fn time_transition_store(level: &Level) -> Store {
    let progression = level.progression_offset();
    let destination = Scalar {
        offset: level.time_offset(),
        storage: Storage::U32Be,
        mask: None,
    };
    let current = destination.clone();
    Store {
        when: None,
        destination,
        value: ReadValue::with_original(move |original, bytes| {
            Ok(
                match (
                    is_cleared(original[progression]),
                    is_cleared(bytes[progression]),
                ) {
                    (false, true) => i64::from(TIME_CHECKSUM_KEY),
                    (true, false) => TIME_UNSET,
                    _ => current.read(bytes)?,
                },
            )
        }),
    }
}

fn bit_field(id: &str, label: &str, offset: usize, bit: u8) -> FieldDefinition {
    catalog_field(id, label, offset, Storage::Bit).bit(bit)
}

fn general_fields(base: usize) -> Vec<FieldDefinition> {
    let current_level: Vec<(&str, i64)> = LEVELS
        .iter()
        .filter(|level| !level.is_hidden())
        .map(|level| (level.name, level.index as i64))
        .collect();
    let mut time_attack = catalog_field(
        "time_attack",
        "Time Attack",
        base + GLOBAL_PROGRESSION,
        Storage::U8,
    )
    .choices(choices(&[("locked", 0), ("unlocked", 1)]))
    .min(0)
    .max(1);
    // The unlock is stored as the global progression value; writing 0 or 1 is converted before
    // the derived progression is recomputed.
    time_attack.behavior.read = Some(ReadValue::new(move |bytes| {
        Ok(i64::from(
            bytes[base + GLOBAL_PROGRESSION] >= TIME_ATTACK_UNLOCKED,
        ))
    }));
    time_attack.behavior.on_edit = vec![Store {
        when: None,
        destination: Scalar {
            offset: base + GLOBAL_PROGRESSION,
            storage: Storage::U8,
            mask: None,
        },
        value: ReadValue::new(move |bytes| {
            Ok(if bytes[base + GLOBAL_PROGRESSION] == 1 {
                i64::from(TIME_ATTACK_UNLOCKED)
            } else {
                0
            })
        }),
    }];
    let name_length = 7;
    let mut fields = vec![
        catalog_field("name", "Name", base, Storage::Ascii)
            .length(name_length)
            .editable(true)
            .text_codec(NAME_CODEC)
            .presentation(
                field::Presentation::new(0, 0)
                    .text_length(name_length)
                    .step(None)
                    .encoding(Some(NAME_CODEC)),
            ),
        time_attack,
        catalog_field("money", "Money", base + 0x14, Storage::U32Be)
            .min(0)
            .max(999_999_999),
        catalog_field("current_level", "Current level", base + 0x8, Storage::U8)
            .choices(choices(&current_level)),
    ];
    for (bit, id, label) in [
        (0, "argent_towers", "Argent Towers"),
        (1, "ironstone_mine", "Ironstone Mine"),
        (2, "tempest_city", "Tempest City"),
        (3, "oyster_harbour", "Oyster Harbour"),
        (4, "ebony_coast", "Ebony Coast"),
        (5, "glory_crossing", "Glory Crossing"),
    ] {
        fields.push(bit_field(
            &format!("scientist.{id}"),
            &format!("{label} scientist rescued"),
            base + SCIENTISTS,
            bit,
        ));
    }
    for (offset, bit, id, label) in [
        (0x13, 1, "sideswipe", "Sideswipe"),
        (0x13, 2, "thunderfist", "Thunderfist"),
        (0x13, 3, "skyfall", "Skyfall"),
        (0x13, 4, "ramdozer", "Ramdozer"),
        (0x13, 5, "backlash", "Backlash"),
        (0x12, 0, "american_car", "American Car"),
        (0x12, 1, "j_bomb", "J-Bomb"),
        (0x12, 2, "ballista", "Ballista"),
        (0x12, 5, "police_car", "Police Car"),
        (0x12, 6, "van", "Van"),
        (0x12, 7, "racecar", "Racecar"),
        (0x11, 0, "cyclone_suit", "Cyclone Suit"),
    ] {
        fields.push(bit_field(
            &format!("vehicle.{id}"),
            &format!("{label} unlocked"),
            base + offset,
            bit,
        ));
    }
    fields
}

/// The medal and communication-point fields of a level in the record at `base`.
fn level_fields(level: &Level, base: usize) -> Vec<FieldDefinition> {
    let id = level.id();
    let progression_offset = base + level.progression_offset();
    let mut medals = vec![
        ("none", 0),
        ("bronze", 1),
        ("silver", 2),
        ("gold", 3),
        ("platinum", 4),
    ];
    if level.main {
        medals.push(("path_cleared", 5));
    }
    // The game stores 8 for a level that has not been cleared yet; it reads as no medal.
    let mut progression = catalog_field(
        &format!("{id}.progression"),
        &format!("{} progression", level.name),
        progression_offset,
        Storage::U8,
    )
    .choices(choices(&medals))
    .min(0)
    .max(medals.len() as i64 - 1);
    progression.behavior.read = Some(ReadValue::new(move |bytes| {
        Ok(i64::from(if is_cleared(bytes[progression_offset]) {
            bytes[progression_offset]
        } else {
            0
        }))
    }));
    let mut fields = vec![progression];
    if level.communication_points > 0 {
        let points: &[(&str, i64)] = if level.communication_points == 1 {
            &[("none", 0), ("activated", 1)]
        } else {
            &[("none", 0), ("point_1", 1), ("point_2", 2), ("both", 3)]
        };
        fields.push(
            catalog_field(
                &format!("{id}.communication_points"),
                &format!("{} communication points", level.name),
                base + 0x54 + level.index,
                Storage::U8,
            )
            .choices(choices(points))
            .min(0)
            .max(points.len() as i64 - 1),
        );
    }
    fields
}

/// The EEPROM clear time of a level, stored with its own checksum word.
fn clear_time_field(level: &Level) -> FieldDefinition {
    let id = level.id();
    let progression_offset = level.progression_offset();
    let time_offset = level.time_offset();
    let mut time = catalog_field(
        &format!("{id}.clear_time"),
        &format!("{} clear time in tenths of a second", level.name),
        time_offset,
        Storage::U16Be,
    )
    .min(0)
    .max(0xfffe);
    time.behavior.present_when = Some(Condition::new(move |bytes| {
        Ok(is_cleared(bytes[progression_offset]))
    }));
    time.behavior.on_edit = vec![Store {
        when: None,
        destination: Scalar {
            offset: time_offset + 2,
            storage: Storage::U16Be,
            mask: None,
        },
        value: ReadValue::new(move |bytes| {
            Ok(i64::from(
                u16::from_be_bytes([bytes[time_offset], bytes[time_offset + 1]])
                    ^ TIME_CHECKSUM_KEY,
            ))
        }),
    }];
    time
}

/// Stores that keep the values derived from the record at `base` in step with its inputs.
fn derived_stores(base: usize) -> Vec<Store> {
    vec![
        derived_store(base, GLOBAL_PROGRESSION, Storage::U8, |derived| {
            i64::from(derived.progression)
        }),
        derived_store(base, RANK, Storage::U8, |derived| i64::from(derived.rank)),
        derived_store(base, POINTS, Storage::U16Be, |derived| {
            i64::from(derived.points)
        }),
        derived_store(base, PROGRESSION_BASE + 0x2f, Storage::U8, |derived| {
            i64::from(derived.introduction)
        }),
        derived_store(base, PROGRESSION_BASE + 0x31, Storage::U8, |derived| {
            i64::from(derived.ending)
        }),
        derived_store(base, PROGRESSION_BASE + 0x26, Storage::U8, |derived| {
            i64::from(derived.shuttle_island)
        }),
    ]
}

fn record_checksum_store(base: usize) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset: base + CHECKSUM_START,
            storage: Storage::U32Be,
            mask: None,
        },
        value: ReadValue::new(move |bytes| Ok(i64::from(checksum(&bytes[base..])))),
    }
}

fn after_edit_stores() -> Vec<Store> {
    let mut stores = derived_stores(0);
    stores.extend(
        LEVELS
            .iter()
            .filter(|level| !level.is_hidden())
            .map(time_transition_store),
    );
    stores.push(record_checksum_store(0));
    stores
}

/// The flag words the game stores for a medal state; `None` for a value it never writes.
fn flag_words(level: &FlagLevel, progression: u8) -> Option<[u32; FLAG_WORDS]> {
    match progression {
        0 => Some([0; FLAG_WORDS]),
        1..=3 => Some(level.words[usize::from(progression)]),
        4 => Some(level.words[3]),
        5 => Some(level.words[0]),
        _ => None,
    }
}

fn flag_block_start(base: usize, level: &FlagLevel) -> usize {
    base + FLAGS_BASE + level.flag_index * FLAG_BLOCK_SIZE
}

/// Rewrites a level's flag words from its medal state, as the game does when the medal changes.
fn flag_stores(base: usize, level: &'static FlagLevel) -> Vec<Store> {
    let progression = base + PROGRESSION_BASE + level.level;
    (0..FLAG_WORDS)
        .map(|word| {
            let destination = Scalar {
                offset: flag_block_start(base, level) + word * 4,
                storage: Storage::U32Be,
                mask: None,
            };
            let current = destination.clone();
            Store {
                when: None,
                destination,
                value: ReadValue::new(move |bytes| match flag_words(level, bytes[progression]) {
                    Some(words) => Ok(i64::from(words[word])),
                    None => current.read(bytes),
                }),
            }
        })
        .collect()
}

/// Repairs the checksum of a level's flag block when an edit changed the block.
fn flag_checksum_store(base: usize, level: &FlagLevel) -> Store {
    let start = flag_block_start(base, level);
    let end = start + FLAG_BLOCK_SIZE;
    let destination = Scalar {
        offset: end - 4,
        storage: Storage::U32Be,
        mask: None,
    };
    let current = destination.clone();
    Store {
        when: None,
        destination,
        value: ReadValue::with_original(move |original, bytes| {
            if original[start..end] == bytes[start..end] {
                current.read(bytes)
            } else {
                Ok(i64::from(block_checksum(&bytes[start..end])))
            }
        }),
    }
}

fn slot_game(region: &(&str, &str, &str), slot: usize) -> GameDefinition {
    let (region_id, region_name, serial) = region;
    let base = slot * SLOT_SIZE;
    let mut fields = general_fields(base);
    for level in LEVELS.iter().filter(|level| !level.is_hidden()) {
        let mut level_fields = level_fields(level, base);
        if let Some(flags) = FLAG_LEVELS.iter().find(|flags| flags.level == level.index) {
            level_fields[0].behavior.on_edit = flag_stores(base, flags);
        }
        fields.extend(level_fields);
    }
    let check = Check {
        when: None,
        assert: Condition::new(move |bytes| {
            Ok(stored_checksum(&bytes[base..]) == checksum(&bytes[base..]))
        }),
        code: "blast_corps_checksum".into(),
        message: "the Blast Corps checksum is invalid".into(),
        section_id: None,
        warning: None,
    };
    let new_slot = Check {
        when: None,
        assert: Condition::new(move |bytes| Ok(!bytes[base..].starts_with(NEW_SLOT_MARKER))),
        code: "blast_corps_new_slot".into(),
        message: "the Blast Corps save has not been written by the game yet".into(),
        section_id: None,
        warning: None,
    };
    let mut after_edit = derived_stores(base);
    after_edit.extend(
        FLAG_LEVELS
            .iter()
            .map(|level| flag_checksum_store(base, level)),
    );
    after_edit.push(record_checksum_store(base));
    GameDefinition {
        fields,
        description: "Edits name, money, vehicles, scientists, Time Attack, level medals, and communication points of one slot in a Controller Pak or its four slot notes joined into a raw image; level flag words, progression, rank, points, and checksums are recomputed. Per-level times are unsupported. Requires a game-made template.".into(),
        runtime: runtime::Runtime {
 verifies_checksums: true,
            require_selection: true,
            recognition: Some(runtime::Recognition {
                checks: vec![check.clone()],
                reasons: vec![SaveRecognitionReason::ChecksumValid],
                confidence: SaveRecognitionConfidence::High,
                incomplete_confidence: None,
                selected_reason: true,
                empty_top_level_reasons: false,
            }),
            checks: vec![check, new_slot],
            after_edit,
            controller_pak: Some((*serial).into()),
            controller_pak_slots: Some(runtime::PakSlots {
                note_size: SLOT_SIZE,
                skip_other_sizes: false,
            }),
            save_format: Some(PAK_SAVE_FORMAT.into()),
            ..Default::default()
        },
        ..GameDefinition::new(
            format!("blast-corps-controller-pak-{region_id}-slot-{}", slot + 1),
            format!("Blast Corps (Controller Pak note, {region_name}, Slot {})", slot + 1),
            "nintendo-64".into(),
            NOTE_SIZE,
        )
    }
}

pub(in crate::save) fn controller_pak_schemas() -> Vec<SchemaSaveHandler> {
    let games: Vec<GameDefinition> = REGIONS
        .iter()
        .flat_map(|region| (0..SLOTS).map(move |slot| slot_game(region, slot)))
        .collect();
    debug!(
        games = games.len(),
        "built Blast Corps Controller Pak schemas"
    );
    // The note serial and record checksums identify the game, so a pak is recognized unselected.
    build(games, name_codecs(), false)
}

fn name_codecs() -> BTreeMap<String, text::TextCodec> {
    BTreeMap::from([(
        NAME_CODEC.to_string(),
        ascii_name_codec(
            "./1234ABCDEFGHIJKLMNOPQRSTUVWXYZ",
            7,
            0,
            true,
            "player name",
        ),
    )])
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut fields = general_fields(0);
    for level in LEVELS.iter().filter(|level| !level.is_hidden()) {
        fields.extend(level_fields(level, 0));
        fields.push(clear_time_field(level));
    }
    debug!(fields = fields.len(), "built Blast Corps save fields");
    let check = Check {
        when: None,
        assert: Condition::new(|bytes| Ok(stored_checksum(bytes) == checksum(bytes))),
        code: "blast_corps_checksum".into(),
        message: "the Blast Corps checksum is invalid".into(),
        section_id: None,
        warning: None,
    };
    let new_slot = Check {
        when: None,
        assert: Condition::new(|bytes| Ok(!bytes.starts_with(NEW_SLOT_MARKER))),
        code: "blast_corps_new_slot".into(),
        message: "the Blast Corps save has not been written by the game yet".into(),
        section_id: None,
        warning: None,
    };
    let game = GameDefinition {
        fields,
        description: "Edits name, money, vehicles, scientists, Time Attack, level medals, communication points, and clear times in 512-byte EEPROM; progression, rank, points, and clear-time words are recomputed. Controller Pak notes are unsupported. Requires a game-made template.".into(),
        runtime: runtime::Runtime {
 verifies_checksums: true,
            require_selection: true,
            recognition: Some(runtime::Recognition {
                checks: vec![check.clone()],
                reasons: vec![SaveRecognitionReason::ChecksumValid],
                confidence: SaveRecognitionConfidence::High,
                incomplete_confidence: None,
                selected_reason: true,
                empty_top_level_reasons: false,
            }),
            checks: vec![check, new_slot],
            after_edit: after_edit_stores(),
            save_format: Some("n64_eeprom_512".into()),
            save_format_name: Some("Nintendo 64 EEPROM 4 Kbit".into()),
            ..Default::default()
        },
        ..GameDefinition::new("blast-corps".into(), "Blast Corps".into(), "nintendo-64".into(), EEPROM_SIZE)
    };
    build(vec![game], name_codecs(), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Shifts the 8 bits of `byte` into the checksum register.
    fn feed_byte(mut int: u32, byte: u8) -> u32 {
        for bit in (0..8).rev() {
            let xor = if int & 0x80 != 0 { 0x85 } else { 0 };
            int = ((int << 1 | u32::from((byte >> bit) & 1)) ^ xor) & 0xff;
        }
        int
    }

    /// One checksum lane: 0x20 data bytes, then a zero byte.
    fn lane_register(chunk: &[u8]) -> u8 {
        let int = chunk.iter().fold(0u32, |int, &byte| feed_byte(int, byte));
        feed_byte(int, 0) as u8
    }

    /// Bit-serial port of the source's checksum loop, which shifts each data bit into the register.
    fn upstream_checksum(bytes: &[u8]) -> u32 {
        let mut data = bytes[..0x100].to_vec();
        data[0xfc..].fill(0);
        let mut lanes = [0u8; 4];
        for (chunk, bytes) in data.chunks(0x20).enumerate() {
            let lane = &mut lanes[chunk % 4];
            *lane = lane.wrapping_add(lane_register(bytes));
        }
        u32::from_be_bytes(lanes)
    }

    fn seal(bytes: &mut [u8]) {
        let sum = upstream_checksum(bytes);
        bytes[0xfc..0x100].copy_from_slice(&sum.to_be_bytes());
    }

    fn fixture() -> Vec<u8> {
        let mut bytes = vec![0; 512];
        bytes[..5].copy_from_slice(b"BLAST");
        bytes[GLOBAL_PROGRESSION] = 1;
        bytes[0x14..0x18].copy_from_slice(&1000u32.to_be_bytes());
        bytes[TIME_BASE..TIME_BASE + 0x3c * 4].fill(0xff);
        seal(&mut bytes);
        bytes
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("blast-corps".into()),
            rom_sha1: None,
        }
    }

    fn edit(id: &str, value: SaveValue) -> SaveEdit {
        SaveEdit {
            field: id.into(),
            value,
        }
    }

    fn apply(bytes: Vec<u8>, edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = schemas().remove(0);
        let identity = handler.definitions().remove(0).identity;
        handler
            .apply(&input(bytes), &identity, edits, false)
            .map(|result| result.bytes)
    }

    fn field_value(bytes: Vec<u8>, id: &str) -> SaveValue {
        let handler = schemas().remove(0);
        let identity = handler.definitions().remove(0).identity;
        handler
            .parse(&input(bytes), &identity)
            .unwrap()
            .fields
            .into_iter()
            .find(|field| field.id == id)
            .unwrap_or_else(|| panic!("missing field {id}"))
            .value
    }

    #[test]
    fn checksum_matches_the_bit_serial_source_for_every_byte_value() {
        for value in 0..=255u8 {
            let mut bytes = vec![value; 512];
            bytes[0x40] = !value;
            assert_eq!(checksum(&bytes), upstream_checksum(&bytes));
        }
    }

    #[test]
    fn loads_fields_and_keeps_unedited_bytes_identical() {
        assert_eq!(
            field_value(fixture(), "name"),
            SaveValue::Text("BLAST".into())
        );
        assert_eq!(field_value(fixture(), "money"), SaveValue::U32(1000));
        assert_eq!(
            field_value(fixture(), "time_attack"),
            SaveValue::Enum("locked".into())
        );
        assert_eq!(
            field_value(fixture(), "simian_acres.progression"),
            SaveValue::Enum("none".into())
        );
        assert!(apply(fixture(), &[]).unwrap().is_none());
    }

    #[test]
    fn plain_edits_repair_the_checksum_and_round_trip() {
        let mut expected = fixture();
        expected[..7].copy_from_slice(b"A.1Z\0\0\0");
        expected[0x14..0x18].copy_from_slice(&999_999_999u32.to_be_bytes());
        expected[SCIENTISTS] |= 1 << 2;
        expected[0x13] |= 1 << 4;
        expected[0x54 + 2] = 3;
        expected[PROGRESSION_BASE + 0x2f] = 5;
        seal(&mut expected);
        let edits = [
            edit("name", SaveValue::Text("A.1Z".into())),
            edit("money", SaveValue::U32(999_999_999)),
            edit("scientist.tempest_city", SaveValue::Bool(true)),
            edit("vehicle.ramdozer", SaveValue::Bool(true)),
            edit(
                "outland_farm.communication_points",
                SaveValue::Enum("both".into()),
            ),
        ];
        // The scientist edit also rewrites the derived Introduction level progression.
        let bytes = apply(fixture(), &edits).unwrap().unwrap();
        assert_eq!(bytes, expected);
        assert_eq!(
            field_value(bytes.clone(), "money"),
            SaveValue::U32(999_999_999)
        );
        assert_eq!(field_value(bytes, "name"), SaveValue::Text("A.1Z".into()));
    }

    #[test]
    fn clearing_a_level_recomputes_progression_and_starts_its_clear_time() {
        let bytes = apply(
            fixture(),
            &[edit(
                "simian_acres.progression",
                SaveValue::Enum("bronze".into()),
            )],
        )
        .unwrap()
        .unwrap();
        let mut expected = fixture();
        expected[PROGRESSION_BASE] = 1;
        // One easy level cleared: 3 points for the clear plus 1 for the bronze medal.
        expected[POINTS..POINTS + 2].copy_from_slice(&4u16.to_be_bytes());
        expected[PROGRESSION_BASE + 0x2f] = 5;
        expected[TIME_BASE..TIME_BASE + 4].copy_from_slice(&[0, 0, 0x55, 0xaa]);
        seal(&mut expected);
        assert_eq!(bytes, expected);

        let timed = apply(
            bytes.clone(),
            &[edit("simian_acres.clear_time", SaveValue::U32(0x0123))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            &timed[TIME_BASE..TIME_BASE + 4],
            &[0x01, 0x23, 0x01 ^ 0x55, 0x23 ^ 0xaa]
        );
        assert_eq!(upstream_checksum(&timed), stored_checksum(&timed));

        let cleared_again = apply(
            timed,
            &[edit(
                "simian_acres.progression",
                SaveValue::Enum("none".into()),
            )],
        )
        .unwrap()
        .unwrap();
        assert_eq!(&cleared_again[TIME_BASE..TIME_BASE + 4], &[0xff; 4]);
        assert_eq!(&cleared_again[POINTS..POINTS + 2], &[0, 0]);
    }

    #[test]
    fn clear_time_requires_a_cleared_level() {
        assert!(
            apply(
                fixture(),
                &[edit("simian_acres.clear_time", SaveValue::U32(5))]
            )
            .is_err()
        );
    }

    #[test]
    fn time_attack_unlock_derives_progression_and_scales_points() {
        let unlocked = apply(
            fixture(),
            &[edit("time_attack", SaveValue::Enum("unlocked".into()))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(unlocked[GLOBAL_PROGRESSION], TIME_ATTACK_UNLOCKED);
        assert_eq!(
            field_value(unlocked.clone(), "time_attack"),
            SaveValue::Enum("unlocked".into())
        );
        let locked = apply(
            unlocked,
            &[edit("time_attack", SaveValue::Enum("locked".into()))],
        )
        .unwrap()
        .unwrap();
        let mut expected = fixture();
        expected[PROGRESSION_BASE + 0x2f] = 5;
        seal(&mut expected);
        assert_eq!(locked, expected);
    }

    #[test]
    fn unchanged_time_attack_state_keeps_global_progression() {
        for (stored, state) in [(6, "locked"), (0xd, "unlocked")] {
            let mut bytes = fixture();
            bytes[GLOBAL_PROGRESSION] = stored;
            seal(&mut bytes);
            let edited = apply(
                bytes,
                &[
                    edit("money", SaveValue::U32(2000)),
                    edit("time_attack", SaveValue::Enum(state.into())),
                ],
            )
            .unwrap()
            .unwrap();
            assert_eq!(edited[GLOBAL_PROGRESSION], stored, "{state}");
        }
    }

    #[test]
    fn earlier_stages_gate_later_progression_values() {
        let mut bytes = fixture();
        for level in LEVELS.iter().filter(|level| level.kind == 0) {
            bytes[level.progression_offset()] = 1;
        }
        bytes[SCIENTISTS] = 0x3f;
        assert_eq!(derive(&bytes).progression, 2);
        for level in LEVELS.iter().filter(|level| level.kind == 1) {
            bytes[level.progression_offset()] = 1;
        }
        assert_eq!(derive(&bytes).progression, 3);
        for level in LEVELS.iter().filter(|level| level.kind == 2) {
            bytes[level.progression_offset()] = 1;
        }
        assert_eq!(derive(&bytes).progression, 6);
        bytes[PROGRESSION_BASE + SHUTTLE_CLEAR] = 1;
        assert_eq!(derive(&bytes).progression, 7);
        bytes[PROGRESSION_BASE + MOON] = 1;
        assert_eq!(derive(&bytes).progression, 8);
        assert_eq!(derive(&bytes).shuttle_island, 5);
    }

    #[test]
    fn wrong_size_garbage_and_new_slots_are_rejected() {
        let edits = [edit("money", SaveValue::U32(1))];
        assert!(apply(vec![0x55; 512], &edits).is_err());
        assert!(apply(fixture()[..511].to_vec(), &edits).is_err());
        assert!(apply([fixture(), vec![0; 1]].concat(), &edits).is_err());
        let mut corrupt = fixture();
        corrupt[0x20] ^= 1;
        assert!(apply(corrupt, &edits).is_err());
        let mut fresh = fixture();
        fresh[..4].copy_from_slice(NEW_SLOT_MARKER);
        seal(&mut fresh);
        assert!(apply(fresh, &edits).is_err());
        assert!(apply(fixture(), &[edit("name", SaveValue::Text("lower".into()))]).is_err());
    }

    // Controller Pak profiles.

    const GOLD_SIMIAN_ACRES_WORDS: [u32; 11] = [
        0x0fff0f00, 0x1ff0fff0, 0x03ffffff, 0x78007fff, 0xfff8000f, 0x07ffff81, 0xffffffff,
        0xffffffff, 0xffffffff, 0xf0000000, 0x00000000,
    ];

    /// Same lane sum as the record checksum, over one block whose last word is the checksum.
    fn upstream_block_checksum(block: &[u8]) -> u32 {
        let mut data = block.to_vec();
        let end = data.len();
        data[end - 4..].fill(0);
        let mut lanes = [0u8; 4];
        for (chunk, bytes) in data.chunks(0x20).enumerate() {
            let lane = &mut lanes[chunk % 4];
            *lane = lane.wrapping_add(lane_register(bytes));
        }
        u32::from_be_bytes(lanes)
    }

    fn seal_slot(note: &mut [u8], slot: usize) {
        let base = slot * SLOT_SIZE;
        let sum = upstream_checksum(&note[base..]);
        note[base + 0xfc..base + 0x100].copy_from_slice(&sum.to_be_bytes());
    }

    fn pak_note() -> Vec<u8> {
        let mut note: Vec<u8> = (0..NOTE_SIZE).map(|index| (index * 3 + 7) as u8).collect();
        for slot in 0..SLOTS {
            let base = slot * SLOT_SIZE;
            note[base..base + 0x100].fill(0);
            note[base..base + 5].copy_from_slice(b"BLAST");
            note[base + GLOBAL_PROGRESSION] = 1;
            note[base + 0x14..base + 0x18].copy_from_slice(&1000u32.to_be_bytes());
            seal_slot(&mut note, slot);
        }
        note
    }

    /// A pak with one fragmented note per slot, as the game writes them.
    fn pak_with(serial: &str, note: &[u8]) -> Vec<u8> {
        use crate::save::schema::controller_pak::{ControllerPakNote, test_support::pak};
        let pages_per_slot = SLOT_SIZE / 0x100;
        let chains: Vec<Vec<usize>> = (0..SLOTS)
            .map(|slot| {
                let first = 5 + slot * pages_per_slot;
                (first..first + pages_per_slot).rev().collect()
            })
            .collect();
        let notes: Vec<(&str, &[usize])> = chains
            .iter()
            .map(|chain| (serial, chain.as_slice()))
            .collect();
        let empty = pak(&notes);
        let found = ControllerPakNote::find_all(&empty, serial).expect("the pak lists the notes");
        ControllerPakNote::write_all(&found, &empty, note).unwrap()
    }

    /// The slot notes of a pak joined in note-table order.
    fn note_of(pak: &[u8], serial: &str) -> Vec<u8> {
        use crate::save::schema::controller_pak::ControllerPakNote;
        ControllerPakNote::find_all(pak, serial)
            .expect("the pak lists the notes")
            .iter()
            .flat_map(|note| note.read(pak))
            .collect()
    }

    /// `region` 0 is Europe and USA, 1 is Japan.
    fn pak_handler(region: usize, slot: usize) -> SchemaSaveHandler {
        controller_pak_schemas().remove(region * SLOTS + slot)
    }

    fn pak_apply(
        region: usize,
        slot: usize,
        bytes: &[u8],
        edits: &[SaveEdit],
    ) -> Result<Option<Vec<u8>>> {
        let handler = pak_handler(region, slot);
        let identity = handler.definitions().remove(0).identity;
        let input = SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        handler
            .apply(&input, &identity, edits, false)
            .map(|result| result.bytes)
    }

    #[test]
    fn pak_profiles_cover_both_regions_with_four_slots() {
        let ids: Vec<_> = controller_pak_schemas()
            .iter()
            .map(|handler| handler.definitions().remove(0).identity.id)
            .collect();
        let expected: Vec<String> = ["europe-usa", "japan"]
            .iter()
            .flat_map(|region| {
                (1..=4).map(move |slot| format!("blast-corps-controller-pak-{region}-slot-{slot}"))
            })
            .collect();
        assert_eq!(ids, expected);
        assert_eq!(schemas().len(), 1, "the EEPROM profile is unchanged");
    }

    #[test]
    fn pak_plain_edits_round_trip_and_repair_the_slot_checksum() {
        for (region, serial) in [(0, "NBCE"), (1, "NBCJ")] {
            for slot in 0..SLOTS {
                let base = slot * SLOT_SIZE;
                let note = pak_note();
                let pak = pak_with(serial, &note);
                let edits = [
                    edit("money", SaveValue::U32(999_999_999)),
                    edit("scientist.argent_towers", SaveValue::Bool(true)),
                    edit("vehicle.ramdozer", SaveValue::Bool(true)),
                    edit("time_attack", SaveValue::Enum("unlocked".into())),
                ];
                let output = pak_apply(region, slot, &pak, &edits).unwrap().unwrap();
                let mut expected = note.clone();
                expected[base + 0x14..base + 0x18].copy_from_slice(&999_999_999u32.to_be_bytes());
                expected[base + SCIENTISTS] |= 1;
                expected[base + 0x13] |= 1 << 4;
                expected[base + GLOBAL_PROGRESSION] = 0xb;
                expected[base + PROGRESSION_BASE + 0x2f] = 5;
                // Time Attack counts as past the ending and the shuttle stages.
                expected[base + PROGRESSION_BASE + 0x31] = 5;
                expected[base + PROGRESSION_BASE + 0x26] = 5;
                seal_slot(&mut expected, slot);
                assert_eq!(
                    note_of(&output, serial),
                    expected,
                    "region {region} slot {slot}"
                );
                assert_eq!(output, pak_with(serial, &expected));
                assert_eq!(
                    pak_apply(region, slot, &note, &edits).unwrap().unwrap(),
                    expected,
                    "a raw note image edits the same bytes"
                );
            }
        }
    }

    #[test]
    fn pak_medal_edit_rewrites_level_flags_and_their_checksum() {
        let base = SLOT_SIZE;
        let note = pak_note();
        let pak = pak_with("NBCE", &note);
        let gold = [edit(
            "simian_acres.progression",
            SaveValue::Enum("gold".into()),
        )];
        let output = note_of(&pak_apply(0, 1, &pak, &gold).unwrap().unwrap(), "NBCE");
        let mut expected = note.clone();
        expected[base + PROGRESSION_BASE] = 3;
        // One cleared level is worth 3 points and a gold medal 3 more.
        expected[base + 0xa..base + 0xc].copy_from_slice(&6u16.to_be_bytes());
        expected[base + PROGRESSION_BASE + 0x2f] = 5;
        let flags = base + FLAGS_BASE;
        for (word, value) in GOLD_SIMIAN_ACRES_WORDS.iter().enumerate() {
            expected[flags + word * 4..flags + word * 4 + 4].copy_from_slice(&value.to_be_bytes());
        }
        let block_sum = upstream_block_checksum(&expected[flags..flags + 0x40]);
        expected[flags + 0x3c..flags + 0x40].copy_from_slice(&block_sum.to_be_bytes());
        seal_slot(&mut expected, 1);
        assert_eq!(output, expected);

        let back = [edit(
            "simian_acres.progression",
            SaveValue::Enum("none".into()),
        )];
        let cleared = pak_apply(0, 1, &pak_with("NBCE", &output), &back)
            .unwrap()
            .unwrap();
        let cleared = note_of(&cleared, "NBCE");
        assert_eq!(
            cleared[flags..flags + FLAG_WORDS * 4],
            [0u8; FLAG_WORDS * 4]
        );
        assert_eq!(
            cleared[flags + 0x3c..flags + 0x40],
            upstream_block_checksum(&cleared[flags..flags + 0x40]).to_be_bytes()
        );
        assert_eq!(cleared[base + PROGRESSION_BASE], 0);
    }

    #[test]
    fn pak_no_op_keeps_every_byte_and_exposes_no_pak_clear_times() {
        let pak = pak_with("NBCE", &pak_note());
        assert!(pak_apply(0, 0, &pak, &[]).unwrap().is_none());
        let handler = pak_handler(0, 0);
        let identity = handler.definitions().remove(0).identity;
        let input = SaveDetectionInput {
            bytes: pak,
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        let fields = handler.parse(&input, &identity).unwrap().fields;
        assert!(
            fields
                .iter()
                .any(|field| field.id == "simian_acres.progression")
        );
        assert!(
            fields
                .iter()
                .all(|field| !field.id.ends_with(".clear_time"))
        );
    }

    #[test]
    fn pak_rejects_bad_checksum_new_slot_wrong_size_and_other_region() {
        let edits = [edit("money", SaveValue::U32(5))];
        let mut corrupt = pak_note();
        corrupt[SLOT_SIZE + 2] ^= 1;
        assert!(pak_apply(0, 1, &pak_with("NBCE", &corrupt), &edits).is_err());
        let mut fresh = pak_note();
        fresh[2 * SLOT_SIZE..2 * SLOT_SIZE + 4].copy_from_slice(NEW_SLOT_MARKER);
        seal_slot(&mut fresh, 2);
        assert!(pak_apply(0, 2, &pak_with("NBCE", &fresh), &edits).is_err());
        assert!(pak_apply(0, 0, &pak_note()[..NOTE_SIZE - 0x100], &edits).is_err());
        assert!(pak_apply(1, 0, &pak_with("NBCE", &pak_note()), &edits).is_err());
    }
}
