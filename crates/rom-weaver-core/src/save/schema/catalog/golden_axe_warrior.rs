use super::super::rules::{Check, Condition};
use super::*;

// Field offsets, names, and font codes come from Game Tools Collection (MIT):
// https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/golden-axe-warrior/saveEditor
// spamkenny02-commits/goldenaxe has no license, so only its facts are used.
// It copies each 592-byte slot without a checksum, and gives the limits and rules.
// https://github.com/spamkenny02-commits/goldenaxe/tree/d8cbef3c9e8ac634e2d2f36e2c6cd5652c4ba5ef

// Genesis Plus GX and Kega Fusion drop the last byte of 8 KiB SRAM.
// The game never writes that byte, so it holds 0xFF.
const TRIMMED_SIZE: usize = 0x1fff;
const PADDED_SIZES: [usize; 2] = [0x2000, 0x8000];
const SIGNATURE_OFFSET: usize = 0x10;
const SIGNATURE: &[u8] = b"Golden Axe Warrior Ver 1.0";
const SLOT_COUNT: usize = 3;
const FIRST_SLOT: usize = 0x400;
const SLOT_SIZE: usize = 0x400;

const NAME_LENGTH: usize = 8;
const NAME_CHARACTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.- ";
const APOSTROPHE_CODE: u32 = 0x26;

const HEALTH: usize = 0x29;
const MAX_HEALTH: usize = 0x2a;
const MAGIC: usize = 0x2b;
const MAX_MAGIC: usize = 0x2c;
const EQUIPPED_ITEM: usize = 0x2f;
// One byte per item from here, in the order of `EQUIPPABLE`.
const ITEMS: usize = 0x30;

const MAX_CAPACITY: i64 = 128;
const HEARTS: [(&str, i64); 14] = [
    ("3", 24),
    ("4", 32),
    ("5", 40),
    ("6", 48),
    ("7", 56),
    ("8", 64),
    ("9", 72),
    ("10", 80),
    ("11", 88),
    ("12", 96),
    ("13", 104),
    ("14", 112),
    ("15", 120),
    ("16", 128),
];

const EQUIPPABLE: [(&str, i64); 12] = [
    ("Sword", 0),
    ("Axe", 1),
    ("Magic Oil", 2),
    ("Torch", 3),
    ("Thunder Magic Scroll", 4),
    ("Earth Magic Scroll", 5),
    ("Fire Magic Scroll", 6),
    ("Water Magic Scroll", 7),
    ("Golden Apple", 8),
    ("Magic Feather", 9),
    ("Ice Bell", 10),
    ("Magic Balloon", 11),
];

const SCROLL_LEVELS: [(&str, i64); 3] = [("None", 0), ("Level 1", 1), ("Level 2", 2)];
const WATER_SCROLL_LEVELS: [(&str, i64); 2] = [("None", 0), ("Level 1", 1)];

// ID, label, offset, choices
type Choice = (
    &'static str,
    &'static str,
    usize,
    &'static [(&'static str, i64)],
);
const CHOICES: [Choice; 8] = [
    (
        "sword",
        "Sword",
        0x30,
        &[("Short Sword", 1), ("Long Sword", 2), ("Flame Sword", 3)],
    ),
    (
        "axe",
        "Axe",
        0x31,
        &[("None", 0), ("Battle Axe", 1), ("Golden Axe", 2)],
    ),
    (
        "armor",
        "Armor",
        0x41,
        &[("Chain Mail", 1), ("Plate Mail", 2), ("Dragon Mail", 3)],
    ),
    (
        "shield",
        "Shield",
        0x42,
        &[
            ("Small Shield", 1),
            ("Knight's Shield", 2),
            ("Dragon Shield", 3),
        ],
    ),
    (
        "thunder_magic",
        "Thunder magic scroll",
        0x34,
        &SCROLL_LEVELS,
    ),
    ("earth_magic", "Earth magic scroll", 0x35, &SCROLL_LEVELS),
    ("fire_magic", "Fire magic scroll", 0x36, &SCROLL_LEVELS),
    (
        "water_magic",
        "Water magic scroll",
        0x37,
        &WATER_SCROLL_LEVELS,
    ),
];

// ID, label, offset, bit
type Flag = (&'static str, &'static str, usize, u8);
const FLAGS: [Flag; 20] = [
    ("magic_oil", "Magic Oil", 0x32, 0),
    ("torch", "Torch", 0x33, 0),
    ("golden_apple", "Golden Apple", 0x38, 0),
    ("magic_feather", "Magic Feather", 0x39, 0),
    ("ice_bell", "Ice Bell", 0x3a, 0),
    ("magic_balloon", "Magic Balloon", 0x3b, 0),
    ("canoe", "Canoe", 0x3c, 0),
    ("magic_rope", "Magic Rope", 0x3d, 0),
    ("speed_shoes", "Speed Shoes", 0x3e, 0),
    ("thiefs_key", "Thief's Key", 0x3f, 0),
    ("ship", "Ship", 0x40, 0),
    ("orange_crystal", "Orange Crystal", 0x1f, 7),
    ("yellow_crystal", "Yellow Crystal", 0x20, 7),
    ("green_crystal", "Green Crystal", 0x21, 7),
    ("blue_crystal", "Blue Crystal", 0x22, 7),
    ("lime_crystal", "Lime Crystal", 0x23, 7),
    ("silver_crystal", "Silver Crystal", 0x24, 7),
    ("white_crystal", "White Crystal", 0x25, 7),
    ("sky_crystal", "Sky Crystal", 0x26, 7),
    ("red_crystal", "Red Crystal", 0x27, 7),
];

fn slot_base(index: usize) -> usize {
    FIRST_SLOT + index * SLOT_SIZE
}

// The font draws code 0x26 as an apostrophe.
fn name_codec() -> TextCodec {
    with_glyphs(
        ascii_name_codec(NAME_CHARACTERS, NAME_LENGTH, 0, true, "name"),
        &[('\'', APOSTROPHE_CODE)],
    )
}

// The game treats a first name byte of 0x00 or 0xFF as an empty slot.
fn is_used(bytes: &[u8], base: usize) -> bool {
    !matches!(bytes[base], 0 | 0xff)
}

fn when_used(base: usize) -> Condition {
    Condition::new(move |bytes| Ok(is_used(bytes, base)))
}

fn slot_fields(index: usize) -> Vec<FieldDefinition> {
    let base = slot_base(index);
    let slot = OccupiedSlot {
        base,
        number: index + 1,
        size: 1,
    };
    let mut fields = vec![
        name_text(
            slot.field("name", "Name", (0, Storage::Ascii)),
            NAME_LENGTH as u8,
            NAME_LENGTH as u8,
            "name",
        ),
        slot.byte("horns", "Horns", 0x2d, 255),
        slot.byte("keys", "Keys", 0x2e, 99),
        // The game starts the death sequence when life is zero.
        slot.byte("health", "Life (eighths of a heart)", HEALTH, MAX_CAPACITY)
            .min(1),
        slot.choice("max_health", "Maximum life (hearts)", MAX_HEALTH, &HEARTS),
        slot.byte("magic", "Magic (eighths of a gem)", MAGIC, MAX_CAPACITY),
        slot.choice("max_magic", "Maximum magic (gems)", MAX_MAGIC, &HEARTS),
        slot.choice("equipped_item", "Equipped item", EQUIPPED_ITEM, &EQUIPPABLE),
    ];
    fields.extend(
        CHOICES
            .iter()
            .map(|(id, label, offset, entries)| slot.choice(id, label, *offset, entries)),
    );
    fields.extend(
        FLAGS
            .iter()
            .map(|(id, label, offset, bit)| slot.bit_field(id, label, (*offset, *bit))),
    );
    for field in &mut fields {
        field.behavior.present_when = Some(when_used(base));
    }
    fields
}

fn scalar(offset: usize) -> rules::Scalar {
    rules::Scalar {
        offset,
        storage: Storage::U8,
        mask: None,
    }
}

fn capacity(base: usize) -> Check {
    capacity_check(
        "Golden Axe Warrior life and magic cannot exceed their maximum".into(),
        [(HEALTH, MAX_HEALTH), (MAGIC, MAX_MAGIC)]
            .map(|(current, maximum)| (scalar(base + current), scalar(base + maximum)))
            .to_vec(),
    )
}

fn equipped_item_check(index: usize) -> Check {
    let base = slot_base(index);
    Check::new(
        "golden_axe_warrior_equipped_item",
        &format!(
            "Golden Axe Warrior slot {} must own its equipped item",
            index + 1
        ),
        move |bytes| {
            let item = usize::from(bytes[base + EQUIPPED_ITEM]);
            // The sword (item 0) is always owned: a new game starts it at level 1.
            // The item button does nothing for values past the list, so they need no item.
            item == 0 || item >= EQUIPPABLE.len() || bytes[base + ITEMS + item] != 0
        },
    )
}

// The game trims trailing spaces from a name.
fn name_check(index: usize) -> Check {
    let base = slot_base(index);
    Check::new(
        "golden_axe_warrior_name",
        format!(
            "Golden Axe Warrior slot {} name cannot end with a space",
            index + 1
        )
        .as_str(),
        move |bytes| {
            let name = &bytes[base..base + NAME_LENGTH];
            name.iter().take_while(|byte| **byte != 0).last() != Some(&b' ')
        },
    )
}

// The game refuses an empty name.
// Slot checks skip empty slots, so this store refuses to empty a used one.
fn keep_name(index: usize) -> rules::Store {
    let base = slot_base(index);
    rules::Store {
        when: None,
        destination: scalar(base),
        value: rules::ReadValue::with_original(move |original, bytes| {
            if is_used(original, base) && !is_used(bytes, base) {
                return Err(validation(
                    "golden_axe_warrior_name",
                    "a used Golden Axe Warrior slot needs a name",
                ));
            }
            Ok(bytes[base].into())
        }),
    }
}

fn slot_checks(index: usize) -> [Check; 3] {
    let base = slot_base(index);
    [
        capacity(base),
        equipped_item_check(index),
        name_check(index),
    ]
    .map(|check| Check {
        when: Some(when_used(base)),
        ..check
    })
}

fn definition() -> GameDefinition {
    let signature = Check::new(
        "golden_axe_warrior_signature",
        "the save is not Golden Axe Warrior cartridge SRAM",
        |bytes| bytes[SIGNATURE_OFFSET..].starts_with(SIGNATURE),
    );
    GameDefinition {
        fields: (0..SLOT_COUNT).flat_map(slot_fields).collect(),
        padded_sizes: PADDED_SIZES.to_vec(),
        description: "Edits the three Golden Axe Warrior save slots in Master System cartridge SRAM. The game stores no checksum. Requires a game-made save.".into(),
        runtime: runtime::Runtime {
            recognition: Some(runtime::Recognition {
                checks: vec![signature.clone()],
                reasons: vec![SaveRecognitionReason::SignatureValid],
                confidence: SaveRecognitionConfidence::High,
                incomplete_confidence: None,
                selected_reason: true,
                empty_top_level_reasons: false,
            }),
            checks: vec![signature],
            after_edit: (0..SLOT_COUNT).map(keep_name).collect(),
            edit_checks: (0..SLOT_COUNT).flat_map(slot_checks).collect(),
            ..Default::default()
        },
        ..GameDefinition::new(
            "golden-axe-warrior".into(),
            "Golden Axe Warrior".into(),
            "master-system".into(),
            TRIMMED_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![definition()],
        BTreeMap::from([("name".into(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLOT_2: usize = 0x800;

    // ID, offset within the slot, width, lowest and highest accepted values.
    fn table() -> Vec<(&'static str, usize, usize, SaveValue, SaveValue)> {
        let number = SaveValue::U32;
        let choice = |name: &str| SaveValue::Enum(name.into());
        let text = |name: &str| SaveValue::Text(name.into());
        let mut table = vec![
            ("name", 0x00, 8, text("A"), text("Z9'.- XY")),
            ("horns", 0x2d, 1, number(0), number(255)),
            ("keys", 0x2e, 1, number(0), number(99)),
            ("health", 0x29, 1, number(1), number(128)),
            ("max_health", 0x2a, 1, choice("3"), choice("16")),
            ("magic", 0x2b, 1, number(0), number(128)),
            ("max_magic", 0x2c, 1, choice("3"), choice("16")),
            (
                "sword",
                0x30,
                1,
                choice("Short Sword"),
                choice("Flame Sword"),
            ),
            ("axe", 0x31, 1, choice("None"), choice("Golden Axe")),
            ("thunder_magic", 0x34, 1, choice("None"), choice("Level 2")),
            ("earth_magic", 0x35, 1, choice("None"), choice("Level 2")),
            ("fire_magic", 0x36, 1, choice("None"), choice("Level 2")),
            ("water_magic", 0x37, 1, choice("None"), choice("Level 1")),
            (
                "armor",
                0x41,
                1,
                choice("Chain Mail"),
                choice("Dragon Mail"),
            ),
            (
                "shield",
                0x42,
                1,
                choice("Small Shield"),
                choice("Dragon Shield"),
            ),
        ];
        for (id, offset) in [
            ("orange_crystal", 0x1f),
            ("yellow_crystal", 0x20),
            ("green_crystal", 0x21),
            ("blue_crystal", 0x22),
            ("lime_crystal", 0x23),
            ("silver_crystal", 0x24),
            ("white_crystal", 0x25),
            ("sky_crystal", 0x26),
            ("red_crystal", 0x27),
            ("magic_oil", 0x32),
            ("torch", 0x33),
            ("golden_apple", 0x38),
            ("magic_feather", 0x39),
            ("ice_bell", 0x3a),
            ("magic_balloon", 0x3b),
            ("canoe", 0x3c),
            ("magic_rope", 0x3d),
            ("speed_shoes", 0x3e),
            ("thiefs_key", 0x3f),
            ("ship", 0x40),
        ] {
            table.push((id, offset, 1, SaveValue::Bool(false), SaveValue::Bool(true)));
        }
        table
    }

    // A trimmed save with a new-game character in all three slots.
    // Each character has maximum life and magic.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0; 0x1fff];
        bytes[..0x10].fill(0xff);
        bytes[0x10..0x2a].copy_from_slice(b"Golden Axe Warrior Ver 1.0");
        for base in [0x400, 0x800, 0xc00] {
            bytes[base..base + 4].copy_from_slice(b"PASS");
            bytes[base + 0x29..base + 0x2d].fill(128);
            bytes[base + 0x30] = 1;
            bytes[base + 0x41..base + 0x43].fill(1);
        }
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

    fn field_ids(bytes: Vec<u8>) -> Vec<String> {
        let (handler, identity) = test_handler(schemas, 0);
        let document = handler.parse(&input(bytes), &identity).unwrap();
        document.fields.into_iter().map(|field| field.id).collect()
    }

    fn recognizes(bytes: Vec<u8>) -> bool {
        let (handler, _) = test_handler(schemas, 0);
        matches!(
            handler.recognize(&input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn recognizes_only_the_signed_sram_sizes() {
        for size in [0x1fff, 0x2000, 0x8000] {
            let mut bytes = save();
            bytes.resize(size, 0xff);
            assert!(recognizes(bytes), "{size}");
        }
        for size in [0x1ffe, 0x2001, 0x4000, 0x10000] {
            let mut bytes = save();
            bytes.resize(size, 0xff);
            assert!(!recognizes(bytes), "{size}");
        }
        for offset in [0x10, 0x29] {
            let mut bytes = save();
            bytes[offset] ^= 1;
            assert!(run(&bytes, &[("slot_1.keys", SaveValue::U32(1))]).is_err());
            assert!(!recognizes(bytes));
        }
    }

    #[test]
    fn empty_and_erased_slots_have_no_fields() {
        let mut bytes = save();
        bytes[0x400..0x800].fill(0);
        bytes[0xc00] = 0xff;
        assert!(recognizes(bytes.clone()));
        let ids = field_ids(bytes.clone());
        assert_eq!(ids.len(), table().len() + 1);
        assert!(ids.iter().all(|id| id.starts_with("slot_2.")));
        assert!(run(&bytes, &[("slot_1.keys", SaveValue::U32(1))]).is_err());
    }

    #[test]
    fn every_field_writes_only_its_own_bytes_in_every_slot() {
        let mut bytes = save();
        bytes.resize(0x8000, 0xa5);
        // Every item is owned, and current life and magic fit the lowest maximum.
        for base in [0x400, 0x800, 0xc00] {
            bytes[base + 0x31..base + 0x41].fill(1);
            bytes[base + 0x29] = 24;
            bytes[base + 0x2b] = 24;
        }
        for (number, base) in [(1, 0x400), (2, 0x800), (3, 0xc00)] {
            let mut rows = table();
            rows.push((
                "equipped_item",
                0x2f,
                1,
                SaveValue::Enum("Sword".into()),
                SaveValue::Enum("Magic Balloon".into()),
            ));
            for (id, offset, width, low, high) in rows {
                let id = format!("slot_{number}.{id}");
                let span = base + offset..base + offset + width;
                let outputs = [low, high].map(|value| run(&bytes, &[(&id, value)]).unwrap());
                for output in &outputs {
                    let changed = changed_offsets(&bytes, output);
                    assert!(
                        changed.iter().all(|at| span.contains(at)),
                        "{id} {changed:?}"
                    );
                    assert_eq!(&run(output, &[]).unwrap(), output, "{id}");
                }
                assert_ne!(outputs[0][span.clone()], outputs[1][span], "{id}");
            }
        }
    }

    #[test]
    fn rejects_out_of_range_values() {
        let bytes = save();
        let number = SaveValue::U32;
        let choice = |name: &str| SaveValue::Enum(name.into());
        let text = |name: &str| SaveValue::Text(name.into());
        for (id, value) in [
            ("keys", number(100)),
            ("horns", number(256)),
            ("health", number(0)),
            ("health", number(129)),
            ("magic", number(129)),
            ("max_health", choice("2")),
            ("max_magic", choice("17")),
            ("water_magic", choice("Level 2")),
            ("equipped_item", choice("Canoe")),
            ("name", text("")),
            ("name", text("AB ")),
            ("name", text("ABCDEFGHI")),
            ("name", text("ab")),
            ("name", text("A&B")),
            ("name", text("A?")),
        ] {
            let id = format!("slot_1.{id}");
            assert!(
                run(&bytes, &[(&id, value.clone())]).is_err(),
                "{id} {value:?}"
            );
        }
    }

    #[test]
    fn emptying_a_used_name_reports_the_name_rule() {
        let result = run(&save(), &[("slot_1.name", SaveValue::Text(String::new()))]);
        assert_eq!(test_error_code(result), "golden_axe_warrior_name");
    }

    #[test]
    fn apostrophe_is_stored_as_the_font_code() {
        let output = run(&save(), &[("slot_1.name", SaveValue::Text("O'X".into()))]).unwrap();
        assert_eq!(output[0x400..0x408], *b"O&X\0\0\0\0\0");
    }

    #[test]
    fn current_values_cannot_exceed_maximums_in_either_order() {
        let mut bytes = save();
        bytes[0x829..0x82d].fill(24);
        for (current, maximum) in [("health", "max_health"), ("magic", "max_magic")] {
            let current = format!("slot_2.{current}");
            let maximum = format!("slot_2.{maximum}");
            let raise_current = (current.as_str(), SaveValue::U32(32));
            let raise_maximum = (maximum.as_str(), SaveValue::Enum("4".into()));
            assert!(run(&bytes, std::slice::from_ref(&raise_current)).is_err());
            for edits in [
                [raise_current.clone(), raise_maximum.clone()],
                [raise_maximum, raise_current],
            ] {
                assert!(run(&bytes, &edits).is_ok());
            }
        }
    }

    #[test]
    fn equipped_item_must_stay_owned() {
        let mut bytes = save();
        bytes[SLOT_2 + 0x33] = 1;
        bytes[SLOT_2 + 0x2f] = 3;
        let drop = ("slot_2.torch", SaveValue::Bool(false));
        let swap = ("slot_2.equipped_item", SaveValue::Enum("Sword".into()));
        assert!(run(&bytes, std::slice::from_ref(&drop)).is_err());
        let output = run(&bytes, &[drop, swap]).unwrap();
        assert_eq!(changed_offsets(&bytes, &output), [0x82f, 0x833]);
    }

    // Slot 3 is shown as empty, but holds old data that breaks every slot rule.
    fn assert_stale_slot_is_ignored(first_name_byte: u8) {
        let mut bytes = save();
        bytes[0xc00] = first_name_byte;
        bytes[0xc04] = b' ';
        bytes[0xc29] = 200;
        bytes[0xc2a] = 24;
        bytes[0xc2f] = 3;
        let output = run(&bytes, &[("slot_1.keys", SaveValue::U32(1))]).unwrap();
        assert_eq!(changed_offsets(&bytes, &output), [0x42e]);
    }

    #[test]
    fn stale_data_in_a_zero_name_slot_does_not_block_other_slots() {
        assert_stale_slot_is_ignored(0);
    }

    #[test]
    fn stale_data_in_an_erased_name_slot_does_not_block_other_slots() {
        assert_stale_slot_is_ignored(0xff);
    }
}
