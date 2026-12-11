//! Platform-dependent RetroAchievements hash: routes a file to the cartridge or disc hasher.

use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::Path,
};

use rom_weaver_core::Result;
use tracing::trace;

pub use crate::ra::disc::has_disc_rule;
use crate::{
    platform_detection::DiscSectorSource,
    ra::{
        cart::{cartridge_hash_prefix_bytes, has_cartridge_rule, hash_nds, ra_hash_cartridge},
        disc::ra_hash_disc,
    },
    rom_identity::{DiscFormat, SectorFraming, USER_SECTOR_BYTES},
};

/// Largest cartridge image hashed in memory when its rule needs the whole image.
pub const MAX_RA_CARTRIDGE_BYTES: u64 = 512 * 1024 * 1024;
/// Most bytes one [`FileDisc`] read returns. Callers derive sector counts from untrusted
/// ISO 9660 extent lengths, so a bogus length must not force a multi-GiB allocation.
const MAX_DISC_READ_BYTES: usize = 16 * 1024 * 1024;

/// A decoded disc image on disk, exposing 2048-byte user-data sectors whether the
/// file is cooked or raw 2352-byte framed.
struct FileDisc {
    file: File,
    framing: SectorFraming,
}

impl FileDisc {
    fn open(path: &Path) -> io::Result<Self> {
        let mut file = File::open(path)?;
        let mut head = Vec::with_capacity(16);
        (&mut file).take(16).read_to_end(&mut head)?;
        Ok(Self {
            file,
            framing: SectorFraming::detect(&head),
        })
    }
}

impl DiscSectorSource for FileDisc {
    fn read_sectors(&self, lba: u64, count: u32) -> io::Result<Vec<u8>> {
        let SectorFraming {
            frame, data_offset, ..
        } = self.framing;
        let count = (count as usize).min(MAX_DISC_READ_BYTES / USER_SECTOR_BYTES) as u64;
        let mut file = &self.file;
        let mut out = Vec::new();
        if frame == USER_SECTOR_BYTES {
            file.seek(SeekFrom::Start(lba * frame as u64))?;
            file.take(count * USER_SECTOR_BYTES as u64)
                .read_to_end(&mut out)?;
            return Ok(out);
        }
        for index in 0..count {
            let start = (lba + index) * frame as u64 + data_offset as u64;
            file.seek(SeekFrom::Start(start))?;
            let before = out.len();
            file.take(USER_SECTOR_BYTES as u64).read_to_end(&mut out)?;
            if out.len() - before < USER_SECTOR_BYTES {
                break;
            }
        }
        Ok(out)
    }
}

/// How many leading bytes of a cartridge image are worth capturing for `platform`, or `None`
/// when the platform has no cartridge hash rule. A rule that needs the whole image gets one byte
/// over [`MAX_RA_CARTRIDGE_BYTES`] so [`ra_hash_cartridge_bytes`] can tell the image is too large.
pub fn ra_cartridge_capture_bytes(platform: &str) -> Option<usize> {
    if !has_cartridge_rule(platform) {
        return None;
    }
    Some(cartridge_hash_prefix_bytes(platform).unwrap_or(MAX_RA_CARTRIDGE_BYTES as usize + 1))
}

/// RetroAchievements hash (32 lowercase hex) of the decoded file at `path` for a
/// detected `platform`, or `None` when the platform or image is not supported.
pub fn ra_hash_for(
    platform: &str,
    disc_format: Option<DiscFormat>,
    path: &Path,
) -> Result<Option<String>> {
    if disc_format.is_some() {
        let source = FileDisc::open(path)?;
        return Ok(ra_hash_disc(platform, &source));
    }
    let Some(capture_bytes) = ra_cartridge_capture_bytes(platform) else {
        trace!(platform, "ra hash skipped: no cartridge rule");
        return Ok(None);
    };
    if platform == crate::platform_detection::platform::NDS {
        return Ok(hash_nds_file(path)?);
    }
    let mut data = Vec::new();
    File::open(path)?
        .take(capture_bytes as u64)
        .read_to_end(&mut data)?;
    Ok(ra_hash_cartridge_bytes(platform, &data))
}

/// Hashes an NDS file by reading only its header, code, and icon ranges.
fn hash_nds_file(path: &Path) -> io::Result<Option<String>> {
    let mut file = File::open(path)?;
    let mut failure = None;
    let hash = hash_nds(&mut |offset, len| {
        let mut bytes = Vec::new();
        let read = file
            .seek(SeekFrom::Start(offset))
            .and_then(|_| (&mut file).take(len as u64).read_to_end(&mut bytes));
        match read {
            Ok(_) => Some(bytes),
            Err(error) => {
                failure = Some(error);
                None
            }
        }
    });
    failure.map_or(Ok(hash), Err)
}

/// RetroAchievements hash of an in-memory cartridge image for a detected `platform`, or `None`
/// when the platform or image is unsupported, or its rule needs the whole image and that exceeds
/// [`MAX_RA_CARTRIDGE_BYTES`].
pub fn ra_hash_cartridge_bytes(platform: &str, data: &[u8]) -> Option<String> {
    if cartridge_hash_prefix_bytes(platform).is_none() && data.len() as u64 > MAX_RA_CARTRIDGE_BYTES
    {
        trace!(
            platform,
            len = data.len(),
            "ra hash skipped: cartridge image too large"
        );
        return None;
    }
    ra_hash_cartridge(platform, data)
}

#[cfg(test)]
#[path = "../tests/unit/ra_dispatch.rs"]
mod ra_dispatch_tests;
