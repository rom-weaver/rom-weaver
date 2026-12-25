//! Kirby & The Amazing Mirror.
//!
//! The save holds two copies of a settings record, then two copies of each of three game files. Each
//! record starts with four 16-bit words: the sum of its data words, that sum's complement, its
//! negative, and zero. The game loads the first copy whose words match and falls back to the second.
//!
//! Layout and rules, facts only:
//! <https://github.com/jiangzhengwenjz/katam/tree/f88eeeec5425c9d356f4374737670aefa4ac9559>
//! (`src/save.c`, `src/treasures.c`, `src/collection_room.c`, `src/code_0806F780.c`,
//! `include/treasures.h`, `include/constants/kirby.h`, `include/pause_area_map.h`).

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x8000;
// SharkPort exports store the 32 KiB of SRAM in a 64 KiB payload.
const PADDED_SIZE: usize = 0x10000;
const HEADER_LENGTH: usize = 8;
const SETTINGS: [usize; 2] = [0, 0xc];
const SETTINGS_LENGTH: usize = 0xc;
const FILES: usize = 0x18;
const FILE_COUNT: usize = 3;
const FILE_LENGTH: usize = 0x314;

// Offsets in a file's data, after its header.
const SHARDS: usize = 0x2ee;
const SPRAY_PAINTS: usize = 0x2f2;
const MUSIC: usize = 0x2f6;
const MAPS: usize = 0x2fa;
const VITALITY: usize = 0x2fe;

// A shard's bit is the index the boss passes to the game when it drops the shard.
const SHARD_BOSSES: [&str; 8] = [
    "Kracko",
    "King Golem",
    "Master Hand and Crazy Hand",
    "Gobbler",
    "Wiz",
    "Moley",
    "Mega Titan",
    "Dark Meta Knight",
];
const SPRAY_PAINT_NAMES: [&str; 14] = [
    "Yellow",
    "Red",
    "Green",
    "Snow",
    "Carbon",
    "Ocean",
    "Sapphire",
    "Grape",
    "Emerald",
    "Orange",
    "Chocolate",
    "Cherry",
    "Chalk",
    "Shadow",
];
const MUSIC_SHEET_COUNT: usize = 10;
const MAP_NAMES: [&str; 10] = [
    "World",
    "Rainbow Route",
    "Moonlight Mansion",
    "Cabbage Cavern",
    "Mustard Mountain",
    "Carrot Castle",
    "Olive Ocean",
    "Peppermint Palace",
    "Radish Ruins",
    "Candy Constellation",
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), false)
}

fn game() -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "kirby_amazing_mirror_save",
        "the settings and game files have no valid checksum",
        |bytes| {
            SETTINGS
                .iter()
                .any(|&start| is_valid(bytes, start, SETTINGS_LENGTH))
                && (0..FILE_COUNT).any(|file| is_valid(bytes, file_start(file, 0), FILE_LENGTH))
        },
    ));
    if let Some(recognition) = &mut runtime.recognition {
        recognition.reasons = vec![SaveRecognitionReason::ChecksumValid];
    }
    runtime.verifies_checksums = true;
    runtime.recovery = Some(backed_up_recovery("Slot {slot}"));
    runtime.layout = Some(layout::Layout {
        groups: (0..FILE_COUNT)
            .map(|file| {
                backed_up_group(
                    group_id(file),
                    &[file_start(file, 0), file_start(file, 1)],
                    FILE_LENGTH,
                    |bytes, start| is_valid(bytes, start, FILE_LENGTH),
                )
            })
            .collect(),
    });
    runtime.after_edit = (0..FILE_COUNT).flat_map(checksum_stores).collect();
    let game = GameDefinition {
        description: "Edits the Mirror Shards, maps, spray paints, and music of the three files. \
            An edit writes both copies of the file. Vitality is read-only: opening the remaining \
            chests would raise it past its limit. Chests and visited rooms stay unchanged. \
            Requires a game-made template."
            .into(),
        fields: (0..FILE_COUNT).flat_map(file_fields).collect(),
        padded_sizes: vec![PADDED_SIZE],
        runtime,
        ..GameDefinition::new(
            "kirby-and-the-amazing-mirror".into(),
            "Kirby & The Amazing Mirror".into(),
            "gba".into(),
            SAVE_SIZE,
        )
    };
    debug!(
        fields = game.fields.len(),
        "built Kirby & The Amazing Mirror save schema"
    );
    game
}

fn group_id(file: usize) -> String {
    format!("file_{}", file + 1)
}

fn file_start(file: usize, copy: usize) -> usize {
    FILES + (file * 2 + copy) * FILE_LENGTH
}

fn header(bytes: &[u8], start: usize, length: usize) -> [u16; 4] {
    let sum = bytes[start + HEADER_LENGTH..start + length]
        .chunks_exact(2)
        .fold(0_u16, |sum, word| {
            sum.wrapping_add(u16::from_le_bytes([word[0], word[1]]))
        });
    [sum, !sum, sum.wrapping_neg(), 0]
}

fn is_valid(bytes: &[u8], start: usize, length: usize) -> bool {
    bytes[start..start + HEADER_LENGTH]
        .chunks_exact(2)
        .map(|word| u16::from_le_bytes([word[0], word[1]]))
        .eq(header(bytes, start, length))
}

/// A file that was damaged before the edit keeps its header, so an edit of another file cannot make
/// it look valid.
fn checksum_stores(file: usize) -> impl Iterator<Item = rules::Store> {
    let start = file_start(file, 0);
    (0..HEADER_LENGTH / 2).map(move |index| {
        let word = rules::Scalar {
            offset: start + index * 2,
            storage: Storage::U16Le,
            mask: None,
        };
        rules::Store {
            when: None,
            destination: word.clone(),
            value: rules::ReadValue::with_original(move |original, bytes| {
                if is_valid(original, start, FILE_LENGTH) {
                    Ok(i64::from(header(bytes, start, FILE_LENGTH)[index]))
                } else {
                    word.read(bytes)
                }
            }),
        }
    })
}

fn file_fields(file: usize) -> Vec<FieldDefinition> {
    // The game fills an unused file with zeros behind a valid header.
    let slot = OccupiedSlot {
        base: file_start(file, 0) + HEADER_LENGTH,
        number: file + 1,
        size: FILE_LENGTH - HEADER_LENGTH,
    };
    let flags = |id: &str, label: &str, offset: usize, names: &[String]| -> Vec<_> {
        names
            .iter()
            .enumerate()
            .map(|(bit, name)| {
                slot.bit_field(
                    &format!("{id}.{}", id_part(name)),
                    &format!("{label}, {name}"),
                    (offset + bit / 8, (bit % 8) as u8),
                )
            })
            .collect()
    };
    let names = |names: &[&str]| -> Vec<String> { names.iter().map(|&name| name.into()).collect() };
    let mut music = vec!["Sound Player".to_owned()];
    music.extend((1..=MUSIC_SHEET_COUNT).map(|number| format!("Sheet {number}")));

    let mut fields = flags("shard", "Mirror Shard", SHARDS, &names(&SHARD_BOSSES));
    fields.extend(flags("map", "map", MAPS, &names(&MAP_NAMES)));
    fields.extend(flags(
        "spray_paint",
        "spray paint",
        SPRAY_PAINTS,
        &names(&SPRAY_PAINT_NAMES),
    ));
    fields.extend(flags("music", "music", MUSIC, &music));
    fields.push(
        slot.field("vitality", "Vitality collected", (VITALITY, Storage::U16Le))
            .editable(false),
    );
    for field in &mut fields {
        field.behavior.group = Some(group_id(file));
    }
    fields
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIRST_COPIES: [usize; 3] = [0x18, 0x640, 0xc68];
    const COPY_STRIDE: usize = 0x314;

    // Writes the game's four header words over a record.
    fn seal(record: &mut [u8]) {
        let mut sum = 0_u32;
        for at in (8..record.len()).step_by(2) {
            sum += u32::from(record[at]) + u32::from(record[at + 1]) * 256;
        }
        let sum = (sum & 0xffff) as u16;
        record[0..2].copy_from_slice(&sum.to_le_bytes());
        record[2..4].copy_from_slice(&(0xffff - sum).to_le_bytes());
        record[4..6].copy_from_slice(&0_u16.wrapping_sub(sum).to_le_bytes());
        record[6..8].fill(0);
    }

    // Files 1 and 3 are used; file 2 is new. File 1 has two shards and three maps.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0; 0x8000];
        seal(&mut bytes[0..0xc]);
        seal(&mut bytes[0xc..0x18]);
        for (file, first) in FIRST_COPIES.into_iter().enumerate() {
            let mut record = vec![0; COPY_STRIDE];
            if file != 1 {
                record[0xa8] = 1;
                record[0x2f6] = 0b0000_0011;
                record[0x302] = 0b0000_0111;
                record[0x306] = 2;
            }
            seal(&mut record);
            for start in [first, first + COPY_STRIDE] {
                bytes[start..start + COPY_STRIDE].copy_from_slice(&record);
            }
        }
        bytes
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn values(bytes: &[u8]) -> BTreeMap<String, SaveValue> {
        let (handler, identity) = test_handler(schemas, 0);
        handler
            .parse(&input(bytes), &identity)
            .unwrap()
            .fields
            .into_iter()
            .map(|field| (field.id, field.value))
            .collect()
    }

    #[test]
    fn reads_used_files_and_hides_new_ones() {
        let values = values(&save());
        assert_eq!(values["slot_1.shard.king_golem"], SaveValue::Bool(true));
        assert_eq!(values["slot_1.shard.gobbler"], SaveValue::Bool(false));
        assert_eq!(
            values["slot_3.map.moonlight_mansion"],
            SaveValue::Bool(true)
        );
        assert_eq!(values["slot_1.vitality"], SaveValue::U32(2));
        assert!(!values.keys().any(|id| id.starts_with("slot_2")));
    }

    #[test]
    fn an_edit_sets_the_right_bits_in_both_copies() {
        let save = save();
        let edited = test_run(
            schemas,
            0,
            &input(&save),
            &[
                ("slot_1.shard.dark_meta_knight", SaveValue::Bool(true)),
                ("slot_1.map.candy_constellation", SaveValue::Bool(true)),
                ("slot_1.spray_paint.shadow", SaveValue::Bool(true)),
                ("slot_1.music.sheet_10", SaveValue::Bool(true)),
            ],
        )
        .unwrap();
        let mut expected = save;
        for start in [0x18, 0x18 + COPY_STRIDE] {
            let record = &mut expected[start..start + COPY_STRIDE];
            record[0x2f6] = 0b1000_0011;
            record[0x2fb] = 0b0010_0000;
            record[0x2ff] = 0b0000_0100;
            record[0x303] = 0b0000_0010;
            seal(record);
        }
        assert_eq!(changed_offsets(&expected, &edited), Vec::<usize>::new());
    }

    #[test]
    fn a_damaged_file_is_hidden_and_stays_damaged() {
        let mut save = save();
        save[0x18 + 0x2f6] ^= 4;
        assert_eq!(
            values(&save)["slot_1.shard.master_hand_and_crazy_hand"],
            SaveValue::Bool(false)
        );
        save[0x18 + COPY_STRIDE + 0x2f6] ^= 4;
        assert!(!values(&save).contains_key("slot_1.shard.kracko"));
        let edits = [("slot_3.shard.wiz", SaveValue::Bool(true))];
        let edited = test_run(schemas, 0, &input(&save), &edits).unwrap();
        assert_eq!(edited[..0xc68], save[..0xc68]);
        assert_eq!(edited[0xc68 + 0x2f6], 0b0001_0011);
    }

    #[test]
    fn a_save_without_valid_settings_is_not_recognized() {
        let (handler, _) = test_handler(schemas, 0);
        let mut save = save();
        assert!(matches!(
            handler.recognize(&input(&save)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        ));
        save[..0x18].fill(0);
        assert!(matches!(
            handler.recognize(&input(&save)).outcome,
            SaveRecognitionOutcome::Unsupported { .. }
        ));
    }
}
