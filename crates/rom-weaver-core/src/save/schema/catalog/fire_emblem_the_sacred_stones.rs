use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x8000;
// SharkPort exports store the 32 KiB of SRAM in a 64 KiB payload.
const PADDED_SIZE: usize = 0x10000;
const SLOT_COUNT: usize = 3;
const SLOT_START: usize = 0x3fc4;
const SLOT_SIZE: usize = 0xdc8;
const RECORD_START: usize = 0x64;
// The 32-bit and 16-bit magic numbers that start the header data and each block record.
const HEADER_MAGIC: [u8; 6] = [0x24, 0x06, 0x04, 0x00, 0x0a, 0x20];
const HEADER_CHECKSUM: usize = 0x60;
const UNIT_START: usize = 0x4c;
const UNIT_SIZE: usize = 0x24;
const UNIT_COUNT: usize = 51;
const CHARACTER_OFFSET: usize = 0x14;
const CLASS_MASK: u8 = 0x7f;
const EXPERIENCE_NONE: i64 = 127;
const HIGHEST_STAT_CAP: i64 = 30;
const UNKNOWN_NAME: &str = "Unknown";

// Character IDs: include/constants/characters.h of the decompilation cited below.
const CHARACTERS: [(u8, &str); 43] = [
    (0x01, "Eirika"),
    (0x02, "Seth"),
    (0x03, "Gilliam"),
    (0x04, "Franz"),
    (0x05, "Moulder"),
    (0x06, "Vanessa"),
    (0x07, "Ross"),
    (0x08, "Neimi"),
    (0x09, "Colm"),
    (0x0a, "Garcia"),
    (0x0b, "Innes"),
    (0x0c, "Lute"),
    (0x0d, "Natasha"),
    (0x0e, "Cormag"),
    (0x0f, "Ephraim"),
    (0x10, "Forde"),
    (0x11, "Kyle"),
    (0x12, "Amelia"),
    (0x13, "Artur"),
    (0x14, "Gerik"),
    (0x15, "Tethys"),
    (0x16, "Marisa"),
    (0x17, "Saleh"),
    (0x18, "Ewan"),
    (0x19, "L'Arachel"),
    (0x1a, "Dozla"),
    (0x1c, "Rennac"),
    (0x1d, "Duessel"),
    (0x1e, "Myrrh"),
    (0x1f, "Knoll"),
    (0x20, "Joshua"),
    (0x21, "Syrene"),
    (0x22, "Tana"),
    (0x23, "Lyon"),
    (0x24, "Orson"),
    (0x25, "Glen"),
    (0x26, "Selena"),
    (0x27, "Valter"),
    (0x28, "Riev"),
    (0x29, "Caellach"),
    (0x2a, "Fado"),
    (0x2b, "Ismaire"),
    (0x2c, "Hayden"),
];

// Class ID, name, and caps for power, skill, speed, defense, and resistance. IDs and caps come from
// src/data_classes.c of the decompilation; Serenes Forest's maximum stats table agrees.
const CLASSES: [(u8, &str, [i64; 5]); 80] = [
    (0x01, "Ephraim Lord", [20, 20, 20, 20, 20]),
    (0x02, "Eirika Lord", [20, 20, 20, 20, 20]),
    (0x03, "Ephraim Master Lord", [27, 26, 24, 23, 23]),
    (0x04, "Eirika Master Lord", [24, 29, 30, 22, 25]),
    (0x05, "Cavalier", [20, 20, 20, 20, 20]),
    (0x06, "Cavalier (F)", [20, 20, 20, 20, 20]),
    (0x07, "Paladin", [25, 26, 24, 25, 25]),
    (0x08, "Paladin (F)", [23, 27, 25, 24, 26]),
    (0x09, "Armor Knight", [20, 20, 20, 20, 20]),
    (0x0a, "Armor Knight (F)", [20, 20, 20, 20, 20]),
    (0x0b, "General", [29, 27, 24, 30, 25]),
    (0x0c, "General (F)", [27, 28, 25, 29, 26]),
    (0x0d, "Thief", [20, 20, 20, 20, 20]),
    (0x0e, "Manakete", [20, 20, 20, 20, 20]),
    (0x0f, "Mercenary", [20, 20, 20, 20, 20]),
    (0x10, "Mercenary (F)", [20, 20, 20, 20, 20]),
    (0x11, "Hero", [25, 30, 26, 25, 22]),
    (0x12, "Hero (F)", [24, 30, 26, 24, 24]),
    (0x13, "Myrmidon", [20, 20, 20, 20, 20]),
    (0x14, "Myrmidon (F)", [20, 20, 20, 20, 20]),
    (0x15, "Swordmaster", [24, 29, 30, 22, 23]),
    (0x16, "Swordmaster (F)", [22, 29, 30, 22, 25]),
    (0x17, "Assassin", [20, 30, 30, 20, 20]),
    (0x18, "Assassin (F)", [20, 30, 30, 20, 20]),
    (0x19, "Archer", [20, 20, 20, 20, 20]),
    (0x1a, "Archer (F)", [20, 20, 20, 20, 20]),
    (0x1b, "Sniper", [25, 30, 28, 25, 23]),
    (0x1c, "Sniper (F)", [24, 30, 29, 24, 24]),
    (0x1d, "Ranger", [25, 28, 30, 24, 23]),
    (0x1e, "Ranger (F)", [23, 28, 30, 22, 25]),
    (0x1f, "Wyvern Rider", [20, 20, 20, 20, 20]),
    (0x20, "Wyvern Rider (F)", [20, 20, 20, 20, 20]),
    (0x21, "Wyvern Lord", [27, 25, 23, 28, 22]),
    (0x22, "Wyvern Lord (F)", [25, 26, 24, 27, 23]),
    (0x23, "Wyvern Knight", [25, 26, 28, 24, 22]),
    (0x24, "Wyvern Knight (F)", [24, 27, 29, 23, 23]),
    (0x25, "Mage", [20, 20, 20, 20, 20]),
    (0x26, "Mage (F)", [20, 20, 20, 20, 20]),
    (0x27, "Sage", [28, 30, 26, 21, 25]),
    (0x28, "Sage (F)", [30, 28, 26, 21, 25]),
    (0x29, "Mage Knight", [24, 26, 25, 24, 25]),
    (0x2a, "Mage Knight (F)", [25, 24, 25, 24, 28]),
    (0x2b, "Bishop", [25, 26, 24, 22, 30]),
    (0x2c, "Bishop (F)", [25, 25, 26, 21, 30]),
    (0x2d, "Shaman", [20, 20, 20, 20, 20]),
    (0x2e, "Shaman (F)", [20, 20, 20, 20, 20]),
    (0x2f, "Druid", [29, 26, 26, 21, 28]),
    (0x30, "Druid (F)", [29, 26, 26, 20, 29]),
    (0x31, "Summoner", [27, 27, 26, 20, 28]),
    (0x32, "Summoner (F)", [27, 27, 26, 20, 28]),
    (0x33, "Rogue", [20, 30, 30, 20, 20]),
    (0x35, "Great Knight", [28, 24, 24, 29, 25]),
    (0x36, "Great Knight (F)", [26, 26, 25, 28, 26]),
    (0x37, "Recruit (2)", [20, 20, 20, 20, 20]),
    (0x38, "Journeyman (3)", [26, 29, 28, 23, 23]),
    (0x39, "Pupil (3)", [29, 28, 27, 21, 26]),
    (0x3a, "Recruit (3)", [23, 30, 29, 22, 26]),
    (0x3b, "Manakete (2)", [20, 20, 20, 20, 20]),
    (0x3c, "Manakete (Myrrh)", [20, 20, 20, 20, 20]),
    (0x3d, "Journeyman", [20, 20, 20, 20, 20]),
    (0x3e, "Pupil", [20, 20, 20, 20, 20]),
    (0x3f, "Fighter", [20, 20, 20, 20, 20]),
    (0x40, "Warrior", [30, 28, 26, 26, 22]),
    (0x41, "Brigand", [20, 20, 20, 20, 20]),
    (0x42, "Pirate", [20, 20, 20, 20, 20]),
    (0x43, "Berserker", [30, 29, 28, 23, 21]),
    (0x44, "Monk", [20, 20, 20, 20, 20]),
    (0x45, "Priest", [20, 20, 20, 20, 20]),
    (0x46, "Bard", [10, 10, 30, 24, 26]),
    (0x47, "Recruit", [20, 20, 20, 20, 20]),
    (0x48, "Pegasus Knight", [20, 20, 20, 20, 20]),
    (0x49, "Falcon Knight", [23, 25, 28, 23, 26]),
    (0x4a, "Cleric", [20, 20, 20, 20, 20]),
    (0x4b, "Troubadour", [20, 20, 20, 20, 20]),
    (0x4c, "Valkyrie", [25, 24, 25, 24, 28]),
    (0x4d, "Dancer", [10, 10, 30, 24, 26]),
    (0x4e, "Soldier", [20, 20, 20, 20, 20]),
    (0x4f, "Necromancer", [30, 25, 25, 30, 30]),
    (0x50, "Fleet", [20, 20, 20, 30, 20]),
    (0x51, "Phantom", [20, 20, 20, 0, 0]),
];

// The trainee classes Journeyman, Pupil, and Recruit stop at level 10.
const TRAINEE_CLASSES: [u8; 3] = [0x3d, 0x3e, 0x47];

struct Stat {
    id: &'static str,
    label: &'static str,
    offset: usize,
    storage: Storage,
    mask: u32,
    min: i64,
    max: i64,
}

impl Stat {
    fn scalar(&self, unit: usize) -> rules::Scalar {
        rules::Scalar {
            offset: unit + self.offset,
            storage: self.storage,
            mask: Some(self.mask),
        }
    }
}

const fn stat(
    (id, label): (&'static str, &'static str),
    (offset, storage, mask): (usize, Storage, u32),
    (min, max): (i64, i64),
) -> Stat {
    Stat {
        id,
        label,
        offset,
        storage,
        mask,
        min,
        max,
    }
}

// Offsets and masks of the packed unit's little-endian bit fields (bmsave.h, GameSavePackedUnit).
const LEVEL: Stat = stat(("level", "level"), (0, Storage::U16Le, 0x0f80), (1, 20));
const EXPERIENCE: Stat = stat(
    ("experience", "experience"),
    (1, Storage::U16Le, 0x07f0),
    (0, 99),
);
const MAXIMUM_HEALTH: Stat = stat(
    ("maximum_hp", "maximum HP"),
    (5, Storage::U16Le, 0x03f0),
    (1, 60),
);
// Ordered like the caps in `CLASSES`.
const CAPPED_STATS: [Stat; 5] = [
    stat(
        ("power", "power"),
        (6, Storage::U8, 0x7c),
        (0, HIGHEST_STAT_CAP),
    ),
    stat(
        ("skill", "skill"),
        (6, Storage::U16Le, 0x0f80),
        (0, HIGHEST_STAT_CAP),
    ),
    stat(
        ("speed", "speed"),
        (7, Storage::U16Le, 0x01f0),
        (0, HIGHEST_STAT_CAP),
    ),
    stat(
        ("defense", "defense"),
        (8, Storage::U8, 0x3e),
        (0, HIGHEST_STAT_CAP),
    ),
    stat(
        ("resistance", "resistance"),
        (8, Storage::U16Le, 0x07c0),
        (0, HIGHEST_STAT_CAP),
    ),
];
const LUCK: Stat = stat(("luck", "luck"), (9, Storage::U8, 0xf8), (0, 30));

// Layout, slot validity, checksums, and limits:
// https://github.com/FireEmblemUniverse/fireemblem8u/tree/9b69898c1e27fa9e17283372aeb46b6bd160ee17
pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

fn slot_start(slot: usize) -> usize {
    SLOT_START + slot * SLOT_SIZE
}

fn slot_checksum(bytes: &[u8], slot: usize) -> u32 {
    let start = slot_start(slot);
    fire_emblem_block_checksum(bytes, start..start + SLOT_SIZE)
}

fn checksum_offset(slot: usize) -> usize {
    RECORD_START + slot * 0x10 + 0xc
}

fn read_u32(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap())
}

// A block record holds the magic numbers, a kind byte, a padding byte, the block's offset and
// size, and its checksum.
fn slot_valid(bytes: &[u8], slot: usize) -> bool {
    let record = RECORD_START + slot * 0x10;
    let word = |at: usize| usize::from(u16::from_le_bytes([bytes[at], bytes[at + 1]]));
    bytes[record..record + 6] == HEADER_MAGIC
        && word(record + 8) == slot_start(slot)
        && word(record + 10) == SLOT_SIZE
        && read_u32(bytes, checksum_offset(slot)) == slot_checksum(bytes, slot)
}

fn game() -> GameDefinition {
    let mut game = GameDefinition::new(
        "fire-emblem-the-sacred-stones".into(),
        "Fire Emblem: The Sacred Stones".into(),
        "gba".into(),
        SAVE_SIZE,
    );
    game.padded_sizes = vec![PADDED_SIZE];
    game.description = concat!(
        "Edits gold and each unit's level, experience, maximum HP, and stats in the three save ",
        "slots of a USA, Europe, or Japan save. The save does not record its region. Raw 32 KiB and ",
        "64 KiB saves and SharkPort exports are accepted. A unit at its level cap (20, or 10 for ",
        "trainees) has no experience, shown as 127. Stat edits cannot pass the class cap, and the ",
        "game lowers stored values above it. Names and classes are read-only; items, supports, ",
        "weapon ranks, and flags are omitted. A suspended chapter keeps its own copy of these ",
        "values; restart the chapter to see edits. Requires a game-made template.",
    )
    .into();
    game.signatures = vec![
        SignatureDefinition {
            offset: 0,
            bytes: b"AGB-FE9\0".to_vec(),
        },
        SignatureDefinition {
            offset: 8,
            bytes: HEADER_MAGIC.to_vec(),
        },
    ];
    game.runtime.verifies_checksums = true;
    game.runtime.checks.push(rules::Check::new(
        "save_checksum",
        "the Fire Emblem header checksum is invalid",
        |bytes| {
            let stored = [bytes[HEADER_CHECKSUM], bytes[HEADER_CHECKSUM + 1]];
            u16::from_le_bytes(stored) == fire_emblem_system_checksum(bytes)
        },
    ));
    game.runtime.checks.push(rules::Check::new(
        "save_empty",
        "no Fire Emblem slot is valid",
        |bytes| (0..SLOT_COUNT).any(|slot| slot_valid(bytes, slot)),
    ));
    for slot in 0..SLOT_COUNT {
        slot_rules(&mut game, slot);
    }
    debug!(
        fields = game.fields.len(),
        "built Sacred Stones save schema"
    );
    game
}

fn slot_rules(game: &mut GameDefinition, slot: usize) {
    let number = slot + 1;
    let valid = rules::Condition::new(move |bytes| Ok(slot_valid(bytes, slot)));
    game.fields.push(
        catalog_field(
            &format!("slot_{number}.party.gold"),
            &format!("Slot {number} gold"),
            slot_start(slot) + 8,
            Storage::U32Le,
        )
        .max(999_999)
        .behavior(field::FieldBehavior {
            present_when: Some(valid.clone()),
            editable_when: Some(valid),
            ..Default::default()
        }),
    );
    for index in 0..UNIT_COUNT {
        unit_rules(game, slot, index);
    }
    // Runs after the unit stores. A slot that was not valid before the edit keeps its checksum.
    game.runtime.after_edit.push(rules::Store {
        when: None,
        destination: rules::Scalar {
            offset: checksum_offset(slot),
            storage: Storage::U32Le,
            mask: None,
        },
        value: rules::ReadValue::with_original(move |original, edited| {
            Ok(i64::from(if slot_valid(original, slot) {
                slot_checksum(edited, slot)
            } else {
                read_u32(edited, checksum_offset(slot))
            }))
        }),
    });
}

fn unit_rules(game: &mut GameDefinition, slot: usize, index: usize) {
    let unit = slot_start(slot) + UNIT_START + index * UNIT_SIZE;
    let used = rules::Condition::new(move |bytes| {
        Ok(bytes[unit + CHARACTER_OFFSET] != 0 && slot_valid(bytes, slot))
    });
    let behavior = field::FieldBehavior {
        present_when: Some(used.clone()),
        editable_when: Some(used),
        ..Default::default()
    };
    let prefix = format!("slot_{}.unit_{:02}", slot + 1, index + 1);
    let label = format!("Slot {} unit {:02}", slot + 1, index + 1);
    let name = |id: &str, offset: usize, choices: Vec<FieldChoice>| {
        catalog_field(
            &format!("{prefix}.{id}"),
            &format!("{label} {id}"),
            offset,
            Storage::U8,
        )
        .choices(choices)
        .editable(false)
        .behavior(field::FieldBehavior {
            unknown_choice: Some(field::UnknownChoice {
                value: UNKNOWN_NAME.into(),
                warning: format!("This {id} has no known name."),
            }),
            ..behavior.clone()
        })
    };
    let choice = |id: u8, name: &str| FieldChoice {
        name: name.into(),
        value: i64::from(id),
    };
    game.fields.push(name(
        "character",
        unit + CHARACTER_OFFSET,
        CHARACTERS
            .iter()
            .map(|&(id, name)| choice(id, name))
            .collect(),
    ));
    game.fields.push(
        name(
            "class",
            unit,
            CLASSES
                .iter()
                .map(|&(id, name, _)| choice(id, name))
                .collect(),
        )
        .mask(u32::from(CLASS_MASK)),
    );
    let stats = [&LEVEL, &EXPERIENCE, &MAXIMUM_HEALTH]
        .into_iter()
        .chain(&CAPPED_STATS)
        .chain([&LUCK]);
    game.fields.extend(stats.map(|stat| {
        catalog_field(
            &format!("{prefix}.{}", stat.id),
            &format!("{label} {}", stat.label),
            unit + stat.offset,
            stat.storage,
        )
        .mask(stat.mask)
        .min(stat.min)
        .max(stat.max)
        .behavior(behavior.clone())
    }));
    game.runtime.after_edit.push(rules::Store {
        when: None,
        destination: EXPERIENCE.scalar(unit),
        value: rules::ReadValue::with_original(move |original, edited| {
            check_class_caps(original, edited, unit)?;
            linked_experience(original, edited, unit)
        }),
    });
}

fn level_cap(class: u8) -> i64 {
    if TRAINEE_CLASSES.contains(&class) {
        10
    } else {
        LEVEL.max
    }
}

// Refuses a changed value above the class cap. Stored values that are already above it stay.
fn check_class_caps(original: &[u8], edited: &[u8], unit: usize) -> Result<()> {
    let class = original[unit] & CLASS_MASK;
    let exceeds = |stat: &Stat, cap: i64| -> Result<bool> {
        let value = stat.scalar(unit).read(edited)?;
        Ok(value != stat.scalar(unit).read(original)? && value > cap)
    };
    if exceeds(&LEVEL, level_cap(class))? {
        return Err(validation(
            "save_level_above_class_cap",
            "the level is above the class level cap",
        ));
    }
    let Some((_, _, caps)) = CLASSES.iter().find(|(id, ..)| *id == class) else {
        return Ok(());
    };
    for (stat, cap) in CAPPED_STATS.iter().zip(caps) {
        if exceeds(stat, *cap)? {
            return Err(validation(
                "save_stat_above_class_cap",
                "a stat is above the class cap",
            ));
        }
    }
    Ok(())
}

// The experience to store: none at the level cap, and zero when a unit leaves it.
fn linked_experience(original: &[u8], edited: &[u8], unit: usize) -> Result<i64> {
    let cap = level_cap(original[unit] & CLASS_MASK);
    let old_level = LEVEL.scalar(unit).read(original)?;
    let level = LEVEL.scalar(unit).read(edited)?;
    let old_experience = EXPERIENCE.scalar(unit).read(original)?;
    let experience = EXPERIENCE.scalar(unit).read(edited)?;
    let level_changed = level != old_level;
    let experience_changed = experience != old_experience;
    if experience_changed && level == cap {
        return Err(validation(
            "save_experience_at_level_cap",
            "a unit at its level cap has no experience",
        ));
    }
    Ok(match level_changed {
        true if level == cap => EXPERIENCE_NONE,
        true if old_experience == EXPERIENCE_NONE && !experience_changed => 0,
        _ => experience,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const UNIT_1: usize = 0x4010;
    const UNIT_51: usize = 0x4718;
    const TRAINEE: usize = 0x5ba0;
    // Header checksum and slot 1 and 3 record checksums of `template`, computed outside Rust.
    const TEMPLATE_CHECKSUMS: (u16, u32, u32) = (0x5cc, 0x78854c15, 0x90b71fa3);
    // The same after slot 1 gold becomes 999999 and slot 3 unit 1 level becomes 10.
    const EDITED_CHECKSUMS: (u32, u32) = (0x293d7adb, 0x4133f027);

    fn put(bytes: &mut [u8], unit: usize, (bit, width): (usize, usize), value: u32) {
        for index in 0..width {
            let (byte, mask) = (unit + (bit + index) / 8, 1 << ((bit + index) % 8));
            bytes[byte] &= !mask;
            if value >> index & 1 == 1 {
                bytes[byte] |= mask;
            }
        }
    }

    fn resign(bytes: &mut [u8]) {
        for (record, start) in [(0x64, 0x3fc4), (0x74, 0x4d8c), (0x84, 0x5b54)] {
            if bytes[record..record + 4] != [0xff; 4] {
                let (mut sum, mut xor) = (0u16, 0u16);
                for word in bytes[start..start + 0xdc8].chunks(2) {
                    let word = u16::from_le_bytes([word[0], word[1]]);
                    (sum, xor) = (sum.wrapping_add(word), xor ^ word);
                }
                bytes[record + 12..record + 14].copy_from_slice(&sum.to_le_bytes());
                bytes[record + 14..record + 16].copy_from_slice(&xor.to_le_bytes());
            }
        }
    }

    // Slots 1 and 3 are used and slot 2 is erased.
    fn template() -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..0x8000)
            .map(|index| ((index * 31 + (index >> 8) * 7 + 5) & 0xff) as u8)
            .collect();
        bytes[..14].copy_from_slice(b"AGB-FE9\0\x24\x06\x04\x00\x0a\x20");
        bytes[0x60..0x62].copy_from_slice(&TEMPLATE_CHECKSUMS.0.to_le_bytes());
        for (record, start) in [(0x64, 0x3fc4u16), (0x84, 0x5b54)] {
            bytes[record..record + 8].copy_from_slice(b"\x24\x06\x04\x00\x0a\x20\x00\x00");
            bytes[record + 8..record + 10].copy_from_slice(&start.to_le_bytes());
            bytes[record + 10..record + 12].copy_from_slice(&0xdc8u16.to_le_bytes());
        }
        bytes[0x74..0x84].fill(0xff);
        for slot in [0x3fc4, 0x5b54] {
            bytes[slot + 8..slot + 12].copy_from_slice(&5000u32.to_le_bytes());
            for unit in 0..51 {
                bytes[slot + 0x4c + unit * 0x24 + 0x14] = 0;
            }
        }
        // (unit, character, class, level, experience)
        for (unit, character, class, level, experience) in [
            (UNIT_1, 0x01, 0x04, 5, 40),
            (UNIT_51, 0x2c, 0x11, 20, 127),
            (TRAINEE, 0x07, 0x3d, 9, 50),
        ] {
            bytes[unit + 0x14] = character;
            put(&mut bytes, unit, (0, 7), class);
            put(&mut bytes, unit, (7, 5), level);
            put(&mut bytes, unit, (12, 7), experience);
            put(&mut bytes, unit, (44, 6), 30);
            for bit in [50, 55, 60, 65, 70, 75] {
                put(&mut bytes, unit, (bit, 5), 9);
            }
        }
        resign(&mut bytes);
        bytes
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &input(bytes.to_vec()), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn fields(bytes: &[u8]) -> BTreeMap<String, SaveValue> {
        let (handler, identity) = test_handler(schemas, 0);
        handler
            .parse(&input(bytes.to_vec()), &identity)
            .unwrap()
            .fields
            .into_iter()
            .map(|field| (field.id, field.value))
            .collect()
    }

    #[test]
    fn template_checksums_match_the_reference_values() {
        let bytes = template();
        assert_eq!(
            (
                fire_emblem_system_checksum(&bytes),
                read_u32(&bytes, 0x70),
                read_u32(&bytes, 0x90)
            ),
            TEMPLATE_CHECKSUMS
        );
        let out = run(
            &bytes,
            &[
                ("slot_1.party.gold", number(999_999)),
                ("slot_3.unit_01.level", number(10)),
            ],
        )
        .unwrap();
        assert_eq!(
            (read_u32(&out, 0x70), read_u32(&out, 0x90)),
            EDITED_CHECKSUMS
        );
        assert_eq!(out[0x60..0x62], bytes[0x60..0x62]);
    }

    #[test]
    fn used_slots_and_units_show_named_fields() {
        let fields = fields(&template());
        // Gold twice and eleven fields for each of three units.
        assert_eq!(fields.len(), 2 + 3 * 11);
        assert!(!fields.keys().any(|id| id.starts_with("slot_2.")));
        for (id, name) in [
            ("slot_1.unit_01.character", "Eirika"),
            ("slot_1.unit_01.class", "Eirika Master Lord"),
            ("slot_1.unit_51.character", "Hayden"),
            ("slot_1.unit_51.class", "Hero"),
            ("slot_3.unit_01.character", "Ross"),
            ("slot_3.unit_01.class", "Journeyman"),
        ] {
            assert_eq!(fields[id], SaveValue::Enum(name.into()), "{id}");
        }
        assert_eq!(fields["slot_1.unit_51.experience"], number(127));
    }

    #[test]
    fn each_field_writes_its_limits_and_only_its_bits() {
        let bytes = template();
        let mut table = Vec::new();
        // Power, skill, speed, defense, and resistance caps of each unit's class.
        for (prefix, unit, level_max, caps) in [
            ("slot_1.unit_01", UNIT_1, 20, [24, 29, 30, 22, 25]),
            ("slot_1.unit_51", UNIT_51, 20, [25, 30, 26, 25, 22]),
            ("slot_3.unit_01", TRAINEE, 10, [20, 20, 20, 20, 20]),
        ] {
            let [power, skill, speed, defense, resistance] = caps;
            for (name, bit, width, min, max) in [
                ("level", 7, 5, 1, level_max),
                ("maximum_hp", 44, 6, 1, 60),
                ("power", 50, 5, 0, power),
                ("skill", 55, 5, 0, skill),
                ("speed", 60, 5, 0, speed),
                ("defense", 65, 5, 0, defense),
                ("resistance", 70, 5, 0, resistance),
                ("luck", 75, 5, 0, 30),
            ] {
                table.push((format!("{prefix}.{name}"), unit, (bit, width), min, max));
            }
        }
        for (id, unit, bits, min, max) in table {
            for value in [min, max] {
                let out = run(&bytes, &[(&id, number(value))]).unwrap();
                let mut expected = bytes.clone();
                put(&mut expected, unit, bits, value);
                // A level edit also links experience, which has its own test.
                if id.ends_with(".level") {
                    let experience = fields(&out)[&id.replace(".level", ".experience")].clone();
                    let SaveValue::U32(experience) = experience else {
                        panic!("experience is a number");
                    };
                    put(&mut expected, unit, (12, 7), experience);
                }
                resign(&mut expected);
                assert_eq!(out, expected, "{id} = {value}");
            }
            let too_high = run(&bytes, &[(&id, number(max + 1))]);
            assert!(too_high.is_err(), "{id} above {max}");
            if min > 0 {
                assert!(
                    run(&bytes, &[(&id, number(min - 1))]).is_err(),
                    "{id} below {min}"
                );
            }
        }
        for (id, gold) in [("slot_1.party.gold", 0x3fcc), ("slot_3.party.gold", 0x5b5c)] {
            for value in [0, 999_999] {
                let mut expected = bytes.clone();
                expected[gold..gold + 4].copy_from_slice(&u32::to_le_bytes(value));
                resign(&mut expected);
                assert_eq!(run(&bytes, &[(id, number(value))]).unwrap(), expected);
            }
            assert!(run(&bytes, &[(id, number(1_000_000))]).is_err());
        }
        for (id, unit) in [
            ("slot_1.unit_01.experience", UNIT_1),
            ("slot_3.unit_01.experience", TRAINEE),
        ] {
            for value in [0, 99] {
                let mut expected = bytes.clone();
                put(&mut expected, unit, (12, 7), value);
                resign(&mut expected);
                assert_eq!(run(&bytes, &[(id, number(value))]).unwrap(), expected);
            }
            assert!(run(&bytes, &[(id, number(100))]).is_err());
        }
        for id in ["slot_1.unit_01.character", "slot_1.unit_01.class"] {
            assert!(run(&bytes, &[(id, SaveValue::Enum("Seth".into()))]).is_err());
        }
    }

    #[test]
    fn level_and_experience_stay_linked() {
        let bytes = template();
        let level = "slot_1.unit_01.level";
        let experience = "slot_1.unit_01.experience";
        let at_cap = run(&bytes, &[(level, number(20))]).unwrap();
        assert_eq!(fields(&at_cap)[experience], number(127));
        let below = run(&at_cap, &[(level, number(19))]).unwrap();
        assert_eq!(fields(&below)[experience], number(0));
        let trainee = run(&bytes, &[("slot_3.unit_01.level", number(10))]).unwrap();
        assert_eq!(fields(&trainee)["slot_3.unit_01.experience"], number(127));
        for edits in [
            [(level, number(19)), (experience, number(55))],
            [(experience, number(55)), (level, number(19))],
        ] {
            let out = run(&at_cap, &edits).unwrap();
            assert_eq!(fields(&out)[level], number(19));
            assert_eq!(fields(&out)[experience], number(55));
        }
        for (save, edits) in [
            (&at_cap, vec![(experience, number(5))]),
            (&bytes, vec![(level, number(20)), (experience, number(5))]),
            (&bytes, vec![(experience, number(5)), (level, number(20))]),
        ] {
            assert_eq!(
                test_error_code(run(save, &edits)),
                "save_experience_at_level_cap"
            );
        }
    }

    #[test]
    fn class_caps_refuse_new_values_but_keep_stored_ones() {
        let bytes = template();
        assert_eq!(
            test_error_code(run(&bytes, &[("slot_1.unit_01.power", number(25))])),
            "save_stat_above_class_cap"
        );
        assert_eq!(
            test_error_code(run(&bytes, &[("slot_3.unit_01.level", number(11))])),
            "save_level_above_class_cap"
        );
        let mut cheated = bytes;
        put(&mut cheated, UNIT_1, (50, 5), 31);
        put(&mut cheated, UNIT_1, (7, 5), 30);
        resign(&mut cheated);
        assert_eq!(fields(&cheated)["slot_1.unit_01.power"], number(31));
        let out = run(&cheated, &[("slot_1.unit_01.luck", number(1))]).unwrap();
        let mut expected = cheated.clone();
        put(&mut expected, UNIT_1, (75, 5), 1);
        resign(&mut expected);
        assert_eq!(out, expected);
        assert!(run(&cheated, &[("slot_1.unit_01.power", number(24))]).is_ok());
        assert!(run(&cheated, &[("slot_1.unit_01.level", number(20))]).is_ok());
    }

    #[test]
    fn unknown_ids_are_shown_and_their_stats_stay_editable() {
        let mut bytes = template();
        bytes[UNIT_1 + 0x14] = 0x1b;
        put(&mut bytes, UNIT_1, (0, 7), 0x52);
        resign(&mut bytes);
        let fields = fields(&bytes);
        for id in ["slot_1.unit_01.character", "slot_1.unit_01.class"] {
            assert_eq!(fields[id], SaveValue::Enum("Unknown".into()));
        }
        assert!(run(&bytes, &[("slot_1.unit_01.power", number(30))]).is_ok());
    }

    #[test]
    fn writing_current_values_changes_nothing() {
        let bytes = template();
        let fields = fields(&bytes);
        let edits: Vec<_> = fields
            .iter()
            .filter(|(_, value)| matches!(value, SaveValue::U32(_)) && **value != number(127))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn padding_is_accepted_and_preserved() {
        let mut bytes = template();
        bytes.resize(0x10000, 0xa5);
        let out = run(&bytes, &[("slot_1.party.gold", number(1))]).unwrap();
        assert_eq!(out.len(), bytes.len());
        assert_eq!(
            changed_offsets(&bytes[0x8000..], &out[0x8000..]),
            Vec::<usize>::new()
        );
        assert_eq!(out[0x3fcc..0x3fd0], 1u32.to_le_bytes());
    }

    #[test]
    fn damaged_slots_are_hidden_and_damaged_saves_are_refused() {
        let gold = [("slot_3.party.gold", number(1))];
        let mut damaged = template();
        damaged[UNIT_1 + 1] ^= 0xff;
        assert!(!fields(&damaged).keys().any(|id| id.starts_with("slot_1.")));
        let out = run(&damaged, &gold).unwrap();
        assert_eq!(out[0x64..0x84], damaged[0x64..0x84]);
        assert_eq!(out[0x3fc4..0x4d8c], damaged[0x3fc4..0x4d8c]);
        assert!(run(&damaged, &[("slot_1.party.gold", number(1))]).is_err());
        // The magic numbers, offset, and size of the slot 1 record.
        for offset in [0x64, 0x68, 0x6c, 0x6e] {
            let mut bad = template();
            bad[offset] ^= 0xff;
            assert!(
                !fields(&bad).contains_key("slot_1.party.gold"),
                "{offset:#x}"
            );
        }
        // The game name, header magic numbers, header data, and header checksum.
        for offset in [0, 8, 0xc, 0x20, 0x60] {
            let mut bad = template();
            bad[offset] ^= 0xff;
            assert!(run(&bad, &gold).is_err(), "{offset:#x}");
        }
        let mut empty = template();
        empty[0x64..0x94].fill(0xff);
        let (handler, identity) = test_handler(schemas, 0);
        assert_eq!(
            test_error_code(handler.parse(&input(empty), &identity)),
            "save_empty"
        );
        for size in [0, 0x7fff, 0x8001, 0x20000] {
            let mut bad = template();
            bad.resize(size, 0);
            assert!(run(&bad, &gold).is_err(), "{size:#x}");
        }
    }
}
