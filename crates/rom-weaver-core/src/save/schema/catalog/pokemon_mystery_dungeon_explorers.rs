//! Pokémon Mystery Dungeon: Explorers of Sky, and Explorers of Time / Darkness.
//!
//! The save holds two copies of one record. Each record starts with the sum of its other
//! 32-bit words, then a signature. The first copy whose sum matches is read. Values are bit
//! fields, least significant bit first. A separate quicksave is never changed.
//!
//! Facts only:
//! - Record offsets, sums, and team name:
//!   <https://github.com/evandixon/SkyEditor.SaveEditor/tree/b351a59> (`SkySave.cs`,
//!   `TDSave.cs`).
//! - Money and rank points of Time and Darkness, `src/fmt/mystery_dungeon.rs`:
//!   <https://github.com/Lucasifium/universal-save-editor/tree/eb1c3d35b489c04e5fcd05b004aba149c754f937>.
//! - Money limits of Sky, `symbols/arm9.yml`:
//!   <https://github.com/UsernameFodder/pmdsky-debug/tree/f26d4835ffb3db4a27298b1fbbf260737b5ab239>.
//! - Rank point limit of Sky, `src/main_020504A4.c`:
//!   <https://github.com/pret/pmd-sky/tree/0952645cc9ef21b19945f9c1fd36499704dabd81>.

use super::pokemon_mystery_dungeon_team_name as team_name;
use super::*;
use tracing::debug;

/// The smallest dump that holds both copies. Larger dumps keep their extra bytes.
const SAVE_SIZE: usize = 0x20000;
const SIGNATURE_OFFSET: usize = 4;
const GROUP: &str = "save";
const MONEY_BITS: usize = 24;
const MONEY_MAXIMUM: i64 = 99_999;
const SAVINGS_MAXIMUM: i64 = 9_999_999;

struct Release {
    id: &'static str,
    name: &'static str,
    signature: &'static [u8],
    second_copy: usize,
    record_length: usize,
    team_name: usize,
    /// The first bit of the carried money.
    money_bit: usize,
    /// The first bit of the money in the bank.
    savings_bit: usize,
    rank_points: usize,
    rank_points_maximum: i64,
}

const RELEASES: [Release; 2] = [
    Release {
        id: "pokemon-mystery-dungeon-explorers-of-sky",
        name: "Pokémon Mystery Dungeon: Explorers of Sky",
        signature: b"POKE_DUN_SORA",
        second_copy: 0xc800,
        record_length: 0xb65c,
        team_name: 0x994e,
        money_bit: 0x990c * 8 + 6,
        savings_bit: 0x9915 * 8 + 6,
        rank_points: 0x9958,
        rank_points_maximum: 99_999_999,
    },
    Release {
        id: "pokemon-mystery-dungeon-explorers-of-time-darkness",
        name: "Pokémon Mystery Dungeon: Explorers of Time / Darkness",
        signature: b"POKE_DUN_TOKI_YAMI",
        second_copy: 0x10000,
        record_length: 0xdc7c,
        team_name: 0x96f7,
        money_bit: 0x96d6 * 8 + 5,
        savings_bit: 0x96dc * 8 + 5,
        rank_points: 0x9702,
        // No source states the game's limit. The top rank needs far fewer points.
        rank_points_maximum: 100_000,
    },
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        RELEASES.iter().map(game).collect(),
        team_name::codecs(),
        false,
    )
}

impl Release {
    fn word_sum(&self, bytes: &[u8], start: usize) -> u32 {
        (start + 4..start + self.record_length)
            .step_by(4)
            .fold(0_u32, |sum, offset| {
                sum.wrapping_add(layout::read_u32(bytes, offset))
            })
    }

    fn is_valid(&self, bytes: &[u8], start: usize) -> bool {
        bytes[start + SIGNATURE_OFFSET..].starts_with(self.signature)
            && layout::read_u32(bytes, start) == self.word_sum(bytes, start)
    }
}

fn game(release: &'static Release) -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "pokemon_mystery_dungeon_save",
        "the save has no valid signature and checksum",
        move |bytes| {
            [0, release.second_copy]
                .iter()
                .any(|&start| release.is_valid(bytes, start))
        },
    ));
    runtime.verifies_checksums = true;
    runtime.recovery = Some(backed_up_recovery("The save"));
    runtime.layout = Some(layout::Layout {
        groups: vec![backed_up_group(
            GROUP.into(),
            &[0, release.second_copy],
            release.record_length,
            move |bytes, start| release.is_valid(bytes, start),
        )],
    });
    runtime.after_edit = vec![
        team_name::refuse_blank(release.team_name),
        rules::Store {
            when: None,
            destination: scalar(0, Storage::U32Le),
            value: rules::ReadValue::new(move |bytes| Ok(i64::from(release.word_sum(bytes, 0)))),
        },
    ];
    let game = GameDefinition {
        description: "Edits the team's name, carried money, bank money, and rank points. An edit \
            writes both copies of the save. Pokémon, items, story progress, and a dungeon \
            quicksave stay unchanged. Requires a game-made template."
            .into(),
        fields: fields(release),
        padded_sizes: vec![0x40000, 0x80000],
        runtime,
        ..GameDefinition::new(
            release.id.into(),
            release.name.into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    };
    debug!(
        id = release.id,
        fields = game.fields.len(),
        "built Pokémon Mystery Dungeon Explorers save schema"
    );
    game
}

fn fields(release: &Release) -> Vec<FieldDefinition> {
    let money = |id: &str, label: &str, bit: usize, maximum: i64| {
        catalog_field(id, label, bit / 8, Storage::U32Le)
            .mask(((1 << MONEY_BITS) - 1) << (bit % 8))
            .max(maximum)
    };
    let mut fields = vec![
        team_name::field(release.team_name),
        money("team.money", "Money", release.money_bit, MONEY_MAXIMUM),
        money(
            "team.savings",
            "Money in the bank",
            release.savings_bit,
            SAVINGS_MAXIMUM,
        ),
        catalog_field(
            "team.rank_points",
            "Explorer rank points",
            release.rank_points,
            Storage::U32Le,
        )
        .max(release.rank_points_maximum),
    ];
    for field in &mut fields {
        field.behavior.group = Some(GROUP.into());
    }
    fields
}

#[cfg(test)]
mod tests {
    use super::*;

    const SKY: usize = 0;
    const TIME: usize = 1;
    /// Profile, signature, second copy, and record length, typed from the sources.
    const RECORDS: [(usize, &[u8], usize, usize); 2] = [
        (SKY, b"POKE_DUN_SORA", 0xc800, 0xb65c),
        (TIME, b"POKE_DUN_TOKI_YAMI", 0x10000, 0xdc7c),
    ];

    fn seal(record: &mut [u8]) {
        let sum = record[4..]
            .chunks_exact(4)
            .map(|word| u32::from_le_bytes(word.try_into().unwrap()))
            .fold(0_u32, u32::wrapping_add);
        record[..4].copy_from_slice(&sum.to_le_bytes());
    }

    /// Both copies of a record with nonzero unknown bytes and the team "Ab".
    fn save(profile: usize, size: usize, edits: &[(usize, &[u8])]) -> Vec<u8> {
        let (_, signature, second, length) = RECORDS[profile];
        let mut record = vec![0xa5; length];
        record[4..4 + signature.len()].copy_from_slice(signature);
        let name = [0x994e, 0x96f7][profile];
        record[name..name + 10].copy_from_slice(b"Ab\0\0\0\0\0\0\0\0");
        for &(offset, bytes) in edits {
            record[offset..offset + bytes.len()].copy_from_slice(bytes);
        }
        seal(&mut record);
        let mut bytes = vec![0xff; size];
        for start in [0, second] {
            bytes[start..start + length].copy_from_slice(&record);
        }
        bytes
    }

    fn run(profile: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, profile, &test_input(bytes), edits)
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    #[test]
    fn fields_write_their_literal_offsets_in_both_copies() {
        // 0xa5 bytes with the 24 bits from bit 6 or bit 5 replaced by 99999 or 9999999.
        for (profile, field, value, offset, stored) in [
            (
                SKY,
                "team.money",
                SaveValue::U32(99_999),
                0x990c,
                &[0xe5, 0xa7, 0x61, 0x80][..],
            ),
            (
                SKY,
                "team.savings",
                SaveValue::U32(9_999_999),
                0x9915,
                &[0xe5, 0x9f, 0x25, 0xa6],
            ),
            (
                SKY,
                "team.rank_points",
                SaveValue::U32(99_999_999),
                0x9958,
                &[0xff, 0xe0, 0xf5, 0x05],
            ),
            (
                SKY,
                "team.name",
                text("Poképals 2"),
                0x994e,
                b"Pok\xe9pals 2",
            ),
            (
                TIME,
                "team.money",
                SaveValue::U32(99_999),
                0x96d6,
                &[0xe5, 0xd3, 0x30, 0xa0],
            ),
            (
                TIME,
                "team.savings",
                SaveValue::U32(9_999_999),
                0x96dc,
                &[0xe5, 0xcf, 0x12, 0xb3],
            ),
            (
                TIME,
                "team.rank_points",
                SaveValue::U32(100_000),
                0x9702,
                &[0xa0, 0x86, 0x01, 0x00],
            ),
            (TIME, "team.name", text("Z"), 0x96f7, b"Z\0\0\0\0\0\0\0\0\0"),
        ] {
            for size in [0x20000, 0x40000, 0x80000] {
                let before = save(profile, size, &[]);
                let after = run(profile, &before, &[(field, value.clone())]).unwrap();
                assert_eq!(after, save(profile, size, &[(offset, stored)]), "{field}");
                assert_eq!(test_values(schemas, profile, &after)[field], value);
            }
        }
    }

    #[test]
    fn current_values_change_nothing_and_limits_are_enforced() {
        for (profile, rank_maximum) in [(SKY, 99_999_999), (TIME, 100_000)] {
            // In-range money and rank points.
            let offsets = [[0x990c, 0x9915, 0x9958], [0x96d6, 0x96dc, 0x9702]][profile];
            let zeroed = offsets.map(|offset| (offset, &[0_u8; 4][..]));
            let before = save(profile, 0x40000, &zeroed);
            let values = test_values(schemas, profile, &before);
            assert_eq!(values.len(), 4);
            let unchanged: Vec<_> = values
                .iter()
                .map(|(id, value)| (id.as_str(), value.clone()))
                .collect();
            assert_eq!(run(profile, &before, &unchanged).unwrap(), before);
            for (field, maximum) in [
                ("team.money", 99_999),
                ("team.savings", 9_999_999),
                ("team.rank_points", rank_maximum),
            ] {
                let zero = run(profile, &before, &[(field, SaveValue::U32(0))]).unwrap();
                assert_eq!(
                    test_values(schemas, profile, &zero)[field],
                    SaveValue::U32(0)
                );
                assert_eq!(
                    test_error_code(run(
                        profile,
                        &before,
                        &[(field, SaveValue::U32(maximum + 1))]
                    )),
                    "save_value_range"
                );
            }
            for (name, code) in [
                ("", "pmd_team_name_blank"),
                ("   ", "pmd_team_name_blank"),
                ("Elevenchars", "save_name_length"),
                ("~", "save_name_charset"),
            ] {
                assert_eq!(
                    test_error_code(run(profile, &before, &[("team.name", text(name))])),
                    code,
                    "{name}"
                );
            }
        }
    }

    #[test]
    fn a_stored_value_above_the_limit_or_an_unknown_name_byte_blocks_nothing_else() {
        let before = save(TIME, 0x20000, &[(0x96f7, b"\x81b")]);
        assert_eq!(
            test_values(schemas, TIME, &before)["team.name"],
            text("\u{fffd}b")
        );
        let after = run(TIME, &before, &[("team.money", SaveValue::U32(5))]).unwrap();
        assert_eq!(after[0x96f7..0x96f9], *b"\x81b");
        assert_eq!(after[0x9702..0x9706], [0xa5; 4]);
    }

    #[test]
    fn the_second_copy_is_read_when_the_first_is_damaged() {
        for (profile, _, second, _) in RECORDS {
            let mut damaged = save(profile, 0x20000, &[]);
            damaged[0x100] ^= 1;
            let after = run(profile, &damaged, &[("team.money", SaveValue::U32(7))]).unwrap();
            let repaired = save(profile, 0x20000, &[]);
            let expected = run(profile, &repaired, &[("team.money", SaveValue::U32(7))]).unwrap();
            assert_eq!(after, expected, "second copy at {second:#x}");
        }
    }

    #[test]
    fn rejects_other_files() {
        for (profile, _, second, length) in RECORDS {
            let other = RECORDS[1 - profile].0;
            assert_eq!(
                test_error_code(run(other, &save(profile, 0x20000, &[]), &[])),
                "save_checksum"
            );
            // The sum, a summed byte, and the last byte of both copies.
            for offset in [0, 4, length - 1] {
                let mut bytes = save(profile, 0x20000, &[]);
                bytes[offset] ^= 1;
                bytes[second + offset] ^= 1;
                assert_eq!(
                    test_error_code(run(profile, &bytes, &[])),
                    "save_checksum",
                    "offset {offset}"
                );
            }
            for fill in [0x00, 0xff, 0xa5] {
                assert_eq!(
                    test_error_code(run(profile, &vec![fill; 0x20000], &[])),
                    "save_checksum"
                );
            }
            for size in [0x1ffff, 0x20001] {
                let mut bytes = save(profile, 0x20000, &[]);
                bytes.resize(size, 0);
                assert!(run(profile, &bytes, &[]).is_err(), "size {size}");
            }
        }
    }
}
