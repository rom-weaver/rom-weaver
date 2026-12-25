//! Pokémon Mystery Dungeon: Red Rescue Team (GBA, USA) and Blue Rescue Team (DS, USA and
//! Europe).
//!
//! The save starts with two copies of one record. Each record starts with the sum of its other
//! 32-bit words. It also holds the game's signature. The game loads the first copy whose sum
//! matches.
//!
//! Blue Rescue Team in the USA has Red's layout in a larger save. The European release stores
//! the sum minus one. It keeps these values four bytes later.
//! Values are packed as bit streams, least significant bit first.
//!
//! Layout and rules, facts only:
//! <https://github.com/pret/pmd-red/tree/b75098a56b72cf6f9cfb5f544269ab2557170501>
//! (`src/save.c`, `src/items.c`, `src/data_serializer.c`, `src/rescue_team_info.c`,
//! `src/friend_area.c`, `include/constants/item.h`).
//!
//! The Blue Rescue Team differences, facts only, from `RBSave.cs` and `RBSaveEU.cs` in
//! <https://github.com/evandixon/SkyEditor.SaveEditor/tree/b351a59>.

use super::pokemon_mystery_dungeon_team_name as team_name;
use super::*;
use tracing::debug;

const COPIES: [usize; 2] = [0, 0x6000];
const RECORD_LENGTH: usize = 0x57d4;
const GROUP: &str = "save";

const SIGNATURE_OFFSET: usize = 0x404;
const WRITTEN_OFFSET: usize = 0x414;
const USA_WRITTEN: u32 = 0x0507_1412;
const TEAM_NAME: usize = 0x4ec8;

// The inventory stream holds, in order:
// - 20 toolbox slots of 23 bits
// - the storage counts
// - 12 shop items of 15 bits
// - the carried money
// - the deposited money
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

struct Release {
    id: &'static str,
    name: &'static str,
    platform: &'static str,
    save_size: usize,
    padded_sizes: &'static [usize],
    /// The game and region, for the two releases of Blue Rescue Team.
    blue_region: Option<&'static str>,
    signature: &'static [u8],
    written_marker: Option<u32>,
    /// How far the values sit behind their USA offsets.
    shift: usize,
    /// The amount the stored sum is below the true sum.
    sum_deficit: u32,
}

const RED: Release = Release {
    id: "pokemon-mystery-dungeon-red-rescue-team",
    name: "Pokémon Mystery Dungeon: Red Rescue Team",
    platform: "gba",
    save_size: 0x20000,
    padded_sizes: &[],
    blue_region: None,
    signature: b"POKE_DUNGEON__05",
    written_marker: Some(USA_WRITTEN),
    shift: 0,
    sum_deficit: 0,
};

const BLUE_USA: Release = Release {
    id: "pokemon-mystery-dungeon-blue-rescue-team",
    name: "Pokémon Mystery Dungeon: Blue Rescue Team",
    platform: "nintendo-ds",
    save_size: 0x40000,
    padded_sizes: &[0x80000],
    blue_region: Some("USA"),
    ..RED
};

const BLUE_EUROPE: Release = Release {
    id: "pokemon-mystery-dungeon-blue-rescue-team-europe",
    name: "Pokémon Mystery Dungeon: Blue Rescue Team (Europe)",
    blue_region: Some("Europe"),
    signature: b"POKE_DUNGEON_E01",
    written_marker: None,
    shift: 4,
    sum_deficit: 1,
    ..BLUE_USA
};

const RELEASES: [Release; 3] = [RED, BLUE_USA, BLUE_EUROPE];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        RELEASES.iter().map(game).collect(),
        team_name::codecs(),
        false,
    )
}

impl Release {
    fn stored_sum(&self, bytes: &[u8], start: usize) -> u32 {
        (start + 4..start + RECORD_LENGTH)
            .step_by(4)
            .fold(0_u32, |sum, offset| {
                sum.wrapping_add(layout::read_u32(bytes, offset))
            })
            .wrapping_sub(self.sum_deficit)
    }

    fn is_valid(&self, bytes: &[u8], start: usize) -> bool {
        bytes[start + SIGNATURE_OFFSET..].starts_with(self.signature)
            && self
                .written_marker
                .is_none_or(|marker| layout::read_u32(bytes, start + WRITTEN_OFFSET) == marker)
            && layout::read_u32(bytes, start) == self.stored_sum(bytes, start)
    }
}

fn game(release: &'static Release) -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "pokemon_mystery_dungeon_save",
        "the save has no valid signature and checksum",
        |bytes| COPIES.iter().any(|&start| release.is_valid(bytes, start)),
    ));
    runtime.verifies_checksums = true;
    runtime.recovery = Some(backed_up_recovery("The save"));
    runtime.layout = Some(layout::Layout {
        groups: vec![backed_up_group(
            GROUP.into(),
            &COPIES,
            RECORD_LENGTH,
            |bytes, start| release.is_valid(bytes, start),
        )],
    });
    runtime.after_edit = vec![rules::Store {
        when: None,
        destination: scalar(COPIES[0], Storage::U32Le),
        value: rules::ReadValue::new(|bytes| Ok(i64::from(release.stored_sum(bytes, COPIES[0])))),
    }];
    let mut fields = fields(release.shift);
    let description = match release.blue_region {
        None => {
            "Edits the team's money, rank points, storage, and friend areas. An edit \
            writes both copies of the save. Recruited Pokémon, the toolbox, jobs, and story \
            progress stay unchanged. Requires a game-made template."
        }
        Some(_) => {
            let name = TEAM_NAME + release.shift;
            let mut team_name = team_name::field(name);
            team_name.behavior.group = Some(GROUP.into());
            fields.insert(0, team_name);
            runtime.after_edit.insert(0, team_name::refuse_blank(name));
            "Edits the team's name, money, rank points, storage, and friend areas. An edit \
            writes both copies of the save. Recruited Pokémon, the toolbox, jobs, and story \
            progress stay unchanged. Requires a game-made template."
        }
    };
    let game = GameDefinition {
        description: description.into(),
        fields,
        padded_sizes: release.padded_sizes.to_vec(),
        variant: release.blue_region.map(|region| SaveGameVariant {
            game: BLUE_USA.name.into(),
            label: region.into(),
        }),
        runtime,
        ..GameDefinition::new(
            release.id.into(),
            release.name.into(),
            release.platform.into(),
            release.save_size,
        )
    };
    debug!(
        id = release.id,
        fields = game.fields.len(),
        "built Pokémon Mystery Dungeon Rescue Team save schema"
    );
    game
}

fn fields(shift: usize) -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field("team.money", "Money", MONEY + shift, Storage::U24Le).max(MONEY_MAXIMUM),
        catalog_field(
            "team.savings",
            "Money in the bank",
            SAVINGS + shift,
            Storage::U24Le,
        )
        .max(SAVINGS_MAXIMUM),
        catalog_field(
            "team.rank_points",
            "Rescue rank points",
            RANK_POINTS + shift,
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
                    FRIEND_AREAS + shift + area / 8,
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
            .map(|(item, name)| storage_field(shift, item, name)),
    );
    for field in &mut fields {
        field.behavior.group = Some(GROUP.into());
    }
    fields
}

fn storage_field(shift: usize, item: usize, name: &str) -> FieldDefinition {
    let bit = STORAGE_BIT + item * STORAGE_COUNT_BITS;
    catalog_field(
        &format!("storage.{}", id_part(name)),
        &format!("Storage, {name}"),
        INVENTORY + shift + bit / 8,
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

    fn parse(bytes: &[u8]) -> Result<SaveDocument> {
        let (handler, identity) = test_handler(schemas, 0);
        handler.parse(&test_input(bytes), &identity)
    }

    fn values(bytes: &[u8]) -> BTreeMap<String, SaveValue> {
        test_values(schemas, 0, bytes)
    }

    /// A Blue Rescue Team save holding Red's record, moved to its region's offsets.
    fn blue_save(europe: bool, size: usize, edits: &[(usize, &[u8])]) -> Vec<u8> {
        let mut record = save()[..0x57d4].to_vec();
        if europe {
            record.copy_within(0x4cf0..0x57d0, 0x4cf4);
            record[0x404..0x414].copy_from_slice(b"POKE_DUNGEON_E01");
            record[0x414..0x418].copy_from_slice(&[0x20, 0x13, 0x06, 0x06]);
        }
        let name = if europe { 0x4ecc } else { 0x4ec8 };
        record[name..name + 10].copy_from_slice(b"Ab\0\0\0\0\0\0\0\0");
        for &(offset, bytes) in edits {
            record[offset..offset + bytes.len()].copy_from_slice(bytes);
        }
        seal(&mut record);
        if europe {
            let sum = u32::from_le_bytes(record[..4].try_into().unwrap());
            record[..4].copy_from_slice(&sum.wrapping_sub(1).to_le_bytes());
        }
        let mut bytes = vec![0xff; size];
        for start in [0, SECOND_COPY] {
            bytes[start..start + record.len()].copy_from_slice(&record);
        }
        bytes
    }

    #[test]
    fn blue_fields_write_their_literal_offsets_in_both_copies() {
        for (profile, europe, shift) in [(1, false, 0), (2, true, 4)] {
            for size in [0x40000, 0x80000] {
                let before = blue_save(europe, size, &[]);
                let values = test_values(schemas, profile, &before);
                assert_eq!(values["team.name"], SaveValue::Text("Ab".into()));
                assert_eq!(values["team.money"], SaveValue::U32(11_546));
                assert_eq!(values["storage.gravelerock"], SaveValue::U32(10));
                assert_eq!(values["friend_area.mt_deepgreen"], SaveValue::Bool(true));
                let unchanged: Vec<_> = values
                    .iter()
                    .map(|(id, value)| (id.as_str(), value.clone()))
                    .collect();
                let run = |edits: &[(&str, SaveValue)]| {
                    test_run(schemas, profile, &test_input(&before), edits)
                };
                assert_eq!(run(&unchanged).unwrap(), before);
                for (field, value, offset, stored) in [
                    (
                        "team.name",
                        SaveValue::Text("Z".into()),
                        0x4ec8,
                        &b"Z\0\0\0\0\0\0\0\0\0"[..],
                    ),
                    (
                        "team.money",
                        SaveValue::U32(99_999),
                        0x4e6c,
                        &[0x9f, 0x86, 1],
                    ),
                    (
                        "team.savings",
                        SaveValue::U32(9_999_999),
                        0x4e6f,
                        &[0x7f, 0x96, 0x98],
                    ),
                    (
                        "team.rank_points",
                        SaveValue::U32(99_999_999),
                        0x4ed3,
                        &[0xff, 0xe0, 0xf5, 0x05],
                    ),
                    (
                        "friend_area.final_island",
                        SaveValue::Bool(true),
                        0x4edf,
                        &[2],
                    ),
                    // Item 7 fills bits 530 to 539 of the stream.
                    ("storage.gravelerock", SaveValue::U32(0), 0x4d32, &[0]),
                ] {
                    let after = run(&[(field, value)]).unwrap();
                    let mut expected = stored.to_vec();
                    if field == "friend_area.final_island" {
                        expected[0] |= before[offset + shift];
                    }
                    let edits = [(offset + shift, expected.as_slice())];
                    assert_eq!(after, blue_save(europe, size, &edits), "{field}");
                }
                assert_eq!(
                    test_error_code(run(&[("team.name", SaveValue::Text(String::new()))])),
                    "pmd_team_name_blank"
                );
            }
        }
    }

    #[test]
    fn blue_recognition_separates_the_regions_and_red() {
        let usa = blue_save(false, 0x40000, &[]);
        let europe = blue_save(true, 0x40000, &[]);
        let run =
            |profile: usize, bytes: &[u8]| test_run(schemas, profile, &test_input(bytes), &[]);
        for (profile, bytes) in [(0, &usa), (1, &europe), (2, &usa)] {
            assert!(run(profile, bytes).is_err(), "profile {profile}");
        }
        for (profile, save) in [(1, usa), (2, europe)] {
            for fill in [0x00, 0xff, 0xa5] {
                assert!(run(profile, &vec![fill; 0x40000]).is_err());
            }
            let mut bytes = save.clone();
            bytes[0] = bytes[0].wrapping_add(1);
            assert!(run(profile, &bytes).is_ok(), "the second copy is intact");
            bytes[SECOND_COPY] = bytes[SECOND_COPY].wrapping_add(1);
            assert_eq!(test_error_code(run(profile, &bytes)), "save_checksum");
        }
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
            &test_input(&before),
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
