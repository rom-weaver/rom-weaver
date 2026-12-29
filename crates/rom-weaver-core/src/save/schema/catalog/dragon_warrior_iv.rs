use super::super::rules::{Condition, Store};
use super::dragon_warrior_log::{
    FILE_SIZE, Log, LogBook, NAME_LENGTH, SLOTS, name_codec, points_within_maximum,
};
use super::*;

// Log, checksum, and signature routines, gold, medals, casino coins, and level and stat caps:
// https://github.com/JEschete/DW4_Disassembly/tree/bbcf840d2bc725d920c9690d966cda2166a167b9
// Character record and codes: https://datacrystal.tcrf.net/wiki/Dragon_Warrior_IV_(NES)/RAM_map

const BASE: usize = 0x02ef;
const STRIDE: usize = 752;
// The CRC comes first, then a copy of the working save.
const DATA: usize = 2;
const CHARACTER_SIZE: usize = 30;
const GOLD: usize = 0x156;
const HERO_NAME: usize = 0x15c;
const VAULT_GOLD: usize = 0x25a;
const SMALL_MEDALS: usize = 0x2a1;
const CASINO_COINS: usize = 0x2ac;

const STATUS: usize = 0x00;
const ALIVE: u8 = 0x80;
const HIT_POINTS: usize = 0x01;
const MAGIC_POINTS: usize = 0x03;
const LEVEL: usize = 0x05;
const MAX_HIT_POINTS: usize = 0x0c;
const MAX_MAGIC_POINTS: usize = 0x0e;
const EXPERIENCE: usize = 0x10;
const STATS: [(&str, &str, usize); 5] = [
    ("strength", "strength", 0x06),
    ("agility", "agility", 0x07),
    ("vitality", "vitality", 0x08),
    ("intelligence", "intelligence", 0x09),
    ("luck", "luck", 0x0a),
];
// In record order.
const CHARACTERS: [&str; 8] = [
    "Hero", "Cristo", "Nara", "Mara", "Brey", "Taloon", "Ragnar", "Alena",
];
const SPACE: u32 = 0x00;

const BOOK: LogBook = LogBook {
    owners: [0x0bbf, 0x0bcc],
    log,
    is_used,
};

fn slot_base(slot: usize) -> usize {
    BASE + slot * STRIDE
}

fn log(slot: usize) -> Log {
    Log {
        data: slot_base(slot) + DATA,
        length: STRIDE - DATA,
        checksum: slot_base(slot),
    }
}

// The game fills an erased log with 0x4B, which fails the CRC.
fn is_used(bytes: &[u8], slot: usize) -> bool {
    log(slot).is_intact(bytes)
}

fn record(slot: usize, index: usize) -> usize {
    slot_base(slot) + DATA + index * CHARACTER_SIZE
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let base = record(slot, index);
    let title = CHARACTERS[index];
    let group = id_part(title);
    // A character who has never joined has no maximum HP.
    let field = |name: &str, label: &str, offset: usize, storage: Storage| {
        let mut field = BOOK.field(
            slot,
            (&group, name),
            &format!("{title} {label}"),
            (base + offset, storage),
        );
        field.behavior.present_when = Some(Condition::new(move |bytes| {
            let maximum = &bytes[base + MAX_HIT_POINTS..][..2];
            Ok(is_used(bytes, slot) && maximum != [0, 0])
        }));
        field
    };
    let word = |name: &str, label: &str, offset: usize, min: i64| {
        field(name, label, offset, Storage::U16Le).min(min).max(999)
    };

    let mut current = word("current_hp", "current HP", HIT_POINTS, 1)
        .description("Read-only while the character is dead.".into());
    current.behavior.editable_when = Some(Condition::new(move |bytes| {
        Ok(bytes[base + STATUS] & ALIVE != 0)
    }));
    let mut fields = vec![
        field("level", "level", LEVEL, Storage::U8).min(1).max(99),
        field("experience", "experience", EXPERIENCE, Storage::U24Le)
            .min(0)
            .max(9_999_999),
        current,
        word("max_hp", "maximum HP", MAX_HIT_POINTS, 1),
        word("current_mp", "current MP", MAGIC_POINTS, 0),
        word("max_mp", "maximum MP", MAX_MAGIC_POINTS, 0),
    ];
    fields.extend(
        STATS.map(|(name, label, offset)| field(name, label, offset, Storage::U8).min(0).max(255)),
    );
    fields
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let data = slot_base(slot) + DATA;
    let number = |name: (&str, &str), label: &str, at: (usize, Storage), max: i64| {
        BOOK.field(slot, name, label, (data + at.0, at.1))
            .min(0)
            .max(max)
    };
    let mut fields = vec![
        name_text(
            BOOK.field(
                slot,
                ("hero", "name"),
                "Hero name",
                (data + HERO_NAME, Storage::Ascii),
            ),
            NAME_LENGTH,
            NAME_LENGTH,
            "name",
        ),
        number(("party", "gold"), "Gold", (GOLD, Storage::U24Le), 99_999),
        number(
            ("party", "vault_gold_thousands"),
            "Vault gold (thousands)",
            (VAULT_GOLD, Storage::U16Le),
            999,
        ),
        number(
            ("party", "casino_coins"),
            "Casino coins",
            (CASINO_COINS, Storage::U24Le),
            999_999,
        ),
        number(
            ("party", "small_medals"),
            "Small medals",
            (SMALL_MEDALS, Storage::U8),
            255,
        ),
    ];
    fields.extend((0..CHARACTERS.len()).flat_map(|index| character_fields(slot, index)));
    fields
}

fn slot_stores(slot: usize) -> Vec<Store> {
    let name = slot_base(slot) + DATA + HERO_NAME;
    let mut stores = vec![refuse_blank_name(
        name..name + usize::from(NAME_LENGTH),
        &[SPACE as u8],
        "dragon_warrior_name_blank",
    )];
    for index in 0..CHARACTERS.len() {
        let base = record(slot, index);
        stores.push(points_within_maximum(
            base + HIT_POINTS,
            base + MAX_HIT_POINTS,
        ));
        stores.push(points_within_maximum(
            base + MAGIC_POINTS,
            base + MAX_MAGIC_POINTS,
        ));
    }
    stores
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits the hero's name, gold, vault gold, casino coins, small medals, and \
            each character's level, experience, HP, MP, and five stats in the three adventure \
            logs of the USA cartridge save, and repairs their checksums. Items and spells are \
            not edited."
            .into(),
        runtime: BOOK.runtime(
            "dragon_warrior_iv_save",
            "this is not a USA Dragon Warrior IV save with a used adventure log",
            (0..SLOTS).flat_map(slot_stores).collect(),
        ),
        ..GameDefinition::new(
            "dragon-warrior-iv-nes".into(),
            "Dragon Warrior IV (USA)".into(),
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

    const LOGS: [usize; 3] = [0x02ef, 0x05df, 0x08cf];

    fn seal(bytes: &mut [u8], slot: usize) {
        let crc = source_crc(&bytes[LOGS[slot] + 2..][..750]);
        bytes[LOGS[slot]..][..2].copy_from_slice(&crc);
    }

    // Logs 1 and 2 are used and log 3 is erased. The Hero and Alena have joined.
    pub(in super::super) fn fixture() -> Vec<u8> {
        let mut bytes = vec![0; 8192];
        bytes[0x0bbf..0x0bcc].copy_from_slice(b"MANABU YAMANA");
        bytes[0x0bcc..0x0bd9].copy_from_slice(b"MANABU YAMANA");
        bytes[LOGS[2]..][..752].fill(0x4b);
        for slot in 0..2 {
            for index in [0, 7] {
                let at = LOGS[slot] + 2 + index * 30;
                bytes[at] = 0x80;
                bytes[at + 1] = 20;
                bytes[at + 5] = 5;
                bytes[at + 0x0c] = 30;
            }
            bytes[LOGS[slot] + 2 + 0x15c..][..2].copy_from_slice(&[0x25, 0x0c]);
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
    const NUMBERS: [(&str, usize, usize, u32, u32); 17] = [
        ("party.gold", 0x158, 3, 0, 99_999),
        ("party.vault_gold_thousands", 0x25c, 2, 0, 999),
        ("party.small_medals", 0x2a3, 1, 0, 255),
        ("party.casino_coins", 0x2ae, 3, 0, 999_999),
        ("hero.level", 0x07, 1, 1, 99),
        ("hero.strength", 0x08, 1, 0, 255),
        ("hero.agility", 0x09, 1, 0, 255),
        ("hero.vitality", 0x0a, 1, 0, 255),
        ("hero.intelligence", 0x0b, 1, 0, 255),
        ("hero.luck", 0x0c, 1, 0, 255),
        ("hero.current_hp", 0x03, 2, 1, 30),
        ("hero.max_hp", 0x0e, 2, 20, 999),
        ("hero.max_mp", 0x10, 2, 0, 999),
        ("hero.experience", 0x12, 3, 0, 9_999_999),
        ("alena.level", 0xd9, 1, 1, 99),
        ("alena.max_hp", 0xe0, 2, 20, 999),
        ("alena.experience", 0xe4, 3, 0, 9_999_999),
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
    fn current_points_cannot_pass_their_maximum() {
        let original = fixture();
        for (id, value) in [
            ("slot_1.alena.current_hp", 31),
            ("slot_2.hero.current_mp", 1),
        ] {
            let code = test_error_code(run(&original, &[(id, number(value))]));
            assert_eq!(code, "dragon_warrior_current_above_maximum", "{id}");
        }
        let both = [
            ("slot_1.hero.current_mp", number(9)),
            ("slot_1.hero.max_mp", number(9)),
        ];
        let edited = run(&original, &both).unwrap();
        assert_eq!([edited[0x2f4], edited[0x2ff]], [9, 9]);
    }

    #[test]
    fn the_hero_name_uses_the_game_codes_and_cannot_be_blank() {
        let original = fixture();
        let id = "slot_2.hero.name";
        assert_eq!(field(&original, id).value, text("Ab"));
        let edited = run(&original, &[(id, text("Zz 09a"))]).unwrap();
        let at = 0x05df + 0x15e;
        assert_eq!(
            edited[at..at + 8],
            [0x3e, 0x24, 0x00, 0x01, 0x0a, 0x0b, 0, 0]
        );
        assert_eq!(field(&edited, id).value, text("Zz 09a"));
        for (name, code) in [
            ("", "dragon_warrior_name_blank"),
            ("ABCDEFGHI", "save_name_length"),
            ("A?", "save_name_charset"),
        ] {
            let result = run(&original, &[(id, text(name))]);
            assert_eq!(test_error_code(result), code, "{name:?}");
        }
    }

    #[test]
    fn dead_and_absent_characters_are_protected() {
        let mut bytes = fixture();
        bytes[0x02ef + 2 + 7 * 30] = 0;
        seal(&mut bytes, 0);
        let id = "slot_1.alena.current_hp";
        assert!(!field(&bytes, id).editable);
        let code = test_error_code(run(&bytes, &[(id, number(5))]));
        assert_eq!(code, "save_field_read_only");
        assert!(field(&bytes, "slot_1.hero.current_hp").editable);
        assert!(fields(&bytes).iter().all(|f| !f.id.contains(".cristo.")));
        assert_eq!(fields(&bytes).len(), 2 * (5 + 2 * 11));
    }

    #[test]
    fn erased_and_damaged_logs_show_no_fields_and_stay_unchanged() {
        let mut bytes = fixture();
        bytes[0x05df + 0x20] ^= 1;
        assert!(fields(&bytes).iter().all(|f| f.id.starts_with("slot_1.")));
        let edited = run(&bytes, &[("slot_1.party.gold", number(7))]).unwrap();
        assert_eq!(edited[0x05df..], bytes[0x05df..]);
        for id in ["slot_2.party.gold", "slot_3.party.gold"] {
            let gone = run(&bytes, &[(id, number(7))]);
            assert_eq!(test_error_code(gone), "save_field_unknown", "{id}");
        }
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
    fn recognition_needs_an_owner_string_and_an_intact_log() {
        let original = fixture();
        assert!(recognized(&original));
        for at in [0x0bbf, 0x0bcc] {
            let mut one_string = original.clone();
            one_string[at] = 0;
            assert!(recognized(&one_string), "{at:x}");
        }
        let mut no_string = original.clone();
        no_string[0x0bbf] = 0;
        no_string[0x0bcc] = 0;
        let mut no_intact_log = original.clone();
        no_intact_log[LOGS[0]] ^= 1;
        no_intact_log[LOGS[1]] ^= 1;
        for bytes in [
            no_string,
            no_intact_log,
            vec![0; 8192],
            vec![0xa5; 8192],
            vec![0xff; 8192],
            original[..8191].to_vec(),
            super::super::dragon_warrior_iii::tests::fixture(),
        ] {
            assert!(!recognized(&bytes));
            assert!(run(&bytes, &[("slot_1.party.gold", number(5))]).is_err());
        }
    }
}
