//! The Nintendo 64 Zelda games as GameCube discs save them: one `.gci` around the N64 save image.
//!
//! The wrapper follows [Game Tools Collection](https://github.com/RyudoSynbios/game-tools-collection/blob/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/utils/common/gamecube/zelda.ts).
//! After the directory entry and three header blocks, each block is a big-endian checksum, then
//! 0x1ffc bytes of the image. The record layouts are those of the Nintendo 64 modules.
//! The name table and the `ZELDAX` name of the second image come from real `.gci` files.

use super::gamecube_card::{BLOCK_SIZE, HEADER_SIZE, PLATFORM, directory_entry_fits, file_size};
use super::{zelda_majoras_mask, zelda_ocarina_of_time, *};
use tracing::{debug, trace};

const DATA_START: usize = HEADER_SIZE + 3 * BLOCK_SIZE;
const PAYLOAD_SIZE: usize = BLOCK_SIZE - 4;
// One NUL-terminated name per image, in the order of the images.
const NAME_TABLE: usize = 0x30f0;
const NAME_STRIDE: usize = 0x21;
const SRAM_BLOCKS: usize = 6;
const FLASH_BLOCKS: usize = 18;
const MASTER_QUEST_NAME: &[u8] = b"ZELDAX\0";

/// What identifies one N64 image inside a `.gci`.
struct Card {
    /// Accepted game and maker codes.
    codes: &'static [&'static [u8; 6]],
    file_name: &'static [u8],
    /// The NUL-terminated name of the image in the name table.
    image_name: &'static [u8],
    image_blocks: usize,
    blocks: usize,
}

const MASTER_QUEST_DISC: &[&[u8; 6]] = &[b"D43E01", b"D43J01", b"D43P01", b"D43U01", b"D43W01"];
const COLLECTORS_EDITION: &[&[u8; 6]] = &[b"PZLE01", b"PZLJ01", b"PZLP01"];

const DISC_ORIGINAL: Card = Card {
    codes: MASTER_QUEST_DISC,
    file_name: b"ZELDA\0",
    image_name: b"ZELDA\0",
    image_blocks: SRAM_BLOCKS,
    blocks: 15,
};
const DISC_MASTER_QUEST: Card = Card {
    image_name: MASTER_QUEST_NAME,
    ..DISC_ORIGINAL
};
const COLLECTORS_OCARINA: Card = Card {
    codes: COLLECTORS_EDITION,
    file_name: b"ZELDA1\0",
    image_name: b"ZELDA\0",
    image_blocks: SRAM_BLOCKS,
    blocks: 9,
};
const COLLECTORS_MAJORA: Card = Card {
    codes: COLLECTORS_EDITION,
    file_name: b"ZELDA2\0",
    image_name: b"ZELDA3\0",
    image_blocks: FLASH_BLOCKS,
    blocks: 21,
};

fn image_index(bytes: &[u8], name: &[u8], images: usize) -> Option<usize> {
    (0..images).find(|index| {
        bytes
            .get(NAME_TABLE + index * NAME_STRIDE..)
            .is_some_and(|entry| entry.starts_with(name))
    })
}

fn block_sum(payload: &[u8]) -> u32 {
    let sum = payload.chunks_exact(4).fold(0u32, |sum, word| {
        sum.wrapping_add(u32::from_be_bytes([word[0], word[1], word[2], word[3]]))
    });
    sum.max(1)
}

fn data_blocks(bytes: &[u8]) -> Option<usize> {
    let data = bytes.len().checked_sub(DATA_START)?;
    (data % BLOCK_SIZE == 0).then_some(data / BLOCK_SIZE)
}

/// Where the wanted image starts among the data blocks, in bytes.
fn image_shift(bytes: &[u8], name: &[u8]) -> usize {
    let images = data_blocks(bytes).unwrap_or(0) / SRAM_BLOCKS;
    image_index(bytes, name, images).unwrap_or(0) * SRAM_BLOCKS * BLOCK_SIZE
}

/// Moves the wanted image's blocks first and joins their payloads into one N64 image.
/// Each block's stored word goes to the end, XORed with its payload's sum, so zero means valid.
fn unwrap_blocks(bytes: &mut [u8], name: &[u8]) {
    let Some(count) = data_blocks(bytes) else {
        return;
    };
    let shift = image_shift(bytes, name);
    let data = &mut bytes[DATA_START..];
    data.rotate_left(shift);
    let wrapped = data.to_vec();
    let (payloads, words) = data.split_at_mut(count * PAYLOAD_SIZE);
    for (index, block) in wrapped.chunks_exact(BLOCK_SIZE).enumerate() {
        let (stored, payload) = block.split_at(4);
        payloads[index * PAYLOAD_SIZE..][..PAYLOAD_SIZE].copy_from_slice(payload);
        let stored = u32::from_be_bytes([stored[0], stored[1], stored[2], stored[3]]);
        words[index * 4..][..4].copy_from_slice(&(stored ^ block_sum(payload)).to_be_bytes());
    }
}

/// The inverse of [`unwrap_blocks`]: an edited block that was valid gets its new checksum.
fn wrap_blocks(bytes: &mut [u8], name: &[u8]) {
    let Some(count) = data_blocks(bytes) else {
        return;
    };
    // The name table is before the data, so it reads the same as when unwrapping.
    let shift = image_shift(bytes, name);
    let data = &mut bytes[DATA_START..];
    let unwrapped = data.to_vec();
    let (payloads, words) = unwrapped.split_at(count * PAYLOAD_SIZE);
    for (index, block) in data.chunks_exact_mut(BLOCK_SIZE).enumerate() {
        let payload = &payloads[index * PAYLOAD_SIZE..][..PAYLOAD_SIZE];
        let word = &words[index * 4..][..4];
        let stored = u32::from_be_bytes([word[0], word[1], word[2], word[3]]) ^ block_sum(payload);
        block[..4].copy_from_slice(&stored.to_be_bytes());
        block[4..].copy_from_slice(payload);
    }
    data.rotate_right(shift);
}

impl Card {
    /// Whether unwrapped `bytes` hold this image with every one of its blocks valid.
    /// A block that was never written has a zero payload and a zero stored word.
    fn matches(&self, bytes: &[u8]) -> bool {
        let Some(count) = data_blocks(bytes) else {
            return false;
        };
        let directory = bytes.len() == file_size(self.blocks)
            && self.codes.iter().any(|code| bytes.starts_with(*code))
            && bytes[8..].starts_with(self.file_name)
            && directory_entry_fits(bytes, self.blocks);
        if !directory || image_index(bytes, self.image_name, count / self.image_blocks).is_none() {
            return false;
        }
        (0..self.image_blocks).all(|index| {
            let word = &bytes[DATA_START + count * PAYLOAD_SIZE + index * 4..][..4];
            let payload = &bytes[DATA_START + index * PAYLOAD_SIZE..][..PAYLOAD_SIZE];
            let difference = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
            let valid =
                difference == 0 || (difference == 1 && payload.iter().all(|&byte| byte == 0));
            if !valid {
                trace!(index, "GameCube Zelda block checksum mismatch");
            }
            valid
        })
    }
}

/// One in-game file of one image.
struct File {
    card: &'static Card,
    id: &'static str,
    title: &'static str,
    description: &'static str,
    slot: usize,
}

fn definition(
    file: &File,
    fields: Vec<FieldDefinition>,
    mut runtime: runtime::Runtime,
) -> GameDefinition {
    let card = file.card;
    let master_quest = card.image_name == MASTER_QUEST_NAME;
    runtime.codec = Some(runtime::ByteCodec {
        region: 0..file_size(card.blocks),
        decode: if master_quest {
            |bytes| unwrap_blocks(bytes, MASTER_QUEST_NAME)
        } else {
            |bytes| unwrap_blocks(bytes, b"ZELDA\0")
        },
        encode: if master_quest {
            |bytes| wrap_blocks(bytes, MASTER_QUEST_NAME)
        } else {
            |bytes| wrap_blocks(bytes, b"ZELDA\0")
        },
    });
    for group in runtime
        .layout
        .iter_mut()
        .flat_map(|layout| &mut layout.groups)
    {
        if let layout::Copies::Fixed { candidates } = &mut group.copies {
            for candidate in candidates {
                candidate
                    .predicates
                    .push(rules::Condition::new(move |bytes| Ok(card.matches(bytes))));
            }
        }
    }
    runtime.verifies_checksums = true;
    runtime.recognition = Some(runtime::Recognition {
        checks: Vec::new(),
        reasons: vec![
            SaveRecognitionReason::SignatureValid,
            SaveRecognitionReason::ChecksumValid,
        ],
        confidence: SaveRecognitionConfidence::High,
        incomplete_confidence: None,
        selected_reason: true,
        empty_top_level_reasons: false,
    });
    let number = file.slot + 1;
    GameDefinition {
        fields,
        description: file.description.into(),
        runtime,
        ..GameDefinition::new(
            format!("{}-file-{number}", file.id),
            format!("{} (GameCube, File {number})", file.title),
            PLATFORM.into(),
            file_size(card.blocks),
        )
        .file_of(file.title, number)
    }
}

fn ocarina(card: &'static Card, id: &'static str, title: &'static str) -> Vec<GameDefinition> {
    (0..3)
        .map(|slot| {
            let file = File {
                card,
                id,
                title,
                description: "Edits death count and 0–99 rupees in one occupied file of a GameCube .gci. Uses the primary save or valid backup, repairs both copies and the card file's block checksums. Refuses a file with a damaged block. Requires a game-made template.",
                slot,
            };
            definition(
                &file,
                zelda_ocarina_of_time::fields(),
                zelda_ocarina_of_time::file_runtime(DATA_START, slot),
            )
        })
        .collect()
}

fn majora() -> impl Iterator<Item = GameDefinition> {
    (0..2).map(|slot| {
        let file = File {
            card: &COLLECTORS_MAJORA,
            id: "zelda-majoras-mask-collectors-edition-gamecube",
            title: "The Legend of Zelda: Majora's Mask",
            description: "Edits core progress, equipment, quantities, items, masks, bottles, songs and owl statues in one file of a Collector's Edition .gci. Prefers the owl save when it holds a valid file, otherwise the main save, and repairs that copy's checksum and the card file's block checksums. Refuses a file with a damaged block. Requires a game-made template.",
            slot,
        };
        definition(
            &file,
            zelda_majoras_mask::file_fields(),
            zelda_majoras_mask::file_runtime(DATA_START, slot, &[false]),
        )
    })
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut games = ocarina(
        &DISC_ORIGINAL,
        "zelda-ocarina-of-time-gamecube",
        "The Legend of Zelda: Ocarina of Time",
    );
    games.extend(ocarina(
        &DISC_MASTER_QUEST,
        "zelda-ocarina-of-time-master-quest-gamecube",
        "The Legend of Zelda: Ocarina of Time Master Quest",
    ));
    games.extend(ocarina(
        &COLLECTORS_OCARINA,
        "zelda-ocarina-of-time-collectors-edition-gamecube",
        "The Legend of Zelda: Ocarina of Time (Collector's Edition)",
    ));
    games.extend(majora());
    debug!(games = games.len(), "built GameCube Zelda save schemas");
    build(games, BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DISC: usize = 122_944;
    const COLLECTORS_SIZE: usize = 73_792;
    const MAJORA_SIZE: usize = 172_096;

    /// An N64 image with three used files, each with its backup.
    fn sram() -> Vec<u8> {
        let mut image = vec![0u8; 0x8000];
        for record in 0..6 {
            let data = &mut image[0x20 + record * 0x1450..][..0x1354];
            data[0x1c..0x22].copy_from_slice(b"ZELDAZ");
            data[0x100] = record as u8 % 3 + 1;
            seal_ocarina(data);
        }
        image
    }

    fn seal_ocarina(record: &mut [u8]) {
        let sum = record[..0x1352].chunks(2).fold(0u16, |sum, word| {
            sum.wrapping_add(u16::from_be_bytes([word[0], word[1]]))
        });
        record[0x1352..0x1354].copy_from_slice(&sum.to_be_bytes());
    }

    /// Both main saves and both owl saves of a FlashRAM image.
    fn flash() -> Vec<u8> {
        let mut image = vec![0u8; 0x20000];
        for (base, owl) in [(0, false), (0x4000, false), (0x8000, true), (0x10000, true)] {
            let data = &mut image[base..][..if owl { 0x4000 } else { 0x2000 }];
            data[0x23] = u8::from(owl);
            data[0x24..0x2a].copy_from_slice(b"ZELDA3");
            data[0x35] = 0x30;
            data[0x37] = 0x30;
            seal_majora(data);
        }
        image
    }

    fn seal_majora(save: &mut [u8]) {
        save[0x100a..0x100c].fill(0);
        let sum = save
            .iter()
            .fold(0u16, |sum, &byte| sum.wrapping_add(byte.into()));
        save[0x100a..0x100c].copy_from_slice(&sum.to_be_bytes());
    }

    fn wrap_image(gci: &mut [u8], first_block: usize, blocks: usize, image: &[u8]) {
        let mut chunks = image.chunks(0x1ffc);
        for index in first_block..first_block + blocks {
            let block = &mut gci[0x40 + index * 0x2000..][..0x2000];
            block.fill(0);
            if let Some(chunk) = chunks.next() {
                block[4..4 + chunk.len()].copy_from_slice(chunk);
            }
            let sum = block[4..].chunks(4).fold(0u32, |sum, word| {
                sum.wrapping_add(u32::from_be_bytes(word.try_into().unwrap()))
            });
            block[..4].copy_from_slice(&sum.max(1).to_be_bytes());
        }
    }

    /// A `.gci` of `size` bytes whose images are named in table order.
    fn gci(code: &[u8], file_name: &[u8], size: usize, images: &[(&[u8], &[u8])]) -> Vec<u8> {
        let mut bytes = vec![0u8; size];
        bytes[..6].copy_from_slice(code);
        bytes[6] = 0xff;
        bytes[8..8 + file_name.len()].copy_from_slice(file_name);
        let blocks = (size - 0x40) / 0x2000;
        bytes[0x38..0x3a].copy_from_slice(&(blocks as u16).to_be_bytes());
        bytes[0x3a..0x3c].fill(0xff);
        let image_blocks = if size == MAJORA_SIZE { 18 } else { 6 };
        for (index, (name, image)) in images.iter().enumerate() {
            bytes[0x30f0 + index * 0x21..][..name.len()].copy_from_slice(name);
            wrap_image(&mut bytes, 3 + index * image_blocks, image_blocks, image);
        }
        bytes
    }

    fn disc(names: [&[u8]; 2]) -> Vec<u8> {
        let image = sram();
        gci(
            b"D43E01",
            b"ZELDA",
            DISC,
            &[(names[0], &image), (names[1], &image)],
        )
    }

    fn collectors() -> Vec<u8> {
        gci(
            b"PZLP01",
            b"ZELDA1",
            COLLECTORS_SIZE,
            &[(b"ZELDA", &sram())],
        )
    }

    fn majora_gci(image: &[u8]) -> Vec<u8> {
        gci(b"PZLJ01", b"ZELDA2", MAJORA_SIZE, &[(b"ZELDA3", image)])
    }

    fn fixture_for(id: &str) -> Vec<u8> {
        if id.starts_with("zelda-majoras") {
            majora_gci(&flash())
        } else if id.contains("collectors") {
            collectors()
        } else {
            disc([b"ZELDA", b"ZELDAX"])
        }
    }

    fn handler(id: &str) -> SchemaSaveHandler {
        schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == id)
            .unwrap_or_else(|| panic!("missing profile {id}"))
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn apply(id: &str, bytes: &[u8], field: &str, value: u32) -> Result<Vec<u8>> {
        let handler = handler(id);
        let identity = handler.definitions()[0].identity.clone();
        let edit = SaveEdit {
            field: field.into(),
            value: SaveValue::U32(value),
        };
        handler
            .apply(&input(bytes), &identity, &[edit], false)
            .map(|result| result.bytes.unwrap_or_else(|| bytes.to_vec()))
    }

    fn recognized(id: &str, bytes: &[u8]) -> bool {
        matches!(
            handler(id).recognize(&input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    fn recognized_profiles(bytes: &[u8]) -> Vec<String> {
        schemas()
            .iter()
            .map(|handler| handler.definitions()[0].identity.id.clone())
            .filter(|id| recognized(id, bytes))
            .collect()
    }

    /// Where each file's rupees sit in the `.gci`: the copies one edit writes, with their width of 2.
    const OCARINA_RUPEES: [(&str, [usize; 2]); 9] = [
        ("zelda-ocarina-of-time-gamecube-file-1", [0x6098, 0x9d8c]),
        ("zelda-ocarina-of-time-gamecube-file-2", [0x74e8, 0xb1e0]),
        ("zelda-ocarina-of-time-gamecube-file-3", [0x893c, 0xc634]),
        (
            "zelda-ocarina-of-time-master-quest-gamecube-file-1",
            [0x12098, 0x15d8c],
        ),
        (
            "zelda-ocarina-of-time-master-quest-gamecube-file-2",
            [0x134e8, 0x171e0],
        ),
        (
            "zelda-ocarina-of-time-master-quest-gamecube-file-3",
            [0x1493c, 0x18634],
        ),
        (
            "zelda-ocarina-of-time-collectors-edition-gamecube-file-1",
            [0x6098, 0x9d8c],
        ),
        (
            "zelda-ocarina-of-time-collectors-edition-gamecube-file-2",
            [0x74e8, 0xb1e0],
        ),
        (
            "zelda-ocarina-of-time-collectors-edition-gamecube-file-3",
            [0x893c, 0xc634],
        ),
    ];

    #[test]
    fn ocarina_edits_write_both_copies_and_the_block_checksums() {
        for (id, copies) in OCARINA_RUPEES {
            let original = fixture_for(id);
            assert!(recognized(id, &original), "{id}");
            // Deaths sit 0x12 bytes before rupees in a record.
            for (field, back, max) in [("rupees", 0, 99u16), ("deaths", 0x12, 999)] {
                for value in [0, max] {
                    let output = apply(id, &original, field, value.into()).unwrap();
                    for offset in copies {
                        assert_eq!(
                            output[offset - back..][..2],
                            value.to_be_bytes(),
                            "{id} {field}"
                        );
                    }
                    assert_eq!(apply(id, &output, field, value.into()).unwrap(), output);
                    assert!(recognized(id, &output), "{id} {field}");
                    // Only the two records, their checksums, and their blocks' words change.
                    let changed: Vec<usize> = (0..output.len())
                        .filter(|&at| output[at] != original[at])
                        .collect();
                    assert!(
                        changed.iter().all(|&at| {
                            copies
                                .iter()
                                .any(|&copy| (copy - back..copy - back + 2).contains(&at))
                                || (at - 0x40) % 0x2000 < 4
                                || is_record_checksum(&output, at)
                        }),
                        "{id} {field}: {changed:x?}"
                    );
                }
                assert!(
                    apply(id, &original, field, u32::from(max) + 1).is_err(),
                    "{id}"
                );
            }
        }
    }

    // The record checksum is 0x131e bytes after rupees, four more when a block word lies between.
    fn is_record_checksum(output: &[u8], at: usize) -> bool {
        OCARINA_RUPEES
            .iter()
            .flat_map(|(_, copies)| copies)
            .any(|&copy| {
                let end = copy + 0x131e;
                let crosses = (copy - 0x40) / 0x2000 != (end + 4 - 0x40) / 0x2000;
                let offset = if crosses { end + 4 } else { end };
                offset < output.len() && (offset..offset + 2).contains(&at)
            })
    }

    #[test]
    fn edits_match_an_independently_wrapped_image() {
        let mut image = sram();
        for record in [1, 4] {
            let data = &mut image[0x20 + record * 0x1450..][..0x1354];
            data[0x34..0x36].copy_from_slice(&77u16.to_be_bytes());
            seal_ocarina(data);
        }
        let expected = gci(
            b"D43E01",
            b"ZELDA",
            DISC,
            &[(b"ZELDA", &sram()), (b"ZELDAX", &image)],
        );
        let id = "zelda-ocarina-of-time-master-quest-gamecube-file-2";
        let original = disc([b"ZELDA", b"ZELDAX"]);
        assert_eq!(apply(id, &original, "rupees", 77).unwrap(), expected);
    }

    #[test]
    fn the_image_name_picks_the_quest_in_either_order() {
        let original = disc([b"ZELDAX", b"ZELDA"]);
        let output = apply(
            "zelda-ocarina-of-time-master-quest-gamecube-file-1",
            &original,
            "rupees",
            42,
        )
        .unwrap();
        assert_eq!(output[0x6098..0x609a], [0, 42]);
        assert_eq!(output[0x12040..], original[0x12040..]);
    }

    #[test]
    fn majora_edits_write_the_copy_the_game_loads() {
        // File 1 and 2, first with owl saves, then with the main saves alone.
        let mut without_owls = flash();
        without_owls[0x8000..].fill(0);
        for (image, offsets) in [
            (flash(), [0xe08e, 0x1609e]),
            (without_owls, [0x607e, 0xa086]),
        ] {
            let original = majora_gci(&image);
            for (slot, offset) in offsets.into_iter().enumerate() {
                let id = format!(
                    "zelda-majoras-mask-collectors-edition-gamecube-file-{}",
                    slot + 1
                );
                let output = apply(&id, &original, "rupees", 99).unwrap();
                assert_eq!(output[offset..offset + 2], [0, 99], "{id}");
                assert_eq!(apply(&id, &output, "rupees", 99).unwrap(), output);
                assert!(recognized(&id, &output));
                assert_eq!(
                    output
                        .iter()
                        .zip(&original)
                        .enumerate()
                        .filter(|(at, (after, before))| after != before && (at - 0x40) % 0x2000 >= 4)
                        .count(),
                    // The rupee byte and the one checksum byte that differs.
                    2,
                    "{id}"
                );
                assert!(apply(&id, &original, "rupees", 100).is_err());
            }
        }
    }

    #[test]
    fn a_damaged_block_refuses_only_its_image() {
        let mut bytes = disc([b"ZELDA", b"ZELDAX"]);
        bytes[0xb000] ^= 1;
        assert_eq!(
            recognized_profiles(&bytes),
            [1, 2, 3]
                .map(|file| format!("zelda-ocarina-of-time-master-quest-gamecube-file-{file}"))
        );
        let id = "zelda-ocarina-of-time-gamecube-file-1";
        assert!(apply(id, &bytes, "rupees", 1).is_err());
        let other = "zelda-ocarina-of-time-master-quest-gamecube-file-1";
        let output = apply(other, &bytes, "rupees", 1).unwrap();
        assert_eq!(output[..0x12040], bytes[..0x12040]);
    }

    #[test]
    fn a_damaged_file_leaves_the_others_editable_and_unchanged() {
        let mut image = sram();
        // Both copies of file 2.
        image[0x1470 + 0x200] ^= 1;
        image[0x5160 + 0x200] ^= 1;
        // The primary of file 1, so its backup is used.
        image[0x20 + 0x200] ^= 1;
        let original = gci(b"PZLE01", b"ZELDA1", COLLECTORS_SIZE, &[(b"ZELDA", &image)]);
        let id = "zelda-ocarina-of-time-collectors-edition-gamecube-file-1";
        let output = apply(id, &original, "rupees", 9).unwrap();
        assert_eq!(output[0x6098..0x609a], [0, 9]);
        assert_eq!(output[0x74b4..0x8040], original[0x74b4..0x8040]);
        assert!(!recognized(
            "zelda-ocarina-of-time-collectors-edition-gamecube-file-2",
            &output
        ));
    }

    #[test]
    fn a_never_written_block_is_accepted_and_kept() {
        let mut bytes = collectors();
        // The sixth block of the image holds nothing, so its stored word may be zero.
        let last = 0x40 + 8 * 0x2000;
        bytes[last..].fill(0);
        let output = apply(
            "zelda-ocarina-of-time-collectors-edition-gamecube-file-1",
            &bytes,
            "rupees",
            5,
        )
        .unwrap();
        assert_eq!(output[last..], bytes[last..]);
    }

    #[test]
    fn other_files_are_not_recognized() {
        for size in [DISC, COLLECTORS_SIZE, MAJORA_SIZE] {
            for fill in [0x00, 0xff, 0xa5] {
                assert!(
                    recognized_profiles(&vec![fill; size]).is_empty(),
                    "{size} {fill:#x}"
                );
            }
        }
        // One Ocarina of Time image on the disc: no Master Quest profile.
        let single = gci(b"D43P01", b"ZELDA", DISC, &[(b"ZELDA", &sram())]);
        assert_eq!(recognized_profiles(&single).len(), 3);
        for (offset, byte) in [(0, b'G'), (8, b'Y'), (0x30f0, b'Y'), (0x39, 1)] {
            let mut bytes = collectors();
            bytes[offset] = byte;
            assert!(recognized_profiles(&bytes).is_empty(), "{offset:#x}");
        }
        let mut long = collectors();
        long.push(0);
        assert!(recognized_profiles(&long).is_empty());
    }
}
