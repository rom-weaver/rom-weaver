use super::super::rules::{Check, Condition, Scalar};
use super::*;

// The game uses cartridge SRAM up to 0x1FFC, and Genesis Plus GX trims the file there.
const SAVE_SIZE: usize = 0x1ffc;
// MEKA writes 8 KiB and Gearsystem writes 32 KiB.
const PADDED_SIZES: [usize; 2] = [0x2000, 0x8000];
// The game wipes SRAM that does not start with these 64 bytes.
const MARKER: &[u8] = b"PHANTASY STAR         BACKUP RAMPROGRAMMED BY          NAKA YUJI";

const SLOTS: usize = 5;
const SLOTS_USED: usize = 0x201;
const SLOT_SIZE: usize = 0x400;

// Slot names exist only in the title menu tilemap: a row of accent tiles above a row of letters.
const NAMES: usize = 0x118;
const NAME_STRIDE: usize = 36;
const NAME_LETTERS: usize = 18;
const NAME_LENGTH: u8 = 5;
const NAME_REGION: std::ops::Range<usize> = NAMES..NAMES + SLOTS * NAME_STRIDE;
// Offsets from a name to the menu frame and slot digit that follow its accent row.
const NAME_FRAME: usize = 10;
const DIGIT_TILE: u8 = 0xc2;

// Offsets within a slot.
const CHARACTER_TABLE: usize = 0x100;
const CHARACTER_SIZE: usize = 0x10;
const HP: usize = 1;
const MP: usize = 2;
const EXPERIENCE: usize = 3;
const LEVEL: usize = 5;
const MAX_HP: usize = 6;
const MAX_MP: usize = 7;
const ATTACK: usize = 8;
const DEFENSE: usize = 9;
const WEAPON: usize = 10;
const ARMOR: usize = 11;
const SHIELD: usize = 12;
const INVENTORY: usize = 0x1c0;
const INVENTORY_SLOTS: usize = 24;
const MESETAS: usize = 0x1e0;
const ITEM_COUNT: usize = 0x1e2;

const CHARACTERS: [(&str, &str); 4] = [
    ("alis", "Alis"),
    ("myau", "Myau"),
    ("odin", "Odin"),
    ("noah", "Noah"),
];

// Item IDs run from 1 in this order: weapons, armor, shields, then everything else.
const ITEMS: [&str; 64] = [
    "Wood Cane",
    "Short Sword",
    "Iron Sword",
    "Wand",
    "Iron Fang",
    "Iron Axe",
    "Titanium Sword",
    "Ceramic Sword",
    "Needle Gun",
    "Silver Fang",
    "Heat Gun",
    "Light Saber",
    "Laser Gun",
    "Laconian Sword",
    "Laconian Axe",
    "Leather Armor",
    "White Mantle",
    "Light Suit",
    "Iron Armor",
    "Thick Fur",
    "Zirconian Armor",
    "Diamond Armor",
    "Laconian Armor",
    "Frad Mantle",
    "Leather Shield",
    "Bronze Shield",
    "Iron Shield",
    "Ceramic Shield",
    "Gloves",
    "Laser Shield",
    "Mirror Shield",
    "Laconian Shield",
    "Land Rover",
    "Hovercraft",
    "Ice Digger",
    "Cola",
    "Burger",
    "Flute",
    "Flash",
    "Escaper",
    "Transfer",
    "Magic Hat",
    "Alsulin",
    "Polymetryl",
    "Dungeon Key",
    "Sphere",
    "Torch",
    "Prism",
    "Nuts",
    "Hapsby",
    "Roadpass",
    "Passport",
    "Compass",
    "Cake",
    "Letter",
    "Laconian Pot",
    "Magic Lamp",
    "Amber Eye",
    "Gas Shield",
    "Crystal",
    "Master System",
    "Miracle Key",
    "Zillion",
    "Secrets",
];
const WEAPONS: std::ops::RangeInclusive<usize> = 1..=15;
const ARMORS: std::ops::RangeInclusive<usize> = 16..=24;
const SHIELDS: std::ops::RangeInclusive<usize> = 25..=32;

#[derive(Clone, Copy)]
struct Release {
    id: &'static str,
    title: &'static str,
    codec: &'static str,
    // Each run is the code of its first glyph, then glyphs with consecutive codes.
    glyphs: &'static [(u32, &'static str)],
}

// A code is the accent tile followed by the letter tile, as the name entry screen shows them.
const RELEASES: [Release; 2] = [
    Release {
        id: "phantasy-star",
        title: "Phantasy Star",
        codec: "phantasy_star_name",
        glyphs: &[
            (0xc0c0, " "),
            (0xc0cb, "ABCDEFGHIJKLMNOPQRSTUVWXYZ,;.!?-"),
            (0xebc0, "\""),
        ],
    },
    Release {
        id: "phantasy-star-japan",
        title: "Phantasy Star Japan",
        codec: "phantasy_star_japan_name",
        glyphs: &[
            (0xc0c0, " "),
            (
                0xc0cb,
                "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンッャュョ",
            ),
            (0xc0ff, "ー"),
            (0xfdd0, "ガギグゲゴザジズゼゾダヂヅデド"),
            (0xfde4, "バビブベボ"),
            (0xfee4, "パピプペポ"),
        ],
    },
];

// Puts each name's accent and letter tiles side by side. Swapping twice restores the save.
fn swap_name_tiles(names: &mut [u8]) {
    for name in names.chunks_exact_mut(NAME_STRIDE) {
        for tile in (0..usize::from(NAME_LENGTH)).map(|index| index * 2) {
            name.swap(tile + 1, NAME_LETTERS + tile);
        }
    }
}

fn item_choices(ids: impl Iterator<Item = usize>) -> Vec<FieldChoice> {
    let entries: Vec<_> = std::iter::once(("Empty", 0))
        .chain(ids.map(|id| (ITEMS[id - 1], id as i64)))
        .collect();
    choices(&entries)
}

fn character_fields(base: usize, key: &str, name: &str) -> Vec<FieldDefinition> {
    let field = |suffix: &str, label: &str, offset: usize, storage: Storage| {
        let joined = field::FieldBehavior {
            editable_when: Some(Condition::new(move |bytes| Ok(bytes[base] & 1 != 0))),
            ..Default::default()
        };
        catalog_field(
            &format!("{key}.{suffix}"),
            &format!("{name} {label}"),
            base + offset,
            storage,
        )
        .behavior(joined)
    };
    let mut fields = vec![
        field("level", "level", LEVEL, Storage::U8).min(1).max(30),
        field("experience", "experience", EXPERIENCE, Storage::U16Le)
            .min(0)
            .max(65_535),
        // Zero HP is a dead character, which the game marks in another byte.
        field("hp", "HP", HP, Storage::U8).min(1).max(255),
        field("mp", "MP", MP, Storage::U8).min(0).max(255),
    ];
    let equipment = [
        ("weapon", WEAPON, WEAPONS),
        ("armor", ARMOR, ARMORS),
        ("shield", SHIELD, SHIELDS),
    ];
    fields.extend(equipment.map(|(suffix, offset, ids)| {
        field(suffix, suffix, offset, Storage::U8).choices(item_choices(ids))
    }));
    // The game rebuilds these from level and equipment, so edits would not last.
    let derived = [
        ("max_hp", "maximum HP", MAX_HP),
        ("max_mp", "maximum MP", MAX_MP),
        ("attack", "attack", ATTACK),
        ("defense", "defense", DEFENSE),
    ];
    fields.extend(derived.map(|(suffix, label, offset)| {
        catalog_field(
            &format!("{key}.{suffix}"),
            &format!("{name} {label}"),
            base + offset,
            Storage::U8,
        )
        .editable(false)
    }));
    fields
}

fn fields(slot: usize, codec: &str) -> Vec<FieldDefinition> {
    let base = (slot + 1) * SLOT_SIZE;
    let mut fields = vec![
        catalog_field(
            "general.name",
            "Save name",
            NAMES + slot * NAME_STRIDE,
            Storage::Ascii,
        )
        .length(NAME_LENGTH * 2)
        .behavior(field::FieldBehavior {
            text_codec: Some(codec.into()),
            ..Default::default()
        }),
        catalog_field("general.mesetas", "Mesetas", base + MESETAS, Storage::U16Le)
            .min(0)
            .max(65_535),
    ];
    for (index, (key, name)) in CHARACTERS.iter().enumerate() {
        let character = base + CHARACTER_TABLE + index * CHARACTER_SIZE;
        fields.extend(character_fields(character, key, name));
    }
    let items = item_choices(1..=ITEMS.len());
    fields.extend((0..INVENTORY_SLOTS).map(|index| {
        let position = index + 1;
        catalog_field(
            &format!("inventory.slot_{position:02}"),
            &format!("Inventory slot {position}"),
            base + INVENTORY + index,
            Storage::U8,
        )
        .choices(items.clone())
    }));
    fields
}

fn edit_checks(base: usize) -> Vec<Check> {
    let meters = (0..CHARACTERS.len())
        .flat_map(|index| {
            let character = base + CHARACTER_TABLE + index * CHARACTER_SIZE;
            [(HP, MAX_HP), (MP, MAX_MP)].map(|(current, maximum)| {
                let byte = |offset| Scalar {
                    offset,
                    storage: Storage::U8,
                    mask: None,
                };
                (byte(character + current), byte(character + maximum))
            })
        })
        .collect();
    let inventory = base + INVENTORY..base + INVENTORY + INVENTORY_SLOTS;
    vec![
        capacity_check("a character's HP or MP exceeds its maximum".into(), meters),
        Check::new(
            "phantasy_star_item_gap",
            "the inventory cannot have an empty position before an item",
            move |bytes| {
                bytes[inventory.clone()]
                    .windows(2)
                    .all(|pair| pair[0] != 0 || pair[1] == 0)
            },
        ),
    ]
}

fn game(release: Release, slot: usize) -> GameDefinition {
    let base = (slot + 1) * SLOT_SIZE;
    let name = NAMES + slot * NAME_STRIDE;
    let number = slot + 1;
    let present = Check::new(
        "phantasy_star_slot",
        "this is not a used Phantasy Star save slot",
        move |bytes| {
            let frame = [0xf3, 0x13, 0xf3, 0x11, DIGIT_TILE + slot as u8, 0x10];
            bytes[..MARKER.len()] == *MARKER
                && bytes[SLOTS_USED + slot] != 0
                && bytes[name + NAME_FRAME..name + NAME_FRAME + frame.len()] == frame
        },
    );
    let inventory = base + INVENTORY..base + INVENTORY + INVENTORY_SLOTS;
    let item_count = byte_store_from_original(base + ITEM_COUNT, None, move |original, bytes| {
        let items = &bytes[inventory.clone()];
        Ok(if *items == original[inventory.clone()] {
            i64::from(original[base + ITEM_COUNT])
        } else {
            items.iter().filter(|&&item| item != 0).count() as i64
        })
    });
    let runtime = runtime::Runtime {
        codec: Some(runtime::ByteCodec {
            region: NAME_REGION,
            decode: swap_name_tiles,
            encode: swap_name_tiles,
        }),
        checks: vec![present.clone()],
        recognition: Some(runtime::Recognition {
            checks: vec![present],
            reasons: vec![SaveRecognitionReason::SignatureValid],
            confidence: SaveRecognitionConfidence::High,
            incomplete_confidence: None,
            selected_reason: true,
            empty_top_level_reasons: false,
        }),
        edit_checks: edit_checks(base),
        after_edit: vec![item_count],
        ..Default::default()
    };
    GameDefinition {
        fields: fields(slot, release.codec),
        description: format!(
            "Edits slot {number} of {}: save name, mesetas, inventory, and each joined \
             character's level, experience, HP, MP, and equipment. The game updates maximum HP \
             and MP, attack, and defense after the next battle. Removing a story item can block \
             progress.",
            release.title
        ),
        signatures: vec![SignatureDefinition {
            offset: 0,
            bytes: MARKER.to_vec(),
        }],
        padded_sizes: PADDED_SIZES.to_vec(),
        runtime,
        ..GameDefinition::new(
            format!("{}-slot-{number}", release.id),
            format!("{} (Slot {number})", release.title),
            "master-system".into(),
            SAVE_SIZE,
        )
    }
}

fn name_codec(release: Release) -> text::TextCodec {
    let mut codec = ascii_name_codec("", NAME_LENGTH.into(), 0xc0c0, false, "save name");
    codec.unit = text::TextUnit::U16Be;
    codec.mapping = text::TextMapping::Table {
        ranges: Vec::new(),
        glyphs: release
            .glyphs
            .iter()
            .flat_map(|&(first, run)| run.chars().zip(first..))
            .collect(),
        aliases: BTreeMap::new(),
    };
    // Names can hold a real `?`, so other tiles MUST decode to a character no name accepts.
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

// SRAM layout, menu tilemap, name grids, and the lack of a checksum follow the facts in
// https://github.com/maxim-zhao/psrp/tree/27ff4fc0a6d3f65d841c2d28e961b8866ffb1700/disassembly
// (Japan) and https://github.com/sung3r/ps1disasm/tree/8efc4110adcf1a81c70d40522016393ba6f6b5ae
// (export). No code from those unlicensed repositories is copied. Item IDs and field offsets
// match the MIT-licensed
// https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/phantasy-star
pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = RELEASES
        .map(|release| (release.codec.into(), name_codec(release)))
        .into();
    let games = RELEASES
        .iter()
        .flat_map(|&release| (0..SLOTS).map(move |slot| game(release, slot)))
        .collect();
    build(games, codecs, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    const USED_SLOTS: [usize; 2] = [0, 4];

    // A new game in the first and last slots, with all four characters joined.
    fn image(size: usize) -> Vec<u8> {
        let mut bytes = vec![0; size];
        bytes[SAVE_SIZE.min(size)..].fill(0xff);
        bytes[..MARKER.len()].copy_from_slice(MARKER);
        for slot in 0..5 {
            for (row, digit) in [(0x112, 0xc0), (0x124, 0xc2 + slot as u8)] {
                let row = row + slot * 36;
                let tiles = [0xf3, digit, 0xc0, 0xc0, 0xc0, 0xc0, 0xc0, 0xc0, 0xf3];
                let attributes = [0x11, 0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x13];
                for (cell, pair) in tiles.into_iter().zip(attributes).enumerate() {
                    bytes[row + cell * 2..row + cell * 2 + 2].copy_from_slice(&[pair.0, pair.1]);
                }
            }
        }
        for slot in USED_SLOTS {
            bytes[0x201 + slot] = 1;
            let base = 0x400 * (slot + 1);
            for character in 0..4 {
                let record = [1, 16, 5, 0, 0, 1, 20, 8, 12, 13, 2, 0x10, 0, 0, 0, 0];
                let start = base + 0x100 + character * 16;
                bytes[start..start + 16].copy_from_slice(&record);
            }
        }
        bytes
    }

    // Writes a slot name from its accent and letter tiles.
    fn set_name(bytes: &mut [u8], slot: usize, tiles: [[u8; 2]; 5]) {
        for (index, [accent, letter]) in tiles.into_iter().enumerate() {
            bytes[0x118 + slot * 36 + index * 2] = accent;
            bytes[0x12a + slot * 36 + index * 2] = letter;
        }
    }

    fn profile(id: &str) -> (usize, SaveDetectionInput) {
        let index = schemas()
            .iter()
            .position(|handler| handler.definitions()[0].identity.id == id)
            .unwrap();
        let input = SaveDetectionInput {
            bytes: image(SAVE_SIZE),
            selected_game: Some(id.into()),
            rom_sha1: None,
        };
        (index, input)
    }

    fn run(id: &str, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        let (index, mut input) = profile(id);
        input.bytes = bytes.to_vec();
        test_run(schemas, index, &input, edits)
    }

    fn recognizes(id: &str, bytes: Vec<u8>) -> bool {
        let (index, mut input) = profile(id);
        input.bytes = bytes;
        matches!(
            test_handler(schemas, index).0.recognize(&input).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn item(name: &str) -> SaveValue {
        SaveValue::Enum(name.into())
    }

    fn read(id: &str, bytes: &[u8], field: &str) -> SaveValue {
        let (index, mut input) = profile(id);
        input.bytes = bytes.to_vec();
        let (handler, identity) = test_handler(schemas, index);
        let document = handler.parse(&input, &identity).unwrap();
        let found = document.fields.into_iter().find(|entry| entry.id == field);
        found.unwrap().value
    }

    #[test]
    fn recognizes_only_used_slots_of_a_game_made_save() {
        for size in [0x1ffc, 0x2000, 0x8000] {
            assert!(recognizes("phantasy-star-slot-1", image(size)), "{size}");
            assert!(recognizes("phantasy-star-japan-slot-5", image(size)));
        }
        for size in [0x1ffb, 0x1ffd, 0x4000, 0x1_0000] {
            assert!(!recognizes("phantasy-star-slot-1", image(size)), "{size}");
        }
        assert!(!recognizes("phantasy-star-slot-2", image(SAVE_SIZE)));
        // Another game's marker, a deleted slot, and a redrawn menu.
        for (offset, value) in [(0x3f, b'X'), (0x201, 0), (0x122, 0xc0), (0x126, 0xc3)] {
            let mut bytes = image(SAVE_SIZE);
            bytes[offset] = value;
            assert!(!recognizes("phantasy-star-slot-1", bytes.clone()));
            let edit = [("general.mesetas", number(1))];
            assert!(run("phantasy-star-slot-1", &bytes, &edit).is_err());
        }
    }

    #[test]
    fn fields_sit_at_the_documented_offsets() {
        // Slot 5 starts at 0x1400. Each entry gives the new value, its offset, and its stored bytes.
        let table: [(&str, SaveValue, usize, &[u8]); 14] = [
            ("general.mesetas", number(0xfefe), 0x15e0, &[0xfe, 0xfe]),
            ("alis.level", number(30), 0x1505, &[30]),
            ("alis.experience", number(0xfefe), 0x1503, &[0xfe, 0xfe]),
            ("alis.hp", number(19), 0x1501, &[19]),
            ("alis.mp", number(7), 0x1502, &[7]),
            ("alis.weapon", item("Laconian Axe"), 0x150a, &[15]),
            ("alis.armor", item("Frad Mantle"), 0x150b, &[24]),
            ("alis.shield", item("Laconian Shield"), 0x150c, &[32]),
            ("myau.level", number(30), 0x1515, &[30]),
            ("odin.level", number(30), 0x1525, &[30]),
            ("noah.level", number(30), 0x1535, &[30]),
            ("noah.shield", item("Leather Shield"), 0x153c, &[25]),
            ("inventory.slot_01", item("Secrets"), 0x15c0, &[64]),
            ("myau.hp", number(19), 0x1511, &[19]),
        ];
        let bytes = image(SAVE_SIZE);
        for (field, value, offset, stored) in table {
            let edited = run("phantasy-star-slot-5", &bytes, &[(field, value)]).unwrap();
            let mut expected: Vec<_> = (offset..offset + stored.len()).collect();
            if field.starts_with("inventory") {
                expected.push(0x15e2);
            }
            assert_eq!(changed_offsets(&bytes, &edited), expected, "{field}");
            assert_eq!(edited[offset..offset + stored.len()], *stored, "{field}");
        }
        let mut full = bytes.clone();
        full[0x15c0..0x15d8].fill(1);
        let edit = [("inventory.slot_24", item("Short Sword"))];
        let edited = run("phantasy-star-slot-5", &full, &edit).unwrap();
        assert_eq!(edited[0x15d7], 2);
        assert_eq!(edited[0x15e2], 24);
    }

    #[test]
    fn enforces_each_field_limit() {
        let bytes = image(SAVE_SIZE);
        let limits = [
            ("general.mesetas", 0, 65_535),
            ("alis.level", 1, 30),
            ("alis.experience", 0, 65_535),
            ("alis.hp", 1, 20),
            ("alis.mp", 0, 8),
        ];
        for (field, low, high) in limits {
            for value in [low, high] {
                let edited =
                    run("phantasy-star-slot-1", &bytes, &[(field, number(value))]).unwrap();
                assert_eq!(
                    read("phantasy-star-slot-1", &edited, field),
                    number(value),
                    "{field}"
                );
            }
            for value in [low.checked_sub(1), Some(high + 1)].into_iter().flatten() {
                let edit = [(field, number(value))];
                assert!(
                    run("phantasy-star-slot-1", &bytes, &edit).is_err(),
                    "{field}"
                );
            }
        }
        // Equipment takes only its own item type.
        for (field, value) in [
            ("alis.weapon", item("Leather Armor")),
            ("alis.armor", item("Laconian Axe")),
            ("alis.shield", item("Frad Mantle")),
            ("alis.shield", item("Land Rover")),
            ("inventory.slot_01", item("Nothing")),
            ("alis.max_hp", number(99)),
        ] {
            let edit = [(field, value)];
            assert!(
                run("phantasy-star-slot-1", &bytes, &edit).is_err(),
                "{field}"
            );
        }
    }

    #[test]
    fn a_character_who_is_dead_or_not_joined_is_read_only() {
        let mut bytes = image(SAVE_SIZE);
        bytes[0x510] = 0;
        let edit = [("myau.level", number(2))];
        assert!(run("phantasy-star-slot-1", &bytes, &edit).is_err());
    }

    #[test]
    fn keeps_the_inventory_packed_and_counted() {
        let bytes = image(SAVE_SIZE);
        let gap = [("inventory.slot_02", item("Cola"))];
        assert!(run("phantasy-star-slot-1", &bytes, &gap).is_err());
        let both = [
            ("inventory.slot_02", item("Cola")),
            ("inventory.slot_01", item("Burger")),
        ];
        let edited = run("phantasy-star-slot-1", &bytes, &both).unwrap();
        assert_eq!(edited[0x5e2], 2);
        let removed = run(
            "phantasy-star-slot-1",
            &edited,
            &[("inventory.slot_02", item("Empty"))],
        )
        .unwrap();
        assert_eq!(removed[0x5e2], 1);
        // A stored count that differs from the list survives other edits.
        let mut odd = bytes;
        odd[0x5e2] = 7;
        let edit = [("general.mesetas", number(9))];
        assert_eq!(run("phantasy-star-slot-1", &odd, &edit).unwrap()[0x5e2], 7);
    }

    #[test]
    fn reads_and_writes_names_in_both_rows_of_tiles() {
        let cases = [
            (
                "phantasy-star-slot-1",
                [
                    [0xc0, 0xcb],
                    [0xc0, 0xc0],
                    [0xc0, 0xe4],
                    [0xc0, 0xe9],
                    [0xeb, 0xc0],
                ],
                "A Z?\"",
                "B-,;!",
                [
                    [0xc0, 0xcc],
                    [0xc0, 0xea],
                    [0xc0, 0xe5],
                    [0xc0, 0xe6],
                    [0xc0, 0xe8],
                ],
            ),
            (
                "phantasy-star-japan-slot-1",
                [
                    [0xfd, 0xd4],
                    [0xc0, 0xcd],
                    [0xc0, 0xd0],
                    [0xc0, 0xd2],
                    [0xc0, 0xc0],
                ],
                "ゴウカク ",
                "アョーパボ",
                [
                    [0xc0, 0xcb],
                    [0xc0, 0xfc],
                    [0xc0, 0xff],
                    [0xfe, 0xe4],
                    [0xfd, 0xe8],
                ],
            ),
        ];
        for (id, stored, shown, typed, written) in cases {
            let mut bytes = image(0x8000);
            set_name(&mut bytes, 0, stored);
            assert_eq!(
                read(id, &bytes, "general.name"),
                SaveValue::Text(shown.into())
            );
            assert_eq!(run(id, &bytes, &[]).unwrap(), bytes);
            let same = [("general.name", SaveValue::Text(shown.into()))];
            assert_eq!(run(id, &bytes, &same).unwrap(), bytes);
            let edit = [("general.name", SaveValue::Text(typed.into()))];
            let mut expected = bytes.clone();
            set_name(&mut expected, 0, written);
            assert_eq!(run(id, &bytes, &edit).unwrap(), expected);
            for refused in ["ABCDEF", "a"] {
                let edit = [("general.name", SaveValue::Text(refused.into()))];
                assert!(run(id, &bytes, &edit).is_err(), "{id} {refused}");
            }
        }
    }
}
