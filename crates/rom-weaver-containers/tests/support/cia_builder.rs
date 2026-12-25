//! Builds synthetic CIA packages for the container unit tests and the CLI smoke tests.

use sha2::{Digest as _, Sha256};

pub const GAME_TITLE_ID: u64 = 0x0004_0000_00F0_0100;
pub const TMD_BODY: usize = 0x140;
const TMD_RECORDS: usize = TMD_BODY + 0xC4 + 64 * 0x24;

#[derive(Clone)]
pub struct Content {
    pub index: u16,
    /// TMD content type flags; bit 0 marks title key encryption.
    pub flags: u16,
    pub data: Vec<u8>,
}

#[derive(Clone)]
pub struct Cia {
    pub title_id: u64,
    pub save_data_size: u32,
    pub contents: Vec<Content>,
    /// Content indexes the TMD lists and the package leaves out.
    pub absent: Vec<u16>,
}

/// A plaintext NCCH partition of `size` bytes with a distinct fill.
pub fn ncch(partition_id: u64, size: usize, fill: u8) -> Vec<u8> {
    let mut data = vec![fill; size];
    data[..0x200].fill(0);
    data[..0x100].fill(0xA5);
    data[0x100..0x104].copy_from_slice(b"NCCH");
    data[0x104..0x108].copy_from_slice(&((size / 0x200) as u32).to_le_bytes());
    data[0x108..0x110].copy_from_slice(&partition_id.to_le_bytes());
    data[0x118..0x120].copy_from_slice(&partition_id.to_le_bytes());
    data[0x18F] = 0x04;
    data
}

pub fn content(index: u16, size: usize, fill: u8) -> Content {
    Content {
        index,
        flags: 0,
        data: ncch(GAME_TITLE_ID + (u64::from(index) << 48), size, fill),
    }
}

/// A game with a program partition and a manual.
pub fn game() -> Cia {
    Cia {
        title_id: GAME_TITLE_ID,
        save_data_size: 0x2_0000,
        contents: vec![content(0, 0x6000, 0x11), content(1, 0x1200, 0x22)],
        absent: Vec::new(),
    }
}

fn pad_to(bytes: &mut Vec<u8>, alignment: usize) {
    bytes.resize(bytes.len().next_multiple_of(alignment), 0);
}

impl Cia {
    pub fn tmd(&self) -> Vec<u8> {
        let count = self.contents.len() + self.absent.len();
        let mut tmd = vec![0_u8; TMD_RECORDS + count * 0x30];
        tmd[..4].copy_from_slice(&0x0001_0004_u32.to_be_bytes());
        let body = &mut tmd[TMD_BODY..];
        body[0x4C..0x54].copy_from_slice(&self.title_id.to_be_bytes());
        body[0x5A..0x5E].copy_from_slice(&self.save_data_size.to_le_bytes());
        body[0x9C..0x9E].copy_from_slice(&0x0410_u16.to_be_bytes());
        body[0x9E..0xA0].copy_from_slice(&(count as u16).to_be_bytes());
        let absent = self.absent.iter().map(|index| Content {
            index: *index,
            flags: 0x4000,
            data: vec![0; 0x400],
        });
        for (slot, content) in self.contents.iter().cloned().chain(absent).enumerate() {
            let record = &mut tmd[TMD_RECORDS + slot * 0x30..][..0x30];
            record[..4].copy_from_slice(&(slot as u32).to_be_bytes());
            record[4..6].copy_from_slice(&content.index.to_be_bytes());
            record[6..8].copy_from_slice(&content.flags.to_be_bytes());
            record[8..16].copy_from_slice(&(content.data.len() as u64).to_be_bytes());
            record[16..].copy_from_slice(&Sha256::digest(&content.data));
        }
        tmd
    }

    /// The package, and where its content section starts.
    pub fn build(&self) -> (Vec<u8>, usize) {
        let certificates = vec![0xCE_u8; 0xA00];
        let ticket = vec![0x71_u8; 0x350];
        let tmd = self.tmd();
        let content_size: usize = self.contents.iter().map(|item| item.data.len()).sum();
        let mut cia = vec![0_u8; 0x2020];
        cia[..4].copy_from_slice(&0x2020_u32.to_le_bytes());
        cia[0x08..0x0C].copy_from_slice(&(certificates.len() as u32).to_le_bytes());
        cia[0x0C..0x10].copy_from_slice(&(ticket.len() as u32).to_le_bytes());
        cia[0x10..0x14].copy_from_slice(&(tmd.len() as u32).to_le_bytes());
        cia[0x18..0x20].copy_from_slice(&(content_size as u64).to_le_bytes());
        for content in &self.contents {
            cia[0x20 + usize::from(content.index / 8)] |= 0x80 >> (content.index % 8);
        }
        for section in [&certificates, &ticket, &tmd] {
            pad_to(&mut cia, 64);
            cia.extend_from_slice(section);
        }
        pad_to(&mut cia, 64);
        let content_offset = cia.len();
        for content in &self.contents {
            cia.extend_from_slice(&content.data);
        }
        (cia, content_offset)
    }

    pub fn bytes(&self) -> Vec<u8> {
        self.build().0
    }
}
