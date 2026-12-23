use super::super::rules::{Condition, ReadValue, Scalar, Store};
use super::*;

// Offsets, value names and limits come from facts in lozsrame (GPL-2.0-or-later, no code copied):
// https://github.com/jdratlif/lozsrame/blob/24b5d0f1b25f1f06cdcf0d1d90cde3e6e76b42f6/source/model/sramfile.cc
// Load, checksum, name board, heart and backup rules come from zelda1-disassembly (no license):
// https://github.com/aldonunez/zelda1-disassembly/tree/50a1c869a8d8e2eb8b5b60acea325f44b4341762/src

const SLOT_COUNT: usize = 3;
const NAMES: usize = 0x002;
const NAME_LENGTH: usize = 8;
const BLANK: u8 = 0x24;
const ITEMS: usize = 0x01a;
const ITEMS_LENGTH: usize = 0x28;
const WORLD_FLAGS: usize = 0x092;
const WORLD_FLAGS_LENGTH: usize = 0x180;
const ACTIVE: usize = 0x512;
// Its meaning is unknown, but the game includes it in the checksum.
const UNKNOWN_SUMMED: usize = 0x515;
const DEATHS: usize = 0x518;
const QUEST: usize = 0x51b;
const OPEN_MARKERS: usize = 0x51e;
const CLOSE_MARKERS: usize = 0x521;
const CHECKSUMS: usize = 0x524;
// Zero makes the game copy the backup over this slot if the backup's checksum matches.
const BACKUP_COMMITTED: usize = 0x52a;
const COMMITTED: i64 = 0xff;

// Offsets inside a slot's item block.
const BOMBS: usize = 0x01;
const HEARTS: usize = 0x18;
const PARTIAL_HEART: usize = 0x19;
const TRIFORCE: usize = 0x1a;
const MAX_BOMBS: usize = 0x25;

// The high nibble of the hearts byte is containers - 1. The low nibble is filled hearts - 1.
const HEART_CHOICES: [(&str, i64); 16] = [
    ("1", 0),
    ("2", 1),
    ("3", 2),
    ("4", 3),
    ("5", 4),
    ("6", 5),
    ("7", 6),
    ("8", 7),
    ("9", 8),
    ("10", 9),
    ("11", 10),
    ("12", 11),
    ("13", 12),
    ("14", 13),
    ("15", 14),
    ("16", 15),
];
// A new file has three containers.
const FIRST_CONTAINER_CHOICE: usize = 2;

// Field, label, item offset, choices
type Choice = (
    &'static str,
    &'static str,
    usize,
    &'static [(&'static str, i64)],
);
const CHOICES: [Choice; 6] = [
    (
        "equipment.sword",
        "Sword",
        0x00,
        &[("None", 0), ("Wooden", 1), ("White", 2), ("Magical", 3)],
    ),
    (
        "equipment.arrows",
        "Arrows",
        0x02,
        &[("None", 0), ("Wooden", 1), ("Silver", 2)],
    ),
    (
        "equipment.candle",
        "Candle",
        0x04,
        &[("None", 0), ("Blue", 1), ("Red", 2)],
    ),
    (
        "items.potion",
        "Potion",
        0x07,
        &[("None", 0), ("Blue", 1), ("Red", 2)],
    ),
    (
        "equipment.ring",
        "Ring",
        0x0b,
        &[("None", 0), ("Blue", 1), ("Red", 2)],
    ),
    (
        "items.letter",
        "Letter",
        0x0f,
        &[
            ("Not received", 0),
            ("Received", 1),
            ("Shown to the old woman", 2),
        ],
    ),
];

// Field, label, item offset
const FLAGS: [(&str, &str, usize); 11] = [
    ("equipment.bow", "Bow", 0x03),
    ("items.whistle", "Whistle", 0x05),
    ("items.food", "Food", 0x06),
    ("equipment.wand", "Magical rod", 0x08),
    ("equipment.raft", "Raft", 0x09),
    ("equipment.book", "Book of magic", 0x0a),
    ("equipment.ladder", "Stepladder", 0x0c),
    ("items.magic_key", "Magical key", 0x0d),
    ("equipment.bracelet", "Power bracelet", 0x0e),
    ("equipment.boomerang", "Boomerang", 0x1d),
    ("equipment.magic_boomerang", "Magical boomerang", 0x1e),
];

// Field, label, item offset, highest value
const COUNTS: [(&str, &str, usize, i64); 3] = [
    ("items.bombs", "Bombs", BOMBS, 16),
    ("items.rupees", "Rupees", 0x16, 255),
    // The game stores up to 255, but lozsrame stops at 99.
    ("items.keys", "Keys", 0x17, 99),
];

// Group, label, item offset of levels 1-8, item offset of level 9
const DUNGEON_ITEMS: [(&str, &str, usize, usize); 2] = [
    ("compasses", "compass", 0x10, 0x12),
    ("maps", "map", 0x11, 0x13),
];

#[derive(Clone, Copy)]
struct Slot(usize);

impl Slot {
    fn name(self) -> usize {
        NAMES + self.0 * NAME_LENGTH
    }

    fn items(self) -> usize {
        ITEMS + self.0 * ITEMS_LENGTH
    }

    // Every byte the slot's checksum adds up.
    fn summed(self) -> impl Iterator<Item = usize> {
        let index = self.0;
        let block =
            |start: usize, length: usize| start + index * length..start + (index + 1) * length;
        block(NAMES, NAME_LENGTH)
            .chain(block(ITEMS, ITEMS_LENGTH))
            .chain(block(WORLD_FLAGS, WORLD_FLAGS_LENGTH))
            .chain([ACTIVE, UNKNOWN_SUMMED, DEATHS, QUEST].map(|offset| offset + index))
    }

    fn checksum(self, bytes: &[u8]) -> u16 {
        self.summed()
            .fold(0, |sum, offset| sum.wrapping_add(bytes[offset].into()))
    }

    fn checksum_offset(self) -> usize {
        CHECKSUMS + self.0 * 2
    }

    // The game formats a file unless both markers are set and its checksum matches.
    fn is_intact(self, bytes: &[u8]) -> bool {
        let stored = self.checksum_offset();
        bytes[OPEN_MARKERS + self.0] == 0x5a
            && bytes[CLOSE_MARKERS + self.0] == 0xa5
            && bytes[stored..stored + 2] == self.checksum(bytes).to_be_bytes()
    }

    fn is_used(self, bytes: &[u8]) -> bool {
        bytes[ACTIVE + self.0] != 0 && self.is_intact(bytes)
    }
}

// No source confirms the characters for name board codes 0x62 and 0x63, so they show as the
// replacement character.
fn name_codec() -> TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH, BLANK.into(), false, "name"),
        &glyph_runs(&[
            (0x00, "0123456789"),
            (0x0a, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (0x24, " "),
            (0x28, ",!'&."),
        ]),
    );
    codec.trim_fill = true;
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

fn slot_fields(slot: Slot) -> Vec<FieldDefinition> {
    // Offsets passed to this builder are absolute.
    let builder = OccupiedSlot {
        base: 0,
        number: slot.0 + 1,
        size: 0,
    };
    let items = slot.items();
    let containers = &HEART_CHOICES[FIRST_CONTAINER_CHOICE..];
    let mut fields = vec![
        name_text(
            builder.field("character.name", "Name", (slot.name(), Storage::Ascii)),
            NAME_LENGTH as u8,
            NAME_LENGTH as u8,
            "name",
        ),
        builder
            .choice(
                "character.heart_containers",
                "Heart containers",
                items + HEARTS,
                containers,
            )
            .mask(0xf0),
        builder
            .choice(
                "character.filled_hearts",
                "Filled hearts",
                items + HEARTS,
                &HEART_CHOICES,
            )
            .mask(0x0f),
        builder.byte("character.death_count", "Death count", DEATHS + slot.0, 255),
        builder.choice(
            "character.quest",
            "Quest",
            QUEST + slot.0,
            &[("First", 0), ("Second", 1)],
        ),
        builder
            .byte("items.max_bombs", "Maximum bombs", items + MAX_BOMBS, 16)
            .min(8),
    ];
    fields.extend(
        COUNTS
            .iter()
            .map(|&(id, label, offset, max)| builder.byte(id, label, items + offset, max)),
    );
    fields.extend(
        CHOICES.iter().map(|&(id, label, offset, entries)| {
            builder.choice(id, label, items + offset, entries)
        }),
    );
    fields.extend(
        FLAGS
            .iter()
            .map(|&(id, label, offset)| builder.field(id, label, (items + offset, Storage::Bool))),
    );
    fields.extend((0..8).map(|piece| {
        builder.bit_field(
            &format!("triforce.piece_{}", piece + 1),
            &format!("Triforce piece {}", piece + 1),
            (items + TRIFORCE, piece),
        )
    }));
    for (group, item, first_levels, last_level) in DUNGEON_ITEMS {
        fields.extend((0..8).map(|level| {
            builder.bit_field(
                &format!("{group}.level_{}", level + 1),
                &format!("Level {} {item}", level + 1),
                (items + first_levels, level),
            )
        }));
        fields.push(builder.field(
            &format!("{group}.level_9"),
            &format!("Level 9 {item}"),
            (items + last_level, Storage::Bool),
        ));
    }
    for field in &mut fields {
        field.behavior.present_when = Some(Condition::new(move |bytes| Ok(slot.is_used(bytes))));
    }
    fields
}

fn refuse_hearts_above_containers(slot: Slot) -> Store {
    let hearts = slot.items() + HEARTS;
    byte_store_from_original(hearts, None, move |original, bytes| {
        if bytes[hearts] != original[hearts] && bytes[hearts] & 0x0f > bytes[hearts] >> 4 {
            return Err(validation(
                "legend_of_zelda_nes_hearts",
                "filled hearts cannot exceed heart containers",
            ));
        }
        Ok(bytes[hearts].into())
    })
}

// The partial heart byte sets how the last filled heart is drawn, so a changed filled count
// resets it to full.
fn fill_last_heart(slot: Slot) -> Store {
    let hearts = slot.items() + HEARTS;
    let partial = slot.items() + PARTIAL_HEART;
    byte_store_from_original(partial, None, move |original, bytes| {
        let changed = bytes[hearts] & 0x0f != original[hearts] & 0x0f;
        Ok(if changed { 0xff } else { bytes[partial].into() })
    })
}

fn refuse_bombs_above_maximum(slot: Slot) -> Store {
    let bombs = slot.items() + BOMBS;
    let maximum = slot.items() + MAX_BOMBS;
    byte_store_from_original(bombs, None, move |original, bytes| {
        let changed = bytes[bombs] != original[bombs] || bytes[maximum] != original[maximum];
        if changed && bytes[bombs] > bytes[maximum] {
            return Err(validation(
                "legend_of_zelda_nes_bombs",
                "bombs cannot exceed maximum bombs",
            ));
        }
        Ok(bytes[bombs].into())
    })
}

fn refuse_blank_name(slot: Slot) -> Store {
    let name = slot.name();
    byte_store_from_original(name, None, move |original, bytes| {
        let range = name..name + NAME_LENGTH;
        if bytes[range.clone()] != original[range.clone()]
            && bytes[range].iter().all(|byte| *byte == BLANK)
        {
            return Err(validation(
                "legend_of_zelda_nes_name",
                "the name cannot be blank",
            ));
        }
        Ok(bytes[name].into())
    })
}

fn repair_checksum(slot: Slot) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset: slot.checksum_offset(),
            storage: Storage::U16Be,
            mask: None,
        },
        value: ReadValue::with_original(move |original, bytes| {
            let changed = slot
                .summed()
                .any(|offset| bytes[offset] != original[offset]);
            let stored = slot.checksum_offset();
            Ok(if changed {
                slot.checksum(bytes)
            } else {
                u16::from_be_bytes([bytes[stored], bytes[stored + 1]])
            }
            .into())
        }),
    }
}

// Keeps the game from replacing an edited slot with its backup on the next load.
fn commit_backup(slot: Slot) -> Store {
    let committed = BACKUP_COMMITTED + slot.0;
    byte_store_from_original(committed, None, move |original, bytes| {
        let edited = slot
            .summed()
            .any(|offset| bytes[offset] != original[offset]);
        Ok(if edited && original[committed] == 0 {
            COMMITTED
        } else {
            bytes[committed].into()
        })
    })
}

fn definition() -> GameDefinition {
    let slots = (0..SLOT_COUNT).map(Slot);
    // The game writes these two bytes at both ends of save RAM and clears it without them.
    let signature = rules::Check::new(
        "legend_of_zelda_nes_save",
        "this file is not a save of The Legend of Zelda: its marker bytes are missing, or no save slot has valid markers and a matching checksum",
        |bytes| {
            bytes[0x0001] == 0x5a
                && bytes[0x1fff] == 0xa5
                && (0..SLOT_COUNT).any(|index| Slot(index).is_intact(bytes))
        },
    );
    let mut runtime = recognized_runtime(signature);
    runtime.verifies_checksums = true;
    runtime.after_edit = slots
        .clone()
        .flat_map(|slot| {
            [
                refuse_hearts_above_containers(slot),
                fill_last_heart(slot),
                refuse_bombs_above_maximum(slot),
                refuse_blank_name(slot),
                repair_checksum(slot),
                commit_backup(slot),
            ]
        })
        .collect();
    GameDefinition {
        fields: slots.flat_map(slot_fields).collect(),
        description: "Edits the three save slots of the USA cartridge of The Legend of Zelda and repairs each edited slot's checksum. Europe, Japan and Famicom Disk System saves are not supported. Editing the name leaves the Quest setting unchanged. Names use capital letters, digits, spaces, and the marks , ! ' & and period.".into(),
        runtime,
        ..GameDefinition::new(
            "legend-of-zelda-nes".into(),
            "The Legend of Zelda".into(),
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

    // ID, slot 1 offset, distance between slots, lowest and highest accepted values.
    type Row = (String, usize, usize, SaveValue, SaveValue);

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn choice(name: &str) -> SaveValue {
        SaveValue::Enum(name.into())
    }

    fn text(name: &str) -> SaveValue {
        SaveValue::Text(name.into())
    }

    fn table() -> Vec<Row> {
        let mut table: Vec<Row> = [
            ("character.name", 0x002, 8, text("A"), text("Z9,!'& .")),
            (
                "character.heart_containers",
                0x032,
                0x28,
                choice("3"),
                choice("16"),
            ),
            (
                "character.filled_hearts",
                0x032,
                0x28,
                choice("1"),
                choice("3"),
            ),
            ("character.death_count", 0x518, 1, number(0), number(255)),
            (
                "character.quest",
                0x51b,
                1,
                choice("First"),
                choice("Second"),
            ),
            (
                "equipment.sword",
                0x01a,
                0x28,
                choice("None"),
                choice("Magical"),
            ),
            ("items.bombs", 0x01b, 0x28, number(0), number(8)),
            (
                "equipment.arrows",
                0x01c,
                0x28,
                choice("None"),
                choice("Silver"),
            ),
            (
                "equipment.candle",
                0x01e,
                0x28,
                choice("None"),
                choice("Red"),
            ),
            ("items.potion", 0x021, 0x28, choice("None"), choice("Red")),
            ("equipment.ring", 0x025, 0x28, choice("None"), choice("Red")),
            (
                "items.letter",
                0x029,
                0x28,
                choice("Not received"),
                choice("Shown to the old woman"),
            ),
            ("items.rupees", 0x030, 0x28, number(0), number(255)),
            ("items.keys", 0x031, 0x28, number(0), number(99)),
            ("items.max_bombs", 0x03f, 0x28, number(8), number(16)),
        ]
        .into_iter()
        .map(|(id, offset, stride, low, high)| (id.into(), offset, stride, low, high))
        .collect();
        let mut flags: Vec<(String, usize)> = [
            ("equipment.bow", 0x01d),
            ("items.whistle", 0x01f),
            ("items.food", 0x020),
            ("equipment.wand", 0x022),
            ("equipment.raft", 0x023),
            ("equipment.book", 0x024),
            ("equipment.ladder", 0x026),
            ("items.magic_key", 0x027),
            ("equipment.bracelet", 0x028),
            ("equipment.boomerang", 0x037),
            ("equipment.magic_boomerang", 0x038),
            ("compasses.level_9", 0x02c),
            ("maps.level_9", 0x02d),
        ]
        .map(|(id, offset)| (id.into(), offset))
        .into();
        for number in 1..=8 {
            flags.push((format!("compasses.level_{number}"), 0x02a));
            flags.push((format!("maps.level_{number}"), 0x02b));
            flags.push((format!("triforce.piece_{number}"), 0x034));
        }
        table.extend(flags.into_iter().map(|(id, offset)| {
            let (low, high) = (SaveValue::Bool(false), SaveValue::Bool(true));
            (id, offset, 0x28, low, high)
        }));
        table
    }

    // Recomputes one slot's checksum from the disassembly's ranges.
    fn seal(bytes: &mut [u8], slot: usize) {
        let ranges = [
            0x002 + slot * 8..0x00a + slot * 8,
            0x01a + slot * 0x28..0x042 + slot * 0x28,
            0x092 + slot * 0x180..0x212 + slot * 0x180,
        ];
        let misc = [0x512, 0x515, 0x518, 0x51b].map(|offset| offset + slot);
        let sum = ranges
            .into_iter()
            .flatten()
            .chain(misc)
            .fold(0u16, |sum, offset| sum.wrapping_add(bytes[offset].into()));
        bytes[0x524 + slot * 2..0x526 + slot * 2].copy_from_slice(&sum.to_be_bytes());
    }

    // Three used slots named "A" with 3 of 3 hearts and 8 maximum bombs.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0; 8192];
        bytes[1] = 0x5a;
        bytes[0x1fff] = 0xa5;
        for slot in 0..3 {
            bytes[0x002 + slot * 8..0x00a + slot * 8].fill(0x24);
            bytes[0x002 + slot * 8] = 0x0a;
            let items = 0x01a + slot * 0x28;
            bytes[items + 0x18..items + 0x1a].copy_from_slice(&[0x22, 0xff]);
            bytes[items + 0x25] = 8;
            bytes[0x512 + slot] = 1;
            bytes[0x515 + slot] = 7;
            bytes[0x51e + slot] = 0x5a;
            bytes[0x521 + slot] = 0xa5;
            bytes[0x52a + slot] = 0xff;
            seal(&mut bytes, slot);
        }
        bytes
    }

    // `save` with one byte of slot 1 changed and its checksum repaired.
    fn save_with(offset: usize, value: u8) -> Vec<u8> {
        let mut bytes = save();
        bytes[offset] = value;
        seal(&mut bytes, 0);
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

    fn document(bytes: Vec<u8>) -> Vec<(String, SaveValue)> {
        let (handler, identity) = test_handler(schemas, 0);
        let document = handler.parse(&input(bytes), &identity).unwrap();
        document
            .fields
            .into_iter()
            .map(|field| (field.id, field.value))
            .collect()
    }

    fn value(bytes: Vec<u8>, id: &str) -> SaveValue {
        let fields = document(bytes);
        let field = fields.into_iter().find(|(field, _)| field == id);
        field.expect("field is present").1
    }

    fn recognizes(bytes: Vec<u8>) -> bool {
        let (handler, _) = test_handler(schemas, 0);
        matches!(
            handler.recognize(&input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn recognizes_only_signed_saves_with_an_intact_slot() {
        assert!(recognizes(save()));
        for size in [8191, 8193, 32768] {
            let mut bytes = save();
            bytes.resize(size, 0);
            assert!(!recognizes(bytes), "{size}");
        }
        for offset in [0x0001, 0x1fff] {
            let mut bytes = save();
            bytes[offset] ^= 1;
            assert!(!recognizes(bytes.clone()), "{offset:#x}");
            let result = run(&bytes, &[("slot_1.items.keys", number(1))]);
            assert_eq!(
                test_error_code(result),
                "legend_of_zelda_nes_save",
                "{offset:#x}"
            );
        }
        // One open marker, one close marker, and one checksum: no slot stays intact.
        let mut bytes = save();
        bytes[0x51e] = 0;
        bytes[0x522] = 0;
        bytes[0x528] ^= 1;
        assert!(!recognizes(bytes));
    }

    #[test]
    fn unused_slots_have_no_fields_and_do_not_block_others() {
        // Active byte, open marker, close marker, and checksum of slot 2.
        for (offset, broken) in [(0x513, 0), (0x51f, 0), (0x522, 0), (0x526, 0xee)] {
            let mut bytes = save();
            bytes[offset] = broken;
            if offset == 0x513 {
                seal(&mut bytes, 1);
            }
            assert!(recognizes(bytes.clone()), "{offset:#x}");
            let fields = document(bytes.clone());
            assert_eq!(fields.len(), table().len() * 2, "{offset:#x}");
            assert!(fields.iter().all(|(id, _)| !id.starts_with("slot_2.")));
            let result = run(&bytes, &[("slot_2.items.keys", number(1))]);
            assert_eq!(test_error_code(result), "save_field_unknown", "{offset:#x}");
            let output = run(&bytes, &[("slot_1.items.keys", number(1))]).unwrap();
            assert_eq!(changed_offsets(&bytes, &output), [0x031, 0x525]);
        }
    }

    #[test]
    fn a_formatted_empty_slot_stays_untouched() {
        let mut bytes = save();
        bytes[0x00a..0x012].fill(0x24);
        bytes[0x042..0x06a].fill(0);
        bytes[0x513] = 0;
        seal(&mut bytes, 1);
        let output = run(&bytes, &[("slot_1.items.keys", number(1))]).unwrap();
        assert_eq!(changed_offsets(&bytes, &output), [0x031, 0x525]);
    }

    #[test]
    fn writing_current_values_changes_no_bytes() {
        // The uncommitted backup byte must stay too.
        let bytes = save_with(0x52a, 0);
        let fields = document(bytes.clone());
        let edits: Vec<_> = fields
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(edits.len(), table().len() * 3);
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn every_field_writes_only_its_own_bytes_in_every_slot() {
        let mut bytes = save();
        // Unknown bytes around the slot data must survive.
        bytes[0x530..0x1fff].fill(0xa7);
        assert_eq!(document(bytes.clone()).len(), table().len() * 3);
        for slot in 0..3 {
            for (id, offset, stride, low, high) in table() {
                let id = format!("slot_{}.{id}", slot + 1);
                let start = offset + slot * stride;
                let width = if id.ends_with(".name") { 8 } else { 1 };
                let outputs = [low, high].map(|value| run(&bytes, &[(&id, value)]).unwrap());
                for output in &outputs {
                    let mut expected = bytes.clone();
                    expected[start..start + width].copy_from_slice(&output[start..start + width]);
                    seal(&mut expected, slot);
                    assert!(changed_offsets(&expected, output).is_empty(), "{id}");
                }
                assert_ne!(
                    outputs[0][start..start + width],
                    outputs[1][start..start + width]
                );
            }
        }
    }

    #[test]
    fn choices_and_flags_store_the_game_values() {
        let cases: [(&str, usize, &[&str], &[u8]); 7] = [
            (
                "equipment.sword",
                0x01a,
                &["None", "Wooden", "White", "Magical"],
                &[0, 1, 2, 3],
            ),
            (
                "equipment.arrows",
                0x01c,
                &["None", "Wooden", "Silver"],
                &[0, 1, 2],
            ),
            (
                "equipment.candle",
                0x01e,
                &["None", "Blue", "Red"],
                &[0, 1, 2],
            ),
            ("items.potion", 0x021, &["None", "Blue", "Red"], &[0, 1, 2]),
            (
                "equipment.ring",
                0x025,
                &["None", "Blue", "Red"],
                &[0, 1, 2],
            ),
            (
                "items.letter",
                0x029,
                &["Not received", "Received", "Shown to the old woman"],
                &[0, 1, 2],
            ),
            ("character.quest", 0x51b, &["First", "Second"], &[0, 1]),
        ];
        for (id, offset, names, stored) in cases {
            assert_stored_choices(&save(), id, offset, names, stored);
        }
        // `save` has 3 containers and 3 filled hearts.
        assert_stored_choices(
            &save(),
            "character.heart_containers",
            0x032,
            &[
                "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16",
            ],
            &[
                0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x82, 0x92, 0xa2, 0xb2, 0xc2, 0xd2, 0xe2, 0xf2,
            ],
        );
        assert_stored_choices(
            &save_with(0x032, 0xf2),
            "character.filled_hearts",
            0x032,
            &[
                "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15",
                "16",
            ],
            &[
                0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd,
                0xfe, 0xff,
            ],
        );
        for (id, offset, stored) in [
            ("triforce.piece_1", 0x034, 0x01),
            ("triforce.piece_8", 0x034, 0x80),
            ("compasses.level_1", 0x02a, 0x01),
            ("compasses.level_8", 0x02a, 0x80),
            ("compasses.level_9", 0x02c, 0x01),
            ("maps.level_1", 0x02b, 0x01),
            ("maps.level_8", 0x02b, 0x80),
            ("maps.level_9", 0x02d, 0x01),
        ] {
            let id = format!("slot_1.{id}");
            let output = run(&save(), &[(&id, SaveValue::Bool(true))]).unwrap();
            assert_eq!(output[offset], stored, "{id}");
        }
    }

    fn assert_stored_choices(bytes: &[u8], id: &str, offset: usize, names: &[&str], stored: &[u8]) {
        assert_eq!(names.len(), stored.len(), "{id}");
        let id = format!("slot_1.{id}");
        for (name, stored) in names.iter().zip(stored) {
            let output = run(bytes, &[(&id, choice(name))]).unwrap();
            assert_eq!(output[offset], *stored, "{id} {name}");
        }
    }

    #[test]
    fn rejects_out_of_range_values() {
        let bytes = save();
        for (id, value, code) in [
            (
                "character.heart_containers",
                choice("2"),
                "save_value_choice",
            ),
            (
                "character.heart_containers",
                choice("17"),
                "save_value_choice",
            ),
            ("character.filled_hearts", choice("0"), "save_value_choice"),
            ("character.filled_hearts", choice("17"), "save_value_choice"),
            ("character.death_count", number(256), "save_value_range"),
            ("character.quest", choice("Third"), "save_value_choice"),
            ("equipment.sword", choice("Silver"), "save_value_choice"),
            ("equipment.arrows", choice("Magical"), "save_value_choice"),
            ("items.bombs", number(17), "save_value_range"),
            ("items.max_bombs", number(7), "save_value_range"),
            ("items.max_bombs", number(17), "save_value_range"),
            ("items.rupees", number(256), "save_value_range"),
            ("items.keys", number(100), "save_value_range"),
            ("character.name", text("ABCDEFGHI"), "save_name_length"),
            ("character.name", text("a"), "save_name_charset"),
            ("character.name", text("A-B"), "save_name_charset"),
            ("character.name", text("A?"), "save_name_charset"),
            ("character.name", text("A\u{fffd}"), "save_name_charset"),
        ] {
            let id = format!("slot_1.{id}");
            let result = run(&bytes, &[(&id, value.clone())]);
            assert_eq!(test_error_code(result), code, "{id} {value:?}");
        }
    }

    #[test]
    fn names_of_every_length_are_padded_with_blanks() {
        for length in 1..=8 {
            let name = &"BBBBBBBB"[..length];
            let output = run(&save(), &[("slot_1.character.name", text(name))]).unwrap();
            let mut stored = [0x24; 8];
            stored[..length].fill(0x0b);
            assert_eq!(output[0x002..0x00a], stored);
            assert_eq!(value(output, "slot_1.character.name"), text(name));
        }
        let output = run(&save(), &[("slot_1.character.name", text("09AZ ,!."))]).unwrap();
        assert_eq!(
            output[0x002..0x00a],
            [0x00, 0x09, 0x0a, 0x23, 0x24, 0x28, 0x29, 0x2c]
        );
        let output = run(&save(), &[("slot_1.character.name", text("'&"))]).unwrap();
        assert_eq!(output[0x002..0x004], [0x2a, 0x2b]);
    }

    #[test]
    fn blank_names_are_refused() {
        for name in ["", "   "] {
            let result = run(&save(), &[("slot_1.character.name", text(name))]);
            assert_eq!(test_error_code(result), "legend_of_zelda_nes_name");
        }
    }

    // Trailing blanks are padding, so a name cannot keep them.
    #[test]
    fn a_trailing_space_is_refused() {
        let result = run(&save(), &[("slot_1.character.name", text("AB "))]);
        assert_eq!(test_error_code(result), "save_edit_reparse_mismatch");
    }

    #[test]
    fn unconfirmed_name_codes_show_as_unknown_and_survive_other_edits() {
        let bytes = save_with(0x003, 0x62);
        assert_eq!(
            value(bytes.clone(), "slot_1.character.name"),
            text("A\u{fffd}")
        );
        let output = run(&bytes, &[("slot_1.items.keys", number(1))]).unwrap();
        assert_eq!(output[0x003], 0x62);
    }

    #[test]
    fn filled_hearts_cannot_exceed_containers_in_either_order() {
        let filled = ("slot_1.character.filled_hearts", choice("5"));
        let containers = ("slot_1.character.heart_containers", choice("5"));
        let result = run(&save(), std::slice::from_ref(&filled));
        assert_eq!(test_error_code(result), "legend_of_zelda_nes_hearts");
        for edits in [[filled.clone(), containers.clone()], [containers, filled]] {
            assert_eq!(run(&save(), &edits).unwrap()[0x032], 0x44);
        }
        let bytes = save_with(0x032, 0x44);
        let lower = [("slot_1.character.heart_containers", choice("4"))];
        assert_eq!(
            test_error_code(run(&bytes, &lower)),
            "legend_of_zelda_nes_hearts"
        );
    }

    #[test]
    fn only_a_new_filled_count_refills_the_last_heart() {
        let bytes = save_with(0x033, 0x40);
        let more = run(
            &bytes,
            &[("slot_1.character.heart_containers", choice("4"))],
        )
        .unwrap();
        assert_eq!(more[0x032..0x034], [0x32, 0x40]);
        let same = [
            ("slot_1.character.filled_hearts", choice("3")),
            ("slot_1.items.keys", number(1)),
        ];
        assert_eq!(run(&bytes, &same).unwrap()[0x032..0x034], [0x22, 0x40]);
        let fewer = run(&bytes, &[("slot_1.character.filled_hearts", choice("2"))]).unwrap();
        assert_eq!(fewer[0x032..0x034], [0x21, 0xff]);
    }

    #[test]
    fn bombs_cannot_exceed_maximum_bombs_in_either_order() {
        let bombs = ("slot_1.items.bombs", number(12));
        let maximum = ("slot_1.items.max_bombs", number(12));
        let result = run(&save(), std::slice::from_ref(&bombs));
        assert_eq!(test_error_code(result), "legend_of_zelda_nes_bombs");
        for edits in [[bombs.clone(), maximum.clone()], [maximum, bombs]] {
            let output = run(&save(), &edits).unwrap();
            assert_eq!((output[0x01b], output[0x03f]), (12, 12));
        }
        let mut bytes = save_with(0x03f, 16);
        bytes[0x01b] = 16;
        seal(&mut bytes, 0);
        let result = run(&bytes, &[("slot_1.items.max_bombs", number(12))]);
        assert_eq!(test_error_code(result), "legend_of_zelda_nes_bombs");
    }

    #[test]
    fn stored_values_outside_the_limits_block_only_their_own_rule() {
        // Keys above 99, one heart container, and bombs above the maximum.
        for (offset, stored, id, new) in [
            (0x031, 200, "slot_1.items.keys", number(5)),
            (
                0x032,
                0x0f,
                "slot_1.character.heart_containers",
                choice("16"),
            ),
            (0x01b, 20, "slot_1.items.bombs", number(5)),
        ] {
            let bytes = save_with(offset, stored);
            let output = run(&bytes, &[("slot_1.items.rupees", number(9))]).unwrap();
            assert_eq!(output[offset], stored);
            assert_ne!(run(&bytes, &[(id, new)]).unwrap()[offset], stored);
        }
    }

    #[test]
    fn only_an_edited_uncommitted_slot_is_committed() {
        let mut bytes = save();
        bytes[0x52a..0x52d].fill(0);
        let output = run(&bytes, &[("slot_2.items.keys", number(1))]).unwrap();
        assert_eq!(output[0x52a..0x52d], [0, 0xff, 0]);
        bytes[0x52b] = 1;
        let output = run(&bytes, &[("slot_2.items.keys", number(1))]).unwrap();
        assert_eq!(output[0x52a..0x52d], [0, 1, 0]);
    }

    #[test]
    fn checksum_wraps_at_sixteen_bits() {
        let mut bytes = save();
        bytes[0x092..0x212].fill(0xff);
        seal(&mut bytes, 0);
        let output = run(&bytes, &[("slot_1.items.keys", number(1))]).unwrap();
        // 384 * 0xff + 0x0a + 7 * 0x24 + 0x22 + 0xff + 8 + 1 + 7 + 1, modulo 0x10000.
        assert_eq!(output[0x524..0x526], [0x80, 0xb8]);
    }
}
