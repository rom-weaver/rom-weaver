//! Converts a persistent save from one emulator or flashcart layout to another.
//!
//! Every conversion goes through the raw save bytes. A new wrapper is built from public layouts or
//! copied from a template file. Converting back with the original as template returns its bytes.

use serde::{Deserialize, Serialize};
use tracing::{debug, trace};
#[cfg(feature = "typescript-types")]
use ts_rs::TS;

use super::container::{
    SaveContainer, SaveContainerKind, build_desmume_dsv, build_dexdrive_card, build_psp_vmp,
    build_shark_port_save, build_vgs_card, is_damaged_container, is_vmu_image,
    unwrap_save_container,
};
use super::convert_cards::{
    gamecube_saves, ps2_card, ps2_directories, ps2_exports, saturn_backup_ram, source_damaged,
    source_unsupported, split_ps1_card,
};
use super::formats::MEMORY_CARD_MAGIC as PS2_CARD_MAGIC;
use super::n64_convert::{self, N64File};
use super::player::{self, SaveSystem};
use rom_weaver_core::{Result, RomWeaverError, ValidationCodeError};

/// Largest raw save a conversion may pad to. It equals the save editor's input limit.
pub const MAX_CONVERTED_SAVE_SIZE: usize = 128 * 1024 * 1024;

/// How much of a ROM [`SaveConvertOptions::rom`] needs.
pub const SAVE_ROM_HEADER_SIZE: usize = 0x200;

/// An erased EEPROM or flash cell, which emulators also use for unused save bytes.
pub const DEFAULT_SAVE_FILL: u8 = 0xff;

const PS1_CARD_SIZE: usize = 128 * 1024;
const PS1_CARD_MAGIC: &[u8] = b"MC";
const GBA_FLASH_64K: usize = 64 * 1024;
const GBA_SRAM_32K: usize = 32 * 1024;
const GBA_FLASH_128K: usize = 128 * 1024;

/// A layout [`convert_save`] can write.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum SaveLayout {
    /// The save chip's bytes alone (`.sav`, `.srm`, `.mcr`).
    Raw,
    /// DeSmuME `.dsv`.
    Dsv,
    /// GameShark SP / SharkPort export.
    Sps,
    /// GameShark SP snapshot.
    Gsv,
    /// DexDrive PlayStation memory card.
    Gme,
    /// Virtual Game Station PlayStation memory card.
    Vgs,
    /// PSP PlayStation memory card.
    Vmp,
    /// Mupen64Plus-Next (RetroArch) combined save.
    N64Srm,
    /// One file per Nintendo 64 save device.
    N64Files,
    /// One `.mcs` per save of a PlayStation memory card.
    Mcs,
    /// One signed PS3 `.psv` per save of a PlayStation memory card.
    Psv,
    /// PlayStation 2 memory card with ECC.
    Ps2,
    /// One `.psu` per save of a PlayStation 2 memory card.
    Psu,
    /// One `.gci` per save of a GameCube memory card.
    Gci,
    /// The Sega Saturn's 32 KiB internal backup RAM.
    #[serde(rename = "saturn-32k")]
    SaturnPacked,
    /// The same RAM as a 64 KiB dump of its 16-bit bus.
    #[serde(rename = "saturn-64k")]
    SaturnBus,
    /// The file the RetroArch core of [`SaveConvertOptions::system`] reads.
    Retroarch,
}

impl SaveLayout {
    pub const ALL: [Self; 17] = [
        Self::Raw,
        Self::Dsv,
        Self::Sps,
        Self::Gsv,
        Self::Gme,
        Self::Vgs,
        Self::Vmp,
        Self::N64Srm,
        Self::N64Files,
        Self::Mcs,
        Self::Psv,
        Self::Ps2,
        Self::Psu,
        Self::Gci,
        Self::SaturnPacked,
        Self::SaturnBus,
        Self::Retroarch,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            Self::Raw => "raw",
            Self::Dsv => "dsv",
            Self::Sps => "sps",
            Self::Gsv => "gsv",
            Self::Gme => "gme",
            Self::Vgs => "vgs",
            Self::Vmp => "vmp",
            Self::N64Srm => "n64-srm",
            Self::N64Files => "n64-files",
            Self::Mcs => "mcs",
            Self::Psv => "psv",
            Self::Ps2 => "ps2",
            Self::Psu => "psu",
            Self::Gci => "gci",
            Self::SaturnPacked => "saturn-32k",
            Self::SaturnBus => "saturn-64k",
            Self::Retroarch => "retroarch",
        }
    }

    pub const fn display_name(self) -> &'static str {
        match self {
            Self::Raw => "raw save",
            Self::Dsv => "DeSmuME save (.dsv)",
            Self::Sps => "GameShark SP save (.sps)",
            Self::Gsv => "GameShark SP snapshot (.gsv)",
            Self::Gme => "DexDrive memory card (.gme)",
            Self::Vgs => "Virtual Game Station memory card (.mem)",
            Self::Vmp => "PSP PlayStation memory card (.vmp)",
            Self::N64Srm => "Mupen64Plus combined save (.srm)",
            Self::N64Files => "separate Nintendo 64 saves (.eep, .sra, .fla, .mpk)",
            Self::Mcs => "PlayStation single saves (.mcs)",
            Self::Psv => "PS3 PlayStation saves (.psv)",
            Self::Ps2 => "PlayStation 2 memory card (.ps2)",
            Self::Psu => "PlayStation 2 save exports (.psu)",
            Self::Gci => "GameCube saves (.gci)",
            Self::SaturnPacked => "Saturn backup RAM, 32 KiB",
            Self::SaturnBus => "Saturn backup RAM, 64 KiB bus dump",
            Self::Retroarch => "RetroArch core save",
        }
    }

    const fn container_kind(self) -> Option<SaveContainerKind> {
        match self {
            Self::Dsv => Some(SaveContainerKind::DesmumeFooter),
            Self::Sps => Some(SaveContainerKind::SharkPortSave),
            Self::Gsv => Some(SaveContainerKind::GameSharkSpSnapshot),
            Self::Gme => Some(SaveContainerKind::DexDrive),
            Self::Vgs => Some(SaveContainerKind::VirtualGameStation),
            Self::Vmp => Some(SaveContainerKind::PspVmp),
            _ => None,
        }
    }

    const fn is_n64(self) -> bool {
        matches!(self, Self::N64Srm | Self::N64Files)
    }

    /// Whether one conversion can write several files, one per save or save device.
    pub const fn writes_several_files(self) -> bool {
        matches!(
            self,
            Self::N64Files | Self::Mcs | Self::Psv | Self::Psu | Self::Gci | Self::Retroarch
        )
    }

    /// Whether the output is the save chip's bytes, alone or in a wrapper, so a size applies.
    const fn takes_size(self) -> bool {
        matches!(self, Self::Raw) || self.container_kind().is_some()
    }

    const fn takes_template(self, system: Option<SaveSystem>) -> bool {
        match (self, system) {
            (Self::N64Srm | Self::Ps2, _) => true,
            (Self::Retroarch, Some(system)) => system.takes_template(),
            _ => self.container_kind().is_some(),
        }
    }
}

/// One source file. The name's extension tells the Nintendo 64 devices apart.
#[derive(Clone, Copy, Debug)]
pub struct SaveConvertInput<'a> {
    pub name: &'a str,
    pub bytes: &'a [u8],
}

#[derive(Clone, Copy, Debug)]
pub struct SaveConvertOptions<'a> {
    pub target: SaveLayout,
    /// Size of the raw save inside the output, for a target chip or flashcart.
    pub size: Option<usize>,
    /// Byte that padding is made of.
    pub fill: u8,
    /// Lets `size` cut bytes that hold data.
    pub truncate: bool,
    /// Reverses each 32-bit word of a raw save, or of Nintendo 64 SRAM and FlashRAM.
    pub swap_words: bool,
    /// Writes one file per Controller Pak instead of the four-pak Mupen64Plus file.
    pub split_paks: bool,
    /// A file in the target layout whose wrapper, or other Nintendo 64 devices, are kept.
    pub template: Option<&'a [u8]>,
    /// The start of the ROM, [`SAVE_ROM_HEADER_SIZE`] bytes. A new `.sps` names the game it belongs
    /// to, and a Genesis ROM says how its save chip is wired.
    pub rom: Option<&'a [u8]>,
    /// The system whose core reads the output, for [`SaveLayout::Retroarch`] only.
    pub system: Option<SaveSystem>,
}

impl SaveConvertOptions<'_> {
    pub fn new(target: SaveLayout) -> Self {
        Self {
            target,
            size: None,
            fill: DEFAULT_SAVE_FILL,
            truncate: false,
            swap_words: false,
            split_paks: false,
            template: None,
            rom: None,
            system: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ConvertedSave {
    /// What follows the output's base name, such as `.sav` or `-2.mpk`.
    pub suffix: String,
    pub bytes: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SaveConversion {
    /// The recognized source layout, for reports.
    pub source: String,
    /// At least one file. See [`SaveLayout::writes_several_files`].
    pub outputs: Vec<ConvertedSave>,
    pub warnings: Vec<String>,
}

/// Converts `inputs` to `options.target`. Only a Nintendo 64 output takes several inputs.
pub fn convert_save(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
) -> Result<SaveConversion> {
    check_options(options)?;
    let conversion = match (options.target, options.system) {
        (SaveLayout::Retroarch, Some(system)) => player::convert(inputs, options, system)?,
        (SaveLayout::Retroarch, None) => {
            return Err(convert_error(
                "save_convert_system_required",
                "a RetroArch save differs between systems, so this target needs the system",
            ));
        }
        (SaveLayout::N64Srm | SaveLayout::N64Files, _) => convert_n64(inputs, options)?,
        (target, _) if target.takes_size() => convert_single(inputs, options)?,
        _ => convert_card(inputs, options)?,
    };
    debug!(
        source = conversion.source,
        target = options.target.id(),
        outputs = conversion.outputs.len(),
        "converted a save"
    );
    Ok(conversion)
}

/// Rejects an option the target would ignore, so a conversion never silently skips a request.
fn check_options(options: &SaveConvertOptions<'_>) -> Result<()> {
    let target = options.target;
    let unused = [
        (options.size.is_some() && !target.takes_size(), "size"),
        (options.truncate && options.size.is_none(), "truncate"),
        (
            options.swap_words
                && !(target.is_n64()
                    || target == SaveLayout::Raw
                    || options.system == Some(SaveSystem::N64)),
            "swap_words",
        ),
        (
            options.split_paks && target != SaveLayout::N64Files,
            "split_paks",
        ),
        (
            options.template.is_some() && !target.takes_template(options.system),
            "template",
        ),
        (
            options.rom.is_some()
                && target != SaveLayout::Sps
                && options.system != Some(SaveSystem::Genesis),
            "rom",
        ),
        (
            options.system.is_some() && target != SaveLayout::Retroarch,
            "system",
        ),
    ]
    .into_iter()
    .find_map(|(unused, name)| unused.then_some(name));
    match unused {
        Some("truncate") => Err(convert_error(
            "save_convert_option_unused",
            "truncate only applies with a size",
        )),
        Some(name) => Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_option_unused")
                .with_message("this option does not apply to the target layout")
                .with_field("option", name)
                .with_field("target", target.id()),
        )),
        None => Ok(()),
    }
}

fn convert_n64(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
) -> Result<SaveConversion> {
    let files = n64_convert::unwrap_inputs(inputs)?;
    let inputs: Vec<SaveConvertInput<'_>> = files
        .iter()
        .map(|(name, bytes)| SaveConvertInput { name, bytes })
        .collect();
    let (source, combined) = n64_convert::combine(&inputs, options.template, options.swap_words)?;
    let outputs = if options.target == SaveLayout::N64Srm {
        vec![ConvertedSave {
            suffix: ".srm".into(),
            bytes: combined,
        }]
    } else {
        n64_convert::split(&combined, options.split_paks)?
            .into_iter()
            .map(|N64File { suffix, bytes }| ConvertedSave { suffix, bytes })
            .collect()
    };
    Ok(SaveConversion {
        source,
        outputs,
        warnings: Vec::new(),
    })
}

fn one_input<'a, 'b>(inputs: &'a [SaveConvertInput<'b>]) -> Result<&'a SaveConvertInput<'b>> {
    match inputs {
        [input] => Ok(input),
        _ => Err(convert_error(
            "save_convert_input_count",
            "this target takes exactly one save file",
        )),
    }
}

/// Conversions between memory cards and the saves on them.
fn convert_card(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
) -> Result<SaveConversion> {
    let input = one_input(inputs)?;
    let (source, outputs, warnings) = match options.target {
        SaveLayout::Ps2 | SaveLayout::Psu => {
            let source = ps2_directories(input.bytes)?;
            let outputs = if options.target == SaveLayout::Psu {
                ps2_exports(&source.directories)?
            } else {
                ps2_card(input.bytes, &source.directories, options.template)?
            };
            (source.name, outputs, source.warnings)
        }
        SaveLayout::Gci => return gamecube_saves(input),
        target => {
            let source = RawSource::read(input)?;
            let mut warnings = source.warnings;
            let outputs = match target {
                SaveLayout::SaturnPacked => saturn_backup_ram(input, source.bytes, false)?,
                SaveLayout::SaturnBus => saturn_backup_ram(input, source.bytes, true)?,
                target => {
                    check_ps1_card(&source.bytes)?;
                    // One save in, one save out, so nothing about the card matters.
                    warnings.retain(|warning| warning != PS1_SINGLE_SAVE_WARNING);
                    split_ps1_card(&source.bytes, target, &mut warnings)?
                }
            };
            (source.name, outputs, warnings)
        }
    };
    Ok(SaveConversion {
        source,
        outputs,
        warnings,
    })
}

const PS1_SINGLE_SAVE_WARNING: &str =
    "the file holds one save, so the memory card holds that save in block 1 and nothing else";

fn convert_single(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
) -> Result<SaveConversion> {
    let input = one_input(inputs)?;
    let mut source = RawSource::read(input)?;
    if n64_convert::is_combined(&source.bytes) {
        return Err(convert_error(
            "save_convert_source_unsupported",
            "a Mupen64Plus combined save holds several devices; convert it to n64-files first",
        ));
    }
    let keeps_clock =
        options.target == SaveLayout::Raw && options.size.is_none() && !options.swap_words;
    if source.kind == Some(SaveContainerKind::ClockRecord) && keeps_clock {
        source.bytes = input.bytes.to_vec();
        source.warnings.clear();
    }
    let mut warnings = source.warnings;
    let mut raw = source.bytes;
    if options.swap_words {
        n64_convert::swap_save_words(&mut raw)?;
    }
    if let Some(size) = options.size {
        resize(&mut raw, size, options, &mut warnings)?;
    }
    let bytes = wrap(raw, options, &mut warnings)?;
    let extension = match options.target.container_kind() {
        Some(kind) => kind.file_extensions()[0].to_string(),
        None => source.extension,
    };
    Ok(SaveConversion {
        source: source.name,
        outputs: vec![ConvertedSave {
            suffix: format!(".{extension}"),
            bytes,
        }],
        warnings,
    })
}

/// Refuses a console memory card that no wrapper reader opened, which is not a save chip's bytes.
fn refuse_whole_card(bytes: &[u8]) -> Result<()> {
    // Matched by format, because PlayStation 2 cards come in several sizes.
    let message = if bytes.starts_with(PS2_CARD_MAGIC) {
        "a PlayStation 2 memory card holds the files of many games, so it has no raw form"
    } else if is_vmu_image(bytes) {
        "a Dreamcast VMU image holds the files of many games, so it has no raw form"
    } else {
        return Ok(());
    };
    Err(convert_error("save_convert_source_unsupported", message))
}

/// The save chip's bytes from one source file.
pub(super) struct RawSource {
    pub(super) name: String,
    /// The wrapper the bytes came out of.
    pub(super) kind: Option<SaveContainerKind>,
    pub(super) bytes: Vec<u8>,
    /// Extension of these bytes as a raw file.
    extension: String,
    pub(super) warnings: Vec<String>,
}

impl RawSource {
    pub(super) fn read(input: &SaveConvertInput<'_>) -> Result<Self> {
        if input.bytes.is_empty() {
            return Err(convert_error(
                "save_convert_empty",
                "the save file is empty",
            ));
        }
        let Some((container, bytes)) = unwrap_save_container(input.bytes) else {
            if is_damaged_container(input.bytes) {
                // The editor opens only the games it knows in a sound PlayStation 2 file.
                ps2_directories(input.bytes).map_err(|_| source_damaged())?;
                return Err(convert_error(
                    "save_convert_source_unsupported",
                    "a PlayStation 2 save is a folder of files, so it has no raw form; choose ps2, psu, or retroarch",
                ));
            }
            refuse_whole_card(input.bytes)?;
            return Ok(Self {
                name: SaveLayout::Raw.display_name().into(),
                kind: None,
                bytes: input.bytes.to_vec(),
                extension: raw_extension(input.name),
                warnings: Vec::new(),
            });
        };
        let mut warnings = container.warnings().to_vec();
        let raw_extension = raw_extension(input.name);
        let extension = match container.kind() {
            SaveContainerKind::SharkPortSave
            | SaveContainerKind::GameSharkSpSnapshot
            | SaveContainerKind::DesmumeFooter
            | SaveContainerKind::ActionReplayDs
            | SaveContainerKind::NoCashGba => "sav",
            // The file has a raw save's name already.
            SaveContainerKind::RetroArchCompressed => raw_extension.as_str(),
            SaveContainerKind::ClockRecord => {
                warnings.push(
                    "the real-time clock record at the end of the save was left out, because the target has no place for it"
                        .into(),
                );
                raw_extension.as_str()
            }
            SaveContainerKind::N64DexDrive => "mpk",
            SaveContainerKind::GameCubeGameShark | SaveContainerKind::GameCubeMaxDrive => "gci",
            SaveContainerKind::DexDrive
            | SaveContainerKind::VirtualGameStation
            | SaveContainerKind::PspVmp => "mcr",
            SaveContainerKind::Ps1SingleSave | SaveContainerKind::Ps1ActionReplay => {
                warnings.push(PS1_SINGLE_SAVE_WARNING.into());
                "mcr"
            }
            SaveContainerKind::Ps3Psv if container.holds_whole_save() => {
                warnings.push(PS1_SINGLE_SAVE_WARNING.into());
                "mcr"
            }
            // The editor opens one game's file of these. The rest of the card would be lost.
            SaveContainerKind::Ps3Psv
            | SaveContainerKind::DreamcastVmu
            | SaveContainerKind::DreamcastDci
            | SaveContainerKind::Ps2MemoryCard
            | SaveContainerKind::Ps2Psu
            | SaveContainerKind::Ps2ActionReplayMax
            | SaveContainerKind::Ps2CodeBreaker
            | SaveContainerKind::Ps2SharkPort => {
                return Err(source_unsupported(container.kind()));
            }
        };
        Ok(Self {
            name: container.kind().display_name().into(),
            kind: Some(container.kind()),
            bytes,
            extension: extension.into(),
            warnings,
        })
    }
}

/// A raw source keeps its own extension, such as `.srm` or `.sra`.
pub(super) fn raw_extension(name: &str) -> String {
    name.rsplit_once('.')
        .map(|(_, extension)| extension.to_ascii_lowercase())
        .filter(|extension| super::RAW_SAVE_FILE_EXTENSIONS.contains(&extension.as_str()))
        .unwrap_or_else(|| "sav".into())
}

/// Pads or trims the raw save to `size`. Trimming only drops an unused tail, unless the caller
/// allows it to cut data.
fn resize(
    raw: &mut Vec<u8>,
    size: usize,
    options: &SaveConvertOptions<'_>,
    warnings: &mut Vec<String>,
) -> Result<()> {
    if size == 0 || size > MAX_CONVERTED_SAVE_SIZE {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_size_invalid")
                .with_message("the save size must be from 1 byte to 128 MiB")
                .with_field("size", size),
        ));
    }
    if size < raw.len() {
        let cut = raw.len() - size;
        match raw[size..].iter().find(|byte| **byte != raw[size]) {
            None if matches!(raw[size], 0x00 | 0xff) => {
                trace!(cut, fill = raw[size], "trimmed an unused save tail");
                if raw[size] != options.fill {
                    warnings.push(format!(
                        "the {cut} bytes trimmed were all 0x{:02x}; pad with that byte to restore \
                         the original file",
                        raw[size]
                    ));
                }
            }
            _ if options.truncate => {
                warnings.push(format!("{cut} bytes at the end of the save were cut"));
            }
            _ => {
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new("save_convert_data_loss")
                        .with_message(
                            "the bytes past the new size hold data; allow truncation to cut them",
                        )
                        .with_field("save_size", raw.len())
                        .with_field("size", size),
                ));
            }
        }
    }
    raw.resize(size, options.fill);
    Ok(())
}

fn wrap(
    mut raw: Vec<u8>,
    options: &SaveConvertOptions<'_>,
    warnings: &mut Vec<String>,
) -> Result<Vec<u8>> {
    let target = options.target;
    let Some(kind) = target.container_kind() else {
        return Ok(raw);
    };
    match target {
        SaveLayout::Gme | SaveLayout::Vgs | SaveLayout::Vmp => check_ps1_card(&raw)?,
        // A template sets the size its `.sps` takes.
        SaveLayout::Sps if options.template.is_none() => fit_gba_flash(&mut raw, warnings)?,
        _ => {}
    }
    if let Some(template) = options.template {
        return wrap_in_template(raw, kind, template, warnings);
    }
    match target {
        SaveLayout::Dsv => build_desmume_dsv(&raw),
        SaveLayout::Sps => match options.rom {
            Some(rom) => build_shark_port_save(&raw, rom),
            None => Err(convert_error(
                "save_convert_rom_required",
                "a new .sps names its game, so it needs the Game Boy Advance ROM or a template .sps",
            )),
        },
        SaveLayout::Gme => Ok(build_dexdrive_card(&raw)),
        SaveLayout::Vgs => Ok(build_vgs_card(&raw)),
        SaveLayout::Vmp => Ok(build_psp_vmp(&raw)),
        // The 0x430-byte header holds fields with no public description.
        _ => Err(convert_error(
            "save_convert_template_required",
            "a .gsv header can only be copied, so this target needs a template .gsv of the same game",
        )),
    }
}

fn wrap_in_template(
    mut raw: Vec<u8>,
    kind: SaveContainerKind,
    template: &[u8],
    warnings: &mut Vec<String>,
) -> Result<Vec<u8>> {
    let container: Option<SaveContainer> = unwrap_save_container(template)
        .map(|(container, _)| container)
        .filter(|container| container.kind() == kind);
    let Some(container) = container else {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_template_invalid")
                .with_message("the template is not a file of the target layout")
                .with_field("target", kind.id()),
        ));
    };
    let expected = container.inner_len();
    // Most `.sps` files hold 32 KiB SRAM in 64 KiB.
    if kind == SaveContainerKind::SharkPortSave
        && raw.len() == GBA_SRAM_32K
        && expected == GBA_FLASH_64K
    {
        fit_gba_flash(&mut raw, warnings)?;
    }
    if raw.len() != expected {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_size_mismatch")
                .with_message("the save does not fit the template; set the size it expects")
                .with_field("save_size", raw.len())
                .with_field("expected_size", expected),
        ));
    }
    container.wrap(&raw)
}

pub(super) fn check_ps1_card(raw: &[u8]) -> Result<()> {
    if raw.len() == PS1_CARD_SIZE && raw.starts_with(PS1_CARD_MAGIC) {
        return Ok(());
    }
    Err(RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_convert_not_ps1_card")
            .with_message("this target needs a 128 KiB PlayStation memory card")
            .with_field("save_size", raw.len()),
    ))
}

/// VBA-M imports `.sps` saves of 64 KiB and up. It writes 32 KiB SRAM as 64 KiB itself.
fn fit_gba_flash(raw: &mut Vec<u8>, warnings: &mut Vec<String>) -> Result<()> {
    match raw.len() {
        GBA_FLASH_64K | GBA_FLASH_128K => Ok(()),
        GBA_SRAM_32K => {
            raw.resize(GBA_FLASH_64K, DEFAULT_SAVE_FILL);
            warnings.push("the 32 KiB save was padded to 64 KiB for the .sps".into());
            Ok(())
        }
        size => Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_size_unsupported")
                .with_message("a .sps holds a 32, 64, or 128 KiB Game Boy Advance save")
                .with_field("save_size", size),
        )),
    }
}

pub(super) fn convert_error(code: &'static str, message: &'static str) -> RomWeaverError {
    RomWeaverError::ValidationCode(ValidationCodeError::new(code).with_message(message))
}
