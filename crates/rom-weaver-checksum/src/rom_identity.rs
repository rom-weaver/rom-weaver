//! Detects a ROM's platform and medium from a bounded in-memory prefix.
//!
//! This does not identify titles or query a hash database. Detection performs
//! no additional I/O, avoiding extra OPFS handles and output mutation.

use std::fs::File;
use std::io::{self, Cursor, Read, Seek};
use std::path::Path;

use tracing::{debug, trace};

use crate::platform_detection::{self, DiscSectorSource, detect_disc_platform, platform};
use crate::rom_headers::{KnownRomHeader, has_xiso_volume_descriptor};

/// Prefix covering sector-0 signatures and ISO 9660 metadata at both supported
/// sector sizes.
pub const DETECT_PREFIX_BYTES: usize = 2 * 1024 * 1024;

/// 12-byte CD raw-sector sync pattern (`00 FF×10 00`) that marks 2352-byte
/// framing; its absence means the image is plain 2048-byte logical sectors.
pub(crate) const CD_SYNC: [u8; 12] = [
    0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x00,
];
/// Raw CD sector size (sync + header + user data + EDC/ECC).
pub(crate) const RAW_SECTOR_BYTES: usize = 2352;
/// Logical (user-data) sector size.
pub(crate) const USER_SECTOR_BYTES: usize = 2048;
/// Largest 2048-byte-sector image that still fits a CD (450,000 sectors); larger is DVD.
const CD_ISO_MAX_BYTES: u64 = 450_000 * 2048;
/// PlayStation family split for a PVD-only identity (SYSTEM.CNF beyond the prefix): cooked
/// images without UDF below this size are PS1. PS2 CD-ROM titles top out around 700 MiB.
const PS2_DVD_THRESHOLD_BYTES: u64 = 800 * 1024 * 1024;

/// Optical medium of a disc image. Cartridge/card dumps have no medium.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DiscFormat {
    Cd,
    GdRom,
    Dvd,
}

impl DiscFormat {
    /// Short uppercase label for display (`CD`, `GD-ROM`, `DVD`).
    pub const fn label(self) -> &'static str {
        match self {
            DiscFormat::Cd => "CD",
            DiscFormat::GdRom => "GD-ROM",
            DiscFormat::Dvd => "DVD",
        }
    }
}

/// Detected console and (for disc images) optical medium. Either field may be
/// `None` when no signature matches.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RomIdentity {
    /// Canonical platform name (see [`platform_detection::platform`]), or `None`.
    pub platform: Option<&'static str>,
    /// Optical medium, or `None` for cartridges/cards and undetermined discs.
    pub disc_format: Option<DiscFormat>,
}

impl RomIdentity {
    /// True when nothing was detected.
    pub fn is_empty(&self) -> bool {
        self.platform.is_none() && self.disc_format.is_none()
    }

    /// Write the detected `platform` and `disc_format` (uppercase label) into a
    /// JSON object. The single source of truth for how identity is serialized so
    /// the probe, checksum, and extract surfaces all emit byte-identical keys.
    /// Absent fields are left out entirely (never written as `null`).
    pub fn write_into(&self, map: &mut serde_json::Map<String, serde_json::Value>) {
        if let Some(platform) = self.platform {
            map.insert("platform".to_string(), serde_json::Value::from(platform));
        }
        if let Some(disc_format) = self.disc_format {
            map.insert(
                "disc_format".to_string(),
                serde_json::Value::from(disc_format.label()),
            );
        }
    }
}

/// Where each 2048-byte user-data sector sits in a disc image, read from the image start.
#[derive(Clone, Copy)]
pub(crate) struct SectorFraming {
    pub(crate) frame: usize,
    pub(crate) data_offset: usize,
    pub(crate) cd_raw: bool,
}

impl SectorFraming {
    /// Raw CD images start with a sync pattern; anything else is plain 2048-byte sectors.
    /// `start` is the image's first bytes (at least 16 for the mode byte to count).
    pub(crate) fn detect(start: &[u8]) -> Self {
        if !start.starts_with(&CD_SYNC) {
            return Self {
                frame: USER_SECTOR_BYTES,
                data_offset: 0,
                cd_raw: false,
            };
        }
        // Mode byte lives at raw offset 15; Mode 2 user data starts after an
        // 8-byte subheader (offset 24), Mode 1 directly after the header (16).
        let data_offset = if start.get(15) == Some(&0x02) { 24 } else { 16 };
        Self {
            frame: RAW_SECTOR_BYTES,
            data_offset,
            cd_raw: true,
        }
    }
}

/// A [`DiscSectorSource`] backed by an in-memory prefix, de-framing 2352-byte
/// raw sectors down to their 2048-byte user data when needed.
struct PrefixDisc<'a> {
    bytes: &'a [u8],
    frame: usize,
    data_offset: usize,
}

impl DiscSectorSource for PrefixDisc<'_> {
    fn read_sectors(&self, lba: u64, count: u32) -> io::Result<Vec<u8>> {
        // `count` derives from an untrusted ISO9660 directory/extent length, so cap the
        // reservation at the prefix we can actually return (the loop below stops at its end)
        // instead of trusting `count` - a bogus length must not force a multi-GiB allocation.
        let capacity = (count as usize)
            .saturating_mul(USER_SECTOR_BYTES)
            .min(self.bytes.len());
        let mut out = Vec::with_capacity(capacity);
        for index in 0..count as u64 {
            let frame_start = (lba + index) as usize * self.frame + self.data_offset;
            if frame_start >= self.bytes.len() {
                break;
            }
            let end = (frame_start + USER_SECTOR_BYTES).min(self.bytes.len());
            out.extend_from_slice(&self.bytes[frame_start..end]);
        }
        Ok(out)
    }
}

/// Detect the platform and optical medium of `prefix` (the first bytes of the
/// input), where `total_len` is the full file length and `extension` is the
/// source file extension (with leading dot) when known.
///
/// Disc detection runs first: its signatures are specific and would otherwise
/// be masked by weak cartridge heuristics (e.g. a zeroed prefix or a leading
/// `"AB"`).
pub fn detect_rom_identity(prefix: &[u8], total_len: u64, extension: Option<&str>) -> RomIdentity {
    if has_xiso_volume_descriptor(prefix) {
        trace!("detected Xbox XISO volume descriptor");
        return RomIdentity {
            platform: Some(platform::XBOX),
            disc_format: Some(DiscFormat::Dvd),
        };
    }
    if let Some(identity) = detect_disc_identity(prefix, total_len, extension) {
        trace!(
            platform = ?identity.platform,
            disc_format = ?identity.disc_format,
            "detected disc identity"
        );
        return identity;
    }
    if rom_weaver_core::pbp::classify_pbp(&mut Cursor::new(prefix), total_len)
        .is_ok_and(|layout| layout.kind.psp_layout().is_some())
    {
        trace!("detected supported PSP PBP");
        return RomIdentity {
            platform: Some(platform::PSP),
            disc_format: None,
        };
    }
    if let Some(console) = detect_cartridge_platform(prefix, extension) {
        trace!(platform = console, "detected cartridge platform");
        return RomIdentity {
            platform: Some(console),
            disc_format: None,
        };
    }
    debug!(
        prefix_len = prefix.len(),
        total_len, "no rom identity detected"
    );
    RomIdentity::default()
}

/// The game's product code in `prefix` (the first bytes of a decoded disc image), for the systems
/// whose discs name one: PlayStation and PlayStation 2.
pub fn detect_disc_game_code(prefix: &[u8]) -> Option<String> {
    let SectorFraming {
        frame, data_offset, ..
    } = SectorFraming::detect(prefix);
    let code = platform_detection::playstation_disc_code(&PrefixDisc {
        bytes: prefix,
        frame,
        data_offset,
    });
    trace!(?code, "disc product code");
    code
}

/// A streaming sink that captures the first ≤[`DETECT_PREFIX_BYTES`] of a byte
/// stream for identity detection, independent of any checksum being computed over
/// the same bytes. Feed it alongside a [`crate::StreamingChecksum`] /
/// [`crate::StreamingVariantChecksums`] - each consumer is fed separately, none
/// embeds another - then call [`detect`](Self::detect) once the stream ends.
#[derive(Clone, Debug, Default)]
pub struct IdentityPrefix {
    buf: Vec<u8>,
    consumed: u64,
}

impl IdentityPrefix {
    pub fn new() -> Self {
        Self::default()
    }

    /// Fold the next ordered slice of the stream into the bounded prefix and running
    /// length. Cheap once the cap is reached (length-only).
    pub fn push(&mut self, bytes: &[u8]) {
        self.consumed = self.consumed.saturating_add(bytes.len() as u64);
        let take = DETECT_PREFIX_BYTES
            .saturating_sub(self.buf.len())
            .min(bytes.len());
        self.buf.extend_from_slice(&bytes[..take]);
    }

    /// Whether bounded PBP header reads can recover an identity beyond the captured prefix.
    pub fn has_pbp_signature(&self) -> bool {
        self.buf.starts_with(b"\0PBP")
    }

    /// Detect the platform + medium from the captured prefix. `extension` is the
    /// source/output file extension (with leading dot) when known.
    pub fn detect(&self, extension: Option<&str>) -> RomIdentity {
        detect_rom_identity(&self.buf, self.consumed, extension)
    }

    /// Like [`detect`](Self::detect) but uses a caller-supplied `total_len` instead of the bytes
    /// consumed so far. A streaming producer that already knows the final output size (e.g. a disc
    /// extract with a fixed decoded length) can fill the prefix early and still resolve
    /// size-dependent media correctly (e.g. PS2 CD vs DVD) without waiting for EOF.
    pub fn detect_with_total_len(&self, total_len: u64, extension: Option<&str>) -> RomIdentity {
        detect_rom_identity(&self.buf, total_len, extension)
    }

    /// Whether the prefix has filled to [`DETECT_PREFIX_BYTES`] - enough streamed bytes to detect
    /// every signature, letting a producer surface identity mid-extraction instead of at EOF.
    pub fn is_full(&self) -> bool {
        self.buf.len() >= DETECT_PREFIX_BYTES
    }
}

/// Detect a file's identity using bounded PBP header reads or a bounded ROM prefix.
///
/// Intended for callers holding a path to *decoded* bytes (an extracted ISO/BIN
/// or a bare ROM) - not a compressed container, whose prefix is not disc data.
/// Any I/O error yields an empty identity rather than failing the operation.
pub fn detect_rom_identity_for_path(path: &Path) -> RomIdentity {
    let mut file = match File::open(path) {
        Ok(file) => file,
        Err(error) => {
            trace!(path = %path.display(), %error, "rom identity: open failed");
            return RomIdentity::default();
        }
    };
    let total_len = file.metadata().map(|metadata| metadata.len()).unwrap_or(0);
    if rom_weaver_core::pbp::classify_pbp(&mut file, total_len)
        .is_ok_and(|layout| layout.kind.psp_layout().is_some())
    {
        return RomIdentity {
            platform: Some(platform::PSP),
            disc_format: None,
        };
    }
    if file.rewind().is_err() {
        return RomIdentity::default();
    }
    let mut prefix = Vec::new();
    if let Err(error) = file
        .by_ref()
        .take(DETECT_PREFIX_BYTES as u64)
        .read_to_end(&mut prefix)
    {
        trace!(path = %path.display(), %error, "rom identity: read failed");
        return RomIdentity::default();
    }
    let extension = path
        .extension()
        .map(|ext| format!(".{}", ext.to_string_lossy()));
    detect_rom_identity(&prefix, total_len, extension.as_deref())
}

/// Returns a disc identity when the prefix looks like an optical disc image
/// (CD raw framing, an ISO 9660 PVD, or a recognised system-area signature).
fn detect_disc_identity(
    prefix: &[u8],
    total_len: u64,
    extension: Option<&str>,
) -> Option<RomIdentity> {
    let SectorFraming {
        frame,
        data_offset,
        cd_raw,
    } = SectorFraming::detect(prefix);
    let source = PrefixDisc {
        bytes: prefix,
        frame,
        data_offset,
    };
    let console = detect_disc_platform(&source);
    // UDF only separates media on cooked 2048-byte images; raw framing is already CD.
    let udf = !cd_raw && platform_detection::has_udf_descriptor(&source);
    // SYSTEM.CNF can lie beyond the bounded prefix (its BOOT/BOOT2 line is what
    // separates PS1 from PS2), but the PVD system identifier still names the
    // PlayStation family; split the two by CD framing, UDF, and size.
    let console = console.or_else(|| {
        platform_detection::pvd_names_playstation(&source).then_some(
            if cd_raw || (!udf && total_len < PS2_DVD_THRESHOLD_BYTES) {
                platform::PS1
            } else {
                platform::PS2
            },
        )
    });
    let has_pvd = has_iso9660_pvd(&source);
    let is_disc = cd_raw || console.is_some() || has_pvd || udf;
    if !is_disc {
        return None;
    }
    // A cooked ISO9660 image of an unknown console is still a disc, but only a `.bin` or
    // extensionless file needs the medium (a cartridge `.bin` of whole sectors is not a disc, so the
    // descriptor is the evidence): whole 2048-byte sectors with a descriptor at sector 16, as in
    // `compress`'s CHD layout rule. Other extensions keep their medium-less identity.
    let plain_iso_bin = !cd_raw
        && console.is_none()
        && (has_pvd || udf)
        && total_len.is_multiple_of(USER_SECTOR_BYTES as u64)
        && extension.is_none_or(|ext| ext.eq_ignore_ascii_case(".bin"));
    let disc_format = medium_for(console, cd_raw, udf, total_len).or_else(|| {
        plain_iso_bin.then_some(if udf || total_len > CD_ISO_MAX_BYTES {
            DiscFormat::Dvd
        } else {
            DiscFormat::Cd
        })
    });
    Some(RomIdentity {
        platform: console,
        disc_format,
    })
}

/// True when the PVD at LBA 16 carries the ISO 9660 `CD001` standard identifier.
fn has_iso9660_pvd(source: &dyn DiscSectorSource) -> bool {
    matches!(
        source.read_sectors(16, 1),
        Ok(pvd) if pvd.len() >= 6 && &pvd[1..6] == b"CD001"
    )
}

/// Map a detected platform (and the framing/UDF/size fallbacks) to an optical medium.
fn medium_for(
    console: Option<&str>,
    cd_raw: bool,
    udf: bool,
    total_len: u64,
) -> Option<DiscFormat> {
    match console {
        Some(platform::DREAMCAST) => Some(DiscFormat::GdRom),
        Some(platform::GAMECUBE | platform::WII | platform::PSP) => Some(DiscFormat::Dvd),
        Some(platform::PS1 | platform::SATURN | platform::SEGA_CD | platform::PCE_CD) => {
            Some(DiscFormat::Cd)
        }
        // Raw 2352-byte framing only exists on CDs, even when a full CD exceeds the size cut.
        Some(platform::PS2) => Some(if !cd_raw && (udf || total_len > CD_ISO_MAX_BYTES) {
            DiscFormat::Dvd
        } else {
            DiscFormat::Cd
        }),
        // 3DS/DS are card dumps detected via the disc path but have no medium.
        Some(platform::N3DS | platform::NDS) => None,
        // Unknown console: only the raw-sector framing tells us it is a CD.
        _ if cd_raw => Some(DiscFormat::Cd),
        _ => None,
    }
}

/// Detect a cartridge platform from a header magic. Extension-matching headers
/// are tried first so an ambiguous magic resolves to the format the file claims
/// to be. Copier headers only participate when they carry a real signature
/// (Game Doctor magic, Super Wild Card ID bytes); the size-only PCE copier
/// header matches no magic and is never used here.
fn detect_cartridge_platform(prefix: &[u8], extension: Option<&str>) -> Option<&'static str> {
    let mut ordered: Vec<KnownRomHeader> = KnownRomHeader::ALL.to_vec();
    if let Some(extension) = extension {
        ordered.sort_by_key(|header| !header.matches_extension(extension));
    }
    for header in ordered {
        // A zero-filled 512-byte prefix is common in unrelated binary/audio tracks. It is only a
        // meaningful SNES copier-header signal when the file also claims a SNES extension.
        if header == KnownRomHeader::SmcZero
            && !extension.is_some_and(|extension| header.matches_extension(extension))
        {
            continue;
        }
        if header.signature_matches(prefix)
            && let Some(console) = platform_detection::platform_for_rom_header(header)
        {
            return Some(console);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_is_empty_only_without_platform_and_medium() {
        assert!(RomIdentity::default().is_empty());
        let platform_only = RomIdentity {
            platform: Some(platform::NES),
            disc_format: None,
        };
        let medium_only = RomIdentity {
            platform: None,
            disc_format: Some(DiscFormat::Cd),
        };
        assert!(!platform_only.is_empty());
        assert!(!medium_only.is_empty());
    }

    #[test]
    fn identity_prefix_caps_at_two_mib_and_reports_when_full() {
        const CAP: usize = 2 * 1024 * 1024;
        let mut prefix = IdentityPrefix::new();
        assert!(!prefix.is_full());
        prefix.push(&vec![0u8; CAP - 1]);
        assert!(!prefix.is_full());
        prefix.push(&[0u8; 1]);
        assert!(prefix.is_full());
        prefix.push(&[0u8; 5]);
        assert_eq!(prefix.buf.len(), CAP);
        assert_eq!(prefix.consumed, CAP as u64 + 5);
    }

    #[test]
    fn identity_prefix_keeps_only_the_bytes_that_fit_the_cap() {
        const CAP: usize = 2 * 1024 * 1024;
        let mut prefix = IdentityPrefix::new();
        prefix.push(&vec![1u8; CAP - 10]);
        prefix.push(&[2u8; 100]);
        assert_eq!(prefix.buf.len(), CAP);
        assert_eq!(
            &prefix.buf[CAP - 11..],
            &[1u8, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]
        );
    }

    #[test]
    fn nintendo_card_platforms_have_no_optical_medium_even_when_raw_framed() {
        assert_eq!(medium_for(Some(platform::NDS), true, false, 0), None);
        assert_eq!(medium_for(Some(platform::N3DS), true, false, 0), None);
        assert_eq!(
            medium_for(Some(platform::NES), true, false, 0),
            Some(DiscFormat::Cd)
        );
    }

    #[test]
    fn ambiguous_cartridge_magic_resolves_to_the_claimed_extension() {
        // The GBA logo magic at 0x04 and the DS copy at 0xC0 both match.
        let mut prefix = vec![0u8; 0xC4];
        prefix[0x04..0x08].copy_from_slice(&[0x24, 0xFF, 0xAE, 0x51]);
        prefix[0xC0..0xC4].copy_from_slice(&[0x24, 0xFF, 0xAE, 0x51]);
        assert_eq!(
            detect_cartridge_platform(&prefix, Some(".nds")),
            Some(platform::NDS)
        );
        assert_eq!(
            detect_cartridge_platform(&prefix, Some(".gba")),
            Some(platform::GBA)
        );
    }

    const PVD_LBA: usize = 16;

    /// Build a 2048-framed image of `sector_count` blank logical sectors.
    fn logical_image(sector_count: usize) -> Vec<u8> {
        vec![0u8; sector_count * USER_SECTOR_BYTES]
    }

    fn write(buffer: &mut [u8], offset: usize, data: &[u8]) {
        buffer[offset..offset + data.len()].copy_from_slice(data);
    }

    #[test]
    fn detects_psp_homebrew_pbp_with_empty_psar() {
        let mut pbp = vec![0u8; 0x100];
        write(&mut pbp, 0, &[0x00, b'P', b'B', b'P']);
        for section in 0..7 {
            write(&mut pbp, 8 + section * 4, &0x28u32.to_le_bytes());
        }
        write(&mut pbp, 0x24, &0x100u32.to_le_bytes());
        let identity = detect_rom_identity(&pbp, pbp.len() as u64, Some(".PBP"));
        assert_eq!(identity.platform, Some(platform::PSP));
        // A PSAR inside the file (a PlayStation disc PBP) is not PSP homebrew.
        write(&mut pbp, 0x24, &0x80u32.to_le_bytes());
        assert_eq!(
            detect_rom_identity(&pbp, pbp.len() as u64, Some(".pbp")).platform,
            None
        );
    }

    #[test]
    fn invalid_pbp_section_tables_do_not_identify_as_psp() {
        let mut pbp = vec![0; 0x100];
        write(&mut pbp, 0, b"\0PBP");
        for section in 0..7 {
            write(&mut pbp, 8 + section * 4, &0x28_u32.to_le_bytes());
        }
        write(&mut pbp, 0x24, &0x100_u32.to_le_bytes());
        for (field, offset) in [(8, 0_u32), (12, 0x27), (0x20, 0x101)] {
            let mut invalid = pbp.clone();
            write(&mut invalid, field, &offset.to_le_bytes());
            assert_eq!(
                detect_rom_identity(&invalid, 0x100, Some(".pbp")).platform,
                None
            );
        }
    }

    #[test]
    fn detects_dreamcast_gdrom_from_raw_sector() {
        // A 2352 raw sector with CD sync; Dreamcast header in the user data.
        let mut image = vec![0u8; RAW_SECTOR_BYTES * 8];
        write(&mut image, 0, &CD_SYNC);
        image[15] = 0x01; // Mode 1 → user data at offset 16.
        write(&mut image, 16, b"SEGA SEGAKATANA ");
        let identity = detect_rom_identity(&image, image.len() as u64, Some(".bin"));
        assert_eq!(identity.platform, Some(platform::DREAMCAST));
        assert_eq!(identity.disc_format, Some(DiscFormat::GdRom));
    }

    #[test]
    fn plain_iso9660_bin_reports_a_cd_medium_only_for_bin_or_no_extension() {
        let mut image = logical_image(20);
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES, &[1]);
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES + 1, b"CD001");
        let len = image.len() as u64;
        for extension in [Some(".bin"), Some(".BIN"), None] {
            let identity = detect_rom_identity(&image, len, extension);
            assert_eq!(identity.disc_format, Some(DiscFormat::Cd), "{extension:?}");
        }
        // `.iso` keeps its medium-less identity, and a size off the sector grid is not a disc image.
        assert_eq!(
            detect_rom_identity(&image, len, Some(".iso")).disc_format,
            None
        );
        assert_eq!(
            detect_rom_identity(&image, len + 1, Some(".bin")).disc_format,
            None
        );
        // The medium follows the total length: up to 450,000 sectors is a CD, one sector more a DVD.
        assert_eq!(
            detect_rom_identity(&image, CD_ISO_MAX_BYTES, Some(".bin")).disc_format,
            Some(DiscFormat::Cd)
        );
        assert_eq!(
            detect_rom_identity(&image, CD_ISO_MAX_BYTES + 2048, Some(".bin")).disc_format,
            Some(DiscFormat::Dvd)
        );
        // A cartridge-sized `.bin` of whole sectors with no descriptor is not a disc.
        let cartridge = vec![0x5a_u8; 2048 * 256];
        assert!(detect_rom_identity(&cartridge, cartridge.len() as u64, Some(".bin")).is_empty());
    }

    #[test]
    fn detects_gamecube_dvd_from_logical_image() {
        let mut image = logical_image(4);
        write(&mut image, 0x1C, &0xC233_9F3Du32.to_be_bytes());
        let identity = detect_rom_identity(&image, image.len() as u64, Some(".iso"));
        assert_eq!(identity.platform, Some(platform::GAMECUBE));
        assert_eq!(identity.disc_format, Some(DiscFormat::Dvd));
    }

    /// Minimal ISO 9660 logical image with a SYSTEM.CNF holding `config` at LBA 20.
    fn iso_with_system_cnf(config: &[u8]) -> Vec<u8> {
        let mut image = logical_image(32);
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES, &[1]);
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES + 1, b"CD001");
        // Root directory record at PVD offset 156 → LBA 18.
        let root_lba = 18u32;
        let mut root = vec![0u8; 34];
        root[0] = root.len() as u8;
        root[2..6].copy_from_slice(&root_lba.to_le_bytes());
        root[10..14].copy_from_slice(&(USER_SECTOR_BYTES as u32).to_le_bytes());
        root[32] = 1;
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES + 156, &root);
        // SYSTEM.CNF entry in the root directory extent, pointing at LBA 20.
        let name = b"SYSTEM.CNF;1";
        let mut entry = vec![0u8; 33 + name.len()];
        entry[0] = entry.len() as u8;
        entry[2..6].copy_from_slice(&20u32.to_le_bytes());
        entry[10..14].copy_from_slice(&(config.len() as u32).to_le_bytes());
        entry[32] = name.len() as u8;
        entry[33..].copy_from_slice(name);
        write(&mut image, root_lba as usize * USER_SECTOR_BYTES, &entry);
        write(&mut image, 20 * USER_SECTOR_BYTES, config);
        image
    }

    /// Minimal ISO 9660 logical image with a SYSTEM.CNF naming BOOT2 - detected as PS2, whose
    /// optical medium then depends on the total length (CD below the DVD threshold, DVD above).
    fn ps2_iso_image() -> Vec<u8> {
        iso_with_system_cnf(b"BOOT2 = cdrom0:\\SLUS_200.01;1\r\n")
    }

    #[test]
    fn disc_game_code_is_read_through_prefix_framing() {
        let prefix = iso_with_system_cnf(b"BOOT = cdrom:\\SLUS_005.94;1\r\n");
        assert_eq!(
            detect_disc_game_code(&prefix),
            Some("SLUS-00594".to_string())
        );
        assert_eq!(detect_disc_game_code(&prefix[..16]), None);
    }

    #[test]
    fn classifies_ps2_medium_by_size() {
        let image = ps2_iso_image();

        let small = detect_rom_identity(&image, 600 * 1024 * 1024, Some(".iso"));
        assert_eq!(small.platform, Some(platform::PS2));
        assert_eq!(small.disc_format, Some(DiscFormat::Cd));

        let large = detect_rom_identity(&image, 2 * 1024 * 1024 * 1024, Some(".iso"));
        assert_eq!(large.disc_format, Some(DiscFormat::Dvd));

        // Without UDF the medium follows CD capacity, as native CHD inference does.
        let full_cd = detect_rom_identity(&image, CD_ISO_MAX_BYTES, Some(".bin"));
        assert_eq!(full_cd.disc_format, Some(DiscFormat::Cd));
        let past_cd = detect_rom_identity(&image, CD_ISO_MAX_BYTES + 2048, Some(".bin"));
        assert_eq!(past_cd.disc_format, Some(DiscFormat::Dvd));
    }

    #[test]
    fn udf_marks_small_cooked_images_as_dvd_and_raw_framing_stays_cd() {
        let udf_sector = 17 * USER_SECTOR_BYTES;
        // A PS2 DVD below the size cut is a DVD when it carries the ISO9660/UDF bridge.
        let mut ps2 = ps2_iso_image();
        write(&mut ps2, udf_sector + 1, b"NSR02");
        let small = detect_rom_identity(&ps2, 600 * 1024 * 1024, Some(".iso"));
        assert_eq!(small.platform, Some(platform::PS2));
        assert_eq!(small.disc_format, Some(DiscFormat::Dvd));

        // The PVD fallback names PS2, not PS1, for a small UDF image.
        let mut fallback = logical_image(32);
        write(&mut fallback, PVD_LBA * USER_SECTOR_BYTES, &[1]);
        write(&mut fallback, PVD_LBA * USER_SECTOR_BYTES + 1, b"CD001");
        write(
            &mut fallback,
            PVD_LBA * USER_SECTOR_BYTES + 8,
            b"PLAYSTATION",
        );
        // Without UDF the fallback splits PS1 from PS2 exactly at the size cut.
        let below = detect_rom_identity(&fallback, PS2_DVD_THRESHOLD_BYTES - 1, Some(".bin"));
        assert_eq!(below.platform, Some(platform::PS1));
        let at = detect_rom_identity(&fallback, PS2_DVD_THRESHOLD_BYTES, Some(".bin"));
        assert_eq!(at.platform, Some(platform::PS2));
        write(&mut fallback, udf_sector + 1, b"NSR03");
        let identity = detect_rom_identity(&fallback, 600 * 1024 * 1024, Some(".bin"));
        assert_eq!(identity.platform, Some(platform::PS2));
        assert_eq!(identity.disc_format, Some(DiscFormat::Dvd));

        // Unknown console: a UDF `.bin` is a DVD, with or without ISO9660.
        let mut plain = logical_image(32);
        write(&mut plain, udf_sector + 1, b"NSR02");
        let len = plain.len() as u64;
        assert_eq!(
            detect_rom_identity(&plain, len, Some(".bin")).disc_format,
            Some(DiscFormat::Dvd)
        );
        write(&mut plain, PVD_LBA * USER_SECTOR_BYTES + 1, b"CD001");
        assert_eq!(
            detect_rom_identity(&plain, len, None).disc_format,
            Some(DiscFormat::Dvd)
        );

        // A raw PS2 CD past the size cut keeps its CD medium.
        let mut raw = vec![0u8; RAW_SECTOR_BYTES * 32];
        for sector in 0..32 {
            write(&mut raw, sector * RAW_SECTOR_BYTES, &CD_SYNC);
            raw[sector * RAW_SECTOR_BYTES + 15] = 0x02;
        }
        let ps2_cd = ps2_iso_image();
        for sector in 0..32 {
            let user = &ps2_cd[sector * USER_SECTOR_BYTES..(sector + 1) * USER_SECTOR_BYTES];
            write(&mut raw, sector * RAW_SECTOR_BYTES + 24, user);
        }
        let identity = detect_rom_identity(&raw, 900 * 1024 * 1024, Some(".bin"));
        assert_eq!(identity.platform, Some(platform::PS2));
        assert_eq!(identity.disc_format, Some(DiscFormat::Cd));
    }

    #[test]
    fn falls_back_to_pvd_system_identifier_when_system_cnf_is_beyond_the_prefix() {
        // A PVD naming PLAYSTATION whose SYSTEM.CNF extent points far past the
        // bounded prefix (Worms (USA): LBA 55691) - BOOT/BOOT2 is unreadable, so
        // framing and size split PS1 from PS2.
        let mut image = logical_image(32);
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES, &[1]);
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES + 1, b"CD001");
        write(&mut image, PVD_LBA * USER_SECTOR_BYTES + 8, b"PLAYSTATION");

        let small = detect_rom_identity(&image, 600 * 1024 * 1024, Some(".bin"));
        assert_eq!(small.platform, Some(platform::PS1));
        assert_eq!(small.disc_format, Some(DiscFormat::Cd));

        let large = detect_rom_identity(&image, 2 * 1024 * 1024 * 1024, Some(".iso"));
        assert_eq!(large.platform, Some(platform::PS2));
        assert_eq!(large.disc_format, Some(DiscFormat::Dvd));
    }

    #[test]
    fn prefix_detect_with_total_len_overrides_consumed_length() {
        // A streaming producer fills the prefix from only the head of the stream, so the prefix's
        // own consumed length is far below the DVD threshold; `detect` would call it a CD. Passing
        // the known final length resolves the PS2 medium correctly mid-extraction.
        let image = ps2_iso_image();
        let mut prefix = IdentityPrefix::new();
        prefix.push(&image);
        assert!((image.len() as u64) < PS2_DVD_THRESHOLD_BYTES);

        let consumed = prefix.detect(Some(".iso"));
        assert_eq!(consumed.platform, Some(platform::PS2));
        assert_eq!(consumed.disc_format, Some(DiscFormat::Cd));

        let with_total = prefix.detect_with_total_len(2 * 1024 * 1024 * 1024, Some(".iso"));
        assert_eq!(with_total.platform, Some(platform::PS2));
        assert_eq!(with_total.disc_format, Some(DiscFormat::Dvd));
    }

    #[test]
    fn detects_cartridge_platform_without_medium() {
        let mut rom = vec![0u8; 0x8000];
        write(&mut rom, 0, b"NES\x1A");
        let identity = detect_rom_identity(&rom, rom.len() as u64, Some(".nes"));
        assert_eq!(identity.platform, Some(platform::NES));
        assert_eq!(identity.disc_format, None);
    }

    #[test]
    fn unknown_input_yields_nothing() {
        let noise = vec![0x42u8; 0x8000];
        let identity = detect_rom_identity(&noise, noise.len() as u64, Some(".bin"));
        assert!(identity.is_empty());
    }

    #[test]
    fn zero_filled_binary_track_is_not_misidentified_as_snes() {
        let track = vec![0u8; 0x8000];

        assert!(detect_rom_identity(&track, track.len() as u64, Some(".bin")).is_empty());
        assert!(detect_rom_identity(&track, track.len() as u64, None).is_empty());
        // Any SNES dump/copier extension corroborates the zero copier header, not just `.smc`.
        for extension in [".smc", ".sfc", ".swc", ".fig", ".gd3"] {
            assert_eq!(
                detect_rom_identity(&track, track.len() as u64, Some(extension)).platform,
                Some(platform::SNES),
                "extension {extension} should corroborate the zero copier header"
            );
        }
    }

    #[test]
    fn swc_id_bytes_identify_snes_without_extension_corroboration() {
        let mut dump = vec![0u8; 0x8000];
        dump[8] = 0xAA;
        dump[9] = 0xBB;
        dump[10] = 0x04;

        // The Super Wild Card ID bytes are a positive signal, so no extension is needed.
        for extension in [None, Some(".bin"), Some(".swc"), Some(".smc")] {
            assert_eq!(
                detect_rom_identity(&dump, dump.len() as u64, extension).platform,
                Some(platform::SNES),
                "extension {extension:?} should detect the SWC copier header"
            );
        }
    }

    #[test]
    fn unknown_raw_cd_is_at_least_cd() {
        let mut image = vec![0x11u8; RAW_SECTOR_BYTES * 4];
        write(&mut image, 0, &CD_SYNC);
        let identity = detect_rom_identity(&image, image.len() as u64, Some(".bin"));
        assert_eq!(identity.platform, None);
        assert_eq!(identity.disc_format, Some(DiscFormat::Cd));
    }

    #[test]
    fn read_sectors_bounds_output_to_prefix_for_untrusted_count() {
        // A crafted ISO 9660 extent length must never force a huge reservation: read_sectors
        // caps the allocation at the prefix it actually holds and its loop stops at the prefix
        // end (the d33c890d clamp). Without the clamp this call reserves ~8 TB and aborts.
        let prefix = vec![0x5Au8; 4 * USER_SECTOR_BYTES];
        let disc = PrefixDisc {
            bytes: &prefix,
            frame: USER_SECTOR_BYTES,
            data_offset: 0,
        };
        let out = disc.read_sectors(0, u32::MAX).expect("bounded read");
        assert_eq!(out.len(), prefix.len());
    }

    #[test]
    fn write_into_emits_present_fields_only() {
        let mut full = serde_json::Map::new();
        RomIdentity {
            platform: Some(platform::GAMECUBE),
            disc_format: Some(DiscFormat::Dvd),
        }
        .write_into(&mut full);
        assert_eq!(full["platform"], serde_json::json!("Nintendo GameCube"));
        assert_eq!(full["disc_format"], serde_json::json!("DVD"));

        let mut cartridge = serde_json::Map::new();
        RomIdentity {
            platform: Some(platform::NES),
            disc_format: None,
        }
        .write_into(&mut cartridge);
        assert_eq!(
            cartridge["platform"],
            serde_json::json!("Nintendo Entertainment System")
        );
        assert!(!cartridge.contains_key("disc_format"));

        let mut empty = serde_json::Map::new();
        RomIdentity::default().write_into(&mut empty);
        assert!(empty.is_empty());
    }
}

#[cfg(test)]
#[path = "../tests/unit/rom_identity.rs"]
mod pbp_tests;
