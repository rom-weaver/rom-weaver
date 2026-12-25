//! PlayStation 2 saves inside a memory card image, a `.psu` export, or a `.psv` export.
//! The container hands a game the bytes of its one save file. `Ps2Save::write` puts
//! edited bytes back in place and repairs the page ECC of a memory card.
//!
//! Layouts follow Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5,
//! `src/lib/utils/common/playstation2/{memoryCard,psu,psv}.ts`, which cites
//! <https://github.com/ps2dev/mymc/blob/db5d9e1c141cbbc4ba4e374f73a0518a8d75b7ef/ps2mc.py>
//! and its `ps2mc_ecc.py`.

use std::collections::HashSet;
use std::ops::Range;

use tracing::{debug, trace};

use super::formats::{
    MEMORY_CARD_ECC_SIZE, MEMORY_CARD_MAGIC, MEMORY_CARD_RAW_SIZE, Ps2SaveFile, SAVE_FILES,
};

pub(super) const PAGE_SIZE: usize = 0x200;
pub(super) const PAGES_PER_CLUSTER: usize = 2;
pub(super) const ECC_TRAILER_SIZE: usize = 0x10;
const ECC_CHUNK_SIZE: usize = 0x80;
const ECC_CHUNK_BYTES: usize = 3;
pub(super) const FAT_ENTRY_ALLOCATED: u32 = 0x8000_0000;
pub(super) const FAT_ENTRY_END: u32 = 0x7fff_ffff;
pub(super) const CARD_FLAG_ECC: u8 = 0x01;
pub(super) const ENTRY_EXISTS: u16 = 0x8000;
pub(super) const ENTRY_DIRECTORY: u16 = 0x20;
pub(super) const ENTRY_FILE: u16 = 0x10;
pub(super) const MAX_NAME_SIZE: usize = 0x20;
pub(super) const TIMESTAMP_SIZE: usize = 8;

const PSU_HEADER_PAGES: usize = 1;

const PSV_MAGIC: &[u8] = b"\0VSP";
const PSV_SAVE_TYPE_OFFSET: usize = 0x3c;
const PSV_SAVE_TYPE_PS2: u32 = 2;
const PSV_COUNT_OFFSET: usize = 0x64;
const PSV_ENTRIES_OFFSET: usize = 0x68;
const PSV_ENTRY_SIZE: usize = 0x38;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Ps2Layout {
    MemoryCard,
    Psu,
    Psv,
}

/// The extents of one game save file inside a PS2 container.
#[derive(Clone, Debug)]
pub(super) struct Ps2Save {
    pub(super) layout: Ps2Layout,
    /// Byte ranges of the file's data in the outer file, in file order. A memory
    /// card file can span several clusters.
    extents: Vec<Range<usize>>,
    /// Each extent starts a 512-byte page with a 16-byte ECC trailer after it.
    ecc: bool,
    pub(super) warnings: Vec<String>,
}

struct ArchiveFile {
    directory: String,
    /// The directory's place in the container, because a damaged card can repeat a name.
    directory_index: usize,
    entry: Ps2Entry,
    extents: Vec<Range<usize>>,
}

impl ArchiveFile {
    fn name(&self) -> &str {
        &self.entry.name
    }
}

/// A save directory and its files, whole, for copying to another container.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Ps2Directory {
    pub(super) entry: Ps2Entry,
    pub(super) files: Vec<(Ps2Entry, Vec<u8>)>,
}

pub(super) fn parse(bytes: &[u8], selected_game: Option<&str>) -> Option<Ps2Save> {
    let (layout, ecc, files) = read_container(bytes)?;
    debug!(
        ?layout,
        files = files.len(),
        "read a PlayStation 2 save container"
    );
    select_save(layout, ecc, files, selected_game)
}

/// Splits a game selection into the game id and the optional `@<directory>` suffix naming one
/// slot directory of a memory card.
pub(super) fn split_selection(selection: &str) -> (&str, Option<&str>) {
    match selection.split_once('@') {
        Some((game, directory)) => (game, Some(directory)),
        None => (selection, None),
    }
}

/// The catalog games that have a complete save file in a PlayStation 2 container, each with the
/// directories holding one, in file order.
pub(super) fn games_in(bytes: &[u8]) -> Vec<(&'static str, Vec<String>)> {
    let Some((_, _, files)) = read_container(bytes) else {
        return Vec::new();
    };
    let mut games: Vec<(&'static str, Vec<String>)> = Vec::new();
    for file in &files {
        let rows = SAVE_FILES
            .iter()
            .filter(|row| row.matches(&file.directory, file.name()))
            .filter(|row| joined_extents(&files, file, row).is_some());
        for row in rows {
            let position = games.iter().position(|(game, _)| *game == row.game);
            let (_, directories) = match position {
                Some(index) => &mut games[index],
                None => {
                    games.push((row.game, Vec::new()));
                    games.last_mut().expect("just pushed")
                }
            };
            if !directories.contains(&file.directory) {
                directories.push(file.directory.clone());
            }
        }
    }
    games
}

/// Whether `bytes` open like a PlayStation 2 container, damaged or not.
pub(super) fn is_container(bytes: &[u8]) -> bool {
    is_memory_card(bytes) || is_psu(bytes) || is_ps2_psv(bytes)
}

/// Every save directory of a PlayStation 2 container, with the bytes of its files. `None` when a
/// file is missing or cut, so that a conversion never drops one.
pub(super) fn read_directories(bytes: &[u8]) -> Option<Vec<Ps2Directory>> {
    let (layout, _, entries, files) = read_archive(bytes)?;
    // The files of a sound container never overlap, so more data than the container is damage.
    let total = files
        .iter()
        .flat_map(|file| &file.extents)
        .try_fold(0usize, |total, extent| total.checked_add(extent.len()))?;
    if total > bytes.len() {
        debug!(total, "the files of a PlayStation 2 container overlap");
        return None;
    }
    let mut directories: Vec<Ps2Directory> = entries
        .into_iter()
        .map(|entry| Ps2Directory {
            entry,
            files: Vec::new(),
        })
        .collect();
    for file in files {
        let data = file
            .extents
            .iter()
            .flat_map(|extent| bytes[extent.clone()].iter().copied())
            .collect();
        directories
            .get_mut(file.directory_index)?
            .files
            .push((file.entry, data));
    }
    // A directory counts its `.` and `..` entries too.
    let is_whole = |directory: &Ps2Directory| directory.entry.length == directory.files.len() + 2;
    if layout == Ps2Layout::Psu && !directories.iter().all(is_whole) {
        debug!("a .psu holds fewer or more files than its directory counts");
        return None;
    }
    Some(directories)
}

/// How many files a PlayStation 2 `.psv` says it holds. `None` for any other container.
pub(super) fn psv_file_count(bytes: &[u8]) -> Option<usize> {
    if !is_ps2_psv(bytes) {
        return None;
    }
    Some(u32_at(bytes, PSV_COUNT_OFFSET)? as usize)
}

/// The directories of a memory card holding a complete save of `game`, or `None` when the bytes
/// are not a memory card.
pub(super) fn card_directories(bytes: &[u8], game: &str) -> Option<Vec<String>> {
    if !is_memory_card(bytes) {
        return None;
    }
    let directories = games_in(bytes)
        .into_iter()
        .find(|(candidate, _)| *candidate == game)
        .map(|(_, directories)| directories);
    Some(directories.unwrap_or_default())
}

type Archive = (Ps2Layout, bool, Vec<Ps2Entry>, Vec<ArchiveFile>);

fn read_container(bytes: &[u8]) -> Option<(Ps2Layout, bool, Vec<ArchiveFile>)> {
    let (layout, ecc, _, files) = read_archive(bytes)?;
    Some((layout, ecc, files))
}

/// The layout, whether pages carry ECC, the save directories, and all of their files.
fn read_archive(bytes: &[u8]) -> Option<Archive> {
    if is_memory_card(bytes) {
        let (ecc, directories, files) = read_memory_card(bytes)?;
        Some((Ps2Layout::MemoryCard, ecc, directories, files))
    } else if is_psu(bytes) {
        let (directory, files) = read_psu(bytes)?;
        Some((Ps2Layout::Psu, false, vec![directory], files))
    } else if is_ps2_psv(bytes) {
        let (directory, files) = read_psv(bytes)?;
        Some((Ps2Layout::Psv, false, vec![directory], files))
    } else {
        None
    }
}

fn select_save(
    layout: Ps2Layout,
    ecc: bool,
    files: Vec<ArchiveFile>,
    selected_game: Option<&str>,
) -> Option<Ps2Save> {
    let (selected_game, selected_directory) = selected_game.map_or((None, None), |selection| {
        let (game, directory) = split_selection(selection);
        (Some(game), directory)
    });
    let wanted = |row: &&Ps2SaveFile| selected_game.is_none_or(|game| row.game == game);
    let matching = |file: &ArchiveFile| {
        SAVE_FILES
            .iter()
            .filter(wanted)
            .find(|row| row.matches(&file.directory, file.name()))
    };
    let mut hits = files.iter().filter_map(|file| {
        if selected_directory.is_some_and(|directory| file.directory != directory) {
            return None;
        }
        let row = matching(file)?;
        let extents = joined_extents(&files, file, row)?;
        Some((file, row, extents))
    });
    let (file, row, extents) = hits.next()?;
    let others: Vec<&str> = hits
        .filter(|(_, other, _)| other.game == row.game)
        .map(|(other, _, _)| other.directory.as_str())
        .collect();
    let mut warnings = Vec::new();
    if !others.is_empty() {
        let (noun, untouched) = if others.len() == 1 {
            ("save", "the other is untouched")
        } else {
            ("saves", "the others are untouched")
        };
        warnings.push(format!(
            "the file holds {} other {noun} of this game; only \"{}\" is edited and {untouched} (select \"{}@<directory>\" to edit another)",
            others.len(),
            file.directory,
            row.game
        ));
    }
    debug!(game = row.game, directory = %file.directory, file = file.name(), "selected the PlayStation 2 game save");
    Some(Ps2Save {
        layout,
        extents,
        ecc,
        warnings,
    })
}

/// The extents of `file` followed by those of the row's later files in the same directory, or `None`
/// when one of them is missing.
fn joined_extents(
    files: &[ArchiveFile],
    file: &ArchiveFile,
    row: &Ps2SaveFile,
) -> Option<Vec<Range<usize>>> {
    let mut extents = file.extents.clone();
    for name in row.then {
        let next = files.iter().find(|other| {
            other.directory == file.directory && name.is(other.name(), &file.directory)
        })?;
        extents.extend(next.extents.iter().cloned());
    }
    Some(extents)
}

impl Ps2Save {
    pub(super) fn len(&self) -> usize {
        self.extents.iter().map(Range::len).sum()
    }

    pub(super) fn start(&self) -> usize {
        self.extents.first().map_or(0, |extent| extent.start)
    }

    pub(super) fn read(&self, outer: &[u8]) -> Vec<u8> {
        let mut data = Vec::with_capacity(self.len());
        for extent in &self.extents {
            data.extend_from_slice(&outer[extent.clone()]);
        }
        data
    }

    /// Copies `data` (the same length as the save file) into `outer` and, on a card with
    /// ECC, recomputes the ECC of each page whose data changed.
    pub(super) fn write(&self, outer: &mut [u8], data: &[u8]) {
        let mut cursor = 0;
        for extent in &self.extents {
            let part = &data[cursor..cursor + extent.len()];
            cursor += extent.len();
            if outer[extent.clone()] == *part {
                continue;
            }
            outer[extent.clone()].copy_from_slice(part);
            if self.ecc {
                let page = extent.start..extent.start + PAGE_SIZE;
                trace!(page_start = page.start, "recomputed PlayStation 2 page ECC");
                let trailer = page_ecc(&outer[page.clone()]);
                outer[page.end..page.end + ECC_TRAILER_SIZE].copy_from_slice(&trailer);
            }
        }
    }
}

// ECC: three bytes per 128-byte chunk (column parity, then two line parities), four
// chunks per page, followed by four zero bytes.
pub(super) fn page_ecc(page: &[u8]) -> [u8; ECC_TRAILER_SIZE] {
    let mut trailer = [0u8; ECC_TRAILER_SIZE];
    for (index, chunk) in page.chunks(ECC_CHUNK_SIZE).enumerate() {
        trailer[index * ECC_CHUNK_BYTES..][..ECC_CHUNK_BYTES].copy_from_slice(&chunk_ecc(chunk));
    }
    trailer
}

fn chunk_ecc(chunk: &[u8]) -> [u8; ECC_CHUNK_BYTES] {
    const COLUMN_MASKS: [u8; 7] = [0x55, 0x33, 0x0f, 0x00, 0xaa, 0xcc, 0xf0];
    let mut column = 0x77u8;
    let mut line0 = 0x7fi32;
    let mut line1 = 0x7fi32;
    for (index, &byte) in chunk.iter().enumerate() {
        let mut mask = 0u8;
        for (bit, column_mask) in COLUMN_MASKS.iter().enumerate() {
            mask |= (((byte & column_mask).count_ones() & 1) as u8) << bit;
        }
        column ^= mask;
        if byte.count_ones() & 1 == 1 {
            line0 ^= !(index as i32);
            line1 ^= index as i32;
        }
    }
    [column, (line0 & 0x7f) as u8, line1 as u8]
}

pub(super) fn u16_at(bytes: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_le_bytes(
        bytes.get(offset..offset + 2)?.try_into().ok()?,
    ))
}

pub(super) fn u32_at(bytes: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_le_bytes(
        bytes.get(offset..offset + 4)?.try_into().ok()?,
    ))
}

/// A name with one character for each byte, so that [`Ps2Entry::to_page`] writes the same bytes back
/// for a name in any encoding.
pub(super) fn name_at(bytes: &[u8], offset: usize) -> Option<String> {
    let raw = bytes.get(offset..offset + MAX_NAME_SIZE)?;
    let end = raw.iter().position(|&byte| byte == 0).unwrap_or(raw.len());
    Some(raw[..end].iter().map(|byte| char::from(*byte)).collect())
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Ps2Entry {
    pub(super) mode: u16,
    pub(super) length: usize,
    pub(super) created: [u8; TIMESTAMP_SIZE],
    pub(super) modified: [u8; TIMESTAMP_SIZE],
    pub(super) start_cluster: usize,
    /// The attribute word a game or the browser keeps with the entry.
    pub(super) attributes: u32,
    pub(super) name: String,
}

impl Ps2Entry {
    // The same entry layout in a card page and a `.psu` header page.
    pub(super) fn read(page: &[u8]) -> Option<Self> {
        Some(Self {
            mode: u16_at(page, 0)?,
            length: u32_at(page, 4)? as usize,
            created: timestamp_at(page, 8)?,
            start_cluster: u32_at(page, 0x10)? as usize,
            modified: timestamp_at(page, 0x18)?,
            attributes: u32_at(page, 0x20)?,
            name: name_at(page, 0x40)?,
        })
    }

    /// A card page or `.psu` header page holding this entry. `parent_index` is its place in the
    /// parent directory, which only a `.` entry stores.
    pub(super) fn to_page(&self, parent_index: u32) -> [u8; PAGE_SIZE] {
        let mut page = [0u8; PAGE_SIZE];
        page[..2].copy_from_slice(&self.mode.to_le_bytes());
        page[4..8].copy_from_slice(&(self.length as u32).to_le_bytes());
        page[8..0x10].copy_from_slice(&self.created);
        page[0x10..0x14].copy_from_slice(&(self.start_cluster as u32).to_le_bytes());
        page[0x14..0x18].copy_from_slice(&parent_index.to_le_bytes());
        page[0x18..0x20].copy_from_slice(&self.modified);
        page[0x20..0x24].copy_from_slice(&self.attributes.to_le_bytes());
        let name = self.name.chars().filter_map(|c| u8::try_from(c).ok());
        for (slot, byte) in page[0x40..][..MAX_NAME_SIZE].iter_mut().zip(name) {
            *slot = byte;
        }
        page
    }

    pub(super) fn exists(&self) -> bool {
        self.mode & ENTRY_EXISTS != 0
    }
}

fn timestamp_at(bytes: &[u8], offset: usize) -> Option<[u8; TIMESTAMP_SIZE]> {
    bytes.get(offset..offset + TIMESTAMP_SIZE)?.try_into().ok()
}

pub(super) fn is_memory_card(bytes: &[u8]) -> bool {
    bytes.starts_with(MEMORY_CARD_MAGIC)
        && (bytes.len() == MEMORY_CARD_ECC_SIZE || bytes.len() == MEMORY_CARD_RAW_SIZE)
}

struct Card<'a> {
    bytes: &'a [u8],
    ecc: bool,
    clusters: usize,
    alloc_offset: usize,
}

impl Card<'_> {
    fn raw_page(&self) -> usize {
        PAGE_SIZE + if self.ecc { ECC_TRAILER_SIZE } else { 0 }
    }

    /// Byte offset of page `page` of absolute cluster `cluster`.
    fn page_offset(&self, cluster: usize, page: usize) -> Option<usize> {
        (cluster < self.clusters && page < PAGES_PER_CLUSTER)
            .then(|| (cluster * PAGES_PER_CLUSTER + page) * self.raw_page())
    }

    fn cluster_u32(&self, cluster: usize, index: usize) -> Option<u32> {
        let page = index * 4 / PAGE_SIZE;
        let offset = self.page_offset(cluster, page)? + index * 4 % PAGE_SIZE;
        u32_at(self.bytes, offset)
    }
}

fn read_memory_card(bytes: &[u8]) -> Option<(bool, Vec<Ps2Entry>, Vec<ArchiveFile>)> {
    let ecc = bytes[0x151] & CARD_FLAG_ECC != 0;
    let clusters = u32_at(bytes, 0x30)? as usize;
    let card = Card {
        bytes,
        ecc,
        clusters,
        alloc_offset: u32_at(bytes, 0x34)? as usize,
    };
    let page_size = u16_at(bytes, 0x28)? as usize;
    let pages_per_cluster = u16_at(bytes, 0x2a)? as usize;
    let expected = clusters
        .checked_mul(PAGES_PER_CLUSTER)?
        .checked_mul(card.raw_page())?;
    if page_size != PAGE_SIZE || pages_per_cluster != PAGES_PER_CLUSTER || expected != bytes.len() {
        debug!(
            page_size,
            pages_per_cluster, clusters, ecc, "unsupported PlayStation 2 memory card geometry"
        );
        return None;
    }
    let ifc = u32_at(bytes, 0x50)? as usize;
    let root = u32_at(bytes, 0x3c)? as usize;
    let alloc_end = u32_at(bytes, 0x38)? as usize;
    if card.alloc_offset.checked_add(alloc_end)? > clusters {
        return None;
    }
    // Only the first indirect FAT cluster is read; it covers 256 FAT clusters.
    let fat = Fat::read(&card, ifc, alloc_end)?;
    let mut directories = Vec::new();
    let mut files = Vec::new();
    // Every cluster belongs to one file or directory on a valid card, so the entries and the
    // files together cannot have more pages than the card. A crafted card whose files or
    // directories share one chain exceeds this.
    let mut unclaimed_pages = clusters * PAGES_PER_CLUSTER;
    for top in read_directory(&card, &fat, root, None)? {
        if top.mode & ENTRY_DIRECTORY == 0 {
            continue;
        }
        for entry in read_directory(&card, &fat, top.start_cluster, Some(top.length))? {
            if entry.mode & ENTRY_FILE == 0 {
                continue;
            }
            let extents = file_extents(&card, &fat, entry.start_cluster, entry.length)?;
            unclaimed_pages = unclaimed_pages.checked_sub(extents.len() + 1)?;
            files.push(ArchiveFile {
                directory: top.name.clone(),
                directory_index: directories.len(),
                entry,
                extents,
            });
        }
        directories.push(top);
    }
    Some((ecc, directories, files))
}

struct Fat {
    entries: Vec<u32>,
}

impl Fat {
    fn read(card: &Card, ifc_cluster: usize, allocatable: usize) -> Option<Self> {
        let entries_per_cluster = PAGE_SIZE * PAGES_PER_CLUSTER / 4;
        let fat_clusters = allocatable.div_ceil(entries_per_cluster);
        let mut entries = Vec::with_capacity(allocatable);
        for fat_index in 0..fat_clusters {
            let fat_cluster = card.cluster_u32(ifc_cluster, fat_index)? as usize;
            for index in 0..entries_per_cluster.min(allocatable - entries.len()) {
                entries.push(card.cluster_u32(fat_cluster, index)?);
            }
        }
        Some(Self { entries })
    }

    fn next(&self, cluster: usize) -> Option<Option<usize>> {
        let entry = *self.entries.get(cluster)?;
        let next = entry & FAT_ENTRY_END;
        let allocated = entry & FAT_ENTRY_ALLOCATED != 0;
        Some((allocated && next != FAT_ENTRY_END).then_some(next as usize))
    }

    /// The clusters of a chain from `start`. `None` on a loop or an out-of-range link.
    fn chain(&self, start: usize) -> Option<Vec<usize>> {
        let mut seen = HashSet::new();
        let mut chain = Vec::new();
        let mut cluster = Some(start);
        while let Some(current) = cluster {
            if !seen.insert(current) {
                return None;
            }
            chain.push(current);
            cluster = self.next(current)?;
        }
        Some(chain)
    }
}

fn read_directory(
    card: &Card,
    fat: &Fat,
    start_cluster: usize,
    declared_length: Option<usize>,
) -> Option<Vec<Ps2Entry>> {
    let chain = fat.chain(start_cluster)?;
    let capacity = chain.len() * PAGES_PER_CLUSTER;
    let page_entry = |index: usize| {
        let offset = card.page_offset(
            card.alloc_offset + chain[index / PAGES_PER_CLUSTER],
            index % PAGES_PER_CLUSTER,
        )?;
        Ps2Entry::read(card.bytes.get(offset..offset + PAGE_SIZE)?)
    };
    // The count lives in the entry that points at the directory, or in its `.` entry
    // for the root.
    let length = match declared_length {
        Some(length) => length,
        None => page_entry(0)?.length,
    };
    if length > capacity {
        return None;
    }
    (0..length)
        .map(page_entry)
        .filter(|entry| {
            entry
                .as_ref()
                .is_none_or(|entry| entry.exists() && entry.name != "." && entry.name != "..")
        })
        .collect()
}

fn file_extents(card: &Card, fat: &Fat, start: usize, size: usize) -> Option<Vec<Range<usize>>> {
    let mut extents = Vec::new();
    let mut remaining = size;
    if size == 0 {
        return Some(extents);
    }
    for cluster in fat.chain(start)? {
        for page in 0..PAGES_PER_CLUSTER {
            let offset = card.page_offset(card.alloc_offset + cluster, page)?;
            let take = remaining.min(PAGE_SIZE);
            extents.push(offset..offset + take);
            remaining -= take;
            if remaining == 0 {
                return Some(extents);
            }
        }
    }
    None
}

// `.psu`: one 512-byte header page per entry (the directory, then `.`, `..`, and each file).
// A file header is followed by its data, padded to a 512-byte page. Zero pages between
// entries keep file data 1 KiB aligned and are skipped.
fn is_psu(bytes: &[u8]) -> bool {
    let directory = Ps2Entry::read(bytes);
    bytes.get(PAGE_SIZE..PAGE_SIZE + 4) == Some(&[0x27, 0x84, 0, 0])
        && bytes.get(PAGE_SIZE + 0x40..PAGE_SIZE + 0x44) == Some(&[0x2e, 0, 0, 0])
        && directory.is_some_and(|entry| entry.mode & ENTRY_DIRECTORY != 0)
}

fn read_psu(bytes: &[u8]) -> Option<(Ps2Entry, Vec<ArchiveFile>)> {
    let directory = Ps2Entry::read(bytes)?;
    let mut files = Vec::new();
    let mut page = PSU_HEADER_PAGES;
    while let Some(entry) = bytes.get(page * PAGE_SIZE..).and_then(Ps2Entry::read) {
        page += 1;
        if entry.mode & ENTRY_FILE == 0 || !entry.exists() {
            continue;
        }
        let start = page * PAGE_SIZE;
        let is_whole = start
            .checked_add(entry.length)
            .is_some_and(|end| end <= bytes.len());
        if !is_whole {
            break;
        }
        page += entry.length.div_ceil(PAGE_SIZE);
        files.push(ArchiveFile {
            directory: directory.name.clone(),
            directory_index: 0,
            extents: std::iter::once(start..start + entry.length).collect(),
            entry,
        });
    }
    Some((directory, files))
}

fn is_ps2_psv(bytes: &[u8]) -> bool {
    bytes.starts_with(PSV_MAGIC) && u32_at(bytes, PSV_SAVE_TYPE_OFFSET) == Some(PSV_SAVE_TYPE_PS2)
}

// `.psv`: a header, a directory entry, then 0x38-byte entries; each file entry is followed by
// the absolute offset of its data.
fn read_psv(bytes: &[u8]) -> Option<(Ps2Entry, Vec<ArchiveFile>)> {
    let count = u32_at(bytes, PSV_COUNT_OFFSET)? as usize;
    let mut offset = PSV_ENTRIES_OFFSET;
    let mut directory: Option<Ps2Entry> = None;
    let mut files = Vec::new();
    for _ in 0..=count {
        let page = bytes.get(offset..offset + PSV_ENTRY_SIZE)?;
        let entry = Ps2Entry {
            created: timestamp_at(page, 0)?,
            modified: timestamp_at(page, 8)?,
            length: u32_at(page, 0x10)? as usize,
            mode: u16_at(page, 0x14)?,
            start_cluster: 0,
            attributes: 0,
            name: name_at(page, 0x18)?,
        };
        offset += PSV_ENTRY_SIZE;
        let Some(directory) = &directory else {
            directory = Some(entry);
            continue;
        };
        if entry.exists() && entry.mode & ENTRY_FILE != 0 {
            let start = u32_at(bytes, offset)? as usize;
            offset += 4;
            let end = start
                .checked_add(entry.length)
                .filter(|&end| end <= bytes.len())?;
            files.push(ArchiveFile {
                directory: directory.name.clone(),
                directory_index: 0,
                entry,
                extents: std::iter::once(start..end).collect(),
            });
        }
    }
    Some((directory?, files))
}
