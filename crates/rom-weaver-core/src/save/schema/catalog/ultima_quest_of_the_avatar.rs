use super::super::rules::{Condition, ReadValue, Scalar, Store};
use super::*;

// Offsets, value names, limits, alphabet and the check bytes come from facts in hack4u
// (GPL-2.0; its document is GFDL 1.2; no code or text copied):
// https://github.com/jdratlif/hack4u/blob/bdc243643d6568e456c27b5dbc822fe4b46d4cba/docs/sram-hacking.txt
// The project's sample save confirms slot 1 only. It also shows max HP as level times 100.

const SLOT_COUNT: usize = 3;
const SLOTS: usize = 0x1a00;
const SLOT_LENGTH: usize = 0x200;
// Each slot's sum is stored in its first byte and three times here, three bytes apart.
const CHECKS: usize = 0x1900;
const CHECK_XORS: [u8; 3] = [0x00, 0xaa, 0x55];
const SUM_XORS: [u8; 8] = [0x55, 0xaa, 0x33, 0xcc, 0xa5, 0x5a, 0xbb, 0x99];

// Offsets inside a slot.
const NAME: usize = 0x02;
const NAME_LENGTH: usize = 5;
// The sixth byte belongs to the six-letter name of the built-in mage.
const NAME_END: usize = NAME + NAME_LENGTH;
const VIRTUES: usize = 0x0c;
const AVATARHOOD: usize = 0x14;
const PARTIAL_AVATAR: u8 = 100;
const STONES: usize = 0x19;
const RUNES: usize = 0x1a;
const SPELLS: usize = 0x1b;
const HERBS: usize = 0x1f;
const GOLD: usize = 0x27;
const LEVELS: usize = 0x69;
const HP: usize = 0x71;
const MAX_HP: usize = 0x81;
const MP: usize = 0x91;
const MAX_MP: usize = 0x99;
const STRENGTH: usize = 0xa1;
const INTELLIGENCE: usize = 0xa9;
const DEXTERITY: usize = 0xb1;
const EXPERIENCE: usize = 0xb9;
const HP_PER_LEVEL: u16 = 100;

// Bit 0 of every virtue list is Honesty.
const VIRTUE_NAMES: [(&str, &str, &str); 8] = [
    ("honesty", "Honesty", "Blue"),
    ("compassion", "Compassion", "Yellow"),
    ("valor", "Valor", "Red"),
    ("justice", "Justice", "Green"),
    ("sacrifice", "Sacrifice", "Orange"),
    ("honor", "Honor", "Purple"),
    ("spirituality", "Spirituality", "White"),
    ("humility", "Humility", "Black"),
];

// Byte after `SPELLS`, bit, ID, name
const SPELL_BITS: [(usize, u8, &str, &str); 25] = [
    (0, 0, "light", "Light"),
    (0, 1, "missile", "Missile"),
    (0, 2, "awaken", "Awaken"),
    (0, 3, "cure", "Cure"),
    (0, 4, "wind", "Wind"),
    (0, 5, "heal", "Heal"),
    (0, 6, "fire", "Fire"),
    (0, 7, "exit", "Exit"),
    (1, 0, "dispel", "Dispel"),
    (1, 1, "view", "View"),
    (1, 2, "protect", "Protect"),
    (1, 3, "ice", "Ice"),
    (1, 4, "blink", "Blink"),
    (1, 5, "energy", "Energy"),
    (1, 6, "quick", "Quick"),
    (2, 0, "sleep", "Sleep"),
    (2, 1, "reflect", "Reflect"),
    (2, 2, "negate", "Negate"),
    (2, 4, "destroy", "Destroy"),
    (2, 5, "jinx", "Jinx"),
    (2, 6, "squish", "Squish"),
    (2, 7, "gate", "Gate"),
    (3, 0, "tremor", "Tremor"),
    (3, 1, "life", "Life"),
    (3, 3, "defeat", "Defeat"),
];

// Slot offsets 0x1F to 0x26.
const HERB_NAMES: [(&str, &str); 8] = [
    ("ash", "Sulfur ash"),
    ("ginseng", "Ginseng"),
    ("garlic", "Garlic"),
    ("silkweb", "Spider silk"),
    ("moss", "Blood moss"),
    ("pearl", "Black pearl"),
    ("fungus", "Fungus"),
    ("manroot", "Manroot"),
];

// Field, label, slot offset
const SUPPLIES: [(&str, &str, usize); 3] = [
    ("supplies.torches", "Torches", 0x29),
    ("supplies.gems", "Gems", 0x2a),
    ("supplies.oil", "Oil", 0x2c),
];

// Field, label, slot offset
const TOOLS: [(&str, &str, usize); 13] = [
    ("items.key", "Key", 0x2b),
    ("items.sextant", "Sextant", 0x2d),
    ("items.scale", "Scale", 0x2e),
    ("items.flute", "Flute", 0x2f),
    ("items.candle", "Candle", 0x30),
    ("items.book", "Book", 0x31),
    ("items.bell", "Bell", 0x32),
    ("items.wheel", "Wheel", 0x33),
    ("items.horn", "Horn", 0x34),
    ("items.skull", "Skull", 0x35),
    ("items.key_of_truth", "Key of Truth", 0x36),
    ("items.key_of_courage", "Key of Courage", 0x37),
    ("items.key_of_love", "Key of Love", 0x38),
];

// The order every per-character table uses.
const CLASSES: [(&str, &str); 8] = [
    ("mage", "Mage"),
    ("bard", "Bard"),
    ("fighter", "Fighter"),
    ("druid", "Druid"),
    ("tinker", "Tinker"),
    ("paladin", "Paladin"),
    ("ranger", "Ranger"),
    ("shepherd", "Shepherd"),
];

#[derive(Clone, Copy)]
struct Slot(usize);

impl Slot {
    fn start(self) -> usize {
        SLOTS + self.0 * SLOT_LENGTH
    }

    fn sum(self, bytes: &[u8]) -> u8 {
        bytes[self.start() + 1..self.start() + SLOT_LENGTH]
            .iter()
            .zip(SUM_XORS.iter().cycle())
            .fold(0, |sum, (byte, xor)| sum.wrapping_add(byte ^ xor))
    }

    // The sum's copies as `(offset, XOR)`.
    fn checks(self) -> impl Iterator<Item = (usize, u8)> {
        let copies = CHECK_XORS
            .iter()
            .enumerate()
            .map(move |(copy, &xor)| (CHECKS + copy * SLOT_COUNT + self.0, xor));
        std::iter::once((self.start(), 0)).chain(copies)
    }

    fn is_intact(self, bytes: &[u8]) -> bool {
        let sum = self.sum(bytes);
        self.checks()
            .all(|(offset, xor)| bytes[offset] == sum ^ xor)
    }
}

fn name_codec() -> TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH, 0, false, "name"),
        &glyph_runs(&[
            (0x90, "!"),
            (0x91, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (0xbc, " "),
            (0xd0, "-"),
            (0xd1, "abcdefghijklmnopqrstuvwxyz"),
        ]),
    );
    codec.terminators = vec![0];
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

fn number_field(
    builder: OccupiedSlot,
    (id, label): (&str, &str),
    (offset, storage): (usize, Storage),
    (min, max): (i64, i64),
) -> FieldDefinition {
    builder
        .field(id, label, (offset, storage))
        .min(min)
        .max(max)
}

fn character_fields(builder: OccupiedSlot) -> impl Iterator<Item = FieldDefinition> {
    CLASSES
        .iter()
        .enumerate()
        .flat_map(move |(index, &(class, name))| {
            let word = index * 2;
            [
                ("level", "level", LEVELS + index, Storage::U8, (1, 8)),
                ("hp", "HP", HP + word, Storage::U16Le, (1, 800)),
                ("mp", "MP", MP + index, Storage::U8, (0, 99)),
                (
                    "strength",
                    "strength",
                    STRENGTH + index,
                    Storage::U8,
                    (0, 99),
                ),
                (
                    "intelligence",
                    "intelligence",
                    INTELLIGENCE + index,
                    Storage::U8,
                    (0, 99),
                ),
                (
                    "dexterity",
                    "dexterity",
                    DEXTERITY + index,
                    Storage::U8,
                    (0, 99),
                ),
                (
                    "experience",
                    "experience",
                    EXPERIENCE + word,
                    Storage::U16Le,
                    (0, 9999),
                ),
            ]
            .map(|(id, label, offset, storage, limits)| {
                number_field(
                    builder,
                    (&format!("{class}.{id}"), &format!("{name} {label}")),
                    (offset, storage),
                    limits,
                )
            })
        })
}

fn slot_fields(slot: Slot) -> Vec<FieldDefinition> {
    let builder = OccupiedSlot {
        base: slot.start(),
        number: slot.0 + 1,
        size: SLOT_LENGTH,
    };
    let mut fields = vec![name_text(
        builder.field("hero.name", "Hero name", (NAME, Storage::Ascii)),
        NAME_LENGTH as u8,
        NAME_LENGTH as u8,
        "name",
    )];
    for (bit, (id, name, color)) in (0..).zip(VIRTUE_NAMES) {
        fields.push(number_field(
            builder,
            (&format!("virtues.{id}"), name),
            (VIRTUES + usize::from(bit), Storage::U8),
            (0, PARTIAL_AVATAR.into()),
        ));
        fields.push(builder.bit_field(
            &format!("runes.{id}"),
            &format!("Rune of {name}"),
            (RUNES, bit),
        ));
        fields.push(builder.bit_field(
            &format!("stones.{id}"),
            &format!("{color} stone of {name}"),
            (STONES, bit),
        ));
    }
    fields.extend(SPELL_BITS.iter().map(|&(byte, bit, id, name)| {
        builder.bit_field(
            &format!("spells.{id}"),
            &format!("{name} spell"),
            (SPELLS + byte, bit),
        )
    }));
    fields.extend(HERB_NAMES.iter().zip(HERBS..).map(|(&(id, name), offset)| {
        number_field(
            builder,
            (&format!("herbs.{id}"), name),
            (offset, Storage::U8),
            (0, 99),
        )
    }));
    fields.push(number_field(
        builder,
        ("supplies.gold", "Gold"),
        (GOLD, Storage::U16Le),
        (0, 9999),
    ));
    fields.extend(SUPPLIES.iter().map(|&(id, label, offset)| {
        number_field(builder, (id, label), (offset, Storage::U8), (0, 99))
    }));
    fields.extend(
        TOOLS
            .iter()
            .map(|&(id, label, offset)| builder.field(id, label, (offset, Storage::Bool))),
    );
    fields.extend(character_fields(builder));
    for field in &mut fields {
        field.behavior.present_when = Some(Condition::new(move |bytes| Ok(slot.is_intact(bytes))));
    }
    fields
}

fn refuse_blank_name(slot: Slot) -> Store {
    let name = slot.start() + NAME;
    byte_store_from_original(name, None, move |original, bytes| {
        let range = name..name + NAME_LENGTH;
        if bytes[range.clone()] != original[range.clone()] && bytes[name] == 0 {
            return Err(validation(
                "ultima_quest_of_the_avatar_name",
                "the name cannot be blank",
            ));
        }
        Ok(bytes[name].into())
    })
}

// Keeps a shorter name from running into a sixth letter.
fn end_name(slot: Slot) -> Store {
    let name = slot.start() + NAME;
    let end = slot.start() + NAME_END;
    byte_store_from_original(end, None, move |original, bytes| {
        let range = name..name + NAME_LENGTH;
        let changed = bytes[range.clone()] != original[range];
        Ok(if changed { 0 } else { bytes[end].into() })
    })
}

// A virtue at 100 is partial avatarhood, which the game also records as a bit.
fn follow_virtue(slot: Slot, bit: u8) -> Store {
    let virtue = slot.start() + VIRTUES + usize::from(bit);
    let flags = slot.start() + AVATARHOOD;
    byte_store_from_original(flags, None, move |original, bytes| {
        let mut value = bytes[flags];
        if bytes[virtue] != original[virtue] {
            value &= !(1 << bit);
            if bytes[virtue] == PARTIAL_AVATAR {
                value |= 1 << bit;
            }
        }
        Ok(value.into())
    })
}

fn word(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
}

fn word_store(
    offset: usize,
    value: impl Fn(&[u8], &[u8]) -> Result<i64> + Send + Sync + 'static,
) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset,
            storage: Storage::U16Le,
            mask: None,
        },
        value: ReadValue::with_original(value),
    }
}

// A new level sets max HP and lowers HP that was left above it.
fn follow_level(slot: Slot, index: usize) -> [Store; 2] {
    let level = slot.start() + LEVELS + index;
    let maximum = slot.start() + MAX_HP + index * 2;
    let current = slot.start() + HP + index * 2;
    let set_maximum = word_store(maximum, move |original, bytes| {
        Ok(if bytes[level] == original[level] {
            word(bytes, maximum)
        } else {
            u16::from(bytes[level]) * HP_PER_LEVEL
        }
        .into())
    });
    let limit_current = word_store(current, move |original, bytes| {
        let value = word(bytes, current);
        let limit = word(bytes, maximum);
        let edited = value != word(original, current);
        if edited && value > limit {
            return Err(validation(
                "ultima_quest_of_the_avatar_hp",
                "HP cannot exceed 100 per level",
            ));
        }
        let lowered = bytes[level] != original[level];
        Ok(if lowered { value.min(limit) } else { value }.into())
    });
    [set_maximum, limit_current]
}

fn refuse_mp_above_maximum(slot: Slot, index: usize) -> Store {
    let current = slot.start() + MP + index;
    let maximum = slot.start() + MAX_MP + index;
    byte_store_from_original(current, None, move |original, bytes| {
        if bytes[current] != original[current] && bytes[current] > bytes[maximum] {
            return Err(validation(
                "ultima_quest_of_the_avatar_mp",
                "MP cannot exceed the character's maximum MP",
            ));
        }
        Ok(bytes[current].into())
    })
}

// Writes the sum and its copies for a slot with a changed byte.
fn repair_checks(slot: Slot) -> impl Iterator<Item = Store> {
    slot.checks().map(move |(offset, xor)| {
        byte_store_from_original(offset, None, move |original, bytes| {
            let range = slot.start() + 1..slot.start() + SLOT_LENGTH;
            let changed = bytes[range.clone()] != original[range];
            Ok(if changed {
                slot.sum(bytes) ^ xor
            } else {
                bytes[offset]
            }
            .into())
        })
    })
}

fn slot_stores(slot: Slot) -> Vec<Store> {
    let mut stores = vec![refuse_blank_name(slot), end_name(slot)];
    stores.extend((0..8).map(|bit| follow_virtue(slot, bit)));
    for index in 0..CLASSES.len() {
        stores.extend(follow_level(slot, index));
        stores.push(refuse_mp_above_maximum(slot, index));
    }
    stores.extend(repair_checks(slot));
    stores
}

fn definition() -> GameDefinition {
    let slots = (0..SLOT_COUNT).map(Slot);
    let signature = rules::Check::new(
        "ultima_quest_of_the_avatar_save",
        "this file is not a save of Ultima: Quest of the Avatar: no save slot has matching check bytes",
        |bytes| (0..SLOT_COUNT).any(|index| Slot(index).is_intact(bytes)),
    );
    let mut runtime = recognized_runtime(signature);
    runtime.verifies_checksums = true;
    runtime.after_edit = slots.clone().flat_map(slot_stores).collect();
    GameDefinition {
        fields: slots.flat_map(slot_fields).collect(),
        description: "Edits the three save slots of the USA NES version of Ultima: Quest of the Avatar and repairs each edited slot's check bytes. Other releases are not supported. A virtue of 100 is partial avatarhood. Max HP follows the level. Names use letters, spaces, hyphens and exclamation marks.".into(),
        runtime,
        ..GameDefinition::new(
            "ultima-quest-of-the-avatar".into(),
            "Ultima: Quest of the Avatar".into(),
            "nes".into(),
            8192,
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

    // ID, slot 1 offset, width, lowest and highest accepted values.
    type Row = (String, usize, usize, SaveValue, SaveValue);

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    fn flag_rows() -> Vec<(String, usize)> {
        let mut rows = Vec::new();
        let virtues = [
            "honesty",
            "compassion",
            "valor",
            "justice",
            "sacrifice",
            "honor",
            "spirituality",
            "humility",
        ];
        for virtue in virtues {
            rows.push((format!("stones.{virtue}"), 0x1a19));
            rows.push((format!("runes.{virtue}"), 0x1a1a));
        }
        for (spells, offset) in [
            ("light missile awaken cure wind heal fire exit", 0x1a1b),
            ("dispel view protect ice blink energy quick", 0x1a1c),
            ("sleep reflect negate destroy jinx squish gate", 0x1a1d),
            ("tremor life defeat", 0x1a1e),
        ] {
            rows.extend(
                spells
                    .split(' ')
                    .map(|spell| (format!("spells.{spell}"), offset)),
            );
        }
        let tools = [
            ("key", 0x1a2b),
            ("sextant", 0x1a2d),
            ("scale", 0x1a2e),
            ("flute", 0x1a2f),
            ("candle", 0x1a30),
            ("book", 0x1a31),
            ("bell", 0x1a32),
            ("wheel", 0x1a33),
            ("horn", 0x1a34),
            ("skull", 0x1a35),
            ("key_of_truth", 0x1a36),
            ("key_of_courage", 0x1a37),
            ("key_of_love", 0x1a38),
        ];
        rows.extend(tools.map(|(tool, offset)| (format!("items.{tool}"), offset)));
        rows
    }

    fn table() -> Vec<Row> {
        let mut rows: Vec<Row> = vec![("hero.name".into(), 0x1a02, 5, text("B"), text("Zz! -"))];
        let mut add = |id: &str, offset: usize, width: usize, low: u32, high: u32| {
            rows.push((id.into(), offset, width, number(low), number(high)));
        };
        add("virtues.honesty", 0x1a0c, 1, 0, 100);
        add("virtues.humility", 0x1a13, 1, 0, 100);
        add("herbs.ash", 0x1a1f, 1, 0, 99);
        add("herbs.manroot", 0x1a26, 1, 0, 99);
        add("supplies.gold", 0x1a27, 2, 0, 9999);
        add("supplies.torches", 0x1a29, 1, 0, 99);
        add("supplies.gems", 0x1a2a, 1, 0, 99);
        add("supplies.oil", 0x1a2c, 1, 0, 99);
        for (class, index) in [("mage", 0), ("shepherd", 7)] {
            for (stat, offset, width, low, high) in [
                ("level", 0x1a69 + index, 1, 2, 8),
                ("hp", 0x1a71 + index * 2, 2, 1, 100),
                ("mp", 0x1a91 + index, 1, 0, 50),
                ("strength", 0x1aa1 + index, 1, 0, 99),
                ("intelligence", 0x1aa9 + index, 1, 0, 99),
                ("dexterity", 0x1ab1 + index, 1, 0, 99),
                ("experience", 0x1ab9 + index * 2, 2, 0, 9999),
            ] {
                add(&format!("{class}.{stat}"), offset, width, low, high);
            }
        }
        rows.extend(
            flag_rows()
                .into_iter()
                .map(|(id, offset)| (id, offset, 1, SaveValue::Bool(false), SaveValue::Bool(true))),
        );
        rows
    }

    // Stores the sum and its copies the way hack4u's document describes them.
    fn seal(bytes: &mut [u8], slot: usize) {
        let xors = [0x55, 0xaa, 0x33, 0xcc, 0xa5, 0x5a, 0xbb, 0x99];
        let start = 0x1a00 + slot * 0x200;
        let mut sum = 0u8;
        for index in 1..0x200 {
            sum = sum.wrapping_add(bytes[start + index] ^ xors[(index - 1) % 8]);
        }
        bytes[start] = sum;
        bytes[0x1900 + slot] = sum;
        bytes[0x1903 + slot] = sum ^ 0xaa;
        bytes[0x1906 + slot] = sum ^ 0x55;
    }

    // Three slots with a hero "A" and level 1 characters at 100 HP with 50 maximum MP.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0; 8192];
        for slot in 0..3 {
            let start = 0x1a00 + slot * 0x200;
            bytes[start + 2] = 0x91;
            for index in 0..8 {
                bytes[start + 0x69 + index] = 1;
                bytes[start + 0x71 + index * 2] = 100;
                bytes[start + 0x81 + index * 2] = 100;
                bytes[start + 0x99 + index] = 50;
            }
            // Unknown summed bytes must survive.
            bytes[start + 0x1ff] = 0xa7;
            seal(&mut bytes, slot);
        }
        bytes
    }

    // `save` with one byte of slot 1 changed and its check bytes repaired.
    fn save_with(offset: usize, value: u8) -> Vec<u8> {
        let mut bytes = save();
        bytes[offset] = value;
        seal(&mut bytes, 0);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn values(bytes: &[u8]) -> BTreeMap<String, SaveValue> {
        test_values(schemas, 0, bytes)
    }

    fn recognizes(bytes: &[u8]) -> bool {
        let (handler, _) = test_handler(schemas, 0);
        matches!(
            handler.recognize(&test_input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn recognizes_only_saves_with_an_intact_slot() {
        assert!(recognizes(&save()));
        for size in [8191, 8193, 32768] {
            let mut bytes = save();
            bytes.resize(size, 0);
            assert!(!recognizes(&bytes), "{size}");
        }
        assert!(!recognizes(&vec![0; 8192]));
        assert!(!recognizes(&vec![0xff; 8192]));
        let mut bytes = save();
        for offset in [0x1a00, 0x1901 + 3, 0x1902 + 6] {
            bytes[offset] ^= 1;
        }
        assert!(!recognizes(&bytes));
        let result = run(&bytes, &[("slot_1.supplies.gold", number(1))]);
        assert_eq!(test_error_code(result), "ultima_quest_of_the_avatar_save");
    }

    #[test]
    fn a_slot_with_a_wrong_check_byte_is_hidden_and_blocks_nothing() {
        for offset in [0x1c00, 0x1901, 0x1904, 0x1907, 0x1dff] {
            let mut bytes = save();
            bytes[offset] ^= 1;
            assert!(values(&bytes).keys().all(|id| !id.starts_with("slot_2.")));
            let result = run(&bytes, &[("slot_2.supplies.gold", number(1))]);
            assert_eq!(test_error_code(result), "save_field_unknown", "{offset:#x}");
            let output = run(&bytes, &[("slot_1.supplies.gold", number(1))]).unwrap();
            assert_eq!(
                changed_offsets(&bytes, &output),
                [0x1900, 0x1903, 0x1906, 0x1a00, 0x1a27]
            );
        }
    }

    #[test]
    fn every_field_writes_only_its_own_bytes_in_every_slot() {
        let bytes = save();
        for slot in 0..3 {
            for row in table() {
                assert_field_writes(&bytes, slot, row);
            }
        }
    }

    // Both values write only the field, the bytes linked to it, and the slot's check bytes.
    fn assert_field_writes(bytes: &[u8], slot: usize, (id, offset, width, low, high): Row) {
        let id = format!("slot_{}.{id}", slot + 1);
        let start = offset + slot * 0x200;
        let field = start..start + width;
        let outputs = [low, high].map(|value| run(bytes, &[(&id, value)]).unwrap());
        for output in &outputs {
            let mut expected = bytes.to_vec();
            expected[field.clone()].copy_from_slice(&output[field.clone()]);
            for linked in linked_offsets(&id, start) {
                expected[linked] = output[linked];
            }
            seal(&mut expected, slot);
            assert!(changed_offsets(&expected, output).is_empty(), "{id}");
        }
        assert_ne!(outputs[0][field.clone()], outputs[1][field], "{id}");
    }

    fn linked_offsets(id: &str, offset: usize) -> Vec<usize> {
        let slot = (offset - 0x1a00) / 0x200 * 0x200;
        if id.ends_with(".hero.name") {
            return vec![slot + 0x1a07];
        }
        if id.contains(".virtues.") {
            return vec![slot + 0x1a14];
        }
        if id.ends_with(".level") {
            let index = offset - slot - 0x1a69;
            let maximum = slot + 0x1a81 + index * 2;
            return vec![maximum, maximum + 1];
        }
        Vec::new()
    }

    #[test]
    fn values_the_table_leaves_out_are_listed_in_every_slot() {
        // 1 name, 24 virtue fields, 25 spells, 12 supplies and herbs, 13 tools, 56 stats.
        assert_eq!(values(&save()).len(), 131 * 3);
    }

    #[test]
    fn stores_literal_values() {
        let cases: [(&str, u32, usize, &[u8]); 4] = [
            ("supplies.gold", 9999, 0x1a27, &[0x0f, 0x27]),
            ("shepherd.experience", 9999, 0x1ac7, &[0x0f, 0x27]),
            ("bard.level", 8, 0x1a6a, &[8]),
            ("virtues.compassion", 100, 0x1a0d, &[100]),
        ];
        for (id, value, offset, stored) in cases {
            let output = run(&save(), &[(&format!("slot_1.{id}"), number(value))]).unwrap();
            assert_eq!(&output[offset..offset + stored.len()], stored, "{id}");
        }
        for (id, offset, stored) in [
            ("stones.honesty", 0x1a19, 0x01),
            ("runes.humility", 0x1a1a, 0x80),
            ("spells.exit", 0x1a1b, 0x80),
            ("spells.gate", 0x1a1d, 0x80),
            ("spells.defeat", 0x1a1e, 0x08),
        ] {
            let edit = (&*format!("slot_1.{id}"), SaveValue::Bool(true));
            assert_eq!(run(&save(), &[edit]).unwrap()[offset], stored, "{id}");
        }
    }

    #[test]
    fn writing_current_values_changes_no_bytes() {
        // An avatarhood bit that disagrees with its virtue must stay.
        let bytes = save_with(0x1a14, 0x01);
        let fields = values(&bytes);
        let edits: Vec<_> = fields
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn virtues_set_and_clear_their_avatarhood_bit() {
        let id = "slot_1.virtues.compassion";
        let output = run(&save_with(0x1a14, 0x01), &[(id, number(100))]).unwrap();
        assert_eq!(output[0x1a14], 0x03);
        let output = run(&save_with(0x1a14, 0x03), &[(id, number(99))]).unwrap();
        assert_eq!(output[0x1a14], 0x01);
    }

    #[test]
    fn a_level_sets_max_hp_and_limits_current_hp() {
        let level = |value| ("slot_1.mage.level", number(value));
        let hp = |value| ("slot_1.mage.hp", number(value));
        let raised = run(&save(), &[level(8)]).unwrap();
        assert_eq!(raised[0x1a81..0x1a83], [0x20, 0x03]);
        assert_eq!(raised[0x1a71..0x1a73], [100, 0]);
        let lowered = run(&raised, &[hp(800)]).unwrap();
        let lowered = run(&lowered, &[level(2)]).unwrap();
        assert_eq!(lowered[0x1a71..0x1a73], [200, 0]);
        for edits in [[level(3), hp(300)], [hp(300), level(3)]] {
            assert_eq!(run(&save(), &edits).unwrap()[0x1a71..0x1a73], [0x2c, 0x01]);
        }
        for edits in [vec![hp(101)], vec![level(2), hp(201)]] {
            let result = run(&save(), &edits);
            assert_eq!(test_error_code(result), "ultima_quest_of_the_avatar_hp");
        }
    }

    #[test]
    fn mp_cannot_exceed_maximum_mp() {
        let result = run(&save(), &[("slot_1.mage.mp", number(51))]);
        assert_eq!(test_error_code(result), "ultima_quest_of_the_avatar_mp");
        // A stored value above the maximum does not block another edit.
        let bytes = save_with(0x1a91, 90);
        let output = run(&bytes, &[("slot_1.supplies.gems", number(1))]).unwrap();
        assert_eq!(output[0x1a91], 90);
    }

    #[test]
    fn rejects_out_of_range_values() {
        for (id, value, code) in [
            ("virtues.valor", number(101), "save_value_range"),
            ("supplies.gold", number(10000), "save_value_range"),
            ("supplies.oil", number(100), "save_value_range"),
            ("herbs.ash", number(100), "save_value_range"),
            ("mage.level", number(0), "save_value_range"),
            ("mage.level", number(9), "save_value_range"),
            ("mage.hp", number(0), "save_value_range"),
            ("mage.hp", number(801), "save_value_range"),
            ("mage.mp", number(100), "save_value_range"),
            ("mage.strength", number(100), "save_value_range"),
            ("mage.experience", number(10000), "save_value_range"),
            ("hero.name", text("ABCDEF"), "save_name_length"),
            ("hero.name", text("A1"), "save_name_charset"),
            ("hero.name", text("A?"), "save_name_charset"),
            ("hero.name", text("A\u{fffd}"), "save_name_charset"),
            ("hero.name", text(""), "ultima_quest_of_the_avatar_name"),
        ] {
            let result = run(&save(), &[(&format!("slot_1.{id}"), value.clone())]);
            assert_eq!(test_error_code(result), code, "{id} {value:?}");
        }
    }

    #[test]
    fn names_of_every_length_are_terminated() {
        // The sixth byte of a six-letter name must not trail a new name.
        let bytes = save_with(0x1a07, 0xd9);
        for length in 1..=5 {
            let name = &"BBBBB"[..length];
            let output = run(&bytes, &[("slot_1.hero.name", text(name))]).unwrap();
            let mut stored = [0; 6];
            stored[..length].fill(0x92);
            assert_eq!(output[0x1a02..0x1a08], stored);
            assert_eq!(values(&output)["slot_1.hero.name"], text(name));
        }
        let output = run(&bytes, &[("slot_1.hero.name", text("Zz! -"))]).unwrap();
        assert_eq!(output[0x1a02..0x1a07], [0xaa, 0xea, 0x90, 0xbc, 0xd0]);
    }
}
