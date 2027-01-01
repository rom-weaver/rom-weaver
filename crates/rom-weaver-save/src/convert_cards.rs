//! Conversions between a memory card and the saves on it: PlayStation, PlayStation 2, GameCube, and
//! the Sega Saturn's two backup RAM dumps.

use tracing::trace;

use super::container::{
    MEMORY_CARD_BLOCK_SIZE, MEMORY_CARD_FIRST_BLOCK, MEMORY_CARD_FRAME_SIZE,
    MEMORY_CARD_SAVE_BLOCKS,
};
use super::container::{SaveContainerKind, build_ps3_psv, unwrap_save_container};
use super::convert::{ConvertedSave, SaveConversion, SaveConvertInput, SaveLayout, convert_error};
use super::formats::{MEMORY_CARD_ECC_SIZE, is_backup_ram, is_gci, is_interleaved_backup_ram};
use super::ps2_archive::{self, write_psu};
use super::ps2_container::{self, Ps2Directory};
use super::ps2_writer::write_directories;
use super::{gamecube_card, raw_extension};
use rom_weaver_core::{Result, RomWeaverError, ValidationCodeError};

const PS1_LINK: usize = 8;
const PS1_PRODUCT: std::ops::Range<usize> = 0x0a..0x1e;

const GCI_NAME: std::ops::Range<usize> = 0x08..0x28;
const GCI_GAME_CODE: std::ops::Range<usize> = 0..4;

const SATURN_BUS_SIZE: usize = 64 * 1024;
/// The unused half of each word of a 16-bit dump, as Yabause writes it.
const SATURN_BUS_FILL: u8 = 0xff;

/// One save of a card: what names it, and its bytes in the target layout.
struct CardSave {
    label: String,
    bytes: Vec<u8>,
}

/// Names the outputs after their saves when there are several.
fn outputs(saves: Vec<CardSave>, extension: &str) -> Result<Vec<ConvertedSave>> {
    match saves.len() {
        0 => Err(convert_error(
            "save_convert_no_saves",
            "the memory card holds no readable save",
        )),
        1 => Ok(saves
            .into_iter()
            .map(|save| ConvertedSave {
                suffix: format!(".{extension}"),
                bytes: save.bytes,
            })
            .collect()),
        _ => {
            let mut used: Vec<String> = Vec::new();
            Ok(saves
                .into_iter()
                .map(|save| {
                    let label = unique_label(&save.label, &used);
                    used.push(label.clone());
                    ConvertedSave {
                        suffix: format!("-{label}.{extension}"),
                        bytes: save.bytes,
                    }
                })
                .collect())
        }
    }
}

/// `label` with only characters every file system takes, and a number when it is already taken.
/// Names that differ only by case count as taken, for file systems that ignore it.
fn unique_label(label: &str, used: &[String]) -> String {
    let safe: String = label
        .trim_matches(|character: char| character == '\0' || character == ' ')
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' {
                character
            } else {
                '_'
            }
        })
        .collect();
    let base = if safe.is_empty() { "save".into() } else { safe };
    let taken = |name: &str| used.iter().any(|other| other.eq_ignore_ascii_case(name));
    if !taken(&base) {
        return base;
    }
    (2..)
        .map(|number| format!("{base}-{number}"))
        .find(|name| !taken(name))
        .unwrap_or(base)
}

/// Tells the user about saves that a damaged card no longer holds whole.
fn damaged_chain_warning(damaged: usize, warnings: &mut Vec<String>) {
    match damaged {
        0 => {}
        1 => warnings
            .push("one save on the card has a damaged block chain, so it was left out".into()),
        _ => warnings.push(format!(
            "{damaged} saves on the card have damaged block chains, so they were left out"
        )),
    }
}

/// Each save of a 128 KiB PlayStation card as a `.mcs` or a signed `.psv`.
pub(super) fn split_ps1_card(
    card: &[u8],
    target: SaveLayout,
    warnings: &mut Vec<String>,
) -> Result<Vec<ConvertedSave>> {
    let starts = (1..=MEMORY_CARD_SAVE_BLOCKS)
        .filter(|block| card[block * MEMORY_CARD_FRAME_SIZE] == MEMORY_CARD_FIRST_BLOCK)
        .count();
    let saves: Vec<CardSave> = (1..=MEMORY_CARD_SAVE_BLOCKS)
        .filter_map(|block| ps1_save(card, block))
        .map(|(frame, data)| {
            let product = &frame[PS1_PRODUCT];
            CardSave {
                label: String::from_utf8_lossy(product).into_owned(),
                bytes: if target == SaveLayout::Psv {
                    build_ps3_psv(product, &data)
                } else {
                    [frame, &data].concat()
                },
            }
        })
        .collect();
    damaged_chain_warning(starts - saves.len(), warnings);
    outputs(
        saves,
        if target == SaveLayout::Psv {
            "psv"
        } else {
            "mcs"
        },
    )
}

/// The directory frame and the data of the save that starts in `block`.
fn ps1_save(card: &[u8], first: usize) -> Option<(&[u8], Vec<u8>)> {
    let frame = |block: usize| &card[block * MEMORY_CARD_FRAME_SIZE..][..MEMORY_CARD_FRAME_SIZE];
    if frame(first)[0] != MEMORY_CARD_FIRST_BLOCK {
        return None;
    }
    let mut data = Vec::new();
    let mut block = first;
    loop {
        data.extend_from_slice(&card[block * MEMORY_CARD_BLOCK_SIZE..][..MEMORY_CARD_BLOCK_SIZE]);
        let link = u16::from_le_bytes([frame(block)[PS1_LINK], frame(block)[PS1_LINK + 1]]);
        // A link is the next block counted from 0, and 0xffff ends the save.
        let next = usize::from(link).checked_add(1)?;
        if link == u16::MAX {
            return Some((frame(first), data));
        }
        if next > MEMORY_CARD_SAVE_BLOCKS
            || data.len() >= MEMORY_CARD_SAVE_BLOCKS * MEMORY_CARD_BLOCK_SIZE
        {
            trace!(first, link, "a PlayStation save has a damaged block chain");
            return None;
        }
        block = next;
    }
}

/// Every GameCube save of `input` as a `.gci`, and what the input was.
pub(super) fn gamecube_saves(input: &SaveConvertInput<'_>) -> Result<SaveConversion> {
    let mut warnings = Vec::new();
    let (name, files) = match unwrap_save_container(input.bytes) {
        Some((container, gci))
            if matches!(
                container.kind(),
                SaveContainerKind::GameCubeGameShark | SaveContainerKind::GameCubeMaxDrive
            ) =>
        {
            (container.kind().display_name().to_string(), vec![gci])
        }
        Some((container, _)) => return Err(source_unsupported(container.kind())),
        None if is_gci(input.bytes) => (
            SaveLayout::Gci.display_name().into(),
            vec![input.bytes.to_vec()],
        ),
        None => {
            let (files, damaged) = gamecube_card::read_files(input.bytes).ok_or_else(|| {
                convert_error(
                    "save_convert_not_gamecube",
                    "this target needs a GameCube save: a .gci, .gcs, or MaxDrive file, or a raw memory card",
                )
            })?;
            damaged_chain_warning(damaged, &mut warnings);
            let saves = files.iter().map(|file| file.read(input.bytes)).collect();
            ("GameCube memory card".to_string(), saves)
        }
    };
    let saves = files
        .into_iter()
        .map(|bytes| CardSave {
            label: format!(
                "{}-{}",
                String::from_utf8_lossy(&bytes[GCI_GAME_CODE]),
                String::from_utf8_lossy(&bytes[GCI_NAME]).trim_end_matches('\0')
            ),
            bytes,
        })
        .collect();
    Ok(SaveConversion {
        source: name,
        outputs: outputs(saves, "gci")?,
        warnings,
    })
}

/// The save directories of a PlayStation 2 file.
pub(super) struct Ps2Source {
    pub(super) name: String,
    pub(super) directories: Vec<Ps2Directory>,
    pub(super) warnings: Vec<String>,
}

/// The save directories of any PlayStation 2 layout, and what the input was.
pub(super) fn ps2_directories(input: &[u8]) -> Result<Ps2Source> {
    let bytes = input;
    let archive = ps2_archive::to_psu(bytes);
    let (name, bytes) = match &archive {
        Some((kind, psu)) => (kind.container_kind().display_name(), psu.as_slice()),
        None if ps2_container::is_memory_card(bytes) => {
            (SaveContainerKind::Ps2MemoryCard.display_name(), bytes)
        }
        None if bytes.starts_with(b"\0VSP") => ("PS3 PlayStation 2 save (.psv)", bytes),
        None => (SaveContainerKind::Ps2Psu.display_name(), bytes),
    };
    let directories = ps2_container::read_directories(bytes).ok_or_else(|| {
        if ps2_container::is_container(input) || ps2_archive::is_export(input) {
            return source_damaged();
        }
        convert_error(
            "save_convert_not_ps2",
            "this target needs a PlayStation 2 save: a memory card, .psu, .psv, .max, .cbs, .sps, or .xps",
        )
    })?;
    let read: usize = directories.iter().map(|save| save.files.len()).sum();
    let warnings = ps2_container::psv_file_count(bytes)
        .filter(|count| *count != read)
        .map(|count| format!("the .psv lists {count} files and only {read} could be read"))
        .into_iter()
        .collect();
    Ok(Ps2Source {
        name: name.into(),
        directories,
        warnings,
    })
}

pub(super) fn ps2_exports(directories: &[Ps2Directory]) -> Result<Vec<ConvertedSave>> {
    let saves = directories
        .iter()
        .map(|directory| CardSave {
            label: directory.entry.name.clone(),
            bytes: write_psu(directory),
        })
        .collect();
    outputs(saves, "psu")
}

/// A card with ECC holding `directories`. `source` itself when it already is one and nothing is
/// added to it.
pub(super) fn ps2_card(
    source: &[u8],
    directories: &[Ps2Directory],
    template: Option<&[u8]>,
) -> Result<Vec<ConvertedSave>> {
    let is_finished = template.is_none()
        && source.len() == MEMORY_CARD_ECC_SIZE
        && ps2_container::is_memory_card(source);
    let bytes = if is_finished {
        source.to_vec()
    } else {
        write_directories(template, directories)?
    };
    Ok(vec![ConvertedSave {
        suffix: ".ps2".into(),
        bytes,
    }])
}

/// The Saturn's internal backup RAM as its 32 KiB, or as the 64 KiB a 16-bit bus dump takes.
pub(super) fn saturn_backup_ram(
    input: &SaveConvertInput<'_>,
    bytes: Vec<u8>,
    bus: bool,
) -> Result<Vec<ConvertedSave>> {
    let is_bus = bytes.len() == SATURN_BUS_SIZE && is_interleaved_backup_ram(&bytes);
    // A cartridge's backup RAM opens the same way and is larger.
    if !is_bus && (bytes.len() != SATURN_BUS_SIZE / 2 || !is_backup_ram(&bytes)) {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_not_saturn")
                .with_message(
                    "this target needs the Sega Saturn's 32 or 64 KiB internal backup RAM",
                )
                .with_field("save_size", bytes.len()),
        ));
    }
    let bytes = match (is_bus, bus) {
        (true, false) => bytes.iter().skip(1).step_by(2).copied().collect(),
        (false, true) => bytes
            .iter()
            .flat_map(|byte| [SATURN_BUS_FILL, *byte])
            .collect(),
        _ => bytes,
    };
    Ok(vec![ConvertedSave {
        suffix: format!(".{}", raw_extension(input.name)),
        bytes,
    }])
}

pub(super) fn source_damaged() -> RomWeaverError {
    convert_error(
        "save_convert_source_damaged",
        "the save file is cut short or damaged, so the save inside it cannot be read",
    )
}

pub(super) fn source_unsupported(kind: SaveContainerKind) -> RomWeaverError {
    RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_convert_source_unsupported")
            .with_message("this save layout cannot be converted to the target")
            .with_field("source", kind.id()),
    )
}
