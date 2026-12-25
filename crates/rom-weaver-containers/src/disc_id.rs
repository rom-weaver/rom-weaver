//! Reads the ID of a disc image without decoding the whole disc, so that a compressed image and an
//! uncompressed one of the same disc give the same ID.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use rom_weaver_core::{Result, RomWeaverError, file_starts_with};
use sha1::{Digest, Sha1};
use tracing::{debug, trace};
use zerocopy::{FromZeros, IntoBytes};

use crate::chd::{CHD_SIGNATURE, ChdContainerHandler};
use crate::nod::disc::{BI2_SIZE, BOOT_SIZE, DiscHeader, MINI_DVD_SIZE, SECTOR_SIZE, fst::Fst};
use crate::nod::io::block::{Block, BlockReader};
use crate::nod_shared::open_disc_blocks;

const GAMECUBE_DOMAIN: &[u8] = b"rom-weaver gamecube disc id 1\0";
const FST_OFFSET_FIELD: usize = 0x424;
const DOL_OFFSET_FIELD: usize = 0x420;
const DOL_HEADER_BYTES: usize = 0x100;
const DOL_SECTIONS: usize = 18;
const DOL_SIZES_OFFSET: usize = 0x90;
/// A GameCube has 24 MiB of main memory, so a larger executable or file table is not real.
const MAX_LOADED_BYTES: u64 = 24 * 1024 * 1024;
/// A WIA image decodes 2 MiB for each piece, so the ID takes only a few.
const FILE_PIECES: u64 = 16;
const FILE_PIECE_BYTES: u64 = 64 * 1024;

/// The ID of the CD or GameCube disc in `source`, or `None` for an image without one: another
/// system's disc, a file that is no disc, or a CHD that does not store its hunk CRCs.
///
/// Reads headers, the CHD hunk map, and samples. It never decodes the whole disc.
pub fn read_disc_id(source: &Path) -> Result<Option<String>> {
    if file_starts_with(source, &CHD_SIGNATURE) {
        return ChdContainerHandler.read_disc_id(source);
    }
    if let Some(mut image) = RawDisc::open(source)? {
        let id = gamecube_disc_id(&mut image)?;
        return Ok(Some(id));
    }
    let Ok(blocks) = open_disc_blocks(source) else {
        trace!(source = %source.display(), "no disc id: not a disc image");
        return Ok(None);
    };
    let Some(mut disc) = BlockDisc::new(blocks)? else {
        trace!(source = %source.display(), "no disc id: not a GameCube disc");
        return Ok(None);
    };
    Ok(Some(gamecube_disc_id(&mut disc)?))
}

/// The decoded bytes of a GameCube disc.
trait GameCubeDisc {
    fn size(&self) -> u64;

    fn read_checked(&mut self, offset: u64, bytes: &mut [u8]) -> io::Result<()>;

    fn read(&mut self, offset: u64, len: u64) -> io::Result<Vec<u8>> {
        if len > MAX_LOADED_BYTES || offset.saturating_add(len) > self.size() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("GameCube disc declares {len} bytes at {offset:#x}"),
            ));
        }
        let mut bytes = vec![0; len as usize];
        self.read_checked(offset, &mut bytes)?;
        Ok(bytes)
    }
}

/// A plain ISO or GCM image. Each range is one read, which matters in the browser, where every
/// read crosses to another thread.
struct RawDisc {
    file: File,
    size: u64,
}

impl RawDisc {
    fn open(source: &Path) -> io::Result<Option<Self>> {
        let mut file = File::open(source)?;
        let size = file.metadata()?.len();
        let mut header = DiscHeader::new_zeroed();
        if size < size_of::<DiscHeader>() as u64 {
            return Ok(None);
        }
        file.read_exact(header.as_mut_bytes())?;
        // A container never has the disc magic at this offset.
        Ok(header.is_gamecube().then_some(Self { file, size }))
    }
}

impl GameCubeDisc for RawDisc {
    fn size(&self) -> u64 {
        self.size
    }

    fn read_checked(&mut self, offset: u64, bytes: &mut [u8]) -> io::Result<()> {
        self.file.seek(SeekFrom::Start(offset))?;
        self.file.read_exact(bytes)
    }
}

/// A disc in a container. Decodes only the blocks that a range touches; nod's `DiscReader` decodes
/// 2 MiB at a time.
struct BlockDisc {
    blocks: Box<dyn BlockReader>,
    block: Block,
    block_data: Box<[u8]>,
    header: Box<DiscHeader>,
    size: u64,
}

impl BlockDisc {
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
}

impl GameCubeDisc for BlockDisc {
    fn size(&self) -> u64 {
        self.size
    }

    fn read_checked(&mut self, mut position: u64, mut bytes: &mut [u8]) -> io::Result<()> {
        while !bytes.is_empty() {
            let sector = (position / SECTOR_SIZE as u64) as u32;
            if !self.block.contains(sector) {
                self.block = self.blocks.read_block(&mut self.block_data, sector)?;
            }
            let mut data = [0; SECTOR_SIZE];
            self.block
                .copy_sector(&mut data, &self.block_data, sector, &self.header, None)?;
            let start = (position % SECTOR_SIZE as u64) as usize;
            let (filled, rest) = bytes.split_at_mut((SECTOR_SIZE - start).min(bytes.len()));
            filled.copy_from_slice(&data[start..start + filled.len()]);
            position += filled.len() as u64;
            bytes = rest;
        }
        Ok(())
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
fn gamecube_disc_id(disc: &mut impl GameCubeDisc) -> io::Result<String> {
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
    let pieces = file_pieces(&fst, disc.size());
    debug!(
        dol_offset,
        fst_size,
        pieces = pieces.len(),
        "gamecube disc id samples"
    );
    for (offset, len) in pieces {
        digest.update(disc.read(offset, len)?);
    }
    Ok(digest
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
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
