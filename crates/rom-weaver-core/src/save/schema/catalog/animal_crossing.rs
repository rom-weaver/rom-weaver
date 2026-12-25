//! Animal Crossing (GameCube `.gci`, USA and Europe).
//!
//! The town file holds two copies of the town. The game loads the first copy while it is valid and
//! the second one otherwise. Each copy's 16-bit big-endian words sum to zero.
//!
//! Layout and rules follow the game's source as decompiled by
//! <https://github.com/ACreTeam/ac-decomp/tree/986dce2514c2d4a2ba5fefb75360fa3e4f3a04c0>:
//! `include/m_common_data.h` and `include/m_private.h` (offsets), `include/m_font.h` (characters),
//! `src/game/m_card.c` (copies), `src/game/m_flashrom.c` (checksum), `src/game/m_bank_ovl.c` and
//! `src/game/m_repay_ovl.c` (money limits).

use super::*;
use super::{gamecube_card, gamecube_current_copy};
use rules::Condition;

const FILE_SIZE: usize = gamecube_card::file_size(57);
const COPY_LENGTH: usize = 0x26000;
const MAIN_COPY: usize = 0x26040;
const BACKUP_COPY: usize = MAIN_COPY + COPY_LENGTH;
/// Where the current copy appears in the logical image, past the file itself.
const TOWN: usize = FILE_SIZE;

const VERSION: usize = 0x0;
const CODE: usize = 0x4;
const CHECKSUM_LAND_ID: usize = 0x8;
const CHECKSUM: usize = 0x12;
const PLAYERS: usize = 0x20;
const PLAYER_LENGTH: usize = 0x2440;
const PLAYER_COUNT: usize = 4;
const TOWN_NAME: usize = 0x9120;
const LAND_ID: usize = 0x912a;
const FRUIT: usize = 0x20688;

const PLAYER_ID: usize = 0x10;
const WALLET: usize = 0x8c;
const DEBT: usize = 0x90;
/// Zero while the player is away in another town.
const AT_HOME: usize = 0x1086;
const SAVINGS: usize = 0x122c;

const NAME_LENGTH: usize = 8;
const CODEC: &str = "animal-crossing-name";

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "animal-crossing",
    title: "Animal Crossing",
    description: "Edits each resident's wallet, post office savings, and house debt, and the town fruit, and repairs the checksum of both copies of the town. Existing fruit trees keep their fruit. A resident who is away in another town is read-only. USA and Europe .gci town saves.",
    prefixes: &[b"GAFE01\xff", b"GAFP01\xff"],
    size: FILE_SIZE,
    extra: None,
};

const FRUITS: &[(&str, i64)] = &[
    ("Apple", 0x2800),
    ("Cherry", 0x2801),
    ("Pear", 0x2802),
    ("Peach", 0x2803),
    ("Orange", 0x2804),
];

fn be16(bytes: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([bytes[offset], bytes[offset + 1]])
}

/// The header test the game applies before it loads a copy.
fn header_valid(bytes: &[u8], start: usize) -> bool {
    let land_id = be16(bytes, start + LAND_ID);
    matches!(gamecube_card::be32(bytes, start + VERSION), 5 | 6)
        && bytes[start + CODE..].starts_with(b"GAFE")
        && land_id & 0xff00 == 0x3000
        && be16(bytes, start + CHECKSUM_LAND_ID) == land_id
}

fn town_copy(start: usize) -> layout::Candidate {
    layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: TOWN,
            physical_offset: start,
            length: COPY_LENGTH,
        }],
        predicates: vec![Condition::new(move |save| Ok(header_valid(save, start)))],
        checksums: vec![ChecksumDefinition {
            start: Some(start),
            length: Some(COPY_LENGTH),
            unit: ChecksumUnit::U16Be,
            exclude: vec![ChecksumExclusion {
                offset: start + CHECKSUM,
                length: 2,
            }],
            ..ChecksumDefinition::new(ChecksumAlgorithm::Sum16Be, start + CHECKSUM)
        }],
        ..Default::default()
    }
}

/// Shows a field while the player slot holds a resident.
fn resident(player: usize) -> Condition {
    Condition::new(move |bytes| Ok(be16(bytes, player_start(player) + PLAYER_ID) != 0xffff))
}

const fn player_start(player: usize) -> usize {
    TOWN + PLAYERS + player * PLAYER_LENGTH
}

fn name_field(field: FieldDefinition) -> FieldDefinition {
    name_text(field, NAME_LENGTH as u8, NAME_LENGTH as u8, CODEC).editable(false)
}

fn player_fields(player: usize) -> Vec<FieldDefinition> {
    let start = player_start(player);
    let number = player + 1;
    let shown = field::FieldBehavior {
        present_when: Some(resident(player)),
        editable_when: Some(Condition::new(move |bytes| {
            Ok(resident(player).test(bytes)? && bytes[start + AT_HOME] != 0)
        })),
        ..Default::default()
    };
    let name = catalog_field(
        &format!("player_{number}.name"),
        &format!("Player {number} name"),
        start,
        Storage::Ascii,
    )
    .behavior(shown.clone());
    let mut fields = vec![name_field(name)];
    for (id, label, offset, maximum) in [
        ("wallet", "wallet", WALLET, 99_999),
        ("savings", "post office savings", SAVINGS, 999_999_999),
        ("debt", "house debt", DEBT, 999_999),
    ] {
        fields.push(
            catalog_field(
                &format!("player_{number}.{id}"),
                &format!("Player {number} {label}"),
                start + offset,
                Storage::U32Be,
            )
            .max(maximum)
            .behavior(shown.clone()),
        );
    }
    fields
}

// The game's font shares ASCII for digits and letters, but not for every symbol.
fn name_codec() -> text::TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH, b' '.into(), false, "name"),
        &glyph_runs(&[
            (0x00, "¡¿ÄÀÁÂÃÅÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖŒÙÚÛÜßÞà"),
            (0x20, " !\"áâ%&'()~♥,-.♪"),
            (0x30, "0123456789:"),
            (0x3c, "<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZã"),
            (0x5d, "äå_çabcdefghijklmnopqrstuvwxyzèéêë"),
            (0xa5, "«»☀☁☂"),
            (0xae, "/∞○×□△+⚡♂♀✿★💀😲😊😢😠😄"),
            (0xc2, "🔨🎀✉💰🐾🐿🐱🐰🐙🐮🐷"),
        ]),
    );
    codec.trim_fill = true;
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut fields: Vec<FieldDefinition> = (0..PLAYER_COUNT).flat_map(player_fields).collect();
    fields.push(name_field(catalog_field(
        "town.name",
        "Town name",
        TOWN + TOWN_NAME,
        Storage::Ascii,
    )));
    fields.push(
        catalog_field("town.fruit", "Town fruit", TOWN + FRUIT, Storage::U16Be)
            .choices(choices(FRUITS)),
    );

    let mut game = gamecube_current_copy::definition(&SPEC, fields, COPY_LENGTH);
    game.runtime.verifies_checksums = true;
    game.runtime.layout = Some(layout::Layout {
        groups: vec![layout::Group {
            id: "town".into(),
            logical_offset: TOWN,
            logical_length: COPY_LENGTH,
            copies: layout::Copies::Fixed {
                candidates: vec![town_copy(MAIN_COPY), town_copy(BACKUP_COPY)],
            },
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::PatchAllValid,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }],
    });
    build(
        vec![game],
        BTreeMap::from([(CODEC.into(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, fixture, put, recognized};
    use super::*;

    const SIZE: usize = 0x72040;
    const COPIES: [usize; 2] = [0x26040, 0x4c040];

    fn word_sum(bytes: &[u8]) -> u16 {
        bytes.chunks(2).fold(0, |sum, pair| {
            sum.wrapping_add(u16::from_be_bytes([pair[0], pair[1]]))
        })
    }

    fn seal(bytes: &mut [u8], copy: usize) {
        put(bytes, copy + 0x12, 2, 0);
        let sum = word_sum(&bytes[copy..copy + 0x26000]);
        put(bytes, copy + 0x12, 2, u32::from(sum.wrapping_neg()));
    }

    fn player(bytes: &mut [u8], start: usize, name: &[u8; 8], id: u32) {
        bytes[start..start + 8].copy_from_slice(name);
        put(bytes, start + 0x10, 2, id);
        put(bytes, start + 0x12, 2, id);
        put(bytes, start + 0x8c, 4, 1000);
        put(bytes, start + 0x90, 4, 17_400);
        put(bytes, start + 0x122c, 4, 5000);
        bytes[start + 0x1086] = 1;
    }

    /// Players 1 and 4 live in town; players 2 and 3 are unused.
    fn save() -> Vec<u8> {
        let mut bytes = fixture(b"GAFE01\xff", SIZE);
        for copy in COPIES {
            put(&mut bytes, copy, 4, 6);
            bytes[copy + 4..copy + 8].copy_from_slice(b"GAFE");
            put(&mut bytes, copy + 8, 2, 0x30f7);
            bytes[copy + 0x9120..copy + 0x9128].copy_from_slice(b"Hyrule  ");
            put(&mut bytes, copy + 0x912a, 2, 0x30f7);
            put(&mut bytes, copy + 0x20688, 2, 0x2804);
            player(&mut bytes, copy + 0x20, b"Link    ", 0xf036);
            player(&mut bytes, copy + 0x2460, b"        ", 0xffff);
            player(&mut bytes, copy + 0x48a0, b"        ", 0xffff);
            player(&mut bytes, copy + 0x6ce0, b"Itzel\xc3  ", 0xf007);
            seal(&mut bytes, copy);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    // Offsets within one copy, typed from the decompiled structures.
    const FIELDS: &[(&str, usize, u32)] = &[
        ("player_1.wallet", 0xac, 99_999),
        ("player_1.savings", 0x124c, 999_999_999),
        ("player_1.debt", 0xb0, 0),
        ("player_4.wallet", 0x6d6c, 0),
        ("player_4.savings", 0x7f0c, 12),
        ("player_4.debt", 0x6d70, 999_999),
    ];

    #[test]
    fn each_field_writes_both_copies_and_their_checksums() {
        let input = save();
        for &(field, offset, value) in FIELDS {
            let output = run(&input, &[(field, SaveValue::U32(value))]).unwrap();
            let mut expected = input.clone();
            for copy in COPIES {
                put(&mut expected, copy + offset, 4, value);
                seal(&mut expected, copy);
            }
            assert_eq!(output, expected, "{field}");
        }
        let output = run(&input, &[("town.fruit", SaveValue::Enum("Apple".into()))]).unwrap();
        let mut expected = input.clone();
        for copy in COPIES {
            put(&mut expected, copy + 0x20688, 2, 0x2800);
            seal(&mut expected, copy);
        }
        assert_eq!(output, expected);
    }

    #[test]
    fn reads_names_and_writes_current_values_without_changes() {
        let input = save();
        let values = test_values(schemas, 0, &input);
        assert_eq!(values["town.name"], SaveValue::Text("Hyrule".into()));
        assert_eq!(values["player_1.name"], SaveValue::Text("Link".into()));
        assert_eq!(values["player_4.name"], SaveValue::Text("Itzel🎀".into()));
        assert_eq!(values["town.fruit"], SaveValue::Enum("Orange".into()));
        assert!(!values.contains_key("player_2.wallet"));
        assert!(!values.contains_key("player_3.name"));
        let edits: Vec<(&str, SaveValue)> = values
            .iter()
            .filter(|(id, _)| !id.ends_with(".name"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(edits.len(), 7);
        assert_eq!(run(&input, &edits).unwrap(), input);
    }

    #[test]
    fn an_intact_town_is_recognized() {
        assert!(recognized(schemas, "animal-crossing", &save()));
    }

    #[test]
    fn a_damaged_main_copy_is_left_alone_and_the_backup_is_edited() {
        let mut input = save();
        input[COPIES[0] + 0x10000] ^= 1;
        let output = run(&input, &[("player_1.wallet", SaveValue::U32(7))]).unwrap();
        let mut expected = input.clone();
        put(&mut expected, COPIES[1] + 0xac, 4, 7);
        seal(&mut expected, COPIES[1]);
        assert_eq!(output, expected);
    }

    #[test]
    fn a_resident_who_is_away_is_read_only() {
        let mut input = save();
        for copy in COPIES {
            input[copy + 0x20 + 0x1086] = 0;
            seal(&mut input, copy);
        }
        assert!(run(&input, &[("player_1.wallet", SaveValue::U32(7))]).is_err());
        assert!(run(&input, &[("player_4.wallet", SaveValue::U32(7))]).is_ok());
    }

    #[test]
    fn values_outside_the_limits_are_refused() {
        let input = save();
        for (field, value) in [
            ("player_1.wallet", 100_000),
            ("player_1.savings", 1_000_000_000),
            ("player_1.debt", 1_000_000),
        ] {
            assert!(
                run(&input, &[(field, SaveValue::U32(value))]).is_err(),
                "{field}"
            );
        }
    }

    #[test]
    fn other_files_are_refused() {
        let mut inputs = vec![vec![0; SIZE], vec![0xff; SIZE], vec![0xa5; SIZE]];
        let mut wrong_code = save();
        wrong_code[3] = b'J';
        let mut short = save();
        short.pop();
        let mut damaged = save();
        for copy in COPIES {
            damaged[copy + 0x10000] ^= 1;
        }
        // A valid checksum does not excuse a town ID that the header does not repeat.
        let mut other_town = save();
        for copy in COPIES {
            put(&mut other_town, copy + 8, 2, 0x3001);
            seal(&mut other_town, copy);
        }
        let mut wrong_block_count = save();
        wrong_block_count[0x39] ^= 1;
        inputs.extend([wrong_code, short, damaged, other_town, wrong_block_count]);
        for input in inputs {
            assert!(run(&input, &[]).is_err());
            assert!(!recognized(schemas, "animal-crossing", &input));
            assert!(apply(schemas, "animal-crossing", &input, &[]).is_err());
        }
    }
}
