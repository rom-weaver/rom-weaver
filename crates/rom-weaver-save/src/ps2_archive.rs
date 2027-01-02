//! PlayStation 2 save exports of cheat devices: Action Replay MAX (`.max`), CodeBreaker (`.cbs`),
//! and SharkPort or X-Port (`.sps`, `.xps`). Each holds one save directory and is read as a `.psu`.
//!
//! Layouts follow `ps2save.py` of the public domain
//! [mymc](https://github.com/ps2dev/mymc/blob/db5d9e1c141cbbc4ba4e374f73a0518a8d75b7ef/ps2save.py).

use tracing::{debug, trace};

use super::container::SaveContainerKind;
use super::lzari;
use super::ps2_container::{
    ENTRY_DIRECTORY, ENTRY_EXISTS, ENTRY_FILE, MAX_NAME_SIZE, PAGE_SIZE, PAGES_PER_CLUSTER,
    Ps2Directory, Ps2Entry, TIMESTAMP_SIZE, name_at, u16_at, u32_at,
};
use rom_weaver_core::codecs::decode_zlib_exact;

const MAX_MAGIC: &[u8] = b"Ps2PowerSave";
const MAX_HEADER_SIZE: usize = 0x5c;
const MAX_DIRECTORY_NAME: usize = 0x10;
const MAX_FILE_COUNT: usize = 0x54;
const MAX_UNPACKED_SIZE: usize = 0x58;
const MAX_FILE_HEADER_SIZE: usize = 4 + MAX_NAME_SIZE;
const MAX_ALIGNMENT: usize = 16;
const MAX_ALIGNMENT_OFFSET: usize = 8;

const CBS_MAGIC: &[u8] = b"CFU\0";
const CBS_HEADER_SIZE_OFFSET: usize = 8;
const CBS_MIN_HEADER_SIZE: usize = 92 + 32;
const CBS_UNPACKED_SIZE: usize = 0x0c;
const CBS_DIRECTORY_NAME: usize = 0x14;
const CBS_CREATED: usize = 0x34;
const CBS_MODIFIED: usize = 0x3c;
const CBS_DIRECTORY_MODE: usize = 0x4c;
const CBS_FILE_HEADER_SIZE: usize = 0x40;

const SHARK_PORT_MAGIC: &[u8] = b"\x0d\0\0\0SharkPortSave";
const SHARK_PORT_ENTRY_SIZE: usize = 98;
const SHARK_PORT_NAME_SIZE: usize = 64;
/// An entry opens with its own size as a `u16`. A Game Boy Advance save has its game's title there,
/// whose second letter makes the same `u16` larger than this.
const SHARK_PORT_ENTRY_SIZES: std::ops::Range<usize> = SHARK_PORT_ENTRY_SIZE..0x100;

/// An 8 MiB card can hold no larger save, so a bigger declared size is damage.
const MAX_UNPACKED: usize = 16 * 1024 * 1024;
const CLUSTER_SIZE: usize = PAGE_SIZE * PAGES_PER_CLUSTER;

/// An existing file or directory with read, write, and execute. Also has the bit every
/// console-made entry has.
const DEFAULT_FILE_MODE: u16 = 0x8417;
pub(super) const DEFAULT_DIRECTORY_MODE: u16 = 0x8427;
/// 2000-01-01 00:00:00, for a format that stores no time: a reserved byte, second, minute, hour,
/// day, month, then the year.
const DEFAULT_TIMESTAMP: [u8; TIMESTAMP_SIZE] = [0, 0, 0, 0, 1, 1, 0xd0, 0x07];

/// The first permutation of the RC4 cipher CodeBreaker saves are encrypted with.
const CBS_CIPHER_STATE: [u8; 256] = [
    0x5f, 0x1f, 0x85, 0x6f, 0x31, 0xaa, 0x3b, 0x18, 0x21, 0xb9, 0xce, 0x1c, 0x07, 0x4c, 0x9c, 0xb4,
    0x81, 0xb8, 0xef, 0x98, 0x59, 0xae, 0xf9, 0x26, 0xe3, 0x80, 0xa3, 0x29, 0x2d, 0x73, 0x51, 0x62,
    0x7c, 0x64, 0x46, 0xf4, 0x34, 0x1a, 0xf6, 0xe1, 0xba, 0x3a, 0x0d, 0x82, 0x79, 0x0a, 0x5c, 0x16,
    0x71, 0x49, 0x8e, 0xac, 0x8c, 0x9f, 0x35, 0x19, 0x45, 0x94, 0x3f, 0x56, 0x0c, 0x91, 0x00, 0x0b,
    0xd7, 0xb0, 0xdd, 0x39, 0x66, 0xa1, 0x76, 0x52, 0x13, 0x57, 0xf3, 0xbb, 0x4e, 0xe5, 0xdc, 0xf0,
    0x65, 0x84, 0xb2, 0xd6, 0xdf, 0x15, 0x3c, 0x63, 0x1d, 0x89, 0x14, 0xbd, 0xd2, 0x36, 0xfe, 0xb1,
    0xca, 0x8b, 0xa4, 0xc6, 0x9e, 0x67, 0x47, 0x37, 0x42, 0x6d, 0x6a, 0x03, 0x92, 0x70, 0x05, 0x7d,
    0x96, 0x2f, 0x40, 0x90, 0xc4, 0xf1, 0x3e, 0x3d, 0x01, 0xf7, 0x68, 0x1e, 0xc3, 0xfc, 0x72, 0xb5,
    0x54, 0xcf, 0xe7, 0x41, 0xe4, 0x4d, 0x83, 0x55, 0x12, 0x22, 0x09, 0x78, 0xfa, 0xde, 0xa7, 0x06,
    0x08, 0x23, 0xbf, 0x0f, 0xcc, 0xc1, 0x97, 0x61, 0xc5, 0x4a, 0xe6, 0xa0, 0x11, 0xc2, 0xea, 0x74,
    0x02, 0x87, 0xd5, 0xd1, 0x9d, 0xb7, 0x7e, 0x38, 0x60, 0x53, 0x95, 0x8d, 0x25, 0x77, 0x10, 0x5e,
    0x9b, 0x7f, 0xd8, 0x6e, 0xda, 0xa2, 0x2e, 0x20, 0x4f, 0xcd, 0x8f, 0xcb, 0xbe, 0x5a, 0xe0, 0xed,
    0x2c, 0x9a, 0xd4, 0xe2, 0xaf, 0xd0, 0xa9, 0xe8, 0xad, 0x7a, 0xbc, 0xa8, 0xf2, 0xee, 0xeb, 0xf5,
    0xa6, 0x99, 0x28, 0x24, 0x6c, 0x2b, 0x75, 0x5d, 0xf8, 0xd3, 0x86, 0x17, 0xfb, 0xc0, 0x7b, 0xb3,
    0x58, 0xdb, 0xc7, 0x4b, 0xff, 0x04, 0x50, 0xe9, 0x88, 0x69, 0xc9, 0x2a, 0xab, 0xfd, 0x5b, 0x1b,
    0x8a, 0xd9, 0xec, 0x27, 0x44, 0x0e, 0x33, 0xc8, 0x6b, 0x93, 0x32, 0x48, 0xb6, 0x30, 0x43, 0xa5,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Ps2Archive {
    ActionReplayMax,
    CodeBreaker,
    SharkPort,
}

impl Ps2Archive {
    pub(super) const fn container_kind(self) -> SaveContainerKind {
        match self {
            Self::ActionReplayMax => SaveContainerKind::Ps2ActionReplayMax,
            Self::CodeBreaker => SaveContainerKind::Ps2CodeBreaker,
            Self::SharkPort => SaveContainerKind::Ps2SharkPort,
        }
    }
}

/// Whether `bytes` open like a cheat device export, damaged or not. A Game Boy Advance SharkPort save
/// opens the same way.
pub(super) fn is_export(bytes: &[u8]) -> bool {
    [MAX_MAGIC, CBS_MAGIC, SHARK_PORT_MAGIC]
        .into_iter()
        .any(|magic| bytes.starts_with(magic))
}

/// Whether what follows a SharkPort header is a PlayStation 2 directory entry.
pub(super) fn is_shark_port_directory(payload: &[u8]) -> bool {
    u16_at(payload, 0).is_some_and(|size| SHARK_PORT_ENTRY_SIZES.contains(&usize::from(size)))
}

/// The save of a cheat device export as a `.psu`. `None` when `bytes` is no such file or is damaged.
pub(super) fn to_psu(bytes: &[u8]) -> Option<(Ps2Archive, Vec<u8>)> {
    let (archive, directory) = if bytes.starts_with(MAX_MAGIC) {
        (Ps2Archive::ActionReplayMax, read_max(bytes))
    } else if bytes.starts_with(CBS_MAGIC) {
        (Ps2Archive::CodeBreaker, read_cbs(bytes))
    } else if bytes.starts_with(SHARK_PORT_MAGIC) {
        // A Game Boy Advance SharkPort save opens the same way but has no directory entry.
        (Ps2Archive::SharkPort, read_shark_port(bytes))
    } else {
        return None;
    };
    let Some(directory) = directory.filter(|directory| !directory.files.is_empty()) else {
        debug!(
            ?archive,
            "a PlayStation 2 cheat device save has no readable directory"
        );
        return None;
    };
    trace!(?archive, directory = %directory.entry.name, files = directory.files.len(), "read a cheat device save");
    Some((archive, write_psu(&directory)))
}

/// A `.psu` of one save directory: a page per entry, with each file's data padded to a cluster.
pub(super) fn write_psu(directory: &Ps2Directory) -> Vec<u8> {
    let mut entry = directory.entry.clone();
    entry.mode |= ENTRY_DIRECTORY | ENTRY_EXISTS;
    entry.start_cluster = 0;
    entry.length = directory.files.len() + 2;
    let mut out = entry.to_page(0).to_vec();
    for name in [".", ".."] {
        out.extend_from_slice(&link_entry(name, &entry).to_page(0));
    }
    for (file, data) in &directory.files {
        let entry = Ps2Entry {
            length: data.len(),
            start_cluster: 0,
            ..file.clone()
        };
        out.extend_from_slice(&entry.to_page(0));
        out.extend_from_slice(data);
        let padding = data.len().next_multiple_of(CLUSTER_SIZE) - data.len();
        out.resize(out.len() + padding, 0);
    }
    out
}

/// The `.` or `..` entry of `directory`.
pub(super) fn link_entry(name: &str, directory: &Ps2Entry) -> Ps2Entry {
    Ps2Entry {
        mode: DEFAULT_DIRECTORY_MODE,
        length: 0,
        created: directory.created,
        modified: directory.created,
        start_cluster: 0,
        attributes: 0,
        name: name.into(),
    }
}

pub(super) fn default_entry(mode: u16, name: String, length: usize) -> Ps2Entry {
    Ps2Entry {
        mode,
        length,
        created: DEFAULT_TIMESTAMP,
        modified: DEFAULT_TIMESTAMP,
        start_cluster: 0,
        attributes: 0,
        name,
    }
}

/// `bytes` from `offset`, taken as one save entry's name. An empty name is damage.
fn entry_name(bytes: &[u8], offset: usize) -> Option<String> {
    name_at(bytes, offset).filter(|name| !name.is_empty())
}

/// A stored time, or the default for a field the device left empty.
fn stored_time(bytes: &[u8], offset: usize) -> Option<[u8; TIMESTAMP_SIZE]> {
    let time: [u8; TIMESTAMP_SIZE] = bytes
        .get(offset..offset + TIMESTAMP_SIZE)?
        .try_into()
        .ok()?;
    let is_empty = time.iter().all(|byte| *byte == 0);
    Some(if is_empty { DEFAULT_TIMESTAMP } else { time })
}

fn read_max(bytes: &[u8]) -> Option<Ps2Directory> {
    let packed = bytes.get(MAX_HEADER_SIZE..)?;
    let count = u32_at(bytes, MAX_FILE_COUNT)? as usize;
    let size = u32_at(bytes, MAX_UNPACKED_SIZE)? as usize;
    if size > MAX_UNPACKED {
        return None;
    }
    let directory = entry_name(bytes, MAX_DIRECTORY_NAME)?;
    // Some writers store the unpacked size where the packed one belongs, so neither is trusted.
    // Unpack only what the next file needs, so truncated data fails early.
    let mut unpacker = lzari::Unpacker::new(packed, size)?;
    let mut files = Vec::new();
    let mut offset = 0;
    for _ in 0..count {
        let header = unpacker.first(offset + MAX_FILE_HEADER_SIZE)?;
        let length = u32_at(header, offset)? as usize;
        let name = entry_name(header, offset + 4)?;
        offset += MAX_FILE_HEADER_SIZE;
        let end = offset.checked_add(length)?;
        let file = unpacker.first(end)?.get(offset..end)?;
        files.push((
            default_entry(DEFAULT_FILE_MODE, name, length),
            file.to_vec(),
        ));
        offset = (offset + length + MAX_ALIGNMENT_OFFSET).next_multiple_of(MAX_ALIGNMENT)
            - MAX_ALIGNMENT_OFFSET;
    }
    unpacker.finish()?;
    Some(Ps2Directory {
        entry: default_entry(DEFAULT_DIRECTORY_MODE, directory, count),
        files,
    })
}

fn read_cbs(bytes: &[u8]) -> Option<Ps2Directory> {
    let header_size = u32_at(bytes, CBS_HEADER_SIZE_OFFSET)? as usize;
    let size = u32_at(bytes, CBS_UNPACKED_SIZE)? as usize;
    if header_size < CBS_MIN_HEADER_SIZE || size > MAX_UNPACKED {
        return None;
    }
    let mut body = bytes.get(header_size..)?.to_vec();
    apply_cbs_cipher(&mut body);
    let data = decode_zlib_exact(&body, size as u64)
        .inspect_err(|error| debug!(%error, "a CodeBreaker save did not decompress"))
        .ok()?;
    let mut files = Vec::new();
    let mut offset = 0;
    while offset < data.len() {
        let header = data.get(offset..offset + CBS_FILE_HEADER_SIZE)?;
        let length = u32_at(header, 0x10)? as usize;
        let mode = u16_at(header, 0x14)?;
        if mode & ENTRY_FILE == 0 {
            return None;
        }
        offset += CBS_FILE_HEADER_SIZE;
        let file = data.get(offset..offset.checked_add(length)?)?;
        offset += length;
        let entry = Ps2Entry {
            mode: mode | ENTRY_EXISTS,
            created: stored_time(header, 0)?,
            modified: stored_time(header, 8)?,
            ..default_entry(DEFAULT_FILE_MODE, entry_name(header, 0x20)?, length)
        };
        files.push((entry, file.to_vec()));
    }
    let name = entry_name(bytes, CBS_DIRECTORY_NAME)?;
    let mut entry = Ps2Entry {
        created: stored_time(bytes, CBS_CREATED)?,
        modified: stored_time(bytes, CBS_MODIFIED)?,
        ..default_entry(DEFAULT_DIRECTORY_MODE, name, files.len())
    };
    // The device does not always fill the mode in.
    let mode = u32_at(bytes, CBS_DIRECTORY_MODE)? as u16;
    if mode & ENTRY_DIRECTORY != 0 {
        entry.mode = mode | ENTRY_EXISTS;
    }
    Some(Ps2Directory { entry, files })
}

fn apply_cbs_cipher(bytes: &mut [u8]) {
    let mut state = CBS_CIPHER_STATE;
    let mut left = 0u8;
    let mut right = 0u8;
    for byte in bytes {
        left = left.wrapping_add(1);
        right = right.wrapping_add(state[usize::from(left)]);
        state.swap(usize::from(left), usize::from(right));
        let index = state[usize::from(left)].wrapping_add(state[usize::from(right)]);
        *byte ^= state[usize::from(index)];
    }
}

fn read_shark_port(bytes: &[u8]) -> Option<Ps2Directory> {
    let mut offset = SHARK_PORT_MAGIC.len() + 4;
    // The directory's name, a date, and a comment, each after its length.
    for _ in 0..3 {
        offset = offset
            .checked_add(4)?
            .checked_add(u32_at(bytes, offset)? as usize)?;
    }
    offset = offset.checked_add(4)?;
    let mut read_entry = |kind: u16, holds_data: bool| {
        let header = bytes.get(offset..offset.checked_add(SHARK_PORT_ENTRY_SIZE)?)?;
        let header_size = usize::from(u16_at(header, 0)?);
        let length = u32_at(header, 2 + SHARK_PORT_NAME_SIZE)? as usize;
        let mode = u16_at(header, 2 + SHARK_PORT_NAME_SIZE + 12)?.swap_bytes();
        if !is_shark_port_directory(header) || mode & kind == 0 {
            return None;
        }
        offset = offset.checked_add(header_size)?;
        let data_size = if holds_data { length } else { 0 };
        let data = bytes.get(offset..offset.checked_add(data_size)?)?.to_vec();
        offset += data_size;
        let times = 2 + SHARK_PORT_NAME_SIZE + 16;
        let entry = Ps2Entry {
            mode: mode | ENTRY_EXISTS,
            created: stored_time(header, times)?,
            modified: stored_time(header, times + TIMESTAMP_SIZE)?,
            ..default_entry(mode, entry_name(header, 2)?, length)
        };
        Some((entry, data))
    };
    let (entry, _) = read_entry(ENTRY_DIRECTORY, false)?;
    // The count includes the `.` and `..` entries, which the file leaves out.
    let files = (0..entry.length.checked_sub(2)?)
        .map(|_| read_entry(ENTRY_FILE, true))
        .collect::<Option<Vec<_>>>()?;
    Some(Ps2Directory { entry, files })
}

#[cfg(test)]
mod tests {
    use std::io::Write as _;

    use flate2::{Compression, write::ZlibEncoder};

    use super::*;

    /// A CodeBreaker save of one file whose unpacked data, its entry header included, is `size` bytes.
    fn code_breaker_save(size: usize) -> Vec<u8> {
        let mut data = vec![0; size];
        let length = size - CBS_FILE_HEADER_SIZE;
        data[0x10..0x14].copy_from_slice(&(length as u32).to_le_bytes());
        data[0x14..0x16].copy_from_slice(&ENTRY_FILE.to_le_bytes());
        data[0x20..0x24].copy_from_slice(b"SAVE");
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(&data).unwrap();
        let mut body = encoder.finish().unwrap();
        apply_cbs_cipher(&mut body);

        let mut save = vec![0; CBS_MIN_HEADER_SIZE];
        save[..4].copy_from_slice(CBS_MAGIC);
        save[CBS_HEADER_SIZE_OFFSET..][..4]
            .copy_from_slice(&(CBS_MIN_HEADER_SIZE as u32).to_le_bytes());
        save[CBS_UNPACKED_SIZE..][..4].copy_from_slice(&(size as u32).to_le_bytes());
        save[CBS_DIRECTORY_NAME..][..4].copy_from_slice(b"GAME");
        save.extend(body);
        save
    }

    #[test]
    fn a_code_breaker_save_may_unpack_to_exactly_the_limit() {
        assert!(read_cbs(&code_breaker_save(MAX_UNPACKED)).is_some());
        assert!(read_cbs(&code_breaker_save(MAX_UNPACKED + 1)).is_none());
    }
}
