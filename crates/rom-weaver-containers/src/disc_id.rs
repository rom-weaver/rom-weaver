//! Reads a disc image's ID without decoding the whole disc.
//! A compressed and an uncompressed image of one disc get the same ID.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use rom_weaver_core::{Result, file_starts_with};
use sha1::{Digest, Sha1};
use tracing::{debug, trace};
use zerocopy::{FromZeros, IntoBytes};

use crate::chd::{CHD_SIGNATURE, ChdContainerHandler, hex_sha1};
use crate::nod::disc::{BI2_SIZE, BOOT_SIZE, DiscHeader, MINI_DVD_SIZE, SECTOR_SIZE, fst::Fst};
use crate::nod::io::block::{self, Block, BlockReader};
use crate::nod::read::DiscStream;

const GAMECUBE_DOMAIN: &[u8] = b"rom-weaver gamecube disc id 1\0";
const FST_OFFSET_FIELD: usize = 0x424;
const DOL_OFFSET_FIELD: usize = 0x420;
const DOL_HEADER_BYTES: usize = 0x100;
const DOL_SECTIONS: usize = 18;
const DOL_SIZES_OFFSET: usize = 0x90;
/// A GameCube has 24 MiB of main memory, so a larger executable or file table is not real.
const MAX_LOADED_BYTES: u64 = 24 * 1024 * 1024;
/// A WIA image decodes 2 MiB for each piece, so the ID takes only a few.
const FILE_PIECES: u64 = 8;
const FILE_PIECE_BYTES: u64 = 128 * 1024;

/// The ID of the CD or GameCube disc in `source`, or `None` for another system's disc, a non-disc
/// file, or a CHD without hunk CRCs.
///
/// Reads headers, the CHD hunk map, and samples. It never decodes the whole disc.
pub fn read_disc_id(source: &Path) -> Result<Option<String>> {
    if file_starts_with(source, &CHD_SIGNATURE) {
        return ChdContainerHandler.read_disc_id(source);
    }
    let Ok(blocks) = block::new(Box::new(ReadAheadStream::new(source))) else {
        trace!(source = %source.display(), "no disc id: not a disc image");
        return Ok(None);
    };
    let Some(mut disc) = GameCubeDisc::new(blocks)? else {
        trace!(source = %source.display(), "no disc id: not a GameCube disc");
        return Ok(None);
    };
    Ok(Some(gamecube_disc_id(&mut disc)?))
}

const MIN_READ_BYTES: usize = 256 * 1024;
const MAX_READ_BYTES: usize = 2 * 1024 * 1024;

/// Turns the many small reads of an image into a few large ones. In the browser every read crosses
/// to another thread, so their number decides how long an ID takes.
struct ReadAheadStream {
    path: PathBuf,
    file: Option<(File, u64)>,
    window: Vec<u8>,
    window_start: u64,
}

impl ReadAheadStream {
    fn new(path: &Path) -> Self {
        Self {
            path: path.to_path_buf(),
            file: None,
            window: Vec::new(),
            window_start: 0,
        }
    }

    fn file(&mut self) -> io::Result<&mut (File, u64)> {
        if self.file.is_none() {
            let mut file = File::open(&self.path)?;
            let len = file.seek(SeekFrom::End(0))?;
            self.file = Some((file, len));
        }
        self.file
            .as_mut()
            .ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
    }

    fn window_end(&self) -> u64 {
        self.window_start + self.window.len() as u64
    }

    /// Copies the bytes that the window holds at `offset` to the start of `buf` and counts them.
    fn copy_held(&self, buf: &mut [u8], offset: u64) -> usize {
        let Some(held) = offset
            .checked_sub(self.window_start)
            .and_then(|start| self.window.get(usize::try_from(start).ok()?..))
        else {
            return 0;
        };
        let count = buf.len().min(held.len());
        buf[..count].copy_from_slice(&held[..count]);
        count
    }

    /// Starts the window at `offset`, with at least the `wanted` bytes that the file still has.
    fn move_window(&mut self, offset: u64, wanted: usize) -> io::Result<()> {
        // A read that continues the last one is part of a long run. Read further.
        let ahead = if offset == self.window_end() {
            (self.window.len() * 2).clamp(MIN_READ_BYTES, MAX_READ_BYTES)
        } else {
            MIN_READ_BYTES
        };
        let mut window = std::mem::take(&mut self.window);
        let (file, len) = self.file()?;
        let left = usize::try_from(len.saturating_sub(offset)).unwrap_or(usize::MAX);
        window.resize(wanted.max(ahead).min(left), 0);
        file.seek(SeekFrom::Start(offset))?;
        file.read_exact(&mut window)?;
        self.window = window;
        self.window_start = offset;
        Ok(())
    }
}

impl Clone for ReadAheadStream {
    /// A clone opens the file itself, because a WASI descriptor belongs to one thread.
    fn clone(&self) -> Self {
        Self::new(&self.path)
    }
}

impl DiscStream for ReadAheadStream {
    fn read_exact_at(&mut self, buf: &mut [u8], offset: u64) -> io::Result<()> {
        let held = self.copy_held(buf, offset);
        let rest = &mut buf[held..];
        if rest.is_empty() {
            return Ok(());
        }
        self.move_window(offset + held as u64, rest.len())?;
        let filled = self
            .window
            .get(..rest.len())
            .ok_or(io::ErrorKind::UnexpectedEof)?;
        rest.copy_from_slice(filled);
        Ok(())
    }

    fn stream_len(&mut self) -> io::Result<u64> {
        Ok(self.file()?.1)
    }
}

/// Decodes only the blocks that a range touches; nod's `DiscReader` decodes 2 MiB at a time.
struct GameCubeDisc {
    blocks: Box<dyn BlockReader>,
    block: Block,
    block_data: Box<[u8]>,
    header: Box<DiscHeader>,
    size: u64,
}

impl GameCubeDisc {
    fn new(blocks: Box<dyn BlockReader>) -> io::Result<Option<Self>> {
        let mut disc = Self {
            block: Block::default(),
            block_data: vec![0; blocks.block_size() as usize].into_boxed_slice(),
            header: Box::new(DiscHeader::new_zeroed()),
            size: blocks.meta().disc_size.unwrap_or(MINI_DVD_SIZE),
            blocks,
        };
        let header = disc.read(0, size_of::<DiscHeader>() as u64)?;
        disc.header.as_mut_bytes().copy_from_slice(&header);
        Ok(disc.header.is_gamecube().then_some(disc))
    }

    fn read(&mut self, offset: u64, len: u64) -> io::Result<Vec<u8>> {
        let end = offset.saturating_add(len);
        if len > MAX_LOADED_BYTES || end > self.size {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("GameCube disc declares {len} bytes at {offset:#x}"),
            ));
        }
        let mut bytes = Vec::with_capacity(len as usize);
        let mut position = offset;
        while position < end {
            let sector = (position / SECTOR_SIZE as u64) as u32;
            if !self.block.contains(sector) {
                self.block = self.blocks.read_block(&mut self.block_data, sector)?;
            }
            let mut data = [0; SECTOR_SIZE];
            self.block
                .copy_sector(&mut data, &self.block_data, sector, &self.header, None)?;
            let start = (position % SECTOR_SIZE as u64) as usize;
            let count = (SECTOR_SIZE - start).min((end - position) as usize);
            bytes.extend_from_slice(&data[start..start + count]);
            position += count as u64;
        }
        Ok(bytes)
    }
}

fn be_u32(bytes: &[u8], offset: usize) -> u64 {
    u64::from(u32::from_be_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ]))
}

/// SHA-1 of the disc header, the main executable, the file table, and evenly spaced pieces of the
/// file data. Bytes outside files are left out, because GCZ and CISO images can drop them.
fn gamecube_disc_id(disc: &mut GameCubeDisc) -> io::Result<String> {
    let mut digest = Sha1::new();
    digest.update(GAMECUBE_DOMAIN);
    let head = disc.read(0, (BOOT_SIZE + BI2_SIZE) as u64)?;
    digest.update(&head);

    let dol_offset = be_u32(&head, DOL_OFFSET_FIELD);
    if dol_offset != 0 {
        let header = disc.read(dol_offset, DOL_HEADER_BYTES as u64)?;
        let end = (0..DOL_SECTIONS)
            .map(|section| {
                be_u32(&header, section * 4) + be_u32(&header, DOL_SIZES_OFFSET + section * 4)
            })
            .max()
            .unwrap_or_default()
            .max(DOL_HEADER_BYTES as u64);
        digest.update(disc.read(dol_offset, end)?);
    }

    let fst_offset = be_u32(&head, FST_OFFSET_FIELD);
    let fst_size = be_u32(&head, FST_OFFSET_FIELD + 4);
    let fst = if fst_offset == 0 {
        Vec::new()
    } else {
        disc.read(fst_offset, fst_size)?
    };
    digest.update(&fst);
    let pieces = file_pieces(&fst, disc.size);
    debug!(
        dol_offset,
        fst_size,
        pieces = pieces.len(),
        "gamecube disc id samples"
    );
    for (offset, len) in pieces {
        digest.update(disc.read(offset, len)?);
    }
    Ok(hex_sha1(digest.finalize().into()))
}

/// Evenly spaced `(offset, length)` pieces of the file data that `fst` lists, in disc order.
fn file_pieces(fst: &[u8], disc_size: u64) -> Vec<(u64, u64)> {
    let Ok(table) = Fst::new(fst) else {
        return Vec::new();
    };
    let mut files = table
        .iter()
        .filter(|(_, node, _)| node.is_file())
        .map(|(_, node, _)| (node.offset(false), u64::from(node.length())))
        .filter(|&(offset, len)| len > 0 && offset.saturating_add(len) <= disc_size)
        .collect::<Vec<_>>();
    files.sort_unstable();
    files.dedup();
    let total = files.iter().map(|(_, len)| len).sum::<u64>();
    let mut pieces = Vec::new();
    let mut files = files.into_iter();
    let mut file = files.next();
    let mut file_start = 0;
    for piece in 0..FILE_PIECES {
        let position = (u128::from(total) * u128::from(piece) / u128::from(FILE_PIECES)) as u64;
        while let Some((_, len)) = file
            && position >= file_start + len
        {
            file_start += len;
            file = files.next();
        }
        let Some((offset, len)) = file else { break };
        let within = position - file_start;
        pieces.push((offset + within, (len - within).min(FILE_PIECE_BYTES)));
    }
    pieces.dedup();
    pieces
}

#[cfg(test)]
#[path = "../tests/unit/disc_id.rs"]
mod tests;
