//! Pokémon Mystery Dungeon: Red Rescue Team, USA.
//!
//! The save starts with two copies of one record. Each record starts with the sum of its other
//! 32-bit words, and holds the game's signature. The game loads the first copy whose sum matches.
//! Values are packed as bit streams, least significant bit first.
//!
//! Layout and rules, facts only:
//! <https://github.com/pret/pmd-red/tree/b75098a56b72cf6f9cfb5f544269ab2557170501>
//! (`src/save.c`, `src/items.c`, `src/data_serializer.c`, `src/rescue_team_info.c`,
//! `src/friend_area.c`, `include/constants/item.h`).

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x20000;
const COPIES: [usize; 2] = [0, 0x6000];
const RECORD_LENGTH: usize = 0x57d4;
const GROUP: &str = "save";

const SIGNATURE: (usize, &[u8]) = (0x404, b"POKE_DUNGEON__05");
const SAVE_WRITTEN: (usize, u32) = (0x414, 0x0507_1412);

// The inventory stream: 20 toolbox slots of 23 bits, the storage counts, 12 shop items of 15 bits,
// the carried money, and the deposited money.
const INVENTORY: usize = 0x4cf0;
const STORAGE_BIT: usize = 20 * 23;
const STORAGE_COUNT_BITS: usize = 10;
const MONEY: usize = INVENTORY + (STORAGE_BIT + ITEMS.len() * STORAGE_COUNT_BITS + 12 * 15) / 8;
const SAVINGS: usize = MONEY + 3;
const RANK_POINTS: usize = 0x4ed3;
const FRIEND_AREAS: usize = 0x4ed8;

const MONEY_MAXIMUM: i64 = 99_999;
const SAVINGS_MAXIMUM: i64 = 9_999_999;
const RANK_POINTS_MAXIMUM: i64 = 99_999_999;
const STORAGE_MAXIMUM: i64 = 999;

// In item number order.
const ITEMS: [&str; 240] = [
    "Nothing",
    "Stick",
    "Iron Thorn",
    "Silver Spike",
    "Gold Fang",
    "Cacnea Spike",
    "Corsola Twig",
    "Gravelerock",
    "Geo Pebble",
    "Mobile Scarf",
    "Heal Ribbon",
    "Twist Band",
    "Scope Lens",
    "Patsy Band",
    "No-Stick Cap",
    "Pierce Band",
    "Joy Ribbon",
    "X-Ray Specs",
    "Persim Band",
    "Power Band",
    "Pecha Scarf",
    "Insomniscope",
    "Warp Scarf",
    "Tight Belt",
    "Sneak Scarf",
    "Gold Ribbon",
    "Goggle Specs",
    "Diet Ribbon",
    "Trap Scarf",
    "Racket Band",
    "Def. Scarf",
    "Stamina Band",
    "Plain Ribbon",
    "Special Band",
    "Zinc Band",
    "Detect Band",
    "Alert Specs",
    "Dodge Scarf",
    "Bounce Band",
    "Curve Band",
    "Whiff Specs",
    "No-Aim Scope",
    "Lockon Specs",
    "Munch Belt",
    "Pass Scarf",
    "Weather Band",
    "Friend Bow",
    "Beauty Scarf",
    "Sun Ribbon",
    "Lunar Ribbon",
    "Ring D",
    "Ring E",
    "Ring F",
    "Heal Seed",
    "Wish Stone",
    "Oran Berry",
    "Sitrus Berry",
    "Eyedrop Seed",
    "Reviver Seed",
    "Blinker Seed",
    "Doom Seed",
    "Allure Seed",
    "Life Seed",
    "Rawst Berry",
    "Hunger Seed",
    "Quick Seed",
    "Pecha Berry",
    "Cheri Berry",
    "Totter Seed",
    "Sleep Seed",
    "Plain Seed",
    "Warp Seed",
    "Blast Seed",
    "Ginseng",
    "Joy Seed",
    "Chesto Berry",
    "Stun Seed",
    "Max Elixir",
    "Protein",
    "Calcium",
    "Iron",
    "Zinc",
    "Apple",
    "Big Apple",
    "Grimy Food",
    "Huge Apple",
    "White Gummi",
    "Red Gummi",
    "Blue Gummi",
    "Grass Gummi",
    "Yellow Gummi",
    "Clear Gummi",
    "Orange Gummi",
    "Pink Gummi",
    "Brown Gummi",
    "Sky Gummi",
    "Gold Gummi",
    "Green Gummi",
    "Gray Gummi",
    "Purple Gummi",
    "Royal Gummi",
    "Black Gummi",
    "Silver Gummi",
    "Banana",
    "Chestnut",
    "Poké",
    "Upgrade",
    "King's Rock",
    "Thunderstone",
    "Deepseascale",
    "Deepseatooth",
    "Sun Stone",
    "Moon Stone",
    "Fire Stone",
    "Water Stone",
    "Metal Coat",
    "Leaf Stone",
    "Dragon Scale",
    "Link Cable",
    "Ice Part",
    "Steel Part",
    "Rock Part",
    "Music Box",
    "Key",
    "Used TM",
    "Focus Punch",
    "Dragon Claw",
    "Water Pulse",
    "Calm Mind",
    "Roar",
    "Toxic",
    "Hail Orb",
    "Bulk Up",
    "Bullet Seed",
    "Hidden Power",
    "Sunny Orb",
    "Taunt",
    "Ice Beam",
    "Blizzard",
    "Hyper Beam",
    "Light Screen",
    "Protect",
    "Rainy Orb",
    "Giga Drain",
    "Safeguard",
    "Frustration",
    "Solarbeam",
    "Iron Tail",
    "Thunderbolt",
    "Thunder",
    "Earthquake",
    "Return",
    "Dig",
    "Psychic",
    "Shadow Ball",
    "Brick Break",
    "Evasion Orb",
    "Reflect",
    "Shock Wave",
    "Flamethrower",
    "Sludge Bomb",
    "Sandy Orb",
    "Fire Blast",
    "Rocky Orb",
    "Aerial Ace",
    "Torment",
    "Facade",
    "Secret Power",
    "Rest",
    "Attract",
    "Thief",
    "Steel Wing",
    "Skill Swap",
    "Snatch Orb",
    "Overheat",
    "Wide Slash",
    "Excavate",
    "Spin Slash",
    "See-Trap Orb",
    "Mug Orb",
    "Rebound Orb",
    "Lob Orb",
    "Switcher Orb",
    "Blowback Orb",
    "Warp Orb",
    "Transfer Orb",
    "Slow Orb",
    "Quick Orb",
    "Luminous Orb",
    "Petrify Orb",
    "Stayaway Orb",
    "Pounce Orb",
    "Trawl Orb",
    "Cleanse Orb",
    "Observer Orb",
    "Decoy Orb",
    "Slumber Orb",
    "Totter Orb",
    "Two-Edge Orb",
    "Silence Orb",
    "Escape Orb",
    "Scanner Orb",
    "Radar Orb",
    "Drought Orb",
    "Trapbust Orb",
    "Rollcall Orb",
    "Invisify Orb",
    "One-Shot Orb",
    "Identify Orb",
    "Vacuum-Cut",
    "Reviver Orb",
    "Shocker Orb",
    "Sizebust Orb",
    "One-Room Orb",
    "Fill-In Orb",
    "Trapper Orb",
    "Possess Orb",
    "Itemizer Orb",
    "Hurl Orb",
    "Mobile Orb",
    "Toss Orb",
    "Stairs Orb",
    "Longtoss Orb",
    "Pierce Orb",
    "Cut",
    "Fly",
    "Surf",
    "Strength",
    "Flash",
    "Rock Smash",
    "Waterfall",
    "Dive",
    "Link Box",
    "Switch Box",
    "Weavile Fig",
    "Mime Jr. Fig",
    "Beatup Orb",
    "G Machine 6",
    "G Machine 7",
    "G Machine 8",
];
// The game never lists these in storage, or gives no way to get them.
const UNLISTED_ITEMS: [&str; 6] = ["Nothing", "Ring D", "Ring E", "Ring F", "Poké", "Used TM"];

// In friend area number order.
const FRIEND_AREA_NAMES: [&str; 58] = [
    "None",
    "Bountiful Sea",
    "Treasure Sea",
    "Serene Sea",
    "Deep-Sea Floor",
    "Deep-Sea Current",
    "Seafloor Cave",
    "Shallow Beach",
    "Mt. Deepgreen",
    "Mt. Cleft",
    "Mt. Moonview",
    "Rainbow Peak",
    "Wild Plains",
    "Beau Plains",
    "Sky Blue Plains",
    "Safari",
    "Scorched Plains",
    "Sacred Field",
    "Mist-Rise Forest",
    "Flyaway Forest",
    "Overgrown Forest",
    "Energetic Forest",
    "Mushroom Forest",
    "Healing Forest",
    "Transform Forest",
    "Secretive Forest",
    "Rub-a-Dub River",
    "Tadpole Pond",
    "Turtleshell Pond",
    "Mystic Lake",
    "Waterfall Lake",
    "Peanut Swamp",
    "Poison Swamp",
    "Echo Cave",
    "Cryptic Cave",
    "Dragon Cave",
    "Boulder Cave",
    "Jungle",
    "Decrepit Lab",
    "Mt. Discipline",
    "Thunder Meadow",
    "Power Plant",
    "Crater",
    "Furnace Desert",
    "Aged Chamber AN",
    "Aged Chamber O?",
    "Ancient Relic",
    "Darkness Ridge",
    "Frigid Cavern",
    "Ice Floe Beach",
    "Volcanic Pit",
    "Stratos Lookout",
    "Ravaged Field",
    "Magnetic Quarry",
    "Legendary Island",
    "Southern Island",
    "Enclosed Island",
    "Final Island",
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

fn game() -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "pokemon_mystery_dungeon_save",
        "the save has no valid signature and checksum",
        |bytes| is_valid(bytes, COPIES[0]),
    ));
    runtime.verifies_checksums = true;
    runtime.recovery = Some(backed_up_recovery("The save"));
    runtime.layout = Some(layout::Layout {
        groups: vec![backed_up_group(
            GROUP.into(),
            &COPIES,
            RECORD_LENGTH,
            is_valid,
        )],
    });
    runtime.after_edit = vec![rules::Store {
        when: None,
        destination: rules::Scalar {
            offset: COPIES[0],
            storage: Storage::U32Le,
            mask: None,
        },
        value: rules::ReadValue::new(|bytes| Ok(i64::from(word_sum(bytes, COPIES[0])))),
    }];
    let game = GameDefinition {
        description: "Edits the team's money, rank points, storage, and friend areas. An edit \
            writes both copies of the save. Recruited Pokémon, the toolbox, jobs, and story \
            progress stay unchanged. Requires a game-made template."
            .into(),
        fields: fields(),
        runtime,
        ..GameDefinition::new(
            "pokemon-mystery-dungeon-red-rescue-team".into(),
            "Pokémon Mystery Dungeon: Red Rescue Team".into(),
            "gba".into(),
            SAVE_SIZE,
        )
    };
    debug!(
        fields = game.fields.len(),
        "built Pokémon Mystery Dungeon: Red Rescue Team save schema"
    );
    game
}

fn word_sum(bytes: &[u8], start: usize) -> u32 {
    (start + 4..start + RECORD_LENGTH)
        .step_by(4)
        .fold(0_u32, |sum, offset| {
            sum.wrapping_add(layout::read_u32(bytes, offset))
        })
}

fn is_valid(bytes: &[u8], start: usize) -> bool {
    let (signature, expected) = SIGNATURE;
    let (written, marker) = SAVE_WRITTEN;
    bytes[start + signature..].starts_with(expected)
        && layout::read_u32(bytes, start + written) == marker
        && layout::read_u32(bytes, start) == word_sum(bytes, start)
}

fn fields() -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field("team.money", "Money", MONEY, Storage::U24Le).max(MONEY_MAXIMUM),
        catalog_field("team.savings", "Money in the bank", SAVINGS, Storage::U24Le)
            .max(SAVINGS_MAXIMUM),
        catalog_field(
            "team.rank_points",
            "Rescue rank points",
            RANK_POINTS,
            Storage::U32Le,
        )
        .max(RANK_POINTS_MAXIMUM),
    ];
    fields.extend(
        FRIEND_AREA_NAMES
            .iter()
            .enumerate()
            .skip(1)
            .map(|(area, name)| {
                catalog_field(
                    &format!("friend_area.{}", id_part(name)),
                    &format!("Friend area, {name}"),
                    FRIEND_AREAS + area / 8,
                    Storage::Bit,
                )
                .bit((area % 8) as u8)
            }),
    );
    fields.extend(
        ITEMS
            .iter()
            .enumerate()
            .filter(|(_, name)| !UNLISTED_ITEMS.contains(name))
            .map(|(item, name)| storage_field(item, name)),
    );
    for field in &mut fields {
        field.behavior.group = Some(GROUP.into());
    }
    fields
}

fn storage_field(item: usize, name: &str) -> FieldDefinition {
    let bit = STORAGE_BIT + item * STORAGE_COUNT_BITS;
    catalog_field(
        &format!("storage.{}", id_part(name)),
        &format!("Storage, {name}"),
        INVENTORY + bit / 8,
        Storage::U16Le,
    )
    .mask(((1 << STORAGE_COUNT_BITS) - 1) << (bit % 8))
    .max(STORAGE_MAXIMUM)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECOND_COPY: usize = 0x6000;

    fn seal(record: &mut [u8]) {
        let sum = record[4..]
            .chunks_exact(4)
            .map(|word| u32::from_le_bytes(word.try_into().unwrap()))
            .fold(0_u32, u32::wrapping_add);
        record[..4].copy_from_slice(&sum.to_le_bytes());
    }

    // 11,546 carried, 308 in the bank, 5,870 points, Mt. Deepgreen, 10 Gravelerock, 999 G Machine 8.
    fn save() -> Vec<u8> {
        let mut record = vec![0; 0x57d4];
        record[0x404..0x414].copy_from_slice(b"POKE_DUNGEON__05");
        record[0x414..0x418].copy_from_slice(&[0x12, 0x14, 0x07, 0x05]);
        record[0x4e6c..0x4e72].copy_from_slice(&[0x1a, 0x2d, 0, 0x34, 0x01, 0]);
        record[0x4ed3..0x4ed7].copy_from_slice(&[0xee, 0x16, 0, 0]);
        record[0x4ed9] = 0b0000_0001;
        // Item 7 starts at bit 530 of the stream, and item 239 at bit 2850.
        record[0x4cf0 + 66] = 10 << 2;
        record[0x4cf0 + 356] = 0b1001_1100;
        record[0x4cf0 + 357] = 0b0000_1111;
        seal(&mut record);
        let mut bytes = vec![0xff; 0x20000];
        for start in [0, SECOND_COPY] {
            bytes[start..start + record.len()].copy_from_slice(&record);
        }
        bytes
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn parse(bytes: &[u8]) -> Result<SaveDocument> {
        let (handler, identity) = test_handler(schemas, 0);
        handler.parse(&input(bytes), &identity)
    }

    fn values(bytes: &[u8]) -> BTreeMap<String, SaveValue> {
        let fields = parse(bytes).unwrap().fields;
        fields
            .into_iter()
            .map(|field| (field.id, field.value))
            .collect()
    }

    #[test]
    fn reads_bit_packed_values() {
        let values = values(&save());
        for (id, expected) in [
            ("team.money", 11_546),
            ("team.savings", 308),
            ("team.rank_points", 5_870),
            ("storage.gravelerock", 10),
            ("storage.geo_pebble", 0),
            ("storage.g_machine_8", 999),
            ("storage.g_machine_7", 0),
        ] {
            assert_eq!(values[id], SaveValue::U32(expected), "{id}");
        }
        assert_eq!(values["friend_area.mt_deepgreen"], SaveValue::Bool(true));
        assert_eq!(values["friend_area.shallow_beach"], SaveValue::Bool(false));
        for hidden in ["storage.nothing", "storage.poke", "storage.used_tm"] {
            assert!(!values.contains_key(hidden), "{hidden}");
        }
    }

    #[test]
    fn an_edit_keeps_neighboring_items_and_writes_both_copies() {
        let before = save();
        let after = test_run(
            schemas,
            0,
            &input(&before),
            &[
                ("storage.geo_pebble", SaveValue::U32(999)),
                ("friend_area.final_island", SaveValue::Bool(true)),
            ],
        )
        .unwrap();
        // Item 8 fills bits 4 to 13 of the 16-bit word at byte 67 of the stream.
        let mut expected = before[..0x57d4].to_vec();
        expected[0x4cf0 + 67] = 0b0111_0000;
        expected[0x4cf0 + 68] = 0b0011_1110;
        expected[0x4ed8 + 7] = 0b0000_0010;
        seal(&mut expected);
        for start in [0, SECOND_COPY] {
            assert_eq!(after[start..start + expected.len()], expected);
        }
        assert_eq!(after[0x57d4..SECOND_COPY], before[0x57d4..SECOND_COPY]);
        assert_eq!(values(&after)["storage.gravelerock"], SaveValue::U32(10));
    }

    #[test]
    fn a_damaged_first_copy_falls_back_to_the_second() {
        let mut save = save();
        save[0x4e6c] ^= 1;
        assert_eq!(values(&save)["team.money"], SaveValue::U32(11_546));
        save[SECOND_COPY + 0x4e6c] ^= 1;
        assert!(parse(&save).is_err());
    }

    #[test]
    fn a_valid_sum_without_the_signature_or_written_marker_is_rejected() {
        for offset in [0x404, 0x414] {
            let mut save = save();
            for start in [0, SECOND_COPY] {
                let record = &mut save[start..start + 0x57d4];
                record[offset] = 0;
                seal(record);
            }
            assert!(parse(&save).is_err(), "{offset:#x}");
        }
    }
}
