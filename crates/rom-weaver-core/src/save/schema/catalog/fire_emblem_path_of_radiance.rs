//! Fire Emblem: Path of Radiance (GameCube `.gci`, Europe, USA, and Japan).
//!
//! The file holds six 0x4000-byte records that rotate among five save slots, then two suspend
//! records. A record names its slot and counts up on each save, so the newest valid record of a
//! slot is that slot. A CRC-32 covers each record.
//!
//! Layout and character names:
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/fire-emblem-path-of-radiance/saveEditor>

use super::gamecube_card::{self, Region, be32};
use super::gamecube_current_copy;
use super::*;
use rules::{Condition, Store};

const SLOTS: usize = 5;
const RECORDS: usize = 6;
const FIRST_RECORD: usize = 0x2040;
const RECORD_LENGTH: usize = 0x4000;
const MAGIC: usize = 0x40;
const COUNTER: usize = 0x48;
const CHECKSUM: usize = 0x50;
/// Status byte of a record. A record the player deleted holds [`DELETED`].
const STATUS: usize = 0x60;
const DELETED: u8 = 1;
const SLOT_NUMBER: usize = 0x62;
const CHECKED_START: usize = 0x70;
const GOLD: usize = 0xd4;
const BONUS_EXPERIENCE: usize = 0xd8;
const FILE_SIZE: usize = gamecube_card::file_size(19);

/// The roster stores a present unit in [`UNIT_LENGTH`] bytes and an empty entry in two zero bytes.
/// A unit therefore has a fixed offset only while every entry before it is present.
const ROSTER: usize = 0x2f8;
const UNIT_LENGTH: usize = 0x8f;
const UNITS: usize = 12;
const LEVEL: usize = 0x9;
const EXPERIENCE: usize = 0xa;
const MAXIMUM_LEVEL: u8 = 20;
/// Experience a unit holds at [`MAXIMUM_LEVEL`].
const FINISHED_EXPERIENCE: u8 = 0xff;
const WEAPONS: usize = 0x3a;
const ITEMS: usize = 0x4a;
const UNKNOWN_CHARACTER: &str = "Unknown character";

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "fire-emblem-path-of-radiance",
    title: "Fire Emblem: Path of Radiance",
    description: "Edits each used slot's gold and bonus experience, and the level, experience, stat bonuses, weapon ranks, and weapon and item uses of the first units in its roster, up to 12 or the first gap. Repairs that slot's checksum. A suspended chapter keeps its own copy and stays unchanged. Europe, USA, and Japan .gci saves.",
    prefixes: &[b"GFEE01\xff", b"GFEP01\xff", b"GFEJ01\xff"],
    size: FILE_SIZE,
    extra: None,
};

const STAT_BONUSES: &[(&str, &str, usize)] = &[
    ("health_bonus", "HP bonus", 0x1a),
    ("strength_bonus", "strength bonus", 0x1b),
    ("magic_bonus", "magic bonus", 0x1c),
    ("skill_bonus", "skill bonus", 0x1d),
    ("speed_bonus", "speed bonus", 0x1e),
    ("luck_bonus", "luck bonus", 0x1f),
    ("defense_bonus", "defense bonus", 0x20),
    ("resistance_bonus", "resistance bonus", 0x21),
];

const WEAPON_RANKS: &[(&str, &str, usize)] = &[
    ("sword_experience", "sword weapon experience", 0x5a),
    ("lance_experience", "lance weapon experience", 0x5b),
    ("axe_experience", "axe weapon experience", 0x5c),
    ("bow_experience", "bow weapon experience", 0x5d),
    ("fire_experience", "fire weapon experience", 0x5e),
    ("thunder_experience", "thunder weapon experience", 0x5f),
    ("wind_experience", "wind weapon experience", 0x60),
    ("staff_experience", "staff weapon experience", 0x61),
];
/// The highest weapon experience real saves hold.
const MAXIMUM_WEAPON_EXPERIENCE: i64 = 251;

const CHARACTERS: &[(u16, &str)] = &[
    (0x01, "Ike"),
    (0x02, "Titania"),
    (0x03, "Soren"),
    (0x04, "Mist"),
    (0x05, "Greil"),
    (0x07, "Oscar"),
    (0x08, "Boyd"),
    (0x0a, "Rolf"),
    (0x0b, "Shinon"),
    (0x0c, "Gatrie"),
    (0x0e, "Elincia"),
    (0x0f, "Geoffrey"),
    (0x10, "Bastian"),
    (0x11, "Kieran"),
    (0x12, "Rhys"),
    (0x13, "Lucia"),
    (0x14, "Zihark"),
    (0x15, "Devdan"),
    (0x17, "Sephiran"),
    (0x18, "Zelgius"),
    (0x19, "Black Knight"),
    (0x1a, "Sigrun"),
    (0x1b, "Tanith"),
    (0x1c, "Marcia"),
    (0x1d, "Makalov"),
    (0x1e, "Tormod"),
    (0x1f, "Muarim"),
    (0x20, "Stefan"),
    (0x21, "Ilyana"),
    (0x22, "Calill"),
    (0x23, "Largo"),
    (0x24, "Astrid"),
    (0x25, "Volke"),
    (0x26, "Sothe"),
    (0x27, "Mia"),
    (0x29, "Lekain"),
    (0x2a, "Hetzel"),
    (0x2b, "Oliver"),
    (0x2e, "Ashnard"),
    (0x2f, "Petrine"),
    (0x30, "Bertram"),
    (0x31, "Ena"),
    (0x32, "Haar"),
    (0x33, "Jill"),
    (0x34, "Tauroneo"),
    (0x35, "Nephenee"),
    (0x36, "Brom"),
    (0x3a, "Nasir"),
    (0x3b, "Caineghis"),
    (0x3c, "Giffca"),
    (0x3d, "Lethe"),
    (0x3e, "Mordecai"),
    (0x3f, "Ranulf"),
    (0x40, "Tibarn"),
    (0x41, "Ulki"),
    (0x42, "Janaff"),
    (0x43, "Naesala"),
    (0x44, "Nealuchi"),
    (0x45, "Reyson"),
    (0x46, "Leanne"),
    (0x4b, "Havetti"),
    (0x4c, "Nedata"),
    (0x4d, "Ikanau"),
    (0x4e, "Zawana"),
    (0x4f, "Maijin"),
    (0x50, "Kamura"),
    (0x51, "Dakova"),
    (0x52, "Balmer"),
    (0x53, "Kotaff"),
    (0x54, "Norris"),
    (0x55, "Danomill"),
    (0x56, "Mackoya"),
    (0x57, "Seeker"),
    (0x58, "Emil"),
    (0x59, "Gashilama"),
    (0x5a, "Kimaarsi"),
    (0x5b, "Shiharam"),
    (0x5c, "Homasa"),
    (0x5d, "Kayachey"),
    (0x5e, "Kasatai"),
    (0x5f, "Schaeffer"),
    (0x60, "Rikard"),
    (0x61, "Hafedd"),
    (0x62, "Gromell"),
    (0x63, "Heddwyn"),
    (0x64, "Bryce"),
    (0x123, "Ena (second entry)"),
    (0x134, "Tomenami"),
    (0x138, "Rajaion"),
    (0x13a, "Naesala (second entry)"),
];

/// Where slot `slot`'s current record appears in the logical image, past the file itself.
const fn slot_base(slot: usize) -> usize {
    FILE_SIZE + slot * RECORD_LENGTH
}

fn record_start(record: usize) -> usize {
    FIRST_RECORD + record * RECORD_LENGTH
}

fn header_names(bytes: &[u8], start: usize, slot: usize) -> bool {
    bytes[start + MAGIC..].starts_with(b"FE8") && usize::from(bytes[start + SLOT_NUMBER]) == slot
}

fn record_valid(bytes: &[u8], start: usize) -> bool {
    crc32(&bytes[start + CHECKED_START..start + RECORD_LENGTH]) == be32(bytes, start + CHECKSUM)
}

/// Whether the logical image holds a record for `slot` that the player has not deleted.
fn slot_used(bytes: &[u8], slot: usize) -> bool {
    let base = slot_base(slot);
    header_names(bytes, base, slot) && bytes[base + STATUS] != DELETED
}

fn unit_present(bytes: &[u8], slot: usize, unit: usize) -> bool {
    let roster = slot_base(slot) + ROSTER;
    slot_used(bytes, slot)
        && (0..=unit).all(|prior| {
            let start = roster + prior * UNIT_LENGTH;
            bytes[start..start + 2] != [0, 0]
        })
}

fn slot_group(slot: usize) -> layout::Group {
    let base = slot_base(slot);
    let candidates = (0..RECORDS)
        .map(|record| {
            let start = record_start(record);
            layout::Candidate {
                spans: vec![layout::Span {
                    logical_offset: base,
                    physical_offset: start,
                    length: RECORD_LENGTH,
                }],
                predicates: vec![Condition::new(move |save| {
                    Ok(header_names(save, start, slot) && record_valid(save, start))
                })],
                counter: Some(scalar(start + COUNTER, Storage::U32Be)),
                ..Default::default()
            }
        })
        .collect();
    layout::Group {
        id: format!("slot_{}", slot + 1),
        logical_offset: base,
        logical_length: RECORD_LENGTH,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::NewestCounter,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn behavior(present: impl Fn(&[u8]) -> bool + Send + Sync + 'static) -> field::FieldBehavior {
    gamecube_card::when_active(present)
}

fn party_fields(slot: usize) -> impl Iterator<Item = FieldDefinition> {
    let base = slot_base(slot);
    [
        ("gold", "gold", GOLD),
        ("bonus_experience", "bonus experience", BONUS_EXPERIENCE),
    ]
    .into_iter()
    .map(move |(id, label, offset)| {
        catalog_field(
            &format!("slot_{}.party.{id}", slot + 1),
            &format!("Slot {} {label}", slot + 1),
            base + offset,
            Storage::U32Be,
        )
        .max(9_999_999)
        .behavior(behavior(move |bytes| slot_used(bytes, slot)))
    })
}

/// One unit of one slot's roster.
#[derive(Clone, Copy)]
struct Unit {
    slot: usize,
    index: usize,
}

impl Unit {
    fn start(self) -> usize {
        slot_base(self.slot) + ROSTER + self.index * UNIT_LENGTH
    }

    fn field(self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        let (slot, unit) = (self.slot + 1, self.index + 1);
        catalog_field(
            &format!("slot_{slot}.unit_{unit:02}.{id}"),
            &format!("Slot {slot} unit {unit:02} {label}"),
            self.start() + offset,
            storage,
        )
    }

    fn behavior(self) -> field::FieldBehavior {
        behavior(move |bytes| unit_present(bytes, self.slot, self.index))
    }
}

fn unit_fields(unit: Unit) -> Vec<FieldDefinition> {
    let characters: Vec<(&str, i64)> = CHARACTERS
        .iter()
        .map(|&(id, name)| (name, i64::from(id)))
        .collect();
    let mut fields = vec![
        unit.field("character", "character", 0, Storage::U16Be)
            .choices(choices(&characters))
            .editable(false)
            .behavior(field::FieldBehavior {
                unknown_choice: Some(field::UnknownChoice {
                    value: UNKNOWN_CHARACTER.into(),
                    warning: "This character has no known name.".into(),
                }),
                ..unit.behavior()
            }),
        unit.field("level", "level", LEVEL, Storage::U8)
            .min(1)
            .max(MAXIMUM_LEVEL.into())
            .behavior(unit.behavior()),
        unit.field("experience", "experience", EXPERIENCE, Storage::U8)
            .max(99)
            .behavior(field::FieldBehavior {
                present_when: Some(Condition::new(move |bytes| {
                    Ok(unit_present(bytes, unit.slot, unit.index)
                        && bytes[unit.start() + LEVEL] < MAXIMUM_LEVEL)
                })),
                ..unit.behavior()
            }),
    ];
    for &(id, label, offset) in STAT_BONUSES {
        fields.push(
            unit.field(id, label, offset, Storage::U8)
                .max(99)
                .behavior(unit.behavior()),
        );
    }
    for &(id, label, offset) in WEAPON_RANKS {
        fields.push(
            unit.field(id, label, offset, Storage::U8)
                .max(MAXIMUM_WEAPON_EXPERIENCE)
                .behavior(unit.behavior()),
        );
    }
    for (kind, list) in [("weapon", WEAPONS), ("item", ITEMS)] {
        for number in 0..4 {
            let entry = list + number * 4;
            let number = number + 1;
            fields.push(
                unit.field(
                    &format!("{kind}_{number}_uses"),
                    &format!("{kind} {number} uses"),
                    entry + 2,
                    Storage::U8,
                )
                .min(1)
                .max(99)
                .behavior(behavior(move |bytes| {
                    let start = unit.start() + entry;
                    unit_present(bytes, unit.slot, unit.index) && bytes[start..start + 2] != [0, 0]
                })),
            );
        }
    }
    fields
}

/// Keeps experience in step with the level: a unit at the last level holds
/// [`FINISHED_EXPERIENCE`], and one that leaves it starts from zero.
fn experience_store(unit: Unit) -> Store {
    let level = unit.start() + LEVEL;
    let experience = unit.start() + EXPERIENCE;
    byte_store_from_original(experience, None, move |original, bytes| {
        let stored = bytes[experience];
        if bytes[level] == original[level] {
            return Ok(stored.into());
        }
        if bytes[level] == MAXIMUM_LEVEL {
            if stored != original[experience] {
                return Err(validation(
                    "fire_emblem_experience_at_last_level",
                    "a level 20 unit cannot gain experience",
                ));
            }
            return Ok(FINISHED_EXPERIENCE.into());
        }
        if stored == FINISHED_EXPERIENCE {
            return Ok(0);
        }
        Ok(stored.into())
    })
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let units = (0..SLOTS).flat_map(|slot| (0..UNITS).map(move |index| Unit { slot, index }));
    let mut fields = Vec::new();
    for slot in 0..SLOTS {
        fields.extend(party_fields(slot));
    }
    fields.extend(units.clone().flat_map(unit_fields));

    let mut game = gamecube_current_copy::definition(&SPEC, fields, SLOTS * RECORD_LENGTH);
    game.runtime.layout = Some(layout::Layout {
        groups: (0..SLOTS).map(slot_group).collect(),
    });
    for slot in 0..SLOTS {
        let base = slot_base(slot);
        gamecube_card::integrity(
            &mut game,
            &Region {
                code: "fire_emblem_checksum",
                message: "a Fire Emblem slot checksum is invalid",
                stored: &[(base + CHECKSUM, Storage::U32Be)],
            },
            move |bytes| header_names(bytes, base, slot),
            move |bytes| vec![crc32(&bytes[base + CHECKED_START..base + RECORD_LENGTH])],
        );
    }
    game.runtime
        .after_edit
        .splice(0..0, units.map(experience_store));
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, fixture, put, real_save, recognized};
    use super::*;

    const SIZE: usize = 0x26040;

    fn reference_crc32(bytes: &[u8]) -> u32 {
        !bytes.iter().fold(!0u32, |crc, &byte| {
            (0..8).fold(crc ^ u32::from(byte), |crc, _| {
                (crc >> 1) ^ (0xedb8_8320 & 0u32.wrapping_sub(crc & 1))
            })
        })
    }

    fn start_of(record: usize) -> usize {
        0x2040 + record * 0x4000
    }

    fn seal(bytes: &mut [u8], record: usize) {
        let start = start_of(record);
        let checksum = reference_crc32(&bytes[start + 0x70..start + 0x4000]);
        put(bytes, start + 0x50, 4, checksum);
    }

    /// A record of `slot` with 12 roster entries; `absent` entries are empty.
    fn record(bytes: &mut [u8], record: usize, slot: u8, counter: u32, absent: &[usize]) {
        let start = start_of(record);
        bytes[start + 0x40..start + 0x44].copy_from_slice(b"FE8J");
        put(bytes, start + 0x48, 4, counter);
        bytes[start + 0x60] = 2;
        bytes[start + 0x62] = slot;
        put(bytes, start + 0xd4, 4, 5000);
        put(bytes, start + 0xd8, 4, 120);
        let mut at = start + 0x2f8;
        for unit in 0..12 {
            if absent.contains(&unit) {
                put(bytes, at, 2, 0);
                at += 2;
                continue;
            }
            bytes[at..at + 0x8f].fill(0);
            put(bytes, at, 2, 1 + unit as u32);
            bytes[at + 9] = 10;
            bytes[at + 0xa] = 40;
            for entry in [0x3a, 0x3e, 0x42, 0x46, 0x4a, 0x4e, 0x52, 0x56] {
                put(bytes, at + entry, 2, 3);
                bytes[at + entry + 2] = 20;
            }
            at += 0x8f;
        }
        seal(bytes, record);
    }

    /// Slot 1 has an older record 1 and a current record 0. Slot 5 sits in record 5.
    fn save() -> Vec<u8> {
        let mut bytes = fixture(b"GFEE01\xff", SIZE);
        for start in (0..6).map(start_of) {
            bytes[start + 0x40] = 0;
        }
        record(&mut bytes, 0, 0, 300, &[]);
        record(&mut bytes, 1, 0, 44, &[]);
        record(&mut bytes, 5, 4, 7, &[3]);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    // Record 0 offsets typed from the source: record + 0xd4, and roster + 0x8f per unit.
    const FIELDS: &[(&str, usize, usize, u32)] = &[
        ("slot_1.party.gold", 0x2114, 4, 9_999_999),
        ("slot_1.party.bonus_experience", 0x2118, 4, 0),
        ("slot_1.unit_01.level", 0x2341, 1, 19),
        ("slot_1.unit_01.experience", 0x2342, 1, 99),
        ("slot_1.unit_01.health_bonus", 0x2352, 1, 99),
        ("slot_1.unit_01.strength_bonus", 0x2353, 1, 1),
        ("slot_1.unit_01.magic_bonus", 0x2354, 1, 2),
        ("slot_1.unit_01.skill_bonus", 0x2355, 1, 3),
        ("slot_1.unit_01.speed_bonus", 0x2356, 1, 4),
        ("slot_1.unit_01.luck_bonus", 0x2357, 1, 5),
        ("slot_1.unit_01.defense_bonus", 0x2358, 1, 6),
        ("slot_1.unit_01.resistance_bonus", 0x2359, 1, 7),
        ("slot_1.unit_01.sword_experience", 0x2392, 1, 251),
        ("slot_1.unit_01.lance_experience", 0x2393, 1, 1),
        ("slot_1.unit_01.axe_experience", 0x2394, 1, 2),
        ("slot_1.unit_01.bow_experience", 0x2395, 1, 3),
        ("slot_1.unit_01.fire_experience", 0x2396, 1, 4),
        ("slot_1.unit_01.thunder_experience", 0x2397, 1, 5),
        ("slot_1.unit_01.wind_experience", 0x2398, 1, 6),
        ("slot_1.unit_01.staff_experience", 0x2399, 1, 7),
        ("slot_1.unit_01.weapon_1_uses", 0x2374, 1, 99),
        ("slot_1.unit_01.weapon_4_uses", 0x2380, 1, 1),
        ("slot_1.unit_01.item_1_uses", 0x2384, 1, 50),
        ("slot_1.unit_01.item_4_uses", 0x2390, 1, 2),
        ("slot_1.unit_12.level", 0x2966, 1, 1),
        ("slot_5.party.gold", 0x16114, 4, 1),
        (
            "slot_5.unit_03.level",
            0x16000 + 0x40 + 0x2f8 + 2 * 0x8f + 9,
            1,
            2,
        ),
    ];

    #[test]
    fn each_field_writes_its_offset_and_the_record_checksum() {
        let input = save();
        for &(field, offset, width, value) in FIELDS {
            let output = run(&input, &[(field, number(value))]).unwrap();
            let mut expected = input.clone();
            put(&mut expected, offset, width, value);
            seal(&mut expected, usize::from(offset > 0x16000) * 5);
            assert_eq!(output, expected, "{field}");
        }
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        let input = save();
        let values = test_values(schemas, 0, &input);
        let edits: Vec<(&str, SaveValue)> = values
            .iter()
            .filter(|(id, _)| !id.ends_with(".character"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        // Two party fields per used slot, then 26 editable fields per unit.
        assert_eq!(edits.len(), 2 * 2 + (12 + 3) * 26);
        assert_eq!(run(&input, &edits).unwrap(), input);
        assert_eq!(
            values["slot_1.unit_02.character"],
            SaveValue::Enum("Titania".into())
        );
    }

    #[test]
    fn units_after_an_empty_roster_entry_have_no_fields() {
        let mut input = save();
        // Data of a later unit, where unit 5 would sit without the gap before it.
        put(&mut input, start_of(5) + 0x2f8 + 4 * 0x8f, 2, 0x1234);
        seal(&mut input, 5);
        let values = test_values(schemas, 0, &input);
        assert!(values.contains_key("slot_5.unit_03.level"));
        assert!(!values.contains_key("slot_5.unit_04.level"));
        assert!(!values.contains_key("slot_5.unit_05.level"));
    }

    #[test]
    fn an_empty_item_slot_has_no_uses() {
        let mut input = save();
        put(&mut input, 0x2338 + 0x4a, 2, 0);
        seal(&mut input, 0);
        let values = test_values(schemas, 0, &input);
        assert!(!values.contains_key("slot_1.unit_01.item_1_uses"));
        assert!(values.contains_key("slot_1.unit_01.item_2_uses"));
    }

    #[test]
    fn an_unused_or_deleted_slot_has_no_fields() {
        let mut input = save();
        assert!(!test_values(schemas, 0, &input).contains_key("slot_2.party.gold"));
        input[start_of(5) + 0x60] = 1;
        let values = test_values(schemas, 0, &input);
        assert!(!values.contains_key("slot_5.party.gold"));
        assert!(!values.contains_key("slot_5.unit_01.level"));
    }

    #[test]
    fn the_highest_counter_is_current_wherever_its_record_sits() {
        let mut input = save();
        record(&mut input, 2, 0, 301, &[]);
        let output = run(&input, &[("slot_1.party.gold", number(77))]).unwrap();
        let mut expected = input.clone();
        put(&mut expected, start_of(2) + 0xd4, 4, 77);
        seal(&mut expected, 2);
        assert_eq!(output, expected);
    }

    #[test]
    fn a_damaged_newer_record_falls_back_to_the_older_one() {
        let mut input = save();
        input[start_of(0) + 0x3000] ^= 1;
        let output = run(&input, &[("slot_1.party.gold", number(77))]).unwrap();
        let mut expected = input.clone();
        put(&mut expected, start_of(1) + 0xd4, 4, 77);
        seal(&mut expected, 1);
        assert_eq!(output, expected);
    }

    #[test]
    fn a_slot_with_no_valid_record_does_not_block_another() {
        let mut input = save();
        input[start_of(5) + 0x3000] ^= 1;
        assert!(!test_values(schemas, 0, &input).contains_key("slot_5.party.gold"));
        let output = run(&input, &[("slot_1.party.gold", number(77))]).unwrap();
        assert_eq!(output[start_of(5)..], input[start_of(5)..]);
    }

    #[test]
    fn the_last_level_and_experience_stay_in_step() {
        let input = save();
        let level = 0x2341;
        let output = run(&input, &[("slot_1.unit_01.level", number(20))]).unwrap();
        assert_eq!((output[level], output[level + 1]), (20, 0xff));
        let finished = run(&input, &[("slot_1.unit_01.level", number(20))]).unwrap();
        assert!(!test_values(schemas, 0, &finished).contains_key("slot_1.unit_01.experience"));
        let lowered = run(&finished, &[("slot_1.unit_01.level", number(5))]).unwrap();
        assert_eq!((lowered[level], lowered[level + 1]), (5, 0));
        for edits in [
            [
                ("slot_1.unit_01.experience", number(41)),
                ("slot_1.unit_01.level", number(20)),
            ],
            [
                ("slot_1.unit_01.level", number(20)),
                ("slot_1.unit_01.experience", number(41)),
            ],
        ] {
            assert_eq!(
                test_error_code(run(&input, &edits)),
                "fire_emblem_experience_at_last_level"
            );
        }
    }

    #[test]
    fn values_outside_the_limits_are_refused() {
        let input = save();
        for (field, value) in [
            ("slot_1.party.gold", 10_000_000),
            ("slot_1.party.bonus_experience", 10_000_000),
            ("slot_1.unit_01.level", 0),
            ("slot_1.unit_01.level", 21),
            ("slot_1.unit_01.experience", 100),
            ("slot_1.unit_01.health_bonus", 100),
            ("slot_1.unit_01.sword_experience", 252),
            ("slot_1.unit_01.weapon_1_uses", 0),
            ("slot_1.unit_01.item_1_uses", 100),
        ] {
            assert!(
                run(&input, &[(field, number(value))]).is_err(),
                "{field} {value}"
            );
        }
    }

    #[test]
    fn other_files_are_refused() {
        let mut inputs = vec![vec![0; SIZE], vec![0xff; SIZE], vec![0xa5; SIZE]];
        let mut wrong_code = save();
        wrong_code[0] = b'X';
        let mut short = save();
        short.pop();
        let mut damaged = save();
        for record in [0, 1, 5] {
            damaged[start_of(record) + 0x3000] ^= 1;
        }
        inputs.extend([wrong_code, short, damaged]);
        assert!(recognized(schemas, "fire-emblem-path-of-radiance", &save()));
        for input in inputs {
            assert!(run(&input, &[]).is_err());
            assert!(!recognized(schemas, "fire-emblem-path-of-radiance", &input));
            assert!(apply(schemas, "fire-emblem-path-of-radiance", &input, &[]).is_err());
        }
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_load_and_keep_their_bytes() {
        for name in ["europe.gci", "japan.gci", "usa.gci", "deleted.gci"] {
            let bytes = real_save("fire-emblem-path-of-radiance", name);
            assert_eq!(run(&bytes, &[]).unwrap(), bytes, "{name}");
        }
    }
}
