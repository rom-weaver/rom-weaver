//! Wrappers that put a header, or a trailer, around a save and carry no checksum.
//!
//! PlayStation single saves follow `OpenSingleSave` and `SaveSingleSave` in
//! <https://github.com/ShendoXT/memcardrex/blob/master/MemcardRex.Core/ps1card.cs>. The Action Replay
//! DS layouts follow `BackupDevice::import_duc` in
//! <https://github.com/TASEmulators/desmume/blob/master/desmume/src/mc.cpp>. The GameCube layouts follow
//! <https://github.com/dolphin-emu/dolphin/blob/master/Source/Core/Core/HW/GCMemcard/GCMemcardUtils.cpp>.

use std::ops::Range;

use tracing::{debug, trace};

use super::{DEXDRIVE_MAGIC, MEMORY_CARD_BLOCK_SIZE, SaveContainer, SaveContainerKind};
use crate::save::formats::{BLOCK_SIZE, HEADER_SIZE, directory_entry_fits};
use crate::save::n64_container::{PAK_SET_SIZE, PAK_SIZE};

/// The card directory frame a `.mcs` starts with.
const PS1_DIRECTORY_FRAME_SIZE: usize = 0x80;
const PS1_DIRECTORY_SIZE: Range<usize> = 4..8;
const PS1_DIRECTORY_PRODUCT: usize = 0x0a;
/// First block of a save, in use.
const PS1_DIRECTORY_FIRST_BLOCK: &[u8] = &[0x51, 0, 0, 0];
const PS1_ACTION_REPLAY_HEADER_SIZE: usize = 54;
const PS1_SAVE_MAGIC: &[u8] = b"SC";
const PS1_CARD_BLOCKS: usize = 15;

const ARDS_V1_MAGIC: &[u8] = b"ARDS000000000001";
const ARDS_V1_HEADER_SIZE: usize = 500;
const ARDS_V2_HEADER_SIZE: usize = 0xa4;
const ARDS_V2_SIZE_OFFSET: usize = 0xa1;
const ARDS_V2_MARKER_OFFSET: usize = 0xa3;
const ARDS_V2_MARKER: u8 = 0xc0;

pub(super) const GCI_ENTRY_SIZE: usize = HEADER_SIZE;
const GCI_BLOCK_COUNT: Range<usize> = 0x38..0x3a;
const GCS_MAGIC: &[u8] = b"GCSAVE";
const GCS_HEADER_SIZE: usize = 0x150;
const GCS_ENTRY_OFFSET: usize = 0x110;
const MAX_DRIVE_MAGIC: &[u8] = b"DATELGC_SAVE";
const MAX_DRIVE_HEADER_SIZE: usize = 0xc0;
const MAX_DRIVE_ENTRY_OFFSET: usize = 0x80;
/// Offsets of the directory entry's byte pairs that MaxDrive stores in the other order.
const MAX_DRIVE_SWAPPED_PAIRS: [usize; 11] = [
    0x06, 0x2c, 0x2e, 0x30, 0x32, 0x34, 0x36, 0x38, 0x3a, 0x3c, 0x3e,
];

/// DexDrive's Controller Pak header is longer than its PlayStation one.
const N64_DEXDRIVE_HEADER_SIZE: usize = 0x1040;

const KIB: usize = 1024;
/// mGBA appends its 16-byte cartridge clock (`GBASavedataRTCBuffer`) to a Game Boy Advance save.
const GBA_CLOCK_SIZE: usize = 16;
const GBA_CLOCK_SAVE_SIZES: [usize; 5] = [512, 8 * KIB, 32 * KIB, 64 * KIB, 128 * KIB];
/// VBA-M and its followers append the MBC3 clock registers to a Game Boy save, with a 4-byte or an
/// 8-byte timestamp.
const GAME_BOY_CLOCK_SIZES: [usize; 2] = [44, 48];
const GAME_BOY_CLOCK_REGISTERS: usize = 10;
const GAME_BOY_CLOCK_SAVE_SIZES: [usize; 4] = [8 * KIB, 32 * KIB, 64 * KIB, 128 * KIB];

/// The opening bytes that only a wrapper of this module has.
pub(super) const MAGICS: [&[u8]; 3] = [ARDS_V1_MAGIC, GCS_MAGIC, MAX_DRIVE_MAGIC];

/// Where a wrapper keeps the `.gci` directory entry, and how it differs from a `.gci`.
#[derive(Clone, Copy, Debug)]
pub(super) struct GciEntry {
    offset: usize,
    layout: GciEntryLayout,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum GciEntryLayout {
    /// A GameShark entry always stores a block count of 1, so the file size gives the real one.
    GameShark {
        blocks: u16,
    },
    MaxDrive,
}

impl GciEntry {
    pub(super) fn read(&self, outer: &[u8]) -> [u8; GCI_ENTRY_SIZE] {
        let mut entry = [0u8; GCI_ENTRY_SIZE];
        entry.copy_from_slice(&outer[self.offset..][..GCI_ENTRY_SIZE]);
        match self.layout {
            GciEntryLayout::GameShark { blocks } => {
                entry[GCI_BLOCK_COUNT].copy_from_slice(&blocks.to_be_bytes());
            }
            GciEntryLayout::MaxDrive => swap_max_drive_pairs(&mut entry),
        }
        entry
    }

    pub(super) fn write(&self, outer: &mut [u8], edited: &[u8]) {
        let mut entry = [0u8; GCI_ENTRY_SIZE];
        entry.copy_from_slice(edited);
        let stored = &mut outer[self.offset..][..GCI_ENTRY_SIZE];
        match self.layout {
            GciEntryLayout::GameShark { .. } => {
                entry[GCI_BLOCK_COUNT].copy_from_slice(&stored[GCI_BLOCK_COUNT]);
            }
            GciEntryLayout::MaxDrive => swap_max_drive_pairs(&mut entry),
        }
        stored.copy_from_slice(&entry);
    }
}

fn swap_max_drive_pairs(entry: &mut [u8; GCI_ENTRY_SIZE]) {
    for offset in MAX_DRIVE_SWAPPED_PAIRS {
        entry.swap(offset, offset + 1);
    }
}

pub(super) fn parse(bytes: &[u8]) -> Option<SaveContainer> {
    parse_ps1_single(bytes)
        .or_else(|| parse_ps1_action_replay(bytes))
        .or_else(|| parse_action_replay_ds(bytes))
        .or_else(|| parse_game_shark_gamecube(bytes))
        .or_else(|| parse_max_drive_gamecube(bytes))
        .or_else(|| parse_n64_dexdrive(bytes))
        .or_else(|| parse_clock_record(bytes))
}

/// Whether `payload` is the whole blocks of one PlayStation save.
fn is_ps1_save(payload: &[u8]) -> bool {
    let blocks = payload.len() / MEMORY_CARD_BLOCK_SIZE;
    payload.len().is_multiple_of(MEMORY_CARD_BLOCK_SIZE)
        && (1..=PS1_CARD_BLOCKS).contains(&blocks)
        && payload.starts_with(PS1_SAVE_MAGIC)
}

fn parse_ps1_single(bytes: &[u8]) -> Option<SaveContainer> {
    let payload = bytes.get(PS1_DIRECTORY_FRAME_SIZE..)?;
    if !bytes.starts_with(PS1_DIRECTORY_FIRST_BLOCK) || !is_ps1_save(payload) {
        return None;
    }
    let declared = u32::from_le_bytes(bytes[PS1_DIRECTORY_SIZE].try_into().ok()?) as usize;
    if declared > payload.len() {
        debug!(
            declared,
            size = payload.len(),
            "a PlayStation single save is cut short"
        );
        return None;
    }
    Some(SaveContainer {
        ps1_product: Some(PS1_DIRECTORY_PRODUCT),
        ..SaveContainer::plain(
            SaveContainerKind::Ps1SingleSave,
            bytes,
            PS1_DIRECTORY_FRAME_SIZE..bytes.len(),
        )
    })
}

/// Whether `bytes` open like a PlayStation single save whose blocks are not all there.
pub(super) fn is_cut_ps1_save(bytes: &[u8]) -> bool {
    let holds_save_at = |offset: usize| {
        bytes
            .get(offset..)
            .is_some_and(|payload| payload.starts_with(PS1_SAVE_MAGIC))
    };
    // A product code, such as `BASLUS-01234`.
    let has_product = bytes.first() == Some(&b'B') && bytes.get(6) == Some(&b'-');
    (bytes.starts_with(PS1_DIRECTORY_FIRST_BLOCK) && holds_save_at(PS1_DIRECTORY_FRAME_SIZE))
        || (has_product && holds_save_at(PS1_ACTION_REPLAY_HEADER_SIZE))
}

fn parse_ps1_action_replay(bytes: &[u8]) -> Option<SaveContainer> {
    let payload = bytes.get(PS1_ACTION_REPLAY_HEADER_SIZE..)?;
    // The product code opens the header, and a card's own `MC` or `Q` does not.
    if !is_ps1_save(payload) || !bytes[0].is_ascii_alphabetic() {
        return None;
    }
    Some(SaveContainer {
        ps1_product: Some(0),
        ..SaveContainer::plain(
            SaveContainerKind::Ps1ActionReplay,
            bytes,
            PS1_ACTION_REPLAY_HEADER_SIZE..bytes.len(),
        )
    })
}

fn parse_action_replay_ds(bytes: &[u8]) -> Option<SaveContainer> {
    let header_size = if bytes.starts_with(ARDS_V1_MAGIC) {
        ARDS_V1_HEADER_SIZE
    } else {
        let size = usize::from(*bytes.get(ARDS_V2_SIZE_OFFSET)?) << 8
            | usize::from(*bytes.get(ARDS_V2_SIZE_OFFSET + 1)?) << 16;
        let is_v2 = bytes.starts_with(&[0; 4])
            && bytes.get(ARDS_V2_MARKER_OFFSET) == Some(&ARDS_V2_MARKER)
            && bytes.len() == ARDS_V2_HEADER_SIZE + size;
        if !is_v2 {
            return None;
        }
        ARDS_V2_HEADER_SIZE
    };
    if bytes.len() <= header_size {
        trace!(header_size, "an Action Replay DS header has no save data");
        return None;
    }
    let size = bytes.len() - header_size;
    let warnings = if size.is_power_of_two() {
        Vec::new()
    } else {
        vec![format!(
            "the Action Replay DS file holds a {size}-byte save, which no Nintendo DS save chip has, so it may be cut short"
        )]
    };
    Some(SaveContainer {
        warnings,
        ..SaveContainer::plain(
            SaveContainerKind::ActionReplayDs,
            bytes,
            header_size..bytes.len(),
        )
    })
}

fn parse_game_shark_gamecube(bytes: &[u8]) -> Option<SaveContainer> {
    if !bytes.starts_with(GCS_MAGIC) {
        return None;
    }
    let data = bytes.len().checked_sub(GCS_HEADER_SIZE)?;
    if !data.is_multiple_of(BLOCK_SIZE) {
        return None;
    }
    let layout = GciEntryLayout::GameShark {
        blocks: u16::try_from(data / BLOCK_SIZE).ok()?,
    };
    gamecube_container(
        SaveContainerKind::GameCubeGameShark,
        bytes,
        GciEntry {
            offset: GCS_ENTRY_OFFSET,
            layout,
        },
        GCS_HEADER_SIZE,
    )
}

fn parse_max_drive_gamecube(bytes: &[u8]) -> Option<SaveContainer> {
    if !bytes.starts_with(MAX_DRIVE_MAGIC) {
        return None;
    }
    gamecube_container(
        SaveContainerKind::GameCubeMaxDrive,
        bytes,
        GciEntry {
            offset: MAX_DRIVE_ENTRY_OFFSET,
            layout: GciEntryLayout::MaxDrive,
        },
        MAX_DRIVE_HEADER_SIZE,
    )
}

fn gamecube_container(
    kind: SaveContainerKind,
    bytes: &[u8],
    entry: GciEntry,
    header_size: usize,
) -> Option<SaveContainer> {
    let data = bytes.len().checked_sub(header_size)?;
    let blocks = data / BLOCK_SIZE;
    let whole_blocks = blocks > 0 && data.is_multiple_of(BLOCK_SIZE);
    if !whole_blocks || !directory_entry_fits(&entry.read(bytes), blocks) {
        trace!(
            kind = kind.id(),
            data, "GameCube header does not fit its data"
        );
        return None;
    }
    Some(SaveContainer {
        gci_entry: Some(entry),
        ..SaveContainer::plain(kind, bytes, header_size..bytes.len())
    })
}

fn parse_n64_dexdrive(bytes: &[u8]) -> Option<SaveContainer> {
    // DexDrive software writes one pak, or a file with room for four.
    let is_pak = matches!(
        bytes.len().checked_sub(N64_DEXDRIVE_HEADER_SIZE)?,
        PAK_SIZE | PAK_SET_SIZE
    );
    if !is_pak || !bytes.starts_with(DEXDRIVE_MAGIC) {
        return None;
    }
    Some(SaveContainer::plain(
        SaveContainerKind::N64DexDrive,
        bytes,
        N64_DEXDRIVE_HEADER_SIZE..bytes.len(),
    ))
}

/// Nothing marks a clock record, so only the file sizes that emulators write are accepted, with a
/// record whose fields are in range. Anything else stays part of the save.
fn parse_clock_record(bytes: &[u8]) -> Option<SaveContainer> {
    let holds = |sizes: &[usize], clock: usize, is_clock: fn(&[u8]) -> bool| {
        let size = bytes.len().checked_sub(clock)?;
        (sizes.contains(&size) && is_clock(&bytes[size..])).then_some(size)
    };
    let save_size = holds(&GBA_CLOCK_SAVE_SIZES, GBA_CLOCK_SIZE, is_gba_clock).or_else(|| {
        GAME_BOY_CLOCK_SIZES
            .into_iter()
            .find_map(|clock| holds(&GAME_BOY_CLOCK_SAVE_SIZES, clock, is_game_boy_clock))
    })?;
    Some(SaveContainer::plain(
        SaveContainerKind::ClockRecord,
        bytes,
        0..save_size,
    ))
}

/// The record ends in a 64-bit count of seconds, whose top bytes stay 0 for 34,000 years.
fn is_gba_clock(record: &[u8]) -> bool {
    record[GBA_CLOCK_SIZE - 3..] == [0; 3]
}

/// Ten registers of one byte each, stored as 32-bit words, open the record.
fn is_game_boy_clock(record: &[u8]) -> bool {
    record[..GAME_BOY_CLOCK_REGISTERS * 4]
        .chunks_exact(4)
        .all(|register| register[1..] == [0; 3])
}
