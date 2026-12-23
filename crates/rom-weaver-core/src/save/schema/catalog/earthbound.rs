use super::super::rules::{Condition, ReadValue, Scalar, Store};
use super::*;

const SAVE_SIZE: usize = 0x2000;
// Each slot is two 0x500-byte blocks; the game loads the first valid one.
const BLOCK: usize = 0x500;
const SIGNATURE: &[u8] = b"HAL Laboratory, inc.\0";
const DATA: usize = 0x20;
const ADD_CHECKSUM: usize = 0x1c;
const XOR_CHECKSUM: usize = 0x1e;
// The US game wipes SRAM whose version word differs. Mother 2, the Japanese release, uses 0x048a.
const VERSION_OFFSET: usize = 0x1ffe;
const VERSION: [u8; 2] = 0x0493_u16.to_le_bytes();

const PET_NAME: usize = DATA + 36;
const FOOD_NAME: usize = DATA + 42;
// "PSI " plus the favorite thing. The game treats a zero second byte as an empty slot.
const FAVORITE_THING: usize = DATA + 48;
const MONEY: usize = DATA + 60;
const BANK: usize = DATA + 64;
const ESCARGO: usize = DATA + 86;
const ESCARGO_SLOTS: usize = 36;
const TEXT_SPEED: usize = DATA + 193;
const SOUND: usize = DATA + 194;
const FLAVOR: usize = DATA + 472;

const CHARACTERS: [(&str, &str); 4] = [
    ("ness", "Ness"),
    ("paula", "Paula"),
    ("jeff", "Jeff"),
    ("poo", "Poo"),
];
const CHARACTER_TABLE: usize = DATA + 473;
const CHARACTER_SIZE: usize = 95;
const NAME_LENGTH: u8 = 5;
const LEVEL: usize = 5;
const EXPERIENCE: usize = 6;
const MAX_HP: usize = 10;
const MAX_PP: usize = 12;
// Current stats include equipment and boosts; the game rebuilds them from the base stats.
const CURRENT_STATS: usize = 21;
const BASE_STATS: usize = 28;
const STATS: [(&str, &str); 7] = [
    ("offense", "offense"),
    ("defense", "defense"),
    ("speed", "speed"),
    ("guts", "guts"),
    ("luck", "luck"),
    ("vitality", "vitality"),
    ("iq", "IQ"),
];
// The game caps offense and defense at 255 but keeps only the low byte of the later stats.
const FIRST_WRAPPING_STAT: usize = 2;
const ITEMS: usize = 35;
const ITEM_SLOTS: usize = 14;
// Four one-based inventory positions of the equipped items, 0 for none.
const EQUIPMENT: usize = 49;
// Each meter keeps the displayed value and, two bytes later, the value it rolls toward.
const HP_SHOWN: usize = 69;
const HP: usize = 71;
const PP_SHOWN: usize = 75;
const PP: usize = 77;

const NAME_CODEC: &str = "earthbound-name";
// Each accepted name character is stored as its ASCII code plus 0x30.
// Some other ASCII characters have different glyphs at that code.
const TEXT_SHIFT: u32 = 0x30;
const NAME_SYMBOLS: &str = " !$%'()*+,-./0123456789:;=?@\
                            ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

// Item names by ID, from
// https://github.com/clickysteve/Oh-Mother-Earthbound-Save-File-Editor/blob/6087a2fb4a5cc16df1892b257ab947ba55fc3c1e/eb_save_gui.py
//
// MIT License
//
// Copyright (c) 2026 Steve Blythe
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
const ITEM_NAMES: [&str; 254] = [
    "(empty)",
    "Franklin Badge",
    "Teddy Bear",
    "Super Plush Bear",
    "Broken Machine",
    "Broken Gadget",
    "Broken Air Gun",
    "Broken Spray Can",
    "Broken Laser",
    "Broken Iron",
    "Broken Pipe",
    "Broken Cannon",
    "Broken Tube",
    "Broken Bazooka",
    "Broken Trumpet",
    "Broken Harmonica",
    "Broken Antenna",
    "Cracked Bat",
    "Tee Ball Bat",
    "Sand Lot Bat",
    "Minor League Bat",
    "Mr. Baseball Bat",
    "Big League Bat",
    "Hall of Fame Bat",
    "Magicant Bat",
    "Legendary Bat",
    "Gutsy Bat",
    "Casey Bat",
    "Fry Pan",
    "Thick Fry Pan",
    "Deluxe Fry Pan",
    "Chef's Fry Pan",
    "French Fry Pan",
    "Magic Fry Pan",
    "Holy Fry Pan",
    "Sword of Kings",
    "Pop Gun",
    "Stun Gun",
    "Toy Air Gun",
    "Magnum Air Gun",
    "Zip Gun",
    "Laser Gun",
    "Hyper Beam",
    "Crusher Beam",
    "Spectrum Beam",
    "Death Ray",
    "Baddest Beam",
    "Moon Beam Gun",
    "Gaia Beam",
    "Yo-Yo",
    "Slingshot",
    "Bionic Slingshot",
    "Trick Yo-Yo",
    "Combat Yo-Yo",
    "Travel Charm",
    "Great Charm",
    "Crystal Charm",
    "Rabbit's Foot",
    "Flame Pendant",
    "Rain Pendant",
    "Night Pendant",
    "Sea Pendant",
    "Star Pendant",
    "Cloak of Kings",
    "Cheap Bracelet",
    "Copper Bracelet",
    "Silver Bracelet",
    "Gold Bracelet",
    "Platinum Band",
    "Diamond Band",
    "Pixie's Bracelet",
    "Cherub's Band",
    "Goddess Band",
    "Bracer of Kings",
    "Baseball Cap",
    "Holmes Hat",
    "Mr. Baseball Cap",
    "Hard Hat",
    "Ribbon",
    "Red Ribbon",
    "Goddess Ribbon",
    "Coin of Slumber",
    "Coin of Defense",
    "Lucky Coin",
    "Talisman Coin",
    "Shiny Coin",
    "Souvenir Coin",
    "Diadem of Kings",
    "Cookie",
    "Bag of Fries",
    "Hamburger",
    "Boiled Egg",
    "Fresh Egg",
    "Picnic Lunch",
    "Pasta di Summers",
    "Pizza",
    "Chef's Special",
    "Large Pizza",
    "PSI Caramel",
    "Magic Truffle",
    "Brain Food Lunch",
    "Rock Candy",
    "Croissant",
    "Bread Roll",
    "Pak of Bubble Gum",
    "Jar of Fly Honey",
    "Can of Fruit Juice",
    "Royal Iced Tea",
    "Protein Drink",
    "Kraken Soup",
    "Bottle of Water",
    "Cold Remedy",
    "Vial of Serum",
    "IQ Capsule",
    "Guts Capsule",
    "Speed Capsule",
    "Vital Capsule",
    "Luck Capsule",
    "Ketchup Packet",
    "Sugar Packet",
    "Tin of Cocoa",
    "Carton of Cream",
    "Sprig of Parsley",
    "Jar of Hot Sauce",
    "Salt Packet",
    "Backstage Pass",
    "Jar of Delisauce",
    "Wet Towel",
    "Refreshing Herb",
    "Secret Herb",
    "Horn of Life",
    "Counter-PSI Unit",
    "Shield Killer",
    "Bazooka",
    "Heavy Bazooka",
    "HP-Sucker",
    "Hungry HP-Sucker",
    "Xterminator Spray",
    "Slime Generator",
    "Yogurt Dispenser",
    "Ruler",
    "Snake Bag",
    "Mummy Wrap",
    "Protractor",
    "Bottle Rocket",
    "Big Bottle Rocket",
    "Multi Bottle Rocket",
    "Bomb",
    "Super Bomb",
    "Insecticide Spray",
    "Rust Promoter",
    "Rust Promoter DX",
    "Pair of Dirty Socks",
    "Stag Beetle",
    "Toothbrush",
    "Handbag Strap",
    "Pharaoh's Curse",
    "Defense Shower",
    "Letter from Mom",
    "Sudden Guts Pills",
    "Bag of Dragonite",
    "Defense Spray",
    "Piggy Nose",
    "For Sale Sign",
    "Shyness Book",
    "Picture Postcard",
    "King Banana",
    "Letter from Tony",
    "Chick",
    "Chicken",
    "Key to the Shack",
    "Key to the Cabin",
    "Bad Key Machine",
    "Temporary Goods",
    "Zombie Paper",
    "Hawk Eye",
    "Bicycle",
    "ATM Card",
    "Show Ticket",
    "Letter from Kids",
    "Wad of Bills",
    "Receiver Phone",
    "Diamond",
    "Signed Banana",
    "Pencil Eraser",
    "Hieroglyph Copy",
    "Meteotite",
    "Contact Lens",
    "Hand-Aid",
    "Trout Yogurt",
    "Banana",
    "Calorie Stick",
    "Key to the Tower",
    "Meteorite Piece",
    "Earth Pendant",
    "Neutralizer",
    "Sound Stone",
    "Exit Mouse",
    "Gelato de Resort",
    "Snake",
    "Viper",
    "Brain Stone",
    "Town Map",
    "Video Relaxant",
    "Suporma",
    "Key to the Locker",
    "Insignificant Item",
    "Magic Tart",
    "Tiny Ruby",
    "Monkey's Love",
    "Eraser Eraser",
    "Tendakraut",
    "T-Rex's Bat",
    "Big League Bat (2)",
    "Ultimate Bat",
    "Double Beam",
    "Platinum Band (2)",
    "Diamond Band (2)",
    "Defense Ribbon",
    "Talisman Ribbon",
    "Saturn Ribbon",
    "Coin of Silence",
    "Charm Coin",
    "Cup of Noodles",
    "Skip Sandwich",
    "Skip Sandwich DX",
    "Lucky Sandwich (60HP)",
    "Lucky Sandwich (250HP)",
    "Lucky Sandwich (full)",
    "Lucky Sandwich (5PP)",
    "Lucky Sandwich (20PP)",
    "Lucky Sandwich (full+)",
    "Cup of Coffee",
    "Double Burger",
    "Peanut Cheese Bar",
    "Piggy Jelly",
    "Bowl of Rice Gruel",
    "Bean Croquette",
    "Molokheiya Soup",
    "Plain Roll",
    "Kabob",
    "Plain Yogurt",
    "Beef Jerky",
    "Mammoth Burger",
    "Spicy Jerky",
    "Luxury Jerky",
    "Bottle of DX Water",
    "Magic Pudding",
    "Non-Stick Frypan",
    "Mr. Saturn Coin",
    "Meteornium",
    "Popsicle",
    "Cup of Lifenoodles",
    "Carrot Key",
];

fn character_base(slot_base: usize, index: usize) -> usize {
    slot_base + CHARACTER_TABLE + index * CHARACTER_SIZE
}

fn name_field(id: &str, label: &str, offset: usize, length: u8) -> FieldDefinition {
    catalog_field(id, label, offset, Storage::Ascii)
        .length(length)
        .behavior(field::FieldBehavior {
            text_codec: Some(NAME_CODEC.into()),
            ..Default::default()
        })
}

fn item_field(id: String, label: String, offset: usize) -> FieldDefinition {
    let items: Vec<_> = ITEM_NAMES.iter().copied().zip(0..).collect();
    catalog_field(&id, &label, offset, Storage::U8).choices(choices(&items))
}

fn character_fields(base: usize, key: &str, name: &str) -> Vec<FieldDefinition> {
    let field = |suffix: &str| format!("{key}.{suffix}");
    let label = |text: &str| format!("{name} {text}");
    let numbers = [
        ("level", "level", LEVEL, Storage::U8, 1, 99),
        (
            "experience",
            "experience",
            EXPERIENCE,
            Storage::U32Le,
            0,
            99_999_999,
        ),
        ("max_hp", "maximum HP", MAX_HP, Storage::U16Le, 1, 999),
        ("hp", "HP", HP, Storage::U16Le, 0, 999),
        ("max_pp", "maximum PP", MAX_PP, Storage::U16Le, 0, 999),
        ("pp", "PP", PP, Storage::U16Le, 0, 999),
    ];
    let mut fields = vec![name_field(
        &field("name"),
        &label("name"),
        base,
        NAME_LENGTH,
    )];
    fields.extend(numbers.map(|(suffix, text, offset, storage, min, max)| {
        catalog_field(&field(suffix), &label(text), base + offset, storage)
            .min(min)
            .max(max)
    }));
    fields.extend(STATS.iter().enumerate().map(|(index, (suffix, text))| {
        let offset = base + BASE_STATS + index;
        let text = format!("base {text}");
        catalog_field(&field(suffix), &label(&text), offset, Storage::U8)
            .min(0)
            .max(255)
    }));
    fields.extend((0..ITEM_SLOTS).map(|slot| {
        let position = slot as u8 + 1;
        item_field(
            field(&format!("item_{position:02}")),
            label(&format!("item {position}")),
            base + ITEMS + slot,
        )
        .behavior(field::FieldBehavior {
            editable_when: Some(Condition::new(move |bytes| {
                Ok(!bytes[base + EQUIPMENT..base + EQUIPMENT + 4].contains(&position))
            })),
            ..Default::default()
        })
    }));
    fields
}

fn fields(slot_base: usize) -> Vec<FieldDefinition> {
    let at = |offset: usize| slot_base + offset;
    let mut fields = vec![
        catalog_field("money.on_hand", "Money on hand", at(MONEY), Storage::U32Le)
            .min(0)
            .max(99_999),
        catalog_field("money.atm", "ATM balance", at(BANK), Storage::U32Le)
            .min(0)
            .max(9_999_999),
        name_field("names.pet", "Pet name", at(PET_NAME), 6),
        name_field("names.favorite_food", "Favorite food", at(FOOD_NAME), 6),
        catalog_field(
            "options.text_speed",
            "Text speed",
            at(TEXT_SPEED),
            Storage::U8,
        )
        .choices(choices(&[("Fast", 1), ("Medium", 2), ("Slow", 3)])),
        catalog_field("options.sound", "Sound", at(SOUND), Storage::U8)
            .choices(choices(&[("Stereo", 1), ("Mono", 2)])),
        catalog_field(
            "options.window_flavor",
            "Window flavor",
            at(FLAVOR),
            Storage::U8,
        )
        .choices(choices(&[
            ("Plain", 1),
            ("Mint", 2),
            ("Strawberry", 3),
            ("Banana", 4),
            ("Peanut", 5),
        ])),
    ];
    for (index, (key, name)) in CHARACTERS.iter().enumerate() {
        fields.extend(character_fields(
            character_base(slot_base, index),
            key,
            name,
        ));
    }
    fields.extend((0..ESCARGO_SLOTS).map(|slot| {
        let position = slot + 1;
        item_field(
            format!("escargo.item_{position:02}"),
            format!("Escargo Express item {position}"),
            at(ESCARGO) + slot,
        )
    }));
    fields
}

fn word(offset: usize) -> Scalar {
    Scalar {
        offset,
        storage: Storage::U16Le,
        mask: None,
    }
}

// Writes the displayed meter for edited HP and PP. Shifts current stats by each base stat edit.
// Refuses an edit that would push a wrapping stat past 255.
fn linked_stores(slot_base: usize) -> Vec<Store> {
    let mut stores = Vec::new();
    for index in 0..CHARACTERS.len() {
        let base = character_base(slot_base, index);
        for (shown, target) in [(base + HP_SHOWN, base + HP), (base + PP_SHOWN, base + PP)] {
            stores.push(Store {
                when: None,
                destination: word(shown),
                value: ReadValue::with_original(move |original, bytes| {
                    let edited = bytes[target..target + 2] != original[target..target + 2];
                    let source = if edited { target } else { shown };
                    Ok(i64::from(u16::from_le_bytes([
                        bytes[source],
                        bytes[source + 1],
                    ])))
                }),
            });
        }
        for stat in 0..STATS.len() {
            let current = base + CURRENT_STATS + stat;
            let base_stat = base + BASE_STATS + stat;
            stores.push(byte_store_from_original(
                current,
                None,
                move |original, bytes| {
                    let change = i64::from(bytes[base_stat]) - i64::from(original[base_stat]);
                    let value = i64::from(original[current]) + change;
                    if stat >= FIRST_WRAPPING_STAT && value > 255 {
                        return Err(validation(
                            "earthbound_stat_wrap",
                            "a base stat edit would push the current speed, guts, luck, vitality, \
                             or IQ past 255, which the game wraps to a small value",
                        ));
                    }
                    Ok(value.clamp(0, 255))
                },
            ));
        }
    }
    stores
}

fn edit_checks(slot_base: usize) -> Vec<rules::Check> {
    let mut lists = vec![(slot_base + ESCARGO, ESCARGO_SLOTS)];
    let mut names = vec![slot_base + PET_NAME, slot_base + FOOD_NAME];
    let mut meters = Vec::new();
    for index in 0..CHARACTERS.len() {
        let base = character_base(slot_base, index);
        lists.push((base + ITEMS, ITEM_SLOTS));
        names.push(base);
        for (current, maximum) in [(HP, MAX_HP), (PP, MAX_PP)] {
            meters.push((word(base + current), word(base + maximum)));
        }
    }
    let check = |code: &str, message: &str, assert: Condition| rules::Check {
        when: None,
        assert,
        code: code.into(),
        message: message.into(),
        section_id: None,
        warning: None,
    };
    vec![
        capacity_check("a character's HP or PP exceeds its maximum".into(), meters),
        check(
            "earthbound_item_gap",
            "item lists cannot have an empty position before an item",
            Condition::new(move |bytes| {
                Ok(lists.iter().all(|&(start, length)| {
                    bytes[start..start + length]
                        .windows(2)
                        .all(|pair| pair[0] != 0 || pair[1] == 0)
                }))
            }),
        ),
        check(
            "earthbound_empty_name",
            "names cannot be empty",
            Condition::new(move |bytes| Ok(names.iter().all(|&start| bytes[start] != 0))),
        ),
    ]
}

// The game turns a block with a bad signature into a valid empty one.
// The second block is reachable only while the first keeps its signature.
fn block_candidate(slot_base: usize, block: usize) -> layout::Candidate {
    let checksum = |algorithm, unit, offset| ChecksumDefinition {
        start: Some(block + DATA),
        length: Some(BLOCK - DATA),
        unit,
        ..ChecksumDefinition::new(algorithm, block + offset)
    };
    layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: slot_base,
            physical_offset: block,
            length: BLOCK,
        }],
        predicates: vec![Condition::new(move |bytes| {
            Ok([slot_base, block]
                .iter()
                .all(|&start| bytes[start..start + SIGNATURE.len()] == *SIGNATURE))
        })],
        checksums: vec![
            checksum(ChecksumAlgorithm::Add16Le, ChecksumUnit::U8, ADD_CHECKSUM),
            checksum(
                ChecksumAlgorithm::Xor16Le,
                ChecksumUnit::U16Le,
                XOR_CHECKSUM,
            ),
        ],
        ..Default::default()
    }
}

fn game(slot: usize) -> GameDefinition {
    let base = slot * 2 * BLOCK;
    let present = rules::Check {
        when: None,
        assert: Condition::new(move |bytes| {
            Ok(bytes[VERSION_OFFSET..VERSION_OFFSET + 2] == VERSION
                && bytes[base + FAVORITE_THING + 1] != 0)
        }),
        code: "earthbound_save".into(),
        message: "this is not a used US EarthBound save slot".into(),
        section_id: None,
        warning: None,
    };
    let mut recognized = recognized_runtime(present);
    recognized.verifies_checksums = true;
    recognized.edit_checks = edit_checks(base);
    recognized.after_edit = linked_stores(base);
    recognized.layout = Some(layout::Layout {
        groups: vec![layout::Group {
            id: "slot".into(),
            logical_offset: base,
            logical_length: BLOCK,
            copies: layout::Copies::Fixed {
                candidates: vec![
                    block_candidate(base, base),
                    block_candidate(base, base + BLOCK),
                ],
            },
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::PatchAllValid,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }],
    });
    let number = slot + 1;
    GameDefinition {
        fields: fields(base),
        description: format!(
            "Edits slot {number} of the US release: money, pet and food names, options, Escargo \
             Express, and each character's name, level, experience, HP, PP, base stats, and \
             items. Equipped items are read-only, and removing a key item can block story \
             progress. Level does not recalculate stats."
        ),
        signatures: vec![SignatureDefinition {
            offset: base,
            bytes: SIGNATURE.to_vec(),
        }],
        runtime: recognized,
        ..GameDefinition::new(
            format!("earthbound-slot-{number}"),
            format!("EarthBound (Slot {number})"),
            "snes".into(),
            SAVE_SIZE,
        )
    }
}

fn name_codec() -> text::TextCodec {
    let mut codec = ascii_name_codec(NAME_SYMBOLS, 6, 0, true, "EarthBound name");
    codec.mapping = text::TextMapping::Table {
        ranges: Vec::new(),
        glyphs: NAME_SYMBOLS
            .chars()
            .map(|character| (character, u32::from(character) + TEXT_SHIFT))
            .collect(),
        aliases: BTreeMap::new(),
    };
    codec
}

// Offsets, block selection, and both checksums follow the facts in
// https://github.com/Herringway/ebsrc/tree/9cecf0f0cc3c603873fef561abecf9801ddca419
// (include/structs.asm, src/system/saves). No code from that unlicensed repository is copied.
pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = BTreeMap::from([(NAME_CODEC.into(), name_codec())]);
    build((0..3).map(game).collect(), codecs, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    // One used and two blank slots, with the checksums computed as the game computes them.
    fn image() -> Vec<u8> {
        let mut bytes = vec![0; SAVE_SIZE];
        bytes[VERSION_OFFSET..VERSION_OFFSET + 2].copy_from_slice(&VERSION);
        for block in (0..6).map(|index| index * BLOCK) {
            bytes[block..block + SIGNATURE.len()].copy_from_slice(SIGNATURE);
        }
        for block in [0, BLOCK] {
            bytes[block + FAVORITE_THING + 1] = 0x83;
            // Distinct timers, as the game writes them into the two blocks.
            bytes[block + DATA + 468] = (block / BLOCK) as u8 + 7;
            for start in [PET_NAME, FOOD_NAME] {
                bytes[block + start] = 0x71;
            }
            for index in 0..CHARACTERS.len() {
                let base = character_base(block, index);
                bytes[base] = 0x71;
                bytes[base + LEVEL] = 10;
                for offset in [MAX_HP, MAX_PP] {
                    bytes[base + offset..base + offset + 2].copy_from_slice(&999u16.to_le_bytes());
                }
                bytes[base + CURRENT_STATS..base + CURRENT_STATS + 7].fill(30);
                bytes[base + BASE_STATS..base + BASE_STATS + 7].fill(20);
                bytes[base + ITEMS..base + ITEMS + ITEM_SLOTS].fill(1);
            }
            bytes[block + ESCARGO..block + ESCARGO + ESCARGO_SLOTS].fill(1);
            bytes[block + TEXT_SPEED] = 1;
            bytes[block + SOUND] = 1;
            bytes[block + FLAVOR] = 1;
        }
        seal(&mut bytes);
        bytes
    }

    fn checksums(block: &[u8]) -> [u8; 4] {
        let sum = block[DATA..]
            .iter()
            .fold(0u16, |sum, &byte| sum.wrapping_add(byte.into()));
        let xor = block[DATA..].chunks_exact(2).fold(0u16, |xor, pair| {
            xor ^ u16::from_le_bytes([pair[0], pair[1]])
        });
        let [a, b] = sum.to_le_bytes();
        let [c, d] = xor.to_le_bytes();
        [a, b, c, d]
    }

    fn seal(bytes: &mut [u8]) {
        for block in (0..6).map(|index| index * BLOCK) {
            let stored = checksums(&bytes[block..block + BLOCK]);
            bytes[block + ADD_CHECKSUM..block + DATA].copy_from_slice(&stored);
        }
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("earthbound-slot-1".into()),
            rom_sha1: None,
        }
    }

    struct Slot(SchemaSaveHandler);

    impl Slot {
        fn new() -> Self {
            Self(test_handler(schemas, 0).0)
        }

        fn run(&self, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
            test_run(schemas, 0, &input(bytes.to_vec()), edits)
        }

        fn recognizes(&self, bytes: Vec<u8>) -> bool {
            matches!(
                self.0.recognize(&input(bytes)).outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        }
    }

    fn changed(before: &[u8], after: &[u8]) -> Vec<usize> {
        (0..before.len())
            .filter(|&offset| before[offset] != after[offset])
            .collect()
    }

    fn word_at(bytes: &[u8], offset: usize) -> u16 {
        u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
    }

    #[test]
    fn recognizes_only_a_used_us_slot_the_game_would_load() {
        let slot = Slot::new();
        assert!(slot.recognizes(image()));
        type Damage = fn(&mut Vec<u8>);
        let refused: [(&str, Damage); 5] = [
            ("Mother 2 version word", |bytes| {
                bytes[VERSION_OFFSET] = 0x8a
            }),
            ("blank slot", |bytes| {
                for block in [0, BLOCK] {
                    bytes[block + FAVORITE_THING + 1] = 0;
                }
                seal(bytes);
            }),
            ("both blocks damaged", |bytes| {
                bytes[MONEY] ^= 1;
                bytes[BLOCK + MONEY] ^= 1;
            }),
            ("first signature lost", |bytes| bytes[0] = 0),
            ("short file", |bytes| {
                bytes.pop();
            }),
        ];
        for (case, damage) in refused {
            let mut bytes = image();
            damage(&mut bytes);
            assert!(!slot.recognizes(bytes.clone()), "{case}");
            let edit = [("money.on_hand", SaveValue::U32(5))];
            assert!(slot.run(&bytes, &edit).is_err(), "{case}");
        }
    }

    #[test]
    fn each_checksum_guards_the_first_block_and_the_second_takes_over() {
        let slot = Slot::new();
        for offset in [ADD_CHECKSUM, XOR_CHECKSUM] {
            let mut bytes = image();
            bytes[offset] ^= 1;
            let edited = slot
                .run(&bytes, &[("money.on_hand", SaveValue::U32(5))])
                .unwrap();
            assert_eq!(edited[..BLOCK], bytes[..BLOCK]);
            assert_eq!(edited[BLOCK + MONEY], 5);
            assert_eq!(
                edited[BLOCK + ADD_CHECKSUM..BLOCK + DATA],
                checksums(&edited[BLOCK..2 * BLOCK])
            );
        }
    }

    #[test]
    fn edit_patches_both_blocks_and_keeps_every_other_byte() {
        let slot = Slot::new();
        let bytes = image();
        let edited = slot
            .run(&bytes, &[("money.atm", SaveValue::U32(0x0102))])
            .unwrap();
        for block in [0, BLOCK] {
            assert_eq!(edited[block + BANK..block + BANK + 2], [2, 1]);
            assert_eq!(
                edited[block + ADD_CHECKSUM..block + DATA],
                checksums(&edited[block..block + BLOCK])
            );
        }
        let allowed = [0, BLOCK].map(|block| {
            [
                block + ADD_CHECKSUM..block + DATA,
                block + BANK..block + BANK + 4,
            ]
        });
        assert!(
            changed(&bytes, &edited)
                .iter()
                .all(|offset| allowed.iter().flatten().any(|range| range.contains(offset)))
        );
        assert_eq!(slot.run(&bytes, &[]).unwrap(), bytes);
        let same = [("money.atm", SaveValue::U32(0))];
        assert_eq!(slot.run(&bytes, &same).unwrap(), bytes);
    }

    #[test]
    fn numbers_accept_their_limits_and_reject_past_them() {
        let slot = Slot::new();
        let mut bytes = image();
        for block in [0, BLOCK] {
            for index in 0..CHARACTERS.len() {
                let stats = character_base(block, index) + CURRENT_STATS;
                bytes[stats..stats + STATS.len()].fill(20);
            }
        }
        seal(&mut bytes);
        let mut limits = vec![
            ("money.on_hand".to_owned(), 0, 99_999),
            ("money.atm".to_owned(), 0, 9_999_999),
        ];
        for (key, _) in CHARACTERS {
            let numbers = [
                ("level", 1, 99),
                ("experience", 0, 99_999_999),
                ("max_hp", 1, 999),
                ("hp", 0, 999),
                ("max_pp", 0, 999),
                ("pp", 0, 999),
            ];
            let stats = STATS.map(|(suffix, _)| (suffix, 0, 255));
            limits.extend(
                numbers
                    .into_iter()
                    .chain(stats)
                    .map(|(suffix, min, max)| (format!("{key}.{suffix}"), min, max)),
            );
        }
        for (id, min, max) in &limits {
            for value in [*min, *max] {
                slot.run(&bytes, &[(id, SaveValue::U32(value))])
                    .unwrap_or_else(|error| panic!("{id}={value}: {error}"));
            }
            assert!(
                slot.run(&bytes, &[(id, SaveValue::U32(max + 1))]).is_err(),
                "{id}"
            );
            if *min > 0 {
                assert!(
                    slot.run(&bytes, &[(id, SaveValue::U32(min - 1))]).is_err(),
                    "{id}"
                );
            }
        }
    }

    #[test]
    fn choices_cover_options_and_every_item_position() {
        let slot = Slot::new();
        let bytes = image();
        let mut choices = vec![
            ("options.text_speed".to_owned(), "Slow", TEXT_SPEED, 3),
            ("options.sound".to_owned(), "Mono", SOUND, 2),
            ("options.window_flavor".to_owned(), "Peanut", FLAVOR, 5),
        ];
        for (index, (key, _)) in CHARACTERS.iter().enumerate() {
            let base = character_base(0, index) + ITEMS;
            choices.extend((0..ITEM_SLOTS).map(|position| {
                let id = format!("{key}.item_{:02}", position + 1);
                (id, ITEM_NAMES[0xfd], base + position, 0xfd)
            }));
        }
        choices.extend((0..ESCARGO_SLOTS).map(|position| {
            let id = format!("escargo.item_{:02}", position + 1);
            (id, ITEM_NAMES[0xfd], ESCARGO + position, 0xfd)
        }));
        for (id, name, offset, value) in &choices {
            let edited = slot
                .run(&bytes, &[(id, SaveValue::Enum((*name).into()))])
                .unwrap_or_else(|error| panic!("{id}: {error}"));
            assert_eq!(edited[*offset], *value, "{id}");
            let unknown = [(id.as_str(), SaveValue::Enum("Nothing".into()))];
            assert!(slot.run(&bytes, &unknown).is_err(), "{id}");
        }
    }

    #[test]
    fn names_fill_their_width_in_game_text_and_reject_bad_input() {
        let slot = Slot::new();
        let bytes = image();
        let mut names = vec![
            ("names.pet".to_owned(), PET_NAME, 6),
            ("names.favorite_food".to_owned(), FOOD_NAME, 6),
        ];
        for (index, (key, _)) in CHARACTERS.iter().enumerate() {
            names.push((format!("{key}.name"), character_base(0, index), 5));
        }
        for (id, offset, length) in &names {
            let longest = "Az 9?!"[..*length].to_owned();
            let edited = slot
                .run(&bytes, &[(id, SaveValue::Text(longest))])
                .unwrap_or_else(|error| panic!("{id}: {error}"));
            assert_eq!(
                edited[*offset..offset + 4],
                [0x71, 0xaa, 0x50, 0x69],
                "{id}"
            );
            // The byte after a full name belongs to the next field.
            assert_eq!(edited[offset + length], bytes[offset + length], "{id}");
            let short = slot
                .run(&edited, &[(id, SaveValue::Text("A".into()))])
                .unwrap();
            assert!(
                short[offset + 1..offset + length]
                    .iter()
                    .all(|&byte| byte == 0)
            );
            for bad in [
                "A".repeat(length + 1),
                String::new(),
                "é".into(),
                "~".into(),
                "\"".into(),
                "#".into(),
                "&".into(),
                "<".into(),
                ">".into(),
            ] {
                let edit = [(id.as_str(), SaveValue::Text(bad.clone()))];
                assert!(slot.run(&bytes, &edit).is_err(), "{id}={bad:?}");
            }
        }
    }

    #[test]
    fn names_with_other_game_text_survive_other_edits() {
        let slot = Slot::new();
        let mut bytes = image();
        let name = [0x52, 0x53, 0x56, 0x6c, 0x6e];
        for block in [0, BLOCK] {
            for start in [block + PET_NAME, character_base(block, 0)] {
                bytes[start..start + name.len()].copy_from_slice(&name);
            }
        }
        seal(&mut bytes);
        let edited = slot
            .run(&bytes, &[("money.on_hand", SaveValue::U32(5))])
            .unwrap();
        for block in [0, BLOCK] {
            assert_eq!(edited[block + MONEY], 5);
            for start in [block + PET_NAME, character_base(block, 0)] {
                assert_eq!(edited[start..start + name.len()], name);
            }
        }
    }

    #[test]
    fn a_base_stat_may_not_push_a_wrapping_current_stat_past_255() {
        let slot = Slot::new();
        // Base 20 and current 30, so a base of 245 is the highest that fits.
        let bytes = image();
        for (key, _) in CHARACTERS {
            for stat in ["speed", "guts", "luck", "vitality", "iq"] {
                let id = format!("{key}.{stat}");
                let fits = slot.run(&bytes, &[(&id, SaveValue::U32(245))]);
                assert!(fits.is_ok(), "{id}");
                let error = slot
                    .run(&bytes, &[(&id, SaveValue::U32(246))])
                    .expect_err(&id)
                    .to_string();
                assert!(error.contains("past 255"), "{id}: {error}");
            }
            for stat in ["offense", "defense"] {
                let id = format!("{key}.{stat}");
                let edited = slot.run(&bytes, &[(&id, SaveValue::U32(255))]);
                assert!(edited.is_ok(), "{id}");
            }
        }
        let edited = slot
            .run(&bytes, &[("ness.offense", SaveValue::U32(255))])
            .unwrap();
        assert_eq!(edited[character_base(0, 0) + CURRENT_STATS], 255);
    }

    #[test]
    fn a_stat_at_the_limit_in_the_save_allows_other_edits() {
        let slot = Slot::new();
        let mut bytes = image();
        let speed = 2;
        for block in [0, BLOCK] {
            bytes[character_base(block, 0) + CURRENT_STATS + speed] = 255;
        }
        seal(&mut bytes);
        for edit in [
            ("money.on_hand", SaveValue::U32(5)),
            ("ness.speed", SaveValue::U32(19)),
            ("ness.guts", SaveValue::U32(21)),
        ] {
            assert!(
                slot.run(&bytes, std::slice::from_ref(&edit)).is_ok(),
                "{}",
                edit.0
            );
        }
        assert!(
            slot.run(&bytes, &[("ness.speed", SaveValue::U32(21))])
                .is_err()
        );
    }

    #[test]
    fn meters_and_base_stats_move_their_linked_values() {
        let slot = Slot::new();
        let bytes = image();
        let edits = [
            ("ness.hp", SaveValue::U32(999)),
            ("ness.pp", SaveValue::U32(40)),
            ("ness.offense", SaveValue::U32(25)),
            ("ness.iq", SaveValue::U32(0)),
        ];
        let edited = slot.run(&bytes, &edits).unwrap();
        let base = character_base(0, 0);
        for (offset, value) in [(HP, 999), (HP_SHOWN, 999), (PP, 40), (PP_SHOWN, 40)] {
            assert_eq!(word_at(&edited, base + offset), value);
        }
        // Current stats keep their ten point equipment bonus.
        assert_eq!(edited[base + CURRENT_STATS], 35);
        assert_eq!(edited[base + CURRENT_STATS + 6], 10);
        assert_eq!(edited[base + CURRENT_STATS + 1], 30);
    }

    #[test]
    fn an_unrelated_edit_keeps_meters_that_are_still_rolling() {
        let slot = Slot::new();
        let mut bytes = image();
        let meters = [(HP_SHOWN, 100u16), (HP, 200), (PP_SHOWN, 20), (PP, 50)];
        for block in [0, BLOCK] {
            for index in 0..CHARACTERS.len() {
                for (offset, value) in meters {
                    let start = character_base(block, index) + offset;
                    bytes[start..start + 2].copy_from_slice(&value.to_le_bytes());
                }
            }
        }
        seal(&mut bytes);
        let edited = slot
            .run(&bytes, &[("money.on_hand", SaveValue::U32(5))])
            .unwrap();
        for block in [0, BLOCK] {
            for index in 0..CHARACTERS.len() {
                for (offset, value) in meters {
                    let start = character_base(block, index) + offset;
                    assert_eq!(word_at(&edited, start), value, "{start:#x}");
                }
            }
        }
    }

    // Block offsets and widths typed by hand from the evidence notes, not from the constants above.
    #[test]
    fn fields_write_their_documented_offsets_and_widths() {
        let slot = Slot::new();
        let bytes = image();
        let number = SaveValue::U32;
        let text = |value: &str| SaveValue::Text(value.into());
        let choice = |value: &str| SaveValue::Enum(value.into());
        let cases: [(&str, SaveValue, usize, &[u8]); 30] = [
            ("money.on_hand", number(0x0001_0203), 92, &[3, 2, 1, 0]),
            ("money.atm", number(0x0001_0203), 96, &[3, 2, 1, 0]),
            ("names.pet", text("AAAAAA"), 68, &[0x71; 6]),
            ("names.favorite_food", text("BBBBBB"), 74, &[0x72; 6]),
            ("options.text_speed", choice("Slow"), 225, &[3]),
            ("options.sound", choice("Mono"), 226, &[2]),
            ("options.window_flavor", choice("Mint"), 504, &[2]),
            ("escargo.item_01", choice("Cookie"), 118, &[0x58]),
            ("escargo.item_36", choice("Cookie"), 153, &[0x58]),
            ("ness.name", text("CCCCC"), 505, &[0x73; 5]),
            ("ness.level", number(42), 510, &[42]),
            ("ness.experience", number(0x0102_0304), 511, &[4, 3, 2, 1]),
            ("ness.max_hp", number(0x03e1), 515, &[0xe1, 3]),
            ("ness.max_pp", number(0x03e2), 517, &[0xe2, 3]),
            ("ness.offense", number(43), 533, &[43]),
            ("ness.iq", number(44), 539, &[44]),
            ("ness.item_01", choice("Cookie"), 540, &[0x58]),
            ("ness.item_14", choice("Cookie"), 553, &[0x58]),
            ("ness.hp", number(0x0102), 576, &[2, 1]),
            ("ness.pp", number(0x0103), 582, &[3, 1]),
            ("paula.defense", number(45), 629, &[45]),
            ("jeff.speed", number(46), 725, &[46]),
            ("poo.name", text("DDDDD"), 790, &[0x74; 5]),
            ("poo.level", number(47), 795, &[47]),
            ("poo.offense", number(48), 818, &[48]),
            ("poo.iq", number(49), 824, &[49]),
            ("poo.item_01", choice("Cookie"), 825, &[0x58]),
            ("poo.item_14", choice("Cookie"), 838, &[0x58]),
            ("poo.hp", number(0x0104), 861, &[4, 1]),
            ("poo.pp", number(0x0105), 867, &[5, 1]),
        ];
        for (id, value, offset, stored) in cases {
            let edited = slot
                .run(&bytes, &[(id, value)])
                .unwrap_or_else(|error| panic!("{id}: {error}"));
            for start in [offset, offset + 0x500] {
                assert_eq!(&edited[start..start + stored.len()], stored, "{id}");
            }
        }
    }

    #[test]
    fn labels_are_unique_within_a_profile() {
        for slot in 0..3 {
            let mut labels = BTreeSet::new();
            for field in game(slot).fields {
                assert!(labels.insert(field.label.clone()), "{}", field.label);
            }
        }
    }

    #[test]
    fn hp_and_its_maximum_may_change_together_in_either_order() {
        let slot = Slot::new();
        let low = slot
            .run(&image(), &[("ness.max_hp", SaveValue::U32(50))])
            .unwrap();
        let hp = ("ness.hp", SaveValue::U32(80));
        let max = ("ness.max_hp", SaveValue::U32(80));
        assert!(slot.run(&low, std::slice::from_ref(&hp)).is_err());
        assert!(slot.run(&low, &[hp.clone(), max.clone()]).is_ok());
        assert!(slot.run(&low, &[max, hp]).is_ok());
    }

    #[test]
    fn equipped_items_are_locked_and_lists_stay_packed() {
        let slot = Slot::new();
        let mut bytes = image();
        for block in [0, BLOCK] {
            bytes[character_base(block, 0) + EQUIPMENT] = 2;
        }
        seal(&mut bytes);
        let item = |name: &str| SaveValue::Enum(name.into());
        let other = item(ITEM_NAMES[2]);
        assert!(
            slot.run(&bytes, &[("ness.item_02", other.clone())])
                .is_err()
        );
        assert!(slot.run(&bytes, &[("ness.item_03", other)]).is_ok());
        for list in ["paula", "escargo"] {
            let first = format!("{list}.item_01");
            assert!(slot.run(&bytes, &[(&first, item("(empty)"))]).is_err());
        }
        let tail = [
            ("paula.item_13", item("(empty)")),
            ("paula.item_14", item("(empty)")),
        ];
        assert!(slot.run(&bytes, &tail).is_ok());
    }
}
