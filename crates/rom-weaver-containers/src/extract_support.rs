use std::{
    collections::BTreeMap,
    fs::File,
    io::{BufWriter, Read, Write},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU8, AtomicU64, Ordering},
    },
};

use rom_weaver_checksum::{
    IdentityPrefix, RomIdentity, StreamingChecksum, StreamingVariantChecksums, VariantOutput,
    VariantRow, finish_deferred_fix_header, parallel_hashing_pays_off,
};
use rom_weaver_core::{
    ContainerByteProgress, OperationContext, OperationFamily, OperationReport, OperationStatus,
    OrderedStreamingMessages, ProgressEvent, Result, RomWeaverError, ThreadExecution,
    bounded_items_for_threads, build_known_emitted_file_detail, create_extract_output_file,
    detect_disc_sheet, emit_container_running_progress, ensure_output_available,
    is_rom_filter_candidate_name, maybe_emit_container_byte_progress, operation_report_details,
    ordered_streaming_compress, parallel_heap_reserve, reserve_parallel_heap,
};
use serde_json::{Map, Value, json};
use tracing::{debug, trace};

use crate::constants::copy_progress_buffer_size;

pub(crate) fn ensure_extract_output_available(output_path: &Path, overwrite: bool) -> Result<()> {
    ensure_output_available(output_path, overwrite)
}

pub(crate) fn emit_container_indeterminate_progress(
    context: &OperationContext,
    command: &str,
    format: &str,
    stage: &str,
    label: impl Into<String>,
    thread_execution: Option<&ThreadExecution>,
) {
    context.emit(ProgressEvent {
        command: command.to_string(),
        family: OperationFamily::Container,
        format: Some(format.to_string()),
        stage: stage.to_string(),
        label: label.into(),
        details: None,
        percent: None,
        elapsed_ms: None,
        status: OperationStatus::Running,
        ..ProgressEvent::from_thread_execution(thread_execution)
    });
}

/// Emit a decoded output's detected platform identity mid-extraction as a `probe-identity`
/// progress event so the host can light the ROM-type tag before the file completes. The payload
/// mirrors the early `probe-manifest` shape
/// (`details.probe_manifest.{platform,disc_format,recommended_format}`) so the host consumes both
/// through one path.
///
/// This is the only early identity signal an *archived* ROM gets: the container's own
/// `probe-manifest` resolves identity from the archive file, which tells it nothing about the ROM
/// inside, and decoding a prefix of the payload up front measurably slowed every extract. Carrying
/// the recommended container here lets the host settle its automatic output format as soon as the
/// payload is recognized rather than at completion.
pub(crate) fn emit_extract_identity(
    context: &OperationContext,
    format: &str,
    identity: &RomIdentity,
) {
    let mut manifest = Map::new();
    identity.write_into(&mut manifest);
    if manifest.is_empty() {
        return;
    }
    let recommendation = crate::recommend_container_for_identity(
        identity.platform,
        identity.disc_format.map(|medium| medium.label()),
    );
    // Only the rom-specific containers are surfaced; the generic 7z fallback stays absent so the
    // host keeps applying its own extension heuristics. Mirrors the ingest per-asset stamp.
    if matches!(recommendation.format_name, "chd" | "rvz" | "z3ds") {
        manifest.insert(
            "recommended_format".to_string(),
            Value::String(recommendation.format_name.to_string()),
        );
    }
    let mut details = Map::new();
    details.insert("probe_manifest".to_string(), Value::Object(manifest));
    context.emit(ProgressEvent {
        command: "extract".to_string(),
        family: OperationFamily::Container,
        format: Some(format.to_string()),
        stage: "probe-identity".to_string(),
        label: "identified payload".to_string(),
        details: Some(Value::Object(details)),
        percent: None,
        elapsed_ms: None,
        status: OperationStatus::Running,
        ..ProgressEvent::from_thread_execution(None)
    });
}

/// Emit the container extract's planned checksum variants (`probe-variant-plan`) via the shared
/// core helper, so archive extracts reserve their checks rows the same way the bare-ROM `checksum`
/// path does. See [`rom_weaver_core::emit_variant_plan`].
///
/// The event names no entry, so the host attributes it to the staged source as a whole - sound only
/// because a ROM ingest extracts ONE selected payload (an ambiguous archive errors with
/// `AMBIGUOUS_SELECTION` and re-runs against a pick). A multi-payload extract would emit one plan
/// per hashed output and the host would keep whichever landed last; `output_path` is traced so that
/// shows up here rather than as an unexplained skeleton. Applies equally to `emit_extract_identity`.
pub(crate) fn emit_variant_plan(
    context: &OperationContext,
    format: &str,
    output_path: &Path,
    plan: &[(String, String)],
) {
    trace!(
        format,
        output = %output_path.display(),
        variants = ?plan.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(),
        "emitting extract checksum variant plan"
    );
    rom_weaver_core::emit_variant_plan(
        context,
        "extract",
        OperationFamily::Container,
        Some(format),
        plan,
    );
}

/// Fold the next ordered slice into `identity` and emit the `probe-identity` event exactly once
/// (tracked by `emitted`) when the prefix fills. Used by handlers that decode their own stream
/// (rvz, cso, z3ds). Detection uses the KNOWN final output length so size-dependent media
/// (e.g. PS2 CD vs DVD) resolves correctly.
pub(crate) fn stream_extract_identity(
    context: &OperationContext,
    format: &str,
    identity: &mut IdentityPrefix,
    emitted: &mut bool,
    total_len: u64,
    extension: Option<&str>,
    bytes: &[u8],
) {
    identity.push(bytes);
    if *emitted || !identity.is_full() {
        return;
    }
    *emitted = true;
    let detected = identity.detect_with_total_len(total_len, extension);
    if !detected.is_empty() {
        emit_extract_identity(context, format, &detected);
    }
}

/// Output extension (with leading dot) used to disambiguate cartridge identity.
fn output_extension(output_path: &Path) -> Option<String> {
    output_path
        .extension()
        .map(|ext| format!(".{}", ext.to_string_lossy()))
}

/// The stable descriptor of a container progress stream: everything that stays constant across
/// per-step or per-byte progress calls for one create/extract operation.
#[derive(Clone, Copy)]
pub(crate) struct ContainerProgressContext<'a> {
    pub(crate) context: &'a OperationContext,
    pub(crate) command: &'a str,
    pub(crate) format: &'a str,
    pub(crate) stage: &'a str,
    pub(crate) thread_execution: Option<&'a ThreadExecution>,
}

pub(crate) fn emit_container_step_progress(
    progress: &ContainerProgressContext<'_>,
    completed_steps: usize,
    total_steps: usize,
    label: impl Into<String>,
) {
    if total_steps == 0 {
        return;
    }
    let completed = completed_steps.min(total_steps);
    let percent = (completed as f32 / total_steps as f32) * 100.0;
    let ContainerProgressContext {
        context,
        command,
        format,
        stage,
        thread_execution,
    } = *progress;
    emit_container_running_progress(
        context,
        command,
        format,
        stage,
        label,
        percent,
        thread_execution,
    );
}

/// Copies `reader` to its end in chunks, reporting byte progress against `total_bytes`. `write`
/// takes each chunk by value with the byte count read into it, and returns a buffer of the same
/// length for the next read, so a writer that keeps the chunk (to hash it on another thread)
/// needs no copy.
pub(crate) fn copy_chunks_with_progress<R: Read>(
    reader: &mut R,
    total_bytes: u64,
    progress: &ContainerProgressContext<'_>,
    label: &str,
    mut write: impl FnMut(Vec<u8>, usize) -> std::io::Result<Vec<u8>>,
) -> Result<u64> {
    let ContainerProgressContext {
        context,
        command,
        format,
        stage,
        thread_execution,
    } = *progress;
    let buffer_size = copy_progress_buffer_size(total_bytes);
    let mut buffer = vec![0_u8; buffer_size];
    let mut bytes_written = 0_u64;
    let emitted_progress_bucket = AtomicU8::new(0);

    loop {
        context.cancel().check()?;
        let bytes_read = reader.read(&mut buffer)?;
        if bytes_read == 0 {
            break;
        }
        buffer = write(buffer, bytes_read)?;
        bytes_written = bytes_written.saturating_add(bytes_read as u64);
        if total_bytes > 0 {
            maybe_emit_container_byte_progress(
                context,
                bytes_written.min(total_bytes),
                total_bytes,
                ContainerByteProgress {
                    command,
                    format,
                    stage,
                    label,
                    thread_execution,
                    emitted_progress_bucket: &emitted_progress_bucket,
                },
            );
        }
    }

    Ok(bytes_written)
}

/// Recycles the buffers that carry bytes between threads. WASM linear memory only ever grows, so a
/// fresh buffer per chunk would fragment a heap that never hands pages back. Each consumer returns
/// a buffer once it is done with it, so steady state allocates nothing.
#[derive(Debug)]
pub(crate) struct IoBufferPool {
    buffers: Mutex<Vec<Vec<u8>>>,
    buffer_bytes: usize,
    max_buffers: usize,
}

impl IoBufferPool {
    pub(crate) fn new(buffer_bytes: usize, max_buffers: usize) -> Self {
        Self {
            buffers: Mutex::new(Vec::new()),
            buffer_bytes: buffer_bytes.max(1),
            max_buffers: max_buffers.max(1),
        }
    }

    /// A buffer of exactly `buffer_bytes`, recycled when one is idle. Ownership is what keeps a
    /// buffer from being handed out twice: `take` pops it off the free list and only `recycle`
    /// (which consumes the `Vec`) can put it back, so a buffer in flight is unreachable here.
    pub(crate) fn take(&self) -> Vec<u8> {
        let mut buffer = match self.buffers.lock() {
            Ok(mut buffers) => buffers.pop().unwrap_or_default(),
            Err(_) => Vec::new(),
        };
        // Recycled buffers come back truncated to whatever the previous read produced; resizing
        // restores the full read window and only zeroes the regrown tail.
        buffer.resize(self.buffer_bytes, 0);
        buffer
    }

    /// An empty buffer with room for `len` bytes, recycled when one is idle. For callers that
    /// append, so nothing is zeroed first. A `len` above `buffer_bytes` gets a one-off allocation,
    /// which `recycle` frees again.
    pub(crate) fn take_empty(&self, len: usize) -> Vec<u8> {
        if len > self.buffer_bytes {
            return Vec::with_capacity(len);
        }
        let recycled = self.buffers.lock().ok().and_then(|mut idle| idle.pop());
        match recycled {
            Some(mut buffer) => {
                buffer.clear();
                buffer
            }
            None => Vec::with_capacity(self.buffer_bytes),
        }
    }

    /// Buffers waiting to be reused.
    #[cfg(test)]
    pub(crate) fn idle_buffers(&self) -> usize {
        self.buffers.lock().map_or(0, |buffers| buffers.len())
    }

    /// Keeps `buffer` for the next `take`. One of another size is freed instead: a smaller one
    /// cannot be reused, and holding on to larger ones would raise peak memory.
    pub(crate) fn recycle(&self, buffer: Vec<u8>) {
        if buffer.capacity() != self.buffer_bytes {
            return;
        }
        if let Ok(mut buffers) = self.buffers.lock()
            && buffers.len() < self.max_buffers
        {
            buffers.push(buffer);
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct ExtractedFileChecksum {
    pub(crate) path: PathBuf,
    pub(crate) size_bytes: u64,
    pub(crate) values: BTreeMap<String, String>,
    /// Checksum variants (raw, remove-header, fix-header, n64 byte order) when
    /// computed inline during extract; empty for disc-image / unknown-size paths.
    pub(crate) variants: Vec<VariantRow>,
    /// Decode/checksum/overlap split for this entry, when measured (currently the
    /// single-file libarchive path). Surfaced in the report's `emitted_files` so the
    /// UI can show where the extract's time went. `None` on paths not yet instrumented.
    pub(crate) timing: Option<ExtractTiming>,
    /// Console + optical medium, detected from the streamed output (no extra read).
    /// Every producing path captures this via [`IdentityPrefix`] (or the variant
    /// engine), so it is always populated; empty when nothing matched.
    pub(crate) rom_identity: RomIdentity,
    /// Per-track checksums streamed during a merged single-bin CD extract, so a
    /// multi-track disc can still fingerprint against per-track database
    /// entries when no per-track files exist. Empty on every other path.
    pub(crate) track_values: Vec<ExtractedTrackChecksum>,
}

#[derive(Clone, Debug)]
pub(crate) struct ExtractedTrackChecksum {
    pub(crate) number: u32,
    pub(crate) size_bytes: u64,
    pub(crate) values: BTreeMap<String, String>,
}

/// The wall-time split for one extracted entry, in milliseconds, surfaced to the UI.
/// `checksum_ms` is the hashing cost (worker wall when threaded, else inline); `overlap_ms`
/// is how much of it ran concurrently with decode.
#[derive(Clone, Copy, Debug)]
pub(crate) struct ExtractTiming {
    pub(crate) total_ms: f64,
    pub(crate) decode_ms: f64,
    pub(crate) opfs_write_ms: f64,
    pub(crate) checksum_ms: f64,
    pub(crate) overlap_ms: f64,
    pub(crate) threaded: bool,
    pub(crate) workers: usize,
}

/// Build the extract checksum hasher; `allow_parallelism = false` hashes inline
/// instead of on the operation's worker pool.
pub(crate) fn create_extract_checksum(
    context: &OperationContext,
    allow_parallelism: bool,
) -> Result<Option<StreamingChecksum>> {
    if allow_parallelism {
        StreamingChecksum::new_with_context(context.extract_checksum_algorithms(), context)
    } else {
        StreamingChecksum::new(context.extract_checksum_algorithms())
    }
}

/// Timing from [`ExtractHasher::finish_timed`] for the plain checksum or the
/// raw variant; synchronous hashing reports zero worker busy time.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct ExtractChecksumTiming {
    pub(crate) threaded: bool,
    pub(crate) workers: usize,
    pub(crate) hash_busy_ns: u128,
}

/// Detect output identity once the stream is complete, seeking PBP headers beyond the prefix
/// when needed. `output_path` MUST be the file the bytes were written to, not its final name.
fn detect_emitted_identity(identity: &IdentityPrefix, output_path: &Path) -> RomIdentity {
    let detected = identity.detect(output_extension(output_path).as_deref());
    if identity.has_pbp_signature() {
        return rom_weaver_checksum::detect_rom_identity_for_path(output_path);
    }
    detected
}

/// Hash decoded bytes during extraction, with variants when the length is
/// known; deferred repair variants need one extra read after output is flushed.
pub(crate) enum ExtractHasher {
    None,
    Plain {
        checksum: StreamingChecksum,
        identity: IdentityPrefix,
        identity_emitted: bool,
        size_bytes: u64,
    },
    Variants {
        engine: StreamingVariantChecksums,
        algorithms: Vec<String>,
        identity: IdentityPrefix,
        identity_emitted: bool,
        size_bytes: u64,
    },
}

impl ExtractHasher {
    /// Build a hasher for one extracted file. With a known `total_len` and a
    /// requested checksum algorithm set, computes variants; otherwise falls back
    /// to a plain checksum (or nothing when no algorithms were requested).
    pub(crate) fn new(
        context: &OperationContext,
        total_len: Option<u64>,
        output_path: &Path,
        decode_concurrency: usize,
    ) -> Result<Self> {
        let algorithms = context.extract_checksum_algorithms();
        if algorithms.is_empty() {
            return Ok(Self::None);
        }
        // `--checksum-rom` hashes only ROM-like outputs; sidecar/non-ROM entries get no checksum
        // and no identity. Single-payload codec handlers use a different writer, so this gate
        // only affects multi-entry archives. A `.cue`/`.gdi` disc sheet stays a ROM-filter
        // candidate but is a text index, not data, so only its referenced data tracks are hashed.
        if context.extract_checksum_rom_only() {
            let is_rom = output_path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(is_rom_filter_candidate_name);
            let is_disc_sheet = detect_disc_sheet(output_path).is_some();
            if !is_rom || is_disc_sheet {
                return Ok(Self::None);
            }
        }
        let Some(total_len) = total_len else {
            return Ok(match create_extract_checksum(context, true)? {
                Some(checksum) => Self::Plain {
                    checksum,
                    identity: IdentityPrefix::new(),
                    identity_emitted: false,
                    size_bytes: 0,
                },
                None => Self::None,
            });
        };
        let name_hint = output_path.file_name().and_then(|name| name.to_str());
        // Concurrent leaves MUST share the hash budget so their separate
        // hashers cannot exhaust the browser's fixed WASI worker pool.
        let hash_thread_budget = context
            .variant_hash_execution()
            .effective_threads
            .div_ceil(decode_concurrency.max(1))
            .max(1);
        let engine =
            StreamingVariantChecksums::new(algorithms, total_len, name_hint, hash_thread_budget)?;
        Ok(Self::Variants {
            engine,
            algorithms: algorithms.to_vec(),
            identity: IdentityPrefix::new(),
            identity_emitted: false,
            size_bytes: 0,
        })
    }

    /// Return the detected identity exactly once, as soon as the identity prefix fills, so the
    /// caller can surface it mid-extraction. `None` until ready, after taken, or nothing matched.
    pub(crate) fn take_ready_identity(&mut self, output_path: &Path) -> Option<RomIdentity> {
        match self {
            Self::None => None,
            Self::Plain {
                identity,
                identity_emitted,
                ..
            }
            | Self::Variants {
                identity,
                identity_emitted,
                ..
            } => {
                if *identity_emitted || !identity.is_full() {
                    return None;
                }
                *identity_emitted = true;
                // The output is still being staged under another name, so only the streamed
                // prefix can be trusted here.
                let detected = identity.detect(output_extension(output_path).as_deref());
                (!detected.is_empty()).then_some(detected)
            }
        }
    }

    /// Return the planned checksum variants `(id, label)` exactly once, as soon as the variant
    /// engine has scanned the header and settled its plan, so the caller can reserve the UI rows
    /// before the checksums finish. `None` until planned, after taken, or when not hashing variants.
    pub(crate) fn take_ready_variant_plan(&mut self) -> Option<Vec<(String, String)>> {
        match self {
            Self::Variants { engine, .. } => engine.take_planned_variants(),
            _ => None,
        }
    }

    pub(crate) fn update(&mut self, bytes: &[u8]) -> Result<()> {
        match self {
            Self::None => Ok(()),
            Self::Plain {
                checksum,
                identity,
                size_bytes,
                ..
            } => {
                identity.push(bytes);
                checksum.update(bytes)?;
                *size_bytes = size_bytes.saturating_add(bytes.len() as u64);
                Ok(())
            }
            Self::Variants {
                engine,
                identity,
                size_bytes,
                ..
            } => {
                identity.push(bytes);
                engine.update(bytes)?;
                *size_bytes = size_bytes.saturating_add(bytes.len() as u64);
                Ok(())
            }
        }
    }

    /// Return per-file checksums and variants, completing deferred repairs with
    /// one extra read; callers MUST flush `output_path` before finalizing.
    pub(crate) fn finish(self, output_path: &Path) -> Result<Option<ExtractedFileChecksum>> {
        Ok(self.finish_timed(output_path)?.0)
    }

    /// Like [`finish`](Self::finish), with worker timing for the plain checksum
    /// or raw variant; synchronous hashing is measured by the caller's feed time.
    pub(crate) fn finish_timed(
        self,
        output_path: &Path,
    ) -> Result<(Option<ExtractedFileChecksum>, ExtractChecksumTiming)> {
        match self {
            Self::None => Ok((None, ExtractChecksumTiming::default())),
            Self::Plain {
                checksum,
                identity,
                size_bytes,
                ..
            } => {
                let rom_identity = detect_emitted_identity(&identity, output_path);
                let (values, timing) = checksum.finalize_timed()?;
                Ok((
                    Some(ExtractedFileChecksum {
                        path: output_path.to_path_buf(),
                        size_bytes,
                        values,
                        variants: Vec::new(),
                        timing: None,
                        rom_identity,
                        track_values: Vec::new(),
                    }),
                    ExtractChecksumTiming {
                        threaded: timing.threaded,
                        workers: timing.workers,
                        hash_busy_ns: timing.hash_busy_ns,
                    },
                ))
            }
            Self::Variants {
                engine,
                algorithms,
                identity,
                size_bytes,
                ..
            } => {
                let rom_identity = detect_emitted_identity(&identity, output_path);
                let VariantOutput {
                    mut rows,
                    deferred_fix_header,
                    raw_timing,
                } = engine.finalize()?;
                finish_deferred_fix_header(
                    &mut rows,
                    deferred_fix_header,
                    &algorithms,
                    output_path,
                )?;
                let values = rows
                    .iter()
                    .find(|row| row.id == "raw")
                    .map(|row| row.checksums.clone())
                    .unwrap_or_default();
                Ok((
                    Some(ExtractedFileChecksum {
                        path: output_path.to_path_buf(),
                        size_bytes,
                        values,
                        variants: rows,
                        timing: None,
                        rom_identity,
                        track_values: Vec::new(),
                    }),
                    ExtractChecksumTiming {
                        threaded: raw_timing.threaded,
                        workers: raw_timing.workers,
                        hash_busy_ns: raw_timing.hash_busy_ns,
                    },
                ))
            }
        }
    }
}

/// Hash an already-written extract output with a second read. For handlers whose writer is not
/// sequential (the XDVDFS rebuild seeks), so bytes cannot be hashed as they are written. Returns
/// `None` when no `--checksum` was requested or the output is filtered out by `--checksum-rom`.
pub(crate) fn hash_extracted_file(
    context: &OperationContext,
    output_path: &Path,
) -> Result<Option<ExtractedFileChecksum>> {
    let mut hasher = ExtractHasher::new(context, None, output_path, 1)?;
    if matches!(hasher, ExtractHasher::None) {
        return Ok(None);
    }
    trace!(path = %output_path.display(), "hashing extracted output with a second read");
    let mut file = File::open(output_path)?;
    let mut buffer = vec![0_u8; copy_progress_buffer_size(0)];
    loop {
        context.cancel().check()?;
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read])?;
    }
    hasher.finish(output_path)
}

/// Add `warnings` to the report's text and details.
pub(crate) fn attach_report_warnings(report: &mut OperationReport, warnings: Vec<String>) {
    if warnings.is_empty() {
        return;
    }
    for warning in &warnings {
        report.label.push_str("; warning=");
        report.label.push_str(warning);
    }
    let details = report.details.get_or_insert_with(|| json!({}));
    if let Some(details) = details.as_object_mut() {
        details.insert("warnings".to_string(), json!(warnings));
    }
}

pub(crate) fn attach_extract_checksum_details(
    mut report: OperationReport,
    checksums: Vec<ExtractedFileChecksum>,
) -> OperationReport {
    if checksums.is_empty() || report.status != OperationStatus::Succeeded {
        return report;
    }

    let mut details = operation_report_details(&mut report);
    let emitted = checksums
        .into_iter()
        .filter_map(|entry| {
            build_extract_checksum_emitted_file_detail(
                &entry.path,
                entry.size_bytes,
                entry.values,
                entry.variants,
                entry.timing,
                entry.rom_identity,
                entry.track_values,
            )
        })
        .collect::<Vec<_>>();
    if !emitted.is_empty() {
        details.insert("emitted_files".to_string(), Value::Array(emitted));
    }
    report.details = Some(Value::Object(details));
    report
}

fn build_extract_checksum_emitted_file_detail(
    path: &Path,
    size_bytes: u64,
    checksums: BTreeMap<String, String>,
    variants: Vec<VariantRow>,
    timing: Option<ExtractTiming>,
    rom_identity: RomIdentity,
    track_values: Vec<ExtractedTrackChecksum>,
) -> Option<Value> {
    if checksums.is_empty() {
        return None;
    }
    let mut entry = build_known_emitted_file_detail(path, size_bytes)?;
    entry.insert("checksums".to_string(), json!(checksums));
    if !track_values.is_empty() {
        let tracks = track_values
            .into_iter()
            .map(|track| {
                json!({
                    "track_number": track.number,
                    "size_bytes": track.size_bytes,
                    "checksums": track.values,
                })
            })
            .collect::<Vec<_>>();
        entry.insert("track_checksums".to_string(), Value::Array(tracks));
    }
    // Identity detected from the streamed output by the producing path - no extra read here.
    rom_identity.write_into(&mut entry);
    if let Some(timing) = timing {
        entry.insert(
            "timing".to_string(),
            json!({
                "total_ms": timing.total_ms,
                "decode_ms": timing.decode_ms,
                "opfs_write_ms": timing.opfs_write_ms,
                "checksum_ms": timing.checksum_ms,
                "overlap_ms": timing.overlap_ms,
                "threaded": timing.threaded,
                "workers": timing.workers,
            }),
        );
    }
    if !variants.is_empty() {
        let variant_rows = variants.iter().map(VariantRow::to_json).collect::<Vec<_>>();
        entry.insert("checksum_variants".to_string(), Value::Array(variant_rows));
    }
    Some(Value::Object(entry))
}

/// Most threads a shared-pool extract uses for decode plus checksum workers. The browser
/// WASI pool is capped at 20 workers (`MAX_BROWSER_THREAD_POOL_SIZE`); 16 leaves slots for the
/// coordinating thread and parked workers.
pub(crate) const SHARED_POOL_EXTRACT_THREAD_LIMIT: usize = 16;

/// Decode threads that fit in the shared browser pool beside `checksum_workers`.
pub(crate) fn shared_pool_decode_threads(decode_threads: usize, checksum_workers: usize) -> usize {
    decode_threads
        .min(SHARED_POOL_EXTRACT_THREAD_LIMIT.saturating_sub(checksum_workers))
        .max(1)
}

/// How a disc extract spends its thread budget on the decode wave and the per-output checksum
/// workers that run beside it.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct DiscThreadSplit {
    /// Threads for the decode wave.
    pub(crate) decode_threads: usize,
    /// Worker threads for each output's checksum; `None` keeps the caller's own per-output
    /// default (an unbounded host has no pool to overflow).
    pub(crate) checksum_threads: Option<usize>,
}

/// Fit the decode wave and the per-output checksum workers into the shared pool.
///
/// A `shared_worker_pool` host (browser WASI threads) serves every spawn from one bounded
/// pool that cannot grow, and the checksum workers stay alive for the whole extract while the
/// decode wave runs, so together they MUST NOT exceed [`SHARED_POOL_EXTRACT_THREAD_LIMIT`]: the
/// pool holds at most 20 workers however many threads are requested (an "auto" budget follows
/// the reported core count). A one-thread checksum share hashes inline and takes no pool slot.
///
/// A single output keeps its default checksum workers (one per algorithm, at most the
/// budget) and the full decode budget, and gives up decode threads only past the limit:
/// shrinking the wave below the requested count costs more than the few checksum workers
/// save (a 128 MiB CD extract ran about 50% slower at 4 threads on a 2 + 2 split).
///
/// Multiple outputs multiply the checksum workers, so they fit inside `operation_threads`
/// as well: checksum workers get at most half the budget, divided across outputs, and the
/// decode wave gets what they leave.
pub(crate) fn split_disc_threads(
    operation_threads: usize,
    output_count: usize,
    algorithm_count: usize,
    shared_worker_pool: bool,
) -> DiscThreadSplit {
    let operation_threads = operation_threads.max(1);
    if !shared_worker_pool {
        return DiscThreadSplit {
            decode_threads: operation_threads,
            checksum_threads: None,
        };
    }
    let output_count = output_count.max(1);
    if output_count == 1 {
        let per_output = algorithm_count.min(operation_threads).max(1);
        let checksum_workers = if per_output > 1 { per_output } else { 0 };
        return DiscThreadSplit {
            decode_threads: shared_pool_decode_threads(operation_threads, checksum_workers),
            checksum_threads: Some(per_output),
        };
    }
    let operation_threads = operation_threads.min(SHARED_POOL_EXTRACT_THREAD_LIMIT);
    let per_output = (operation_threads / 2 / output_count)
        .min(algorithm_count)
        .max(1);
    let checksum_workers = if per_output > 1 {
        per_output * output_count
    } else {
        0
    };
    DiscThreadSplit {
        decode_threads: operation_threads.saturating_sub(checksum_workers).max(1),
        checksum_threads: Some(per_output),
    }
}

/// [`split_disc_threads`] for a disc extract with `output_count` checksummed outputs. Every wasm
/// extract shares the bounded browser pool, so single-output extracts fit their decode wave too.
pub(crate) fn extract_thread_split(
    context: &OperationContext,
    operation_threads: usize,
    output_count: usize,
    allow_parallel_checksums: bool,
) -> Result<DiscThreadSplit> {
    let algorithm_count = if allow_parallel_checksums {
        StreamingChecksum::requested_algorithm_count(context.extract_checksum_algorithms())?
    } else {
        1
    };
    let split = split_disc_threads(
        operation_threads,
        output_count,
        algorithm_count,
        cfg!(target_family = "wasm"),
    );
    debug!(
        operation_threads,
        output_count,
        algorithm_count,
        decode_threads = split.decode_threads,
        checksum_threads = ?split.checksum_threads,
        "disc extract thread split"
    );
    Ok(split)
}

/// What an ordered extract decodes and hashes, which sizes its threads and heap.
pub(crate) struct OrderedExtract {
    /// Whether the output may hash on worker threads through [`create_extract_checksum`].
    pub(crate) parallel_hashing: bool,
    pub(crate) task_count: usize,
    pub(crate) largest_task_bytes: u64,
}

/// Reserve the heap a threaded extract's workers share and return the decode threads to use.
/// Callers MUST call this before they create the checksum or spawn a decoder.
pub(crate) fn reserve_ordered_extract(
    context: &OperationContext,
    execution: &ThreadExecution,
    extract: OrderedExtract,
) -> Result<usize> {
    let threads = extract_thread_split(
        context,
        execution.effective_threads,
        1,
        extract.parallel_hashing,
    )?
    .decode_threads;
    if execution.used_parallelism {
        reserve_parallel_heap(ordered_extract_heap_reserve(
            threads,
            extract.task_count,
            extract.largest_task_bytes,
        ));
    }
    debug!(
        threads,
        task_count = extract.task_count,
        largest_task_bytes = extract.largest_task_bytes,
        "ordered extract reserved"
    );
    Ok(threads)
}

/// Heap for `threads` decoders and the decoded tasks in flight. Decoders allocate a whole task at a
/// time. Without this reservation, they grow the WASM heap while siblings run.
fn ordered_extract_heap_reserve(
    threads: usize,
    task_count: usize,
    largest_task_bytes: u64,
) -> usize {
    bounded_items_for_threads(threads)
        .min(task_count)
        .saturating_mul(usize::try_from(largest_task_bytes).unwrap_or(usize::MAX))
        .saturating_add(parallel_heap_reserve(threads))
}

/// Buffers an extract's decoders and writer share, and the threads that may hash beside them. One
/// hash thread hashes on the writer's own thread.
pub(crate) struct SharedExtractBuffers {
    pub(crate) pool: Arc<IoBufferPool>,
    pub(crate) hash_threads: usize,
}

/// Run an ordered, threaded extract over `tasks`: decode each on a worker and hand finished chunks
/// to `write_chunk` in strict ascending task order. Pairing each chunk with `task_len` lets
/// `write_chunk` validate the decoded size without re-deriving it. Each worker keeps one
/// `TWorkerState`, which starts at its default, so handles and decode buffers can be reused instead
/// of rebuilt per task.
pub(crate) fn decode_tasks_ordered<TTask, TChunk, TWorkerState, TaskLen, Decode, WriteChunk>(
    tasks: &[TTask],
    effective_threads: usize,
    messages: OrderedStreamingMessages,
    task_len: TaskLen,
    decode: Decode,
    mut write_chunk: WriteChunk,
) -> Result<()>
where
    TTask: Clone + Send,
    TChunk: Send,
    TaskLen: Fn(&TTask) -> u64 + Sync,
    TWorkerState: Default,
    Decode: Fn(&mut TWorkerState, TTask) -> Result<TChunk> + Sync,
    WriteChunk: FnMut(TChunk, u64) -> Result<()>,
{
    ordered_streaming_compress(
        tasks,
        effective_threads,
        messages,
        |_, task: &TTask| Ok(task.clone()),
        TWorkerState::default,
        |state, _, task: TTask| {
            let len = task_len(&task);
            decode(state, task).map(|chunk| (len, chunk))
        },
        |_, (len, chunk)| write_chunk(chunk, len),
    )
}

/// Ordered, checksum-and-progress aware sink for decoded extract chunks, shared by the seekable
/// single-file extract handlers (cso, z3ds). Each chunk is length-validated, folded into the
/// optional extract checksum, written in ascending index order, and counted toward byte progress.
/// Hashing here - in final on-disk order - computes a requested `--checksum` during extract
/// instead of forcing a second full read of the output.
pub(crate) struct ExtractChunkWriter<'a> {
    context: &'a OperationContext,
    execution: &'a ThreadExecution,
    format: &'static str,
    label: String,
    total_bytes: u64,
    writer: BufWriter<File>,
    next_chunk_index: usize,
    checksum: Option<StreamingChecksum>,
    /// Written chunks go back here for the decoders to fill again.
    buffers: Option<Arc<IoBufferPool>>,
    /// Identity prefix captured from the decoded output for detection at finish (the
    /// plain checksum here doesn't retain bytes). No extra read.
    identity: IdentityPrefix,
    /// Output extension (with leading dot) for identity detection; cached so each chunk write
    /// doesn't re-derive it.
    identity_extension: Option<String>,
    /// Whether the mid-extract `probe-identity` event has already fired for this output.
    identity_emitted: bool,
    progress_bytes: AtomicU64,
    progress_bucket: AtomicU8,
}

impl<'a> ExtractChunkWriter<'a> {
    pub(crate) fn new(
        context: &'a OperationContext,
        execution: &'a ThreadExecution,
        format: &'static str,
        total_bytes: u64,
        output_path: &Path,
        overwrite: bool,
        shared: Option<SharedExtractBuffers>,
    ) -> Result<Self> {
        let writer = BufWriter::new(create_extract_output_file(output_path, overwrite)?);
        let checksum = match &shared {
            Some(shared) => {
                let pool = shared.pool.clone();
                StreamingChecksum::new_recycling(
                    context.extract_checksum_algorithms(),
                    shared.hash_threads,
                    Arc::new(move |buffer| pool.recycle(buffer)),
                )?
            }
            None => create_extract_checksum(context, parallel_hashing_pays_off(total_bytes))?,
        };
        Ok(Self {
            context,
            execution,
            format,
            label: format!("extracting `{format}`"),
            total_bytes,
            writer,
            next_chunk_index: 0,
            checksum,
            buffers: shared.map(|shared| shared.pool),
            identity: IdentityPrefix::new(),
            identity_extension: output_extension(output_path),
            identity_emitted: false,
            progress_bytes: AtomicU64::new(0),
            progress_bucket: AtomicU8::new(0),
        })
    }

    /// Write one decoded chunk. `chunk_index` is the task index (used for ordered writes) and
    /// `expected_len` is the task's expected decoded length; a mismatch is a hard error.
    pub(crate) fn write(
        &mut self,
        chunk_index: usize,
        data: Vec<u8>,
        expected_len: u64,
    ) -> Result<()> {
        self.context.cancel().check()?;
        let chunk_len = u64::try_from(data.len()).map_err(|_| {
            RomWeaverError::Validation(format!("{} extract chunk length overflowed", self.format))
        })?;
        if chunk_len != expected_len {
            return Err(RomWeaverError::Validation(format!(
                "{} extract chunk {} wrote {} bytes but expected {}",
                self.format, chunk_index, chunk_len, expected_len
            )));
        }
        // The decode pipeline delivers chunks in task order, so writing and hashing here both see
        // the bytes in their final on-disk order.
        if chunk_index != self.next_chunk_index {
            return Err(RomWeaverError::Validation(format!(
                "{} extract chunk {chunk_index} arrived out of order (expected {})",
                self.format, self.next_chunk_index
            )));
        }
        self.next_chunk_index += 1;
        self.writer.write_all(&data)?;
        if let Some(checksum) = self.checksum.as_mut() {
            // Surface the platform/medium tag the instant enough bytes have decoded, using the
            // known final output length so size-dependent media resolves correctly.
            stream_extract_identity(
                self.context,
                self.format,
                &mut self.identity,
                &mut self.identity_emitted,
                self.total_bytes,
                self.identity_extension.as_deref(),
                &data,
            );
            checksum.update_owned(data)?;
        } else if let Some(buffers) = &self.buffers {
            buffers.recycle(data);
        }
        if self.total_bytes > 0 {
            let completed = self
                .progress_bytes
                .fetch_add(chunk_len, Ordering::Relaxed)
                .saturating_add(chunk_len)
                .min(self.total_bytes);
            maybe_emit_container_byte_progress(
                self.context,
                completed,
                self.total_bytes,
                ContainerByteProgress {
                    command: "extract",
                    format: self.format,
                    stage: "extract",
                    label: &self.label,
                    thread_execution: Some(self.execution),
                    emitted_progress_bucket: &self.progress_bucket,
                },
            );
        }
        Ok(())
    }

    /// Flush the ordered writer and finalize the extract checksum, returning the per-file checksum
    /// entry (empty when no `--checksum` was requested) for `output_path`.
    pub(crate) fn finish(mut self, output_path: &Path) -> Result<Vec<ExtractedFileChecksum>> {
        self.writer.flush()?;
        let mut checksums = Vec::new();
        if let Some(checksum) = self.checksum {
            let rom_identity = detect_emitted_identity(&self.identity, output_path);
            checksums.push(ExtractedFileChecksum {
                path: output_path.to_path_buf(),
                size_bytes: self.total_bytes,
                values: checksum.finalize()?,
                variants: Vec::new(),
                timing: None,
                rom_identity,
                track_values: Vec::new(),
            });
        }
        Ok(checksums)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::sync::Arc;

    use rom_weaver_core::{
        CancellationToken, OperationFamily, OrderedChunkWriter, RecordingProgressSink, ThreadBudget,
    };

    struct TestDir {
        path: PathBuf,
    }

    impl TestDir {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "rom-weaver-containers-extract-support-{}-{name}-{:?}",
                std::process::id(),
                std::thread::current().id()
            ));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).expect("temp dir");
            Self { path }
        }

        fn child(&self, name: &str) -> PathBuf {
            self.path.join(name)
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }

    fn recording_context(temp: &TestDir) -> (OperationContext, Arc<RecordingProgressSink>) {
        let sink = Arc::new(RecordingProgressSink::default());
        let context = OperationContext::new(
            ThreadBudget::Fixed(1),
            temp.path.clone(),
            sink.clone(),
            CancellationToken::new(),
        );
        (context, sink)
    }

    fn progress_context<'a>(
        context: &'a OperationContext,
        stage: &'a str,
    ) -> ContainerProgressContext<'a> {
        ContainerProgressContext {
            context,
            command: "extract",
            format: "test",
            stage,
            thread_execution: None,
        }
    }

    #[test]
    fn output_extension_reads_the_trailing_component() {
        assert_eq!(
            output_extension(Path::new("/tmp/rom.nes")),
            Some(".nes".to_string())
        );
        assert_eq!(output_extension(Path::new("/tmp/rom")), None);
    }

    #[test]
    fn emit_container_indeterminate_progress_reports_a_running_event() {
        let temp = TestDir::new("indeterminate");
        let (context, sink) = recording_context(&temp);

        emit_container_indeterminate_progress(
            &context, "extract", "test", "decode", "working", None,
        );

        let events = sink.snapshot();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].stage, "decode");
        assert_eq!(events[0].format.as_deref(), Some("test"));
        assert_eq!(events[0].family, OperationFamily::Container);
        assert_eq!(events[0].status, OperationStatus::Running);
        assert!(events[0].percent.is_none());
    }

    #[test]
    fn emit_container_step_progress_skips_a_zero_step_total() {
        let temp = TestDir::new("steps");
        let (context, sink) = recording_context(&temp);
        let progress = progress_context(&context, "extract");

        emit_container_step_progress(&progress, 0, 0, "nothing to do");
        assert!(sink.snapshot().is_empty());

        emit_container_step_progress(&progress, 1, 4, "quarter");
        // A completed count past the total is clamped rather than reported over 100%.
        emit_container_step_progress(&progress, 9, 4, "clamped");

        let percents = sink
            .snapshot()
            .into_iter()
            .filter_map(|event| event.percent)
            .collect::<Vec<_>>();
        assert_eq!(percents, vec![25.0, 100.0]);
    }

    #[test]
    fn emit_variant_plan_forwards_the_planned_rows() {
        let temp = TestDir::new("variant-plan");
        let (context, sink) = recording_context(&temp);

        emit_variant_plan(
            &context,
            "test",
            &temp.child("out.nes"),
            &[("raw".to_string(), "Raw".to_string())],
        );

        let events = sink.snapshot();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].status, OperationStatus::Running);
    }

    #[test]
    fn buffer_pool_hands_out_distinct_buffers_until_they_are_returned() {
        let pool = IoBufferPool::new(64, 4);
        let first = pool.take();
        let second = pool.take();
        assert_eq!(first.len(), 64);
        assert_eq!(second.len(), 64);
        assert_ne!(
            first.as_ptr(),
            second.as_ptr(),
            "an outstanding buffer must never be handed out a second time"
        );

        let recycled = first.as_ptr();
        pool.recycle(first);
        let third = pool.take();
        assert_eq!(
            third.as_ptr(),
            recycled,
            "a returned buffer should be reused"
        );
        assert_ne!(third.as_ptr(), second.as_ptr());
    }

    #[test]
    fn buffer_pool_stops_retaining_past_its_ceiling() {
        let pool = IoBufferPool::new(32, 2);
        for _ in 0..5 {
            pool.recycle(vec![0u8; 32]);
        }
        assert_eq!(pool.buffers.lock().expect("pool lock").len(), 2);
    }

    #[test]
    fn buffer_pool_rejects_undersized_buffers() {
        let pool = IoBufferPool::new(32, 4);
        pool.recycle(vec![0u8; 8]);
        assert!(pool.buffers.lock().expect("pool lock").is_empty());
        pool.recycle(pool.take_empty(33));
        assert_eq!(pool.idle_buffers(), 0);
        // A short buffer that was never sized for this pool must not become a read window that
        // silently truncates a chunk.
        assert_eq!(pool.take().len(), 32);
    }

    #[test]
    fn copy_chunks_with_progress_copies_every_byte_and_reports_progress() {
        let temp = TestDir::new("copy");
        let (context, sink) = recording_context(&temp);
        let progress = progress_context(&context, "extract");

        let payload = (0..200_000u32)
            .map(|index| (index % 251) as u8)
            .collect::<Vec<_>>();
        let mut reader = payload.as_slice();
        let mut written = Vec::new();
        let copied = copy_chunks_with_progress(
            &mut reader,
            payload.len() as u64,
            &progress,
            "copying",
            |chunk, len| {
                written.extend_from_slice(&chunk[..len]);
                Ok(chunk)
            },
        )
        .expect("copy");

        assert_eq!(copied, payload.len() as u64);
        assert_eq!(written, payload);
        assert!(
            sink.snapshot().iter().any(|event| event.percent.is_some()),
            "a known total length must produce byte progress"
        );
    }

    #[test]
    fn copy_chunks_with_progress_stays_silent_without_a_known_total() {
        let temp = TestDir::new("copy-unknown");
        let (context, sink) = recording_context(&temp);
        let progress = progress_context(&context, "extract");

        let mut reader = b"payload".as_slice();
        let mut written = Vec::new();
        let copied =
            copy_chunks_with_progress(&mut reader, 0, &progress, "copying", |chunk, len| {
                written.extend_from_slice(&chunk[..len]);
                Ok(chunk)
            })
            .expect("copy");

        assert_eq!(copied, 7);
        assert_eq!(written, b"payload");
        assert!(sink.snapshot().is_empty());
    }

    #[test]
    fn extract_hasher_is_absent_without_requested_algorithms() {
        let temp = TestDir::new("hasher-none");
        let (context, _sink) = recording_context(&temp);
        let mut hasher =
            ExtractHasher::new(&context, Some(4), &temp.child("rom.nes"), 1).expect("hasher");

        assert!(matches!(hasher, ExtractHasher::None));
        hasher.update(b"data").expect("update");
        assert!(hasher.take_ready_variant_plan().is_none());
        assert!(
            hasher
                .finish(&temp.child("rom.nes"))
                .expect("finish")
                .is_none()
        );
    }

    #[test]
    fn extract_hasher_rom_only_skips_sidecars_and_disc_sheets() {
        let temp = TestDir::new("hasher-rom-only");
        let (context, _sink) = recording_context(&temp);
        let context = context
            .with_extract_checksum_algorithms(vec!["crc32".to_string()])
            .with_extract_checksum_rom_only(true);

        let sidecar = ExtractHasher::new(&context, Some(4), &temp.child("readme.txt"), 1)
            .expect("sidecar hasher");
        assert!(matches!(sidecar, ExtractHasher::None));

        let sheet =
            ExtractHasher::new(&context, Some(4), &temp.child("disc.cue"), 1).expect("cue hasher");
        assert!(matches!(sheet, ExtractHasher::None));

        let rom =
            ExtractHasher::new(&context, Some(4), &temp.child("game.nes"), 1).expect("rom hasher");
        assert!(!matches!(rom, ExtractHasher::None));
    }

    #[test]
    fn extract_hasher_without_a_known_length_produces_a_plain_checksum() {
        let temp = TestDir::new("hasher-plain");
        let (context, _sink) = recording_context(&temp);
        let context = context.with_extract_checksum_algorithms(vec!["crc32".to_string()]);
        let output_path = temp.child("game.nes");

        let mut hasher = ExtractHasher::new(&context, None, &output_path, 1).expect("hasher");
        assert!(matches!(hasher, ExtractHasher::Plain { .. }));
        // A plain hasher never plans variants.
        assert!(hasher.take_ready_variant_plan().is_none());

        hasher.update(b"abcd").expect("update");
        hasher.update(b"efgh").expect("update");
        let entry = hasher
            .finish(&output_path)
            .expect("finish")
            .expect("checksum entry");

        assert_eq!(entry.size_bytes, 8);
        assert_eq!(entry.path, output_path);
        assert!(entry.variants.is_empty());
        assert!(entry.values.contains_key("crc32"));
    }

    #[test]
    fn extract_hasher_with_a_known_length_produces_variant_rows() {
        let temp = TestDir::new("hasher-variants");
        let (context, _sink) = recording_context(&temp);
        let context = context.with_extract_checksum_algorithms(vec!["crc32".to_string()]);
        let output_path = temp.child("game.nes");

        let payload = vec![0x5A_u8; 4096];
        let mut hasher = ExtractHasher::new(&context, Some(payload.len() as u64), &output_path, 2)
            .expect("hasher");
        assert!(matches!(hasher, ExtractHasher::Variants { .. }));

        hasher.update(&payload).expect("update");
        // The output file must exist: a deferred fix-header variant re-reads it.
        std::fs::write(&output_path, &payload).expect("write output");
        let (entry, timing) = hasher.finish_timed(&output_path).expect("finish");
        let entry = entry.expect("checksum entry");

        assert_eq!(entry.size_bytes, payload.len() as u64);
        assert!(
            entry.variants.iter().any(|row| row.id == "raw"),
            "the variant engine must always emit a raw row"
        );
        assert!(entry.values.contains_key("crc32"));
        assert!(timing.workers <= 64);
    }

    #[test]
    fn attach_extract_checksum_details_only_decorates_successful_reports() {
        let temp = TestDir::new("attach");
        let output_path = temp.child("game.nes");
        std::fs::write(&output_path, b"payload").expect("write output");

        let entry = ExtractedFileChecksum {
            path: output_path.clone(),
            size_bytes: 7,
            values: BTreeMap::from([("crc32".to_string(), "deadbeef".to_string())]),
            variants: Vec::new(),
            timing: Some(ExtractTiming {
                total_ms: 4.0,
                decode_ms: 3.0,
                opfs_write_ms: 0.5,
                checksum_ms: 1.0,
                overlap_ms: 0.25,
                threaded: true,
                workers: 2,
            }),
            rom_identity: RomIdentity::default(),
            track_values: Vec::new(),
        };

        let succeeded = OperationReport::succeeded(
            OperationFamily::Container,
            Some("test".to_string()),
            "extract",
            "extracted",
            Some(100.0),
            None,
        );
        let decorated = attach_extract_checksum_details(succeeded, vec![entry.clone()]);
        let emitted = decorated
            .details
            .as_ref()
            .and_then(|details| details.get("emitted_files"))
            .and_then(|files| files.as_array())
            .expect("emitted_files");
        assert_eq!(emitted.len(), 1);
        assert!(emitted[0].get("checksums").is_some());
        assert!(emitted[0].get("timing").is_some());

        // An empty checksum list leaves the report untouched.
        let untouched = OperationReport::succeeded(
            OperationFamily::Container,
            Some("test".to_string()),
            "extract",
            "extracted",
            Some(100.0),
            None,
        );
        assert!(
            attach_extract_checksum_details(untouched, Vec::new())
                .details
                .is_none()
        );
    }

    #[test]
    fn build_extract_checksum_emitted_file_detail_needs_checksum_values() {
        let temp = TestDir::new("detail");
        let output_path = temp.child("game.nes");
        std::fs::write(&output_path, b"payload").expect("write output");

        assert!(
            build_extract_checksum_emitted_file_detail(
                &output_path,
                7,
                BTreeMap::new(),
                Vec::new(),
                None,
                RomIdentity::default(),
                Vec::new(),
            )
            .is_none()
        );

        let detail = build_extract_checksum_emitted_file_detail(
            &output_path,
            7,
            BTreeMap::from([("crc32".to_string(), "deadbeef".to_string())]),
            Vec::new(),
            None,
            RomIdentity::default(),
            Vec::new(),
        )
        .expect("detail");
        assert!(detail.get("checksums").is_some());
        assert!(detail.get("timing").is_none());
    }

    #[test]
    fn extract_chunk_writer_writes_ordered_chunks_and_hashes_them() {
        let temp = TestDir::new("chunk-writer");
        let (context, _sink) = recording_context(&temp);
        let context = context.with_extract_checksum_algorithms(vec!["crc32".to_string()]);
        let execution = context
            .single_thread_execution()
            .expect("single-thread execution plan");
        let output_path = temp.child("game.nes");

        let chunks = [vec![1_u8; 16], vec![2_u8; 16], vec![3_u8; 16]];
        let total = chunks.iter().map(|chunk| chunk.len() as u64).sum::<u64>();

        let mut writer = ExtractChunkWriter::new(
            &context,
            &execution,
            "test",
            total,
            &output_path,
            true,
            None,
        )
        .expect("chunk writer");
        for (index, chunk) in chunks.iter().enumerate() {
            writer
                .write(index, chunk.clone(), chunk.len() as u64)
                .expect("write chunk");
        }
        let checksums = writer.finish(&output_path).expect("finish");

        assert_eq!(checksums.len(), 1);
        assert_eq!(checksums[0].size_bytes, total);
        assert!(checksums[0].values.contains_key("crc32"));

        let written = std::fs::read(&output_path).expect("output");
        assert_eq!(written, chunks.concat());
    }

    #[test]
    fn extract_chunk_writer_returns_buffers_and_rejects_chunks_out_of_order() {
        for algorithms in [Vec::new(), vec!["crc32".to_string()]] {
            let temp = TestDir::new(&format!("chunk-writer-pool-{}", algorithms.len()));
            let (context, _sink) = recording_context(&temp);
            let context = context.with_extract_checksum_algorithms(algorithms);
            let execution = context
                .single_thread_execution()
                .expect("single-thread execution plan");
            let buffers = Arc::new(IoBufferPool::new(16, 2));
            let mut writer = ExtractChunkWriter::new(
                &context,
                &execution,
                "test",
                32,
                &temp.child("game.nes"),
                true,
                Some(SharedExtractBuffers {
                    pool: buffers.clone(),
                    hash_threads: 1,
                }),
            )
            .expect("chunk writer");

            let mut chunk = buffers.take_empty(16);
            let allocation = chunk.as_ptr();
            chunk.extend_from_slice(&[7_u8; 16]);
            writer.write(0, chunk, 16).expect("write chunk");
            assert_eq!(buffers.idle_buffers(), 1);
            let reused = buffers.take_empty(16);
            assert_eq!(reused.as_ptr(), allocation);
            assert!(reused.is_empty());

            let error = writer
                .write(2, vec![0_u8; 16], 16)
                .expect_err("a skipped chunk must fail");
            assert!(
                error
                    .to_string()
                    .contains("chunk 2 arrived out of order (expected 1)"),
                "unexpected error: {error}"
            );
        }
    }

    #[test]
    fn ordered_extract_reserves_the_decoded_tasks_in_flight() {
        const MIB: usize = 1024 * 1024;
        // Eight tasks are in flight for four threads, or every task when there are fewer.
        for (task_count, tasks_in_flight) in [(100, 8), (3, 3)] {
            assert_eq!(
                ordered_extract_heap_reserve(4, task_count, 8 * MIB as u64),
                tasks_in_flight * 8 * MIB + parallel_heap_reserve(4)
            );
        }
    }

    #[test]
    fn extract_chunk_writer_rejects_a_chunk_of_the_wrong_length() {
        let temp = TestDir::new("chunk-writer-bad-len");
        let (context, _sink) = recording_context(&temp);
        let execution = context
            .single_thread_execution()
            .expect("single-thread execution plan");
        let output_path = temp.child("game.nes");

        let mut writer =
            ExtractChunkWriter::new(&context, &execution, "test", 16, &output_path, true, None)
                .expect("chunk writer");

        let error = writer
            .write(0, vec![0_u8; 8], 16)
            .expect_err("a short chunk must be rejected");
        assert!(
            error.to_string().contains("wrote 8 bytes but expected 16"),
            "unexpected error: {error}"
        );
    }

    /// Regression: a real disc fans out into far more decode tasks than the writer's reorder
    /// window (~2x thread count) holds. `decode_tasks_ordered` must deliver chunks in strict
    /// ascending order so a small-window [`OrderedChunkWriter`] never trips "exceeded max reorder
    /// window"; the old `par_iter` fan-out delivered out of order and overflowed it.
    #[test]
    fn decode_tasks_ordered_keeps_writer_window_bounded() {
        let task_count = 64usize;
        let effective_threads = 4usize;
        let window = bounded_items_for_threads(effective_threads);
        assert!(
            window < task_count,
            "test must fan out beyond the reorder window ({window} >= {task_count})"
        );
        const CHUNK_LEN: usize = 8;

        let tasks: Vec<usize> = (0..task_count).collect();
        let mut writer = OrderedChunkWriter::new(Vec::new(), window).expect("writer");
        let messages = OrderedStreamingMessages {
            worker_closed: "test decode workers closed early",
            result_closed: "test decode pipeline closed early",
        };

        decode_tasks_ordered(
            &tasks,
            effective_threads,
            messages,
            |_task: &usize| CHUNK_LEN as u64,
            |(), task| Ok::<(usize, Vec<u8>), RomWeaverError>((task, vec![task as u8; CHUNK_LEN])),
            |(index, data): (usize, Vec<u8>), _task_len| {
                let chunk_index = u64::try_from(index).expect("chunk index fits u64");
                writer.write_chunk(chunk_index, data)
            },
        )
        .expect("ordered decode must keep the writer window bounded");

        let output = writer.finish().expect("writer finishes without gaps");
        assert_eq!(output.len(), task_count * CHUNK_LEN);
        for (task, chunk) in output.chunks_exact(CHUNK_LEN).enumerate() {
            assert!(
                chunk.iter().all(|byte| *byte == task as u8),
                "chunk {task} written out of order"
            );
        }
    }
}
