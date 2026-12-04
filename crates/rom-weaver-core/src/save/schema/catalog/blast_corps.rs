use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use tracing::{debug, trace};

// The cartridge-EEPROM layout, derived-progression rules, clear-time words, and checksum MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/blast-corps/saveEditor
// The same records can live in Controller Pak notes, which have no schema container, so only the 512-byte EEPROM is exposed.
const NAME_CODEC: &str = "blast_corps_name";
const EEPROM_SIZE: usize = 512;
const CHECKSUM_START: usize = 0xfc;
const CHECKSUM_END: usize = 0x100;
const PROGRESSION_BASE: usize = 0x18;
const TIME_BASE: usize = 0x100;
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

/// Builds a level from its index, `(kind, communication points)`, main-level flag, and name.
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

/// Sums the CRC-8 of each 32-byte chunk of the first 0x100 bytes into four byte lanes (chunk
/// number modulo four), with the stored checksum word read as zero.
fn checksum(bytes: &[u8]) -> u32 {
    let mut data = [0u8; CHECKSUM_END];
    data.copy_from_slice(&bytes[..CHECKSUM_END]);
    data[CHECKSUM_START..].fill(0);
    let mut lanes = [0u8; 4];
    for (chunk, data) in data.chunks(32).enumerate() {
        lanes[chunk % 4] = lanes[chunk % 4].wrapping_add(crc8(data));
    }
    let checksum = u32::from_be_bytes(lanes);
    trace!(checksum, "computed Blast Corps save checksum");
    checksum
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

fn derive(bytes: &[u8]) -> Derived {
    let mut cleared = [0u32; 4];
    let mut medals = [0u32; 4];
    let mut earth_medals = [0u32; 4];
    let scientists = bytes[SCIENTISTS].count_ones();
    let time_attack = bytes[GLOBAL_PROGRESSION] >= TIME_ATTACK_UNLOCKED;
    for level in &LEVELS {
        let progression = bytes[level.progression_offset()];
        if level.kind <= 2 && (1..=5).contains(&progression) {
            cleared[usize::from(level.kind)] += 1;
        }
        if level.index == SHUTTLE_CLEAR && (1..=5).contains(&progression) {
            cleared[3] += 1;
        }
        if (1..=4).contains(&progression) {
            let slot = usize::from(progression) - 1;
            if level.kind != 4 || level.index == SHUTTLE_CLEAR {
                earth_medals[slot] += 1;
            }
            medals[slot] += 1;
        }
    }
    let progression = if time_attack {
        match (medals[2] + medals[3], medals[3]) {
            (57, 57) => 0xd,
            (57, _) => 0xc,
            _ => 0xb,
        }
    } else {
        let moon_cleared = (1..=5).contains(&bytes[PROGRESSION_BASE + MOON]);
        let stages = [
            cleared[0] == 5,
            cleared[1] == 8,
            cleared[2] == 7,
            scientists == 6,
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
    };
    let total_cleared: u32 = cleared.iter().sum();
    let mut points = total_cleared * 3 * if time_attack { 2 } else { 1 };
    points += medals[0] + medals[1] * 2 + medals[2] * 3 + medals[3] * 4;
    if points == 354 {
        points = 360;
    }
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

fn derived_store(offset: usize, storage: Storage, pick: fn(&Derived) -> i64) -> Store {
    let scalar = Scalar {
        offset,
        storage,
        mask: None,
    };
    let current = scalar.clone();
    Store {
        when: None,
        destination: scalar,
        value: ReadValue::with_original(move |original, bytes| {
            if derived_inputs_changed(original, bytes) {
                Ok(pick(&derive(bytes)))
            } else {
                current.read(bytes)
            }
        }),
    }
}

/// A clear time switches between the "no time" word and a zero time as the level's medal is
/// obtained or removed; an unchanged medal state keeps the stored time.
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

fn general_fields() -> Vec<FieldDefinition> {
    let current_level: Vec<(&str, i64)> = LEVELS
        .iter()
        .filter(|level| !level.is_hidden())
        .map(|level| (level.name, level.index as i64))
        .collect();
    let mut time_attack = catalog_field(
        "time_attack",
        "Time Attack",
        GLOBAL_PROGRESSION,
        Storage::U8,
    )
    .choices(choices(&[("locked", 0), ("unlocked", 1)]))
    .min(0)
    .max(1);
    // The unlock is stored as the global progression value; writing 0 or 1 is converted before
    // the derived progression is recomputed.
    time_attack.behavior.read = Some(ReadValue::new(|bytes| {
        Ok(i64::from(bytes[GLOBAL_PROGRESSION] >= TIME_ATTACK_UNLOCKED))
    }));
    time_attack.behavior.on_edit = vec![Store {
        when: None,
        destination: Scalar {
            offset: GLOBAL_PROGRESSION,
            storage: Storage::U8,
            mask: None,
        },
        value: ReadValue::new(|bytes| {
            Ok(if bytes[GLOBAL_PROGRESSION] == 1 {
                i64::from(TIME_ATTACK_UNLOCKED)
            } else {
                0
            })
        }),
    }];
    let name_length = 7;
    let mut fields = vec![
        catalog_field("name", "Name", 0, Storage::Ascii)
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
        catalog_field("money", "Money", 0x14, Storage::U32Be)
            .min(0)
            .max(999_999_999),
        catalog_field("current_level", "Current level", 0x8, Storage::U8)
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
            SCIENTISTS,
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
            offset,
            bit,
        ));
    }
    fields
}

fn level_fields(level: &Level) -> Vec<FieldDefinition> {
    let id = level.id();
    let progression_offset = level.progression_offset();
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
                0x54 + level.index,
                Storage::U8,
            )
            .choices(choices(points))
            .min(0)
            .max(points.len() as i64 - 1),
        );
    }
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
    fields.push(time);
    fields
}

/// Puts back the stored global progression when an edit's Time Attack write leaves the unlock
/// state unchanged; the `on_edit` conversion of the written 0 or 1 cannot see the original byte.
fn unchanged_unlock_store() -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset: GLOBAL_PROGRESSION,
            storage: Storage::U8,
            mask: None,
        },
        value: ReadValue::with_original(|original, bytes| {
            let unlocked = |bytes: &[u8]| bytes[GLOBAL_PROGRESSION] >= TIME_ATTACK_UNLOCKED;
            let kept = if unlocked(original) == unlocked(bytes) {
                original
            } else {
                bytes
            };
            Ok(i64::from(kept[GLOBAL_PROGRESSION]))
        }),
    }
}

fn after_edit_stores() -> Vec<Store> {
    let mut stores = vec![
        unchanged_unlock_store(),
        derived_store(GLOBAL_PROGRESSION, Storage::U8, |derived| {
            i64::from(derived.progression)
        }),
        derived_store(RANK, Storage::U8, |derived| i64::from(derived.rank)),
        derived_store(POINTS, Storage::U16Be, |derived| i64::from(derived.points)),
        derived_store(PROGRESSION_BASE + 0x2f, Storage::U8, |derived| {
            i64::from(derived.introduction)
        }),
        derived_store(PROGRESSION_BASE + 0x31, Storage::U8, |derived| {
            i64::from(derived.ending)
        }),
        derived_store(PROGRESSION_BASE + 0x26, Storage::U8, |derived| {
            i64::from(derived.shuttle_island)
        }),
    ];
    stores.extend(
        LEVELS
            .iter()
            .filter(|level| !level.is_hidden())
            .map(time_transition_store),
    );
    stores.push(Store {
        when: None,
        destination: Scalar {
            offset: CHECKSUM_START,
            storage: Storage::U32Be,
            mask: None,
        },
        value: ReadValue::new(|bytes| Ok(i64::from(checksum(bytes)))),
    });
    stores
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut fields = general_fields();
    for level in LEVELS.iter().filter(|level| !level.is_hidden()) {
        fields.extend(level_fields(level));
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
    let codecs = BTreeMap::from([(
        NAME_CODEC.to_string(),
        ascii_name_codec(
            "./1234ABCDEFGHIJKLMNOPQRSTUVWXYZ",
            7,
            0,
            true,
            "player name",
        ),
    )]);
    build(vec![game], codecs, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Shifts one data byte (or 8 zero bits when `byte` is `None`) into the checksum register.
    fn feed_byte(mut int: u32, byte: Option<u8>) -> u32 {
        for bit in (0..8).rev() {
            let xor = if int & 0x80 != 0 { 0x85 } else { 0 };
            int = ((int << 1 | byte.map_or(0, |byte| u32::from((byte >> bit) & 1))) ^ xor) & 0xff;
        }
        int
    }

    /// One checksum lane: 0x20 data bytes starting at `offset`, then a zero byte.
    fn lane_register(data: &[u8], offset: &mut usize) -> u8 {
        let mut int = 0u32;
        for _ in 0..0x20 {
            int = feed_byte(int, Some(data[*offset]));
            *offset += 1;
        }
        feed_byte(int, None) as u8
    }

    /// Bit-serial port of the source's checksum loop, which shifts each data bit into the register.
    fn upstream_checksum(bytes: &[u8]) -> u32 {
        let mut data = bytes[..0x100].to_vec();
        data[0xfc..].fill(0);
        let mut lanes = [0u8; 4];
        let mut offset = 0;
        for _ in (0..0x100).step_by(0x80) {
            for lane in &mut lanes {
                *lane = lane.wrapping_add(lane_register(&data, &mut offset));
            }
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
}
