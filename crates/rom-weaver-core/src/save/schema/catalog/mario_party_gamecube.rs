//! Mario Party 4 (USA), 5 (USA), and 6 (USA), GameCube `.gci`.
//!
//! Layouts, limits, and checksums are facts from the CC0 decompilations of
//! [Mario Party 4](https://github.com/mariopartyrd/marioparty4/tree/5b01c79b4910525e3fc5aa312eddd6d014e7f337)
//! (`include/game/gamework_data.h`, `src/game/gamework.c`, `src/game/saveload.c`) and
//! [Mario Party 5](https://github.com/mariopartyrd/marioparty5/tree/721f6ce7d0faf2f70f75e744665b060d184442dd)
//! (`include/game/gamework.h`, `include/game/charman.h`, `include/game/saveload.h`,
//! `src/game/gamework.c`, `src/game/saveload.c`).
//! The Mario Party 5 decompilation targets GP5E01_00 (USA).
//! The names of Mario Party 5's second to fourth boards follow
//! [Super Mario Wiki](https://www.mariowiki.com/Mario_Party_5).
//!
//! Mario Party 6 follows the CC0 decompilation of
//! [its data structure](https://github.com/mariopartyrd/marioparty6/tree/a56adea71eb0d6f5b16ee7cef80a9111adec9636)
//! (`include/game/gamework.h`, `include/game/gamework_enum.h`, `src/game/gamework.c`).
//! Its save code is not decompiled.
//! So its file and backup positions follow Mario Party 5.
//! Board names follow [Super Mario Wiki](https://www.mariowiki.com/Mario_Party_6).

use super::*;

/// The complemented byte sum of `length` bytes, stored as a 16-bit word right after them.
fn complemented_sum(start: usize, length: usize) -> ChecksumDefinition {
    ChecksumDefinition {
        start: Some(start),
        length: Some(length),
        target: Some(0xffff),
        ..ChecksumDefinition::new(ChecksumAlgorithm::Sum16Be, start + length)
    }
}

/// The page makes headings from IDs, so a possessive stays one word.
fn board_id(name: &str) -> String {
    id_part(&name.replace('\'', ""))
}

fn name_starts(bytes: &[u8], name: &[u8]) -> bool {
    bytes[8..].starts_with(name)
}

static FOURTH: gamecube_card::Spec = gamecube_card::Spec {
    id: "mario-party-4",
    title: "Mario Party 4",
    description: "Edits board records, total stars, unlocks, and rumble in a GameCube .gci save \
        and repairs its checksum. Minigame unlocks and records, presents, and a board game in \
        progress stay unchanged. USA.",
    prefixes: &[b"GMPE01\xff"],
    size: gamecube_card::file_size(2),
    extra: Some(|bytes| name_starts(bytes, b"MARIPA4BOX")),
};

/// Start of `GameStat`, after the comment, banner, and icon.
const STATS: usize = gamecube_card::HEADER_SIZE + 0x2040;
/// The checksum follows `SaveBufData`.
const FOURTH_DATA_LENGTH: usize = 0x2490;
const FOURTH_FLAGS: usize = STATS + 0x10e;

const FOURTH_BOARDS: [&str; 6] = [
    "Toad's Midway Madness",
    "Goomba's Greedy Gala",
    "Shy Guy's Jungle Jam",
    "Boo's Haunted Bash",
    "Koopa's Seaside Soiree",
    "Bowser's Gnarly Party",
];
const FOURTH_CHARACTERS: [&str; 8] = [
    "Mario",
    "Luigi",
    "Peach",
    "Yoshi",
    "Wario",
    "Donkey Kong",
    "Daisy",
    "Waluigi",
];

fn fourth_fields() -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field(
            "records.total_stars",
            "Total stars",
            STATS + 6,
            Storage::U16Be,
        )
        .max(10_000),
    ];
    for (board, name) in FOURTH_BOARDS.into_iter().enumerate() {
        let prefix = board_id(name);
        let field = |id: &str, label: &str, offset, storage, max| {
            catalog_field(
                &format!("{prefix}.{id}"),
                &format!("{name} {label}"),
                offset,
                storage,
            )
            .max(max)
        };
        fields.push(field(
            "play_count",
            "play count",
            STATS + 0xa4 + board,
            Storage::U8,
            99,
        ));
        fields.push(field(
            "max_stars",
            "most stars",
            STATS + 0xae + 2 * board,
            Storage::U16Be,
            999,
        ));
        fields.push(field(
            "max_coins",
            "most coins",
            STATS + 0xc0 + 2 * board,
            Storage::U16Be,
            999,
        ));
        for (character, character_name) in FOURTH_CHARACTERS.into_iter().enumerate() {
            fields.push(field(
                &format!("{}_wins", id_part(character_name)),
                &format!("{character_name} wins"),
                STATS + 0x5c + 8 * board + character,
                Storage::U8,
                99,
            ));
        }
    }
    for (id, label, bit) in [
        ("bowsers_gnarly_party", "Bowser's Gnarly Party unlocked", 5),
        ("expert_difficulty", "Expert difficulty unlocked", 4),
        ("sound_room_music", "All sound room music unlocked", 2),
    ] {
        fields.push(
            catalog_field(&format!("unlocks.{id}"), label, FOURTH_FLAGS, Storage::Bit).bit(bit),
        );
    }
    fields.push(catalog_field("options.rumble", "Rumble", STATS + 4, Storage::U8).max(1));
    fields
}

fn fourth() -> GameDefinition {
    let mut game = gamecube_card::definition(&FOURTH, fourth_fields());
    game.checksums = vec![complemented_sum(
        gamecube_card::HEADER_SIZE,
        FOURTH_DATA_LENGTH,
    )];
    game
}

static FIFTH: gamecube_card::Spec = gamecube_card::Spec {
    id: "mario-party-5",
    title: "Mario Party 5",
    description: "Edits each file's board records, total stars, unlocks, and rumble in a GameCube \
        .gci save, updates the file's backup copy, and repairs checksums. Minigames, story \
        progress, Super Duel parts, and a board game in progress stay unchanged. USA.",
    prefixes: &[b"GP5E01\xff"],
    size: gamecube_card::file_size(5),
    extra: Some(|bytes| name_starts(bytes, b"MARIPA5")),
};

/// The comment, banner, and icon have their own checksum.
const BANNER_LENGTH: usize = 0x2040;
const BOXES: usize = 3;
const FIFTH_BOX_LENGTH: usize = 0x145e;
/// The first box and its backup.
const FIRST_BOX: usize = gamecube_card::HEADER_SIZE + BANNER_LENGTH + 2;
const FIRST_BACKUP: usize = gamecube_card::HEADER_SIZE + 0x6000;

const FIFTH_BOARDS: [&str; 7] = [
    "Toy Dream",
    "Rainbow Dream",
    "Pirate Dream",
    "Undersea Dream",
    "Future Dream",
    "Sweet Dream",
    "Bowser Nightmare",
];
const FIFTH_CHARACTERS: [&str; 10] = [
    "Mario",
    "Luigi",
    "Peach",
    "Yoshi",
    "Wario",
    "Daisy",
    "Waluigi",
    "Toad",
    "Boo",
    "Koopa Kid",
];

fn box_checksum(start: usize, length: usize) -> ChecksumDefinition {
    complemented_sum(start, length - 2)
}

/// One of the three files of a game that keeps a backup of each.
struct FileBox {
    number: usize,
    start: usize,
    behavior: field::FieldBehavior,
}

impl FileBox {
    fn new(index: usize, length: usize) -> Self {
        let start = FIRST_BOX + index * length;
        // The layout also hides a file whose two copies both fail their checksum.
        let mut behavior =
            gamecube_card::when_active(move |bytes| bytes[start..].starts_with(b"SAVE"));
        behavior.group = Some(format!("box_{}", index + 1));
        Self {
            number: index + 1,
            start,
            behavior,
        }
    }

    fn field(&self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        let number = self.number;
        catalog_field(
            &format!("box_{number}.{id}"),
            &format!("File {number} {label}"),
            self.start + offset,
            storage,
        )
        .behavior(self.behavior.clone())
    }
}

fn fifth_fields(file: &FileBox) -> Vec<FieldDefinition> {
    let mut fields = vec![
        file.field("records.total_stars", "total stars", 0xa, Storage::U16Be)
            .max(10_000),
        file.field("options.rumble", "rumble", 8, Storage::U8)
            .max(1),
        file.field(
            "unlocks.bowser_nightmare",
            "Bowser Nightmare unlocked",
            0x424,
            Storage::Bit,
        )
        .bit(5),
        file.field(
            "unlocks.intense_difficulty",
            "Intense difficulty unlocked",
            0x424,
            Storage::Bit,
        )
        .bit(4),
    ];
    for (board, name) in FIFTH_BOARDS.into_iter().enumerate() {
        let prefix = board_id(name);
        fields.push(
            file.field(
                &format!("{prefix}.play_count"),
                &format!("{name} play count"),
                0x134 + 2 * board,
                Storage::U16Be,
            )
            .max(99),
        );
        for (character, character_name) in FIFTH_CHARACTERS.into_iter().enumerate() {
            let column = 20 * board + 2 * character;
            for (id, label, table) in [("stars", "stars", 0x148), ("coins", "coins", 0x210)] {
                fields.push(
                    file.field(
                        &format!("{prefix}.{}_max_{id}", id_part(character_name)),
                        &format!("{name} {character_name} most {label}"),
                        table + column,
                        Storage::U16Be,
                    )
                    .max(999),
                );
            }
        }
    }
    fields
}

static SIXTH: gamecube_card::Spec = gamecube_card::Spec {
    id: "mario-party-6",
    title: "Mario Party 6",
    description: "Edits each file's Star Bank stars, board play counts, and rumble in a GameCube \
        .gci save, updates the file's backup copy, and repairs checksums. Unlocks, Star Bank \
        purchases, minigames, and Solo Mode stay unchanged. USA.",
    prefixes: &[b"GP6E01\xff"],
    size: gamecube_card::file_size(5),
    extra: Some(|bytes| name_starts(bytes, b"MARIPA6")),
};

const SIXTH_BOX_LENGTH: usize = 0xcb2;
const SIXTH_BOARDS: [&str; 6] = [
    "Towering Treetop",
    "E. Gadd's Garage",
    "Faire Square",
    "Snowflake Lake",
    "Castaway Bay",
    "Clockwork Castle",
];

/// Offsets are those of `GwCommon`, which opens each file.
fn sixth_fields(file: &FileBox) -> Vec<FieldDefinition> {
    let mut fields = vec![
        file.field("star_bank.stars", "Star Bank stars", 0x59a, Storage::U16Be)
            .max(9_999),
        file.field("options.rumble", "rumble", 6, Storage::Bit)
            .bit(2),
    ];
    for (board, name) in SIXTH_BOARDS.into_iter().enumerate() {
        fields.push(
            file.field(
                &format!("{}.play_count", board_id(name)),
                &format!("{name} play count"),
                0x188 + 2 * board,
                Storage::U16Be,
            )
            .max(99),
        );
    }
    fields
}

fn box_group(index: usize, length: usize) -> layout::Group {
    let start = FIRST_BOX + index * length;
    let candidates = [start, FIRST_BACKUP + index * length]
        .into_iter()
        .map(|physical| {
            layout::Candidate {
                spans: vec![layout::Span {
                    logical_offset: start,
                    physical_offset: physical,
                    length,
                }],
                ..Default::default()
            }
            .with_checksum(box_checksum(physical, length))
        })
        .collect();
    layout::Group {
        id: format!("box_{}", index + 1),
        logical_offset: start,
        logical_length: length,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        // The game copies every file to its backup when it saves.
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

/// A game of three `length`-byte files after the banner, each with a backup.
fn boxed_game(
    spec: &'static gamecube_card::Spec,
    length: usize,
    fields: fn(&FileBox) -> Vec<FieldDefinition>,
) -> GameDefinition {
    let fields = (0..BOXES)
        .flat_map(|index| fields(&FileBox::new(index, length)))
        .collect::<Vec<_>>();
    let mut game = gamecube_card::definition(spec, fields);
    game.checksums = vec![complemented_sum(gamecube_card::HEADER_SIZE, BANNER_LENGTH)];
    game.runtime.layout = Some(layout::Layout {
        groups: (0..BOXES).map(|index| box_group(index, length)).collect(),
    });
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![
            fourth(),
            boxed_game(&FIFTH, FIFTH_BOX_LENGTH, fifth_fields),
            boxed_game(&SIXTH, SIXTH_BOX_LENGTH, sixth_fields),
        ],
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{fixture, put};
    use super::*;

    const FOUR: usize = 0;
    const FIVE: usize = 1;
    const SIX: usize = 2;

    fn sum_not(bytes: &[u8]) -> u32 {
        0xffff - bytes.iter().map(|&byte| u32::from(byte)).sum::<u32>() % 0x1_0000
    }

    fn fix_four(bytes: &mut [u8]) {
        let value = sum_not(&bytes[0x40..0x24d0]);
        put(bytes, 0x24d0, 2, value);
    }

    fn fourth_save() -> Vec<u8> {
        let mut bytes = fixture(b"GMPE01\xff", 0x4040);
        bytes[8..19].copy_from_slice(b"MARIPA4BOX0");
        // Story and party suspend flags, so bits beside each unlock are set.
        bytes[0x218e] = 0b1100_1000;
        fix_four(&mut bytes);
        bytes
    }

    const BOX_STARTS: [usize; 3] = [0x2082, 0x34e0, 0x493e];
    const BACKUP_STARTS: [usize; 3] = [0x6040, 0x749e, 0x88fc];

    fn fix_box(bytes: &mut [u8], start: usize) {
        let value = sum_not(&bytes[start..start + 0x145c]);
        put(bytes, start + 0x145c, 2, value);
    }

    /// File 1 and file 3 in use, file 2 never used.
    fn fifth_save() -> Vec<u8> {
        let mut bytes = fixture(b"GP5E01\xff", 0xa040);
        bytes[8..15].copy_from_slice(b"MARIPA5");
        let banner = sum_not(&bytes[0x40..0x2080]);
        put(&mut bytes, 0x2080, 2, banner);
        for (index, magic) in [b"SAVE", b"EMPT", b"SAVE"].into_iter().enumerate() {
            let start = BOX_STARTS[index];
            bytes[start..start + 4].copy_from_slice(magic);
            bytes[start + 0x424] = 0b1100_0001;
            fix_box(&mut bytes, start);
            bytes.copy_within(start..start + 0x145e, BACKUP_STARTS[index]);
        }
        bytes
    }

    const SIXTH_STARTS: [usize; 3] = [0x2082, 0x2d34, 0x39e6];
    const SIXTH_BACKUPS: [usize; 3] = [0x6040, 0x6cf2, 0x79a4];

    fn fix_sixth(bytes: &mut [u8], index: usize) {
        let start = SIXTH_STARTS[index];
        let value = sum_not(&bytes[start..start + 0xcb0]);
        put(bytes, start + 0xcb0, 2, value);
        bytes.copy_within(start..start + 0xcb2, SIXTH_BACKUPS[index]);
    }

    /// File 1 and file 3 in use, file 2 never used.
    fn sixth_save() -> Vec<u8> {
        let mut bytes = fixture(b"GP6E01\xff", 0xa040);
        bytes[8..15].copy_from_slice(b"MARIPA6");
        let banner = sum_not(&bytes[0x40..0x2080]);
        put(&mut bytes, 0x2080, 2, banner);
        for (index, magic) in [b"SAVE", b"EMPT", b"SAVE"].into_iter().enumerate() {
            let start = SIXTH_STARTS[index];
            bytes[start..start + 4].copy_from_slice(magic);
            bytes[start + 6] = 0b0011_0001;
            fix_sixth(&mut bytes, index);
        }
        bytes
    }

    fn run(index: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, index, &test_input(bytes), edits)
    }

    /// Field ID, file offset, width, and the value to write, typed from the sources.
    const FOURTH_TABLE: [(&str, usize, usize, u32); 9] = [
        ("records.total_stars", 0x2086, 2, 10_000),
        ("toads_midway_madness.play_count", 0x2124, 1, 99),
        ("bowsers_gnarly_party.play_count", 0x2129, 1, 1),
        ("toads_midway_madness.max_stars", 0x212e, 2, 999),
        ("bowsers_gnarly_party.max_coins", 0x214a, 2, 999),
        ("toads_midway_madness.mario_wins", 0x20dc, 1, 99),
        ("goombas_greedy_gala.luigi_wins", 0x20e5, 1, 2),
        ("bowsers_gnarly_party.waluigi_wins", 0x210b, 1, 3),
        ("options.rumble", 0x2084, 1, 0),
    ];

    const FIFTH_TABLE: [(&str, usize, usize, u32); 8] = [
        ("box_1.records.total_stars", 0x208c, 2, 10_000),
        ("box_1.options.rumble", 0x208a, 1, 1),
        ("box_1.toy_dream.play_count", 0x21b6, 2, 99),
        ("box_1.toy_dream.mario_max_stars", 0x21ca, 2, 999),
        ("box_1.bowser_nightmare.koopa_kid_max_stars", 0x2254, 2, 998),
        ("box_1.toy_dream.mario_max_coins", 0x2292, 2, 997),
        ("box_3.bowser_nightmare.play_count", 0x4a7e, 2, 7),
        ("box_3.bowser_nightmare.koopa_kid_max_coins", 0x4bd8, 2, 5),
    ];

    #[test]
    fn fourth_edits_change_only_the_field_and_checksum() {
        let input = fourth_save();
        for (id, offset, width, value) in FOURTH_TABLE {
            let output = run(FOUR, &input, &[(id, SaveValue::U32(value))]).unwrap();
            let mut expected = input.clone();
            put(&mut expected, offset, width, value);
            fix_four(&mut expected);
            assert_eq!(output, expected, "{id}");
        }
    }

    #[test]
    fn fifth_edits_change_both_copies_and_their_checksums() {
        let input = fifth_save();
        for (id, offset, width, value) in FIFTH_TABLE {
            let output = run(FIVE, &input, &[(id, SaveValue::U32(value))]).unwrap();
            let mut expected = input.clone();
            put(&mut expected, offset, width, value);
            let index = usize::from(offset >= BOX_STARTS[2]) * 2;
            fix_box(&mut expected, BOX_STARTS[index]);
            let start = BOX_STARTS[index];
            expected.copy_within(start..start + 0x145e, BACKUP_STARTS[index]);
            assert_eq!(output, expected, "{id}");
        }
    }

    #[test]
    fn sixth_edits_change_both_copies_and_their_checksums() {
        let input = sixth_save();
        // Field ID, file, file offset, width, value written, typed from the sources.
        for (id, index, offset, width, value, stored) in [
            ("box_1.star_bank.stars", 0, 0x261c, 2, 9_999, 9_999),
            ("box_1.towering_treetop.play_count", 0, 0x220a, 2, 99, 99),
            ("box_3.clockwork_castle.play_count", 2, 0x3b78, 2, 4, 4),
            ("box_1.options.rumble", 0, 0x2088, 1, 1, 0b0011_0101),
        ] {
            let value = if id.ends_with("rumble") {
                SaveValue::Bool(true)
            } else {
                SaveValue::U32(value)
            };
            let output = run(SIX, &input, &[(id, value)]).unwrap();
            let mut expected = input.clone();
            put(&mut expected, offset, width, stored);
            fix_sixth(&mut expected, index);
            assert_eq!(output, expected, "{id}");
        }
    }

    #[test]
    fn a_sixth_file_with_no_valid_copy_stays_unchanged() {
        let mut input = sixth_save();
        input[SIXTH_STARTS[0] + 0x100] ^= 0x55;
        input[SIXTH_BACKUPS[0] + 0x100] ^= 0x55;
        let edit = [("box_1.star_bank.stars", SaveValue::U32(1))];
        assert!(run(SIX, &input, &edit).is_err());
        let edits = [("box_3.star_bank.stars", SaveValue::U32(1))];
        let output = run(SIX, &input, &edits).unwrap();
        assert_eq!(output[0x2082..0x2d34], input[0x2082..0x2d34]);
        assert_eq!(output[0x6040..0x6cf2], input[0x6040..0x6cf2]);
        assert!(!test_values(schemas, SIX, &input).contains_key("box_2.star_bank.stars"));
    }

    #[test]
    fn unlocks_set_one_bit() {
        for (game, id, offset, stored) in [
            (FOUR, "unlocks.bowsers_gnarly_party", 0x218e, 0b1110_1000),
            (FOUR, "unlocks.expert_difficulty", 0x218e, 0b1101_1000),
            (FOUR, "unlocks.sound_room_music", 0x218e, 0b1100_1100),
            (FIVE, "box_1.unlocks.bowser_nightmare", 0x24a6, 0b1110_0001),
            (
                FIVE,
                "box_1.unlocks.intense_difficulty",
                0x24a6,
                0b1101_0001,
            ),
        ] {
            let input = if game == FOUR {
                fourth_save()
            } else {
                fifth_save()
            };
            let output = run(game, &input, &[(id, SaveValue::Bool(true))]).unwrap();
            assert_eq!(output[offset], stored, "{id}");
        }
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        for (game, input) in [
            (FOUR, fourth_save()),
            (FIVE, fifth_save()),
            (SIX, sixth_save()),
        ] {
            let mut bytes = input;
            // Clear the patterned values that are above each field's limit.
            let fields = test_values(schemas, game, &bytes);
            let edits: Vec<(&str, SaveValue)> = fields
                .keys()
                .map(|id| {
                    let value = if id.contains("unlocks") || (game == SIX && id.ends_with("rumble"))
                    {
                        SaveValue::Bool(true)
                    } else {
                        SaveValue::U32(1)
                    };
                    (id.as_str(), value)
                })
                .collect();
            bytes = run(game, &bytes, &edits).unwrap();
            assert_eq!(run(game, &bytes, &edits).unwrap(), bytes);
            assert_eq!(run(game, &bytes, &[]).unwrap(), bytes);
        }
    }

    #[test]
    fn values_past_each_limit_are_refused() {
        for (game, input, id, value) in [
            (FOUR, fourth_save(), "records.total_stars", 10_001),
            (FOUR, fourth_save(), "toads_midway_madness.mario_wins", 100),
            (FOUR, fourth_save(), "boos_haunted_bash.max_coins", 1_000),
            (FOUR, fourth_save(), "options.rumble", 2),
            (FIVE, fifth_save(), "box_1.sweet_dream.play_count", 100),
            (FIVE, fifth_save(), "box_1.sweet_dream.boo_max_stars", 1_000),
            (SIX, sixth_save(), "box_1.star_bank.stars", 10_000),
            (SIX, sixth_save(), "box_1.faire_square.play_count", 100),
        ] {
            assert!(
                run(game, &input, &[(id, SaveValue::U32(value))]).is_err(),
                "{id}"
            );
        }
    }

    #[test]
    fn an_unused_file_shows_no_fields_and_stays_unchanged() {
        let input = fifth_save();
        let values = test_values(schemas, FIVE, &input);
        assert!(values.keys().any(|id| id.starts_with("box_3.")));
        assert!(!values.keys().any(|id| id.starts_with("box_2.")));
        assert!(
            run(
                FIVE,
                &input,
                &[("box_2.records.total_stars", SaveValue::U32(1))]
            )
            .is_err()
        );
    }

    #[test]
    fn a_damaged_primary_falls_back_to_the_backup() {
        let mut input = fifth_save();
        input[BOX_STARTS[0] + 0x100] ^= 0x55;
        let edits = [("box_1.records.total_stars", SaveValue::U32(12))];
        let output = run(FIVE, &input, &edits).unwrap();
        let mut expected = fifth_save();
        put(&mut expected, 0x208c, 2, 12);
        fix_box(&mut expected, BOX_STARTS[0]);
        expected.copy_within(0x2082..0x2082 + 0x145e, BACKUP_STARTS[0]);
        assert_eq!(output, expected);
    }

    #[test]
    fn a_file_with_no_valid_copy_stays_unchanged() {
        let mut input = fifth_save();
        input[BOX_STARTS[0] + 0x100] ^= 0x55;
        input[BACKUP_STARTS[0] + 0x100] ^= 0x55;
        assert!(
            !test_values(schemas, FIVE, &input)
                .keys()
                .any(|id| id.starts_with("box_1."))
        );
        let edit = [("box_1.records.total_stars", SaveValue::U32(12))];
        assert!(run(FIVE, &input, &edit).is_err());
        let edits = [("box_3.records.total_stars", SaveValue::U32(12))];
        let output = run(FIVE, &input, &edits).unwrap();
        assert_eq!(output[0x2082..0x34e0], input[0x2082..0x34e0]);
        assert_eq!(output[0x6040..0x749e], input[0x6040..0x749e]);
    }

    #[test]
    fn recognition_needs_the_game_the_name_and_the_checksum() {
        let recognized = |game, bytes: &[u8]| {
            matches!(
                test_handler(schemas, game)
                    .0
                    .recognize(&test_input(bytes))
                    .outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        };
        let mut european = fifth_save();
        european[..6].copy_from_slice(b"GP5P01");
        assert!(!recognized(FIVE, &european));
        for (game, valid, checked) in [
            (FOUR, fourth_save(), 0x100),
            (FIVE, fifth_save(), 0x100),
            (SIX, sixth_save(), 0x100),
        ] {
            assert!(recognized(game, &valid));
            for offset in [3, 8, checked] {
                let mut bytes = valid.clone();
                bytes[offset] ^= 1;
                assert!(!recognized(game, &bytes), "game {game}, byte {offset:#x}");
            }
            assert!(!recognized(game, &valid[..valid.len() - 1]));
            for fill in [0x00, 0xff, 0xa5] {
                assert!(!recognized(game, &vec![fill; valid.len()]));
            }
        }
    }
}
