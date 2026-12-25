//! The Legend of Zelda: Four Swords Adventures, GameCube `.gci` (USA, Europe, and Japan).
//!
//! The card file holds two 0x2000-byte sectors after its banner sector.
//! Each sector holds the three save files and ends in a [`gamecube_card::word_sum_pair`].
//! Each save file carries its own checksum: its byte sum, then the sum of its complemented bytes.
//! A file that fails the checksum is read from the second sector.
//!
//! Layout and rules, facts only:
//! <https://github.com/sh1ftmaker/fsa/tree/149e2d9990acaa898074eb3afae0f925060b040e>
//! (`include/game/save_data_803B8C74.h`, `src/game/tu_803BACF8.cpp`,
//! `src/game/map_screen_80403D84.cpp`, `src/game/act_tingle_803D9944.cpp`).

use super::*;

const SIZE: usize = gamecube_card::file_size(3);
/// The two save sectors in the file.
const SECTORS: [usize; 2] = [
    gamecube_card::HEADER_SIZE + 0x2000,
    gamecube_card::HEADER_SIZE + 0x4000,
];
const FILES: usize = 3;
/// The first save file, within a sector.
const FIRST_FILE: usize = 0xa;
const FILE_LENGTH: usize = 0xc8;
/// The bytes of a save file that its checksum words cover.
const CHECKED_LENGTH: usize = 0xc0;
const SECTOR_CHECKED_LENGTH: usize = gamecube_card::BLOCK_SIZE - 4;

/// Offsets within a save file.
const LAST_PLAYED: usize = 0;
const LEVELS: usize = 8;
const ADVENTURE_FLAGS: usize = 0x65;
const FAIRIES: usize = 0x66;
/// The game clears progress and fairies on load unless both bits are set.
const ADVENTURE_STARTED: u8 = 0b11;

const LEVEL_COUNT: u32 = 24;
/// Each of the eight worlds owns four bits, one of which names no level.
/// The game sets those spare bits on every load.
const SPARE_LEVEL_BITS: u32 = 0x2444_4444;

static GAME: gamecube_card::Spec = gamecube_card::Spec {
    id: "zelda-four-swords-adventures",
    title: "The Legend of Zelda: Four Swords Adventures",
    description: "Edits each file's cleared levels and stored fairies in a GameCube .gci save, \
        updates both copies, and repairs checksums. A file shows once its adventure has begun. \
        Force Gem totals, records, and minigames stay unchanged. USA, Europe, and Japan.",
    prefixes: &[b"G4SE01\xff", b"G4SP01\xff", b"G4SJ01\xff"],
    size: SIZE,
    extra: Some(|bytes| bytes[8..].starts_with(b"gc4sword")),
};

fn file_start(sector: usize, file: usize) -> usize {
    sector + FIRST_FILE + file * FILE_LENGTH
}

/// The level bits of the first `count` levels, with every spare bit.
/// Levels are numbered in the order the game unlocks them.
fn level_bits(count: u32) -> u32 {
    let spare = SPARE_LEVEL_BITS;
    let levels = (0..32).filter(|bit| spare & (1 << bit) == 0);
    levels
        .take(count as usize)
        .fold(spare, |bits, bit| bits | (1 << bit))
}

fn level_choices() -> Vec<FieldChoice> {
    let names: Vec<String> = (0..=LEVEL_COUNT)
        .map(|count| match count {
            0 => "None".into(),
            1 => "1 level".into(),
            LEVEL_COUNT => "All 24 levels".into(),
            _ => format!("{count} levels"),
        })
        .collect();
    let entries: Vec<(&str, i64)> = names
        .iter()
        .zip(0..)
        .map(|(name, count)| (name.as_str(), i64::from(level_bits(count))))
        .collect();
    choices(&entries)
}

fn file_fields(file: usize) -> [FieldDefinition; 2] {
    let start = file_start(SECTORS[0], file);
    let number = file + 1;
    let mut behavior = gamecube_card::when_active(move |bytes| {
        let played = bytes[start + LAST_PLAYED..start + LEVELS] != [0; 8];
        played && bytes[start + ADVENTURE_FLAGS] & ADVENTURE_STARTED == ADVENTURE_STARTED
    });
    behavior.group = Some(format!("file_{number}"));
    [
        catalog_field(
            &format!("file_{number}.levels_cleared"),
            &format!("File {number} levels cleared"),
            start + LEVELS,
            Storage::U32Be,
        )
        .choices(level_choices())
        .behavior(behavior.clone()),
        catalog_field(
            &format!("file_{number}.fairies"),
            &format!("File {number} stored fairies"),
            start + FAIRIES,
            Storage::U8,
        )
        .max(99)
        .behavior(behavior),
    ]
}

/// The file's two checksum words.
fn file_checksums(start: usize) -> [ChecksumDefinition; 2] {
    let sum = |algorithm, target, offset| ChecksumDefinition {
        start: Some(start),
        length: Some(CHECKED_LENGTH),
        target: Some(target),
        ..ChecksumDefinition::new(algorithm, start + offset)
    };
    // The complemented bytes sum to -0xc0 minus the byte sum, modulo 2^32.
    let complement_target = 0u32.wrapping_sub(CHECKED_LENGTH as u32);
    [
        sum(ChecksumAlgorithm::Add32Be, 0, CHECKED_LENGTH),
        sum(
            ChecksumAlgorithm::Sum32Be,
            complement_target,
            CHECKED_LENGTH + 4,
        ),
    ]
}

/// The two halves of a sector's word-sum pair.
fn sector_checksums(sector: usize) -> [ChecksumDefinition; 2] {
    let sum = |algorithm, target, offset| ChecksumDefinition {
        start: Some(sector),
        length: Some(SECTOR_CHECKED_LENGTH),
        target: Some(target),
        unit: ChecksumUnit::U16Be,
        ..ChecksumDefinition::new(algorithm, sector + offset)
    };
    // The complemented words sum to minus the word count, minus the word sum.
    let complement_target = 0x1_0000 - (SECTOR_CHECKED_LENGTH / 2) as u32;
    [
        sum(ChecksumAlgorithm::Add16Be, 0, SECTOR_CHECKED_LENGTH),
        sum(
            ChecksumAlgorithm::Sum16Be,
            complement_target,
            SECTOR_CHECKED_LENGTH + 2,
        ),
    ]
}

fn file_group(file: usize) -> layout::Group {
    let logical = file_start(SECTORS[0], file);
    let candidates = SECTORS
        .into_iter()
        .map(|sector| {
            let start = file_start(sector, file);
            let mut candidate = layout::Candidate {
                spans: vec![layout::Span {
                    logical_offset: logical,
                    physical_offset: start,
                    length: FILE_LENGTH,
                }],
                // The game never reads a sector checksum back on load, so it is only repaired.
                repairs: sector_checksums(sector)
                    .into_iter()
                    .map(|checksum| layout::Repair::Checksum { checksum })
                    .collect(),
                ..Default::default()
            };
            for checksum in file_checksums(start) {
                candidate = candidate.with_checksum(checksum);
            }
            candidate
        })
        .collect();
    layout::Group {
        id: format!("file_{}", file + 1),
        logical_offset: logical,
        logical_length: FILE_LENGTH,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn game() -> GameDefinition {
    let mut game =
        gamecube_card::definition(&GAME, (0..FILES).flat_map(file_fields).collect::<Vec<_>>());
    // The layout refuses a save in which no copy of any file matches its checksum.
    game.runtime.verifies_checksums = true;
    game.runtime.layout = Some(layout::Layout {
        groups: (0..FILES).map(file_group).collect(),
    });
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::reference_word_sum_pair;
    use super::gamecube_card::testing::{fixture, put, reference_byte_sum_pair};
    use super::*;

    const SECTOR_STARTS: [usize; 2] = [0x2040, 0x4040];
    const FILE_STARTS: [usize; 3] = [0x204a, 0x2112, 0x21da];

    fn fix_file(bytes: &mut [u8], start: usize) {
        let [sum, complement] = reference_byte_sum_pair(&bytes[start..start + 0xc0]);
        put(bytes, start + 0xc0, 4, sum);
        put(bytes, start + 0xc4, 4, complement);
    }

    fn fix_sectors(bytes: &mut [u8]) {
        for sector in SECTOR_STARTS {
            let value = reference_word_sum_pair(&bytes[sector..sector + 0x1ffc]);
            put(bytes, sector + 0x1ffc, 4, value);
        }
    }

    /// Writes a file of the first sector to both sectors and repairs every checksum.
    fn commit(bytes: &mut [u8], file: usize) {
        let start = FILE_STARTS[file];
        fix_file(bytes, start);
        bytes.copy_within(start..start + 0xc8, start + 0x2000);
        fix_sectors(bytes);
    }

    /// Files 1 and 3 with progress, file 2 never used.
    fn save() -> Vec<u8> {
        let mut bytes = fixture(b"G4SE01\xff", 0x6040);
        bytes[8..16].copy_from_slice(b"gc4sword");
        for (file, start) in FILE_STARTS.into_iter().enumerate() {
            let body = &mut bytes[start..start + 0xc8];
            body.fill(0);
            body[8..12].copy_from_slice(&0x2444_4444u32.to_be_bytes());
            if file != 1 {
                body[0..8].copy_from_slice(&5_686_188_172_094_529u64.to_be_bytes());
                body[0x65] = 3;
                body[0x66] = 21;
            }
            commit(&mut bytes, file);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn edits_change_both_copies_and_their_checksums() {
        let input = save();
        let number = SaveValue::U32;
        let levels = |name: &str| SaveValue::Enum(name.into());
        for (id, value, file, offset, width, stored) in [
            ("file_1.fairies", number(99), 0, 0x20b0, 1, 99),
            ("file_3.fairies", number(0), 2, 0x2240, 1, 0),
            (
                "file_1.levels_cleared",
                levels("1 level"),
                0,
                0x2052,
                4,
                0x2444_4445,
            ),
            // Four levels, as a real save stores them.
            (
                "file_3.levels_cleared",
                levels("4 levels"),
                2,
                0x21e2,
                4,
                0x2444_445f,
            ),
            (
                "file_1.levels_cleared",
                levels("All 24 levels"),
                0,
                0x2052,
                4,
                0xffff_ffff,
            ),
        ] {
            let output = run(&input, &[(id, value.clone())]).unwrap();
            let mut expected = input.clone();
            put(&mut expected, offset, width, stored);
            commit(&mut expected, file);
            assert_eq!(output, expected, "{id} {stored:#x}");
            assert_eq!(run(&output, &[(id, value)]).unwrap(), output);
        }
    }

    #[test]
    fn invalid_values_are_refused() {
        let input = save();
        for (id, value) in [
            ("file_1.fairies", SaveValue::U32(100)),
            ("file_1.levels_cleared", SaveValue::Enum("25 levels".into())),
            ("file_2.fairies", SaveValue::U32(1)),
        ] {
            assert!(run(&input, &[(id, value)]).is_err(), "{id}");
        }
    }

    #[test]
    fn a_file_before_its_adventure_shows_no_fields() {
        for flags in [0, 1, 2] {
            let mut input = save();
            input[FILE_STARTS[0] + 0x65] = flags;
            commit(&mut input, 0);
            let values = test_values(schemas, 0, &input);
            assert!(!values.contains_key("file_1.fairies"), "{flags}");
            assert!(values.contains_key("file_3.fairies"), "{flags}");
        }
    }

    #[test]
    fn a_damaged_first_copy_falls_back_to_the_second() {
        let mut input = save();
        input[FILE_STARTS[0] + 0x30] ^= 0x55;
        let output = run(&input, &[("file_1.fairies", SaveValue::U32(5))]).unwrap();
        let mut expected = save();
        expected[0x20b0] = 5;
        commit(&mut expected, 0);
        assert_eq!(output, expected);
    }

    #[test]
    fn a_file_with_no_valid_copy_stays_unchanged() {
        let mut input = save();
        input[FILE_STARTS[0] + 0x30] ^= 0x55;
        input[FILE_STARTS[0] + 0x2030] ^= 0x55;
        assert!(run(&input, &[("file_1.fairies", SaveValue::U32(5))]).is_err());
        let output = run(&input, &[("file_3.fairies", SaveValue::U32(5))]).unwrap();
        for start in [FILE_STARTS[0], FILE_STARTS[0] + 0x2000] {
            assert_eq!(output[start..start + 0xc8], input[start..start + 0xc8]);
        }
        assert_eq!(output[0x2240], 5);
        assert_eq!(output[0x4240], 5);
    }

    #[test]
    fn recognition_needs_the_game_the_name_and_a_checksum() {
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
        for offset in [3, 8] {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            assert!(!recognized(&bytes), "byte {offset:#x}");
        }
        for region in [b"G4SP01", b"G4SJ01"] {
            let mut bytes = valid.clone();
            bytes[..6].copy_from_slice(region);
            assert!(recognized(&bytes));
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
