//! Wave Race: Blue Storm, GameCube `.gci` (USA, Europe, and Japan).
//!
//! The card file holds a 0x6000-byte header, three 0x4000-byte save slots, and a journal slot.
//! The game writes a slot to the journal first.
//! It restores a damaged slot from a journal that starts with the same flag word.
//! A slot starts with that word and its [`checksum`].
//!
//! Layout and rules, facts only, from the CC0 decompilation
//! <https://github.com/stuffed9/wrbs-decomp/tree/ea9b3586b5e47b93be7570286ebd75f8e097d625>
//! (`src/wrSaveData.c`, `src/wrMemCard.c`, `src/wrResult.c`, `src/wrMainMenu.c`).

use super::*;
use rules::{Condition, ReadValue, Scalar, Store};
use std::ops::Range;

const HEADER_START: usize = gamecube_card::HEADER_SIZE;
const HEADER_LENGTH: usize = 0x6000;
const SLOTS: usize = 3;
const SLOT_LENGTH: usize = 0x4000;
const FIRST_SLOT: usize = HEADER_START + HEADER_LENGTH;
const JOURNAL: usize = FIRST_SLOT + SLOTS * SLOT_LENGTH;
const SLOT_CHECKSUM: usize = 4;
/// The low bit of the flag word marks a slot in use.
const IN_USE_BYTE: usize = 3;

const DIFFICULTIES: [&str; 3] = ["Normal", "Hard", "Expert"];
const PODIUMS: usize = 0x20;
const VOLUMES: [(&str, &str, usize); 3] = [
    ("music", "Music volume", 0x26),
    ("effects", "Sound effects volume", 0x2a),
    ("voice", "Voice volume", 0x2e),
];
const DOLPHIN_PARK_CLEARED: usize = 0x3313;
const RUMBLE: usize = 0x3335;
/// Signed 32-bit points for each difficulty, then their total.
const CAREER_POINTS: usize = 0x3376;
const CAREER_TOTAL: usize = CAREER_POINTS + 12;
const BEST_RANKS: usize = 0x3386;
/// One big-endian 16-bit flag for each difficulty, at an odd offset.
const CHAMPIONSHIPS_CLEARED: usize = 0x3389;

static GAME: gamecube_card::Spec = gamecube_card::Spec {
    id: "wave-race-blue-storm",
    title: "Wave Race: Blue Storm",
    description: "Edits each slot's championship progress, career points, rumble, and volumes in a \
        GameCube .gci save and repairs its checksum. Times, stunt scores, ghosts, and unlocked \
        weather stay unchanged. USA, Europe, and Japan.",
    prefixes: &[b"GWRE01\xff", b"GWRP01\xff", b"GWRJ01\xff"],
    size: gamecube_card::file_size(12),
    extra: None,
};

/// CRC-32 with a seed of `0x87654321` that shifts data bits in at the bottom.
/// The four bytes at `field` count as zero.
fn checksum(bytes: &[u8], field: usize) -> u32 {
    let mut crc: u32 = 0x8765_4321;
    // The polynomial for one step's top bit applies at the start of the next step.
    // So the last bit's carry is never applied.
    let mut carry = false;
    for (index, &byte) in bytes.iter().enumerate() {
        let byte = if (field..field + 4).contains(&index) {
            0
        } else {
            byte
        };
        for bit in (0..8).rev() {
            if carry {
                crc ^= 0x04c1_1db7;
            }
            carry = crc >> 31 != 0;
            crc = (crc << 1) | u32::from((byte >> bit) & 1);
        }
    }
    crc
}

fn slot_range(start: usize) -> Range<usize> {
    start..start + SLOT_LENGTH
}

fn checksum_valid(bytes: &[u8], start: usize) -> bool {
    let stored = gamecube_card::be32(bytes, start + SLOT_CHECKSUM);
    checksum(&bytes[slot_range(start)], SLOT_CHECKSUM) == stored
}

fn header_valid(bytes: &[u8]) -> bool {
    let header = &bytes[HEADER_START..HEADER_START + HEADER_LENGTH];
    checksum(header, 0) == gamecube_card::be32(header, 0)
}

fn slot_start(slot: usize) -> usize {
    FIRST_SLOT + slot * SLOT_LENGTH
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let start = slot_start(slot);
    let number = slot + 1;
    let mut behavior = gamecube_card::when_active(move |bytes| bytes[start + IN_USE_BYTE] & 1 == 1);
    behavior.group = Some(format!("slot_{number}"));
    let field = |id: &str, label: &str, offset: usize, storage| {
        catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            start + offset,
            storage,
        )
        .behavior(behavior.clone())
    };
    let mut fields = Vec::new();
    for (index, difficulty) in DIFFICULTIES.into_iter().enumerate() {
        let id = id_part(difficulty);
        fields.push(
            field(
                &format!("{id}.championship_cleared"),
                &format!("{difficulty} championship cleared"),
                CHAMPIONSHIPS_CLEARED + 2 * index + 1,
                Storage::Bit,
            )
            .bit(0),
        );
        fields.push(
            field(
                &format!("{id}.podium_finishes"),
                &format!("{difficulty} podium finishes"),
                PODIUMS + 2 * index,
                Storage::U16Be,
            )
            .max(999),
        );
        fields.push(
            field(
                &format!("{id}.best_rank"),
                &format!("{difficulty} best championship rank"),
                BEST_RANKS + index,
                Storage::U8,
            )
            .choices(choices(&[
                ("None", 0xff),
                ("1st", 0),
                ("2nd", 1),
                ("3rd", 2),
                ("4th", 3),
                ("5th", 4),
                ("6th", 5),
                ("7th", 6),
                ("8th", 7),
            ])),
        );
        fields.push(
            field(
                &format!("{id}.career_points"),
                &format!("{difficulty} career points"),
                CAREER_POINTS + 4 * index,
                Storage::U32Be,
            )
            .max(99_999),
        );
    }
    fields.push(
        field(
            "training.dolphin_park_cleared",
            "Dolphin Park training cleared",
            DOLPHIN_PARK_CLEARED,
            Storage::Bit,
        )
        .bit(0),
    );
    fields.push(field("options.rumble", "rumble", RUMBLE, Storage::Bit).bit(0));
    for (id, label, offset) in VOLUMES {
        let name = label.to_lowercase();
        fields.push(
            field(
                &format!("options.{id}_volume"),
                &name,
                offset,
                Storage::U32Be,
            )
            .max(127),
        );
    }
    fields
}

/// The slot, or its journal.
/// The journal MUST match the slot, or the slot MUST fail its checksum.
fn slot_group(slot: usize) -> layout::Group {
    let start = slot_start(slot);
    let candidate = |physical: usize, predicate: Condition| layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: start,
            physical_offset: physical,
            length: SLOT_LENGTH,
        }],
        predicates: vec![predicate],
        ..Default::default()
    };
    let journal = Condition::new(move |save| {
        let same_slot = save[JOURNAL..JOURNAL + 4] == save[start..start + 4];
        let current = save[slot_range(JOURNAL)] == save[slot_range(start)];
        Ok(same_slot && checksum_valid(save, JOURNAL) && (current || !checksum_valid(save, start)))
    });
    layout::Group {
        id: format!("slot_{}", slot + 1),
        logical_offset: start,
        logical_length: SLOT_LENGTH,
        copies: layout::Copies::Fixed {
            candidates: vec![
                candidate(
                    start,
                    Condition::new(move |save| Ok(checksum_valid(save, start))),
                ),
                candidate(JOURNAL, journal),
            ],
        },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::PatchAllValid,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

/// Moves the career total by the change to the three difficulties.
fn career_total(slot: usize) -> Store {
    let start = slot_start(slot);
    let total = Scalar {
        offset: start + CAREER_TOTAL,
        storage: Storage::U32Be,
        mask: None,
    };
    Store {
        when: None,
        destination: total.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            let points = |save: &[u8]| -> i64 {
                (0..DIFFICULTIES.len())
                    .map(|index| {
                        i64::from(gamecube_card::be32(save, start + CAREER_POINTS + 4 * index))
                    })
                    .sum()
            };
            let change = points(bytes) - points(original);
            Ok((total.read(original)? + change).clamp(0, u32::MAX.into()))
        }),
    }
}

/// Repairs the checksum of a slot that an edit changed.
fn slot_checksum(slot: usize) -> Store {
    let start = slot_start(slot);
    let stored = Scalar {
        offset: start + SLOT_CHECKSUM,
        storage: Storage::U32Be,
        mask: None,
    };
    Store {
        when: None,
        destination: stored.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            if bytes[slot_range(start)] == original[slot_range(start)] {
                stored.read(bytes)
            } else {
                Ok(checksum(&bytes[slot_range(start)], SLOT_CHECKSUM).into())
            }
        }),
    }
}

fn game() -> GameDefinition {
    let mut game =
        gamecube_card::definition(&GAME, (0..SLOTS).flat_map(slot_fields).collect::<Vec<_>>());
    gamecube_card::register_check(
        &mut game,
        rules::Check::new(
            "gamecube_header_checksum",
            "the save header does not match its checksum",
            header_valid,
        ),
    );
    game.runtime.verifies_checksums = true;
    game.runtime.layout = Some(layout::Layout {
        groups: (0..SLOTS).map(slot_group).collect(),
    });
    for slot in 0..SLOTS {
        game.runtime.after_edit.push(career_total(slot));
        game.runtime.after_edit.push(slot_checksum(slot));
    }
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{blank, put};
    use super::*;

    const SLOT_STARTS: [usize; 3] = [0x6040, 0xa040, 0xe040];
    const JOURNAL_START: usize = 0x1_2040;

    /// The game's bit loop, indexed by bit as its source is.
    fn reference(data: &[u8]) -> u32 {
        let mut crc: u32 = 0x8765_4321;
        let mut carry = 0;
        for index in 0..data.len() * 8 {
            if carry == 1 {
                crc ^= 0x04c1_1db7;
            }
            carry = crc >> 31;
            crc <<= 1;
            crc |= u32::from((data[index / 8] >> (7 - index % 8)) & 1);
        }
        crc
    }

    #[test]
    fn checksum_known_answers() {
        // Computed with a separate script that verifies the header and slots of a real save.
        assert_eq!(checksum(&[0x12, 0x34, 0x56, 0x78, 0x9a], 8), 0x9ee9_8b3e);
        assert_eq!(checksum(&[1, 2, 3, 4, 5, 6, 7, 8], 0), 0x6750_e5c6);
    }

    fn fix(bytes: &mut [u8], start: usize) {
        put(bytes, start + 4, 4, 0);
        let value = reference(&bytes[start..start + 0x4000]);
        put(bytes, start + 4, 4, value);
    }

    /// Slot 1 in use and mirrored in the journal, slots 2 and 3 empty.
    fn save() -> Vec<u8> {
        let mut bytes = blank(b"GWRE01\xff", 0x18040);
        bytes[0x44..0x58].copy_from_slice(b"WAVE RACE BLUE STORM");
        let header = reference(&bytes[0x40..0x6040]);
        put(&mut bytes, 0x40, 4, header);
        let slot = SLOT_STARTS[0];
        put(&mut bytes, slot, 4, 1);
        for (offset, width, value) in [
            (0x3376, 4, 125),
            (0x337a, 4, 439),
            (0x337e, 4, 502),
            (0x3382, 4, 1066),
            (0x3386, 1, 2),
        ] {
            put(&mut bytes, slot + offset, width, value);
        }
        for start in SLOT_STARTS {
            fix(&mut bytes, start);
        }
        bytes.copy_within(slot..slot + 0x4000, JOURNAL_START);
        bytes
    }

    /// Repairs slot 1 and copies it to the journal.
    fn commit(bytes: &mut [u8]) {
        let slot = SLOT_STARTS[0];
        fix(bytes, slot);
        bytes.copy_within(slot..slot + 0x4000, JOURNAL_START);
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    #[test]
    fn edits_change_the_slot_the_journal_and_their_checksums() {
        let input = save();
        // Field ID, file offset, width, stored value, typed from the sources.
        for (id, value, offset, width, stored) in [
            (
                "slot_1.normal.championship_cleared",
                SaveValue::Bool(true),
                0x93ca,
                1,
                1,
            ),
            (
                "slot_1.expert.championship_cleared",
                SaveValue::Bool(true),
                0x93ce,
                1,
                1,
            ),
            ("slot_1.expert.podium_finishes", number(999), 0x6064, 2, 999),
            (
                "slot_1.hard.best_rank",
                SaveValue::Enum("8th".into()),
                0x93c7,
                1,
                7,
            ),
            (
                "slot_1.training.dolphin_park_cleared",
                SaveValue::Bool(true),
                0x9353,
                1,
                1,
            ),
            ("slot_1.options.rumble", SaveValue::Bool(true), 0x9375, 1, 1),
            ("slot_1.options.music_volume", number(127), 0x6066, 4, 127),
            ("slot_1.options.voice_volume", number(5), 0x606e, 4, 5),
        ] {
            let output = run(&input, &[(id, value.clone())]).unwrap();
            let mut expected = input.clone();
            put(&mut expected, offset, width, stored);
            commit(&mut expected);
            assert_eq!(output, expected, "{id}");
            assert_eq!(run(&output, &[(id, value)]).unwrap(), output, "{id}");
        }
    }

    #[test]
    fn career_points_move_the_total() {
        let input = save();
        let output = run(
            &input,
            &[
                ("slot_1.normal.career_points", number(1_125)),
                ("slot_1.expert.career_points", number(2)),
            ],
        )
        .unwrap();
        let mut expected = input.clone();
        put(&mut expected, 0x93b6, 4, 1_125);
        put(&mut expected, 0x93be, 4, 2);
        put(&mut expected, 0x93c2, 4, 1_566);
        commit(&mut expected);
        assert_eq!(output, expected);
    }

    #[test]
    fn invalid_values_and_empty_slots_are_refused() {
        let input = save();
        for (id, value) in [
            ("slot_1.normal.podium_finishes", 1_000),
            ("slot_1.normal.career_points", 100_000),
            ("slot_1.options.effects_volume", 128),
            ("slot_2.normal.career_points", 1),
        ] {
            assert!(run(&input, &[(id, number(value))]).is_err(), "{id}");
        }
    }

    #[test]
    fn an_older_journal_stays_unchanged() {
        let mut input = save();
        input[JOURNAL_START + 0x100] = 9;
        fix(&mut input, JOURNAL_START);
        let output = run(&input, &[("slot_1.normal.career_points", number(1))]).unwrap();
        assert_eq!(output[JOURNAL_START..], input[JOURNAL_START..]);
        assert_ne!(
            output[SLOT_STARTS[0]..0xa040],
            input[SLOT_STARTS[0]..0xa040]
        );
    }

    #[test]
    fn a_damaged_slot_is_read_from_its_journal() {
        let mut input = save();
        input[SLOT_STARTS[0] + 0x100] ^= 0x55;
        let output = run(&input, &[("slot_1.normal.career_points", number(1))]).unwrap();
        let mut expected = input.clone();
        put(&mut expected, JOURNAL_START + 0x3376, 4, 1);
        put(&mut expected, JOURNAL_START + 0x3382, 4, 942);
        fix(&mut expected, JOURNAL_START);
        assert_eq!(output, expected);
    }

    #[test]
    fn a_slot_with_no_good_copy_stays_unchanged() {
        let mut input = save();
        input[SLOT_STARTS[0] + 0x100] ^= 0x55;
        input[JOURNAL_START + 0x100] ^= 0x55;
        assert!(run(&input, &[("slot_1.options.rumble", SaveValue::Bool(true))]).is_err());
        assert!(
            !test_values(schemas, 0, &input)
                .keys()
                .any(|id| id.starts_with("slot_"))
        );
    }

    #[test]
    fn a_damaged_slot_ignores_another_slots_journal_and_stays_unchanged() {
        let mut input = save();
        let second = SLOT_STARTS[1];
        put(&mut input, second, 4, 0x11);
        fix(&mut input, second);
        input[second + 0x100] ^= 0x55;
        assert!(run(&input, &[("slot_2.options.rumble", SaveValue::Bool(true))]).is_err());
        let output = run(&input, &[("slot_1.options.rumble", SaveValue::Bool(true))]).unwrap();
        assert_eq!(
            output[second..SLOT_STARTS[2]],
            input[second..SLOT_STARTS[2]]
        );
    }

    #[test]
    fn recognition_needs_the_game_and_the_header_checksum() {
        let recognized = |bytes: &[u8]| {
            matches!(
                test_handler(schemas, 0)
                    .0
                    .recognize(&test_input(bytes))
                    .outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        };
        let valid = save();
        assert!(recognized(&valid));
        for offset in [3, 0x40, 0x603f] {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            assert!(!recognized(&bytes), "byte {offset:#x}");
        }
        assert!(!recognized(&valid[..valid.len() - 1]));
        for fill in [0x00, 0xff, 0xa5] {
            let mut bytes = valid.clone();
            bytes[0x40..].fill(fill);
            assert!(!recognized(&bytes), "fill {fill:#x}");
            assert!(!recognized(&vec![fill; valid.len()]));
        }
    }
}
