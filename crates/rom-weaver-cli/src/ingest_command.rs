use rom_weaver_checksum::artifact_match::{ArtifactFingerprint, FingerprintComponent};
use rom_weaver_core::ComponentRole;

use super::identify_command::{IdentifyDatabaseSet, IdentifyStatus};
use super::selection_resolution::{SelectionExtract, SelectionResolutionOptions};
use super::*;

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

const INGEST_DEFAULT_CHECKSUM_ALGORITHMS: [&str; 3] = ["crc32", "md5", "sha1"];

impl CliApp {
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
            threads = %args.threads,
            "starting ingest command"
        );
        let IngestCommand {
            input: source,
            output: out_dir,
            database,
            select,
            sidecar_names,
            sidecar_only,
            input_name,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            checksum,
            threads,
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
                ),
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
        let identify_database = match IdentifyDatabaseSet::load(&database) {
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
            context,
        } = request;
        if !source.exists() {
            return Err(RomWeaverError::Validation(format!(
                "input path does not exist: `{}`",
                source.display()
            )));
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

        // A container handler matching means the source is an archive or single-payload codec:
        // classify its entries and extract. No handler means a bare file (cartridge ROM or loose patch) that
        // is classified by name and checksummed in place / described directly.
        // A `.dcp` is ZIP-shaped but is one patch, not an archive of payloads: describe it as a
        // single patch leaf instead of descending into its `PATH.xdelta` entries.
        let container = self
            .containers
            .probe(source)
            .filter(|handler| !handler.is_self_contained_rom(source))
            .filter(|_| !is_dcp_patch_name(&source.to_string_lossy()));
        if let Some(handler) = container {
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
                    context,
                },
            );
        }
        self.ingest_bare_source(source, input_name, algorithms, context)
    }

    fn ingest_container(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestRequest<'_>,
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
            context,
        } = request;
        // Stream the early identity/type manifest so the host can route the drop and render its card
        // immediately, exactly as `extract` does (best-effort, streaming-only).
        self.emit_probe_manifest(handler, source, false, !no_ignore, context);
        let entries = handler.list_entry_records(
            &ContainerProbeRequest {
                source: source.to_path_buf(),
                split_bin: false,
                parent: None,
            },
            context,
        )?;
        let (is_rom, summaries, _has_rom, has_patch) =
            Self::classify_container_entries(&entries, !no_ignore);
        trace!(
            source = %source.display(),
            format = handler.descriptor().name,
            is_rom,
            has_patch,
            entry_count = entries.len(),
            "classified ingest container"
        );

        let has_nested_containers = entries.iter().any(|entry| {
            rom_weaver_core::is_container_filter_passthrough_candidate_name(&entry.path)
                && !rom_weaver_core::is_rom_filter_candidate_name(&entry.path)
        });
        let has_nested_archives = has_nested_containers
            && entries.iter().any(|entry| {
                rom_weaver_core::is_container_filter_passthrough_candidate_name(&entry.path)
                    && !rom_weaver_core::is_rom_filter_candidate_name(&entry.path)
                    && !rom_weaver_core::is_stream_wrapped_payload_name(&entry.path)
            });
        // An archive holding other archives could pair its ROMs and patches across levels, so
        // nothing is dropped and nothing is asked: every ROM and patch at every level is kept.
        if has_nested_archives && raw_selections.is_empty() && !no_nested_extract {
            let resolved_split_bin =
                self.resolve_ingest_split_bin(handler, source, split_bin, context)?;
            let (assets, mut patches) = self.ingest_rom_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &[],
                    kind_filter: Self::archive_entry_kind_filter(true, true).with_containers(),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin: resolved_split_bin,
                    interactive: false,
                    source_label: "ingest input",
                    context,
                },
                algorithms,
                false,
                false,
            )?;
            if assets.is_empty() && patches.is_empty() {
                return Err(RomWeaverError::Validation(format!(
                    "`{}` holds no ROM or patch; rerun with --no-ignore if its files were skipped by default",
                    source.display()
                )));
            }
            // Sidecars MUST derive ordering from the top-level ROM name.
            if let Some(rom_hint) = summaries
                .iter()
                .find(|entry| entry.kind.as_deref() == Some("rom"))
                .map(|entry| Self::archive_entry_file_name(&entry.file_name).to_string())
            {
                for patch in &mut patches {
                    if patch.sidecar_order.is_none() {
                        patch.sidecar_order =
                            Self::entry_matches_libretro_sidecar(&rom_hint, &patch.file_name);
                    }
                }
            }
            trace!(
                source = %source.display(),
                asset_count = assets.len(),
                patch_count = patches.len(),
                "ingest kept every ROM and patch of an archive with nested archives"
            );
            // A patch-only weave of named patches uses terminal patch selection, so a manifest would
            // open a competing ROM sidecar dialog. Patches found by content classification are
            // announced together, as the mixed-archive route does.
            let classified_patches = !has_patch
                && patches.iter().any(|patch| {
                    rom_weaver_core::payload_name_needs_content_classification(&patch.leaf_path)
                });
            if !assets.is_empty() || classified_patches {
                self.emit_patch_manifest(source, &patches);
            }
            let kind = if assets.is_empty() {
                IngestKind::Patch
            } else {
                IngestKind::Rom
            };
            return Ok(IngestOutcome {
                kind,
                is_rom: !assets.is_empty(),
                assets,
                patches,
            });
        }

        if !is_rom {
            // Patch-only weave: describe every patch leaf, no ROM checksumming. An explicit `--select`
            // still pins specific leaves; interactive resolution stays driven by the global flag.
            let PatchLeafPass {
                patches,
                unnamed_leaves,
            } = self.ingest_patch_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &raw_selections,
                    kind_filter: Self::archive_entry_kind_filter(false, true),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin: false,
                    interactive: true,
                    source_label: "ingest patch input",
                    context,
                },
                None,
                true,
            )?;
            Self::remove_unreported_unnamed_leaves(
                out_dir,
                &unnamed_leaves,
                patches.iter().map(|patch| patch.leaf_path.clone()),
            );
            return Ok(IngestOutcome {
                kind: IngestKind::Patch,
                is_rom,
                assets: Vec::new(),
                patches,
            });
        }

        // Resolve split-bin only for the ROM branch: explicit arg wins; otherwise a multi-track CD
        // CHD prompts the host (per-track vs single BIN), defaulting to per-track split when the host
        // cannot be asked (matches the prior auto-split behavior). Resolved BEFORE the patch manifest
        // streams so the only mid-ingest host prompt (split choice) settles before the host opens the
        // patch dialog - the two single-modal prompts never overlap.
        let resolved_split_bin =
            self.resolve_ingest_split_bin(handler, source, split_bin, context)?;
        let has_unnamed_payloads = entries
            .iter()
            .any(|entry| rom_weaver_core::payload_name_needs_content_classification(&entry.path));
        // Hosts MUST see signature-classified and named patches together in their first manifest.
        let defer_patch_manifest = has_unnamed_payloads || has_nested_containers;
        // Nested containers MUST retain top-level selection and prompt-free descent.
        let classify_before_selection = has_unnamed_payloads && !has_nested_containers;
        // Sidecars MUST remain independent of ROM selection; derive ordering from ROM names.
        let mut named_pass_unnamed = Vec::new();
        let mut patches = if has_patch {
            // Unnamed entries sit beside the named patches under the kind filter, so the pass
            // would extract them before the ROM prompt and again in the ROM pass. Pinning the
            // named patches keeps those entries out of it; nested containers still need the
            // filter to descend.
            let patch_selections = if has_unnamed_payloads && !has_nested_containers {
                Self::named_patch_selections(&entries, !no_ignore)
            } else {
                Vec::new()
            };
            let rom_hint = summaries
                .iter()
                .find(|entry| entry.kind.as_deref() == Some("rom"))
                .map(|entry| Self::archive_entry_file_name(&entry.file_name).to_string());
            let PatchLeafPass {
                patches,
                unnamed_leaves,
            } = self.ingest_patch_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &patch_selections,
                    kind_filter: Self::archive_entry_kind_filter(false, true),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin: false,
                    interactive: false,
                    source_label: "ingest patch input",
                    context,
                },
                rom_hint.as_deref(),
                false,
            )?;
            // The unnamed entries extracted beside the named patches are dropped once the ROM
            // selection below settles; only the chosen ROMs and signature patches stay.
            named_pass_unnamed = unnamed_leaves;
            if !defer_patch_manifest {
                self.emit_patch_manifest(source, &patches);
            }
            patches
        } else {
            Vec::new()
        };
        let (assets, signature_patches) = match self.ingest_rom_leaves(
            handler,
            IngestLeavesRequest {
                source,
                out_dir,
                raw_selections: &raw_selections,
                kind_filter: Self::archive_entry_kind_filter(true, false),
                no_ignore,
                no_nested_extract,
                preserve_nested_formats,
                split_bin: resolved_split_bin,
                interactive: true,
                source_label: "ingest input",
                context,
            },
            algorithms,
            classify_before_selection,
            has_unnamed_payloads && has_nested_containers,
        ) {
            Ok(assets) => assets,
            Err(rom_error) => {
                // A cancelled or failed ROM pass must not leave the unnamed entries behind.
                Self::remove_unreported_unnamed_leaves(
                    out_dir,
                    &named_pass_unnamed,
                    patches.iter().map(|patch| patch.leaf_path.clone()),
                );
                if matches!(&rom_error, RomWeaverError::Cancelled)
                    || rom_error.code() == Some(rom_weaver_core::ERROR_CODE_SELECTION_CANCELLED)
                {
                    return Err(rom_error);
                }
                // Top-level classification can mistake nested patch-only archives for ROM archives.
                // Retry as patches before preserving the original ROM failure.
                if patches.is_empty() {
                    // The ROM selection must not filter nested patch leaves.
                    let retry = self
                        .ingest_patch_leaves(
                            handler,
                            IngestLeavesRequest {
                                source,
                                out_dir,
                                raw_selections: &[],
                                kind_filter: Self::archive_entry_kind_filter(false, true),
                                no_ignore,
                                no_nested_extract,
                                preserve_nested_formats,
                                split_bin: false,
                                interactive: false,
                                source_label: "ingest patch input",
                                context,
                            },
                            None,
                            true,
                        )
                        .ok();
                    if let Some(PatchLeafPass {
                        patches: retried,
                        unnamed_leaves,
                    }) = retry
                    {
                        Self::remove_unreported_unnamed_leaves(
                            out_dir,
                            &unnamed_leaves,
                            retried.iter().map(|patch| patch.leaf_path.clone()),
                        );
                        patches = retried;
                    }
                }
                if patches.is_empty() {
                    return Err(rom_error);
                }
                trace!(
                    source = %source.display(),
                    patch_count = patches.len(),
                    "ingest ROM branch found no ROM; re-routed nested weave as patch source"
                );
                // Patch-source selection uses the terminal descriptors. A sidecar manifest here
                // would open a competing ROM-sidecar dialog before that selection.
                return Ok(IngestOutcome {
                    kind: IngestKind::Patch,
                    is_rom: false,
                    assets: Vec::new(),
                    patches,
                });
            }
        };
        Self::remove_unreported_unnamed_leaves(
            out_dir,
            &named_pass_unnamed,
            patches
                .iter()
                .chain(&signature_patches)
                .map(|patch| patch.leaf_path.clone())
                .chain(assets.iter().map(|asset| asset.path.clone())),
        );
        if !signature_patches.is_empty() {
            let named_pass_ran = assets.is_empty() && patches.is_empty();
            if named_pass_ran {
                // The archive listing showed no patch, so the named-patch pass never ran; run it now
                // so a named patch beside an unnamed one is not dropped.
                let PatchLeafPass {
                    patches: found,
                    unnamed_leaves,
                } = self.ingest_patch_leaves(
                    handler,
                    IngestLeavesRequest {
                        source,
                        out_dir,
                        raw_selections: &[],
                        kind_filter: Self::archive_entry_kind_filter(false, true),
                        no_ignore,
                        no_nested_extract,
                        preserve_nested_formats,
                        split_bin: false,
                        interactive: false,
                        source_label: "ingest patch input",
                        context,
                    },
                    None,
                    false,
                )?;
                Self::remove_unreported_unnamed_leaves(
                    out_dir,
                    &unnamed_leaves,
                    found
                        .iter()
                        .chain(&signature_patches)
                        .map(|patch| patch.leaf_path.clone()),
                );
                patches = found;
            }
            patches.extend(signature_patches);
            if assets.is_empty() {
                trace!(
                    source = %source.display(),
                    patch_count = patches.len(),
                    "ingest ROM branch found only signature-classified patches; routing as patch source"
                );
                // A listing that names patches was a patch-only weave before content classification;
                // like that branch, it MUST NOT open a sidecar dialog that competes with patch selection.
                if defer_patch_manifest && !has_patch {
                    self.emit_patch_manifest(source, &patches);
                }
                return Ok(IngestOutcome {
                    kind: IngestKind::Patch,
                    is_rom: false,
                    assets,
                    patches,
                });
            }
        }
        if defer_patch_manifest {
            self.emit_patch_manifest(source, &patches);
        }
        Ok(IngestOutcome {
            kind: IngestKind::Rom,
            is_rom,
            assets,
            patches,
        })
    }

    /// Unnamed payloads MUST use reliable signatures; weak patch magic can match raw dumps.
    pub(super) fn is_patch_payload(&self, path: &Path) -> bool {
        let name = path.to_string_lossy();
        if is_patch_filter_candidate_name(&name) {
            return true;
        }
        if !rom_weaver_core::payload_name_needs_content_classification(&name) {
            return false;
        }
        let Some(handler) = self.patches.probe_signature(path) else {
            return false;
        };
        Self::is_reliable_unnamed_patch_format(path, handler.descriptor().name)
    }

    fn is_reliable_unnamed_patch_format(path: &Path, format: &str) -> bool {
        let reliable = !UNRELIABLE_EXTENSIONLESS_SIGNATURE_FORMATS
            .iter()
            .any(|unreliable| unreliable.eq_ignore_ascii_case(format));
        trace!(
            path = %path.display(),
            format,
            reliable,
            "unnamed payload matched a patch signature"
        );
        reliable
    }

    /// Resolve the ROM prompt for an archive holding unnamed entries, classifying them from bounded
    /// prefix reads so no ROM is extracted before the user chooses. Entries with a reliable patch
    /// signature are not ROM candidates, so the prompt never offers them; the caller MUST extract
    /// `patch_names` in a separate pass because ROM selection drops them. With
    /// `require_complete`, an unreadable unnamed entry yields
    /// [`SignatureResolution::NeedsExtractedClassification`] before any prompt.
    fn resolve_signature_patch_selection(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        options: SelectionResolutionOptions<'_>,
        require_complete: bool,
        context: &OperationContext,
    ) -> Result<SignatureResolution> {
        let entries = Self::list_selection_entries(handler, source, options.split_bin, context)?;
        let scan = self.scan_unnamed_entries(handler, source, &entries, options.split_bin, context);
        if require_complete && !scan.unread_names.is_empty() {
            debug!(
                source = %source.display(),
                unread_count = scan.unread_names.len(),
                "unnamed entries cannot be classified without extraction; deferring the ROM prompt"
            );
            return Ok(SignatureResolution::NeedsExtractedClassification);
        }
        if scan.patch_names.is_empty() {
            return Ok(SignatureResolution::NoSignaturePatches);
        }
        let patch_names = scan.patch_names;
        let candidates = entries
            .iter()
            .filter(|entry| !patch_names.contains(&normalize_archive_name(&entry.path)))
            .cloned()
            .collect::<Vec<_>>();
        trace!(
            source = %source.display(),
            entry_count = entries.len(),
            patch_count = patch_names.len(),
            "excluded signature-classified patches from ROM selection candidates"
        );
        let rom_selections =
            self.resolve_listed_payload_selections(&candidates, source, options)?;
        Ok(SignatureResolution::Selected(SignaturePatchSelection {
            rom_selections,
            patch_names,
        }))
    }

    /// Classify unnamed archive entries from a bounded prefix read without extracting. Entries the
    /// container cannot read stay unclassified, which keeps them as ROM candidates.
    fn scan_unnamed_entries(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        entries: &[ContainerListEntry],
        split_bin: bool,
        context: &OperationContext,
    ) -> UnnamedEntryScan {
        let unnamed = entries
            .iter()
            .filter(|entry| rom_weaver_core::payload_name_needs_content_classification(&entry.path))
            .map(|entry| normalize_archive_name(&entry.path))
            .filter(|name| !name.is_empty())
            .collect::<Vec<_>>();
        if unnamed.is_empty() {
            return UnnamedEntryScan {
                patch_names: Vec::new(),
                unread_names: Vec::new(),
            };
        }
        let prefixes = match handler.read_entry_prefixes(
            &ContainerProbeRequest {
                source: source.to_path_buf(),
                split_bin,
                parent: None,
            },
            &unnamed,
            rom_weaver_patches::SIGNATURE_PREFIX_LEN,
            context,
        ) {
            Ok(prefixes) => prefixes,
            Err(error) => {
                debug!(
                    source = %source.display(),
                    error = %error,
                    "could not read unnamed entry prefixes; leaving them as ROM candidates"
                );
                BTreeMap::new()
            }
        };
        let (read, unread_names): (Vec<_>, Vec<_>) = unnamed
            .into_iter()
            .partition(|name| prefixes.contains_key(name));
        let patch_names = read
            .into_iter()
            .filter(|name| {
                let path = Path::new(name);
                prefixes
                    .get(name)
                    .and_then(|prefix| self.patches.probe_signature_prefix(path, prefix))
                    .is_some_and(|patch| {
                        Self::is_reliable_unnamed_patch_format(path, patch.descriptor().name)
                    })
            })
            .collect::<Vec<_>>();
        trace!(
            source = %source.display(),
            patch_count = patch_names.len(),
            unread_count = unread_names.len(),
            "scanned unnamed entry prefixes"
        );
        UnnamedEntryScan {
            patch_names,
            unread_names,
        }
    }

    /// Ingest a bare `.cue`/`.gdi` sheet with its referenced track files sitting
    /// beside it: the sheet plus each existing referenced file become one disc
    /// group, checksummed in place, so the disc-group identify lookup can
    /// fingerprint the raw dump exactly like an extracted one. Returns `None`
    /// when the sheet parses but references no existing files.
    fn ingest_bare_disc_sheet(
        &self,
        source: &Path,
        algorithms: &[String],
        context: &OperationContext,
    ) -> Result<Option<IngestOutcome>> {
        let Some(kind) = rom_weaver_core::detect_disc_sheet(source) else {
            return Ok(None);
        };
        let Ok(refs) = rom_weaver_core::enumerate_disc_sheet_refs(source) else {
            return Ok(None);
        };
        let sheet_dir = source.parent().unwrap_or_else(|| Path::new("."));
        let sheet_text = fs::read_to_string(source).unwrap_or_default();
        let group_id = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let mut assets = Vec::new();
        for (order, reference) in refs.referenced_files.iter().enumerate() {
            let track_path = sheet_dir.join(reference);
            if !track_path.is_file() {
                continue;
            }
            let canonical = fs::canonicalize(&track_path).unwrap_or(track_path);
            let identity = rom_weaver_checksum::detect_rom_identity_for_path(&canonical);
            let asset = IngestRomAsset {
                path: Self::normalize_emitted_path_string(&canonical.to_string_lossy()),
                file_name: canonical
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                size_bytes: fs::metadata(&canonical)?.len(),
                kind: Self::infer_emitted_file_kind(&canonical).map(str::to_string),
                checksums: BTreeMap::new(),
                checksum_variants: Vec::new(),
                identification: None,
                platform: identity.platform.map(str::to_string),
                disc_format: identity
                    .disc_format
                    .map(|medium| medium.label().to_string()),
                ra_hash: None,
                recommended_format: None,
                chd_create_mode: None,
                disc_group_id: Some(group_id.clone()),
                track_number: Some(order as u32 + 1),
                track_checksums: Vec::new(),
                cue_text: None,
                gdi_text: None,
                extract_time_ms: None,
                copied_in_place: true,
                checksum_ms: None,
            };
            assets.push(self.fill_asset_checksums(asset, &canonical, algorithms, context)?);
        }
        if assets.is_empty() {
            return Ok(None);
        }
        let canonical_sheet = fs::canonicalize(source).unwrap_or_else(|_| source.to_path_buf());
        // The sheet itself is a text sidecar, never hashed - matching the extract
        // paths, which skip sheets in their post-extract checksum pass.
        let sheet_asset = IngestRomAsset {
            path: Self::normalize_emitted_path_string(&canonical_sheet.to_string_lossy()),
            file_name: group_id.clone(),
            size_bytes: fs::metadata(source)?.len(),
            kind: Self::infer_emitted_file_kind(&canonical_sheet).map(str::to_string),
            checksums: BTreeMap::new(),
            checksum_variants: Vec::new(),
            identification: None,
            platform: None,
            disc_format: None,
            ra_hash: None,
            recommended_format: None,
            chd_create_mode: None,
            disc_group_id: Some(group_id),
            track_number: None,
            track_checksums: Vec::new(),
            cue_text: matches!(kind, rom_weaver_core::DiscSheetKind::Cue)
                .then(|| sheet_text.clone()),
            gdi_text: matches!(kind, rom_weaver_core::DiscSheetKind::Gdi)
                .then(|| sheet_text.clone()),
            extract_time_ms: None,
            copied_in_place: true,
            checksum_ms: None,
        };
        let mut all_assets = vec![sheet_asset];
        all_assets.append(&mut assets);
        Ok(Some(IngestOutcome {
            kind: IngestKind::Rom,
            is_rom: true,
            assets: all_assets,
            patches: Vec::new(),
        }))
    }

    /// The CHD create mode native `chd` auto-inference picks for a loose disc/raw image at `path`.
    /// An Xbox XISO is not storable as CHD, so it carries no verdict.
    pub(super) fn chd_create_mode_for_path(path: &Path) -> Option<&'static str> {
        if rom_weaver_checksum::detect_rom_identity_for_path(path).platform
            == Some(rom_weaver_checksum::platform_detection::platform::XBOX)
        {
            tracing::trace!(path = %path.display(), "no chd create mode for an Xbox XISO");
            return None;
        }
        rom_weaver_containers::chd::ChdContainerHandler.infer_auto_create_mode_label(path)
    }

    fn ingest_bare_source(
        &self,
        source: &Path,
        input_name: Option<&str>,
        algorithms: &[String],
        context: &OperationContext,
    ) -> Result<IngestOutcome> {
        if let Some(outcome) = self.ingest_bare_disc_sheet(source, algorithms, context)? {
            return Ok(outcome);
        }
        if self.is_patch_payload(source) {
            let descriptor = self.build_patch_descriptor(source, input_name, None, context)?;
            return Ok(IngestOutcome {
                kind: IngestKind::Patch,
                is_rom: false,
                assets: Vec::new(),
                patches: vec![descriptor],
            });
        }
        // Bare ROM: checksum the source bytes in a single pass - no extraction, no copy.
        // Resolve identity up front (bounded prefix read, no decode) so the recommended container is
        // known before the hash rather than after it: a bare multi-GB disc image otherwise leaves the
        // host guessing its output format for the entire checksum pass.
        let identity = rom_weaver_checksum::detect_rom_identity_for_path(source);
        let recommended_format = Self::rom_specific_recommended_format(
            self.containers
                .recommend_compress_format(source)
                .format_name,
        );
        let chd_create_mode = Self::chd_create_mode_for_path(source);
        self.emit_bare_identity_manifest(source, &identity, recommended_format, chd_create_mode);
        let canonical = fs::canonicalize(source).unwrap_or_else(|_| source.to_path_buf());
        let file_name = canonical
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let asset = IngestRomAsset {
            path: Self::normalize_emitted_path_string(&canonical.to_string_lossy()),
            file_name,
            size_bytes: fs::metadata(source)?.len(),
            kind: Self::infer_emitted_file_kind(&canonical).map(str::to_string),
            checksums: BTreeMap::new(),
            checksum_variants: Vec::new(),
            identification: None,
            platform: identity.platform.map(str::to_string),
            disc_format: identity
                .disc_format
                .map(|medium| medium.label().to_string()),
            ra_hash: None,
            recommended_format: recommended_format.map(str::to_string),
            chd_create_mode: chd_create_mode.map(str::to_string),
            disc_group_id: None,
            track_number: None,
            track_checksums: Vec::new(),
            cue_text: None,
            gdi_text: None,
            extract_time_ms: None,
            copied_in_place: true,
            checksum_ms: None,
        };
        let asset = self.fill_asset_checksums(asset, source, algorithms, context)?;
        Ok(IngestOutcome {
            kind: IngestKind::Rom,
            is_rom: true,
            assets: vec![asset],
            patches: Vec::new(),
        })
    }

    fn ingest_rom_leaves(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestLeavesRequest<'_>,
        algorithms: &[String],
        classify_before_selection: bool,
        sniff_unnamed_before_prompt: bool,
    ) -> Result<(Vec<IngestRomAsset>, Vec<PatchDescriptor>)> {
        let IngestLeavesRequest {
            source,
            out_dir,
            raw_selections,
            kind_filter,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            interactive,
            source_label,
            context,
        } = request;
        let prompt_ready =
            interactive && self.interactive_selection_enabled && raw_selections.is_empty();
        // Unnamed entries are classified from their headers without extracting, so the ROM prompt
        // runs first and only the chosen ROMs (plus patches) are extracted. When the container
        // cannot read an unnamed entry's prefix, the leaves are classified after extraction instead
        // and the unselected ones are deleted again.
        let mut select_classified_leaves = false;
        let mut signature_selection = None;
        if prompt_ready && (classify_before_selection || sniff_unnamed_before_prompt) {
            match self.resolve_signature_patch_selection(
                handler,
                source,
                SelectionResolutionOptions {
                    kind_filter,
                    split_bin,
                    ignore_common_files: !no_ignore,
                    source_label,
                },
                classify_before_selection,
                context,
            )? {
                SignatureResolution::Selected(selection) => signature_selection = Some(selection),
                SignatureResolution::NoSignaturePatches => {}
                SignatureResolution::NeedsExtractedClassification => {
                    select_classified_leaves = true;
                }
            }
        }
        trace!(
            source = %source.display(),
            classify_before_selection,
            select_classified_leaves,
            signature_patches = signature_selection
                .as_ref()
                .map_or(0, |selection| selection.patch_names.len()),
            "resolved ingest ROM selection strategy"
        );
        let rom_selections = signature_selection
            .as_ref()
            .map_or(raw_selections, |selection| &selection.rom_selections);
        let mut leaves = self.ingest_extract_leaves(
            handler,
            IngestLeavesRequest {
                source,
                out_dir,
                raw_selections: rom_selections,
                kind_filter,
                no_ignore,
                no_nested_extract,
                preserve_nested_formats,
                split_bin,
                interactive: interactive
                    && !select_classified_leaves
                    && signature_selection.is_none(),
                source_label,
                context,
            },
        )?;
        if let Some(selection) =
            signature_selection.filter(|selection| !selection.patch_names.is_empty())
        {
            let patch_leaves = self.ingest_extract_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &selection.patch_names,
                    kind_filter: Self::archive_entry_kind_filter(false, true),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin,
                    interactive: false,
                    source_label,
                    context,
                },
            )?;
            let known = leaves
                .iter()
                .filter_map(|leaf| leaf.get("path").and_then(Value::as_str))
                .map(str::to_string)
                .collect::<HashSet<_>>();
            let before = leaves.len();
            leaves.extend(patch_leaves.into_iter().filter(|leaf| {
                leaf.get("path")
                    .and_then(Value::as_str)
                    .is_some_and(|path| !known.contains(path))
            }));
            trace!(
                source = %source.display(),
                patch_leaf_count = leaves.len() - before,
                "added signature-classified patch leaves beside the selected ROMs"
            );
        }
        if select_classified_leaves {
            let selection_root = Self::normalized_emitted_path_key(out_dir);
            let selection_name = |path: &str| {
                normalize_archive_name(
                    &Path::new(path)
                        .strip_prefix(&selection_root)
                        .unwrap_or(Path::new(path))
                        .to_string_lossy(),
                )
            };
            let entries = leaves
                .iter()
                .filter_map(|leaf| {
                    let path = leaf.get("path")?.as_str()?;
                    (!self.is_patch_payload(Path::new(path))).then(|| ContainerListEntry {
                        path: selection_name(path),
                        size: leaf.get("size_bytes").and_then(Value::as_u64),
                    })
                })
                .collect::<Vec<_>>();
            trace!(
                source = %source.display(),
                leaf_count = leaves.len(),
                rom_count = entries.len(),
                "classifying ingest leaves before ROM selection"
            );
            let selections = match self.resolve_listed_payload_selections(
                &entries,
                source,
                SelectionResolutionOptions {
                    kind_filter,
                    split_bin,
                    ignore_common_files: !no_ignore,
                    source_label,
                },
            ) {
                Ok(selections) => selections,
                Err(error) => {
                    // A cancelled prompt aborts the ingest, so the ROMs extracted for
                    // classification must not linger in the output directory.
                    let (_, rom_leaves): (Vec<_>, Vec<_>) =
                        leaves.iter().cloned().partition(|leaf| {
                            leaf.get("path")
                                .and_then(Value::as_str)
                                .is_some_and(|path| self.is_patch_payload(Path::new(path)))
                        });
                    Self::remove_unselected_leaves(out_dir, &rom_leaves, &[]);
                    return Err(error);
                }
            };
            if !selections.is_empty() {
                let selected = selections.into_iter().collect::<HashSet<_>>();
                let (kept, dropped): (Vec<_>, Vec<_>) =
                    std::mem::take(&mut leaves).into_iter().partition(|leaf| {
                        leaf.get("path")
                            .and_then(Value::as_str)
                            .is_some_and(|path| {
                                self.is_patch_payload(Path::new(path))
                                    || selected.contains(&selection_name(path))
                            })
                    });
                leaves = kept;
                Self::remove_unselected_leaves(out_dir, &dropped, &leaves);
            }
        }
        let mut assets = Vec::with_capacity(leaves.len());
        let mut signature_patches = Vec::new();
        for leaf in &leaves {
            let Some(map) = leaf.as_object() else {
                continue;
            };
            let Some(path) = map.get("path").and_then(Value::as_str) else {
                continue;
            };
            // Unnamed leaves MUST use patch signatures; other bytes remain raw ROM candidates.
            if self.is_patch_payload(Path::new(path)) {
                trace!(leaf = path, "ingest leaf classified as a patch");
                signature_patches.push(self.build_patch_descriptor(
                    Path::new(path),
                    None,
                    None,
                    context,
                )?);
                continue;
            }
            let mut asset = IngestRomAsset {
                path: path.to_string(),
                file_name: map
                    .get("file_name")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                size_bytes: map.get("size_bytes").and_then(Value::as_u64).unwrap_or(0),
                kind: map.get("kind").and_then(Value::as_str).map(str::to_string),
                checksums: BTreeMap::new(),
                checksum_variants: Vec::new(),
                identification: None,
                platform: map
                    .get("platform")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                disc_format: map
                    .get("disc_format")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                ra_hash: None,
                recommended_format: None,
                chd_create_mode: None,
                disc_group_id: map
                    .get("disc_group_id")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                track_number: map
                    .get("track_number")
                    .and_then(Value::as_u64)
                    .map(|value| value as u32),
                track_checksums: map
                    .get("track_checksums")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default(),
                cue_text: map
                    .get("cue_text")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                gdi_text: map
                    .get("gdi_text")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                extract_time_ms: map
                    .get("extract_time_ms")
                    .and_then(Value::as_u64)
                    .map(|value| value as u32),
                copied_in_place: false,
                checksum_ms: None,
            };
            // Reuse the checksums the extract already streamed for this leaf instead of re-reading it.
            // libarchive emits the full variant set (`checksum_variants`); the single-payload
            // codecs (CHD/RVZ/Z3DS) emit only raw `checksums`, so synthesize the single "raw"
            // variant row the `checksum` command produces - no header transforms apply to the
            // decoded payload, so that row is byte-identical to a re-read.
            let inline_variants = map
                .get("checksum_variants")
                .and_then(Value::as_array)
                .filter(|rows| !rows.is_empty());
            let inline_checksums = map
                .get("checksums")
                .and_then(|value| {
                    serde_json::from_value::<BTreeMap<String, String>>(value.clone()).ok()
                })
                .filter(|checksums| !checksums.is_empty());
            let asset = if let Some(checksums) = inline_checksums {
                asset.checksum_variants = match inline_variants {
                    Some(variants) => variants.clone(),
                    None => vec![json!({
                        "id": "raw",
                        "label": "Raw",
                        "checksums": checksums.clone(),
                        "applyCompatibility": {},
                        "transforms": {},
                    })],
                };
                asset.checksums = checksums;
                asset
            } else if Self::is_disc_sheet_file_name(&asset.file_name) {
                // A `.cue`/`.gdi` sheet is a text sidecar, not ROM data - never hashed (the rom-only
                // extract and the webapp both skip sheets). Leaving it unhashed avoids re-reading it, so
                // a disc extract (track reused inline + sheet skipped) does NO post-extract checksum pass.
                asset
            } else {
                self.fill_asset_checksums(asset, Path::new(path), algorithms, context)?
            };
            assets.push(asset);
        }
        Ok((assets, signature_patches))
    }

    /// Delete ROM leaves that were extracted only to be classified and were then not selected, so
    /// nothing unselected remains in `out_dir`. Only files strictly inside `out_dir` and absent from
    /// `kept` are removed; directories left empty by the removal are pruned up to (never including)
    /// `out_dir`.
    pub(super) fn remove_unselected_leaves(out_dir: &Path, dropped: &[Value], kept: &[Value]) {
        let root = PathBuf::from(Self::normalized_emitted_path_key(out_dir));
        let kept_paths = kept
            .iter()
            .filter_map(|leaf| leaf.get("path").and_then(Value::as_str))
            .map(Self::normalize_emitted_path_string)
            .collect::<HashSet<_>>();
        for path in dropped
            .iter()
            .filter_map(|leaf| leaf.get("path").and_then(Value::as_str))
        {
            let candidate = Path::new(path);
            let inside_root = candidate.strip_prefix(&root).is_ok_and(|relative| {
                !relative.as_os_str().is_empty()
                    && relative
                        .components()
                        .all(|component| matches!(component, std::path::Component::Normal(_)))
            });
            if !inside_root || kept_paths.contains(&Self::normalize_emitted_path_string(path)) {
                debug!(
                    path,
                    inside_root, "keeping unselected leaf outside the removable set"
                );
                continue;
            }
            match fs::remove_file(candidate) {
                Ok(()) => trace!(path, "removed unselected extracted ROM"),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => {
                    debug!(path, error = %error, "could not remove unselected extracted ROM");
                    continue;
                }
            }
            let mut parent = candidate.parent();
            while let Some(dir) = parent.filter(|dir| *dir != root && dir.starts_with(&root)) {
                // `remove_dir` only succeeds on an empty directory.
                if fs::remove_dir(dir).is_err() {
                    break;
                }
                trace!(dir = %dir.display(), "removed empty directory left by an unselected ROM");
                parent = dir.parent();
            }
        }
    }

    fn ingest_patch_leaves(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestLeavesRequest<'_>,
        rom_hint: Option<&str>,
        include_signature_patches: bool,
    ) -> Result<PatchLeafPass> {
        let IngestLeavesRequest {
            source,
            out_dir,
            raw_selections,
            kind_filter,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            interactive,
            source_label,
            context,
        } = request;
        let leaves = self.ingest_extract_leaves(
            handler,
            IngestLeavesRequest {
                source,
                out_dir,
                raw_selections,
                kind_filter,
                no_ignore,
                no_nested_extract,
                preserve_nested_formats,
                split_bin,
                interactive,
                source_label,
                context,
            },
        )?;
        let mut patches = Vec::new();
        let mut unnamed_leaves = Vec::new();
        for leaf in &leaves {
            let Some(path) = leaf
                .as_object()
                .and_then(|map| map.get("path"))
                .and_then(Value::as_str)
            else {
                continue;
            };
            let leaf_path = Path::new(path);
            // Mixed enumeration MUST leave unnamed patches to the ROM pass, avoiding duplicate copies.
            // Checked first so those unnamed leaves are not signature-sniffed twice.
            let skipped = if !include_signature_patches && !is_patch_filter_candidate_name(path) {
                true
            } else {
                !self.is_patch_payload(leaf_path)
            };
            if skipped {
                // The kind filter extracts unnamed entries beside named patches before any ROM
                // prompt. They are not reported here, so the caller deletes the ones it does not keep.
                if rom_weaver_core::payload_name_needs_content_classification(path) {
                    unnamed_leaves.push(leaf.clone());
                }
                continue;
            }
            patches.push(self.build_patch_descriptor(leaf_path, None, rom_hint, context)?);
        }
        Ok(PatchLeafPass {
            patches,
            unnamed_leaves,
        })
    }

    /// Entry names of the extension-named patches, to pin the named-patch pass to exactly those.
    /// Empty (no pinning) when there are none or a name holds selection-pattern characters that
    /// would match other entries.
    fn named_patch_selections(
        entries: &[ContainerListEntry],
        ignore_common_files: bool,
    ) -> Vec<String> {
        let filter = Self::archive_entry_kind_filter(false, true);
        // An explicit selection turns the container's default ignore rules off, so apply them here.
        let names = entries
            .iter()
            .filter(|entry| {
                filter.classify_name(&entry.path) == rom_weaver_core::KindFilterNameMatch::Payload
                    && !(ignore_common_files
                        && rom_weaver_core::should_ignore_common_container_file(&entry.path))
            })
            .map(|entry| entry.path.clone())
            .collect::<Vec<_>>();
        if names.iter().any(|name| name.contains(['*', '?', '['])) {
            trace!("named patch entries hold selection-pattern characters; not pinning them");
            return Vec::new();
        }
        names
    }

    /// Delete the unnamed leaves a patch pass extracted but never reported, once the ROM selection
    /// is resolved. Leaves the caller kept (selected ROMs, signature patches, patches) stay;
    /// everything else would be an unselected ROM left in `out_dir`.
    fn remove_unreported_unnamed_leaves(
        out_dir: &Path,
        unnamed_leaves: &[Value],
        kept_paths: impl IntoIterator<Item = String>,
    ) {
        if unnamed_leaves.is_empty() {
            return;
        }
        let kept = kept_paths
            .into_iter()
            .map(|path| json!({ "path": path }))
            .collect::<Vec<_>>();
        Self::remove_unselected_leaves(out_dir, unnamed_leaves, &kept);
    }

    /// Extract `source` (and any nested containers) to `out_dir`, returning the bottom/leaf
    /// `emitted_files` detail objects. Shares the exact selection-resolution and nested-leaf
    /// assembly the `extract` command uses.
    fn ingest_extract_leaves(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestLeavesRequest<'_>,
    ) -> Result<Vec<Value>> {
        let IngestLeavesRequest {
            source,
            out_dir,
            raw_selections,
            kind_filter,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            interactive,
            source_label,
            context,
        } = request;
        // The sidecar-patch sub-pass runs non-interactively: empty `raw_selections` then extract every
        // patch leaf rather than resolving/prompting a payload choice. The ROM pass keeps interactive
        // resolution (keep-one disambiguation).
        let selections = if interactive {
            self.resolved_extract_selections(
                handler,
                source,
                raw_selections.to_vec(),
                SelectionResolutionOptions {
                    kind_filter,
                    split_bin,
                    ignore_common_files: !no_ignore,
                    source_label,
                },
                context,
            )?
        } else {
            raw_selections.to_vec()
        };
        self.emit_running(
            OperationLabel {
                command: "ingest",
                family: OperationFamily::Container,
                format: Some(handler.descriptor().name),
            },
            "extract",
            format!("extracting `{}`", source.display()),
            None,
            Some(context.plan_threads(handler.capabilities().extract_threads)),
        );
        let started = std::time::Instant::now();
        let report = self.extract_with_selection_fallback(
            handler,
            source,
            SelectionExtract {
                out_dir,
                selections: &selections,
                kind_filter,
                split_bin,
                ignore_common_files: !no_ignore,
                overwrite: true,
                source_label,
                allow_multi_select: true,
                parent: None,
            },
            context,
        )?;
        if report.status != OperationStatus::Succeeded {
            return Err(RomWeaverError::Validation(report.label));
        }
        let elapsed_ms = started.elapsed().as_millis().min(u32::MAX as u128) as u32;
        let (leaves, _nested_count) = self.assemble_extracted_leaves(
            crate::extract_command::AssembleExtractedLeavesInputs {
                format_name: handler.descriptor().name,
                source,
                out_dir,
                primary_report: &report,
                primary_extract_elapsed_ms: elapsed_ms,
                kind_filter,
                ignore_common_files: !no_ignore,
                overwrite: true,
                no_nested_extract,
                preserve_nested_formats,
                discard_consumed_nfs_companions: true,
                require_decodable_nfs: true,
                context,
            },
        )?;
        Ok(leaves)
    }

    /// Resolve whether a CHD CD extracts per-track split BINs. An explicit `requested` value wins.
    /// Otherwise, when the source is a multi-track CD CHD that offers the choice (merged → one BIN,
    /// split → many), prompt the host (single vs per-track); default to per-track split when the host
    /// declines or cannot be asked (matches the prior auto-split behavior). Non-eligible sources
    /// (non-CHD, single-track, GD-ROM, DVD) never split.
    fn resolve_ingest_split_bin(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        requested: Option<bool>,
        context: &OperationContext,
    ) -> Result<bool> {
        if let Some(value) = requested {
            return Ok(value);
        }
        if !handler.descriptor().matches_name("chd") {
            return Ok(false);
        }
        let bin_count = |split_bin: bool| -> usize {
            handler
                .list_entry_records(
                    &ContainerProbeRequest {
                        source: source.to_path_buf(),
                        split_bin,
                        parent: None,
                    },
                    context,
                )
                .map(|entries| {
                    entries
                        .iter()
                        .filter(|entry| entry.path.to_ascii_lowercase().ends_with(".bin"))
                        .count()
                })
                .unwrap_or(0)
        };
        // Merged-single vs split-many is only a real choice for a uniform multi-track CD.
        if !(bin_count(false) == 1 && bin_count(true) > 1) {
            return Ok(false);
        }
        let candidates = vec![
            PromptCandidate {
                value: "merged".to_string(),
                label: "Single .bin file (one combined track)".to_string(),
                size: None,
            },
            PromptCandidate {
                value: "split".to_string(),
                label: "Split into per-track .bin files".to_string(),
                size: None,
            },
        ];
        let heading = format!(
            "`{}` is a multi-track CD image. How should its tracks be extracted?",
            source.display()
        );
        // Host declined / non-interactive keeps the prior per-track auto-split (only "merged" opts out).
        Ok(self.prompt_for_selection(&heading, &candidates)? != Some(0))
    }

    /// Fill the asset's checksums, variants, and identity through the shared checksum path.
    fn fill_asset_checksums(
        &self,
        mut asset: IngestRomAsset,
        hash_path: &Path,
        algorithms: &[String],
        context: &OperationContext,
    ) -> Result<IngestRomAsset> {
        let request = ChecksumRequest {
            source: hash_path.to_path_buf(),
            algorithms: algorithms.to_vec(),
            start: None,
            length: None,
        };
        let thread_execution = Some(Self::checksum_variant_execution(
            context,
            algorithms.len(),
            fs::metadata(hash_path)?.len(),
        ));
        let file_name = asset.file_name.clone();
        let hash_started = std::time::SystemTime::now();
        let report = self.run_checksum_variants_with_progress(
            &request,
            context,
            "ingest",
            "checksum",
            None,
            &mut |progress| {
                self.emit_running(
                    OperationLabel {
                        command: "ingest",
                        family: OperationFamily::Checksum,
                        format: Some(self.checksum.name()),
                    },
                    "checksum",
                    format!("checksumming `{file_name}`"),
                    Some(progress.percent()),
                    thread_execution.clone(),
                );
            },
        )?;
        // Record the hashing wall time from Rust so the host shows a real checksum duration (a bare ROM
        // is checksummed in place; an extracted leaf folds this into its extract timing instead).
        asset.checksum_ms = hash_started
            .elapsed()
            .ok()
            .map(|elapsed| elapsed.as_millis().min(u128::from(u32::MAX)) as u32);
        if let Some(details) = report.details.as_ref().and_then(Value::as_object) {
            if let Some(checksums) = details.get("checksums").and_then(|value| {
                serde_json::from_value::<BTreeMap<String, String>>(value.clone()).ok()
            }) {
                asset.checksums = checksums;
            }
            if let Some(variants) = details.get("checksum_variants").and_then(Value::as_array) {
                asset.checksum_variants = variants.clone();
            }
            if asset.platform.is_none() {
                asset.platform = details
                    .get("platform")
                    .and_then(Value::as_str)
                    .map(str::to_string);
            }
            asset.ra_hash = details
                .get("ra_hash")
                .and_then(Value::as_str)
                .map(str::to_string);
            if asset.disc_format.is_none() {
                asset.disc_format = details
                    .get("disc_format")
                    .and_then(Value::as_str)
                    .map(str::to_string);
            }
        }
        Ok(asset)
    }

    /// Aggregate one patch's consolidated descriptor: format + embedded metadata (`handler.parse`),
    /// file-name requirements (`parse_filename_requirements`), and libretro sidecar order.
    /// `original_name` replaces the leaf's own name for the file-name requirements when the host
    /// staged the patch under another name.
    pub(super) fn build_patch_descriptor(
        &self,
        leaf_path: &Path,
        original_name: Option<&str>,
        rom_hint: Option<&str>,
        context: &OperationContext,
    ) -> Result<PatchDescriptor> {
        let canonical = fs::canonicalize(leaf_path).unwrap_or_else(|_| leaf_path.to_path_buf());
        let file_name = canonical
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        if let Some(original_name) = original_name {
            trace!(
                staged_name = %file_name,
                original_name,
                "reading patch file-name requirements from the original name"
            );
        }
        let requirements = parse_filename_requirements(original_name.unwrap_or(&file_name));
        let sidecar_order =
            rom_hint.and_then(|rom| Self::entry_matches_libretro_sidecar(rom, &file_name));

        let size_bytes = fs::metadata(&canonical)
            .or_else(|_| fs::metadata(leaf_path))
            .map(|metadata| metadata.len())
            .unwrap_or(0);
        let mut descriptor = PatchDescriptor {
            leaf_path: Self::normalize_emitted_path_string(&canonical.to_string_lossy()),
            file_name: file_name.clone(),
            size_bytes,
            format: Self::patch_format_from_extension(&canonical),
            patch_crc32: None,
            source_size: None,
            target_size: None,
            source_crc32: None,
            target_crc32: None,
            minimum_source_size: None,
            record_count: None,
            filename_checksums: requirements.checksums,
            source_identification: None,
            source_checksum_variants: Vec::new(),
            filename_size: requirements.size,
            sidecar_order,
            is_valid_patch: false,
        };

        let Some(handler) = self.patches.probe(leaf_path) else {
            // Unsupported/unknown patch: keep the file-name-derived requirements and the extension
            // format so the host can still surface it; no embedded metadata to read, not a valid patch.
            return Ok(descriptor);
        };
        // Metadata probing can skip action records, so success is not full patch validation.
        // Keep metadata failures in the manifest as invalid entries without aborting ingest.
        let report = match handler.describe_metadata(leaf_path, context) {
            Ok(report) => {
                descriptor.is_valid_patch = true;
                Self::attach_patch_probe_details(report)
            }
            Err(error) => {
                trace!(
                    leaf = %leaf_path.display(),
                    %error,
                    "patch leaf recognized by handler but failed to describe; marking invalid"
                );
                return Ok(descriptor);
            }
        };
        if let Some(patch) = report
            .details
            .as_ref()
            .and_then(Value::as_object)
            .and_then(|map| map.get("patch"))
            .and_then(Value::as_object)
        {
            descriptor.source_checksum_variants =
                Self::source_checksum_variants(patch.get("endpoints"));
            if let Some(format) = patch.get("format").and_then(Value::as_str) {
                descriptor.format = format.to_string();
            } else if let Some(format) = report.format.clone() {
                descriptor.format = format;
            }
            descriptor.patch_crc32 = patch.get("patch_crc32").and_then(Self::json_u32);
            descriptor.source_size = patch.get("source_size").and_then(Value::as_u64);
            descriptor.target_size = patch.get("target_size").and_then(Value::as_u64);
            descriptor.source_crc32 = patch.get("source_crc32").and_then(Self::json_u32);
            descriptor.target_crc32 = patch.get("target_crc32").and_then(Self::json_u32);
            descriptor.minimum_source_size =
                patch.get("minimum_source_size").and_then(Value::as_u64);
            descriptor.record_count = patch.get("record_count").and_then(Value::as_u64);
        } else if let Some(format) = report.format.clone() {
            descriptor.format = format;
        }
        Ok(descriptor)
    }

    fn json_u32(value: &Value) -> Option<u32> {
        value.as_u64().and_then(|number| u32::try_from(number).ok())
    }

    fn source_checksum_variants(value: Option<&Value>) -> Vec<BTreeMap<String, String>> {
        let Some(endpoints) = value.and_then(Value::as_array) else {
            return Vec::new();
        };
        let mut variants = Vec::new();
        for endpoint in endpoints {
            let Some(checksums) = endpoint
                .get("input")
                .and_then(Value::as_object)
                .and_then(|input| input.get("checksums"))
                .and_then(Value::as_object)
            else {
                continue;
            };
            let checksums = checksums
                .iter()
                .filter_map(|(algorithm, value)| {
                    value
                        .as_str()
                        .map(|value| (algorithm.to_ascii_lowercase(), value.to_ascii_lowercase()))
                })
                .collect::<BTreeMap<_, _>>();
            if !checksums.is_empty() && !variants.contains(&checksums) {
                variants.push(checksums);
            }
        }
        variants
    }

    fn is_disc_sheet_file_name(file_name: &str) -> bool {
        let lower = file_name.to_ascii_lowercase();
        lower.ends_with(".cue") || lower.ends_with(".gdi")
    }

    fn patch_format_from_extension(path: &Path) -> String {
        path.extension()
            .and_then(|extension| extension.to_str())
            .map(|extension| extension.to_ascii_lowercase())
            .unwrap_or_else(|| "unknown".to_string())
    }

    /// Stream a bare (non-container) source's identity before the checksum pass begins, so the host
    /// can tag the platform and settle its automatic output format immediately instead of waiting out
    /// a multi-GB hash. Purely additive and gated on streaming output (`emit_progress_events`).
    ///
    /// Reuses the `probe-identity` stage and `details.probe_manifest` payload that a decoded archive
    /// leaf emits (see `rom_weaver_containers::extract_support::emit_extract_identity`), so hosts
    /// share one parser. Deliberately NOT `probe-manifest`: that stage additionally carries the
    /// ROM-vs-patch routing verdict (`is_rom`) and doubles as the host's "this source is being
    /// extracted" signal, neither of which applies to a bare source hashed in place.
    fn emit_bare_identity_manifest(
        &self,
        source: &Path,
        identity: &rom_weaver_checksum::rom_identity::RomIdentity,
        recommended_format: Option<&'static str>,
        chd_create_mode: Option<&'static str>,
    ) {
        if !self.emit_progress_events
            || (identity.is_empty() && recommended_format.is_none() && chd_create_mode.is_none())
        {
            return;
        }
        let mut manifest = Map::new();
        identity.write_into(&mut manifest);
        if let Some(format_name) = recommended_format {
            manifest.insert("recommended_format".to_string(), json!(format_name));
        }
        if let Some(mode) = chd_create_mode {
            manifest.insert("chd_create_mode".to_string(), json!(mode));
        }
        let mut details = Map::new();
        details.insert("probe_manifest".to_string(), Value::Object(manifest));
        trace!(
            source = %source.display(),
            platform = ?identity.platform,
            recommended_format = ?recommended_format,
            chd_create_mode = ?chd_create_mode,
            "emitting bare source identity event"
        );
        self.reporter.emit(ProgressEvent {
            command: "ingest".to_string(),
            family: OperationFamily::Container,
            format: None,
            stage: "probe-identity".to_string(),
            label: format!("identified `{}`", source.display()),
            details: Some(Value::Object(details)),
            percent: None,
            elapsed_ms: None,
            status: OperationStatus::Running,
            ..ProgressEvent::from_thread_execution(None)
        });
    }

    /// Hosts MUST receive one complete sidecar list before the terminal report, because selection
    /// uses the first manifest. Referenced leaves are already extracted and ready for selection.
    fn emit_patch_manifest(&self, source: &Path, patches: &[PatchDescriptor]) {
        if !self.emit_progress_events || patches.is_empty() {
            return;
        }
        let source_file_name = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let mut manifest = Map::new();
        manifest.insert("source_file_name".to_string(), json!(source_file_name));
        manifest.insert("patches".to_string(), json!(patches));
        let mut details = Map::new();
        details.insert("patch_manifest".to_string(), Value::Object(manifest));
        trace!(
            source = %source.display(),
            patch_count = patches.len(),
            "emitting patch manifest event"
        );
        self.reporter.emit(ProgressEvent {
            command: "ingest".to_string(),
            family: OperationFamily::Container,
            format: None,
            stage: "patch-manifest".to_string(),
            label: format!(
                "found {} sidecar patch(es) in `{}`",
                patches.len(),
                source.display()
            ),
            details: Some(Value::Object(details)),
            percent: None,
            elapsed_ms: None,
            status: OperationStatus::Running,
            ..ProgressEvent::from_thread_execution(None)
        });
    }

    /// Expand a merged bin's `track_checksums` rows into per-track fingerprint
    /// components. A malformed row (no hashes or zero size) is skipped.
    fn track_checksum_components(asset: &IngestRomAsset) -> Vec<FingerprintComponent> {
        asset
            .track_checksums
            .iter()
            .filter_map(|row| {
                let map = row.as_object()?;
                let size = map.get("size_bytes").and_then(Value::as_u64)?;
                let checksums = map.get("checksums").and_then(Value::as_object)?;
                if size == 0 || checksums.is_empty() {
                    return None;
                }
                let hash = |algorithm: &str| {
                    checksums
                        .get(algorithm)
                        .and_then(Value::as_str)
                        .map(str::to_string)
                };
                Some(FingerprintComponent {
                    role: ComponentRole::DataTrack,
                    ordinal: map.get("track_number").and_then(Value::as_u64).unwrap_or(0) as u32,
                    hash_scope: "track_file".to_string(),
                    size,
                    crc32: hash("crc32"),
                    md5: hash("md5"),
                    sha1: hash("sha1"),
                    sha256: hash("sha256"),
                    filename: None,
                })
            })
            .collect()
    }

    /// Match disc groups using existing track checksums, without reading files again.
    /// Fill each asset's missing identification from the group result.
    fn resolve_disc_group_identifications(
        identify_database: &IdentifyDatabaseSet,
        assets: &mut [IngestRomAsset],
    ) -> Result<()> {
        // The group id is the sheet's file name, and one archive can hold two
        // discs whose sheets share a name (`d1/game.cue`, `d2/game.cue`), so
        // the key MUST also carry the asset's directory or the discs merge
        // into one fingerprint.
        let mut groups: BTreeMap<(String, String), Vec<usize>> = BTreeMap::new();
        for (index, asset) in assets.iter().enumerate() {
            if let Some(group_id) = &asset.disc_group_id {
                let directory = Path::new(&asset.path)
                    .parent()
                    .map(|parent| parent.to_string_lossy().into_owned())
                    .unwrap_or_default();
                groups
                    .entry((directory, group_id.clone()))
                    .or_default()
                    .push(index);
            }
        }
        for ((directory, group_id), indexes) in groups {
            let mut components: Vec<FingerprintComponent> = indexes
                .iter()
                .flat_map(|&index| {
                    let asset = &assets[index];
                    // A merged single-bin extract carries per-track checksum rows;
                    // expand them so the fingerprint has one component per track,
                    // matching what a split extract's separate files produce.
                    if !asset.track_checksums.is_empty() {
                        return Self::track_checksum_components(asset);
                    }
                    if asset.checksums.is_empty() || asset.size_bytes == 0 {
                        return Vec::new();
                    }
                    vec![FingerprintComponent {
                        // The matcher compares scope, size, and hashes; role and
                        // ordinal are informational.
                        role: ComponentRole::DataTrack,
                        ordinal: asset.track_number.unwrap_or(0),
                        hash_scope: "track_file".to_string(),
                        size: asset.size_bytes,
                        crc32: asset.checksums.get("crc32").cloned(),
                        md5: asset.checksums.get("md5").cloned(),
                        sha1: asset.checksums.get("sha1").cloned(),
                        sha256: asset.checksums.get("sha256").cloned(),
                        filename: Some(asset.file_name.clone()),
                    }]
                })
                .collect();
            if components.is_empty() {
                continue;
            }
            components.sort_by_key(|component| component.ordinal);
            let fingerprint = ArtifactFingerprint { components };
            let lookup = identify_database.resolve_fingerprint(&fingerprint, "disc-tracks")?;
            trace!(
                group = group_id,
                directory = directory,
                tracks = fingerprint.components.len(),
                status = ?lookup.status,
                matches = lookup.matches.len(),
                "disc group identify lookup"
            );
            if lookup.status == IdentifyStatus::Unknown {
                continue;
            }
            for &index in &indexes {
                let asset = &mut assets[index];
                let unresolved = asset
                    .identification
                    .as_ref()
                    .is_none_or(|current| current.matches.is_empty());
                if unresolved {
                    asset.identification = Some(lookup.clone());
                }
            }
        }
        Ok(())
    }

    fn resolve_disc_group_media(assets: &mut [IngestRomAsset]) {
        let mut media_by_path = BTreeMap::new();
        for asset in assets.iter() {
            let sheet = Path::new(&asset.path);
            if rom_weaver_core::detect_disc_sheet(sheet).is_none() {
                continue;
            }
            let Some(mode) =
                rom_weaver_containers::chd::ChdContainerHandler.infer_auto_create_mode_label(sheet)
            else {
                continue;
            };
            let medium = match mode {
                "gd" => "GD-ROM",
                "cd" => "CD",
                _ => continue,
            };
            media_by_path.insert(Self::normalized_emitted_path_key(sheet), (medium, mode));
            if let Ok(refs) = rom_weaver_core::enumerate_disc_sheet_refs(sheet) {
                let directory = sheet.parent().unwrap_or_else(|| Path::new("."));
                for reference in refs.referenced_files {
                    media_by_path.insert(
                        Self::normalized_emitted_path_key(&directory.join(reference)),
                        (medium, mode),
                    );
                }
            }
            trace!(path = %sheet.display(), medium, mode, "resolved ingest disc media from sheet layout");
        }
        for asset in assets {
            let key = Self::normalized_emitted_path_key(Path::new(&asset.path));
            if let Some(&(medium, mode)) = media_by_path.get(&key) {
                asset.disc_format = Some(medium.to_string());
                asset.chd_create_mode = Some(mode.to_string());
            }
        }
    }

    fn ingest_success_report(
        &self,
        source: &Path,
        outcome: IngestOutcome,
        thread_execution: Option<ThreadExecution>,
        identify_database: Option<&IdentifyDatabaseSet>,
    ) -> Result<OperationReport> {
        let source_file_name = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let kind_label = match outcome.kind {
            IngestKind::Rom => "rom",
            IngestKind::Patch => "patch",
        };
        let label = format!(
            "ingested `{}` ({kind_label}; {} asset(s); {} patch(es))",
            source.display(),
            outcome.assets.len(),
            outcome.patches.len()
        );
        // Single choke point: stamp each asset's recommended rom-specific container from
        // the already-detected platform/disc_format via the shared Rust recommender. Only
        // chd/rvz/z3ds are surfaced; the 7z fallback stays `None` so the host falls back to
        // its own extension heuristics.
        let mut assets = outcome.assets;
        Self::resolve_disc_group_media(&mut assets);
        let mut assets = assets
            .into_iter()
            .map(|mut asset| {
                let recommendation = rom_weaver_containers::recommend_container_for_identity(
                    asset.platform.as_deref(),
                    asset.disc_format.as_deref(),
                );
                if let Some(format_name) =
                    Self::rom_specific_recommended_format(recommendation.format_name)
                {
                    asset.recommended_format = Some(format_name.to_string());
                }
                if asset.chd_create_mode.is_none() && asset.disc_group_id.is_none() {
                    asset.chd_create_mode =
                        Self::chd_create_mode_for_path(Path::new(&asset.path)).map(str::to_string);
                }
                asset
            })
            .collect::<Vec<_>>();
        if let Some(identify_database) = identify_database {
            for asset in &mut assets {
                if !asset.checksum_variants.is_empty() {
                    let raw_size = (asset.size_bytes > 0).then_some(asset.size_bytes);
                    asset.identification = Some(
                        identify_database.resolve_variants(&asset.checksum_variants, raw_size)?,
                    );
                }
            }
            Self::resolve_disc_group_identifications(identify_database, &mut assets)?;
        }
        let mut patches = outcome.patches;
        if let Some(identify_database) = identify_database {
            for patch in &mut patches {
                patch.source_identification = identify_database.resolve_source(
                    patch.source_crc32,
                    &patch.source_checksum_variants,
                    &patch.filename_checksums,
                )?;
            }
        }
        let result = IngestResult {
            kind: outcome.kind,
            source_file_name,
            is_rom: outcome.is_rom,
            assets,
            patches,
        };
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some("ingest".to_string()),
            "ingest",
            label,
            Some(100.0),
            thread_execution,
        );
        let details = CommandResultDetails {
            ingest: Some(result),
            ..CommandResultDetails::default()
        };
        match serde_json::to_value(&details) {
            Ok(value) => report.details = Some(value),
            Err(error) => {
                return Ok(OperationReport::failed(
                    OperationFamily::Command,
                    Some("ingest".to_string()),
                    "ingest",
                    format!("failed to serialize ingest result: {error}"),
                    report.thread_execution.clone(),
                ));
            }
        }
        Ok(report)
    }
}
