//! Etrian Odyssey and Etrian Odyssey II: Heroes of Lagaard.
//!
//! A checksum is the sum of the covered bytes, each read as a signed value. Both games keep the
//! main data twice and read the second copy only when the first is invalid. Etrian Odyssey II
//! packs its main data as a bit stream. Only its money starts on a byte boundary among the fields.
//!
//! Facts only, from `EOHDConverter_v1.5.py`, release V1.5 of
//! <https://github.com/Herdemus/etrian-odyssey-ds-to-hd/releases/tag/V1.5>.

use super::*;
use tracing::debug;

const MONEY_MAXIMUM: i64 = 99_999_999;

const FIRST_SIZE: usize = 0x10000;
/// The checksum of each copy; its data follows.
const FIRST_COPIES: [usize; 2] = [0x18, 0xd2dc];
const FIRST_LENGTH: usize = 0x2910;
const MONEY: usize = 0x660;
const GUILD_NAME: usize = 0x678;
const GUILD_NAME_LENGTH: u8 = 8;
const CHARACTERS: usize = 0x20;
const CHARACTER_COUNT: usize = 16;
const CHARACTER_STRIDE: usize = 0x64;
const MAXIMUM_HP: usize = 0x22;
const MAXIMUM_TP: usize = 0x24;
const HP: usize = 0x2c;
const TP: usize = 0x2e;
const EXPERIENCE: usize = 0x30;
const NAME: usize = 0x34;
const NAME_LENGTH: u8 = 9;
const LEVEL: usize = 0x48;
const BOOST: usize = 0x49;
const SKILL_POINTS: usize = 0x4c;
const LEVEL_MAXIMUM: i64 = 99;
const EXPERIENCE_MAXIMUM: i64 = 999_999;
const BOOST_MAXIMUM: i64 = 100;
const HP_MAXIMUM: i64 = 999;

const SECOND_SIZE: usize = 0x40000;
const SECOND_COPIES: [usize; 2] = [0x200, 0x10900];
const SECOND_LENGTH: usize = 0x16b7;
/// The money's place in the bit stream of the first copy.
const SECOND_MONEY: usize = 0x204 + 0x14d0;
/// The checksum of the section flags, which start at 8.
const SECTION_SUM: usize = 4;
const SECTION_FLAGS: std::ops::Range<usize> = 8..41;
const MAIN_FLAG: usize = 9;
/// Set while the game has a suspended dungeon run, which it loads instead of the save.
const SUSPEND_FLAG: usize = 41;

const NAME_CODEC: &str = "etrian_odyssey_name";
/// Codes 1 to 95 are the printable ASCII characters in order.
const NAME_CHARACTERS: &str = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`\
    abcdefghijklmnopqrstuvwxyz{|}~";

fn signed_sum(bytes: &[u8]) -> u32 {
    bytes.iter().fold(0u32, |sum, &byte| {
        sum.wrapping_add_signed(i32::from(byte as i8))
    })
}

/// A checksum at `start` covers the `length` bytes after it.
fn is_valid(bytes: &[u8], start: usize, length: usize) -> bool {
    let data = &bytes[start + 4..start + 4 + length];
    // A block of zeros has a matching checksum of 0 but holds no save.
    layout::read_u32(bytes, start) == signed_sum(data) && data.iter().any(|&byte| byte != 0)
}

/// MUST run after every other store.
fn checksum_store(start: usize, length: usize) -> rules::Store {
    let stored = scalar(start, Storage::U32Le);
    rules::Store {
        when: None,
        destination: stored.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            if is_valid(original, start, length) {
                Ok(i64::from(signed_sum(&bytes[start + 4..start + 4 + length])))
            } else {
                stored.read(bytes)
            }
        }),
    }
}

fn runtime(
    copies: [usize; 2],
    length: usize,
    check: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> runtime::Runtime {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no Etrian Odyssey signature and valid main data checksum",
        move |bytes| check(bytes) && copies.iter().any(|&start| is_valid(bytes, start, length)),
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: vec![backed_up_group(
            "main".into(),
            &copies,
            4 + length,
            move |bytes, start| is_valid(bytes, start, length),
        )],
    });
    runtime.recovery = Some(backed_up_recovery("The main data"));
    runtime
}

fn grouped(mut field: FieldDefinition) -> FieldDefinition {
    field.behavior.group = Some("main".into());
    field
}

fn money_field(offset: usize) -> FieldDefinition {
    grouped(catalog_field("guild.money", "Money (en)", offset, Storage::U32Le).max(MONEY_MAXIMUM))
}

fn name_field(id: &str, label: &str, offset: usize, length: u8) -> FieldDefinition {
    grouped(name_text(
        catalog_field(id, label, offset, Storage::Ascii),
        length * 2,
        length,
        NAME_CODEC,
    ))
}

fn name_store(start: usize, length: u8) -> rules::Store {
    let end = start + usize::from(length) * 2;
    refuse_blank_name(start..end, &[0], "save_name_blank")
}

fn name_codec() -> TextCodec {
    let base = ascii_name_codec("", usize::from(NAME_LENGTH), 0, false, "name");
    let mut codec = with_glyphs(base, &glyph_runs(&[(1, NAME_CHARACTERS)]));
    codec.unit = text::TextUnit::U16Le;
    codec.trim_fill = true;
    codec
}

fn character_fields(index: usize) -> Vec<FieldDefinition> {
    let start = CHARACTERS + index * CHARACTER_STRIDE;
    let number = index + 1;
    let id = |name: &str| format!("character_{number:02}.{name}");
    let label = |name: &str| format!("Character {number} {name}");
    let field = |name: &str, text: &str, offset: usize, storage: Storage| {
        grouped(catalog_field(
            &id(name),
            &label(text),
            start + offset,
            storage,
        ))
    };
    let fields = [
        name_field(&id("name"), &label("name"), start + NAME, NAME_LENGTH),
        field("level", "level", LEVEL, Storage::U8)
            .min(1)
            .max(LEVEL_MAXIMUM),
        field("experience", "experience", EXPERIENCE, Storage::U32Le).max(EXPERIENCE_MAXIMUM),
        field("skill_points", "skill points", SKILL_POINTS, Storage::U8),
        field("boost", "boost gauge", BOOST, Storage::U8).max(BOOST_MAXIMUM),
        field("hp", "HP", HP, Storage::U16Le).max(HP_MAXIMUM),
        field("maximum_hp", "maximum HP", MAXIMUM_HP, Storage::U16Le).editable(false),
        field("tp", "TP", TP, Storage::U16Le).max(HP_MAXIMUM),
        field("maximum_tp", "maximum TP", MAXIMUM_TP, Storage::U16Le).editable(false),
    ];
    // An unused roster place has no name.
    let present = rules::Condition::new(move |bytes| Ok(bytes[start + NAME] != 0));
    fields
        .into_iter()
        .map(|field| {
            let mut behavior = field.behavior.clone();
            behavior.present_when = Some(present.clone());
            field.behavior(behavior)
        })
        .collect()
}

fn first() -> GameDefinition {
    let mut runtime = runtime(FIRST_COPIES, FIRST_LENGTH, |bytes| {
        bytes.starts_with(b"YGG1")
    });
    runtime.after_edit = (0..CHARACTER_COUNT)
        .flat_map(|index| {
            let start = CHARACTERS + index * CHARACTER_STRIDE;
            [(HP, MAXIMUM_HP), (TP, MAXIMUM_TP)].map(|(current, maximum)| {
                within_maximum(
                    scalar(start + current, Storage::U16Le),
                    scalar(start + maximum, Storage::U16Le),
                    "save_value_above_maximum",
                    "HP and TP cannot be above their maximum",
                )
            })
        })
        .chain(
            (0..CHARACTER_COUNT)
                .map(|index| {
                    let start = CHARACTERS + index * CHARACTER_STRIDE + NAME;
                    name_store(start, NAME_LENGTH)
                })
                .chain([name_store(GUILD_NAME, GUILD_NAME_LENGTH)]),
        )
        .chain([checksum_store(FIRST_COPIES[0], FIRST_LENGTH)])
        .collect();
    let mut fields = vec![
        money_field(MONEY),
        name_field("guild.name", "Guild name", GUILD_NAME, GUILD_NAME_LENGTH),
    ];
    fields.extend((0..CHARACTER_COUNT).flat_map(character_fields));
    GameDefinition {
        description: "Edits the money, guild name, and each character's name, level, experience, \
            skill points, boost gauge, HP, and TP in a raw 64 KiB save. A new level does not \
            change the other values. Classes, skills, items, maps, and story progress stay \
            unchanged. Requires a game-made template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "etrian-odyssey".into(),
            "Etrian Odyssey".into(),
            "nintendo-ds".into(),
            FIRST_SIZE,
        )
    }
}

fn second() -> GameDefinition {
    let mut runtime = runtime(SECOND_COPIES, SECOND_LENGTH, |bytes| {
        bytes.starts_with(b"YGG2")
            && bytes[MAIN_FLAG] == 1
            && layout::read_u32(bytes, SECTION_SUM) == signed_sum(&bytes[SECTION_FLAGS])
    });
    runtime.after_edit = vec![checksum_store(SECOND_COPIES[0], SECOND_LENGTH)];
    let mut money = money_field(SECOND_MONEY);
    money.behavior.editable_when =
        Some(rules::Condition::new(|bytes| Ok(bytes[SUSPEND_FLAG] != 1)));
    GameDefinition {
        description: "Edits the money in a raw 256 KiB save. A save with a suspended dungeon run \
            is read-only. Everything else stays unchanged. Requires a game-made template."
            .into(),
        fields: vec![money],
        runtime,
        ..GameDefinition::new(
            "etrian-odyssey-ii".into(),
            "Etrian Odyssey II: Heroes of Lagaard".into(),
            "nintendo-ds".into(),
            SECOND_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = vec![first(), second()];
    for game in &games {
        debug!(
            game = game.id,
            fields = game.fields.len(),
            "built Etrian Odyssey save schema"
        );
    }
    build(
        games,
        BTreeMap::from([(NAME_CODEC.into(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put_sum(bytes: &mut [u8], start: usize, end: usize) {
        let mut sum = 0i64;
        for &byte in &bytes[start + 4..end] {
            sum += i64::from(byte) - if byte > 127 { 256 } else { 0 };
        }
        bytes[start..start + 4].copy_from_slice(&(sum as u32).to_le_bytes());
    }

    /// Writes `text` as 16-bit codes, each its ASCII code minus 31.
    fn codes(text: &str, length: usize) -> Vec<u8> {
        let mut bytes: Vec<u8> = text.bytes().flat_map(|byte| [byte - 31, 0]).collect();
        bytes.resize(length * 2, 0);
        bytes
    }

    /// Guild "Guild" with 1,000 en and one character, "Ann", with 200 of 300 HP. 0x900 is a byte
    /// no field covers.
    fn save(edits: &[(usize, &[u8])]) -> Vec<u8> {
        let mut bytes = vec![0xff; FIRST_SIZE];
        bytes[..4].copy_from_slice(b"YGG1");
        bytes[0x1c..0x292c].fill(0);
        let name = codes("Ann", 9);
        let guild = codes("Guild", 8);
        let values: [(usize, &[u8]); 8] = [
            (0x20 + 0x34, &name),
            (0x20 + 0x48, &[12]),
            (0x20 + 0x22, &[0x2c, 1, 50, 0]),
            (0x20 + 0x2c, &[200, 0, 40, 0]),
            (0x660, &[0xe8, 3]),
            (0x678, &guild),
            (0x900, &[0x5a, 0x80]),
            (0x20 + 0x49, &[10]),
        ];
        for &(offset, value) in values.iter().chain(edits) {
            bytes[offset..offset + value.len()].copy_from_slice(value);
        }
        put_sum(&mut bytes, 0x18, 0x292c);
        bytes.copy_within(0x18..0x292c, 0xd2dc);
        bytes
    }

    fn run(index: usize, bytes: &[u8], field: &str, value: SaveValue) -> Result<Vec<u8>> {
        test_run(schemas, index, &test_input(bytes), &[(field, value)])
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    #[test]
    fn each_field_writes_both_copies_up_to_its_maximum() {
        let before = save(&[]);
        // Field, offset, width, minimum, maximum.
        for (field, offset, width, minimum, maximum) in [
            ("guild.money", 0x660, 4, 0, 99_999_999u32),
            ("character_01.level", 0x68, 1, 1, 99),
            ("character_01.experience", 0x50, 4, 0, 999_999),
            ("character_01.skill_points", 0x6c, 1, 0, 255),
            ("character_01.boost", 0x69, 1, 0, 100),
            ("character_01.hp", 0x4c, 2, 0, 300),
            ("character_01.tp", 0x4e, 2, 0, 50),
        ] {
            let after = run(0, &before, field, number(maximum)).unwrap();
            let expected = save(&[(offset, &maximum.to_le_bytes()[..width])]);
            assert_eq!(after, expected, "{field}");
            assert!(
                run(0, &before, field, number(maximum + 1)).is_err(),
                "{field}"
            );
            if minimum > 0 {
                assert!(
                    run(0, &before, field, number(minimum - 1)).is_err(),
                    "{field}"
                );
            }
        }
    }

    #[test]
    fn names_use_the_game_codes_and_cannot_be_blank() {
        let before = save(&[]);
        let values = test_values(schemas, 0, &before);
        assert_eq!(values["guild.name"], SaveValue::Text("Guild".into()));
        // Money, guild name, and one character of 9 values.
        assert_eq!(values.len(), 2 + 9);
        for (field, offset, length) in [("guild.name", 0x678, 8), ("character_01.name", 0x54, 9)] {
            let after = run(0, &before, field, SaveValue::Text("Zed ~1".into())).unwrap();
            assert_eq!(
                after,
                save(&[(offset, &codes("Zed ~1", length))]),
                "{field}"
            );
            for name in [String::new(), "x".repeat(length + 1), "é".into()] {
                assert!(run(0, &before, field, SaveValue::Text(name)).is_err());
            }
        }
        let edits: Vec<_> = values
            .iter()
            .filter(|(id, _)| !id.contains(".maximum_"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(
            test_run(schemas, 0, &test_input(&before), &edits).unwrap(),
            before
        );
    }

    #[test]
    fn the_second_copy_is_used_when_the_first_is_damaged() {
        let mut damaged = save(&[]);
        damaged[0x660] = 1;
        assert_eq!(
            test_values(schemas, 0, &damaged)["guild.money"],
            number(1_000)
        );
        let after = run(0, &damaged, "guild.money", number(7)).unwrap();
        assert_eq!(after, save(&[(0x660, &[7, 0])]));
    }

    fn second_save(money: u32, suspended: u8) -> Vec<u8> {
        let mut bytes = vec![0xff; SECOND_SIZE];
        bytes[..4].copy_from_slice(b"YGG2");
        bytes[8..41].fill(1);
        bytes[41] = suspended;
        put_sum(&mut bytes, 4, 41);
        for start in [0x200, 0x10900] {
            bytes[start + 4..start + 4 + 0x16b7].fill(0x81);
            bytes[start + 4 + 0x14d0..start + 8 + 0x14d0].copy_from_slice(&money.to_le_bytes());
            put_sum(&mut bytes, start, start + 4 + 0x16b7);
        }
        bytes
    }

    #[test]
    fn the_second_game_writes_money_to_both_copies() {
        let before = second_save(5, 0);
        let after = run(1, &before, "guild.money", number(99_999_999)).unwrap();
        assert_eq!(after, second_save(99_999_999, 0));
        assert!(run(1, &before, "guild.money", number(100_000_000)).is_err());
        assert_eq!(run(1, &before, "guild.money", number(5)).unwrap(), before);
        assert!(run(1, &second_save(5, 1), "guild.money", number(9)).is_err());
    }

    #[test]
    fn rejects_bad_checksums_magic_fill_and_size() {
        for (index, valid, checksums) in [
            (0, save(&[]), [0x18, 0xd2dc]),
            (1, second_save(5, 0), [0x200, 0x10900]),
        ] {
            let size = valid.len();
            let mut no_checksum = valid.clone();
            for offset in checksums {
                no_checksum[offset] ^= 1;
            }
            let mut wrong_magic = valid.clone();
            wrong_magic[3] = b'3';
            let repeated = [0x00, 0xff, 0xa5].map(|fill| vec![fill; size]);
            let sized = [
                valid[..size - 1].to_vec(),
                [valid.clone(), vec![0]].concat(),
            ];
            for bytes in [no_checksum, wrong_magic]
                .into_iter()
                .chain(repeated)
                .chain(sized)
            {
                assert!(run(index, &bytes, "guild.money", number(9)).is_err());
            }
        }
    }
}
