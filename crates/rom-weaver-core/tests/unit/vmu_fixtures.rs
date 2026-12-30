//! A Dreamcast VMU image holding saves that the catalog games recognize.

const BLOCK: usize = 0x200;
const FAT: usize = 254 * BLOCK;
const DIRECTORY: usize = 253 * BLOCK;

/// A VMS file of `size` bytes: one icon-free header with its data filling the rest.
fn vms_file(size: usize) -> Vec<u8> {
    let mut file = vec![0; size];
    file[0x48..0x4c].copy_from_slice(&((size - 0x80) as u32).to_le_bytes());
    file
}

pub fn marvel() -> Vec<u8> {
    let mut file = vms_file(5 * BLOCK);
    file[..7].copy_from_slice(b"MVS.C2_");
    file[0x28c] = 5;
    let words: u32 = file[0x280..0x9a8]
        .chunks_exact(2)
        .map(|pair| u32::from(u16::from_le_bytes([pair[0], pair[1]])))
        .sum();
    let bytes: u32 = file[0x280..0x9a8].iter().copied().map(u32::from).sum();
    let sum = (words & 0xffff) | (bytes << 16);
    file[0x9a4..0x9a8].copy_from_slice(&sum.to_le_bytes());
    file
}

/// CRC-16/MCRF4XX, inverted, of one Sonic Adventure slot.
fn slot_crc(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_u16;
    for &byte in bytes {
        crc ^= u16::from(byte);
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0x8408 * (crc & 1));
        }
    }
    u32::from(!crc)
}

pub fn sonic() -> Vec<u8> {
    let mut file = vms_file(10 * BLOCK);
    file[0x10..0x30].copy_from_slice(b"SONIC ADVENTURE / Main Save File");
    for base in [0x480, 0x920, 0xdc0] {
        file[base + 4] = 1;
        file[base + 0x252] = 4;
        let crc = slot_crc(&file[base + 4..base + 0x4a0]);
        file[base..base + 4].copy_from_slice(&crc.to_le_bytes());
    }
    file
}

/// A card listing each `(name, file)`, with blocks allocated downward from 199.
pub fn card(files: &[(&[u8; 12], Vec<u8>)]) -> Vec<u8> {
    let mut first = 199;
    let placed: Vec<_> = files
        .iter()
        .map(|(name, file)| {
            let start = first;
            first -= file.len() / BLOCK;
            (*name, start, file.clone())
        })
        .collect();
    card_at(&placed)
}

/// A card listing each `(name, first block, file)`. A file runs downward from its first block.
pub fn card_at(files: &[(&[u8; 12], usize, Vec<u8>)]) -> Vec<u8> {
    let mut image = vec![0; 0x100 * BLOCK];
    let root = 255 * BLOCK;
    image[root..root + 16].fill(0x55);
    for (offset, value) in [(0x46, 254_u16), (0x48, 1), (0x4a, 253), (0x4c, 13)] {
        image[root + offset..root + offset + 2].copy_from_slice(&value.to_le_bytes());
    }
    for (index, (name, first, file)) in files.iter().enumerate() {
        let entry = DIRECTORY + index * 0x20;
        let count = file.len() / BLOCK;
        image[entry] = 0x33;
        image[entry + 2..entry + 4].copy_from_slice(&(*first as u16).to_le_bytes());
        image[entry + 4..entry + 16].copy_from_slice(*name);
        image[entry + 0x18..entry + 0x1a].copy_from_slice(&(count as u16).to_le_bytes());
        for (part, chunk) in file.chunks_exact(BLOCK).enumerate() {
            let block = first - part;
            image[block * BLOCK..(block + 1) * BLOCK].copy_from_slice(chunk);
            let next = if part + 1 == count {
                0xfffa
            } else {
                (block - 1) as u16
            };
            image[FAT + block * 2..FAT + block * 2 + 2].copy_from_slice(&next.to_le_bytes());
        }
    }
    image
}
