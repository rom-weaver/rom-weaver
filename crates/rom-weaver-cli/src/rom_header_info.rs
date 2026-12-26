//! Read-only ROM header parsing shared by `probe` and the `header` commands.
//!
//! [`parse_rom_header`] turns the bytes a header lives in into a [`RomHeaderInfo`]: the system,
//! any removable copier or format header, and the internal fields (title, region, cartridge or
//! mapper type, save type, sizes). It covers the systems whose headers `header_repair_systems`
//! already recognises and keeps to the same detection rules, so the checksum status
//! `CliApp::validate_checksum_file` reports for a profile describes the header parsed here.
//! Detection reads a [`RomHeaderSource`]: the first [`ROM_HEADER_SCAN_BYTES`], the last
//! [`ROM_TAIL_BYTES`] and, for the GBA, the save-library marker found in the whole file.

use super::*;

/// How many bytes at the end of a file the Virtual Boy header needs.
pub(super) const ROM_TAIL_BYTES: usize = 0x220;

/// The GBA save library names the SDK links into a ROM, with the save type each names.
/// The first one found decides, which is how emulators such as mGBA pick a save type.
const GBA_SAVE_MARKERS: [(&[u8], &str, Option<u64>); 6] = [
    (b"EEPROM_V", "EEPROM", None),
    (b"SRAM_F_V", "FRAM", Some(32 * 1024)),
    (b"SRAM_V", "SRAM", Some(32 * 1024)),
    (b"FLASH1M_V", "Flash", Some(128 * 1024)),
    (b"FLASH512_V", "Flash", Some(64 * 1024)),
    (b"FLASH_V", "Flash", Some(64 * 1024)),
];

/// Everything one ROM's header is read from.
pub(super) struct RomHeaderSource<'a> {
    /// The first [`ROM_HEADER_SCAN_BYTES`] of the file, or all of it when shorter.
    pub prefix: &'a [u8],
    /// The last [`ROM_TAIL_BYTES`] of the file, or all of it when shorter.
    pub tail: &'a [u8],
    pub len: u64,
    /// The file extension with its dot, such as `.sfc`.
    pub extension: Option<&'a str>,
    /// Index into [`GBA_SAVE_MARKERS`] of the save library found in the file, if any.
    pub gba_save_marker: Option<usize>,
}

/// A removable header in front of the ROM data: a copier header (SNES, PCE) or a format header
/// that emulators read (iNES, fwNES, A78, LNX).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RomRemovableHeader {
    /// Stable id: `ines`, `fwnes`, `a78`, `lnx`, `snes-copier`, `game-doctor` or `pce-copier`.
    pub kind: String,
    #[cfg_attr(feature = "typescript-types", ts(type = "number"))]
    pub bytes: u64,
    /// Whether `patch apply --output-header auto` keeps this header on its output.
    pub kept_by_default: bool,
    /// An SNES copier header that carries NSRT dump metadata.
    pub nsrt: bool,
}

/// The internal checksum a header stores, and whether it matches the ROM.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RomHeaderChecksum {
    /// The value stored in the header, as hex.
    pub stored: String,
    /// The value the ROM's bytes give, as hex. Missing when it could not be computed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub expected: Option<String>,
    pub valid: bool,
}

/// One more header field, shown after the common ones.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RomHeaderField {
    pub name: String,
    pub value: String,
}

/// What a ROM's header says about it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RomHeaderInfo {
    /// Stable system id: `nes`, `fds`, `snes`, `game-boy`, `game-boy-color`, `gba`, `n64`, `nds`,
    /// `mega-drive`, `master-system`, `game-gear`, `atari-7800`, `atari-lynx`,
    /// `neo-geo-pocket`, `neo-geo-pocket-color` or `virtual-boy`.
    pub system: String,
    pub system_name: String,
    /// Where the internal header starts in the file.
    #[cfg_attr(feature = "typescript-types", ts(type = "number"))]
    pub header_offset: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub removable_header: Option<RomRemovableHeader>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub maker: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub region: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub version: Option<String>,
    /// The mapper, map mode, or cartridge hardware.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub cartridge_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub save_type: Option<String>,
    /// The ROM size the header declares.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(as = "Option<u32>", optional))]
    pub rom_size_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(as = "Option<u32>", optional))]
    pub save_size_bytes: Option<u64>,
    /// N64 only: the byte order the file is stored in (`big-endian` is `.z64`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub byte_order: Option<N64ByteOrder>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub checksum: Option<RomHeaderChecksum>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub fields: Vec<RomHeaderField>,
    /// The name of the ROM that was read, when it came out of an archive.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub extracted_name: Option<String>,
    /// Its path inside the archive, as `--select` takes it. Absent for a ROM in a nested archive
    /// or in a single-file codec such as `.gz`, which have no member to select.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub extracted_path: Option<String>,
    /// The file is 512 bytes over a whole number of KiB, so `header add` refuses to add a copier
    /// header to it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub has_copier_header_size: bool,
}

impl RomHeaderInfo {
    fn new(system: &str, system_name: &str, header_offset: usize) -> Self {
        Self {
            system: system.to_string(),
            system_name: system_name.to_string(),
            header_offset: header_offset as u64,
            removable_header: None,
            title: None,
            game_code: None,
            maker: None,
            region: None,
            version: None,
            cartridge_type: None,
            save_type: None,
            rom_size_bytes: None,
            save_size_bytes: None,
            byte_order: None,
            checksum: None,
            fields: Vec::new(),
            extracted_name: None,
            extracted_path: None,
            has_copier_header_size: false,
        }
    }

    fn field(&mut self, name: &str, value: impl Into<String>) {
        self.fields.push(RomHeaderField {
            name: name.to_string(),
            value: value.into(),
        });
    }

    /// The `header_repair_systems` profile whose checksum this header stores.
    pub(super) fn checksum_profile(&self) -> Option<&'static str> {
        match self.system.as_str() {
            "snes" => Some("snes"),
            "game-boy" | "game-boy-color" => Some("game-boy"),
            "gba" => Some("gba"),
            "mega-drive" => Some("sega-genesis"),
            "master-system" | "game-gear" => Some("sms-gg"),
            // The repair seeds every N64 checksum as CIC-6101/6102 does; other boot chips seed
            // it differently, so their stored value cannot be judged here.
            "n64" if self.n64_checksum_seed_supported() => Some("n64"),
            "nds" => Some("nds"),
            _ => None,
        }
    }

    fn n64_checksum_seed_supported(&self) -> bool {
        self.fields
            .iter()
            .find(|field| field.name == "CIC")
            .is_none_or(|field| matches!(field.value.as_str(), "6101" | "6102" | "7101"))
    }

    /// The checksum as stored, before it is compared with the repaired copy.
    pub(super) fn stored_checksum(&self) -> Option<String> {
        self.fields
            .iter()
            .find(|field| field.name == STORED_CHECKSUM_FIELD)
            .map(|field| field.value.clone())
    }
}

/// The field that carries the stored checksum until [`CliApp::inspect_rom_header`] moves it
/// into [`RomHeaderInfo::checksum`].
pub(super) const STORED_CHECKSUM_FIELD: &str = "Stored checksum";

/// Stable id for a removable header kind.
pub(super) const fn removable_header_kind(header: KnownRomHeader) -> &'static str {
    match header {
        KnownRomHeader::Nes => "ines",
        KnownRomHeader::Fds => "fwnes",
        KnownRomHeader::A78 => "a78",
        KnownRomHeader::Lnx => "lnx",
        KnownRomHeader::SnesCopier | KnownRomHeader::SmcZero => "snes-copier",
        KnownRomHeader::SmcGameDoctor1 | KnownRomHeader::SmcGameDoctor2 => "game-doctor",
        KnownRomHeader::PceCopier => "pce-copier",
        KnownRomHeader::GameBoy
        | KnownRomHeader::Gba
        | KnownRomHeader::MegaDrive
        | KnownRomHeader::SmsTmr
        | KnownRomHeader::N64
        | KnownRomHeader::Nds
        | KnownRomHeader::NeoGeoPocket
        | KnownRomHeader::Msx => "internal",
    }
}

/// [`removable_header_kind`], reading a blank 512-byte header as a PC Engine one in a `.pce` or
/// `.tg16` file. Detection matches a zero-filled header as a blank SNES copier header whatever the
/// extension; both are 512 bytes and strip the same way.
pub(super) fn removable_header_kind_for(
    header: KnownRomHeader,
    extension: Option<&str>,
) -> &'static str {
    let pce_extension = extension.is_some_and(|value| {
        value.eq_ignore_ascii_case(".pce") || value.eq_ignore_ascii_case(".tg16")
    });
    if pce_extension && matches!(header, KnownRomHeader::SnesCopier | KnownRomHeader::SmcZero) {
        return "pce-copier";
    }
    removable_header_kind(header)
}

/// Whether a file is 512 bytes over a whole number of KiB, the size of a ROM behind a copier
/// header.
pub(super) fn has_copier_header_size(len: u64) -> bool {
    len % SNES_COPIER_HEADER_MODULUS == ROM_HEADER_BYTES as u64
}

/// Whether the only sign of a copier header is 512 zero bytes on a file that is not 512 bytes
/// over a whole number of KiB, as an `.iso` or other image that begins with zeros is.
pub(super) fn is_blank_prefix_only(header: KnownRomHeader, len: u64) -> bool {
    header == KnownRomHeader::SmcZero && !has_copier_header_size(len)
}

/// The removable header at the start of `source`, by the rules `patch apply` strips with.
pub(super) fn detect_removable_header(source: &RomHeaderSource<'_>) -> Option<RomRemovableHeader> {
    let matched =
        detect_strippable_rom_header_from_prefix(source.prefix, source.len, source.extension)?;
    if is_blank_prefix_only(matched.header, source.len) {
        return None;
    }
    let bytes = matched.stripped_bytes()?;
    let header_bytes = source.prefix.get(..bytes)?;
    let kind = removable_header_kind_for(matched.header, source.extension);
    let nsrt = kind == "snes-copier" && header_has_nsrt_metadata(header_bytes);
    Some(RomRemovableHeader {
        kind: kind.to_string(),
        bytes: bytes as u64,
        kept_by_default: matched.header.retained_on_output() || nsrt,
        nsrt,
    })
}

/// Parse the header in `source`, or `None` when no supported system's header is there.
pub(super) fn parse_rom_header(source: &RomHeaderSource<'_>) -> Option<RomHeaderInfo> {
    if is_sega_cd_image(source.prefix) {
        return None;
    }
    let removable = detect_removable_header(source);
    let prefix = source.prefix;
    let parsed = parse_nes(prefix)
        .or_else(|| parse_fds(prefix, source.len))
        .or_else(|| parse_atari_7800(prefix))
        .or_else(|| parse_atari_lynx(prefix))
        .or_else(|| parse_n64(prefix))
        .or_else(|| parse_gba(prefix, source.gba_save_marker))
        .or_else(|| parse_nds(prefix))
        .or_else(|| parse_game_boy(prefix))
        .or_else(|| parse_neo_geo_pocket(prefix))
        .or_else(|| parse_mega_drive(prefix))
        .or_else(|| parse_sms_gg(prefix, source.len, source.extension))
        .or_else(|| parse_virtual_boy(source))
        .or_else(|| parse_snes(source, removable.as_ref()))
        .or_else(|| {
            // PC Engine ROMs have no internal header; the copier header is all there is to show.
            removable
                .as_ref()
                .filter(|header| header.kind == "pce-copier")
                .map(|header| {
                    RomHeaderInfo::new(
                        "pc-engine",
                        "PC Engine / TurboGrafx-16",
                        header.bytes as usize,
                    )
                })
        });
    let mut info = parsed?;
    info.removable_header = removable;
    info.has_copier_header_size = has_copier_header_size(source.len);
    trace!(
        system = %info.system,
        header_offset = info.header_offset,
        removable = ?info.removable_header,
        "parsed ROM header"
    );
    Some(info)
}

/// A Sega CD disc image repeats the Mega Drive cartridge header at 0x100. Its own identifier is at
/// the start of sector 0, behind the 16-byte sync header in a raw 2352-byte image.
fn is_sega_cd_image(prefix: &[u8]) -> bool {
    const IDENTIFIERS: [&[u8]; 4] = [
        b"SEGADISCSYSTEM",
        b"SEGABOOTDISC",
        b"SEGADISC ",
        b"SEGADATADISC",
    ];
    [0, 16].into_iter().any(|offset| {
        prefix
            .get(offset..)
            .is_some_and(|sector| IDENTIFIERS.iter().any(|id| sector.starts_with(id)))
    })
}

/// Index into [`GBA_SAVE_MARKERS`] of the first save library named in `bytes`.
pub(super) fn find_gba_save_marker(bytes: &[u8]) -> Option<(usize, usize)> {
    let mut best: Option<(usize, usize)> = None;
    for (index, (marker, _, _)) in GBA_SAVE_MARKERS.iter().enumerate() {
        if let Some(position) = bytes
            .windows(marker.len())
            .position(|window| window == *marker)
            && best.is_none_or(|(_, found)| position < found)
        {
            best = Some((index, position));
        }
    }
    best
}

/// The longest GBA save marker, so a chunked scan can overlap its reads by this much.
pub(super) fn gba_save_marker_overlap() -> usize {
    GBA_SAVE_MARKERS
        .iter()
        .map(|(marker, _, _)| marker.len())
        .max()
        .unwrap_or(0)
}

fn slice(bytes: &[u8], offset: usize, len: usize) -> Option<&[u8]> {
    bytes.get(offset..offset.checked_add(len)?)
}

fn byte(bytes: &[u8], offset: usize) -> Option<u8> {
    bytes.get(offset).copied()
}

fn u16_le(bytes: &[u8], offset: usize) -> Option<u16> {
    slice(bytes, offset, 2).map(|value| u16::from_le_bytes([value[0], value[1]]))
}

fn u16_be(bytes: &[u8], offset: usize) -> Option<u16> {
    slice(bytes, offset, 2).map(|value| u16::from_be_bytes([value[0], value[1]]))
}

fn u32_be(bytes: &[u8], offset: usize) -> Option<u32> {
    slice(bytes, offset, 4)
        .map(|value| u32::from_be_bytes([value[0], value[1], value[2], value[3]]))
}

fn u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    slice(bytes, offset, 4)
        .map(|value| u32::from_le_bytes([value[0], value[1], value[2], value[3]]))
}

/// Decode a fixed-width header text: ASCII, with JIS X 0201 half-width katakana (0xA1..0xDF)
/// mapped to Unicode. Stops at the first NUL, trims padding, and shows other bytes as `?`.
fn header_text(bytes: &[u8]) -> Option<String> {
    let end = bytes
        .iter()
        .position(|value| *value == 0)
        .unwrap_or(bytes.len());
    let text: String = bytes[..end]
        .iter()
        .map(|value| match *value {
            0x20..=0x7E => char::from(*value),
            0xA1..=0xDF => char::from_u32(0xFF61 + u32::from(*value - 0xA1)).unwrap_or('?'),
            _ => '?',
        })
        .collect();
    let text = text.trim().to_string();
    (!text.is_empty() && text.chars().any(|value| value != '?')).then_some(text)
}

fn hex2(value: u8) -> String {
    format!("0x{value:02X}")
}

fn hex4(value: u16) -> String {
    format!("0x{value:04X}")
}

fn hex8(value: u32) -> String {
    format!("0x{value:08X}")
}

fn parse_nes(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 16)?;
    if header[..4] != INES_HEADER_MAGIC {
        return None;
    }
    let nes2 = header[7] & 0x0C == 0x08;
    let mut info = RomHeaderInfo::new("nes", "Nintendo Entertainment System", 0);
    let mut mapper = u16::from(header[6] >> 4) | u16::from(header[7] & 0xF0);
    if nes2 {
        mapper |= u16::from(header[8] & 0x0F) << 8;
    }
    info.cartridge_type = Some(match nes_mapper_name(mapper) {
        Some(name) => format!("Mapper {mapper} ({name})"),
        None => format!("Mapper {mapper}"),
    });
    info.field("Format", if nes2 { "NES 2.0" } else { "iNES" });
    if nes2 {
        info.field("Submapper", (header[8] >> 4).to_string());
    }
    let prg = nes_rom_size(header[4], nes2.then_some(header[9] & 0x0F), 16 * 1024);
    let chr = nes_rom_size(header[5], nes2.then_some(header[9] >> 4), 8 * 1024);
    info.rom_size_bytes = Some(prg.saturating_add(chr));
    info.field("PRG ROM", format_bytes(prg));
    info.field("CHR ROM", format_bytes(chr));
    let mirroring = if header[6] & 0x08 != 0 {
        "Four-screen"
    } else if header[6] & 0x01 != 0 {
        "Vertical"
    } else {
        "Horizontal"
    };
    info.field("Mirroring", mirroring);
    if header[6] & 0x04 != 0 {
        info.field("Trainer", "512 bytes");
    }
    if header[6] & 0x02 != 0 {
        info.save_type = Some("Battery-backed PRG RAM".to_string());
        if nes2 {
            let shift = header[10] >> 4;
            if shift != 0 {
                info.save_size_bytes = Some(64_u64 << shift);
            }
        }
    }
    if nes2 {
        info.region = Some(
            match header[12] & 0x03 {
                0 => "NTSC",
                1 => "PAL",
                2 => "Multiple regions",
                _ => "Dendy",
            }
            .to_string(),
        );
    }
    Some(info)
}

/// NES 2.0 sizes use an exponent form when the high nibble is 0xF: 2^E * (MM*2+1).
fn nes_rom_size(low: u8, high: Option<u8>, unit: u64) -> u64 {
    match high {
        Some(0x0F) => {
            let exponent = u32::from(low >> 2);
            let multiplier = u64::from(low & 0x03) * 2 + 1;
            2_u64
                .checked_pow(exponent)
                .unwrap_or(0)
                .saturating_mul(multiplier)
        }
        Some(high) => (u64::from(high) << 8 | u64::from(low)) * unit,
        None => u64::from(low) * unit,
    }
}

fn nes_mapper_name(mapper: u16) -> Option<&'static str> {
    Some(match mapper {
        0 => "NROM",
        1 => "MMC1",
        2 => "UxROM",
        3 => "CNROM",
        4 => "MMC3",
        5 => "MMC5",
        7 => "AxROM",
        9 => "MMC2",
        10 => "MMC4",
        11 => "Color Dreams",
        13 => "CPROM",
        19 => "Namco 163",
        24 | 26 => "VRC6",
        21 | 22 | 23 | 25 => "VRC2/VRC4",
        66 => "GxROM",
        69 => "Sunsoft FME-7",
        71 => "Camerica",
        85 => "VRC7",
        _ => return None,
    })
}

fn parse_fds(prefix: &[u8], len: u64) -> Option<RomHeaderInfo> {
    const DISK_INFO_MAGIC: &[u8; 15] = b"\x01*NINTENDO-HVC*";
    // A fwNES file starts `FDS\x1A` and a side count; a raw disk image starts at its info block.
    let (block, sides, header_offset) =
        if slice(prefix, 0, FDS_HEADER_MAGIC.len())? == FDS_HEADER_MAGIC {
            (16, Some(u64::from(byte(prefix, 4)?)), 16)
        } else {
            (0, None, 0)
        };
    if slice(prefix, block, DISK_INFO_MAGIC.len())? != DISK_INFO_MAGIC {
        return None;
    }
    let mut info = RomHeaderInfo::new("fds", "Famicom Disk System", header_offset);
    info.maker = Some(hex2(byte(prefix, block + 15)?));
    info.game_code = header_text(slice(prefix, block + 16, 3)?);
    info.version = byte(prefix, block + 20).map(|value| value.to_string());
    const SIDE_BYTES: u64 = 65_500;
    let sides = sides.unwrap_or(len / SIDE_BYTES);
    info.field("Disk sides", sides.to_string());
    info.save_type = Some("Disk".to_string());
    Some(info)
}

fn parse_atari_7800(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 128)?;
    if header[1..1 + A78_HEADER_MAGIC.len()] != A78_HEADER_MAGIC {
        return None;
    }
    let mut info = RomHeaderInfo::new("atari-7800", "Atari 7800", 0);
    info.title = header_text(&header[0x11..0x31]);
    info.rom_size_bytes = u32_be(header, 0x31).map(u64::from);
    let cart = u16_be(header, 0x35)?;
    let mut hardware = Vec::new();
    if cart & 0x0002 != 0 {
        hardware.push("SuperGame bank switching");
    }
    if cart & 0x0004 != 0 {
        hardware.push("RAM at $4000");
    }
    if cart & 0x0001 != 0 {
        hardware.push("POKEY at $4000");
    }
    if cart & 0x0040 != 0 {
        hardware.push("POKEY at $0450");
    }
    if cart & 0x0100 != 0 {
        hardware.push("Activision bank switching");
    }
    if cart & 0x0200 != 0 {
        hardware.push("Absolute bank switching");
    }
    info.cartridge_type = Some(if hardware.is_empty() {
        "Standard".to_string()
    } else {
        hardware.join(", ")
    });
    info.region = Some(
        if header[0x39] & 0x01 != 0 {
            "PAL"
        } else {
            "NTSC"
        }
        .to_string(),
    );
    info.save_type = match header[0x3A] & 0x03 {
        0 => None,
        1 => Some("High Score Cartridge".to_string()),
        2 => Some("SaveKey or AtariVox".to_string()),
        _ => Some("High Score Cartridge, SaveKey or AtariVox".to_string()),
    };
    info.field("Header version", header[0].to_string());
    Some(info)
}

fn parse_atari_lynx(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 64)?;
    if header[..4] != LNX_HEADER_MAGIC {
        return None;
    }
    let mut info = RomHeaderInfo::new("atari-lynx", "Atari Lynx", 0);
    let bank0 = u64::from(u16_le(header, 4)?);
    let bank1 = u64::from(u16_le(header, 6)?);
    info.rom_size_bytes = Some((bank0 + bank1) * 256);
    info.version = u16_le(header, 8).map(|value| value.to_string());
    info.title = header_text(&header[10..42]);
    info.maker = header_text(&header[42..58]);
    info.field(
        "Rotation",
        match header[58] {
            1 => "Left",
            2 => "Right",
            _ => "None",
        },
    );
    Some(info)
}

/// The CIC boot chip an N64 ROM's boot code (0x40..0x1000) was built for, by CRC32.
/// chksum64 / n64crc: <https://github.com/ARM9/n64crc>
fn n64_cic(boot_code_crc32: u32) -> Option<&'static str> {
    Some(match boot_code_crc32 {
        0x6170_A4A1 => "6101",
        0x90BB_6CB5 => "6102",
        0x0B05_0EE0 => "6103",
        0x98BC_2C86 => "6105",
        0xACC8_580A => "6106",
        0x009E_9EA3 => "7102",
        _ => return None,
    })
}

fn parse_n64(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let order = N64ByteOrder::detect(slice(prefix, 0, 4)?)?;
    let mut header = slice(prefix, 0, 0x40)?.to_vec();
    for word in header.chunks_exact_mut(4) {
        order.transform_word(word.try_into().ok()?);
    }
    let mut info = RomHeaderInfo::new("n64", "Nintendo 64", 0);
    info.byte_order = Some(order);
    info.title = header_text(&header[0x20..0x34]);
    let media = header[0x3B];
    let id = &header[0x3C..0x3E];
    let country = header[0x3E];
    let game_code = [media, id[0], id[1], country];
    if game_code.iter().all(u8::is_ascii_alphanumeric) {
        info.game_code = Some(String::from_utf8_lossy(&game_code).into_owned());
    }
    info.region = n64_country(country).map(str::to_string);
    info.version = Some(format!("1.{}", header[0x3F]));
    info.cartridge_type = Some(
        match media {
            b'N' => "Cartridge",
            b'C' => "Cartridge with 64DD expansion",
            b'D' => "64DD disk",
            b'E' => "64DD expansion disk",
            b'Z' => "Aleck64",
            _ => "Unknown media",
        }
        .to_string(),
    );
    if let Some(boot) = slice(prefix, 0x40, 0x1000 - 0x40) {
        let mut boot = boot.to_vec();
        for word in boot.chunks_exact_mut(4) {
            order.transform_word(word.try_into().ok()?);
        }
        if let Some(cic) = n64_cic(crc32fast::hash(&boot)) {
            info.field("CIC", cic);
        }
    }
    info.field("Entry point", hex8(u32_be(&header, 0x08)?));
    info.field(
        STORED_CHECKSUM_FIELD,
        format!(
            "{} {}",
            hex8(u32_be(&header, 0x10)?),
            hex8(u32_be(&header, 0x14)?)
        ),
    );
    Some(info)
}

fn n64_country(code: u8) -> Option<&'static str> {
    Some(match code {
        b'7' => "Beta",
        b'A' => "Asia",
        b'B' => "Brazil",
        b'C' => "China",
        b'D' => "Germany",
        b'E' => "USA",
        b'F' => "France",
        b'G' => "Gateway 64 (NTSC)",
        b'H' => "Netherlands",
        b'I' => "Italy",
        b'J' => "Japan",
        b'K' => "Korea",
        b'L' => "Gateway 64 (PAL)",
        b'N' => "Canada",
        b'P' | b'X' | b'Y' | b'Z' => "Europe",
        b'S' => "Spain",
        b'U' => "Australia",
        b'W' => "Scandinavia",
        _ => return None,
    })
}

/// Region from the last letter of a Nintendo handheld game code (GBA, NDS).
fn handheld_game_code_region(code: u8) -> Option<&'static str> {
    Some(match code {
        b'J' => "Japan",
        b'E' => "USA",
        b'P' | b'X' | b'Y' | b'Z' => "Europe",
        b'D' => "Germany",
        b'F' => "France",
        b'I' => "Italy",
        b'S' => "Spain",
        b'H' => "Netherlands",
        b'K' => "Korea",
        b'C' => "China",
        b'U' => "Australia",
        b'O' => "International",
        _ => return None,
    })
}

fn parse_gba(prefix: &[u8], save_marker: Option<usize>) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 0xC0)?;
    if !header_has_gba_boot_signature(header) {
        return None;
    }
    let mut info = RomHeaderInfo::new("gba", "Game Boy Advance", 0);
    info.title = header_text(&header[0xA0..0xAC]);
    let code = &header[0xAC..0xB0];
    if code.iter().all(u8::is_ascii_alphanumeric) {
        info.game_code = Some(String::from_utf8_lossy(code).into_owned());
        info.region = handheld_game_code_region(code[3]).map(str::to_string);
    }
    info.maker = header_text(&header[0xB0..0xB2]);
    info.version = Some(header[0xBC].to_string());
    if let Some((_, name, size)) = save_marker.and_then(|index| GBA_SAVE_MARKERS.get(index)) {
        info.save_type = Some((*name).to_string());
        info.save_size_bytes = *size;
    }
    info.field(STORED_CHECKSUM_FIELD, hex2(header[0xBD]));
    Some(info)
}

fn parse_nds(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 0x200)?;
    if header[0xC0..0xC4] != GBA_HEADER_MAGIC {
        return None;
    }
    let (system, name) = match header[0x12] {
        3 => ("nds", "Nintendo DSi"),
        _ => ("nds", "Nintendo DS"),
    };
    let mut info = RomHeaderInfo::new(system, name, 0);
    info.title = header_text(&header[..12]);
    let code = &header[0x0C..0x10];
    if code.iter().all(u8::is_ascii_alphanumeric) {
        info.game_code = Some(String::from_utf8_lossy(code).into_owned());
        info.region = handheld_game_code_region(code[3]).map(str::to_string);
    }
    match header[0x1D] {
        0x80 => info.region = Some("China".to_string()),
        0x40 => info.region = Some("Korea".to_string()),
        _ => {}
    }
    info.maker = header_text(&header[0x10..0x12]);
    info.version = Some(header[0x1E].to_string());
    info.cartridge_type = Some(
        match header[0x12] {
            2 => "DS with DSi features",
            3 => "DSi only",
            _ => "DS",
        }
        .to_string(),
    );
    if header[0x14] < 16 {
        info.field(
            "Chip capacity",
            format_bytes((128 * 1024_u64) << header[0x14]),
        );
    }
    info.field(STORED_CHECKSUM_FIELD, hex4(u16_le(header, 0x15E)?));
    Some(info)
}

fn parse_game_boy(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 0x150)?;
    if header[0x104..0x134] != GAME_BOY_NINTENDO_LOGO {
        return None;
    }
    let cgb = header[0x143];
    let (system, name) = if cgb & 0x80 != 0 {
        ("game-boy-color", "Game Boy Color")
    } else {
        ("game-boy", "Game Boy")
    };
    let mut info = RomHeaderInfo::new(system, name, 0x100);
    let title_end = if cgb & 0x80 != 0 { 0x143 } else { 0x144 };
    info.title = header_text(&header[0x134..title_end]);
    info.field(
        "Color support",
        match cgb {
            0xC0 => "Game Boy Color only",
            0x80 => "Game Boy Color enhanced",
            _ => "None",
        },
    );
    info.field(
        "Super Game Boy",
        if header[0x146] == 0x03 { "Yes" } else { "No" },
    );
    let cart = header[0x147];
    let cart_name = game_boy_cartridge_type(cart);
    info.cartridge_type = Some(match cart_name {
        Some(name) => name.to_string(),
        None => format!("Unknown ({})", hex2(cart)),
    });
    if header[0x148] <= 8 {
        info.rom_size_bytes = Some((32 * 1024_u64) << header[0x148]);
    }
    let ram = match header[0x149] {
        2 => Some(8 * 1024),
        3 => Some(32 * 1024),
        4 => Some(128 * 1024),
        5 => Some(64 * 1024),
        _ => None,
    };
    let name = cart_name.unwrap_or_default();
    if name.contains("BATTERY") {
        info.save_type = Some(if name.starts_with("MBC2") {
            "Battery-backed MBC2 RAM".to_string()
        } else if name.starts_with("MBC7") {
            "EEPROM".to_string()
        } else if name.contains("TIMER") {
            "Battery-backed SRAM with real-time clock".to_string()
        } else {
            "Battery-backed SRAM".to_string()
        });
        info.save_size_bytes = if name.starts_with("MBC2") {
            Some(512)
        } else {
            ram
        };
    }
    info.region = Some(
        if header[0x14A] == 0 {
            "Japan"
        } else {
            "Overseas"
        }
        .to_string(),
    );
    info.maker = if header[0x14B] == 0x33 {
        header_text(&header[0x144..0x146])
    } else {
        Some(hex2(header[0x14B]))
    };
    info.version = Some(header[0x14C].to_string());
    info.field(
        STORED_CHECKSUM_FIELD,
        format!("{} {}", hex2(header[0x14D]), hex4(u16_be(header, 0x14E)?)),
    );
    Some(info)
}

/// Pan Docs cartridge type table: <https://gbdev.io/pandocs/The_Cartridge_Header.html>
fn game_boy_cartridge_type(code: u8) -> Option<&'static str> {
    Some(match code {
        0x00 => "ROM ONLY",
        0x01 => "MBC1",
        0x02 => "MBC1+RAM",
        0x03 => "MBC1+RAM+BATTERY",
        0x05 => "MBC2",
        0x06 => "MBC2+BATTERY",
        0x08 => "ROM+RAM",
        0x09 => "ROM+RAM+BATTERY",
        0x0B => "MMM01",
        0x0C => "MMM01+RAM",
        0x0D => "MMM01+RAM+BATTERY",
        0x0F => "MBC3+TIMER+BATTERY",
        0x10 => "MBC3+TIMER+RAM+BATTERY",
        0x11 => "MBC3",
        0x12 => "MBC3+RAM",
        0x13 => "MBC3+RAM+BATTERY",
        0x19 => "MBC5",
        0x1A => "MBC5+RAM",
        0x1B => "MBC5+RAM+BATTERY",
        0x1C => "MBC5+RUMBLE",
        0x1D => "MBC5+RUMBLE+RAM",
        0x1E => "MBC5+RUMBLE+RAM+BATTERY",
        0x20 => "MBC6",
        0x22 => "MBC7+SENSOR+RUMBLE+RAM+BATTERY",
        0xFC => "POCKET CAMERA",
        0xFD => "BANDAI TAMA5",
        0xFE => "HuC3",
        0xFF => "HuC1+RAM+BATTERY",
        _ => return None,
    })
}

fn parse_neo_geo_pocket(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 0x30)?;
    let licensed = &header[..NGP_COPYRIGHT_MAGIC.len()];
    if licensed != NGP_COPYRIGHT_MAGIC && licensed != b" LICENSED BY SNK" {
        return None;
    }
    let color = header[0x23] == 0x10;
    let mut info = if color {
        RomHeaderInfo::new("neo-geo-pocket-color", "Neo Geo Pocket Color", 0)
    } else {
        RomHeaderInfo::new("neo-geo-pocket", "Neo Geo Pocket", 0)
    };
    info.title = header_text(&header[0x24..0x30]);
    info.game_code = u16_le(header, 0x20).map(|value| format!("{value:04X}"));
    info.version = Some(header[0x22].to_string());
    info.field("Entry point", hex8(u32_le(header, 0x1C)?));
    info.save_type = Some("Flash".to_string());
    Some(info)
}

fn parse_mega_drive(prefix: &[u8]) -> Option<RomHeaderInfo> {
    let header = slice(prefix, 0, 0x200)?;
    if header[0x100..0x104] != *b"SEGA" && header[0x101..0x105] != *b"SEGA" {
        return None;
    }
    let system_text = header_text(&header[0x100..0x110]).unwrap_or_default();
    let mut info = if system_text.contains("32X") {
        RomHeaderInfo::new("mega-drive", "Sega 32X", 0x100)
    } else {
        RomHeaderInfo::new("mega-drive", "Sega Mega Drive / Genesis", 0x100)
    };
    info.field("Console name", system_text);
    info.title = header_text(&header[0x150..0x180]).or_else(|| header_text(&header[0x120..0x150]));
    if let Some(domestic) = header_text(&header[0x120..0x150])
        && info.title.as_deref() != Some(domestic.as_str())
    {
        info.field("Domestic title", domestic);
    }
    let copyright = header_text(&header[0x110..0x120]);
    info.maker = copyright
        .as_deref()
        .and_then(|value| value.strip_prefix("(C)"))
        .and_then(|value| value.split_whitespace().next())
        .map(str::to_string);
    if let Some(copyright) = copyright {
        info.field("Copyright", copyright);
    }
    if let Some(serial) = header_text(&header[0x180..0x18E]) {
        if let Some((code, version)) = serial.rsplit_once('-')
            && !version.is_empty()
            && version.chars().all(|value| value.is_ascii_digit())
        {
            info.game_code = Some(code.trim().to_string());
            info.version = Some(version.to_string());
        } else {
            info.game_code = Some(serial);
        }
    }
    let start = u32_be(header, 0x1A0)?;
    let end = u32_be(header, 0x1A4)?;
    if end > start {
        info.rom_size_bytes = Some(u64::from(end - start) + 1);
    }
    if slice(header, 0x1B0, 2)? == b"RA" {
        let save_start = u32_be(header, 0x1B4)?;
        let save_end = u32_be(header, 0x1B8)?;
        info.save_type = Some(
            if header[0x1B2] & 0x40 != 0 {
                "Battery-backed SRAM"
            } else {
                "SRAM"
            }
            .to_string(),
        );
        if save_end > save_start {
            let span = u64::from(save_end - save_start) + 1;
            // 0x10 and 0x18 in the type byte put the RAM on odd or even bytes only.
            let bytes = if header[0x1B2] & 0x10 != 0 {
                span.div_ceil(2)
            } else {
                span
            };
            info.save_size_bytes = Some(bytes);
        }
    }
    info.region = mega_drive_region(&header[0x1F0..0x1F3]);
    info.field(STORED_CHECKSUM_FIELD, hex4(u16_be(header, 0x18E)?));
    Some(info)
}

fn mega_drive_region(codes: &[u8]) -> Option<String> {
    let text: Vec<u8> = codes
        .iter()
        .copied()
        .filter(|value| !value.is_ascii_whitespace() && *value != 0)
        .collect();
    let mut regions = Vec::new();
    if text.iter().any(|value| matches!(value, b'J' | b'U' | b'E')) {
        for (code, name) in [(b'J', "Japan"), (b'U', "USA"), (b'E', "Europe")] {
            if text.contains(&code) {
                regions.push(name);
            }
        }
    } else if let [digit] = text.as_slice()
        && let Some(bits) = char::from(*digit).to_digit(16)
    {
        for (bit, name) in [(1, "Japan"), (4, "USA"), (8, "Europe")] {
            if bits & bit != 0 {
                regions.push(name);
            }
        }
    }
    (!regions.is_empty()).then(|| regions.join(", "))
}

fn parse_sms_gg(prefix: &[u8], len: u64, extension: Option<&str>) -> Option<RomHeaderInfo> {
    let header_offset = [0x7FF0usize, 0x3FF0, 0x1FF0].into_iter().find(|offset| {
        slice(prefix, *offset, SMS_TMR_SEGA_MAGIC.len()) == Some(SMS_TMR_SEGA_MAGIC.as_slice())
    })?;
    let header = slice(prefix, header_offset, 16)?;
    let region_code = header[0x0F] >> 4;
    let game_gear = match region_code {
        5..=7 => true,
        3 | 4 => false,
        _ => extension.is_some_and(|value| value.eq_ignore_ascii_case(".gg")),
    };
    let mut info = if game_gear {
        RomHeaderInfo::new("game-gear", "Sega Game Gear", header_offset)
    } else {
        RomHeaderInfo::new("master-system", "Sega Master System", header_offset)
    };
    info.region = match region_code {
        3 | 5 => Some("Japan".to_string()),
        4 | 6 => Some("Export".to_string()),
        7 => Some("International".to_string()),
        _ => None,
    };
    let bcd = |value: u8| u32::from(value >> 4) * 10 + u32::from(value & 0x0F);
    let product =
        bcd(header[0x0C]) + bcd(header[0x0D]) * 100 + u32::from(header[0x0E] >> 4) * 10_000;
    info.game_code = Some(product.to_string());
    info.version = Some((header[0x0E] & 0x0F).to_string());
    info.rom_size_bytes = match header[0x0F] & 0x0F {
        0xA => Some(0x2000),
        0xB => Some(0x4000),
        0xC => Some(0x8000),
        0xD => Some(0xC000),
        0xE => Some(0x10000),
        0xF => Some(0x20000),
        0x0 => Some(0x40000),
        0x1 => Some(0x80000),
        0x2 => Some(0x100000),
        _ => None,
    };
    if info.rom_size_bytes.is_some_and(|declared| declared > len) {
        info.field("Note", "declared size is larger than the file");
    }
    info.field(STORED_CHECKSUM_FIELD, hex4(u16_le(header, 0x0A)?));
    Some(info)
}

fn parse_virtual_boy(source: &RomHeaderSource<'_>) -> Option<RomHeaderInfo> {
    let is_virtual_boy = source.extension.is_some_and(|value| {
        value.eq_ignore_ascii_case(".vb") || value.eq_ignore_ascii_case(".vboy")
    });
    if !is_virtual_boy || source.len < 1024 || source.tail.len() < ROM_TAIL_BYTES {
        return None;
    }
    let header_offset = usize::try_from(source.len).ok()? - ROM_TAIL_BYTES;
    let header = source.tail;
    let mut info = RomHeaderInfo::new("virtual-boy", "Virtual Boy", header_offset);
    info.title = header_text(&header[..0x14]);
    info.maker = header_text(&header[0x19..0x1B]);
    info.game_code = header_text(&header[0x1B..0x1F]);
    if let Some(code) = header.get(0x1E) {
        info.region = handheld_game_code_region(*code).map(str::to_string);
    }
    info.version = Some(format!("1.{}", header[0x1F]));
    Some(info)
}

fn parse_snes(
    source: &RomHeaderSource<'_>,
    removable: Option<&RomRemovableHeader>,
) -> Option<RomHeaderInfo> {
    let prefix = source.prefix;
    let len = usize::try_from(source.len).ok()?;
    if len <= ROM_HEADER_BYTES {
        return None;
    }
    let snes_extension = source.extension.is_some_and(|value| {
        [".sfc", ".smc", ".swc", ".fig", ".gd3", ".gd7", ".bs"]
            .iter()
            .any(|candidate| value.eq_ignore_ascii_case(candidate))
    });
    // The same copier offset rule the checksum repair uses, so both read one header.
    let copier = if len as u64 % SNES_COPIER_HEADER_MODULUS == ROM_HEADER_BYTES as u64 {
        ROM_HEADER_BYTES
    } else {
        0
    };
    if removable.is_some_and(|header| header.kind == "pce-copier") {
        return None;
    }
    let printable = |offset: usize| {
        slice(prefix, offset, 21).is_some_and(|title| {
            title
                .iter()
                .filter(|value| (0x20..=0x7E).contains(*value))
                .count()
                >= 10
        })
    };
    let hi = copier + 0xFFC0;
    let lo = copier + 0x7FC0;
    let header_offset = if hi + 0x30 <= len && printable(hi) {
        hi
    } else if lo + 0x30 <= len && printable(lo) {
        lo
    } else {
        return None;
    };
    let header = slice(prefix, header_offset, 0x30)?;
    let map_mode = header[0x15];
    let rom_size = header[0x17];
    // A printable run alone is weak evidence in a non-SNES file, so require an SNES extension or
    // a plausible map mode and ROM size byte.
    let plausible = (0x20..=0x3F).contains(&map_mode) && (0x07..=0x0D).contains(&rom_size);
    if !snes_extension && !plausible {
        return None;
    }
    let mut info = RomHeaderInfo::new("snes", "Super Nintendo", header_offset);
    info.title = header_text(&header[..21]);
    let mapping = match map_mode & 0x0F {
        0x0 => "LoROM",
        0x1 => "HiROM",
        0x2 => "LoROM + S-DD1",
        0x3 => "LoROM + SA-1",
        0x5 => "ExHiROM",
        0xA => "ExHiROM + SPC7110",
        _ => "Unknown mapping",
    };
    let speed = if map_mode & 0x10 != 0 {
        "FastROM"
    } else {
        "SlowROM"
    };
    info.field(
        "Map mode",
        format!("{mapping}, {speed} ({})", hex2(map_mode)),
    );
    let cart = header[0x16];
    let coprocessor = match cart >> 4 {
        0x0 => "DSP",
        0x1 => "Super FX",
        0x2 => "OBC1",
        0x3 => "SA-1",
        0x4 => "S-DD1",
        0x5 => "S-RTC",
        0xE => "Other",
        0xF => match header_offset
            .checked_sub(1)
            .and_then(|offset| byte(prefix, offset))
        {
            Some(0x00) => "SPC7110",
            Some(0x01) => "ST010/ST011",
            Some(0x02) => "ST018",
            Some(0x10) => "CX4",
            _ => "Custom",
        },
        _ => "Unknown",
    };
    let (layout, battery) = match cart & 0x0F {
        0x0 => ("ROM".to_string(), false),
        0x1 => ("ROM+RAM".to_string(), false),
        0x2 => ("ROM+RAM+Battery".to_string(), true),
        0x3 => (format!("ROM+{coprocessor}"), false),
        0x4 => (format!("ROM+{coprocessor}+RAM"), false),
        0x5 => (format!("ROM+{coprocessor}+RAM+Battery"), true),
        0x6 => (format!("ROM+{coprocessor}+Battery"), true),
        _ => (format!("Unknown ({})", hex2(cart)), false),
    };
    info.cartridge_type = Some(layout);
    if rom_size < 16 {
        info.rom_size_bytes = Some(1024_u64 << rom_size);
    }
    let ram_size = header[0x18];
    if (1..16).contains(&ram_size) {
        let bytes = 1024_u64 << ram_size;
        info.save_size_bytes = Some(bytes);
        info.save_type = Some(if battery {
            "Battery-backed SRAM".to_string()
        } else {
            "SRAM".to_string()
        });
    } else if battery {
        info.save_type = Some("Battery-backed".to_string());
    }
    info.region = snes_destination(header[0x19]).map(str::to_string);
    if header[0x1A] == 0x33
        && let Some(extended) = header_offset
            .checked_sub(0x10)
            .and_then(|offset| slice(prefix, offset, 6))
    {
        info.maker = header_text(&extended[..2]);
        info.game_code = header_text(&extended[2..6]);
    } else {
        info.maker = Some(hex2(header[0x1A]));
    }
    info.version = Some(format!("1.{}", header[0x1B]));
    info.field("Checksum complement", hex4(u16_le(header, 0x1C)?));
    info.field(STORED_CHECKSUM_FIELD, hex4(u16_le(header, 0x1E)?));
    Some(info)
}

fn snes_destination(code: u8) -> Option<&'static str> {
    Some(match code {
        0x00 => "Japan",
        0x01 => "USA",
        0x02 => "Europe",
        0x03 => "Sweden/Scandinavia",
        0x04 => "Finland",
        0x05 => "Denmark",
        0x06 => "France",
        0x07 => "Netherlands",
        0x08 => "Spain",
        0x09 => "Germany",
        0x0A => "Italy",
        0x0B => "China",
        0x0C => "Indonesia",
        0x0D => "Korea",
        0x0E => "International",
        0x0F => "Canada",
        0x10 => "Brazil",
        0x11 => "Australia",
        _ => return None,
    })
}

/// Byte counts in the largest whole binary unit, such as `512 KiB`.
pub(crate) fn format_bytes(bytes: u64) -> String {
    const UNITS: [(u64, &str); 3] = [(1 << 30, "GiB"), (1 << 20, "MiB"), (1 << 10, "KiB")];
    for (unit, name) in UNITS {
        if bytes >= unit && bytes.is_multiple_of(unit) {
            return format!("{} {name}", bytes / unit);
        }
    }
    format!("{bytes} bytes")
}

#[cfg(test)]
#[path = "../tests/unit/rom_header_info.rs"]
mod tests;
