use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

const SAVE_SIZE: usize = 0x8000;
const SIGNATURE_OFFSET: usize = 0x451c;
const SIGNATURE: &[u8] = b"SURVINITM000";
// One bit per occupied slot; the bit number is the slot number.
const SLOT_FLAGS_OFFSET: usize = 0x4500;
// Day and name copies for the slot menu, indexed by slot number.
const PREVIEW_DAY_OFFSET: usize = 0x4502;
const PREVIEW_NAME_OFFSET: usize = 0x450a;
// The block at 0x5400 is not a numbered slot.
const SLOT_BASES: [usize; 3] = [0x4c00, 0x5000, 0x5800];

// Offsets inside a slot block.
const PLAYER_NAME: usize = 0x324;
const OTHER_KID_NAME: usize = 0x32c;
const DAY: usize = 0x309;
const SACK_COUNT: usize = 0x30b;
const SACK: usize = 0xc1;
const SACK_CAPACITY: usize = 12;
// Item codes of the equipped tool and the worn cap, as the item menu holds them.
const EQUIPPED_ITEM: usize = 0xbe;
const WORN_CAP: usize = 0x307;
const LIFE: usize = 0x348;
const MAP: usize = 0x35e;
const NAME_LENGTH: u8 = 4;

struct Release {
    id: &'static str,
    name: &'static str,
    codec: &'static str,
    // The byte sum covers this many bytes and is stored right after them.
    checksum_length: usize,
}

// Both releases share the signature, so only the checksum position tells them apart.
const RELEASES: [Release; 2] = [
    Release {
        id: "stranded-kids",
        name: "Stranded Kids / Survival Kids (USA, Europe)",
        codec: "stranded-kids-latin",
        checksum_length: 0x375,
    },
    Release {
        id: "stranded-kids-japan",
        name: "Survival Kids: Kotou no Boukensha (Japan)",
        codec: "stranded-kids-kana",
        checksum_length: 0x373,
    },
];

// Name glyphs as runs of consecutive codes. Code 0 ends a name.
const LATIN_GLYPHS: &[(u32, &str)] = &[
    (0x0b, "ABCDEFGHIJKLMNOPQRSTUVWXYZ-?!./"),
    (0x2b, "~"),
    (0x2d, "♥"),
    (0x30, "abcdefghijklmnopqrstuvwxyz,:;'\""),
    (0xa2, "+★"),
];
const KANA_GLYPHS: &[(u32, &str)] = &[
    (0x25, "ー"),
    (
        0x30,
        "ぁあぃいぅうぇえぉおかがきぎくぐけげこごさざしじすずせぜそぞただちぢっつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもゃやゅゆょよらりるれろわをん",
    ),
    (
        0xb0,
        "ァアィイゥウェエォオカガキギクグケゲコゴサザシジスズセゼソゾタダチヂッツヅテデトドナニヌネノハバパヒビピフブプヘベペホボポマミムメモャヤュユョヨラリルレロワヲン",
    ),
];

// Plain and in-use codes of the four caps and the bow. The game keeps separate codes for worn caps
// and the drawn bow. They are not offered.
const WORN_FORMS: [(u8, u8); 5] = [
    (0x02, 0x06),
    (0x03, 0x07),
    (0x04, 0x08),
    (0x05, 0x09),
    (0x0d, 0x0e),
];

const ITEMS: [(&str, i64); 118] = [
    ("Axe", 0x01),
    ("Umbrella Leaf", 0x02),
    ("Fox Cap", 0x03),
    ("Bear Cap", 0x04),
    ("Deer Cap", 0x05),
    ("Fishing Rod", 0x0a),
    ("Hammer", 0x0b),
    ("Knife", 0x0c),
    ("Bow", 0x0d),
    ("Clam", 0x0f),
    ("Baked Clam", 0x10),
    ("Rotten Clam", 0x11),
    ("Delicacy", 0x12),
    ("Preserved Clam", 0x13),
    ("Plain Mushroom", 0x14),
    ("Hollow Mushroom", 0x15),
    ("Soft Mushroom", 0x16),
    ("Color Mushroom", 0x17),
    ("Full Mushroom", 0x18),
    ("Bad Mushroom", 0x19),
    ("Hard Berry", 0x1a),
    ("Soft Berry", 0x1b),
    ("Round Berry", 0x1c),
    ("Healing Nut", 0x1d),
    ("Big Berry", 0x1e),
    ("Weird Berry", 0x1f),
    ("Thin Grass", 0x20),
    ("Short Grass", 0x21),
    ("Dry Grass", 0x22),
    ("Sharp Grass", 0x23),
    ("Damp Grass", 0x24),
    ("Heal Grass", 0x25),
    ("Bad Grass", 0x26),
    ("Hard Fruit", 0x27),
    ("Slick Fruit", 0x28),
    ("Sweet Fruit", 0x29),
    ("Moist Fruit", 0x2a),
    ("Vital Fruit", 0x2b),
    ("Full Fruit", 0x2c),
    ("Super Vital Fruit", 0x2d),
    ("Spoil Fruit", 0x2e),
    ("Big Fish", 0x2f),
    ("Small Fish", 0x30),
    ("Big Baked Fish", 0x31),
    ("Small Baked Fish", 0x32),
    ("Rotten Fish", 0x33),
    ("Preserved Fish", 0x34),
    ("Egg", 0x35),
    ("Cooked Egg", 0x36),
    ("Rotten Egg", 0x37),
    ("Meat", 0x38),
    ("Cooked Meat", 0x39),
    ("Rotten Meat", 0x3a),
    ("Preserved Meat", 0x3b),
    ("Honey", 0x3c),
    ("Poison Clam", 0x3d),
    ("Poison Fish", 0x3e),
    ("Poison Meat", 0x3f),
    ("Rock", 0x40),
    ("Board", 0x41),
    ("Big Rock", 0x42),
    ("Big Fan", 0x43),
    ("Big Leaf", 0x44),
    ("Big Stick", 0x45),
    ("Charm", 0x46),
    ("Mask", 0x47),
    ("Sun Key", 0x48),
    ("Moon Key", 0x49),
    ("Star Key (R)", 0x4a),
    ("Star Key (L)", 0x4b),
    ("Star Key", 0x4c),
    ("Palace Key", 0x4d),
    ("Dried Leaf", 0x4e),
    ("Tree Bark", 0x4f),
    ("Stick", 0x50),
    ("Nail", 0x51),
    ("Necklace", 0x52),
    ("Lumber", 0x53),
    ("Flex Tree", 0x54),
    ("Tree Sap", 0x55),
    ("Canteen", 0x56),
    ("Torch", 0x57),
    ("Ivy", 0x58),
    ("Fishing Gut", 0x59),
    ("Iron Lump", 0x5a),
    ("Iron Chunk", 0x5b),
    ("Battery", 0x5c),
    ("Pointy Rock", 0x5d),
    ("Bird Feather (1)", 0x5e),
    ("Bird Feather (2)", 0x5f),
    ("Trash", 0x60),
    ("Costume", 0x61),
    ("Jump Rope", 0x62),
    ("Lotus Leaf", 0x63),
    ("Panel", 0x64),
    ("Flint", 0x65),
    ("Kindling", 0x66),
    ("Pendant", 0x67),
    ("Broom", 0x68),
    ("Star Gem", 0x69),
    ("Triangle Gem", 0x6a),
    ("Square Gem", 0x6b),
    ("Round Gem", 0x6c),
    ("Rhombus Gem", 0x6d),
    ("Oval Gem", 0x6e),
    ("Moon Gem", 0x6f),
    ("Eye Gem", 0x70),
    ("Match", 0x71),
    ("Whip", 0x72),
    ("Arrow", 0x73),
    ("Baseball Gear", 0x74),
    ("Working Radio", 0x75),
    ("Radio", 0x76),
    ("Plain Baked Mushroom", 0x77),
    ("Hollow Baked Mushroom", 0x78),
    ("Soft Baked Mushroom", 0x79),
    ("Color Baked Mushroom", 0x7a),
    ("Full Baked Mushroom", 0x7b),
];

// Bit order of the map flags.
const AREAS: [&str; 15] = [
    "Opening Beach",
    "Jungle Zone",
    "River of Blessings",
    "Summit",
    "Inviting Waterfall",
    "Southeastern Beach",
    "Mysterious Swamp",
    "Eastern Inlet",
    "Ancient Forest",
    "Old Ship's Wharf",
    "Northern Beach",
    "Base of Mountain",
    "Forest of Sleep",
    "Ancient Ruins",
    "Scorching Desert",
];

fn name_codec(runs: &[(u32, &str)]) -> TextCodec {
    let glyphs: Vec<_> = runs
        .iter()
        .flat_map(|&(first, run)| run.chars().zip(first..))
        .collect();
    let codec = ascii_name_codec("", usize::from(NAME_LENGTH), 0, true, "name");
    let mut codec = with_glyphs(codec, &glyphs);
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

fn name_field(id: &str, label: &str, offset: usize, codec: &str) -> FieldDefinition {
    let field = catalog_field(id, label, offset, Storage::Ascii);
    name_text(field, NAME_LENGTH, NAME_LENGTH, codec)
}

// The first sack entry that holds `code`, or the plain form of it.
fn first_holding(sack: &[u8], code: u8) -> Option<usize> {
    sack.iter()
        .position(|&item| item == code || WORN_FORMS.contains(&(item, code)))
}

// Shown only within the sack count, when it holds a non-worn item.
fn sack_field(base: usize, index: usize) -> FieldDefinition {
    let offset = base + SACK + index;
    let mut field = catalog_field(
        &format!("sack.item_{:02}", index + 1),
        &format!("Sack item {}", index + 1),
        offset,
        Storage::U8,
    );
    field.choices = choices(&ITEMS);
    field.behavior.present_when = Some(Condition::new(move |bytes| {
        let item = bytes[offset];
        Ok(index < usize::from(bytes[base + SACK_COUNT])
            && item != 0
            && !WORN_FORMS.iter().any(|&(_, worn)| worn == item))
    }));
    field.behavior.editable_when = Some(Condition::new(move |bytes| {
        let sack = &bytes[base + SACK..base + SACK + SACK_CAPACITY];
        Ok([EQUIPPED_ITEM, WORN_CAP]
            .iter()
            .all(|&in_use| first_holding(sack, bytes[base + in_use]) != Some(index)))
    }));
    field
}

// Refuses an edit that empties the player name. A name that is already empty does not block other edits.
fn keep_player_name(offset: usize) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset,
            storage: Storage::U8,
            mask: None,
        },
        value: ReadValue::with_original(move |original, bytes| {
            if bytes[offset] == 0 && original[offset] != 0 {
                return Err(validation(
                    "save_name_empty",
                    "the player name cannot be empty",
                ));
            }
            Ok(i64::from(bytes[offset]))
        }),
    }
}

fn slot_fields(base: usize, slot: usize, codec: &str) -> Vec<FieldDefinition> {
    let mut name = name_field("player.name", "Player name", base + PLAYER_NAME, codec);
    name.copies = vec![PREVIEW_NAME_OFFSET + slot * usize::from(NAME_LENGTH)];
    let mut day = catalog_field("progress.day", "Day", base + DAY, Storage::BcdLe)
        .length(2)
        .min(1)
        .max(999);
    day.copies = vec![PREVIEW_DAY_OFFSET + slot * 2];
    let mut fields = vec![
        name,
        name_field("kid.name", "Other kid's name", base + OTHER_KID_NAME, codec),
        day,
    ];
    for (index, (id, label, min)) in [
        ("status.life", "Life (%)", 1),
        ("status.hunger", "Hunger meter (%)", 0),
        ("status.water", "Water meter (%)", 0),
        ("status.fatigue", "Fatigue meter (%)", 0),
    ]
    .into_iter()
    .enumerate()
    {
        fields.push(
            catalog_field(id, label, base + LIFE + index, Storage::U8)
                .min(min)
                .max(100),
        );
    }
    fields.extend((0..SACK_CAPACITY).map(|index| sack_field(base, index)));
    fields.extend(AREAS.iter().enumerate().map(|(index, area)| {
        catalog_field(
            &format!("map.{}", id_part(area)),
            &format!("Map: {area}"),
            base + MAP + index / 8,
            Storage::Bit,
        )
        .bit((index % 8) as u8)
    }));
    fields
}

fn slot_game(release: &Release, slot: usize) -> GameDefinition {
    let base = SLOT_BASES[slot - 1];
    let checksum = base + release.checksum_length;
    let mut runtime = recognized_runtime(Check::new(
        "save_slot_empty",
        "the selected save slot is empty",
        move |bytes| bytes[SLOT_FLAGS_OFFSET] & (1 << slot) != 0,
    ));
    runtime.after_edit = vec![keep_player_name(base + PLAYER_NAME)];
    GameDefinition {
        fields: slot_fields(base, slot, release.codec),
        description: format!(
            "Edits the names, day, status meters, held sack items, and map areas of slot {slot}. The suspended game, location, hut, ship, and shared records are omitted."
        ),
        signatures: vec![SignatureDefinition {
            offset: SIGNATURE_OFFSET,
            bytes: SIGNATURE.to_vec(),
        }],
        checksums: vec![ChecksumDefinition {
            start: Some(base),
            length: Some(release.checksum_length),
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Le, checksum)
        }],
        runtime,
        ..GameDefinition::new(
            format!("{}-slot-{slot}", release.id),
            format!("{} — Slot {slot}", release.name),
            "game-boy-color".into(),
            SAVE_SIZE,
        )
    }
}

// Layout, glyphs, items and checksum (MIT): https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/stranded-kids/saveEditor
// Checksums and offsets were confirmed against that project's USA, Europe and Japan sample saves.
pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = RELEASES
        .iter()
        .flat_map(|release| (1..=SLOT_BASES.len()).map(move |slot| slot_game(release, slot)))
        .collect();
    let codecs = BTreeMap::from([
        (RELEASES[0].codec.into(), name_codec(LATIN_GLYPHS)),
        (RELEASES[1].codec.into(), name_codec(KANA_GLYPHS)),
    ]);
    build(games, codecs, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: fn(&str) -> SaveValue = |value| SaveValue::Text(value.into());

    // Field, value, offset in the slot block, header copy, stored bytes.
    type Case<'a> = (&'a str, SaveValue, usize, Option<usize>, &'a [u8]);

    fn seal(bytes: &mut [u8], base: usize, length: usize) {
        let sum = bytes[base..base + length]
            .iter()
            .fold(0u16, |sum, byte| sum.wrapping_add(u16::from(*byte)));
        bytes[base + length..base + length + 2].copy_from_slice(&sum.to_le_bytes());
    }

    // Region 0 is international, region 1 is Japan.
    fn fixture(region: usize, slot: usize) -> SaveDetectionInput {
        let base = [0x4c00, 0x5000, 0x5800][slot - 1];
        let mut bytes = vec![0x5a; 0x8000];
        bytes[0x451c..0x4528].copy_from_slice(b"SURVINITM000");
        bytes[0x4500] = 1 << slot;
        bytes[base..base + 0x400].fill(0);
        let name = [0x10, 0x0b, 0x31, 0x31];
        bytes[base + 0x324..base + 0x328].copy_from_slice(&name);
        bytes[0x450a + slot * 4..0x450e + slot * 4].copy_from_slice(&name);
        bytes[base + 0x32c..base + 0x330].copy_from_slice(&[0x32, 0x33, 0, 0]);
        bytes[base + 0x309] = 0x01;
        bytes[0x4502 + slot * 2..0x4504 + slot * 2].copy_from_slice(&[0x01, 0x00]);
        bytes[base + 0x30b] = 12;
        bytes[base + 0xbe] = 0x0c;
        bytes[base + 0xc1..base + 0xc4].copy_from_slice(&[0x76, 0x0c, 0x71]);
        bytes[base + 0xcc] = 0x40;
        bytes[base + 0x348..base + 0x34c].copy_from_slice(&[100, 50, 50, 0]);
        bytes[base + 0x35e] = 3;
        seal(&mut bytes, base, [0x375, 0x373][region]);
        SaveDetectionInput {
            bytes,
            selected_game: Some(format!(
                "stranded-kids{}-slot-{slot}",
                ["", "-japan"][region]
            )),
            rom_sha1: None,
        }
    }

    fn run(region: usize, slot: usize, edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(
            schemas,
            region * 3 + slot - 1,
            &fixture(region, slot),
            edits,
        )
    }

    fn each_profile() -> impl Iterator<Item = (usize, usize)> {
        (0..2).flat_map(|region| (1..=3).map(move |slot| (region, slot)))
    }

    #[test]
    fn recognition_requires_the_region_slot_flag_signature_and_checksum() {
        for (region, slot) in each_profile() {
            let (handler, _) = test_handler(schemas, region * 3 + slot - 1);
            let recognized = |input: &SaveDetectionInput| {
                matches!(
                    handler.recognize(input).outcome,
                    SaveRecognitionOutcome::Recognized { .. }
                )
            };
            let input = fixture(region, slot);
            assert!(recognized(&input), "region {region} slot {slot}");
            let mut unselected = input.clone();
            unselected.selected_game = None;
            assert!(recognized(&unselected), "region {region} slot {slot}");

            let mut other_region = input.clone();
            other_region.bytes = fixture(1 - region, slot).bytes;
            assert!(!recognized(&other_region));

            for offset in [0x451c, 0x4500, [0x4c00, 0x5000, 0x5800][slot - 1]] {
                let mut bad = input.clone();
                bad.bytes[offset] = 0;
                if offset >= 0x4c00 {
                    bad.bytes[offset] = 1;
                }
                assert!(!recognized(&bad), "offset {offset:#x}");
                assert!(
                    test_run(schemas, region * 3 + slot - 1, &bad, &[]).is_err(),
                    "offset {offset:#x}"
                );
            }
            let mut short = input.clone();
            short.bytes.pop();
            assert!(!recognized(&short));
            let mut blank = input.clone();
            blank.bytes = vec![0; 0x8000];
            assert!(!recognized(&blank));
        }
    }

    #[test]
    fn edits_land_at_the_sourced_offsets_and_repair_the_checksum() {
        let table: [Case; 12] = [
            (
                "player.name",
                TEXT("Zoe"),
                0x324,
                Some(0x4512),
                &[0x24, 0x3e, 0x34, 0],
            ),
            (
                "kid.name",
                TEXT("Amy!"),
                0x32c,
                None,
                &[0x0b, 0x3c, 0x48, 0x27],
            ),
            (
                "progress.day",
                SaveValue::U32(999),
                0x309,
                Some(0x4506),
                &[0x99, 0x09],
            ),
            ("status.life", SaveValue::U32(1), 0x348, None, &[1]),
            ("status.hunger", SaveValue::U32(100), 0x349, None, &[100]),
            ("status.water", SaveValue::U32(0), 0x34a, None, &[0]),
            ("status.fatigue", SaveValue::U32(100), 0x34b, None, &[100]),
            (
                "sack.item_01",
                SaveValue::Enum("Axe".into()),
                0xc1,
                None,
                &[0x01],
            ),
            (
                "sack.item_12",
                SaveValue::Enum("Full Baked Mushroom".into()),
                0xcc,
                None,
                &[0x7b],
            ),
            (
                "map.opening_beach",
                SaveValue::Bool(false),
                0x35e,
                None,
                &[2],
            ),
            (
                "map.northern_beach",
                SaveValue::Bool(true),
                0x35f,
                None,
                &[4],
            ),
            (
                "map.scorching_desert",
                SaveValue::Bool(true),
                0x35f,
                None,
                &[0x40],
            ),
        ];
        for (field, value, offset, header, stored) in table {
            let input = fixture(0, 2);
            let mut expected = input.bytes.clone();
            expected[0x5000 + offset..0x5000 + offset + stored.len()].copy_from_slice(stored);
            if let Some(header) = header {
                expected[header..header + stored.len()].copy_from_slice(stored);
            }
            seal(&mut expected, 0x5000, 0x375);
            let output = run(0, 2, &[(field, value)]).unwrap();
            assert_eq!(
                changed_offsets(&expected, &output),
                Vec::<usize>::new(),
                "{field}"
            );
        }
    }

    #[test]
    fn every_profile_edits_only_its_own_slot_and_preview() {
        for (region, slot) in each_profile() {
            let base = [0x4c00, 0x5000, 0x5800][slot - 1];
            let input = fixture(region, slot);
            assert_eq!(run(region, slot, &[]).unwrap(), input.bytes);
            let output = run(region, slot, &[("progress.day", SaveValue::U32(2))]).unwrap();
            let checksum = base + [0x375, 0x373][region];
            let allowed = [base + 0x309, 0x4502 + slot * 2, checksum, checksum + 1];
            let changed = changed_offsets(&input.bytes, &output);
            assert!(changed.iter().all(|offset| allowed.contains(offset)));
            assert_eq!(output[0x4502 + slot * 2], 2);
        }
    }

    #[test]
    fn out_of_range_and_unsupported_values_are_refused() {
        for (field, value) in [
            ("player.name", TEXT("")),
            ("player.name", TEXT("Abcde")),
            ("player.name", TEXT("A B")),
            ("kid.name", TEXT("1")),
            ("progress.day", SaveValue::U32(0)),
            ("progress.day", SaveValue::U32(1000)),
            ("status.life", SaveValue::U32(0)),
            ("status.life", SaveValue::U32(101)),
            ("status.hunger", SaveValue::U32(101)),
            ("status.water", SaveValue::U32(101)),
            ("status.fatigue", SaveValue::U32(101)),
            ("sack.item_02", SaveValue::Enum("Axe".into())),
            ("sack.item_04", SaveValue::Enum("Axe".into())),
            ("sack.item_03", SaveValue::Enum("Bow (Equipped)".into())),
        ] {
            assert!(
                run(0, 1, &[(field, value.clone())]).is_err(),
                "{field} {value:?}"
            );
        }
    }

    #[test]
    fn worn_and_unused_sack_entries_cannot_be_replaced() {
        // A worn cap in the third entry, then a sack that holds only two entries.
        for (offset, byte) in [(0x4cc3, 0x08), (0x4f0b, 2)] {
            let mut input = fixture(0, 1);
            input.bytes[offset] = byte;
            seal(&mut input.bytes, 0x4c00, 0x375);
            let edit = [("sack.item_03", SaveValue::Enum("Axe".into()))];
            assert!(test_run(schemas, 0, &input, &edit).is_err(), "{byte}");
        }
    }

    #[test]
    fn only_the_first_sack_entry_in_use_is_locked() {
        // Offset in the slot block, code in use, first three sack entries, locked entry.
        for (offset, in_use, sack, locked) in [
            (0xbe, 0x0c, [0x40, 0x0c, 0x0c], 1),
            (0xbe, 0x0e, [0x40, 0x0d, 0x0d], 1),
            (0x307, 0x06, [0x02, 0x02, 0x40], 0),
            (0x307, 0x07, [0x04, 0x03, 0x03], 1),
            (0x307, 0x08, [0x03, 0x04, 0x04], 1),
            (0x307, 0x09, [0x40, 0x05, 0x05], 1),
        ] {
            let mut input = fixture(0, 1);
            input.bytes[0x4c00 + offset] = in_use;
            input.bytes[0x4cc1..0x4cc4].copy_from_slice(&sack);
            seal(&mut input.bytes, 0x4c00, 0x375);
            for index in 0..3 {
                let field = format!("sack.item_0{}", index + 1);
                let edit = [(field.as_str(), SaveValue::Enum("Axe".into()))];
                assert_eq!(
                    test_run(schemas, 0, &input, &edit).is_err(),
                    index == locked,
                    "{in_use:#x} {field}"
                );
            }
        }
    }

    #[test]
    fn an_already_empty_player_name_does_not_block_other_edits() {
        let mut input = fixture(0, 1);
        input.bytes[0x4f24..0x4f28].fill(0);
        input.bytes[0x450e..0x4512].fill(0);
        seal(&mut input.bytes, 0x4c00, 0x375);
        let edit = [("progress.day", SaveValue::U32(2))];
        let output = test_run(schemas, 0, &input, &edit).unwrap();
        assert_eq!(output[0x4f09], 2);
        assert_eq!(&output[0x4f24..0x4f28], &[0; 4]);
    }

    #[test]
    fn a_slot_is_refused_when_only_other_slot_flags_are_set() {
        for (region, slot) in each_profile() {
            for other in (1..=3).filter(|other| *other != slot) {
                let mut input = fixture(region, slot);
                input.bytes[0x4500] = 1 << other;
                let result = test_run(schemas, region * 3 + slot - 1, &input, &[]);
                assert!(result.is_err(), "region {region} slot {slot} flag {other}");
            }
        }
    }

    #[test]
    fn japanese_names_use_kana_codes() {
        let output = run(1, 1, &[("player.name", TEXT("あンー"))]).unwrap();
        assert_eq!(&output[0x4f24..0x4f28], &[0x31, 0xff, 0x25, 0]);
        assert!(run(1, 1, &[("player.name", TEXT("A"))]).is_err());
    }
}
