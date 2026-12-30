//! Dragon Quest IX: Sentinels of the Starry Skies.
//!
//! The 64 KiB save holds two slots of 32 KiB. Only the first starts with the file magic.
//! Slot 1 holds the adventure log. Slot 2 holds a second copy of it. A quick save replaces
//! that copy. The title screen loads a quick save before the log. Each slot has three CRC-32
//! checksums. Characters are 572-byte records, standby members first, then the party.
//!
//! Facts only:
//! - Offsets, checksum ranges, name characters, and limits:
//!   <https://github.com/DQIX/editor/tree/890f35e> (`layout.js`, `string.js`,
//!   `saveManager.js`, `data.js`).
//! - Slot roles and write order, from the game's code, `docs/re/save.md`:
//!   <https://github.com/FabLrc/dq9-rust/tree/c0feeb2>.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x1_0000;
const SLOT_SIZE: usize = 0x8000;
const MAGIC: &[u8] = b"DRAGON QUEST IX\0";
/// The used part of a slot, after the bytes that hold the file magic.
const DATA_START: usize = MAGIC.len();
const DATA_END: usize = 0x6fe4;
const DATA_LENGTH: usize = DATA_END - DATA_START;
const QUICK_SAVE_FLAG: usize = 0x14;
const EXISTS_FLAG: usize = 0x15;
const VERSION: (usize, &[u8]) = (0x18, b"save013\0");
/// Stored offset and covered range of each checksum.
const CHECKSUMS: [(usize, usize, usize); 3] = [
    (0x10, 0x14, 0x24),
    (0x24, 0x28, 0x84),
    (0x84, 0x88, DATA_END),
];
const CHARACTERS: usize = 0x88;
const CHARACTER_LENGTH: usize = 0x23c;
const CHARACTER_COUNT: usize = 13;
const LEVELS: usize = 0x02;
const EXPERIENCE: usize = 0x1c;
const SKILL_POINTS: usize = 0xf4;
const NAME: usize = 0x140;
const NAME_BYTES: usize = 10;
/// The longest name the sample saves hold.
const NAME_CHARACTERS: u8 = 8;
const STANDBY_COUNT: usize = 0x1d94;
const PARTY_COUNT: usize = 0x1d99;
const GOLD: usize = 0x2cb8;
const BANK_GOLD: usize = 0x2cbc;
const MINI_MEDALS: usize = 0x2cc4;
const GOLD_MAXIMUM: i64 = 9_999_999;
const BANK_GOLD_MAXIMUM: i64 = 1_000_000_000;
const MINI_MEDAL_MAXIMUM: i64 = 9_999_999;
const EXPERIENCE_MAXIMUM: i64 = 9_999_999;
const SKILL_POINT_MAXIMUM: i64 = 9999;
const LEVEL_MAXIMUM: i64 = 99;
/// Vocations in record order. Index 0 is the Guardian, which the player cannot choose.
const VOCATIONS: [&str; 12] = [
    "Warrior",
    "Priest",
    "Mage",
    "Martial Artist",
    "Thief",
    "Minstrel",
    "Gladiator",
    "Armamentalist",
    "Paladin",
    "Sage",
    "Luminary",
    "Ranger",
];
const CODEC: &str = "name";
const GROUP: &str = "save";

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game()],
        BTreeMap::from([(CODEC.into(), name_codec())]),
        false,
    )
}

/// What a slot holds.
#[derive(Clone, Copy, PartialEq)]
enum SlotKind {
    AdventureLog,
    QuickSave,
}

/// Whether the version and checksums of the slot at `start` are right.
fn is_intact(bytes: &[u8], start: usize) -> bool {
    let slot = &bytes[start..start + SLOT_SIZE];
    slot[VERSION.0..].starts_with(VERSION.1)
        && CHECKSUMS
            .iter()
            .all(|&(stored, first, end)| layout::read_u32(slot, stored) == crc32(&slot[first..end]))
}

/// Whether the slot at `start` holds the header of a slot the game has not written yet: zeros
/// around the version, so its first stored checksum is 0.
fn is_unused(bytes: &[u8], start: usize) -> bool {
    let mut header = [0; 0x14];
    header[VERSION.0 - 0x10..][..VERSION.1.len()].copy_from_slice(VERSION.1);
    bytes[start + 0x10..start + 0x24] == header
}

/// Whether the slot at `start` exists and holds `kind`.
fn holds(bytes: &[u8], start: usize, kind: SlotKind) -> bool {
    bytes[start + EXISTS_FLAG] != 0
        && (bytes[start + QUICK_SAVE_FLAG] != 0) == (kind == SlotKind::QuickSave)
}

/// Whether the slot at `start` is readable and holds `kind`.
fn is_valid(bytes: &[u8], start: usize, kind: SlotKind) -> bool {
    is_intact(bytes, start) && holds(bytes, start, kind)
}

/// One place the edited slot can be read from. `mirror` names the slot that gets the same data.
fn candidate(start: usize, kind: SlotKind, mirror: Option<usize>) -> layout::Candidate {
    layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: DATA_START,
            physical_offset: start + DATA_START,
            length: DATA_LENGTH,
        }],
        predicates: vec![rules::Condition::new(move |bytes| {
            // An unused slot is not damaged. It does not exist, so it is passed over.
            Ok(is_intact(bytes, start) || is_unused(bytes, start))
        })],
        passed_over: Some(rules::Condition::new(move |bytes| {
            Ok(!holds(bytes, start, kind))
        })),
        repairs: mirror
            .map(|other| layout::Repair::Mirror {
                source: start + DATA_START,
                target: other + DATA_START,
                length: DATA_LENGTH,
            })
            .into_iter()
            .collect(),
        ..Default::default()
    }
}

fn game() -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "dragon_quest_ix_save",
        "the save has no valid magic, version, and checksums",
        |bytes| {
            bytes.starts_with(MAGIC)
                && (is_valid(bytes, 0, SlotKind::AdventureLog)
                    || is_valid(bytes, SLOT_SIZE, SlotKind::AdventureLog)
                    || is_valid(bytes, SLOT_SIZE, SlotKind::QuickSave))
        },
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: vec![layout::Group {
            id: GROUP.into(),
            logical_offset: DATA_START,
            logical_length: DATA_LENGTH,
            copies: layout::Copies::Fixed {
                candidates: vec![
                    candidate(SLOT_SIZE, SlotKind::QuickSave, None),
                    candidate(0, SlotKind::AdventureLog, Some(SLOT_SIZE)),
                    candidate(SLOT_SIZE, SlotKind::AdventureLog, Some(0)),
                ],
            },
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::Selected,
            empty: vec![0, 0xff],
            empty_if_no_signature: false,
        }],
    });
    let names = (0..CHARACTER_COUNT).map(|index| {
        let start = character(index) + NAME;
        refuse_blank_name(
            start..start + NAME_BYTES,
            &[0],
            "dragon_quest_ix_name_blank",
        )
    });
    let mut recovery = backed_up_recovery("The save");
    recovery.no_valid = runtime::Failure {
        code: "save_integrity_invalid".into(),
        message: "the save has no valid copy".into(),
    };
    runtime.recovery = Some(recovery);
    let checksums = CHECKSUMS.iter().map(|&(stored, first, end)| {
        rules::Store::new(scalar(stored, Storage::U32Le), move |bytes| {
            Ok(i64::from(crc32(&bytes[first..end])))
        })
    });
    runtime.after_edit = names.chain(checksums).collect();
    let game = GameDefinition {
        description: "Edits gold, mini medals, and each character's name, skill points, levels, \
            and experience. When the save holds a quick save, the edit changes that instead of \
            the adventure log. Names use letters and digits, up to 8. Requires a game-made \
            template."
            .into(),
        fields: fields(),
        padded_sizes: vec![0x4_0000, 0x8_0000],
        runtime,
        ..GameDefinition::new(
            "dragon-quest-ix".into(),
            "Dragon Quest IX: Sentinels of the Starry Skies".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    };
    debug!(
        fields = game.fields.len(),
        "built Dragon Quest IX save schema"
    );
    game
}

fn character(index: usize) -> usize {
    CHARACTERS + index * CHARACTER_LENGTH
}

fn fields() -> Vec<FieldDefinition> {
    let money = |id: &str, label: &str, offset: usize, maximum: i64| {
        catalog_field(id, label, offset, Storage::U32Le).max(maximum)
    };
    let mut fields = vec![
        money("adventure.gold", "Gold in hand", GOLD, GOLD_MAXIMUM),
        money(
            "adventure.bank_gold",
            "Gold in the bank",
            BANK_GOLD,
            BANK_GOLD_MAXIMUM,
        ),
        money(
            "adventure.mini_medals",
            "Mini medals",
            MINI_MEDALS,
            MINI_MEDAL_MAXIMUM,
        ),
    ];
    for field in &mut fields {
        field.behavior.group = Some(GROUP.into());
    }
    fields.extend((0..CHARACTER_COUNT).flat_map(character_fields));
    fields
}

fn character_fields(index: usize) -> Vec<FieldDefinition> {
    let number = index + 1;
    let start = character(index);
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("character_{number}.{id}"),
            &format!("Character {number} {label}"),
            start + offset,
            storage,
        )
    };
    let mut fields = vec![
        name_text(
            field("name", "name", NAME, Storage::Ascii),
            NAME_BYTES as u8,
            NAME_CHARACTERS,
            CODEC,
        ),
        field(
            "skill_points",
            "unspent skill points",
            SKILL_POINTS,
            Storage::U16Le,
        )
        .max(SKILL_POINT_MAXIMUM),
    ];
    for (vocation, name) in VOCATIONS.iter().enumerate() {
        let id = id_part(name);
        // Record index 0 is the Guardian.
        let record = vocation + 1;
        fields.push(
            field(
                &format!("{id}_level"),
                &format!("{name} level"),
                LEVELS + record,
                Storage::U8,
            )
            .min(1)
            .max(LEVEL_MAXIMUM),
        );
        fields.push(
            field(
                &format!("{id}_experience"),
                &format!("{name} experience"),
                EXPERIENCE + 4 * record,
                Storage::U32Le,
            )
            .max(EXPERIENCE_MAXIMUM),
        );
    }
    let exists = rules::Condition::new(move |bytes| {
        Ok(index < usize::from(bytes[STANDBY_COUNT]) + usize::from(bytes[PARTY_COUNT]))
    });
    for field in &mut fields {
        field.behavior.group = Some(GROUP.into());
        field.behavior.present_when = Some(exists.clone());
        field.behavior.editable_when = Some(exists.clone());
    }
    fields
}

fn name_codec() -> TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_BYTES, 0, false, CODEC),
        &glyph_runs(&[
            (8, "0123456789"),
            (18, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (44, "abcdefghijklmnopqrstuvwxyz"),
        ]),
    );
    codec.terminators = vec![0];
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

#[cfg(test)]
mod tests {
    use super::*;

    fn crc(bytes: &[u8]) -> u32 {
        !bytes.iter().fold(!0_u32, |crc, &byte| {
            (0..8).fold(crc ^ u32::from(byte), |crc, _| {
                (crc >> 1) ^ (0xedb8_8320 & (crc & 1).wrapping_neg())
            })
        })
    }

    fn seal(slot: &mut [u8]) {
        for (stored, first, end) in [(0x10, 0x14, 0x24), (0x24, 0x28, 0x84), (0x84, 0x88, 0x6fe4)] {
            let sum = crc(&slot[first..end]);
            slot[stored..stored + 4].copy_from_slice(&sum.to_le_bytes());
        }
    }

    /// A slot with two standby members, a party of one, and nonzero unknown bytes.
    fn slot(quick_save: bool, edits: &[(usize, &[u8])]) -> Vec<u8> {
        let mut slot = vec![0xff; 0x8000];
        slot[0x10..0x6fe4].fill(0x01);
        slot[..16].copy_from_slice(b"DRAGON QUEST IX\0");
        slot[0x14] = u8::from(quick_save);
        slot[0x15] = 1;
        slot[0x18..0x20].copy_from_slice(b"save013\0");
        slot[0x1d94] = 2;
        slot[0x1d99] = 1;
        // Gold, bank gold, and mini medals.
        for offset in [11448, 11452, 11460] {
            slot[offset..offset + 4].fill(0);
        }
        for index in 0..13 {
            let record = 0x88 + index * 0x23c;
            // The 13 experience words.
            slot[record + 28..record + 80].fill(0);
            let name = record + 0x140;
            // "Ab" in the game's characters.
            slot[name..name + 10].copy_from_slice(&[18, 45, 0, 0, 0, 0, 0, 0, 0, 0]);
        }
        for &(offset, bytes) in edits {
            slot[offset..offset + bytes.len()].copy_from_slice(bytes);
        }
        seal(&mut slot);
        slot
    }

    fn file(first: &[u8], second: &[u8]) -> Vec<u8> {
        let mut bytes = [first, second].concat();
        // Only the first slot holds the magic.
        bytes[0x8000..0x8010].fill(0xff);
        bytes
    }

    fn log(edits: &[(usize, &[u8])]) -> Vec<u8> {
        file(&slot(false, edits), &slot(false, edits))
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn values(bytes: &[u8]) -> BTreeMap<String, SaveValue> {
        test_values(schemas, 0, bytes)
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    #[test]
    fn fields_write_their_literal_offsets_in_both_slots() {
        let number = SaveValue::U32;
        for (field, value, offset, stored) in [
            (
                "adventure.gold",
                number(9_999_999),
                11448,
                &[0x7f, 0x96, 0x98, 0][..],
            ),
            (
                "adventure.bank_gold",
                number(1_000_000_000),
                11452,
                &[0, 0xca, 0x9a, 0x3b],
            ),
            (
                "adventure.mini_medals",
                number(9_999_999),
                11460,
                &[0x7f, 0x96, 0x98, 0],
            ),
            (
                "character_1.skill_points",
                number(9999),
                136 + 244,
                &[0x0f, 0x27],
            ),
            ("character_1.warrior_level", number(99), 136 + 3, &[99]),
            ("character_1.ranger_level", number(98), 136 + 14, &[98]),
            (
                "character_1.warrior_experience",
                number(9_999_999),
                136 + 32,
                &[0x7f, 0x96, 0x98, 0],
            ),
            (
                "character_3.ranger_experience",
                number(1),
                136 + 2 * 572 + 76,
                &[1, 0, 0, 0],
            ),
            (
                "character_3.paladin_level",
                number(7),
                136 + 2 * 572 + 11,
                &[7],
            ),
            (
                "character_1.name",
                text("Zz09"),
                136 + 320,
                &[43, 69, 8, 17, 0, 0, 0, 0, 0, 0],
            ),
        ] {
            let after = run(&log(&[]), &[(field, value.clone())]).unwrap();
            assert_eq!(after, log(&[(offset, stored)]), "{field}");
            assert_eq!(values(&after)[field], value, "{field}");
        }
    }

    #[test]
    fn current_values_change_nothing_and_only_existing_characters_show() {
        let save = log(&[(136 + 320, &[0x80, 45])]);
        let values = values(&save);
        // Three money fields and three characters of 26 fields.
        assert_eq!(values.len(), 3 + 3 * 26);
        assert_eq!(values["character_1.name"], text("\u{fffd}b"));
        assert_eq!(values["character_2.name"], text("Ab"));
        let unchanged: Vec<_> = values
            .iter()
            .filter(|(id, _)| *id != "character_1.name")
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&save, &unchanged).unwrap(), save);
        assert_eq!(
            test_error_code(run(&save, &[("character_4.name", text("Q"))])),
            "save_field_unknown"
        );
        // A stored value above its limit does not block another edit.
        let above = log(&[(11452, &[0xff; 4])]);
        let after = run(&above, &[("adventure.gold", SaveValue::U32(1))]).unwrap();
        assert_eq!(after, log(&[(11452, &[0xff; 4]), (11448, &[1, 0, 0, 0])]));
    }

    #[test]
    fn limits_are_enforced() {
        for (field, value) in [
            ("adventure.gold", 10_000_000),
            ("adventure.bank_gold", 1_000_000_001),
            ("adventure.mini_medals", 10_000_000),
            ("character_1.skill_points", 10_000),
            ("character_1.mage_level", 0),
            ("character_1.mage_level", 100),
            ("character_1.mage_experience", 10_000_000),
        ] {
            assert_eq!(
                test_error_code(run(&log(&[]), &[(field, SaveValue::U32(value))])),
                "save_value_range",
                "{field} {value}"
            );
        }
        for (name, code) in [
            ("", "dragon_quest_ix_name_blank"),
            ("Ninechars", "save_name_length"),
            ("A b", "save_name_charset"),
        ] {
            assert_eq!(
                test_error_code(run(&log(&[]), &[("character_1.name", text(name))])),
                code,
                "{name}"
            );
        }
    }

    #[test]
    fn a_quick_save_is_edited_and_the_log_stays() {
        let save = file(&slot(false, &[]), &slot(true, &[(11448, &[5, 0, 0, 0])]));
        assert_eq!(values(&save)["adventure.gold"], SaveValue::U32(5));
        let after = run(&save, &[("adventure.gold", SaveValue::U32(6))]).unwrap();
        let expected = file(&slot(false, &[]), &slot(true, &[(11448, &[6, 0, 0, 0])]));
        assert_eq!(after, expected);
    }

    #[test]
    fn only_a_damaged_slot_is_reported() {
        let warnings = |bytes: &[u8]| {
            let (handler, identity) = test_handler(schemas, 0);
            handler
                .parse(&test_input(bytes), &identity)
                .unwrap()
                .warnings
        };
        let quick = file(&slot(false, &[]), &slot(true, &[]));
        // The empty header of a slot the game has not written yet.
        let mut unused = slot(false, &[]);
        unused[0x10..0x24].fill(0);
        unused[0x18..0x20].copy_from_slice(b"save013\0");
        let quick_only = file(&unused, &slot(true, &[]));
        let log_only = file(&slot(false, &[]), &unused);
        for save in [log(&[]), quick.clone(), quick_only.clone(), log_only] {
            assert_eq!(warnings(&save), Vec::<String>::new());
        }
        let mut not_empty = quick_only;
        not_empty[0x20] = 1;
        assert_eq!(
            warnings(&not_empty),
            ["The save has a damaged copy. The other copy is used."]
        );
        for mut save in [log(&[]), quick] {
            save[0x8200] ^= 1;
            assert_eq!(
                warnings(&save),
                ["The save has a damaged copy. The other copy is used."]
            );
        }
    }

    #[test]
    fn a_damaged_slot_is_replaced_by_the_intact_one() {
        for damaged in [0x200, 0x8200] {
            let mut save = log(&[]);
            save[damaged] ^= 1;
            let after = run(&save, &[("adventure.gold", SaveValue::U32(6))]).unwrap();
            assert_eq!(after, log(&[(11448, &[6, 0, 0, 0])]), "{damaged:#x}");
        }
    }

    #[test]
    fn padded_dumps_keep_their_tail() {
        for size in [0x4_0000, 0x8_0000] {
            let mut save = log(&[]);
            save.resize(size, 0xff);
            let after = run(&save, &[("adventure.gold", SaveValue::U32(6))]).unwrap();
            assert_eq!(after[..0x1_0000], log(&[(11448, &[6, 0, 0, 0])]));
            assert!(after[0x1_0000..].iter().all(|&byte| byte == 0xff));
        }
    }

    #[test]
    fn rejects_other_files() {
        let mut both = log(&[]);
        both[0x200] ^= 1;
        both[0x8200] ^= 1;
        let mut magic = log(&[]);
        magic[0] = 0;
        let version = log(&[(0x18, b"save011\0")]);
        let erased = log(&[(0x15, &[0])]);
        // A save that no slot can be read from fails the layout first.
        for (name, bytes, code) in [
            ("checksums", both, "save_integrity_invalid"),
            ("magic", magic, "dragon_quest_ix_save"),
            ("version", version, "save_integrity_invalid"),
            ("empty", erased, "save_integrity_invalid"),
            ("zeros", vec![0x00; 0x1_0000], "save_integrity_invalid"),
            ("ones", vec![0xff; 0x1_0000], "save_integrity_invalid"),
            ("a5", vec![0xa5; 0x1_0000], "save_integrity_invalid"),
        ] {
            assert_eq!(test_error_code(run(&bytes, &[])), code, "{name}");
        }
        for size in [0xffff, 0x1_0001] {
            let mut bytes = log(&[]);
            bytes.resize(size, 0);
            assert!(run(&bytes, &[]).is_err(), "size {size}");
        }
    }
}
