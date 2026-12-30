//! Animal Crossing: Wild World, USA and Europe.
//!
//! A raw 256 KiB save stores the town block twice, one copy after the other. The 16-bit words of
//! each copy sum to zero. With two good copies, the game loads the second when their serial bytes
//! match. Otherwise it loads the first. The inner checksums and the letter storage cover no field
//! here.
//!
//! Facts only:
//! - The copy choice: `boot_screen.c` and `card_save.c` in
//!   <https://github.com/banatic/acww-decomp/tree/8d1504cbf76b1397771aef792abbc79409c4c641>.
//! - Offsets, the character table, and the region codes:
//!   <https://github.com/oddnebula/leaflet-wild-world/tree/f36f9e6a3030d86f24ed49c1cc7c93a9c1be6ea3>.
//! - Player offsets and the same character table:
//!   <https://github.com/Cuyler36/ACSE/tree/23563b168f4afd705aa3b48da807978644c715df>.
//! - The region codes and the shared USA and Europe layout:
//!   <https://github.com/Universal-Team/WildEdit/tree/b584943b2bd23ede9ab306dc4e3565ecc8d24167>.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x4_0000;
const BLOCK: usize = 0x1_5fe0;
const CHECKSUM: usize = 0x1_5fdc;
/// The game writes a new random byte here on each save.
const SERIAL: usize = 0x1_5fdf;
/// Europe and USA.
const REGION_CODES: [u8; 2] = [0xc5, 0x8a];
const TOWN_NAME: usize = 0x04;
const HOUSE_LOAN: usize = 0xfae8;
const PLAYERS: usize = 4;
const PLAYER: usize = 0x0c;
const PLAYER_STRIDE: usize = 0x228c;
const WALLET: usize = 0x1b40;
const SAVINGS: usize = 0x21e4;
/// Zero or 0xFFFF marks a player slot as unused.
const PLAYER_ID: usize = 0x2280;
const PLAYER_NAME: usize = 0x2282;
const NAME_LENGTH: usize = 8;
const WALLET_MAXIMUM: i64 = 99_999;
const SAVINGS_MAXIMUM: i64 = 999_999_999;
/// The loan for the last house size.
const HOUSE_LOAN_MAXIMUM: i64 = 948_000;
const NAME_CODEC: &str = "animal_crossing_wild_world_name";
/// The first code of each run of the game's characters.
const NAME_GLYPHS: &[(u32, &str)] = &[
    (
        0x01,
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789\u{2a0d}",
    ),
    (
        0x41,
        "\u{152}\u{17d}\u{161}\u{153}\u{17e}\u{178}\u{c0}\u{c1}\u{c2}\u{c3}\u{c4}\u{c5}\u{c6}\u{c7}\u{c8}\u{c9}\u{ca}\u{cb}\u{cc}\u{cd}\u{ce}\u{cf}\u{110}\u{d1}\u{d2}\u{d3}\u{d4}\u{d5}\u{d6}\u{d8}\u{d9}\u{da}\u{db}\u{dc}\u{dd}\u{de}\u{df}\u{e0}\u{e1}\u{e2}\u{e3}\u{e4}\u{e5}\u{e6}\u{e7}\u{e8}\u{e9}\u{ea}\u{eb}\u{ec}\u{ed}\u{ee}\u{ef}\u{f0}\u{f1}\u{f2}\u{f3}\u{f4}\u{f5}\u{f6}\u{f8}\u{f9}\u{fa}\u{fb}\u{fc}\u{fd}\u{fe}\u{ff} ",
    ),
    (
        0x87,
        "!\u{201c}#$%&\u{b4}()*+,-./:;<=>?@[{]|_}\u{3001}\u{2f7}\u{2026}~\u{a3}\u{2020}\u{2021}^\u{2030}\u{27e8}`\u{201d}\u{2022}\u{2012}'\u{2014}\"\u{2122}\u{27e9}\u{2001}\u{2dc}\u{a5}\u{254e}\u{a7}\u{a1}\u{a2}",
    ),
    (
        0xbe,
        "\u{a8}\u{a9}\u{aa}\u{ab}\u{ac}\u{2013}\u{ae}\u{b0}\u{b1}\u{b2}\u{b3}\u{203e}\u{2e2}\u{b5}\u{b6}\u{2192}\u{b9}\u{ba}\u{bb}\u{ff65}\u{bc}\u{bd}\u{be}",
    ),
    (0xd9, "\u{bf}\u{d7}\u{f7}\u{1f4a7}\u{2605}\u{2764}\u{266a}"),
];

/// The sum of the little-endian words.
fn word_sum(block: &[u8]) -> u16 {
    block.chunks_exact(2).fold(0, |sum, word| {
        sum.wrapping_add(u16::from_le_bytes([word[0], word[1]]))
    })
}

fn is_valid(bytes: &[u8], start: usize) -> bool {
    // Another game's save starts at offset 0 and can keep a later town copy.
    let starts_like_a_town = REGION_CODES.contains(&bytes[0]) || matches!(bytes[0], 0 | 0xff);
    starts_like_a_town
        && REGION_CODES.contains(&bytes[start])
        && word_sum(&bytes[start..start + BLOCK]) == 0
}

/// Reads the copy that the game loads and writes both.
fn town_group() -> layout::Group {
    let mut group = backed_up_group("town".into(), &[0, BLOCK], BLOCK, is_valid);
    if let layout::Copies::Fixed { candidates } = &mut group.copies {
        // The first copy is passed over only when that changes what is read.
        candidates[0].passed_over = Some(rules::Condition::new(|bytes| {
            Ok(is_valid(bytes, BLOCK)
                && bytes[SERIAL] == bytes[BLOCK + SERIAL]
                && bytes[..BLOCK] != bytes[BLOCK..2 * BLOCK])
        }));
    }
    group
}

/// Recomputes the checksum of the loaded copy. MUST run after every other store.
fn checksum_store() -> rules::Store {
    let destination = scalar(CHECKSUM, Storage::U16Le);
    rules::Store {
        when: None,
        destination,
        value: rules::ReadValue::with_original(move |_, bytes| {
            let stored = u16::from_le_bytes([bytes[CHECKSUM], bytes[CHECKSUM + 1]]);
            let others = word_sum(&bytes[..BLOCK]).wrapping_sub(stored);
            Ok(i64::from(others.wrapping_neg()))
        }),
    }
}

fn name_codec() -> text::TextCodec {
    let mut codec = ascii_name_codec("", NAME_LENGTH, 0, true, "Wild World name");
    codec.mapping = text::TextMapping::Table {
        ranges: Vec::new(),
        glyphs: glyph_runs(NAME_GLYPHS).into_iter().collect(),
        aliases: BTreeMap::new(),
    };
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "no copy of the town has a region code and a valid checksum",
        |bytes| is_valid(bytes, 0) || is_valid(bytes, BLOCK),
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: vec![town_group()],
    });
    runtime.recovery = Some(backed_up_recovery("The town"));
    runtime.after_edit = vec![checksum_store()];
    let mut game = GameDefinition {
        runtime,
        ..GameDefinition::new(
            "animal-crossing-wild-world".into(),
            "Animal Crossing: Wild World".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    };
    game.description = "Edits each resident's wallet and savings and the house loan in a raw \
        256 KiB save from the USA or Europe. Names are shown only, because the game matches \
        residents by name. Items, pockets, and the town stay unchanged. Japanese and Korean saves \
        are unsupported. Requires a game-made template."
        .into();
    game.fields = town_fields();
    game.fields.extend((0..PLAYERS).flat_map(player_fields));
    debug!(
        fields = game.fields.len(),
        "built Animal Crossing: Wild World save schema"
    );
    let codecs = BTreeMap::from([(NAME_CODEC.into(), name_codec())]);
    build(vec![game], codecs, false)
}

fn name_field(id: &str, label: &str, offset: usize) -> FieldDefinition {
    name_text(
        catalog_field(id, label, offset, Storage::Ascii),
        NAME_LENGTH as u8,
        NAME_LENGTH as u8,
        NAME_CODEC,
    )
    .editable(false)
}

fn town_fields() -> Vec<FieldDefinition> {
    vec![
        name_field("town.name", "Town name", TOWN_NAME),
        catalog_field("town.house_loan", "House loan", HOUSE_LOAN, Storage::U32Le)
            .max(HOUSE_LOAN_MAXIMUM)
            .description("Bells still owed to Tom Nook for the house.".into()),
    ]
}

fn player_fields(player: usize) -> Vec<FieldDefinition> {
    let base = PLAYER + player * PLAYER_STRIDE;
    let number = player + 1;
    let field = |id: &str, label: &str, offset: usize| {
        catalog_field(
            &format!("player_{number}.{id}"),
            &format!("Player {number} {label}"),
            base + offset,
            Storage::U32Le,
        )
    };
    let fields = [
        name_field(
            &format!("player_{number}.name"),
            &format!("Player {number} name"),
            base + PLAYER_NAME,
        ),
        field("wallet", "wallet", WALLET).max(WALLET_MAXIMUM),
        field("savings", "savings", SAVINGS).max(SAVINGS_MAXIMUM),
    ];
    let id = base + PLAYER_ID;
    let lives = rules::Condition::new(move |bytes| {
        Ok(!matches!([bytes[id], bytes[id + 1]], [0, 0] | [0xff, 0xff]))
    });
    fields
        .into_iter()
        .map(|mut field| {
            field.behavior.present_when = Some(lives.clone());
            field.behavior.editable_when = Some(lives.clone());
            field
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const COPY: usize = 0x1_5fe0;

    /// Sets the checksum word of one copy so that its words sum to zero.
    fn seal(bytes: &mut [u8], start: usize) {
        let block = &mut bytes[start..start + COPY];
        block[0x1_5fdc..0x1_5fde].fill(0);
        let mut sum: u32 = 0;
        for index in (0..COPY).step_by(2) {
            sum += u32::from(block[index]) + u32::from(block[index + 1]) * 256;
        }
        let word = ((0x1_0000 - sum % 0x1_0000) % 0x1_0000) as u16;
        block[0x1_5fdc..0x1_5fde].copy_from_slice(&word.to_le_bytes());
    }

    /// Residents 1 and 3 exist. `edits` are (offset in the block, byte), applied to both copies.
    fn save(edits: &[(usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0; 0x4_0000];
        bytes[0] = 0x8a;
        // "Town" and the resident name "Erin".
        bytes[4..8].copy_from_slice(&[0x14, 0x29, 0x31, 0x28]);
        for player in [0, 2] {
            let base = 0x0c + player * 0x228c;
            bytes[base + 0x2280] = 0x22;
            bytes[base + 0x2282..base + 0x2286].copy_from_slice(&[0x05, 0x2c, 0x23, 0x28]);
            bytes[base + 0x1b40] = 100;
        }
        // Bytes that no field covers, and the letter storage.
        for offset in [0x100, 0x1_0c3c, 0x1_5fd0, 0x1_5fdf] {
            bytes[offset] = 0x5a;
        }
        for &(offset, value) in edits {
            bytes[offset] = value;
        }
        bytes.copy_within(0..COPY, COPY);
        seal(&mut bytes, 0);
        seal(&mut bytes, COPY);
        bytes[0x2_e20c..0x2_e210].fill(0x77);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn wallet(bytes: &[u8]) -> SaveValue {
        test_values(schemas, 0, bytes)["player_1.wallet"].clone()
    }

    fn warnings(bytes: &[u8]) -> Vec<String> {
        let (handler, identity) = test_handler(schemas, 0);
        handler
            .parse(&test_input(bytes), &identity)
            .unwrap()
            .warnings
    }

    #[test]
    fn fields_write_their_literal_offsets() {
        // Field, value, offset in the block, and stored bytes.
        for (field, value, offset, stored) in [
            ("player_1.wallet", 99_999, 0x1b4c, [0x9f, 0x86, 0x01, 0x00]),
            ("player_3.wallet", 0, 0x6064, [0, 0, 0, 0]),
            (
                "player_1.savings",
                999_999_999,
                0x21f0,
                [0xff, 0xc9, 0x9a, 0x3b],
            ),
            ("player_3.savings", 7, 0x6708, [7, 0, 0, 0]),
            ("town.house_loan", 948_000, 0xfae8, [0x20, 0x77, 0x0e, 0x00]),
        ] {
            let edits: Vec<_> = (offset..).zip(stored).collect();
            let after = run(&save(&[]), &[(field, number(value))]).unwrap();
            assert_eq!(after, save(&edits), "{field}");
        }
    }

    #[test]
    fn current_values_change_nothing_and_an_unused_slot_has_no_fields() {
        // The copies differ, as in a save whose serial bytes differ.
        let mut before = save(&[]);
        before[COPY + 0x1_5fdf] = 0x11;
        seal(&mut before, COPY);
        let values = test_values(schemas, 0, &before);
        // Town name, loan, and two residents of three fields.
        assert_eq!(values.len(), 8);
        assert_eq!(values["town.name"], SaveValue::Text("Town".into()));
        assert_eq!(values["player_3.name"], SaveValue::Text("Erin".into()));
        let unchanged: Vec<_> = values
            .iter()
            .filter(|(id, _)| !id.ends_with("name"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&before, &unchanged).unwrap(), before);
        for (field, value, code) in [
            ("player_2.wallet", number(1), "save_field_unknown"),
            ("player_1.wallet", number(100_000), "save_value_range"),
            (
                "player_1.savings",
                number(1_000_000_000),
                "save_value_range",
            ),
            ("town.house_loan", number(948_001), "save_value_range"),
            (
                "player_1.name",
                SaveValue::Text("Ann".into()),
                "save_field_read_only",
            ),
        ] {
            assert_eq!(
                test_error_code(run(&before, &[(field, value)])),
                code,
                "{field}"
            );
        }
    }

    #[test]
    fn matching_copies_open_without_a_warning() {
        let (handler, identity) = test_handler(schemas, 0);
        let document = handler.parse(&test_input(&save(&[])), &identity).unwrap();
        assert_eq!(document.integrity.state, SaveIntegrityState::Valid);
    }

    #[test]
    fn an_edit_starts_from_the_copy_that_the_game_loads() {
        // The second copy holds 200 bells. Its serial byte decides whether the game loads it.
        for (serial, loaded) in [(0x5a, 200), (0x11, 100)] {
            let mut bytes = save(&[]);
            bytes[COPY + 0x1b4c] = 200;
            bytes[COPY + 0x1_5fdf] = serial;
            seal(&mut bytes, COPY);
            assert_eq!(wallet(&bytes), number(loaded), "serial {serial:#x}");
            assert_eq!(warnings(&bytes), Vec::<String>::new(), "serial {serial:#x}");
            let after = run(&bytes, &[("player_1.savings", number(1))]).unwrap();
            assert_eq!(after[..COPY], after[COPY..2 * COPY]);
            assert_eq!(wallet(&after), number(loaded));
        }
        // A damaged copy is replaced by the good one.
        for damaged in [0, COPY] {
            let mut bytes = save(&[]);
            bytes[damaged + 0x1b4c] = 1;
            assert_eq!(wallet(&bytes), number(100));
            assert_eq!(
                warnings(&bytes),
                ["The town has a damaged copy. The other copy is used."]
            );
            let after = run(&bytes, &[("player_1.wallet", number(9))]).unwrap();
            assert_eq!(after, save(&[(0x1b4c, 9)]));
        }
    }

    #[test]
    fn a_damaged_region_byte_in_the_second_copy_keeps_the_first() {
        let mut bytes = save(&[]);
        bytes[COPY] = 0x32;
        assert_eq!(wallet(&bytes), number(100));
        let after = run(&bytes, &[("player_1.wallet", number(9))]).unwrap();
        assert_eq!(after, save(&[(0x1b4c, 9)]));
    }

    #[test]
    fn accepts_europe_and_rejects_other_saves() {
        let europe = save(&[(0, 0xc5)]);
        assert_eq!(wallet(&europe), number(100));
        let mut damaged = save(&[]);
        damaged[0x100] ^= 1;
        damaged[COPY + 0x100] ^= 1;
        for bytes in [
            save(&[(0, 0x32)]),
            // Another game's save, with a valid town copy left after its own data.
            {
                let mut left_over = save(&[]);
                left_over[0] = b'M';
                left_over
            },
            damaged,
            vec![0; 0x4_0000],
            vec![0xff; 0x4_0000],
            vec![0xa5; 0x4_0000],
        ] {
            assert_eq!(
                test_error_code(run(&bytes, &[("player_1.wallet", number(1))])),
                "save_checksum"
            );
        }
        for size in [0, 0x2_0000, 0x4_0001] {
            let mut bytes = save(&[]);
            bytes.resize(size, 0);
            assert!(run(&bytes, &[("player_1.wallet", number(1))]).is_err());
        }
    }
}
