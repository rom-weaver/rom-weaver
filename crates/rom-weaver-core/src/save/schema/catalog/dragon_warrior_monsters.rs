use super::*;

// jbperr documented the checksum routine, record offsets, and character codes.
// Only facts are used:
// https://github.com/jbperr/DWM_RE/blob/d39d073d3127ed4c06bc5bd3989ef9f8adb44d58/index.md
// https://github.com/jbperr/DWM_RE/blob/d39d073d3127ed4c06bc5bd3989ef9f8adb44d58/Encoding_Tables/characters.json
const SAVE_SIZE: usize = 0x2000;
const CHECKSUM: usize = 0;
const CHECKSUM_SEED: u16 = 0x4638;
const CHECKED_FROM: usize = 2;
/// The byte that ends the four-character name of the player.
const PLAYER_NAME_END: usize = 384;
const GOLD: usize = 389;
const BANK_GOLD: usize = 392;
const PARTY_COUNT: usize = 455;
const PARTY_SIZE: u8 = 3;

const MONSTERS: usize = 20;
const FIRST_MONSTER: usize = 507;
const MONSTER_SIZE: usize = 149;
/// The status byte that starts a record: 0 bred, 1 farm, 2 party.
const BRED: u8 = 0;
const NAME: usize = 1;
const NAME_LENGTH: usize = 4;
const NAME_PADDING: usize = 5;
const LEVEL: usize = 75;
const MAX_LEVEL: usize = 76;
const EXPERIENCE: usize = 77;
const HP: usize = 80;
const MAX_HP: usize = 82;
const MP: usize = 84;
const MAX_MP: usize = 86;

const END: u8 = 0xf0;
const NAME_CODEC: &str = "dragon-warrior-monsters-name";
const MAX_GOLD: i64 = 99_999;
const MAX_EXPERIENCE: i64 = 9_999_999;
const MAX_STAT: i64 = 999;
const LEVEL_CAP: i64 = 99;

/// `(id, label, offset, minimum, maximum)` of each two-byte stat.
const STATS: [(&str, &str, usize, i64, i64); 9] = [
    ("hp", "HP", HP, 0, MAX_STAT),
    ("max_hp", "maximum HP", MAX_HP, 1, MAX_STAT),
    ("mp", "MP", MP, 0, MAX_STAT),
    ("max_mp", "maximum MP", MAX_MP, 0, MAX_STAT),
    ("attack", "attack", 88, 0, MAX_STAT),
    ("defense", "defense", 90, 0, MAX_STAT),
    ("agility", "agility", 92, 0, MAX_STAT),
    ("intelligence", "intelligence", 94, 0, MAX_STAT),
    ("wildness", "wildness", 96, 0, 255),
];

fn checksum(bytes: &[u8]) -> u16 {
    bytes[CHECKED_FROM..SAVE_SIZE]
        .iter()
        .fold(CHECKSUM_SEED, |sum, &byte| sum.wrapping_add(byte.into()))
}

fn checksum_is_valid(bytes: &[u8]) -> bool {
    bytes[CHECKSUM..CHECKSUM + 2] == checksum(bytes).to_le_bytes()
}

const fn monster_start(monster: usize) -> usize {
    FIRST_MONSTER + monster * MONSTER_SIZE
}

/// An empty record is all zeros, so it lacks the padding that follows a nickname.
// A monster bred away keeps its record, with a zero status byte.
fn is_present(bytes: &[u8], monster: usize) -> bool {
    let start = monster_start(monster);
    let padding = start + NAME_PADDING;
    bytes[start] != BRED && bytes[padding..padding + NAME_LENGTH] == [END; NAME_LENGTH]
}

fn monster_fields(monster: usize) -> Vec<FieldDefinition> {
    let base = monster_start(monster);
    let number = monster + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("monster_{number:02}.{id}"),
            &format!("Monster {number} {label}"),
            base + offset,
            storage,
        )
    };
    let name = field("nickname", "nickname", NAME, Storage::Ascii);
    let mut fields = vec![
        name_text(name, NAME_LENGTH as u8, NAME_LENGTH as u8, NAME_CODEC),
        field("level", "level", LEVEL, Storage::U8)
            .min(1)
            .max(LEVEL_CAP),
        field("experience", "experience", EXPERIENCE, Storage::U24Le).max(MAX_EXPERIENCE),
    ];
    fields.extend(STATS.iter().map(|&(id, label, offset, min, max)| {
        field(id, label, offset, Storage::U16Le).min(min).max(max)
    }));
    present_while(fields, move |bytes| is_present(bytes, monster))
}

fn monster_checks(monster: usize) -> [rules::Store; 4] {
    let base = monster_start(monster);
    let limit = |(current, maximum), storage, code, message| {
        within_maximum(
            scalar(base + current, storage),
            scalar(base + maximum, storage),
            code,
            message,
        )
    };
    [
        limit(
            (LEVEL, MAX_LEVEL),
            Storage::U8,
            "dwm_level",
            "the level is above the monster's maximum level",
        ),
        limit(
            (HP, MAX_HP),
            Storage::U16Le,
            "dwm_hp",
            "HP is above maximum HP",
        ),
        limit(
            (MP, MAX_MP),
            Storage::U16Le,
            "dwm_mp",
            "MP is above maximum MP",
        ),
        refuse_blank_name(
            base + NAME..base + NAME + NAME_LENGTH,
            &[END],
            "dwm_blank_name",
        ),
    ]
}

fn name_codec() -> TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH, END.into(), false, "nickname"),
        &glyph_runs(&[
            (0x00, "0123456789"),
            (0x24, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (0x3e, "abcdefghijklmnopqrstuvwxyz"),
        ]),
    );
    codec.trim_fill = true;
    codec
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the Dragon Warrior Monsters checksum does not match",
        |bytes| {
            bytes[PLAYER_NAME_END] == END
                && bytes[PARTY_COUNT] <= PARTY_SIZE
                && checksum_is_valid(bytes)
        },
    ));
    runtime.verifies_checksums = true;
    runtime.after_edit = (0..MONSTERS).flat_map(monster_checks).collect();
    runtime.after_edit.push(valid_block_checksum_store(
        scalar(CHECKSUM, Storage::U16Le),
        checksum_is_valid,
        |bytes| checksum(bytes).into(),
    ));
    let gold = |id: &str, label: &str, offset: usize| {
        catalog_field(id, label, offset, Storage::U24Le).max(MAX_GOLD)
    };
    let mut fields = vec![
        gold("money.gold", "Gold", GOLD),
        gold("money.bank_gold", "Bank gold", BANK_GOLD),
    ];
    fields.extend((0..MONSTERS).flat_map(monster_fields));
    let game = GameDefinition {
        fields,
        description: "Edits gold and up to 20 farm monsters' nicknames, levels, experience, and \
            stats. The farm includes the party. A new level does not change the stats. Items, \
            skills, species, and sleeping monsters stay unchanged. Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(
            "dragon-warrior-monsters".into(),
            "Dragon Warrior Monsters".into(),
            "game-boy-color".into(),
            SAVE_SIZE,
        )
    };
    build(
        vec![game],
        BTreeMap::from([(NAME_CODEC.to_owned(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const THIRD: usize = 507 + 2 * 149;

    fn seal(bytes: &mut [u8]) {
        let sum = bytes[2..].iter().map(|&byte| u32::from(byte)).sum::<u32>();
        let sum = (sum + 0x4638) as u16;
        bytes[..2].copy_from_slice(&sum.to_le_bytes());
    }

    // Monsters 1 and 3 exist; every other record is empty.
    fn save() -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..SAVE_SIZE).map(|index| (index * 29 + 5) as u8).collect();
        bytes[384] = END;
        bytes[455] = 2;
        bytes[507..507 + 20 * 149].fill(0);
        bytes[389..395].copy_from_slice(&[0x62, 0x01, 0x00, 0x10, 0x27, 0x00]);
        for base in [507, THIRD] {
            for (index, byte) in bytes[base..base + 149].iter_mut().enumerate() {
                *byte = (index * 3 + 1) as u8;
            }
            // "Mtbl" and its padding.
            bytes[base + 1..base + 9]
                .copy_from_slice(&[0x30, 0x51, 0x3f, 0x49, 0xf0, 0xf0, 0xf0, 0xf0]);
            bytes[base + 75..base + 80].copy_from_slice(&[11, 52, 0x63, 0x58, 0x00]);
            for (stat, value) in [20u16, 25, 30, 40, 67, 271, 250, 72, 232]
                .into_iter()
                .enumerate()
            {
                let offset = base + 80 + stat * 2;
                bytes[offset..offset + 2].copy_from_slice(&value.to_le_bytes());
            }
        }
        seal(&mut bytes);
        bytes
    }

    fn set(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn reads_present_monsters_at_literal_offsets() {
        let values = test_values(schemas, 0, &save());
        assert_eq!(values.len(), 2 + 2 * 12);
        assert_eq!(values["money.gold"], SaveValue::U32(354));
        assert_eq!(values["money.bank_gold"], SaveValue::U32(10_000));
        for monster in ["monster_01", "monster_03"] {
            assert_eq!(
                values[&format!("{monster}.nickname")],
                SaveValue::Text("Mtbl".into())
            );
            for (id, value) in [
                ("level", 11),
                ("experience", 22_627),
                ("hp", 20),
                ("max_hp", 25),
                ("mp", 30),
                ("max_mp", 40),
                ("attack", 67),
                ("defense", 271),
                ("agility", 250),
                ("intelligence", 72),
                ("wildness", 232),
            ] {
                let id = format!("{monster}.{id}");
                assert_eq!(values[&id], SaveValue::U32(value), "{id}");
            }
        }
    }

    #[test]
    fn every_number_writes_its_bytes_and_the_checksum() {
        let bytes = save();
        for (id, value, offset, stored) in [
            ("money.gold", 99_999, 389, &[0x9f, 0x86, 0x01][..]),
            ("money.bank_gold", 0, 392, &[0, 0, 0]),
            ("monster_03.level", 52, THIRD + 75, &[52]),
            (
                "monster_03.experience",
                9_999_999,
                THIRD + 77,
                &[0x7f, 0x96, 0x98],
            ),
            ("monster_03.hp", 0, THIRD + 80, &[0, 0]),
            ("monster_03.max_hp", 999, THIRD + 82, &[0xe7, 0x03]),
            ("monster_03.mp", 40, THIRD + 84, &[40, 0]),
            ("monster_03.max_mp", 999, THIRD + 86, &[0xe7, 0x03]),
            ("monster_03.attack", 999, THIRD + 88, &[0xe7, 0x03]),
            ("monster_03.defense", 0, THIRD + 90, &[0, 0]),
            ("monster_03.agility", 1, THIRD + 92, &[1, 0]),
            ("monster_03.intelligence", 2, THIRD + 94, &[2, 0]),
            ("monster_03.wildness", 255, THIRD + 96, &[255, 0]),
        ] {
            let output = set(&bytes, &[(id, SaveValue::U32(value))]).unwrap();
            assert_eq!(output[offset..offset + stored.len()], *stored, "{id}");
            assert!(checksum_is_valid(&output), "{id}");
            for changed in changed_offsets(&bytes, &output) {
                let field = (offset..offset + stored.len()).contains(&changed);
                assert!(field || changed < 2, "{id} {changed}");
            }
        }
    }

    #[test]
    fn nicknames_are_padded_and_limited() {
        let bytes = save();
        let edit = |name: &str| {
            set(
                &bytes,
                &[("monster_01.nickname", SaveValue::Text(name.into()))],
            )
        };
        assert_eq!(edit("a9").unwrap()[508..512], [0x3e, 0x09, 0xf0, 0xf0]);
        assert_eq!(edit("ZzA0").unwrap()[508..512], [0x3d, 0x57, 0x24, 0x00]);
        assert_eq!(test_error_code(edit("")), "dwm_blank_name");
        assert_eq!(test_error_code(edit("abcde")), "save_name_length");
        assert_eq!(test_error_code(edit("a?")), "save_name_charset");
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        let bytes = save();
        let values = test_values(schemas, 0, &bytes);
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(set(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn hides_a_monster_bred_away() {
        let mut bytes = save();
        bytes[THIRD] = BRED;
        seal(&mut bytes);
        let values = test_values(schemas, 0, &bytes);
        assert_eq!(values.len(), 2 + 12);
        assert!(!values.keys().any(|id| id.starts_with("monster_03.")));
        let edit = set(&bytes, &[("monster_03.level", SaveValue::U32(12))]);
        assert_eq!(test_error_code(edit), "save_field_unknown");
    }

    #[test]
    fn refuses_values_above_their_limits() {
        let bytes = save();
        for (id, value, code) in [
            ("monster_01.level", 53, "dwm_level"),
            ("monster_01.hp", 26, "dwm_hp"),
            ("monster_01.max_mp", 29, "dwm_mp"),
        ] {
            let result = set(&bytes, &[(id, SaveValue::U32(value))]);
            assert_eq!(test_error_code(result), code, "{id}");
        }
        for (id, value) in [
            ("money.gold", 100_000),
            ("monster_01.level", 0),
            ("monster_01.max_hp", 0),
            ("monster_01.attack", 1000),
            ("monster_01.wildness", 256),
            ("monster_02.level", 5),
        ] {
            assert!(set(&bytes, &[(id, SaveValue::U32(value))]).is_err(), "{id}");
        }
        let both = [
            ("monster_01.hp", SaveValue::U32(999)),
            ("monster_01.max_hp", SaveValue::U32(999)),
        ];
        assert!(set(&bytes, &both).is_ok());
    }

    #[test]
    fn refuses_blank_and_damaged_saves() {
        let (handler, _) = test_handler(schemas, 0);
        let recognized = |bytes: &[u8]| {
            let outcome = handler.recognize(&test_input(bytes)).outcome;
            matches!(outcome, SaveRecognitionOutcome::Recognized { .. })
        };
        assert!(recognized(&save()));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(&vec![fill; SAVE_SIZE]), "{fill:#x}");
        }
        let mut damaged = save();
        damaged[700] ^= 1;
        assert!(!recognized(&damaged));
        for (offset, value) in [(384, 0), (455, 4)] {
            let mut other = save();
            other[offset] = value;
            seal(&mut other);
            assert!(!recognized(&other), "{offset}");
        }
        assert!(!recognized(&save()[..SAVE_SIZE - 1]));
    }
}
