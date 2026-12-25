//! Tales of Symphonia (GameCube `.gci`, USA, German, and Japan).
//!
//! Field offsets, item names, and checksums are facts from
//! [SymphoniaSaveEdit](https://github.com/Meth962/SymphoniaSaveEdit/tree/476214d31bdc610ebf77ea443e0c6cb1eb40aeb0)
//! (`SaveObj/GCSave.cs`, `Globals.cs`).
//! Real saves supplied the copies of gald and level that the load screen reads,
//! the GRADE offset, and the stack limit of 20.

use super::*;
use tracing::debug;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "tales-of-symphonia",
    title: "Tales of Symphonia",
    description: "Edits gald, GRADE, each character's level and experience, and item counts in a \
        GameCube .gci save and repairs its checksums. A level change does not recalculate stats. \
        HP, TP, stats, key items, titles, techs, and story progress stay unchanged. USA, German, \
        and Japan.",
    prefixes: &[b"GQSEAF\xff", b"GQSDAF\xff", b"GTOJAF\xff"],
    size: gamecube_card::file_size(3),
    extra: Some(|bytes| bytes[8..].starts_with(b"TOS_")),
};

/// The two stored sums start here. Each counts the 32-bit words after them.
const CHECKSUMS: usize = 0x2080;
/// Lengths in words, counting the two sum words as zero.
const CHECKSUM_WORDS: [usize; 2] = [0xa75, 100];

const GALD: usize = 0x2240;
const GALD_SUMMARY: usize = 0x2094;
const GALD_MAXIMUM: i64 = 99_999_999;
const GRADE: usize = 0x4168;
/// In hundredths. This is the value the source editor's "Max Grade" writes.
const GRADE_MAXIMUM: i64 = 999_900;

const CHARACTERS: [&str; 9] = [
    "Lloyd", "Colette", "Genis", "Raine", "Sheena", "Zelos", "Presea", "Regal", "Kratos",
];
const CHARACTER_DATA: usize = 0x2508;
const CHARACTER_STRIDE: usize = 0x118;
const SUMMARY_DATA: usize = 0x2118;
const SUMMARY_STRIDE: usize = 0x1c;
const SUMMARY_LEVEL: usize = 13;
const LEVEL_MAXIMUM: i64 = 250;
const EXPERIENCE_MAXIMUM: i64 = 9_999_999;

const ITEMS: usize = 0x30ee;
const STACK_MAXIMUM: i64 = 20;

// Item names by inventory index. Key items, which the story checks, are left out.
const ITEM_RUNS: &[(usize, &[&str])] = &[
    (
        0,
        &[
            "Apple Gel",
            "Lemon Gel",
            "Orange Gel",
            "Pineapple Gel",
            "Melange Gel",
            "Miracle Gel",
            "Elixir",
            "Energy Tablets",
            "Spirit Bottle",
            "Panacea Bottle",
            "Life Bottle",
            "Miracle Bottle",
            "Anti-Magic Bottle",
            "Flare Bottle",
            "Flanoir Potion",
            "Guard Bottle",
            "Acuity Bottle",
            "Syrup Bottle",
            "Palma Potion",
            "Shell Bottle",
            "Mizuho Potion",
            "Rune Bottle",
            "Holy Bottle",
            "Dark Bottle",
            "Savory",
            "Sage",
            "Lavender",
            "Bellabane",
            "Rosemary",
            "Saffron",
            "Red Savory",
            "Red Sage",
            "Red Lavender",
            "Red Bellabane",
            "Red Rosemary",
            "Red Saffron",
            "Magic Lens",
            "All-Divide",
            "Hourglass",
            "Ex Gem Lv1",
            "Ex Gem Lv2",
            "Ex Gem Lv3",
            "Ex Gem Lv4",
            "Aqua Quartz",
            "Green Quartz",
            "Red Quartz",
            "Yellow Quartz",
            "Blue Quartz",
            "Purple Quartz",
            "Black Quartz",
            "White Quartz",
        ],
    ),
    (
        74,
        &[
            "Metal Sphere",
            "Magical Cloth",
            "Mythril",
            "Beast Fang",
            "Brass",
            "Beast Hide",
            "White Silver",
            "Black Silver",
            "Mystic Herb",
            "Mermaid's Tear",
            "Pork",
            "Beef",
            "Chicken",
            "Juicy Meat",
            "Beef Strips",
            "Snapper",
            "Tuna",
            "Cod",
            "Squid",
            "Shrimp",
            "Octopus",
            "Tomato",
            "Bell Pepper",
            "Cucumber",
            "Cabbage",
            "Lettuce",
            "Mushroom",
            "Potato",
            "Onion",
            "Radish",
            "Carrot",
            "Strawberry",
            "Banana",
            "Grapes",
            "Apple",
            "Lemon",
            "Peach",
            "Pear",
            "Melon",
            "Pineapple",
            "Kirima",
            "Amango",
            "Rice",
            "Barley Rice",
            "Pasta",
            "Panyan",
            "Bread",
            "Roll",
            "Purple Satay",
            "White Satay",
            "Red Satay",
            "Black Satay",
            "Egg",
            "Cheese",
            "Milk",
            "Seaweed",
            "Kelp",
            "Tofu",
            "Konjac",
            "Miso",
            "Wooden Blade",
            "Rapier",
            "Mumei",
            "Knight's Saber",
            "Masamune",
            "Osafune",
            "Sinclaire",
            "Nimble Rapier",
            "Ogre Sword",
            "Kotetsu",
            "Shiden",
            "Saint Rapier",
            "Dragon Tooth",
            "Defenser",
            "Elemental Brand",
            "Muramasa",
            "Wasier Rapier",
            "Angel's Tear",
            "Ninja Sword",
            "Material Blade",
            "Kusanagi Blade",
            "Valkyrie Saber",
            "Paper Fan",
            "Nebilim",
            "Chakram",
            "Flying Disk",
            "Duel Ring",
            "Slicer Ring",
            "Mystic Ring",
            "Stinger Ring",
            "Ray Thrust",
            "Mythril Ring",
            "Shuriken",
            "Solar Spinner",
            "Lunar Ring",
            "Toroid",
            "Stardust",
            "Angel's Halo",
            "Tambourine",
            "Evil Eye",
            "Nova",
            "Fine Star",
            "Duel Star",
            "Falling Star",
            "Cool Orbit",
            "Thunderbolt",
            "Shining Star",
            "Shadow Dancer",
            "Cor Leonis",
            "Northern Lights",
            "Southern Cross",
            "Final Player",
            "One World",
            "Pantasmagoria",
            "Disaster",
            "Rod",
            "Battle Staff",
            "Gem Rod",
            "Earth Rod",
            "Ruby Wand",
            "Rune Staff",
            "Gale Staff",
            "Phoenix Rod",
            "Holy Staff",
            "Thunder Scepter",
            "Ancient Rod",
            "Hanuman's Staff",
            "Crystal Rod",
            "Deck Brush",
            "Heart of Chaos",
            "Spell Card",
            "Card of Water",
            "Card of Earth",
            "Card of Fire",
            "Card of Lightning",
            "Card of Wind",
            "Card of Ice",
            "Vajra",
            "Yaksa",
            "Asura",
            "Acalanatha",
            "Divine Judgement",
            "Money Bag",
            "Gates of Hell",
            "Stiletto",
            "Earth Dagger",
            "Hydra Dagger",
            "Assault Dagger",
            "Flame Dagger",
            "Gladius",
            "Crystal Dagger",
            "Toy Dagger",
            "Fafnir",
            "Long Sword",
            "Steel Sword",
            "Silver Sword",
            "Aqua Brand",
            "Sand Saber",
            "Lightning Sword",
            "Ice Coffin",
            "Ether Sword",
            "Flamberge",
            "Laser Blade",
            "Excalibur",
            "Last Fencer",
            "Baseball Bat",
            "Soul Eater",
            "Francesca",
            "Battle Ax",
            "Great Ax",
            "Crescent Ax",
            "Tomahawk Lance",
            "Halberd",
            "Bardiche",
            "Mythril Ax",
            "War Hammer",
            "Battle Pick",
            "Strike Ax",
            "Ogre Ax",
            "Bahamut's Tear",
            "Gaia Cleaver",
            "Pow Hammer DX",
            "Diablos",
            "Leather Greaves",
            "Iron Greaves",
            "Power Greaves",
            "Venom",
            "Bear Claw",
            "Ghost Shell",
            "Mythril Greaves",
            "Aqua Greaves",
            "Crystal Shell",
            "Flare Greaves",
            "Dragon Fang",
            "Diamond Shell",
            "Kaiser Greaves",
            "Dynast",
            "Glory Arts",
            "Apocalypse",
            "Soft Leather",
            "Chain Mail",
            "Ring Mail",
            "Iron Mail",
            "Splint Mail",
            "Breastplate",
            "Battlesuit",
            "Silver Mail",
            "Mythril Armor",
            "Rune Mail",
            "Brunnhilde",
            "Reflect",
            "Rare Plate",
            "Dragon Mail",
            "Golden Armor",
            "Star Mail",
            "Mumbane",
            "Leather Guard",
            "Fine Guard",
            "Iron Guard",
            "Elven Protector",
            "Lunar Guard",
            "Rune Guard",
            "Star Guard",
            "Prism Guard",
            "Mana Protector",
            "Elemental Guard",
            "Cloak",
            "White Cloak",
            "Amber Cloak",
            "Silk Cloak",
            "Rune Cloak",
            "Holy Cloak",
            "Mythril Mesh",
            "Star Cloak",
            "Phoenix Cloak",
            "Mortality Cloak",
            "Robe",
            "Feather Robe",
            "Misty Robe",
            "Witch's Robe",
            "Silk Robe",
            "Rune Robe",
            "Holy Robe",
            "Spirit Robe",
            "Shaman Dress",
            "Kannazuki",
            "Leather Helm",
            "Iron Helm",
            "Armet Helm",
            "Cross Helm",
            "Duel Helm",
            "Rune Helm",
            "Sigurd",
            "Rare Helm",
            "Star Helm",
            "Golden Helm",
            "NOTHING",
            "Ribbon",
            "Blue Ribbon",
            "Striped Ribbon",
            "Tartan Ribbon",
            "Pretty Ribbon",
            "Hairpin",
            "Maid's Hairband",
            "Magical Ribbon",
            "Beret",
            "Cleric's Hat",
            "Straw Hat",
            "Pointed Hat",
            "Rune Hat",
            "Headband",
            "Star Cap",
            "Aifread's Hat",
            "Circlet",
            "Silver Circlet",
            "Gold Circlet",
            "Mythril Circlet",
            "Rune Circlet",
            "Holy Circlet",
            "Star Circlet",
            "Elemental Circlet",
            "Lid Shield",
            "Wooden Shield",
            "Omega Shield",
            "Mythril Shield",
            "Rune Shield",
            "Red Shield",
            "Rare Shield",
            "Arredoval",
            "Star Shield",
            "Beam Shield",
            "Blue Shield",
            "Leather Glove",
            "Iron Gauntlet",
            "Claw Gauntlet",
            "Mythril Gauntlet",
            "Rune Gauntlet",
            "Penguinist Gloves",
            "Rare Gauntlet",
            "Star Gauntlet",
            "Hyper Gauntlet",
            "Bracelet",
            "Iron Bracelet",
            "Mythril Bracelet",
            "Lapis Bracelet",
            "Star Bracelet",
            "Angel Bracelet",
            "Drapnir",
            "Shield Ring",
            "Gloves",
            "Kitchen Mittens",
            "Pretty Mittens",
            "Bridal Gloves",
            "Silk Gloves",
            "Cute Mittens",
            "Lovely Mittens",
            "Katz Mittens",
            "Poison Charm",
            "Drain Charm",
            "Stone Charm",
            "Paralysis Charm",
            "Stun Charm",
            "Amulet",
            "Talisman",
            "Blue Talisman",
            "Manji Seal",
            "Stun Bracelet",
            "Heal Bracelet",
            "Spirit Bangle",
            "Yasakani Jewel",
            "Yata Mirror",
            "Emerald Ring",
            "Faerie Ring",
            "Protect Ring",
            "Force Ring",
            "Resist Ring",
            "Reflect Ring",
            "Holy Ring",
            "Spirit Ring",
            "Revive Ring",
            "Attack Ring",
            "Defense Ring",
            "Magic Ring",
            "Warrior Symbol",
            "Guardian Symbol",
            "Rabbit's Foot",
            "Holy Symbol",
            "Spirit Symbol",
            "Dark Seal",
            "Demon's Seal",
            "Extreme Symbol",
            "Mystic Symbol",
            "Krona Symbol",
            "Attack Symbol",
            "Cape",
            "Leather Cape",
            "Thief's Cape",
            "Elven Cape",
            "Aqua Cape",
            "Flare Cape",
            "Thunder Cape",
            "Rune Cape",
            "Boots",
            "Leather Boots",
            "Elven Boots",
            "Water Spider",
            "Heavy Boots",
            "Rune Boots",
            "Persian Boots",
            "Jet Boots",
            "Aquamarine",
            "Amethyst",
            "Opal",
            "Garnet",
            "Sapphire",
            "Diamond",
            "Topaz",
            "Ruby",
            "Sardonyx",
            "Black Onyx",
            "Moonstone",
            "Magic Mist",
            "Reverse Doll",
            "Sephira",
            "Blue Sephira",
            "Hard Leather",
            "Lemallar Leather",
            "Silver Guard",
            "Rare Guard",
            "Mage Cloak",
            "Druid Cloak",
            "Warlock Garb",
            "Battle Cloak",
            "White Robe",
            "Yayoi",
            "Minazuki",
            "Nagazuki",
        ],
    ),
    (475, &["Strike Ring", "Technical Ring"]),
    (480, &["Snow Hare"]),
    (
        484,
        &[
            "Mythril Guard",
            "Solar Guard",
            "Elder Cloak",
            "Moon Robe",
            "Ancient Robe",
            "Heavenly Robe",
            "Memory Gem",
        ],
    ),
    (495, &["Ex Gem Max"]),
    (512, &["Penguinist Quill"]),
    (
        514,
        &["Pellets", "Fine Pellets", "Super Pellets", "Rare Pellets"],
    ),
    (519, &["Turquoise"]),
];

fn fields() -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field("party.gald", "Gald", GALD, Storage::U32Be).max(GALD_MAXIMUM),
        catalog_field("party.grade", "GRADE (hundredths)", GRADE, Storage::U32Be)
            .max(GRADE_MAXIMUM),
    ];
    for (index, name) in CHARACTERS.into_iter().enumerate() {
        let data = CHARACTER_DATA + index * CHARACTER_STRIDE;
        let prefix = id_part(name);
        fields.push(
            catalog_field(
                &format!("{prefix}.level"),
                &format!("{name} level"),
                data,
                Storage::U8,
            )
            .min(1)
            .max(LEVEL_MAXIMUM),
        );
        fields.push(
            catalog_field(
                &format!("{prefix}.experience"),
                &format!("{name} experience"),
                data + 8,
                Storage::U32Be,
            )
            .max(EXPERIENCE_MAXIMUM),
        );
    }
    for &(first, names) in ITEM_RUNS {
        for (index, name) in names.iter().enumerate() {
            fields.push(
                catalog_field(
                    &format!("items.{}", id_part(name)),
                    name,
                    ITEMS + first + index,
                    Storage::U8,
                )
                .max(STACK_MAXIMUM),
            );
        }
    }
    fields
}

/// Writes an edited value to its load screen copy too.
fn copied_when_changed(source: rules::Scalar, copy: rules::Scalar) -> rules::Store {
    rules::Store {
        when: None,
        destination: copy.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let value = source.read(bytes)?;
            if value == source.read(original)? {
                copy.read(bytes)
            } else {
                Ok(value)
            }
        }),
    }
}

fn checksum(index: usize) -> ChecksumDefinition {
    ChecksumDefinition {
        start: Some(CHECKSUMS + 8),
        length: Some((CHECKSUM_WORDS[index] - 2) * 4),
        unit: ChecksumUnit::U32Be,
        ..ChecksumDefinition::new(ChecksumAlgorithm::Add32Be, CHECKSUMS + index * 4)
    }
}

fn game() -> GameDefinition {
    let mut game = gamecube_card::definition(&SPEC, fields());
    game.checksums = vec![checksum(0), checksum(1)];
    game.runtime.after_edit = vec![copied_when_changed(
        scalar(GALD, Storage::U32Be),
        scalar(GALD_SUMMARY, Storage::U32Be),
    )];
    game.runtime
        .after_edit
        .extend((0..CHARACTERS.len()).map(|index| {
            copied_when_changed(
                scalar(CHARACTER_DATA + index * CHARACTER_STRIDE, Storage::U8),
                scalar(
                    SUMMARY_DATA + index * SUMMARY_STRIDE + SUMMARY_LEVEL,
                    Storage::U8,
                ),
            )
        }));
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let game = game();
    debug!(
        fields = game.fields.len(),
        "built Tales of Symphonia schema"
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{fixture, put};
    use super::*;

    fn fix(bytes: &mut [u8]) {
        for (offset, words) in [(0x2080, 0xa75), (0x2084, 100)] {
            let sum = (2..words)
                .map(|word| {
                    let at = 0x2080 + word * 4;
                    u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap())
                })
                .fold(0u32, u32::wrapping_add);
            put(bytes, offset, 4, sum);
        }
    }

    fn save() -> Vec<u8> {
        let mut bytes = fixture(b"GQSEAF\xff", 0x6040);
        bytes[8..15].copy_from_slice(b"TOS_000");
        fix(&mut bytes);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    /// Field ID, value, and each file offset and width it writes.
    type Write = (&'static str, u32, &'static [(usize, usize)]);

    /// Typed from the sources.
    const TABLE: [Write; 12] = [
        ("party.gald", 99_999_999, &[(0x2240, 4), (0x2094, 4)]),
        ("party.grade", 999_900, &[(0x4168, 4)]),
        ("lloyd.level", 250, &[(0x2508, 1), (0x2125, 1)]),
        ("kratos.level", 1, &[(0x2dc8, 1), (0x2205, 1)]),
        ("lloyd.experience", 9_999_999, &[(0x2510, 4)]),
        ("kratos.experience", 0, &[(0x2dd0, 4)]),
        ("items.apple_gel", 20, &[(0x30ee, 1)]),
        ("items.hourglass", 1, &[(0x3114, 1)]),
        ("items.red_bellabane", 2, &[(0x310f, 1)]),
        ("items.rapier", 3, &[(0x3175, 1)]),
        ("items.technical_ring", 4, &[(0x32ca, 1)]),
        ("items.turquoise", 5, &[(0x32f5, 1)]),
    ];

    #[test]
    fn edits_change_only_the_field_its_copy_and_the_checksums() {
        let input = save();
        for (id, value, targets) in TABLE {
            let output = run(&input, &[(id, SaveValue::U32(value))]).unwrap();
            let mut expected = input.clone();
            for &(offset, width) in targets {
                put(&mut expected, offset, width, value);
            }
            fix(&mut expected);
            assert_eq!(output, expected, "{id}");
        }
    }

    #[test]
    fn an_unrelated_edit_keeps_copies_that_differ() {
        let input = save();
        assert_ne!(input[0x2508], input[0x2125]);
        assert_ne!(input[0x2240..0x2244], input[0x2094..0x2098]);
        let output = run(&input, &[("items.apple_gel", SaveValue::U32(1))]).unwrap();
        assert_eq!(output[0x2125], input[0x2125]);
        assert_eq!(output[0x2094..0x2098], input[0x2094..0x2098]);
    }

    #[test]
    fn writing_the_current_values_changes_nothing() {
        let input = save();
        let input = run(&input, &[("items.apple_gel", SaveValue::U32(9))]).unwrap();
        assert_eq!(
            run(&input, &[("items.apple_gel", SaveValue::U32(9))]).unwrap(),
            input
        );
        assert_eq!(run(&input, &[]).unwrap(), input);
    }

    #[test]
    fn values_past_each_limit_are_refused() {
        for (id, value) in [
            ("party.gald", 100_000_000),
            ("party.grade", 999_901),
            ("lloyd.level", 0),
            ("lloyd.level", 251),
            ("lloyd.experience", 10_000_000),
            ("items.apple_gel", 21),
        ] {
            assert!(
                run(&save(), &[(id, SaveValue::U32(value))]).is_err(),
                "{id}"
            );
        }
    }

    #[test]
    fn key_items_have_no_field() {
        let values = test_values(schemas, 0, &save());
        assert!(!values.contains_key("items.tower_key"));
        assert!(!values.contains_key("items.vinheim_key"));
    }

    #[test]
    fn recognition_needs_the_game_the_name_and_both_checksums() {
        let recognized = |bytes: &[u8]| {
            matches!(
                test_handler(schemas, 0)
                    .0
                    .recognize(&test_input(bytes))
                    .outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        };
        let valid = save();
        assert!(recognized(&valid));
        for region in [b"GQSDAF", b"GTOJAF"] {
            let mut bytes = valid.clone();
            bytes[..6].copy_from_slice(region);
            assert!(recognized(&bytes));
        }
        // Byte 2 is the game code, byte 8 the file name, and 0x2400 is past the second sum.
        for offset in [2, 8, 0x2083, 0x2087, 0x2100, 0x2400, 0x4a53] {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            assert!(!recognized(&bytes), "byte {offset:#x}");
        }
        assert!(!recognized(&valid[..valid.len() - 1]));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(&vec![fill; valid.len()]));
        }
    }
}
