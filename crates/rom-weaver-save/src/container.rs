use std::ops::Range;

use aes::Aes128;
use aes::cipher::{BlockCipherDecrypt, BlockCipherEncrypt, KeyInit};
use sha1::{Digest, Sha1};
use tracing::{debug, trace};

use super::ps2_archive;
use super::ps2_container::{self, Ps2Layout, Ps2Save};
use rom_weaver_core::{Result, RomWeaverError, ValidationCodeError};

mod dreamcast;
use dreamcast::DreamcastFile;
pub use dreamcast::is_vmu_image;
pub(super) use dreamcast::{VMS_CRC_OFFSET, vms_crc, vmu_games};
mod build;
pub(super) use build::{
    build_desmume_dsv, build_dexdrive_card, build_ps3_psv, build_psp_vmp, build_shark_port_save,
    build_vgs_card,
};
mod headers;
mod recoded;
use recoded::Recoding;

// SharkPortSave (.sps) and GameShark SP snapshot (.gsv) layouts follow VBA-M's
// CPUReadGSASnapshot / CPUWriteGSASnapshot / CPUReadGSASPSnapshot:
// https://github.com/visualboyadvance-m/visualboyadvance-m/blob/master/src/core/gba/gba.cpp
const SHARK_PORT_MAGIC: &[u8] = b"SharkPortSave";
const SHARK_PORT_INFO_SIZE: usize = 0x1c;
const GSV_HEADER_SIZE: usize = 0x430;
const GSV_FOOTER_OFFSET: usize = 0x42c;
const GSV_FOOTER: &[u8] = b"xV4\x12";
const GSV_SAVE_SIZE: usize = 128 * 1024;
const GSV_TYPE_OFFSET: usize = 0x1c;
const GBA_EEPROM_MAX_SIZE: usize = 8 * 1024;
const GBA_EEPROM_BLOCK_SIZE: usize = 8;

// DeSmuME appends a footer after the padded raw save: an 0x52-byte notice, six
// little-endian u32 fields (actual size, padded size, type, address size,
// memory size, version), and a 16-byte cookie. See BackupDevice::flush in
// https://github.com/TASEmulators/desmume/blob/master/desmume/src/mc.cpp
const DESMUME_NOTICE: &[u8] =
    b"|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:";
const DESMUME_COOKIE: &[u8] = b"|-DESMUME SAVE-|";
/// Enough of the notice to know a footer that was cut.
const DESMUME_NOTICE_START: usize = 16;
const DESMUME_FOOTER_SIZE: usize = DESMUME_NOTICE.len() + 6 * 4 + DESMUME_COOKIE.len();

// DexDrive (.gme) and Connectix VGS (.mem/.vgs) PlayStation memory card images
// put a fixed header before the raw 128 KiB card. Sizes follow the memory card
// tooling in https://github.com/ShendoXT/memcardrex (MemoryCard.cs).
const DEXDRIVE_MAGIC: &[u8] = b"123-456-STD";
const DEXDRIVE_HEADER_SIZE: usize = 0xF40;
const VGS_MAGIC: &[u8] = b"VgsM";
const VGS_HEADER_SIZE: usize = 0x40;
const MEMORY_CARD_SIZE: usize = 128 * 1024;
pub(super) const MEMORY_CARD_BLOCK_SIZE: usize = 0x2000;
/// One entry of a card's directory, and the header of a `.mcs`.
pub(super) const MEMORY_CARD_FRAME_SIZE: usize = 0x80;
/// The blocks that hold saves, which leaves out the directory's.
pub(super) const MEMORY_CARD_SAVE_BLOCKS: usize = 15;
/// The first byte of the directory frame of a save's first block.
pub(super) const MEMORY_CARD_FIRST_BLOCK: u8 = 0x51;

// PS3 `.psv` and PSP `.vmp` PlayStation exports carry a salted HMAC-SHA1
// signature. The key derivation and the signed ranges follow
// `generateHash`, `psv_verify`, and `vmp_resign` in bucanero/apollo-ps3
// (source/psv_resign.c, commit 4d0bb83d2011048a23f652259d241bf6c3395d60,
// GPL-3.0, see LICENSE-APOLLO-PS3), which credits ps3-psvresigner by
// @dots_tb with help from the CBPS.
// Game Tools Collection only reads these files and never re-signs them.
const PSV_MAGIC: &[u8] = b"\0VSP";
const PSV_HEADER_SIZE: usize = 0x84;
const PSV_SEED_OFFSET: usize = 0x08;
const PSV_SIGNATURE_OFFSET: usize = 0x1c;
const PSV_SAVE_SIZE_OFFSET: usize = 0x40;
const PSV_SAVE_TYPE_OFFSET: usize = 0x3c;
const PSV_SAVE_TYPE_PS1: u32 = 1;
const PSV_PRODUCT_OFFSET: usize = 0x64;
const PSV_PRODUCT_SIZE: usize = 0x14;
const VMP_MAGIC: &[u8] = b"\0PMV";
const VMP_HEADER_SIZE: usize = 0x80;
const VMP_SEED_OFFSET: usize = 0x0c;
const VMP_SIGNATURE_OFFSET: usize = 0x20;
const PS1_SIGNATURE_SIZE: usize = 0x14;
const PS1_SIGNATURE_KEY: [u8; 16] = [
    0xAB, 0x5A, 0xBC, 0x9F, 0xC1, 0xF4, 0x9D, 0xE6, 0xA0, 0x51, 0xDB, 0xAE, 0xFA, 0x51, 0x88, 0x59,
];
const PS1_SIGNATURE_IV: [u8; 16] = [
    0xB3, 0x0F, 0xFE, 0xED, 0xB7, 0xDC, 0x5E, 0xB7, 0x13, 0x3D, 0xA6, 0x0D, 0x1B, 0x6B, 0x2C, 0xDC,
];
const HMAC_SHA1_BLOCK_SIZE: usize = 64;

/// Raw (unwrapped) save file extensions (lowercase, no dot) the editor accepts.
/// Wrapper extensions come from [`SaveContainerKind::file_extensions`].
pub const RAW_SAVE_FILE_EXTENSIONS: &[&str] = &[
    "sav", "srm", "sra", "eep", "fla", "mpk", "mcr", "mcd", "bkr", "gci", "dat", "bk", "rcdat",
    "ssm", "vms", "raw", "gcp", "brm", "ngf", "flash",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveContainerKind {
    /// GameShark SP / SharkPort export (`.sps`, `.xps`): length-prefixed
    /// strings, a 0x1c game-info block, the raw save, and a trailing checksum.
    SharkPortSave,
    /// GameShark SP snapshot (`.gsv`): a fixed 0x430 header and 128 KiB of
    /// raw flash data. It carries no checksum.
    GameSharkSpSnapshot,
    /// DeSmuME `.dsv`: the raw save followed by a 122-byte footer.
    DesmumeFooter,
    /// DexDrive `.gme`: a 0xF40 header before a raw PlayStation memory card.
    DexDrive,
    /// Connectix Virtual Game Station `.mem`/`.vgs`: a 64-byte header before
    /// a raw PlayStation memory card.
    VirtualGameStation,
    /// PS3 `.psv`: a signed 0x84-byte header before one PlayStation save. The
    /// editor shows it as a 128 KiB card holding that save in block 1.
    Ps3Psv,
    /// PSP `.vmp`: a signed 0x80-byte header before a raw PlayStation memory card.
    PspVmp,
    /// Dreamcast Visual Memory Unit (VMU) image (`.bin`): the editor sees the one game file in its block chain.
    DreamcastVmu,
    /// Dreamcast `.dci`: a 0x20-byte directory entry before one game file stored with each
    /// 4-byte word reversed.
    DreamcastDci,
    /// PlayStation 2 memory card image (`.ps2`, with or without ECC). The editor
    /// sees the game's one save file.
    Ps2MemoryCard,
    /// PlayStation 2 `.psu` export: one save directory. The editor sees the game's save file.
    Ps2Psu,
    /// PlayStation 2 Action Replay MAX `.max`: a compressed save directory, edited as a `.psu`.
    Ps2ActionReplayMax,
    /// PlayStation 2 CodeBreaker `.cbs`: an encrypted save directory, edited as a `.psu`.
    Ps2CodeBreaker,
    /// PlayStation 2 SharkPort or X-Port export (`.sps`, `.xps`), edited as a `.psu`.
    Ps2SharkPort,
    /// PlayStation `.mcs`/`.ps1`: a card directory frame before one save. The editor shows it
    /// as a 128 KiB card, like [`Self::Ps3Psv`].
    Ps1SingleSave,
    /// PlayStation Action Replay `.psx`: a 54-byte header before one save.
    Ps1ActionReplay,
    /// Nintendo DS Action Replay `.duc`/`.dss`: a header before the raw save.
    ActionReplayDs,
    /// GameCube GameShark `.gcs`: the editor sees the `.gci` inside.
    GameCubeGameShark,
    /// GameCube MaxDrive `.sav`: a `.gci` with a longer header and swapped directory bytes.
    GameCubeMaxDrive,
    /// Nintendo 64 DexDrive `.n64`: a 0x1040-byte header before one Controller Pak.
    N64DexDrive,
    /// A RetroArch save written with save compression on.
    RetroArchCompressed,
    /// A no$gba `.sav`: a header before the raw save, which may be run-length packed.
    NoCashGba,
    /// A raw cartridge save followed by the emulator's real-time clock record.
    ClockRecord,
}

impl SaveContainerKind {
    pub fn id(self) -> &'static str {
        match self {
            Self::SharkPortSave => "shark_port_save",
            Self::GameSharkSpSnapshot => "gameshark_sp_snapshot",
            Self::DesmumeFooter => "desmume_dsv",
            Self::DexDrive => "dexdrive_gme",
            Self::VirtualGameStation => "vgs_mem",
            Self::Ps3Psv => "ps3_psv",
            Self::PspVmp => "psp_vmp",
            Self::DreamcastVmu => "dreamcast_vmu",
            Self::DreamcastDci => "dreamcast_dci",
            Self::Ps2MemoryCard => "ps2_memory_card",
            Self::Ps2Psu => "ps2_psu",
            Self::Ps2ActionReplayMax => "ps2_max",
            Self::Ps2CodeBreaker => "ps2_cbs",
            Self::Ps2SharkPort => "ps2_shark_port",
            Self::Ps1SingleSave => "ps1_mcs",
            Self::Ps1ActionReplay => "ps1_action_replay",
            Self::ActionReplayDs => "action_replay_ds",
            Self::GameCubeGameShark => "gamecube_gcs",
            Self::GameCubeMaxDrive => "gamecube_max_drive",
            Self::N64DexDrive => "n64_dexdrive",
            Self::RetroArchCompressed => "retroarch_compressed",
            Self::NoCashGba => "nocash_gba",
            Self::ClockRecord => "clock_record",
        }
    }

    /// Every wrapper kind that has file extensions of its own, in picker order. The others use an
    /// extension of a raw save or of another kind and are only told apart by their content.
    pub const ALL: [Self; 17] = [
        Self::SharkPortSave,
        Self::GameSharkSpSnapshot,
        Self::DesmumeFooter,
        Self::DexDrive,
        Self::VirtualGameStation,
        Self::Ps3Psv,
        Self::PspVmp,
        Self::DreamcastVmu,
        Self::DreamcastDci,
        Self::Ps2MemoryCard,
        Self::Ps2Psu,
        Self::Ps2ActionReplayMax,
        Self::Ps2CodeBreaker,
        Self::Ps1SingleSave,
        Self::Ps1ActionReplay,
        Self::ActionReplayDs,
        Self::GameCubeGameShark,
    ];

    /// File extensions (lowercase, no dot) that name this wrapper alone. Empty when the wrapper
    /// shares its extension, such as `.sav`.
    pub const fn file_extensions(self) -> &'static [&'static str] {
        match self {
            Self::SharkPortSave => &["sps", "xps"],
            Self::GameSharkSpSnapshot => &["gsv"],
            Self::DesmumeFooter => &["dsv"],
            Self::DexDrive => &["gme"],
            Self::VirtualGameStation => &["mem", "vgs"],
            Self::Ps3Psv => &["psv"],
            Self::PspVmp => &["vmp"],
            Self::DreamcastVmu => &["bin"],
            Self::DreamcastDci => &["dci"],
            Self::Ps2MemoryCard => &["ps2"],
            Self::Ps2Psu => &["psu"],
            Self::Ps2ActionReplayMax => &["max"],
            Self::Ps2CodeBreaker => &["cbs"],
            Self::Ps1SingleSave => &["mcs", "ps1"],
            Self::Ps1ActionReplay => &["psx"],
            Self::ActionReplayDs => &["duc", "dss"],
            Self::GameCubeGameShark => &["gcs"],
            Self::Ps2SharkPort
            | Self::GameCubeMaxDrive
            | Self::N64DexDrive
            | Self::RetroArchCompressed
            | Self::NoCashGba
            | Self::ClockRecord => &[],
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::SharkPortSave => "GameShark SP save (SharkPortSave)",
            Self::GameSharkSpSnapshot => "GameShark SP snapshot",
            Self::DesmumeFooter => "DeSmuME save (.dsv)",
            Self::DexDrive => "DexDrive memory card (.gme)",
            Self::VirtualGameStation => "Virtual Game Station memory card (.mem)",
            Self::Ps3Psv => "PS3 PlayStation save (.psv)",
            Self::PspVmp => "PSP PlayStation memory card (.vmp)",
            Self::DreamcastVmu => "Dreamcast VMU image (.bin)",
            Self::DreamcastDci => "Dreamcast save (.dci)",
            Self::Ps2MemoryCard => "PlayStation 2 memory card (.ps2)",
            Self::Ps2Psu => "PlayStation 2 save export (.psu)",
            Self::Ps2ActionReplayMax => "PlayStation 2 Action Replay MAX save (.max)",
            Self::Ps2CodeBreaker => "PlayStation 2 CodeBreaker save (.cbs)",
            Self::Ps2SharkPort => "PlayStation 2 SharkPort save (.sps, .xps)",
            Self::Ps1SingleSave => "PlayStation single save (.mcs)",
            Self::Ps1ActionReplay => "PlayStation Action Replay save (.psx)",
            Self::ActionReplayDs => "Action Replay DS save (.duc)",
            Self::GameCubeGameShark => "GameCube GameShark save (.gcs)",
            Self::GameCubeMaxDrive => "GameCube MaxDrive save (.sav)",
            Self::N64DexDrive => "Nintendo 64 DexDrive Controller Pak (.n64)",
            Self::RetroArchCompressed => "RetroArch compressed save",
            Self::NoCashGba => "no$gba save (.sav)",
            Self::ClockRecord => "save with a real-time clock record",
        }
    }
}

/// A recognized wrapper around a raw save. `wrap` splices edited raw bytes
/// back into a copy of the original file, so every header byte the editor
/// does not understand survives a round trip unchanged.
#[derive(Clone, Debug)]
pub struct SaveContainer {
    kind: SaveContainerKind,
    outer: Vec<u8>,
    inner: Range<usize>,
    /// SharkPortSave only: the checksum covers this payload range (game info
    /// plus save data) and is stored as a little-endian u32 at this offset.
    checksum: Option<(Range<usize>, usize)>,
    /// `.psv`/`.vmp` only: offsets of the signature seed and the signature.
    signature: Option<Ps1Signature>,
    /// Dreamcast only: where the game file lives in `outer`.
    dreamcast: Option<DreamcastFile>,
    /// PlayStation 2 containers: the game's save file scattered through `outer`.
    ps2: Option<Ps2Save>,
    /// One PlayStation save without its card: where `outer` keeps the product code that the
    /// synthesized card's directory needs.
    ps1_product: Option<usize>,
    /// GameCube wrappers: the `.gci` directory entry the editor sees before the file's blocks.
    gci_entry: Option<headers::GciEntry>,
    /// The save is packed or compressed in `outer`, so `inner` is not its byte range.
    recoding: Option<Recoding>,
    warnings: Vec<String>,
}

#[derive(Clone, Copy, Debug)]
struct Ps1Signature {
    seed: usize,
    hash: usize,
}

impl SaveContainer {
    /// A wrapper whose raw save is the `inner` range of `bytes`. Parsers add what else they found.
    fn plain(kind: SaveContainerKind, bytes: &[u8], inner: Range<usize>) -> Self {
        Self {
            kind,
            outer: bytes.to_vec(),
            inner,
            checksum: None,
            signature: None,
            dreamcast: None,
            ps2: None,
            ps1_product: None,
            gci_entry: None,
            recoding: None,
            warnings: Vec::new(),
        }
    }

    pub fn kind(&self) -> SaveContainerKind {
        self.kind
    }

    /// The extension of the file [`Self::wrap`] returns when it is not in the input's layout.
    /// The PlayStation 2 cheat device exports come back as a `.psu`.
    pub fn output_extension(&self) -> Option<&'static str> {
        matches!(
            self.kind,
            SaveContainerKind::Ps2ActionReplayMax
                | SaveContainerKind::Ps2CodeBreaker
                | SaveContainerKind::Ps2SharkPort
        )
        .then_some("psu")
    }

    pub fn warnings(&self) -> &[String] {
        &self.warnings
    }

    pub fn inner_bytes(&self) -> Vec<u8> {
        if let Some(recoding) = &self.recoding {
            return recoding.inner().to_vec();
        }
        if let Some(file) = &self.dreamcast {
            return file.read(&self.outer);
        }
        if let Some(ps2) = &self.ps2 {
            return ps2.read(&self.outer);
        }
        let payload = &self.outer[self.inner.clone()];
        if let Some(product) = self.ps1_product {
            return psv_card(payload, &self.outer[product..][..PSV_PRODUCT_SIZE]);
        }
        if let Some(entry) = &self.gci_entry {
            return [&entry.read(&self.outer)[..], payload].concat();
        }
        let mut save = payload.to_vec();
        if self.has_reversed_eeprom() {
            reverse_eeprom_blocks(&mut save);
        }
        save
    }

    /// A `.sps` and a `.gsv` store each EEPROM block in the opposite byte order to a raw save, as
    /// <https://github.com/mgba-emu/mgba/blob/0.10.5/src/gba/sharkport.c> reads and writes them.
    /// EEPROM is the only save type that small.
    fn has_reversed_eeprom(&self) -> bool {
        matches!(
            self.kind,
            SaveContainerKind::SharkPortSave | SaveContainerKind::GameSharkSpSnapshot
        ) && self.inner.len() <= GBA_EEPROM_MAX_SIZE
    }

    /// Whether [`Self::inner_bytes`] is everything the file saves, not one game's file of a card.
    pub(super) fn holds_whole_save(&self) -> bool {
        self.ps2.is_none() && self.dreamcast.is_none()
    }

    /// The size [`Self::wrap`] takes.
    pub(super) fn inner_len(&self) -> usize {
        if let Some(recoding) = &self.recoding {
            recoding.inner().len()
        } else if self.ps1_product.is_some() {
            MEMORY_CARD_SIZE
        } else if self.gci_entry.is_some() {
            headers::GCI_ENTRY_SIZE + self.inner.len()
        } else {
            self.inner.len()
        }
    }

    pub fn inner_offset(&self) -> usize {
        self.inner.start
    }

    pub fn wrap(&self, inner: &[u8]) -> Result<Vec<u8>> {
        let expected_size = self.inner_len();
        if inner.len() != expected_size {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("save_container_size_changed")
                    .with_message("the edited save no longer fits its container")
                    .with_field("expected_size", expected_size)
                    .with_field("actual_size", inner.len()),
            ));
        }
        if let Some(recoding) = &self.recoding {
            return recoding.encode(&self.outer, inner);
        }
        if let Some(file) = &self.dreamcast {
            return file.write(&self.outer, inner).ok_or_else(|| {
                RomWeaverError::ValidationCode(
                    ValidationCodeError::new("save_container_size_changed").with_message(
                        "the edited Dreamcast file header no longer describes its data",
                    ),
                )
            });
        }
        let mut outer = self.outer.clone();
        let payload = if self.ps1_product.is_some() {
            &inner[MEMORY_CARD_BLOCK_SIZE..][..self.inner.len()]
        } else if let Some(entry) = &self.gci_entry {
            let (directory_entry, blocks) = inner.split_at(headers::GCI_ENTRY_SIZE);
            entry.write(&mut outer, directory_entry);
            blocks
        } else {
            inner
        };
        match &self.ps2 {
            Some(ps2) => ps2.write(&mut outer, payload),
            None => outer[self.inner.clone()].copy_from_slice(payload),
        }
        if self.has_reversed_eeprom() {
            reverse_eeprom_blocks(&mut outer[self.inner.clone()]);
        }
        if let Some(signature) = self.signature {
            let hash = ps1_signature(&outer, signature);
            outer[signature.hash..signature.hash + PS1_SIGNATURE_SIZE].copy_from_slice(&hash);
            trace!(kind = self.kind.id(), "re-signed PlayStation export");
        }
        if let Some((payload, offset)) = &self.checksum {
            let crc = shark_port_checksum(&outer[payload.clone()]);
            outer[*offset..*offset + 4].copy_from_slice(&crc.to_le_bytes());
            trace!(crc, "recomputed SharkPortSave checksum");
        }
        Ok(outer)
    }
}

/// Detect a save wrapper. Returns the container and the raw save bytes, or
/// `None` when the file has no recognized wrapper (including a wrapper whose
/// structure is malformed - the caller then treats the file as a raw save).
pub fn unwrap_save_container(bytes: &[u8]) -> Option<(SaveContainer, Vec<u8>)> {
    unwrap_save_container_for(bytes, None)
}

/// Like [`unwrap_save_container`]. PlayStation 2 and Dreamcast cards can hold several games.
/// `selected_game` picks the save of that catalog game.
pub fn unwrap_save_container_for(
    bytes: &[u8],
    selected_game: Option<&str>,
) -> Option<(SaveContainer, Vec<u8>)> {
    let container = parse_shark_port(bytes)
        .or_else(|| parse_gsv(bytes))
        .or_else(|| parse_desmume(bytes))
        .or_else(|| parse_dexdrive(bytes))
        .or_else(|| parse_vgs(bytes))
        .or_else(|| parse_psv(bytes))
        .or_else(|| parse_vmp(bytes))
        .or_else(|| parse_ps2(bytes, selected_game))
        .or_else(|| parse_dreamcast(bytes, selected_game))
        .or_else(|| recoded::parse(bytes))
        .or_else(|| headers::parse(bytes))?;
    let inner = container.inner_bytes();
    debug!(
        kind = container.kind.display_name(),
        outer_size = bytes.len(),
        save_size = inner.len(),
        "unwrapped a save container"
    );
    Some((container, inner))
}

/// Whether `bytes` open like a wrapper that [`unwrap_save_container`] then refused, so they are a
/// damaged or cut file and not a raw save.
pub(super) fn is_damaged_container(bytes: &[u8]) -> bool {
    let opens_like = |magic: &[u8]| bytes.starts_with(magic);
    let footer = &bytes[bytes.len().saturating_sub(DESMUME_FOOTER_SIZE)..];
    let has_desmume_notice = footer
        .windows(DESMUME_NOTICE_START)
        .any(|window| window == &DESMUME_NOTICE[..DESMUME_NOTICE_START]);
    let has_footer =
        has_desmume_notice || bytes.get(GSV_FOOTER_OFFSET..GSV_HEADER_SIZE) == Some(GSV_FOOTER);
    let has_magic = [DEXDRIVE_MAGIC, VGS_MAGIC, PSV_MAGIC, VMP_MAGIC]
        .into_iter()
        .chain(headers::MAGICS)
        .chain(recoded::MAGICS)
        .any(opens_like);
    let is_ps2 = ps2_archive::is_export(bytes) || ps2_container::is_container(bytes);
    has_magic || has_footer || is_ps2 || headers::is_cut_ps1_save(bytes)
}

fn parse_shark_port(bytes: &[u8]) -> Option<SaveContainer> {
    let mut cursor = 0usize;
    let magic_len = read_u32(bytes, &mut cursor)? as usize;
    if magic_len != SHARK_PORT_MAGIC.len() {
        return None;
    }
    if bytes.get(cursor..cursor + magic_len)? != SHARK_PORT_MAGIC {
        return None;
    }
    cursor += magic_len;
    // The version field, then the title, date, and notes strings. VBA-M
    // ignores all four on import; the splice-on-write keeps them verbatim.
    let _version = read_u32(bytes, &mut cursor)?;
    for _ in 0..3 {
        let len = read_u32(bytes, &mut cursor)? as usize;
        bytes.get(cursor..cursor.checked_add(len)?)?;
        cursor += len;
    }
    let payload_len = read_u32(bytes, &mut cursor)? as usize;
    if ps2_archive::is_shark_port_directory(bytes.get(cursor..)?) {
        trace!("the SharkPortSave holds a PlayStation 2 directory");
        return None;
    }
    if payload_len <= SHARK_PORT_INFO_SIZE {
        trace!(payload_len, "SharkPortSave payload has no save data");
        return None;
    }
    let payload = cursor..cursor.checked_add(payload_len)?;
    bytes.get(payload.clone())?;
    let inner = cursor + SHARK_PORT_INFO_SIZE..payload.end;
    let mut crc_cursor = payload.end;
    let stored_crc = read_u32(bytes, &mut crc_cursor)?;
    let computed_crc = shark_port_checksum(&bytes[payload.clone()]);
    // Some exports state half the size of a 128 KiB save and have no checksum, so the bytes here are
    // the rest of the save. A checksum written over them would damage it.
    let has_checksum = stored_crc == computed_crc || crc_cursor == bytes.len();
    trace!(
        stored_crc,
        computed_crc, has_checksum, "read the SharkPortSave checksum"
    );
    let mut warnings = Vec::new();
    if !has_checksum {
        warnings.push(format!(
            "the GameShark SP save has {} more bytes than its header states and no checksum; \
             an edit keeps them, but a conversion drops them",
            bytes.len() - payload.end
        ));
    } else if stored_crc != computed_crc {
        warnings.push(format!(
            "the GameShark SP save checksum does not match its data \
             (stored 0x{stored_crc:08x}, computed 0x{computed_crc:08x}); \
             emulators ignore it"
        ));
    }
    Some(SaveContainer {
        checksum: has_checksum.then_some((payload, crc_cursor - 4)),
        warnings,
        ..SaveContainer::plain(SaveContainerKind::SharkPortSave, bytes, inner)
    })
}

/// VBA-M checks only the footer and reads 128 KiB after the header, so bytes
/// past the save are kept verbatim rather than rejected. A shorter file holds
/// the size its save type code gives.
fn parse_gsv(bytes: &[u8]) -> Option<SaveContainer> {
    if bytes.get(GSV_FOOTER_OFFSET..GSV_FOOTER_OFFSET + GSV_FOOTER.len())? != GSV_FOOTER {
        return None;
    }
    let payload_size = bytes.len() - GSV_HEADER_SIZE;
    let save_size = if payload_size >= GSV_SAVE_SIZE {
        GSV_SAVE_SIZE
    } else {
        let mut type_cursor = GSV_TYPE_OFFSET;
        let type_code = read_u32(bytes, &mut type_cursor)?;
        gsv_type_size(type_code).filter(|&size| size <= payload_size)?
    };
    Some(SaveContainer::plain(
        SaveContainerKind::GameSharkSpSnapshot,
        bytes,
        GSV_HEADER_SIZE..GSV_HEADER_SIZE + save_size,
    ))
}

/// Save type codes from mGBA's reader:
/// <https://github.com/mgba-emu/mgba/blob/0.10.5/src/gba/sharkport.c>.
fn gsv_type_size(code: u32) -> Option<usize> {
    match code {
        2 => Some(32 * 1024),
        3 => Some(512),
        4 => Some(GBA_EEPROM_MAX_SIZE),
        5 => Some(64 * 1024),
        _ => None,
    }
}

fn reverse_eeprom_blocks(save: &mut [u8]) {
    for block in save.chunks_exact_mut(GBA_EEPROM_BLOCK_SIZE) {
        block.reverse();
    }
}

/// The raw save is everything before the footer, at DeSmuME's padded size.
/// The footer's own size fields stay untouched because `wrap` never changes
/// the inner length.
fn parse_desmume(bytes: &[u8]) -> Option<SaveContainer> {
    let footer_start = bytes.len().checked_sub(DESMUME_FOOTER_SIZE)?;
    if footer_start == 0 {
        return None;
    }
    if !bytes.ends_with(DESMUME_COOKIE) || !bytes[footer_start..].starts_with(DESMUME_NOTICE) {
        return None;
    }
    let mut cursor = footer_start + DESMUME_NOTICE.len();
    let actual_size = read_u32(bytes, &mut cursor)? as usize;
    let padded_size = read_u32(bytes, &mut cursor)? as usize;
    let mut warnings = Vec::new();
    if padded_size != footer_start {
        warnings.push(format!(
            "the DeSmuME footer records a {padded_size}-byte save but the file holds \
             {footer_start} bytes before the footer"
        ));
    }
    trace!(actual_size, padded_size, "parsed DeSmuME .dsv footer");
    Some(SaveContainer {
        warnings,
        ..SaveContainer::plain(SaveContainerKind::DesmumeFooter, bytes, 0..footer_start)
    })
}

fn parse_dexdrive(bytes: &[u8]) -> Option<SaveContainer> {
    parse_fixed_header(
        bytes,
        DEXDRIVE_MAGIC,
        DEXDRIVE_HEADER_SIZE,
        SaveContainerKind::DexDrive,
    )
}

fn parse_vgs(bytes: &[u8]) -> Option<SaveContainer> {
    parse_fixed_header(
        bytes,
        VGS_MAGIC,
        VGS_HEADER_SIZE,
        SaveContainerKind::VirtualGameStation,
    )
}

fn parse_fixed_header(
    bytes: &[u8],
    magic: &[u8],
    header_size: usize,
    kind: SaveContainerKind,
) -> Option<SaveContainer> {
    if bytes.len() != header_size + MEMORY_CARD_SIZE || !bytes.starts_with(magic) {
        return None;
    }
    Some(SaveContainer::plain(kind, bytes, header_size..bytes.len()))
}

/// A PS3 `.psv` holding one PS1 save. The payload after the header is the
/// save's 8 KiB blocks. The header holds the size and product code that a
/// card would keep in its directory.
fn parse_psv(bytes: &[u8]) -> Option<SaveContainer> {
    if !bytes.starts_with(PSV_MAGIC) || bytes.len() < PSV_HEADER_SIZE {
        return None;
    }
    let payload_len = bytes.len() - PSV_HEADER_SIZE;
    let blocks = payload_len / MEMORY_CARD_BLOCK_SIZE;
    let mut cursor = PSV_SAVE_TYPE_OFFSET;
    let save_type = read_u32(bytes, &mut cursor)?;
    let mut size_cursor = PSV_SAVE_SIZE_OFFSET;
    let declared_size = read_u32(bytes, &mut size_cursor)? as usize;
    let is_whole_blocks = blocks > 0 && payload_len == blocks * MEMORY_CARD_BLOCK_SIZE;
    let is_ps1_save = save_type == PSV_SAVE_TYPE_PS1;
    let fits_one_card = blocks <= 15;
    let sizes_agree = is_whole_blocks && declared_size == payload_len;
    let has_save_magic = bytes[PSV_HEADER_SIZE..].starts_with(b"SC");
    if !(is_ps1_save && fits_one_card && sizes_agree && has_save_magic) {
        trace!(save_type, payload_len, declared_size, "not a PS1 .psv save");
        return None;
    }
    let signature = Ps1Signature {
        seed: PSV_SEED_OFFSET,
        hash: PSV_SIGNATURE_OFFSET,
    };
    Some(SaveContainer {
        signature: Some(signature),
        ps1_product: Some(PSV_PRODUCT_OFFSET),
        warnings: signature_warnings(bytes, signature),
        ..SaveContainer::plain(
            SaveContainerKind::Ps3Psv,
            bytes,
            PSV_HEADER_SIZE..bytes.len(),
        )
    })
}

/// A PlayStation 2 memory card, `.psu`, or `.psv` holding the selected game's save file
/// (or the first catalog game's, with no selection). A `.psv` keeps its stored signature and gets
/// a warning. The signature uses a PlayStation 2 key this editor does not have.
fn parse_ps2(bytes: &[u8], selected_game: Option<&str>) -> Option<SaveContainer> {
    let archive = ps2_archive::to_psu(bytes);
    let bytes = archive.as_ref().map_or(bytes, |(_, psu)| psu);
    let ps2 = ps2_container::parse(bytes, selected_game)?;
    let kind = match (&archive, ps2.layout) {
        (Some((archive, _)), _) => archive.container_kind(),
        (None, Ps2Layout::MemoryCard) => SaveContainerKind::Ps2MemoryCard,
        (None, Ps2Layout::Psu) => SaveContainerKind::Ps2Psu,
        (None, Ps2Layout::Psv) => SaveContainerKind::Ps3Psv,
    };
    let mut warnings = ps2.warnings.clone();
    if archive.is_some() {
        warnings.push("this format is only read, so an edited save is written as a .psu".into());
    }
    if matches!(ps2.layout, Ps2Layout::Psv) {
        warnings.push(
            "the PlayStation 2 .psv export signature is not recomputed; an edited file needs re-signing before a PS3 accepts it"
                .into(),
        );
    }
    let inner = ps2.start()..ps2.start() + ps2.len();
    Some(SaveContainer {
        ps2: Some(ps2),
        warnings,
        ..SaveContainer::plain(kind, bytes, inner)
    })
}

fn parse_vmp(bytes: &[u8]) -> Option<SaveContainer> {
    if bytes.len() != VMP_HEADER_SIZE + MEMORY_CARD_SIZE || !bytes.starts_with(VMP_MAGIC) {
        return None;
    }
    let signature = Ps1Signature {
        seed: VMP_SEED_OFFSET,
        hash: VMP_SIGNATURE_OFFSET,
    };
    Some(SaveContainer {
        signature: Some(signature),
        warnings: signature_warnings(bytes, signature),
        ..SaveContainer::plain(
            SaveContainerKind::PspVmp,
            bytes,
            VMP_HEADER_SIZE..bytes.len(),
        )
    })
}

fn parse_dreamcast(bytes: &[u8], selected_game: Option<&str>) -> Option<SaveContainer> {
    let file = DreamcastFile::parse(bytes, selected_game)?;
    let start = file.first_offset();
    let kind = if bytes.len() == MEMORY_CARD_SIZE {
        SaveContainerKind::DreamcastVmu
    } else {
        SaveContainerKind::DreamcastDci
    };
    let inner = start..start + file.len();
    Some(SaveContainer {
        dreamcast: Some(file),
        ..SaveContainer::plain(kind, bytes, inner)
    })
}

fn signature_warnings(bytes: &[u8], signature: Ps1Signature) -> Vec<String> {
    let stored = &bytes[signature.hash..signature.hash + PS1_SIGNATURE_SIZE];
    if stored == ps1_signature(bytes, signature) {
        return Vec::new();
    }
    vec![
        "the PlayStation export signature does not match its data; the console may reject the \
         file, and saving re-signs it"
            .to_string(),
    ]
}

/// A 128 KiB card holding the `.psv` payload from block 1. Its directory entry
/// comes from the header the PS3 would have used. It has no broken sectors,
/// and every other frame is free.
fn psv_card(payload: &[u8], product: &[u8]) -> Vec<u8> {
    let blocks = payload.len() / MEMORY_CARD_BLOCK_SIZE;
    let mut card = vec![0u8; MEMORY_CARD_SIZE];
    card[..2].copy_from_slice(b"MC");
    for frame in 1..16 {
        let offset = frame * MEMORY_CARD_FRAME_SIZE;
        let (mode, link) = match frame {
            1 => (0x51, link_for(blocks, frame)),
            2..=15 if frame <= blocks => (
                if frame == blocks { 0x53 } else { 0x52 },
                link_for(blocks, frame),
            ),
            _ => (0xa0, 0xffff),
        };
        card[offset] = mode;
        card[offset + 8..offset + 10].copy_from_slice(&link.to_le_bytes());
    }
    card[MEMORY_CARD_FRAME_SIZE + 4..][..4].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    card[MEMORY_CARD_FRAME_SIZE + 0xa..][..PSV_PRODUCT_SIZE].copy_from_slice(product);
    for frame in 16..36 {
        let offset = frame * MEMORY_CARD_FRAME_SIZE;
        card[offset..offset + 4].fill(0xff);
        card[offset + 8..offset + 10].fill(0xff);
    }
    for frame in 0..36 {
        let offset = frame * MEMORY_CARD_FRAME_SIZE;
        let xor = card[offset..offset + MEMORY_CARD_FRAME_SIZE - 1]
            .iter()
            .fold(0, |xor, value| xor ^ value);
        card[offset + MEMORY_CARD_FRAME_SIZE - 1] = xor;
    }
    card[MEMORY_CARD_BLOCK_SIZE..][..payload.len()].copy_from_slice(payload);
    card
}

/// Directory link of block `block` in a `blocks`-block save: the 0-based index
/// of the next block, or 0xffff after the last one.
fn link_for(blocks: usize, block: usize) -> u16 {
    if block == blocks {
        0xffff
    } else {
        block as u16
    }
}

/// Signs `bytes` with the signature field zeroed, using HMAC-SHA1.
/// The key is a salt derived from the 20-byte seed stored in the header.
fn ps1_signature(bytes: &[u8], signature: Ps1Signature) -> [u8; PS1_SIGNATURE_SIZE] {
    let seed = &bytes[signature.seed..signature.seed + PS1_SIGNATURE_SIZE];
    let cipher = Aes128::new(&PS1_SIGNATURE_KEY.into());
    let mut decrypted = <[u8; 16]>::try_from(&seed[..16])
        .expect("seed has 16 bytes")
        .into();
    cipher.decrypt_block(&mut decrypted);
    let mut encrypted = <[u8; 16]>::try_from(&seed[..16])
        .expect("seed has 16 bytes")
        .into();
    cipher.encrypt_block(&mut encrypted);

    let mut key = [0u8; HMAC_SHA1_BLOCK_SIZE];
    for (index, byte) in decrypted.iter().enumerate() {
        key[index] = byte ^ PS1_SIGNATURE_IV[index];
    }
    let mut tail_mask = [0xffu8; 16];
    tail_mask[..4].copy_from_slice(&seed[16..20]);
    for (index, byte) in encrypted.iter().enumerate() {
        key[16 + index] = byte ^ tail_mask[index];
    }
    key[PS1_SIGNATURE_SIZE..].fill(0);

    let mut zeroed = bytes.to_vec();
    zeroed[signature.hash..signature.hash + PS1_SIGNATURE_SIZE].fill(0);
    hmac_sha1(&key, &zeroed)
}

fn hmac_sha1(key: &[u8; HMAC_SHA1_BLOCK_SIZE], message: &[u8]) -> [u8; PS1_SIGNATURE_SIZE] {
    let inner_pad = key.map(|byte| byte ^ 0x36);
    let outer_pad = key.map(|byte| byte ^ 0x5c);
    let inner_hash = Sha1::new()
        .chain_update(inner_pad)
        .chain_update(message)
        .finalize();
    Sha1::new()
        .chain_update(outer_pad)
        .chain_update(inner_hash)
        .finalize()
        .into()
}

fn read_u32(bytes: &[u8], cursor: &mut usize) -> Option<u32> {
    let slice = bytes.get(*cursor..*cursor + 4)?;
    *cursor += 4;
    Some(u32::from_le_bytes(slice.try_into().ok()?))
}

/// VBA-M sums `temp[i] << (crc % 24)` over a `char` buffer. `char` is signed
/// on the x86 builds that produced these files, so bytes >= 0x80 sign-extend
/// before the shift to stay byte-identical with them.
pub fn shark_port_checksum(payload: &[u8]) -> u32 {
    let mut crc: u32 = 0;
    for &byte in payload {
        let value = byte as i8 as i32 as u32;
        crc = crc.wrapping_add(value.wrapping_shl(crc % 0x18));
    }
    crc
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_extensions_are_lowercase_unique_and_cover_every_kind() {
        let mut seen: Vec<&str> = RAW_SAVE_FILE_EXTENSIONS.to_vec();
        for kind in SaveContainerKind::ALL {
            assert!(!kind.file_extensions().is_empty(), "{}", kind.id());
            seen.extend(kind.file_extensions());
        }
        let mut unique = seen.clone();
        unique.sort_unstable();
        unique.dedup();
        assert_eq!(unique.len(), seen.len(), "duplicate extension in {seen:?}");
        assert!(seen.iter().all(|ext| {
            ext.chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        }));
    }

    fn desmume_fixture(save: &[u8]) -> Vec<u8> {
        let mut bytes = save.to_vec();
        bytes.extend_from_slice(DESMUME_NOTICE);
        for value in [save.len() as u32, save.len() as u32, 3, 2, 18, 0] {
            bytes.extend_from_slice(&value.to_le_bytes());
        }
        bytes.extend_from_slice(DESMUME_COOKIE);
        bytes
    }

    #[test]
    fn desmume_footer_is_122_bytes_and_unwraps_to_the_padded_save() {
        assert_eq!(DESMUME_FOOTER_SIZE, 122);
        let save = vec![0x5Au8; 512 * 1024];
        let wrapped = desmume_fixture(&save);
        let (container, inner) = unwrap_save_container(&wrapped).expect("dsv");
        assert_eq!(container.kind(), SaveContainerKind::DesmumeFooter);
        assert_eq!(inner, save);
        assert!(container.warnings().is_empty());
        let mut edited = inner.clone();
        edited[0] = 0x01;
        let output = container.wrap(&edited).unwrap();
        assert_eq!(output[0], 0x01);
        assert_eq!(output[1..], wrapped[1..]);
    }

    #[test]
    fn desmume_footer_with_a_wrong_padded_size_warns() {
        let mut wrapped = desmume_fixture(&[0u8; 8192]);
        let offset = 8192 + DESMUME_NOTICE.len() + 4;
        wrapped[offset..offset + 4].copy_from_slice(&4096u32.to_le_bytes());
        let (container, _) = unwrap_save_container(&wrapped).expect("dsv");
        assert!(container.warnings()[0].contains("4096-byte save"));
    }

    #[test]
    fn a_bare_footer_or_a_bad_cookie_is_not_a_container() {
        let bare = desmume_fixture(&[]);
        assert!(unwrap_save_container(&bare).is_none());
        let mut wrapped = desmume_fixture(&[0u8; 512]);
        let end = wrapped.len();
        wrapped[end - 1] = b'?';
        assert!(unwrap_save_container(&wrapped).is_none());
    }

    #[test]
    fn dexdrive_and_vgs_headers_unwrap_to_a_raw_memory_card() {
        for (magic, header, kind) in [
            (
                DEXDRIVE_MAGIC,
                DEXDRIVE_HEADER_SIZE,
                SaveContainerKind::DexDrive,
            ),
            (
                VGS_MAGIC,
                VGS_HEADER_SIZE,
                SaveContainerKind::VirtualGameStation,
            ),
        ] {
            let mut wrapped = vec![0u8; header];
            wrapped[..magic.len()].copy_from_slice(magic);
            let mut card = vec![0u8; MEMORY_CARD_SIZE];
            card[..2].copy_from_slice(b"MC");
            wrapped.extend_from_slice(&card);
            let (container, inner) = unwrap_save_container(&wrapped).expect("card wrapper");
            assert_eq!(container.kind(), kind);
            assert_eq!(inner, card);
            assert_eq!(container.wrap(&inner).unwrap(), wrapped);

            wrapped.push(0);
            assert!(unwrap_save_container(&wrapped).is_none());
        }
    }

    #[test]
    fn gsv_keeps_trailing_bytes_after_the_save() {
        let mut wrapped = vec![0u8; GSV_HEADER_SIZE];
        wrapped[GSV_FOOTER_OFFSET..GSV_HEADER_SIZE].copy_from_slice(GSV_FOOTER);
        wrapped.extend_from_slice(&[0x11; GSV_SAVE_SIZE]);
        wrapped.extend_from_slice(b"tail");
        let (container, inner) = unwrap_save_container(&wrapped).expect("gsv");
        assert_eq!(container.kind(), SaveContainerKind::GameSharkSpSnapshot);
        assert_eq!(inner.len(), GSV_SAVE_SIZE);
        assert_eq!(container.wrap(&inner).unwrap(), wrapped);
    }

    #[test]
    fn a_short_gsv_holds_the_size_of_its_save_type() {
        let snapshot = |type_code: u8, payload: usize| {
            let mut wrapped = vec![0u8; GSV_HEADER_SIZE];
            wrapped[GSV_TYPE_OFFSET] = type_code;
            wrapped[GSV_FOOTER_OFFSET..].copy_from_slice(GSV_FOOTER);
            wrapped.resize(GSV_HEADER_SIZE + payload, 0x22);
            wrapped
        };
        for (type_code, size) in [(2, 0x8000), (3, 0x200), (4, 0x2000), (5, 0x10000)] {
            let wrapped = snapshot(type_code, size);
            let (container, inner) = unwrap_save_container(&wrapped).expect("gsv");
            assert_eq!(inner, vec![0x22; size]);
            assert_eq!(container.wrap(&inner).unwrap(), wrapped);
            assert!(unwrap_save_container(&snapshot(type_code, size - 1)).is_none());
        }
        assert!(unwrap_save_container(&snapshot(0, 0x8000)).is_none());
    }

    #[test]
    fn a_gsv_reverses_only_eeprom_blocks() {
        for (type_code, size, first_blocks) in [
            (2, 0x8000, *b"ABCDEFGHIJKLMNOP"),
            (3, 0x200, *b"HGFEDCBAPONMLKJI"),
            (4, 0x2000, *b"HGFEDCBAPONMLKJI"),
        ] {
            let mut wrapped = vec![0u8; GSV_HEADER_SIZE + size];
            wrapped[GSV_TYPE_OFFSET] = type_code;
            wrapped[GSV_FOOTER_OFFSET..GSV_HEADER_SIZE].copy_from_slice(GSV_FOOTER);
            wrapped[GSV_HEADER_SIZE..][..16].copy_from_slice(b"ABCDEFGHIJKLMNOP");
            let (container, mut inner) = unwrap_save_container(&wrapped).expect("gsv");
            assert_eq!(inner[..16], first_blocks);
            assert_eq!(container.wrap(&inner).unwrap(), wrapped);

            let edited = inner.iter().position(|&byte| byte == b'A').unwrap();
            inner[edited] = b'!';
            wrapped[GSV_HEADER_SIZE] = b'!';
            assert_eq!(container.wrap(&inner).unwrap(), wrapped);
        }
    }

    #[test]
    fn wrap_rejects_a_resized_save() {
        let wrapped = desmume_fixture(&[0u8; 512]);
        let (container, _) = unwrap_save_container(&wrapped).expect("dsv");
        assert!(container.wrap(&[0u8; 256]).is_err());
    }

    const VMP_KNOWN_SIGNATURE: [u8; 20] = [
        0x51, 0xde, 0x97, 0xa9, 0xb9, 0xb1, 0x81, 0x2d, 0x01, 0x64, 0xd4, 0x3b, 0x24, 0xd6, 0x5a,
        0xe9, 0xbc, 0x78, 0x43, 0x32,
    ];

    fn vmp_fixture(signed: bool) -> Vec<u8> {
        let mut bytes = vec![0u8; VMP_HEADER_SIZE + MEMORY_CARD_SIZE];
        bytes[..4].copy_from_slice(VMP_MAGIC);
        bytes[4] = 0x80;
        for (index, byte) in bytes[VMP_SEED_OFFSET..][..PS1_SIGNATURE_SIZE]
            .iter_mut()
            .enumerate()
        {
            *byte = index as u8;
        }
        bytes[VMP_HEADER_SIZE..][..2].copy_from_slice(b"MC");
        if signed {
            bytes[VMP_SIGNATURE_OFFSET..][..PS1_SIGNATURE_SIZE]
                .copy_from_slice(&VMP_KNOWN_SIGNATURE);
        }
        bytes
    }

    fn psv_fixture(blocks: usize) -> Vec<u8> {
        let payload_len = blocks * MEMORY_CARD_BLOCK_SIZE;
        let mut bytes = vec![0u8; PSV_HEADER_SIZE + payload_len];
        bytes[..4].copy_from_slice(PSV_MAGIC);
        bytes[PSV_SAVE_TYPE_OFFSET..][..4].copy_from_slice(&PSV_SAVE_TYPE_PS1.to_le_bytes());
        bytes[PSV_SAVE_SIZE_OFFSET..][..4].copy_from_slice(&(payload_len as u32).to_le_bytes());
        bytes[PSV_PRODUCT_OFFSET..][..PSV_PRODUCT_SIZE].copy_from_slice(b"BASLUS-00213TEKKEN-2");
        bytes[PSV_HEADER_SIZE..][..2].copy_from_slice(b"SC");
        bytes
    }

    #[test]
    fn vmp_signature_matches_an_independently_computed_hmac() {
        let wrapped = vmp_fixture(true);
        let (container, inner) = unwrap_save_container(&wrapped).expect("vmp");
        assert_eq!(container.kind(), SaveContainerKind::PspVmp);
        assert!(
            container.warnings().is_empty(),
            "{:?}",
            container.warnings()
        );
        assert_eq!(container.wrap(&inner).unwrap(), wrapped);
    }

    #[test]
    fn vmp_edit_is_re_signed_and_a_bad_signature_warns() {
        let wrapped = vmp_fixture(true);
        let (container, mut inner) = unwrap_save_container(&wrapped).expect("vmp");
        inner[0x2000] = 0x42;
        let output = container.wrap(&inner).unwrap();
        assert_eq!(output[VMP_HEADER_SIZE + 0x2000], 0x42);
        assert_ne!(
            output[VMP_SIGNATURE_OFFSET..][..PS1_SIGNATURE_SIZE],
            VMP_KNOWN_SIGNATURE
        );
        let (_, reopened) = unwrap_save_container(&output).expect("re-signed vmp");
        assert_eq!(reopened, inner);
        let (resigned, _) = unwrap_save_container(&output).expect("re-signed vmp");
        assert!(resigned.warnings().is_empty());
        let (unsigned, _) = unwrap_save_container(&vmp_fixture(false)).expect("vmp");
        assert!(unsigned.warnings()[0].contains("signature"));
    }

    #[test]
    fn psv_shows_a_card_and_writes_only_the_save_blocks_back() {
        for blocks in [1usize, 3] {
            let wrapped = psv_fixture(blocks);
            let (container, card) = unwrap_save_container(&wrapped).expect("psv");
            assert_eq!(container.kind(), SaveContainerKind::Ps3Psv);
            assert_eq!(card.len(), MEMORY_CARD_SIZE);
            assert_eq!(&card[..2], b"MC");
            assert_eq!(
                &card[MEMORY_CARD_FRAME_SIZE..][..4],
                &[0x51, 0, 0, 0],
                "{blocks} blocks"
            );
            assert_eq!(
                card[MEMORY_CARD_FRAME_SIZE + 0xa..][..20],
                *b"BASLUS-00213TEKKEN-2"
            );
            let last_frame = blocks * MEMORY_CARD_FRAME_SIZE;
            assert_eq!(card[last_frame + 8..][..2], [0xff, 0xff]);
            assert_eq!(&card[MEMORY_CARD_BLOCK_SIZE..][..2], b"SC");

            let mut edited = card.clone();
            edited[MEMORY_CARD_BLOCK_SIZE + 0x100] = 0x7f;
            edited[MEMORY_CARD_BLOCK_SIZE * (blocks + 1)] = 0x99;
            let output = container.wrap(&edited).unwrap();
            assert_eq!(output.len(), wrapped.len());
            assert_eq!(output[PSV_HEADER_SIZE + 0x100], 0x7f);
            assert_eq!(output[PSV_HEADER_SIZE..][..2], *b"SC");
            let (reopened, reopened_card) = unwrap_save_container(&output).expect("re-signed psv");
            assert!(reopened.warnings().is_empty());
            assert_eq!(
                reopened_card[MEMORY_CARD_BLOCK_SIZE..][..blocks * MEMORY_CARD_BLOCK_SIZE],
                edited[MEMORY_CARD_BLOCK_SIZE..][..blocks * MEMORY_CARD_BLOCK_SIZE]
            );
        }
    }

    #[test]
    fn psv_raw_save_is_the_synthesized_128_kib_card() {
        use crate::schema::{GameDefinition, SchemaSaveHandler};
        use crate::{SaveDetectionInput, SaveGameRegistry};
        use std::collections::BTreeMap;

        let game = GameDefinition::new(
            "ps1-demo".into(),
            "PS1".into(),
            "playstation".into(),
            MEMORY_CARD_SIZE,
        );
        let registry = SaveGameRegistry {
            handlers: Vec::new(),
        }
        .with_handler(SchemaSaveHandler::new(game, BTreeMap::new()).unwrap());
        let identity = registry.definitions().remove(0).identity;
        let wrapped = psv_fixture(2);
        let input = SaveDetectionInput {
            bytes: wrapped.clone(),
            selected_game: Some("ps1-demo".into()),
            rom_sha1: None,
        };
        let raw = registry.raw_save(&input, &identity).unwrap();
        let (_, card) = unwrap_save_container(&wrapped).expect("psv");
        assert_eq!(raw.len(), MEMORY_CARD_SIZE);
        assert!(wrapped.len() < MEMORY_CARD_SIZE);
        assert_eq!(raw, card);
    }

    #[test]
    fn psv_that_is_not_a_ps1_save_is_not_a_container() {
        let mut ps2 = psv_fixture(1);
        ps2[PSV_SAVE_TYPE_OFFSET] = 2;
        assert!(unwrap_save_container(&ps2).is_none());
        let mut ragged = psv_fixture(1);
        ragged.push(0);
        assert!(unwrap_save_container(&ragged).is_none());
    }

    /// A `.sps` whose header states `stated` bytes of `save`, then `tail`.
    fn shark_port_fixture(save: &[u8], stated: usize, tail: &[u8]) -> Vec<u8> {
        let mut bytes = (SHARK_PORT_MAGIC.len() as u32).to_le_bytes().to_vec();
        bytes.extend_from_slice(SHARK_PORT_MAGIC);
        bytes.extend_from_slice(&[0; 16]);
        bytes.extend_from_slice(&((SHARK_PORT_INFO_SIZE + stated) as u32).to_le_bytes());
        bytes.extend_from_slice(&[0; SHARK_PORT_INFO_SIZE]);
        bytes.extend_from_slice(save);
        bytes.extend_from_slice(tail);
        bytes
    }

    #[test]
    fn a_shark_port_checksum_never_overwrites_the_rest_of_a_save() {
        let save: Vec<u8> = (0..0x20000u32).map(|index| (index % 251) as u8).collect();
        let first = save.len() / 2;
        let wrapped = shark_port_fixture(&save, first, &[]);
        let (container, mut inner) = unwrap_save_container(&wrapped).expect("sps");
        assert!(inner == save[..first]);
        let warning = &container.warnings()[0];
        assert!(warning.contains("65536 more bytes"), "{warning}");
        inner[0] ^= 1;
        let mut expected = wrapped.clone();
        let save_start = wrapped.len() - save.len();
        expected[save_start] ^= 1;
        assert!(container.wrap(&inner).unwrap() == expected);
    }

    #[test]
    fn a_shark_port_checksum_at_its_place_is_repaired() {
        let save = vec![7u8; 0x10000];
        let payload = [&[0; SHARK_PORT_INFO_SIZE][..], &save].concat();
        let right = shark_port_checksum(&payload).to_le_bytes();
        let more = [&right[..], b"more"].concat();
        // A wrong checksum that ends the file, and a right one with bytes after it.
        for (tail, warnings) in [(vec![0xff; 4], 1), (more, 0)] {
            let wrapped = shark_port_fixture(&save, save.len(), &tail);
            let (container, inner) = unwrap_save_container(&wrapped).expect("sps");
            assert_eq!(container.warnings().len(), warnings);
            let output = container.wrap(&inner).unwrap();
            let checksum = wrapped.len() - tail.len();
            assert_eq!(output[checksum..checksum + 4], right);
            assert_eq!(output[checksum + 4..], wrapped[checksum + 4..]);
        }
    }
}
