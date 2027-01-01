//! Wrappers that store the save compressed or packed. An edited save is encoded again.

use tracing::{debug, trace};

use super::{SaveContainer, SaveContainerKind, read_u32};
use crate::convert::MAX_CONVERTED_SAVE_SIZE;
use rom_weaver_core::Result;
use rom_weaver_core::codecs::{decode_zlib_exact, decode_zstd_exact, encode_zlib, encode_zstd};

// RetroArch's RZIP stream: `#RZIPv`, a version byte, `#`, a u32 chunk size, and a u64 total size.
// Each chunk is a u32 compressed size and its data. Version 1 chunks are zlib and version 2 chunks
// are Zstandard. See `rzipstream_read_file_header` in
// https://github.com/libretro/libretro-common/blob/master/streams/rzip_stream.c
const RZIP_MAGIC: &[u8] = b"#RZIPv";
const RZIP_VERSION_OFFSET: usize = 6;
const RZIP_HEADER_SIZE: usize = 20;
const RZIP_VERSION_ZLIB: u8 = 1;
const RZIP_VERSION_ZSTD: u8 = 2;
const RZIP_MAX_CHUNK_SIZE: usize = 64 * 1024 * 1024;
const RZIP_ZLIB_LEVEL: u32 = 6;
const RZIP_ZSTD_LEVEL: i32 = 3;

// no$gba's save header: a 0x1f-byte notice, 0x1a, `SRAM` at 0x40, and the packing method.
// See `readNoGbaSaveInfo` and `no_gba_unpackSAV` in
// https://github.com/TASEmulators/desmume/blob/master/desmume/src/mc.cpp
const NOCASH_MAGIC: &[u8] = b"NocashGbaBackupMediaSavDataFile\x1a";
const NOCASH_BLOCK_OFFSET: usize = 0x40;
const NOCASH_BLOCK_MAGIC: &[u8] = b"SRAM";
const NOCASH_METHOD_OFFSET: usize = 0x44;
const NOCASH_STORED: u32 = 0;
const NOCASH_RUN_LENGTH: u32 = 1;
const NOCASH_LONG_RUN: u8 = 0x80;

/// The opening bytes that only a wrapper of this module has.
pub(super) const MAGICS: [&[u8]; 2] = [RZIP_MAGIC, NOCASH_MAGIC];

/// How an edited save goes back into its file, and the unpacked save as it was read.
#[derive(Clone, Debug)]
pub(super) struct Recoding {
    codec: Codec,
    inner: Vec<u8>,
}

#[derive(Clone, Copy, Debug)]
enum Codec {
    Rzip {
        version: u8,
        chunk_size: usize,
    },
    /// Written back without packing, which no$gba and every reader of its files accept. `end` is
    /// where the packed save ends in the file.
    NoCashRunLength {
        end: usize,
    },
}

impl Recoding {
    pub(super) fn inner(&self) -> &[u8] {
        &self.inner
    }

    /// An unchanged save returns the original file, because another encoder's output differs.
    pub(super) fn encode(&self, outer: &[u8], inner: &[u8]) -> Result<Vec<u8>> {
        if inner == self.inner {
            return Ok(outer.to_vec());
        }
        debug!(codec = ?self.codec, size = inner.len(), "encoding an edited save");
        match self.codec {
            Codec::Rzip {
                version,
                chunk_size,
            } => encode_rzip(inner, version, chunk_size),
            Codec::NoCashRunLength { end } => Ok([
                &outer[..NOCASH_METHOD_OFFSET],
                &NOCASH_STORED.to_le_bytes(),
                &(inner.len() as u32).to_le_bytes(),
                inner,
                &outer[end..],
            ]
            .concat()),
        }
    }
}

pub(super) fn parse(bytes: &[u8]) -> Option<SaveContainer> {
    parse_rzip(bytes).or_else(|| parse_nocash(bytes))
}

fn recoded(kind: SaveContainerKind, bytes: &[u8], codec: Codec, inner: Vec<u8>) -> SaveContainer {
    SaveContainer {
        recoding: Some(Recoding { codec, inner }),
        ..SaveContainer::plain(kind, bytes, 0..bytes.len())
    }
}

fn parse_rzip(bytes: &[u8]) -> Option<SaveContainer> {
    let header = bytes.get(..RZIP_HEADER_SIZE)?;
    let version = header[RZIP_VERSION_OFFSET];
    let is_rzip = header.starts_with(RZIP_MAGIC)
        && matches!(version, RZIP_VERSION_ZLIB | RZIP_VERSION_ZSTD)
        && header[RZIP_VERSION_OFFSET + 1] == b'#';
    if !is_rzip {
        return None;
    }
    let mut cursor = RZIP_VERSION_OFFSET + 2;
    let chunk_size = read_u32(bytes, &mut cursor)? as usize;
    let total = u64::from_le_bytes(header[cursor..].try_into().ok()?);
    let total = usize::try_from(total).ok()?;
    // RetroArch writes the total when it closes the file, so 0 is an unfinished file.
    if total == 0
        || chunk_size == 0
        || chunk_size > RZIP_MAX_CHUNK_SIZE
        || total > MAX_CONVERTED_SAVE_SIZE
    {
        debug!(chunk_size, total, "an RZIP header has an unsupported size");
        return None;
    }
    cursor = RZIP_HEADER_SIZE;
    let mut inner = Vec::new();
    while inner.len() < total {
        let packed_size = read_u32(bytes, &mut cursor)? as usize;
        let packed = bytes.get(cursor..cursor.checked_add(packed_size)?)?;
        cursor += packed_size;
        let expected = chunk_size.min(total - inner.len()) as u64;
        let chunk = if version == RZIP_VERSION_ZLIB {
            decode_zlib_exact(packed, expected)
        } else {
            decode_zstd_exact(packed, expected)
        };
        let chunk = chunk
            .inspect_err(|error| debug!(%error, "an RZIP chunk did not decode"))
            .ok()?;
        inner.extend_from_slice(&chunk);
    }
    trace!(version, chunk_size, total, "decoded an RZIP save");
    let codec = Codec::Rzip {
        version,
        chunk_size,
    };
    Some(recoded(
        SaveContainerKind::RetroArchCompressed,
        bytes,
        codec,
        inner,
    ))
}

fn encode_rzip(inner: &[u8], version: u8, chunk_size: usize) -> Result<Vec<u8>> {
    let mut out = RZIP_MAGIC.to_vec();
    out.extend_from_slice(&[version, b'#']);
    out.extend_from_slice(&(chunk_size as u32).to_le_bytes());
    out.extend_from_slice(&(inner.len() as u64).to_le_bytes());
    for chunk in inner.chunks(chunk_size) {
        let packed = if version == RZIP_VERSION_ZLIB {
            encode_zlib(chunk, RZIP_ZLIB_LEVEL)?
        } else {
            encode_zstd(chunk, RZIP_ZSTD_LEVEL)?
        };
        out.extend_from_slice(&(packed.len() as u32).to_le_bytes());
        out.extend_from_slice(&packed);
    }
    Ok(out)
}

fn parse_nocash(bytes: &[u8]) -> Option<SaveContainer> {
    let is_nocash = bytes.starts_with(NOCASH_MAGIC)
        && bytes
            .get(NOCASH_BLOCK_OFFSET..)?
            .starts_with(NOCASH_BLOCK_MAGIC);
    if !is_nocash {
        return None;
    }
    let mut cursor = NOCASH_METHOD_OFFSET;
    let method = read_u32(bytes, &mut cursor)?;
    let packed_size = read_u32(bytes, &mut cursor)? as usize;
    if method == NOCASH_STORED {
        let end = cursor.checked_add(packed_size)?;
        return (packed_size > 0 && end <= bytes.len())
            .then(|| SaveContainer::plain(SaveContainerKind::NoCashGba, bytes, cursor..end));
    }
    if method != NOCASH_RUN_LENGTH {
        debug!(method, "unknown no$gba packing method");
        return None;
    }
    let size = read_u32(bytes, &mut cursor)? as usize;
    let end = cursor.checked_add(packed_size)?;
    let packed = bytes.get(cursor..end)?;
    if size == 0 || size > MAX_CONVERTED_SAVE_SIZE {
        return None;
    }
    let inner = unpack_run_length(packed, size)?;
    Some(recoded(
        SaveContainerKind::NoCashGba,
        bytes,
        Codec::NoCashRunLength { end },
        inner,
    ))
}

/// Each control byte starts a run: 0 ends the data, 0x80 takes a byte and a u16 count, a higher
/// value repeats one byte, and a lower value copies that many.
fn unpack_run_length(packed: &[u8], size: usize) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut cursor = 0;
    loop {
        let control = *packed.get(cursor)?;
        cursor += 1;
        match control {
            0 => return (out.len() == size).then_some(out),
            NOCASH_LONG_RUN => {
                let run = packed.get(cursor..cursor + 3)?;
                let count = usize::from(u16::from_le_bytes([run[1], run[2]]));
                out.resize(out.len() + count, run[0]);
                cursor += 3;
            }
            control @ NOCASH_LONG_RUN.. => {
                let count = usize::from(control - NOCASH_LONG_RUN);
                out.resize(out.len() + count, *packed.get(cursor)?);
                cursor += 1;
            }
            control => {
                let count = usize::from(control);
                out.extend_from_slice(packed.get(cursor..cursor + count)?);
                cursor += count;
            }
        }
        if out.len() > size {
            return None;
        }
    }
}
