//! Dreamcast saves: a 128 KiB Visual Memory Unit (VMU) image (`.bin`) or a single-file `.dci` export.
//! The editor sees the one game file inside, in the byte order the game wrote it.
//!
//! Layout, the byte swap, and the file CRC follow the MIT-licensed Game Tools Collection helpers at
//! https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/utils/common/dreamcast
//! A VMU image is searched for [`SAVE_FILE_NAMES`] files, one game at a time.
//! Without a selection, the first game with one readable file opens.
//! Several files matching one [`SAVE_FILE_NAMES`] row are refused.

use super::super::n64_container::swap_words;
use super::super::schema::crc16_ccitt;
use tracing::{debug, trace};

const BLOCK_SIZE: usize = 0x200;
const VMU_SIZE: usize = 0x100 * BLOCK_SIZE;
const ROOT_BLOCK: usize = 0xff;
const ROOT_MAGIC_LENGTH: usize = 16;
const ROOT_MAGIC: u8 = 0x55;
const DATA_FILE_TYPE: u8 = 0x33;
const GAME_FILE_TYPE: u8 = 0xcc;
const DCI_HEADER_SIZE: usize = 0x20;
const DIRECTORY_ENTRY_SIZE: usize = 0x20;
const NAME_OFFSET: usize = 4;
const NAME_LENGTH: usize = 12;
const DCI_BLOCKS_OFFSET: usize = 0x18;
const FAT_ENTRY_LAST: u16 = 0xfffa;
pub(crate) const VMS_CRC_OFFSET: usize = 0x46;

type FileNames = &'static [&'static [u8; NAME_LENGTH]];

/// Row order determines which game and file open without a selection.
const SAVE_FILE_NAMES: &[(&str, FileNames)] = &[
    (
        "marvel-vs-capcom-2-new-age-of-heroes",
        &[b"MVLVSCP2_SYS", b"MVLVS.C2_SYS"],
    ),
    // International and Japanese saves can share a card; the first row wins.
    ("sonic-adventure", &[b"SONICADV_INT"]),
    ("sonic-adventure", &[b"SONICADV_SYS"]),
];

/// Where the bytes of one game file live in the outer image.
#[derive(Clone, Debug)]
pub(super) struct DreamcastFile {
    /// Physical `(offset, length)` pieces in file order.
    pieces: Vec<(usize, usize)>,
    /// A `.dci` stores every 4-byte word reversed.
    swapped: bool,
}

fn u16_at(bytes: &[u8], offset: usize) -> Option<usize> {
    let pair = bytes.get(offset..offset + 2)?;
    Some(usize::from(u16::from_le_bytes([pair[0], pair[1]])))
}

fn is_listed(names: &[&[u8; NAME_LENGTH]], name: &[u8]) -> bool {
    names.iter().any(|known| known.as_slice() == name)
}

/// Where a VMU root block says its file allocation table and directory are.
struct VmuRoot {
    fat_block: usize,
    directory_block: usize,
    directory_blocks: usize,
}

/// The root block of a VMU image: the last block, opened by 16 `0x55` bytes.
fn vmu_root(bytes: &[u8]) -> Option<VmuRoot> {
    if bytes.len() != VMU_SIZE {
        return None;
    }
    let root = &bytes[ROOT_BLOCK * BLOCK_SIZE..][..BLOCK_SIZE];
    if root[..ROOT_MAGIC_LENGTH]
        .iter()
        .any(|byte| *byte != ROOT_MAGIC)
    {
        return None;
    }
    let fat_block = u16_at(root, 0x46)?;
    let directory_block = u16_at(root, 0x4a)?;
    let directory_blocks = u16_at(root, 0x4c)?;
    if fat_block >= 0x100 || directory_block >= 0x100 || directory_blocks > directory_block + 1 {
        return None;
    }
    Some(VmuRoot {
        fat_block,
        directory_block,
        directory_blocks,
    })
}

/// Catalog games with a save that opens on the VMU image `bytes`, in [`SAVE_FILE_NAMES`] order.
pub(crate) fn vmu_games(bytes: &[u8]) -> Vec<&'static str> {
    let mut games: Vec<&str> = SAVE_FILE_NAMES.iter().map(|(game, _)| *game).collect();
    games.dedup();
    games.retain(|game| DreamcastFile::parse_vmu(bytes, Some(game)).is_some());
    games
}

/// Whether `bytes` are a formatted VMU image, whatever games it holds.
pub fn is_vmu_image(bytes: &[u8]) -> bool {
    vmu_root(bytes).is_some()
}

impl DreamcastFile {
    pub(super) fn parse(bytes: &[u8], selected_game: Option<&str>) -> Option<Self> {
        let parsed = if bytes.len() == VMU_SIZE {
            Self::parse_vmu(bytes, selected_game)
        } else {
            Self::parse_dci(bytes)
        };
        if let Some(file) = &parsed {
            debug!(
                swapped = file.swapped,
                size = file.len(),
                "found a Dreamcast game file"
            );
        }
        parsed
    }

    fn parse_dci(bytes: &[u8]) -> Option<Self> {
        let payload = bytes.len().checked_sub(DCI_HEADER_SIZE)?;
        let kind = *bytes.first()?;
        let known_kind = matches!(kind, DATA_FILE_TYPE | GAME_FILE_TYPE);
        let name = bytes.get(NAME_OFFSET..NAME_OFFSET + NAME_LENGTH)?;
        let blocks = u16_at(bytes, DCI_BLOCKS_OFFSET)?;
        let shaped = payload > 0 && payload % BLOCK_SIZE == 0 && blocks * BLOCK_SIZE == payload;
        trace!(kind, blocks, payload, "inspected a DCI header");
        let file = Self {
            pieces: vec![(DCI_HEADER_SIZE, payload)],
            swapped: true,
        };
        (known_kind
            && SAVE_FILE_NAMES
                .iter()
                .any(|(_, names)| is_listed(names, name))
            && shaped
            && file.vms_size(&file.read(bytes)).is_some())
        .then_some(file)
    }

    fn parse_vmu(bytes: &[u8], selected_game: Option<&str>) -> Option<Self> {
        let VmuRoot {
            fat_block,
            directory_block,
            directory_blocks,
        } = vmu_root(bytes)?;
        let entries: Vec<&[u8]> = (directory_block + 1 - directory_blocks..=directory_block)
            .rev()
            .flat_map(|block| {
                bytes[block * BLOCK_SIZE..][..BLOCK_SIZE].chunks_exact(DIRECTORY_ENTRY_SIZE)
            })
            .filter(|entry| entry[0] == DATA_FILE_TYPE)
            .collect();
        for &(game, names) in SAVE_FILE_NAMES {
            if selected_game.is_some_and(|selected| selected != game) {
                continue;
            }
            let mut matches = entries
                .iter()
                .filter(|entry| is_listed(names, &entry[NAME_OFFSET..NAME_OFFSET + NAME_LENGTH]));
            let Some(entry) = matches.next() else {
                continue;
            };
            if matches.next().is_some() {
                debug!("the VMU holds several files of one game");
                continue;
            }
            let Some(file) = Self::vmu_chain(bytes, fat_block, entry) else {
                continue;
            };
            if file.vms_size(&file.read(bytes)).is_some() {
                return Some(file);
            }
        }
        None
    }

    /// Follows a directory entry's block chain through the file allocation table.
    fn vmu_chain(bytes: &[u8], fat_block: usize, entry: &[u8]) -> Option<Self> {
        let start = u16_at(entry, 2)?;
        let count = u16_at(entry, DCI_BLOCKS_OFFSET)?;
        let mut blocks = vec![start];
        while blocks.len() < count {
            let last = *blocks.last()?;
            let next = u16_at(bytes, fat_block * BLOCK_SIZE + last * 2)?;
            blocks.push(next);
        }
        let last = *blocks.last()?;
        // A chain that repeats a block never leaves that loop, so an ending chain has no repeats.
        let ends = u16_at(bytes, fat_block * BLOCK_SIZE + last * 2)? == usize::from(FAT_ENTRY_LAST);
        // Blocks 0..=199 hold data; the rest are the system, FAT, and directory blocks.
        if count == 0 || blocks.iter().any(|b| *b >= 200) || !ends {
            return None;
        }
        Some(Self {
            pieces: blocks
                .into_iter()
                .map(|block| (block * BLOCK_SIZE, BLOCK_SIZE))
                .collect(),
            swapped: false,
        })
    }

    pub(super) fn len(&self) -> usize {
        self.pieces.iter().map(|(_, length)| length).sum()
    }

    pub(super) fn first_offset(&self) -> usize {
        self.pieces.first().map_or(0, |(offset, _)| *offset)
    }

    pub(super) fn read(&self, outer: &[u8]) -> Vec<u8> {
        let mut file: Vec<u8> = self
            .pieces
            .iter()
            .flat_map(|(offset, length)| outer[*offset..*offset + length].iter().copied())
            .collect();
        if self.swapped {
            swap_words(&mut file);
        }
        file
    }

    /// The meaningful length of a Visual Memory System (VMS) file: header, icons, eyecatch, and
    /// data. Returns `None` when it does not fit in `file`.
    fn vms_size(&self, file: &[u8]) -> Option<usize> {
        let icons = u16_at(file, 0x40)?;
        // Upstream reads 0x42, the animation speed in the VMS header.
        // Real Marvel vs. Capcom 2 (MvC2) files hold 5 at 0x42 and 0 (no eyecatch) at 0x44.
        let eyecatch = u16_at(file, 0x44)?;
        // The upstream switch falls through, so type 1 adds every later size too.
        let eyecatch_size = match eyecatch {
            1 => 0x1f80 + 0x11c0 + 0x800,
            2 => 0x11c0 + 0x800,
            3 => 0x800,
            _ => 0,
        };
        let data = file.get(0x48..0x4c)?;
        let data = u32::from_le_bytes([data[0], data[1], data[2], data[3]]);
        let size = vms_total(icons, eyecatch_size, data)?;
        (size <= file.len()).then_some(size)
    }

    /// Splices the edited file into a copy of `outer`. A changed file gets its VMS CRC refreshed;
    /// an unchanged one leaves `outer` as it was.
    pub(super) fn write(&self, outer: &[u8], edited: &[u8]) -> Option<Vec<u8>> {
        if edited == self.read(outer) {
            return Some(outer.to_vec());
        }
        let mut file = edited.to_vec();
        let size = self.vms_size(&file)?;
        let crc = vms_crc(&file[..size]);
        file[VMS_CRC_OFFSET..VMS_CRC_OFFSET + 2].copy_from_slice(&crc.to_le_bytes());
        trace!(crc, "refreshed the VMS file CRC");
        if self.swapped {
            swap_words(&mut file);
        }
        let mut result = outer.to_vec();
        let mut cursor = 0;
        for (offset, length) in &self.pieces {
            result[*offset..*offset + length].copy_from_slice(&file[cursor..cursor + length]);
            cursor += length;
        }
        Some(result)
    }
}

/// Header, icons, eyecatch, and data bytes are summed.
/// Sums use `u32`, so hostile data sizes fail the same on wasm32 and 64-bit.
fn vms_total(icons: usize, eyecatch_size: usize, data: u32) -> Option<usize> {
    let part = |value: usize| u32::try_from(value).ok();
    let sum = 0x80u32
        .checked_add(part(icons)?.checked_mul(0x200)?)?
        .checked_add(part(eyecatch_size)?)?
        .checked_add(data)?;
    usize::try_from(sum).ok()
}

/// The VMS header CRC: CRC-16/XMODEM over `file`, with the CRC field read as zero.
/// `file` MUST include the whole header.
pub(crate) fn vms_crc(file: &[u8]) -> u16 {
    let before = file[..VMS_CRC_OFFSET].iter().copied();
    let after = file[VMS_CRC_OFFSET + 2..].iter().copied();
    crc16_ccitt(0, before.chain([0, 0]).chain(after))
}

#[cfg(test)]
mod tests {
    use super::super::{SaveContainerKind, unwrap_save_container};
    use super::*;

    const FAT_BLOCK: usize = 254;
    const DIRECTORY_BLOCK: usize = 253;
    const FILE_BLOCKS: usize = 5;
    const NAME: &[u8; 12] = b"MVLVSCP2_SYS";

    #[test]
    fn vms_total_rejects_a_size_that_overflows_32_bits() {
        assert_eq!(vms_total(1, 0, 1832), Some(0x80 + 0x200 + 1832));
        assert_eq!(vms_total(1, 0, 0xffff_ff00), None);
    }

    #[test]
    fn a_huge_data_size_is_not_unwrapped() {
        let mut image = dci();
        assert!(unwrap_save_container(&image).is_some());
        // The `.dci` payload is word-swapped, so the little-endian size is stored reversed.
        image[DCI_HEADER_SIZE + 0x48..DCI_HEADER_SIZE + 0x4c]
            .copy_from_slice(&0xffff_ff00u32.to_be_bytes());
        assert!(unwrap_save_container(&image).is_none());
    }

    fn size_of_vms(file: &[u8]) -> Option<usize> {
        let nowhere = DreamcastFile {
            pieces: Vec::new(),
            swapped: false,
        };
        nowhere.vms_size(file)
    }

    #[test]
    fn the_eyecatch_type_is_read_from_0x44() {
        let mut file = vms_file();
        assert!(size_of_vms(&file).is_some());
        // Type 1 adds 0x3940 bytes, more than the five blocks hold.
        file[0x44..0x46].copy_from_slice(&1u16.to_le_bytes());
        assert!(size_of_vms(&file).is_none());
        file[0x44..0x46].fill(0);
        file[0x42..0x44].copy_from_slice(&1u16.to_le_bytes());
        assert!(size_of_vms(&file).is_some());
    }

    /// A VMS file of five blocks: one icon, no eyecatch, and 1832 data bytes, with a valid CRC.
    fn vms_file() -> Vec<u8> {
        let mut file = vec![0u8; FILE_BLOCKS * BLOCK_SIZE];
        file[..13].copy_from_slice(b"MVS.C2_SYSTEM");
        file[0x40..0x42].copy_from_slice(&1u16.to_le_bytes());
        file[0x48..0x4c].copy_from_slice(&1832u32.to_le_bytes());
        file[0x280] = 0x11;
        file[0x9a7] = 0x22;
        file[VMS_CRC_OFFSET..VMS_CRC_OFFSET + 2].copy_from_slice(&0x1234u16.to_le_bytes());
        let size = 0x80 + 0x200 + 1832;
        let mut zeroed = file[..size].to_vec();
        zeroed[VMS_CRC_OFFSET..VMS_CRC_OFFSET + 2].fill(0);
        let crc = vms_crc(&zeroed);
        file[VMS_CRC_OFFSET..VMS_CRC_OFFSET + 2].copy_from_slice(&crc.to_le_bytes());
        file
    }

    /// A VMU image whose directory lists each `(name, first block)` with a block chain running downward.
    fn vmu(files: &[(&[u8; 12], usize)]) -> Vec<u8> {
        let placed: Vec<_> = files
            .iter()
            .map(|(name, first)| (*name, *first, vms_file()))
            .collect();
        crate::vmu_fixtures::card_at(&placed)
    }

    fn dci() -> Vec<u8> {
        let mut bytes = vec![0u8; DCI_HEADER_SIZE];
        bytes[0] = DATA_FILE_TYPE;
        bytes[NAME_OFFSET..NAME_OFFSET + NAME_LENGTH].copy_from_slice(NAME);
        bytes[DCI_BLOCKS_OFFSET..DCI_BLOCKS_OFFSET + 2]
            .copy_from_slice(&(FILE_BLOCKS as u16).to_le_bytes());
        let mut payload = vms_file();
        swap_words(&mut payload);
        bytes.extend(payload);
        bytes
    }

    #[test]
    fn vmu_unwraps_to_the_chained_file_and_an_unchanged_save_keeps_every_byte() {
        let image = vmu(&[(NAME, 199)]);
        let (container, inner) = unwrap_save_container(&image).expect("vmu");
        assert_eq!(container.kind(), SaveContainerKind::DreamcastVmu);
        assert_eq!(inner, vms_file());
        assert_eq!(container.wrap(&inner).unwrap(), image);
    }

    #[test]
    fn dci_unwraps_to_the_word_swapped_file_and_an_unchanged_save_keeps_every_byte() {
        let image = dci();
        let (container, inner) = unwrap_save_container(&image).expect("dci");
        assert_eq!(container.kind(), SaveContainerKind::DreamcastDci);
        assert_eq!(inner, vms_file());
        assert_eq!(container.wrap(&inner).unwrap(), image);
    }

    #[test]
    fn an_edit_refreshes_the_vms_crc_and_touches_only_the_file_blocks() {
        let image = vmu(&[(NAME, 199)]);
        let (container, mut inner) = unwrap_save_container(&image).expect("vmu");
        inner[0x300] = 0x99;
        let out = container.wrap(&inner).unwrap();
        let (_, written) = unwrap_save_container(&out).expect("still a vmu");
        assert_eq!(written[0x300], 0x99);
        let mut zeroed = written[..0x80 + 0x200 + 1832].to_vec();
        let stored = u16::from_le_bytes([zeroed[0x46], zeroed[0x47]]);
        zeroed[0x46..0x48].fill(0);
        assert_eq!(stored, vms_crc(&zeroed));
        assert_ne!(
            stored,
            u16::from_le_bytes([vms_file()[0x46], vms_file()[0x47]])
        );
        let file_range = 195 * BLOCK_SIZE..200 * BLOCK_SIZE;
        for (index, (before, after)) in image.iter().zip(&out).enumerate() {
            assert!(
                before == after || file_range.contains(&index),
                "byte {index:#x} changed"
            );
        }
    }

    #[test]
    fn a_dci_edit_swaps_back_and_refreshes_the_crc() {
        let image = dci();
        let (container, mut inner) = unwrap_save_container(&image).expect("dci");
        inner[0x300] = 0x99;
        let out = container.wrap(&inner).unwrap();
        assert_eq!(out[..DCI_HEADER_SIZE], image[..DCI_HEADER_SIZE]);
        let (_, written) = unwrap_save_container(&out).expect("still a dci");
        assert_eq!(written[0x300], 0x99);
        assert_ne!(written[0x46..0x48], inner[0x46..0x48]);
    }

    #[test]
    fn malformed_images_are_not_containers() {
        let good = vmu(&[(NAME, 199)]);
        let mut wrong_magic = good.clone();
        wrong_magic[ROOT_BLOCK * BLOCK_SIZE] = 0;
        let mut broken_chain = good.clone();
        broken_chain[FAT_BLOCK * BLOCK_SIZE + 198 * 2] = 0x40;
        let mut open_chain = good.clone();
        let last = FAT_BLOCK * BLOCK_SIZE + 195 * 2;
        open_chain[last..last + 2].copy_from_slice(&0xfffcu16.to_le_bytes());
        let mut other_name = good.clone();
        other_name[DIRECTORY_BLOCK * BLOCK_SIZE + NAME_OFFSET] = b'X';
        let mut short_dci = dci();
        short_dci.truncate(DCI_HEADER_SIZE + BLOCK_SIZE);
        let mut wrong_blocks = dci();
        wrong_blocks[DCI_BLOCKS_OFFSET] = 6;
        let mut other_type = dci();
        other_type[0] = 0x44;
        for (label, bytes) in [
            ("magic", wrong_magic),
            ("chain", broken_chain),
            ("open chain", open_chain),
            ("name", other_name),
            ("short dci", short_dci),
            ("block count", wrong_blocks),
            ("type", other_type),
            ("garbage", vec![0x5a; VMU_SIZE]),
            ("empty", Vec::new()),
        ] {
            assert!(unwrap_save_container(&bytes).is_none(), "{label}");
        }
    }

    #[test]
    fn two_matching_files_are_ambiguous() {
        let image = vmu(&[(NAME, 199), (b"MVLVS.C2_SYS", 150)]);
        assert!(unwrap_save_container(&image).is_none());
    }

    #[test]
    fn a_card_with_two_games_opens_the_first_game_listed() {
        let image = vmu(&[(b"SONICADV_INT", 199), (NAME, 150)]);
        let (container, mut inner) = unwrap_save_container(&image).expect("vmu");
        inner[0x400] ^= 1;
        let output = container.wrap(&inner).unwrap();
        let changed = output.iter().zip(&image).position(|(new, old)| new != old);
        assert!(
            changed.is_some_and(|offset| offset / BLOCK_SIZE > 140 && offset / BLOCK_SIZE <= 150)
        );
        assert!(unwrap_save_container(&vmu(&[(b"SONICADV_INT", 199)])).is_some());
    }

    #[test]
    fn japanese_sonic_directory_name_opens_in_both_containers() {
        let name = b"SONICADV_SYS";
        assert!(unwrap_save_container(&vmu(&[(name, 199)])).is_some());
        let mut export = dci();
        export[NAME_OFFSET..NAME_OFFSET + NAME_LENGTH].copy_from_slice(name);
        assert!(unwrap_save_container(&export).is_some());
    }

    fn assert_sonic_opens(mut image: Vec<u8>, selection: Option<&str>) {
        image[199 * BLOCK_SIZE + 0x100] = 42;
        let (_, inner) = super::super::unwrap_save_container_for(&image, selection).expect("Sonic");
        assert_eq!(inner[0x100], 42);
    }

    #[test]
    fn mixed_vmu_opens_the_selected_game() {
        let image = vmu(&[(NAME, 150), (b"SONICADV_INT", 199)]);
        assert_sonic_opens(image, Some("sonic-adventure"));
    }

    #[test]
    fn a_card_with_both_sonic_saves_opens_the_international_one() {
        let image = vmu(&[(b"SONICADV_SYS", 150), (b"SONICADV_INT", 199)]);
        assert_sonic_opens(image, Some("sonic-adventure"));
    }

    #[test]
    fn mixed_vmu_skips_a_broken_chain() {
        let mut image = vmu(&[(NAME, 150), (b"SONICADV_INT", 199)]);
        image[FAT_BLOCK * BLOCK_SIZE + 300..][..2].fill(0xff);
        assert_sonic_opens(image, None);
    }

    #[test]
    fn mixed_vmu_skips_an_oversized_file() {
        let mut image = vmu(&[(NAME, 150), (b"SONICADV_INT", 199)]);
        image[150 * BLOCK_SIZE + 0x48..][..4].fill(0xff);
        assert_sonic_opens(image, None);
    }

    #[test]
    fn mixed_vmu_skips_duplicate_files() {
        let image = vmu(&[(NAME, 150), (b"MVLVS.C2_SYS", 100), (b"SONICADV_INT", 199)]);
        assert_sonic_opens(image, None);
    }

    #[test]
    fn a_file_header_that_overruns_its_blocks_is_not_a_container() {
        let mut image = dci();
        image[DCI_HEADER_SIZE..DCI_HEADER_SIZE + 4].fill(0);
        let mut payload = vms_file();
        payload[0x48..0x4c].copy_from_slice(&60_000u32.to_le_bytes());
        swap_words(&mut payload);
        image[DCI_HEADER_SIZE..].copy_from_slice(&payload);
        assert!(unwrap_save_container(&image).is_none());
    }

    #[test]
    fn a_vmu_file_whose_block_chain_is_damaged_is_not_unwrapped() {
        let fat = FAT_BLOCK * BLOCK_SIZE;
        // The file fills blocks 199 down to 195.
        for (what, block, next) in [
            ("repeats its blocks", 197, 199u16),
            ("repeats its last block", 196, 196),
            ("enters a system block", 198, 200),
            ("never ends", 195, 194),
            ("ends early", 197, FAT_ENTRY_LAST),
        ] {
            let mut image = vmu(&[(NAME, 199)]);
            assert!(unwrap_save_container(&image).is_some());
            image[fat + block * 2..fat + block * 2 + 2].copy_from_slice(&next.to_le_bytes());
            assert!(unwrap_save_container(&image).is_none(), "{what}");
        }
    }
    #[test]
    fn a_vmu_file_that_ends_in_a_system_block_is_not_unwrapped() {
        let fat = FAT_BLOCK * BLOCK_SIZE;
        // The file fills blocks 198 down to 194; its last block moves to `target`.
        let moved_to = |target: usize| {
            let mut image = vmu(&[(NAME, 198)]);
            image.copy_within(194 * BLOCK_SIZE..195 * BLOCK_SIZE, target * BLOCK_SIZE);
            for (block, next) in [(195, target as u16), (target, FAT_ENTRY_LAST)] {
                image[fat + block * 2..fat + block * 2 + 2].copy_from_slice(&next.to_le_bytes());
            }
            image
        };
        assert!(unwrap_save_container(&moved_to(199)).is_some());
        assert!(unwrap_save_container(&moved_to(200)).is_none());
    }
}
