use std::{
    collections::{BTreeMap, HashMap},
    fmt,
    path::Path,
    path::PathBuf,
    str::FromStr,
    sync::{Arc, Mutex},
};

use crate::{
    CancellationToken, FileNameRule, N64ByteOrder, ProgressEvent, ProgressSink, Result,
    RomWeaverError, SharedThreadPool, TempPathAllocator, ThreadBudget, ThreadCapability,
    ThreadExecution,
};
use serde::{Deserialize, Serialize};
use tracing::trace;
#[cfg(feature = "typescript-types")]
use ts_rs::TS;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PatchChecksumValidation {
    Strict,
    Ignore,
}

/// Exact embedded endpoint a reversible patch should use. Most handlers infer
/// this from the bytes they receive; a base-authored mid-chain step cannot do
/// that because it intentionally receives the running intermediate instead.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum PatchApplyDirection {
    Forward,
    Reverse,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PatchEndpointSelection {
    pub variant: u32,
    pub direction: PatchApplyDirection,
}

/// Which of a patch's own embedded checks one chain step enforces. Strict enables
/// everything and Ignore disables everything; a base-basis patch mid-chain keeps
/// patch-file integrity while skipping its base-relative source/target checks
/// (they describe the original ROM, not the running intermediate).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PatchCheckScopes {
    /// The patch file's own integrity checksum (for example the BPS patch CRC32).
    pub patch_integrity: bool,
    /// Checks the patch declares about its input/source bytes.
    pub source: bool,
    /// Checks the patch declares about its output/target bytes.
    pub target: bool,
}

impl PatchCheckScopes {
    pub const fn all(enabled: bool) -> Self {
        Self {
            patch_integrity: enabled,
            source: enabled,
            target: enabled,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum XdeltaSecondaryMode {
    Auto,
    Djw,
    Fgk,
    #[default]
    Lzma,
    None,
}

impl fmt::Display for XdeltaSecondaryMode {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Auto => formatter.write_str("auto"),
            Self::Djw => formatter.write_str("djw"),
            Self::Fgk => formatter.write_str("fgk"),
            Self::Lzma => formatter.write_str("lzma"),
            Self::None => formatter.write_str("none"),
        }
    }
}

impl FromStr for XdeltaSecondaryMode {
    type Err = RomWeaverError;

    fn from_str(value: &str) -> Result<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "auto" => Ok(Self::Auto),
            "djw" => Ok(Self::Djw),
            "fgk" => Ok(Self::Fgk),
            "lzma" => Ok(Self::Lzma),
            "none" => Ok(Self::None),
            _ => Err(RomWeaverError::Validation(format!(
                "invalid xdelta secondary mode `{value}`; expected one of: auto, lzma, djw, fgk, none"
            ))),
        }
    }
}

/// Patch validation, apply settings, and extraction checksum policy shared
/// through an [`OperationContext`].
#[derive(Clone)]
pub struct PatchPolicy {
    /// Checksum algorithms to compute when extracting (drives the extract
    /// checksum reuse path shared with patch apply/create).
    pub extract_checksum_algorithms: Vec<String>,
    /// When set, the extract checksum (and its inline identity) is computed only for
    /// ROM-like outputs; non-ROM entries in a multi-entry archive are skipped. Lets a
    /// caller always request extract checksums without paying for sidecar files.
    pub extract_checksum_rom_only: bool,
    /// Whether patch apply/validate enforces the patch's declared input/output
    /// checksums strictly or ignores mismatches.
    pub patch_checksum_validation: PatchChecksumValidation,
    /// Per-step override narrowing WHICH of the patch's own checks are
    /// enforced. `None` derives all three scopes from
    /// `patch_checksum_validation`; the apply chain sets it for base-basis
    /// mid-chain steps (integrity on, source/target off).
    pub patch_check_scopes: Option<PatchCheckScopes>,
    /// Planner-selected endpoint for a reversible patch. `None` preserves the
    /// handler's normal checksum-driven direction inference.
    pub patch_endpoint_selection: Option<PatchEndpointSelection>,
    /// Planner-proven physical N64 order for this step's input. Patch handlers
    /// that normalize typed N64 inputs may use it instead of mutable ROM magic.
    pub patch_input_n64_byte_order: Option<N64ByteOrder>,
    /// Secondary-compression mode for xdelta/vcdiff patch create.
    pub xdelta_secondary_mode: XdeltaSecondaryMode,
    /// Per-operation override for the patch-apply in-memory size cap (bytes). `None` uses the
    /// crate default / `ROM_WEAVER_PATCH_IN_MEMORY_LIMIT`. `Some(0)` forces the streaming fallback
    /// (used by tests that exercise the parallel streaming path).
    pub patch_apply_in_memory_limit: Option<u64>,
}

impl Default for PatchPolicy {
    fn default() -> Self {
        Self {
            extract_checksum_algorithms: Vec::new(),
            extract_checksum_rom_only: false,
            patch_checksum_validation: PatchChecksumValidation::Strict,
            patch_check_scopes: None,
            patch_endpoint_selection: None,
            patch_input_n64_byte_order: None,
            xdelta_secondary_mode: XdeltaSecondaryMode::default(),
            patch_apply_in_memory_limit: None,
        }
    }
}

#[derive(Clone)]
pub struct OperationContext {
    thread_budget: ThreadBudget,
    temp_paths: Arc<TempPathAllocator>,
    progress: Arc<dyn ProgressSink>,
    cancel: CancellationToken,
    patch_policy: PatchPolicy,
    file_name_rule: Option<FileNameRule>,
    /// Extractions share one pool so nested or sequential operations cannot
    /// exhaust the browser's fixed WASI worker pool with separate allocations.
    operation_pool: Arc<Mutex<Option<(SharedThreadPool, ThreadExecution)>>>,
    /// Already-known checksums for input paths, keyed `path -> { algorithm -> hex }`. Seeded by the
    /// patch apply/validate commands from the host's `--assume-in` (the input CRC32 the webapp
    /// already computed during staging) so the format handlers' source-checksum verification reuses it
    /// instead of re-reading the whole input. Shared across context clones via the `Arc`.
    seeded_checksums: Arc<Mutex<HashMap<PathBuf, BTreeMap<String, String>>>>,
}

impl OperationContext {
    pub fn new(
        thread_budget: ThreadBudget,
        temp_root: PathBuf,
        progress: Arc<dyn ProgressSink>,
        cancel: CancellationToken,
    ) -> Self {
        trace!(
            thread_budget = %thread_budget,
            temp_root = %temp_root.display(),
            "creating operation context"
        );
        Self::with_temp_paths(
            thread_budget,
            Arc::new(TempPathAllocator::new(temp_root)),
            progress,
            cancel,
        )
    }

    fn with_temp_paths(
        thread_budget: ThreadBudget,
        temp_paths: Arc<TempPathAllocator>,
        progress: Arc<dyn ProgressSink>,
        cancel: CancellationToken,
    ) -> Self {
        Self {
            thread_budget,
            temp_paths,
            progress,
            cancel,
            patch_policy: PatchPolicy::default(),
            file_name_rule: None,
            operation_pool: Arc::new(Mutex::new(None)),
            seeded_checksums: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Like [`Self::new`], but the temp root is a fresh directory under `temp_parent` that only
    /// this context uses and that is removed when the context drops.
    pub fn new_with_private_temp_root(
        thread_budget: ThreadBudget,
        temp_parent: &Path,
        prefix: &str,
        progress: Arc<dyn ProgressSink>,
        cancel: CancellationToken,
    ) -> Self {
        Self::with_temp_paths(
            thread_budget,
            Arc::new(TempPathAllocator::new_private(temp_parent, prefix)),
            progress,
            cancel,
        )
    }

    /// Record already-known checksums for `path` (merging into any existing entry) so later
    /// per-path checksum lookups (e.g. patch source-checksum verification) reuse them. A no-op when
    /// `checksums` is empty.
    pub fn seed_checksums(&self, path: &Path, checksums: &BTreeMap<String, String>) {
        if checksums.is_empty() {
            return;
        }
        let mut cache = self
            .seeded_checksums
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let entry = cache.entry(path.to_path_buf()).or_default();
        for (algorithm, value) in checksums {
            entry
                .entry(algorithm.to_ascii_lowercase())
                .or_insert_with(|| value.to_ascii_lowercase());
        }
    }

    /// The seeded checksum for `path`/`algorithm`, if one was recorded via [`Self::seed_checksums`].
    pub fn seeded_checksum(&self, path: &Path, algorithm: &str) -> Option<String> {
        let cache = self
            .seeded_checksums
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        cache
            .get(path)?
            .get(&algorithm.to_ascii_lowercase())
            .cloned()
    }

    /// The rule for the names of files the user gets. `None` keeps names as the source has them.
    /// Temporary files need that, because the browser and patch commands find them by name.
    pub fn file_name_rule(&self) -> Option<FileNameRule> {
        self.file_name_rule
    }

    pub fn with_file_name_rule(mut self, rule: FileNameRule) -> Self {
        self.file_name_rule = Some(rule);
        self
    }

    /// This context with every name as the archive or source spells it.
    pub fn without_file_name_rule(mut self) -> Self {
        self.file_name_rule = None;
        self
    }

    /// `name`, which a handler made for its output, cleaned by [`Self::file_name_rule`].
    pub fn output_file_name(&self, name: String) -> String {
        match self.file_name_rule {
            Some(rule) => rule.clean_or_placeholder(&name),
            None => name,
        }
    }

    /// The stem for outputs named after `source`, or `output` when it has none.
    pub fn output_stem(&self, source: &Path) -> String {
        let stem = source
            .file_stem()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or("output");
        self.output_file_name(stem.to_string())
    }

    /// The patch and extraction checksum policy, also exposed through the
    /// individual getters and builders.
    pub fn patch_policy(&self) -> &PatchPolicy {
        &self.patch_policy
    }

    /// Replace the patch and extraction checksum policy.
    pub fn with_patch_policy(self, patch_policy: PatchPolicy) -> Self {
        Self {
            patch_policy,
            ..self
        }
    }

    pub fn patch_apply_in_memory_limit(&self) -> Option<u64> {
        self.patch_policy.patch_apply_in_memory_limit
    }

    pub fn with_patch_apply_in_memory_limit(mut self, limit: u64) -> Self {
        self.patch_policy.patch_apply_in_memory_limit = Some(limit);
        self
    }

    pub fn thread_budget(&self) -> ThreadBudget {
        self.thread_budget
    }

    pub fn temp_root(&self) -> &Path {
        self.temp_paths.root()
    }

    pub fn temp_paths(&self) -> &TempPathAllocator {
        self.temp_paths.as_ref()
    }

    pub fn cancel(&self) -> &CancellationToken {
        &self.cancel
    }

    pub fn extract_checksum_algorithms(&self) -> &[String] {
        &self.patch_policy.extract_checksum_algorithms
    }

    pub fn with_extract_checksum_algorithms(mut self, algorithms: Vec<String>) -> Self {
        self.patch_policy.extract_checksum_algorithms = algorithms;
        self
    }

    /// Whether the extract checksum should be limited to ROM-like outputs.
    pub fn extract_checksum_rom_only(&self) -> bool {
        self.patch_policy.extract_checksum_rom_only
    }

    pub fn with_extract_checksum_rom_only(mut self, rom_only: bool) -> Self {
        self.patch_policy.extract_checksum_rom_only = rom_only;
        self
    }

    pub fn patch_checksum_validation(&self) -> PatchChecksumValidation {
        self.patch_policy.patch_checksum_validation
    }

    /// Whether the overall policy requires stored source and target checksums.
    /// Per-step exceptions are available through [`Self::patch_check_scopes`].
    pub fn strict_patch_checksums(&self) -> bool {
        self.patch_checksum_validation() == PatchChecksumValidation::Strict
    }

    pub fn with_patch_checksum_validation(mut self, validation: PatchChecksumValidation) -> Self {
        self.patch_policy.patch_checksum_validation = validation;
        self
    }

    /// The per-scope view of patch check enforcement (see [`PatchCheckScopes`]).
    pub fn patch_check_scopes(&self) -> PatchCheckScopes {
        self.patch_policy
            .patch_check_scopes
            .unwrap_or_else(|| PatchCheckScopes::all(self.strict_patch_checksums()))
    }

    /// Whether the patch file's own integrity checksum is enforced.
    pub fn validate_patch_integrity(&self) -> bool {
        self.patch_check_scopes().patch_integrity
    }

    /// Whether the patch's declared source/input checks are enforced.
    pub fn validate_source_checks(&self) -> bool {
        self.patch_check_scopes().source
    }

    /// Whether the patch's declared target/output checks are enforced.
    pub fn validate_target_checks(&self) -> bool {
        self.patch_check_scopes().target
    }

    pub fn with_patch_check_scopes(mut self, scopes: PatchCheckScopes) -> Self {
        self.patch_policy.patch_check_scopes = Some(scopes);
        self
    }

    pub fn patch_endpoint_selection(&self) -> Option<PatchEndpointSelection> {
        self.patch_policy.patch_endpoint_selection
    }

    pub fn with_patch_endpoint_selection(mut self, selection: PatchEndpointSelection) -> Self {
        self.patch_policy.patch_endpoint_selection = Some(selection);
        self
    }

    pub fn patch_input_n64_byte_order(&self) -> Option<N64ByteOrder> {
        self.patch_policy.patch_input_n64_byte_order
    }

    pub fn with_patch_input_n64_byte_order(mut self, order: N64ByteOrder) -> Self {
        self.patch_policy.patch_input_n64_byte_order = Some(order);
        self
    }

    pub fn xdelta_secondary_mode(&self) -> XdeltaSecondaryMode {
        self.patch_policy.xdelta_secondary_mode
    }

    pub fn with_xdelta_secondary_mode(mut self, mode: XdeltaSecondaryMode) -> Self {
        self.patch_policy.xdelta_secondary_mode = mode;
        self
    }

    pub fn emit(&self, event: ProgressEvent) {
        trace!(
            command = %event.command,
            family = ?event.family,
            format = ?event.format,
            stage = %event.stage,
            label = %event.label,
            percent = ?event.percent,
            elapsed_ms = ?event.elapsed_ms,
            status = ?event.status,
            details = ?event.details,
            "emitting progress event"
        );
        self.progress.emit(event);
    }

    pub fn progress_sink(&self) -> Arc<dyn ProgressSink> {
        self.progress.clone()
    }

    pub fn with_progress_sink(self, progress: Arc<dyn ProgressSink>) -> Self {
        Self { progress, ..self }
    }

    pub fn plan_threads(&self, capability: ThreadCapability) -> ThreadExecution {
        trace!(capability = ?capability, budget = %self.thread_budget, "planning thread usage");
        capability.negotiate(self.thread_budget)
    }

    /// A single-threaded execution for reports that performed no parallel work.
    pub fn single_thread_execution(&self) -> Option<ThreadExecution> {
        Some(self.plan_threads(ThreadCapability::single_threaded()))
    }

    /// Give checksum variants the full operation budget; they divide it across
    /// active variants and cap each at its algorithm count.
    ///
    /// Both checksum and extract use this path to stay aligned. Keep the cap
    /// `None`; an outer algorithm-count cap would collapse each variant to one
    /// thread. Non-threaded WASM still resolves to one.
    pub fn variant_hash_execution(&self) -> ThreadExecution {
        self.plan_threads(ThreadCapability::parallel(None))
    }

    pub fn build_pool(
        &self,
        capability: ThreadCapability,
    ) -> Result<(ThreadExecution, SharedThreadPool)> {
        let execution = self.plan_threads(capability);
        trace!(
            requested_threads = execution.requested_threads,
            effective_threads = execution.effective_threads,
            thread_mode = ?execution.thread_mode,
            used_parallelism = execution.used_parallelism,
            "building execution pool for operation context"
        );
        // The returned `execution` still reflects this caller's negotiated capability (it drives
        // whether/how the handler parallelizes and progress reporting), but the pool itself is the
        // shared operation pool so nested/sequential extracts reuse one fixed set of worker threads.
        let (pool, pool_execution) = self.operation_pool(execution.effective_threads)?;
        // If the shared pool itself degraded to single-thread (e.g. the OS refused to build a
        // multi-thread pool), every operation drawing on it genuinely runs serially - so propagate
        // that fallback into this caller's reported execution instead of advertising parallelism it
        // never got.
        let mut execution = execution;
        if pool_execution.thread_fallback && execution.used_parallelism {
            let reason = pool_execution
                .thread_fallback_reason
                .clone()
                .unwrap_or_else(|| "shared operation pool fell back to single-thread".to_string());
            execution.apply_pool_fallback(reason);
        }
        Ok((execution, pool))
    }

    /// Returns the operation-scoped worker pool, built with only the threads callers can use. The cached
    /// `ThreadExecution` records the pool's actual size after any build fallback so callers can
    /// reconcile their reported execution against what the shared pool can really deliver.
    fn operation_pool(&self, useful_threads: usize) -> Result<(SharedThreadPool, ThreadExecution)> {
        // Browser workers come from a fixed pool, and a replaced pool's workers exit late.
        // The browser builds the full budget once.
        let pool_threads = if cfg!(target_family = "wasm") {
            self.plan_threads(ThreadCapability::parallel(None))
                .effective_threads
        } else {
            useful_threads
        };
        let mut guard = self
            .operation_pool
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some((pool, execution)) = guard.as_ref()
            && (pool.size() >= pool_threads || execution.thread_fallback)
        {
            return Ok((pool.clone(), execution.clone()));
        }
        let planned = self.plan_threads(ThreadCapability::parallel(Some(pool_threads)));
        trace!(
            effective_threads = planned.effective_threads,
            used_parallelism = planned.used_parallelism,
            "building shared operation pool"
        );
        let (execution, pool) = SharedThreadPool::with_execution_fallback(planned)?;
        *guard = Some((pool.clone(), execution.clone()));
        Ok((pool, execution))
    }
}

#[cfg(test)]
#[path = "../tests/unit/context.rs"]
mod tests;
