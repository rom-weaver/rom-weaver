use super::rules::{Condition, ReadValue, Scalar, Store};
use super::slot_mask::SlotMask;
use super::*;

// The note layout, record encodings, linked race, challenge, and vehicle writes, and the per-note byte obfuscation MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/micro-machines-64-turbo/saveEditor
// Each slot is its own Controller Pak note. Bytes `0x200..0x710` are offset by the key "IAIN".
// The schema reads up to three notes with the serial as consecutive slots and removes the offset before reading fields.
// The template defines no checksum or signature, so a raw image of the right size cannot be told from other data and needs the game selected. The filename and the hidden saved markers are not exposed.
const SLOTS: usize = 3;
const SLOT_SIZE: usize = 0x800;
const SAVE_SIZE: usize = SLOTS * SLOT_SIZE;
const SAVE_FORMAT: &str = "n64_controller_pak_32k";
const MASKED_RANGE: std::ops::Range<usize> = 0x200..0x710;
const MASK_KEY: [u8; 4] = [0x49, 0x41, 0x49, 0x4e];
const CHARACTER: usize = 0x20a;
const RACES: usize = 0x568;
const WINS: usize = 0x56a;
const CARS: usize = 0x56c;
const CHALLENGE_PROGRESSION: usize = 0x572;
const TIME_TRIAL_PROGRESSION: usize = 0x573;
const HEAD_TO_HEAD_PROGRESSION: usize = 0x574;
const RACE_FIRST_BYTE: usize = 0x575;
const CHALLENGE_FLAGS: usize = RACE_FIRST_BYTE + 0x1d;
const CHALLENGE_RESULT_MASK: u32 = 0x03;
const CHALLENGE_NONE: u8 = 3;
const HEAD_TO_HEAD_BIT: u8 = 4;
const TIME_TRIAL_BIT: u8 = 2;
const VEHICLE_LEVEL: usize = 0x59a;
const VEHICLE_STRIDE: usize = 0xc;
const STAT_COUNT: usize = 8;
const UNSET_TIME_STORED: i64 = 0x7fff_ffff;
/// 99:59:59.99 in hundredths of a second, the largest value the template's hour, second, and millisecond parts can form.
const MAX_TIME: i64 = 35_999_999;

// Time offset, vehicle offset, id, label.
const RECORDS: [(usize, usize, &str, &str); 4] = [
    (0x20c, 0x4bc, "time_trial_1_lap", "Time Trial, 1 lap"),
    (0x2b8, 0x4e7, "time_trial_3_laps", "Time Trial, 3 laps"),
    (0x364, 0x512, "test_drive_1_lap", "Test Drive, 1 lap"),
    (0x410, 0x53d, "test_drive_3_laps", "Test Drive, 3 laps"),
];

const CHARACTERS: [(&str, i64); 8] = [
    ("Spider", 0),
    ("Jethro", 1),
    ("Walter", 2),
    ("Cherry", 3),
    ("Dwayne", 4),
    ("Jade", 5),
    ("Chen", 6),
    ("Bonnie", 7),
];
const PROGRESSIONS: [(&str, i64); 6] = [
    ("Beginners", 1),
    ("Tricky", 2),
    ("Difficult", 3),
    ("Advanced", 4),
    ("Masters", 5),
    ("Rock Hard", 6),
];
const RACE_RESULTS: [(&str, i64); 3] = [("Gold", 0), ("Silver", 1), ("-", 3)];

const REGIONS: [(&str, &str, &str); 2] = [("europe", "Europe", "NV3P"), ("usa", "USA", "NV3E")];

const COURSES: [&str; 43] = [
    "Cheesy Jumps",
    "Destruction Dirtbox",
    "Swerve Shot",
    "Stinky Sinks",
    "Pebble Dash",
    "Vindaloo Drive-Thru",
    "Calculator Risk",
    "Cereal Killer",
    "Beware of the Dog",
    "Rack 'n Roll",
    "Pulling Power",
    "Bikini Blazer",
    "Baguette Balance",
    "Trucker's Luck",
    "Breakfast at Cherry's",
    "Toad Rage",
    "Right on Cue",
    "Interesting Voyage",
    "Beached Buggies",
    "The Main Course",
    "Text Book Manoeuver",
    "Super Bowl",
    "Snail Trail",
    "Pot Luck",
    "Formula X",
    "Bucket and Speed",
    "Tanks Alot",
    "Must Try Harder",
    "Hair of the Dog",
    "Splash 'n Dash",
    "Love Triangle",
    "Bio-Hazard",
    "Sand Blaster",
    "Fast Food",
    "Learning Curves",
    "Wipeup",
    "Pond Life",
    "Periodic Park",
    "Dunes of Hazard",
    "School Rulez",
    "Brake-Fast Bends",
    "Crash and Fern",
    "Chemical Warfare",
];
const DIFFICULTIES: [(&str, usize); 6] = [
    ("Beginners", 4),
    ("Tricky", 5),
    ("Difficult", 5),
    ("Advanced", 5),
    ("Masters", 5),
    ("Rock Hard", 5),
];
// Index, name, then the stats in storage order from the level byte: acceleration, top speed, grip, drift control, handling, reversing speed, control loss, balance.
const VEHICLES: [(i64, &str, [u8; 8]); 31] = [
    (
        0,
        "Dune Buggy",
        [0x42, 0x49, 0x24, 0x23, 0x33, 0x22, 0x32, 0x28],
    ),
    (
        1,
        "Locust",
        [0x46, 0x37, 0x1b, 0x18, 0x34, 0x20, 0x32, 0x2d],
    ),
    (
        2,
        "Flying Wedge",
        [0x5a, 0x64, 0x50, 0x35, 0x3b, 0x2a, 0x20, 0x0a],
    ),
    (
        3,
        "Surf Wagon",
        [0x24, 0x28, 0x14, 0x11, 0x26, 0x14, 0x3c, 0x46],
    ),
    (
        4,
        "60s F1",
        [0x4e, 0x4f, 0x32, 0x1e, 0x3a, 0x21, 0x32, 0x0a],
    ),
    (
        5,
        "Hovercraft",
        [0x20, 0x28, 0x0a, 0x09, 0x20, 0x11, 0x19, 0x00],
    ),
    (
        6,
        "Speedboat",
        [0x24, 0x2b, 0x19, 0x12, 0x2a, 0x12, 0x2b, 0x00],
    ),
    (
        7,
        "Tester Roadster",
        [0x56, 0x61, 0x48, 0x2e, 0x37, 0x27, 0x21, 0x0a],
    ),
    (8, "Cor!", [0x3c, 0x5b, 0x41, 0x29, 0x33, 0x24, 0x28, 0x14]),
    (9, "Rig", [0x28, 0x39, 0x1e, 0x1b, 0x26, 0x15, 0x3c, 0x28]),
    (
        10,
        "Night Boat",
        [0x3c, 0x41, 0x2d, 0x2d, 0x34, 0x1a, 0x36, 0x00],
    ),
    (11, "F1", [0x66, 0x6d, 0x5b, 0x34, 0x3e, 0x31, 0x1b, 0x00]),
    (
        12,
        "Emergency",
        [0x4e, 0x51, 0x3c, 0x29, 0x36, 0x1e, 0x2b, 0x0f],
    ),
    (
        13,
        "Super Snail",
        [0x20, 0x24, 0x11, 0x10, 0x20, 0x13, 0x3c, 0x50],
    ),
    (14, "Tank", [0x2c, 0x2d, 0x37, 0x1c, 0x23, 0x1c, 0x38, 0x0a]),
    (15, "APC", [0x1e, 0x23, 0x32, 0x17, 0x1b, 0x17, 0x48, 0x00]),
    (
        16,
        "Willys",
        [0x30, 0x2d, 0x1e, 0x1c, 0x2c, 0x1a, 0x3c, 0x14],
    ),
    (17, "Duck", [0x1e, 0x28, 0x26, 0x17, 0x18, 0x16, 0x48, 0x0a]),
    (
        18,
        "Micro",
        [0x3a, 0x32, 0x1e, 0x18, 0x28, 0x20, 0x38, 0x14],
    ),
    (
        19,
        "Peace Wagon",
        [0x22, 0x27, 0x17, 0x14, 0x1a, 0x15, 0x3c, 0x14],
    ),
    (
        20,
        "Dumpster",
        [0x1e, 0x1e, 0x19, 0x16, 0x14, 0x13, 0x49, 0x00],
    ),
    (
        21,
        "Barbarian",
        [0x28, 0x31, 0x22, 0x19, 0x22, 0x1c, 0x3c, 0x14],
    ),
    (
        22,
        "Jam Jar",
        [0x46, 0x43, 0x23, 0x26, 0x2e, 0x1e, 0x21, 0x1e],
    ),
    (
        23,
        "Hot Rod",
        [0x56, 0x56, 0x2d, 0x21, 0x46, 0x1e, 0x2e, 0x0f],
    ),
    (
        24,
        "Conemasters",
        [0x28, 0x20, 0x11, 0x0f, 0x18, 0x14, 0x38, 0x28],
    ),
    (
        25,
        "GT Racer",
        [0x2e, 0x2d, 0x14, 0x13, 0x24, 0x16, 0x42, 0x28],
    ),
    (
        26,
        "Beamer",
        [0x46, 0x46, 0x37, 0x28, 0x2e, 0x21, 0x30, 0x0a],
    ),
    (
        27,
        "Rattler",
        [0x50, 0x56, 0x32, 0x2c, 0x32, 0x24, 0x30, 0x0f],
    ),
    (
        28,
        "Ultra",
        [0x64, 0x6e, 0x5f, 0x39, 0x3a, 0x32, 0x17, 0x00],
    ),
    (29, "ADV", [0x64, 0x67, 0x4b, 0x35, 0x42, 0x30, 0x1a, 0x0a]),
    (
        30,
        "Extreme",
        [0x5a, 0x64, 0x4b, 0x33, 0x3c, 0x2e, 0x21, 0x00],
    ),
];

fn slug(name: &str) -> String {
    let mut slug = String::new();
    for character in name.chars().filter(|character| *character != '\'') {
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
        } else if !slug.ends_with('_') {
            slug.push('_');
        }
    }
    slug.trim_matches('_').to_owned()
}

fn scalar(offset: usize, storage: Storage) -> Scalar {
    Scalar {
        offset,
        storage,
        mask: None,
    }
}

fn race_offset(difficulty: usize, race: usize) -> usize {
    let earlier: usize = DIFFICULTIES[..difficulty]
        .iter()
        .map(|(_, courses)| courses)
        .sum();
    RACE_FIRST_BYTE + earlier + race
}

fn vehicle_level_offset(vehicle: usize) -> usize {
    VEHICLE_LEVEL + vehicle * VEHICLE_STRIDE
}

fn cleared_difficulty(bytes: &[u8], base: usize, difficulty: usize) -> bool {
    (0..DIFFICULTIES[difficulty].1).all(|race| {
        bytes[base + race_offset(difficulty, race)] & CHALLENGE_RESULT_MASK as u8 != CHALLENGE_NONE
    })
}

fn owned_vehicles(bytes: &[u8], base: usize) -> i64 {
    (0..VEHICLES.len())
        .filter(|vehicle| bytes[base + vehicle_level_offset(*vehicle)] > 0)
        .count() as i64
}

/// A race flag also sets the bit above it.
fn linked_bit_store(base: usize, offset: usize, bit: u8) -> Store {
    Store {
        when: None,
        destination: Scalar {
            mask: Some(1 << (bit + 1)),
            ..scalar(base + offset, Storage::U8)
        },
        value: ReadValue::new(move |bytes| Ok(i64::from(bytes[base + offset] >> bit & 1))),
    }
}

/// A difficulty is cleared when none of its courses is still unplayed. Two difficulties share each flag byte.
fn challenge_stores(base: usize) -> Vec<Store> {
    (0..DIFFICULTIES.len())
        .map(|difficulty| {
            let (mask, cleared) = if difficulty % 2 == 0 {
                (0x07, 0x07)
            } else {
                (0xf8, 0x1f)
            };
            Store {
                when: None,
                destination: Scalar {
                    mask: Some(mask),
                    ..scalar(base + CHALLENGE_FLAGS + difficulty / 2, Storage::U8)
                },
                value: ReadValue::new(move |bytes| {
                    Ok(if cleared_difficulty(bytes, base, difficulty) {
                        cleared
                    } else {
                        0
                    })
                }),
            }
        })
        .collect()
}

/// A time of zero is stored as the unset marker.
fn unset_time_store(base: usize, offset: usize) -> Store {
    Store {
        when: None,
        destination: scalar(base + offset, Storage::U32Be),
        value: ReadValue::new(move |bytes| {
            Ok(match scalar(base + offset, Storage::U32Be).read(bytes)? {
                0 => UNSET_TIME_STORED,
                time => time,
            })
        }),
    }
}

/// Buying a vehicle (level 0 to more) loads its stock stats and selling it clears them.
fn vehicle_stat_store(base: usize, vehicle: usize, stat: usize) -> Store {
    let level = base + vehicle_level_offset(vehicle);
    let offset = level + 1 + stat;
    let stock = i64::from(VEHICLES[vehicle].2[stat]);
    Store {
        when: None,
        destination: scalar(offset, Storage::U8),
        value: ReadValue::with_original(move |original, bytes| {
            Ok(match (original[level], bytes[level]) {
                (0, bought) if bought > 0 => stock,
                (owned, 0) if owned > 0 => 0,
                _ => i64::from(bytes[offset]),
            })
        }),
    }
}

/// The owned vehicle count follows level edits and is left alone otherwise.
fn owned_count_store(base: usize) -> Store {
    Store {
        when: None,
        destination: scalar(base + CARS, Storage::U16Be),
        value: ReadValue::with_original(move |original, bytes| {
            if owned_vehicles(original, base) == owned_vehicles(bytes, base) {
                scalar(base + CARS, Storage::U16Be).read(bytes)
            } else {
                Ok(owned_vehicles(bytes, base))
            }
        }),
    }
}

struct Slot {
    slot: OccupiedSlot,
}

impl Slot {
    fn general_fields(&self) -> Vec<FieldDefinition> {
        vec![
            self.slot
                .choice("character", "Character", CHARACTER, &CHARACTERS),
            self.slot
                .field("cars", "Vehicles owned", (CARS, Storage::U16Be))
                .editable(false),
            self.slot.field("races", "Races", (RACES, Storage::U16Be)),
            self.slot.field("wins", "Wins", (WINS, Storage::U16Be)),
        ]
    }

    fn progression_fields(&self) -> Vec<FieldDefinition> {
        let base = self.slot.base;
        let mut fields = Vec::new();
        for (kind, label, progression, bit) in [
            (
                "head_to_head",
                "Head-to-Head",
                HEAD_TO_HEAD_PROGRESSION,
                HEAD_TO_HEAD_BIT,
            ),
            (
                "time_trial_challenge",
                "Time Trial Challenge",
                TIME_TRIAL_PROGRESSION,
                TIME_TRIAL_BIT,
            ),
        ] {
            fields.push(self.slot.choice(
                &format!("{kind}.progression"),
                &format!("{label} progression"),
                progression,
                &PROGRESSIONS,
            ));
            for (difficulty, (name, courses)) in DIFFICULTIES.iter().enumerate() {
                for race in 0..*courses {
                    let offset = race_offset(difficulty, race);
                    let mut field = self.slot.bit_field(
                        &format!("{kind}.{}.race_{}", slug(name), race + 1),
                        &format!("{label}: {name} race {}", race + 1),
                        (offset, bit),
                    );
                    field.behavior.on_edit = vec![linked_bit_store(base, offset, bit)];
                    fields.push(field);
                }
            }
        }
        fields.push(self.slot.choice(
            "challenge.progression",
            "Challenge progression",
            CHALLENGE_PROGRESSION,
            &PROGRESSIONS,
        ));
        let stores = challenge_stores(base);
        for (difficulty, (name, courses)) in DIFFICULTIES.iter().enumerate() {
            for race in 0..*courses {
                let mut field = self
                    .slot
                    .field(
                        &format!("challenge.{}.race_{}", slug(name), race + 1),
                        &format!("Challenge: {name} race {}", race + 1),
                        (race_offset(difficulty, race), Storage::U8),
                    )
                    .mask(CHALLENGE_RESULT_MASK)
                    .choices(choices(&RACE_RESULTS))
                    .min(0)
                    .max(3);
                field.behavior.on_edit = stores.clone();
                fields.push(field);
            }
        }
        fields
    }

    fn record_fields(&self) -> Vec<FieldDefinition> {
        let base = self.slot.base;
        let vehicles: Vec<(&str, i64)> = VEHICLES
            .iter()
            .map(|(index, name, _)| (*name, index << 3))
            .collect();
        let mut fields = Vec::new();
        for (course, name) in COURSES.iter().enumerate() {
            for (time, vehicle, kind, label) in RECORDS {
                let time_offset = time + course * 4;
                let id = format!("records.{}.{kind}", slug(name));
                let mut best = self
                    .slot
                    .field(
                        &format!("{id}.time"),
                        &format!("{name}: {label} time in hundredths of a second (0 when unset)"),
                        (time_offset, Storage::U32Be),
                    )
                    .min(0)
                    .max(MAX_TIME);
                best.behavior.read = Some(ReadValue::new(move |bytes| {
                    Ok(
                        match scalar(base + time_offset, Storage::U32Be).read(bytes)? {
                            UNSET_TIME_STORED => 0,
                            time => time,
                        },
                    )
                }));
                best.behavior.on_edit = vec![unset_time_store(base, time_offset)];
                fields.push(best);
                fields.push(self.slot.choice(
                    &format!("{id}.vehicle"),
                    &format!("{name}: {label} vehicle"),
                    vehicle + course,
                    &vehicles,
                ));
            }
        }
        fields
    }

    fn vehicle_fields(&self) -> Vec<FieldDefinition> {
        let base = self.slot.base;
        // Offsets from the level byte, in storage order, with their labels.
        const STATS: [&str; STAT_COUNT] = [
            "Acceleration",
            "Top speed",
            "Grip",
            "Drift control",
            "Handling",
            "Reversing speed",
            "Control loss",
            "Balance",
        ];
        let mut fields = Vec::new();
        for (vehicle, (_, name, _)) in VEHICLES.iter().enumerate() {
            let level = vehicle_level_offset(vehicle);
            let id = format!("vehicles.{}", slug(name));
            fields.push(self.slot.field(
                &format!("{id}.level"),
                &format!("{name}: level"),
                (level, Storage::U8),
            ));
            for (stat, label) in STATS.iter().enumerate() {
                let mut field = self
                    .slot
                    .field(
                        &format!("{id}.{}", slug(label)),
                        &format!("{name}: {label}"),
                        (level + 1 + stat, Storage::U8),
                    )
                    .min(1);
                field.behavior.editable_when =
                    Some(Condition::new(move |bytes| Ok(bytes[base + level] > 0)));
                fields.push(field);
            }
        }
        fields
    }

    fn fields(&self) -> Vec<FieldDefinition> {
        let mut fields = self.general_fields();
        fields.extend(self.progression_fields());
        fields.extend(self.record_fields());
        fields.extend(self.vehicle_fields());
        fields
    }

    fn vehicle_stores(&self) -> Vec<Store> {
        let base = self.slot.base;
        let stats = (0..VEHICLES.len()).flat_map(|vehicle| {
            (0..STAT_COUNT).map(move |stat| vehicle_stat_store(base, vehicle, stat))
        });
        stats.chain([owned_count_store(base)]).collect()
    }
}

fn game(region: &(&str, &str, &str)) -> GameDefinition {
    let (id, name, serial) = region;
    let slots: Vec<Slot> = (0..SLOTS)
        .map(|index| Slot {
            slot: OccupiedSlot {
                base: index * SLOT_SIZE,
                number: index + 1,
                size: SLOT_SIZE,
            },
        })
        .collect();
    GameDefinition {
        fields: slots.iter().flat_map(Slot::fields).collect(),
        description: "Edits the character, records, progression, and vehicles of each occupied slot in a Controller Pak or a three-slot raw image. Slots are the notes of the game in note table order; empty slots show no fields. The game stores no checksum, so a raw image needs the game selected. Requires a game-made template.".into(),
        runtime: runtime::Runtime {
            after_edit: slots.iter().flat_map(Slot::vehicle_stores).collect(),
            controller_pak: Some((*serial).into()),
            controller_pak_slots: Some(runtime::PakSlots {
                note_size: SLOT_SIZE,
                skip_other_sizes: false,
            }),
            slot_mask: Some(SlotMask {
                slot_size: SLOT_SIZE,
                range: MASKED_RANGE,
                key: MASK_KEY.to_vec(),
            }),
            save_format: Some(SAVE_FORMAT.into()),
            ..Default::default()
        },
        ..GameDefinition::new(
            format!("micro-machines-64-turbo-controller-pak-{id}"),
            format!("Micro Machines 64 Turbo (Controller Pak, {name})"),
            "nintendo-64".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // The region note serial identifies the game, so a pak is recognized unselected.
    build(REGIONS.iter().map(game).collect(), BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::{ControllerPakNote, test_support::pak};

    const SERIAL: &str = "NV3E";
    const KEY: [u8; 4] = [0x49, 0x41, 0x49, 0x4e];

    /// A plain slot: an unrecognizable pattern everywhere, then a consistent owned-vehicle state,
    /// all races unplayed, and no challenge flags.
    fn plain(seed: u8) -> Vec<u8> {
        let mut slot: Vec<u8> = (0..SLOT_SIZE)
            .map(|index| (index as u8).wrapping_mul(13).wrapping_add(seed) | 0x80)
            .collect();
        for vehicle in 0..VEHICLES.len() {
            slot[vehicle_level_offset(vehicle)] = 0;
        }
        slot[vehicle_level_offset(1)] = 3;
        slot[vehicle_level_offset(5)] = 1;
        slot[CARS..CARS + 2].copy_from_slice(&2u16.to_be_bytes());
        slot[RACE_FIRST_BYTE..CHALLENGE_FLAGS].fill(0x03);
        slot[CHALLENGE_FLAGS..CHALLENGE_FLAGS + 3].fill(0);
        slot[0x20c..0x210].copy_from_slice(&0x7fff_ffffu32.to_be_bytes());
        slot
    }

    /// Adds the key the way the game stores a slot.
    fn stored(slot: &[u8]) -> Vec<u8> {
        let mut bytes = slot.to_vec();
        for index in 0x200..0x710 {
            bytes[index] = bytes[index].wrapping_add(KEY[index % 4]);
        }
        bytes
    }

    fn raw(plain_slots: &[Vec<u8>]) -> Vec<u8> {
        let mut bytes: Vec<u8> = plain_slots.iter().flat_map(|slot| stored(slot)).collect();
        bytes.resize(SAVE_SIZE, 0);
        bytes
    }

    fn pages(first: usize) -> Vec<usize> {
        (first..first + 8).collect()
    }

    fn pak_with(plain_slots: &[Vec<u8>]) -> Vec<u8> {
        let mut notes: Vec<(&str, Vec<usize>)> = vec![("OTHR", vec![100, 101])];
        for index in 0..plain_slots.len() {
            notes.push((SERIAL, pages(5 + index * 12)));
        }
        let borrowed: Vec<(&str, &[usize])> = notes
            .iter()
            .map(|(serial, pages)| (*serial, pages.as_slice()))
            .collect();
        let empty = pak(&borrowed);
        let found = ControllerPakNote::find_all(&empty, SERIAL).unwrap();
        let window: Vec<u8> = plain_slots.iter().flat_map(|slot| stored(slot)).collect();
        ControllerPakNote::write_all(&found, &empty, &window).unwrap()
    }

    fn handler() -> SchemaSaveHandler {
        schemas().remove(1)
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("micro-machines-64-turbo-controller-pak-usa".into()),
            rom_sha1: None,
        }
    }

    fn edit(field: &str, value: SaveValue) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value,
        }
    }

    fn apply(bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler
            .apply(&input(bytes.to_vec()), &game, edits, false)?
            .bytes)
    }

    fn fields(bytes: &[u8]) -> Result<Vec<SaveField>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler.parse(&input(bytes.to_vec()), &game)?.fields)
    }

    fn value(bytes: &[u8], field: &str) -> SaveValue {
        fields(bytes)
            .unwrap()
            .into_iter()
            .find(|candidate| candidate.id == field)
            .unwrap_or_else(|| panic!("{field} is missing"))
            .value
    }

    fn error_code(result: Result<Option<Vec<u8>>>) -> String {
        match result {
            Err(RomWeaverError::ValidationCode(error)) => error.code().to_owned(),
            other => panic!("expected a validation code error, got {other:?}"),
        }
    }

    fn slots_of(pak: &[u8]) -> Vec<Vec<u8>> {
        ControllerPakNote::find_all(pak, SERIAL)
            .unwrap()
            .iter()
            .map(|note| note.read(pak))
            .collect()
    }

    #[test]
    fn the_key_is_added_by_hand_inside_the_masked_range_only() {
        let mut slot = vec![0u8; SLOT_SIZE];
        slot[0x1ff] = 1;
        slot[0x200] = 0xf0;
        slot[0x201] = 0x10;
        slot[0x202] = 0x10;
        slot[0x203] = 0x10;
        slot[0x70f] = 0x10;
        slot[0x710] = 0x10;
        let bytes = stored(&slot);
        assert_eq!(
            [
                bytes[0x1ff],
                bytes[0x200],
                bytes[0x201],
                bytes[0x202],
                bytes[0x203]
            ],
            [1, 0x39, 0x51, 0x59, 0x5e]
        );
        assert_eq!([bytes[0x70f], bytes[0x710]], [0x10 + 0x4e, 0x10]);
        let mask = SlotMask {
            slot_size: SLOT_SIZE,
            range: MASKED_RANGE,
            key: MASK_KEY.to_vec(),
        };
        assert_eq!(mask.decode(&bytes), slot);
    }

    #[test]
    fn region_profiles_use_their_note_serials() {
        let ids: Vec<_> = schemas()
            .iter()
            .map(|handler| handler.definitions().remove(0).identity.id)
            .collect();
        assert_eq!(
            ids,
            [
                "micro-machines-64-turbo-controller-pak-europe",
                "micro-machines-64-turbo-controller-pak-usa",
            ]
        );
        for (index, serial) in ["NV3P", "NV3E"].into_iter().enumerate() {
            let empty = pak(&[(serial, &[5, 6, 7, 8, 9, 10, 11, 12])]);
            let found = ControllerPakNote::find_all(&empty, serial).unwrap();
            let pak = ControllerPakNote::write_all(&found, &empty, &stored(&plain(1))).unwrap();
            let handler = schemas().remove(index);
            let game = handler.definitions().remove(0).identity;
            let input = SaveDetectionInput {
                selected_game: Some(game.id.clone()),
                ..input(pak)
            };
            assert!(handler.parse(&input, &game).is_ok(), "{serial}");
        }
    }

    #[test]
    fn pak_notes_load_as_slots_like_a_raw_image() {
        let slots = [plain(1), plain(2)];
        let pak = pak_with(&slots);
        let from_pak = fields(&pak).unwrap();
        assert_eq!(from_pak, fields(&raw(&slots)).unwrap());
        let ids: Vec<_> = from_pak.iter().map(|field| field.id.as_str()).collect();
        assert!(ids.contains(&"slot_1.races") && ids.contains(&"slot_2.races"));
        assert!(!ids.iter().any(|id| id.starts_with("slot_3.")));
        assert_eq!(
            fields(&pak_with(&slots[..1])).unwrap().len() * 2,
            from_pak.len()
        );
        let races = u16::from_be_bytes([slots[0][RACES], slots[0][RACES + 1]]);
        assert_eq!(
            value(&pak, "slot_1.races"),
            SaveValue::U32(u32::from(races))
        );
        assert_eq!(value(&pak, "slot_1.cars"), SaveValue::U32(2));
        assert_eq!(
            value(&pak, "slot_1.records.cheesy_jumps.time_trial_1_lap.time"),
            SaveValue::U32(0)
        );
    }

    #[test]
    fn scalar_edits_round_trip_through_the_mask_and_leave_other_bytes() {
        let slots = [plain(1), plain(2)];
        let pak = pak_with(&slots);
        let edited = apply(
            &pak,
            &[
                edit("slot_2.wins", SaveValue::U32(300)),
                edit("slot_2.character", SaveValue::Enum("Chen".into())),
                edit(
                    "slot_2.head_to_head.progression",
                    SaveValue::Enum("Masters".into()),
                ),
                edit(
                    "slot_2.records.cheesy_jumps.time_trial_1_lap.time",
                    SaveValue::U32(12_345),
                ),
                edit(
                    "slot_2.records.cheesy_jumps.time_trial_1_lap.vehicle",
                    SaveValue::Enum("Locust".into()),
                ),
            ],
        )
        .unwrap()
        .unwrap();
        let mut expected = slots[1].clone();
        expected[WINS..WINS + 2].copy_from_slice(&300u16.to_be_bytes());
        expected[CHARACTER] = 6;
        expected[HEAD_TO_HEAD_PROGRESSION] = 5;
        expected[0x20c..0x210].copy_from_slice(&12_345u32.to_be_bytes());
        expected[0x4bc] = 1 << 3;
        assert_eq!(slots_of(&edited), [stored(&slots[0]), stored(&expected)]);
        assert_eq!(value(&edited, "slot_2.wins"), SaveValue::U32(300));
        assert_eq!(
            value(
                &edited,
                "slot_2.records.cheesy_jumps.time_trial_1_lap.vehicle"
            ),
            SaveValue::Enum("Locust".into())
        );
        let outside_notes = |offset: usize| {
            !(5..13).contains(&(offset / 0x100)) && !(17..25).contains(&(offset / 0x100))
        };
        assert!(
            (0..pak.len())
                .filter(|offset| outside_notes(*offset))
                .all(|offset| pak[offset] == edited[offset])
        );
    }

    #[test]
    fn a_time_of_zero_is_stored_as_the_unset_marker() {
        let id = "slot_1.records.cheesy_jumps.test_drive_3_laps.time";
        let bytes = raw(&[plain(1)]);
        let set = apply(&bytes, &[edit(id, SaveValue::U32(777))])
            .unwrap()
            .unwrap();
        assert_eq!(value(&set, id), SaveValue::U32(777));
        let cleared = apply(&set, &[edit(id, SaveValue::U32(0))])
            .unwrap()
            .unwrap();
        assert_eq!(
            slots_of_raw(&cleared)[0][0x410..0x414],
            0x7fff_ffffu32.to_be_bytes()
        );
        assert_eq!(value(&cleared, id), SaveValue::U32(0));
        assert!(apply(&bytes, &[edit(id, SaveValue::U32(36_000_000))]).is_err());
    }

    fn slots_of_raw(bytes: &[u8]) -> Vec<Vec<u8>> {
        SlotMask {
            slot_size: SLOT_SIZE,
            range: MASKED_RANGE,
            key: MASK_KEY.to_vec(),
        }
        .decode(bytes)
        .chunks(SLOT_SIZE)
        .map(<[u8]>::to_vec)
        .collect()
    }

    #[test]
    fn race_flags_link_their_neighbour_bit_and_challenge_results_set_the_cleared_flags() {
        let bytes = raw(&[plain(1)]);
        let edits = [
            edit(
                "slot_1.head_to_head.beginners.race_2",
                SaveValue::Bool(true),
            ),
            edit(
                "slot_1.time_trial_challenge.tricky.race_1",
                SaveValue::Bool(true),
            ),
        ];
        let edited = apply(&bytes, &edits).unwrap().unwrap();
        let slot = &slots_of_raw(&edited)[0];
        assert_eq!(slot[race_offset(0, 1)], 0x03 | 0x30);
        assert_eq!(slot[race_offset(1, 0)], 0x03 | 0x0c);
        let mut challenge: Vec<SaveEdit> = (1..=4)
            .map(|race| {
                edit(
                    &format!("slot_1.challenge.beginners.race_{race}"),
                    SaveValue::Enum("Gold".into()),
                )
            })
            .collect();
        let cleared = apply(&bytes, &challenge).unwrap().unwrap();
        let slot = &slots_of_raw(&cleared)[0];
        assert_eq!(slot[race_offset(0, 3)], 0);
        assert_eq!(slot[CHALLENGE_FLAGS], 0x07);
        challenge.extend((1..=5).map(|race| {
            edit(
                &format!("slot_1.challenge.tricky.race_{race}"),
                SaveValue::Enum("Silver".into()),
            )
        }));
        let both = apply(&bytes, &challenge).unwrap().unwrap();
        assert_eq!(slots_of_raw(&both)[0][CHALLENGE_FLAGS], 0xff);
        let reverted = apply(
            &both,
            &[edit(
                "slot_1.challenge.beginners.race_1",
                SaveValue::Enum("-".into()),
            )],
        )
        .unwrap()
        .unwrap();
        assert_eq!(slots_of_raw(&reverted)[0][CHALLENGE_FLAGS], 0xf8);
    }

    #[test]
    fn vehicle_levels_load_stock_stats_and_update_the_owned_count() {
        let bytes = raw(&[plain(1)]);
        let stat_id = "slot_1.vehicles.dune_buggy.grip";
        assert!(apply(&bytes, &[edit(stat_id, SaveValue::U32(9))]).is_err());
        let bought = apply(
            &bytes,
            &[edit("slot_1.vehicles.dune_buggy.level", SaveValue::U32(2))],
        )
        .unwrap()
        .unwrap();
        let slot = &slots_of_raw(&bought)[0];
        assert_eq!(slot[0x59a], 2);
        assert_eq!(
            slot[0x59b..0x5a3],
            [0x42, 0x49, 0x24, 0x23, 0x33, 0x22, 0x32, 0x28]
        );
        assert_eq!(slot[CARS..CARS + 2], 3u16.to_be_bytes());
        let tuned = apply(&bought, &[edit(stat_id, SaveValue::U32(9))])
            .unwrap()
            .unwrap();
        assert_eq!(slots_of_raw(&tuned)[0][0x59d], 9);
        let sold = apply(
            &bought,
            &[edit("slot_1.vehicles.locust.level", SaveValue::U32(0))],
        )
        .unwrap()
        .unwrap();
        let slot = &slots_of_raw(&sold)[0];
        let locust = vehicle_level_offset(1);
        assert_eq!(slot[locust..locust + 9], [0u8; 9]);
        assert_eq!(slot[CARS..CARS + 2], 2u16.to_be_bytes());
        let unrelated = apply(&bytes, &[edit("slot_1.wins", SaveValue::U32(1))])
            .unwrap()
            .unwrap();
        assert_eq!(
            slots_of_raw(&unrelated)[0][CARS..CARS + 2],
            2u16.to_be_bytes()
        );
    }

    #[test]
    fn a_no_edit_write_is_byte_identical_and_empty_slots_reject_edits() {
        let pak = pak_with(&[plain(1), plain(2)]);
        assert_eq!(apply(&pak, &[]).unwrap(), None);
        let current = value(&pak, "slot_1.wins");
        assert_eq!(apply(&pak, &[edit("slot_1.wins", current)]).unwrap(), None);
        assert!(apply(&pak, &[edit("slot_3.wins", SaveValue::U32(1))]).is_err());
    }

    #[test]
    fn wrong_sizes_notes_and_garbage_are_rejected() {
        let bytes = raw(&[plain(1)]);
        for length in [0, SLOT_SIZE, SAVE_SIZE - 1, SAVE_SIZE + 1, 0x8001] {
            let mut resized = vec![0u8; length];
            let copied = length.min(bytes.len());
            resized[..copied].copy_from_slice(&bytes[..copied]);
            assert_eq!(
                error_code(apply(&resized, &[])),
                "save_wrong_size",
                "{length}"
            );
        }
        let garbage: Vec<u8> = (0..0x8000u32)
            .map(|index| (index * 31 % 251) as u8)
            .collect();
        assert_eq!(error_code(apply(&garbage, &[])), "save_wrong_size");
        let too_many = pak_with(&[plain(1), plain(2), plain(3), plain(4)]);
        assert_eq!(error_code(apply(&too_many, &[])), "save_note_ambiguous");
        let mut short = pak(&[(SERIAL, &[5, 6, 7, 8, 9, 10, 11])]);
        let found = ControllerPakNote::find_all(&short, SERIAL).unwrap();
        short =
            ControllerPakNote::write_all(&found, &short, &stored(&plain(1))[..7 * 0x100]).unwrap();
        assert_eq!(error_code(apply(&short, &[])), "save_wrong_size");
        assert_eq!(
            error_code(apply(&pak(&[("OTHR", &[9])]), &[])),
            "save_note_missing"
        );
    }
}
