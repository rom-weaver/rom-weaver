//! Super Monkey Ball (GameCube `.gci`, USA and Japan).
//!
//! Layout, limits, and the checksum are facts from the
//! [smb-decomp](https://github.com/camthesaxman/smb-decomp/tree/5cd6ffccf3f8508231c7cd9cce5b722be4465a2b)
//! project: `src/types.h` (`MemcardGameData`), `src/memcard.c`, `src/code_5.c`,
//! `src/course.c`, and `src/name_entry.c`. No code was copied.
//! The USA and Japanese layouts are confirmed on one real save each.
//! No European save or source was found, so that release is not accepted.

use super::gamecube_card::{self, Region};
use super::*;
use rules::{ReadValue, Scalar, Store};

const DATA: usize = gamecube_card::HEADER_SIZE;
/// The checksum is CRC-16/GENIBUS over the rest of the game's data.
const CHECKSUM: usize = DATA;
const CHECKED: std::ops::Range<usize> = DATA + 2..DATA + 0x5c04;
const VERSION: usize = DATA + 2;
/// The game's own state follows the banner, icon, and comment.
const STATE: usize = DATA + 0x5844;
/// One bit per floor that practice mode offers, in four big-endian words.
const VISITED: usize = STATE + 0x90;
const UNLOCKS: usize = STATE + 0x2bf;
const PLAY_POINTS: usize = STATE + 0x2c0;
const BEST_PLAY_POINTS: usize = STATE + 0x2c4;
/// Five records per difficulty, 16 bytes each, after the table's size word.
const RECORDS: usize = STATE + 0x2cc;
const RECORD_LENGTH: usize = 16;
const PLACES: usize = 5;
const SCORE: usize = 4;

const MINIGAMES_MASK: u8 = 0b111;
/// The game sets this once all five extra continues are bought.
const ALL_CONTINUES_BIT: u8 = 1 << 3;
const CONTINUES_MASK: u8 = 0b0111_0000;
const EXTRA_CONTINUES: u8 = 5;

/// ID, label, floor count, and first bit of each course in [`VISITED`].
const COURSES: [(&str, &str, usize, usize); 7] = [
    ("beginner", "Beginner", 10, 0),
    ("advanced", "Advanced", 30, 10),
    ("expert", "Expert", 50, 40),
    ("beginner_extra", "Beginner Extra", 3, 90),
    ("advanced_extra", "Advanced Extra", 5, 95),
    ("expert_extra", "Expert Extra", 10, 100),
    ("master", "Master", 10, 110),
];
const DIFFICULTIES: [(&str, &str); 3] = [
    ("beginner", "Beginner"),
    ("advanced", "Advanced"),
    ("expert", "Expert"),
];

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "super-monkey-ball",
    title: "Super Monkey Ball",
    description: "Edits minigame unlocks, extra continues, Play Points, practice floors, and high \
        scores in a GameCube .gci save and repairs its checksum. Extra continues need all three \
        minigames. High scores must stay in order. Names, minigame records, and options stay \
        unchanged. USA and Japan.",
    prefixes: &[b"GMBE8P\xff", b"GMBJ8P\xff"],
    size: gamecube_card::file_size(3),
    extra: Some(|bytes| {
        bytes[8..].starts_with(b"super_monkey_ball.sys\0")
            && bytes[VERSION..VERSION + 2] == [0, 0x16]
    }),
};

fn crc(bytes: &[u8]) -> u16 {
    !crc16_ccitt(0xffff, bytes[CHECKED].iter().copied())
}

fn unlock_fields() -> Vec<FieldDefinition> {
    let mut fields: Vec<FieldDefinition> = ["Billiards", "Bowling", "Golf"]
        .into_iter()
        .enumerate()
        .map(|(bit, name)| {
            catalog_field(
                &format!("unlocks.{}", id_part(name)),
                &format!("Monkey {name} unlocked"),
                UNLOCKS,
                Storage::Bit,
            )
            .bit(bit as u8)
        })
        .collect();
    fields.push(
        catalog_field(
            "unlocks.extra_continues",
            "Extra continues bought",
            UNLOCKS,
            Storage::U8,
        )
        .mask(u32::from(CONTINUES_MASK))
        .max(i64::from(EXTRA_CONTINUES)),
    );
    for (id, label, offset) in [
        ("play_points.current", "Play Points", PLAY_POINTS),
        (
            "play_points.best",
            "Highest Play Point record",
            BEST_PLAY_POINTS,
        ),
    ] {
        fields.push(catalog_field(id, label, offset, Storage::U32Be).max(9999));
    }
    fields
}

fn floor_fields() -> Vec<FieldDefinition> {
    COURSES
        .into_iter()
        .flat_map(|(id, name, floors, first)| {
            (0..floors).map(move |floor| {
                let bit = first + floor;
                let byte = VISITED + bit / 32 * 4 + 3 - bit % 32 / 8;
                catalog_field(
                    &format!("practice_{id}.floor_{:02}", floor + 1),
                    &format!("{name} floor {} in practice", floor + 1),
                    byte,
                    Storage::Bit,
                )
                .bit((bit % 8) as u8)
            })
        })
        .collect()
}

fn score_offset(difficulty: usize, place: usize) -> usize {
    RECORDS + (difficulty * PLACES + place) * RECORD_LENGTH + SCORE
}

fn score_fields() -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for (difficulty, (id, name)) in DIFFICULTIES.into_iter().enumerate() {
        for place in 0..PLACES {
            fields.push(
                catalog_field(
                    &format!("{id}_scores.place_{}", place + 1),
                    &format!("{name} high score {}", place + 1),
                    score_offset(difficulty, place),
                    Storage::U32Be,
                )
                // The ranking screen shows seven digits.
                .max(9_999_999),
            );
        }
    }
    fields
}

/// Refuses an edit that buys continues without all minigames, then keeps the linked bit.
fn continues_store() -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset: UNLOCKS,
            storage: Storage::U8,
            mask: None,
        },
        value: ReadValue::with_original(|original, bytes| {
            let flags = bytes[UNLOCKS];
            let linked = MINIGAMES_MASK | CONTINUES_MASK;
            if flags & linked == original[UNLOCKS] & linked {
                return Ok(i64::from(flags));
            }
            let continues = (flags & CONTINUES_MASK) >> 4;
            if continues > 0 && flags & MINIGAMES_MASK != MINIGAMES_MASK {
                return Err(validation(
                    "super_monkey_ball_continues_need_minigames",
                    "extra continues need Monkey Billiards, Bowling, and Golf unlocked",
                ));
            }
            let all = if continues >= EXTRA_CONTINUES {
                ALL_CONTINUES_BIT
            } else {
                0
            };
            Ok(i64::from(flags & !ALL_CONTINUES_BIT | all))
        }),
    }
}

/// Refuses an edit that leaves a ranking table out of order. The game inserts by score.
fn score_order_store(difficulty: usize) -> Store {
    let destination = Scalar {
        offset: score_offset(difficulty, 0),
        storage: Storage::U32Be,
        mask: None,
    };
    Store {
        when: None,
        destination,
        value: ReadValue::with_original(move |original, bytes| {
            let scores = |save: &[u8]| {
                std::array::from_fn::<_, PLACES, _>(|place| {
                    gamecube_card::be32(save, score_offset(difficulty, place))
                })
            };
            let after = scores(bytes);
            if after != scores(original) && !after.is_sorted_by(|higher, lower| higher >= lower) {
                return Err(validation(
                    "super_monkey_ball_score_order",
                    "each high score must be at least the one below it",
                ));
            }
            Ok(i64::from(after[0]))
        }),
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut fields = unlock_fields();
    fields.extend(floor_fields());
    fields.extend(score_fields());
    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.after_edit.push(continues_store());
    for difficulty in 0..DIFFICULTIES.len() {
        game.runtime.after_edit.push(score_order_store(difficulty));
    }
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "super_monkey_ball_checksum",
            message: "the Super Monkey Ball save checksum is invalid",
            stored: &[(CHECKSUM, Storage::U16Be)],
        },
        |_| true,
        |bytes| vec![u32::from(crc(bytes))],
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{fixture, put};
    use super::*;

    const SIZE: usize = 0x6040;

    fn reference_crc(bytes: &[u8]) -> u16 {
        let mut register = 0xffff_u16;
        for byte in &bytes[0x42..0x5c44] {
            for shift in (0..8).rev() {
                let out = (register >> 15) ^ u16::from((byte >> shift) & 1);
                register = (register << 1) ^ (out * 0x1021);
            }
        }
        !register
    }

    fn seal(bytes: &mut [u8]) {
        let value = reference_crc(bytes);
        put(bytes, 0x40, 2, u32::from(value));
    }

    /// No unlocks, no continues, and each table holds 500 down to 100.
    fn input() -> Vec<u8> {
        let mut bytes = fixture(b"GMBE8P\xff", SIZE);
        bytes[8..40].fill(0);
        bytes[8..29].copy_from_slice(b"super_monkey_ball.sys");
        bytes[0x42..0x44].copy_from_slice(&[0, 0x16]);
        bytes[0x5914..0x5924].fill(0);
        bytes[0x5b43] = 0x80;
        put(&mut bytes, 0x5b44, 4, 700);
        put(&mut bytes, 0x5b48, 4, 8021);
        for place in 0..15 {
            put(
                &mut bytes,
                0x5b54 + place * 16,
                4,
                500 - (place as u32 % 5) * 100,
            );
        }
        seal(&mut bytes);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn recognized(bytes: &[u8]) -> bool {
        matches!(
            test_handler(schemas, 0)
                .0
                .recognize(&test_input(bytes))
                .outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn number_edits_change_only_the_field_and_checksum() {
        let input = input();
        // (field, file offset, width, value)
        let table = [
            ("play_points.current", 0x5b44, 4, 9999),
            ("play_points.best", 0x5b48, 4, 0),
            ("beginner_scores.place_1", 0x5b54, 4, 9_999_999),
            ("beginner_scores.place_5", 0x5b94, 4, 0),
            ("advanced_scores.place_1", 0x5ba4, 4, 600),
            ("expert_scores.place_1", 0x5bf4, 4, 600),
            ("expert_scores.place_5", 0x5c34, 4, 200),
        ];
        for (id, offset, width, value) in table {
            let output = run(&input, &[(id, SaveValue::U32(value))]).unwrap();
            let mut expected = input.clone();
            put(&mut expected, offset, width, value);
            seal(&mut expected);
            assert_eq!(output, expected, "{id}");
        }
    }

    #[test]
    fn unlock_and_floor_edits_set_one_bit() {
        let input = input();
        // (field, file offset, stored byte)
        let table = [
            ("unlocks.billiards", 0x5b43, 0x81),
            ("unlocks.bowling", 0x5b43, 0x82),
            ("unlocks.golf", 0x5b43, 0x84),
            ("practice_beginner.floor_01", 0x5917, 0x01),
            ("practice_beginner.floor_10", 0x5916, 0x02),
            ("practice_advanced.floor_01", 0x5916, 0x04),
            ("practice_advanced.floor_30", 0x591b, 0x80),
            ("practice_expert.floor_01", 0x591a, 0x01),
            ("practice_expert.floor_50", 0x591c, 0x02),
            ("practice_beginner_extra.floor_01", 0x591c, 0x04),
            ("practice_beginner_extra.floor_03", 0x591c, 0x10),
            ("practice_advanced_extra.floor_01", 0x591c, 0x80),
            ("practice_advanced_extra.floor_05", 0x5923, 0x08),
            ("practice_expert_extra.floor_01", 0x5923, 0x10),
            ("practice_expert_extra.floor_10", 0x5922, 0x20),
            ("practice_master.floor_01", 0x5922, 0x40),
            ("practice_master.floor_10", 0x5921, 0x80),
        ];
        for (id, offset, stored) in table {
            let output = run(&input, &[(id, SaveValue::Bool(true))]).unwrap();
            let mut expected = input.clone();
            expected[offset] = stored;
            seal(&mut expected);
            assert_eq!(output, expected, "{id}");
        }
    }

    #[test]
    fn extra_continues_need_all_minigames_and_set_the_linked_bit() {
        let input = input();
        let unlocks = ["unlocks.billiards", "unlocks.bowling", "unlocks.golf"];
        let edits = |continues| {
            let mut edits = vec![("unlocks.extra_continues", SaveValue::U32(continues))];
            edits.extend(unlocks.map(|id| (id, SaveValue::Bool(true))));
            edits
        };
        let all = run(&input, &edits(5)).unwrap();
        assert_eq!(all[0x5b43], 0xdf);
        let four = run(&all, &[("unlocks.extra_continues", SaveValue::U32(4))]).unwrap();
        assert_eq!(four[0x5b43], 0xc7);
        assert_eq!(run(&input, &edits(1)).unwrap()[0x5b43], 0x97);
        let code = "super_monkey_ball_continues_need_minigames";
        for (bytes, id, value) in [
            (&input, "unlocks.extra_continues", SaveValue::U32(1)),
            (&all, "unlocks.golf", SaveValue::Bool(false)),
        ] {
            assert_eq!(test_error_code(run(bytes, &[(id, value)])), code, "{id}");
        }
        assert!(run(&input, &edits(6)).is_err());
    }

    #[test]
    fn scores_must_stay_in_order() {
        let input = input();
        for (id, value) in [
            ("beginner_scores.place_1", 399),
            ("advanced_scores.place_3", 401),
            ("expert_scores.place_5", 201),
        ] {
            let result = run(&input, &[(id, SaveValue::U32(value))]);
            assert_eq!(test_error_code(result), "super_monkey_ball_score_order");
        }
        let mut unsorted = input;
        put(&mut unsorted, 0x5b54, 4, 1);
        seal(&mut unsorted);
        let edit = [("play_points.current", SaveValue::U32(1))];
        assert_eq!(run(&unsorted, &edit).unwrap()[0x5b54..0x5b58], [0, 0, 0, 1]);
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        let mut input = input();
        // Continues beyond the field's range stay as they are.
        input[0x5b43] = 0x70;
        seal(&mut input);
        let values = test_values(schemas, 0, &input);
        let edits: Vec<(&str, SaveValue)> = values
            .iter()
            .filter(|(id, _)| *id != "unlocks.extra_continues")
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(edits.len(), 3 + 2 + 118 + 15);
        assert_eq!(run(&input, &edits).unwrap(), input);
    }

    #[test]
    fn values_past_each_limit_are_refused() {
        for (id, value) in [
            ("play_points.current", 10_000),
            ("play_points.best", 10_000),
            ("beginner_scores.place_1", 10_000_000),
        ] {
            assert!(
                run(&input(), &[(id, SaveValue::U32(value))]).is_err(),
                "{id}"
            );
        }
    }

    #[test]
    fn recognition_needs_the_game_name_version_and_checksum() {
        let valid = input();
        assert!(recognized(&valid));
        let mut japan = valid.clone();
        japan[3] = b'J';
        assert!(recognized(&japan));
        for offset in [3, 8, 0x100, 0x5c43] {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            assert!(!recognized(&bytes), "byte {offset:#x}");
        }
        for (offset, value) in [(3, b'P'), (8, b'x'), (0x43, 0x15)] {
            let mut bytes = valid.clone();
            bytes[offset] = value;
            seal(&mut bytes);
            assert!(!recognized(&bytes), "byte {offset:#x}");
        }
        assert!(!recognized(&valid[..SIZE - 1]));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(&vec![fill; SIZE]), "{fill:#x}");
            let mut bytes = valid.clone();
            bytes[0x40..].fill(fill);
            assert!(!recognized(&bytes), "body {fill:#x}");
        }
    }
}
