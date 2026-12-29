//! Joins separate Nintendo 64 device saves into the Mupen64Plus-Next combined save, and splits it.

use tracing::trace;

use super::container::{SaveContainerKind, is_damaged_container, unwrap_save_container};
use super::convert::{SaveConvertInput, SaveLayout, convert_error};
use super::convert_cards::{source_damaged, source_unsupported};
use super::formats::MUPEN64PLUS_COMBINED_SIZE;
use super::n64_container::{
    EEPROM_REGION, FLASH_OFFSET, FLASH_SIZE, PAK_COUNT, PAK_SET_SIZE, PAK_SIZE, PAKS_OFFSET,
    SRAM_OFFSET, SRAM_SIZE, WORD, swap_words,
};
use super::schema::is_controller_pak;
use crate::{Result, RomWeaverError, ValidationCodeError};

/// What Mupen64Plus fills an unused EEPROM, SRAM, or FlashRAM with (`format_eeprom`, `format_sram`,
/// and `format_flashram` in <https://github.com/mupen64plus/mupen64plus-core>).
const BLANK: u8 = 0xff;
const EEPROM_4K: usize = 512;

pub(super) struct N64File {
    pub(super) suffix: String,
    pub(super) bytes: Vec<u8>,
}

/// The device one separate file belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum N64Part {
    Eeprom,
    Sram,
    Flash,
    /// This many Controller Paks back to back.
    Paks(usize),
}

pub(super) fn is_combined(bytes: &[u8]) -> bool {
    bytes.len() == MUPEN64PLUS_COMBINED_SIZE
}

/// Reverses each 32-bit word of a whole raw save.
pub(super) fn swap_save_words(bytes: &mut [u8]) -> Result<()> {
    if !bytes.len().is_multiple_of(WORD) {
        return Err(convert_error(
            "save_convert_swap_size",
            "swapping words needs a save size that is a multiple of 4 bytes",
        ));
    }
    swap_words(bytes);
    Ok(())
}

/// The inputs' names and bytes, without a DexDrive header or RetroArch's compression.
pub(super) fn unwrap_inputs(inputs: &[SaveConvertInput<'_>]) -> Result<Vec<(String, Vec<u8>)>> {
    inputs
        .iter()
        .map(|input| match unwrap_save_container(input.bytes) {
            Some((container, bytes)) => match container.kind() {
                SaveContainerKind::RetroArchCompressed => Ok((input.name.into(), bytes)),
                // The header names no device, and the bytes are always one Controller Pak.
                SaveContainerKind::N64DexDrive => Ok((format!("{}.mpk", input.name), bytes)),
                kind => Err(source_unsupported(kind)),
            },
            None if is_damaged_container(input.bytes) => Err(source_damaged()),
            None => Ok((input.name.into(), input.bytes.to_vec())),
        })
        .collect()
}

/// Whether a separate file is the SRAM or FlashRAM, whose words emulators may store reversed.
pub(super) fn is_sram_or_flash(name: &str, bytes: &[u8]) -> bool {
    matches!(
        classify(&SaveConvertInput { name, bytes }),
        Ok(N64Part::Sram | N64Part::Flash)
    )
}

/// The combined save of `inputs`: one combined file, or the separate files of one game. Devices with
/// no file keep the template's bytes, or are blank. Returns the source's description too.
pub(super) fn combine(
    inputs: &[SaveConvertInput<'_>],
    template: Option<&[u8]>,
    swap: bool,
) -> Result<(String, Vec<u8>)> {
    if let [input] = inputs
        && is_combined(input.bytes)
    {
        if template.is_some() {
            return Err(convert_error(
                "save_convert_template_invalid",
                "a combined save already holds every device, so it takes no template",
            ));
        }
        let mut combined = input.bytes.to_vec();
        if swap {
            swap_words(&mut combined[SRAM_OFFSET..]);
        }
        return Ok((SaveLayout::N64Srm.display_name().into(), combined));
    }
    let mut combined = combined_to_fill(template)?;
    if inputs.is_empty() {
        return Err(convert_error(
            "save_convert_input_count",
            "this target needs at least one save file",
        ));
    }
    let mut parts = classify_all(inputs)?;
    let mut names: Vec<_> = parts.iter().map(|(_, part, _)| part.name()).collect();
    // A pak whose name has its number goes there, and the others fill the slots that are left.
    parts.sort_by_key(|(_, _, slot)| slot.is_none());
    let mut paks = [false; PAK_COUNT];
    let mut filled = Vec::new();
    for (input, part, slot) in parts {
        let Some(place) = free_place(part, slot, &paks, &filled) else {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("save_convert_input_duplicate")
                    .with_message("two files hold the same Nintendo 64 device")
                    .with_field("file", input.name),
            ));
        };
        if let N64Part::Paks(count) = part {
            paks[place..place + count].fill(true);
        }
        filled.push(part);
        let region = write_part(&mut combined, part, place, input.bytes);
        if swap && matches!(part, N64Part::Sram | N64Part::Flash) {
            swap_words(region);
        }
    }
    names.dedup();
    Ok((format!("Nintendo 64 {}", names.join(", ")), combined))
}

/// The first pak slot that holds `part`, or 0 for another device. `None` when it is taken.
fn free_place(
    part: N64Part,
    slot: Option<usize>,
    paks: &[bool; PAK_COUNT],
    filled: &[N64Part],
) -> Option<usize> {
    match part {
        N64Part::Paks(count) => (0..=PAK_COUNT - count).find(|start| {
            slot.is_none_or(|slot| slot == *start) && !paks[*start..start + count].contains(&true)
        }),
        _ => (!filled.contains(&part)).then_some(0),
    }
}

/// The combined save that separate files are put into: the template, or one with every device blank.
fn combined_to_fill(template: Option<&[u8]>) -> Result<Vec<u8>> {
    let template = template.map(|bytes| match unwrap_save_container(bytes) {
        Some((container, inner)) if container.kind() == SaveContainerKind::RetroArchCompressed => {
            inner
        }
        _ => bytes.to_vec(),
    });
    match template {
        None => Ok(blank_combined()),
        Some(template) if is_combined(&template) => Ok(template),
        Some(_) => Err(convert_error(
            "save_convert_template_invalid",
            "the template is not a 296,960-byte Mupen64Plus combined save",
        )),
    }
}

/// Each file with the device it holds and, for one pak, the slot that its name gives.
fn classify_all<'a, 'b>(
    inputs: &'a [SaveConvertInput<'b>],
) -> Result<Vec<(&'a SaveConvertInput<'b>, N64Part, Option<usize>)>> {
    let mut parts = Vec::new();
    for input in inputs {
        let part = classify(input)?;
        let slot = match part {
            N64Part::Paks(1) => pak_slot(input.name),
            _ => None,
        };
        trace!(
            name = input.name,
            ?part,
            ?slot,
            "classified an N64 save file"
        );
        parts.push((input, part, slot));
    }
    Ok(parts)
}

impl N64Part {
    fn name(self) -> &'static str {
        match self {
            Self::Eeprom => "EEPROM",
            Self::Sram => "SRAM",
            Self::Flash => "FlashRAM",
            Self::Paks(_) => "Controller Pak",
        }
    }
}

/// The slot that `split` put in a pak's name: `game-3.mpk` is the third.
fn pak_slot(name: &str) -> Option<usize> {
    let (stem, _) = name.rsplit_once('.')?;
    let (_, number) = stem.rsplit_once('-')?;
    let number: usize = number.parse().ok()?;
    (1..=PAK_COUNT).contains(&number).then(|| number - 1)
}

/// The extension names the device. Any other extension falls back to the size and pak checksum.
fn classify(input: &SaveConvertInput<'_>) -> Result<N64Part> {
    let size = input.bytes.len();
    let extension = input
        .name
        .rsplit_once('.')
        .map(|(_, extension)| extension.to_ascii_lowercase())
        .unwrap_or_default();
    let holds_paks = input.bytes.chunks_exact(PAK_SIZE).any(is_controller_pak);
    let part = match (extension.as_str(), size) {
        ("eep", EEPROM_4K | EEPROM_REGION) => Some(N64Part::Eeprom),
        ("sra", SRAM_SIZE) => Some(N64Part::Sram),
        ("fla", FLASH_SIZE) => Some(N64Part::Flash),
        ("mpk", PAK_SIZE | PAK_SET_SIZE) => Some(N64Part::Paks(size / PAK_SIZE)),
        ("eep" | "sra" | "fla" | "mpk", _) => None,
        (_, PAK_SIZE | PAK_SET_SIZE) if holds_paks => Some(N64Part::Paks(size / PAK_SIZE)),
        (_, EEPROM_4K | EEPROM_REGION) => Some(N64Part::Eeprom),
        (_, SRAM_SIZE) => Some(N64Part::Sram),
        (_, FLASH_SIZE) => Some(N64Part::Flash),
        _ => None,
    };
    part.ok_or_else(|| {
        RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_not_n64")
                .with_message("the file is not a Nintendo 64 save of a known size")
                .with_field("file", input.name)
                .with_field("save_size", size),
        )
    })
}

/// Puts one file's bytes in its device's region and returns that region.
fn write_part<'a>(combined: &'a mut [u8], part: N64Part, pak: usize, bytes: &[u8]) -> &'a mut [u8] {
    let (offset, region) = match part {
        N64Part::Eeprom => (0, EEPROM_REGION),
        N64Part::Sram => (SRAM_OFFSET, SRAM_SIZE),
        N64Part::Flash => (FLASH_OFFSET, FLASH_SIZE),
        N64Part::Paks(_) => (PAKS_OFFSET + pak * PAK_SIZE, bytes.len()),
    };
    let region = &mut combined[offset..offset + region];
    region.fill(BLANK);
    region[..bytes.len()].copy_from_slice(bytes);
    region
}

/// One file per device that differs from a blank one, so [`combine`] rebuilds the same bytes.
pub(super) fn split(combined: &[u8], split_paks: bool) -> Result<Vec<N64File>> {
    let mut files = Vec::new();
    let mut push = |suffix: String, bytes: &[u8], blank: &[u8]| {
        if bytes == blank {
            trace!(suffix, "skipped a blank N64 device");
        } else {
            files.push(N64File {
                suffix,
                bytes: bytes.to_vec(),
            });
        }
    };
    let blank = blank_combined();
    let mut region = |suffix: String, start: usize, size: usize| {
        let range = start..start + size;
        push(suffix, &combined[range.clone()], &blank[range]);
    };
    region(".eep".into(), 0, EEPROM_REGION);
    if split_paks {
        for pak in 0..PAK_COUNT {
            region(
                format!("-{}.mpk", pak + 1),
                PAKS_OFFSET + pak * PAK_SIZE,
                PAK_SIZE,
            );
        }
    } else {
        region(".mpk".into(), PAKS_OFFSET, PAK_SET_SIZE);
    }
    region(".sra".into(), SRAM_OFFSET, SRAM_SIZE);
    region(".fla".into(), FLASH_OFFSET, FLASH_SIZE);
    if files.is_empty() {
        return Err(convert_error(
            "save_convert_blank",
            "every device in this save is blank, so there is nothing to write",
        ));
    }
    Ok(files)
}

/// A combined save as Mupen64Plus-Next creates it for a new game (`format_saved_memory` in
/// <https://github.com/libretro/mupen64plus-libretro-nx/blob/develop/libretro/libretro.c>).
fn blank_combined() -> Vec<u8> {
    let mut combined = vec![BLANK; MUPEN64PLUS_COMBINED_SIZE];
    for pak in combined[PAKS_OFFSET..SRAM_OFFSET].chunks_exact_mut(PAK_SIZE) {
        format_pak(pak);
    }
    combined
}

/// `format_mempak` in
/// <https://github.com/mupen64plus/mupen64plus-core/blob/master/src/device/controllers/paks/mempak.c>,
/// with a zero serial where Mupen64Plus writes a random one.
fn format_pak(pak: &mut [u8]) {
    const PAGE: usize = 0x100;
    const ID_BLOCK: usize = 0x20;
    const ID_COPIES: [usize; 4] = [0x20, 0x60, 0x80, 0xc0];
    const DEVICE_AND_BANKS: [u8; 4] = [0x00, 0x01, 0x01, 0x00];
    const FIRST_DATA_PAGE: usize = 5;
    const FREE_PAGE: [u8; 2] = [0x00, 0x03];

    pak.fill(0);
    let mut id = [0u8; ID_BLOCK];
    id[24..28].copy_from_slice(&DEVICE_AND_BANKS);
    let sum = id.chunks_exact(2).fold(0u16, |sum, word| {
        sum.wrapping_add(u16::from_be_bytes([word[0], word[1]]))
    });
    id[28..30].copy_from_slice(&sum.to_be_bytes());
    id[30..32].copy_from_slice(&0xfff2u16.wrapping_sub(sum).to_be_bytes());
    for offset in ID_COPIES {
        pak[offset..offset + ID_BLOCK].copy_from_slice(&id);
    }
    let mut index = [0u8; PAGE];
    for entry in index[FIRST_DATA_PAGE * 2..].chunks_exact_mut(2) {
        entry.copy_from_slice(&FREE_PAGE);
    }
    index[1] = index[FIRST_DATA_PAGE * 2..]
        .iter()
        .fold(0u8, |sum, byte| sum.wrapping_add(*byte));
    pak[PAGE..2 * PAGE].copy_from_slice(&index);
    pak[2 * PAGE..3 * PAGE].copy_from_slice(&index);
}
