use super::cia::CIA_HEADER_SIZE_BYTES;
use super::*;
use rom_weaver_checksum::{STREAMING_CHECKSUM_QUEUE_CHUNKS, parallel_hashing_pays_off};
use rom_weaver_core::{
    IoOp, IoResultExt, PARALLEL_HEAP_RESERVE_MAX_BYTES, bounded_items_for_threads,
    parallel_heap_reserve, reserve_parallel_heap,
};
use std::ops::Range;
use tracing::{debug, trace};

pub(crate) struct Z3dsContainerHandler;

/// Z3DS container magic. Canonical source for the web UI's synchronous
/// rom-specific magic probe (surfaced via typegen container metadata).
pub(crate) const Z3DS_MAGIC: [u8; 4] = *b"Z3DS";

/// One row of the Z3DS subtype table: how a 3DS payload variant maps between its
/// raw extension, the compressed `.z*` extension the web UI assigns on create, and
/// the payload's own container magic. Canonical source for the web UI's z3ds output
/// and extracted extension resolution (surfaced via typegen).
#[derive(Clone, Copy, Debug)]
pub struct Z3dsSubtypeMetadata {
    /// Raw payload extension, no leading dot (e.g. `cia`).
    pub underlying_extension: &'static str,
    /// Extra raw extensions that compress to the same subtype (e.g. `app` -> cxi).
    pub underlying_aliases: &'static [&'static str],
    /// Compressed extension the web UI assigns, no leading dot (e.g. `zcia`).
    pub compressed_extension: &'static str,
    /// The payload's container magic, when it has a distinguishing one.
    pub underlying_magic: Option<[u8; 4]>,
}

/// The generic `.z3ds` subtype carries no distinguishing magic; its payload type is
/// resolved from the underlying magic at extract time (else this row's default). It
/// comes last because its `3ds` extension is also a CCI alias. The first match
/// names a compressed output.
pub(crate) const Z3DS_SUBTYPES: &[Z3dsSubtypeMetadata] = &[
    Z3dsSubtypeMetadata {
        underlying_extension: "cia",
        underlying_aliases: &[],
        compressed_extension: "zcia",
        underlying_magic: Some(*b"CIA\0"),
    },
    Z3dsSubtypeMetadata {
        underlying_extension: "cci",
        // Azahar lists and offers to open `.zcci` but not `.z3ds`. So a `.3ds` cartridge
        // image compresses under the CCI name.
        underlying_aliases: &["3ds"],
        compressed_extension: "zcci",
        underlying_magic: Some(*b"NCSD"),
    },
    Z3dsSubtypeMetadata {
        underlying_extension: "cxi",
        underlying_aliases: &["app"],
        compressed_extension: "zcxi",
        underlying_magic: Some(*b"NCCH"),
    },
    Z3dsSubtypeMetadata {
        underlying_extension: "3dsx",
        underlying_aliases: &[],
        compressed_extension: "z3dsx",
        underlying_magic: Some(*b"3DSX"),
    },
    Z3dsSubtypeMetadata {
        underlying_extension: "3ds",
        underlying_aliases: &[],
        compressed_extension: "z3ds",
        underlying_magic: None,
    },
];

pub fn z3ds_subtype_metadata() -> &'static [Z3dsSubtypeMetadata] {
    Z3DS_SUBTYPES
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Z3dsFileHeader {
    underlying_magic: [u8; 4],
    metadata_size: u32,
    compressed_size: u64,
    uncompressed_size: u64,
}

impl Z3dsFileHeader {
    const MAGIC: [u8; 4] = Z3DS_MAGIC;
    const VERSION: u16 = 1;
    const HEADER_SIZE: u16 = 0x20;

    fn read_from(source: &Path, file: &mut File) -> Result<Self> {
        let mut raw = [0_u8; Self::HEADER_SIZE as usize];
        file.seek(SeekFrom::Start(0))?;
        if let Err(error) = file.read_exact(&mut raw) {
            return if error.kind() == io::ErrorKind::UnexpectedEof {
                Err(RomWeaverError::Validation(format!(
                    "source `{}` is too small to be a z3ds container",
                    source.display()
                )))
            } else {
                Err(error.into())
            };
        }

        if raw[..4] != Self::MAGIC {
            return Err(RomWeaverError::Validation(format!(
                "source `{}` is not a z3ds container (missing Z3DS magic)",
                source.display()
            )));
        }

        let version = u16::from_le_bytes([raw[8], raw[9]]);
        if version != Self::VERSION {
            return Err(RomWeaverError::Validation(format!(
                "source `{}` uses unsupported z3ds version {}; expected {}",
                source.display(),
                version,
                Self::VERSION
            )));
        }

        let header_size = u16::from_le_bytes([raw[10], raw[11]]);
        if header_size != Self::HEADER_SIZE {
            return Err(RomWeaverError::Validation(format!(
                "source `{}` has unsupported z3ds header size {}; expected {}",
                source.display(),
                header_size,
                Self::HEADER_SIZE
            )));
        }

        Ok(Self {
            underlying_magic: [raw[4], raw[5], raw[6], raw[7]],
            metadata_size: u32::from_le_bytes([raw[12], raw[13], raw[14], raw[15]]),
            compressed_size: u64::from_le_bytes([
                raw[16], raw[17], raw[18], raw[19], raw[20], raw[21], raw[22], raw[23],
            ]),
            uncompressed_size: u64::from_le_bytes([
                raw[24], raw[25], raw[26], raw[27], raw[28], raw[29], raw[30], raw[31],
            ]),
        })
    }

    fn write_to(self, file: &mut File) -> Result<()> {
        let mut raw = [0_u8; Self::HEADER_SIZE as usize];
        raw[..4].copy_from_slice(&Self::MAGIC);
        raw[4..8].copy_from_slice(&self.underlying_magic);
        raw[8..10].copy_from_slice(&Self::VERSION.to_le_bytes());
        raw[10..12].copy_from_slice(&Self::HEADER_SIZE.to_le_bytes());
        raw[12..16].copy_from_slice(&self.metadata_size.to_le_bytes());
        raw[16..24].copy_from_slice(&self.compressed_size.to_le_bytes());
        raw[24..32].copy_from_slice(&self.uncompressed_size.to_le_bytes());
        file.seek(SeekFrom::Start(0))?;
        file.write_all(&raw)?;
        Ok(())
    }

    fn payload_offset(self) -> u64 {
        u64::from(Self::HEADER_SIZE) + u64::from(self.metadata_size)
    }
}

#[derive(Debug, Default)]
struct Z3dsMetadata {
    version: Option<u8>,
    item_names: Vec<String>,
}

impl Z3dsMetadata {
    const VERSION: u8 = 1;
    const TYPE_END: u8 = 0;
    const TYPE_BINARY: u8 = 1;

    fn parse(bytes: &[u8]) -> Self {
        if bytes.is_empty() {
            return Self::default();
        }
        let version = bytes[0];
        let mut metadata = Self {
            version: Some(version),
            item_names: Vec::new(),
        };
        if version != Self::VERSION {
            return metadata;
        }

        let mut cursor = 1_usize;
        while cursor + 4 <= bytes.len() {
            let item_type = bytes[cursor];
            let name_len = usize::from(bytes[cursor + 1]);
            let data_len = usize::from(u16::from_le_bytes([bytes[cursor + 2], bytes[cursor + 3]]));
            cursor += 4;

            if item_type == Self::TYPE_END {
                break;
            }
            if item_type != Self::TYPE_BINARY {
                break;
            }

            let Some(name_end) = cursor.checked_add(name_len) else {
                break;
            };
            let Some(item_end) = name_end.checked_add(data_len) else {
                break;
            };
            if item_end > bytes.len() {
                break;
            }

            let name = String::from_utf8_lossy(&bytes[cursor..name_end]).to_string();
            if !name.is_empty() {
                metadata.item_names.push(name);
            }
            cursor = item_end;
        }

        metadata
    }

    fn encode_default(frame_size: usize) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.push(Self::VERSION);
        Self::push_binary_item(&mut bytes, "compressor", b"rom-weaver");
        Self::push_binary_item(
            &mut bytes,
            "maxframesize",
            frame_size.to_string().as_bytes(),
        );
        bytes.push(Self::TYPE_END);
        bytes.push(0);
        bytes.extend_from_slice(&0_u16.to_le_bytes());
        bytes
    }

    fn push_binary_item(buffer: &mut Vec<u8>, name: &str, data: &[u8]) {
        if name.is_empty()
            || name.len() > usize::from(u8::MAX)
            || data.len() > usize::from(u16::MAX)
        {
            return;
        }
        buffer.push(Self::TYPE_BINARY);
        buffer.push(name.len() as u8);
        buffer.extend_from_slice(&(data.len() as u16).to_le_bytes());
        buffer.extend_from_slice(name.as_bytes());
        buffer.extend_from_slice(data);
    }
}

struct Z3dsPayloadReader<R> {
    inner: R,
    start: u64,
    base: u64,
    len: u64,
    pos: u64,
}

#[derive(Clone, Debug)]
struct Z3dsExtractTask {
    index: usize,
    offset: u64,
    len: u64,
    /// Seek-table frames the task covers, in file order.
    frames: Range<u32>,
}

/// What one extract worker keeps between tasks: the open archive, one zstd context, and the
/// compressed bytes of the frames it is decoding.
struct Z3dsFrameDecoder {
    source: File,
    decompressor: ZstdDecompressor<'static>,
    compressed: Vec<u8>,
}

impl Z3dsFrameDecoder {
    fn open(source: &Path) -> Result<Self> {
        Ok(Self {
            source: File::open(source)?,
            decompressor: ZstdDecompressor::new().map_err(|error| {
                RomWeaverError::Validation(format!("z3ds extract initialize failed: {error}"))
            })?,
            compressed: Vec::new(),
        })
    }

    /// The `len` compressed bytes at `offset` in the archive.
    fn read(&mut self, offset: u64, len: usize) -> Result<(&[u8], &mut ZstdDecompressor<'static>)> {
        if self.compressed.len() < len {
            self.compressed.reserve_exact(len - self.compressed.len());
            self.compressed.resize(len, 0);
        }
        let bytes = &mut self.compressed[..len];
        self.source.seek(SeekFrom::Start(offset))?;
        self.source.read_exact(bytes)?;
        Ok((bytes, &mut self.decompressor))
    }
}

/// What every extract task of one archive reads and shares.
struct Z3dsExtractInput<'a> {
    source: &'a Path,
    header: Z3dsFileHeader,
    seek_table: &'a ZeekstdSeekTable,
    buffers: &'a IoBufferPool,
}

/// One create worker: its zstd context is built on the first frame, so its workspace is allocated
/// once per worker instead of once per frame.
struct Z3dsFrameCompressor<'a> {
    level: i32,
    buffers: &'a IoBufferPool,
    context: Option<ZstdCompressor<'static>>,
}

impl<'a> Z3dsFrameCompressor<'a> {
    fn new(buffers: &'a IoBufferPool, level: i32) -> Self {
        Self {
            level,
            buffers,
            context: None,
        }
    }

    fn compress(&mut self, index: usize, data: Vec<u8>) -> Result<Z3dsCompressedFrame> {
        let context = match &mut self.context {
            Some(context) => context,
            None => self
                .context
                .insert(ZstdCompressor::new(self.level).map_err(|error| {
                    RomWeaverError::Validation(format!("z3ds compressor init failed: {error}"))
                })?),
        };
        let mut compressed = self
            .buffers
            .take_empty(zstd::zstd_safe::compress_bound(data.len()));
        context
            .compress_to_buffer(&data, &mut compressed)
            .map_err(|error| RomWeaverError::Validation(format!("z3ds create failed: {error}")))?;
        let compressed_size = u32::try_from(compressed.len()).map_err(|_| {
            RomWeaverError::Validation("z3ds compressed chunk exceeded 4 GiB".into())
        })?;
        let decompressed_size = u32::try_from(data.len()).map_err(|_| {
            RomWeaverError::Validation("z3ds frame exceeded seekable format limits".into())
        })?;
        self.buffers.recycle(data);

        Ok(Z3dsCompressedFrame {
            index,
            decompressed_size,
            compressed_size,
            compressed,
        })
    }
}

/// How an extract splits its thread budget. One hash thread hashes on the writer's own thread.
#[derive(Debug, PartialEq, Eq)]
struct Z3dsExtractThreads {
    decode: usize,
    hash: usize,
    /// Checksum workers that `hash` starts beside the decoders.
    hash_workers: usize,
}

impl Z3dsExtractThreads {
    /// A `shared_worker_pool` host serves decoders and hash workers from one pool that cannot grow.
    fn split(decode: usize, hash: usize, algorithms: usize, shared_worker_pool: bool) -> Self {
        let hash_workers = if hash > 1 { algorithms.min(hash) } else { 0 };
        let decode = if shared_worker_pool {
            shared_pool_decode_threads(decode, hash_workers)
        } else {
            decode
        };
        Self {
            decode,
            hash,
            hash_workers,
        }
    }

    /// Drop decoders until `heap_reserve` is at most `limit` bytes or one decoder is left.
    fn fit_heap(mut self, limit: usize, heap_reserve: impl Fn(&Self) -> usize) -> Self {
        while self.decode > 1 && heap_reserve(&self) > limit {
            self.decode -= 1;
        }
        self
    }
}

#[derive(Debug)]
struct Z3dsDecodedExtractChunk {
    index: usize,
    data: Vec<u8>,
}

#[derive(Debug)]
struct Z3dsCompressedFrame {
    index: usize,
    decompressed_size: u32,
    compressed_size: u32,
    compressed: Vec<u8>,
}

#[derive(Debug, Default)]
struct Z3dsCreateTotals {
    compressed_frame_bytes: u64,
    uncompressed_bytes: u64,
    frame_count: usize,
}

impl<R: Read + Seek> Z3dsPayloadReader<R> {
    /// Reader over an entire compressed payload that begins at `start` inside `inner` and is
    /// `len` bytes long. Logical payload offset `o` maps to inner position `start + o`.
    fn new(inner: R, start: u64, len: u64) -> io::Result<Self> {
        Self::with_window(inner, start, 0, len)
    }

    /// Maps absolute decoder offsets into a bounded payload window at `start + (offset - base)`.
    fn with_window(mut inner: R, start: u64, base: u64, len: u64) -> io::Result<Self> {
        inner.seek(SeekFrom::Start(start))?;
        Ok(Self {
            inner,
            start,
            base,
            len,
            pos: base,
        })
    }
}

impl<R: Read + Seek> Read for Z3dsPayloadReader<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.len {
            return Ok(0);
        }
        let remaining = usize::try_from(self.len - self.pos).unwrap_or(usize::MAX);
        let cap = remaining.min(buffer.len());
        let read = self.inner.read(&mut buffer[..cap])?;
        self.pos = self.pos.saturating_add(read as u64);
        Ok(read)
    }
}

impl<R: Read + Seek> Seek for Z3dsPayloadReader<R> {
    fn seek(&mut self, position: SeekFrom) -> io::Result<u64> {
        let target = match position {
            SeekFrom::Start(value) => i128::from(value),
            SeekFrom::Current(delta) => i128::from(self.pos) + i128::from(delta),
            SeekFrom::End(delta) => i128::from(self.len) + i128::from(delta),
        };
        if target < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "negative seek offset",
            ));
        }
        let target = u64::try_from(target)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "seek offset overflow"))?;
        if target > self.len {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "seek offset exceeds z3ds payload",
            ));
        }
        if target < self.base {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "seek offset precedes z3ds payload window",
            ));
        }
        let absolute = self
            .start
            .checked_add(target - self.base)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "seek offset overflow"))?;
        self.inner.seek(SeekFrom::Start(absolute))?;
        self.pos = target;
        Ok(self.pos)
    }
}

const MIB: usize = 1024 * 1024;
const THREAD_STACK_BYTES: usize = 2 * MIB;

/// Resident size of one zstd compression context after a 1 MiB frame, measured with
/// `ZSTD_sizeof_CCtx` at levels 3 (1.2 MiB), 10 (10.5 MiB), and 19 through 22 (17.3 MiB).
fn z3ds_compressor_context_bytes(level: i32) -> usize {
    match level {
        ..=3 => 2 * MIB,
        4..=12 => 11 * MIB,
        _ => 18 * MIB,
    }
}

/// Heap the threaded create needs: the shared margin, each worker's 2 MiB thread stack and lazily
/// built zstd context, and the frame buffers: one per frame in flight (`bounded_items_for_threads`),
/// raw or compressed, plus the one each worker is compressing into. These are allocated while
/// siblings run, so they MUST be reserved on the coordinating thread first.
pub(crate) fn z3ds_create_heap_reserve(workers: usize, level: i32) -> usize {
    let frame_buffers = bounded_items_for_threads(workers).saturating_add(workers);
    frame_buffers
        .saturating_mul(Z3DS_DEFAULT_FRAME_SIZE_BYTES)
        .saturating_add(workers.saturating_mul(
            z3ds_compressor_context_bytes(level).saturating_add(THREAD_STACK_BYTES),
        ))
        .saturating_add(parallel_heap_reserve(0))
}

/// Heap for a threaded extract of frames above the chunk limit. Workers allocate it while siblings
/// run, so it MUST be reserved on the coordinating thread first.
fn z3ds_extract_heap_reserve(
    threads: &Z3dsExtractThreads,
    task_count: usize,
    largest_task: usize,
    window: usize,
) -> usize {
    /// zstd's context and block buffers, plus the read and copy buffers.
    const DECODER_SCRATCH_BYTES: usize = MIB;
    /// Chunks the writer has handed to the checksum workers: the queued ones and one being hashed.
    const HASH_QUEUE_CHUNKS: usize = STREAMING_CHECKSUM_QUEUE_CHUNKS + 1;
    /// Room for a frame when decoder windows have split the block that an earlier frame freed.
    const FRAGMENTATION_CHUNKS: usize = 1;
    /// Below `parallel_heap_reserve`'s margin, because these frames set the peak.
    const MARGIN_BYTES: usize = 8 * MIB;
    let queued_chunks = if threads.hash_workers > 0 {
        HASH_QUEUE_CHUNKS
    } else {
        0
    };
    let chunks = bounded_items_for_threads(threads.decode)
        .saturating_add(queued_chunks)
        .saturating_add(FRAGMENTATION_CHUNKS)
        .min(task_count);
    let decoder_bytes = THREAD_STACK_BYTES
        .saturating_add(DECODER_SCRATCH_BYTES)
        .saturating_add(window);
    chunks
        .saturating_mul(largest_task)
        .saturating_add(threads.decode.saturating_mul(decoder_bytes))
        .saturating_add(threads.hash_workers.saturating_mul(THREAD_STACK_BYTES))
        .saturating_add(MARGIN_BYTES)
}

impl Z3dsContainerHandler {
    const SUPPORTED_CODECS: &[&str] = &["zstd"];

    fn align_16(size: usize) -> usize {
        let rem = size % 16;
        if rem == 0 { size } else { size + (16 - rem) }
    }

    fn format_magic(&self, magic: [u8; 4]) -> String {
        if magic.iter().all(|byte| byte.is_ascii_graphic()) {
            String::from_utf8_lossy(&magic).to_string()
        } else {
            format!(
                "{:02X}{:02X}{:02X}{:02X}",
                magic[0], magic[1], magic[2], magic[3]
            )
        }
    }

    /// The raw payload extension (no leading dot) for a payload's container magic,
    /// driven by [`Z3DS_SUBTYPES`].
    fn decompressed_extension_for_underlying_magic(
        &self,
        underlying_magic: [u8; 4],
    ) -> Option<&'static str> {
        // Files written by earlier versions stored the payload's first four bytes, which is the
        // CIA header size (`20 20 00 00`) for a real CIA. Map it without decoding the payload.
        // Earlier NCSD/NCCH images stored RSA signature bytes, which cannot be told apart from
        // arbitrary data here, so they keep extracting as `.3ds` (or by their `.z*` extension).
        if underlying_magic == CIA_HEADER_SIZE_BYTES {
            return Some("cia");
        }
        Z3DS_SUBTYPES
            .iter()
            .find(|subtype| subtype.underlying_magic == Some(underlying_magic))
            .map(|subtype| subtype.underlying_extension)
    }

    /// The raw payload extension (no leading dot). A specific compressed subtype
    /// (`.zcci`/`.zcxi`/`.zcia`/`.z3dsx`) fixes the payload type by extension; the
    /// generic `.z3ds` (or an unknown name) resolves from the payload magic.
    fn decompressed_extension_for_source(
        &self,
        source: &Path,
        underlying_magic: Option<[u8; 4]>,
    ) -> &'static str {
        let source_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase);
        if let Some(name) = source_name.as_deref() {
            for subtype in Z3DS_SUBTYPES {
                if subtype.underlying_magic.is_some()
                    && name.ends_with(&format!(".{}", subtype.compressed_extension))
                {
                    return subtype.underlying_extension;
                }
            }
        }
        underlying_magic
            .and_then(|magic| self.decompressed_extension_for_underlying_magic(magic))
            .unwrap_or("3ds")
    }

    pub(crate) fn extract_name_with_underlying_magic(
        &self,
        source: &Path,
        underlying_magic: Option<[u8; 4]>,
    ) -> String {
        let stem = source
            .file_stem()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or("output");
        format!(
            "{stem}.{}",
            self.decompressed_extension_for_source(source, underlying_magic)
        )
    }

    fn map_zstd_error(&self, stage: &str, error: zeekstd::Error) -> RomWeaverError {
        RomWeaverError::Validation(format!("z3ds {stage} failed: {error}"))
    }

    /// The single input and the compression level a create request resolves to; the checks
    /// `create` and `validate_create` share.
    fn resolve_create_input_and_level<'a>(
        &self,
        request: &'a ContainerCreateRequest,
    ) -> Result<(&'a PathBuf, i32)> {
        let [input_path] = request.inputs.as_slice() else {
            return Err(RomWeaverError::Validation(
                "z3ds create currently requires exactly one input file; pass one 3DS file (.3ds, .cia, .cci, .cxi, or .3dsx)".into(),
            ));
        };
        let level = self.resolve_level(request.codec.as_deref(), request.level)?;
        Ok((input_path, level))
    }

    /// The leading bytes of a create input, once they are known to be 3DS content.
    fn read_3ds_head(input_path: &Path) -> Result<Vec<u8>> {
        let head = rom_weaver_core::read_up_to(File::open(input_path)?, NCSD_MAGIC_OFFSET + 4)?;
        Self::require_3ds_head(input_path, &head)?;
        Ok(head)
    }

    /// Reject an input that is not 3DS content before anything is written: a `.z3ds` of an
    /// arbitrary file would not load in 3DS emulators.
    fn require_3ds_head(input_path: &Path, head: &[u8]) -> Result<()> {
        if looks_like_3ds(head) {
            return Ok(());
        }
        Err(RomWeaverError::coded(
            rom_weaver_core::ERROR_CODE_CONTAINER_NOT_3DS,
            format!(
                "`{}` is not a 3DS image; z3ds create only supports 3DS content (.3ds, .cia, .cci, .cxi, or .3dsx)",
                input_path.display()
            ),
        ))
    }

    fn resolve_level(&self, codec: Option<&str>, level: Option<i32>) -> Result<i32> {
        let level = level.unwrap_or(Z3DS_DEFAULT_COMPRESSION_LEVEL);
        if !(Z3DS_MIN_COMPRESSION_LEVEL..=Z3DS_MAX_COMPRESSION_LEVEL).contains(&level) {
            return Err(RomWeaverError::usage(format!(
                "z3ds level `{level}` is out of range; expected {}..={}",
                Z3DS_MIN_COMPRESSION_LEVEL, Z3DS_MAX_COMPRESSION_LEVEL
            )));
        }

        match resolve_create_codec(Z3DS.name, codec, Self::SUPPORTED_CODECS, "zstd")? {
            "zstd" => Ok(level),
            _ => unreachable!("validated z3ds create codec"),
        }
    }

    fn read_header(&self, source: &Path, file: &mut File) -> Result<Z3dsFileHeader> {
        let header = Z3dsFileHeader::read_from(source, file)?;
        let file_size = file.metadata()?.len();
        let payload_offset = header.payload_offset();
        if payload_offset > file_size {
            return Err(RomWeaverError::Validation(format!(
                "source `{}` has invalid z3ds metadata size",
                source.display()
            )));
        }
        if header.compressed_size > file_size.saturating_sub(payload_offset) {
            return Err(RomWeaverError::Validation(format!(
                "source `{}` has invalid z3ds compressed size",
                source.display()
            )));
        }
        Ok(header)
    }

    fn read_metadata(&self, file: &mut File, header: Z3dsFileHeader) -> Result<Vec<u8>> {
        let metadata_len = usize::try_from(header.metadata_size)
            .map_err(|_| RomWeaverError::Validation("z3ds metadata is too large to read".into()))?;
        if metadata_len == 0 {
            return Ok(Vec::new());
        }
        let mut metadata = vec![0_u8; metadata_len];
        file.seek(SeekFrom::Start(u64::from(Z3dsFileHeader::HEADER_SIZE)))?;
        file.read_exact(&mut metadata)?;
        Ok(metadata)
    }

    /// Group the seekable frames into frame-aligned extract tasks.
    ///
    /// Seek-table boundaries avoid reinflating partial frames and support any
    /// writer frame size, including older 256 KiB archives.
    ///
    /// Shrink task spans below the max when needed to keep requested threads busy.
    fn build_extract_tasks(
        &self,
        seek_table: &ZeekstdSeekTable,
        requested_threads: usize,
    ) -> Result<Vec<Z3dsExtractTask>> {
        let frame_count = seek_table.num_frames();
        if frame_count == 0 {
            return Ok(Vec::new());
        }

        let desired_tasks = requested_threads
            .max(1)
            .saturating_mul(Z3DS_EXTRACT_TASKS_PER_THREAD)
            .max(1) as u64;
        let by_thread_budget = seek_table.size_decomp().div_ceil(desired_tasks).max(1);
        let target = by_thread_budget.min(Z3DS_EXTRACT_MAX_CHUNK_BYTES as u64);
        let mut tasks = Vec::new();
        let mut index = 0_usize;
        let mut frame = 0_u32;
        while frame < frame_count {
            let first_frame = frame;
            let offset = seek_table
                .frame_start_decomp(frame)
                .map_err(|error| self.map_zstd_error("extract frame start", error))?;
            let mut end = offset;
            while frame < frame_count {
                let frame_end = seek_table
                    .frame_end_decomp(frame)
                    .map_err(|error| self.map_zstd_error("extract frame end", error))?;
                let passes_limit =
                    frame_end.saturating_sub(offset) > Z3DS_EXTRACT_MAX_CHUNK_BYTES as u64;
                if passes_limit && frame > first_frame {
                    break;
                }
                end = frame_end;
                frame += 1;
                if end.saturating_sub(offset) >= target {
                    break;
                }
            }
            tasks.push(Z3dsExtractTask {
                index,
                offset,
                len: end.saturating_sub(offset),
                frames: first_frame..frame,
            });
            index += 1;
        }
        Ok(tasks)
    }

    fn extract_chunk_from_reader<R: Read + Seek>(
        &self,
        payload_reader: R,
        seek_table: &ZeekstdSeekTable,
        task: &Z3dsExtractTask,
        buffers: &IoBufferPool,
    ) -> Result<Z3dsDecodedExtractChunk> {
        let extract_end = task
            .offset
            .checked_add(task.len)
            .ok_or_else(|| RomWeaverError::Validation("z3ds extract offset overflowed".into()))?;
        // Inject the already-parsed seek table instead of letting the decoder re-read and re-parse
        // it from the source for every task (the trailing table is identical for all of them).
        let mut decompressor = ZeekstdDecodeOptions::new(payload_reader)
            .seek_table(seek_table.clone())
            .into_decoder()
            .map_err(|error| self.map_zstd_error("extract initialize", error))?;
        decompressor
            .set_offset(task.offset)
            .map_err(|error| self.map_zstd_error("extract seek", error))?;
        decompressor
            .set_offset_limit(extract_end)
            .map_err(|error| self.map_zstd_error("extract limit", error))?;

        let capacity = usize::try_from(task.len).map_err(|_| {
            RomWeaverError::Validation("z3ds extract chunk size exceeded supported range".into())
        })?;
        let mut output = buffers.take_empty(capacity);
        let buffer_len = capacity.clamp(1, Z3DS_DECODE_BUFFER_BYTES);
        let mut buffer = vec![0_u8; buffer_len];
        let mut written = 0_u64;
        while written < task.len {
            let remaining = task.len - written;
            let to_decode = usize::try_from(remaining)
                .unwrap_or(usize::MAX)
                .min(buffer.len());
            let decoded = decompressor
                .decompress(&mut buffer[..to_decode])
                .map_err(|error| self.map_zstd_error("extract", error))?;
            if decoded == 0 {
                return Err(RomWeaverError::Validation(format!(
                    "z3ds extract chunk {} stopped early at {} of {} bytes",
                    task.index, written, task.len
                )));
            }
            output.extend_from_slice(&buffer[..decoded]);
            written = written.saturating_add(decoded as u64);
        }
        Ok(Z3dsDecodedExtractChunk {
            index: task.index,
            data: output,
        })
    }

    /// Decode one task into a pooled buffer. `worker` starts empty and is filled by the
    /// first task, since opening the archive can fail.
    fn extract_chunk_task(
        &self,
        worker: &mut Option<Z3dsFrameDecoder>,
        input: &Z3dsExtractInput<'_>,
        task: &Z3dsExtractTask,
    ) -> Result<Z3dsDecodedExtractChunk> {
        let decoder = match worker {
            Some(decoder) => decoder,
            None => worker.insert(Z3dsFrameDecoder::open(input.source)?),
        };
        // Other writers use frames of 32 MiB and more. Streaming those holds zstd's window instead
        // of the whole compressed frame.
        let mut stream = task.len > Z3DS_EXTRACT_MAX_CHUNK_BYTES as u64;
        for frame in task.frames.clone() {
            let frame_len = input
                .seek_table
                .frame_size_comp(frame)
                .map_err(|error| self.map_zstd_error("extract frame size", error))?;
            stream |= frame_len > Z3DS_EXTRACT_READ_BYTES as u64;
        }
        trace!(
            task = task.index,
            offset = task.offset,
            len = task.len,
            frames = ?task.frames,
            stream,
            "z3ds extract task"
        );
        if stream {
            let payload_reader = Z3dsPayloadReader::new(
                &mut decoder.source,
                input.header.payload_offset(),
                input.header.compressed_size,
            )?;
            return self.extract_chunk_from_reader(
                payload_reader,
                input.seek_table,
                task,
                input.buffers,
            );
        }
        self.extract_whole_frames(decoder, input, task)
    }

    /// Decode a task whose compressed frames fit in memory. Whole frames are read in runs and
    /// decoded straight into the output chunk. This skips zstd's streaming window and gives
    /// browser workers one large read instead of many small ones.
    fn extract_whole_frames(
        &self,
        decoder: &mut Z3dsFrameDecoder,
        input: &Z3dsExtractInput<'_>,
        task: &Z3dsExtractTask,
    ) -> Result<Z3dsDecodedExtractChunk> {
        let seek_table = input.seek_table;
        let payload_start = input.header.payload_offset();
        let table_error = |error| self.map_zstd_error("extract frame offset", error);
        let too_large = || {
            RomWeaverError::Validation("z3ds extract chunk size exceeded supported range".into())
        };
        let capacity = usize::try_from(task.len).map_err(|_| too_large())?;
        let mut output = io::Cursor::new(input.buffers.take_empty(capacity));
        let mut next_frame = task.frames.start;
        while next_frame < task.frames.end {
            let run_start = seek_table
                .frame_start_comp(next_frame)
                .map_err(table_error)?;
            let first_frame = next_frame;
            let mut run_end = run_start;
            while next_frame < task.frames.end {
                let frame_end = seek_table.frame_end_comp(next_frame).map_err(table_error)?;
                if next_frame > first_frame
                    && frame_end - run_start > Z3DS_EXTRACT_READ_BYTES as u64
                {
                    break;
                }
                run_end = frame_end;
                next_frame += 1;
            }

            let run_len = usize::try_from(run_end - run_start).map_err(|_| too_large())?;
            let (mut remaining, decompressor) =
                decoder.read(payload_start.saturating_add(run_start), run_len)?;
            for frame in first_frame..next_frame {
                let size = seek_table.frame_size_comp(frame).map_err(table_error)?;
                let (frame_bytes, rest) =
                    remaining.split_at(usize::try_from(size).map_err(|_| too_large())?);
                remaining = rest;
                let expected = seek_table.frame_size_decomp(frame).map_err(table_error)?;
                let decoded = decompressor
                    .decompress_to_buffer(frame_bytes, &mut output)
                    .map_err(|error| {
                        RomWeaverError::Validation(format!(
                            "z3ds extract failed in frame {frame}: {error}"
                        ))
                    })?;
                if decoded as u64 != expected {
                    return Err(RomWeaverError::Validation(format!(
                        "z3ds extract frame {frame} decoded to {decoded} bytes but expected {expected}"
                    )));
                }
                output.set_position(output.position() + decoded as u64);
            }
        }
        Ok(Z3dsDecodedExtractChunk {
            index: task.index,
            data: output.into_inner(),
        })
    }

    fn plan_extract_threads(
        context: &OperationContext,
        execution: &ThreadExecution,
        total_bytes: u64,
        largest_task: u64,
    ) -> Result<Z3dsExtractThreads> {
        let algorithms =
            StreamingChecksum::requested_algorithm_count(context.extract_checksum_algorithms())?;
        // Chunks queued for a lone hash worker would add several large frames to the peak.
        let lone_hash_of_large_frames =
            algorithms == 1 && largest_task > Z3DS_EXTRACT_MAX_CHUNK_BYTES as u64;
        let hash = if parallel_hashing_pays_off(total_bytes) && !lone_hash_of_large_frames {
            context
                .plan_threads(ThreadCapability::parallel(None))
                .effective_threads
        } else {
            1
        };
        let threads = Z3dsExtractThreads::split(
            execution.effective_threads,
            hash,
            algorithms,
            cfg!(target_family = "wasm"),
        );
        debug!(algorithms, ?threads, "z3ds extract thread split");
        Ok(threads)
    }

    /// Reserve the heap for a threaded extract whose tasks are single large frames. Return the
    /// threads that fit in it. Smaller frames go through the recycled chunk pool instead.
    fn reserve_large_frame_heap(
        input: &Z3dsExtractInput<'_>,
        threads: Z3dsExtractThreads,
        tasks: &[Z3dsExtractTask],
    ) -> Result<Z3dsExtractThreads> {
        let Some(largest) = tasks
            .iter()
            .max_by_key(|task| task.len)
            .filter(|task| task.len > Z3DS_EXTRACT_MAX_CHUNK_BYTES as u64)
        else {
            return Ok(threads);
        };
        let window = Self::frame_window_bytes(input, largest.frames.start)?.min(largest.len);
        let to_usize = |bytes: u64| usize::try_from(bytes).unwrap_or(usize::MAX);
        let heap_reserve = |threads: &Z3dsExtractThreads| {
            z3ds_extract_heap_reserve(
                threads,
                tasks.len(),
                to_usize(largest.len),
                to_usize(window),
            )
        };
        // Only the wasm heap is reserved, so other hosts keep every decoder.
        let threads = if cfg!(target_family = "wasm") {
            threads.fit_heap(PARALLEL_HEAP_RESERVE_MAX_BYTES, heap_reserve)
        } else {
            threads
        };
        let reserve = heap_reserve(&threads);
        debug!(
            reserve,
            window,
            largest_task = largest.len,
            decode_threads = threads.decode,
            "z3ds extract reserve parallel heap"
        );
        reserve_parallel_heap(reserve);
        Ok(threads)
    }

    /// The window size in a frame's zstd header. A header that does not parse counts as no window,
    /// and decoding that frame reports the error.
    fn frame_window_bytes(input: &Z3dsExtractInput<'_>, frame: u32) -> Result<u64> {
        /// `ZSTD_FRAMEHEADERSIZE_MAX`.
        const FRAME_HEADER_MAX_BYTES: u64 = 18;
        let table_error =
            |error| Z3dsContainerHandler.map_zstd_error("extract frame offset", error);
        let start = input
            .seek_table
            .frame_start_comp(frame)
            .map_err(table_error)?;
        let len = input
            .seek_table
            .frame_size_comp(frame)
            .map_err(table_error)?;
        let mut source = File::open(input.source)?;
        source.seek(SeekFrom::Start(
            input.header.payload_offset().saturating_add(start),
        ))?;
        let bytes = rom_weaver_core::read_up_to(source, len.min(FRAME_HEADER_MAX_BYTES) as usize)?;
        Ok(match zstd::zstd_safe::get_frame_header(&bytes) {
            Ok(zstd::zstd_safe::FrameHeaderStatus::Complete(header)) => header.windowSize,
            _ => 0,
        })
    }

    fn extract_pipeline_messages() -> OrderedStreamingMessages {
        OrderedStreamingMessages {
            worker_closed: "z3ds extract workers ended before all chunks were consumed",
            result_closed: "z3ds extract pipeline ended before all chunks were produced",
        }
    }

    /// The raw length of each frame of a `total_len` byte input, in file order.
    fn create_frame_lengths(total_len: u64) -> Result<Vec<usize>> {
        let frame_len = Z3DS_DEFAULT_FRAME_SIZE_BYTES as u64;
        let whole_frames = usize::try_from(total_len / frame_len)
            .map_err(|_| RomWeaverError::Validation("z3ds create has too many frames".into()))?;
        let mut lengths = vec![Z3DS_DEFAULT_FRAME_SIZE_BYTES; whole_frames];
        let tail = (total_len % frame_len) as usize;
        if tail > 0 {
            lengths.push(tail);
        }
        Ok(lengths)
    }

    /// Read the next frame of the input into a pooled buffer.
    fn read_create_frame(
        input: &mut File,
        buffers: &IoBufferPool,
        frame_len: usize,
    ) -> Result<Vec<u8>> {
        let mut data = buffers.take_empty(frame_len);
        data.resize(frame_len, 0);
        input.read_exact(&mut data)?;
        Ok(data)
    }

    /// Stream one finished frame straight to the output and record it in the running seek table,
    /// updating the running totals. Frames must arrive in `index` order (the streaming pipeline and
    /// the sequential path both deliver them ordered), which lets create avoid buffering the entire
    /// compressed file in memory before writing - critical under the browser's wasm memory cap.
    fn write_create_frame(
        &self,
        output: &mut BufWriter<File>,
        seek_table: &mut ZeekstdSeekTable,
        totals: &mut Z3dsCreateTotals,
        frame: &Z3dsCompressedFrame,
    ) -> Result<()> {
        if frame.index != totals.frame_count {
            return Err(RomWeaverError::Validation(format!(
                "z3ds frame {} arrived out of order (expected {})",
                frame.index, totals.frame_count
            )));
        }
        let copied = u64::try_from(frame.compressed.len()).map_err(|_| {
            RomWeaverError::Validation("z3ds compressed frame length overflowed".into())
        })?;
        if copied != u64::from(frame.compressed_size) {
            return Err(RomWeaverError::Validation(format!(
                "z3ds frame {} buffered {} bytes but expected {} bytes",
                frame.index, copied, frame.compressed_size
            )));
        }
        output.write_all(&frame.compressed)?;
        seek_table
            .log_frame(frame.compressed_size, frame.decompressed_size)
            .map_err(|error| self.map_zstd_error("seek table build", error))?;
        totals.compressed_frame_bytes = totals.compressed_frame_bytes.saturating_add(copied);
        totals.uncompressed_bytes = totals
            .uncompressed_bytes
            .saturating_add(u64::from(frame.decompressed_size));
        totals.frame_count += 1;
        Ok(())
    }

    fn write_seek_table(
        &self,
        output: &mut BufWriter<File>,
        seek_table: ZeekstdSeekTable,
    ) -> Result<u64> {
        let mut serializer = seek_table.into_serializer();
        let seek_table_bytes = u64::try_from(serializer.encoded_len())
            .map_err(|_| RomWeaverError::Validation("z3ds seek table size overflowed".into()))?;
        io::copy(&mut serializer, output)?;

        Ok(seek_table_bytes)
    }
}

impl ContainerHandlerOperations for Z3dsContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        &Z3DS
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        match File::open(source).and_then(|mut file| {
            let mut magic = [0_u8; 4];
            file.read_exact(&mut magic)?;
            Ok(magic)
        }) {
            Ok(magic) if magic == Z3dsFileHeader::MAGIC => ProbeConfidence::Signature,
            _ => ProbeConfidence::Extension,
        }
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let execution = context.plan_threads(ThreadCapability::single_threaded());
        let mut file = File::open(&request.source)?;
        let header = self.read_header(&request.source, &mut file)?;
        let metadata = self.read_metadata(&mut file, header)?;
        let parsed_metadata = Z3dsMetadata::parse(&metadata);
        let ratio = if header.uncompressed_size == 0 {
            0.0
        } else {
            (header.compressed_size as f64 / header.uncompressed_size as f64) * 100.0
        };
        let metadata_label = if header.metadata_size == 0 {
            "metadata=none".to_string()
        } else if parsed_metadata.item_names.is_empty() {
            format!(
                "metadata={} bytes, version={}",
                header.metadata_size,
                parsed_metadata
                    .version
                    .map(|value| value.to_string())
                    .unwrap_or_else(|| "unknown".to_string())
            )
        } else {
            format!(
                "metadata={} bytes, keys={}",
                header.metadata_size,
                parsed_metadata.item_names.join(",")
            )
        };

        let mut report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(Z3DS.name.to_string()),
            "probe",
            format!(
                "z3ds: {} bytes -> {} bytes ({ratio:.2}%), underlying_magic={}, {}",
                header.uncompressed_size,
                header.compressed_size,
                self.format_magic(header.underlying_magic),
                metadata_label
            ),
            Some(100.0),
            Some(execution),
        );
        // Every z3ds payload is a Nintendo 3DS image, so the container magic alone
        // pins the platform with no payload decode. Hosts use it to pick which
        // identify database to load before hashing.
        let mut details = serde_json::Map::new();
        rom_weaver_checksum::RomIdentity {
            platform: Some(rom_weaver_checksum::platform_detection::platform::N3DS),
            disc_format: None,
        }
        .write_into(&mut details);
        report.details = Some(serde_json::Value::Object(details));
        Ok(report)
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let mut file = File::open(&request.source)?;
        let header = self.read_header(&request.source, &mut file)?;
        Ok(vec![context.output_file_name(
            self.extract_name_with_underlying_magic(&request.source, Some(header.underlying_magic)),
        )])
    }

    fn list_entry_records(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        // Report the decompressed output name and its size straight from the header so input
        // discovery can enumerate the single produced file without performing a full extract.
        let mut file = File::open(&request.source)?;
        let header = self.read_header(&request.source, &mut file)?;
        Ok(vec![ContainerListEntry {
            path: context.output_file_name(self.extract_name_with_underlying_magic(
                &request.source,
                Some(header.underlying_magic),
            )),
            size: Some(header.uncompressed_size),
        }])
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let mut file = File::open(&request.source)?;
        let header = self.read_header(&request.source, &mut file)?;
        let output_name = context.output_file_name(
            self.extract_name_with_underlying_magic(&request.source, Some(header.underlying_magic)),
        );
        request.ensure_single_output_selected(&output_name)?;

        let payload_start = header.payload_offset();
        drop(file);
        // Parse the seekable frame table once on this (main) thread. `SeekTable::from_seekable`
        // only reads the trailing table, not the payload, so it is cheap; every worker then shares
        // this parse instead of re-reading and re-parsing the table for each chunk it decodes.
        let seek_table = {
            let mut table_reader = Z3dsPayloadReader::new(
                File::open(&request.source)?,
                payload_start,
                header.compressed_size,
            )?;
            ZeekstdSeekTable::from_seekable(&mut table_reader)
                .map_err(|error| self.map_zstd_error("extract seek table", error))?
        };
        if header.uncompressed_size != seek_table.size_decomp() {
            return Err(RomWeaverError::Validation(format!(
                "source `{}` has an uncompressed size of {} bytes in its z3ds header but holds {} bytes",
                request.source.display(),
                header.uncompressed_size,
                seek_table.size_decomp()
            )));
        }
        let tasks =
            self.build_extract_tasks(&seek_table, context.thread_budget().requested_threads())?;

        fs::create_dir_all(&request.out_dir)?;
        let output_path = request.out_dir.join(&output_name);
        request.ensure_output_is_not_source(&output_path)?;

        let execution = context.plan_threads(ThreadCapability::parallel(Some(tasks.len().max(1))));
        debug!(
            format = Z3DS.name,
            compressed_size = header.compressed_size,
            uncompressed_size = header.uncompressed_size,
            tasks = tasks.len(),
            used_parallelism = execution.used_parallelism,
            effective_threads = execution.effective_threads,
            "z3ds extract start"
        );
        // Decoded chunks cycle between the workers and the writer, so the run allocates only as many
        // as are ever in flight. A task that is one larger frame allocates and frees its own.
        let largest_task = tasks.iter().map(|task| task.len).max().unwrap_or(0);
        let threads = Self::plan_extract_threads(
            context,
            &execution,
            header.uncompressed_size,
            largest_task,
        )?;
        let output_buffers = Arc::new(IoBufferPool::new(
            largest_task.min(Z3DS_EXTRACT_MAX_CHUNK_BYTES as u64) as usize,
            bounded_items_for_threads(threads.decode),
        ));
        let input = Z3dsExtractInput {
            source: &request.source,
            header,
            seek_table: &seek_table,
            buffers: &output_buffers,
        };
        let threads = if execution.used_parallelism {
            Self::reserve_large_frame_heap(&input, threads, &tasks)?
        } else {
            threads
        };
        // Hash the decompressed output as it is written so a requested `--checksum` is computed
        // during extract (overlapping the work) instead of forcing the caller into a second full
        // read of the output, matching the libarchive/chd/rvz extract paths.
        let mut extract_writer = ExtractChunkWriter::new(
            context,
            &execution,
            Z3DS.name,
            header.uncompressed_size,
            &output_path,
            request.overwrite,
            Some(SharedExtractBuffers {
                pool: output_buffers.clone(),
                hash_threads: threads.hash,
            }),
        )?;
        let decode_result: Result<()> = if execution.used_parallelism {
            // Workers decode bounded, frame-aligned windows independently, keeping peak memory to
            // one task per worker instead of the full image.
            decode_tasks_ordered(
                &tasks,
                threads.decode,
                Self::extract_pipeline_messages(),
                |task: &Z3dsExtractTask| task.len,
                |worker, task| self.extract_chunk_task(worker, &input, &task),
                |chunk: Z3dsDecodedExtractChunk, task_len| {
                    extract_writer.write(chunk.index, chunk.data, task_len)
                },
            )
        } else {
            let mut worker = None;
            tasks.iter().try_for_each(|task| {
                let chunk = self.extract_chunk_task(&mut worker, &input, task)?;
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
            Some(Z3DS.name.to_string()),
            "extract",
            format!(
                "extracted `{}` to `{}` ({} bytes written)",
                request.source.display(),
                output_path.display(),
                header.uncompressed_size
            ),
            Some(100.0),
            Some(execution.clone()),
        );
        let report = attach_extraction_details(report, 1, 1, header.uncompressed_size, &execution);
        let report = attach_extract_checksum_details(report, output_checksums);
        Ok(attach_emitted_file_paths(report, &[output_path]))
    }

    fn validate_create(
        &self,
        request: &ContainerCreateRequest,
        _context: &OperationContext,
    ) -> Result<()> {
        let (input_path, _level) = self.resolve_create_input_and_level(request)?;
        Self::read_3ds_head(input_path).map(drop)
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let (input_path, level) = self.resolve_create_input_and_level(request)?;
        let head = Self::read_3ds_head(input_path)?;
        let input_size = fs::metadata(input_path)?.len();
        let frame_lengths = Self::create_frame_lengths(input_size)?;
        // Plan threads without building a shared pool: the scoped pipeline owns exactly the worker
        // threads it needs, which avoids double-booking the bounded wasm worker pool.
        let execution =
            context.plan_threads(ThreadCapability::parallel(Some(frame_lengths.len().max(1))));
        debug!(
            format = Z3DS.name,
            input = %input_path.display(),
            input_size,
            level,
            frames = frame_lengths.len(),
            used_parallelism = execution.used_parallelism,
            effective_threads = execution.effective_threads,
            "z3ds create start"
        );
        let create_progress_label = format!("creating `{}`", Z3DS.name);
        let create_progress_bytes = Arc::new(AtomicU64::new(0));
        let create_progress_bucket = Arc::new(AtomicU8::new(0));

        let underlying_magic = detect_underlying_magic(&head);
        debug!(
            underlying_magic = %self.format_magic(underlying_magic),
            "z3ds create underlying magic"
        );

        let metadata = Z3dsMetadata::encode_default(Z3DS_DEFAULT_FRAME_SIZE_BYTES);
        let metadata_aligned = Self::align_16(metadata.len());
        let metadata_size = u32::try_from(metadata_aligned).map_err(|_| {
            RomWeaverError::Validation("z3ds metadata exceeded supported size".into())
        })?;

        let mut header = Z3dsFileHeader {
            underlying_magic,
            metadata_size,
            compressed_size: 0,
            uncompressed_size: 0,
        };
        let mut totals = Z3dsCreateTotals::default();

        // Write frames in order as they finish so peak memory depends on the
        // read-ahead window and worker contexts, not the compressed image size;
        // the output guard removes a partial file on error.
        let report_chunk_progress = |frame_len: u64| {
            if input_size > 0 {
                let completed = create_progress_bytes
                    .fetch_add(frame_len, Ordering::Relaxed)
                    .saturating_add(frame_len)
                    .min(input_size);
                maybe_emit_container_byte_progress(
                    context,
                    completed,
                    input_size,
                    ContainerByteProgress {
                        command: "compress",
                        format: Z3DS.name,
                        stage: "create",
                        label: &create_progress_label,
                        thread_execution: Some(&execution),
                        emitted_progress_bucket: create_progress_bucket.as_ref(),
                    },
                );
            }
        };
        let build: Result<()> = (|| {
            if let Some(parent) = request.output.parent() {
                fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
            }
            // Large write buffer: streaming frames to disk interleaves the writes with the
            // coordinator thread's read-ahead, so batching them into a few big writes (instead of
            // the default 8 KiB BufWriter's thousands of small ones) keeps the reader feeding the
            // compressors at fast levels. 4 MiB is negligible against the wasm memory budget.
            let mut output = BufWriter::with_capacity(
                4 * 1024 * 1024,
                File::create(&request.output).io_op(IoOp::Create, &request.output)?,
            );
            let mut seek_table = ZeekstdSeekTable::new();
            header.write_to(output.get_mut())?;
            if !metadata.is_empty() {
                output.write_all(&metadata)?;
            }
            if metadata_aligned > metadata.len() {
                output.write_all(&vec![0_u8; metadata_aligned - metadata.len()])?;
            }

            // Raw and compressed frames share one set of buffers, sized for the larger of the two.
            let buffers = IoBufferPool::new(
                zstd::zstd_safe::compress_bound(Z3DS_DEFAULT_FRAME_SIZE_BYTES),
                bounded_items_for_threads(execution.effective_threads)
                    .saturating_add(execution.effective_threads),
            );
            let mut input = File::open(input_path)?;
            if execution.used_parallelism {
                // Read frames on the caller and hand bounded buffers to workers, keeping output ordered and
                // the worker count at `effective_threads`.
                reserve_parallel_heap(z3ds_create_heap_reserve(execution.effective_threads, level));
                ordered_streaming_compress(
                    &frame_lengths,
                    execution.effective_threads,
                    OrderedStreamingMessages {
                        worker_closed: "z3ds compression workers ended before all frames were consumed",
                        result_closed: "z3ds compression pipeline ended before all frames were produced",
                    },
                    |_, &frame_len| {
                        context.cancel().check()?;
                        let data = Self::read_create_frame(&mut input, &buffers, frame_len)?;
                        report_chunk_progress(frame_len as u64);
                        Ok(data)
                    },
                    || Z3dsFrameCompressor::new(&buffers, level),
                    |compressor, index, data| compressor.compress(index, data),
                    |_, frame| {
                        self.write_create_frame(&mut output, &mut seek_table, &mut totals, &frame)?;
                        buffers.recycle(frame.compressed);
                        Ok(())
                    },
                )?;
            } else {
                let mut compressor = Z3dsFrameCompressor::new(&buffers, level);
                for (index, &frame_len) in frame_lengths.iter().enumerate() {
                    context.cancel().check()?;
                    let data = Self::read_create_frame(&mut input, &buffers, frame_len)?;
                    let frame = compressor.compress(index, data)?;
                    report_chunk_progress(frame_len as u64);
                    self.write_create_frame(&mut output, &mut seek_table, &mut totals, &frame)?;
                    buffers.recycle(frame.compressed);
                }
            }

            let seek_table_bytes = self.write_seek_table(&mut output, seek_table)?;
            output.flush()?;
            header.compressed_size = totals
                .compressed_frame_bytes
                .saturating_add(seek_table_bytes);
            header.uncompressed_size = totals.uncompressed_bytes;
            header.write_to(output.get_mut())?;
            output.flush()?;
            Ok(())
        })();
        if let Err(error) = build {
            let _ = fs::remove_file(&request.output);
            return Err(error);
        }

        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(Z3DS.name.to_string()),
            "create",
            format!(
                "created z3ds `{}` from `{}` (zstd level={}, frame={} bytes, {} bytes, {} frame(s))",
                request.output.display(),
                input_path.display(),
                level,
                Z3DS_DEFAULT_FRAME_SIZE_BYTES,
                header.compressed_size,
                totals.frame_count
            ),
            Some(100.0),
            Some(execution.clone()),
        );
        Ok(attach_compression_details(
            report,
            "zstd",
            Some(level),
            header.uncompressed_size,
            &execution,
        ))
    }
}

/// Offset of the NCSD/NCCH magic inside real `.3ds`/`.cci`/`.cxi` images.
const NCSD_MAGIC_OFFSET: usize = 0x100;

/// The Z3DS header's underlying magic for a payload, as upstream Azahar writes it: `NCSD`
/// (.3ds/.cci), `NCCH` (.cxi), `CIA\0` (.cia) or `3DSX`. Real NCSD/NCCH images carry their magic
/// at 0x100 (offset 0 is the RSA signature) and a CIA begins with its header size. Unrecognized
/// payloads keep their first four bytes.
fn detect_underlying_magic(head: &[u8]) -> [u8; 4] {
    let at = |offset: usize| -> Option<[u8; 4]> {
        head.get(offset..offset + 4)
            .and_then(|bytes| bytes.try_into().ok())
    };
    if at(0) == Some(*b"3DSX") {
        return *b"3DSX";
    }
    if let Some(magic) = at(NCSD_MAGIC_OFFSET).filter(|magic| matches!(magic, b"NCSD" | b"NCCH")) {
        return magic;
    }
    if at(0) == Some(CIA_HEADER_SIZE_BYTES) {
        return *b"CIA\0";
    }
    let mut first = [0_u8; 4];
    let len = head.len().min(4);
    first[..len].copy_from_slice(&head[..len]);
    first
}

/// The extension that names the Nintendo 3DS image at `path` by its content: `cci`, `cxi`, `cia`,
/// or `3dsx`. `None` for any other file.
pub fn three_ds_image_extension(path: &Path) -> Result<Option<&'static str>> {
    let head = rom_weaver_core::read_up_to(File::open(path)?, NCSD_MAGIC_OFFSET + 4)?;
    let magic = detect_underlying_magic(&head);
    Ok(Z3DS_SUBTYPES
        .iter()
        .find(|subtype| subtype.underlying_magic == Some(magic))
        .map(|subtype| subtype.underlying_extension))
}

/// True when `head` (the first bytes of the input) starts like a 3DS image: a
/// bare table magic, a CIA header size, or NCSD/NCCH at 0x100.
pub(crate) fn looks_like_3ds(head: &[u8]) -> bool {
    let at = |offset: usize| head.get(offset..offset + 4);
    let table_magic = Z3DS_SUBTYPES
        .iter()
        .filter_map(|subtype| subtype.underlying_magic)
        .any(|magic| at(0) == Some(magic.as_slice()));
    table_magic
        || at(0) == Some([0x20, 0x20, 0, 0].as_slice())
        || matches!(at(NCSD_MAGIC_OFFSET), Some(b"NCSD" | b"NCCH"))
}

#[cfg(test)]
#[path = "../../tests/unit/z3ds.rs"]
mod tests;
