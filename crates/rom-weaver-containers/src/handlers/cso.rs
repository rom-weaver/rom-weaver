use super::*;
use rom_weaver_checksum::parallel_hashing_pays_off;
use tracing::{debug, trace};

/// Decoded bytes per extract task (4 MiB). Twice as many decoded tasks as threads are in
/// flight, so this sets peak memory.
const CSO_EXTRACT_TASK_BYTES: u64 = 0x40_0000;

/// The high bit of an index entry; the low 31 bits are the block's position.
pub(crate) const CSO_INDEX_FLAG: u32 = 0x8000_0000;

/// The two images that share one header, index, and block layout.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CsoKind {
    /// `CISO`: deflate blocks, or deflate and LZ4 blocks in version 2.
    Cso,
    /// `ZISO`: LZ4 blocks.
    Zso,
}

impl CsoKind {
    pub(crate) const fn magic(self) -> [u8; 4] {
        match self {
            Self::Cso => CSO_SIGNATURE,
            Self::Zso => ZSO_SIGNATURE,
        }
    }

    fn from_magic(magic: &[u8]) -> Option<Self> {
        [Self::Cso, Self::Zso]
            .into_iter()
            .find(|kind| magic == kind.magic())
    }

    /// The highest header version this reader decodes.
    const fn max_version(self) -> u8 {
        match self {
            Self::Cso => 2,
            Self::Zso => 1,
        }
    }
}

/// What the high bit of an index entry says about its block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CsoBlockScheme {
    /// CSO v0 and v1: the bit marks a raw block, the rest are raw deflate.
    Deflate,
    /// CSO v2: the bit marks LZ4 over deflate, and a block's stored length marks a raw one.
    Mixed,
    /// ZSO: the bit marks a raw block, the rest are bare LZ4.
    Lz4,
}

#[derive(Clone, Debug)]
struct CsoExtractTask {
    index: usize,
    offset: u64,
    len: u64,
}

#[derive(Debug)]
struct CsoDecodedExtractChunk {
    index: usize,
    data: Vec<u8>,
}

struct ExactCsoFileReader {
    file: File,
}

impl ExactCsoFileReader {
    fn open(path: &Path) -> std::result::Result<Self, io::Error> {
        Ok(Self {
            file: File::open(path)?,
        })
    }
}

impl ciso::read::Read for ExactCsoFileReader {
    type ReadError = io::Error;

    fn size(&mut self) -> std::result::Result<u64, io::Error> {
        self.file.seek(SeekFrom::End(0))
    }

    fn read(&mut self, pos: u64, buf: &mut [u8]) -> std::result::Result<(), io::Error> {
        self.file.seek(SeekFrom::Start(pos))?;
        self.file.read_exact(buf)?;
        Ok(())
    }
}

enum CsoSourceReader {
    Single(ExactCsoFileReader),
    Split(SplitFileReader<io::Error, ExactCsoFileReader>),
}

impl ciso::read::Read for CsoSourceReader {
    type ReadError = io::Error;

    fn size(&mut self) -> std::result::Result<u64, io::Error> {
        match self {
            Self::Single(reader) => ciso::read::Read::size(reader),
            Self::Split(reader) => ciso::read::Read::size(reader),
        }
    }

    fn read(&mut self, pos: u64, buf: &mut [u8]) -> std::result::Result<(), io::Error> {
        match self {
            Self::Single(reader) => ciso::read::Read::read(reader, pos, buf),
            Self::Split(reader) => ciso::read::Read::read(reader, pos, buf),
        }
    }
}

struct CsoReader<R> {
    source: R,
    layout: Arc<CsoLayout>,
}

struct CsoLayout {
    logical_bytes: u64,
    block_size: usize,
    alignment: u8,
    scheme: CsoBlockScheme,
    source_size: u64,
    index: Vec<u32>,
}

/// Decodes an LZ4 block until `out_len` bytes exist, ignoring any trailing alignment padding.
fn decode_lz4_prefix(src: &[u8], out_len: usize) -> Option<Vec<u8>> {
    fn length(src: &[u8], position: &mut usize, mut value: usize) -> Option<usize> {
        if value != 15 {
            return Some(value);
        }
        for &byte in src.get(*position..)? {
            *position += 1;
            value = value.checked_add(usize::from(byte))?;
            if byte != 255 {
                return Some(value);
            }
        }
        None
    }
    let mut out = Vec::with_capacity(out_len);
    let mut position = 0;
    while out.len() < out_len {
        let token = *src.get(position)?;
        position += 1;
        let literals = length(src, &mut position, usize::from(token >> 4))?;
        let literal_end = position.checked_add(literals)?;
        if literals > out_len - out.len() {
            return None;
        }
        out.extend_from_slice(src.get(position..literal_end)?);
        position = literal_end;
        if out.len() == out_len {
            break;
        }
        let offset = usize::from(u16::from_le_bytes([
            *src.get(position)?,
            *src.get(position + 1)?,
        ]));
        position += 2;
        if offset == 0 || offset > out.len() {
            return None;
        }
        let matched = length(src, &mut position, usize::from(token & 15))?.checked_add(4)?;
        if matched > out_len - out.len() {
            return None;
        }
        for _ in 0..matched {
            out.push(out[out.len() - offset]);
        }
    }
    Some(out)
}

type CsoImageReader = CsoReader<CsoSourceReader>;

struct CsoHeader {
    uncompressed_size: u64,
    block_size: u32,
    scheme: CsoBlockScheme,
    alignment: u8,
}

impl CsoHeader {
    fn parse(bytes: &[u8; 24]) -> io::Result<Self> {
        let invalid =
            |message: &str| io::Error::new(io::ErrorKind::InvalidData, message.to_owned());
        let kind =
            CsoKind::from_magic(&bytes[0..4]).ok_or_else(|| invalid("Invalid CSO header"))?;
        let version = bytes[20];
        if version > kind.max_version() {
            return Err(invalid("Unsupported CSO version"));
        }
        let scheme = match (kind, version) {
            (CsoKind::Zso, _) => CsoBlockScheme::Lz4,
            (CsoKind::Cso, 0 | 1) => CsoBlockScheme::Deflate,
            (CsoKind::Cso, _) => CsoBlockScheme::Mixed,
        };
        // The original v1 `ciso` tool leaves the header size at 0; v2 requires 24.
        // GameCube CISO stores its block size here, so it is still rejected.
        let header_size = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
        if header_size != 24 && !(header_size == 0 && scheme == CsoBlockScheme::Deflate) {
            return Err(invalid("Invalid CSO header"));
        }
        let mut size = [0; 8];
        size.copy_from_slice(&bytes[8..16]);
        Ok(Self {
            uncompressed_size: u64::from_le_bytes(size),
            block_size: u32::from_le_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]),
            scheme,
            alignment: bytes[21],
        })
    }
}

impl<R: ciso::read::Read<ReadError = io::Error>> CsoReader<R> {
    fn invalid(message: &str) -> io::Error {
        io::Error::new(io::ErrorKind::InvalidData, message)
    }

    fn new(mut source: R) -> io::Result<Self> {
        let mut bytes = [0; 24];
        source.read(0, &mut bytes)?;
        // The `ciso` header parser rejects every version except 2, so the header is read here.
        let header = CsoHeader::parse(&bytes)?;
        let block_size = header.block_size as usize;
        if block_size == 0 || block_size > 16 * 1024 * 1024 || header.alignment > 31 {
            return Err(Self::invalid("invalid CSO block size or alignment"));
        }
        let blocks = header.uncompressed_size.div_ceil(block_size as u64);
        let table_bytes = blocks
            .checked_add(1)
            .and_then(|count| count.checked_mul(4))
            .ok_or_else(|| Self::invalid("CSO index size overflow"))?;
        let data_start = 24_u64
            .checked_add(table_bytes)
            .ok_or_else(|| Self::invalid("CSO index offset overflow"))?;
        let source_size = source.size()?;
        if data_start > source_size {
            return Err(Self::invalid("CSO index extends beyond source"));
        }
        let table_len = usize::try_from(table_bytes)
            .map_err(|_| Self::invalid("CSO index exceeds address space"))?;
        let mut table = vec![0; table_len];
        source.read(24, &mut table)?;
        let index = table
            .chunks_exact(4)
            .map(|bytes| u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
            .collect::<Vec<_>>();
        let mut previous = data_start;
        for entry in &index {
            let offset = u64::from(entry & !CSO_INDEX_FLAG) << header.alignment;
            if offset < previous || offset > source_size {
                return Err(Self::invalid(
                    "CSO block offsets are unordered or outside source",
                ));
            }
            previous = offset;
        }
        Ok(Self {
            source,
            layout: Arc::new(CsoLayout {
                logical_bytes: header.uncompressed_size,
                block_size,
                alignment: header.alignment,
                scheme: header.scheme,
                source_size,
                index,
            }),
        })
    }

    fn file_size(&self) -> u64 {
        self.layout.logical_bytes
    }

    fn read_deflate_block(
        &mut self,
        start: u64,
        end: u64,
        block_len: usize,
    ) -> io::Result<Vec<u8>> {
        let stored_len = usize::try_from(end - start)
            .ok()
            .filter(|len| {
                *len != 0 && *len <= self.layout.block_size + self.layout.block_size / 255 + 64
            })
            .ok_or_else(|| Self::invalid("invalid CSO deflate block length"))?;
        let mut stored = vec![0; stored_len];
        self.source.read(start, &mut stored)?;
        let mut decoded = vec![0; block_len];
        if flate2::read::DeflateDecoder::new(stored.as_slice())
            .read_exact(&mut decoded)
            .is_err()
        {
            // Hand back the stored bytes only when the block is exactly its logical length.
            if self.layout.scheme == CsoBlockScheme::Mixed && stored_len == block_len {
                trace!(
                    block_len,
                    "cso v2 final block is not deflate, reading it raw"
                );
                return Ok(stored);
            }
            return Err(Self::invalid("invalid CSO deflate block"));
        }
        trace!(stored_len, block_len, "cso deflate block");
        Ok(decoded)
    }

    /// Decodes a v2 block with the index high bit set. The `ciso` crate prefixes the LZ4 data
    /// with a 4-byte length; maxcso stores the bare LZ4 block, possibly followed by padding.
    fn read_lz4_block(&mut self, start: u64, end: u64, block_len: usize) -> io::Result<Vec<u8>> {
        let span = end - start;
        let max_stored = self.layout.block_size + self.layout.block_size / 255 + 16;
        if span >= 4 {
            let mut length = [0; 4];
            self.source.read(start, &mut length)?;
            let length = u32::from_le_bytes(length);
            let stored_len = (length & 0x7fff_ffff) as usize;
            if stored_len != 0 && stored_len <= max_stored && stored_len as u64 <= span - 4 {
                let mut stored = vec![0; stored_len];
                self.source.read(start + 4, &mut stored)?;
                let decoded = if length & 0x8000_0000 != 0 {
                    (stored_len == block_len || stored_len == self.layout.block_size)
                        .then_some(stored)
                } else {
                    let mut decoded = vec![0; self.layout.block_size];
                    lz4_flex::block::decompress_into(&stored, &mut decoded)
                        .ok()
                        .filter(|decoded_len| {
                            *decoded_len == block_len || *decoded_len == self.layout.block_size
                        })
                        .map(|_| decoded)
                };
                if let Some(mut decoded) = decoded {
                    trace!(stored_len, block_len, "cso ciso-layout lz4 block");
                    decoded.truncate(block_len);
                    return Ok(decoded);
                }
            }
        }
        // maxcso stores a block raw once its aligned compressed length reaches `block_size`,
        // so a bare LZ4 span is always shorter than that.
        if span == 0 || span >= self.layout.block_size as u64 {
            return Err(Self::invalid("invalid CSO LZ4 block length"));
        }
        self.read_bare_lz4_block(start, span as usize, block_len)
    }

    /// Decodes a block that is one bare LZ4 block, possibly followed by padding.
    fn read_bare_lz4_block(
        &mut self,
        start: u64,
        stored_len: usize,
        block_len: usize,
    ) -> io::Result<Vec<u8>> {
        let mut stored = vec![0; stored_len];
        self.source.read(start, &mut stored)?;
        // maxcso zero-pads the last block to `block_size` before compressing, so the LZ4 data
        // normally encodes a full block; other writers may encode only the logical bytes.
        let mut decoded = decode_lz4_prefix(&stored, self.layout.block_size);
        if decoded.is_none() && block_len != self.layout.block_size {
            decoded = decode_lz4_prefix(&stored, block_len);
        }
        let mut decoded =
            decoded.ok_or_else(|| Self::invalid("invalid CSO LZ4 compressed block"))?;
        decoded.truncate(block_len);
        trace!(stored_len, block_len, "cso bare lz4 block");
        Ok(decoded)
    }

    /// Decodes a compressed ZSO block. Padding can push its span past the longest LZ4 block. So only
    /// the bytes that can hold LZ4 data are read.
    fn read_zso_lz4_block(
        &mut self,
        start: u64,
        end: u64,
        block_len: usize,
    ) -> io::Result<Vec<u8>> {
        let max_stored = self.layout.block_size + self.layout.block_size / 255 + 16;
        let stored_len = (end - start).min(max_stored as u64) as usize;
        if stored_len == 0 {
            return Err(Self::invalid("invalid ZSO LZ4 block length"));
        }
        self.read_bare_lz4_block(start, stored_len, block_len)
    }

    fn read_offset(&mut self, mut pos: u64, mut output: &mut [u8]) -> io::Result<()> {
        if pos
            .checked_add(output.len() as u64)
            .is_none_or(|end| end > self.layout.logical_bytes)
        {
            return Err(Self::invalid("CSO read exceeds logical size"));
        }
        while !output.is_empty() {
            let block = (pos / self.layout.block_size as u64) as usize;
            let within = (pos % self.layout.block_size as u64) as usize;
            let entry = self.layout.index[block];
            let start = u64::from(entry & !CSO_INDEX_FLAG) << self.layout.alignment;
            let mut end =
                u64::from(self.layout.index[block + 1] & !CSO_INDEX_FLAG) << self.layout.alignment;
            // The ciso writer rounds the final sentinel down to its alignment boundary.
            if block + 2 == self.layout.index.len()
                && self.layout.source_size - end < (1_u64 << self.layout.alignment)
            {
                end = self.layout.source_size;
            }
            let block_len = (self.layout.logical_bytes
                - block as u64 * self.layout.block_size as u64)
                .min(self.layout.block_size as u64) as usize;
            let count = output.len().min(block_len - within);
            let span = end - start;
            let flagged = entry & CSO_INDEX_FLAG != 0;
            let v2_lz4 = self.layout.scheme == CsoBlockScheme::Mixed && flagged;
            let raw = match self.layout.scheme {
                CsoBlockScheme::Deflate | CsoBlockScheme::Lz4 => flagged,
                // maxcso v2 stores a block raw when its compressed length (padding included)
                // reaches the header block size, even for a shorter final block.
                CsoBlockScheme::Mixed => !flagged && span >= self.layout.block_size as u64,
            };
            if raw {
                if span < block_len as u64 {
                    return Err(Self::invalid("CSO raw block is truncated"));
                }
                self.source
                    .read(start + within as u64, &mut output[..count])?;
            } else if v2_lz4 {
                let decoded = self.read_lz4_block(start, end, block_len)?;
                output[..count].copy_from_slice(&decoded[within..within + count]);
            } else if self.layout.scheme == CsoBlockScheme::Lz4 {
                let decoded = self.read_zso_lz4_block(start, end, block_len)?;
                output[..count].copy_from_slice(&decoded[within..within + count]);
            } else {
                // A final block shorter than `block_size` is normally deflated after maxcso pads
                // it. A v2 block whose stored length is exactly its logical length and does not
                // decode as deflate is read as raw bytes; any other damage is an error.
                let decoded = self.read_deflate_block(start, end, block_len)?;
                output[..count].copy_from_slice(&decoded[within..within + count]);
            }
            pos += count as u64;
            output = &mut output[count..];
        }
        Ok(())
    }
}

pub(crate) struct CsoContainerHandler {
    pub(crate) descriptor: &'static FormatDescriptor,
    pub(crate) kind: CsoKind,
}

impl CsoContainerHandler {
    pub(crate) const fn new(descriptor: &'static FormatDescriptor, kind: CsoKind) -> Self {
        Self { descriptor, kind }
    }

    fn open_split_source(&self, source: &Path) -> Result<Option<CsoSourceReader>> {
        let file_extension = source.extension().and_then(|value| value.to_str());
        let Some(file_extension) = file_extension else {
            return Ok(None);
        };
        if !file_extension.eq_ignore_ascii_case(self.descriptor.name) {
            return Ok(None);
        }

        let source_base = source.with_extension("");
        let split_root = source_base
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|value| value == "1");
        if !split_root {
            return Ok(None);
        }

        let mut parts = Vec::new();
        for index in 1.. {
            let part_path = source_base.with_extension(format!("{index}.{file_extension}"));
            if !part_path.exists() {
                break;
            }
            parts.push(ExactCsoFileReader::open(&part_path).map_err(|error| {
                RomWeaverError::Validation(format!(
                    "failed to open {} split part `{}`: {error}",
                    self.descriptor.name,
                    part_path.display()
                ))
            })?);
        }

        if parts.is_empty() {
            return Ok(None);
        }

        let split_reader = SplitFileReader::new(parts).map_err(|error| {
            RomWeaverError::Validation(format!(
                "failed to open split {} source `{}`: {error}",
                self.descriptor.name,
                source.display()
            ))
        })?;
        Ok(Some(CsoSourceReader::Split(split_reader)))
    }

    fn open_source(&self, source: &Path) -> Result<CsoSourceReader> {
        if let Some(split_reader) = self.open_split_source(source)? {
            return Ok(split_reader);
        }
        let file = ExactCsoFileReader::open(source).map_err(|error| {
            RomWeaverError::Validation(format!(
                "failed to open {} source `{}`: {error}",
                self.descriptor.name,
                source.display()
            ))
        })?;
        Ok(CsoSourceReader::Single(file))
    }

    fn open_reader(&self, source: &Path) -> Result<CsoImageReader> {
        CsoReader::new(self.open_source(source)?).map_err(|error| {
            RomWeaverError::Validation(format!(
                "{} source `{}` is invalid: {error}",
                self.descriptor.name,
                source.display()
            ))
        })
    }

    fn output_name(&self, source: &Path) -> String {
        let file_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or(self.descriptor.name);
        let file_name_lower = file_name.to_ascii_lowercase();

        let own_extension = self
            .descriptor
            .extensions
            .iter()
            .find(|extension| file_name_lower.ends_with(**extension));
        let mut trimmed = match own_extension {
            Some(extension) => file_name[..file_name.len() - extension.len()].to_string(),
            None => Path::new(file_name)
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or(file_name)
                .to_string(),
        };
        if let Some(without_split_suffix) = trimmed.strip_suffix(".1") {
            trimmed = without_split_suffix.to_string();
        }

        let normalized = trimmed.trim().trim_matches('.');
        if normalized.is_empty() {
            format!("{}.iso", self.descriptor.name)
        } else {
            format!("{normalized}.iso")
        }
    }

    fn build_extract_tasks(&self, logical_bytes: u64) -> Vec<CsoExtractTask> {
        if logical_bytes == 0 {
            return Vec::new();
        }
        let mut tasks = Vec::new();
        let mut offset = 0_u64;
        let mut index = 0_usize;
        while offset < logical_bytes {
            let len = (logical_bytes - offset).min(CSO_EXTRACT_TASK_BYTES);
            tasks.push(CsoExtractTask { index, offset, len });
            offset = offset.saturating_add(len);
            index += 1;
        }
        tasks
    }

    /// Decode one task. `reader` starts empty. Opening the source can fail, so a worker's first task
    /// fills it.
    fn decode_extract_task(
        &self,
        reader: &mut Option<CsoImageReader>,
        source: &Path,
        layout: &Arc<CsoLayout>,
        task: &CsoExtractTask,
    ) -> Result<CsoDecodedExtractChunk> {
        let reader = match reader {
            Some(reader) => reader,
            None => reader.insert(CsoReader {
                source: self.open_source(source)?,
                layout: Arc::clone(layout),
            }),
        };
        self.decode_extract_task_from_reader(source, reader, task)
    }

    fn decode_extract_task_from_reader(
        &self,
        source: &Path,
        reader: &mut CsoImageReader,
        task: &CsoExtractTask,
    ) -> Result<CsoDecodedExtractChunk> {
        let read_len = usize::try_from(task.len).map_err(|_| {
            RomWeaverError::Validation("cso extract task length overflowed usize".into())
        })?;
        let mut decoded = vec![0_u8; read_len];
        reader
            .read_offset(task.offset, &mut decoded)
            .map_err(|error| {
                RomWeaverError::Validation(format!(
                    "{} extract failed while decoding `{}` chunk {} at offset {}: {error}",
                    self.descriptor.name,
                    source.display(),
                    task.index,
                    task.offset
                ))
            })?;
        Ok(CsoDecodedExtractChunk {
            index: task.index,
            data: decoded,
        })
    }

    fn extract_pipeline_messages() -> OrderedStreamingMessages {
        OrderedStreamingMessages {
            worker_closed: "cso extract workers ended before all chunks were consumed",
            result_closed: "cso extract pipeline ended before all chunks were produced",
        }
    }
}

impl ContainerHandlerOperations for CsoContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.descriptor
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        if file_starts_with(source, &self.kind.magic())
            && !super::gc_ciso::is_gamecube_ciso_file(source)
        {
            ProbeConfidence::Signature
        } else {
            ProbeConfidence::Extension
        }
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<OperationReport> {
        let compressed_bytes = fs::metadata(&request.source)?.len();
        let reader = self.open_reader(&request.source)?;
        let logical_bytes = reader.file_size();
        trace!(
            format = self.descriptor.name,
            compressed_bytes, logical_bytes, "cso probe"
        );
        Ok(OperationReport::succeeded(
            OperationFamily::Container,
            Some(self.descriptor.name.to_string()),
            "probe",
            format!(
                "{}: {} bytes compressed, {} bytes uncompressed",
                self.descriptor.name, compressed_bytes, logical_bytes
            ),
            Some(100.0),
            None,
        ))
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(vec![
            context.output_file_name(self.output_name(&request.source)),
        ])
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        fs::create_dir_all(&request.out_dir)?;

        let output_name = context.output_file_name(self.output_name(&request.source));
        request.ensure_single_output_selected(&output_name)?;

        let output_path = request.out_dir.join(&output_name);
        request.ensure_output_is_not_source(&output_path)?;
        let layout = self.open_reader(&request.source)?.layout;
        let logical_bytes = layout.logical_bytes;
        debug!(
            index_entries = layout.index.len(),
            "cso extract shared index ready"
        );
        let tasks = self.build_extract_tasks(logical_bytes);
        let extract_capability = ThreadCapability::parallel(Some(tasks.len().max(1)));
        let execution = context.plan_threads(extract_capability);
        debug!(
            format = self.descriptor.name,
            logical_bytes,
            tasks = tasks.len(),
            used_parallelism = execution.used_parallelism,
            effective_threads = execution.effective_threads,
            "cso extract start"
        );

        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let decode_threads = reserve_ordered_extract(
            context,
            &execution,
            OrderedExtract {
                parallel_hashing: parallel_hashing_pays_off(logical_bytes),
                task_count: tasks.len(),
                largest_task_bytes: CSO_EXTRACT_TASK_BYTES.min(logical_bytes),
            },
        )?;
        // Hash the decompressed output as it is written so a requested `--checksum` is computed
        // during extract instead of forcing the caller into a second full read of the output,
        // matching the libarchive/chd/rvz extract paths.
        let mut extract_writer = ExtractChunkWriter::new(
            context,
            &execution,
            self.descriptor.name,
            logical_bytes,
            &output_path,
            request.overwrite,
            None,
        )?;
        let source = request.source.clone();
        // Workers MUST share the validated layout and open independent source handles.
        let decode_result = if execution.used_parallelism {
            decode_tasks_ordered(
                &tasks,
                decode_threads,
                Self::extract_pipeline_messages(),
                |task: &CsoExtractTask| task.len,
                |reader, task| self.decode_extract_task(reader, &source, &layout, &task),
                |chunk: CsoDecodedExtractChunk, task_len| {
                    extract_writer.write(chunk.index, chunk.data, task_len)
                },
            )
        } else {
            let mut reader = None;
            tasks.iter().try_for_each(|task| {
                let chunk = self.decode_extract_task(&mut reader, &source, &layout, task)?;
                extract_writer.write(chunk.index, chunk.data, task.len)
            })
        };
        if let Err(error) = decode_result {
            // Close the output first: Windows cannot remove an open file.
            drop(extract_writer);
            let _ = fs::remove_file(&output_path);
            return Err(error);
        }
        let output_checksums = match extract_writer.finish(&output_path) {
            Ok(checksums) => checksums,
            Err(error) => {
                let _ = fs::remove_file(&output_path);
                return Err(error);
            }
        };

        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(self.descriptor.name.to_string()),
            "extract",
            format!(
                "extracted `{}` to `{}` (1 file, {} bytes written)",
                request.source.display(),
                output_path.display(),
                logical_bytes
            ),
            Some(100.0),
            Some(execution),
        );
        let report = attach_extract_checksum_details(report, output_checksums);
        Ok(attach_emitted_file_paths(report, &[output_path]))
    }

    fn validate_create(
        &self,
        request: &ContainerCreateRequest,
        _context: &OperationContext,
    ) -> Result<()> {
        self.plan_create(request).map(drop)
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.write_image(request, context)
    }
}

#[cfg(test)]
mod reader_regressions {
    use super::*;

    fn image_with_spans(
        block_size: u32,
        logical_bytes: u64,
        alignment: u8,
        index: &[u32],
        payload: &[u8],
    ) -> Vec<u8> {
        let mut bytes = ciso::layout::CSOHeader::new().serialize().to_vec();
        bytes[8..16].copy_from_slice(&logical_bytes.to_le_bytes());
        bytes[16..20].copy_from_slice(&block_size.to_le_bytes());
        bytes[21] = alignment;
        for entry in index {
            bytes.extend_from_slice(&entry.to_le_bytes());
        }
        bytes.extend_from_slice(payload);
        bytes
    }

    /// Encodes `data` as a CSO v1 image: odd blocks are stored raw (high index bit), even
    /// blocks are raw deflate, and every block starts on a `1 << alignment` boundary.
    fn v1_image(data: &[u8], block_size: usize, alignment: u8) -> Vec<u8> {
        let unit = 1_usize << alignment;
        let blocks = data.len().div_ceil(block_size);
        let table_len = 24 + (blocks + 1) * 4;
        let mut body = vec![0; table_len.next_multiple_of(unit) - table_len];
        let mut index = Vec::new();
        for (number, chunk) in data.chunks(block_size).enumerate() {
            let position = (table_len + body.len()) >> alignment;
            let (stored, flag) = if number % 2 == 1 {
                (chunk.to_vec(), 0x8000_0000_u32)
            } else {
                let mut encoder =
                    flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
                encoder.write_all(chunk).expect("deflate chunk");
                (encoder.finish().expect("finish deflate"), 0)
            };
            index.push(position as u32 | flag);
            body.extend_from_slice(&stored);
            body.resize(
                (table_len + body.len()).next_multiple_of(unit) - table_len,
                0,
            );
        }
        index.push(((table_len + body.len()) >> alignment) as u32);
        let mut bytes = Vec::from(*b"CISO");
        bytes.extend_from_slice(&24_u32.to_le_bytes());
        bytes.extend_from_slice(&(data.len() as u64).to_le_bytes());
        bytes.extend_from_slice(&(block_size as u32).to_le_bytes());
        bytes.extend_from_slice(&[1, alignment, 0, 0]);
        for entry in index {
            bytes.extend_from_slice(&entry.to_le_bytes());
        }
        bytes.extend_from_slice(&body);
        bytes
    }

    fn v1_payload(len: usize) -> Vec<u8> {
        (0..len).map(|i| ((i / 7) ^ (i % 5)) as u8).collect()
    }

    #[test]
    fn cso_v1_reads_deflate_and_raw_blocks_with_alignment() {
        for alignment in [0_u8, 2, 5] {
            for len in [2048 * 4, 2048 * 4 + 100] {
                let data = v1_payload(len);
                let bytes = v1_image(&data, 2048, alignment);
                let mut reader =
                    CsoReader::new(std::io::Cursor::new(bytes)).expect("valid v1 image");
                assert_eq!(reader.file_size(), len as u64);
                let mut output = vec![0; len];
                reader.read_offset(0, &mut output).expect("full v1 read");
                assert_eq!(output, data, "alignment {alignment} len {len}");
                let mut window = [0; 3000];
                reader
                    .read_offset(1000, &mut window)
                    .expect("cross-block read");
                assert_eq!(window, data[1000..4000]);
            }
        }
    }

    #[test]
    fn cso_shared_layout_readers_only_read_their_payload_ranges() {
        struct PayloadReader {
            bytes: std::io::Cursor<Vec<u8>>,
            data_start: u64,
        }

        impl ciso::read::Read for PayloadReader {
            type ReadError = io::Error;

            fn size(&mut self) -> io::Result<u64> {
                panic!("shared layout readers must not revalidate source size");
            }

            fn read(&mut self, pos: u64, buf: &mut [u8]) -> io::Result<()> {
                assert!(
                    pos >= self.data_start,
                    "header and index must not be reread"
                );
                self.bytes.set_position(pos);
                self.bytes.read_exact(buf)
            }
        }

        for alignment in [0, 5] {
            let data = v1_payload(2048 * 4 + 100);
            let bytes = v1_image(&data, 2048, alignment);
            let layout = CsoReader::new(std::io::Cursor::new(bytes.clone()))
                .expect("valid layout")
                .layout;
            let data_start = u64::from(layout.index[0] & 0x7fff_ffff) << alignment;
            for offset in [1000, 4000, 7000] {
                let mut reader = CsoReader {
                    source: PayloadReader {
                        bytes: std::io::Cursor::new(bytes.clone()),
                        data_start,
                    },
                    layout: Arc::clone(&layout),
                };
                let mut output = [0; 1000];
                reader
                    .read_offset(offset as u64, &mut output)
                    .expect("payload read");
                assert_eq!(output, data[offset..offset + output.len()]);
                assert!(Arc::ptr_eq(&layout, &reader.layout));
            }
        }
    }

    #[test]
    fn cso_decode_extract_tasks_reuse_shared_layout() {
        let source = crate::test_support::TempPath::new(std::env::temp_dir().join(format!(
            "rom-weaver-cso-shared-layout-{}.cso",
            std::process::id()
        )));
        let handler = CsoContainerHandler::new(&crate::formats::CSO, CsoKind::Cso);
        let data = v1_payload(2048 * 4 + 100);
        for alignment in [0, 5] {
            for corrupt_header in [true, false] {
                let mut bytes = v1_image(&data, 2048, alignment);
                fs::write(&source, &bytes).expect("write valid image");
                let layout = handler.open_reader(&source).expect("valid layout").layout;
                let metadata = if corrupt_header {
                    &mut bytes[..24]
                } else {
                    &mut bytes[24..24 + layout.index.len() * 4]
                };
                // Tasks MUST use the saved layout after the on-disk metadata becomes invalid.
                metadata.fill(0);
                fs::write(&source, &bytes).expect("invalidate metadata only");
                assert!(handler.open_reader(&source).is_err());
                for (index, offset) in [1000, 4000, 7000].into_iter().enumerate() {
                    let task = CsoExtractTask {
                        index,
                        offset,
                        len: 1000,
                    };
                    let chunk = handler
                        .decode_extract_task(&mut None, &source, &layout, &task)
                        .expect("task must not reread the header or index");
                    assert_eq!(chunk.index, index);
                    assert_eq!(chunk.data, data[offset as usize..offset as usize + 1000]);
                }
            }
        }
    }

    #[test]
    fn cso_v1_rejects_corrupt_deflate_and_unknown_versions() {
        let data = v1_payload(2048);
        let mut bytes = v1_image(&data, 2048, 0);
        let start = u32::from_le_bytes(bytes[24..28].try_into().unwrap()) as usize;
        bytes[start..start + 4].copy_from_slice(&[0xff; 4]);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("geometry is valid");
        assert!(reader.read_offset(0, &mut [0; 2048]).is_err());
        let mut bytes = v1_image(&data, 2048, 0);
        bytes[20] = 3;
        assert!(CsoReader::new(std::io::Cursor::new(bytes)).is_err());
    }

    /// A ZSO image: odd blocks are raw (high index bit), even blocks are bare LZ4.
    fn zso_image(data: &[u8], block_size: usize, alignment: u8) -> Vec<u8> {
        let unit = 1_usize << alignment;
        let blocks = data.len().div_ceil(block_size);
        let table_len = 24 + (blocks + 1) * 4;
        let mut body = vec![0xaa; table_len.next_multiple_of(unit) - table_len];
        let mut index = Vec::new();
        for (number, chunk) in data.chunks(block_size).enumerate() {
            let position = ((table_len + body.len()) >> alignment) as u32;
            if number % 2 == 1 {
                index.push(position | CSO_INDEX_FLAG);
                body.extend_from_slice(chunk);
            } else {
                index.push(position);
                body.extend_from_slice(&lz4_flex::block::compress(chunk));
            }
            body.resize(
                (table_len + body.len()).next_multiple_of(unit) - table_len,
                0xaa,
            );
        }
        index.push(((table_len + body.len()) >> alignment) as u32);
        let mut bytes = Vec::from(*b"ZISO");
        bytes.extend_from_slice(&24_u32.to_le_bytes());
        bytes.extend_from_slice(&(data.len() as u64).to_le_bytes());
        bytes.extend_from_slice(&(block_size as u32).to_le_bytes());
        bytes.extend_from_slice(&[1, alignment, 0, 0]);
        for entry in index {
            bytes.extend_from_slice(&entry.to_le_bytes());
        }
        bytes.extend_from_slice(&body);
        bytes
    }

    #[test]
    fn zso_reads_lz4_and_raw_blocks_with_alignment() {
        // `ziso.py` pads a block after deciding to keep it compressed. So at alignment 12, every
        // compressed span is longer than the block.
        for alignment in [0_u8, 2, 6, 12] {
            for len in [2048 * 4, 2048 * 4 + 100] {
                let data = v1_payload(len);
                let bytes = zso_image(&data, 2048, alignment);
                let mut reader =
                    CsoReader::new(std::io::Cursor::new(bytes)).expect("valid zso image");
                let mut output = vec![0; len];
                reader.read_offset(0, &mut output).expect("full zso read");
                assert_eq!(output, data, "alignment {alignment} len {len}");
                let mut window = [0; 3000];
                reader
                    .read_offset(1000, &mut window)
                    .expect("cross-block zso read");
                assert_eq!(window, data[1000..4000]);
            }
        }
    }

    #[test]
    fn zso_rejects_bad_headers_and_damaged_blocks() {
        let data = v1_payload(2048 * 2);
        let good = zso_image(&data, 2048, 0);
        for (offset, value) in [(20, 2), (4, 0), (0, 0x58)] {
            let mut bytes = good.clone();
            bytes[offset] = value;
            assert!(
                CsoReader::new(std::io::Cursor::new(bytes)).is_err(),
                "byte {offset}"
            );
        }
        // An empty span, and a block that ends before its data does.
        let start = 24 + 3 * 4;
        for end in [start, start + 20] {
            let mut bytes = good.clone();
            bytes[28..32].copy_from_slice(&(end as u32).to_le_bytes());
            let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("ordered index");
            let error = reader
                .read_offset(0, &mut [0; 2048])
                .expect_err("damaged zso block");
            assert_eq!(error.kind(), io::ErrorKind::InvalidData, "end {end}");
        }
    }

    #[test]
    fn cso_header_size_zero_is_accepted_only_for_v1() {
        let data = v1_payload(2048 * 3);
        let mut bytes = v1_image(&data, 2048, 0);
        bytes[4..8].copy_from_slice(&0_u32.to_le_bytes());
        let mut reader =
            CsoReader::new(std::io::Cursor::new(bytes.clone())).expect("v1 header size 0");
        let mut output = vec![0; data.len()];
        reader.read_offset(0, &mut output).expect("full v1 read");
        assert_eq!(output, data);
        bytes[20] = 2;
        assert!(CsoReader::new(std::io::Cursor::new(bytes.clone())).is_err());
        bytes[20] = 1;
        bytes[4..8].copy_from_slice(&0x0020_0000_u32.to_le_bytes());
        assert!(CsoReader::new(std::io::Cursor::new(bytes)).is_err());
    }

    #[test]
    fn cso_final_sentinel_tail_respects_alignment_boundary() {
        for tail in [3, 4, 5] {
            let payload = (0..4 + tail).map(|index| index as u8).collect::<Vec<_>>();
            let bytes = image_with_spans(8, 7, 2, &[8, 9], &payload);
            let mut reader =
                CsoReader::new(std::io::Cursor::new(bytes)).expect("valid aligned index");
            let mut output = [0; 7];
            let result = reader.read_offset(0, &mut output);
            if tail < 4 {
                result.expect("rounded-down final sentinel retains its partial alignment tail");
                assert_eq!(output, payload[..7]);
            } else {
                assert!(
                    result.is_err(),
                    "tail {tail} exceeds the final sentinel's alignment unit"
                );
            }
        }
        let bytes = image_with_spans(1, 2, 2, &[9, 9, 9], &[7, 8]);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("ordered index");
        assert!(
            reader.read_offset(0, &mut [0]).is_err(),
            "a nonfinal block cannot borrow the file's alignment tail"
        );
    }

    #[test]
    fn cso_reads_partial_final_logical_block() {
        let payload = (0..10).collect::<Vec<u8>>();
        let bytes = image_with_spans(8, 10, 0, &[36, 44, 46], &payload);
        let mut reader =
            CsoReader::new(std::io::Cursor::new(bytes)).expect("partial final geometry");
        let mut output = [0; 3];
        reader
            .read_offset(7, &mut output)
            .expect("read across partial final block");
        assert_eq!(output, [7, 8, 9]);
    }

    #[test]
    fn cso_declared_spans_bound_raw_and_compressed_reads() {
        let bytes = image_with_spans(8, 8, 0, &[32, 36], &[7; 16]);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("ordered raw index");
        assert!(reader.read_offset(0, &mut [0; 8]).is_err());
        let mut payload = (0x8000_0008_u32).to_le_bytes().to_vec();
        payload.extend_from_slice(&[7; 8]);
        for span in [0, 1, 2, 3, 11, 12] {
            let bytes = image_with_spans(8, 8, 0, &[32 | 0x8000_0000, 32 + span], &payload);
            let mut reader =
                CsoReader::new(std::io::Cursor::new(bytes)).expect("ordered compressed index");
            let mut output = [0; 8];
            let result = reader.read_offset(0, &mut output);
            if span == 12 {
                result.expect("complete uncompressed LZ4 frame block");
                assert_eq!(output, [7; 8]);
            } else {
                assert!(
                    result.is_err(),
                    "declared span {span} cannot read the payload beyond it"
                );
            }
        }
    }

    #[test]
    fn cso_lz4_literal_blocks_accept_valid_expansion() {
        for size in [2048_usize, 65536] {
            let mut compressed = vec![0xf0];
            let mut remaining = size - 15;
            while remaining >= 255 {
                compressed.push(255);
                remaining -= 255;
            }
            compressed.push(remaining as u8);
            let original = (0..size).map(|index| index as u8).collect::<Vec<_>>();
            compressed.extend_from_slice(&original);
            let mut payload = (compressed.len() as u32).to_le_bytes().to_vec();
            payload.extend_from_slice(&compressed);
            let bytes = image_with_spans(
                size as u32,
                size as u64,
                0,
                &[32 | 0x8000_0000, 32 + payload.len() as u32],
                &payload,
            );
            let mut reader =
                CsoReader::new(std::io::Cursor::new(bytes)).expect("valid literal block geometry");
            let mut output = vec![0; size];
            reader
                .read_offset(0, &mut output)
                .expect("valid expanded LZ4 literal stream");
            assert_eq!(output, original);
        }
    }

    fn match_block(offset: u8, preceding_match: bool) -> Vec<u8> {
        let mut compressed = if preceding_match {
            vec![0x10, b'A', 1, 0, 0x0f, offset, 0]
        } else {
            vec![0x1f, b'A', offset, 0]
        };
        compressed.extend_from_slice(&[255; 7]);
        compressed.push(if preceding_match { 234 } else { 238 });
        compressed.extend_from_slice(&[0x50, b'B', b'B', b'B', b'B', b'B']);
        let mut payload = (compressed.len() as u32).to_le_bytes().to_vec();
        payload.extend_from_slice(&compressed);
        image_with_spans(
            2048,
            2048,
            0,
            &[0x8000_0020, 32 + payload.len() as u32],
            &payload,
        )
    }

    #[test]
    fn cso_lz4_rejects_zero_match_offsets() {
        for preceding_match in [false, true] {
            let bytes = match_block(0, preceding_match);
            let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("valid geometry");
            let error = reader
                .read_offset(0, &mut [0; 2048])
                .expect_err("zero offset after literals or a match must be rejected");
            assert_eq!(error.kind(), io::ErrorKind::InvalidData);
        }
    }

    #[test]
    fn cso_lz4_match_offsets_preserve_bytes_and_bounds() {
        for preceding_match in [false, true] {
            let bytes = match_block(1, preceding_match);
            for logical_bytes in [2047_u64, 2048, 2049] {
                let mut bytes = bytes.clone();
                bytes[8..16].copy_from_slice(&logical_bytes.to_le_bytes());
                bytes[16..20].copy_from_slice(&4096_u32.to_le_bytes());
                let mut reader =
                    CsoReader::new(std::io::Cursor::new(bytes)).expect("valid geometry");
                let mut output = vec![0; logical_bytes as usize];
                let result = reader.read_offset(0, &mut output);
                if logical_bytes == 2048 {
                    result.expect("valid offset one");
                    assert_eq!(&output[..2043], &[b'A'; 2043]);
                    assert_eq!(&output[2043..], &[b'B'; 5]);
                    let mut tail = [0; 6];
                    reader
                        .read_offset(2042, &mut tail)
                        .expect("partial match read");
                    assert_eq!(tail, [b'A', b'B', b'B', b'B', b'B', b'B']);
                    assert!(reader.read_offset(2048, &mut [0]).is_err());
                } else {
                    assert!(
                        result.is_err(),
                        "decoded size must equal logical block length"
                    );
                }
            }
        }
    }

    #[test]
    fn cso_oversized_lz4_payload_is_rejected_before_body_read() {
        struct ObservedSource {
            bytes: Vec<u8>,
            body_reads: std::sync::Arc<std::sync::atomic::AtomicUsize>,
        }
        impl ciso::read::Read for ObservedSource {
            type ReadError = io::Error;
            fn size(&mut self) -> io::Result<u64> {
                Ok(self.bytes.len() as u64)
            }
            fn read(&mut self, pos: u64, output: &mut [u8]) -> io::Result<()> {
                if pos >= 36 {
                    self.body_reads
                        .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                }
                let start = pos as usize;
                output.copy_from_slice(&self.bytes[start..start + output.len()]);
                Ok(())
            }
        }
        let length = 2048 + 2048 / 255 + 17;
        let mut payload = (length as u32).to_le_bytes().to_vec();
        payload.resize(4 + length, 0);
        let bytes = image_with_spans(
            2048,
            2048,
            0,
            &[32 | 0x8000_0000, 32 + payload.len() as u32],
            &payload,
        );
        let body_reads = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let source = ObservedSource {
            bytes,
            body_reads: body_reads.clone(),
        };
        let mut reader = CsoReader::new(source).expect("valid geometry");
        assert!(reader.read_offset(0, &mut [0; 2048]).is_err());
        assert_eq!(
            body_reads.load(std::sync::atomic::Ordering::Relaxed),
            0,
            "invalid compressed length must be rejected before reading its body"
        );
    }

    #[test]
    fn cso_v2_raw_and_lz4_blocks_support_partial_reads() {
        let mut seed = 1_u32;
        let raw = (0..4096)
            .map(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                seed as u8
            })
            .collect::<Vec<_>>();
        for (source, compressed) in [(raw, false), (vec![0; 4096], true)] {
            let mut image = std::io::Cursor::new(Vec::new());
            ciso::write::write_ciso_image(&mut std::io::Cursor::new(&source), &mut image, |_| {})
                .expect("write v2 fixture");
            let bytes = image.into_inner();
            let entry = u32::from_le_bytes(bytes[24..28].try_into().expect("index entry"));
            assert_eq!(entry & 0x8000_0000 != 0, compressed);
            let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("open v2 fixture");
            let mut output = vec![0; 3000];
            reader
                .read_offset(37, &mut output)
                .expect("partial multi-block read");
            assert_eq!(output, source[37..3037]);
        }
    }

    #[test]
    fn cso_rejects_invalid_geometry_and_index() {
        for (block_size, alignment, first, last) in [
            (0, 0, 32, 2080),
            (2048, 32, 32, 2080),
            (2048, 0, 2080, 32),
            (2048, 0, 32, 4096),
            (2048, 0, 0, 2080),
        ] {
            let mut bytes = ciso::layout::CSOHeader::new().serialize().to_vec();
            bytes[8..16].copy_from_slice(&2048_u64.to_le_bytes());
            bytes[16..20].copy_from_slice(&u32::to_le_bytes(block_size));
            bytes[21] = alignment;
            bytes.extend_from_slice(&u32::to_le_bytes(first));
            bytes.extend_from_slice(&u32::to_le_bytes(last));
            bytes.resize(2080, 0);
            assert!(CsoReader::new(std::io::Cursor::new(bytes)).is_err());
        }
    }

    #[test]
    fn cso_invalid_lz4_payload_returns_error() {
        let mut bytes = ciso::layout::CSOHeader::new().serialize().to_vec();
        bytes[8..16].copy_from_slice(&2048_u64.to_le_bytes());
        bytes[21] = 0;
        bytes.extend_from_slice(&(32_u32 | 0x8000_0000).to_le_bytes());
        bytes.extend_from_slice(&37_u32.to_le_bytes());
        bytes.extend_from_slice(&1_u32.to_le_bytes());
        bytes.push(0);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("valid geometry");
        assert!(reader.read_offset(0, &mut [0; 2048]).is_err());
    }

    #[test]
    fn cso_malformed_compressed_block_returns_error() {
        let mut bytes = ciso::layout::CSOHeader::new().serialize().to_vec();
        bytes[8..16].copy_from_slice(&2048_u64.to_le_bytes());
        bytes[21] = 0;
        bytes.extend_from_slice(&(32_u32 | 0x8000_0000).to_le_bytes());
        bytes.extend_from_slice(&2080_u32.to_le_bytes());
        bytes.resize(2080, 0x55);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("valid geometry");
        assert!(reader.read_offset(0, &mut [0; 2048]).is_err());
    }

    /// Builds a CSO v2 image the way maxcso writes it: the final block is zero-padded to
    /// `block_size` before compression, bit 31 selects LZ4 (bare block) over deflate, a block
    /// whose aligned stored length reaches `block_size` is stored raw (padded), and padding
    /// (here 0xAA, since any byte is allowed) fills each block to the alignment boundary.
    /// `data.len()` must be a multiple of 2048, as maxcso requires.
    fn maxcso_image(data: &[u8], block_size: usize, alignment: u8, only_lz4: bool) -> Vec<u8> {
        let unit = 1_usize << alignment;
        let blocks = data.len().div_ceil(block_size);
        let table_len = 24 + (blocks + 1) * 4;
        let mut body = vec![0xaa; table_len.next_multiple_of(unit) - table_len];
        let mut index = Vec::new();
        assert_eq!(data.len() % 2048, 0, "maxcso sizes are whole sectors");
        for (number, chunk) in data.chunks(block_size).enumerate() {
            let mut padded = chunk.to_vec();
            padded.resize(block_size, 0);
            let chunk = padded.as_slice();
            let position = ((table_len + body.len()) >> alignment) as u32;
            let (stored, flag) = if only_lz4 || number % 3 == 0 {
                (lz4_flex::block::compress(chunk), 0x8000_0000_u32)
            } else {
                let mut encoder =
                    flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::best());
                encoder.write_all(chunk).expect("deflate chunk");
                (encoder.finish().expect("finish deflate"), 0)
            };
            let (stored, flag) = if stored.len().next_multiple_of(unit) >= block_size {
                (chunk.to_vec(), 0)
            } else {
                (stored, flag)
            };
            index.push(position | flag);
            body.extend_from_slice(&stored);
            body.resize(
                (table_len + body.len()).next_multiple_of(unit) - table_len,
                0xaa,
            );
        }
        index.push(((table_len + body.len()) >> alignment) as u32);
        let mut bytes = Vec::from(*b"CISO");
        bytes.extend_from_slice(&24_u32.to_le_bytes());
        bytes.extend_from_slice(&(data.len() as u64).to_le_bytes());
        bytes.extend_from_slice(&(block_size as u32).to_le_bytes());
        bytes.extend_from_slice(&[2, alignment, 0, 0]);
        for entry in index {
            bytes.extend_from_slice(&entry.to_le_bytes());
        }
        bytes.extend_from_slice(&body);
        bytes
    }

    /// Compressible blocks, incompressible blocks, and a run, so every storage kind appears.
    fn maxcso_payload(len: usize) -> Vec<u8> {
        let mut seed = 7_u32;
        (0..len)
            .map(|i| {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                match (i / 2048) % 3 {
                    0 => (i % 11) as u8,
                    1 => seed as u8,
                    _ => 0,
                }
            })
            .collect()
    }

    fn assert_maxcso_v2_reads(len: usize, alignment: u8, only_lz4: bool) {
        let data = maxcso_payload(len);
        let bytes = maxcso_image(&data, 4096, alignment, only_lz4);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("maxcso v2 image");
        let mut output = vec![0; len];
        reader.read_offset(0, &mut output).expect("full v2 read");
        assert_eq!(
            output, data,
            "lz4 {only_lz4} alignment {alignment} len {len}"
        );
        if len > 4000 {
            let mut window = [0; 3000];
            reader.read_offset(1000, &mut window).expect("window");
            assert_eq!(window, data[1000..4000]);
        }
    }

    #[test]
    fn cso_maxcso_v2_reads_deflate_lz4_and_raw_blocks() {
        for only_lz4 in [false, true] {
            for alignment in [0_u8, 2, 5] {
                for len in [4096 * 5, 4096 * 5 + 2048, 2048] {
                    assert_maxcso_v2_reads(len, alignment, only_lz4);
                }
            }
        }
    }

    #[test]
    fn cso_maxcso_v2_fixtures_use_every_block_kind() {
        let data = maxcso_payload(2048 * 9);
        for only_lz4 in [false, true] {
            let bytes = maxcso_image(&data, 2048, 0, only_lz4);
            let offsets = (0..10)
                .map(|n| u32::from_le_bytes(bytes[24 + n * 4..28 + n * 4].try_into().unwrap()))
                .collect::<Vec<_>>();
            let kinds = (0..9)
                .map(|n| {
                    let span = (offsets[n + 1] & 0x7fff_ffff) - (offsets[n] & 0x7fff_ffff);
                    (offsets[n] & 0x8000_0000 != 0, span >= 2048)
                })
                .collect::<Vec<_>>();
            assert!(kinds.contains(&(true, false)), "lz4 block present");
            assert!(kinds.contains(&(false, true)), "raw block present");
            assert_eq!(kinds.contains(&(false, false)), !only_lz4, "deflate block");
        }
    }

    #[test]
    fn cso_maxcso_v2_lz4_tolerates_padding_but_rejects_corruption() {
        let data = vec![5_u8; 2048];
        let bytes = maxcso_image(&data, 2048, 5, true);
        let start =
            ((u32::from_le_bytes(bytes[24..28].try_into().unwrap()) & 0x7fff_ffff) << 5) as usize;
        // Corrupt the token stream: a match offset of zero must be rejected.
        let mut corrupt = bytes.clone();
        corrupt[start + 2] = 0;
        corrupt[start + 3] = 0;
        let mut reader = CsoReader::new(std::io::Cursor::new(corrupt)).expect("geometry");
        assert!(reader.read_offset(0, &mut [0; 2048]).is_err());
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("geometry");
        let mut output = [0; 2048];
        reader.read_offset(0, &mut output).expect("padded block");
        assert_eq!(output.as_slice(), data.as_slice());
    }

    #[test]
    fn extract_tasks_split_the_image_every_four_mebibytes() {
        let handler = CsoContainerHandler::new(&crate::formats::CSO, CsoKind::Cso);
        let spans = |logical_bytes| {
            handler
                .build_extract_tasks(logical_bytes)
                .into_iter()
                .map(|task| (task.index, task.offset, task.len))
                .collect::<Vec<_>>()
        };
        assert_eq!(spans(0), []);
        assert_eq!(spans(4_194_304), [(0, 0, 4_194_304)]);
        assert_eq!(
            spans(8_390_656),
            [
                (0, 0, 4_194_304),
                (1, 4_194_304, 4_194_304),
                (2, 8_388_608, 2048)
            ]
        );
    }

    #[test]
    fn lz4_prefix_decoder_stops_at_output_length_and_checks_bounds() {
        let data = (0..300_u32).map(|i| (i % 7) as u8).collect::<Vec<_>>();
        let mut compressed = lz4_flex::block::compress(&data);
        assert_eq!(
            decode_lz4_prefix(&compressed, 300).as_deref(),
            Some(&data[..])
        );
        compressed.extend_from_slice(&[0, 0, 0, 0, 0]);
        assert_eq!(
            decode_lz4_prefix(&compressed, 300).as_deref(),
            Some(&data[..])
        );
        assert!(decode_lz4_prefix(&compressed, 301).is_none());
        assert!(decode_lz4_prefix(&[], 1).is_none());
        // literal-only block of 3 bytes, then a match with offset beyond history
        assert_eq!(decode_lz4_prefix(&[0x30, 1, 2, 3], 3), Some(vec![1, 2, 3]));
        assert!(decode_lz4_prefix(&[0x30, 1, 2, 3], 4).is_none());
        assert!(decode_lz4_prefix(&[0x30, 1, 2, 3], 2).is_none());
        assert!(decode_lz4_prefix(&[0x20, 1, 2, 3], 1).is_none());
        // Extended literal length: 15 + 255 + 3 literals.
        let mut long = vec![0xf0, 255, 3];
        long.extend((0..273).map(|i| i as u8));
        assert_eq!(
            decode_lz4_prefix(&long, 273).map(|out| out.len()),
            Some(273)
        );
        assert!(decode_lz4_prefix(&long, 272).is_none());
        assert!(decode_lz4_prefix(&[0x31, 1, 2, 3, 4, 0, 0], 8).is_none());
        assert!(decode_lz4_prefix(&[0x11, 1, 2, 0], 6).is_none());
        assert_eq!(
            decode_lz4_prefix(&[0x11, 1, 1, 0], 6),
            Some(vec![1, 1, 1, 1, 1, 1])
        );
        assert!(decode_lz4_prefix(&[0x11, 1, 1, 0], 5).is_none());
        assert!(decode_lz4_prefix(&[0xf0, 255], 270).is_none());
    }

    #[test]
    fn cso_deflate_span_beyond_the_padding_bound_is_rejected() {
        let data = vec![9_u8; 2048];
        let bytes = v1_image(&data, 2048, 12);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("geometry");
        assert!(reader.read_offset(0, &mut [0; 2048]).is_err());
    }

    #[test]
    fn cso_bare_lz4_span_is_bounded_by_block_size() {
        let compressed = lz4_flex::block::compress(&[3_u8; 2048]);
        for (alignment, span, ok) in [
            (0_u8, 2047_usize, true),
            (0, 2048, false),
            (0, 2073, false),
            (5, 2016, true),
            (5, 2048, false),
        ] {
            let mut payload = compressed.clone();
            payload.resize(span, 0);
            let end = (32 + span) >> alignment;
            let first = 32_u32 >> alignment;
            assert_eq!((32 + span) % (1 << alignment), 0);
            let bytes = image_with_spans(
                2048,
                2048,
                alignment,
                &[first | 0x8000_0000, end as u32],
                &payload,
            );
            let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("geometry");
            let mut output = [0; 2048];
            let result = reader.read_offset(0, &mut output);
            assert_eq!(result.is_ok(), ok, "alignment {alignment} span {span}");
            if ok {
                assert_eq!(output, [3; 2048]);
            }
        }
    }

    #[test]
    fn cso_crafted_alignment_31_header_does_not_allocate_a_huge_lz4_span() {
        struct Observed {
            largest_read: std::sync::Arc<std::sync::atomic::AtomicUsize>,
            header: Vec<u8>,
        }
        impl ciso::read::Read for Observed {
            type ReadError = io::Error;
            fn size(&mut self) -> io::Result<u64> {
                Ok((1 << 32) + 1000)
            }
            fn read(&mut self, pos: u64, output: &mut [u8]) -> io::Result<()> {
                self.largest_read
                    .fetch_max(output.len(), std::sync::atomic::Ordering::Relaxed);
                output.fill(0);
                if let Some(head) = self.header.get(pos as usize..) {
                    let count = head.len().min(output.len());
                    output[..count].copy_from_slice(&head[..count]);
                }
                Ok(())
            }
        }
        // One block whose LZ4 span is just over 2 GiB: the final sentinel is rounded to the source
        // size, as the ciso writer does, so the span is 2^31 + 1000 bytes.
        let header = image_with_spans(2048, 2048, 31, &[1 | 0x8000_0000, 2], &[]);
        let largest_read = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let mut reader = CsoReader::new(Observed {
            largest_read: largest_read.clone(),
            header,
        })
        .expect("geometry is accepted");
        assert!(reader.read_offset(0, &mut [0; 2048]).is_err());
        assert!(
            largest_read.load(std::sync::atomic::Ordering::Relaxed) <= 2 * 2048,
            "a crafted span must not drive a block-sized-or-larger read"
        );
    }

    /// Two compressible blocks of 16384 bytes followed by a 4096-byte incompressible tail, the
    /// layout maxcso writes for a 40 KiB ISO with its default large-image block size.
    fn maxcso_tail_payload(compressible_tail: bool) -> Vec<u8> {
        let mut seed = 1287_u32;
        let mut data = (0..2 * 16384).map(|i| (i % 11) as u8).collect::<Vec<_>>();
        data.extend((0..4096).map(|i| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            if compressible_tail {
                (i % 7) as u8
            } else {
                seed as u8
            }
        }));
        data
    }

    fn block_span(image: &[u8], block: usize) -> (u64, bool) {
        let entry =
            |n: usize| u32::from_le_bytes(image[24 + n * 4..28 + n * 4].try_into().unwrap());
        (
            u64::from((entry(block + 1) & 0x7fff_ffff) - (entry(block) & 0x7fff_ffff)),
            entry(block) & 0x8000_0000 != 0,
        )
    }

    #[test]
    fn cso_maxcso_v2_deflated_final_block_between_logical_and_block_size() {
        let data = maxcso_tail_payload(false);
        for alignment in [0_u8, 2] {
            let image = maxcso_image(&data, 16384, alignment, false);
            let (span, lz4) = block_span(&image, 2);
            assert!(!lz4, "final block is deflate");
            assert!(
                (4096..16384).contains(&(span << alignment)),
                "final span {span} lies between its logical length and block_size"
            );
            let mut reader = CsoReader::new(std::io::Cursor::new(image)).expect("maxcso image");
            let mut output = vec![0; data.len()];
            reader.read_offset(0, &mut output).expect("full read");
            assert!(output == data, "alignment {alignment}");
            let mut tail = [0; 100];
            reader
                .read_offset(data.len() as u64 - 100, &mut tail)
                .expect("tail read");
            assert_eq!(tail.as_slice(), &data[data.len() - 100..]);
        }
    }

    #[test]
    fn cso_maxcso_v2_lz4_final_block_encodes_the_padded_block() {
        for compressible_tail in [false, true] {
            let data = maxcso_tail_payload(compressible_tail);
            for alignment in [0_u8, 3] {
                let image = maxcso_image(&data, 16384, alignment, true);
                let (_, lz4) = block_span(&image, 2);
                assert!(lz4, "final block is LZ4");
                let mut reader = CsoReader::new(std::io::Cursor::new(image)).expect("maxcso image");
                let mut output = vec![0; data.len()];
                reader.read_offset(0, &mut output).expect("full read");
                assert!(
                    output == data,
                    "compressible {compressible_tail} alignment {alignment}"
                );
            }
        }
    }

    #[test]
    fn cso_v2_ciso_layout_final_block_may_encode_the_padded_block() {
        let data = maxcso_tail_payload(true);
        let mut padded = data[2 * 16384..].to_vec();
        padded.resize(16384, 0);
        // Four index entries precede the data: 24-byte header plus 16 bytes of table.
        let mut payload = Vec::new();
        let mut index = Vec::new();
        for chunk in [&data[..16384], &data[16384..2 * 16384], padded.as_slice()] {
            index.push((40 + payload.len()) as u32 | 0x8000_0000);
            let compressed = lz4_flex::block::compress(chunk);
            payload.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
            payload.extend_from_slice(&compressed);
        }
        index.push((40 + payload.len()) as u32);
        let image = image_with_spans(16384, data.len() as u64, 0, &index, &payload);
        let mut reader = CsoReader::new(std::io::Cursor::new(image)).expect("ciso-layout image");
        let mut output = vec![0; data.len()];
        reader.read_offset(0, &mut output).expect("full read");
        assert!(output == data);
    }

    #[test]
    fn cso_v2_final_block_stored_at_exactly_its_logical_length_is_read_raw() {
        // 3000 bytes in 2048-byte blocks; both blocks raw, the last one only 952 bytes long.
        let mut seed = 99_u32;
        let data = (0..3000)
            .map(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                seed as u8
            })
            .collect::<Vec<_>>();
        let bytes = image_with_spans(2048, 3000, 0, &[36, 36 + 2048, 36 + 3000], &data);
        let mut reader = CsoReader::new(std::io::Cursor::new(bytes)).expect("geometry");
        let mut output = vec![0; 3000];
        reader.read_offset(0, &mut output).expect("raw tail");
        assert_eq!(output, data);
    }

    #[test]
    fn cso_v2_damaged_deflated_final_block_longer_than_its_logical_length_errors() {
        let data = maxcso_tail_payload(false);
        for alignment in [0_u8, 2] {
            let image = maxcso_image(&data, 16384, alignment, false);
            let (span, lz4) = block_span(&image, 2);
            assert!(!lz4, "final block is deflate");
            assert!((4096..16384).contains(&(span << alignment)));
            let start = ((u32::from_le_bytes(image[32..36].try_into().unwrap()) & 0x7fff_ffff)
                as usize)
                << alignment;
            let end = start + (span << alignment) as usize;
            for damage in ["reserved block type", "zero filled"] {
                let mut damaged = image.clone();
                if damage == "zero filled" {
                    damaged[start..end].fill(0);
                } else {
                    damaged[start] |= 0x06;
                }
                let mut reader =
                    CsoReader::new(std::io::Cursor::new(damaged)).expect("maxcso image");
                let mut tail = vec![0; 4096];
                let error = reader
                    .read_offset(2 * 16384, &mut tail)
                    .expect_err("damaged final block must not be copied as raw data");
                assert_eq!(
                    error.kind(),
                    io::ErrorKind::InvalidData,
                    "{damage} alignment {alignment}"
                );
            }
        }
    }
}
