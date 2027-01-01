//! A raw GameCube memory card image (`.raw`, `.gcp`): several games' files on one card. A game
//! edits its file as a `.gci`, and the edited bytes go back into the file's own blocks.
//!
//! The layout follows
//! [Dolphin `GCMemcard.h`](https://github.com/dolphin-emu/dolphin/blob/master/Source/Core/Core/HW/GCMemcard/GCMemcard.h):
//! a header block, two copies of the directory, two copies of the block map, then the data blocks.

use std::ops::Range;

use tracing::{debug, trace};

use super::formats::{BLOCK_SIZE, HEADER_SIZE};

const DIRECTORY_COPIES: [usize; 2] = [1, 2];
const MAP_COPIES: [usize; 2] = [3, 4];
const FIRST_DATA_BLOCK: usize = 5;
const DIRECTORY_ENTRIES: usize = 127;
/// The card's size in Mbit, big endian, in the header block.
const SIZE_MBIT_OFFSET: usize = 0x22;
const MBIT: usize = 0x2_0000;
const CARD_SIZES_MBIT: [usize; 6] = [4, 8, 16, 32, 64, 128];

const DIRECTORY_COUNTER: usize = 0x1ffa;
const DIRECTORY_CHECKSUM: usize = 0x1ffc;
const MAP_CHECKSUM: usize = 0;
const MAP_COUNTER: usize = 4;
const MAP_ENTRIES: usize = 0x0a;

const ENTRY_FIRST_BLOCK: usize = 0x36;
const ENTRY_BLOCK_COUNT: usize = 0x38;
const ENTRY_NAME: Range<usize> = 0x08..0x28;
const UNUSED_ENTRY: &[u8] = &[0xff; 4];

/// One file of a card: its directory entry, then each of its data blocks, as ranges of the image.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct GameCubeFile {
    entry: Range<usize>,
    blocks: Vec<Range<usize>>,
}

/// The readable files of a card image in directory order, and how many others have a damaged block
/// chain. `None` when `bytes` is no card, or a damaged one.
pub(super) fn read_files(bytes: &[u8]) -> Option<(Vec<GameCubeFile>, usize)> {
    let is_card_size = CARD_SIZES_MBIT
        .iter()
        .any(|size| size * MBIT == bytes.len());
    if !is_card_size || usize::from(u16_at(bytes, SIZE_MBIT_OFFSET)?) * MBIT != bytes.len() {
        return None;
    }
    let directory = newest_copy(bytes, DIRECTORY_COPIES, DIRECTORY_COUNTER, |copy| {
        checksum_fits(copy, 0..DIRECTORY_CHECKSUM, DIRECTORY_CHECKSUM)
    })?;
    let map = newest_copy(bytes, MAP_COPIES, MAP_COUNTER, |copy| {
        checksum_fits(copy, MAP_COUNTER..BLOCK_SIZE, MAP_CHECKSUM)
    })?;
    let mut files = Vec::new();
    let mut damaged = 0;
    // No two files of a good card share a block, so all of them together fit in the card's size.
    let mut used = vec![false; bytes.len() / BLOCK_SIZE];
    for index in 0..DIRECTORY_ENTRIES {
        let start = directory + index * HEADER_SIZE;
        let entry = start..start + HEADER_SIZE;
        let stored = &bytes[entry.clone()];
        if stored.starts_with(UNUSED_ENTRY) {
            continue;
        }
        let Some(blocks) = file_blocks(bytes, map, stored, &mut used) else {
            debug!(index, "a GameCube card file has a damaged block chain");
            damaged += 1;
            continue;
        };
        files.push(GameCubeFile { entry, blocks });
    }
    trace!(files = files.len(), damaged, "read a GameCube memory card");
    Some((files, damaged))
}

/// The data blocks of one file, which are added to `used`. `None` when its chain is cut short, leaves
/// the card, or reaches a block that is already used.
fn file_blocks(
    bytes: &[u8],
    map: usize,
    entry: &[u8],
    used: &mut Vec<bool>,
) -> Option<Vec<Range<usize>>> {
    let count = usize::from(u16_at(entry, ENTRY_BLOCK_COUNT)?);
    let mut used_with_file = used.clone();
    let mut block = usize::from(u16_at(entry, ENTRY_FIRST_BLOCK)?);
    let mut blocks = Vec::new();
    while blocks.len() < count {
        if block < FIRST_DATA_BLOCK || *used_with_file.get(block)? {
            return None;
        }
        used_with_file[block] = true;
        blocks.push(block * BLOCK_SIZE..(block + 1) * BLOCK_SIZE);
        let next = map + MAP_ENTRIES + (block - FIRST_DATA_BLOCK) * 2;
        block = usize::from(u16_at(bytes, next)?);
    }
    if blocks.is_empty() {
        return None;
    }
    *used = used_with_file;
    Some(blocks)
}

/// The offset of the valid copy with the higher update counter.
fn newest_copy(
    bytes: &[u8],
    copies: [usize; 2],
    counter: usize,
    is_valid: impl Fn(&[u8]) -> bool,
) -> Option<usize> {
    copies
        .into_iter()
        .map(|block| block * BLOCK_SIZE)
        .filter(|start| is_valid(&bytes[*start..start + BLOCK_SIZE]))
        // On a tie the console uses the first copy, and `max_by_key` would take the last.
        .rev()
        .max_by_key(|start| u16_at(bytes, start + counter).map(|value| value as i16))
}

impl GameCubeFile {
    /// The file as a `.gci`.
    pub(super) fn read(&self, card: &[u8]) -> Vec<u8> {
        std::iter::once(&self.entry)
            .chain(&self.blocks)
            .flat_map(|range| card[range.clone()].iter().copied())
            .collect()
    }

    /// The name the game gave the file, for telling one game's files apart.
    pub(super) fn name(&self, card: &[u8]) -> String {
        let name = &card[self.entry.clone()][ENTRY_NAME];
        let end = name
            .iter()
            .position(|byte| *byte == 0)
            .unwrap_or(name.len());
        String::from_utf8_lossy(&name[..end]).into_owned()
    }

    /// A copy of `card` with the file's data replaced by that of `gci`, which MUST have the size
    /// [`Self::read`] returned. The directory entry is kept, because it places the file on the card.
    pub(super) fn write(&self, card: &[u8], gci: &[u8]) -> Vec<u8> {
        let mut out = card.to_vec();
        for (range, data) in self
            .blocks
            .iter()
            .zip(gci[HEADER_SIZE..].chunks_exact(BLOCK_SIZE))
        {
            out[range.clone()].copy_from_slice(data);
        }
        out
    }
}

fn u16_at(bytes: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_be_bytes(
        bytes.get(offset..offset + 2)?.try_into().ok()?,
    ))
}

/// The sum of the big-endian words, then the sum of their complements. 0xffff is stored as 0.
fn checksums(area: &[u8]) -> [u16; 2] {
    let (sum, inverse) = area
        .chunks_exact(2)
        .fold((0u16, 0u16), |(sum, inverse), word| {
            let value = u16::from_be_bytes([word[0], word[1]]);
            (sum.wrapping_add(value), inverse.wrapping_add(!value))
        });
    [sum, inverse].map(|value| if value == 0xffff { 0 } else { value })
}

fn checksum_fits(block: &[u8], area: Range<usize>, stored: usize) -> bool {
    let stored = [u16_at(block, stored), u16_at(block, stored + 2)];
    stored == checksums(&block[area]).map(Some)
}

#[cfg(test)]
pub(super) mod test_support {
    use super::*;

    const LAST_BLOCK: usize = 0xffff;

    /// Writes the checksums of a directory block after a change.
    pub(crate) fn sign_directory(data: &mut [u8]) {
        let [sum, inverse] = checksums(&data[..DIRECTORY_CHECKSUM]);
        data[DIRECTORY_CHECKSUM..][..2].copy_from_slice(&sum.to_be_bytes());
        data[DIRECTORY_CHECKSUM + 2..][..2].copy_from_slice(&inverse.to_be_bytes());
    }

    /// Like [`sign_directory`], for a block map.
    pub(crate) fn sign_map(map: &mut [u8]) {
        let [sum, inverse] = checksums(&map[MAP_COUNTER..]);
        map[..2].copy_from_slice(&sum.to_be_bytes());
        map[2..4].copy_from_slice(&inverse.to_be_bytes());
    }

    /// A 4 Mbit card holding each `.gci`, with every file's blocks in reverse order.
    pub(crate) fn card(files: &[Vec<u8>]) -> Vec<u8> {
        let mut card = vec![0u8; 4 * MBIT];
        card[SIZE_MBIT_OFFSET + 1] = 4;
        let mut directory = vec![0xffu8; BLOCK_SIZE];
        let mut map = vec![0u8; BLOCK_SIZE];
        let mut next = FIRST_DATA_BLOCK;
        for (index, gci) in files.iter().enumerate() {
            let count = (gci.len() - HEADER_SIZE) / BLOCK_SIZE;
            let blocks: Vec<usize> = (next..next + count).rev().collect();
            next += count;
            let entry = &mut directory[index * HEADER_SIZE..][..HEADER_SIZE];
            entry.copy_from_slice(&gci[..HEADER_SIZE]);
            entry[ENTRY_FIRST_BLOCK..][..2].copy_from_slice(&(blocks[0] as u16).to_be_bytes());
            for (position, block) in blocks.iter().enumerate() {
                let following = blocks.get(position + 1).copied().unwrap_or(LAST_BLOCK);
                map[MAP_ENTRIES + (block - FIRST_DATA_BLOCK) * 2..][..2]
                    .copy_from_slice(&(following as u16).to_be_bytes());
                card[block * BLOCK_SIZE..][..BLOCK_SIZE]
                    .copy_from_slice(&gci[HEADER_SIZE + position * BLOCK_SIZE..][..BLOCK_SIZE]);
            }
        }
        // The second copies are newer, and the first directory copy lists no files.
        let mut old = vec![0xffu8; BLOCK_SIZE];
        for (block, counter, data) in [(1usize, 1u16, &mut old), (2, 2, &mut directory)] {
            data[DIRECTORY_COUNTER..][..2].copy_from_slice(&counter.to_be_bytes());
            sign_directory(data);
            card[block * BLOCK_SIZE..][..BLOCK_SIZE].copy_from_slice(data);
        }
        for (block, counter) in [(3usize, 1u16), (4, 2)] {
            map[MAP_COUNTER..][..2].copy_from_slice(&counter.to_be_bytes());
            sign_map(&mut map);
            card[block * BLOCK_SIZE..][..BLOCK_SIZE].copy_from_slice(&map);
        }
        card
    }
}
