//! Writes save directories onto a PlayStation 2 memory card image: a new 8 MiB card, or a copy of
//! an existing one. Pages that do not change keep every byte, spare area included.
//!
//! The card layout follows `ps2mc.py` of the public domain
//! [mymc](https://github.com/ps2dev/mymc/blob/db5d9e1c141cbbc4ba4e374f73a0518a8d75b7ef/ps2mc.py).

use tracing::{debug, trace};

use super::formats::{MEMORY_CARD_ECC_SIZE, MEMORY_CARD_MAGIC};
use super::ps2_archive::{DEFAULT_DIRECTORY_MODE, default_entry, link_entry};
use super::ps2_container::{
    CARD_FLAG_ECC, ECC_TRAILER_SIZE, ENTRY_DIRECTORY, ENTRY_EXISTS, FAT_ENTRY_ALLOCATED,
    FAT_ENTRY_END, PAGE_SIZE, PAGES_PER_CLUSTER, Ps2Directory, Ps2Entry, is_memory_card, page_ecc,
    read_directories, u32_at,
};
use rom_weaver_core::{Result, RomWeaverError, ValidationCodeError};

const RAW_PAGE_SIZE: usize = PAGE_SIZE + ECC_TRAILER_SIZE;
const CLUSTER_SIZE: usize = PAGE_SIZE * PAGES_PER_CLUSTER;
const ENTRIES_PER_CLUSTER: usize = CLUSTER_SIZE / 4;
const FAT_CHAIN_LAST: u32 = FAT_ENTRY_ALLOCATED | FAT_ENTRY_END;

// The geometry `ps2mc.format` gives a standard 8 MiB card.
const CLUSTERS: u32 = 8192;
const ERASE_BLOCK_PAGES: u16 = 16;
const INDIRECT_FAT_CLUSTER: u32 = 8;
const FIRST_FAT_CLUSTER: u32 = 9;
const FAT_CLUSTERS: u32 = 32;
const ALLOC_OFFSET: u32 = FIRST_FAT_CLUSTER + FAT_CLUSTERS;
const BACKUP_BLOCKS: [u32; 2] = [1023, 1022];
const ALLOC_END: u32 = BACKUP_BLOCKS[1] * 8 - ALLOC_OFFSET;
const CARD_VERSION: &[u8] = b"1.2.0.0";
const CARD_TYPE_PS2: u8 = 2;
const CARD_FLAGS_OFFSET: usize = 0x151;
const CARD_FLAGS: u8 = 0x2b;
/// The root's `..` entry is hidden and not readable, unlike other links.
const ROOT_PARENT_MODE: u16 = 0xa426;

/// A card image open for writing.
struct Card {
    bytes: Vec<u8>,
    ecc: bool,
    alloc_offset: usize,
    alloc_end: usize,
    /// First cluster of the root directory.
    root: usize,
    /// The clusters that hold the FAT, in order.
    fat_clusters: Vec<usize>,
    /// The first FAT entry that may still be free.
    cursor: usize,
}

/// Puts `directories` on a copy of `template`, or on a new card. A directory the card already has
/// under the same name is replaced.
pub(super) fn write_directories(
    template: Option<&[u8]>,
    directories: &[Ps2Directory],
) -> Result<Vec<u8>> {
    let mut card = match template {
        None => Card::format(),
        Some(bytes) => Card::open(bytes).ok_or_else(|| {
            RomWeaverError::ValidationCode(
                ValidationCodeError::new("save_convert_template_invalid")
                    .with_message("the template is not a readable PlayStation 2 memory card"),
            )
        })?,
    };
    for directory in directories {
        card.write_directory(directory)?;
    }
    Ok(card.into_ecc_bytes())
}

fn card_full(directory: &str) -> RomWeaverError {
    RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_convert_card_full")
            .with_message("the PlayStation 2 memory card has no room for this save")
            .with_field("save", directory),
    )
}

fn card_damaged() -> RomWeaverError {
    RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_convert_template_invalid").with_message(
            "the PlayStation 2 memory card's directory or allocation table is damaged",
        ),
    )
}

impl Card {
    fn format() -> Self {
        let mut card = Self {
            bytes: vec![0; MEMORY_CARD_ECC_SIZE],
            ecc: true,
            alloc_offset: ALLOC_OFFSET as usize,
            alloc_end: ALLOC_END as usize,
            root: 0,
            fat_clusters: (FIRST_FAT_CLUSTER..FIRST_FAT_CLUSTER + FAT_CLUSTERS)
                .map(|cluster| cluster as usize)
                .collect(),
            cursor: 1,
        };
        let blank_trailer = page_ecc(&[0; PAGE_SIZE]);
        for page in card.bytes.chunks_exact_mut(RAW_PAGE_SIZE) {
            page[PAGE_SIZE..].copy_from_slice(&blank_trailer);
        }
        card.write_page(0, &superblock());
        let mut indirect = [0u8; CLUSTER_SIZE];
        indirect.fill(0xff);
        for (slot, cluster) in indirect
            .chunks_exact_mut(4)
            .zip(FIRST_FAT_CLUSTER..FIRST_FAT_CLUSTER + FAT_CLUSTERS)
        {
            slot.copy_from_slice(&cluster.to_le_bytes());
        }
        card.write_cluster(INDIRECT_FAT_CLUSTER as usize, &indirect);
        for (index, cluster) in card.fat_clusters.clone().into_iter().enumerate() {
            let mut table = [0u8; CLUSTER_SIZE];
            for (offset, slot) in table.chunks_exact_mut(4).enumerate() {
                let entry = index * ENTRIES_PER_CLUSTER + offset;
                // The root's cluster, and the end of the table past the card, are never free.
                let value = if entry == 0 || entry >= ALLOC_END as usize {
                    FAT_CHAIN_LAST
                } else {
                    FAT_ENTRY_END
                };
                slot.copy_from_slice(&value.to_le_bytes());
            }
            card.write_cluster(cluster, &table);
        }
        let mut root = default_entry(DEFAULT_DIRECTORY_MODE, ".".into(), 2);
        card.write_entry(0, 0, &root, 0);
        root.name = "..".into();
        root.length = 0;
        root.mode = ROOT_PARENT_MODE;
        card.write_entry(0, 1, &root, 0);
        debug!("formatted a PlayStation 2 memory card");
        card
    }

    fn open(bytes: &[u8]) -> Option<Self> {
        // Reading every directory once checks the geometry, the table, and each chain.
        if !is_memory_card(bytes) || read_directories(bytes).is_none() {
            return None;
        }
        let mut card = Self {
            ecc: bytes[CARD_FLAGS_OFFSET] & CARD_FLAG_ECC != 0,
            bytes: bytes.to_vec(),
            alloc_offset: u32_at(bytes, 0x34)? as usize,
            alloc_end: u32_at(bytes, 0x38)? as usize,
            root: u32_at(bytes, 0x3c)? as usize,
            fat_clusters: Vec::new(),
            cursor: 0,
        };
        let indirect = card.cluster(u32_at(bytes, 0x50)? as usize)?;
        card.fat_clusters = (0..card.alloc_end.div_ceil(ENTRIES_PER_CLUSTER))
            .map(|index| Some(u32_at(&indirect, index * 4)? as usize))
            .collect::<Option<_>>()?;
        Some(card)
    }

    /// The finished image. A template without ECC gets the spare area that every PlayStation 2 core
    /// expects.
    fn into_ecc_bytes(mut self) -> Vec<u8> {
        if self.ecc {
            return self.bytes;
        }
        debug!("adding ECC to a PlayStation 2 memory card");
        self.bytes[CARD_FLAGS_OFFSET] |= CARD_FLAG_ECC;
        self.bytes
            .chunks_exact(PAGE_SIZE)
            .flat_map(|page| page.iter().copied().chain(page_ecc(page)))
            .collect()
    }

    fn page_offset(&self, page: usize) -> usize {
        page * if self.ecc { RAW_PAGE_SIZE } else { PAGE_SIZE }
    }

    fn page(&self, page: usize) -> Option<&[u8]> {
        let offset = self.page_offset(page);
        self.bytes.get(offset..offset + PAGE_SIZE)
    }

    fn cluster(&self, cluster: usize) -> Option<Vec<u8>> {
        let first = cluster.checked_mul(PAGES_PER_CLUSTER)?;
        Some([self.page(first)?, self.page(first + 1)?].concat())
    }

    /// `data` is one whole page. The caller only passes pages that a read checked.
    fn write_page(&mut self, page: usize, data: &[u8]) {
        let offset = self.page_offset(page);
        self.bytes[offset..offset + PAGE_SIZE].copy_from_slice(data);
        if self.ecc {
            let trailer = page_ecc(data);
            self.bytes[offset + PAGE_SIZE..][..ECC_TRAILER_SIZE].copy_from_slice(&trailer);
        }
    }

    fn write_cluster(&mut self, cluster: usize, data: &[u8]) {
        for (index, page) in data.chunks_exact(PAGE_SIZE).enumerate() {
            self.write_page(cluster * PAGES_PER_CLUSTER + index, page);
        }
    }

    /// The page and byte offset of the FAT entry of allocatable cluster `entry`.
    fn fat_slot(&self, entry: usize) -> Option<(usize, usize)> {
        let cluster = *self.fat_clusters.get(entry / ENTRIES_PER_CLUSTER)?;
        let offset = entry % ENTRIES_PER_CLUSTER * 4;
        Some((
            cluster * PAGES_PER_CLUSTER + offset / PAGE_SIZE,
            offset % PAGE_SIZE,
        ))
    }

    fn fat(&self, entry: usize) -> Option<u32> {
        let (page, offset) = self.fat_slot(entry)?;
        u32_at(self.page(page)?, offset)
    }

    fn set_fat(&mut self, entry: usize, value: u32) -> Option<()> {
        let (page, offset) = self.fat_slot(entry)?;
        let mut data = self.page(page)?.to_vec();
        data[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
        self.write_page(page, &data);
        Some(())
    }

    /// The clusters after `start`, which [`Self::open`] checked for loops.
    fn chain(&self, start: usize) -> Option<Vec<usize>> {
        let mut chain = vec![start];
        loop {
            let entry = self.fat(*chain.last()?)?;
            let next = (entry & FAT_ENTRY_END) as usize;
            if entry & FAT_ENTRY_ALLOCATED == 0 || next == FAT_ENTRY_END as usize {
                return Some(chain);
            }
            if chain.len() > self.alloc_end {
                return None;
            }
            chain.push(next);
        }
    }

    fn free(&mut self, start: usize) -> Option<()> {
        for cluster in self.chain(start)? {
            self.set_fat(cluster, FAT_ENTRY_END)?;
            self.cursor = self.cursor.min(cluster);
        }
        Some(())
    }

    /// Allocates a chain holding `data` padded with zeros. `None` when the card is full.
    fn write_chain(&mut self, data: &[u8]) -> Option<usize> {
        let mut first = None;
        let mut previous = None;
        for chunk in data.chunks(CLUSTER_SIZE) {
            let cluster = self.allocate()?;
            let mut padded = chunk.to_vec();
            padded.resize(CLUSTER_SIZE, 0);
            self.write_cluster(self.alloc_offset + cluster, &padded);
            if let Some(previous) = previous {
                self.set_fat(previous, FAT_ENTRY_ALLOCATED | cluster as u32)?;
            }
            first = first.or(Some(cluster));
            previous = Some(cluster);
        }
        first
    }

    fn allocate(&mut self) -> Option<usize> {
        let cluster = (self.cursor..self.alloc_end).find(|entry| {
            self.fat(*entry)
                .is_some_and(|value| value & FAT_ENTRY_ALLOCATED == 0)
        })?;
        self.cursor = cluster + 1;
        self.set_fat(cluster, FAT_CHAIN_LAST)?;
        Some(cluster)
    }

    /// The page of entry `index` of the directory in `chain`.
    fn entry_page(&self, chain: &[usize], index: usize) -> Option<usize> {
        let cluster = self.alloc_offset + chain.get(index / PAGES_PER_CLUSTER)?;
        Some(cluster * PAGES_PER_CLUSTER + index % PAGES_PER_CLUSTER)
    }

    /// Writes an entry into the first cluster of the directory that starts at `cluster`.
    fn write_entry(&mut self, cluster: usize, index: usize, entry: &Ps2Entry, parent_index: u32) {
        let page = (self.alloc_offset + cluster) * PAGES_PER_CLUSTER + index;
        self.write_page(page, &entry.to_page(parent_index));
    }

    fn write_directory(&mut self, directory: &Ps2Directory) -> Result<()> {
        let name = directory.entry.name.as_str();
        let slot = self.root_slot(name).ok_or_else(card_damaged)?;
        let slot = match slot {
            Some(slot) => slot,
            None => self.extend_root().ok_or_else(|| card_full(name))?,
        };
        let mut pages = Vec::new();
        pages.extend_from_slice(
            // A `.` entry names the parent directory's cluster and this directory's place in it.
            &Ps2Entry {
                start_cluster: self.root,
                ..link_entry(".", &directory.entry)
            }
            .to_page(slot as u32),
        );
        pages.extend_from_slice(&link_entry("..", &directory.entry).to_page(0));
        for (file, data) in &directory.files {
            let start = if data.is_empty() {
                u32::MAX as usize
            } else {
                self.write_chain(data).ok_or_else(|| card_full(name))?
            };
            let entry = Ps2Entry {
                length: data.len(),
                start_cluster: start,
                ..file.clone()
            };
            pages.extend_from_slice(&entry.to_page(0));
        }
        let start = self.write_chain(&pages).ok_or_else(|| card_full(name))?;
        let entry = Ps2Entry {
            mode: directory.entry.mode | ENTRY_DIRECTORY | ENTRY_EXISTS,
            length: directory.files.len() + 2,
            start_cluster: start,
            ..directory.entry.clone()
        };
        let chain = self.chain(self.root).ok_or_else(card_damaged)?;
        let page = self.entry_page(&chain, slot).ok_or_else(card_damaged)?;
        self.write_page(page, &entry.to_page(0));
        trace!(
            directory = name,
            slot, "wrote a PlayStation 2 save directory"
        );
        Ok(())
    }

    /// A free root entry, after deleting a directory called `name`. The inner `None` means the
    /// root is full, and the outer one that the card is damaged.
    fn root_slot(&mut self, name: &str) -> Option<Option<usize>> {
        let chain = self.chain(self.root)?;
        let count = self.root_length(&chain)?;
        let mut free = None;
        for index in 2..count {
            let page = self.entry_page(&chain, index)?;
            let mut entry = Ps2Entry::read(self.page(page)?)?;
            if !entry.exists() {
                free = free.or(Some(index));
                continue;
            }
            if entry.name != name || entry.mode & ENTRY_DIRECTORY == 0 {
                continue;
            }
            self.delete_directory(&entry)?;
            entry.mode &= !ENTRY_EXISTS;
            self.write_page(page, &entry.to_page(0));
            return Some(Some(index));
        }
        Some(free)
    }

    fn root_length(&self, chain: &[usize]) -> Option<usize> {
        let page = self.entry_page(chain, 0)?;
        Some(Ps2Entry::read(self.page(page)?)?.length)
    }

    fn delete_directory(&mut self, directory: &Ps2Entry) -> Option<()> {
        let chain = self.chain(directory.start_cluster)?;
        for index in 2..directory.length {
            let entry = Ps2Entry::read(self.page(self.entry_page(&chain, index)?)?)?;
            if entry.exists() && entry.length > 0 {
                self.free(entry.start_cluster)?;
            }
        }
        debug!(directory = %directory.name, "replacing a PlayStation 2 save directory");
        self.free(directory.start_cluster)
    }

    /// Adds one entry to the end of the root directory. `None` when the card is full.
    fn extend_root(&mut self) -> Option<usize> {
        let mut chain = self.chain(self.root)?;
        let index = self.root_length(&chain)?;
        if index == chain.len() * PAGES_PER_CLUSTER {
            let last = *chain.last()?;
            let cluster = self.write_chain(&[0; CLUSTER_SIZE])?;
            self.set_fat(last, FAT_ENTRY_ALLOCATED | cluster as u32)?;
            chain.push(cluster);
        }
        let page = self.entry_page(&chain, 0)?;
        let mut data = self.page(page)?.to_vec();
        data[4..8].copy_from_slice(&(index as u32 + 1).to_le_bytes());
        self.write_page(page, &data);
        Some(index)
    }
}

fn superblock() -> [u8; PAGE_SIZE] {
    let mut page = [0u8; PAGE_SIZE];
    page[..MEMORY_CARD_MAGIC.len()].copy_from_slice(MEMORY_CARD_MAGIC);
    page[0x1c..0x1c + CARD_VERSION.len()].copy_from_slice(CARD_VERSION);
    let half_words = [
        PAGE_SIZE as u16,
        PAGES_PER_CLUSTER as u16,
        ERASE_BLOCK_PAGES,
        0xff00,
    ];
    for (slot, value) in page[0x28..].chunks_exact_mut(2).zip(half_words) {
        slot.copy_from_slice(&value.to_le_bytes());
    }
    let words = [
        CLUSTERS,
        ALLOC_OFFSET,
        ALLOC_END,
        0,
        BACKUP_BLOCKS[0],
        BACKUP_BLOCKS[1],
    ];
    for (slot, value) in page[0x30..].chunks_exact_mut(4).zip(words) {
        slot.copy_from_slice(&value.to_le_bytes());
    }
    page[0x50..0x54].copy_from_slice(&INDIRECT_FAT_CLUSTER.to_le_bytes());
    // No bad erase blocks.
    page[0xd0..0x150].fill(0xff);
    page[0x150] = CARD_TYPE_PS2;
    page[CARD_FLAGS_OFFSET] = CARD_FLAGS;
    page
}
