use super::super::rules::Condition;
use super::*;

// Save layout, copies, markers, name keyboard and limits come from the game's code in
// z2disassembly (CC0), src/prg5.asm (load, save, name entry), prg0.asm and prg7.asm (item use):
// https://github.com/FiendsOfTheElements/z2disassembly/tree/c4c3a4c7d4156b41f54f726dc40644d45812ad29
// z2se (GPL-2.0-or-later, facts only) agrees on the slot offsets:
// https://github.com/jdratlif/z2se/tree/0c070aacf521ff674934a0448e093f63ad186664/source/model
// The game stores no checksum.

const SLOT_COUNT: usize = 3;
// The game loads this copy. It keeps the other one to finish or redo an interrupted write.
const LOADED_COPY: usize = 0x1402;
const SECOND_COPY: usize = 0x0002;
const SLOT_LENGTH: usize = 0x32;
// One write-progress byte per slot. The game clears a slot whose byte is none of the three.
const MARKERS: [usize; SLOT_COUNT] = [0x1400, 0x1498, 0x173a];
const MARKER_VALUES: [u8; 3] = [0xa5, 0x5a, 0x69];
// The game replaces the loaded copy with the second one.
const RESTORE_SECOND_COPY: u8 = 0x69;

// Offsets inside a slot.
const MAGIC_CONTAINERS: usize = 0x0c;
const KEYS: usize = 0x1c;
const TECHNIQUES: usize = 0x1f;
const KASUTO_FLAGS: usize = 0x26;
const SEVEN_MAGIC_CONTAINERS: u8 = 0x08;
const NEW_GAME_STATE: usize = 0x29;
// Loading a finished game resets containers, items and keys.
const FINISHED: u8 = 1;
const NAME: usize = 0x2a;
const NAME_LENGTH: usize = 8;
const BLANK: u8 = 0xf4;

// ID, label, slot offset
const LEVELS: [(&str, &str, usize); 3] = [
    ("character.attack_level", "Attack level", 0x00),
    ("character.magic_level", "Magic level", 0x01),
    ("character.life_level", "Life level", 0x02),
];

// Slot offsets 0x04 to 0x0B.
const SPELLS: [(&str, &str); 8] = [
    ("shield", "Shield spell"),
    ("jump", "Jump spell"),
    ("life", "Life spell"),
    ("fairy", "Fairy spell"),
    ("fire", "Fire spell"),
    ("reflect", "Reflect spell"),
    ("spell", "Spell spell"),
    ("thunder", "Thunder spell"),
];

// Slot offsets 0x0E to 0x15.
const ITEMS: [(&str, &str); 8] = [
    ("candle", "Candle"),
    ("glove", "Power glove"),
    ("raft", "Raft"),
    ("boots", "Boots"),
    ("flute", "Flute"),
    ("cross", "Cross"),
    ("hammer", "Hammer"),
    ("magic_key", "Magic key"),
];

#[derive(Clone, Copy)]
struct Slot(usize);

impl Slot {
    fn loaded(self) -> usize {
        LOADED_COPY + self.0 * SLOT_LENGTH
    }

    fn second(self) -> usize {
        SECOND_COPY + self.0 * SLOT_LENGTH
    }

    // A blank name marks an empty slot. A slot whose second copy is about to replace a different
    // loaded copy is hidden until the game has settled it.
    fn is_used(self, bytes: &[u8]) -> bool {
        let loaded = &bytes[self.loaded()..self.loaded() + SLOT_LENGTH];
        let settled = bytes[MARKERS[self.0]] != RESTORE_SECOND_COPY
            || *loaded == bytes[self.second()..self.second() + SLOT_LENGTH];
        settled && loaded[NAME..].iter().any(|byte| *byte != BLANK)
    }
}

fn name_codec() -> TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH, BLANK.into(), false, "name"),
        &glyph_runs(&[
            (0xcf, "."),
            (0xd0, "0123456789"),
            (0xda, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (0xf4, " "),
            (0xf6, "-"),
        ]),
    );
    codec.trim_fill = true;
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

fn slot_fields(slot: Slot) -> Vec<FieldDefinition> {
    let builder = OccupiedSlot {
        base: slot.loaded(),
        number: slot.0 + 1,
        size: SLOT_LENGTH,
    };
    let byte = |id: &str, label: &str, offset: usize, (min, max): (i64, i64)| {
        builder
            .field(id, label, (offset, Storage::U8))
            .min(min)
            .max(max)
    };
    let flag =
        |id: &str, label: &str, offset: usize| builder.field(id, label, (offset, Storage::Bool));

    let mut fields = vec![name_text(
        builder.field("character.name", "Name", (NAME, Storage::Ascii)),
        NAME_LENGTH as u8,
        NAME_LENGTH as u8,
        "name",
    )];
    fields.extend(
        LEVELS
            .iter()
            .map(|&(id, label, offset)| byte(id, label, offset, (1, 8))),
    );
    fields.extend(
        SPELLS
            .iter()
            .zip(0x04..)
            .map(|(&(id, label), offset)| flag(&format!("spells.{id}"), label, offset)),
    );
    fields.push(builder.bit_field(
        "techniques.downward_thrust",
        "Downward thrust",
        (TECHNIQUES, 4),
    ));
    fields.push(builder.bit_field("techniques.upward_thrust", "Upward thrust", (TECHNIQUES, 2)));

    // The game starts with four containers, and its meters overflow above eight.
    let mut reset_by_new_game = vec![
        byte(
            "character.magic_containers",
            "Magic containers",
            MAGIC_CONTAINERS,
            (4, 8),
        ),
        byte(
            "character.heart_containers",
            "Heart containers",
            0x0d,
            (4, 8),
        ),
        // The status bar draws keys as one digit.
        byte("items.keys", "Keys", KEYS, (0, 9)),
    ];
    reset_by_new_game.extend(
        ITEMS
            .iter()
            .zip(0x0e..)
            .map(|(&(id, label), offset)| flag(&format!("items.{id}"), label, offset)),
    );
    let state = slot.loaded() + NEW_GAME_STATE;
    for field in &mut reset_by_new_game {
        field.behavior.editable_when =
            Some(Condition::new(move |bytes| Ok(bytes[state] != FINISHED)));
    }
    fields.extend(reset_by_new_game);

    for field in &mut fields {
        field.behavior.present_when = Some(Condition::new(move |bytes| Ok(slot.is_used(bytes))));
    }
    fields
}

fn refuse_blank_name(slot: Slot) -> rules::Store {
    let name = slot.loaded() + NAME;
    byte_store_from_original(name, None, move |original, bytes| {
        let range = name..name + NAME_LENGTH;
        if bytes[range.clone()] != original[range.clone()]
            && bytes[range].iter().all(|byte| *byte == BLANK)
        {
            return Err(validation("zelda_ii_name", "the name cannot be blank"));
        }
        Ok(bytes[name].into())
    })
}

// The game sets this flag when the seventh magic container is picked up.
fn follow_magic_containers(slot: Slot) -> rules::Store {
    let containers = slot.loaded() + MAGIC_CONTAINERS;
    let flags = slot.loaded() + KASUTO_FLAGS;
    byte_store_from_original(flags, None, move |original, bytes| {
        let mut value = bytes[flags];
        if bytes[containers] != original[containers] {
            value &= !SEVEN_MAGIC_CONTAINERS;
            if bytes[containers] >= 7 {
                value |= SEVEN_MAGIC_CONTAINERS;
            }
        }
        Ok(value.into())
    })
}

// Copies each changed byte, so the game keeps the edit whichever copy it trusts.
fn update_second_copy(slot: Slot) -> impl Iterator<Item = rules::Store> {
    (0..SLOT_LENGTH).map(move |offset| {
        let loaded = slot.loaded() + offset;
        let second = slot.second() + offset;
        byte_store_from_original(second, None, move |original, bytes| {
            let changed = bytes[loaded] != original[loaded];
            Ok(bytes[if changed { loaded } else { second }].into())
        })
    })
}

fn definition() -> GameDefinition {
    let slots = (0..SLOT_COUNT).map(Slot);
    // A file of one repeated marker value passes the markers, so one slot needs real levels too.
    let signature = rules::Check::new(
        "zelda_ii_save",
        "this file is not a save of Zelda II: its save slot markers or levels are missing",
        |bytes| {
            MARKERS
                .iter()
                .all(|&offset| MARKER_VALUES.contains(&bytes[offset]))
                && (0..SLOT_COUNT).any(|index| {
                    let levels = Slot(index).loaded();
                    bytes[levels..levels + LEVELS.len()]
                        .iter()
                        .all(|level| (1..=8).contains(level))
                })
        },
    );
    let mut runtime = recognized_runtime(signature);
    if let Some(recognition) = &mut runtime.recognition {
        recognition.reasons = vec![SaveRecognitionReason::SignatureValid];
    }
    runtime.after_edit = slots
        .clone()
        .flat_map(|slot| {
            [refuse_blank_name(slot), follow_magic_containers(slot)]
                .into_iter()
                .chain(update_second_copy(slot))
        })
        .collect();
    GameDefinition {
        fields: slots.flat_map(slot_fields).collect(),
        description: "Edits the three save slots of the USA cartridge of Zelda II: The Adventure of Link. The game stores no checksum. Europe saves are untested, and the Famicom Disk System release is not supported. In a finished game, containers, items and keys are locked because loading it resets them. Names use capital letters, digits, spaces, periods and hyphens.".into(),
        runtime,
        ..GameDefinition::new(
            "zelda-ii-the-adventure-of-link".into(),
            "Zelda II: The Adventure of Link".into(),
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

    // ID, slot 1 offset in the loaded copy, lowest and highest accepted values.
    type Row = (&'static str, usize, SaveValue, SaveValue);

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    fn table() -> Vec<Row> {
        let mut rows: Vec<Row> = vec![
            ("character.name", 0x142c, text("B"), text("Z9. -ABC")),
            ("character.attack_level", 0x1402, number(1), number(8)),
            ("character.magic_level", 0x1403, number(1), number(8)),
            ("character.life_level", 0x1404, number(1), number(8)),
            ("character.magic_containers", 0x140e, number(4), number(8)),
            ("character.heart_containers", 0x140f, number(4), number(8)),
            ("items.keys", 0x141e, number(0), number(9)),
        ];
        let flags = [
            ("spells.shield", 0x1406),
            ("spells.jump", 0x1407),
            ("spells.life", 0x1408),
            ("spells.fairy", 0x1409),
            ("spells.fire", 0x140a),
            ("spells.reflect", 0x140b),
            ("spells.spell", 0x140c),
            ("spells.thunder", 0x140d),
            ("items.candle", 0x1410),
            ("items.glove", 0x1411),
            ("items.raft", 0x1412),
            ("items.boots", 0x1413),
            ("items.flute", 0x1414),
            ("items.cross", 0x1415),
            ("items.hammer", 0x1416),
            ("items.magic_key", 0x1417),
            ("techniques.downward_thrust", 0x1421),
            ("techniques.upward_thrust", 0x1421),
        ];
        rows.extend(
            flags.map(|(id, offset)| (id, offset, SaveValue::Bool(false), SaveValue::Bool(true))),
        );
        rows
    }

    // Three new files named "A" as the game formats them.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0; 8192];
        for offset in [0x1400, 0x1498, 0x173a] {
            bytes[offset] = 0xa5;
        }
        for start in [0x0002, 0x1402] {
            for slot in 0..3 {
                let slot = &mut bytes[start + slot * 0x32..start + (slot + 1) * 0x32];
                slot[..3].fill(1);
                slot[0x0c..0x0e].fill(4);
                slot[0x2a..].fill(0xf4);
                slot[0x2a] = 0xda;
            }
        }
        bytes
    }

    // `save` with one byte of slot 1 changed in both copies.
    fn save_with(offset: usize, value: u8) -> Vec<u8> {
        let mut bytes = save();
        bytes[0x0002 + offset] = value;
        bytes[0x1402 + offset] = value;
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
    fn recognizes_only_saves_with_all_three_markers() {
        for marker in [0xa5, 0x5a, 0x69] {
            let mut bytes = save();
            bytes[0x1498] = marker;
            assert!(recognizes(&bytes), "{marker:#x}");
        }
        for offset in [0x1400, 0x1498, 0x173a] {
            let mut bytes = save();
            bytes[offset] = 0;
            assert!(!recognizes(&bytes), "{offset:#x}");
            let result = run(&bytes, &[("slot_1.items.keys", number(1))]);
            assert_eq!(test_error_code(result), "zelda_ii_save", "{offset:#x}");
        }
        for marker in [0xa5, 0x5a, 0x69] {
            assert!(!recognizes(&vec![marker; 8192]), "{marker:#x}");
        }
        for size in [8191, 8193, 32768] {
            let mut bytes = save();
            bytes.resize(size, 0);
            assert!(!recognizes(&bytes), "{size}");
        }
    }

    #[test]
    fn every_field_writes_both_copies_and_nothing_else_in_every_slot() {
        let mut bytes = save();
        // Unknown bytes around the slots must survive.
        bytes[0x0098..0x1400].fill(0xa7);
        bytes[0x173b..].fill(0x7a);
        assert_eq!(values(&bytes).len(), table().len() * 3);
        for slot in 0..3 {
            for row in table() {
                assert_field_writes(&bytes, slot, row);
            }
        }
    }

    // Both values write only the field, its second copy, and the flag that follows magic containers.
    fn assert_field_writes(bytes: &[u8], slot: usize, (id, offset, low, high): Row) {
        let id = format!("slot_{}.{id}", slot + 1);
        let start = offset + slot * 0x32;
        let width = if id.ends_with(".name") { 8 } else { 1 };
        let loaded = start..start + width;
        let second = start - 0x1400..start - 0x1400 + width;
        let flags = [0x1428 + slot * 0x32, 0x0028 + slot * 0x32];
        let outputs = [low, high].map(|value| run(bytes, &[(&id, value)]).unwrap());
        for output in &outputs {
            let stray: Vec<_> = changed_offsets(bytes, output)
                .into_iter()
                .filter(|changed| !loaded.contains(changed) && !second.contains(changed))
                .filter(|changed| !id.ends_with("magic_containers") || !flags.contains(changed))
                .collect();
            assert!(stray.is_empty(), "{id} {stray:x?}");
            assert_eq!(output[loaded.clone()], output[second.clone()], "{id}");
        }
        assert_ne!(outputs[0][loaded.clone()], outputs[1][loaded], "{id}");
    }

    #[test]
    fn stores_literal_values() {
        let cases: [(&str, SaveValue, usize, u8); 6] = [
            ("character.attack_level", number(8), 0x1402, 8),
            ("items.keys", number(9), 0x141e, 9),
            ("items.candle", SaveValue::Bool(true), 0x1410, 1),
            ("spells.thunder", SaveValue::Bool(true), 0x140d, 1),
            (
                "techniques.downward_thrust",
                SaveValue::Bool(true),
                0x1421,
                0x10,
            ),
            (
                "techniques.upward_thrust",
                SaveValue::Bool(true),
                0x1421,
                0x04,
            ),
        ];
        for (id, value, offset, stored) in cases {
            let output = run(&save(), &[(&format!("slot_1.{id}"), value)]).unwrap();
            assert_eq!(output[offset], stored, "{id}");
        }
        let output = run(&save(), &[("slot_1.character.name", text("A0Z .-"))]).unwrap();
        let stored = [0xda, 0xd0, 0xf3, 0xf4, 0xcf, 0xf6, 0xf4, 0xf4];
        assert_eq!(output[0x142c..0x1434], stored);
        assert_eq!(output[0x002c..0x0034], stored);
    }

    #[test]
    fn writing_current_values_changes_no_bytes() {
        // A pending restore with equal copies stays editable and keeps its odd flag byte.
        let mut bytes = save_with(0x26, 0x0a);
        bytes[0x1400] = 0x69;
        let fields = values(&bytes);
        let edits: Vec<_> = fields
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(edits.len(), table().len() * 3);
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn empty_and_unsettled_slots_are_hidden_and_block_nothing() {
        let mut empty = save();
        empty[0x1402 + 0x32 + 0x2a] = 0xf4;
        let mut unsettled = save();
        unsettled[0x1498] = 0x69;
        unsettled[0x0002 + 0x32] = 2;
        for bytes in [empty, unsettled] {
            assert!(recognizes(&bytes));
            assert!(values(&bytes).keys().all(|id| !id.starts_with("slot_2.")));
            let result = run(&bytes, &[("slot_2.items.keys", number(1))]);
            assert_eq!(test_error_code(result), "save_field_unknown");
            let output = run(&bytes, &[("slot_1.items.keys", number(1))]).unwrap();
            assert_eq!(changed_offsets(&bytes, &output), [0x001e, 0x141e]);
        }
    }

    #[test]
    fn differing_copies_outside_a_restore_show_the_loaded_one() {
        let mut bytes = save();
        bytes[0x1402] = 5;
        assert_eq!(values(&bytes)["slot_1.character.attack_level"], number(5));
        let output = run(&bytes, &[("slot_1.items.keys", number(1))]).unwrap();
        assert_eq!(output[0x0002], 1);
    }

    #[test]
    fn a_finished_game_locks_what_loading_resets() {
        let bytes = save_with(0x29, 1);
        for (id, value) in [
            ("items.keys", number(1)),
            ("items.hammer", SaveValue::Bool(true)),
            ("character.magic_containers", number(8)),
            ("character.heart_containers", number(8)),
        ] {
            let result = run(&bytes, &[(&format!("slot_1.{id}"), value)]);
            assert_eq!(test_error_code(result), "save_field_read_only", "{id}");
        }
        let output = run(&bytes, &[("slot_1.character.attack_level", number(8))]).unwrap();
        assert_eq!(changed_offsets(&bytes, &output), [0x0002, 0x1402]);
        let second_quest = save_with(0x29, 2);
        run(&second_quest, &[("slot_1.items.keys", number(1))]).unwrap();
    }

    #[test]
    fn magic_containers_set_and_clear_the_seventh_container_flag() {
        let id = "slot_1.character.magic_containers";
        let output = run(&save_with(0x26, 0x02), &[(id, number(7))]).unwrap();
        assert_eq!((output[0x1428], output[0x0028]), (0x0a, 0x0a));
        let mut bytes = save_with(0x26, 0x0a);
        bytes[0x140e] = 8;
        let output = run(&bytes, &[(id, number(6))]).unwrap();
        assert_eq!((output[0x1428], output[0x0028]), (0x02, 0x02));
    }

    #[test]
    fn rejects_out_of_range_values() {
        for (id, value, code) in [
            ("character.attack_level", number(0), "save_value_range"),
            ("character.magic_level", number(9), "save_value_range"),
            ("character.magic_containers", number(3), "save_value_range"),
            ("character.heart_containers", number(9), "save_value_range"),
            ("items.keys", number(10), "save_value_range"),
            ("character.name", text("ABCDEFGHI"), "save_name_length"),
            ("character.name", text("a"), "save_name_charset"),
            ("character.name", text("A?"), "save_name_charset"),
            ("character.name", text("A\u{fffd}"), "save_name_charset"),
            ("character.name", text(""), "zelda_ii_name"),
            ("character.name", text("  "), "zelda_ii_name"),
            ("character.name", text("AB "), "save_edit_reparse_mismatch"),
        ] {
            let result = run(&save(), &[(&format!("slot_1.{id}"), value.clone())]);
            assert_eq!(test_error_code(result), code, "{id} {value:?}");
        }
    }

    #[test]
    fn names_of_every_length_are_padded_with_blanks() {
        for length in 1..=8 {
            let name = &"BBBBBBBB"[..length];
            let output = run(&save(), &[("slot_1.character.name", text(name))]).unwrap();
            let mut stored = [0xf4; 8];
            stored[..length].fill(0xdb);
            assert_eq!(output[0x142c..0x1434], stored);
        }
    }

    #[test]
    fn unknown_name_codes_and_out_of_range_levels_survive_other_edits() {
        let mut bytes = save_with(0x2b, 0x00);
        bytes[0x1402] = 20;
        assert_eq!(values(&bytes)["slot_1.character.name"], text("A\u{fffd}"));
        let output = run(&bytes, &[("slot_1.items.keys", number(1))]).unwrap();
        assert_eq!((output[0x142d], output[0x1402]), (0, 20));
        let output = run(&bytes, &[("slot_1.character.attack_level", number(2))]).unwrap();
        assert_eq!(output[0x1402], 2);
    }
}
