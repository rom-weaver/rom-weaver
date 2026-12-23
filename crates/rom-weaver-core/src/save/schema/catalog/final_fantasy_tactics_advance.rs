use super::super::linked_sectors::LinkedSectors;
use super::*;
use std::ops::Range;

// Facts from two MIT projects; none of their code is copied.
// ffta-editor (header, sector links, checksum, field offsets):
// https://github.com/fanha99/ffta-editor/tree/b6b48da0289ac0dab7c2c5f2b48c625aac26fd29
// ffta-tool (the same offsets, speed, inventory halves and item names):
// https://github.com/izaac/ffta-tool/tree/1f44973391616cebcab3b1cebef6f4121671265e

const SAVE_SIZE: usize = 0x10000;
const SECTOR: usize = 0x1000;
const SIGNATURE: &[u8] = b"FFTEX000";
/// Slot 2 is the suspended battle, which is not edited.
const SLOTS: usize = 2;
/// The checksum covers this many bytes of the joined sectors. Japan covers more.
const SLOT_LENGTH: usize = 0x2fc4;

const HEADER_HERO_NAME: usize = 0x1a;
const HEADER_HERO_LEVEL: usize = 0x2e;
const HEADER_CLAN_NAME: usize = 0x52;
const HEADER_CLAN_LEVEL: usize = 0x74;
const UNITS: usize = 0x80;
const UNIT_STRIDE: usize = 0x108;
const UNIT_COUNT: usize = 24;
/// Zero for an empty unit slot.
const UNIT_KIND: usize = 0x04;
const UNIT_LEVEL: usize = 0x09;
const INVENTORY: usize = 0x1940;
const HERO_NAME: usize = 0x1f1c;
const GIL: usize = 0x1f64;
const CLAN_NAME: usize = 0x21a0;
const CLAN_LEVEL: usize = 0x21b4;

const NAME_BYTES: usize = 20;
const NAME_CHARACTERS: usize = 10;
const NAME_CODEC: &str = "ffta-name";
const MAX_GIL: i64 = 99_999_999;
const MAX_STAT: i64 = 999;
const MAX_ITEM_COUNT: i64 = 99;

/// Inventory entries are `{u16 id, u8 owned, u8 equipped}`. Equipment fills the first entries and
/// consumables the rest, one entry for each ID of its kind.
const ENTRY_BYTES: usize = 4;
const EQUIPMENT: usize = 361;
/// Zeroed room past the save: a requested count and a request flag for each item of a slot.
const SCRATCH: usize = (2 * ITEMS.len()).next_multiple_of(ENTRY_BYTES);

// Item names by ID, from 1.
const ITEMS: [&str; 375] = [
    "Shortsword",
    "Silver Sword",
    "Buster Sword",
    "Burglar Sword",
    "Gale Sword",
    "Blood Sword",
    "Restorer",
    "Vitanova",
    "Mythril Sword",
    "Victor Sword",
    "Onion Sword",
    "Chirijiraden",
    "Laglace Sword",
    "Sweep Blade",
    "Shadow Blade",
    "Sun Blade",
    "Atmos Blade",
    "Flametongue",
    "Air Blade",
    "Icebrand",
    "Kwigon Blade",
    "Ogun Blade",
    "Pearl Blade",
    "Paraiba Blade",
    "Venus Blade",
    "Materia Blade",
    "Mythril Blade",
    "Ebon Blade",
    "Adaman Blade",
    "Ayvuir Red",
    "Ayvuir Blue",
    "Blue Saber",
    "Shamshir",
    "Aqua Saber",
    "Harpe",
    "Manganese",
    "Mythril Saber",
    "Tulwar",
    "Soulsaber",
    "Defender",
    "Apocalypse",
    "Lionheart",
    "Ragnarok",
    "Lohengrin",
    "SaveTheQueen",
    "Arch Sword",
    "Excalibur",
    "Mythril Brand",
    "Excalibur 2",
    "Nagrarok",
    "Sequence",
    "Barong",
    "Ancient Sword",
    "Diamond Sword",
    "Hardedge",
    "Vigilante",
    "Zankplus",
    "Master Sword",
    "Oblige",
    "Iceprism",
    "Lurebreaker",
    "Samson Sword",
    "Falchion",
    "Predator",
    "Striborg",
    "El Cid Sword",
    "Claymore",
    "Vajra",
    "Tabarise",
    "Rhomphaia",
    "Beastsword",
    "Eclipse",
    "Estreledge",
    "Jack Knife",
    "Kris Knife",
    "Khukuri",
    "Kard",
    "Scramasax",
    "Rondell Dagger",
    "Jambiya",
    "Zorlin Shape",
    "Sword Breaker",
    "Orichalcum",
    "Cinquedea",
    "Mythril Knife",
    "Tonberrian",
    "Tiptaptwo",
    "Stinger",
    "Estoc",
    "Fleuret",
    "Scarlette",
    "Flamberge",
    "Silver Rapier",
    "Djinn Flyssa",
    "Joyeuse",
    "Mage Masher",
    "Colichemarde",
    "Gupti Aga",
    "Madu",
    "Epeprism",
    "Mythril Rapier",
    "Last Letter",
    "Diabolique",
    "Femme Fatale",
    "Aerial Hole",
    "Ninja Knife",
    "Murasame",
    "Ashura",
    "Osafune",
    "Petalchaser",
    "Kotetsu",
    "Kikuichimonji",
    "Heaven's Cloud",
    "Nosada",
    "Masamune",
    "Zanmato",
    "Mythril Epee",
    "Masamune 100",
    "Charfire",
    "Silkmoon",
    "White Staff",
    "Guard Staff",
    "Judge Staff",
    "Cure Staff",
    "Pure Staff",
    "Bless Staff",
    "Snake Staff",
    "Spring Staff",
    "Garnet Staff",
    "Cheer Staff",
    "Nirvana Staff",
    "Mythril Staff",
    "Power Staff",
    "Dream Watcher",
    "Rod",
    "Firewheel Rod",
    "Thunder Rod",
    "Sleet Rod",
    "Terre Rod",
    "Force Rod",
    "Flame Rod",
    "Thor Rod",
    "Chill Rod",
    "Stardust Rod",
    "Princess Rod",
    "Mythril Rod",
    "Heretic Rod",
    "Sapere Aude",
    "Battle Mace",
    "Energy Mace",
    "Druid Mace",
    "Sage Crosier",
    "Morning Star",
    "Mandragora",
    "Life Crosier",
    "Lotus Mace",
    "Scorpion Tail",
    "Zeus Mace",
    "Mythril Mace",
    "Cactus Stick",
    "Vesper",
    "Longbow",
    "Char Bow",
    "Thorn Bow",
    "Nail Bow",
    "Silver Bow",
    "Artemis Bow",
    "Yoichi Bow",
    "Target Bow",
    "Perseus Bow",
    "Mythril Bow",
    "Crescent Bow",
    "Malbow",
    "Windslash Bow",
    "Ranger Bow",
    "Cranequin",
    "Twin Bow",
    "Hunt Bow",
    "Fey Bow",
    "Hades Bow",
    "Nike Bow",
    "Master Bow",
    "Max's Oathbow",
    "Seventh Heaven",
    "Mythril Shot",
    "Marduk Bow",
    "Gastra Bow",
    "Arbalest",
    "Javelin",
    "Lava Spear",
    "Gae Bolg",
    "Ice Lance",
    "Partisan",
    "Kain's Lance",
    "Trident",
    "Dragon Whisker",
    "Mythril Spear",
    "Odin Lance",
    "Beastspear",
    "Bangaa Spike",
    "Demon Bell",
    "Glass Bell",
    "War Trumpet",
    "Conch Shell",
    "Earth Bell",
    "Black Quena",
    "Satyr Flute",
    "Fairy Harp",
    "Aona Flute",
    "Heal Chime",
    "Blood Strings",
    "Mythril Bell",
    "Dark Fiddle",
    "Fell Castanets",
    "Hard Knuckles",
    "Rising Sun",
    "Sick Knuckles",
    "Dream Claws",
    "Kaiser Knuckles",
    "Cat Claws",
    "Survivor",
    "White Fangs",
    "Godhand",
    "Tiger Fangs",
    "Death Claws",
    "Mythril Claws",
    "Greaseburst",
    "Magic Hands",
    "Goblin Soul",
    "Flan Soul",
    "Bomb Soul",
    "Dragon Soul",
    "Lamia Soul",
    "Bug Soul",
    "Panther Soul",
    "Malboro Soul",
    "Eye Soul",
    "Mythril Soul",
    "Dread Soul",
    "Rukavi Soul",
    "Aiot Gun",
    "Silver Cannon",
    "Riot Gun",
    "Chaos Rifle",
    "Lost Gun",
    "Peacemaker",
    "Giot Gun",
    "Longbarrel",
    "Outsider",
    "Mythril Gun",
    "Bindsnipe",
    "Calling Gun",
    "Bronze Shield",
    "Round Shield",
    "Opal Shield",
    "Ice Shield",
    "Flame Shield",
    "Aegis Shield",
    "Genji Shield",
    "Sacri Shield",
    "Shijin Shield",
    "Choco Shield",
    "La Seraphica",
    "Reverie Shield",
    "Bronze Helm",
    "Iron Helm",
    "Opal Helm",
    "Cross Helm",
    "Diamond Helm",
    "Genji Helm",
    "Parade Helm",
    "Hanya Helm",
    "Bangaa Helm",
    "Cachusha",
    "Barette",
    "Ribbon",
    "Feather Cap",
    "Circlet",
    "Green Beret",
    "Headband",
    "Wizard Hat",
    "Gold Hairpin",
    "Thief Hat",
    "Black Hat",
    "White Hat",
    "Acacia Hat",
    "Tiara",
    "Cuirass",
    "Bronze Armor",
    "Iron Armor",
    "Platemail",
    "Gold Armor",
    "Diamond Armor",
    "Opal Armor",
    "Carabini Mail",
    "Mirror Mail",
    "Dragon Mail",
    "Genji Armor",
    "Maximillian",
    "Adaman Armor",
    "Materia Armor",
    "Peytral",
    "Leather Garb",
    "Chain Plate",
    "Adaman Vest",
    "Survival Vest",
    "Brigandine",
    "Judo Uniform",
    "Power Sash",
    "Gaia Gear",
    "Minerva Plate",
    "Ninja Gear",
    "Dark Gear",
    "Wygar",
    "Mirage Vest",
    "Rubber Suit",
    "Bone Plate",
    "Onlyone",
    "Brint Set",
    "Galmia Set",
    "Judge Coat",
    "Temple Cloth",
    "Hempen Robe",
    "Silken Robe",
    "Magus Robe",
    "Mistle Robe",
    "Blaze Robe",
    "Thunder Robe",
    "Flurry Robe",
    "White Robe",
    "Black Robe",
    "Light Robe",
    "Lordly Robe",
    "Silver Coat",
    "Red Robe",
    "Sage Robe",
    "Magic Robe",
    "Reaper Cloak",
    "Battle Boots",
    "Spiked Boots",
    "Dash Boots",
    "Red Boots",
    "Feather Boots",
    "Germinas",
    "Galmia Shoes",
    "Fairy Shoes",
    "Caligula",
    "Ninja Tabi",
    "Gauntlets",
    "Thief Armlets",
    "Bracers",
    "Genji Armlets",
    "Fire Mitts",
    "Bone Armlets",
    "Fortune Ring",
    "Magic Ring",
    "Angel Ring",
    "Scarab",
    "Ruby Earring",
    "Star Armlet",
    "Mindu Gem",
    "Potion",
    "Hi Potion",
    "X Potion",
    "Ether",
    "Elixir",
    "Antidote",
    "Eye Drops",
    "Echo Screen",
    "Maiden Kiss",
    "Soft",
    "Holy Water",
    "Bandage",
    "Cureall",
    "Phoenix Down",
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game()],
        BTreeMap::from([(NAME_CODEC.into(), name_codec())]),
        false,
    )
}

fn game() -> GameDefinition {
    let failure = runtime::Failure {
        code: "save_checksum".into(),
        message: "no Final Fantasy Tactics Advance save slot has a valid checksum; Japanese saves \
            are not supported"
            .into(),
    };
    let runtime = runtime::Runtime {
        layout: Some(layout::Layout {
            groups: (0..SLOTS).map(slot_group).collect(),
        }),
        logical_size: Some(SAVE_SIZE + SLOTS * SCRATCH),
        verifies_checksums: true,
        recognition: Some(runtime::Recognition {
            checks: Vec::new(),
            reasons: vec![
                SaveRecognitionReason::SignatureValid,
                SaveRecognitionReason::ChecksumValid,
            ],
            confidence: SaveRecognitionConfidence::High,
            incomplete_confidence: None,
            selected_reason: true,
            empty_top_level_reasons: false,
        }),
        recovery: Some(runtime::Recovery {
            no_valid: failure.clone(),
            incomplete: None,
            damaged: None,
            unrecoverable: Some(runtime::RecoveryOutcome {
                state: SaveIntegrityState::ValidWithWarnings,
                disable_editing: false,
                issue: Some(runtime::Failure {
                    code: failure.code,
                    message: "slot {slot} has a bad checksum".into(),
                }),
                warning: Some("Slot {slot} has a bad checksum and is not shown".into()),
                field_warning: None,
                edit_error: None,
                parse_error: None,
                section_id: false,
            }),
            differing: None,
            active_group: false,
            zero_counter: false,
        }),
        after_edit: (0..SLOTS)
            .flat_map(|slot| {
                name_stores(slot)
                    .chain(linked_stores(slot))
                    .chain(health_stores(slot))
                    .chain(inventory_stores(slot))
            })
            .collect(),
        ..Default::default()
    };
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits the two save slots of USA and Europe cartridge saves; Japanese saves \
            are not supported. A suspended battle keeps its own copy of the game, so resuming it \
            ignores these edits. Changing a level does not recompute stats. Names use up to 10 of \
            these characters: A-Z a-z 0-9 space . , ? ! ' - ー (the Japanese long-vowel mark)"
            .into(),
        runtime,
        ..GameDefinition::new(
            "final-fantasy-tactics-advance".into(),
            "Final Fantasy Tactics Advance (USA, Europe)".into(),
            "game-boy-advance".into(),
            SAVE_SIZE,
        )
    }
}

fn group_id(slot: usize) -> String {
    format!("slot_{}", slot + 1)
}

fn slot_base(slot: usize) -> usize {
    slot * SLOT_LENGTH
}

fn scratch_base(slot: usize) -> usize {
    SAVE_SIZE + slot * SCRATCH
}

fn slot_group(slot: usize) -> layout::Group {
    LinkedSectors {
        sector_size: SECTOR,
        signature: SIGNATURE.to_vec(),
        slot_offset: 0x10,
        slot: slot as u8,
        counter_offset: 0x08,
        crc_offset: 0x0c,
        crc_zeroed: vec![0x0c..0x10, 0x12..0x17],
        // Byte 0x12 names the header's own sector.
        links: vec![0x13, 0x14],
    }
    .into_group(
        group_id(slot),
        slot_base(slot)..slot_base(slot) + SLOT_LENGTH,
    )
}

// Name characters are two bytes each, read as one big-endian unit, and a zero byte ends the name.
fn name_codec() -> text::TextCodec {
    let mut codec = ascii_name_codec("", NAME_CHARACTERS, 0, true, "name");
    codec.unit = text::TextUnit::U16Be;
    // The byte after the ending zero can be anything.
    codec.terminators = (0..=0xff).collect();
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    let mut glyphs = glyph_runs(&[
        (0x80a6, "0123456789"),
        (0x80b0, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        (0x80ca, "abcdefghijklmnopqrstuvwxyz"),
    ]);
    glyphs.extend([
        (' ', 0x4073),
        ('ー', 0x80a5),
        ('.', 0x80e4),
        ('?', 0x80ea),
        ('!', 0x80eb),
        (',', 0x80ec),
        ('\'', 0x80f4),
        ('-', 0x80fe),
    ]);
    with_glyphs(codec, &glyphs)
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let base = slot_base(slot);
    let number = slot + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            offset,
            storage,
        );
        field.behavior.group = Some(group_id(slot));
        field
    };
    let name = |id: &str, label: &str, offset: usize| {
        name_text(
            field(id, label, base + offset, Storage::Ascii),
            NAME_BYTES as u8,
            NAME_CHARACTERS as u8,
            NAME_CODEC,
        )
    };
    let mut fields = vec![
        name("clan.hero_name", "hero name", HERO_NAME),
        name("clan.name", "clan name", CLAN_NAME),
        field("clan.level", "clan level", base + CLAN_LEVEL, Storage::U8)
            .min(1)
            .max(99),
        field("clan.gil", "gil", base + GIL, Storage::U32Le)
            .min(0)
            .max(MAX_GIL),
    ];
    for unit in 0..UNIT_COUNT {
        let record = base + UNITS + unit * UNIT_STRIDE;
        // `(id, label, record offset, storage, minimum, maximum)`
        let stats = [
            ("level", "level", UNIT_LEVEL, Storage::U8, 1, 50),
            ("experience", "experience", 0x0a, Storage::U8, 0, 99),
            ("hit_points", "HP", 0x18, Storage::U16Le, 0, MAX_STAT),
            (
                "max_hit_points",
                "maximum HP",
                0x1a,
                Storage::U16Le,
                1,
                MAX_STAT,
            ),
            ("magic_points", "MP", 0x1c, Storage::U16Le, 0, MAX_STAT),
            (
                "max_magic_points",
                "maximum MP",
                0x1e,
                Storage::U16Le,
                0,
                MAX_STAT,
            ),
            (
                "weapon_attack",
                "weapon attack",
                0x20,
                Storage::U16Le,
                0,
                MAX_STAT,
            ),
            (
                "weapon_defense",
                "weapon defense",
                0x22,
                Storage::U16Le,
                0,
                MAX_STAT,
            ),
            (
                "magic_power",
                "magic power",
                0x24,
                Storage::U16Le,
                0,
                MAX_STAT,
            ),
            (
                "magic_resistance",
                "magic resistance",
                0x26,
                Storage::U16Le,
                0,
                MAX_STAT,
            ),
            ("speed", "speed", 0xd2, Storage::U16Le, 0, MAX_STAT),
        ];
        for (id, label, offset, storage, min, max) in stats {
            let mut stat = field(
                &format!("unit_{:02}.{id}", unit + 1),
                &format!("unit {} {label}", unit + 1),
                record + offset,
                storage,
            )
            .min(min)
            .max(max);
            stat.behavior.present_when = Some(rules::Condition::new(move |bytes| {
                Ok(bytes[record + UNIT_KIND] != 0)
            }));
            fields.push(stat);
        }
    }
    for (index, item) in ITEMS.iter().enumerate() {
        let kind = if index < EQUIPMENT {
            "equipment"
        } else {
            "consumables"
        };
        let slug = item.to_lowercase().replace('\'', "").replace(' ', "_");
        let offset = scratch_base(slot) + index;
        let mut count = field(&format!("{kind}.{slug}"), item, offset, Storage::U8)
            .min(0)
            .max(MAX_ITEM_COUNT);
        count.behavior.read = Some(rules::ReadValue::new(move |bytes| {
            Ok(owned(bytes, slot, index + 1))
        }));
        count.behavior.on_edit = vec![rules::Store::new(byte_scalar(offset + ITEMS.len()), |_| {
            Ok(1)
        })];
        fields.push(count);
    }
    fields
}

fn byte_scalar(offset: usize) -> rules::Scalar {
    rules::Scalar {
        offset,
        storage: Storage::U8,
        mask: None,
    }
}

// The units before the first one with a zero high byte.
fn name_characters(name: &[u8]) -> impl Iterator<Item = &[u8]> {
    name.chunks_exact(2).take_while(|unit| unit[0] != 0)
}

// Rewriting the same name keeps the bytes after its end. Refuses a newly emptied name.
fn name_stores(slot: usize) -> impl Iterator<Item = rules::Store> {
    [HERO_NAME, CLAN_NAME].into_iter().flat_map(move |name| {
        let name = slot_base(slot) + name;
        (name..name + NAME_BYTES).map(move |offset| {
            byte_store_from_original(offset, None, move |original, bytes| {
                let stored = name..name + NAME_BYTES;
                if name_characters(&original[stored.clone()]).eq(name_characters(&bytes[stored])) {
                    return Ok(i64::from(original[offset]));
                }
                if bytes[name] == 0 {
                    return Err(validation(
                        "save_name_empty",
                        "a hero or clan name cannot be empty",
                    ));
                }
                Ok(i64::from(bytes[offset]))
            })
        })
    })
}

// Copies each value the load menu repeats into the header, when the edit changes it.
fn linked_stores(slot: usize) -> impl Iterator<Item = rules::Store> {
    let base = slot_base(slot);
    // `(source, header copy, length)`
    let links = [
        (HERO_NAME, HEADER_HERO_NAME, NAME_BYTES),
        (CLAN_NAME, HEADER_CLAN_NAME, NAME_BYTES),
        (UNITS + UNIT_LEVEL, HEADER_HERO_LEVEL, 1),
        (CLAN_LEVEL, HEADER_CLAN_LEVEL, 1),
    ];
    links.into_iter().flat_map(move |(source, copy, length)| {
        let source = base + source;
        (0..length).map(move |index| {
            let from = source + index;
            let to = base + copy + index;
            byte_store_from_original(to, None, move |original, bytes| {
                let changed = original[source..source + length] != bytes[source..source + length];
                Ok(i64::from(bytes[if changed { from } else { to }]))
            })
        })
    })
}

// Refuses current points above the maximum only when this edit causes it.
fn health_stores(slot: usize) -> impl Iterator<Item = rules::Store> {
    (0..UNIT_COUNT).flat_map(move |unit| {
        let record = slot_base(slot) + UNITS + unit * UNIT_STRIDE;
        [
            (
                record + 0x18,
                "save_hit_points_above_maximum",
                "HP cannot be above the maximum",
            ),
            (
                record + 0x1c,
                "save_magic_points_above_maximum",
                "MP cannot be above the maximum",
            ),
        ]
        .map(|(offset, code, message)| {
            let current = rules::Scalar {
                offset,
                storage: Storage::U16Le,
                mask: None,
            };
            let maximum = rules::Scalar {
                offset: offset + 2,
                ..current.clone()
            };
            rules::Store {
                when: None,
                destination: current.clone(),
                value: rules::ReadValue::with_original(move |original, bytes| {
                    let value = current.read(bytes)?;
                    let limit = maximum.read(bytes)?;
                    let caused =
                        value != current.read(original)? || limit < maximum.read(original)?;
                    if caused && value > limit {
                        return Err(validation(code, message));
                    }
                    Ok(value)
                }),
            }
        })
    })
}

fn entry(bytes: &[u8], slot: usize, index: usize) -> (usize, i64, i64) {
    let at = slot_base(slot) + INVENTORY + index * ENTRY_BYTES;
    (
        usize::from(u16::from_le_bytes([bytes[at], bytes[at + 1]])),
        i64::from(bytes[at + 2]),
        i64::from(bytes[at + 3]),
    )
}

/// The entries of the item's kind. The game searches no others for it.
fn entries_of_kind(item: usize) -> Range<usize> {
    if item <= EQUIPMENT {
        0..EQUIPMENT
    } else {
        EQUIPMENT..ITEMS.len()
    }
}

fn owned(bytes: &[u8], slot: usize, item: usize) -> i64 {
    entries_of_kind(item)
        .map(|index| entry(bytes, slot, index))
        .find(|(listed, ..)| *listed == item)
        .map_or(0, |(_, count, _)| count)
}

fn requested(bytes: &[u8], slot: usize, item: usize) -> Option<i64> {
    let count = scratch_base(slot) + item - 1;
    (bytes[count + ITEMS.len()] != 0).then(|| i64::from(bytes[count]))
}

/// The list after the requested counts apply. An item keeps its first entry, even at count 0, and
/// new items take the free entries of their kind in item order.
fn planned_list(bytes: &[u8], slot: usize) -> Result<Vec<(usize, i64, i64)>> {
    let mut list: Vec<_> = (0..ITEMS.len())
        .map(|index| entry(bytes, slot, index))
        .collect();
    for item in 1..=ITEMS.len() {
        let Some(requested) = requested(bytes, slot, item) else {
            continue;
        };
        let entries = &mut list[entries_of_kind(item)];
        if let Some((_, count, equipped)) = entries.iter_mut().find(|(listed, ..)| *listed == item)
        {
            if requested < *count && requested < *equipped {
                return Err(validation(
                    "save_item_equipped",
                    "an item count cannot be lower than the number equipped",
                ));
            }
            *count = requested;
        } else if requested > 0 {
            let free = entries.iter_mut().find(|(listed, ..)| *listed == 0);
            let (listed, count, _) = free.ok_or_else(|| {
                validation(
                    "save_inventory_full",
                    "the item list is full, so a new item cannot be added",
                )
            })?;
            (*listed, *count) = (item, requested);
        }
    }
    Ok(list)
}

// Writes each list entry from the requested counts, then zeroes the requests.
fn inventory_stores(slot: usize) -> impl Iterator<Item = rules::Store> {
    let word = |offset: usize| rules::Scalar {
        offset,
        storage: Storage::U32Le,
        mask: None,
    };
    let has_requests = move |bytes: &[u8]| {
        let flags = scratch_base(slot) + ITEMS.len();
        Ok(bytes[flags..flags + ITEMS.len()].contains(&1))
    };
    let entries = (0..ITEMS.len()).map(move |index| rules::Store {
        when: Some(rules::Condition::new(has_requests)),
        destination: word(slot_base(slot) + INVENTORY + index * ENTRY_BYTES),
        value: rules::ReadValue::new(move |bytes| {
            let (item, count, equipped) = planned_list(bytes, slot)?[index];
            Ok(item as i64 | (count << 16) | (equipped << 24))
        }),
    });
    let clears = (scratch_base(slot)..scratch_base(slot) + SCRATCH)
        .step_by(ENTRY_BYTES)
        .map(move |offset| rules::Store::new(word(offset), |_| Ok(0)));
    entries.chain(clears)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLOT_SECTORS: [[usize; 3]; 2] = [[6, 3, 9], [1, 12, 4]];
    const OLD_SECTORS: [usize; 3] = [0, 2, 5];

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    fn number(value: i64) -> SaveValue {
        u32::try_from(value).map_or(SaveValue::I32(value as i32), SaveValue::U32)
    }

    /// Reads byte `offset` of the slot stored in `sectors`.
    fn at(sectors: [usize; 3], offset: usize) -> usize {
        sectors[offset / 0x1000] * 0x1000 + offset % 0x1000
    }

    fn put(save: &mut [u8], sectors: [usize; 3], offset: usize, data: &[u8]) {
        for (index, byte) in data.iter().enumerate() {
            save[at(sectors, offset + index)] = *byte;
        }
    }

    fn crc(save: &[u8], sectors: [usize; 3], length: usize) -> u32 {
        let mut joined: Vec<u8> = (0..length)
            .map(|offset| save[at(sectors, offset)])
            .collect();
        joined[0x0c..0x10].fill(0);
        joined[0x12..0x17].fill(0);
        !joined.iter().fold(!0u32, |crc, byte| {
            (0..8).fold(crc ^ u32::from(*byte), |crc, _| {
                (crc >> 1) ^ (0xedb8_8320 & 0u32.wrapping_sub(crc & 1))
            })
        })
    }

    fn seal(save: &mut [u8], sectors: [usize; 3]) {
        let value = crc(save, sectors, 0x2fc4);
        put(save, sectors, 0x0c, &value.to_le_bytes());
    }

    fn slot(save: &mut [u8], number: u8, counter: u32, sectors: [usize; 3]) {
        for sector in sectors {
            save[sector * 0x1000..][..0x1000].fill(0);
        }
        put(save, sectors, 0, b"FFTEX000");
        put(save, sectors, 8, &counter.to_le_bytes());
        put(save, sectors, 0x10, &[number]);
        let links = [sectors[0] as u8, sectors[1] as u8, sectors[2] as u8, 15];
        put(save, sectors, 0x12, &links);
        let marche = [
            0x80, 0xbc, 0x80, 0xca, 0x80, 0xdb, 0x80, 0xcc, 0x80, 0xd1, 0x80, 0xce,
        ];
        let nutsy = [0x80, 0xbd, 0x80, 0xde, 0x80, 0xdd, 0x80, 0xdc, 0x80, 0xe2];
        for offset in [0x1a, 0x1f1c] {
            put(save, sectors, offset, &marche);
        }
        for offset in [0x52, 0x21a0] {
            put(save, sectors, offset, &nutsy);
        }
        put(save, sectors, 0x2e, &[7]);
        put(save, sectors, 0x74, &[5, 0]);
        put(save, sectors, 0x21b4, &[5, 40]);
        put(save, sectors, 0x1f64, &5000u32.to_le_bytes());
        // Units 1 and 24 are occupied; the others stay empty.
        for record in [0x80, 0x1838] {
            put(save, sectors, record + 4, &[1]);
            put(save, sectors, record + 9, &[7, 30]);
            for (offset, value) in [
                (0x18, 90u16),
                (0x1a, 100),
                (0x1c, 40),
                (0x1e, 50),
                (0x20, 101),
                (0x22, 102),
                (0x24, 103),
                (0x26, 104),
                (0xd2, 105),
            ] {
                put(save, sectors, record + offset, &value.to_le_bytes());
            }
        }
        // Shortsword: 3 owned, 2 equipped. Potion: 10 owned, first consumable entry.
        put(save, sectors, 0x1940, &[1, 0, 3, 2]);
        put(save, sectors, 0x1ee4, &[0x6a, 0x01, 10, 0]);
        seal(save, sectors);
    }

    fn fixture() -> Vec<u8> {
        let mut save = vec![0xff; 0x10000];
        slot(&mut save, 0, 2, OLD_SECTORS);
        slot(&mut save, 0, 9, SLOT_SECTORS[0]);
        slot(&mut save, 1, 4, SLOT_SECTORS[1]);
        save
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn run(save: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &input(save.to_vec()), edits)
    }

    fn document(save: &[u8]) -> SaveDocument {
        let (handler, identity) = test_handler(schemas, 0);
        handler.parse(&input(save.to_vec()), &identity).unwrap()
    }

    fn value(document: &SaveDocument, id: &str) -> Option<SaveValue> {
        document
            .fields
            .iter()
            .find(|field| field.id == id)
            .map(|field| field.value.clone())
    }

    /// The save with `data` written into one slot and its checksum repaired.
    fn expected(save: &[u8], slot: usize, writes: &[(usize, &[u8])]) -> Vec<u8> {
        let mut out = save.to_vec();
        for (offset, data) in writes {
            put(&mut out, SLOT_SECTORS[slot], *offset, data);
        }
        seal(&mut out, SLOT_SECTORS[slot]);
        out
    }

    fn is_recognized(save: Vec<u8>) -> bool {
        let (handler, _) = test_handler(schemas, 0);
        matches!(
            handler.recognize(&input(save)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn recognizes_only_a_signed_slot_with_the_usa_and_europe_checksum() {
        let save = fixture();
        assert!(is_recognized(save.clone()));
        assert!(!is_recognized(save[..0x8000].to_vec()), "wrong size");
        assert!(!is_recognized(vec![0xff; 0x10000]), "erased");
        let mut unsigned = save.clone();
        for sectors in SLOT_SECTORS.into_iter().chain([OLD_SECTORS]) {
            put(&mut unsigned, sectors, 0, b"FFTEX001");
            seal(&mut unsigned, sectors);
        }
        assert!(!is_recognized(unsigned), "other signature");
        let mut battle_only = vec![0xff; 0x10000];
        slot(&mut battle_only, 2, 1, SLOT_SECTORS[0]);
        assert!(!is_recognized(battle_only), "suspended battle only");
        // Japan checksums 0x2fd4 bytes of the same sectors.
        let mut japan = save;
        for sectors in SLOT_SECTORS {
            put(&mut japan, sectors, 0x2fc4, &[1; 16]);
            let value = crc(&japan, sectors, 0x2fd4);
            put(&mut japan, sectors, 0x0c, &value.to_le_bytes());
        }
        assert!(!is_recognized(japan.clone()), "Japan");
        let (handler, identity) = test_handler(schemas, 0);
        assert_eq!(
            test_error_code(handler.parse(&input(japan), &identity)),
            "save_checksum"
        );
    }

    #[test]
    fn reads_and_writes_the_documented_offsets() {
        let save = fixture();
        let document = document(&save);
        // `(field, offset in the slot, stored width, current value)`
        let table: [(&str, usize, usize, i64); 26] = [
            ("clan.level", 0x21b4, 1, 5),
            ("clan.gil", 0x1f64, 4, 5000),
            ("unit_01.level", 0x89, 1, 7),
            ("unit_01.experience", 0x8a, 1, 30),
            ("unit_01.hit_points", 0x98, 2, 90),
            ("unit_01.max_hit_points", 0x9a, 2, 100),
            ("unit_01.magic_points", 0x9c, 2, 40),
            ("unit_01.max_magic_points", 0x9e, 2, 50),
            ("unit_01.weapon_attack", 0xa0, 2, 101),
            ("unit_01.weapon_defense", 0xa2, 2, 102),
            ("unit_01.magic_power", 0xa4, 2, 103),
            ("unit_01.magic_resistance", 0xa6, 2, 104),
            ("unit_01.speed", 0x152, 2, 105),
            ("unit_24.level", 0x1841, 1, 7),
            ("unit_24.experience", 0x1842, 1, 30),
            ("unit_24.hit_points", 0x1850, 2, 90),
            ("unit_24.speed", 0x190a, 2, 105),
            // Counts live in entry byte 2; absent items report 0.
            ("equipment.shortsword", 0x1942, 1, 3),
            ("consumables.potion", 0x1ee6, 1, 10),
            ("equipment.silver_sword", 0x1946, 1, 0),
            ("equipment.mindu_gem", 0, 0, 0),
            ("consumables.phoenix_down", 0, 0, 0),
            ("unit_01.level", 0x89, 1, 7),
            ("unit_24.magic_points", 0x1854, 2, 40),
            ("unit_24.max_hit_points", 0x1852, 2, 100),
            ("unit_24.magic_resistance", 0x185e, 2, 104),
        ];
        for slot in 0..2 {
            for (id, offset, width, current) in table {
                let id = format!("slot_{}.{id}", slot + 1);
                assert_eq!(value(&document, &id), Some(number(current)), "{id}");
                if width == 0 || current == 0 {
                    continue;
                }
                let stored = &save[at(SLOT_SECTORS[slot], offset)..][..width];
                assert_eq!(
                    stored,
                    &(current as u32).to_le_bytes()[..width],
                    "{id} offset"
                );
            }
        }
        for slot in ["slot_1", "slot_2"] {
            let id = format!("{slot}.clan.hero_name");
            assert_eq!(value(&document, &id), Some(text("Marche")));
            let id = format!("{slot}.clan.name");
            assert_eq!(value(&document, &id), Some(text("Nutsy")));
            assert_eq!(value(&document, &format!("{slot}.unit_02.level")), None);
        }
        assert_eq!(document.fields.len(), 2 * (4 + 2 * 11 + 375));
    }

    #[test]
    fn accepts_both_limits_and_rejects_one_past_them() {
        let save = fixture();
        // `(field, offset, width, minimum, maximum)`
        let table: [(&str, usize, usize, i64, i64); 12] = [
            ("clan.level", 0x21b4, 1, 1, 99),
            ("clan.gil", 0x1f64, 4, 0, 99_999_999),
            ("unit_24.level", 0x1841, 1, 1, 50),
            ("unit_24.experience", 0x1842, 1, 0, 99),
            ("unit_24.max_hit_points", 0x1852, 2, 90, 999),
            ("unit_24.max_magic_points", 0x1856, 2, 40, 999),
            ("unit_24.weapon_attack", 0x1858, 2, 0, 999),
            ("unit_24.weapon_defense", 0x185a, 2, 0, 999),
            ("unit_24.magic_power", 0x185c, 2, 0, 999),
            ("unit_24.magic_resistance", 0x185e, 2, 0, 999),
            ("unit_24.speed", 0x190a, 2, 0, 999),
            ("equipment.silver_sword", 0x1946, 1, 0, 99),
        ];
        for (id, offset, width, min, max) in table {
            for slot in 0..2 {
                let id = format!("slot_{}.{id}", slot + 1);
                for limit in [min, max] {
                    let out = run(&save, &[(&id, number(limit))]).unwrap();
                    assert_eq!(value(&document(&out), &id), Some(number(limit)), "{id}");
                    if id.ends_with("silver_sword") {
                        continue;
                    }
                    let stored = (limit as u32).to_le_bytes();
                    let mut writes = vec![(offset, &stored[..width])];
                    let header = [limit as u8];
                    if id.ends_with("clan.level") {
                        writes.push((0x74, &header));
                    }
                    assert_eq!(out, expected(&save, slot, &writes), "{id} {limit}");
                }
                let code = test_error_code(run(&save, &[(&id, number(max + 1))]));
                assert_eq!(code, "save_value_range", "{id}");
            }
        }
        for (id, value) in [
            ("slot_1.unit_01.level", 0),
            ("slot_1.clan.level", 0),
            ("slot_1.unit_01.max_hit_points", 0),
        ] {
            let code = test_error_code(run(&save, &[(id, number(value))]));
            assert_eq!(code, "save_value_range", "{id}");
        }
    }

    #[test]
    fn current_points_stay_within_the_maximum_only_for_new_edits() {
        let save = fixture();
        for (current, maximum, code) in [
            (
                "hit_points",
                "max_hit_points",
                "save_hit_points_above_maximum",
            ),
            (
                "magic_points",
                "max_magic_points",
                "save_magic_points_above_maximum",
            ),
        ] {
            let current = format!("slot_1.unit_01.{current}");
            let maximum = format!("slot_1.unit_01.{maximum}");
            let refused = |edits: &[(&str, SaveValue)]| test_error_code(run(&save, edits));
            assert_eq!(refused(&[(&current, number(101))]), code);
            assert_eq!(refused(&[(&maximum, number(10))]), code);
            for edits in [
                [
                    (current.as_str(), number(500)),
                    (maximum.as_str(), number(600)),
                ],
                [
                    (maximum.as_str(), number(600)),
                    (current.as_str(), number(500)),
                ],
            ] {
                run(&save, &edits).unwrap();
            }
        }
        // A save that already exceeds the maximum accepts other edits and a higher maximum.
        let mut cheated = save.clone();
        put(&mut cheated, SLOT_SECTORS[0], 0x9c, &999u16.to_le_bytes());
        seal(&mut cheated, SLOT_SECTORS[0]);
        for edit in [
            ("slot_1.clan.gil", 1),
            ("slot_1.unit_01.max_magic_points", 500),
            ("slot_1.unit_01.magic_points", 45),
        ] {
            run(&cheated, &[(edit.0, number(edit.1))]).unwrap();
        }
    }

    #[test]
    fn names_update_the_header_copy_and_the_checksum() {
        let save = fixture();
        for (id, body, header) in [
            ("slot_2.clan.hero_name", 0x1f1c, 0x1a),
            ("slot_2.clan.name", 0x21a0, 0x52),
        ] {
            let cases: [(&str, [u16; 10]); 3] = [
                ("A", [0x80b0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
                (
                    "Zz09 .?!,'",
                    [
                        0x80c9, 0x80e3, 0x80a6, 0x80af, 0x4073, 0x80e4, 0x80ea, 0x80eb, 0x80ec,
                        0x80f4,
                    ],
                ),
                ("a-ー", [0x80ca, 0x80fe, 0x80a5, 0, 0, 0, 0, 0, 0, 0]),
            ];
            for (name, codes) in cases {
                let stored: Vec<u8> = codes.iter().flat_map(|code| code.to_be_bytes()).collect();
                let out = run(&save, &[(id, text(name))]).unwrap();
                let writes: [(usize, &[u8]); 2] = [(body, &stored), (header, &stored)];
                assert_eq!(out, expected(&save, 1, &writes), "{name}");
                assert_eq!(value(&document(&out), id), Some(text(name)));
            }
            assert_eq!(
                test_error_code(run(&save, &[(id, text(""))])),
                "save_name_empty"
            );
            for (name, code) in [
                ("ABCDEFGHIJK", "save_name_length"),
                ("a_b", "save_name_charset"),
                ("é", "save_name_charset"),
            ] {
                assert_eq!(
                    test_error_code(run(&save, &[(id, text(name))])),
                    code,
                    "{name}"
                );
            }
        }
        // An unknown character reads as a replacement, and a differing header survives other edits.
        let mut odd = save;
        put(&mut odd, SLOT_SECTORS[0], 0x1f1c, &[0x81, 0x08]);
        put(&mut odd, SLOT_SECTORS[0], 0x52, &[0x80, 0xb0]);
        put(&mut odd, SLOT_SECTORS[0], 0x2e, &[9]);
        put(&mut odd, SLOT_SECTORS[0], 0x75, &[3]);
        seal(&mut odd, SLOT_SECTORS[0]);
        assert_eq!(
            value(&document(&odd), "slot_1.clan.hero_name"),
            Some(text("\u{fffd}arche"))
        );
        let out = run(&odd, &[("slot_1.clan.gil", number(1))]).unwrap();
        assert_eq!(out, expected(&odd, 0, &[(0x1f64, &[1, 0, 0, 0])]));
    }

    #[test]
    fn unit_and_clan_levels_update_their_header_copies() {
        let save = fixture();
        let out = run(&save, &[("slot_1.unit_01.level", number(33))]).unwrap();
        assert_eq!(out, expected(&save, 0, &[(0x89, &[33]), (0x2e, &[33])]));
        let out = run(&save, &[("slot_1.unit_24.level", number(33))]).unwrap();
        assert_eq!(out, expected(&save, 0, &[(0x1841, &[33])]));
    }

    #[test]
    fn item_counts_update_or_add_entries_in_their_half_of_the_list() {
        let save = fixture();
        let out = run(
            &save,
            &[
                ("slot_1.equipment.mindu_gem", number(4)),
                ("slot_1.equipment.shortsword", number(2)),
                ("slot_1.equipment.silver_sword", number(99)),
                ("slot_1.consumables.phoenix_down", number(1)),
                ("slot_1.consumables.potion", number(0)),
                ("slot_1.consumables.hi_potion", number(0)),
            ],
        )
        .unwrap();
        // New entries take the first free places in item order. A count of 0 adds none.
        let writes: [(usize, &[u8]); 5] = [
            (0x1942, &[2]),
            (0x1944, &[2, 0, 99, 0]),
            (0x1948, &[0x69, 0x01, 4, 0]),
            (0x1ee6, &[0]),
            (0x1ee8, &[0x77, 0x01, 1, 0]),
        ];
        assert_eq!(out, expected(&save, 0, &writes));
        assert_eq!(
            value(&document(&out), "slot_1.equipment.mindu_gem"),
            Some(number(4))
        );
    }

    #[test]
    fn an_item_listed_twice_changes_only_in_its_first_entry() {
        let mut save = fixture();
        put(&mut save, SLOT_SECTORS[0], 0x1944, &[1, 0, 7, 0]);
        seal(&mut save, SLOT_SECTORS[0]);
        let id = "slot_1.equipment.shortsword";
        assert_eq!(value(&document(&save), id), Some(number(3)));
        let out = run(&save, &[(id, number(5))]).unwrap();
        assert_eq!(out, expected(&save, 0, &[(0x1942, &[5])]));
    }

    #[test]
    fn items_are_searched_only_in_the_entries_of_their_kind() {
        let mut save = fixture();
        // Mindu Gem (equipment) in a consumable entry, Potion in an equipment entry.
        put(&mut save, SLOT_SECTORS[0], 0x1ee8, &[0x69, 0x01, 6, 0]);
        put(&mut save, SLOT_SECTORS[0], 0x1944, &[0x6a, 0x01, 8, 0]);
        seal(&mut save, SLOT_SECTORS[0]);
        let document = document(&save);
        let gem = "slot_1.equipment.mindu_gem";
        assert_eq!(value(&document, gem), Some(number(0)));
        let potion = value(&document, "slot_1.consumables.potion");
        assert_eq!(potion, Some(number(10)));
        let out = run(&save, &[(gem, number(2))]).unwrap();
        assert_eq!(out, expected(&save, 0, &[(0x1948, &[0x69, 0x01, 2, 0])]));
    }

    #[test]
    fn item_counts_cannot_fall_below_the_equipped_count() {
        let save = fixture();
        assert_eq!(
            test_error_code(run(&save, &[("slot_2.equipment.shortsword", number(1))])),
            "save_item_equipped"
        );
        // A list that already breaks the rule still accepts raises and unrelated edits.
        let mut cheated = save;
        put(&mut cheated, SLOT_SECTORS[0], 0x1942, &[0]);
        seal(&mut cheated, SLOT_SECTORS[0]);
        let out = run(&cheated, &[("slot_1.equipment.shortsword", number(1))]).unwrap();
        assert_eq!(out, expected(&cheated, 0, &[(0x1942, &[1])]));
    }

    #[test]
    fn refuses_a_new_item_when_the_equipment_entries_are_full() {
        let mut save = fixture();
        for index in 0..361 {
            put(
                &mut save,
                SLOT_SECTORS[0],
                0x1940 + index * 4,
                &[1, 0, 1, 0],
            );
        }
        seal(&mut save, SLOT_SECTORS[0]);
        assert_eq!(
            test_error_code(run(&save, &[("slot_1.equipment.silver_sword", number(1))])),
            "save_inventory_full"
        );
        run(&save, &[("slot_1.consumables.ether", number(1))]).unwrap();
    }

    #[test]
    fn current_values_and_a_shown_out_of_range_value_change_nothing_unasked() {
        let mut save = fixture();
        put(&mut save, SLOT_SECTORS[0], 0x1f64, &[0xff; 4]);
        // Bytes after a name's end are kept.
        put(&mut save, SLOT_SECTORS[0], 0x1f2e, &[0, 4]);
        seal(&mut save, SLOT_SECTORS[0]);
        let document = document(&save);
        let mut edits: Vec<_> = document
            .fields
            .iter()
            .filter(|field| field.id != "slot_1.clan.gil")
            .map(|field| (field.id.as_str(), field.value.clone()))
            .collect();
        edits.push(("slot_1.clan.gil", number(7)));
        let out = run(&save, &edits).unwrap();
        assert_eq!(out, expected(&save, 0, &[(0x1f64, &[7, 0, 0, 0])]));
    }

    #[test]
    fn a_damaged_or_missing_slot_does_not_block_the_other() {
        let save = fixture();
        let mut damaged = save.clone();
        damaged[at(SLOT_SECTORS[0], 0x2000)] ^= 1;
        let mut missing = save.clone();
        for sector in SLOT_SECTORS[0].into_iter().chain(OLD_SECTORS) {
            missing[sector * 0x1000..][..0x1000].fill(0xff);
        }
        let damaged_issues = ["slot 1 has a bad checksum"];
        for (bytes, warnings, issues) in [(damaged, 1, &damaged_issues[..]), (missing, 0, &[])] {
            assert!(is_recognized(bytes.clone()));
            let document = document(&bytes);
            assert_eq!(document.warnings.len(), warnings);
            let found: Vec<_> = document
                .integrity
                .issues
                .iter()
                .map(|i| &i.message)
                .collect();
            assert_eq!(found, issues);
            assert_eq!(value(&document, "slot_1.clan.gil"), None);
            let out = run(&bytes, &[("slot_2.clan.gil", number(1))]).unwrap();
            assert_eq!(out, expected(&bytes, 1, &[(0x1f64, &[1, 0, 0, 0])]));
            let refused = run(&bytes, &[("slot_1.clan.gil", number(1))]);
            assert_eq!(test_error_code(refused), "save_field_unknown");
        }
    }
}
