//! Sonic the Hedgehog CD (Sega CD backup RAM).
//!
//! Backup RAM holds files from many games. A directory at the end of the volume names each file and
//! its first 64-byte block. Sonic CD's file is 11 plain blocks with no checksum.
//!
//! Field layout, facts only:
//! <https://github.com/jcfieldsdev/sonic-cd-save-editor/blob/e43b4ac93d0b3975acf645f259424314e002c067/CD%20save%20format.md>.
//! Directory encoding, facts only:
//! <https://github.com/euan-forrester/save-file-converter/blob/cbb550b59068227c7b53bb055e3c1e2d5b0531d2/frontend/src/save-formats/SegaCd/SegaCd.js>.

use super::*;
use crate::save::formats::{SEGA_CD_JOINED_SIZE, is_sega_cd_backup_ram};
use tracing::debug;

const BLOCK_SIZE: usize = 0x40;
const FILE_SIZE: usize = 11 * BLOCK_SIZE;
const FILE_NAME: &[u8; 11] = b"SONICCD____";
/// A directory entry's bytes before and after it is encoded.
const ENTRY_SIZE: usize = 16;
const ENCODED_ENTRY_SIZE: usize = 0x20;
/// The last block holds the volume name, the file count, and this signature.
const FOOTER_SIZE: usize = BLOCK_SIZE;
const FILE_COUNT_OFFSET: usize = 0x18;

const TITLE_OPTIONS: usize = 0x2a8;
/// The game treats a save with only this title option as empty.
const NEW_GAME_OPTIONS: u8 = 0x10;

const DEFAULT_INITIALS: usize = 0x2a0;
const ROUND: usize = 0x2a4;
const COMPLETED_ZONES: usize = 0x2a5;
const GOOD_FUTURES: usize = 0x2a7;
const NEXT_SPECIAL_STAGE: usize = 0x2ac;
const TIME_STONES: usize = 0x2ad;
const TIMES: usize = 0;
const INITIALS: usize = 0x150;

const INITIALS_CODEC: &str = "sonic_cd_initials";
const INITIALS_LENGTH: u8 = 3;
/// The game stores a character as its position in this list.
const INITIAL_CHARACTERS: &str = " 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'";

const ROUNDS: [&str; 7] = [
    "Palmtree Panic",
    "Collision Chaos",
    "Tidal Tempest",
    "Quartz Quadrant",
    "Wacky Workbench",
    "Stardust Speedway",
    "Metallic Madness",
];
const ZONES_PER_ROUND: usize = 3;
const SPECIAL_STAGES: usize = 7;
const PLACES: [&str; 3] = ["first", "second", "third"];
const TIME_STONE_NAMES: [&str; 7] = ["Green", "Orange", "Yellow", "Blue", "Cyan", "Purple", "Red"];

/// Volume sizes seen in real dumps: internal backup RAM and a 4 Mbit RAM cartridge.
const VOLUMES: [(&str, &str, usize); 2] = [
    ("sonic-cd", "Sonic the Hedgehog CD", 0x2000),
    (
        "sonic-cd-ram-cartridge",
        "Sonic the Hedgehog CD (RAM cartridge)",
        0x80000,
    ),
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let base = ascii_name_codec("", usize::from(INITIALS_LENGTH), 0, false, "initials");
    let mut codec = with_glyphs(base, &glyph_runs(&[(0, INITIAL_CHARACTERS)]));
    // Code 0 is both the space and the padding.
    codec.trim_fill = true;
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    let fields = fields();
    debug!(fields = fields.len(), "built Sonic CD save schema");
    let mut games: Vec<_> = VOLUMES
        .iter()
        .map(|&(id, name, size)| definition(id, name, size, fields.clone()))
        .collect();
    // The save in a joined file is in the internal half.
    games[0].padded_sizes = vec![SEGA_CD_JOINED_SIZE];
    build(
        games,
        BTreeMap::from([(INITIALS_CODEC.into(), codec)]),
        false,
    )
}

fn definition(id: &str, name: &str, size: usize, fields: Vec<FieldDefinition>) -> GameDefinition {
    // The file has no checksum: the directory entry's CRC locates it.
    let check = rules::Check::new(
        "sonic_cd_empty",
        "the backup RAM has no used Sonic CD save",
        |bytes| bytes[TITLE_OPTIONS] != NEW_GAME_OPTIONS,
    );
    let mut runtime = recognized_runtime(check);
    if let Some(recognition) = &mut runtime.recognition {
        recognition.reasons = vec![SaveRecognitionReason::SignatureValid];
    }
    runtime.logical_size = Some(FILE_SIZE);
    runtime.layout = Some(file_layout());
    GameDefinition {
        fields,
        runtime,
        description: "Edits the Time Attack records, the current round, unlocked zones, good \
            futures, Time Stones, and the next special stage. Finds the save through the backup \
            RAM directory and leaves other games' files unchanged. Requires a game-made template."
            .into(),
        ..GameDefinition::new(id.into(), name.into(), "sega-cd".into(), size)
    }
}

/// The file is where the directory says it is.
fn file_layout() -> layout::Layout {
    layout::Layout {
        groups: vec![layout::Group {
            id: "file".into(),
            logical_offset: 0,
            logical_length: FILE_SIZE,
            copies: layout::Copies::Located(layout::Locator::new(file_offset)),
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::Selected,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }],
    }
}

/// The offset of the Sonic CD file, from a directory entry whose CRC matches.
fn file_offset(volume: &[u8]) -> Option<usize> {
    let footer = volume.len().checked_sub(FOOTER_SIZE)?;
    if !is_sega_cd_backup_ram(volume) {
        return None;
    }
    let count = footer + FILE_COUNT_OFFSET;
    let count = usize::from(u16::from_be_bytes([volume[count], volume[count + 1]]));
    let entry = (1..=count.min(footer / ENCODED_ENTRY_SIZE)).find_map(|number| {
        let entry = read_entry(volume, footer - number * ENCODED_ENTRY_SIZE)?;
        entry.starts_with(FILE_NAME).then_some(entry)
    })?;
    // Byte 11 marks an encoded file; bytes 12 to 16 are the start block and block count.
    let word = |offset: usize| usize::from(u16::from_be_bytes([entry[offset], entry[offset + 1]]));
    let start = word(12) * BLOCK_SIZE;
    let is_plain = entry[11] == 0 && word(14) * BLOCK_SIZE == FILE_SIZE;
    let is_inside = start >= BLOCK_SIZE && start + FILE_SIZE <= footer;
    (is_plain && is_inside).then_some(start)
}

/// Decodes the entry at `offset`. An encoded block keeps 36 bytes in the top six bits of its first
/// 48: a CRC, two entries, and the inverted CRC.
fn read_entry(volume: &[u8], offset: usize) -> Option<[u8; ENTRY_SIZE]> {
    let block = offset - offset % BLOCK_SIZE;
    let mut decoded = [0; 36];
    for (input, output) in volume[block..block + 48]
        .chunks_exact(4)
        .zip(decoded.chunks_exact_mut(3))
    {
        let bits = input
            .iter()
            .fold(0u32, |bits, byte| bits << 6 | u32::from(byte >> 2));
        output.copy_from_slice(&bits.to_be_bytes()[1..]);
    }
    let data = &decoded[2..34];
    let crc = crc16_ccitt(0, data.iter().copied());
    let stored = u16::from_be_bytes([decoded[0], decoded[1]]);
    let inverted = !u16::from_be_bytes([decoded[34], decoded[35]]);
    if crc != stored && crc != inverted {
        return None;
    }
    let half = (offset - block) / ENCODED_ENTRY_SIZE * ENTRY_SIZE;
    data[half..half + ENTRY_SIZE].try_into().ok()
}

fn fields() -> Vec<FieldDefinition> {
    let rounds: Vec<_> = ROUNDS.iter().copied().zip(0..).collect();
    let mut zones = vec![("Time Attack not available", 0)];
    zones.extend(
        ROUNDS
            .iter()
            .enumerate()
            .map(|(round, name)| (*name, ((round + 1) * ZONES_PER_ROUND) as i64)),
    );
    let stages: Vec<_> = (0..SPECIAL_STAGES)
        .map(|stage| (format!("Special Stage {}", stage + 1), stage as i64))
        .collect();
    let stages: Vec<_> = stages
        .iter()
        .map(|(name, value)| (name.as_str(), *value))
        .collect();
    let choice = |id: &str, label: &str, offset: usize, entries: &[(&str, i64)]| {
        catalog_field(id, label, offset, Storage::U8)
            .choices(choices(entries))
            .min(entries[0].1)
            .max(entries[entries.len() - 1].1)
    };
    let mut fields = vec![
        choice("progress.round", "Current round", ROUND, &rounds),
        choice(
            "progress.completed_zones",
            "Time Attack unlocked through",
            COMPLETED_ZONES,
            &zones,
        ),
        choice(
            "progress.next_special_stage",
            "Next special stage",
            NEXT_SPECIAL_STAGE,
            &stages,
        ),
    ];
    for (bit, round) in ROUNDS.iter().enumerate() {
        fields.push(
            catalog_field(
                &format!("good_futures.{}", id_part(round)),
                &format!("{round} good future"),
                GOOD_FUTURES,
                Storage::Bit,
            )
            .bit(bit as u8),
        );
    }
    for (bit, stone) in TIME_STONE_NAMES.iter().enumerate() {
        fields.push(
            catalog_field(
                &format!("time_stones.{}", id_part(stone)),
                &format!("{stone} Time Stone"),
                TIME_STONES,
                Storage::Bit,
            )
            .bit(bit as u8),
        );
    }
    fields.push(initials_field(
        "default_initials.name",
        "Default initials",
        DEFAULT_INITIALS,
    ));
    let stage_names = ROUNDS
        .iter()
        .flat_map(|round| (1..=ZONES_PER_ROUND).map(move |zone| format!("{round} zone {zone}")))
        .chain((1..=SPECIAL_STAGES).map(|stage| format!("Special Stage {stage}")));
    for (stage, name) in stage_names.enumerate() {
        fields.extend(record_fields(stage, &name));
    }
    fields
}

// Each record is four bytes: a zero byte and then minutes, seconds, and sixtieths.
fn record_fields(stage: usize, name: &str) -> impl Iterator<Item = FieldDefinition> {
    let key = id_part(name);
    let name = name.to_owned();
    PLACES.iter().enumerate().flat_map(move |(place, rank)| {
        let record = (stage * PLACES.len() + place) * 4;
        let time = |id: &str, label: &str, byte: usize, max: i64| {
            catalog_field(
                &format!("{key}.{rank}_{id}"),
                &format!("{name} {rank} place {label}"),
                TIMES + record + byte,
                Storage::U8,
            )
            .min(0)
            .max(max)
        };
        [
            time("minutes", "minutes", 1, 9),
            time("seconds", "seconds", 2, 59),
            time("sixtieths", "sixtieths of a second", 3, 59),
            initials_field(
                &format!("{key}.{rank}_initials"),
                &format!("{name} {rank} place initials"),
                INITIALS + record,
            ),
        ]
    })
}

fn initials_field(id: &str, label: &str, offset: usize) -> FieldDefinition {
    name_text(
        catalog_field(id, label, offset, Storage::Ascii),
        INITIALS_LENGTH,
        INITIALS_LENGTH,
        INITIALS_CODEC,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    // One directory block: the CRC, two entries, and the inverted CRC in the top six bits.
    fn directory_block(entries: [(&[u8; 11], u8, u16, u16); 2]) -> [u8; 64] {
        let mut data = Vec::new();
        for (name, encoded, start, blocks) in entries {
            data.extend_from_slice(name);
            data.push(encoded);
            data.extend(start.to_be_bytes());
            data.extend(blocks.to_be_bytes());
        }
        let crc = crc16_ccitt(0, data.iter().copied());
        let mut decoded = crc.to_be_bytes().to_vec();
        decoded.extend(data);
        decoded.extend((!crc).to_be_bytes());
        let mut block = [0x5a; 64];
        for (input, output) in decoded.chunks(3).zip(block.chunks_mut(4)) {
            let bits = u32::from_be_bytes([0, input[0], input[1], input[2]]);
            for (index, byte) in output.iter_mut().enumerate() {
                *byte = ((bits >> (18 - 6 * index)) as u8 & 0x3f) << 2;
            }
        }
        block
    }

    /// A volume with another game's file first and Sonic CD's file at `start`.
    fn volume(size: usize, start: u16) -> Vec<u8> {
        let mut bytes = vec![0x11; size];
        let footer = size - 64;
        let entries = [(FILE_NAME, 0, start, 11), (b"OTHER_GAME_", 0, 1, start - 1)];
        bytes[footer - 64..footer].copy_from_slice(&directory_block(entries));
        bytes[footer + 0x18..footer + 0x1a].copy_from_slice(&2u16.to_be_bytes());
        bytes[footer + 0x20..footer + 0x2b].copy_from_slice(b"SEGA_CD_ROM");
        let file = usize::from(start) * 64;
        let data = &mut bytes[file..file + 704];
        data.fill(0);
        for record in 0..84 {
            data[record * 4..record * 4 + 4].copy_from_slice(&[0, 5, 0, 0]);
            data[0x150 + record * 4..0x150 + record * 4 + 4].copy_from_slice(&[11, 11, 11, 0]);
        }
        data[0x2a0..0x2b0]
            .copy_from_slice(&[35, 25, 31, 0, 2, 6, 0, 1, 0x70, 0, 0, 0, 2, 1, 0x22, 0x33]);
        bytes
    }

    // ID, offset in the file, minimum, maximum.
    const NUMBERS: [(&str, usize, u32, u32); 6] = [
        ("palmtree_panic_zone_1.first_minutes", 1, 0, 9),
        ("palmtree_panic_zone_1.first_seconds", 2, 0, 59),
        ("palmtree_panic_zone_1.third_sixtieths", 11, 0, 59),
        ("collision_chaos_zone_1.first_minutes", 0x25, 0, 9),
        ("metallic_madness_zone_3.third_seconds", 0xfa, 0, 59),
        ("special_stage_7.third_sixtieths", 0x14f, 0, 59),
    ];
    // ID, offset, bit.
    const BITS: [(&str, usize, u8); 4] = [
        ("good_futures.palmtree_panic", 0x2a7, 0),
        ("good_futures.metallic_madness", 0x2a7, 6),
        ("time_stones.green", 0x2ad, 0),
        ("time_stones.red", 0x2ad, 6),
    ];
    type Choice = (&'static str, usize, [(&'static str, u8); 2]);
    // ID, offset, and the first and last choice with their stored bytes.
    const CHOICES: [Choice; 3] = [
        (
            "progress.round",
            0x2a4,
            [("Palmtree Panic", 0), ("Metallic Madness", 6)],
        ),
        (
            "progress.completed_zones",
            0x2a5,
            [("Time Attack not available", 0), ("Metallic Madness", 21)],
        ),
        (
            "progress.next_special_stage",
            0x2ac,
            [("Special Stage 1", 0), ("Special Stage 7", 6)],
        ),
    ];
    const INITIALS_FIELDS: [(&str, usize); 3] = [
        ("default_initials.name", 0x2a0),
        ("palmtree_panic_zone_1.first_initials", 0x150),
        ("special_stage_7.third_initials", 0x29c),
    ];

    const ROUND_ID: &str = "progress.round";

    fn round() -> SaveValue {
        SaveValue::Enum("Tidal Tempest".into())
    }

    struct Editor {
        handler: SchemaSaveHandler,
        identity: SaveGameIdentity,
    }

    impl Editor {
        fn new(index: usize) -> Self {
            let (handler, identity) = test_handler(schemas, index);
            Self { handler, identity }
        }

        fn edit(&self, bytes: &[u8], field: &str, value: SaveValue) -> Result<Vec<u8>> {
            let edit = SaveEdit {
                field: field.into(),
                value,
            };
            self.handler
                .apply(&test_input(bytes), &self.identity, &[edit], false)
                .map(|result| result.bytes.unwrap_or_else(|| bytes.to_vec()))
        }
    }

    #[test]
    fn every_field_writes_only_its_bytes_in_the_file_the_directory_names() {
        for (index, size, start) in [
            (0, 0x2000, 3),
            (0, 0x2000, 115),
            (1, 0x80000, 129),
            (1, 0x80000, 8179),
        ] {
            let editor = Editor::new(index);
            let bytes = volume(size, start);
            let file = usize::from(start) * 64;
            let check = |id: &str, value: SaveValue, offset: usize, stored: &[u8]| {
                let output = editor.edit(&bytes, id, value).unwrap();
                let at = file + offset;
                assert_eq!(output[at..at + stored.len()], *stored, "{id}");
                let changed = changed_offsets(&bytes, &output);
                assert!(
                    changed.iter().all(|c| (at..at + stored.len()).contains(c)),
                    "{id}"
                );
            };
            for (id, offset, minimum, maximum) in NUMBERS {
                check(id, SaveValue::U32(minimum), offset, &[minimum as u8]);
                check(id, SaveValue::U32(maximum), offset, &[maximum as u8]);
                let over = editor.edit(&bytes, id, SaveValue::U32(maximum + 1));
                assert_eq!(test_error_code(over), "save_value_range", "{id}");
            }
            for (id, offset, bit) in BITS {
                let old = bytes[file + offset];
                for set in [false, true] {
                    let new = old & !(1 << bit) | u8::from(set) << bit;
                    check(id, SaveValue::Bool(set), offset, &[new]);
                }
            }
            for (id, offset, choices) in CHOICES {
                for (name, stored) in choices {
                    check(id, SaveValue::Enum(name.into()), offset, &[stored]);
                }
                let unknown = editor.edit(&bytes, id, SaveValue::Enum("Green Hill".into()));
                assert_eq!(test_error_code(unknown), "save_value_choice", "{id}");
            }
            for (id, offset) in INITIALS_FIELDS {
                let text = |value: &str| SaveValue::Text(value.into());
                check(id, text("0AZ"), offset, &[1, 11, 36, 0]);
                check(id, text("B"), offset, &[12, 0, 0, 0]);
                let long = editor.edit(&bytes, id, text("ABCD"));
                assert_eq!(test_error_code(long), "save_name_length", "{id}");
                let lower = editor.edit(&bytes, id, text("a"));
                assert_eq!(test_error_code(lower), "save_name_charset", "{id}");
            }
        }
    }

    #[test]
    fn writing_the_stored_values_changes_nothing() {
        let editor = Editor::new(0);
        let bytes = volume(0x2000, 3);
        let fields = editor
            .handler
            .parse(&test_input(&bytes), &editor.identity)
            .unwrap()
            .fields;
        assert_eq!(fields.len(), 3 + 7 + 7 + 1 + 28 * 3 * 4);
        for field in fields {
            let output = editor.edit(&bytes, &field.id, field.value).unwrap();
            assert_eq!(output, bytes, "{}", field.id);
        }
    }

    #[test]
    fn edits_the_internal_half_of_a_joined_file() {
        let editor = Editor::new(0);
        let mut joined = volume(0x2000, 3);
        joined.resize(0x12000, 0x5a);
        let edit = |bytes: &[u8]| {
            let value = SaveValue::Enum("Metallic Madness".into());
            editor.edit(bytes, ROUND_ID, value).unwrap()
        };
        let output = edit(&joined);
        let internal = edit(&joined[..0x2000]);
        assert_ne!(internal, joined[..0x2000]);
        assert_eq!(output[..0x2000], internal);
        assert_eq!(output[0x2000..], joined[0x2000..]);
    }

    #[test]
    fn refuses_volumes_without_a_readable_used_save() {
        let editor = Editor::new(0);
        let good = volume(0x2000, 3);
        let footer = 0x2000 - 64;
        let changed = |offset: usize, value: u8| {
            let mut bytes = good.clone();
            bytes[offset] = value;
            bytes
        };
        let listed = |encoded: u8, start: u16| {
            let mut bytes = good.clone();
            let entries = [(FILE_NAME, encoded, start, 11), (b"OTHER_GAME_", 0, 1, 2)];
            bytes[footer - 64..footer].copy_from_slice(&directory_block(entries));
            bytes
        };
        for bytes in [
            changed(footer + 0x20, b'X'),
            changed(footer + 0x19, 0),
            // Damage to the other entry fails the CRC of the block that holds both.
            changed(footer - 64 + 30, good[footer - 64 + 30] ^ 0x80),
            listed(0xff, 3),
            // Starts before the first block, in the footer, and past the end.
            listed(0, 0),
            listed(0, 117),
            listed(0, u16::MAX),
        ] {
            let edit = editor.edit(&bytes, ROUND_ID, round());
            assert_eq!(test_error_code(edit), "save_integrity_invalid");
        }
        let unused = changed(3 * 64 + 0x2a8, 0x10);
        let edit = editor.edit(&unused, ROUND_ID, round());
        assert_eq!(test_error_code(edit), "sonic_cd_empty");
        let short = editor.edit(&good[..0x1000], ROUND_ID, round());
        assert_eq!(test_error_code(short), "save_wrong_size");
    }
}
