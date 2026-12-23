//! Final Fantasy Crystal Chronicles (GameCube `.gci`, Europe `GCCP` and USA `GCCE`).
//!
//! Layout, slot encoding, CRC, limits and artifact names (PAL English) come from
//! [ailequal/ffcc-gci](https://github.com/ailequal/ffcc-gci/tree/c729209f03de86bec95cf11b01bb2a830347b491),
//! which derives from Dolphin and the decompilation
//! [zcanann/FFCC-Decomp](https://github.com/zcanann/FFCC-Decomp/tree/7e83f88e94bed4cda30c5b3d2168604f1c57cf3c).
//! ffcc-gci also gives the `1.00` version tag and the PAL region byte. Only the decompilation gives
//! the USA region byte. Real saves match them.
//! Japan (`GCCJ`) has no real-save evidence and is refused.
//!
//! Artifact names are from ffcc-gci (MIT, see LICENSE-FFCC-GCI).

use super::super::crc32_bzip2;
use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::super::runtime::ByteCodec;
use super::*;
use std::sync::Mutex;

// A 0x40-byte directory entry and 0x4000 bytes of banner and icon come before the slots.
const SLOTS_START: usize = gamecube_card::HEADER_SIZE + 0x4000;
const SLOT_SIZE: usize = 0xa000;
const SLOTS: usize = 4;

// Slot offsets. Bytes before `ENCODED` are stored plain.
const KEY: usize = 0x11;
const REGION: usize = 0x10;
const ENCODED: usize = 0x18;
const CRC: usize = 0x1c;
const TOWN_NAME: usize = 0x10c0;
const CHARACTERS_START: usize = 0x14d0;
const CHECKED_END: usize = 0x8bd0;

// Character record offsets.
const CHARACTERS: usize = 8;
const CHARACTER_SIZE: usize = 0x9c0;
const STATS: [(&str, &str, usize); 3] = [
    ("strength", "Strength", 0x0a),
    ("magic", "Magic", 0x0c),
    ("defense", "Defense", 0x0e),
];
const ARTIFACT_FLAGS: usize = 0xbc;
const GIL: usize = 0xec;
const NAME: usize = 0xf0;
const NAME_LENGTH: u8 = 16;
const IN_USE: usize = 0x5b4;
// A character visiting another card is "away" at home and a "guest" there. On return the game
// overwrites the home artifacts with the guest's and drops the guest's gil (`Odekake`, memorycard.cpp).
const IS_AWAY: usize = 0x8c0;
const IS_GUEST: usize = 0x8c1;

const MAX_GIL: i64 = 99_999_999;
const NAME_CODEC: &str = "ffcc-name";

// Flag `n` is item 159 + `n`. The flags after the last name are unused placeholders.
const ARTIFACTS: [&str; 73] = [
    "Shuriken",
    "Maneater",
    "Double Axe",
    "Ashura",
    "Kaiser Knckls.",
    "Flametongue",
    "Ice Brand",
    "Loaded Dice",
    "Ogrekiller",
    "Engetsurin",
    "Sasuke Blade",
    "Mjöllnir",
    "Masquerade",
    "Murasame",
    "Masamune",
    "Gekkabijin",
    "Onion Sword",
    "Power Wrist.",
    "Green Beret",
    "Fang Charm",
    "Twist. Hdbnd.",
    "Heavy Armbnd.",
    "Giant's Glove",
    "Drgn. Whisker",
    "Mage Masher",
    "Rune Staff",
    "Book of Light",
    "Sage's Staff",
    "Wonder Wand",
    "Rune Bell",
    "Mage's Staff",
    "Noah's Lute",
    "Galatyn",
    "Ultima Tome",
    "Silver Bracer",
    "Cat's Bell",
    "Faerie Ring",
    "Winged Cap",
    "Candy Ring",
    "Kris",
    "Red Slippers",
    "Dark Matter",
    "Gold Hairpin",
    "Taotie Motif",
    "Ribbon",
    "Main Gauche",
    "Chicken Knife",
    "Save Queen",
    "Drill",
    "Buckler",
    "Silver Spect.",
    "Spark. Bracer",
    "Black Hood",
    "Arai Helm",
    "Elvan Mantle",
    "Wonder Bangle",
    "Protection Ring",
    "Aegis",
    "Rat's Tail",
    "Teddy Bear",
    "Moogle Pocket",
    "Chocobo Pock.",
    "Gobbie Pocket",
    "Ultimate Pock.",
    "Fire Ring",
    "Blizzard Ring",
    "Thunder Ring",
    "Cure Ring",
    "Life Ring",
    "Earth Pendant",
    "Moon Pendant",
    "Star Pendant",
    "Sun Pendant",
];

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "final-fantasy-crystal-chronicles-gamecube",
    title: "Final Fantasy Crystal Chronicles (GameCube)",
    description: "Edits each character's gil and adds artifacts in a GameCube .gci save, and repairs the edited slot's checksum. Europe and USA.",
    prefixes: &[b"GCCP01\xff", b"GCCE01\xff"],
    size: gamecube_card::file_size(22),
    extra: None,
};

/// Turns each stored word from the slot's key-rotated little endian form into big endian.
fn decode(slots: &mut [u8]) {
    for slot in slots.chunks_exact_mut(SLOT_SIZE) {
        let key = u32::from(slot[KEY]) % 32;
        for word in slot[ENCODED..].chunks_exact_mut(4) {
            let stored = u32::from_le_bytes([word[0], word[1], word[2], word[3]]);
            word.copy_from_slice(&stored.rotate_right(key).to_be_bytes());
        }
    }
}

/// The inverse of [`decode`].
fn encode(slots: &mut [u8]) {
    for slot in slots.chunks_exact_mut(SLOT_SIZE) {
        let key = u32::from(slot[KEY]) % 32;
        for word in slot[ENCODED..].chunks_exact_mut(4) {
            let plain = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
            word.copy_from_slice(&plain.rotate_left(key).to_le_bytes());
        }
    }
}

const fn slot_start(slot: usize) -> usize {
    SLOTS_START + slot * SLOT_SIZE
}

const fn character_start(slot: usize, character: usize) -> usize {
    slot_start(slot) + CHARACTERS_START + character * CHARACTER_SIZE
}

/// The CRC of a decoded slot.
/// Every field's visibility asks for it, so the last result per slot is kept.
fn slot_crc(slot: usize, data: &[u8]) -> u32 {
    static LAST: [Mutex<(Vec<u8>, u32)>; SLOTS] = [const { Mutex::new((Vec::new(), 0)) }; SLOTS];
    let mut last = LAST[slot].lock().unwrap_or_else(|error| error.into_inner());
    if last.0 != data[..CHECKED_END] {
        let checked = data[..CRC].iter().chain(&data[CRC + 4..CHECKED_END]);
        *last = (data[..CHECKED_END].to_vec(), crc32_bzip2(checked.copied()));
    }
    last.1
}

/// Whether the decoded slot holds a game the load menu would list.
fn slot_is_valid(bytes: &[u8], slot: usize) -> bool {
    let region = match bytes.get(3) {
        Some(b'P') => b'E',
        Some(b'E') => b'U',
        _ => return false,
    };
    let Some(data) = bytes.get(slot_start(slot)..slot_start(slot) + SLOT_SIZE) else {
        return false;
    };
    data.starts_with(b"GDS\0FFCCGC")
        && data[0x0c..REGION] == *b"1.00"
        && data[REGION] == region
        && data[TOWN_NAME] != 0
        && gamecube_card::be32(data, CRC) == slot_crc(slot, data)
}

fn character_in_use(bytes: &[u8], slot: usize, character: usize) -> bool {
    slot_is_valid(bytes, slot)
        && gamecube_card::be32(bytes, character_start(slot, character) + IN_USE) != 0
}

fn character_fields(slot: usize, character: usize) -> Vec<FieldDefinition> {
    let base = character_start(slot, character);
    let present = field::FieldBehavior {
        present_when: Some(Condition::new(move |bytes| {
            Ok(character_in_use(bytes, slot, character))
        })),
        ..Default::default()
    };
    let field = |name: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{}.character_{}.{name}", slot + 1, character + 1),
            &format!("Slot {} character {} {label}", slot + 1, character + 1),
            base + offset,
            storage,
        )
        .behavior(present.clone())
    };
    let name = name_text(
        field("name", "Name", NAME, Storage::Ascii),
        NAME_LENGTH,
        NAME_LENGTH,
        NAME_CODEC,
    );
    let mut gil_behavior = present.clone();
    gil_behavior.editable_when = Some(Condition::new(move |bytes| Ok(bytes[base + IS_GUEST] == 0)));
    let gil = field("gil", "Gil", GIL, Storage::I32Be)
        .min(0)
        .max(MAX_GIL)
        .behavior(gil_behavior);
    let mut fields = vec![name.editable(false), gil];
    for (id, label, offset) in STATS {
        fields.push(field(id, label, offset, Storage::I16Be).editable(false));
    }
    for (index, artifact) in ARTIFACTS.into_iter().enumerate() {
        let offset = ARTIFACT_FLAGS + index / 32 * 4 + 3 - index % 32 / 8;
        let bit = (index % 8) as u8;
        // No source shows that the game accepts a removed artifact, so a set flag is read only.
        let mut behavior = present.clone();
        behavior.editable_when = Some(Condition::new(move |bytes| {
            Ok(bytes[base + IS_AWAY] == 0 && bytes[base + offset] & (1 << bit) == 0)
        }));
        let id = format!("artifact_{:02}", index + 1);
        fields.push(
            field(&id, artifact, offset, Storage::Bit)
                .bit(bit)
                .behavior(behavior),
        );
    }
    fields
}

/// Rewrites a slot's CRC only when the slot was valid before the edit.
fn crc_repair(slot: usize) -> Store {
    let destination = Scalar {
        offset: slot_start(slot) + CRC,
        storage: Storage::U32Be,
        mask: None,
    };
    Store {
        when: None,
        value: ReadValue::with_original(move |original, bytes| {
            let data = &bytes[slot_start(slot)..slot_start(slot) + SLOT_SIZE];
            Ok(i64::from(if slot_is_valid(original, slot) {
                slot_crc(slot, data)
            } else {
                gamecube_card::be32(data, CRC)
            }))
        }),
        destination,
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = (0..SLOTS)
        .flat_map(|slot| (0..CHARACTERS).map(move |character| (slot, character)))
        .flat_map(|(slot, character)| character_fields(slot, character))
        .collect();
    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.codec = Some(ByteCodec {
        region: SLOTS_START..slot_start(SLOTS),
        decode,
        encode,
    });
    gamecube_card::register_check(
        &mut game,
        Check::new(
            "ffcc_checksum",
            "no save slot has a valid Final Fantasy Crystal Chronicles header and checksum",
            |bytes| (0..SLOTS).any(|slot| slot_is_valid(bytes, slot)),
        ),
    );
    game.runtime.verifies_checksums = true;
    game.runtime.after_edit = (0..SLOTS).map(crc_repair).collect();
    let printable: String = (' '..='~').collect();
    let codec = ascii_name_codec(
        &printable,
        usize::from(NAME_LENGTH),
        0,
        true,
        "character name",
    );
    build(
        vec![game],
        BTreeMap::from([(NAME_CODEC.into(), codec)]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{blank, put};
    use super::*;

    const ID: &str = "final-fantasy-crystal-chronicles-gamecube";
    const PAL: &[u8] = b"GCCP01\xff";
    const USA: &[u8] = b"GCCE01\xff";
    const SIZE: usize = 180_288;
    const FIRST_SLOT: usize = 0x4040;
    const STRIDE: usize = 0xa000;

    /// CRC-32/BZIP2 as the bit mirror of a reflected CRC over mirrored bytes.
    fn reference_crc(slot: &[u8]) -> u32 {
        let mut crc = 0xffff_ffffu32;
        for byte in slot[..0x1c].iter().chain(&slot[0x20..0x8bd0]) {
            crc ^= u32::from(byte.reverse_bits());
            for _ in 0..8 {
                crc = (crc >> 1) ^ (0xedb8_8320 * (crc & 1));
            }
        }
        (!crc).reverse_bits()
    }

    /// Stores a plain slot the way the game does, one word at a time.
    fn store(plain: &mut [u8]) {
        let key = u32::from(plain[0x11] % 32);
        for offset in (0x18..STRIDE).step_by(4) {
            let word = gamecube_card::be32(plain, offset).rotate_left(key);
            plain[offset..offset + 4].copy_from_slice(&word.to_le_bytes());
        }
    }

    fn load(stored: &[u8]) -> Vec<u8> {
        let mut plain = stored.to_vec();
        let key = u32::from(plain[0x11] % 32);
        for offset in (0x18..STRIDE).step_by(4) {
            let bytes = stored[offset..offset + 4].try_into().expect("four bytes");
            let word = u32::from_le_bytes(bytes).rotate_right(key);
            put(&mut plain, offset, 4, word);
        }
        plain
    }

    /// The whole file with every slot decoded in place.
    fn decoded(file: &[u8]) -> Vec<u8> {
        let mut plain = file.to_vec();
        for slot in plain[FIRST_SLOT..].chunks_exact_mut(STRIDE) {
            let loaded = load(slot);
            slot.copy_from_slice(&loaded);
        }
        plain
    }

    /// Writes a used slot whose eight characters are all in use.
    fn write_slot(file: &mut [u8], slot: usize, region: u8, patch: impl Fn(&mut [u8])) {
        let mut plain = vec![0u8; STRIDE];
        plain[..10].copy_from_slice(b"GDS\0FFCCGC");
        plain[0x0c..0x10].copy_from_slice(b"1.00");
        plain[0x10] = region;
        plain[0x11] = 7 + slot as u8 * 13;
        put(&mut plain, 0x18, 4, 0x1234_5678);
        plain[0x10c0..0x10c4].copy_from_slice(b"Tipa");
        for character in 0..8 {
            let record = 0x14d0 + character * 0x9c0;
            put(&mut plain, record + 0xec, 4, 100 + character as u32);
            plain[record + 0xf0..record + 0xf4].copy_from_slice(b"Gwen");
            put(&mut plain, record + 0x5b4, 4, 1);
        }
        patch(&mut plain);
        let crc = reference_crc(&plain);
        put(&mut plain, 0x1c, 4, crc);
        store(&mut plain);
        file[FIRST_SLOT + slot * STRIDE..][..STRIDE].copy_from_slice(&plain);
    }

    fn save(prefix: &[u8], region: u8, slots: &[usize]) -> Vec<u8> {
        let mut file = blank(prefix, SIZE);
        file[0x40..FIRST_SLOT].fill(0xa5);
        for &slot in slots {
            write_slot(&mut file, slot, region, |_| {});
        }
        file
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(ID.into()),
            rom_sha1: None,
        }
    }

    struct Game(SchemaSaveHandler, SaveGameIdentity);

    impl Game {
        fn new() -> Self {
            let (handler, identity) = test_handler(schemas, 0);
            Self(handler, identity)
        }

        fn run(&self, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
            let edits: Vec<_> = edits
                .iter()
                .map(|(field, value)| SaveEdit {
                    field: (*field).into(),
                    value: value.clone(),
                })
                .collect();
            self.0
                .apply(&input(bytes), &self.1, &edits, false)
                .map(|result| result.bytes.unwrap_or_else(|| bytes.to_vec()))
        }

        fn values(&self, bytes: &[u8]) -> BTreeMap<String, (SaveValue, bool)> {
            self.0
                .parse(&input(bytes), &self.1)
                .unwrap()
                .fields
                .into_iter()
                .map(|field| (field.id, (field.value, field.editable)))
                .collect()
        }

        fn recognizes(&self, bytes: &[u8]) -> bool {
            let input = SaveDetectionInput {
                selected_game: None,
                ..input(bytes)
            };
            matches!(
                self.0.recognize(&input).outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        }
    }

    /// The decoded offsets an edit changed, leaving out the four CRC bytes of `slot`.
    fn changed_data(before: &[u8], after: &[u8], slot: usize) -> Vec<usize> {
        let crc = FIRST_SLOT + slot * STRIDE + 0x1c;
        changed_offsets(&decoded(before), &decoded(after))
            .into_iter()
            .filter(|offset| !(crc..crc + 4).contains(offset))
            .collect()
    }

    fn assert_crc(file: &[u8], slot: usize) {
        let plain = load(&file[FIRST_SLOT + slot * STRIDE..][..STRIDE]);
        assert_eq!(gamecube_card::be32(&plain, 0x1c), reference_crc(&plain));
    }

    // File offsets typed by hand: slots start at 0x4040 and are 0xa000 apart, records start at
    // slot 0x14d0 and are 0x9c0 apart.
    const GIL_FIELDS: [(&str, usize, usize); 6] = [
        ("slot_1.character_1.gil", 0, 0x55fc),
        ("slot_1.character_2.gil", 0, 0x5fbc),
        ("slot_1.character_8.gil", 0, 0x9a3c),
        ("slot_2.character_1.gil", 1, 0xf5fc),
        ("slot_3.character_4.gil", 2, 0x1b33c),
        ("slot_4.character_8.gil", 3, 0x27a3c),
    ];

    // (field id, slot, byte offset, bit)
    const ARTIFACT_BITS: [(&str, usize, usize, u8); 9] = [
        ("slot_1.character_1.artifact_01", 0, 0x55cf, 0),
        ("slot_1.character_1.artifact_09", 0, 0x55ce, 0),
        ("slot_1.character_1.artifact_32", 0, 0x55cc, 7),
        ("slot_1.character_1.artifact_33", 0, 0x55d3, 0),
        ("slot_1.character_1.artifact_64", 0, 0x55d0, 7),
        ("slot_1.character_1.artifact_65", 0, 0x55d7, 0),
        ("slot_1.character_1.artifact_73", 0, 0x55d6, 0),
        ("slot_2.character_1.artifact_01", 1, 0xf5cf, 0),
        ("slot_4.character_8.artifact_73", 3, 0x27a16, 0),
    ];

    #[test]
    fn edits_land_on_the_documented_bytes_and_repair_only_that_slot() {
        let game = Game::new();
        for (prefix, region) in [(PAL, b'E'), (USA, b'U')] {
            let file = save(prefix, region, &[0, 1, 2, 3]);
            for (field, slot, offset) in GIL_FIELDS {
                let output = game
                    .run(&file, &[(field, SaveValue::I32(0x0102_0304))])
                    .unwrap();
                let changed = changed_data(&file, &output, slot);
                assert!(
                    changed.iter().all(|at| (offset..offset + 4).contains(at)),
                    "{field}: {changed:x?}"
                );
                let plain = decoded(&output);
                assert_eq!(gamecube_card::be32(&plain, offset), 0x0102_0304, "{field}");
                assert_crc(&output, slot);
                let slot_bytes = FIRST_SLOT + slot * STRIDE..FIRST_SLOT + (slot + 1) * STRIDE;
                for at in changed_offsets(&file, &output) {
                    assert!(slot_bytes.contains(&at), "{field}: {at:#x}");
                }
            }
        }
        let file = save(PAL, b'E', &[0, 1, 2, 3]);
        for (field, slot, offset, bit) in ARTIFACT_BITS {
            let output = game.run(&file, &[(field, SaveValue::Bool(true))]).unwrap();
            assert_eq!(changed_data(&file, &output, slot), [offset], "{field}");
            assert_eq!(decoded(&output)[offset], 1 << bit, "{field}");
            assert_crc(&output, slot);
        }
    }

    #[test]
    fn gil_accepts_its_limits_and_refuses_values_beyond_them() {
        let game = Game::new();
        let file = save(USA, b'U', &[0]);
        for character in 1..=8 {
            let field = format!("slot_1.character_{character}.gil");
            for value in [0, 99_999_999] {
                let output = game.run(&file, &[(&field, SaveValue::I32(value))]).unwrap();
                assert_eq!(game.values(&output)[&field].0, SaveValue::I32(value));
            }
            for value in [-1, 100_000_000] {
                assert!(
                    game.run(&file, &[(&field, SaveValue::I32(value))]).is_err(),
                    "{field} {value}"
                );
            }
        }
    }

    #[test]
    fn every_artifact_can_be_added_once_and_never_removed() {
        let game = Game::new();
        let file = save(PAL, b'E', &[0]);
        let ids: Vec<String> = (1..=73)
            .map(|number| format!("slot_1.character_1.artifact_{number:02}"))
            .collect();
        let edits: Vec<_> = ids
            .iter()
            .map(|id| (id.as_str(), SaveValue::Bool(true)))
            .collect();
        let output = game.run(&file, &edits).unwrap();
        let plain = decoded(&output);
        assert_eq!(gamecube_card::be32(&plain, 0x55cc), 0xffff_ffff);
        assert_eq!(gamecube_card::be32(&plain, 0x55d0), 0xffff_ffff);
        assert_eq!(gamecube_card::be32(&plain, 0x55d4), 0x0000_01ff);
        assert_eq!(changed_data(&file, &output, 0).len(), 10);
        let values = game.values(&output);
        for id in &ids {
            assert_eq!(values[id], (SaveValue::Bool(true), false), "{id}");
            for value in [false, true] {
                assert!(game.run(&output, &[(id, SaveValue::Bool(value))]).is_err());
            }
        }
        assert!(!values.contains_key("slot_1.character_1.artifact_74"));
    }

    #[test]
    fn a_no_op_edit_keeps_every_byte() {
        let game = Game::new();
        let file = save(PAL, b'E', &[0, 2]);
        let output = game
            .run(
                &file,
                &[
                    ("slot_1.character_1.gil", SaveValue::I32(100)),
                    ("slot_3.character_1.artifact_05", SaveValue::Bool(false)),
                ],
            )
            .unwrap();
        assert_eq!(output, file);
    }

    #[test]
    fn stored_values_over_their_limits_show_and_survive() {
        let game = Game::new();
        let mut file = save(PAL, b'E', &[]);
        write_slot(&mut file, 0, b'E', |plain| {
            put(plain, 0x14da, 2, 41);
            put(plain, 0x14dc, 2, 42);
            put(plain, 0x14de, 2, 999);
            put(plain, 0x15bc, 4, 123_456_789);
        });
        let values = game.values(&file);
        for (field, value) in [("strength", 41), ("magic", 42), ("defense", 999)] {
            let id = format!("slot_1.character_1.{field}");
            assert_eq!(values[&id], (SaveValue::I32(value), false), "{id}");
            assert!(game.run(&file, &[(&id, SaveValue::I32(1))]).is_err());
        }
        assert_eq!(
            values["slot_1.character_1.gil"].0,
            SaveValue::I32(123_456_789)
        );
        assert_eq!(
            values["slot_1.character_1.name"],
            (SaveValue::Text("Gwen".into()), false)
        );
        let output = game
            .run(&file, &[("slot_1.character_2.gil", SaveValue::I32(5))])
            .unwrap();
        let plain = decoded(&output);
        assert_eq!(plain[0x551e..0x5520], 999u16.to_be_bytes());
        assert_eq!(gamecube_card::be32(&plain, 0x55fc), 123_456_789);
    }

    #[test]
    fn visiting_characters_keep_the_values_the_return_would_lose_read_only() {
        let game = Game::new();
        let mut file = save(PAL, b'E', &[]);
        write_slot(&mut file, 0, b'E', |plain| {
            plain[0x14d0 + 0x8c0] = 1;
            plain[0x14d0 + 0x9c0 + 0x8c1] = 1;
        });
        let values = game.values(&file);
        // (field id, editable, new value)
        let cases = [
            (
                "slot_1.character_1.artifact_01",
                false,
                SaveValue::Bool(true),
            ),
            (
                "slot_1.character_1.artifact_73",
                false,
                SaveValue::Bool(true),
            ),
            ("slot_1.character_1.gil", true, SaveValue::I32(1)),
            ("slot_1.character_2.gil", false, SaveValue::I32(1)),
            (
                "slot_1.character_2.artifact_01",
                true,
                SaveValue::Bool(true),
            ),
            ("slot_1.character_3.gil", true, SaveValue::I32(1)),
            (
                "slot_1.character_3.artifact_01",
                true,
                SaveValue::Bool(true),
            ),
        ];
        for (field, editable, value) in cases {
            assert_eq!(values[field].1, editable, "{field}");
            let result = game.run(&file, &[(field, value)]);
            assert_eq!(result.is_ok(), editable, "{field}");
        }
    }

    #[test]
    fn unused_damaged_and_empty_records_stay_untouched_and_block_nothing() {
        let game = Game::new();
        let mut file = save(PAL, b'E', &[0, 1]);
        write_slot(&mut file, 2, b'E', |plain| {
            put(plain, 0x14d0 + 0x9c0 + 0x5b4, 4, 0)
        });
        file[FIRST_SLOT + STRIDE + 0x2000] ^= 1;
        let values = game.values(&file);
        assert!(values.contains_key("slot_1.character_1.gil"));
        assert!(values.contains_key("slot_3.character_1.gil"));
        for absent in [
            "slot_2.character_1.gil",
            "slot_2.character_1.artifact_01",
            "slot_3.character_2.gil",
            "slot_4.character_1.gil",
        ] {
            assert!(!values.contains_key(absent), "{absent}");
            let value = SaveValue::I32(1);
            assert!(game.run(&file, &[(absent, value)]).is_err(), "{absent}");
        }
        let output = game
            .run(&file, &[("slot_1.character_1.gil", SaveValue::I32(1))])
            .unwrap();
        for at in changed_offsets(&file, &output) {
            assert!((FIRST_SLOT..FIRST_SLOT + STRIDE).contains(&at), "{at:#x}");
        }
    }

    #[test]
    fn only_listed_europe_and_usa_saves_are_recognized() {
        let game = Game::new();
        for (prefix, region) in [(PAL, b'E'), (USA, b'U')] {
            assert!(game.recognizes(&save(prefix, region, &[3])));
        }
        let with = |patch: &dyn Fn(&mut [u8])| {
            let mut file = save(PAL, b'E', &[]);
            write_slot(&mut file, 0, b'E', patch);
            file
        };
        let mut bad_crc = save(PAL, b'E', &[0]);
        bad_crc[FIRST_SLOT + 0x8bcf] ^= 1;
        let mut short = save(PAL, b'E', &[0]);
        short.pop();
        let mut long = save(PAL, b'E', &[0]);
        long.push(0);
        let refused = [
            ("japan", save(b"GCCJ01\xff", b'J', &[0])),
            ("japan code with PAL slot", save(b"GCCJ01\xff", b'E', &[0])),
            ("USA region in PAL file", save(PAL, b'U', &[0])),
            ("PAL region in USA file", save(USA, b'E', &[0])),
            ("no used slot", save(PAL, b'E', &[])),
            ("GDS tag", with(&|plain| plain[0] = 0)),
            ("version", with(&|plain| plain[0x0c] = b'0')),
            ("empty town", with(&|plain| plain[0x10c0] = 0)),
            ("bad CRC", bad_crc),
            ("short", short),
            ("long", long),
        ];
        for (name, file) in refused {
            assert!(!game.recognizes(&file), "{name}");
            let edit = [("slot_1.character_1.gil", SaveValue::I32(1))];
            assert!(game.run(&file, &edit).is_err(), "{name}");
        }
    }

    #[test]
    fn the_crc_covers_the_save_structure_and_not_the_padding() {
        let game = Game::new();
        let mut file = save(PAL, b'E', &[0]);
        file[FIRST_SLOT + 0x8bd0] ^= 1;
        assert!(game.recognizes(&file));
        file[FIRST_SLOT + 0x8bcf] ^= 1;
        assert!(!game.recognizes(&file));
    }

    #[test]
    fn the_codec_rotates_each_little_endian_word_by_the_key() {
        let mut slot = vec![0u8; STRIDE];
        slot[0x11] = 33;
        slot[0x18..0x1c].copy_from_slice(&[0x80, 0, 0, 1]);
        encode(&mut slot);
        assert_eq!(slot[0x18..0x1c], [3, 0, 0, 0]);
        decode(&mut slot);
        assert_eq!(slot[0x18..0x1c], [0x80, 0, 0, 1]);
    }

    // Both saves are from https://gc-saves.com/container/56. SHA-256:
    // pal.gci c235ea32e57585badf317df129741f486363def85505e55e12a3c849af27d05b
    // usa.gci 785a57680e2c3d4be3ef7f828c3276e80ab1264a52292230dfd61a05a08eb66d
    #[test]
    #[ignore = "quality-reason: reads real saves from the directory FFCC_SAVES_DIR names"]
    fn real_saves_decode_validate_and_edit() {
        let root = std::env::var("FFCC_SAVES_DIR").expect("FFCC_SAVES_DIR");
        let game = Game::new();
        // The PAL file's second slot uses only its second character record.
        for (region, second) in [("pal", "slot_2.character_2"), ("usa", "slot_2.character_1")] {
            let path = format!("{root}/{region}.gci");
            let file = std::fs::read(path).unwrap();
            assert!(game.recognizes(&file), "{region}");
            for (slot, character) in ["slot_1.character_1", second].into_iter().enumerate() {
                assert_crc(&file, slot);
                let field = format!("{character}.gil");
                let output = game
                    .run(&file, &[(&field, SaveValue::I32(12_345))])
                    .unwrap();
                assert_crc(&output, slot);
                assert!(changed_data(&file, &output, slot).len() <= 4, "{region}");
                let old = game.values(&file)[&field].0.clone();
                assert_eq!(game.run(&output, &[(&field, old)]).unwrap(), file);
            }
        }
    }
}
