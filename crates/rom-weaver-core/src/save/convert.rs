//! Converts a persistent save from one emulator or flashcart layout to another.
//!
//! Every conversion goes through the raw save bytes. A new wrapper is built from public layouts, or
//! copied from a template file, so converting back with the original as template returns its bytes.

use serde::{Deserialize, Serialize};
use tracing::{debug, trace};
#[cfg(feature = "typescript-types")]
use ts_rs::TS;

use super::container::{
    SaveContainer, SaveContainerKind, build_desmume_dsv, build_dexdrive_card, build_psp_vmp,
    build_shark_port_save, build_vgs_card, unwrap_save_container,
};
use super::n64_convert::{self, N64File};
use crate::{Result, RomWeaverError, ValidationCodeError};

/// Largest raw save a conversion may pad to. It equals the save editor's input limit.
pub const MAX_CONVERTED_SAVE_SIZE: usize = 128 * 1024 * 1024;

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
}

impl SaveLayout {
    pub const ALL: [Self; 9] = [
        Self::Raw,
        Self::Dsv,
        Self::Sps,
        Self::Gsv,
        Self::Gme,
        Self::Vgs,
        Self::Vmp,
        Self::N64Srm,
        Self::N64Files,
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
            Self::Raw | Self::N64Srm | Self::N64Files => None,
        }
    }

    const fn is_n64(self) -> bool {
        matches!(self, Self::N64Srm | Self::N64Files)
    }

    const fn takes_template(self) -> bool {
        !matches!(self, Self::Raw | Self::N64Files)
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
    /// The start of the Game Boy Advance ROM. A new `.sps` names the game it belongs to.
    pub rom: Option<&'a [u8]>,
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
    /// At least one file; only [`SaveLayout::N64Files`] writes more than one.
    pub outputs: Vec<ConvertedSave>,
    pub warnings: Vec<String>,
}

/// Converts `inputs` to `options.target`. Only a Nintendo 64 target takes several inputs.
pub fn convert_save(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
) -> Result<SaveConversion> {
    check_options(options)?;
    let conversion = if options.target.is_n64() {
        convert_n64(inputs, options)?
    } else {
        convert_single(inputs, options)?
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
        (options.size.is_some() && target.is_n64(), "size"),
        (options.truncate && options.size.is_none(), "truncate"),
        (
            options.swap_words && !(target.is_n64() || target == SaveLayout::Raw),
            "swap_words",
        ),
        (
            options.split_paks && target != SaveLayout::N64Files,
            "split_paks",
        ),
        (
            options.template.is_some() && !target.takes_template(),
            "template",
        ),
        (options.rom.is_some() && target != SaveLayout::Sps, "rom"),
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
    let (source, combined) = n64_convert::combine(inputs, options.template, options.swap_words)?;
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

fn convert_single(
    inputs: &[SaveConvertInput<'_>],
    options: &SaveConvertOptions<'_>,
) -> Result<SaveConversion> {
    let [input] = inputs else {
        return Err(convert_error(
            "save_convert_input_count",
            "this target takes exactly one save file",
        ));
    };
    if n64_convert::is_combined(input.bytes) {
        return Err(convert_error(
            "save_convert_source_unsupported",
            "a Mupen64Plus combined save holds several devices; convert it to n64-files first",
        ));
    }
    let source = RawSource::read(input)?;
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

/// The save chip's bytes from one source file.
struct RawSource {
    name: String,
    bytes: Vec<u8>,
    /// Extension of these bytes as a raw file.
    extension: String,
    warnings: Vec<String>,
}

impl RawSource {
    fn read(input: &SaveConvertInput<'_>) -> Result<Self> {
        if input.bytes.is_empty() {
            return Err(convert_error(
                "save_convert_empty",
                "the save file is empty",
            ));
        }
        let Some((container, bytes)) = unwrap_save_container(input.bytes) else {
            return Ok(Self {
                name: SaveLayout::Raw.display_name().into(),
                bytes: input.bytes.to_vec(),
                extension: raw_extension(input.name),
                warnings: Vec::new(),
            });
        };
        let mut warnings = container.warnings().to_vec();
        let extension = match container.kind() {
            SaveContainerKind::SharkPortSave
            | SaveContainerKind::GameSharkSpSnapshot
            | SaveContainerKind::DesmumeFooter => "sav",
            SaveContainerKind::DexDrive
            | SaveContainerKind::VirtualGameStation
            | SaveContainerKind::PspVmp => "mcr",
            SaveContainerKind::Ps3Psv if container.holds_whole_save() => {
                warnings.push(
                    "the .psv holds one save, so the memory card holds that save in block 1 and \
                     nothing else"
                        .into(),
                );
                "mcr"
            }
            // The editor opens one game's file of these. The rest of the card would be lost.
            SaveContainerKind::Ps3Psv
            | SaveContainerKind::DreamcastVmu
            | SaveContainerKind::DreamcastDci
            | SaveContainerKind::Ps2MemoryCard
            | SaveContainerKind::Ps2Psu => {
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new("save_convert_source_unsupported")
                        .with_message("this save layout cannot be converted")
                        .with_field("source", container.kind().id()),
                ));
            }
        };
        Ok(Self {
            name: container.kind().display_name().into(),
            bytes,
            extension: extension.into(),
            warnings,
        })
    }
}

/// A raw source keeps its own extension, such as `.srm` or `.sra`.
fn raw_extension(name: &str) -> String {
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
        SaveLayout::Sps => fit_gba_flash(&mut raw, warnings)?,
        _ => {}
    }
    if let Some(template) = options.template {
        return wrap_in_template(&raw, kind, template);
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

fn wrap_in_template(raw: &[u8], kind: SaveContainerKind, template: &[u8]) -> Result<Vec<u8>> {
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
    if raw.len() != expected {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_size_mismatch")
                .with_message("the save does not fit the template; set the size it expects")
                .with_field("save_size", raw.len())
                .with_field("expected_size", expected),
        ));
    }
    container.wrap(raw)
}

fn check_ps1_card(raw: &[u8]) -> Result<()> {
    if raw.len() == PS1_CARD_SIZE && raw.starts_with(PS1_CARD_MAGIC) {
        return Ok(());
    }
    Err(RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_convert_not_ps1_card")
            .with_message("this target needs a 128 KiB PlayStation memory card")
            .with_field("save_size", raw.len()),
    ))
}

/// VBA-M imports `.sps` saves of 64 KiB and up, and writes 32 KiB SRAM as 64 KiB itself.
fn fit_gba_flash(raw: &mut Vec<u8>, warnings: &mut Vec<String>) -> Result<()> {
    match raw.len() {
        GBA_FLASH_64K | GBA_FLASH_128K => Ok(()),
        GBA_SRAM_32K => {
            raw.resize(GBA_FLASH_64K, DEFAULT_SAVE_FILL);
            warnings.push(
                "the 32 KiB save was padded to 64 KiB, the smallest size a .sps holds".into(),
            );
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
