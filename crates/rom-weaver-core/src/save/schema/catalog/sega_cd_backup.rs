//! Sega CD backup RAM blocks and directory, shared by the games that save there.
//!
//! A directory at the volume's end names each file and its first 64-byte block. An encoded block
//! holds 32 data bytes with two CRCs and two layers of Reed-Solomon parity.
//!
//! Encoding, ported from Ian Karlsson's MIT-licensed buram (see `LICENSE-BURAM`):
//! <https://github.com/superctr/buram/blob/98c27a650be9c8f8e35271f44f5d127ba450edb6/buram.c>.

use crate::save::formats::is_sega_cd_backup_ram;
use crate::save::schema::crc16_ccitt;

pub(super) const BLOCK_SIZE: usize = 0x40;
pub(super) const DATA_SIZE: usize = 32;
const NAME_SIZE: usize = 11;
/// A directory entry's bytes before and after it is encoded.
const ENTRY_SIZE: usize = 16;
const ENCODED_ENTRY_SIZE: usize = 0x20;
/// The last block holds the volume name, the file count, and the signature.
const FOOTER_SIZE: usize = BLOCK_SIZE;
const FILE_COUNT_OFFSET: usize = 0x18;
/// The encoded CRC, data, and inverted CRC.
const RAW_SIZE: usize = DATA_SIZE + 4;

/// One directory entry.
#[derive(Clone, Copy)]
pub(super) struct File {
    pub(super) is_encoded: bool,
    /// Byte offset of the first block.
    pub(super) start: usize,
    pub(super) blocks: usize,
}

impl File {
    pub(super) fn length(self) -> usize {
        self.blocks * BLOCK_SIZE
    }
}

/// The file called `name`, when its blocks lie between the first block and the directory.
pub(super) fn find_file(volume: &[u8], name: &[u8; NAME_SIZE]) -> Option<File> {
    let footer = volume.len().checked_sub(FOOTER_SIZE)?;
    if !is_sega_cd_backup_ram(volume) {
        return None;
    }
    let count = footer + FILE_COUNT_OFFSET;
    let count = usize::from(u16::from_be_bytes([volume[count], volume[count + 1]]));
    let entry = (1..=count.min(footer / ENCODED_ENTRY_SIZE)).find_map(|number| {
        let entry = read_entry(volume, footer - number * ENCODED_ENTRY_SIZE)?;
        entry.starts_with(name).then_some(entry)
    })?;
    // Byte 11 marks an encoded file. Bytes 12 to 15 hold the start block and the block count.
    let word = |offset: usize| usize::from(u16::from_be_bytes([entry[offset], entry[offset + 1]]));
    let file = File {
        is_encoded: entry[11] != 0,
        start: word(12) * BLOCK_SIZE,
        blocks: word(14),
    };
    (file.start >= BLOCK_SIZE && file.start + file.length() <= footer).then_some(file)
}

// Each block half holds one directory entry.
fn read_entry(volume: &[u8], offset: usize) -> Option<[u8; ENTRY_SIZE]> {
    let block = offset - offset % BLOCK_SIZE;
    let data = decode_block(&volume[block..block + BLOCK_SIZE])?;
    let half = (offset - block) / ENCODED_ENTRY_SIZE * ENTRY_SIZE;
    data[half..half + ENTRY_SIZE].try_into().ok()
}

/// The data of an encoded block whose CRC matches. The data sits in the top six bits of the first
/// 48 bytes.
pub(super) fn decode_block(block: &[u8]) -> Option<[u8; DATA_SIZE]> {
    let mut raw = [0; RAW_SIZE];
    for (input, output) in block[..48].chunks_exact(4).zip(raw.chunks_exact_mut(3)) {
        let bits = input
            .iter()
            .fold(0u32, |bits, byte| bits << 6 | u32::from(byte >> 2));
        output.copy_from_slice(&bits.to_be_bytes()[1..]);
    }
    let data: [u8; DATA_SIZE] = raw[2..2 + DATA_SIZE].try_into().ok()?;
    let crc = crc16_ccitt(0, data);
    let stored = u16::from_be_bytes([raw[0], raw[1]]);
    let inverted = !u16::from_be_bytes([raw[RAW_SIZE - 2], raw[RAW_SIZE - 1]]);
    (crc == stored || crc == inverted).then_some(data)
}

/// A Galois field and the generator exponents of its two parity symbols.
struct ReedSolomon {
    reducer: u16,
    bits: u32,
    generator: [u16; 12],
}

/// Parity over 8-bit symbols.
const BYTE_CODE: ReedSolomon = ReedSolomon {
    reducer: 0x1d,
    bits: 8,
    generator: [87, 166, 113, 75, 198, 25, 167, 114, 76, 199, 26, 1],
};
/// Parity over 6-bit symbols.
const SIX_BIT_CODE: ReedSolomon = ReedSolomon {
    reducer: 3,
    bits: 6,
    generator: [20, 58, 56, 18, 26, 6, 59, 57, 19, 27, 7, 1],
};
/// Where each 6-bit codeword keeps its sixth data symbol.
const SIXTH_SYMBOL: [usize; 8] = [0x2d, 0x2e, 0x2f, 0x08, 0x11, 0x1a, 0x23, 0x2c];

impl ReedSolomon {
    // Multiplies `value` by the field element `exponent` times.
    fn scale(&self, value: u8, exponent: u16) -> u8 {
        let order = (1u16 << self.bits) - 1;
        (0..exponent % order).fold(value, |value, _| {
            let shifted = u16::from(value) << 1;
            let reduced = if shifted > order {
                shifted ^ self.reducer
            } else {
                shifted
            };
            (reduced & order) as u8
        })
    }

    fn parity(&self, data: [u8; 6]) -> [u8; 2] {
        let mut parity = [0; 2];
        for (index, value) in data.into_iter().enumerate() {
            parity[0] ^= self.scale(value, self.generator[index]);
            parity[1] ^= self.scale(value, self.generator[index + 6]);
        }
        parity
    }
}

/// Encodes 32 data bytes into one block.
pub(super) fn encode_block(data: &[u8; DATA_SIZE]) -> [u8; BLOCK_SIZE] {
    let crc = crc16_ccitt(0, data.iter().copied());
    let mut raw = [0; RAW_SIZE];
    raw[..2].copy_from_slice(&crc.to_be_bytes());
    raw[2..2 + DATA_SIZE].copy_from_slice(data);
    raw[2 + DATA_SIZE..].copy_from_slice(&(!crc).to_be_bytes());
    let mut block = [0; BLOCK_SIZE];
    for (input, output) in raw.chunks_exact(3).zip(block.chunks_exact_mut(4)) {
        let bits = u32::from_be_bytes([0, input[0], input[1], input[2]]);
        for (index, byte) in output.iter_mut().enumerate() {
            *byte = ((bits >> (18 - 6 * index)) as u8 & 0x3f) << 2;
        }
    }
    for word in 0..8 {
        add_six_bit_parity(&mut block, word);
    }
    for word in 0..8 {
        add_byte_parity(&mut block, word);
    }
    block
}

fn add_six_bit_parity(block: &mut [u8; BLOCK_SIZE], word: usize) {
    let mut data = [0; 6];
    for (index, symbol) in data.iter_mut().take(5).enumerate() {
        *symbol = block[word + index * 9] >> 2;
    }
    data[5] = block[SIXTH_SYMBOL[word]] >> 2;
    let parity = SIX_BIT_CODE.parity(data);
    block[0x30 + word] = parity[0] << 2;
    block[0x38 + word] = parity[1] << 2;
}

// Eight bytes, taken every eighth byte, hold eight symbols as a transposed bit matrix.
fn add_byte_parity(block: &mut [u8; BLOCK_SIZE], word: usize) {
    let mut symbols = [0u8; 8];
    for index in 0..8 {
        let byte = block[word + index * 8];
        for (bit, symbol) in symbols.iter_mut().enumerate() {
            *symbol = *symbol << 1 | (byte >> (7 - bit) & 1);
        }
    }
    let data: [u8; 6] = std::array::from_fn(|index| symbols[index]);
    [symbols[6], symbols[7]] = BYTE_CODE.parity(data);
    for symbol in symbols {
        for bit in 0..8 {
            let byte = &mut block[word + bit * 8];
            *byte = *byte << 1 | (symbol >> (7 - bit) & 1);
        }
    }
}
