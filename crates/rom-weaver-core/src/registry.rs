use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};

use serde_json::Value;

use crate::{
    ArchiveEntryKindFilter, FormatOperationKind, OperationContext, OperationFamily,
    OperationStatus, PatchEndpointSelection, Result, RomWeaverError, SelectionMatcher,
    ThreadCapability, ThreadExecution, UnsupportedOp, check_output_available,
    paths_refer_to_same_file,
};
use tracing::trace;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FormatDescriptor {
    pub family: OperationFamily,
    pub name: &'static str,
    pub aliases: &'static [&'static str],
    pub extensions: &'static [&'static str],
}

impl FormatDescriptor {
    /// Every spelling `matches_name` accepts, each paired with the canonical
    /// name, in the shape [`crate::closest_name`] takes.
    pub fn name_spellings(&self) -> impl Iterator<Item = (&'static str, &'static str)> {
        std::iter::once(self.name)
            .chain(self.aliases.iter().copied())
            .map(|spelling| (spelling, self.name))
    }

    pub fn matches_name(&self, candidate: &str) -> bool {
        let candidate = candidate.trim();
        self.name.eq_ignore_ascii_case(candidate)
            || self
                .aliases
                .iter()
                .any(|alias| alias.eq_ignore_ascii_case(candidate))
    }

    pub fn matches_path(&self, path: &Path) -> bool {
        let Some(file_name) = path.file_name() else {
            return false;
        };
        // Lossy conversion keeps a non-UTF-8 name matchable: the extensions are ASCII, so
        // the replacement character can only appear before the suffix being compared.
        let file_name = file_name.to_string_lossy().to_ascii_lowercase();
        self.extensions
            .iter()
            .any(|extension| file_name.ends_with(&extension.to_ascii_lowercase()))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProbeConfidence {
    Extension,
    Signature,
}

#[derive(Clone, Debug, PartialEq)]
pub struct OperationReport {
    pub family: OperationFamily,
    pub format: Option<String>,
    pub stage: String,
    pub label: String,
    pub details: Option<Value>,
    pub percent: Option<f32>,
    pub thread_execution: Option<ThreadExecution>,
    /// Canonical kind of the source error, when this report represents a failure.
    pub error_kind: Option<crate::RomWeaverErrorKind>,
    /// Stable code and fields of the source error, when it has one.
    pub error_code: Option<String>,
    pub error_fields: Option<serde_json::Map<String, Value>>,
    pub status: OperationStatus,
}

impl OperationReport {
    fn with_status(
        family: OperationFamily,
        format: Option<String>,
        stage: impl Into<String>,
        label: impl Into<String>,
        percent: Option<f32>,
        thread_execution: Option<ThreadExecution>,
        status: OperationStatus,
    ) -> Self {
        Self {
            family,
            format,
            stage: stage.into(),
            label: label.into(),
            details: None,
            percent,
            thread_execution,
            error_kind: None,
            error_code: None,
            error_fields: None,
            status,
        }
    }

    pub fn unsupported(
        family: OperationFamily,
        format: Option<String>,
        stage: impl Into<String>,
        label: impl Into<String>,
        thread_execution: Option<ThreadExecution>,
    ) -> Self {
        Self::with_status(
            family,
            format,
            stage,
            label,
            None,
            thread_execution,
            OperationStatus::Unsupported,
        )
    }

    pub fn failed(
        family: OperationFamily,
        format: Option<String>,
        stage: impl Into<String>,
        label: impl Into<String>,
        thread_execution: Option<ThreadExecution>,
    ) -> Self {
        let mut report = Self::unsupported(family, format, stage, label, thread_execution);
        report.status = OperationStatus::Failed;
        report
    }

    /// Build a failed report without reducing its source error to a message.
    pub fn failed_with_error(
        family: OperationFamily,
        format: Option<String>,
        stage: impl Into<String>,
        error: RomWeaverError,
        thread_execution: Option<ThreadExecution>,
    ) -> Self {
        Self::failed(family, format, stage, error.to_string(), thread_execution).with_error(&error)
    }

    /// Attach the source error's kind, code, and fields when the report label
    /// adds context.
    pub fn with_error(mut self, error: &RomWeaverError) -> Self {
        self.error_kind = Some(error.kind());
        self.error_code = error.code().map(str::to_owned);
        self.error_fields = error.fields_json();
        self
    }

    /// Attach the source error kind when the report label adds context.
    pub fn with_error_kind(mut self, error_kind: crate::RomWeaverErrorKind) -> Self {
        self.error_kind = Some(error_kind);
        self
    }

    /// Attach a stable error code when the report label is not an error's own text.
    pub fn with_error_code(mut self, code: &'static str) -> Self {
        self.error_code = Some(code.to_owned());
        self
    }

    /// Return the explicit kind when present, then classify legacy failure labels.
    pub fn resolved_error_kind(&self) -> Option<crate::RomWeaverErrorKind> {
        self.error_kind.or_else(|| match self.status {
            OperationStatus::Failed => crate::RomWeaverErrorKind::classify_message(&self.label),
            OperationStatus::Pending
            | OperationStatus::Running
            | OperationStatus::Succeeded
            | OperationStatus::Unsupported
            | OperationStatus::Cancelled => None,
        })
    }

    pub fn succeeded(
        family: OperationFamily,
        format: Option<String>,
        stage: impl Into<String>,
        label: impl Into<String>,
        percent: Option<f32>,
        thread_execution: Option<ThreadExecution>,
    ) -> Self {
        Self::with_status(
            family,
            format,
            stage,
            label,
            percent,
            thread_execution,
            OperationStatus::Succeeded,
        )
    }

    pub fn into_event(self, command: impl Into<String>) -> crate::ProgressEvent {
        let thread_execution = self.thread_execution.as_ref();
        let error_kind = match self.status {
            OperationStatus::Failed => self.resolved_error_kind(),
            OperationStatus::Pending
            | OperationStatus::Running
            | OperationStatus::Succeeded
            | OperationStatus::Unsupported
            | OperationStatus::Cancelled => None,
        };
        let (error_code, error_fields) = match self.status {
            OperationStatus::Failed | OperationStatus::Unsupported => match self.error_code {
                Some(code) => (Some(code), self.error_fields),
                None => crate::ValidationCodeError::parse_display_tag(&self.label)
                    .map_or((None, None), |(code, fields)| (Some(code), fields)),
            },
            OperationStatus::Pending
            | OperationStatus::Running
            | OperationStatus::Succeeded
            | OperationStatus::Cancelled => (None, None),
        };
        crate::ProgressEvent {
            command: command.into(),
            family: self.family,
            format: self.format,
            stage: self.stage,
            label: self.label,
            details: self.details,
            percent: self.percent,
            elapsed_ms: None,
            error_kind,
            error_code,
            error_fields,
            status: self.status,
            ..crate::ProgressEvent::from_thread_execution(thread_execution)
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContainerProbeRequest {
    pub source: PathBuf,
    /// For container `list`, request split CUE + per-track BIN entries instead of a single BIN.
    /// Only CHD CD listing honors this; other containers ignore it. Probe ignores it entirely.
    pub split_bin: bool,
    /// Parent CHD of a differential (parented) CHD source, as on [`ContainerExtractRequest`].
    /// Only the CHD probe reads it, to decode the hunks the child shares with its parent; listing
    /// needs only the header and metadata, so other callers leave it `None`.
    pub parent: Option<PathBuf>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContainerListEntry {
    pub path: String,
    pub size: Option<u64>,
}

/// An entry of an archive stored inside another archive, read by streaming the outer member.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NestedArchiveEntry {
    /// Path inside the nested archive; directories end with `/`.
    pub path: String,
    /// Leading bytes, read only for entries the visitor asked for.
    pub prefix: Option<Vec<u8>>,
}

/// What a nested read does with an inner entry, decided from its path.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NestedEntryAction {
    /// Record the entry without reading it.
    List,
    /// Record the entry with its leading bytes.
    ReadPrefix,
    /// Record the entry and stop listing this nested archive.
    Stop,
}

/// How a nested read treats each inner entry.
pub struct NestedEntryVisitor<'a> {
    /// What to do with an entry, decided from its path.
    pub action: &'a dyn Fn(&str) -> NestedEntryAction,
    /// Whether the leading bytes just read for an entry settle the listing, which then stops.
    pub stop_after_prefix: &'a dyn Fn(&str, &[u8]) -> bool,
    /// End the whole pass once a listing stops, leaving later members unread.
    pub end_pass_on_stop: bool,
}

/// The entries read from one nested archive.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct NestedArchiveListing {
    pub entries: Vec<NestedArchiveEntry>,
    /// The visitor stopped the listing, so later entries are missing.
    pub stopped: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContainerExtractRequest {
    pub source: PathBuf,
    pub selections: Vec<String>,
    pub kind_filter: ArchiveEntryKindFilter,
    pub out_dir: PathBuf,
    pub split_bin: bool,
    pub ignore_common_files: bool,
    pub overwrite: bool,
    /// Parent CHD for a differential (parented) CHD source. Only meaningful to the CHD handler,
    /// which fails if the source declares a parent linkage and this is `None`. Top-level and
    /// nested non-parented sources leave this `None`. Do NOT use this to flag run-local provenance -
    /// that is `containing_archive` (conflating the two made nested CHDs try to open their
    /// containing archive as a parent CHD).
    pub parent: Option<PathBuf>,
    /// The archive that produced this run-local intermediate.
    /// Top-level inputs leave this `None`.
    pub containing_archive: Option<PathBuf>,
}

impl ContainerExtractRequest {
    /// Reject an output that is the source or parent CHD, even when overwriting is allowed.
    pub fn ensure_output_is_not_source(&self, output: &Path) -> Result<()> {
        if !output.exists() {
            return Ok(());
        }
        let source = std::iter::once(&self.source)
            .chain(&self.parent)
            .find(|source| paths_refer_to_same_file(source, output));
        let Some(source) = source else {
            return Ok(());
        };
        Err(RomWeaverError::Validation(format!(
            "refusing to write the extracted payload over its own source file `{}`; choose a different output directory",
            source.display()
        )))
    }

    /// Check a planned output without writing anything.
    pub fn check_output(&self, output: &Path) -> Result<()> {
        self.ensure_output_is_not_source(output)?;
        check_output_available(output, self.overwrite)
    }

    /// Validate the single-output extract case: record the lone `output_name`
    /// against the requested selections, require that every selection matched it,
    /// and apply the kind filter. Shared by the seekable single-file extract
    /// handlers (cso/z3ds/xiso/nod/chd), which all emit exactly one output.
    pub fn ensure_single_output_selected(&self, output_name: &str) -> Result<()> {
        let mut selections = SelectionMatcher::new(&self.selections);
        selections.matches(output_name);
        selections.ensure_all_matched()?;
        if !self
            .kind_filter
            .matches_payload_or_container_name(output_name)
        {
            return Err(RomWeaverError::no_matching_extract_entries(
                &self.source,
                &self.kind_filter.flag_label(),
                "",
            ));
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContainerCreateRequest {
    pub rvz_block_size: Option<u32>,
    pub inputs: Vec<PathBuf>,
    pub archive_names: Option<Vec<String>>,
    pub output: PathBuf,
    pub format: String,
    pub codec: Option<String>,
    pub level: Option<i32>,
    pub parent: Option<PathBuf>,
    pub overwrite: bool,
}

impl ContainerCreateRequest {
    pub fn validate_rvz_block_size(format: &str, block_size: Option<u32>) -> Result<()> {
        let Some(block_size) = block_size else {
            return Ok(());
        };
        if !format.eq_ignore_ascii_case("rvz") {
            return Err(RomWeaverError::usage(
                "--rvz-block-size requires RVZ output format",
            ));
        }
        // RVZGroup reserves bit 31 for the compression flag, so block sizes MUST
        // fit in 31 bits; the largest valid power of two is 1 GiB.
        if !(32768..=1073741824).contains(&block_size) || !block_size.is_power_of_two() {
            return Err(RomWeaverError::usage(
                "--rvz-block-size must be a power of two from 32768 to 1073741824 bytes",
            ));
        }
        Ok(())
    }
}

/// Where a container create handler should read one input from, when the bytes
/// are not (or not yet) the file the request would otherwise open.
#[derive(Clone)]
pub enum CreateInputSource {
    /// Read the input from this path on disk.
    Path(PathBuf),
    /// Read the input from these in-memory bytes instead of any path.
    Bytes(Arc<[u8]>),
}

/// Redirect one resolved create input to alternate bytes without restaging the
/// rest. Disc-image create handlers (CHD) use this to read every untouched
/// track in place from the original disc while sourcing only the freshly
/// produced track from a temp file or memory - avoiding a whole-disc scratch
/// copy. `original_path` matches the on-disk path the handler would otherwise
/// open for that input (e.g. a track resolved relative to the disc sheet).
#[derive(Clone)]
pub struct CreateInputOverride {
    pub original_path: PathBuf,
    pub source: CreateInputSource,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PatchApplyRequest {
    pub input: PathBuf,
    pub patches: Vec<PathBuf>,
    pub output: PathBuf,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PatchValidateRequest {
    pub input: PathBuf,
    pub patches: Vec<PathBuf>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PatchCreateRequest {
    pub original: PathBuf,
    pub modified: PathBuf,
    pub output: PathBuf,
    pub format: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SolidPatchMetadata {
    pub system: Option<String>,
    pub game: Option<String>,
    pub hack: Option<String>,
    pub version: Option<String>,
    pub author: Option<String>,
    pub contact: Option<String>,
    pub comment: Option<String>,
    pub extended: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PatchCreateFormatOptions {
    Solid(SolidPatchMetadata),
    /// PPF3: store the original bytes of each record so `patch undo` can revert it.
    PpfUndo,
    /// DPS: the final path of a patch that is written under another name first. DPS stores
    /// the file name.
    DpsFinalPath(PathBuf),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChecksumRequest {
    pub source: PathBuf,
    pub algorithms: Vec<String>,
    pub start: Option<u64>,
    pub length: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContainerCapabilities {
    pub probe_details: bool,
    pub extract: bool,
    pub create: bool,
    pub extract_threads: ThreadCapability,
    pub create_threads: ThreadCapability,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PatchCapabilities {
    pub parse: bool,
    pub apply: bool,
    pub create: bool,
    pub threaded_scan: bool,
    pub threaded_diff: bool,
    pub threaded_output: bool,
}

/// Whether a registered container may run `create`/`create_dry_run_size`. For
/// extract-only formats the wrapper returns a uniform extract-only error instead
/// of dispatching to the inner handler.
pub enum CreateSupport {
    Supported,
    ExtractOnly { supported_create_formats: String },
}

/// Static, per-handler metadata folded into the single container wrapper.
///
/// Containers register through exactly ONE wrapper (matching patches/codecs):
/// keeping capabilities + the create gate as data here - rather than in a second
/// hand-forwarding wrapper - is what prevents a newly added
/// `ContainerHandlerOperations` method from silently resolving to its trait
/// default in a layer someone forgot to update.
pub struct ContainerHandlerRegistration {
    pub descriptor: &'static FormatDescriptor,
    pub capabilities: ContainerCapabilities,
    pub is_single_payload_codec_container: bool,
    pub create_support: CreateSupport,
}

pub fn traced_container_handler(
    handler: Arc<dyn ContainerHandlerOperations>,
    registration: ContainerHandlerRegistration,
) -> Arc<dyn ContainerHandler> {
    Arc::new(TracingContainerHandler {
        inner: handler,
        registration,
    })
}

pub fn traced_patch_handler(handler: Arc<dyn PatchHandler>) -> Arc<dyn PatchHandler> {
    Arc::new(TracingPatchHandler { inner: handler })
}

pub trait ContainerHandlerOperations: Send + Sync {
    fn descriptor(&self) -> &'static FormatDescriptor;
    fn probe(&self, source: &Path) -> ProbeConfidence {
        let _ = source;
        ProbeConfidence::Extension
    }
    /// True when `source` carries this format's signature but holds no payload to extract, so
    /// it is itself the ROM (for example a PSP homebrew `EBOOT.PBP` with an empty `DATA.PSAR`).
    /// Automatic payload resolution and recursive extraction MUST retain it as a ROM leaf.
    fn is_self_contained_rom(&self, source: &Path) -> bool {
        let _ = source;
        false
    }
    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport>;
    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let _ = (request, context);
        Err(RomWeaverError::Unsupported(
            UnsupportedOp::FormatOperation {
                format: self.descriptor().name.to_string(),
                operation: FormatOperationKind::ListEntries,
            },
        ))
    }
    fn list_entry_records(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        Ok(self
            .list_entries(request, context)?
            .into_iter()
            .map(|path| ContainerListEntry { path, size: None })
            .collect())
    }
    /// Read at most `max_len` leading bytes of each named entry without extracting any of them,
    /// keyed by the entry name [`Self::list_entry_records`] reports. Entries that cannot be read are
    /// omitted. The default reads nothing, so callers MUST treat a missing entry as unclassified.
    fn read_entry_prefixes(
        &self,
        request: &ContainerProbeRequest,
        entries: &[String],
        max_len: usize,
        context: &OperationContext,
    ) -> Result<BTreeMap<String, Vec<u8>>> {
        let _ = (request, entries, max_len, context);
        Ok(BTreeMap::new())
    }
    /// List each archive stored in one of `members` by streaming it front to back, all in one
    /// pass over this archive and without extracting anything. `visitor` decides per inner entry
    /// whether to read at most `max_len` leading bytes or to stop that listing. A member missing
    /// from the result could not be read that way (an inner format that needs seeking, such as
    /// 7z), so callers MUST then extract it. The default reads nothing.
    fn read_nested_entry_prefixes(
        &self,
        request: &ContainerProbeRequest,
        members: &[String],
        max_len: usize,
        visitor: &NestedEntryVisitor<'_>,
        context: &OperationContext,
    ) -> Result<BTreeMap<String, NestedArchiveListing>> {
        let _ = (request, members, max_len, visitor, context);
        Ok(BTreeMap::new())
    }
    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport>;
    /// Reject an extract request that `extract` would reject for its selections, kind filter,
    /// or an existing output, without writing or decoding anything. `extract --dry-run` runs
    /// this so a dry run fails where the real run would. The default covers formats that write
    /// the entries [`Self::list_entries`] names straight into the output directory.
    fn validate_extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<()> {
        let entries = self.list_entries(
            &ContainerProbeRequest {
                source: request.source.clone(),
                split_bin: request.split_bin,
                parent: request.parent.clone(),
            },
            context,
        )?;
        let mut selections = SelectionMatcher::new(&request.selections);
        let selected = entries
            .iter()
            .filter(|name| selections.matches(name))
            .collect::<Vec<_>>();
        selections.ensure_all_matched()?;
        let outputs = selected
            .into_iter()
            .filter(|name| request.kind_filter.matches_payload_or_container_name(name))
            .map(|name| request.out_dir.join(name))
            .collect::<Vec<_>>();
        if outputs.is_empty() {
            return Err(RomWeaverError::no_matching_extract_entries(
                &request.source,
                &request.kind_filter.flag_label(),
                "",
            ));
        }
        outputs
            .iter()
            .try_for_each(|output| request.check_output(output))
    }
    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport>;
    /// Create like [`Self::create`], but redirect specific resolved inputs to
    /// alternate bytes via `overrides`. The default ignores `overrides` and
    /// delegates to [`Self::create`]; only disc-image handlers that can read
    /// individual inputs in place honor it. See [`CreateInputOverride`].
    fn create_with_input_overrides(
        &self,
        request: &ContainerCreateRequest,
        overrides: &[CreateInputOverride],
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let _ = overrides;
        self.create(request, context)
    }
    /// Reject a create request that `create` would reject for its codec, level, entry
    /// names, or input media, without writing anything. `compress --dry-run` runs this so a
    /// dry run fails exactly where the real run would. The default accepts everything,
    /// for formats whose create takes no such options.
    fn validate_create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<()> {
        let _ = (request, context);
        Ok(())
    }
    fn create_dry_run_size(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<u64> {
        let _ = (request, context);
        Err(RomWeaverError::Unsupported(
            UnsupportedOp::FormatOperation {
                format: self.descriptor().name.to_string(),
                operation: FormatOperationKind::CreateDryRunSize,
            },
        ))
    }
}

pub trait ContainerHandler: ContainerHandlerOperations {
    fn capabilities(&self) -> ContainerCapabilities;
    /// True for single-payload codec containers (CHD, RVZ, Z3DS, CSO, PBP, GCZ,
    /// WIA, WBFS, TGC, NFS, XISO). Probe treats these as terminal and reports
    /// their container info instead of decompressing to the inner payload.
    fn is_single_payload_codec_container(&self) -> bool {
        false
    }
}

pub trait PatchHandler: Send + Sync {
    fn descriptor(&self) -> &'static FormatDescriptor;
    /// Fixed leading magic of a valid patch file, for the web UI's lightweight
    /// header validation. `None` when the format has no single leading signature
    /// the UI validates against.
    fn header_magic(&self) -> Option<&'static [u8]> {
        None
    }
    fn probe(&self, patch_path: &Path) -> ProbeConfidence {
        let _ = patch_path;
        ProbeConfidence::Extension
    }
    fn parse(&self, patch_path: &Path, context: &OperationContext) -> Result<OperationReport>;
    /// Read embedded source and target requirements for the `ingest` describe path.
    /// The default calls [`Self::parse`]; overrides MAY omit the action scan and
    /// record count, so success does not guarantee full structural validation.
    fn describe_metadata(
        &self,
        patch_path: &Path,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.parse(patch_path, context)
    }
    /// Resolve every reversible endpoint that accepts `input_path` after any
    /// format-specific normalization. Most formats need no override: the
    /// planner matches their embedded endpoint checks against generic base
    /// checksum variants. Formats such as RUP normalize console-specific input
    /// representations before hashing and implement this hook for the cases
    /// generic matching cannot see. Returning multiple selections preserves an
    /// ambiguous match until the planner knows whether this patch consumes the
    /// base or the previous step's output.
    fn resolve_endpoint_selections(
        &self,
        patch_path: &Path,
        input_path: &Path,
        context: &OperationContext,
    ) -> Result<Vec<PatchEndpointSelection>> {
        let _ = (patch_path, input_path, context);
        Ok(Vec::new())
    }
    fn apply(
        &self,
        request: &PatchApplyRequest,
        context: &OperationContext,
    ) -> Result<OperationReport>;
    fn validate(
        &self,
        request: &PatchValidateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport>;
    /// Opt-in validation for formats whose decoder or VM must execute to prove
    /// that a patch applies. Most handlers should implement a cheaper native
    /// validator instead.
    fn validate_via_apply(
        &self,
        request: &PatchValidateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let output = context
            .temp_paths()
            .next_path("patch-validate-dry-run-output", Some("bin"));
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent)?;
        }

        let apply_request = PatchApplyRequest {
            input: request.input.clone(),
            patches: request.patches.clone(),
            output: output.clone(),
        };
        let apply_result = self.apply(&apply_request, context);
        let _ = fs::remove_file(&output);

        let apply_report = apply_result?;
        if apply_report.status != OperationStatus::Succeeded {
            return Ok(OperationReport {
                stage: "validate".to_string(),
                ..apply_report
            });
        }

        // Keep the apply report's `; warning=` label segments so validate surfaces them too.
        let warning_segments = apply_report
            .label
            .find("; warning=")
            .map_or("", |start| &apply_report.label[start..]);
        Ok(OperationReport::succeeded(
            OperationFamily::Patch,
            Some(self.descriptor().name.to_string()),
            "validate",
            format!(
                "validated {} patch via dry-run apply{warning_segments}",
                self.descriptor().name
            ),
            Some(100.0),
            apply_report.thread_execution,
        ))
    }
    fn create(
        &self,
        request: &PatchCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport>;
    fn create_with_options(
        &self,
        request: &PatchCreateRequest,
        options: Option<&PatchCreateFormatOptions>,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        if options.is_some() {
            return Err(RomWeaverError::Validation(format!(
                "{} patch create does not accept format-specific options",
                self.descriptor().name
            )));
        }
        self.create(request, context)
    }
    fn capabilities(&self) -> PatchCapabilities;
}

struct TracingContainerHandler {
    inner: Arc<dyn ContainerHandlerOperations>,
    registration: ContainerHandlerRegistration,
}

impl ContainerHandlerOperations for TracingContainerHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.registration.descriptor
    }

    fn probe(&self, source: &Path) -> ProbeConfidence {
        let descriptor = self.registration.descriptor;
        // No "start" line: probe is fast and called once per registered handler during format
        // detection, so the start/complete pair doubles trace volume without breadcrumb value.
        let confidence = self.inner.probe(source);
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            source = %source.display(),
            confidence = ?confidence,
            "container probe complete"
        );
        confidence
    }

    fn is_self_contained_rom(&self, source: &Path) -> bool {
        self.inner.is_self_contained_rom(source)
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            source = %request.source.display(),
            "container probe details start"
        );
        let result = self.inner.probe_details(request, context);
        trace_operation_result("probe", descriptor, &result);
        result
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            source = %request.source.display(),
            "container list start"
        );
        let result = self.inner.list_entries(request, context);
        match &result {
            Ok(entries) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    entry_count = entries.len(),
                    "container list complete"
                );
            }
            Err(error) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    error = %error,
                    "container list failed"
                );
            }
        }
        result
    }

    fn list_entry_records(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            source = %request.source.display(),
            "container list records start"
        );
        let result = self.inner.list_entry_records(request, context);
        match &result {
            Ok(entries) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    entry_count = entries.len(),
                    "container list records complete"
                );
            }
            Err(error) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    error = %error,
                    "container list records failed"
                );
            }
        }
        result
    }

    fn read_entry_prefixes(
        &self,
        request: &ContainerProbeRequest,
        entries: &[String],
        max_len: usize,
        context: &OperationContext,
    ) -> Result<BTreeMap<String, Vec<u8>>> {
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            source = %request.source.display(),
            requested = entries.len(),
            max_len,
            "container entry prefix read start"
        );
        let result = self
            .inner
            .read_entry_prefixes(request, entries, max_len, context);
        match &result {
            Ok(prefixes) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    read = prefixes.len(),
                    "container entry prefix read complete"
                );
            }
            Err(error) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    error = %error,
                    "container entry prefix read failed"
                );
            }
        }
        result
    }

    fn read_nested_entry_prefixes(
        &self,
        request: &ContainerProbeRequest,
        members: &[String],
        max_len: usize,
        visitor: &NestedEntryVisitor<'_>,
        context: &OperationContext,
    ) -> Result<BTreeMap<String, NestedArchiveListing>> {
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            source = %request.source.display(),
            requested = members.len(),
            max_len,
            "container nested entry prefix read start"
        );
        let result = self
            .inner
            .read_nested_entry_prefixes(request, members, max_len, visitor, context);
        match &result {
            Ok(listings) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    read = listings.len(),
                    "container nested entry prefix read complete"
                );
            }
            Err(error) => {
                trace!(
                    family = ?descriptor.family,
                    format = descriptor.name,
                    error = %error,
                    "container nested entry prefix read failed"
                );
            }
        }
        result
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            source = %request.source.display(),
            out_dir = %request.out_dir.display(),
            selections = request.selections.len(),
            parent = ?request.parent.as_ref().map(|path| path.display().to_string()),
            containing_archive = ?request.containing_archive.as_ref().map(|path| path.display().to_string()),
            "container extract start"
        );
        let result = self.inner.extract(request, context);
        trace_operation_result("extract", descriptor, &result);
        result
    }

    fn validate_extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<()> {
        let result = self.inner.validate_extract(request, context);
        trace!(
            format = self.registration.descriptor.name,
            source = %request.source.display(),
            out_dir = %request.out_dir.display(),
            selections = request.selections.len(),
            overwrite = request.overwrite,
            ok = result.is_ok(),
            "container extract validation"
        );
        result
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        ContainerCreateRequest::validate_rvz_block_size(
            self.registration.descriptor.name,
            request.rvz_block_size,
        )?;
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            output = %request.output.display(),
            input_count = request.inputs.len(),
            requested_format = %request.format,
            codec = ?request.codec,
            level = ?request.level,
            rvz_block_size = ?request.rvz_block_size,
            parent = ?request.parent.as_ref().map(|path| path.display().to_string()),
            "container create start"
        );
        let result = match &self.registration.create_support {
            CreateSupport::Supported => self.inner.create(request, context),
            CreateSupport::ExtractOnly {
                supported_create_formats,
            } => Err(RomWeaverError::Unsupported(
                UnsupportedOp::ExtractOnlyCreate {
                    format: request.format.clone(),
                    supported_create_formats: supported_create_formats.clone(),
                },
            )),
        };
        trace_operation_result("create", descriptor, &result);
        result
    }

    fn create_with_input_overrides(
        &self,
        request: &ContainerCreateRequest,
        overrides: &[CreateInputOverride],
        context: &OperationContext,
    ) -> Result<OperationReport> {
        ContainerCreateRequest::validate_rvz_block_size(
            self.registration.descriptor.name,
            request.rvz_block_size,
        )?;
        let descriptor = self.registration.descriptor;
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            output = %request.output.display(),
            input_count = request.inputs.len(),
            override_count = overrides.len(),
            "container create (input overrides) start"
        );
        let result = match &self.registration.create_support {
            CreateSupport::Supported => self
                .inner
                .create_with_input_overrides(request, overrides, context),
            CreateSupport::ExtractOnly {
                supported_create_formats,
            } => Err(RomWeaverError::Unsupported(
                UnsupportedOp::ExtractOnlyCreate {
                    format: request.format.clone(),
                    supported_create_formats: supported_create_formats.clone(),
                },
            )),
        };
        trace_operation_result("create", descriptor, &result);
        result
    }

    fn validate_create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<()> {
        ContainerCreateRequest::validate_rvz_block_size(
            self.registration.descriptor.name,
            request.rvz_block_size,
        )?;
        let result = match &self.registration.create_support {
            CreateSupport::Supported => self.inner.validate_create(request, context),
            CreateSupport::ExtractOnly {
                supported_create_formats,
            } => Err(RomWeaverError::Unsupported(
                UnsupportedOp::ExtractOnlyCreate {
                    format: request.format.clone(),
                    supported_create_formats: supported_create_formats.clone(),
                },
            )),
        };
        trace!(
            format = self.registration.descriptor.name,
            codec = ?request.codec,
            level = ?request.level,
            ok = result.is_ok(),
            "container create validation"
        );
        result
    }

    fn create_dry_run_size(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<u64> {
        ContainerCreateRequest::validate_rvz_block_size(
            self.registration.descriptor.name,
            request.rvz_block_size,
        )?;
        match &self.registration.create_support {
            CreateSupport::Supported => self.inner.create_dry_run_size(request, context),
            CreateSupport::ExtractOnly {
                supported_create_formats,
            } => Err(RomWeaverError::Unsupported(
                UnsupportedOp::ExtractOnlyCreate {
                    format: request.format.clone(),
                    supported_create_formats: supported_create_formats.clone(),
                },
            )),
        }
    }
}

impl ContainerHandler for TracingContainerHandler {
    fn capabilities(&self) -> ContainerCapabilities {
        self.registration.capabilities.clone()
    }

    fn is_single_payload_codec_container(&self) -> bool {
        self.registration.is_single_payload_codec_container
    }
}

struct TracingPatchHandler {
    inner: Arc<dyn PatchHandler>,
}

impl PatchHandler for TracingPatchHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.inner.descriptor()
    }

    fn header_magic(&self) -> Option<&'static [u8]> {
        self.inner.header_magic()
    }

    fn probe(&self, patch_path: &Path) -> ProbeConfidence {
        let descriptor = self.inner.descriptor();
        // No "start" line: see TracingContainerHandler::probe - fast, per-handler, high-frequency.
        let confidence = self.inner.probe(patch_path);
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            patch = %patch_path.display(),
            confidence = ?confidence,
            "patch probe complete"
        );
        confidence
    }

    fn parse(&self, patch_path: &Path, context: &OperationContext) -> Result<OperationReport> {
        let descriptor = self.inner.descriptor();
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            patch = %patch_path.display(),
            "patch parse start"
        );
        let result = self.inner.parse(patch_path, context);
        trace_operation_result("parse", descriptor, &result);
        result
    }

    fn resolve_endpoint_selections(
        &self,
        patch_path: &Path,
        input_path: &Path,
        context: &OperationContext,
    ) -> Result<Vec<PatchEndpointSelection>> {
        self.inner
            .resolve_endpoint_selections(patch_path, input_path, context)
    }

    fn apply(
        &self,
        request: &PatchApplyRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let descriptor = self.inner.descriptor();
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            input = %request.input.display(),
            output = %request.output.display(),
            patch_count = request.patches.len(),
            "patch apply start"
        );
        let result = self.inner.apply(request, context);
        trace_operation_result("apply", descriptor, &result);
        result
    }

    fn validate(
        &self,
        request: &PatchValidateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let descriptor = self.inner.descriptor();
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            input = %request.input.display(),
            patch_count = request.patches.len(),
            "patch validate start"
        );
        let result = self.inner.validate(request, context);
        trace_operation_result("validate", descriptor, &result);
        result
    }

    fn create(
        &self,
        request: &PatchCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.create_with_options(request, None, context)
    }

    fn create_with_options(
        &self,
        request: &PatchCreateRequest,
        options: Option<&PatchCreateFormatOptions>,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let descriptor = self.inner.descriptor();
        trace!(
            family = ?descriptor.family,
            format = descriptor.name,
            original = %request.original.display(),
            modified = %request.modified.display(),
            output = %request.output.display(),
            requested_format = %request.format,
            "patch create start"
        );
        let result = self.inner.create_with_options(request, options, context);
        trace_operation_result("create", descriptor, &result);
        result
    }

    fn capabilities(&self) -> PatchCapabilities {
        self.inner.capabilities()
    }
}

fn trace_operation_result(
    stage: &str,
    descriptor: &FormatDescriptor,
    result: &Result<OperationReport>,
) {
    match result {
        Ok(report) => {
            trace!(
                family = ?descriptor.family,
                format = descriptor.name,
                stage,
                status = ?report.status,
                percent = ?report.percent,
                label = %report.label,
                "operation complete"
            );
        }
        Err(error) => {
            trace!(
                family = ?descriptor.family,
                format = descriptor.name,
                stage,
                error = %error,
                "operation failed"
            );
        }
    }
}

#[cfg(test)]
#[path = "../tests/unit/registry.rs"]
mod tests;
