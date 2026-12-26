use super::checked_file::{Sum, runtime};
use super::*;

// Offsets and checksum come from the GPL-3.0 editor at f42b058; no code is copied.
// https://github.com/turtle-insect/DQ7/blob/f42b058/DQ7/SaveData.cs
// https://github.com/turtle-insect/DQ7/blob/f42b058/DQ7/DataContext.cs
// https://github.com/turtle-insect/DQ7/blob/f42b058/DQ7/Charactor.cs
// The decrypted 3DS `save00N.bin` is read. The Android layout is not.
const SAVE_SIZE: usize = 0x5000;
const MAGIC_AT: usize = 0x10;
const MAGIC: &[u8] = b"FLAG";
const CHARACTERS: usize = 0xc80;
const CHARACTER_SIZE: usize = 0x1ec;
const NAMES: [(&str, &str); 6] = [
    ("hero", "Hero"),
    ("maribel", "Maribel"),
    ("kiefer", "Kiefer"),
    ("ruff", "Ruff"),
    ("mervyn", "Sir Mervyn"),
    ("aishe", "Aishe"),
];
const EXPERIENCE: usize = 0x14;
const HP: usize = 0x1c;
const MAX_HP: usize = 0x1e;
const MP: usize = 0x22;
const MAX_MP: usize = 0x24;
const LEVEL: usize = 0x2e;

fn fields() -> Vec<FieldDefinition> {
    let mut fields: Vec<_> = [
        ("gold", "Gold", 0x528),
        ("bank", "Banked gold", 0x52c),
        ("casino_coins", "Casino coins", 0x530),
        ("banked_medals", "Banked mini medals", 0x534),
        ("mini_medals", "Mini medals", 0x538),
    ]
    .map(|(id, label, offset)| {
        catalog_field(id, label, offset, Storage::U32Le)
            .min(0)
            .max(9_999_999)
    })
    .into();
    for (index, (id, name)) in NAMES.iter().enumerate() {
        let base = CHARACTERS + index * CHARACTER_SIZE;
        // A character who never joined has level 0.
        let joined = rules::Condition::new(move |bytes| Ok(bytes[base + LEVEL] != 0));
        for (key, label, offset, storage, range) in [
            ("level", "level", LEVEL, Storage::U8, 1..=99),
            (
                "experience",
                "experience",
                EXPERIENCE,
                Storage::U32Le,
                0..=0xff_ffff,
            ),
            ("hp", "HP", HP, Storage::U16Le, 0..=999),
            ("mp", "MP", MP, Storage::U16Le, 0..=999),
        ] {
            let mut field = catalog_field(
                &format!("{id}.{key}"),
                &format!("{name} {label}"),
                base + offset,
                storage,
            )
            .min(*range.start())
            .max(*range.end());
            field.behavior.present_when = Some(joined.clone());
            fields.push(field);
        }
    }
    fields
}

// The sum of every byte after the header, each read as signed.
fn checksum(bytes: &[u8]) -> u32 {
    bytes[MAGIC_AT..].iter().fold(0, |sum, &byte| {
        sum.wrapping_add_signed(i32::from(byte.cast_signed()))
    })
}

fn game() -> GameDefinition {
    let mut runtime = runtime(
        "dragon_quest_vii",
        "Dragon Quest VII",
        |bytes| bytes[MAGIC_AT..].starts_with(MAGIC),
        vec![Sum::new(0, Storage::U32Le, |bytes| {
            i64::from(checksum(bytes))
        })],
    );
    let limits = (0..NAMES.len()).flat_map(|index| {
        let base = CHARACTERS + index * CHARACTER_SIZE;
        [(HP, MAX_HP), (MP, MAX_MP)].map(|(current, maximum)| {
            within_maximum(
                scalar(base + current, Storage::U16Le),
                scalar(base + maximum, Storage::U16Le),
                "dragon_quest_vii_current_above_maximum",
                "HP and MP cannot exceed their maximum",
            )
        })
    });
    runtime.after_edit.splice(0..0, limits);
    GameDefinition {
        fields: fields(),
        description:
            "Edits gold, coins, and mini medals in a decrypted 3DS Dragon Quest VII save. \
            Also edits each character's level, experience, HP, and MP."
                .into(),
        runtime,
        ..GameDefinition::new(
            "dragon-quest-vii-3ds".into(),
            "Dragon Quest VII: Fragments of the Forgotten Past".into(),
            "nintendo-3ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::{assert_contract, assert_refuses_blank};
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; 0x5000];
        bytes[0x10..0x14].copy_from_slice(b"FLAG");
        bytes[0x4000] = 0xfe;
        for base in [0xc80, 0xc80 + 5 * 0x1ec] {
            bytes[base + 0x2e] = 5;
            bytes[base + 0x1e] = 40;
            bytes[base + 0x24] = 30;
        }
        // F + L + A + G, minus 2 for the signed byte, plus two characters.
        let sum: u32 = 70 + 76 + 65 + 71 - 2 + 2 * (5 + 40 + 30);
        bytes[..4].copy_from_slice(&sum.to_le_bytes());
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[(0, 4)],
            &[
                ("gold", SaveValue::U32(9_999_999), 0x528..0x52c),
                ("bank", SaveValue::U32(9_999_999), 0x52c..0x530),
                ("casino_coins", SaveValue::U32(9_999_999), 0x530..0x534),
                ("banked_medals", SaveValue::U32(9_999_999), 0x534..0x538),
                ("mini_medals", SaveValue::U32(9_999_999), 0x538..0x53c),
                ("hero.level", SaveValue::U32(99), 0xcae..0xcaf),
                ("hero.experience", SaveValue::U32(0xff_ffff), 0xc94..0xc98),
                ("hero.hp", SaveValue::U32(40), 0xc9c..0xc9e),
                ("hero.mp", SaveValue::U32(30), 0xca2..0xca4),
                ("aishe.level", SaveValue::U32(99), 0x164a..0x164b),
            ],
        );
        assert_refuses_blank(schemas, 0x5000);
    }

    #[test]
    fn hp_above_maximum_and_absent_characters_are_refused() {
        let input = test_input(&save());
        for edit in [("hero.hp", 41), ("aishe.mp", 31), ("kiefer.level", 2)] {
            let edits = [(edit.0, SaveValue::U32(edit.1))];
            assert!(test_run(schemas, 0, &input, &edits).is_err(), "{}", edit.0);
        }
    }
}
