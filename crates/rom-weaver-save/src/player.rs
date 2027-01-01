//! Converts any save of a system to the exact file its RetroArch core reads. The web app's player
//! runs these cores.

use serde::{Deserialize, Serialize};
use tracing::debug;
#[cfg(feature = "typescript-types")]
use ts_rs::TS;

use super::SaveGameRegistry;
use super::container::SaveContainerKind;
use super::convert::{
    ConvertedSave, RawSource, SAVE_ROM_HEADER_SIZE, SaveConversion, SaveConvertInput,
    SaveConvertOptions, check_ps1_card, convert_error,
};
use super::convert_cards::{gamecube_saves, ps2_card, ps2_directories, saturn_backup_ram};
use super::n64_container::{FLASH_SIZE, SRAM_SIZE, swap_words};
use super::n64_convert::{self, is_combined};
use rom_weaver_core::{Result, RomWeaverError, ValidationCodeError};

/// A system whose RetroArch core [`super::SaveLayout::Retroarch`] can write for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum SaveSystem {
    Nes,
    Snes,
    Gb,
    Gba,
    Nds,
    N64,
    Psx,
    Ps2,
    Saturn,
    /// Sega Genesis, Mega Drive, and 32X.
    Genesis,
    /// Sega Master System and Game Gear.
    Sms,
    Gamecube,
    Pce,
    Vb,
    Ngp,
    Ws,
}

impl SaveSystem {
    pub const ALL: [Self; 16] = [
        Self::Nes,
        Self::Snes,
        Self::Gb,
        Self::Gba,
        Self::Nds,
        Self::N64,
        Self::Psx,
        Self::Ps2,
        Self::Saturn,
        Self::Genesis,
        Self::Sms,
        Self::Gamecube,
        Self::Pce,
        Self::Vb,
        Self::Ngp,
        Self::Ws,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            Self::Nes => "nes",
            Self::Snes => "snes",
            Self::Gb => "gb",
            Self::Gba => "gba",
            Self::Nds => "nds",
            Self::N64 => "n64",
            Self::Psx => "psx",
            Self::Ps2 => "ps2",
            Self::Saturn => "saturn",
            Self::Genesis => "genesis",
            Self::Sms => "sms",
            Self::Gamecube => "gamecube",
            Self::Pce => "pce",
            Self::Vb => "vb",
            Self::Ngp => "ngp",
            Self::Ws => "ws",
        }
    }

    pub const fn display_name(self) -> &'static str {
        match self {
            Self::Nes => "NES",
            Self::Snes => "Super Nintendo",
            Self::Gb => "Game Boy and Game Boy Color",
            Self::Gba => "Game Boy Advance",
            Self::Nds => "Nintendo DS",
            Self::N64 => "Nintendo 64",
            Self::Psx => "PlayStation",
            Self::Ps2 => "PlayStation 2",
            Self::Saturn => "Sega Saturn",
            Self::Genesis => "Sega Genesis, Mega Drive, and 32X",
            Self::Sms => "Sega Master System and Game Gear",
            Self::Gamecube => "Nintendo GameCube",
            Self::Pce => "PC Engine and TurboGrafx-16",
            Self::Vb => "Virtual Boy",
            Self::Ngp => "Neo Geo Pocket and Color",
            Self::Ws => "WonderSwan and WonderSwan Color",
        }
    }

    /// Whether a template of the core's own file can keep what the input does not hold.
    pub(super) const fn takes_template(self) -> bool {
        matches!(self, Self::N64 | Self::Ps2)
    }

    /// Whether a wrapper of this kind can hold a save of this system.
    fn accepts(self, kind: SaveContainerKind) -> bool {
        use SaveContainerKind as Kind;
        match kind {
            // These wrap a raw save of any system.
            Kind::RetroArchCompressed => true,
            Kind::SharkPortSave | Kind::GameSharkSpSnapshot => self == Self::Gba,
            Kind::NoCashGba => matches!(self, Self::Gba | Self::Nds),
            Kind::ClockRecord => matches!(self, Self::Gb | Self::Gba),
            Kind::DesmumeFooter | Kind::ActionReplayDs => self == Self::Nds,
            Kind::DexDrive
            | Kind::VirtualGameStation
            | Kind::Ps3Psv
            | Kind::PspVmp
            | Kind::Ps1SingleSave
            | Kind::Ps1ActionReplay => self == Self::Psx,
            Kind::N64DexDrive => self == Self::N64,
            Kind::GameCubeGameShark | Kind::GameCubeMaxDrive => self == Self::Gamecube,
            Kind::Ps2MemoryCard
            | Kind::Ps2Psu
            | Kind::Ps2ActionReplayMax
            | Kind::Ps2CodeBreaker
            | Kind::Ps2SharkPort => self == Self::Ps2,
            Kind::DreamcastVmu | Kind::DreamcastDci => false,
        }
    }
}

/// The Genesis ROM header's external RAM entry (`sram_init` in
/// <https://github.com/ekeeke/Genesis-Plus-GX/blob/master/core/cart_hw/sram.c>).
const GENESIS_CONSOLE: std::ops::Range<usize> = 0x100..0x110;
const GENESIS_PRODUCT: std::ops::Range<usize> = 0x180..0x190;
const GENESIS_RAM_MAGIC: std::ops::Range<usize> = 0x1b0..0x1b2;
const GENESIS_RAM_TYPE: usize = 0x1b2;
const GENESIS_RAM_START: usize = 0x1b4;
const GENESIS_RAM_END: usize = 0x1b8;
const GENESIS_RAM_LANES: u8 = 0x18;
const GENESIS_RAM_ODD: u8 = 0x18;
const GENESIS_RAM_EVEN: u8 = 0x10;
const GENESIS_SRAM_SIZE: usize = 0x1_0000;
const GENESIS_FILL: u8 = 0xff;

pub(super) fn convert(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
    system: SaveSystem,
) -> Result<SaveConversion> {
    debug!(
        system = system.id(),
        inputs = inputs.len(),
        "converting a save for a player core"
    );
    if system == SaveSystem::N64 {
        return convert_n64(inputs, options);
    }
    let [input] = inputs else {
        return Err(convert_error(
            "save_convert_input_count",
            "this target takes exactly one save file",
        ));
    };
    match system {
        SaveSystem::Ps2 => {
            let source = ps2_directories(input.bytes)?;
            return Ok(SaveConversion {
                source: source.name,
                outputs: ps2_card(input.bytes, &source.directories, options.template)?,
                warnings: source.warnings,
            });
        }
        SaveSystem::Gamecube => return gamecube_saves(input),
        _ => {}
    }
    let source = RawSource::read(input)?;
    if let Some(kind) = source.kind
        && !system.accepts(kind)
    {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_system_mismatch")
                .with_message("this save layout belongs to another system")
                .with_field("source", kind.id())
                .with_field("system", system.id()),
        ));
    }
    let mut warnings = source.warnings;
    let output = |bytes: Vec<u8>, suffix: &str| {
        vec![ConvertedSave {
            suffix: suffix.into(),
            bytes,
        }]
    };
    let outputs = match system {
        SaveSystem::Psx => {
            check_ps1_card(&source.bytes)?;
            output(source.bytes, ".srm")
        }
        SaveSystem::Saturn => {
            let named = SaveConvertInput {
                name: "save.srm",
                ..*input
            };
            saturn_backup_ram(&named, source.bytes, true)?
        }
        SaveSystem::Genesis => output(
            genesis_sram(source.bytes, options.rom, &mut warnings)?,
            ".srm",
        ),
        SaveSystem::Ngp => {
            check_ngp_flash(&source.bytes)?;
            output(source.bytes, ".flash")
        }
        SaveSystem::Nds => output(source.bytes, ".sav"),
        _ => output(source.bytes, ".srm"),
    };
    Ok(SaveConversion {
        source: source.name,
        outputs,
        warnings,
    })
}

/// Mupen64Plus-Next keeps SRAM and FlashRAM with each 32-bit word reversed, while flashcarts and
/// the console keep them in the game's order. A game the catalog recognizes settles which it is.
fn convert_n64(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
) -> Result<SaveConversion> {
    let files = n64_convert::unwrap_inputs(inputs)?;
    let mut warnings = Vec::new();
    let mut ordered = Vec::new();
    let registry = SaveGameRegistry::default();
    for (name, mut bytes) in files {
        let is_word_ordered = matches!(bytes.len(), SRAM_SIZE | FLASH_SIZE)
            && n64_convert::is_sram_or_flash(&name, &bytes);
        if is_word_ordered && !options.swap_words && !is_combined(&bytes) {
            match registry.is_n64_console_order(&bytes) {
                Some(true) => swap_words(&mut bytes),
                Some(false) => {}
                None => warnings.push(format!(
                    "the byte order of {name} could not be told from its data; if the game finds no save, convert it with the words swapped"
                )),
            }
        }
        ordered.push((name, bytes));
    }
    let inputs: Vec<SaveConvertInput<'_>> = ordered
        .iter()
        .map(|(name, bytes)| SaveConvertInput { name, bytes })
        .collect();
    let (source, combined) = n64_convert::combine(&inputs, options.template, options.swap_words)?;
    Ok(SaveConversion {
        source,
        outputs: vec![ConvertedSave {
            suffix: ".srm".into(),
            bytes: combined,
        }],
        warnings,
    })
}

/// Genesis Plus GX indexes save RAM by address, so a chip on one byte lane takes every second byte.
/// Some emulators and flashcarts store such a chip's bytes back to back.
fn genesis_sram(save: Vec<u8>, rom: Option<&[u8]>, warnings: &mut Vec<String>) -> Result<Vec<u8>> {
    if save.len() > GENESIS_SRAM_SIZE {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_size_unsupported")
                .with_message("a Genesis save holds 64 KiB at most")
                .with_field("save_size", save.len()),
        ));
    }
    let Some(rom) = rom else {
        warnings.push(
            "without the ROM, the save's byte layout was not checked; a save with its bytes back to back needs it"
                .into(),
        );
        return Ok(save);
    };
    let (lane, chip_size) = match genesis_chip(rom) {
        GenesisChip::OneLane { lane, size } => (lane, size),
        GenesisChip::BothLanes => return Ok(save),
        GenesisChip::Unknown => {
            warnings.push(
                "the ROM's header does not say how its save chip is wired, so the save's byte layout was not checked"
                    .into(),
            );
            return Ok(save);
        }
    };
    // Bytes of the unused lane of an address-indexed dump all hold one value.
    let unused = save.iter().skip(1 - lane).step_by(2);
    let first = save.get(1 - lane);
    let is_indexed = unused.clone().all(|byte| Some(byte) == first);
    if is_indexed {
        return Ok(save);
    }
    // Some emulators pad a packed save to a larger file.
    let is_packed = save.len() >= chip_size
        && matches!(save[chip_size..], [] | [0x00, ..] | [GENESIS_FILL, ..])
        && save[chip_size..]
            .iter()
            .all(|byte| *byte == save[chip_size]);
    if !is_packed {
        warnings.push(format!(
            "the {}-byte save fits neither layout of the ROM's {chip_size}-byte save chip, so its bytes were kept",
            save.len()
        ));
        return Ok(save);
    }
    debug!(
        lane,
        chip_size, "spread a packed Genesis save over its byte lane"
    );
    Ok(save[..chip_size]
        .iter()
        .flat_map(|byte| {
            if lane == 1 {
                [GENESIS_FILL, *byte]
            } else {
                [*byte, GENESIS_FILL]
            }
        })
        .collect())
}

/// How a cartridge wires its save chip.
enum GenesisChip {
    /// Every second byte: lane 0 is the even addresses and lane 1 the odd ones.
    OneLane {
        lane: usize,
        size: usize,
    },
    BothLanes,
    Unknown,
}

/// The product codes and chip sizes of games whose header lacks the save RAM or has it wrong. All use
/// the odd addresses (`sram_init`).
const GENESIS_KNOWN_CHIPS: [(&[u8], usize); 4] = [
    (b"T-26013", 0x2000),
    (b"T-50086", 0x2000),
    (b"T-50286", 0x2000),
    (b"ACLD007", 0x800),
];

fn genesis_chip(rom: &[u8]) -> GenesisChip {
    let Some(header) = rom.get(..SAVE_ROM_HEADER_SIZE) else {
        return GenesisChip::Unknown;
    };
    let holds = |range: std::ops::Range<usize>, text: &[u8]| {
        header[range].windows(text.len()).any(|part| part == text)
    };
    if !holds(GENESIS_CONSOLE, b"SEGA") {
        return GenesisChip::Unknown;
    }
    let known = GENESIS_KNOWN_CHIPS
        .iter()
        .find(|(product, _)| holds(GENESIS_PRODUCT, product));
    if let Some((_, size)) = known {
        return GenesisChip::OneLane {
            lane: 1,
            size: *size,
        };
    }
    if header[GENESIS_RAM_MAGIC] != *b"RA" {
        return GenesisChip::Unknown;
    }
    let lane = match header[GENESIS_RAM_TYPE] & GENESIS_RAM_LANES {
        GENESIS_RAM_ODD => 1,
        GENESIS_RAM_EVEN => 0,
        _ => return GenesisChip::BothLanes,
    };
    let address = |offset: usize| {
        header[offset..offset + 4]
            .iter()
            .fold(0usize, |value, byte| value << 8 | usize::from(*byte))
    };
    let start = address(GENESIS_RAM_START) & !1;
    let end = address(GENESIS_RAM_END) | 1;
    match end.checked_sub(start) {
        Some(span) if span < GENESIS_SRAM_SIZE => GenesisChip::OneLane {
            lane,
            size: span.div_ceil(2),
        },
        _ => GenesisChip::Unknown,
    }
}

/// Beetle NGP / NeoPop `.flash` / `.ngf` header (`mednafen/ngp/flash.c`).
const NGP_FLASH_ID: u16 = 0x0053;
const NGP_FLASH_HEADER_BYTES: usize = 8;
/// `FlashFileBlockHeader`: 4-byte `start_address`, 2-byte `data_length`, 2-byte struct padding.
const NGP_FLASH_BLOCK_HEADER_BYTES: usize = 8;
const NGP_FLASH_MAX_BLOCKS: usize = 256;

fn check_ngp_flash(bytes: &[u8]) -> Result<()> {
    let invalid = || {
        RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_not_ngp_flash")
                .with_message("not a Neo Geo Pocket flash save (.flash or .ngf)"),
        )
    };
    if bytes.len() < NGP_FLASH_HEADER_BYTES {
        return Err(invalid());
    }
    let id = u16::from_le_bytes([bytes[0], bytes[1]]);
    let blocks = usize::from(u16::from_le_bytes([bytes[2], bytes[3]]));
    let total = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
    if id != NGP_FLASH_ID || blocks > NGP_FLASH_MAX_BLOCKS || total != bytes.len() {
        return Err(invalid());
    }
    let mut cursor = NGP_FLASH_HEADER_BYTES;
    for _ in 0..blocks {
        let Some(header) = bytes.get(cursor..cursor + NGP_FLASH_BLOCK_HEADER_BYTES) else {
            return Err(invalid());
        };
        let data_len = usize::from(u16::from_le_bytes([header[4], header[5]]));
        cursor = cursor
            .checked_add(NGP_FLASH_BLOCK_HEADER_BYTES)
            .and_then(|next| next.checked_add(data_len))
            .ok_or_else(invalid)?;
    }
    if cursor != bytes.len() {
        return Err(invalid());
    }
    Ok(())
}
