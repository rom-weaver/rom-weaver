//! Computes one ID for a CD game, whether its disc is stored raw or as a CHD.
//!
//! A compressed CHD stores a CRC-16 of every 8-sector hunk in its map. The ID is a SHA-1 over
//! those CRCs, so a CHD gives it without decoding the disc, and a raw image gives the same ID in
//! one pass. Any changed byte in a covered sector changes the CRC of its hunk.
//!
//! The ID covers whole hunks of the first data track, up to the end of its ISO 9660 volume. That
//! part is the same in a track file, a merged BIN, a CHD, and a disc extracted from a PBP.

use crc::{CRC_16_IBM_3740, Crc, Table};
use sha1::{Digest, Sha1};

use crate::engine::hex_encode;
use crate::rom_identity::{CD_SYNC, RAW_SECTOR_BYTES, SectorFraming};

/// Request name of the disc ID. It sits outside `ALGORITHM_TABLE`: only `ingest` and `extract`
/// hashing accept it, and an image that is not a raw CD data track gets no value.
pub const DISC_ID_ALGORITHM: &str = "disc-id";
/// Sectors in one CD hunk of a CHD.
pub const DISC_ID_HUNK_SECTORS: u32 = 8;
/// Subcode bytes that a CHD stores after each sector, zero when the disc has none.
const SUBCODE_BYTES: usize = 96;
/// Decoded size of the CHD hunks that the ID is built from.
pub const DISC_ID_HUNK_BYTES: u32 =
    DISC_ID_HUNK_SECTORS * (RAW_SECTOR_BYTES + SUBCODE_BYTES) as u32;
/// Sector that holds the ISO 9660 primary volume descriptor.
pub const DISC_ID_VOLUME_SECTOR: u32 = 16;
/// A disc shorter than this has no complete hunk after its volume descriptor.
const MIN_SECTORS: u32 = 24;
const DOMAIN: &[u8] = b"rom-weaver disc id 1\0";

/// ISO 9660 volume size in sectors from a raw primary volume descriptor sector.
pub fn raw_volume_sectors(sector: &[u8]) -> Option<u32> {
    let framing = SectorFraming::detect(sector);
    if !framing.cd_raw {
        return None;
    }
    let descriptor = sector.get(framing.data_offset..)?;
    if descriptor.get(1..6)? != b"CD001" {
        return None;
    }
    let bytes = descriptor.get(80..84)?;
    Some(u32::from_le_bytes(bytes.try_into().ok()?))
}

/// Number of whole hunks that the ID covers on a data track of `track_sectors`.
pub fn disc_id_hunks(track_sectors: u32, volume_sectors: Option<u32>) -> Option<u32> {
    let volume = volume_sectors.filter(|sectors| *sectors >= MIN_SECTORS);
    let sectors = volume.map_or(track_sectors, |volume| volume.min(track_sectors));
    (sectors >= MIN_SECTORS).then_some(sectors / DISC_ID_HUNK_SECTORS)
}

/// The disc ID from the CRC-16 of each covered hunk, in disc order.
pub fn disc_id_from_hunk_crcs(crcs: impl IntoIterator<Item = u16>) -> String {
    let mut digest = Sha1::new();
    digest.update(DOMAIN);
    for crc in crcs {
        digest.update(crc.to_be_bytes());
    }
    hex_encode(&digest.finalize())
}

/// The hunk checksum of a CHD, read 16 bytes at a time.
static HUNK_CRC: Crc<u16, Table<16>> = Crc::<u16, Table<16>>::new(&CRC_16_IBM_3740);

/// Folds a raw CD image into its disc ID, one chunk at a time.
#[derive(Clone, Debug)]
pub struct DiscIdHasher {
    /// Bytes of a sector that is split across chunks.
    partial: Vec<u8>,
    sectors: u32,
    volume_sectors: Option<u32>,
    hunk_crc: u16,
    crcs: Vec<u16>,
    /// The data track, or its volume, has ended.
    done: bool,
}

impl Default for DiscIdHasher {
    fn default() -> Self {
        Self::new()
    }
}

impl DiscIdHasher {
    pub fn new() -> Self {
        Self {
            partial: Vec::new(),
            sectors: 0,
            volume_sectors: None,
            hunk_crc: HUNK_CRC.algorithm.init,
            crcs: Vec::new(),
            done: false,
        }
    }

    /// Whether an image that starts with `start` can have a disc ID.
    pub fn accepts(start: &[u8]) -> bool {
        start.starts_with(&CD_SYNC)
    }

    pub fn update(&mut self, mut bytes: &[u8]) {
        if self.done {
            return;
        }
        if !self.partial.is_empty() {
            let take = (RAW_SECTOR_BYTES - self.partial.len()).min(bytes.len());
            self.partial.extend_from_slice(&bytes[..take]);
            bytes = &bytes[take..];
            if self.partial.len() < RAW_SECTOR_BYTES {
                return;
            }
            let sector = std::mem::take(&mut self.partial);
            self.push_sector(&sector);
        }
        let (sectors, tail) = bytes.as_chunks::<RAW_SECTOR_BYTES>();
        for sector in sectors {
            if self.done {
                return;
            }
            self.push_sector(sector);
        }
        if !self.done {
            self.partial.extend_from_slice(tail);
        }
    }

    fn push_sector(&mut self, sector: &[u8]) {
        // Audio sectors have no sync pattern, so a merged BIN ends its data track here.
        if !Self::accepts(sector) {
            self.done = true;
            return;
        }
        if self.sectors == DISC_ID_VOLUME_SECTOR {
            self.volume_sectors = raw_volume_sectors(sector);
        }
        let mut digest = HUNK_CRC.digest_with_initial(self.hunk_crc);
        digest.update(sector);
        digest.update(&[0; SUBCODE_BYTES]);
        self.hunk_crc = digest.finalize();
        self.sectors += 1;
        if self.sectors.is_multiple_of(DISC_ID_HUNK_SECTORS) {
            self.crcs.push(self.hunk_crc);
            self.hunk_crc = HUNK_CRC.algorithm.init;
        }
        self.done = self
            .volume_sectors
            .is_some_and(|volume| volume >= MIN_SECTORS && self.sectors >= volume);
    }

    /// The disc ID, or `None` when the image is not a raw CD data track.
    pub fn finalize(self) -> Option<String> {
        let hunks = disc_id_hunks(self.sectors, self.volume_sectors)?;
        Some(disc_id_from_hunk_crcs(
            self.crcs.into_iter().take(hunks as usize),
        ))
    }
}

#[cfg(test)]
#[path = "../tests/unit/disc_id.rs"]
mod tests;
