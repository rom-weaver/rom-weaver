//! Builders for PlayStation 2 containers and access to the real Game Tools Collection saves.

use std::path::{Path, PathBuf};

use super::SaveContainerKind;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Container {
    CardEcc,
    CardRaw,
    Psu,
    Psv,
}

impl Container {
    pub const ALL: [Self; 4] = [Self::CardEcc, Self::CardRaw, Self::Psu, Self::Psv];

    pub fn kind(self) -> SaveContainerKind {
        match self {
            Self::CardEcc | Self::CardRaw => SaveContainerKind::Ps2MemoryCard,
            Self::Psu => SaveContainerKind::Ps2Psu,
            Self::Psv => SaveContainerKind::Ps3Psv,
        }
    }
}

type Files = Vec<(&'static str, Vec<u8>)>;

pub fn build(container: Container, directories: &[(&str, Files)]) -> Vec<u8> {
    match container {
        Container::CardEcc => card(true, directories),
        Container::CardRaw => card(false, directories),
        Container::Psu => psu(&directories[0]),
        Container::Psv => psv(&directories[0]),
    }
}

fn entry_page(mode: u16, length: usize, start: usize, name: &str) -> Vec<u8> {
    let mut page = vec![0u8; 512];
    page[..2].copy_from_slice(&mode.to_le_bytes());
    page[4..8].copy_from_slice(&(length as u32).to_le_bytes());
    page[0x10..0x14].copy_from_slice(&(start as u32).to_le_bytes());
    page[0x40..0x40 + name.len()].copy_from_slice(name.as_bytes());
    page
}

const CLUSTERS: usize = 8192;
const ALLOC_OFFSET: usize = 41;
const IFC_CLUSTER: usize = 8;
const FAT_FIRST: usize = 9;

/// A page of an allocatable cluster: the cluster, the page within it, and the 512 data bytes.
type ClusterPage = (usize, usize, Vec<u8>);

/// The FAT and the pages of the root directory, the save directories, and their files.
#[derive(Default)]
struct Layout {
    fat: Vec<u32>,
    next_cluster: usize,
    pages: Vec<ClusterPage>,
}

impl Layout {
    fn new() -> Self {
        Self {
            fat: vec![0x7fff_ffff; CLUSTERS],
            ..Self::default()
        }
    }

    /// Chains `clusters` clusters in the FAT and returns the first.
    fn allocate(&mut self, clusters: usize) -> usize {
        let start = self.next_cluster;
        for offset in 0..clusters {
            self.fat[start + offset] = if offset + 1 == clusters {
                0xffff_ffff
            } else {
                0x8000_0000 | (start + offset + 1) as u32
            };
        }
        self.next_cluster += clusters;
        start
    }

    /// Puts each page of `pages` into consecutive pages of the chain starting at `start`.
    fn place(&mut self, start: usize, pages: Vec<Vec<u8>>) {
        for (index, page) in pages.into_iter().enumerate() {
            self.pages.push((start + index / 2, index % 2, page));
        }
    }

    fn add_file(&mut self, file: &str, data: &[u8]) -> Vec<u8> {
        let data_start = self.allocate(data.len().div_ceil(1024));
        let pages = data
            .chunks(512)
            .map(|chunk| {
                let mut page = chunk.to_vec();
                page.resize(512, 0);
                page
            })
            .collect();
        self.place(data_start, pages);
        entry_page(0x8497, data.len(), data_start, file)
    }

    /// Adds the directory's files and its own entry pages, and returns its root entry.
    fn add_directory(&mut self, name: &str, files: &Files) -> Vec<u8> {
        let entries = 2 + files.len();
        let start = self.allocate(entries.div_ceil(2));
        let mut pages = dot_entries();
        for (file, data) in files {
            pages.push(self.add_file(file, data));
        }
        self.place(start, pages);
        entry_page(0x8427, entries, start, name)
    }
}

fn dot_entries() -> Vec<Vec<u8>> {
    vec![
        entry_page(0x8427, 0, 0, "."),
        entry_page(0xa426, 0, 0, ".."),
    ]
}

fn layout(directories: &[(&str, Files)]) -> Layout {
    let mut layout = Layout::new();
    let root_entries = 2 + directories.len();
    let root = layout.allocate(root_entries.div_ceil(2));
    let mut root_pages = vec![
        entry_page(0x8427, root_entries, 0, "."),
        entry_page(0xa426, 0, 0, ".."),
    ];
    for (name, files) in directories {
        root_pages.push(layout.add_directory(name, files));
    }
    layout.place(root, root_pages);
    layout
}

fn superblock(ecc: bool) -> Vec<u8> {
    let mut superblock = vec![0u8; 512];
    superblock[..28].copy_from_slice(b"Sony PS2 Memory Card Format ");
    superblock[0x28..0x2a].copy_from_slice(&512u16.to_le_bytes());
    superblock[0x2a..0x2c].copy_from_slice(&2u16.to_le_bytes());
    superblock[0x2c..0x2e].copy_from_slice(&16u16.to_le_bytes());
    superblock[0x30..0x34].copy_from_slice(&(CLUSTERS as u32).to_le_bytes());
    superblock[0x34..0x38].copy_from_slice(&(ALLOC_OFFSET as u32).to_le_bytes());
    superblock[0x38..0x3c].copy_from_slice(&8135u32.to_le_bytes());
    superblock[0x50..0x54].copy_from_slice(&(IFC_CLUSTER as u32).to_le_bytes());
    superblock[0x150] = 2;
    superblock[0x151] = 0x2a | u8::from(ecc);
    superblock
}

/// The two pages of the indirect FAT cluster: the FAT clusters' numbers, 128 per page.
fn indirect_fat() -> [Vec<u8>; 2] {
    let mut pages = [vec![0u8; 512], vec![0u8; 512]];
    for index in 0..CLUSTERS / 256 {
        let page = &mut pages[index / 128];
        let slot = index % 128 * 4;
        page[slot..slot + 4].copy_from_slice(&((FAT_FIRST + index) as u32).to_le_bytes());
    }
    pages
}

fn card(ecc: bool, directories: &[(&str, Files)]) -> Vec<u8> {
    let raw_page = 512 + if ecc { 16 } else { 0 };
    let mut bytes = vec![0u8; CLUSTERS * 2 * raw_page];
    let put = |bytes: &mut Vec<u8>, cluster: usize, page: usize, data: &[u8]| {
        let offset = (cluster * 2 + page) * raw_page;
        bytes[offset..offset + 512].copy_from_slice(data);
        if ecc {
            bytes[offset + 512..offset + 528].copy_from_slice(&ecc_trailer(data));
        }
    };
    let layout = layout(directories);
    for (cluster, page, data) in &layout.pages {
        put(&mut bytes, ALLOC_OFFSET + cluster, *page, data);
    }
    put(&mut bytes, 0, 0, &superblock(ecc));
    let [first, second] = indirect_fat();
    put(&mut bytes, IFC_CLUSTER, 0, &first);
    put(&mut bytes, IFC_CLUSTER, 1, &second);
    let fat_clusters = CLUSTERS / 256;
    for (index, entry) in layout.fat.iter().enumerate() {
        let cluster = FAT_FIRST + index / 256;
        let within = index % 256;
        let offset = (cluster * 2 + within / 128) * raw_page + within % 128 * 4;
        bytes[offset..offset + 4].copy_from_slice(&entry.to_le_bytes());
    }
    if ecc {
        for page in FAT_FIRST * 2..(FAT_FIRST + fat_clusters) * 2 {
            let offset = page * raw_page;
            let trailer = ecc_trailer(&bytes[offset..offset + 512]);
            bytes[offset + 512..offset + 528].copy_from_slice(&trailer);
        }
    }
    bytes
}

/// Offset of the FAT entry of allocatable `cluster` in an ECC card built by `card`.
pub fn fat_entry_offset(card: &[u8], cluster: usize) -> usize {
    assert_eq!(card.len(), CLUSTERS * 2 * 528);
    let fat_cluster = FAT_FIRST + cluster / 256;
    let within = cluster % 256;
    (fat_cluster * 2 + within / 128) * 528 + within % 128 * 4
}

// Independent of the library's own ECC code: mymc's `ecc_calculate` over 128-byte chunks.
// https://github.com/ps2dev/mymc/blob/db5d9e1c141cbbc4ba4e374f73a0518a8d75b7ef/ps2mc_ecc.py
fn ecc_trailer(page: &[u8]) -> [u8; 16] {
    let mut trailer = [0u8; 16];
    for (chunk_index, chunk) in page.chunks(128).enumerate() {
        let (mut column, mut line_0, mut line_1) = (0x77u32, 0x7fu32, 0x7fu32);
        for (index, &byte) in chunk.iter().enumerate() {
            let mut mask = 0u32;
            for (bit, column_mask) in [0x55u8, 0x33, 0x0f, 0x00, 0xaa, 0xcc, 0xf0]
                .iter()
                .enumerate()
            {
                mask |= ((byte & column_mask).count_ones() & 1) << bit;
            }
            column ^= mask;
            if byte.count_ones() & 1 == 1 {
                line_0 ^= !(index as u32);
                line_1 ^= index as u32;
            }
        }
        trailer[chunk_index * 3] = column as u8;
        trailer[chunk_index * 3 + 1] = (line_0 & 0x7f) as u8;
        trailer[chunk_index * 3 + 2] = line_1 as u8;
    }
    trailer
}

fn name_field(name: &str) -> [u8; 0x20] {
    let mut field = [0u8; 0x20];
    field[..name.len()].copy_from_slice(name.as_bytes());
    field
}

fn psu(directory: &(&str, Files)) -> Vec<u8> {
    let (name, files) = directory;
    let mut bytes = entry_page(0x8427, 2 + files.len(), 0, name);
    bytes.extend(entry_page(0x8427, 0, 0, "."));
    bytes.extend(entry_page(0x8427, 0, 0, ".."));
    for (file, data) in files {
        // File data starts 1 KiB aligned, so a zero page may precede the entry.
        if !(bytes.len() + 512).is_multiple_of(1024) {
            bytes.extend(vec![0u8; 512]);
        }
        bytes.extend(entry_page(0x8497, data.len(), 0, file));
        bytes.extend(data);
        bytes.resize(bytes.len().div_ceil(512) * 512, 0);
    }
    bytes
}

fn psv(directory: &(&str, Files)) -> Vec<u8> {
    let (name, files) = directory;
    let mut header = vec![0u8; 0x68];
    header[..4].copy_from_slice(b"\0VSP");
    header[0x3c..0x40].copy_from_slice(&2u32.to_le_bytes());
    header[0x64..0x68].copy_from_slice(&(files.len() as u32).to_le_bytes());
    let entry = |mode: u16, length: usize, name: &str| {
        let mut bytes = vec![0u8; 0x38];
        bytes[0x10..0x14].copy_from_slice(&(length as u32).to_le_bytes());
        bytes[0x14..0x16].copy_from_slice(&mode.to_le_bytes());
        bytes[0x18..0x38].copy_from_slice(&name_field(name));
        bytes
    };
    let mut table = entry(0x8427, 2 + files.len(), name);
    let data_start = 0x68 + 0x38 + files.len() * (0x38 + 4);
    let mut offset = data_start;
    let mut data: Vec<u8> = Vec::new();
    for (file, bytes) in files {
        table.extend(entry(0x8497, bytes.len(), file));
        table.extend((offset as u32).to_le_bytes());
        offset += bytes.len();
        data.extend(bytes);
    }
    header.extend(table);
    header.extend(data);
    header
}

/// The directory of the real Game Tools Collection saves, named by `GTC_SAVES_DIR`.
pub fn saves_dir() -> PathBuf {
    let dir = std::env::var_os("GTC_SAVES_DIR")
        .expect("GTC_SAVES_DIR must name the Game Tools Collection tests/saves directory");
    PathBuf::from(dir)
}

/// Every real PlayStation 2 `.ps2`, `.psu`, and `.psv` save in the Game Tools Collection folder
/// `template`.
pub fn real_saves(root: &Path, template: &str) -> Vec<PathBuf> {
    let Ok(listing) = std::fs::read_dir(root.join(template).join("playstation-2")) else {
        return Vec::new();
    };
    let mut found: Vec<PathBuf> = listing
        .flatten()
        .map(|file| file.path())
        .filter(|path| {
            path.extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| ["ps2", "psu", "psv"].contains(&extension))
        })
        .collect();
    found.sort();
    found
}
