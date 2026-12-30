//! Console/platform detection for ROM identification.
//!
//! Chooses the hash database used by identify. Cartridges reuse header
//! signatures; discs use system-area or ISO9660 signatures because their
//! extensions are ambiguous. The container layer supplies decoded 2048-byte
//! sectors through [`DiscSectorSource`]. Unknown inputs return `None`.

use std::io;

use rom_weaver_core::{DetectionConfidence, DetectionEvidence, PlatformCandidate};

use crate::rom_headers::KnownRomHeader;

/// Canonical platform identifiers.
pub mod platform {
    pub const PS1: &str = "Sony PlayStation";
    pub const PS2: &str = "Sony PlayStation 2";
    pub const PSP: &str = "Sony Playstation Portable";
    pub const SATURN: &str = "Sega Saturn";
    pub const DREAMCAST: &str = "Sega Dreamcast";
    pub const SEGA_CD: &str = "Sega Mega CD _ Sega CD";
    pub const PCE_CD: &str = "NEC PC-Engine CD & TurboGrafx-16 CD";
    pub const GAMECUBE: &str = "Nintendo GameCube";
    pub const WII: &str = "Nintendo Wii";
    pub const N3DS: &str = "Nintendo 3DS";
    pub const XBOX: &str = "Microsoft Xbox";
    pub const NDS: &str = "Nintendo DS";

    pub const ATARI_7800: &str = "Atari 7800";
    pub const LYNX: &str = "Atari Lynx";
    pub const NES: &str = "Nintendo Entertainment System";
    pub const FDS: &str = "Nintendo Famicom Disk System";
    pub const SNES: &str = "Nintendo Super Nintendo Entertainment System";
    pub const PCE: &str = "TurboGrafx-16_PC Engine";
    pub const GAME_BOY: &str = "Nintendo Game Boy";
    pub const GBA: &str = "Nintendo Game Boy Advance";
    pub const GENESIS: &str = "Sega Mega Drive _ Genesis";
    pub const MASTER_SYSTEM: &str = "Sega Master System";
    pub const N64: &str = "Nintendo 64";
    pub const NEO_GEO_POCKET: &str = "Neo Geo Pocket";

    pub const GAME_BOY_COLOR: &str = "Nintendo Game Boy Color";
    pub const GAME_GEAR: &str = "Sega Game Gear";
    pub const NEO_GEO_POCKET_COLOR: &str = "Neo Geo Pocket Color";
}

/// Map a detected cartridge header to its identify platform, where one exists.
///
/// Some headers are inherently ambiguous (Game Boy vs Color, SMS vs Game Gear,
/// NGP vs Color); we emit the most common member and let CRC32 lookup decide -
/// a wrong guess simply yields no match, never a false identification. Headers
/// with no corresponding identify database (e.g. MSX) return `None`.
pub const fn platform_for_rom_header(header: KnownRomHeader) -> Option<&'static str> {
    match header {
        KnownRomHeader::A78 => Some(platform::ATARI_7800),
        KnownRomHeader::Lnx => Some(platform::LYNX),
        KnownRomHeader::Nes => Some(platform::NES),
        KnownRomHeader::Fds => Some(platform::FDS),
        KnownRomHeader::SnesCopier
        | KnownRomHeader::SmcZero
        | KnownRomHeader::SmcGameDoctor1
        | KnownRomHeader::SmcGameDoctor2 => Some(platform::SNES),
        KnownRomHeader::PceCopier => Some(platform::PCE),
        KnownRomHeader::GameBoy => Some(platform::GAME_BOY),
        KnownRomHeader::Gba => Some(platform::GBA),
        KnownRomHeader::MegaDrive => Some(platform::GENESIS),
        KnownRomHeader::SmsTmr => Some(platform::MASTER_SYSTEM),
        KnownRomHeader::N64 => Some(platform::N64),
        KnownRomHeader::Nds => Some(platform::NDS),
        KnownRomHeader::NeoGeoPocket => Some(platform::NEO_GEO_POCKET),
        KnownRomHeader::Msx => None,
    }
}

fn header_candidate(platform: &str) -> PlatformCandidate {
    PlatformCandidate {
        platform: platform.to_string(),
        confidence: DetectionConfidence::Strong,
        evidence: DetectionEvidence::HeaderMagic,
    }
}

/// All plausible platforms for a detected cartridge header, most common first.
///
/// The ambiguous families (Game Boy vs Color, Master System vs Game Gear,
/// Neo Geo Pocket vs Color) share one header layout, so both members are
/// returned; the first entry matches [`platform_for_rom_header`].
pub fn platform_candidates_for_rom_header(header: KnownRomHeader) -> Vec<PlatformCandidate> {
    let platforms: &[&str] = match header {
        KnownRomHeader::GameBoy => &[platform::GAME_BOY, platform::GAME_BOY_COLOR],
        KnownRomHeader::SmsTmr => &[platform::MASTER_SYSTEM, platform::GAME_GEAR],
        KnownRomHeader::NeoGeoPocket => &[platform::NEO_GEO_POCKET, platform::NEO_GEO_POCKET_COLOR],
        other => match platform_for_rom_header(other) {
            Some(platform) => return vec![header_candidate(platform)],
            None => return Vec::new(),
        },
    };
    platforms.iter().map(|p| header_candidate(p)).collect()
}

/// 2048-byte logical (Mode-1 / Mode-2 Form-1 user-data) sector size.
pub(crate) const SECTOR_BYTES: usize = 2048;
/// ISO 9660 Primary Volume Descriptor location.
pub(crate) const PVD_LBA: u64 = 16;
/// GameCube disc magic (`0xC2339F3D`, big-endian) at byte offset 0x1C.
pub(crate) const GAMECUBE_MAGIC: u32 = 0xC233_9F3D;
/// Wii disc magic (`0x5D1C9EA3`, big-endian) at byte offset 0x18.
const WII_MAGIC: u32 = 0x5D1C_9EA3;

/// Source of 2048-byte user-data sectors for a disc image.
///
/// Implementors decode the container (CHD/RVZ/CSO/raw) and present logical
/// sectors; `read_sectors` returns `count` consecutive sectors from `lba`
/// concatenated, or fewer bytes at end-of-disc.
pub trait DiscSectorSource {
    fn read_sectors(&self, lba: u64, count: u32) -> io::Result<Vec<u8>>;
}

/// Volume descriptors scanned from LBA 16 for the ECMA-167 (UDF) recognition sequence.
pub const UDF_VRS_SCAN_SECTORS: u32 = 16;

/// True when one 2048-byte volume descriptor is a UDF `NSR02`/`NSR03` descriptor.
pub fn is_udf_nsr_descriptor(sector: &[u8]) -> bool {
    sector.len() >= 6 && sector[0] == 0 && matches!(&sector[1..6], b"NSR02" | b"NSR03")
}

/// True when the volume recognition sequence from LBA 16 announces UDF. DVD media carry
/// UDF (often bridged with ISO 9660); CD-ROM game discs carry ISO 9660 alone, so this
/// separates cooked 2048-byte DVD images from CD images of the same sector size.
pub fn has_udf_descriptor(source: &dyn DiscSectorSource) -> bool {
    source
        .read_sectors(PVD_LBA, UDF_VRS_SCAN_SECTORS)
        .is_ok_and(|bytes| bytes.chunks(SECTOR_BYTES).any(is_udf_nsr_descriptor))
}

/// True when the ISO 9660 PVD names the PlayStation family in its system
/// identifier - "PLAYSTATION" on both PS1 and PS2 discs. A routing fallback for
/// when SYSTEM.CNF (whose BOOT/BOOT2 line separates the two) lies beyond a
/// bounded prefix; the caller splits PS1 from PS2 by framing and size.
pub fn pvd_names_playstation(source: &dyn DiscSectorSource) -> bool {
    matches!(
        source.read_sectors(PVD_LBA, 1),
        Ok(pvd) if pvd.len() >= 19 && pvd[0] == 1 && &pvd[1..6] == b"CD001"
            && pvd[8..].starts_with(b"PLAYSTATION")
    )
}

/// Detect a disc platform from system-area or ISO 9660 signatures.
pub fn detect_disc_platform(source: &dyn DiscSectorSource) -> Option<&'static str> {
    if let Ok(sector0) = source.read_sectors(0, 1)
        && let Some(platform) = detect_from_sector0(&sector0)
    {
        return Some(platform);
    }
    detect_iso9660_platform_entry(source).map(|(platform, _)| platform)
}

/// All plausible platforms for a disc image, most likely first. Disc
/// signatures are unambiguous, so this is at most one candidate today; the
/// list shape keeps parity with the cartridge path.
pub fn detect_disc_platform_candidates(source: &dyn DiscSectorSource) -> Vec<PlatformCandidate> {
    if let Ok(sector0) = source.read_sectors(0, 1)
        && let Some(platform) = detect_from_sector0(&sector0)
    {
        return vec![PlatformCandidate {
            platform: platform.to_string(),
            confidence: DetectionConfidence::Strong,
            evidence: DetectionEvidence::SystemAreaMagic,
        }];
    }
    match detect_iso9660_platform_entry(source) {
        Some((platform, entry)) => vec![PlatformCandidate {
            platform: platform.to_string(),
            confidence: DetectionConfidence::Strong,
            evidence: DetectionEvidence::Iso9660Entry(entry),
        }],
        None => Vec::new(),
    }
}

/// System-area (sector 0) magic checks: Sega CD/Saturn/Dreamcast ASCII headers
/// and GameCube/Wii/3DS magic words.
fn detect_from_sector0(sector0: &[u8]) -> Option<&'static str> {
    if sector0.len() >= 16 {
        let head = &sector0[..16];
        if head.starts_with(b"SEGA SEGASATURN") {
            return Some(platform::SATURN);
        }
        if head.starts_with(b"SEGA SEGAKATANA") {
            return Some(platform::DREAMCAST);
        }
        if head.starts_with(b"SEGADISCSYSTEM") || head.starts_with(b"SEGABOOTDISC") {
            return Some(platform::SEGA_CD);
        }
    }
    if read_be32(sector0, 0x18) == Some(WII_MAGIC) {
        return Some(platform::WII);
    }
    if read_be32(sector0, 0x1C) == Some(GAMECUBE_MAGIC) {
        return Some(platform::GAMECUBE);
    }
    if sector0.len() >= 0x104 && &sector0[0x100..0x104] == b"NCSD" {
        return Some(platform::N3DS);
    }
    None
}

/// ISO 9660 path: read the PVD, walk the root directory, and disambiguate the
/// Sony consoles (PSP via `UMD_DATA.BIN`/`PSP_GAME`; PS2 vs PS1 via the
/// `BOOT2`/`BOOT` line in `SYSTEM.CNF`). Returns the platform and the root
/// directory entry that decided it.
fn detect_iso9660_platform_entry(source: &dyn DiscSectorSource) -> Option<(&'static str, String)> {
    let entries = read_root_directory(source)?;

    let mut system_cnf: Option<(u64, u32)> = None;
    for entry in &entries {
        let name = entry.upper_name();
        if name.starts_with("UMD_DATA.BIN") || name == "PSP_GAME" {
            return Some((platform::PSP, name));
        }
        if name.starts_with("SYSTEM.CNF") {
            system_cnf = Some((entry.lba, entry.len));
        }
    }

    let (lba, len) = system_cnf?;
    let text = &read_file(source, lba, len)?;
    // Check BOOT2 before BOOT: the PS2 token contains the PS1 token.
    if contains(text, b"BOOT2") {
        return Some((platform::PS2, "SYSTEM.CNF".to_string()));
    }
    if contains(text, b"BOOT") {
        return Some((platform::PS1, "SYSTEM.CNF".to_string()));
    }
    None
}

/// Reads the root directory of an ISO 9660 volume, or `None` for a disc without one.
fn read_root_directory(source: &dyn DiscSectorSource) -> Option<Vec<DirEntry>> {
    let pvd = source.read_sectors(PVD_LBA, 1).ok()?;
    // Primary Volume Descriptor: type byte 1, standard identifier "CD001".
    if pvd.len() < 190 || pvd[0] != 1 || &pvd[1..6] != b"CD001" {
        return None;
    }
    // Root directory record lives at offset 156 of the PVD.
    let root_lba = read_le32(&pvd, 156 + 2)? as u64;
    let root_len = read_le32(&pvd, 156 + 10)?;
    read_directory(source, root_lba, root_len)
}

/// Reads a file from its extent, or as much of it as `source` holds.
fn read_file(source: &dyn DiscSectorSource, lba: u64, len: u32) -> Option<Vec<u8>> {
    let sectors = len.div_ceil(SECTOR_BYTES as u32).max(1);
    let mut data = source.read_sectors(lba, sectors).ok()?;
    data.truncate(len as usize);
    Some(data)
}

/// The product code of a PlayStation or PlayStation 2 disc, such as `SLUS-00594`. It comes from the
/// name of the program that `SYSTEM.CNF` starts. `None` when that name holds no code.
pub fn playstation_disc_code(source: &dyn DiscSectorSource) -> Option<String> {
    let entries = read_root_directory(source)?;
    let config = entries
        .iter()
        .find(|entry| entry.upper_name().starts_with("SYSTEM.CNF"))?;
    let text = read_file(source, config.lba, config.len)?;
    let text = String::from_utf8_lossy(&text).to_ascii_uppercase();
    let path = text
        .lines()
        .filter_map(|line| line.split_once('='))
        .find_map(|(key, value)| key.trim().starts_with("BOOT").then_some(value.trim()))?;
    let program = path.rsplit(['\\', '/', ':']).next()?;
    let program = program.split(';').next()?;
    let letters = program.get(..4)?;
    let digits = program
        .get(4..)?
        .chars()
        .filter(|character| !matches!(character, '_' | '-' | '.'))
        .collect::<String>();
    let is_code = letters.bytes().all(|byte| byte.is_ascii_uppercase())
        && digits.len() == 5
        && digits.bytes().all(|byte| byte.is_ascii_digit());
    is_code.then(|| format!("{letters}-{digits}"))
}

pub(crate) struct DirEntry {
    pub(crate) name: Vec<u8>,
    pub(crate) lba: u64,
    pub(crate) len: u32,
}

impl DirEntry {
    fn upper_name(&self) -> String {
        String::from_utf8_lossy(&self.name).to_ascii_uppercase()
    }
}

/// Parse the directory records in a directory's extent.
pub(crate) fn read_directory(
    source: &dyn DiscSectorSource,
    lba: u64,
    len: u32,
) -> Option<Vec<DirEntry>> {
    let sectors = len.div_ceil(SECTOR_BYTES as u32).max(1);
    let buffer = source.read_sectors(lba, sectors).ok()?;
    let mut entries = Vec::new();
    let mut pos = 0usize;
    while pos + 33 <= buffer.len() {
        let record_len = buffer[pos] as usize;
        if record_len == 0 {
            // No more records in this sector; advance to the next boundary.
            let next = (pos / SECTOR_BYTES + 1) * SECTOR_BYTES;
            if next >= buffer.len() {
                break;
            }
            pos = next;
            continue;
        }
        if pos + record_len > buffer.len() {
            break;
        }
        let name_len = buffer[pos + 32] as usize;
        let name_start = pos + 33;
        if name_start + name_len <= buffer.len() {
            entries.push(DirEntry {
                lba: read_le32(&buffer, pos + 2)? as u64,
                len: read_le32(&buffer, pos + 10)?,
                name: buffer[name_start..name_start + name_len].to_vec(),
            });
        }
        pos += record_len;
    }
    Some(entries)
}

pub(crate) fn read_le32(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

pub(crate) fn read_be32(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack
        .windows(needle.len())
        .any(|window| window == needle)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_deadline::within_deadline;

    /// A flat in-memory disc image addressed in 2048-byte sectors.
    struct MemoryDisc {
        bytes: Vec<u8>,
    }

    impl MemoryDisc {
        fn with_sectors(count: usize) -> Self {
            Self {
                bytes: vec![0u8; count * SECTOR_BYTES],
            }
        }

        fn write(&mut self, lba: usize, offset: usize, data: &[u8]) {
            let start = lba * SECTOR_BYTES + offset;
            self.bytes[start..start + data.len()].copy_from_slice(data);
        }
    }

    impl DiscSectorSource for MemoryDisc {
        fn read_sectors(&self, lba: u64, count: u32) -> io::Result<Vec<u8>> {
            let start = lba as usize * SECTOR_BYTES;
            let end = (start + count as usize * SECTOR_BYTES).min(self.bytes.len());
            Ok(self.bytes.get(start..end).unwrap_or(&[]).to_vec())
        }
    }

    /// Build a minimal ISO 9660 directory record (only the fields the parser reads).
    fn dir_record(name: &[u8], lba: u32, len: u32) -> Vec<u8> {
        let mut record = vec![0u8; 33 + name.len()];
        if record.len() % 2 == 1 {
            record.push(0);
        }
        record[0] = record.len() as u8;
        record[2..6].copy_from_slice(&lba.to_le_bytes());
        record[10..14].copy_from_slice(&len.to_le_bytes());
        record[32] = name.len() as u8;
        record[33..33 + name.len()].copy_from_slice(name);
        record
    }

    /// Build a disc with an ISO 9660 PVD whose root directory holds `entries`.
    fn iso_with_root(entries: &[Vec<u8>]) -> MemoryDisc {
        let mut disc = MemoryDisc::with_sectors(32);
        let root_lba = 18u32;
        // PVD at sector 16.
        disc.write(PVD_LBA as usize, 0, &[1]);
        disc.write(PVD_LBA as usize, 1, b"CD001");
        // Root directory record at offset 156 points at `root_lba`.
        let root = dir_record(&[0x00], root_lba, SECTOR_BYTES as u32);
        disc.write(PVD_LBA as usize, 156, &root);
        // Concatenate the entries into the root directory extent.
        let mut offset = 0usize;
        for entry in entries {
            disc.write(root_lba as usize, offset, entry);
            offset += entry.len();
        }
        disc
    }

    #[test]
    fn reads_the_product_code_of_a_playstation_disc() {
        let code = |config: &[u8]| {
            let entry = dir_record(b"SYSTEM.CNF;1", 20, config.len() as u32);
            let mut disc = iso_with_root(&[entry]);
            disc.write(20, 0, config);
            playstation_disc_code(&disc)
        };
        assert_eq!(
            code(b"BOOT = cdrom:\\SLUS_005.94;1\r\nTCB = 4\r\n"),
            Some("SLUS-00594".to_string())
        );
        assert_eq!(
            code(b"TCB = 4\nboot=cdrom:\\EXE\\scps_100.31;1\n"),
            Some("SCPS-10031".to_string())
        );
        assert_eq!(
            code(b"BOOT2 = cdrom0:\\SLES_503.30;1\r\n"),
            Some("SLES-50330".to_string())
        );
        for other in [
            &b"BOOT = cdrom:\\PSX.EXE;1\r\n"[..],
            b"BOOT = cdrom:\\SLUS_005.9;1\r\n",
            b"BOOT = cdrom:\\\xc3\xa9;1\r\n",
            b"TCB = 4\r\n",
            b"",
        ] {
            assert_eq!(code(other), None, "{}", String::from_utf8_lossy(other));
        }
        assert_eq!(playstation_disc_code(&iso_with_root(&[])), None);
        assert_eq!(playstation_disc_code(&MemoryDisc::with_sectors(1)), None);
    }

    #[test]
    fn detects_sega_consoles_from_sector0() {
        let mut saturn = MemoryDisc::with_sectors(1);
        saturn.write(0, 0, b"SEGA SEGASATURN ");
        assert_eq!(detect_disc_platform(&saturn), Some(platform::SATURN));

        let mut dreamcast = MemoryDisc::with_sectors(1);
        dreamcast.write(0, 0, b"SEGA SEGAKATANA ");
        assert_eq!(detect_disc_platform(&dreamcast), Some(platform::DREAMCAST));

        let mut segacd = MemoryDisc::with_sectors(1);
        segacd.write(0, 0, b"SEGADISCSYSTEM  ");
        assert_eq!(detect_disc_platform(&segacd), Some(platform::SEGA_CD));
    }

    #[test]
    fn detects_gamecube_and_wii_magic() {
        let mut gamecube = MemoryDisc::with_sectors(1);
        gamecube.write(0, 0x1C, &GAMECUBE_MAGIC.to_be_bytes());
        assert_eq!(detect_disc_platform(&gamecube), Some(platform::GAMECUBE));

        let mut wii = MemoryDisc::with_sectors(1);
        wii.write(0, 0x18, &WII_MAGIC.to_be_bytes());
        assert_eq!(detect_disc_platform(&wii), Some(platform::WII));
    }

    #[test]
    fn detects_psp_from_umd_data() {
        let disc = iso_with_root(&[
            dir_record(&[0x00], 18, SECTOR_BYTES as u32),
            dir_record(b"UMD_DATA.BIN;1", 20, 64),
        ]);
        assert_eq!(detect_disc_platform(&disc), Some(platform::PSP));
    }

    #[test]
    fn distinguishes_ps2_from_ps1_via_system_cnf() {
        let mut ps2 = iso_with_root(&[dir_record(b"SYSTEM.CNF;1", 20, 40)]);
        ps2.write(20, 0, b"BOOT2 = cdrom0:\\SLUS_200.01;1\r\n");
        assert_eq!(detect_disc_platform(&ps2), Some(platform::PS2));

        let mut ps1 = iso_with_root(&[dir_record(b"SYSTEM.CNF;1", 20, 40)]);
        ps1.write(20, 0, b"BOOT = cdrom:\\SCUS_941.63;1\r\n");
        assert_eq!(detect_disc_platform(&ps1), Some(platform::PS1));
    }

    #[test]
    fn returns_none_for_unknown_disc() {
        let blank = MemoryDisc::with_sectors(32);
        assert_eq!(detect_disc_platform(&blank), None);
    }

    #[test]
    fn maps_cartridge_headers_to_platforms() {
        assert_eq!(
            platform_for_rom_header(KnownRomHeader::Nes),
            Some(platform::NES)
        );
        assert_eq!(
            platform_for_rom_header(KnownRomHeader::Gba),
            Some(platform::GBA)
        );
        assert_eq!(
            platform_for_rom_header(KnownRomHeader::N64),
            Some(platform::N64)
        );
        assert_eq!(
            platform_for_rom_header(KnownRomHeader::SnesCopier),
            Some(platform::SNES)
        );
        assert_eq!(platform_for_rom_header(KnownRomHeader::Msx), None);
    }

    #[test]
    fn ambiguous_header_families_emit_both_candidates_most_common_first() {
        let cases = [
            (
                KnownRomHeader::GameBoy,
                [platform::GAME_BOY, platform::GAME_BOY_COLOR],
            ),
            (
                KnownRomHeader::SmsTmr,
                [platform::MASTER_SYSTEM, platform::GAME_GEAR],
            ),
            (
                KnownRomHeader::NeoGeoPocket,
                [platform::NEO_GEO_POCKET, platform::NEO_GEO_POCKET_COLOR],
            ),
        ];
        for (header, expected) in cases {
            let candidates = platform_candidates_for_rom_header(header);
            let platforms: Vec<_> = candidates.iter().map(|c| c.platform.as_str()).collect();
            assert_eq!(platforms, expected);
            assert!(
                candidates
                    .iter()
                    .all(|c| c.confidence == DetectionConfidence::Strong
                        && c.evidence == DetectionEvidence::HeaderMagic)
            );
            // The old single-result answer stays the first candidate.
            assert_eq!(platform_for_rom_header(header), Some(expected[0]));
        }
    }

    #[test]
    fn unambiguous_header_emits_one_candidate_and_msx_none() {
        let candidates = platform_candidates_for_rom_header(KnownRomHeader::Nes);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].platform, platform::NES);
        assert!(platform_candidates_for_rom_header(KnownRomHeader::Msx).is_empty());
    }

    #[test]
    fn disc_candidates_carry_evidence() {
        let mut saturn = MemoryDisc::with_sectors(1);
        saturn.write(0, 0, b"SEGA SEGASATURN ");
        let candidates = detect_disc_platform_candidates(&saturn);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].platform, platform::SATURN);
        assert_eq!(candidates[0].evidence, DetectionEvidence::SystemAreaMagic);

        let disc = iso_with_root(&[dir_record(b"PSP_GAME", 20, 64)]);
        let candidates = detect_disc_platform_candidates(&disc);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].platform, platform::PSP);
        assert_eq!(
            candidates[0].evidence,
            DetectionEvidence::Iso9660Entry("PSP_GAME".to_string())
        );

        assert!(detect_disc_platform_candidates(&MemoryDisc::with_sectors(32)).is_empty());
    }

    /// Serves sector 16 cut down to `pvd_len` bytes.
    struct TruncatedPvd {
        disc: MemoryDisc,
        pvd_len: usize,
    }

    impl DiscSectorSource for TruncatedPvd {
        fn read_sectors(&self, lba: u64, count: u32) -> io::Result<Vec<u8>> {
            let mut bytes = self.disc.read_sectors(lba, count)?;
            if lba == PVD_LBA {
                bytes.truncate(self.pvd_len);
            }
            Ok(bytes)
        }
    }

    fn psp_disc() -> MemoryDisc {
        iso_with_root(&[dir_record(b"PSP_GAME", 20, 64)])
    }

    #[test]
    fn pvd_must_be_at_least_190_bytes() {
        let accepted = TruncatedPvd {
            disc: psp_disc(),
            pvd_len: 190,
        };
        assert_eq!(detect_disc_platform(&accepted), Some(platform::PSP));
        // 189 bytes still hold the root record fields, so only the length check rejects it.
        let rejected = TruncatedPvd {
            disc: psp_disc(),
            pvd_len: 189,
        };
        assert_eq!(detect_disc_platform(&rejected), None);
    }

    #[test]
    fn pvd_needs_type_one_and_the_cd001_identifier() {
        let mut wrong_type = psp_disc();
        wrong_type.write(PVD_LBA as usize, 0, &[2]);
        assert_eq!(detect_disc_platform(&wrong_type), None);

        let mut wrong_magic = psp_disc();
        wrong_magic.write(PVD_LBA as usize, 1, b"CD002");
        assert_eq!(detect_disc_platform(&wrong_magic), None);
    }

    #[test]
    fn root_directory_longer_than_one_sector_is_fully_scanned() {
        within_deadline(|| {
            let mut disc = psp_disc();
            let root = dir_record(&[0x00], 18, 2 * SECTOR_BYTES as u32);
            disc.write(PVD_LBA as usize, 156, &root);
            // Sector 18 is empty; the PSP marker sits in the second directory sector.
            disc.write(18, 0, &[0u8; 64]);
            disc.write(19, 0, &dir_record(b"PSP_GAME", 20, 64));
            assert_eq!(detect_disc_platform(&disc), Some(platform::PSP));
        });
    }

    /// A root sector of 34-byte filler records followed by one 42-byte `record`
    /// that ends exactly at the sector end.
    fn disc_with_trailing_record(record: &[u8]) -> MemoryDisc {
        assert_eq!(record.len(), 42);
        let mut disc = MemoryDisc::with_sectors(32);
        let filler = dir_record(&[0x00], 18, SECTOR_BYTES as u32);
        let start = SECTOR_BYTES - record.len();
        for index in 0..start / filler.len() {
            disc.write(18, index * filler.len(), &filler);
        }
        disc.write(18, start, record);
        disc
    }

    fn directory_names(disc: &MemoryDisc) -> Vec<Vec<u8>> {
        read_directory(disc, 18, SECTOR_BYTES as u32)
            .expect("directory")
            .into_iter()
            .map(|entry| entry.name)
            .filter(|name| name != &[0x00])
            .collect()
    }

    #[test]
    fn record_ending_exactly_at_the_buffer_end_is_kept() {
        let disc = disc_with_trailing_record(&dir_record(b"PSP_GAME", 20, 64));
        assert_eq!(directory_names(&disc), [b"PSP_GAME".to_vec()]);
    }

    #[test]
    fn record_declaring_a_length_past_the_buffer_end_is_dropped() {
        let mut record = dir_record(b"PSP_GAME", 20, 64);
        record[0] = 50;
        let disc = disc_with_trailing_record(&record);
        assert!(directory_names(&disc).is_empty());
    }

    #[test]
    fn record_whose_name_runs_past_the_buffer_end_is_skipped() {
        let mut record = dir_record(b"PSP_GAME", 20, 64);
        record[32] = 200;
        let disc = disc_with_trailing_record(&record);
        assert!(directory_names(&disc).is_empty());
    }
}
