//! Mario Kart: Double Dash!! (GameCube `.gci`, Europe and USA).
//!
//! The decompilation lists MarioClub_us and Release_eu in configure.py.
//! Layout, checksum, scramble, and unlock bits follow the CC0 [mkdd decompilation](https://github.com/doldecomp/mkdd/tree/0c3baef1ba96867f4ebbcdde02f7a43624224a85):
//! [`SystemFile`](https://github.com/doldecomp/mkdd/blob/0c3baef1ba96867f4ebbcdde02f7a43624224a85/src/Osako/SystemFile.cpp) and
//! [`SystemRecord`](https://github.com/doldecomp/mkdd/blob/0c3baef1ba96867f4ebbcdde02f7a43624224a85/include/Osako/SystemRecord.h).

use super::gamecube_card::{self, be32};
use super::*;
use rules::{Check, Condition, ReadValue, Store};
use std::ops::Range;

const BLOCK: usize = gamecube_card::BLOCK_SIZE;
/// The first block holds the banner and its own checksum.
const HEADER: usize = gamecube_card::HEADER_SIZE;
/// Start of the first of two data copies.
const COPY: usize = HEADER + BLOCK;
const COPIES: [usize; 2] = [COPY, COPY + BLOCK];
// Offsets within a block.
const RECORD: Range<usize> = 0x40..0x614;
const SCRAMBLE_KEY: usize = 0x1ff0;
const MARKER: usize = 0x1ff3;
const CHECKSUM: usize = BLOCK - 4;
/// Times the record was saved; the game loads the copy with the higher count.
const SAVE_COUNT: usize = RECORD.start + 0x5d0;
// Offsets of the record fields in the first copy.
const SECRET_KARTS: usize = COPY + RECORD.start + 0x4;
const GAME_FLAGS: usize = COPY + RECORD.start + 0x6;
const PLAYER_NAME: usize = COPY + RECORD.start + 0xb;
const CUP_RECORDS: usize = COPY + RECORD.start + 0x10;
const TIME_RECORDS: usize = COPY + RECORD.start + 0x150;
const BEST_LAPS: usize = COPY + RECORD.start + 0x510;
const CUP_RECORD_SIZE: usize = 0x10;
const TIME_RECORD_SIZE: usize = 0xc;
const TIME_RANKS: usize = 5;
/// The stored value of an empty time, 99:59.999.
const NO_TIME: i64 = 5_999_999;
const NAME_LENGTH: usize = 3;
/// The characters of the name entry reels.
const NAME_CHARACTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-!?. ";
const NAME_CODEC: &str = "mario_kart_double_dash_name";
const GROUP: &str = "record";

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "mario-kart-double-dash",
    title: "Mario Kart: Double Dash!!",
    description: "Edits unlocked karts and features, Grand Prix results, Time Trial records, and the record name in the current copy of a GameCube .gci system file and repairs its checksum. Europe and USA.",
    prefixes: &[b"GM4P01\xff", b"GM4E01\xff"],
    size: gamecube_card::file_size(3),
    extra: None,
};

/// Bit order of the unlocked-kart word.
const KARTS: [(&str, &str); 13] = [
    ("rattle_buggy", "Rattle Buggy"),
    ("para_wing", "Para Wing"),
    ("barrel_train", "Barrel Train"),
    ("bullet_blaster", "Bullet Blaster"),
    ("toad_kart", "Toad Kart"),
    ("toadette_kart", "Toadette Kart"),
    ("green_fire", "Green Fire"),
    ("bloom_coach", "Bloom Coach"),
    ("turbo_birdo", "Turbo Birdo"),
    ("waluigi_racer", "Waluigi Racer"),
    ("piranha_pipes", "Piranha Pipes"),
    ("boo_pipes", "Boo Pipes"),
    ("parade_kart", "Parade Kart"),
];

/// Bit order of the unlocked-feature word.
const UNLOCKS: [(&str, &str); 9] = [
    ("toad_and_toadette", "Toad and Toadette"),
    ("petey_piranha_and_king_boo", "Petey Piranha and King Boo"),
    ("mirror_mode", "Mirror Mode"),
    ("special_cup", "Special Cup"),
    ("all_cup_tour", "All-Cup Tour"),
    ("ending", "ending"),
    ("special_ending", "special ending"),
    ("luigis_mansion", "Luigi's Mansion battle course"),
    ("tilt_a_kart", "Tilt-A-Kart battle course"),
];

/// Cup order of the result table, with each cup's highest possible points.
const CUPS: [(&str, &str, i64); 5] = [
    ("mushroom_cup", "Mushroom Cup", 40),
    ("flower_cup", "Flower Cup", 40),
    ("star_cup", "Star Cup", 40),
    ("special_cup", "Special Cup", 40),
    ("all_cup_tour", "All-Cup Tour", 160),
];

const CLASSES: [(&str, &str); 4] = [
    ("50cc", "50cc"),
    ("100cc", "100cc"),
    ("150cc", "150cc"),
    ("mirror", "Mirror"),
];

/// Course order of the time tables.
const COURSES: [(&str, &str); 16] = [
    ("baby_park", "Baby Park"),
    ("peach_beach", "Peach Beach"),
    ("daisy_cruiser", "Daisy Cruiser"),
    ("luigi_circuit", "Luigi Circuit"),
    ("mario_circuit", "Mario Circuit"),
    ("yoshi_circuit", "Yoshi Circuit"),
    ("mushroom_bridge", "Mushroom Bridge"),
    ("mushroom_city", "Mushroom City"),
    ("waluigi_stadium", "Waluigi Stadium"),
    ("wario_colosseum", "Wario Colosseum"),
    ("dino_dino_jungle", "Dino Dino Jungle"),
    ("dk_mountain", "DK Mountain"),
    ("bowsers_castle", "Bowser's Castle"),
    ("rainbow_road", "Rainbow Road"),
    ("dry_dry_desert", "Dry Dry Desert"),
    ("sherbet_land", "Sherbet Land"),
];

/// XORs each record word with the output of the game's linear congruential generator.
/// The seed is the key near the block's end. A second call restores the input.
fn scramble(copies: &mut [u8]) {
    for block in copies.chunks_exact_mut(BLOCK) {
        let mut state = u32::from(u16::from_be_bytes([
            block[SCRAMBLE_KEY],
            block[SCRAMBLE_KEY + 1],
        ]));
        for word in block[RECORD].chunks_exact_mut(4) {
            state = state.wrapping_mul(0x0019_660d).wrapping_add(0x3c6e_f35f);
            for (byte, mask) in word.iter_mut().zip(state.to_be_bytes()) {
                *byte ^= mask;
            }
        }
    }
}

fn block_valid(bytes: &[u8], start: usize) -> bool {
    let block = &bytes[start..start + BLOCK];
    block[MARKER] == 0xc3 && crate::save::schema::crc32(&block[..CHECKSUM]) == be32(block, CHECKSUM)
}

fn field(id: String, label: String, offset: usize, storage: Storage) -> FieldDefinition {
    catalog_field(&id, &label, offset, storage).behavior(field::FieldBehavior {
        group: Some(GROUP.into()),
        ..Default::default()
    })
}

/// A field that exists only while `present` holds.
fn record_field(
    definition: FieldDefinition,
    present: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> FieldDefinition {
    let mut behavior = gamecube_card::when_active(present);
    behavior.group = Some(GROUP.into());
    definition.behavior(behavior)
}

fn flag_fields(
    prefix: &str,
    names: &'static [(&str, &str)],
    word: usize,
) -> impl Iterator<Item = FieldDefinition> {
    names.iter().enumerate().map(move |(bit, (id, name))| {
        field(
            format!("{prefix}.{id}"),
            format!("Unlocked {name}"),
            word + 1 - bit / 8,
            Storage::Bit,
        )
        .bit((bit % 8) as u8)
    })
}

fn cup_fields() -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for (cup, (cup_id, cup_name, max_points)) in CUPS.iter().enumerate() {
        for (class, (class_id, class_name)) in CLASSES.iter().enumerate() {
            let record = CUP_RECORDS + (cup * CLASSES.len() + class) * CUP_RECORD_SIZE;
            let cleared = move |bytes: &[u8]| bytes[record + 6] & 1 != 0;
            fields.push(record_field(
                field(
                    format!("{cup_id}.trophy_{class_id}"),
                    format!("{cup_name} {class_name} trophy"),
                    record + 4,
                    Storage::U8,
                )
                .choices(choices(&[("gold", 0), ("silver", 1), ("bronze", 2)])),
                cleared,
            ));
            fields.push(record_field(
                field(
                    format!("{cup_id}.points_{class_id}"),
                    format!("{cup_name} {class_name} points"),
                    record + 5,
                    Storage::U8,
                )
                .min(0)
                .max(*max_points),
                cleared,
            ));
        }
    }
    fields
}

fn time_record(course: usize, rank: usize) -> usize {
    TIME_RECORDS + (course * TIME_RANKS + rank) * TIME_RECORD_SIZE
}

fn time_field(id: String, label: String, record: usize) -> FieldDefinition {
    record_field(
        field(id, label, record + 8, Storage::U32Be)
            .min(1)
            .max(NO_TIME - 1),
        // Kart 0xff marks an empty record.
        move |bytes| bytes[record + 2] != 0xff,
    )
}

fn time_fields() -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for (course, (course_id, course_name)) in COURSES.iter().enumerate() {
        for rank in 0..TIME_RANKS {
            fields.push(time_field(
                format!("{course_id}.time_{}", rank + 1),
                format!("{course_name} time {} (milliseconds)", rank + 1),
                time_record(course, rank),
            ));
        }
        fields.push(time_field(
            format!("{course_id}.best_lap"),
            format!("{course_name} best lap (milliseconds)"),
            BEST_LAPS + course * TIME_RECORD_SIZE,
        ));
    }
    fields
}

fn course_times(bytes: &[u8], course: usize) -> [u32; TIME_RANKS] {
    std::array::from_fn(|rank| be32(bytes, time_record(course, rank) + 8))
}

/// Refuses an edit that leaves a course's ranked times out of order.
fn time_order_rule(course: usize) -> Store {
    let first = time_record(course, 0) + 8;
    Store {
        when: None,
        destination: scalar(first, Storage::U32Be),
        value: ReadValue::with_original(move |original, bytes| {
            let times = course_times(bytes, course);
            if times != course_times(original, course) && !times.is_sorted() {
                return Err(validation(
                    "mario_kart_time_order",
                    "a course's times must not be faster than the rank above them",
                ));
            }
            Ok(i64::from(be32(bytes, first)))
        }),
    }
}

/// The name entry always writes three characters.
fn name_length_rule() -> Store {
    let name = PLAYER_NAME..PLAYER_NAME + NAME_LENGTH;
    Store {
        when: None,
        destination: scalar(PLAYER_NAME, Storage::U8),
        value: ReadValue::with_original(move |original, bytes| {
            if bytes[name.clone()] != original[name.clone()] && bytes[name.clone()].contains(&0) {
                return Err(validation(
                    "mario_kart_name_length",
                    "the record name must be exactly 3 characters",
                ));
            }
            Ok(i64::from(bytes[PLAYER_NAME]))
        }),
    }
}

fn copy_group() -> layout::Group {
    let candidates = COPIES
        .iter()
        .map(|&start| layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: COPY,
                physical_offset: start,
                length: BLOCK,
            }],
            predicates: vec![Condition::new(move |save| Ok(block_valid(save, start)))],
            counter: Some(scalar(start + SAVE_COUNT, Storage::U32Be)),
            ..Default::default()
        })
        .collect();
    layout::Group {
        id: GROUP.into(),
        logical_offset: COPY,
        logical_length: BLOCK,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::NewestCounter,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut fields = vec![name_text(
        field(
            "player.record_name".into(),
            "Name for new records".into(),
            PLAYER_NAME,
            Storage::Ascii,
        ),
        NAME_LENGTH as u8,
        NAME_LENGTH as u8,
        NAME_CODEC,
    )];
    fields.extend(flag_fields("karts", &KARTS, SECRET_KARTS));
    fields.extend(flag_fields("unlocks", &UNLOCKS, GAME_FLAGS));
    fields.extend(cup_fields());
    fields.extend(time_fields());

    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.codec = Some(runtime::ByteCodec {
        region: COPY..SPEC.size,
        decode: scramble,
        encode: scramble,
    });
    game.runtime.layout = Some(layout::Layout {
        groups: vec![copy_group()],
    });
    gamecube_card::register_check(
        &mut game,
        Check {
            when: None,
            assert: Condition::new(|bytes| Ok(block_valid(bytes, COPY))),
            code: "mario_kart_copy_checksum".into(),
            message: "neither Mario Kart: Double Dash!! data copy has a valid checksum".into(),
            section_id: None,
            warning: None,
        },
    );
    gamecube_card::register_check(
        &mut game,
        Check {
            when: None,
            assert: Condition::new(|bytes| Ok(block_valid(bytes, HEADER))),
            code: "mario_kart_header_checksum".into(),
            message: "the Mario Kart: Double Dash!! header checksum is invalid".into(),
            section_id: None,
            warning: None,
        },
    );
    game.runtime.verifies_checksums = true;
    game.runtime.after_edit.push(name_length_rule());
    game.runtime
        .after_edit
        .extend((0..COURSES.len()).map(time_order_rule));
    game.runtime.after_edit.push(Store {
        when: None,
        destination: scalar(COPY + CHECKSUM, Storage::U32Be),
        value: ReadValue::new(|bytes| {
            Ok(i64::from(crate::save::schema::crc32(
                &bytes[COPY..COPY + CHECKSUM],
            )))
        }),
    });

    let mut codec = ascii_name_codec(NAME_CHARACTERS, NAME_LENGTH, 0, false, "record name");
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    build(
        vec![game],
        BTreeMap::from([(NAME_CODEC.into(), codec)]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, edit, fixture, put, recognized};
    use super::*;

    const ID: &str = "mario-kart-double-dash";
    const FIRST: usize = 0x2040;
    const SECOND: usize = 0x4040;

    fn crc(bytes: &[u8]) -> u32 {
        !bytes.iter().fold(u32::MAX, |mut crc, byte| {
            crc ^= u32::from(*byte);
            for _ in 0..8 {
                crc = (crc >> 1) ^ (0xedb8_8320 * (crc & 1));
            }
            crc
        })
    }

    fn crypt(save: &mut [u8]) {
        for block in [FIRST, SECOND] {
            let mut state = u64::from(save[block + 0x1ff0]) * 256 + u64::from(save[block + 0x1ff1]);
            for word in (0x40..0x614).step_by(4) {
                state = (state * 1_664_525 + 1_013_904_223) % (1 << 32);
                for byte in 0..4 {
                    save[block + word + byte] ^= (state >> (24 - 8 * byte)) as u8;
                }
            }
        }
    }

    fn seal(save: &mut [u8], block: usize) {
        let value = crc(&save[block..block + 0x1ffc]);
        put(save, block + 0x1ffc, 4, value);
    }

    /// Both copies unscrambled, the second one newer.
    /// Mushroom Cup 50cc and two Baby Park times are recorded.
    fn plain() -> Vec<u8> {
        let mut save = fixture(b"GM4E01\xff", 0x6040);
        for (block, count) in [(FIRST, 3), (SECOND, 4)] {
            save[block + 0x1ff3] = 0xc3;
            save[block + 0x40..block + 0x614].fill(0);
            put(&mut save, block + 0x44, 4, 0x1001_0101);
            save[block + 0x4b..block + 0x4f].copy_from_slice(b"ABC\0");
            // Cup records: cleared flag only for the first one.
            save[block + 0x56] = 1;
            for record in 0..96 {
                put(&mut save, block + 0x190 + record * 12, 4, 0x0102_ff00);
                put(&mut save, block + 0x198 + record * 12, 4, 5_999_999);
            }
            for (rank, time) in [(0, 70_000), (1, 80_000)] {
                put(&mut save, block + 0x190 + rank * 12, 4, 0x0102_0021);
                put(&mut save, block + 0x198 + rank * 12, 4, time);
            }
            put(&mut save, block + 0x610, 4, count);
        }
        save[0x40 + 0x1ff3] = 0xc3;
        for block in [0x40, FIRST, SECOND] {
            seal(&mut save, block);
        }
        save
    }

    fn scrambled(mut save: Vec<u8>) -> Vec<u8> {
        crypt(&mut save);
        save
    }

    fn text(field: &str, value: &str) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value: SaveValue::Text(value.into()),
        }
    }

    fn boolean(field: &str, value: bool) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value: SaveValue::Bool(value),
        }
    }

    /// The scrambled save expected after `change` to the current copy.
    fn expected(change: impl Fn(&mut [u8])) -> Vec<u8> {
        let mut save = plain();
        change(&mut save[SECOND..SECOND + 0x2000]);
        seal(&mut save, SECOND);
        scrambled(save)
    }

    #[test]
    fn scramble_uses_the_games_generator() {
        let mut copy = vec![0; 0x2000];
        scramble(&mut copy);
        // Seed 0 gives the generator's increment first.
        assert_eq!(copy[0x40..0x44], [0x3c, 0x6e, 0xf3, 0x5f]);
        assert_eq!(copy[0x614], 0);
    }

    #[test]
    fn numbers_are_written_at_their_offsets_in_the_current_copy() {
        // (field, offset in a block, width, value)
        let table = [
            ("mushroom_cup.points_50cc", 0x55, 1, 40),
            ("baby_park.time_1", 0x198, 4, 1),
            ("baby_park.time_2", 0x1a4, 4, 5_999_998),
        ];
        let input = scrambled(plain());
        for (field, offset, width, value) in table {
            let output = apply(schemas, ID, &input, &[edit(field, value)]).unwrap();
            let want = expected(|block| put(block, offset, width, value));
            assert_eq!(output, want, "{field}");
        }
    }

    #[test]
    fn a_trophy_is_chosen_by_name() {
        let trophy = |name: &str| SaveEdit {
            field: "mushroom_cup.trophy_50cc".into(),
            value: SaveValue::Enum(name.into()),
        };
        let input = scrambled(plain());
        for (name, byte) in [("silver", 1), ("bronze", 2)] {
            let output = apply(schemas, ID, &input, &[trophy(name)]).unwrap();
            assert_eq!(output, expected(|block| block[0x54] = byte), "{name}");
            assert_eq!(
                apply(schemas, ID, &output, &[trophy("gold")]).unwrap(),
                input
            );
        }
    }

    #[test]
    fn the_last_records_of_every_table_are_addressed() {
        let mut save = plain();
        for block in [FIRST, SECOND] {
            save[block + 0x186] = 1;
            put(&mut save, block + 0x604, 4, 0x0102_0030);
            put(&mut save, block + 0x5ec, 4, 0x0102_0030);
        }
        for block in [FIRST, SECOND] {
            seal(&mut save, block);
        }
        let input = scrambled(save.clone());
        let edits = [
            edit("all_cup_tour.points_mirror", 160),
            edit("sherbet_land.best_lap", 1234),
            edit("rainbow_road.best_lap", 4321),
        ];
        let output = apply(schemas, ID, &input, &edits).unwrap();
        put(&mut save, SECOND + 0x185, 1, 160);
        put(&mut save, SECOND + 0x60c, 4, 1234);
        put(&mut save, SECOND + 0x5f4, 4, 4321);
        seal(&mut save, SECOND);
        assert_eq!(output, scrambled(save));
    }

    #[test]
    fn flags_set_and_clear_single_bits() {
        let input = scrambled(plain());
        // The kart word 0x1001 is at 0x44 and the feature word 0x0101 at 0x46.
        let table = [
            ("karts.rattle_buggy", false, 0x45, 0x00),
            ("karts.para_wing", true, 0x45, 0x03),
            ("karts.parade_kart", false, 0x44, 0x00),
            ("karts.bloom_coach", true, 0x45, 0x81),
            ("unlocks.toad_and_toadette", false, 0x47, 0x00),
            ("unlocks.tilt_a_kart", false, 0x46, 0x00),
        ];
        for (field, on, offset, byte) in table {
            let output = apply(schemas, ID, &input, &[boolean(field, on)]).unwrap();
            assert_eq!(output, expected(|block| block[offset] = byte), "{field}");
        }
    }

    #[test]
    fn a_name_takes_exactly_three_reel_characters() {
        let input = scrambled(plain());
        let output = apply(schemas, ID, &input, &[text("player.record_name", "Z9 ")]).unwrap();
        assert_eq!(
            output,
            expected(|block| block[0x4b..0x4e].copy_from_slice(b"Z9 "))
        );
        for (name, code) in [
            ("AB", "mario_kart_name_length"),
            ("abc", "save_name_charset"),
            ("ABCD", "save_name_length"),
        ] {
            let result = apply(schemas, ID, &input, &[text("player.record_name", name)]);
            assert_eq!(test_error_code(result), code, "{name}");
        }
    }

    #[test]
    fn unchanged_values_leave_the_file_identical() {
        let input = scrambled(plain());
        let edits = [
            text("player.record_name", "ABC"),
            boolean("karts.rattle_buggy", true),
            edit("baby_park.time_2", 80_000),
        ];
        assert_eq!(apply(schemas, ID, &input, &edits).unwrap(), input);
    }

    #[test]
    fn refused_values_and_records() {
        let input = scrambled(plain());
        for (field, value) in [
            ("mushroom_cup.points_50cc", 41),
            ("baby_park.time_1", 0),
            ("baby_park.time_1", 5_999_999),
            ("flower_cup.points_50cc", 1),
            ("baby_park.time_3", 1),
        ] {
            assert!(
                apply(schemas, ID, &input, &[edit(field, value)]).is_err(),
                "{field} {value}"
            );
        }
        let result = apply(schemas, ID, &input, &[edit("baby_park.time_2", 69_999)]);
        assert_eq!(test_error_code(result), "mario_kart_time_order");
        // Both ranks may move in one edit.
        let edits = [
            edit("baby_park.time_2", 2000),
            edit("baby_park.time_1", 1000),
        ];
        apply(schemas, ID, &input, &edits).unwrap();
    }

    #[test]
    fn an_existing_disorder_does_not_block_another_course() {
        let mut save = plain();
        for block in [FIRST, SECOND] {
            put(&mut save, block + 0x198, 4, 90_000);
            put(&mut save, block + 0x190 + 60, 4, 0x0102_0022);
            seal(&mut save, block);
        }
        let edits = [edit("peach_beach.time_1", 1000)];
        apply(schemas, ID, &scrambled(save), &edits).unwrap();
    }

    #[test]
    fn a_damaged_copy_is_left_alone_and_the_other_one_edited() {
        let mut input = scrambled(plain());
        input[SECOND + 0x100] ^= 1;
        let output = apply(schemas, ID, &input, &[edit("mushroom_cup.points_50cc", 7)]).unwrap();
        let mut want = plain();
        want[FIRST + 0x55] = 7;
        seal(&mut want, FIRST);
        let mut want = scrambled(want);
        want[SECOND..].copy_from_slice(&input[SECOND..]);
        assert_eq!(output, want);
    }

    #[test]
    fn unproven_files_are_refused() {
        let valid = scrambled(plain());
        assert!(recognized(schemas, ID, &valid));
        let mut regional = valid.clone();
        regional[..6].copy_from_slice(b"GM4P01");
        assert!(recognized(schemas, ID, &regional));
        regional[..6].copy_from_slice(b"GM4J01");
        assert!(!recognized(schemas, ID, &regional));
        for damage in [&[0x100][..], &[FIRST + 0x100, SECOND + 0x100], &[0]] {
            let mut bytes = valid.clone();
            for &offset in damage {
                bytes[offset] ^= 1;
            }
            assert!(!recognized(schemas, ID, &bytes), "{damage:?}");
        }
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(schemas, ID, &vec![fill; 0x6040]), "{fill:#x}");
            let mut bytes = valid.clone();
            bytes[0x40..].fill(fill);
            assert!(!recognized(schemas, ID, &bytes), "body {fill:#x}");
        }
        // A ghost file has the same game code and five blocks.
        assert!(!recognized(schemas, ID, &fixture(b"GM4E01\xff", 0xa040)));
    }
}
