//! Nintendo 64 saves with several backup devices, or one in swapped byte order.
//! A game edits one window of such a file. The window writes the edited bytes back in place.

use std::ops::Range;

use tracing::trace;

use super::formats::MUPEN64PLUS_COMBINED_SIZE;
use super::schema::is_controller_pak;

// The libretro Mupen64Plus-Next `.srm` is its `save_memory_data` struct.
// It holds EEPROM (0x800), four Controller Paks, SRAM, then FlashRAM.
// https://github.com/libretro/mupen64plus-libretro-nx/blob/develop/libretro/libretro_memory.h
// Mupen64Plus' own `.mpk` is the four Controller Paks alone (`open_mpk_file` in
// https://github.com/mupen64plus/mupen64plus-core/blob/master/src/main/main.c).
pub(super) const EEPROM_REGION: usize = 0x800;
pub(super) const PAK_SIZE: usize = 0x8000;
pub(super) const PAK_COUNT: usize = 4;
pub(super) const SRAM_SIZE: usize = 0x8000;
pub(super) const FLASH_SIZE: usize = 0x20000;
pub(super) const PAK_SET_SIZE: usize = PAK_SIZE * PAK_COUNT;
pub(super) const PAKS_OFFSET: usize = EEPROM_REGION;
pub(super) const SRAM_OFFSET: usize = PAKS_OFFSET + PAK_SET_SIZE;
pub(super) const FLASH_OFFSET: usize = SRAM_OFFSET + SRAM_SIZE;
pub(super) const WORD: usize = 4;

pub(super) const PAK_SAVE_FORMAT: &str = "n64_controller_pak_32k";

/// The backup device a game saves to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum N64Device {
    Eeprom(usize),
    ControllerPak,
    Sram,
    Flash,
}

impl N64Device {
    /// The device from a game's save format and primary save size.
    /// `None` means no device uses that size.
    pub(super) fn of_game(save_format: &str, save_size: usize) -> Option<Self> {
        if save_format == PAK_SAVE_FORMAT {
            return Some(Self::ControllerPak);
        }
        match save_size {
            512 | 2048 => Some(Self::Eeprom(save_size)),
            SRAM_SIZE => Some(Self::Sram),
            FLASH_SIZE => Some(Self::Flash),
            _ => None,
        }
    }
}

/// The shape of a whole N64 save file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum N64Layout {
    /// Four Controller Paks back to back (Mupen64Plus `.mpk`).
    PakSet,
    /// EEPROM, four Controller Paks, SRAM and FlashRAM (libretro `.srm`).
    Combined,
    /// A 32 KiB file that may be SRAM with the bytes of every 32-bit word reversed.
    SwappableSram,
    /// A 128 KiB file that may be FlashRAM with the bytes of every 32-bit word reversed.
    SwappableFlash,
}

/// A byte range of the file a game reads and writes. A swapped window holds each 32-bit word
/// reversed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct N64Window {
    range: Range<usize>,
    swapped: bool,
}

impl N64Layout {
    pub(super) fn of(bytes: &[u8]) -> Option<Self> {
        let layout = match bytes.len() {
            MUPEN64PLUS_COMBINED_SIZE => Self::Combined,
            PAK_SET_SIZE if bytes.chunks_exact(PAK_SIZE).any(is_controller_pak) => Self::PakSet,
            SRAM_SIZE => Self::SwappableSram,
            FLASH_SIZE => Self::SwappableFlash,
            _ => return None,
        };
        trace!(?layout, size = bytes.len(), "recognized an N64 save layout");
        Some(layout)
    }

    pub(super) fn display_name(self) -> &'static str {
        match self {
            Self::PakSet => "Mupen64Plus Controller Pak set",
            Self::Combined => "Mupen64Plus combined save",
            Self::SwappableSram => "word-swapped SRAM",
            Self::SwappableFlash => "word-swapped FlashRAM",
        }
    }

    /// Whether the whole file is one device that the game MAY read without a window.
    pub(super) fn is_swappable(self) -> bool {
        matches!(self, Self::SwappableSram | Self::SwappableFlash)
    }

    /// Every window a game saving to `device` could use, in the order to try them. Emulators may
    /// store the SRAM and FlashRAM of a combined file with each 32-bit word reversed.
    pub(super) fn windows(self, device: N64Device) -> Vec<N64Window> {
        let plain = |range: Range<usize>| N64Window {
            range,
            swapped: false,
        };
        let plain_and_swapped = |range: Range<usize>| {
            vec![
                plain(range.clone()),
                N64Window {
                    range,
                    swapped: true,
                },
            ]
        };
        let swapped = |size: usize| {
            vec![N64Window {
                range: 0..size,
                swapped: true,
            }]
        };
        match (self, device) {
            (Self::SwappableSram, N64Device::Sram) => swapped(SRAM_SIZE),
            (Self::SwappableFlash, N64Device::Flash) => swapped(FLASH_SIZE),
            (Self::SwappableSram | Self::SwappableFlash, _) => Vec::new(),
            (Self::PakSet, N64Device::ControllerPak) => pak_windows(0),
            (Self::PakSet, _) => Vec::new(),
            (Self::Combined, N64Device::ControllerPak) => pak_windows(PAKS_OFFSET),
            (Self::Combined, N64Device::Eeprom(size)) => vec![plain(0..size)],
            (Self::Combined, N64Device::Sram) => plain_and_swapped(SRAM_OFFSET..FLASH_OFFSET),
            (Self::Combined, N64Device::Flash) => {
                plain_and_swapped(FLASH_OFFSET..FLASH_OFFSET + FLASH_SIZE)
            }
        }
    }

    /// Every window of every device, for detection without a chosen game.
    pub(super) fn all_windows(self) -> Vec<N64Window> {
        [
            N64Device::Eeprom(512),
            N64Device::Eeprom(2048),
            N64Device::ControllerPak,
            N64Device::Sram,
            N64Device::Flash,
        ]
        .into_iter()
        .flat_map(|device| self.windows(device))
        .collect()
    }
}

fn pak_windows(offset: usize) -> Vec<N64Window> {
    (0..PAK_COUNT)
        .map(|pak| N64Window {
            range: offset + pak * PAK_SIZE..offset + (pak + 1) * PAK_SIZE,
            swapped: false,
        })
        .collect()
}

pub(super) fn swap_words(bytes: &mut [u8]) {
    bytes.chunks_exact_mut(WORD).for_each(<[u8]>::reverse);
}

impl N64Window {
    /// The window's bytes in the game's own order.
    pub(super) fn read(&self, file: &[u8]) -> Vec<u8> {
        let mut bytes = file[self.range.clone()].to_vec();
        if self.swapped {
            swap_words(&mut bytes);
        }
        bytes
    }

    /// A copy of `file` with `edited` written into the window. Every other byte is unchanged.
    pub(super) fn write(&self, file: &[u8], edited: &[u8]) -> Vec<u8> {
        let mut bytes = edited.to_vec();
        if self.swapped {
            swap_words(&mut bytes);
        }
        let mut out = file.to_vec();
        out[self.range.clone()].copy_from_slice(&bytes);
        out
    }
}
