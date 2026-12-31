use rom_weaver_checksum::artifact_match::{ArtifactFingerprint, FingerprintComponent};
use rom_weaver_core::ComponentRole;

use super::identify_command::{IdentifyDatabaseSet, IdentifyStatus};
use super::selection_resolution::{
    ExtractSelectionRequest, SelectionExtract, SelectionResolutionOptions,
};
use super::*;

#[path = "ingest_command/bare_source.rs"]
mod bare_source;
#[path = "ingest_command/container.rs"]
mod container;
#[path = "ingest_command/disc.rs"]
mod disc;
#[path = "ingest_command/patch_leaves.rs"]
mod patch_leaves;
#[path = "ingest_command/report.rs"]
mod report;
#[path = "ingest_command/rom_leaves.rs"]
mod rom_leaves;
#[path = "ingest_command/signature.rs"]
mod signature;

/// Patch formats whose signature cannot claim an extension-less file: SOLID's magic is the two
/// bytes `SP`, and PAT is matched by a record-layout heuristic, so either could be a raw dump.
const UNRELIABLE_EXTENSIONLESS_SIGNATURE_FORMATS: &[&str] = &["solid", "pat"];

/// ROM selections resolved around unnamed entries that carry a reliable patch signature.
struct SignaturePatchSelection {
    /// Entries the user kept; empty means every non-patch entry extracts.
    rom_selections: Vec<String>,
    /// Signature-classified patch entries, extracted separately from the ROM selection.
    patch_names: Vec<String>,
}

/// How [`CliApp::resolve_signature_patch_selection`] settled the ROM prompt for an archive holding
/// unnamed entries.
enum SignatureResolution {
    /// No unnamed entry carries a reliable patch signature; the ordinary listing-driven prompt
    /// applies.
    NoSignaturePatches,
    /// Patches were classified from their prefixes and the prompt already ran without extracting.
    Selected(SignaturePatchSelection),
    /// Some unnamed entry could not be read without extracting it (the container has no prefix
    /// reads), so classification MUST wait until the entries are extracted. Nothing was prompted.
    NeedsExtractedClassification,
}

/// Result of a patch-leaf pass: the described patches plus the extracted unnamed leaves it did not
/// report as patches (raw dumps the kind filter extracted beside named patches).
struct PatchLeafPass {
    patches: Vec<PatchDescriptor>,
    unnamed_leaves: Vec<Value>,
}

/// Names of unnamed entries split by what a bounded prefix read could tell.
struct UnnamedEntryScan {
    /// Entries whose prefix carries a reliable patch signature.
    patch_names: Vec<String>,
    /// Entries whose prefix could not be read, so they stay unclassified.
    unread_names: Vec<String>,
}

/// Which input bucket the dropped source classified into. `rom` sources still carry their ROM
/// `assets`; a `rom` source that *also* bundled sidecar patches additionally carries them in
/// `patches` (mixed ROM+patch archive surfacing). `patch` sources carry only `patches`.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "snake_case"))]
pub enum IngestKind {
    Rom,
    Patch,
}

/// The consolidated result of one `ingest` command, returned under `details.ingest`. One wasm call
/// per dropped source replaces the webapp's separate classify → nested-extract → checksum (ROM) and
/// classify → describe (patch) round-trips. Rides the standard `OperationReport.details` envelope so
/// the existing terminal-event parse layer keeps working, while staying a compile-checked Rust⇄TS
/// shape via `#[derive(TS)]`.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IngestResult {
    /// Primary bucket the host routes the source into.
    pub kind: IngestKind,
    /// File name of the dropped source (no directory).
    pub source_file_name: String,
    /// Mirrors the probe-manifest routing signal (`has_rom || !has_patch`); `true` for `kind: rom`.
    pub is_rom: bool,
    /// ROM leaves (checksummed, with variants + platform identity). Empty for a pure patch source.
    pub assets: Vec<IngestRomAsset>,
    /// Patch descriptors. Non-empty for a patch source, and for a ROM source that also bundled
    /// sidecar patches.
    pub patches: Vec<PatchDescriptor>,
}

/// One checksummed ROM payload the ingest produced: a bare ROM checksummed in place, or an
/// archive/codec leaf extracted to `out_dir`. Carries the same checksum/variant/identity shape the
/// `checksum` command emits, plus disc-group structure for multi-track discs.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IngestRomAsset {
    /// Absolute path of the asset (forward-slash normalized). For a bare ROM this is the source
    /// itself (checksummed in place, never copied); for an extracted leaf it is the `out_dir` output.
    pub path: String,
    /// File name component of `path`.
    pub file_name: String,
    /// Size of the asset in bytes. Emitted as a JSON `number` on the wasm wire,
    /// so override the default ts-rs `bigint` mapping to `number`.
    #[cfg_attr(feature = "typescript-types", ts(type = "number"))]
    pub size_bytes: u64,
    /// Coarse kind (`rom`/`bin`/`cue`/…) when known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub kind: Option<String>,
    /// The `raw` variant's checksums keyed by algorithm.
    pub checksums: BTreeMap<String, String>,
    /// Optional exact title lookup from the configured local identify packs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub identification: Option<IdentifyLookupResult>,
    /// Every applicable checksum variant (raw, remove-header, fix-header, byte-order), as the
    /// `checksum` command's `checksum_variants` rows.
    pub checksum_variants: Vec<Value>,
    /// Console/platform identity from the decoded prefix, when detected.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub platform: Option<String>,
    /// Optical medium (CD/GD-ROM/DVD) for disc images, when detected.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub disc_format: Option<String>,
    /// RetroAchievements hash, present when the platform is detected and supported.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub ra_hash: Option<String>,
    /// Recommended rom-specific compression container (`chd`/`rvz`/`z3ds`) derived from the
    /// detected `platform`/`disc_format` by the shared Rust recommender. `None` when no
    /// rom-specific format applies (the host then falls back to its own extension heuristics).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub recommended_format: Option<String>,
    /// Create mode (`cd`/`dvd`/`hd`/`raw`) the native `chd` auto-inference picks for a loose
    /// `.bin`/`.iso`/extensionless asset, read from the file's bytes. `None` for other extensions
    /// or when inference fails. Hosts read this instead of re-deriving it from a byte prefix.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub chd_create_mode: Option<String>,
    /// Disc-group id shared by a `.cue`/`.gdi` sheet and its tracks (multi-track disc grouping).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub disc_group_id: Option<String>,
    /// 1-based track number for a disc track asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub track_number: Option<u32>,
    /// Per-track checksum rows (`{track_number, size_bytes, checksums}`) streamed
    /// during a merged single-bin disc extract. They let the disc-group lookup
    /// fingerprint each track even though only one merged file exists. Empty for
    /// split extracts and non-disc assets.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub track_checksums: Vec<Value>,
    /// Full `.cue` text for a cue-sheet asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub cue_text: Option<String>,
    /// Full `.gdi` text for a gdi-sheet asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub gdi_text: Option<String>,
    /// Wall-clock milliseconds the extract step that produced this leaf took. Carried only for
    /// nested leaves (the archive level that emitted them); a depth-0 / single-level leaf leaves
    /// this `None` and the host falls back to the run-level timing - matching the `extract`
    /// command's per-file timing semantics.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub extract_time_ms: Option<u32>,
    /// `true` when this was a bare ROM checksummed in place (no extraction, no OPFS copy).
    pub copied_in_place: bool,
    /// Wall-clock milliseconds spent hashing a bare ROM in place (the checksum compute itself,
    /// excluding wasm/host setup). Set only for `copied_in_place` assets; an extracted leaf folds its
    /// hashing into the extract timing instead. Lets the host show a real checksum duration rather than
    /// the "from extract" sentinel an extracted leaf uses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum_ms: Option<u32>,
}

/// A consolidated patch descriptor: format + embedded source/target metadata (where the format
/// carries it) + checksum/size requirements parsed from the file name + libretro sidecar order.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PatchDescriptor {
    /// Absolute path of the patch (forward-slash normalized) - the bare source or an extracted leaf.
    pub leaf_path: String,
    /// File name component of `leaf_path`.
    pub file_name: String,
    /// Size of the patch file in bytes (the bare source or extracted leaf).
    /// Emitted as a JSON `number` on the wasm wire, so override the default
    /// ts-rs `bigint` mapping to `number`.
    #[cfg_attr(feature = "typescript-types", ts(type = "number"))]
    pub size_bytes: u64,
    /// Patch format name (handler descriptor, else the file extension when unsupported).
    pub format: String,
    /// CRC32 of the patch file itself (byuu formats).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_crc32: Option<u32>,
    /// Embedded expected source size in bytes (byuu formats). Emitted as a JSON
    /// `number` on the wasm wire, so override the default ts-rs `bigint` mapping.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, type = "number | null"))]
    pub source_size: Option<u64>,
    /// Embedded produced target size in bytes (byuu + xdelta). Emitted as a JSON
    /// `number` on the wasm wire, so override the default ts-rs `bigint` mapping.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, type = "number | null"))]
    pub target_size: Option<u64>,
    /// Embedded expected source CRC32 (byuu formats).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub source_crc32: Option<u32>,
    /// Embedded produced target CRC32 (byuu formats).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub target_crc32: Option<u32>,
    /// Embedded minimum required source size (xdelta). Emitted as a JSON
    /// `number` on the wasm wire, so override the default ts-rs `bigint` mapping.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, type = "number | null"))]
    pub minimum_source_size: Option<u64>,
    /// Record/window/command count when the format reports one. Emitted as a JSON
    /// `number` on the wasm wire, so override the default ts-rs `bigint` mapping.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, type = "number | null"))]
    pub record_count: Option<u64>,
    /// Expected input checksums parsed from the file name, keyed by algorithm.
    pub filename_checksums: BTreeMap<String, String>,
    /// Optional title lookup from the patch's expected source checksums.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub source_identification: Option<IdentifyLookupResult>,
    /// Whole-file checksum maps from the patch's normalized source endpoints. These exclude
    /// sizes, header CRCs, and per-block checksums, and preserve every endpoint variant.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub source_checksum_variants: Vec<BTreeMap<String, String>>,
    /// Expected exact input size parsed from the file name. Emitted as a JSON
    /// `number` on the wasm wire, so override the default ts-rs `bigint` mapping.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, type = "number | null"))]
    pub filename_size: Option<u64>,
    /// Libretro sidecar apply order, set only when matched against a known ROM in the same source.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub sidecar_order: Option<u32>,
    /// Folders and inner archives (with their extensions) between the source archive and this
    /// patch, outermost first. Excludes the source archive and the patch's own name.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub archive_path: Vec<String>,
    /// How many leading names, counting the source archive, lead to the archive holding this
    /// patch: 1 is the source archive. Absent for a bare patch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub archive_depth: Option<u32>,
    /// `true` when a registered handler accepted the leaf's metadata, so the host
    /// can use it without extracting it again. This is not full action-record validation.
    pub is_valid_patch: bool,
}

/// Internal carrier of the classified branch result before it is wrapped into a report.
struct IngestOutcome {
    kind: IngestKind,
    is_rom: bool,
    assets: Vec<IngestRomAsset>,
    patches: Vec<PatchDescriptor>,
}

struct IngestRequest<'a> {
    source: &'a Path,
    out_dir: &'a Path,
    raw_selections: Vec<String>,
    no_ignore: bool,
    no_nested_extract: bool,
    preserve_nested_formats: &'a [String],
    split_bin: Option<bool>,
    algorithms: &'a [String],
    /// Unpack into an output directory that already holds files.
    force: bool,
    context: &'a OperationContext,
}

struct IngestLeavesRequest<'a> {
    source: &'a Path,
    out_dir: &'a Path,
    raw_selections: &'a [String],
    kind_filter: ArchiveEntryKindFilter,
    no_ignore: bool,
    no_nested_extract: bool,
    preserve_nested_formats: &'a [String],
    split_bin: bool,
    interactive: bool,
    source_label: &'static str,
    context: &'a OperationContext,
}

/// Refuses to unpack into a directory that holds files. Extraction runs several passes over
/// `out_dir`. So a per-file collision check cannot tell this run's files from older ones. The
/// browser stages every ingest in a directory it owns. Only the native CLI therefore asks for
/// `--force`.
pub(super) fn ensure_ingest_output_free(out_dir: &Path, force: bool) -> Result<()> {
    if force || cfg!(target_arch = "wasm32") {
        return Ok(());
    }
    let occupied = fs::read_dir(out_dir).is_ok_and(|mut entries| entries.next().is_some());
    if occupied {
        return Err(RomWeaverError::Validation(format!(
            "output directory `{}` is not empty (pass --force to write into it)",
            out_dir.display()
        )));
    }
    Ok(())
}

const INGEST_DEFAULT_CHECKSUM_ALGORITHMS: [&str; 3] = ["crc32", "md5", "sha1"];

impl CliApp {
    /// The handler that unpacks `source` during ingest, or `None` for a file read in place.
    pub(super) fn ingest_unpack_handler(&self, source: &Path) -> Option<Arc<dyn ContainerHandler>> {
        // A `.dcp` is ZIP-shaped but is one patch, not an archive of payloads: it is described as a
        // single patch leaf instead of being unpacked into its `PATH.xdelta` entries.
        self.containers
            .probe(source)
            .filter(|handler| !handler.is_self_contained_rom(source))
            .filter(|_| !is_dcp_patch_name(&source.to_string_lossy()))
    }

    pub(super) fn run_ingest(&self, args: IngestCommand) -> AppRunOutcome {
        trace!(
            source = %args.input.display(),
            out_dir = %args.output.display(),
            selections = args.select.len(),
            sidecar_count = args.sidecar_names.len(),
            sidecar_only = args.sidecar_only,
            input_name = args.input_name.as_deref(),
            no_ignore = args.no_ignore,
            no_nested_extract = args.no_nested_extract,
            checksum_algorithms = args.checksum.len(),
            threads = %args.threading.threads,
            "starting ingest command"
        );
        let IngestCommand {
            input: source,
            output: out_dir,
            database,
            hack_links,
            select,
            sidecar_names,
            sidecar_only,
            input_name,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            checksum,
            force,
            threading: ThreadArgs { threads },
        } = args;
        if let Some(invalid) = preserve_nested_formats.iter().find(|name| {
            !self
                .containers
                .handlers()
                .iter()
                .any(|handler| handler.descriptor().matches_name(name))
        }) {
            return self.finish(
                "ingest",
                OperationReport::failed(
                    OperationFamily::Command,
                    Some("ingest".to_string()),
                    "validate",
                    format!("unknown preserved nested format `{invalid}`"),
                    None,
                )
                .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            );
        }
        for pack in &database {
            if let Some(report) = self.require_readable_file(
                OperationFamily::Command,
                Some("ingest".to_string()),
                pack,
                None,
            ) {
                return self.finish("ingest", report);
            }
        }
        let identify_database = match IdentifyDatabaseSet::load(
            &database,
            Some(identify_hack_links::HackLinkSource::new(hack_links, None)),
        ) {
            Ok(identify_database) => identify_database,
            Err(error) => {
                return self.finish(
                    "ingest",
                    OperationReport::failed_with_error(
                        OperationFamily::Command,
                        Some("ingest".to_string()),
                        "identify",
                        error,
                        None,
                    ),
                );
            }
        };
        let algorithms: Vec<String> = if checksum.is_empty() {
            INGEST_DEFAULT_CHECKSUM_ALGORITHMS
                .iter()
                .map(|algorithm| (*algorithm).to_string())
                .collect()
        } else {
            checksum
                .iter()
                .map(|algorithm| algorithm.to_ascii_lowercase())
                .collect()
        };
        // Hash ROM leaves during extraction so an extracted leaf carries checksums,
        // variants, and identity after one decode pass. Leaves without inline
        // checksums use one checksum read after extraction.
        let context = self
            .context(threads)
            .with_extract_checksum_algorithms(algorithms.clone())
            .with_extract_checksum_rom_only(true);
        let thread_execution = context.single_thread_execution();
        if sidecar_only {
            let matches = Self::match_libretro_sidecars(&source.to_string_lossy(), &sidecar_names);
            let mut report = OperationReport::succeeded(
                OperationFamily::Command,
                Some("ingest".to_string()),
                "ingest",
                format!(
                    "matched {} sidecar patch file(s) for `{}`",
                    matches.len(),
                    source.display()
                ),
                Some(100.0),
                thread_execution.clone(),
            );
            report.details = Some(json!({
                "sidecar_matches": matches
                    .iter()
                    .map(|(name, order)| json!({ "name": name, "order": order }))
                    .collect::<Vec<_>>()
            }));
            return self.finish("ingest", report);
        }
        if let Some(invalid) = algorithms.iter().find(|algorithm| {
            !supported_algorithms()
                .iter()
                .chain([&rom_weaver_checksum::DISC_ID_ALGORITHM])
                .any(|supported| supported.eq_ignore_ascii_case(algorithm))
        }) {
            return self.finish(
                "ingest",
                OperationReport::failed(
                    OperationFamily::Command,
                    Some("ingest".to_string()),
                    "validate",
                    unsupported_checksum_algorithm_message(invalid),
                    thread_execution,
                ),
            );
        }

        if let Some(report) = self.require_readable_file(
            OperationFamily::Command,
            Some("ingest".to_string()),
            &source,
            thread_execution.clone(),
        ) {
            return self.finish("ingest", report);
        }

        let report = match self.run_ingest_inner(
            IngestRequest {
                source: &source,
                out_dir: &out_dir,
                raw_selections: select,
                no_ignore,
                no_nested_extract,
                preserve_nested_formats: &preserve_nested_formats,
                split_bin,
                algorithms: &algorithms,
                force,
                context: &context,
            },
            input_name.as_deref(),
        ) {
            Ok(outcome) => match self.ingest_success_report(
                &source,
                outcome,
                thread_execution.clone(),
                identify_database.as_ref(),
            ) {
                Ok(report) => report,
                Err(error) => OperationReport::failed_with_error(
                    OperationFamily::Command,
                    Some("ingest".to_string()),
                    "identify",
                    error,
                    thread_execution,
                ),
            },
            Err(error) => OperationReport::failed_with_error(
                OperationFamily::Command,
                Some("ingest".to_string()),
                "ingest",
                error,
                thread_execution,
            ),
        };
        self.finish("ingest", report)
    }

    fn run_ingest_inner(
        &self,
        request: IngestRequest<'_>,
        input_name: Option<&str>,
    ) -> Result<IngestOutcome> {
        let IngestRequest {
            source,
            out_dir,
            raw_selections,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            algorithms,
            force,
            context,
        } = request;
        if !source.exists() {
            return Err(rom_weaver_core::input_not_found(source));
        }
        self.emit_running(
            OperationLabel {
                command: "ingest",
                family: OperationFamily::Command,
                format: None,
            },
            "ingest",
            format!("ingesting `{}`", source.display()),
            Some(0.0),
            context.single_thread_execution(),
        );

        // A matching handler means the source is an archive or single-payload codec: classify its
        // entries and extract. No handler means a bare file (cartridge ROM or loose patch) that is
        // classified by name and checksummed in place / described directly.
        if let Some(handler) = self.ingest_unpack_handler(source) {
            return self.ingest_container(
                handler.as_ref(),
                IngestRequest {
                    source,
                    out_dir,
                    raw_selections,
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin,
                    algorithms,
                    force,
                    context,
                },
            );
        }
        self.ingest_bare_source(source, input_name, algorithms, context)
    }
}
