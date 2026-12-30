//! Shining Force CD (Sega CD backup RAM).
//!
//! Each save is an encoded 99-block file. Internal memory holds `SFCD_DAT_00`. A RAM cartridge
//! holds `SFCD_DAT_01` to `04`. The file holds 3168 bytes and the game adds no checksum of its own.
//! The block CRCs and parity cover it.
//!
//! Character, gold, and book offsets, facts only:
//! <https://github.com/Fuindin/ShiningEditor/blob/57a87b9ce25e2adabd5783d01cf5a5558642bd45/ShiningEditor/Game/ShiningForceCDGame.cs>.
//! Its save-state offsets minus 0xD518 are file offsets.

use super::sega_cd_backup::{BLOCK_SIZE, DATA_SIZE, File, decode_block, encode_block, find_file};
use super::*;
use crate::save::formats::SEGA_CD_JOINED_SIZE;

const INTERNAL_SIZE: usize = 8 * 1024;
const CARTRIDGE_SIZE: usize = 512 * 1024;
const FILE_BLOCKS: usize = 99;
const FILE_SIZE: usize = FILE_BLOCKS * DATA_SIZE;
/// Save files by slot, with the name shown to players.
const FILES: [(&[u8; 11], &str); 5] = [
    (b"SFCD_DAT_01", "Slot 1"),
    (b"SFCD_DAT_02", "Slot 2"),
    (b"SFCD_DAT_03", "Slot 3"),
    (b"SFCD_DAT_04", "Slot 4"),
    (b"SFCD_DAT_00", "Internal save"),
];
/// Slots follow the largest volume, so a slot without a file reads as zeros.
const SLOTS_START: usize = CARTRIDGE_SIZE;
/// Fills the unused half of a decoded file, so only decoded files are encoded again.
const DECODED: &[u8; DATA_SIZE] = b"rom-weaver decoded SFCD file\0\0\0\0";

// Offsets inside a decoded file.
const GOLD: usize = 0xb60;
const BOOK: usize = 0xbc9;
const RECORD_SIZE: usize = 0x38;
const RECORDS: usize = 27;

// Offsets inside a character record.
const NAME_LENGTH: u8 = 10;
const LEVEL: usize = 0x0b;
const MAX_HEALTH: usize = 0x0c;
const HEALTH: usize = 0x0e;
const MAX_MAGIC: usize = 0x10;
const MAGIC: usize = 0x11;
const EXPERIENCE: usize = 0x30;
/// Base stats. The byte after each holds the value with equipment.
const STATS: [(&str, &str, usize, i64, i64); 4] = [
    ("attack", "base attack", 0x12, 0, 200),
    ("defense", "base defense", 0x14, 0, 200),
    ("agility", "base agility", 0x16, 0, 100),
    ("movement", "base movement", 0x18, 1, 10),
];

const GOLD_MAXIMUM: i64 = 999_999;
const POINTS_MAXIMUM: i64 = 200;
const EXPERIENCE_MAXIMUM: i64 = 99;

const NAME_CODEC: &str = "shining_force_cd_name";
const NAME_SET: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789,.-!?#'";

// The joined image is internal memory followed by a RAM cartridge.
fn volume_starts(length: usize) -> &'static [usize] {
    if length == SEGA_CD_JOINED_SIZE {
        &[0, INTERNAL_SIZE]
    } else {
        &[0]
    }
}

/// The save file called `name` and its offset in the whole save.
fn locate(save: &[u8], name: &[u8; 11]) -> Option<(usize, File)> {
    volume_starts(save.len()).iter().find_map(|&start| {
        let end = if start == 0 && save.len() == SEGA_CD_JOINED_SIZE {
            INTERNAL_SIZE
        } else {
            save.len()
        };
        let file = find_file(save.get(start..end)?, name)?;
        (file.is_encoded && file.blocks == FILE_BLOCKS).then_some((start + file.start, file))
    })
}

fn is_decoded(file: &[u8]) -> bool {
    file[FILE_SIZE..]
        .chunks(DATA_SIZE)
        .all(|chunk| chunk == DECODED)
}

// The data of a file whose every block encodes back to the same bytes.
fn canonical_data(file: &[u8]) -> Option<Vec<u8>> {
    let mut data = Vec::with_capacity(FILE_SIZE);
    for block in file.chunks_exact(BLOCK_SIZE) {
        let decoded = decode_block(block)?;
        if encode_block(&decoded) != block {
            return None;
        }
        data.extend(decoded);
    }
    Some(data)
}

/// Replaces each intact save file with its data, followed by the `DECODED` fill.
fn decode(save: &mut [u8]) {
    for (name, _) in FILES {
        let Some((offset, file)) = locate(save, name) else {
            continue;
        };
        let bytes = &mut save[offset..offset + file.length()];
        if let Some(data) = canonical_data(bytes) {
            bytes[..FILE_SIZE].copy_from_slice(&data);
            for chunk in bytes[FILE_SIZE..].chunks_mut(DATA_SIZE) {
                chunk.copy_from_slice(DECODED);
            }
        }
    }
}

fn encode(save: &mut [u8]) {
    for (name, _) in FILES {
        let Some((offset, file)) = locate(save, name) else {
            continue;
        };
        let bytes = &mut save[offset..offset + file.length()];
        if !is_decoded(bytes) {
            continue;
        }
        let data = bytes[..FILE_SIZE].to_vec();
        for (block, data) in bytes
            .chunks_exact_mut(BLOCK_SIZE)
            .zip(data.chunks_exact(DATA_SIZE))
        {
            block.copy_from_slice(&encode_block(data.try_into().expect("block data")));
        }
    }
}

fn file_offset(save: &[u8], name: &[u8; 11]) -> Option<usize> {
    let (offset, file) = locate(save, name)?;
    is_decoded(&save[offset..offset + file.length()]).then_some(offset)
}

const fn slot_start(slot: usize) -> usize {
    SLOTS_START + slot * FILE_SIZE
}

fn slot_id(slot: usize) -> String {
    format!("slot_{}", slot + 1)
}

fn slot_group(slot: usize) -> layout::Group {
    let name = FILES[slot].0;
    layout::Group {
        id: slot_id(slot),
        logical_offset: slot_start(slot),
        logical_length: FILE_SIZE,
        copies: layout::Copies::Located(layout::Locator::new(move |save| file_offset(save, name))),
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn is_used(bytes: &[u8], slot: usize) -> bool {
    (1..=4).contains(&bytes[slot_start(slot) + BOOK])
}

// An unused record starts with 0x00 or 0xFF.
fn has_character(bytes: &[u8], slot: usize, record: usize) -> bool {
    is_used(bytes, slot) && !matches!(bytes[slot_start(slot) + record], 0 | 0xff)
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let record = index * RECORD_SIZE;
    let base = slot_start(slot) + record;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        FieldDefinition::new(
            format!("slot_{}.character_{:02}.{id}", slot + 1, index + 1),
            format!("{} character {} {label}", FILES[slot].1, index + 1),
            base + offset,
            storage,
        )
        .behavior(field::FieldBehavior {
            group: Some(slot_id(slot)),
            present_when: Some(rules::Condition::new(move |bytes| {
                Ok(has_character(bytes, slot, record))
            })),
            ..Default::default()
        })
    };
    let number = |id: &str, label: &str, offset: usize, min: i64, max: i64| {
        field(id, label, offset, Storage::U8).min(min).max(max)
    };
    let health = |id: &str, label: &str, offset: usize, min: i64| {
        field(id, label, offset, Storage::U16Be)
            .min(min)
            .max(POINTS_MAXIMUM)
    };
    let mut name = name_text(
        field("name", "name", 0, Storage::Ascii),
        NAME_LENGTH,
        NAME_LENGTH,
        NAME_CODEC,
    );
    name.behavior.editable_when = Some(rules::Condition::new(|_| Ok(false)));
    let mut level = number("level", "level", LEVEL, 0, 99);
    level.behavior.editable_when = Some(rules::Condition::new(|_| Ok(false)));
    let mut fields = vec![
        name,
        level,
        number(
            "experience",
            "experience",
            EXPERIENCE,
            0,
            EXPERIENCE_MAXIMUM,
        ),
        health("current_health", "current HP", HEALTH, 0),
        health("max_health", "maximum HP", MAX_HEALTH, 1),
        number("current_magic", "current MP", MAGIC, 0, POINTS_MAXIMUM),
        number("max_magic", "maximum MP", MAX_MAGIC, 0, POINTS_MAXIMUM),
    ];
    fields.extend(
        STATS
            .iter()
            .map(|&(id, label, offset, min, max)| number(id, label, offset, min, max)),
    );
    fields
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let gold = FieldDefinition::new(
        format!("slot_{}.party.gold", slot + 1),
        format!("{} gold", FILES[slot].1),
        slot_start(slot) + GOLD,
        Storage::U32Be,
    )
    .min(0)
    .max(GOLD_MAXIMUM)
    .behavior(field::FieldBehavior {
        group: Some(slot_id(slot)),
        present_when: Some(rules::Condition::new(move |bytes| Ok(is_used(bytes, slot)))),
        ..Default::default()
    });
    std::iter::once(gold)
        .chain((0..RECORDS).flat_map(|index| character_fields(slot, index)))
        .collect()
}

// Moves the value with equipment by the same amount as its base. The game recomputes it later.
fn equipped_store(base: usize, maximum: i64) -> rules::Store {
    byte_store_from_original(base + 1, None, move |original, bytes| {
        let change = i64::from(bytes[base]) - i64::from(original[base]);
        let equipped = i64::from(bytes[base + 1]);
        Ok(if change == 0 {
            equipped
        } else {
            (equipped + change).clamp(0, maximum)
        })
    })
}

fn character_stores(base: usize) -> impl Iterator<Item = rules::Store> {
    let points = [
        (HEALTH, MAX_HEALTH, Storage::U16Be),
        (MAGIC, MAX_MAGIC, Storage::U8),
    ]
    .map(|(current, maximum, storage)| {
        within_maximum(
            scalar(base + current, storage),
            scalar(base + maximum, storage),
            "shining_force_cd_current_above_maximum",
            "current HP or MP cannot be more than its maximum",
        )
    });
    points.into_iter().chain(
        STATS
            .iter()
            .map(move |&(_, _, offset, _, maximum)| equipped_store(base + offset, maximum)),
    )
}

fn definition(size: usize) -> GameDefinition {
    let check = rules::Check::new(
        "shining_force_cd_file",
        "no intact Shining Force CD save file is in this backup RAM",
        |bytes| (0..FILES.len()).any(|slot| is_used(bytes, slot)),
    );
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.codec = Some(runtime::ByteCodec {
        region: 0..size,
        decode,
        encode,
    });
    runtime.logical_size = Some(slot_start(FILES.len()));
    runtime.layout = Some(layout::Layout {
        groups: (0..FILES.len()).map(slot_group).collect(),
    });
    runtime.after_edit = (0..FILES.len())
        .flat_map(|slot| {
            (0..RECORDS)
                .flat_map(move |index| character_stores(slot_start(slot) + index * RECORD_SIZE))
        })
        .collect();
    let id = match size {
        INTERNAL_SIZE => "shining-force-cd",
        SEGA_CD_JOINED_SIZE => "shining-force-cd-cartridge",
        _ => "shining-force-cd-512k",
    };
    GameDefinition {
        description: "Edits gold and each character's experience, HP, MP, and base stats in Shining Force CD backup RAM, and encodes each edited save file again. Names, level, class, items, spells, and story progress are not edited. Requires a game-made save.".into(),
        runtime,
        ..GameDefinition::new(id.into(), "Shining Force CD".into(), "sega-cd".into(), size)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let codec = {
        let mut codec = ascii_name_codec(
            NAME_SET,
            usize::from(NAME_LENGTH),
            0,
            true,
            "character name",
        );
        codec.decode_invalid = text::DecodeInvalid::Replacement {
            character: char::REPLACEMENT_CHARACTER,
        };
        codec
    };
    build_shared_fields(
        [INTERNAL_SIZE, SEGA_CD_JOINED_SIZE, CARTRIDGE_SIZE]
            .into_iter()
            .map(definition)
            .collect(),
        BTreeMap::from([(NAME_CODEC.to_string(), codec)]),
        false,
        &|_| (0..FILES.len()).flat_map(slot_fields).collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const INTERNAL: usize = 0;
    const JOINED: usize = 1;

    // Worked out with a separate encoder, not with `encode_block`.
    #[rustfmt::skip]
    const ENCODED_BLOCK: [u8; 64] = [
        0x6c, 0x2b, 0x21, 0x06, 0x09, 0x03, 0xf0, 0x59, 0x1e, 0x4b, 0x41, 0xac, 0x30, 0x8d, 0x96,
        0x00, 0x47, 0xd1, 0xe7, 0x55, 0x5f, 0x1b, 0x36, 0xaa, 0x71, 0x5c, 0x87, 0xfc, 0x87, 0xa0,
        0xd8, 0x53, 0x9a, 0xe8, 0x2b, 0xa5, 0xb1, 0x2d, 0x7b, 0xfa, 0xc5, 0x72, 0xcc, 0x4e, 0xdb,
        0xa6, 0x35, 0x77, 0xeb, 0xaa, 0x42, 0xfa, 0x8b, 0x24, 0x28, 0x82, 0xc0, 0x0a, 0x3f, 0xeb,
        0x7e, 0x77, 0x2b, 0x7d,
    ];

    fn data() -> Vec<u8> {
        let mut data = vec![0; FILE_SIZE];
        data[0..4].copy_from_slice(b"NICK");
        data[0x0b] = 18;
        data[0x0c..0x12].copy_from_slice(&[0, 65, 0, 59, 28, 27]);
        data[0x12..0x1a].copy_from_slice(&[57, 90, 56, 56, 29, 34, 6, 6]);
        // Equipment takes movement past its cap of 10, which only a base edit may change.
        data[0x19] = 12;
        data[0x30] = 40;
        data[0xb60..0xb64].copy_from_slice(&500u32.to_be_bytes());
        data[0xbc9] = 1;
        data[0x500] = 0x5a;
        // In an internal volume, this byte sits where a raw save has slot 1's book.
        data[0xb49] = 1;
        data
    }

    fn encoded(data: &[u8]) -> Vec<u8> {
        data.chunks_exact(32)
            .flat_map(|chunk| encode_block(chunk.try_into().unwrap()))
            .collect()
    }

    // A volume whose directory lists `files` in order, each at its own start block.
    fn volume(size: usize, files: &[(&[u8; 11], u16)]) -> Vec<u8> {
        let mut bytes = vec![0; size];
        let footer = size - 64;
        bytes[footer + 0x18..footer + 0x1a].copy_from_slice(&(files.len() as u16).to_be_bytes());
        bytes[footer + 0x20..footer + 0x2b].copy_from_slice(b"SEGA_CD_ROM");
        // The directory grows down from the footer, two entries to a block.
        for (pair, entries) in files.chunks(2).enumerate() {
            let mut block_data = [0; 32];
            for (half, &(name, start)) in entries.iter().enumerate() {
                let mut entry = name.to_vec();
                entry.push(0xff);
                entry.extend(start.to_be_bytes());
                entry.extend(99u16.to_be_bytes());
                block_data[16 - 16 * half..32 - 16 * half].copy_from_slice(&entry);
                let file = 64 * usize::from(start);
                bytes[file..file + 99 * 64].copy_from_slice(&encoded(&data()));
            }
            let at = footer - 64 * (pair + 1);
            bytes[at..at + 64].copy_from_slice(&encode_block(&block_data));
        }
        bytes
    }

    fn internal() -> Vec<u8> {
        volume(8192, &[(b"SFCD_DAT_00", 2)])
    }

    fn run(index: usize, file: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, index, &test_input(file), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn file_data(save: &[u8], start: usize) -> Vec<u8> {
        save[start..start + 99 * 64]
            .chunks_exact(64)
            .flat_map(|block| {
                let data = decode_block(block).unwrap();
                assert_eq!(encode_block(&data), block);
                data
            })
            .collect()
    }

    #[test]
    fn encodes_a_block_as_the_game_does() {
        let data = std::array::from_fn(|index| (index * 7 + 1) as u8);
        assert_eq!(encode_block(&data), ENCODED_BLOCK);
        assert_eq!(decode_block(&ENCODED_BLOCK), Some(data));
    }

    #[test]
    fn writes_each_field_at_its_offset_within_its_limits() {
        // Field, offset in the decoded file, width, minimum, maximum.
        let table = [
            ("party.gold", 0xb60, 4, 0, 999_999),
            ("character_01.experience", 0x30, 1, 0, 99),
            ("character_01.current_health", 0x0e, 2, 0, 65),
            ("character_01.max_health", 0x0c, 2, 59, 200),
            ("character_01.current_magic", 0x11, 1, 0, 28),
            ("character_01.max_magic", 0x10, 1, 27, 200),
            ("character_01.attack", 0x12, 1, 0, 200),
            ("character_01.defense", 0x14, 1, 0, 200),
            ("character_01.agility", 0x16, 1, 0, 100),
            ("character_01.movement", 0x18, 1, 1, 10),
        ];
        let file = internal();
        for (name, offset, width, minimum, maximum) in table {
            let id = format!("slot_5.{name}");
            for value in [minimum, maximum] {
                let output = run(INTERNAL, &file, &[(&id, number(value))]).unwrap();
                assert_eq!(
                    file_data(&output, 128)[offset..offset + width],
                    value.to_be_bytes()[4 - width..],
                    "{id}"
                );
                assert_eq!(output[..128], file[..128]);
                assert_eq!(output[128 + 99 * 64..], file[128 + 99 * 64..]);
            }
        }
        for (name, value, code) in [
            ("party.gold", 1_000_000, "save_value_range"),
            ("character_01.movement", 0, "save_value_range"),
            ("character_01.agility", 101, "save_value_range"),
            (
                "character_01.current_health",
                66,
                "shining_force_cd_current_above_maximum",
            ),
        ] {
            let id = format!("slot_5.{name}");
            let result = run(INTERNAL, &file, &[(&id, number(value))]);
            assert_eq!(test_error_code(result), code, "{id}");
        }
    }

    #[test]
    fn moves_the_equipped_value_with_its_base_and_keeps_unedited_bytes() {
        let file = internal();
        let edit = [("slot_5.character_01.attack", number(60))];
        let output = run(INTERNAL, &file, &edit).unwrap();
        let mut expected = data();
        expected[0x12..0x14].copy_from_slice(&[60, 93]);
        assert_eq!(file_data(&output, 128), expected);

        let values = test_values(schemas, INTERNAL, &file);
        assert_eq!(
            values["slot_5.character_01.name"],
            SaveValue::Text("NICK".into())
        );
        assert!(!values.contains_key("slot_5.character_02.experience"));
        assert!(!values.keys().any(|id| id.starts_with("slot_1.")));
        let edits: Vec<_> = values
            .iter()
            .filter(|(id, _)| !id.ends_with(".name") && !id.ends_with(".level"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_current_values_keep_bytes(
            |file, edits| run(INTERNAL, file, edits),
            &file,
            &edits,
            ("slot_5.party.gold", number(7)),
        );
    }

    #[test]
    fn edits_cartridge_files_beside_a_damaged_one() {
        let mut file = volume(8192, &[]);
        let mut cartridge = volume(65536, &[(b"SFCD_DAT_01", 1), (b"SFCD_DAT_02", 100)]);
        cartridge[64 + 3] ^= 0x10;
        file.extend(cartridge);
        let edit = [("slot_2.party.gold", number(9))];
        let output = run(JOINED, &file, &edit).unwrap();
        let start = 8192 + 100 * 64;
        assert_eq!(file_data(&output, start)[0xb60..0xb64], 9u32.to_be_bytes());
        assert_eq!(output[..start], file[..start]);
        assert_eq!(output[start + 99 * 64..], file[start + 99 * 64..]);
        let damaged = run(JOINED, &file, &[("slot_1.party.gold", number(9))]);
        assert_eq!(test_error_code(damaged), "save_field_unknown");
    }

    // Writes `data` as the file that starts at `block` of the volume at `volume_start`.
    fn put(save: &mut [u8], volume_start: usize, block: usize, data: &[u8]) {
        let at = volume_start + 64 * block;
        save[at..at + 99 * 64].copy_from_slice(&encoded(data));
    }

    #[test]
    fn shows_no_slot_for_a_missing_file_inside_another_file() {
        let mut file = volume(8192, &[]);
        file.extend(volume(65536, &[(b"SFCD_DAT_01", 100)]));
        // In a raw save, the internal save's book is at byte 0x449 of this file.
        let mut inside = data();
        inside[0x449] = 1;
        put(&mut file, 8192, 100, &inside);
        let values = test_values(schemas, JOINED, &file);
        assert!(values.contains_key("slot_1.party.gold"));
        assert!(values.keys().all(|id| id.starts_with("slot_1.")));
        let missing = run(JOINED, &file, &[("slot_5.party.gold", number(9))]);
        assert_eq!(test_error_code(missing), "save_field_unknown");
    }

    #[test]
    fn refuses_a_volume_whose_only_file_is_unused() {
        let mut unused = data();
        unused[0xbc9] = 0;
        let mut file = internal();
        put(&mut file, 0, 2, &unused);
        let result = run(INTERNAL, &file, &[]);
        assert_eq!(test_error_code(result), "shining_force_cd_file");
    }

    #[test]
    fn refuses_blank_foreign_and_damaged_volumes() {
        let mut damaged = internal();
        damaged[128] ^= 0x10;
        for refused in [
            volume(8192, &[]),
            volume(8192, &[(b"SONICCD____", 2)]),
            damaged,
            vec![0; 8192],
            vec![0xff; 8192],
            vec![0xa5; 8192],
        ] {
            let edit = [("slot_5.party.gold", number(9))];
            assert!(run(INTERNAL, &refused, &edit).is_err());
        }
    }
}
