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

fn card(ecc: bool, directories: &[(&str, Files)]) -> Vec<u8> {
    let raw_page = 512 + if ecc { 16 } else { 0 };
    let mut bytes = vec![0u8; CLUSTERS * 2 * raw_page];
    let mut fat = vec![0x7fff_ffffu32; CLUSTERS];
    let mut next_cluster = 0usize;
    let mut allocate = |clusters: usize, fat: &mut Vec<u32>| {
        let start = next_cluster;
        for offset in 0..clusters {
            fat[start + offset] = if offset + 1 == clusters {
                0xffff_ffff
            } else {
                0x8000_0000 | (start + offset + 1) as u32
            };
        }
        next_cluster += clusters;
        start
    };
    let mut pages: Vec<(usize, usize, Vec<u8>)> = Vec::new();
    let root_entries = 2 + directories.len();
    let root = allocate(root_entries.div_ceil(2), &mut fat);
    let mut root_pages = vec![
        entry_page(0x8427, root_entries, 0, "."),
        entry_page(0xa426, 0, 0, ".."),
    ];
    for (name, files) in directories {
        let entries = 2 + files.len();
        let start = allocate(entries.div_ceil(2), &mut fat);
        root_pages.push(entry_page(0x8427, entries, start, name));
        let mut dir_pages = vec![
            entry_page(0x8427, 0, 0, "."),
            entry_page(0xa426, 0, 0, ".."),
        ];
        for (file, data) in files {
            let data_start = allocate(data.len().div_ceil(1024), &mut fat);
            dir_pages.push(entry_page(0x8497, data.len(), data_start, file));
            for (index, chunk) in data.chunks(512).enumerate() {
                let mut page = chunk.to_vec();
                page.resize(512, 0);
                pages.push((data_start + index / 2, index % 2, page));
            }
        }
        for (index, page) in dir_pages.into_iter().enumerate() {
            pages.push((start + index / 2, index % 2, page));
        }
    }
    for (index, page) in root_pages.into_iter().enumerate() {
        pages.push((root + index / 2, index % 2, page));
    }
    let put = |bytes: &mut Vec<u8>, cluster: usize, page: usize, data: &[u8]| {
        let offset = (cluster * 2 + page) * raw_page;
        bytes[offset..offset + 512].copy_from_slice(data);
        if ecc {
            let trailer = ecc_trailer(data);
            bytes[offset + 512..offset + 528].copy_from_slice(&trailer);
        }
    };
    for (cluster, page, data) in pages {
        put(&mut bytes, ALLOC_OFFSET + cluster, page, &data);
    }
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
    put(&mut bytes, 0, 0, &superblock);
    let fat_clusters = CLUSTERS / 256;
    let mut ifc = vec![0u8; 512];
    for index in 0..fat_clusters.min(128) {
        ifc[index * 4..index * 4 + 4].copy_from_slice(&((FAT_FIRST + index) as u32).to_le_bytes());
    }
    let mut ifc_second = vec![0u8; 512];
    for index in 128..fat_clusters {
        ifc_second[(index - 128) * 4..(index - 128) * 4 + 4]
            .copy_from_slice(&((FAT_FIRST + index) as u32).to_le_bytes());
    }
    put(&mut bytes, IFC_CLUSTER, 0, &ifc);
    put(&mut bytes, IFC_CLUSTER, 1, &ifc_second);
    for (index, entry) in fat.iter().enumerate() {
        let cluster = FAT_FIRST + index / 256;
        let within = index % 256;
        let offset = (cluster * 2 + within / 128) * raw_page + within % 128 * 4;
        bytes[offset..offset + 4].copy_from_slice(&entry.to_le_bytes());
    }
    if ecc {
        for cluster in FAT_FIRST..FAT_FIRST + fat_clusters {
            for page in 0..2 {
                let offset = (cluster * 2 + page) * raw_page;
                let trailer = ecc_trailer(&bytes[offset..offset + 512]);
                bytes[offset + 512..offset + 528].copy_from_slice(&trailer);
            }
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

/// The directory of the real Game Tools Collection saves, from `GTC_SAVES_DIR` or the
/// repository's scratch checkout. `None` when it is not present.
pub fn saves_dir() -> Option<PathBuf> {
    const DEFAULT: &str = ".cache/agents/scratch/save-expand/gtc/repo/tests/saves";
    if let Some(dir) = std::env::var_os("GTC_SAVES_DIR") {
        return Some(PathBuf::from(dir)).filter(|dir| dir.is_dir());
    }
    // Linked worktrees sit several levels below the checkout that holds the cache.
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .map(|ancestor| ancestor.join(DEFAULT))
        .find(|dir| dir.is_dir())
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
