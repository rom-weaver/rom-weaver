//! Known ROM copier/intro header signatures and pure detection logic.
//!
//! Many console ROM dumps carry a removable header (copier or intro header)
//! prepended to the real data. This module identifies those headers from a byte
//! prefix or file size so callers can strip or re-attach them. It is pure data +
//! signature matching; the file/IO-driven detection workflow that uses these
//! types lives in `rom-weaver-cli`'s `header_detection_and_finalize`.

pub const ROM_HEADER_BYTES: usize = 512;
pub const ROM_HEADER_SCAN_BYTES: usize = 0x10800;
const XISO_VOLUME_MAGIC: &[u8; 20] = b"MICROSOFT*XBOX*MEDIA";
pub const A78_HEADER_MAGIC: [u8; 9] = *b"ATARI7800";
pub const LNX_HEADER_MAGIC: [u8; 4] = *b"LYNX";
pub const INES_HEADER_MAGIC: [u8; 4] = *b"NES\x1A";
pub const FDS_HEADER_MAGIC: [u8; 3] = *b"FDS";
pub const SMS_TMR_SEGA_MAGIC: [u8; 8] = *b"TMR SEGA";
pub const NGP_COPYRIGHT_MAGIC: [u8; 16] = *b"COPYRIGHT BY SNK";
pub const GBA_HEADER_MAGIC: [u8; 4] = [0x24, 0xFF, 0xAE, 0x51];
pub const GBA_NINTENDO_LOGO: [u8; 156] = [
    0x24, 0xFF, 0xAE, 0x51, 0x69, 0x9A, 0xA2, 0x21, 0x3D, 0x84, 0x82, 0x0A, 0x84, 0xE4, 0x09, 0xAD,
    0x11, 0x24, 0x8B, 0x98, 0xC0, 0x81, 0x7F, 0x21, 0xA3, 0x52, 0xBE, 0x19, 0x93, 0x09, 0xCE, 0x20,
    0x10, 0x46, 0x4A, 0x4A, 0xF8, 0x27, 0x31, 0xEC, 0x58, 0xC7, 0xE8, 0x33, 0x82, 0xE3, 0xCE, 0xBF,
    0x85, 0xF4, 0xDF, 0x94, 0xCE, 0x4B, 0x09, 0xC1, 0x94, 0x56, 0x8A, 0xC0, 0x13, 0x72, 0xA7, 0xFC,
    0x9F, 0x84, 0x4D, 0x73, 0xA3, 0xCA, 0x9A, 0x61, 0x58, 0x97, 0xA3, 0x27, 0xFC, 0x03, 0x98, 0x76,
    0x23, 0x1D, 0xC7, 0x61, 0x03, 0x04, 0xAE, 0x56, 0xBF, 0x38, 0x84, 0x00, 0x40, 0xA7, 0x0E, 0xFD,
    0xFF, 0x52, 0xFE, 0x03, 0x6F, 0x95, 0x30, 0xF1, 0x97, 0xFB, 0xC0, 0x85, 0x60, 0xD6, 0x80, 0x25,
    0xA9, 0x63, 0xBE, 0x03, 0x01, 0x4E, 0x38, 0xE2, 0xF9, 0xA2, 0x34, 0xFF, 0xBB, 0x3E, 0x03, 0x44,
    0x78, 0x00, 0x90, 0xCB, 0x88, 0x11, 0x3A, 0x94, 0x65, 0xC0, 0x7C, 0x63, 0x87, 0xF0, 0x3C, 0xAF,
    0xD6, 0x25, 0xE4, 0x8B, 0x38, 0x0A, 0xAC, 0x72, 0x21, 0xD4, 0xF8, 0x07,
];

/// Identify a standard GBA boot header before offering a checksum write.
/// gbafix: <https://github.com/devkitPro/gba-tools/blob/master/src/gbafix.c>
pub fn header_has_gba_boot_signature(prefix: &[u8]) -> bool {
    prefix.get(0x04..0xA0) == Some(GBA_NINTENDO_LOGO.as_slice()) && prefix.get(0xB2) == Some(&0x96)
}

pub use rom_weaver_core::{N64_BIG_ENDIAN_MAGIC, N64_BYTE_SWAPPED_MAGIC, N64_LITTLE_ENDIAN_MAGIC};
pub const SNES_COPIER_HEADER_MODULUS: u64 = 1024;
pub const PCE_COPIER_HEADER_MODULUS: u64 = 8192;
pub const NSRT_METADATA_OFFSET: usize = 0x1e8;
pub const NSRT_METADATA_MAGIC: [u8; 4] = *b"NSRT";
const SMC_GAME_DOCTOR_1_MAGIC: [u8; 16] = [
    0x00, 0x01, 0x4D, 0x45, 0x20, 0x44, 0x4F, 0x43, 0x54, 0x4F, 0x52, 0x20, 0x53, 0x46, 0x20, 0x33,
];
const SMC_GAME_DOCTOR_2_MAGIC: [u8; 16] = *b"GAME DOCTOR SF 3";
/// Super Wild Card copier ID bytes at header offset 8 (the check NSRT/uCON64 use).
const SWC_ID_OFFSET: usize = 8;
const SWC_ID_MAGIC: [u8; 3] = [0xAA, 0xBB, 0x04];
/// Super Magic Drive ID bytes: the same copier ID pair at the same offset, with
/// the Genesis file type in place of the Super Wild Card's SNES `0x04`.
const SMD_ID_MAGIC: [u8; 3] = [0xAA, 0xBB, 0x06];
pub const GAME_BOY_NINTENDO_LOGO: [u8; 48] = [
    0xCE, 0xED, 0x66, 0x66, 0xCC, 0x0D, 0x00, 0x0B, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0C, 0x00, 0x0D,
    0x00, 0x08, 0x11, 0x1F, 0x88, 0x89, 0x00, 0x0E, 0xDC, 0xCC, 0x6E, 0xE6, 0xDD, 0xDD, 0xD9, 0x99,
    0xBB, 0xBB, 0x67, 0x63, 0x6E, 0x0E, 0xEC, 0xCC, 0xDD, 0xDC, 0x99, 0x9F, 0xBB, 0xB9, 0x33, 0x3E,
];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum KnownRomHeader {
    A78,
    Lnx,
    Nes,
    Fds,
    SnesCopier,
    PceCopier,
    SmcZero,
    SmcGameDoctor1,
    SmcGameDoctor2,
    GameBoy,
    Gba,
    MegaDrive,
    SmsTmr,
    N64,
    Nds,
    NeoGeoPocket,
    Msx,
}

impl KnownRomHeader {
    pub const ALL: [Self; 17] = [
        Self::A78,
        Self::Lnx,
        Self::Nes,
        Self::Fds,
        Self::SnesCopier,
        Self::PceCopier,
        Self::SmcZero,
        Self::SmcGameDoctor1,
        Self::SmcGameDoctor2,
        Self::GameBoy,
        Self::Gba,
        Self::MegaDrive,
        Self::SmsTmr,
        Self::N64,
        Self::Nds,
        Self::NeoGeoPocket,
        Self::Msx,
    ];

    const fn profile_name(self) -> &'static str {
        match self {
            Self::A78 => "No-Intro_A7800.xml",
            Self::Lnx => "No-Intro_LNX.xml",
            Self::Nes => "No-Intro_NES.xml",
            Self::Fds => "No-Intro_FDS.xml",
            Self::SnesCopier => "SNES_COPIER_HEADER",
            Self::PceCopier => "PCE_COPIER_HEADER",
            Self::SmcZero => "SMC",
            Self::SmcGameDoctor1 => "SMC_GAME_DOCTOR_1",
            Self::SmcGameDoctor2 => "SMC_GAME_DOCTOR_2",
            Self::GameBoy => "Game Boy",
            Self::Gba => "Game Boy Advance",
            Self::MegaDrive => "Sega Mega Drive / Genesis",
            Self::SmsTmr => "SMS/GG_TMR_SEGA",
            Self::N64 => "Nintendo 64",
            Self::Nds => "Nintendo DS",
            Self::NeoGeoPocket => "Neo Geo Pocket",
            Self::Msx => "MSX AB",
        }
    }

    pub const fn headered_extension(self) -> &'static str {
        match self {
            Self::A78 => ".a78",
            Self::Lnx => ".lnx",
            Self::Nes => ".nes",
            Self::Fds => ".fds",
            Self::SnesCopier => ".smc",
            Self::PceCopier => ".pce",
            Self::SmcZero | Self::SmcGameDoctor1 | Self::SmcGameDoctor2 => ".smc",
            Self::GameBoy => ".gb",
            Self::Gba => ".gba",
            Self::MegaDrive => ".md",
            Self::SmsTmr => ".sms",
            Self::N64 => ".z64",
            Self::Nds => ".nds",
            Self::NeoGeoPocket => ".ngp",
            Self::Msx => ".mx1",
        }
    }

    pub const fn headerless_extension(self) -> &'static str {
        match self {
            Self::Lnx => ".lyx",
            Self::SmcZero | Self::SmcGameDoctor1 | Self::SmcGameDoctor2 => ".sfc",
            Self::A78 | Self::Nes | Self::Fds => self.headered_extension(),
            Self::SnesCopier => ".sfc",
            Self::PceCopier => ".tg16",
            Self::GameBoy => ".gbc",
            Self::Gba => self.headered_extension(),
            Self::MegaDrive => ".gen",
            Self::SmsTmr => ".gg",
            Self::N64 => ".n64",
            Self::Nds => ".dsi",
            Self::NeoGeoPocket => ".ngc",
            Self::Msx => ".mx2",
        }
    }

    /// Whether the stripped header should return on a patched output by default: format
    /// headers (iNES/fwNES/LNX/A78) carry emulator-required metadata, while SNES/PCE
    /// copier headers are junk left by copier devices - the modern convention (headerless
    /// `.sfc`) drops them. Only meaningful for strippable kinds; internal-header consoles
    /// return true as the safe identity. This is the kind-level default: an NSRT-signed
    /// SNES copier header carries real dump metadata and IS retained - callers with the
    /// stripped bytes in hand check [`header_has_nsrt_metadata`] on top of this.
    pub const fn retained_on_output(self) -> bool {
        !matches!(
            self,
            Self::SnesCopier
                | Self::PceCopier
                | Self::SmcZero
                | Self::SmcGameDoctor1
                | Self::SmcGameDoctor2
        )
    }

    pub const fn data_offset_bytes(self) -> Option<usize> {
        match self {
            Self::A78 => Some(128),
            Self::Lnx => Some(64),
            Self::Nes => Some(16),
            Self::Fds => Some(16),
            Self::SnesCopier
            | Self::PceCopier
            | Self::SmcZero
            | Self::SmcGameDoctor1
            | Self::SmcGameDoctor2 => Some(ROM_HEADER_BYTES),
            Self::GameBoy
            | Self::Gba
            | Self::MegaDrive
            | Self::SmsTmr
            | Self::N64
            | Self::Nds
            | Self::NeoGeoPocket
            | Self::Msx => None,
        }
    }

    const fn scan_bytes_required(self) -> usize {
        match self {
            Self::A78 => 1 + A78_HEADER_MAGIC.len(),
            Self::Lnx => LNX_HEADER_MAGIC.len(),
            Self::Nes => INES_HEADER_MAGIC.len(),
            Self::Fds => FDS_HEADER_MAGIC.len(),
            Self::SnesCopier => SWC_ID_OFFSET + SWC_ID_MAGIC.len(),
            Self::PceCopier => 0,
            Self::SmcZero => ROM_HEADER_BYTES,
            Self::SmcGameDoctor1 => SMC_GAME_DOCTOR_1_MAGIC.len(),
            Self::SmcGameDoctor2 => SMC_GAME_DOCTOR_2_MAGIC.len(),
            Self::GameBoy => 0x134,
            Self::Gba => 0x08,
            Self::MegaDrive => 0x105,
            Self::SmsTmr => 0x7FF8,
            Self::N64 => N64_BIG_ENDIAN_MAGIC.len(),
            Self::Nds => 0xC4,
            Self::NeoGeoPocket => NGP_COPYRIGHT_MAGIC.len(),
            Self::Msx => 2,
        }
    }

    pub fn matches_extension(self, extension_with_dot: &str) -> bool {
        if self
            .headered_extension()
            .eq_ignore_ascii_case(extension_with_dot)
            || self
                .headerless_extension()
                .eq_ignore_ascii_case(extension_with_dot)
        {
            return true;
        }
        match self {
            Self::N64 => ".v64".eq_ignore_ascii_case(extension_with_dot),
            Self::Nds => ".srl".eq_ignore_ascii_case(extension_with_dot),
            // Copier-device dump extensions: Super Wild Card, Pro Fighter, Game Doctor SF.
            Self::SnesCopier | Self::SmcZero | Self::SmcGameDoctor1 | Self::SmcGameDoctor2 => {
                [".swc", ".fig", ".gd3", ".gd7"]
                    .iter()
                    .any(|extension| extension.eq_ignore_ascii_case(extension_with_dot))
            }
            _ => false,
        }
    }

    pub fn signature_matches(self, bytes: &[u8]) -> bool {
        if bytes.len() < self.scan_bytes_required() {
            return false;
        }
        match self {
            Self::A78 => bytes[1..1 + A78_HEADER_MAGIC.len()] == A78_HEADER_MAGIC,
            Self::Lnx => bytes[..LNX_HEADER_MAGIC.len()] == LNX_HEADER_MAGIC,
            Self::Nes => bytes[..INES_HEADER_MAGIC.len()] == INES_HEADER_MAGIC,
            Self::Fds => bytes[..FDS_HEADER_MAGIC.len()] == FDS_HEADER_MAGIC,
            // A Super Wild Card-written copier header carries its ID bytes; plain SMC and PCE
            // copier headers have no magic and are only detectable by size modulus.
            Self::SnesCopier => {
                bytes[SWC_ID_OFFSET..SWC_ID_OFFSET + SWC_ID_MAGIC.len()] == SWC_ID_MAGIC
            }
            Self::PceCopier => false,
            Self::SmcZero => bytes[3..ROM_HEADER_BYTES].iter().all(|value| *value == 0),
            Self::SmcGameDoctor1 => {
                bytes[..SMC_GAME_DOCTOR_1_MAGIC.len()] == SMC_GAME_DOCTOR_1_MAGIC
            }
            Self::SmcGameDoctor2 => {
                bytes[..SMC_GAME_DOCTOR_2_MAGIC.len()] == SMC_GAME_DOCTOR_2_MAGIC
            }
            Self::GameBoy => bytes[0x104..0x134] == GAME_BOY_NINTENDO_LOGO,
            Self::Gba => bytes[0x04..0x08] == GBA_HEADER_MAGIC,
            Self::MegaDrive => bytes[0x100..0x104] == *b"SEGA" || bytes[0x101..0x105] == *b"SEGA",
            Self::SmsTmr => [0x7FF0usize, 0x3FF0, 0x1FF0].iter().any(|offset| {
                bytes.get(*offset..offset.saturating_add(SMS_TMR_SEGA_MAGIC.len()))
                    == Some(SMS_TMR_SEGA_MAGIC.as_slice())
            }),
            Self::N64 => {
                bytes[..N64_BIG_ENDIAN_MAGIC.len()] == N64_BIG_ENDIAN_MAGIC
                    || bytes[..N64_LITTLE_ENDIAN_MAGIC.len()] == N64_LITTLE_ENDIAN_MAGIC
                    || bytes[..N64_BYTE_SWAPPED_MAGIC.len()] == N64_BYTE_SWAPPED_MAGIC
            }
            Self::Nds => bytes[0xC0..0xC4] == GBA_HEADER_MAGIC,
            Self::NeoGeoPocket => bytes[..NGP_COPYRIGHT_MAGIC.len()] == NGP_COPYRIGHT_MAGIC,
            Self::Msx => bytes[..2] == *b"AB",
        }
    }
}

/// Whether a stripped 512-byte SNES copier header carries NSRT dump metadata
/// (the `NSRT` signature at offset 0x1e8). NSRT headers hold real information
/// (title, region, dump checksums) unlike zero-padded copier junk, so output
/// policies retain them - matching the RUP (NINJA2) handler's own
/// normalization, which restores NSRT headers and drops the rest.
pub fn header_has_nsrt_metadata(header: &[u8]) -> bool {
    header.get(NSRT_METADATA_OFFSET..NSRT_METADATA_OFFSET + NSRT_METADATA_MAGIC.len())
        == Some(NSRT_METADATA_MAGIC.as_slice())
}

/// Whether a header prefix declares itself a Super Magic Drive (`.smd`) header.
///
/// This matters because an `.smd` file is *not* a copier-headered ROM whose
/// header can simply be removed: behind the header the ROM is stored in 16 KiB
/// blocks with each block's odd bytes first and its even bytes second. Dropping
/// the header leaves interleaved blocks, not ROM data. The RUP handler's
/// `deinterleave_smd_block` (`rom-weaver-patches/src/rup.rs`) is the code that
/// actually undoes that layout; it recognises the pair alone because SNES is
/// not a possibility on the path it guards, while this check must keep telling
/// the two apart.
///
/// Every `.smd` file is also `512 % 1024` bytes long, exactly the shape the
/// size-based SNES copier-header test looks for, so without this check a
/// misnamed Genesis dump reads as a headered SNES ROM.
pub fn header_declares_smd_interleave(prefix: &[u8]) -> bool {
    prefix.get(SWC_ID_OFFSET..SWC_ID_OFFSET + SMD_ID_MAGIC.len()) == Some(SMD_ID_MAGIC.as_slice())
}

fn known_header_candidates(extension: Option<&str>) -> Vec<KnownRomHeader> {
    let mut candidates = Vec::with_capacity(KnownRomHeader::ALL.len());
    if let Some(extension) = extension {
        for header in KnownRomHeader::ALL {
            if header.matches_extension(extension) {
                candidates.push(header);
            }
        }
    }
    for header in KnownRomHeader::ALL {
        if !candidates.contains(&header) {
            candidates.push(header);
        }
    }
    candidates
}

pub fn detect_known_rom_header_from_prefix(
    prefix: &[u8],
    extension: Option<&str>,
) -> Option<KnownRomHeaderMatch> {
    if has_xiso_volume_descriptor(prefix) {
        return None;
    }
    for header in known_header_candidates(extension) {
        if header.signature_matches(prefix) {
            return Some(KnownRomHeaderMatch {
                header,
                stripped_bytes: header.data_offset_bytes(),
            });
        }
    }
    None
}

/// Both streaming checksums and file-backed stripping MUST use the same header
/// rules. Callers keep their own short-file error handling.
pub fn detect_strippable_rom_header_from_prefix(
    prefix: &[u8],
    total_len: u64,
    extension: Option<&str>,
) -> Option<KnownRomHeaderMatch> {
    if has_xiso_volume_descriptor(prefix) {
        return None;
    }
    let mut matched = detect_known_rom_header_from_prefix(prefix, extension);
    if matched
        .and_then(KnownRomHeaderMatch::stripped_bytes)
        .is_none()
    {
        matched = detect_size_based_copier_header(prefix, extension, total_len);
    }
    matched
}

// XDVDFS sector 32 MUST retain its preceding system area.
// https://github.com/antangelo/xdvdfs/blob/main/xdvdfs-core/src/layout/volume.rs
pub(crate) fn has_xiso_volume_descriptor(prefix: &[u8]) -> bool {
    prefix.get(0x10000..0x10014) == Some(XISO_VOLUME_MAGIC.as_slice())
        && prefix.get(0x107EC..0x10800) == Some(XISO_VOLUME_MAGIC.as_slice())
}

fn detect_size_based_copier_header(
    prefix: &[u8],
    extension: Option<&str>,
    total_len: u64,
) -> Option<KnownRomHeaderMatch> {
    if total_len <= ROM_HEADER_BYTES as u64 {
        return None;
    }
    let extension = extension?;
    let header = if [".smc", ".sfc"]
        .iter()
        .any(|candidate| extension.eq_ignore_ascii_case(candidate))
        && total_len % SNES_COPIER_HEADER_MODULUS == ROM_HEADER_BYTES as u64
    {
        KnownRomHeader::SnesCopier
    } else if [".pce", ".tg16"]
        .iter()
        .any(|candidate| extension.eq_ignore_ascii_case(candidate))
        && total_len % PCE_COPIER_HEADER_MODULUS == ROM_HEADER_BYTES as u64
    {
        KnownRomHeader::PceCopier
    } else {
        return None;
    };
    if header_declares_smd_interleave(prefix) {
        tracing::debug!(
            ?header,
            total_len,
            extension,
            "size matches a copier header but the bytes declare a Super Magic Drive interleave; not stripping"
        );
        return None;
    }
    Some(KnownRomHeaderMatch {
        header,
        stripped_bytes: Some(ROM_HEADER_BYTES),
    })
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct KnownRomHeaderMatch {
    pub header: KnownRomHeader,
    pub stripped_bytes: Option<usize>,
}

impl KnownRomHeaderMatch {
    pub const fn profile_name(self) -> &'static str {
        self.header.profile_name()
    }

    pub const fn stripped_bytes(self) -> Option<usize> {
        self.stripped_bytes
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StripHeaderResult {
    pub header_bytes: Vec<u8>,
    pub matched_header: Option<KnownRomHeaderMatch>,
}

#[cfg(test)]
#[path = "../tests/unit/rom_headers_xiso.rs"]
mod xiso_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nsrt_metadata_detected_in_snes_copier_header() {
        let mut header = vec![0_u8; ROM_HEADER_BYTES];
        header[NSRT_METADATA_OFFSET..NSRT_METADATA_OFFSET + NSRT_METADATA_MAGIC.len()]
            .copy_from_slice(&NSRT_METADATA_MAGIC);
        assert!(header_has_nsrt_metadata(&header));
    }

    #[test]
    fn zero_copier_header_has_no_nsrt_metadata() {
        assert!(!header_has_nsrt_metadata(&vec![0_u8; ROM_HEADER_BYTES]));
    }

    #[test]
    fn short_format_header_has_no_nsrt_metadata() {
        // A 16-byte iNES header can never cover the NSRT offset; the check must
        // not read past the header slice into ROM payload bytes.
        assert!(!header_has_nsrt_metadata(&[0_u8; 16]));
    }

    #[test]
    fn a_super_magic_drive_header_is_recognised() {
        let mut header = vec![0_u8; ROM_HEADER_BYTES];
        header[SWC_ID_OFFSET..SWC_ID_OFFSET + SMD_ID_MAGIC.len()].copy_from_slice(&SMD_ID_MAGIC);
        assert!(header_declares_smd_interleave(&header));
    }

    #[test]
    fn a_super_wild_card_header_is_not_a_super_magic_drive_header() {
        // The two differ only in the type byte: SNES 0x04 against Genesis 0x06.
        let mut header = vec![0_u8; ROM_HEADER_BYTES];
        header[SWC_ID_OFFSET..SWC_ID_OFFSET + SWC_ID_MAGIC.len()].copy_from_slice(&SWC_ID_MAGIC);
        assert!(!header_declares_smd_interleave(&header));
    }

    #[test]
    fn shared_header_detection_keeps_extension_order_and_signatures() {
        assert_eq!(
            known_header_candidates(Some(".smc"))[..4],
            [
                KnownRomHeader::SnesCopier,
                KnownRomHeader::SmcZero,
                KnownRomHeader::SmcGameDoctor1,
                KnownRomHeader::SmcGameDoctor2,
            ]
        );

        let mut super_wild_card = vec![0_u8; ROM_HEADER_BYTES];
        super_wild_card[SWC_ID_OFFSET..SWC_ID_OFFSET + SWC_ID_MAGIC.len()]
            .copy_from_slice(&SWC_ID_MAGIC);
        let detected =
            detect_strippable_rom_header_from_prefix(&super_wild_card, 32 * 1024, Some(".smc"))
                .expect("signature copier header");
        assert_eq!(detected.header, KnownRomHeader::SnesCopier);
        assert_eq!(detected.stripped_bytes(), Some(ROM_HEADER_BYTES));

        let mut ines = vec![0_u8; 16];
        ines[..INES_HEADER_MAGIC.len()].copy_from_slice(&INES_HEADER_MAGIC);
        let detected = detect_strippable_rom_header_from_prefix(&ines, 16, Some(".bin"))
            .expect("iNES signature header");
        assert_eq!(detected.header, KnownRomHeader::Nes);
        assert_eq!(detected.stripped_bytes(), Some(16));
    }

    #[test]
    fn shared_header_detection_uses_copier_size_rules_but_keeps_smd_interleave() {
        let mut plain_copier_header = vec![0x55; ROM_HEADER_BYTES];
        plain_copier_header[SWC_ID_OFFSET..SWC_ID_OFFSET + SMD_ID_MAGIC.len()]
            .copy_from_slice(&[0xAA, 0xBB, 0x05]);
        let total_len = 32 * 1024 + ROM_HEADER_BYTES as u64;
        let detected =
            detect_strippable_rom_header_from_prefix(&plain_copier_header, total_len, Some(".smc"))
                .expect("size-based SNES copier header");
        assert_eq!(detected.header, KnownRomHeader::SnesCopier);
        assert_eq!(detected.stripped_bytes(), Some(ROM_HEADER_BYTES));

        let mut smd_header = vec![0x55; ROM_HEADER_BYTES];
        smd_header[SWC_ID_OFFSET..SWC_ID_OFFSET + SMD_ID_MAGIC.len()]
            .copy_from_slice(&SMD_ID_MAGIC);
        for extension in [".smc", ".sfc"] {
            assert_eq!(
                detect_strippable_rom_header_from_prefix(&smd_header, total_len, Some(extension)),
                None,
                "SMD data must not be interpreted as a {extension} copier header"
            );
        }
    }

    #[test]
    fn every_header_reports_its_profile_name_and_output_policy() {
        let expected: [(KnownRomHeader, &str, bool); 17] = [
            (KnownRomHeader::A78, "No-Intro_A7800.xml", true),
            (KnownRomHeader::Lnx, "No-Intro_LNX.xml", true),
            (KnownRomHeader::Nes, "No-Intro_NES.xml", true),
            (KnownRomHeader::Fds, "No-Intro_FDS.xml", true),
            (KnownRomHeader::SnesCopier, "SNES_COPIER_HEADER", false),
            (KnownRomHeader::PceCopier, "PCE_COPIER_HEADER", false),
            (KnownRomHeader::SmcZero, "SMC", false),
            (KnownRomHeader::SmcGameDoctor1, "SMC_GAME_DOCTOR_1", false),
            (KnownRomHeader::SmcGameDoctor2, "SMC_GAME_DOCTOR_2", false),
            (KnownRomHeader::GameBoy, "Game Boy", true),
            (KnownRomHeader::Gba, "Game Boy Advance", true),
            (KnownRomHeader::MegaDrive, "Sega Mega Drive / Genesis", true),
            (KnownRomHeader::SmsTmr, "SMS/GG_TMR_SEGA", true),
            (KnownRomHeader::N64, "Nintendo 64", true),
            (KnownRomHeader::Nds, "Nintendo DS", true),
            (KnownRomHeader::NeoGeoPocket, "Neo Geo Pocket", true),
            (KnownRomHeader::Msx, "MSX AB", true),
        ];
        for (header, name, retained) in expected {
            let matched = KnownRomHeaderMatch {
                header,
                stripped_bytes: None,
            };
            assert_eq!(matched.profile_name(), name);
            assert_eq!(header.retained_on_output(), retained, "{name}");
        }
    }

    #[test]
    fn copier_and_console_specific_extensions_are_recognised() {
        assert!(KnownRomHeader::N64.matches_extension(".V64"));
        assert!(KnownRomHeader::Nds.matches_extension(".srl"));
        assert!(!KnownRomHeader::Gba.matches_extension(".srl"));
        assert!(!KnownRomHeader::Nes.matches_extension(".v64"));
        assert!(KnownRomHeader::SnesCopier.matches_extension(".fig"));
        assert!(!KnownRomHeader::N64.matches_extension(".srl"));
    }

    #[test]
    fn signatures_match_at_exactly_the_required_prefix_length() {
        // SWC ID bytes end at offset 11, so an 11-byte prefix is long enough.
        let mut swc = [0u8; 11];
        swc[SWC_ID_OFFSET..].copy_from_slice(&SWC_ID_MAGIC);
        assert!(KnownRomHeader::SnesCopier.signature_matches(&swc));
        assert!(!KnownRomHeader::SnesCopier.signature_matches(&swc[..10]));

        let mut a78 = [0u8; 10];
        a78[1..].copy_from_slice(&A78_HEADER_MAGIC);
        assert!(KnownRomHeader::A78.signature_matches(&a78));
        assert!(!KnownRomHeader::A78.signature_matches(&a78[..9]));
    }

    #[test]
    fn mega_drive_sega_tag_matches_at_either_offset() {
        let mut at_100 = vec![0u8; 0x105];
        at_100[0x100..0x104].copy_from_slice(b"SEGA");
        let mut at_101 = vec![0u8; 0x105];
        at_101[0x101..0x105].copy_from_slice(b"SEGA");
        assert!(KnownRomHeader::MegaDrive.signature_matches(&at_100));
        assert!(KnownRomHeader::MegaDrive.signature_matches(&at_101));
        assert!(!KnownRomHeader::MegaDrive.signature_matches(&[0u8; 0x105]));
    }

    #[test]
    fn n64_matches_each_byte_order_alone_and_msx_needs_ab() {
        for magic in [
            [0x80, 0x37, 0x12, 0x40],
            [0x40, 0x12, 0x37, 0x80],
            [0x37, 0x80, 0x40, 0x12],
        ] {
            assert!(
                KnownRomHeader::N64.signature_matches(&magic),
                "{magic:02x?}"
            );
        }
        assert!(!KnownRomHeader::N64.signature_matches(&[0x12, 0x34, 0x56, 0x78]));
        assert!(KnownRomHeader::Msx.signature_matches(b"AB"));
        assert!(!KnownRomHeader::Msx.signature_matches(b"XY"));
    }

    #[test]
    fn size_based_copier_detection_needs_matching_extension_and_modulus() {
        let prefix = [0xFFu8; 16];
        let detect = |extension: &str, total_len: u64| {
            detect_size_based_copier_header(&prefix, Some(extension), total_len)
                .map(|matched| matched.header)
        };
        // SNES: 512 mod 1024 with .smc/.sfc.
        assert_eq!(detect(".smc", 33_280), Some(KnownRomHeader::SnesCopier));
        assert_eq!(detect(".smc", 33_281), None);
        // PCE: 512 mod 8192 with .pce/.tg16 only.
        assert_eq!(detect(".pce", 8_192 + 512), Some(KnownRomHeader::PceCopier));
        assert_eq!(
            detect(".tg16", 8_192 + 512),
            Some(KnownRomHeader::PceCopier)
        );
        assert_eq!(detect(".pce", 1_024 + 512), None);
        assert_eq!(detect(".pce", 4 * 1024 * 1024), None);
        assert_eq!(
            detect(".smc", 8_192 + 512 + 1_024),
            Some(KnownRomHeader::SnesCopier)
        );
        assert_eq!(detect(".bin", 33_280), None);
        // At or below the header size there is nothing to strip.
        assert_eq!(detect(".smc", 512), None);
    }
}
