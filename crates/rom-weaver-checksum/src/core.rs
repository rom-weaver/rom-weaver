use super::{
    compute_checksum_values, compute_checksum_values_with_progress, hex_encode,
    planned_checksum_execution, render_label, resolve_algorithms, tuned_chunk_size,
};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::Read,
    path::Path,
};

use std::{
    sync::{Arc, mpsc},
    thread,
    time::{Duration, SystemTime},
};

use adler2::Adler32;
use blake3::Hasher as Blake3Hasher;
use crc16::{ARC, State as Crc16State};
use crc32c::crc32c_append;
use crc32fast::Hasher as Crc32Hasher;
use md5::{Digest as Md5Digest, Md5};
use rom_weaver_core::{
    CancellationToken, ChecksumRequest, OperationContext, OperationFamily, OperationReport, Result,
    RomWeaverError, ThreadCapability, ThreadExecution,
};
use serde_json::json;
use sha1::Sha1;
use sha2::Sha256;
use tracing::trace;

use crate::disc_id::{DISC_ID_ALGORITHM, DiscIdHasher};

/// Static facts about one checksum algorithm: its id, the hex digest width and a
/// display label. `ALGORITHM_TABLE` is the one list every consumer derives from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChecksumAlgorithmInfo {
    pub id: &'static str,
    pub hex_len: usize,
    pub label: &'static str,
}

macro_rules! algorithm_table {
    ($(($id:literal, $hex_len:literal, $label:literal)),+ $(,)?) => {
        pub const ALGORITHM_TABLE: &[ChecksumAlgorithmInfo] = &[
            $(ChecksumAlgorithmInfo { id: $id, hex_len: $hex_len, label: $label }),+
        ];
        pub(super) const SUPPORTED_ALGORITHMS: &[&str] = &[$($id),+];
    };
}

/// RetroAchievements hash id. It depends on the detected platform.
/// It sits outside `ALGORITHM_TABLE`, and only `checksum --algo` accepts it.
pub const RA_ALGORITHM: &str = "ra";

algorithm_table![
    ("crc32", 8, "CRC32"),
    ("md5", 32, "MD5"),
    ("sha1", 40, "SHA-1"),
    ("sha256", 64, "SHA-256"),
    ("blake3", 64, "BLAKE3"),
    ("crc32c", 8, "CRC32C"),
    ("crc16", 4, "CRC16"),
    ("adler32", 8, "Adler-32"),
];

/// The algorithms computed by default (also the ones patch headers and weave
/// manifests record). Each id is in `ALGORITHM_TABLE`. Some call sites still
/// spell this list out by hand. Do not reuse this set for filename inference;
/// see `BARE_FILENAME_ALGORITHMS`.
pub const STANDARD_ALGORITHMS: &[&str] = &["crc32", "md5", "sha1"];

/// Algorithms inferred from a bare hex digest in a patch filename. Only widths
/// with a single dominant convention belong here: sha256 and blake3 are both 64
/// hex, so neither may be added. Kept separate from `STANDARD_ALGORITHMS` so
/// growing the default set never changes filename inference.
pub const BARE_FILENAME_ALGORITHMS: &[&str] = &["crc32", "md5", "sha1"];

/// Expected hex digest length for an algorithm id, or `None` when unknown.
pub fn checksum_hex_len(algorithm: &str) -> Option<usize> {
    ALGORITHM_TABLE
        .iter()
        .find(|info| info.id == algorithm)
        .map(|info| info.hex_len)
}

/// The bare-filename algorithm whose digest is exactly `hex_len` hex characters,
/// or `None` when none has that width.
pub fn standard_algorithm_for_hex_len(hex_len: usize) -> Option<&'static str> {
    BARE_FILENAME_ALGORITHMS
        .iter()
        .copied()
        .find(|id| checksum_hex_len(id) == Some(hex_len))
}
pub(super) const MAX_EAGER_MAP_RANGE_BYTES: u64 = 32 * 1024 * 1024;
pub(super) const MIN_CHUNK_SIZE: usize = 256 * 1024;
pub(super) const MAX_CHUNK_SIZE: usize = 4 * 1024 * 1024;
pub(super) const TARGET_CHUNKS_PER_WORKER: u64 = 8;
/// Smallest range that path-based hashing fans one algorithm per thread out for. This goes through
/// the shared rayon pool, not the streaming workers, so it has its own cut-off. On WASM the pool
/// costs about 18 ms to start; with the default three algorithms in headless Chromium, fan-out only
/// breaks even at about 22 MiB (5 algorithms: about 6 MiB). Natively it breaks even at about 4 MiB,
/// but the 8 MiB gain is under 1 ms for three algorithms, so one value serves both there.
#[cfg(not(target_family = "wasm"))]
pub(super) const FANOUT_PARALLEL_THRESHOLD: u64 = 8 * 1024 * 1024;
#[cfg(target_family = "wasm")]
pub(super) const FANOUT_PARALLEL_THRESHOLD: u64 = 25_165_824; // 24 MiB
/// Smallest input that streaming hashing starts threads for. Native threads are cheap, so they
/// pay off from about 1 MiB. On threaded WASM each thread instantiates the module in a pool
/// worker, and every command also arms its pool slots up front. With the same 16-thread budget in
/// headless Chromium, 3-algorithm hashing breaks even at about 3 MiB and 5-algorithm hashing at
/// about 2 MiB; inline hashing wins below that.
#[cfg(not(target_family = "wasm"))]
pub(super) const STREAMING_PARALLEL_THRESHOLD: u64 = 1024 * 1024;
#[cfg(target_family = "wasm")]
pub(super) const STREAMING_PARALLEL_THRESHOLD: u64 = 3_145_728; // 3 MiB

/// Whether streaming `total_len` bytes through hashers is worth starting threads for.
///
/// Streaming hashers that know their output size up front SHOULD ask this so they share one
/// cut-off; below it, starting threads costs more than they save. Variant hashing and the
/// extract chunk writer ask it. CHD and RVZ disc extracts, whose outputs are disc-sized, still
/// size their hashers from the operation budget.
pub fn parallel_hashing_pays_off(total_len: u64) -> bool {
    total_len >= STREAMING_PARALLEL_THRESHOLD
}

pub(super) const CRC32_PARALLEL_THRESHOLD: u64 = 32 * 1024 * 1024;
pub(super) const CRC32_PARALLEL_MIN_BYTES_PER_THREAD: u64 = 16 * 1024 * 1024;
pub(super) const CRC32_PARALLEL_MAX_THREADS: usize = 4;
pub(super) const CRC32C_PARALLEL_THRESHOLD: u64 = 32 * 1024 * 1024;
pub(super) const CRC32C_PARALLEL_MIN_BYTES_PER_THREAD: u64 = 16 * 1024 * 1024;
pub(super) const CRC32C_PARALLEL_MAX_THREADS: usize = 4;
pub(super) const CRC16_PARALLEL_THRESHOLD: u64 = 32 * 1024 * 1024;
pub(super) const CRC16_PARALLEL_MIN_BYTES_PER_THREAD: u64 = 16 * 1024 * 1024;
pub(super) const CRC16_PARALLEL_MAX_THREADS: usize = 4;
pub(super) const ADLER32_PARALLEL_THRESHOLD: u64 = 32 * 1024 * 1024;
pub(super) const ADLER32_PARALLEL_MIN_BYTES_PER_THREAD: u64 = 16 * 1024 * 1024;
pub(super) const ADLER32_PARALLEL_MAX_THREADS: usize = 4;
pub(super) const BLAKE3_PARALLEL_THRESHOLD: u64 = 32 * 1024 * 1024;
pub(super) const BLAKE3_PARALLEL_MIN_BYTES_PER_THREAD: u64 = 16 * 1024 * 1024;
pub(super) const BLAKE3_PARALLEL_MAX_THREADS: usize = 8;
/// One single-algorithm parallel strategy: the sole algorithm it applies to, the
/// plan mode it selects, and the size/thread tuning that gates it.
pub(super) struct ParallelSingleAlgorithm {
    pub(super) algorithm: Algorithm,
    pub(super) mode: ChecksumMode,
    pub(super) threshold: u64,
    pub(super) min_bytes_per_thread: u64,
    pub(super) max_threads: usize,
}

/// Plan selection order is irrelevant: each entry matches a distinct algorithm.
pub(super) const PARALLEL_SINGLE_ALGORITHM_TABLE: &[ParallelSingleAlgorithm] = &[
    ParallelSingleAlgorithm {
        algorithm: Algorithm::Crc32,
        mode: ChecksumMode::ParallelCrc32,
        threshold: CRC32_PARALLEL_THRESHOLD,
        min_bytes_per_thread: CRC32_PARALLEL_MIN_BYTES_PER_THREAD,
        max_threads: CRC32_PARALLEL_MAX_THREADS,
    },
    ParallelSingleAlgorithm {
        algorithm: Algorithm::Crc32c,
        mode: ChecksumMode::ParallelCrc32c,
        threshold: CRC32C_PARALLEL_THRESHOLD,
        min_bytes_per_thread: CRC32C_PARALLEL_MIN_BYTES_PER_THREAD,
        max_threads: CRC32C_PARALLEL_MAX_THREADS,
    },
    ParallelSingleAlgorithm {
        algorithm: Algorithm::Crc16,
        mode: ChecksumMode::ParallelCrc16,
        threshold: CRC16_PARALLEL_THRESHOLD,
        min_bytes_per_thread: CRC16_PARALLEL_MIN_BYTES_PER_THREAD,
        max_threads: CRC16_PARALLEL_MAX_THREADS,
    },
    ParallelSingleAlgorithm {
        algorithm: Algorithm::Adler32,
        mode: ChecksumMode::ParallelAdler32,
        threshold: ADLER32_PARALLEL_THRESHOLD,
        min_bytes_per_thread: ADLER32_PARALLEL_MIN_BYTES_PER_THREAD,
        max_threads: ADLER32_PARALLEL_MAX_THREADS,
    },
    ParallelSingleAlgorithm {
        algorithm: Algorithm::Blake3,
        mode: ChecksumMode::ParallelBlake3,
        threshold: BLAKE3_PARALLEL_THRESHOLD,
        min_bytes_per_thread: BLAKE3_PARALLEL_MIN_BYTES_PER_THREAD,
        max_threads: BLAKE3_PARALLEL_MAX_THREADS,
    },
];

// A range at or above `threshold` always yields two or more worker threads, so the planner
// never selects a parallel mode for a single thread.
pub(super) const fn parallel_table_is_sound(table: &[ParallelSingleAlgorithm]) -> bool {
    let mut index = 0;
    while index < table.len() {
        let entry = &table[index];
        if entry.threshold < 2 * entry.min_bytes_per_thread || entry.max_threads < 2 {
            return false;
        }
        index += 1;
    }
    true
}
const _: () = assert!(parallel_table_is_sound(PARALLEL_SINGLE_ALGORITHM_TABLE));
pub(super) const ADLER32_MODULO: u64 = 65_521;
pub(super) const CRC16_GF2_DIM: usize = 16;
pub(super) const CRC16_ARC_REFLECTED_POLY: u16 = 0xA001;
pub(super) const CRC16_CCITT_POLYNOMIAL: u16 = 0x1021;
pub(super) const MD5_IO_BUFFER_SIZE: usize = 64 * 1024;

pub struct NativeChecksumEngine;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChecksumValues {
    pub execution: ThreadExecution,
    pub values: BTreeMap<String, String>,
}

/// How much wall time a [`StreamingChecksum`] spent hashing, and whether it ran on its own worker
/// threads. `hash_busy_ns` is the max across workers - their parallel hashing wall - so a caller can
/// report how much of the checksum cost overlapped a concurrent producer (extraction) versus ran on
/// its own. It is zero for the synchronous fan-out, where hashing happens inline on the caller's
/// thread and is captured by that caller's own feed timing instead.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct StreamingChecksumTiming {
    pub hash_busy_ns: u128,
    pub threaded: bool,
    pub workers: usize,
}

/// Chunks that each [`StreamingChecksum`] worker thread queues behind the one it is hashing.
pub const STREAMING_CHECKSUM_QUEUE_CHUNKS: usize = 2;

pub struct StreamingChecksum {
    inner: StreamingChecksumInner,
}

pub(super) enum StreamingChecksumInner {
    #[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
    Async(ChunkHashWorkers<HasherBatch, SharedChunk>),
    Sync {
        batch: HasherBatch,
        recycler: Option<ChunkRecycler>,
    },
}

/// Takes back a buffer passed to [`StreamingChecksum::update_owned`] once every hash has read it.
pub type ChunkRecycler = Arc<dyn Fn(Vec<u8>) + Send + Sync>;

/// One chunk shared by the hash workers without copying it.
#[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
#[derive(Clone)]
pub(super) struct SharedChunk(Arc<Vec<u8>>);

#[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
impl AsRef<[u8]> for SharedChunk {
    fn as_ref(&self) -> &[u8] {
        &self.0
    }
}

impl StreamingChecksum {
    pub fn requested_algorithm_count(algorithms: &[String]) -> Result<usize> {
        Ok(resolve_algorithms(algorithms)?.len())
    }

    pub fn new(algorithms: &[String]) -> Result<Option<Self>> {
        let algorithms = resolve_algorithms(algorithms)?;
        if algorithms.is_empty() {
            return Ok(None);
        }
        Ok(Some(Self::from_algorithms_sync(algorithms)))
    }

    pub fn new_with_context(
        algorithms: &[String],
        context: &OperationContext,
    ) -> Result<Option<Self>> {
        let algorithms = resolve_algorithms(algorithms)?;
        if algorithms.is_empty() {
            return Ok(None);
        }
        #[cfg(all(target_family = "wasm", not(rom_weaver_wasi_threads)))]
        {
            let _ = context;
            Ok(Some(Self::from_algorithms_sync(algorithms)))
        }

        #[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
        {
            let execution =
                context.plan_threads(ThreadCapability::parallel(Some(algorithms.len())));
            if execution.used_parallelism
                && let Some(checksum) =
                    Self::spawn_workers(algorithms.clone(), execution.effective_threads, None)
            {
                return Ok(Some(checksum));
            }
            Ok(Some(Self::from_algorithms_sync(algorithms)))
        }
    }

    /// Like [`new_with_context`](Self::new_with_context) but takes an explicit worker-thread budget
    /// instead of negotiating one from an [`OperationContext`], so an inline-extract caller can spend
    /// its already-negotiated budget on hashing even when the extract itself decodes single-threaded.
    /// Falls back to the synchronous fan-out when `max_threads <= 1` or on the non-threaded wasm build.
    pub fn new_parallel(algorithms: &[String], max_threads: usize) -> Result<Option<Self>> {
        Self::with_thread_budget(algorithms, max_threads, None)
    }

    /// Like [`new_parallel`](Self::new_parallel) for a producer that hands over every chunk with
    /// [`update_owned`](Self::update_owned) and wants the buffers back through `recycler`.
    pub fn new_recycling(
        algorithms: &[String],
        max_threads: usize,
        recycler: ChunkRecycler,
    ) -> Result<Option<Self>> {
        Self::with_thread_budget(algorithms, max_threads, Some(recycler))
    }

    fn with_thread_budget(
        algorithms: &[String],
        max_threads: usize,
        recycler: Option<ChunkRecycler>,
    ) -> Result<Option<Self>> {
        let algorithms = resolve_algorithms(algorithms)?;
        if algorithms.is_empty() {
            return Ok(None);
        }
        #[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
        if max_threads > 1
            && let Some(checksum) =
                Self::spawn_workers(algorithms.clone(), max_threads, recycler.clone())
        {
            return Ok(Some(checksum));
        }
        #[cfg(all(target_family = "wasm", not(rom_weaver_wasi_threads)))]
        let _ = max_threads;
        Ok(Some(Self {
            inner: StreamingChecksumInner::Sync {
                batch: HasherBatch::new(algorithms),
                recycler,
            },
        }))
    }

    pub(super) fn from_algorithms_sync(algorithms: Vec<Algorithm>) -> Self {
        Self {
            inner: StreamingChecksumInner::Sync {
                batch: HasherBatch::new(algorithms),
                recycler: None,
            },
        }
    }

    #[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
    fn spawn_workers(
        algorithms: Vec<Algorithm>,
        worker_count: usize,
        recycler: Option<ChunkRecycler>,
    ) -> Option<Self> {
        let batches = round_robin_groups(algorithms, worker_count)
            .into_iter()
            .map(HasherBatch::new)
            .collect();
        let workers = ChunkHashWorkers::spawn(
            "rom-weaver-streaming-checksum",
            "streaming checksum",
            batches,
            STREAMING_CHECKSUM_QUEUE_CHUNKS,
            move |chunk: SharedChunk| {
                if let Some(recycler) = &recycler
                    && let Some(buffer) = Arc::into_inner(chunk.0)
                {
                    recycler(buffer);
                }
            },
        )
        .ok()?;
        Some(Self {
            inner: StreamingChecksumInner::Async(workers),
        })
    }

    pub fn update(&mut self, bytes: &[u8]) -> Result<()> {
        match &mut self.inner {
            #[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
            StreamingChecksumInner::Async(workers) => {
                workers.send(SharedChunk(Arc::new(bytes.to_vec())))
            }
            StreamingChecksumInner::Sync { batch, .. } => {
                batch.update(bytes);
                Ok(())
            }
        }
    }

    /// Like [`update`](Self::update) without a copy: hash workers share `bytes` itself.
    pub fn update_owned(&mut self, bytes: Vec<u8>) -> Result<()> {
        match &mut self.inner {
            #[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
            StreamingChecksumInner::Async(workers) => workers.send(SharedChunk(Arc::new(bytes))),
            StreamingChecksumInner::Sync { batch, recycler } => {
                batch.update(&bytes);
                if let Some(recycler) = recycler {
                    recycler(bytes);
                }
                Ok(())
            }
        }
    }

    pub fn finalize(self) -> Result<BTreeMap<String, String>> {
        Ok(self.finalize_timed()?.0)
    }

    /// Like [`finalize`](Self::finalize) but also returns how much wall time the hashing took and
    /// whether it ran on worker threads, so an inline-extract caller can log the checksum/extract
    /// overlap.
    pub fn finalize_timed(self) -> Result<(BTreeMap<String, String>, StreamingChecksumTiming)> {
        match self.inner {
            #[cfg(any(not(target_family = "wasm"), rom_weaver_wasi_threads))]
            StreamingChecksumInner::Async(workers) => {
                let finished = workers.finish()?;
                let workers_count = finished.len();
                let mut results = BTreeMap::new();
                let mut hash_busy_ns = 0u128;
                for (batch, busy_ns) in finished {
                    results.extend(batch.into_results());
                    hash_busy_ns = hash_busy_ns.max(busy_ns);
                }
                Ok((
                    results,
                    StreamingChecksumTiming {
                        hash_busy_ns,
                        threaded: true,
                        workers: workers_count,
                    },
                ))
            }
            StreamingChecksumInner::Sync { batch, .. } => {
                Ok((batch.into_results(), StreamingChecksumTiming::default()))
            }
        }
    }
}

/// A hash state that a [`ChunkHashWorkers`] thread folds every chunk into.
pub trait ChunkHasher: Send + 'static {
    fn update(&mut self, bytes: &[u8]);
}

impl ChunkHasher for HasherBatch {
    fn update(&mut self, bytes: &[u8]) {
        HasherBatch::update(self, bytes);
    }
}

/// Worker threads that each fold every chunk into their own hasher, so serial hashes run beside
/// the thread that produces the chunks instead of on it. Every worker gets a clone of each chunk,
/// so `C` should be a cheap shared handle such as an `Arc`.
pub struct ChunkHashWorkers<H, C> {
    workers: Vec<ChunkHashWorker<H, C>>,
    label: &'static str,
}

/// One worker's chunk queue, and its thread, which returns the hasher and its busy nanoseconds.
type ChunkHashWorker<H, C> = (mpsc::SyncSender<C>, thread::JoinHandle<(H, u128)>);

impl<H: ChunkHasher, C: AsRef<[u8]> + Clone + Send + 'static> ChunkHashWorkers<H, C> {
    /// Starts one thread named `name` per hasher, each queueing up to `queue` chunks. Each worker
    /// passes every chunk it has hashed to `done`; for an `Arc` chunk, `Arc::into_inner` there
    /// returns the buffer to whichever worker finishes with it last. When a thread cannot start,
    /// the ones already started are stopped and the error is returned.
    pub fn spawn(
        name: &str,
        label: &'static str,
        hashers: Vec<H>,
        queue: usize,
        done: impl Fn(C) + Clone + Send + 'static,
    ) -> std::io::Result<Self> {
        let mut workers = Vec::with_capacity(hashers.len());
        for mut hasher in hashers {
            let (sender, chunks) = mpsc::sync_channel::<C>(queue);
            let done = done.clone();
            let spawned = thread::Builder::new()
                .name(name.to_string())
                .spawn(move || {
                    // Only the wall time spent hashing counts, not the wait for the next chunk, so the
                    // caller can tell how much of it overlapped the producer. `SystemTime` is the
                    // wasm-supported clock here.
                    let mut busy = Duration::ZERO;
                    while let Ok(chunk) = chunks.recv() {
                        let started = SystemTime::now();
                        hasher.update(chunk.as_ref());
                        busy += started.elapsed().unwrap_or_default();
                        done(chunk);
                    }
                    (hasher, busy.as_nanos())
                });
            match spawned {
                Ok(handle) => workers.push((sender, handle)),
                Err(error) => {
                    let _ = Self { workers, label }.finish();
                    return Err(error);
                }
            }
        }
        Ok(Self { workers, label })
    }

    /// Hands `chunk` to every worker, waiting while a worker's queue is full.
    pub fn send(&self, chunk: C) -> Result<()> {
        let stopped = || {
            RomWeaverError::Validation(format!(
                "{} worker stopped before extraction finished",
                self.label
            ))
        };
        let Some(((last, _), rest)) = self.workers.split_last() else {
            return Ok(());
        };
        for (sender, _) in rest {
            sender.send(chunk.clone()).map_err(|_| stopped())?;
        }
        // The last worker takes the caller's handle, so only workers hold the chunk.
        last.send(chunk).map_err(|_| stopped())
    }

    /// Closes every queue, waits for the workers, and returns each hasher with the nanoseconds it
    /// spent hashing, in spawn order.
    pub fn finish(self) -> Result<Vec<(H, u128)>> {
        let label = self.label;
        let (senders, handles): (Vec<_>, Vec<_>) = self.workers.into_iter().unzip();
        drop(senders);
        handles
            .into_iter()
            .map(|handle| {
                handle
                    .join()
                    .map_err(|_| RomWeaverError::Validation(format!("{label} worker panicked")))
            })
            .collect()
    }
}

/// Splits `items` round-robin into at most `groups` groups, none of them empty.
pub fn round_robin_groups<T>(items: Vec<T>, groups: usize) -> Vec<Vec<T>> {
    let groups = groups.min(items.len()).max(1);
    let mut grouped = (0..groups).map(|_| Vec::new()).collect::<Vec<_>>();
    for (index, item) in items.into_iter().enumerate() {
        grouped[index % groups].push(item);
    }
    grouped.retain(|group| !group.is_empty());
    grouped
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChecksumProgress {
    pub processed_bytes: u64,
    pub total_bytes: u64,
}

impl ChecksumProgress {
    pub fn percent(self) -> f32 {
        if self.total_bytes == 0 {
            return 100.0;
        }
        ((self.processed_bytes.min(self.total_bytes) as f64 / self.total_bytes as f64) * 100.0)
            as f32
    }
}

pub(super) struct ChecksumProgressTracker<'a> {
    total_bytes: u64,
    processed_bytes: u64,
    next_percent: u64,
    callback: &'a mut dyn FnMut(ChecksumProgress),
}

impl<'a> ChecksumProgressTracker<'a> {
    pub(super) fn new(total_bytes: u64, callback: &'a mut dyn FnMut(ChecksumProgress)) -> Self {
        Self {
            total_bytes,
            processed_bytes: 0,
            next_percent: 1,
            callback,
        }
    }

    pub(super) fn advance(&mut self, delta_bytes: u64) {
        if self.total_bytes == 0 {
            return;
        }
        self.processed_bytes = self
            .processed_bytes
            .saturating_add(delta_bytes)
            .min(self.total_bytes);
        self.maybe_emit();
    }

    pub(super) fn finish(&mut self) {
        if self.total_bytes == 0 {
            return;
        }
        self.processed_bytes = self.total_bytes;
        self.maybe_emit();
    }

    pub(super) fn maybe_emit(&mut self) {
        if self.total_bytes == 0 {
            return;
        }
        let percent = if self.processed_bytes >= self.total_bytes {
            100
        } else {
            self.processed_bytes.saturating_mul(100) / self.total_bytes
        };
        if percent < self.next_percent {
            return;
        }
        (self.callback)(ChecksumProgress {
            processed_bytes: self.processed_bytes,
            total_bytes: self.total_bytes,
        });
        self.next_percent = percent.saturating_add(1).min(101);
    }
}

impl Default for NativeChecksumEngine {
    fn default() -> Self {
        Self
    }
}

impl NativeChecksumEngine {
    pub fn name(&self) -> &'static str {
        "native"
    }

    pub fn checksum_file(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.run_checksum(request, context, "checksum")
    }

    pub fn checksum_range(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.run_checksum(request, context, "checksum-range")
    }

    pub fn checksum_values(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
    ) -> Result<ChecksumValues> {
        compute_checksum_values(request, context)
    }

    pub fn checksum_report_with_progress<F>(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
        stage: &'static str,
        on_progress: &mut F,
    ) -> Result<OperationReport>
    where
        F: FnMut(ChecksumProgress),
    {
        self.run_checksum_with_progress(request, context, stage, on_progress)
    }

    /// Thread plan `checksum_report_with_progress` runs `request` with, so progress events can
    /// report it before hashing starts.
    pub fn planned_execution(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
    ) -> Result<ThreadExecution> {
        planned_checksum_execution(request, context)
    }

    pub(super) fn run_checksum(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
        stage: &'static str,
    ) -> Result<OperationReport> {
        let mut noop_progress = |_progress: ChecksumProgress| {};
        self.run_checksum_with_progress(request, context, stage, &mut noop_progress)
    }

    pub(super) fn run_checksum_with_progress<F>(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
        stage: &'static str,
        on_progress: &mut F,
    ) -> Result<OperationReport>
    where
        F: FnMut(ChecksumProgress),
    {
        trace!(
            stage,
            source = %request.source.display(),
            algorithms = ?request.algorithms,
            start = ?request.start,
            length = ?request.length,
            "running checksum operation"
        );
        let algorithms = resolve_algorithms(&request.algorithms)?;
        let range = ResolvedRange::from_request(&request.source, request.start, request.length)?;
        let computed = compute_checksum_values_with_progress(request, context, on_progress)?;

        let mut report = OperationReport::succeeded(
            OperationFamily::Checksum,
            Some(self.name().to_string()),
            stage,
            render_label(&algorithms, &computed.values, &range),
            Some(100.0),
            Some(computed.execution),
        );
        report.details = Some(json!({
            "checksums": computed.values,
        }));
        Ok(report)
    }
}

pub fn checksum_file_values(
    source: &Path,
    algorithms: &[&str],
    context: &OperationContext,
) -> Result<BTreeMap<String, String>> {
    let request = ChecksumRequest {
        source: source.to_path_buf(),
        algorithms: algorithms
            .iter()
            .map(|value| (*value).to_string())
            .collect(),
        start: None,
        length: None,
    };
    Ok(compute_checksum_values(&request, context)?.values)
}

/// Thread plan `checksum_reader_values_with_progress` hashes with: a reader is consumed in order,
/// so it always hashes inline.
pub fn checksum_reader_execution(context: &OperationContext) -> ThreadExecution {
    context.plan_threads(ThreadCapability::single_threaded())
}

pub fn checksum_reader_values_with_progress<R, F>(
    reader: &mut R,
    algorithms: &[String],
    context: &OperationContext,
    on_progress: &mut F,
) -> Result<ChecksumValues>
where
    R: Read + ?Sized,
    F: FnMut(ChecksumProgress),
{
    let algorithms = resolve_algorithms(algorithms)?;
    let execution = checksum_reader_execution(context);
    let chunk_size =
        tuned_chunk_size(MAX_EAGER_MAP_RANGE_BYTES, execution.effective_threads).max(1);
    let mut buffer = vec![0u8; chunk_size];
    let mut batch = HasherBatch::new(algorithms);
    let mut processed_bytes = 0u64;

    loop {
        context.cancel().check()?;
        let bytes_read = reader.read(&mut buffer)?;
        if bytes_read == 0 {
            break;
        }
        let chunk = &buffer[..bytes_read];
        batch.update(chunk);
        processed_bytes = processed_bytes.saturating_add(bytes_read as u64);
    }

    (on_progress)(ChecksumProgress {
        processed_bytes,
        total_bytes: processed_bytes,
    });

    Ok(ChecksumValues {
        execution,
        values: batch.into_results(),
    })
}

pub fn crc32_bytes(bytes: &[u8]) -> u32 {
    crc32fast::hash(bytes)
}

pub fn crc16_ccitt_bytes(bytes: &[u8]) -> u16 {
    let mut crc = 0xffffu16;
    for &value in bytes {
        crc ^= u16::from(value) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 {
                (crc << 1) ^ CRC16_CCITT_POLYNOMIAL
            } else {
                crc << 1
            };
        }
    }
    crc
}

pub fn md5_bytes(bytes: &[u8]) -> [u8; 16] {
    Md5::digest(bytes).into()
}

pub fn md5_file(path: &Path) -> Result<[u8; 16]> {
    md5_file_cancelable(path, &CancellationToken::new())
}

/// Like [`md5_file`], but checks `cancel` before each read.
pub fn md5_file_cancelable(path: &Path, cancel: &CancellationToken) -> Result<[u8; 16]> {
    let mut file = File::open(path)?;
    let mut hasher = Md5::new();
    let mut buffer = vec![0u8; MD5_IO_BUFFER_SIZE];
    loop {
        cancel.check()?;
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher.finalize().into())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Algorithm {
    Crc32,
    Md5,
    Sha1,
    Sha256,
    Blake3,
    Crc32c,
    Crc16,
    Adler32,
    DiscId,
}

impl Algorithm {
    pub(super) fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "crc32" => Some(Self::Crc32),
            "md5" => Some(Self::Md5),
            "sha1" => Some(Self::Sha1),
            "sha256" => Some(Self::Sha256),
            "blake3" => Some(Self::Blake3),
            "crc32c" => Some(Self::Crc32c),
            "crc16" => Some(Self::Crc16),
            "adler32" => Some(Self::Adler32),
            DISC_ID_ALGORITHM => Some(Self::DiscId),
            _ => None,
        }
    }

    pub(super) fn name(self) -> &'static str {
        match self {
            Self::Crc32 => "crc32",
            Self::Md5 => "md5",
            Self::Sha1 => "sha1",
            Self::Sha256 => "sha256",
            Self::Blake3 => "blake3",
            Self::Crc32c => "crc32c",
            Self::Crc16 => "crc16",
            Self::Adler32 => "adler32",
            Self::DiscId => DISC_ID_ALGORITHM,
        }
    }
}

pub(super) enum HasherState {
    Crc32(Crc32Hasher),
    Md5(Md5),
    Sha1(Sha1),
    Sha256(Sha256),
    Blake3(Box<Blake3Hasher>),
    Crc32c(u32),
    Crc16(Crc16State<ARC>),
    Adler32(Adler32),
    DiscId(Box<DiscIdHasher>),
}

impl HasherState {
    pub(super) fn new(algorithm: Algorithm) -> Self {
        match algorithm {
            Algorithm::Crc32 => Self::Crc32(Crc32Hasher::new()),
            Algorithm::Md5 => Self::Md5(Md5::new()),
            Algorithm::Sha1 => Self::Sha1(Sha1::new()),
            Algorithm::Sha256 => Self::Sha256(Sha256::new()),
            Algorithm::Blake3 => Self::Blake3(Box::new(Blake3Hasher::new())),
            Algorithm::Crc32c => Self::Crc32c(0),
            Algorithm::Crc16 => Self::Crc16(Crc16State::<ARC>::new()),
            Algorithm::Adler32 => Self::Adler32(Adler32::new()),
            Algorithm::DiscId => Self::DiscId(Box::default()),
        }
    }

    pub(super) fn update(&mut self, bytes: &[u8]) {
        match self {
            Self::Crc32(state) => state.update(bytes),
            Self::Md5(state) => state.update(bytes),
            Self::Sha1(state) => state.update(bytes),
            Self::Sha256(state) => state.update(bytes),
            Self::Blake3(state) => {
                state.update(bytes);
            }
            Self::Crc32c(state) => *state = crc32c_append(*state, bytes),
            Self::Crc16(state) => state.update(bytes),
            Self::Adler32(state) => state.write_slice(bytes),
            Self::DiscId(state) => state.update(bytes),
        }
    }

    /// The digest, or `None` when the bytes have none. For example, a cartridge ROM's disc ID.
    pub(super) fn finalize(self) -> Option<String> {
        Some(match self {
            Self::Crc32(state) => format!("{:08x}", state.finalize()),
            Self::Md5(state) => hex_encode(&state.finalize()),
            Self::Sha1(state) => hex_encode(&state.finalize()),
            Self::Sha256(state) => hex_encode(&state.finalize()),
            Self::Blake3(state) => state.finalize().to_hex().to_string(),
            Self::Crc32c(state) => format!("{state:08x}"),
            Self::Crc16(state) => format!("{:04x}", state.get()),
            Self::Adler32(state) => format!("{:08x}", state.checksum()),
            Self::DiscId(state) => return state.finalize(),
        })
    }
}

pub(super) struct HasherBatch {
    states: Vec<(Algorithm, HasherState)>,
}

impl HasherBatch {
    pub(super) fn new(algorithms: impl IntoIterator<Item = Algorithm>) -> Self {
        Self {
            states: algorithms
                .into_iter()
                .map(|algorithm| (algorithm, HasherState::new(algorithm)))
                .collect(),
        }
    }

    pub(super) fn update(&mut self, bytes: &[u8]) {
        for (_, state) in &mut self.states {
            state.update(bytes);
        }
    }

    pub(super) fn into_results(self) -> BTreeMap<String, String> {
        self.states
            .into_iter()
            .filter_map(|(algorithm, state)| {
                Some((algorithm.name().to_string(), state.finalize()?))
            })
            .collect()
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct ResolvedRange {
    pub(super) start: u64,
    pub(super) len: u64,
    pub(super) file_len: u64,
    pub(super) explicit: bool,
}

impl ResolvedRange {
    pub(super) fn from_request(
        source: &Path,
        start: Option<u64>,
        length: Option<u64>,
    ) -> Result<Self> {
        let metadata = fs::metadata(source)?;
        let file_len = metadata.len();
        let start = start.unwrap_or(0);
        if start > file_len {
            return Err(RomWeaverError::Validation(format!(
                "checksum range start {start} is past the end of `{}` ({file_len} bytes)",
                source.display()
            )));
        }

        let remaining = file_len.saturating_sub(start);
        let len = length.unwrap_or(remaining);
        if len > remaining {
            return Err(RomWeaverError::Validation(format!(
                "checksum range length {len} exceeds the remaining bytes in `{}`",
                source.display()
            )));
        }

        Ok(Self {
            start,
            len,
            file_len,
            explicit: start != 0 || length.is_some(),
        })
    }

    pub(super) fn end(&self) -> u64 {
        self.start + self.len
    }
}

pub(super) struct MappedRange {
    pub(super) bytes: Vec<u8>,
}

impl MappedRange {
    pub(super) fn bytes(&self) -> &[u8] {
        self.bytes.as_slice()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum ChecksumMode {
    Sequential,
    ParallelFanout,
    ParallelCrc32,
    ParallelCrc32c,
    ParallelCrc16,
    ParallelAdler32,
    ParallelBlake3,
}

#[derive(Clone, Debug)]
pub(super) struct ChecksumPlan {
    pub(super) mode: ChecksumMode,
    pub(super) capability: ThreadCapability,
}

impl ChecksumPlan {
    pub(super) fn sequential() -> Self {
        Self {
            mode: ChecksumMode::Sequential,
            capability: ThreadCapability::single_threaded(),
        }
    }

    pub(super) fn parallel(mode: ChecksumMode, max_threads: usize) -> Self {
        Self {
            mode,
            capability: ThreadCapability::parallel(Some(max_threads.max(1))),
        }
    }
}
