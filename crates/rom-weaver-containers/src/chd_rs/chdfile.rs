use crate::chd_rs::block_hash::BlockChecksum;
use crate::chd_rs::compression::CompressionCodec;
use crate::chd_rs::error::{Error, Result};
use crate::chd_rs::header::Header;
use crate::chd_rs::map::{
    ChdReaderMetadata, CompressedEntryProof, CompressionTypeLegacy, CompressionTypeV5, Map,
    MapEntry, UncompressedEntryProof,
};

use crate::chd_rs::metadata::MetadataRefs;
use byteorder::{BigEndian, WriteBytesExt};
use crc::Crc;
use num_traits::ToPrimitive;
use std::io::{Cursor, Read, Seek, SeekFrom};
use std::panic::AssertUnwindSafe;
use std::sync::Arc;

/// A CHD (MAME Compressed Hunks of Data) file.
pub struct Chd<F: Read + Seek> {
    pub(crate) file: F,
    pub(crate) header: Header,
    parent: Option<Box<Chd<F>>>,
    map: Arc<Map>,
    // codecs contain Box<dyn CompressionCodec> which are all UnwindSafe.
    codecs: AssertUnwindSafe<Codecs>,
}

impl<F: Read + Seek> Chd<F> {
    /// Open a CHD file from a `Read + Seek` stream. Optionally provide a parent of the same stream
    /// type.
    ///
    /// The CHD header and hunk map are read and validated immediately.
    ///
    /// If the CHD file requires a parent, and a parent is provided, the parent hash is
    /// validated. If hash validation fails, returns [`Error::InvalidParent`].
    ///
    /// If the CHD file does not require a parent, and a parent is provided, returns
    /// [`Error::InvalidParameter`].
    /// If no parent CHD is provided and the file requires a parent, then the presence of the parent
    /// will not be immediately validated. However, calls to [`read_hunk_in`](crate::chd_rs::Hunk::read_hunk_in)
    /// will fail with [`Error::RequiresParent`] when a hunk is read that
    /// refers to the parent CHD.
    pub fn open(mut file: F, parent: Option<Box<Chd<F>>>) -> Result<Chd<F>> {
        let header = Header::try_read_header(&mut file)?;
        // No point in checking writable because traits are read only.
        // In the future if we want to support a Write feature, will need to ensure writable.

        Self::validate_parent(&header, parent.as_deref())?;

        let map = Arc::new(Map::try_read_map(&header, &mut file)?);
        let codecs = AssertUnwindSafe(header.create_compression_codecs()?);

        Ok(Chd {
            file,
            header,
            parent,
            map,
            codecs,
        })
    }

    fn validate_parent(header: &Header, parent: Option<&Chd<F>>) -> Result<()> {
        if let Some(p) = parent {
            if !header.has_parent() {
                return Err(Error::InvalidParameter);
            }
            if p.header().sha1() != header.parent_sha1() {
                return Err(Error::InvalidParent);
            }
            // should be None for V4+
            if p.header().md5() != header.parent_md5() {
                return Err(Error::InvalidParent);
            }
        }

        Ok(())
    }

    pub(crate) fn reader_metadata(&self) -> ChdReaderMetadata {
        ChdReaderMetadata {
            header: self.header.clone(),
            map: Arc::clone(&self.map),
            parent: self
                .parent
                .as_ref()
                .map(|parent| Box::new(parent.reader_metadata())),
        }
    }

    /// Returns a reference to the CHD header for this CHD file.
    pub fn header(&self) -> &Header {
        &self.header
    }

    /// Returns an iterator over references to metadata entries for this CHD file.
    ///
    /// The contents of each metadata entry are lazily read.
    pub fn metadata_refs(&mut self) -> MetadataRefs<'_, F> {
        let offset = self.header().meta_offset();
        if let Some(offset) = offset {
            MetadataRefs::from_stream(&mut self.file, offset)
        } else {
            MetadataRefs::dead(&mut self.file)
        }
    }

    /// Returns the hunk map of this CHD File.
    pub fn map(&self) -> &Map {
        &self.map
    }

    /// Returns a reference to the given hunk in this CHD file.
    ///
    /// If the requested hunk is larger than the number of hunks in the CHD file,
    /// returns `Error::HunkOutOfRange`.
    pub fn hunk(&mut self, hunk_num: u32) -> Result<Hunk<'_, F>> {
        if hunk_num >= self.header.hunk_count() {
            return Err(Error::HunkOutOfRange);
        }
        Ok(Hunk {
            inner: self,
            hunk_num,
        })
    }

    /// Allocates a buffer with the same length as the hunk size of this CHD file.
    pub fn get_hunksized_buffer(&self) -> Vec<u8> {
        let hunk_size = self.header.hunk_size() as usize;
        vec![0u8; hunk_size]
    }

    /// Consumes the `Chd` and returns the underlying reader and parent if present.
    pub fn into_inner(self) -> (F, Option<Box<Chd<F>>>) {
        (self.file, self.parent)
    }

    /// Returns a mutable reference to the inner stream.
    pub fn inner(&mut self) -> &mut F {
        &mut self.file
    }

    /// Returns a mutable reference to the inner parent stream if present.
    pub fn inner_parent(&mut self) -> Option<&mut F> {
        self.parent.as_deref_mut().map(|f| f.inner())
    }
}

impl ChdReaderMetadata {
    /// The CRC-16 a V5 map stores for each of the first `count` decoded hunks. Repeated hunks
    /// follow the earlier hunk they copy. `None` when any of them has none: an uncompressed map,
    /// a map before V5, or a hunk held by a parent CHD.
    ///
    /// The V5 map layout is in
    /// [chd.cpp](https://github.com/mamedev/mame/blob/74b9fae5a3ca3c99828fe41da154e3c84951414e/src/lib/util/chd.cpp).
    pub(crate) fn stored_hunk_crc16s(&self, count: u32) -> Option<Vec<u16>> {
        (0..count)
            .map(|hunk| self.stored_hunk_crc16(hunk))
            .collect()
    }

    fn stored_hunk_crc16(&self, mut hunk: u32) -> Option<u16> {
        loop {
            let MapEntry::V5Compressed(entry) = self.map.get_entry(hunk as usize)? else {
                return None;
            };
            match entry.hunk_type().ok()? {
                CompressionTypeV5::CompressionType0
                | CompressionTypeV5::CompressionType1
                | CompressionTypeV5::CompressionType2
                | CompressionTypeV5::CompressionType3
                | CompressionTypeV5::CompressionNone => return Some(entry.hunk_crc()),
                // A repeated hunk always names an earlier one, which also bounds this loop.
                CompressionTypeV5::CompressionSelf => {
                    let earlier = u32::try_from(entry.block_offset()).ok()?;
                    if earlier >= hunk {
                        return None;
                    }
                    hunk = earlier;
                }
                _ => return None,
            }
        }
    }

    /// The reader MUST refer to the same file used to parse this header and map.
    pub(crate) fn open<F: Read + Seek>(
        &self,
        file: F,
        parent: Option<Box<Chd<F>>>,
    ) -> Result<Chd<F>> {
        Chd::validate_parent(&self.header, parent.as_deref())?;
        Ok(Chd {
            file,
            header: self.header.clone(),
            parent,
            map: Arc::clone(&self.map),
            codecs: AssertUnwindSafe(self.header.create_compression_codecs()?),
        })
    }
}

/// A reference to a compressed Hunk in a CHD file.
pub struct Hunk<'a, F: Read + Seek> {
    inner: &'a mut Chd<F>,
    hunk_num: u32,
}

impl<'a, F: Read + Seek> Hunk<'a, F> {
    /// Buffer the compressed bytes into the hunk buffer.
    fn read_compressed_in(
        &mut self,
        map_entry: CompressedEntryProof,
        comp_buf: &mut Vec<u8>,
    ) -> Result<()> {
        let offset = map_entry.block_offset();
        let length = map_entry.block_size();

        comp_buf.resize(length as usize, 0);

        self.inner.file.seek(SeekFrom::Start(offset))?;
        let read = self.inner.file.read(comp_buf)?;
        if read != length as usize {
            return Err(Error::ReadError);
        }
        Ok(())
    }

    fn read_uncompressed(
        &mut self,
        map_entry: UncompressedEntryProof,
        dest: &mut [u8],
    ) -> Result<usize> {
        let offset = map_entry.block_offset();
        let length = map_entry.block_size();

        if dest.len() != length as usize {
            return Err(Error::InvalidParameter);
        }
        self.inner.file.seek(SeekFrom::Start(offset))?;
        let read = self.inner.file.read(dest)?;
        Ok(read)
    }

    /// Follow a copy-from-self reference to the hunk that stores the data.
    ///
    /// The references are followed here, not by reading each hunk in turn.
    /// So references that loop return an error instead of overflowing the stack.
    fn self_reference(&mut self, block_off: u64) -> Result<Hunk<'_, F>> {
        let mut hunk_num = block_off as u32;
        for _ in 0..self.inner.header.hunk_count() {
            hunk_num = match self.inner.map().get_entry(hunk_num as usize) {
                Some(MapEntry::V5Compressed(entry))
                    if matches!(entry.hunk_type(), Ok(CompressionTypeV5::CompressionSelf)) =>
                {
                    entry.block_offset() as u32
                }
                Some(MapEntry::LegacyEntry(entry))
                    if matches!(entry.hunk_type(), Ok(CompressionTypeLegacy::SelfHunk)) =>
                {
                    entry.block_offset() as u32
                }
                _ => return self.inner.hunk(hunk_num),
            };
        }
        Err(Error::InvalidData)
    }

    fn read_hunk_legacy(&mut self, comp_buf: &mut Vec<u8>, dest: &mut [u8]) -> Result<usize> {
        let map_entry = self
            .inner
            .map()
            .get_entry(self.hunk_num as usize)
            .ok_or(Error::HunkOutOfRange)?;

        match map_entry {
            MapEntry::LegacyEntry(entry) => {
                let block_len = entry.block_size() as usize;
                let block_crc = entry.hunk_crc();
                let block_off = entry.block_offset();

                match entry.hunk_type()? {
                    CompressionTypeLegacy::Compressed => {
                        // buffer the compressed data
                        let proof = entry.prove_compressed()?;
                        self.read_compressed_in(proof, comp_buf)?;
                        let res = &self
                            .inner
                            .codecs
                            .first_mut()
                            .decompress(&comp_buf[..block_len], dest)?;

                        Crc::<u32>::verify_block_checksum(block_crc, dest, res.total_out())
                    }
                    CompressionTypeLegacy::Uncompressed => {
                        let proof = entry.prove_uncompressed()?;
                        let res = self.read_uncompressed(proof, dest)?;
                        Crc::<u32>::verify_block_checksum(block_crc, dest, res)
                    }
                    CompressionTypeLegacy::Mini => {
                        let mut cursor = Cursor::new(dest);
                        cursor.write_u64::<BigEndian>(entry.block_offset())?;
                        let dest = cursor.into_inner();
                        let mut bytes_read_into = std::mem::size_of::<u64>();

                        // todo: optimize this operation
                        for off in
                            std::mem::size_of::<u64>()..self.inner.header().hunk_size() as usize
                        {
                            dest[off] = dest[off - 8];
                            bytes_read_into += 1;
                        }

                        Crc::<u32>::verify_block_checksum(block_crc, dest, bytes_read_into)
                    }
                    CompressionTypeLegacy::SelfHunk => {
                        let mut self_hunk = self.self_reference(block_off)?;
                        let res = self_hunk.read_hunk_in(comp_buf, dest)?;
                        Ok(res)
                    }
                    CompressionTypeLegacy::ParentHunk => match self.inner.parent.as_deref_mut() {
                        None => Err(Error::RequiresParent),
                        Some(parent) => {
                            let mut parent = parent.hunk(block_off as u32)?;
                            let res = parent.read_hunk_in(comp_buf, dest)?;
                            Ok(res)
                        }
                    },
                    CompressionTypeLegacy::ExternalCompressed => Err(Error::UnsupportedFormat),
                    CompressionTypeLegacy::Invalid => Err(Error::InvalidData),
                }
            }
            _ => Err(Error::InvalidParameter),
        }
    }

    /// Reads a V5 hunk that refers to `block_off` units into the parent, across two parent hunks
    /// when it does not start on a hunk boundary.
    fn read_v5_parent_reference(
        &mut self,
        block_off: u64,
        comp_buf: &mut Vec<u8>,
        dest: &mut [u8],
    ) -> Result<usize> {
        let hunk_bytes = self.inner.header().hunk_size();
        let unit_bytes = self.inner.header().unit_bytes();
        if !hunk_bytes.is_multiple_of(unit_bytes) {
            return Err(Error::InvalidData);
        }
        let units_in_hunk = hunk_bytes / unit_bytes;

        match self.inner.parent.as_deref_mut() {
            None => Err(Error::RequiresParent),
            Some(parent) => {
                let mut buf = vec![0u8; hunk_bytes as usize];

                let mut parent_hunk = parent.hunk(block_off as u32 / units_in_hunk)?;
                let res_1 = parent_hunk.read_hunk_in(comp_buf, &mut buf)?;

                if block_off.is_multiple_of(units_in_hunk as u64) {
                    dest.copy_from_slice(&buf);
                    return Ok(res_1);
                }

                let remainder_in_hunk = block_off as usize % units_in_hunk as usize;
                let hunk_split = (units_in_hunk as usize - remainder_in_hunk) * unit_bytes as usize;

                dest[..hunk_split]
                    .copy_from_slice(&buf[remainder_in_hunk * unit_bytes as usize..][..hunk_split]);

                let mut parent_hunk = parent.hunk((block_off as u32 / units_in_hunk) + 1)?;
                let _res_2 = parent_hunk.read_hunk_in(comp_buf, &mut buf)?;

                dest[hunk_split..].copy_from_slice(
                    &buf[..remainder_in_hunk * self.inner.header().unit_bytes() as usize],
                );
                // Parent references have no CRC.
                Ok(hunk_split + remainder_in_hunk * unit_bytes as usize)
            }
        }
    }

    fn read_hunk_v5(&mut self, comp_buf: &mut Vec<u8>, dest: &mut [u8]) -> Result<usize> {
        let map_entry = self
            .inner
            .map()
            .get_entry(self.hunk_num as usize)
            .ok_or(Error::HunkOutOfRange)?;

        let has_parent = self.inner.header.has_parent();

        match map_entry {
            MapEntry::V5Compressed(entry) => {
                let block_off = entry.block_offset();
                let block_crc = Some(entry.hunk_crc());
                match entry.hunk_type()? {
                    comptype @ CompressionTypeV5::CompressionType0
                    | comptype @ CompressionTypeV5::CompressionType1
                    | comptype @ CompressionTypeV5::CompressionType2
                    | comptype @ CompressionTypeV5::CompressionType3 => {
                        // buffer the compressed data
                        let proof = entry.prove_compressed()?;

                        self.read_compressed_in(proof, comp_buf)?;

                        if let Some(codec) = self.inner.codecs.get_mut(comptype.to_usize().unwrap())
                        {
                            let res = codec.decompress(comp_buf, dest)?;
                            Crc::<u16>::verify_block_checksum(block_crc, dest, res.total_out())
                        } else {
                            Err(Error::UnsupportedFormat)
                        }
                    }
                    CompressionTypeV5::CompressionNone => {
                        let proof = entry.prove_uncompressed()?;
                        let res = self.read_uncompressed(proof, dest)?;
                        Crc::<u16>::verify_block_checksum(block_crc, dest, res)
                    }
                    CompressionTypeV5::CompressionSelf => {
                        let mut self_hunk = self.self_reference(block_off)?;
                        let res = self_hunk.read_hunk_in(comp_buf, dest)?;
                        Ok(res)
                    }
                    CompressionTypeV5::CompressionParent => {
                        self.read_v5_parent_reference(block_off, comp_buf, dest)
                    }
                    _ => Err(Error::UnsupportedFormat),
                }
            }
            MapEntry::V5Uncompressed(entry) => {
                match (entry.block_offset(), has_parent) {
                    (0, false) => {
                        dest.fill(0);
                        Ok(dest.len())
                    }
                    (0, true) => {
                        if let Some(parent) = self.inner.parent.as_deref_mut() {
                            let mut parent = parent.hunk(self.hunk_num)?;
                            let res = parent.read_hunk_in(comp_buf, dest)?;
                            Ok(res)
                        } else {
                            Err(Error::RequiresParent)
                        }
                    }
                    (_offset, _) => {
                        // read_uncompressed will handle the proper offset for us automatically.
                        let proof = entry.prove_uncompressed()?;
                        let res = self.read_uncompressed(proof, dest)?;
                        Ok(res)
                    }
                }
            }
            MapEntry::LegacyEntry(_) => Err(Error::InvalidParameter),
        }
    }

    /// Decompresses the hunk into output, using the provided temporary buffer to hold the
    /// compressed hunk. The size of the output buffer must be equal to the hunk size of the
    /// CHD file.
    ///
    /// Returns the number of bytes decompressed on success, which should be the length of
    /// the output buffer.
    ///
    /// If the hunk refers to a parent CHD that was not provided, this will return
    /// [`Error::RequiresParent`].
    ///
    /// If the provided output buffer is the wrong length, this will return
    /// [`Error::OutOfMemory`].
    pub fn read_hunk_in(
        &mut self,
        compressed_buffer: &mut Vec<u8>,
        output: &mut [u8],
    ) -> Result<usize> {
        if output.len() != self.inner.header.hunk_size() as usize {
            return Err(Error::OutOfMemory);
        }

        match self.inner.map() {
            Map::V5(_) => self.read_hunk_v5(compressed_buffer, output),
            Map::Legacy(_) => self.read_hunk_legacy(compressed_buffer, output),
        }
    }

    /// Read the raw, compressed contents of the hunk into the provided buffer.
    ///
    /// Returns the number of bytes read on success.
    pub fn read_raw_in(&mut self, output: &mut Vec<u8>) -> Result<usize> {
        let map_entry = self
            .inner
            .map()
            .get_entry(self.hunk_num as usize)
            .ok_or(Error::HunkOutOfRange)?;

        let (offset, size) = match map_entry {
            MapEntry::V5Compressed(map_entry) => (map_entry.block_offset(), map_entry.block_size()),
            MapEntry::V5Uncompressed(map_entry) => {
                (map_entry.block_offset(), map_entry.block_size())
            }
            MapEntry::LegacyEntry(map_entry) => (map_entry.block_offset(), map_entry.block_size()),
        };

        output.resize(size as usize, 0);
        self.inner.file.seek(SeekFrom::Start(offset))?;
        let read = self.inner.file.read(output)?;
        Ok(read)
    }

    #[allow(clippy::len_without_is_empty)]
    /// Returns the length of this hunk in bytes.
    pub fn len(&self) -> usize {
        self.inner.header.hunk_size() as usize
    }
}

pub(crate) enum Codecs {
    Single(Box<dyn CompressionCodec>),
    Four([Box<dyn CompressionCodec>; 4]),
}

impl Codecs {
    pub fn first_mut(&mut self) -> &mut Box<dyn CompressionCodec> {
        match self {
            Codecs::Single(c) => c,
            Codecs::Four([c, ..]) => c,
        }
    }

    pub fn get_mut(&mut self, index: usize) -> Option<&mut Box<dyn CompressionCodec>> {
        if index == 0 {
            match self {
                Codecs::Single(c) => Some(c),
                Codecs::Four([c, ..]) => Some(c),
            }
        } else {
            match self {
                Codecs::Four(a) => Some(&mut a[index]),
                _ => None,
            }
        }
    }
}

#[cfg(test)]
mod shared_reader_tests {
    use super::*;
    use crate::chd_rs::header::CodecType;
    use crate::chd_rs::read::ChdReader;
    use crate::chd_rs::write::{ChdWriteOptions, ChdWriter};
    use std::io::Write;

    #[test]
    fn chd_shared_metadata_keeps_maps_and_independent_read_positions() {
        for compressed in [false, true] {
            let mut options = ChdWriteOptions::new(4096, 512);
            if compressed {
                options = options.compression(&[CodecType::ZLibV5]);
            }
            let data: Vec<_> = (0..4096 * 3 + 123).map(|i| (i % 251) as u8).collect();
            let mut writer = ChdWriter::new(Cursor::new(Vec::new()), options).unwrap();
            writer.write_all(&data).unwrap();
            let file = writer.finish().unwrap().into_inner();
            let original = Chd::open(Cursor::new(&file), None).unwrap();
            let metadata = original.reader_metadata();
            let first = metadata.open(Cursor::new(&file), None).unwrap();
            let second = metadata.open(Cursor::new(&file), None).unwrap();
            assert!(Arc::ptr_eq(&original.map, &first.map));
            assert!(Arc::ptr_eq(&first.map, &second.map));
            drop(original);
            drop(metadata);
            let mut first = ChdReader::new(first);
            let mut second = ChdReader::new(second);
            let mut tail = Vec::new();
            first.seek(SeekFrom::Start(4096 + 17)).unwrap();
            first.read_to_end(&mut tail).unwrap();
            assert_eq!(tail, data[4096 + 17..]);
            let mut all = Vec::new();
            second.read_to_end(&mut all).unwrap();
            assert_eq!(all, data);
        }
    }

    #[test]
    fn chd_shared_parent_map_decodes_unaligned_parent_references() {
        let options = ChdWriteOptions::new(4096, 512).compression(&[CodecType::ZLibV5]);
        let data: Vec<_> = (0..4096 * 3)
            .map(|i| ((i * 17 + i / 251) % 256) as u8)
            .collect();
        let mut writer = ChdWriter::new(Cursor::new(Vec::new()), options.clone()).unwrap();
        writer.write_all(&data).unwrap();
        let parent_file = writer.finish().unwrap().into_inner();
        let mut parent = Chd::open(Cursor::new(&parent_file), None).unwrap();
        let mut writer =
            ChdWriter::with_parent(Cursor::new(Vec::new()), options, &mut parent).unwrap();
        let child_data = &data[512..4096 * 2 + 512];
        writer.write_all(child_data).unwrap();
        let child_file = writer.finish().unwrap().into_inner();
        let child = Chd::open(Cursor::new(&child_file), Some(Box::new(parent))).unwrap();
        let metadata = child.reader_metadata();
        let parent = metadata
            .parent
            .as_ref()
            .unwrap()
            .open(Cursor::new(&parent_file), None)
            .unwrap();
        assert!(Arc::ptr_eq(
            &child.parent.as_ref().unwrap().map,
            &parent.map
        ));
        let reopened = metadata
            .open(Cursor::new(&child_file), Some(Box::new(parent)))
            .unwrap();
        assert!(Arc::ptr_eq(&child.map, &reopened.map));
        drop(child);
        drop(metadata);
        let mut decoded = Vec::new();
        ChdReader::new(reopened).read_to_end(&mut decoded).unwrap();
        assert_eq!(decoded, child_data);
    }

    #[test]
    fn a_parent_reference_across_two_hunks_reports_the_whole_hunk() {
        let options = ChdWriteOptions::new(4096, 512).compression(&[CodecType::ZLibV5]);
        let data: Vec<_> = (0..4096 * 3)
            .map(|i| ((i * 17 + i / 251) % 256) as u8)
            .collect();
        let mut writer = ChdWriter::new(Cursor::new(Vec::new()), options.clone()).unwrap();
        writer.write_all(&data).unwrap();
        let mut parent = Chd::open(writer.finish().unwrap(), None).unwrap();
        for units in [0, 1, 5] {
            let mut writer =
                ChdWriter::with_parent(Cursor::new(Vec::new()), options.clone(), &mut parent)
                    .unwrap();
            let child_data = &data[512 * units..][..4096];
            writer.write_all(child_data).unwrap();
            let child_file = writer.finish().unwrap();
            let mut child = Chd::open(child_file, Some(Box::new(parent))).unwrap();
            let mut out = child.get_hunksized_buffer();
            let read = child
                .hunk(0)
                .unwrap()
                .read_hunk_in(&mut Vec::new(), &mut out)
                .unwrap();
            assert_eq!(read, 4096, "{units} units into the parent");
            assert_eq!(out, child_data);
            parent = *child.into_inner().1.unwrap();
        }
    }
}
