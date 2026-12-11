//! RetroAchievements disc hashes, ported from [rcheevos] `rc_hash_disc.c`.
//!
//! Logical block address (LBA) 0 of the [`DiscSectorSource`] is the first sector of the data track.
//! The multi-track lookups rcheevos does (Dreamcast track 3, last track) use that one track.
//!
//! [rcheevos]: https://github.com/RetroAchievements/rcheevos

use md5::{Digest, Md5};
use tracing::{debug, trace};

use crate::{
    engine::hex_encode,
    platform_detection::{
        DiscSectorSource, GAMECUBE_MAGIC, PVD_LBA, SECTOR_BYTES, platform, read_be32,
        read_directory, read_le32,
    },
};

/// rcheevos `MAX_BUFFER_SIZE`: the most bytes it hashes from one file.
const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
/// Largest single read while streaming bytes into the hash.
const CHUNK_BYTES: u64 = 1024 * 1024;
const SEGA_CD_HEADER_BYTES: usize = 512;
const DREAMCAST_HEADER_BYTES: usize = 256;
/// First LBA of a GD-ROM high-density track; its ISO 9660 extents are absolute.
const DREAMCAST_GD_START_LBA: u64 = 45000;
const PS1_EXE_HEADER_BYTES: u32 = 2048;
/// rcheevos `exe_name[64]`: the boot name keeps at most 63 bytes.
const MAX_BOOT_NAME_BYTES: usize = 63;
const PCE_SIGNATURE: &[u8] = b"PC Engine CD-ROM SYSTEM";
const GAMECUBE_BASE_HEADER_BYTES: u32 = 0x2440;
const GAMECUBE_APPLOADER_HEADER_BYTES: u32 = 0x20;
const GAMECUBE_MAX_HEADER_BYTES: u32 = 1024 * 1024;
const DOL_TABLE_BYTES: usize = 0xD8;
const DOL_SEGMENTS: usize = 18;
const DOL_SIZES_OFFSET: usize = 0x90;

/// Where a file's data sits in the disc: first sector and byte length.
#[derive(Clone, Copy)]
struct Extent {
    lba: u64,
    len: u32,
}

/// Whether [`ra_hash_disc`] has a rule for `platform`.
#[must_use]
pub fn has_disc_rule(platform: &str) -> bool {
    matches!(
        platform,
        platform::PS1
            | platform::PS2
            | platform::PSP
            | platform::SATURN
            | platform::SEGA_CD
            | platform::DREAMCAST
            | platform::PCE_CD
            | platform::GAMECUBE
    )
}

/// The RetroAchievements hash (lowercase 32-hex MD5) of a disc, or `None` for an
/// unsupported platform or a disc that does not carry the data rcheevos hashes.
/// Wii is unsupported because its game data is encrypted.
pub fn ra_hash_disc(platform: &str, source: &dyn DiscSectorSource) -> Option<String> {
    if !has_disc_rule(platform) {
        trace!(platform, "no RetroAchievements disc hash for platform");
        return None;
    }
    let hasher = match platform {
        platform::PS1 => hash_playstation(source, "BOOT", b"cdrom:", true),
        platform::PS2 => hash_playstation(source, "BOOT2", b"cdrom0:", false),
        platform::PSP => hash_psp(source),
        platform::SATURN | platform::SEGA_CD => hash_sega_cd(source),
        platform::DREAMCAST => hash_dreamcast(source),
        platform::PCE_CD => hash_pce_cd(source),
        platform::GAMECUBE => hash_gamecube(source),
        _ => None,
    };
    let hex = hex_encode(&hasher?.finalize());
    debug!(platform, hash = %hex, "computed RetroAchievements disc hash");
    Some(hex)
}

fn hash_playstation(
    source: &dyn DiscSectorSource,
    boot_key: &str,
    cdrom_prefix: &[u8],
    is_ps1: bool,
) -> Option<Md5> {
    let boot_path = find_boot_path(source, boot_key, cdrom_prefix)
        .and_then(|name| find_file(source, &name).map(|extent| (name, extent)));
    let fallback = || {
        // PS1 discs with no usable SYSTEM.CNF boot line fall back to PSX.EXE.
        is_ps1
            .then(|| find_file(source, "PSX.EXE").map(|extent| ("PSX.EXE".to_string(), extent)))
            .flatten()
    };
    let Some((name, extent)) = boot_path.or_else(fallback) else {
        trace!("PlayStation primary executable not found");
        return None;
    };
    let header = read_bytes(source, extent.lba * SECTOR_BYTES as u64, 32)?;
    let mut size = u64::from(extent.len);
    if is_ps1 && header.starts_with(b"PS-X EXE") {
        // The header's size field excludes the 2048-byte header itself.
        let body = read_le32(&header, 28)?;
        size = u64::from(body.wrapping_add(PS1_EXE_HEADER_BYTES));
    }
    trace!(%name, size, lba = extent.lba, "hashing PlayStation boot executable");
    let mut hasher = Md5::new();
    hasher.update(name.as_bytes());
    hash_range(
        &mut hasher,
        source,
        extent.lba * SECTOR_BYTES as u64,
        size.min(MAX_FILE_BYTES),
    )?;
    Some(hasher)
}

/// Read the executable name from the `boot_key` line of SYSTEM.CNF.
fn find_boot_path(
    source: &dyn DiscSectorSource,
    boot_key: &str,
    cdrom_prefix: &[u8],
) -> Option<String> {
    let cnf = find_file(source, "SYSTEM.CNF")?;
    let sector = source.read_sectors(cnf.lba, 1).ok()?;
    // rcheevos reads one sector minus a byte and stops at the first NUL.
    let text = &sector[..sector.len().min(SECTOR_BYTES - 1)];
    let text = text.split(|byte| *byte == 0).next().unwrap_or_default();
    for line in text.split(|byte| *byte == b'\n') {
        let Some(rest) = line.strip_prefix(boot_key.as_bytes()) else {
            continue;
        };
        let Some(rest) = rest.trim_ascii_start().strip_prefix(b"=") else {
            continue;
        };
        let rest = rest.trim_ascii_start();
        let rest = rest.strip_prefix(cdrom_prefix).unwrap_or(rest);
        let rest = &rest[rest
            .iter()
            .position(|byte| *byte != b'\\')
            .unwrap_or(rest.len())..];
        let end = rest
            .iter()
            .position(|byte| byte.is_ascii_whitespace() || *byte == b';')
            .unwrap_or(rest.len());
        let name = &rest[..end.min(MAX_BOOT_NAME_BYTES)];
        trace!(boot_key, name = %String::from_utf8_lossy(name), "SYSTEM.CNF boot line");
        return Some(String::from_utf8_lossy(name).into_owned());
    }
    None
}

fn hash_psp(source: &dyn DiscSectorSource) -> Option<Md5> {
    let mut hasher = Md5::new();
    for path in ["PSP_GAME\\PARAM.SFO", "PSP_GAME\\SYSDIR\\EBOOT.BIN"] {
        let Some(extent) = find_file(source, path) else {
            trace!(path, "PSP file not found");
            return None;
        };
        hash_file(&mut hasher, source, extent)?;
    }
    Some(hasher)
}

/// Sega CD and Saturn both hash the first 512 bytes (volume header plus ROM header).
fn hash_sega_cd(source: &dyn DiscSectorSource) -> Option<Md5> {
    let header = read_bytes(source, 0, SEGA_CD_HEADER_BYTES)?;
    if !header.starts_with(b"SEGADISCSYSTEM  ") && !header.starts_with(b"SEGA SEGASATURN ") {
        trace!("sector 0 has neither a Sega CD nor a Saturn header");
        return None;
    }
    Some(Md5::new_with_prefix(&header))
}

fn hash_dreamcast(source: &dyn DiscSectorSource) -> Option<Md5> {
    let header = read_bytes(source, 0, DREAMCAST_HEADER_BYTES)?;
    if !header.starts_with(b"SEGA SEGAKATANA ") {
        trace!("sector 0 has no Dreamcast IP.BIN header");
        return None;
    }
    // The boot file name is the first whitespace-free run in IP.BIN bytes 96..112.
    let boot = &header[96..112];
    let end = boot
        .iter()
        .position(u8::is_ascii_whitespace)
        .unwrap_or(boot.len());
    if end == 0 {
        trace!("IP.BIN names no boot executable");
        return None;
    }
    let name = String::from_utf8_lossy(&boot[..end]).into_owned();
    let source = GdRomExtents::detect(source);
    let extent = find_file(&source, &name)?;
    trace!(%name, lba = extent.lba, "hashing Dreamcast boot executable");
    let mut hasher = Md5::new_with_prefix(&header);
    hash_file(&mut hasher, &source, extent)?;
    Some(hasher)
}

/// A GD-ROM track-3 image whose ISO 9660 extents are absolute disc LBAs, so
/// they sit [`DREAMCAST_GD_START_LBA`] past the start of the track file.
struct GdRomExtents<'a> {
    inner: &'a dyn DiscSectorSource,
    bias: u64,
}

impl<'a> GdRomExtents<'a> {
    /// The bias applies when the root extent is not a directory at its own LBA but the biased LBA holds data.
    fn detect(inner: &'a dyn DiscSectorSource) -> Self {
        let root_lba = inner
            .read_sectors(PVD_LBA, 1)
            .ok()
            .and_then(|pvd| read_le32(&pvd, 156 + 2))
            .map_or(0, u64::from);
        let is_biased = root_lba >= DREAMCAST_GD_START_LBA
            && !is_directory_at(inner, root_lba)
            && inner
                .read_sectors(root_lba - DREAMCAST_GD_START_LBA, 1)
                .is_ok_and(|bytes| !bytes.is_empty());
        Self {
            inner,
            bias: if is_biased { DREAMCAST_GD_START_LBA } else { 0 },
        }
    }
}

/// Whether the sector at `lba` starts with a directory record that names `lba` as its extent.
fn is_directory_at(source: &dyn DiscSectorSource, lba: u64) -> bool {
    source
        .read_sectors(lba, 1)
        .ok()
        .and_then(|sector| read_le32(&sector, 2))
        .is_some_and(|extent| u64::from(extent) == lba)
}

impl DiscSectorSource for GdRomExtents<'_> {
    fn read_sectors(&self, lba: u64, count: u32) -> std::io::Result<Vec<u8>> {
        let lba = if lba >= self.bias {
            lba - self.bias
        } else {
            lba
        };
        self.inner.read_sectors(lba, count)
    }
}

fn hash_pce_cd(source: &dyn DiscSectorSource) -> Option<Md5> {
    let header = read_bytes(source, SECTOR_BYTES as u64, 128)?;
    if header[32..].starts_with(PCE_SIGNATURE) {
        // Title (last 22 header bytes), then the program sectors the header points at.
        let first = u64::from(u32::from_be_bytes([0, header[0], header[1], header[2]]));
        let count = u64::from(header[3]);
        trace!(first, count, "hashing PC Engine CD program sectors");
        let mut hasher = Md5::new_with_prefix(&header[106..128]);
        hash_range(
            &mut hasher,
            source,
            first * SECTOR_BYTES as u64,
            count * SECTOR_BYTES as u64,
        )?;
        return Some(hasher);
    }
    // GameExpress discs boot from BOOT.BIN on a plain filesystem.
    let extent =
        find_file(source, "BOOT.BIN").filter(|extent| u64::from(extent.len) < MAX_FILE_BYTES)?;
    let mut hasher = Md5::new();
    hash_file(&mut hasher, source, extent)?;
    Some(hasher)
}

/// Hash the GameCube apploader headers and the boot executable (DOL) segments.
fn hash_gamecube(source: &dyn DiscSectorSource) -> Option<Md5> {
    let magic = read_bytes(source, 0x1C, 4)?;
    if read_be32(&magic, 0)? != GAMECUBE_MAGIC {
        trace!("disc lacks the GameCube magic word");
        return None;
    }
    let apploader = read_bytes(source, u64::from(GAMECUBE_BASE_HEADER_BYTES) + 0x14, 8)?;
    let header_bytes = GAMECUBE_BASE_HEADER_BYTES
        .wrapping_add(GAMECUBE_APPLOADER_HEADER_BYTES)
        .wrapping_add(read_be32(&apploader, 0)?)
        .wrapping_add(read_be32(&apploader, 4)?)
        .min(GAMECUBE_MAX_HEADER_BYTES);
    let header = read_bytes(source, 0, header_bytes as usize)?;
    let mut hasher = Md5::new_with_prefix(&header);

    let dol_offset = u64::from(read_be32(&header, 0x420)?);
    let table = read_bytes(source, dol_offset, DOL_TABLE_BYTES)?;
    for segment in 0..DOL_SEGMENTS {
        let offset = u64::from(read_be32(&table, segment * 4)?);
        let size = u64::from(read_be32(&table, DOL_SIZES_OFFSET + segment * 4)?);
        if size == 0 {
            continue;
        }
        trace!(segment, offset, size, "hashing GameCube main.dol segment");
        hash_range(&mut hasher, source, offset, size.min(MAX_FILE_BYTES))?;
    }
    Some(hasher)
}

/// Resolve a backslash-separated path from the ISO 9660 root, ignoring case and `;version`.
fn find_file(source: &dyn DiscSectorSource, path: &str) -> Option<Extent> {
    let pvd = source.read_sectors(PVD_LBA, 1).ok()?;
    let mut current = Extent {
        lba: u64::from(read_le32(&pvd, 156 + 2)?),
        len: read_le32(&pvd, 156 + 10)?,
    };
    for component in path.split('\\').filter(|part| !part.is_empty()) {
        let entries = read_directory(source, current.lba, current.len)?;
        let entry = entries.iter().find(|entry| {
            let name = entry
                .name
                .split(|byte| *byte == b';')
                .next()
                .unwrap_or_default();
            name.eq_ignore_ascii_case(component.as_bytes())
        })?;
        current = Extent {
            lba: entry.lba,
            len: entry.len,
        };
    }
    trace!(
        path,
        lba = current.lba,
        len = current.len,
        "located disc file"
    );
    Some(current)
}

fn hash_file(hasher: &mut Md5, source: &dyn DiscSectorSource, extent: Extent) -> Option<()> {
    let len = u64::from(extent.len).min(MAX_FILE_BYTES);
    hash_range(hasher, source, extent.lba * SECTOR_BYTES as u64, len)
}

/// Stream `len` bytes starting at byte `offset` into `hasher`; `None` if the disc is shorter.
fn hash_range(
    hasher: &mut Md5,
    source: &dyn DiscSectorSource,
    offset: u64,
    len: u64,
) -> Option<()> {
    let mut done = 0;
    while done < len {
        let chunk = (len - done).min(CHUNK_BYTES);
        hasher.update(read_bytes(
            source,
            offset + done,
            usize::try_from(chunk).ok()?,
        )?);
        done += chunk;
    }
    Some(())
}

/// Read exactly `len` bytes starting at byte `offset`; `None` on a short or failed read.
fn read_bytes(source: &dyn DiscSectorSource, offset: u64, len: usize) -> Option<Vec<u8>> {
    let sector_bytes = SECTOR_BYTES as u64;
    let skip = usize::try_from(offset % sector_bytes).ok()?;
    let sectors = u32::try_from((skip + len).div_ceil(SECTOR_BYTES)).ok()?;
    let bytes = source.read_sectors(offset / sector_bytes, sectors).ok()?;
    let slice = bytes.get(skip..skip + len)?;
    Some(slice.to_vec())
}

#[cfg(test)]
#[path = "../../tests/unit/ra_disc.rs"]
mod ra_disc;
