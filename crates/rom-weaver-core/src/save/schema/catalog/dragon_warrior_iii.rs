use super::super::rules::{Condition, Store};
use super::dragon_warrior_log::{
    FILE_SIZE, Log, LogBook, NAME_LENGTH, SLOTS, name_codec, points_within_maximum,
};
use super::*;

// Save, load, and checksum routines (sub_B2CD0, _b7_sD_save_data) and the RAM labels:
// https://github.com/zeromus/DragonWarrior3/tree/b35d5fd2046c33254f4387aa92bd3bce730f6c97/disassembly
// Character codes: https://datacrystal.tcrf.net/wiki/Dragon_Warrior_III_(NES)/TBL

const BASE: usize = 0x00d6;
const STRIDE: usize = 0x315;
const CHECKSUMMED: usize = 0x313;
const CHARACTERS: usize = 12;
const GOLD: usize = 0x234;
// Bit `n` is set while character `n` is on the roster.
const ROSTER: usize = 0x237;
const VAULT_GOLD: usize = 0x2c9;

// Each character value is an array with one entry per roster position.
const LEVEL: usize = 0x00;
const HIT_POINTS: usize = 0x54;
const MAX_HIT_POINTS: usize = 0x6c;
const MAGIC_POINTS: usize = 0x84;
const MAX_MAGIC_POINTS: usize = 0x9c;
const STATUS: usize = 0xb4;
const EXPERIENCE: usize = 0xcc;
const NAME: usize = 0x114;
const ALIVE: u8 = 0x80;
const STATS: [(&str, &str, usize); 5] = [
    ("strength", "strength", 0x0c),
    ("agility", "agility", 0x18),
    ("intelligence", "intelligence", 0x24),
    ("luck", "luck", 0x30),
    ("vitality", "vitality", 0x3c),
];
const SPACE: u32 = 0x50;

const BOOK: LogBook = LogBook {
    owners: [0x0a15, 0x0a22],
    log,
    is_used,
};

fn slot_base(slot: usize) -> usize {
    BASE + slot * STRIDE
}

fn log(slot: usize) -> Log {
    let data = slot_base(slot);
    Log {
        data,
        length: CHECKSUMMED,
        checksum: data + CHECKSUMMED,
    }
}

// The game treats a log whose first byte, the hero's level, is zero as empty.
fn is_used(bytes: &[u8], slot: usize) -> bool {
    bytes[slot_base(slot)] != 0 && log(slot).is_intact(bytes)
}

fn is_on_roster(bytes: &[u8], slot: usize, index: usize) -> bool {
    let roster = &bytes[slot_base(slot) + ROSTER..][..2];
    u16::from_le_bytes([roster[0], roster[1]]) & (1 << index) != 0
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let base = slot_base(slot);
    let (group, title) = match index {
        0 => ("hero".to_string(), "Hero".to_string()),
        _ => (
            format!("character_{}", index + 1),
            format!("Character {}", index + 1),
        ),
    };
    let field = |name: &str, label: &str, at: (usize, Storage)| {
        let mut field = BOOK.field(slot, (&group, name), &format!("{title} {label}"), at);
        field.behavior.present_when = Some(Condition::new(move |bytes| {
            Ok(is_used(bytes, slot) && is_on_roster(bytes, slot, index))
        }));
        field
    };
    let word = |name: &str, label: &str, array: usize, min: i64| {
        field(name, label, (base + array + index * 2, Storage::U16Le))
            .min(min)
            .max(999)
    };
    let byte = |name: &str, label: &str, array: usize| {
        field(name, label, (base + array + index, Storage::U8)).min(0)
    };

    let mut current = word("current_hp", "current HP", HIT_POINTS, 1)
        .description("Read-only while the character is dead.".into());
    let status = base + STATUS + index * 2 + 1;
    current.behavior.editable_when =
        Some(Condition::new(move |bytes| Ok(bytes[status] & ALIVE != 0)));
    let name_at = base + NAME + index * usize::from(NAME_LENGTH);
    let mut fields = vec![
        name_text(
            field("name", "name", (name_at, Storage::Ascii)),
            NAME_LENGTH,
            NAME_LENGTH,
            "name",
        ),
        byte("level", "level", LEVEL).min(1).max(99),
        field(
            "experience",
            "experience",
            (base + EXPERIENCE + index * 3, Storage::U24Le),
        )
        .min(0)
        .max(9_999_999),
        current,
        word("max_hp", "maximum HP", MAX_HIT_POINTS, 1),
        word("current_mp", "current MP", MAGIC_POINTS, 0),
        word("max_mp", "maximum MP", MAX_MAGIC_POINTS, 0),
    ];
    fields.extend(STATS.map(|(name, label, array)| byte(name, label, array).max(255)));
    fields
}

fn character_stores(slot: usize, index: usize) -> [Store; 3] {
    let base = slot_base(slot);
    let word = base + index * 2;
    let name = base + NAME + index * usize::from(NAME_LENGTH);
    [
        points_within_maximum(word + HIT_POINTS, word + MAX_HIT_POINTS),
        points_within_maximum(word + MAGIC_POINTS, word + MAX_MAGIC_POINTS),
        refuse_blank_name(
            name..name + usize::from(NAME_LENGTH),
            &[0, SPACE as u8],
            "dragon_warrior_name_blank",
        ),
    ]
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let base = slot_base(slot);
    let mut fields = vec![
        BOOK.field(
            slot,
            ("party", "gold"),
            "Gold",
            (base + GOLD, Storage::U24Le),
        )
        .min(0)
        .max(99_999),
        BOOK.field(
            slot,
            ("party", "vault_gold_thousands"),
            "Vault gold (thousands)",
            (base + VAULT_GOLD, Storage::U8),
        )
        .min(0)
        .max(255),
    ];
    fields.extend((0..CHARACTERS).flat_map(|index| character_fields(slot, index)));
    fields
}

fn game() -> GameDefinition {
    let edits = (0..SLOTS)
        .flat_map(|slot| (0..CHARACTERS).map(move |index| (slot, index)))
        .flat_map(|(slot, index)| character_stores(slot, index))
        .collect();
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits gold and roster characters in the three adventure logs of the USA \
            cartridge save and repairs their checksums. Items, spells, and classes are not edited."
            .into(),
        runtime: BOOK.runtime(
            "dragon_warrior_iii_save",
            "this is not a USA Dragon Warrior III save with a used adventure log",
            edits,
        ),
        ..GameDefinition::new(
            "dragon-warrior-iii-nes".into(),
            "Dragon Warrior III (USA)".into(),
            "nes".into(),
            FILE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game()],
        BTreeMap::from([("name".to_string(), name_codec(SPACE))]),
        false,
    )
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::dragon_warrior_log::tests::source_crc;
    use super::*;

    const LOGS: [usize; 3] = [0x00d6, 0x03eb, 0x0700];

    fn seal(bytes: &mut [u8], slot: usize) {
        let crc = source_crc(&bytes[LOGS[slot]..][..0x313]);
        bytes[LOGS[slot] + 0x313..][..2].copy_from_slice(&crc);
    }

    // Logs 1 and 2 are used. Each has a hero and a second character named "Ab".
    pub(in super::super) fn fixture() -> Vec<u8> {
        let mut bytes = vec![0; 8192];
        bytes[0x0a15..0x0a22].copy_from_slice(b"MANABU YAMANA");
        bytes[0x0a22..0x0a2f].copy_from_slice(b"MANABU YAMANA");
        for (slot, &base) in LOGS.iter().enumerate().take(2) {
            bytes[base + 0x237] = 0x03;
            bytes[base + 0x312] = slot as u8;
            for index in 0..2 {
                bytes[base + index] = 5;
                bytes[base + 0x54 + index * 2] = 20;
                bytes[base + 0x6c + index * 2] = 30;
                bytes[base + 0xb4 + index * 2..][..2].copy_from_slice(&[0x80, 0x80]);
                bytes[base + 0x114 + index * 8..][..2].copy_from_slice(&[0x25, 0x0c]);
            }
            seal(&mut bytes, slot);
        }
        bytes
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        test_input(bytes)
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &input(bytes), edits)
    }

    fn fields(bytes: &[u8]) -> Vec<SaveField> {
        let (handler, identity) = test_handler(schemas, 0);
        handler.parse(&input(bytes), &identity).unwrap().fields
    }

    fn field(bytes: &[u8], id: &str) -> SaveField {
        fields(bytes).into_iter().find(|f| f.id == id).unwrap()
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    fn recognized(bytes: &[u8]) -> bool {
        let (handler, _) = test_handler(schemas, 0);
        matches!(
            handler.recognize(&input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    // `(group.name, offset in the log, width, minimum, maximum)`
    const NUMBERS: [(&str, usize, usize, u32, u32); 19] = [
        ("party.gold", 0x234, 3, 0, 99_999),
        ("party.vault_gold_thousands", 0x2c9, 1, 0, 255),
        ("hero.level", 0x00, 1, 1, 99),
        ("hero.strength", 0x0c, 1, 0, 255),
        ("hero.agility", 0x18, 1, 0, 255),
        ("hero.intelligence", 0x24, 1, 0, 255),
        ("hero.luck", 0x30, 1, 0, 255),
        ("hero.vitality", 0x3c, 1, 0, 255),
        ("hero.current_hp", 0x54, 2, 1, 30),
        ("hero.max_hp", 0x6c, 2, 20, 999),
        ("hero.current_mp", 0x84, 2, 0, 0),
        ("hero.max_mp", 0x9c, 2, 0, 999),
        ("hero.experience", 0xcc, 3, 0, 9_999_999),
        ("character_2.level", 0x01, 1, 1, 99),
        ("character_2.vitality", 0x3d, 1, 0, 255),
        ("character_2.current_hp", 0x56, 2, 1, 30),
        ("character_2.max_hp", 0x6e, 2, 20, 999),
        ("character_2.max_mp", 0x9e, 2, 0, 999),
        ("character_2.experience", 0xcf, 3, 0, 9_999_999),
    ];

    #[test]
    fn every_number_writes_its_source_bytes_and_reseals_only_its_log() {
        let original = fixture();
        for slot in 0..2 {
            for (name, offset, width, min, max) in NUMBERS {
                let id = format!("slot_{}.{name}", slot + 1);
                for value in [min, max] {
                    let edited = run(&original, &[(&id, number(value))]).unwrap();
                    let mut expected = original.clone();
                    expected[LOGS[slot] + offset..][..width]
                        .copy_from_slice(&value.to_le_bytes()[..width]);
                    seal(&mut expected, slot);
                    assert_eq!(
                        changed_offsets(&expected, &edited),
                        [] as [usize; 0],
                        "{id} {value}"
                    );
                    assert_eq!(field(&edited, &id).value, number(value), "{id}");
                }
                if let Some(low) = min.checked_sub(1) {
                    assert!(run(&original, &[(&id, number(low))]).is_err(), "{id}");
                }
                assert!(run(&original, &[(&id, number(max + 1))]).is_err(), "{id}");
            }
        }
    }

    #[test]
    fn limits_and_the_maximum_rule_report_their_own_codes() {
        let original = fixture();
        for (id, value, code) in [
            ("slot_1.party.gold", 100_000, "save_value_range"),
            ("slot_1.hero.level", 100, "save_value_range"),
            ("slot_1.hero.max_hp", 1000, "save_value_range"),
            (
                "slot_1.hero.current_hp",
                31,
                "dragon_warrior_current_above_maximum",
            ),
            (
                "slot_1.character_2.current_mp",
                1,
                "dragon_warrior_current_above_maximum",
            ),
        ] {
            let result = run(&original, &[(id, number(value))]);
            assert_eq!(test_error_code(result), code, "{id}");
        }
        let both = [
            ("slot_1.hero.current_mp", number(9)),
            ("slot_1.hero.max_mp", number(9)),
        ];
        assert!(run(&original, &both).is_ok());
    }

    #[test]
    fn names_are_stored_in_the_game_codes_and_cannot_be_blank() {
        let original = fixture();
        let id = "slot_2.character_2.name";
        assert_eq!(field(&original, id).value, text("Ab"));
        let edited = run(&original, &[(id, text("Zz 09a"))]).unwrap();
        let at = 0x03eb + 0x11c;
        assert_eq!(
            edited[at..at + 8],
            [0x3e, 0x24, 0x50, 0x01, 0x0a, 0x0b, 0, 0]
        );
        assert_eq!(field(&edited, id).value, text("Zz 09a"));
        for (name, code) in [
            ("", "dragon_warrior_name_blank"),
            (" ", "dragon_warrior_name_blank"),
            ("ABCDEFGHI", "save_name_length"),
            ("A?", "save_name_charset"),
        ] {
            let result = run(&original, &[(id, text(name))]);
            assert_eq!(test_error_code(result), code, "{name:?}");
        }
    }

    #[test]
    fn dead_and_unregistered_characters_are_protected() {
        let mut bytes = fixture();
        bytes[0x00d6 + 0xb7] = 0;
        seal(&mut bytes, 0);
        let id = "slot_1.character_2.current_hp";
        assert!(!field(&bytes, id).editable);
        let code = test_error_code(run(&bytes, &[(id, number(5))]));
        assert_eq!(code, "save_field_read_only");
        assert!(field(&bytes, "slot_1.hero.current_hp").editable);

        bytes[0x00d6 + 0x237] = 0x01;
        seal(&mut bytes, 0);
        let ids: Vec<_> = fields(&bytes).into_iter().map(|f| f.id).collect();
        assert!(ids.iter().any(|id| id == "slot_1.hero.name"));
        assert!(!ids.iter().any(|id| id.starts_with("slot_1.character_")));
        assert_eq!(ids.len(), 2 + 12 + 2 + 2 * 12);
    }

    #[test]
    fn empty_and_damaged_logs_show_no_fields_and_stay_unchanged() {
        let mut damaged = fixture();
        damaged[0x03eb + 0x20] ^= 1;
        let mut empty = fixture();
        empty[0x03eb] = 0;
        seal(&mut empty, 1);
        for bytes in [damaged, empty] {
            assert!(fields(&bytes).iter().all(|f| !f.id.starts_with("slot_2.")));
            let edited = run(&bytes, &[("slot_1.party.gold", number(7))]).unwrap();
            assert_eq!(edited[0x03eb..], bytes[0x03eb..]);
            let gone = run(&bytes, &[("slot_2.party.gold", number(7))]);
            assert_eq!(test_error_code(gone), "save_field_unknown");
        }
        assert!(
            fields(&fixture())
                .iter()
                .all(|f| !f.id.starts_with("slot_3."))
        );
    }

    #[test]
    fn no_op_edits_keep_every_byte() {
        let original = fixture();
        let current: Vec<_> = fields(&original)
            .into_iter()
            .filter(|f| f.editable)
            .map(|f| (f.id, f.value))
            .collect();
        let edits: Vec<_> = current
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&original, &[]).unwrap(), original);
        assert_current_values_keep_bytes(run, &original, &edits, ("slot_1.party.gold", number(7)));
    }

    #[test]
    fn recognition_needs_an_owner_string_and_an_intact_used_log() {
        let original = fixture();
        assert!(recognized(&original));
        for at in [0x0a15, 0x0a22] {
            let mut one_string = original.clone();
            one_string[at] = 0;
            assert!(recognized(&one_string), "{at:x}");
        }
        let mut no_string = original.clone();
        no_string[0x0a15] = 0;
        no_string[0x0a22] = 0;
        let mut no_intact_log = original.clone();
        no_intact_log[LOGS[0] + 0x313] ^= 1;
        no_intact_log[LOGS[1] + 0x313] ^= 1;
        for bytes in [
            no_string,
            no_intact_log,
            vec![0; 8192],
            vec![0xa5; 8192],
            vec![0xff; 8192],
            original[..8191].to_vec(),
            super::super::dragon_warrior_iv::tests::fixture(),
        ] {
            assert!(!recognized(&bytes));
            assert!(run(&bytes, &[("slot_1.party.gold", number(5))]).is_err());
        }
    }
}
