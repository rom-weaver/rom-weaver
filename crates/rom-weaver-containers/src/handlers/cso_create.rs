//! Writes CSO v1 and ZSO images. The CSO layout follows the maxcso compressor. It uses the same
//! header fields, block sizes, index alignment, and raw-block rule. So only the compressed bytes
//! of a block can differ.
//! ZSO keeps 2048-byte blocks at every size.

use super::cso::{CSO_INDEX_FLAG, CsoContainerHandler, CsoKind};
use super::*;
use rom_weaver_core::{IoOp, IoResultExt, parallel_heap_reserve, reserve_parallel_heap};
use tracing::{debug, trace};

const HEADER_BYTES: u32 = 24;
const SECTOR_BYTES: u64 = 2048;
/// Every known reader takes this block size.
const SMALL_BLOCK_BYTES: usize = 2048;
/// maxcso's default from [`LARGE_IMAGE_BYTES`] up, which keeps the index of a DVD image small.
const LARGE_BLOCK_BYTES: usize = 16 * 1024;
const LARGE_IMAGE_BYTES: u64 = 1 << 31;
/// Image bytes per create task. A multiple of every block size.
const TASK_BYTES: usize = 1024 * 1024;
/// Largest image whose index alignment stays at or below one sector.
const MAX_IMAGE_BYTES: u64 = 2 << 40;
/// The sync pattern of a raw 2352-byte CD sector, which an `.iso` never starts with.
const RAW_SECTOR_SYNC: [u8; 12] = crate::cd_sector::SYNC_PATTERN;

/// Heap of one worker's deflate or LZ4 HC state and its block buffer.
const WORKER_STATE_BYTES: usize = 512 * 1024;
const THREAD_STACK_BYTES: usize = 2 * 1024 * 1024;

/// The image a create request writes, with every choice made.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CsoCreatePlan {
    input: PathBuf,
    pub(crate) image_bytes: u64,
    codec: &'static str,
    level: i32,
    pub(crate) geometry: CsoGeometry,
}

impl CsoCreatePlan {
    /// The number of `TASK_BYTES` reads that the image is compressed in.
    fn task_count(&self) -> usize {
        self.image_bytes.div_ceil(TASK_BYTES as u64) as usize
    }
}

/// Block and index layout of one image.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct CsoGeometry {
    pub(crate) block_bytes: usize,
    pub(crate) blocks: usize,
    /// Left shift of every index entry.
    pub(crate) alignment: u8,
    /// Where the first block starts.
    pub(crate) data_start: u64,
}

impl CsoGeometry {
    pub(crate) fn new(kind: CsoKind, image_bytes: u64) -> Result<Self> {
        // Open PS2 Loader reads 2048-byte ZSO blocks only, so ZSO keeps them at every size.
        let block_bytes = if kind == CsoKind::Cso && image_bytes >= LARGE_IMAGE_BYTES {
            LARGE_BLOCK_BYTES
        } else {
            SMALL_BLOCK_BYTES
        };
        if image_bytes > MAX_IMAGE_BYTES {
            return Err(RomWeaverError::Validation(format!(
                "a {image_bytes}-byte image is too large for a CSO or ZSO file"
            )));
        }
        let blocks = image_bytes.div_ceil(block_bytes as u64);
        let index_end = u64::from(HEADER_BYTES) + (blocks + 1) * 4;
        // A block never takes more than `block_bytes`, so this is the end of an image of raw blocks.
        let worst_end = index_end + blocks * block_bytes as u64;
        let mut alignment = 0_u8;
        while worst_end >> alignment >= u64::from(CSO_INDEX_FLAG) {
            alignment += 1;
        }
        Ok(Self {
            block_bytes,
            blocks: usize::try_from(blocks).map_err(|_| {
                RomWeaverError::Validation("the image has too many blocks for this system".into())
            })?,
            alignment,
            data_start: index_end.next_multiple_of(1 << alignment),
        })
    }

    fn header(self, kind: CsoKind, image_bytes: u64) -> [u8; HEADER_BYTES as usize] {
        let mut header = [0; HEADER_BYTES as usize];
        header[..4].copy_from_slice(&kind.magic());
        header[4..8].copy_from_slice(&HEADER_BYTES.to_le_bytes());
        header[8..16].copy_from_slice(&image_bytes.to_le_bytes());
        header[16..20].copy_from_slice(&(self.block_bytes as u32).to_le_bytes());
        header[20] = 1;
        header[21] = self.alignment;
        header
    }
}

/// The compressed form of one task's blocks, each padded to the index alignment.
struct CsoCompressedTask {
    data: Vec<u8>,
    /// Stored length of each block, in alignment units, with [`CSO_INDEX_FLAG`] on a raw block.
    blocks: Vec<u32>,
}

/// One create worker. The deflate state is built once and reset for each block.
struct CsoBlockCompressor<'a> {
    kind: CsoKind,
    level: i32,
    geometry: CsoGeometry,
    buffers: &'a IoBufferPool,
    deflate: Option<flate2::Compress>,
    scratch: Vec<u8>,
}

impl<'a> CsoBlockCompressor<'a> {
    fn new(kind: CsoKind, plan: &CsoCreatePlan, buffers: &'a IoBufferPool) -> Self {
        Self {
            kind,
            level: plan.level,
            geometry: plan.geometry,
            buffers,
            deflate: None,
            scratch: vec![0; plan.geometry.block_bytes],
        }
    }

    fn compress(&mut self, data: Vec<u8>) -> Result<CsoCompressedTask> {
        let block_bytes = self.geometry.block_bytes;
        let mut stored = self.buffers.take_empty(data.len());
        let mut blocks = Vec::with_capacity(data.len() / block_bytes);
        for block in data.chunks_exact(block_bytes) {
            let start = stored.len();
            let compressed_len = match self.kind {
                CsoKind::Cso => self.deflate_block(block)?,
                CsoKind::Zso => self.lz4_block(block)?,
            };
            let unit = 1_usize << self.geometry.alignment;
            // A block that alignment would grow back to full size gains nothing from compression.
            let compressed_len =
                compressed_len.filter(|len| len.next_multiple_of(unit) < block_bytes);
            let flag = match compressed_len {
                Some(len) => {
                    stored.extend_from_slice(&self.scratch[..len]);
                    stored.resize(start + len.next_multiple_of(unit), 0);
                    0
                }
                None => {
                    stored.extend_from_slice(block);
                    CSO_INDEX_FLAG
                }
            };
            blocks.push(((stored.len() - start) >> self.geometry.alignment) as u32 | flag);
        }
        self.buffers.recycle(data);
        Ok(CsoCompressedTask {
            data: stored,
            blocks,
        })
    }

    /// Deflates `block` into the scratch buffer. `None` when the result is not smaller.
    fn deflate_block(&mut self, block: &[u8]) -> Result<Option<usize>> {
        let level = flate2::Compression::new(self.level.unsigned_abs());
        let deflate = self
            .deflate
            .get_or_insert_with(|| flate2::Compress::new(level, false));
        deflate.reset();
        let status = deflate
            .compress(block, &mut self.scratch, flate2::FlushCompress::Finish)
            .map_err(|error| {
                RomWeaverError::Validation(format!("cso block compression failed: {error}"))
            })?;
        Ok((status == flate2::Status::StreamEnd).then(|| deflate.total_out() as usize))
    }

    /// Compresses `block` as one bare LZ4 block into the scratch buffer. `None` when the result is
    /// not smaller.
    fn lz4_block(&mut self, block: &[u8]) -> Result<Option<usize>> {
        let too_large = |_| RomWeaverError::Validation("zso block size overflowed".into());
        let source_len = i32::try_from(block.len()).map_err(too_large)?;
        let capacity = i32::try_from(self.scratch.len()).map_err(too_large)?;
        // SAFETY: both pointers come from live, non-overlapping buffers of exactly the lengths
        // passed, and LZ4 writes no more than `capacity` bytes.
        let written = unsafe {
            lz4_sys::LZ4_compress_HC(
                block.as_ptr().cast(),
                self.scratch.as_mut_ptr().cast(),
                source_len,
                capacity,
                self.level,
            )
        };
        Ok(usize::try_from(written).ok().filter(|len| *len > 0))
    }
}

/// Appends finished tasks in order and builds the index.
struct CsoImageWriter {
    output: BufWriter<File>,
    index: Vec<u32>,
    /// Position of the next block, in alignment units.
    position: u32,
    raw_blocks: usize,
}

impl CsoImageWriter {
    /// Leaves room for the header and index, which [`Self::finish`] fills in.
    fn new(output: File, geometry: CsoGeometry) -> Result<Self> {
        let mut output = BufWriter::with_capacity(4 * 1024 * 1024, output);
        io::copy(&mut io::repeat(0).take(geometry.data_start), &mut output)?;
        Ok(Self {
            output,
            index: Vec::with_capacity(geometry.blocks + 1),
            position: (geometry.data_start >> geometry.alignment) as u32,
            raw_blocks: 0,
        })
    }

    fn write(&mut self, task: &CsoCompressedTask) -> Result<()> {
        self.output.write_all(&task.data)?;
        for block in &task.blocks {
            let flag = block & CSO_INDEX_FLAG;
            self.raw_blocks += usize::from(flag != 0);
            self.index.push(self.position | flag);
            self.position += block & !CSO_INDEX_FLAG;
        }
        Ok(())
    }

    fn finish(mut self, header: &[u8]) -> Result<usize> {
        self.index.push(self.position);
        self.output.seek(SeekFrom::Start(0))?;
        self.output.write_all(header)?;
        for entry in &self.index {
            self.output.write_all(&entry.to_le_bytes())?;
        }
        self.output.flush()?;
        Ok(self.raw_blocks)
    }
}

/// Heap a threaded create allocates while its workers run. It MUST be reserved on the
/// coordinating thread first. It holds one buffer per task in flight, raw or compressed. It also
/// holds the buffer each worker is filling, and each worker's stack and codec state.
fn create_heap_reserve(workers: usize) -> usize {
    bounded_items_for_threads(workers)
        .saturating_add(workers)
        .saturating_mul(TASK_BYTES)
        .saturating_add(workers.saturating_mul(WORKER_STATE_BYTES + THREAD_STACK_BYTES))
        .saturating_add(parallel_heap_reserve(0))
}

impl CsoContainerHandler {
    /// The checks `create` and `validate_create` share.
    pub(crate) fn plan_create(&self, request: &ContainerCreateRequest) -> Result<CsoCreatePlan> {
        let name = self.descriptor.name;
        let [input] = request.inputs.as_slice() else {
            return Err(RomWeaverError::Validation(format!(
                "{name} create requires exactly one input file; pass one .iso image"
            )));
        };
        let (codec, default_level, levels) = match self.kind {
            CsoKind::Cso => ("deflate", 9, 0..=9),
            CsoKind::Zso => ("lz4", 12, 1..=12),
        };
        resolve_create_codec(name, request.codec.as_deref(), &[codec], codec)?;
        let level = request.level.unwrap_or(default_level);
        if !levels.contains(&level) {
            return Err(RomWeaverError::usage(format!(
                "{name} level `{level}` is out of range; expected {}..={}",
                levels.start(),
                levels.end()
            )));
        }
        let image_bytes = Self::require_sector_image(name, input)?;
        Ok(CsoCreatePlan {
            input: input.clone(),
            image_bytes,
            codec,
            level,
            geometry: CsoGeometry::new(self.kind, image_bytes)?,
        })
    }

    /// The size of `input`, once it is known to be an image of 2048-byte sectors. The readers of
    /// these formats address nothing smaller. So any other file would lose its tail there.
    fn require_sector_image(name: &str, input: &Path) -> Result<u64> {
        let reason = |reason: &str| {
            RomWeaverError::Validation(format!(
                "`{}` {reason}; {name} holds one disc image with 2048-byte sectors, such as an .iso",
                input.display()
            ))
        };
        let metadata = fs::metadata(input).io_op(IoOp::Inspect, input)?;
        if !metadata.is_file() {
            return Err(reason("is not a file"));
        }
        let len = metadata.len();
        if len == 0 {
            return Err(reason("is empty"));
        }
        if file_starts_with(input, &RAW_SECTOR_SYNC) {
            return Err(reason("is a raw CD track with 2352-byte sectors"));
        }
        if !len.is_multiple_of(SECTOR_BYTES) {
            return Err(reason("is not a whole number of 2048-byte sectors"));
        }
        Ok(len)
    }

    pub(crate) fn write_image(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let name = self.descriptor.name;
        let plan = self.plan_create(request)?;
        let task_count = plan.task_count();
        let execution = context.plan_threads(ThreadCapability::parallel(Some(task_count)));
        debug!(
            format = name,
            input = %plan.input.display(),
            image_bytes = plan.image_bytes,
            level = plan.level,
            geometry = ?plan.geometry,
            tasks = task_count,
            used_parallelism = execution.used_parallelism,
            effective_threads = execution.effective_threads,
            "cso create start"
        );
        let raw_blocks = self
            .write_blocks(&plan, &request.output, context, &execution)
            .inspect_err(|_| {
                let _ = fs::remove_file(&request.output);
            })?;
        let output_bytes = fs::metadata(&request.output)?.len();
        debug!(
            format = name,
            output_bytes,
            blocks = plan.geometry.blocks,
            raw_blocks,
            "cso create done"
        );
        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(name.to_string()),
            "create",
            format!(
                "created {name} `{}` from `{}` ({} level={}, block={} bytes, {output_bytes} bytes)",
                request.output.display(),
                plan.input.display(),
                plan.codec,
                plan.level,
                plan.geometry.block_bytes,
            ),
            Some(100.0),
            Some(execution.clone()),
        );
        Ok(attach_compression_details(
            report,
            plan.codec,
            Some(plan.level),
            plan.image_bytes,
            &execution,
        ))
    }

    /// Writes the whole image and returns how many blocks it holds uncompressed.
    fn write_blocks(
        &self,
        plan: &CsoCreatePlan,
        output: &Path,
        context: &OperationContext,
        execution: &ThreadExecution,
    ) -> Result<usize> {
        let task_count = plan.task_count();
        let label = format!("creating `{}`", self.descriptor.name);
        let progress_bucket = AtomicU8::new(0);
        let workers = execution.effective_threads;
        let buffers = IoBufferPool::new(
            TASK_BYTES,
            bounded_items_for_threads(workers).saturating_add(workers),
        );
        let mut input = File::open(&plan.input).io_op(IoOp::Open, &plan.input)?;
        let mut remaining = plan.image_bytes;
        let mut read_task = || -> Result<Vec<u8>> {
            context.cancel().check()?;
            let len = remaining.min(TASK_BYTES as u64) as usize;
            let mut data = buffers.take_empty(TASK_BYTES);
            data.resize(len, 0);
            input.read_exact(&mut data)?;
            // As in maxcso, a short last block is padded with zeros before it is compressed.
            data.resize(len.next_multiple_of(plan.geometry.block_bytes), 0);
            remaining -= len as u64;
            trace!(len, remaining, "cso create read task");
            maybe_emit_container_byte_progress(
                context,
                plan.image_bytes - remaining,
                plan.image_bytes,
                ContainerByteProgress {
                    command: "compress",
                    format: self.descriptor.name,
                    stage: "create",
                    label: &label,
                    thread_execution: Some(execution),
                    emitted_progress_bucket: &progress_bucket,
                },
            );
            Ok(data)
        };

        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        let file = File::create(output).io_op(IoOp::Create, output)?;
        let mut writer = CsoImageWriter::new(file, plan.geometry)?;
        if execution.used_parallelism {
            reserve_parallel_heap(create_heap_reserve(workers));
            ordered_streaming_compress(
                0..task_count,
                workers,
                OrderedStreamingMessages {
                    worker_closed: "cso compression workers ended before all blocks were consumed",
                    result_closed: "cso compression pipeline ended before all blocks were produced",
                },
                |_, _| read_task(),
                || CsoBlockCompressor::new(self.kind, plan, &buffers),
                |compressor, _, data| compressor.compress(data),
                |_, task| {
                    writer.write(&task)?;
                    buffers.recycle(task.data);
                    Ok(())
                },
            )?;
        } else {
            let mut compressor = CsoBlockCompressor::new(self.kind, plan, &buffers);
            for _ in 0..task_count {
                let task = compressor.compress(read_task()?)?;
                writer.write(&task)?;
                buffers.recycle(task.data);
            }
        }
        writer.finish(&plan.geometry.header(self.kind, plan.image_bytes))
    }
}

#[cfg(test)]
#[path = "../../tests/unit/cso_create.rs"]
mod tests;
