use super::selection_resolution::{
    ExtractSelectionRequest, SelectionExtract, SelectionResolutionOptions,
};
use super::*;
use rom_weaver_core::{VALIDATION_CODE_EXTRACT_NO_CONTAINER, ValidationCodeError};

pub(crate) struct AssembleExtractedLeavesInputs<'a> {
    pub format_name: &'a str,
    pub source: &'a Path,
    pub out_dir: &'a Path,
    pub primary_report: &'a OperationReport,
    pub primary_extract_elapsed_ms: u32,
    pub kind_filter: ArchiveEntryKindFilter,
    pub ignore_common_files: bool,
    pub overwrite: bool,
    pub no_nested_extract: bool,
    pub preserve_nested_formats: &'a [String],
    pub discard_consumed_nfs_companions: bool,
    /// Fail with the NFS decode error when a recognized NFS dump could not be decoded and nothing
    /// else was extracted. `extract` leaves this off and keeps the raw files.
    pub require_decodable_nfs: bool,
    pub context: &'a OperationContext,
}

/// Resolved extract inputs shared by the stages of [`CliApp::run_extract`].
struct ExtractRun<'a> {
    handler: &'a dyn ContainerHandler,
    source: &'a Path,
    out_dir: &'a Path,
    kind_filter: ArchiveEntryKindFilter,
    split_bin: bool,
    ignore_common_files: bool,
    overwrite: bool,
    no_nested_extract: bool,
    /// Parent of a differential CHD input (`--parent`).
    parent: Option<&'a Path>,
    context: &'a OperationContext,
}

/// Lists the output directory and any missing ancestors (deepest first) that the preflight
/// will create, so a failed run can undo exactly what it made and nothing pre-existing.
pub(crate) fn missing_dirs_to_create(out_dir: &Path) -> Vec<PathBuf> {
    if out_dir.as_os_str().is_empty() {
        return Vec::new();
    }
    out_dir
        .ancestors()
        .take_while(|dir| !dir.as_os_str().is_empty() && !dir.exists())
        .map(Path::to_path_buf)
        .collect()
}

/// Lists the directories that creating `out_dir` will make, and registers them for removal if
/// the run is cancelled. They register outermost first, so each goes after what it holds.
pub(crate) fn register_missing_dirs(out_dir: &Path) -> Vec<PathBuf> {
    let dirs = missing_dirs_to_create(out_dir);
    for dir in dirs.iter().rev() {
        rom_weaver_core::register_in_progress_output(dir);
    }
    dirs
}

/// Removes directories this run created if they are still empty. `remove_dir` refuses
/// non-empty directories, so partial output is never deleted.
pub(crate) fn remove_created_empty_dirs(dirs: &[PathBuf]) {
    for dir in dirs {
        match std::fs::remove_dir(dir) {
            Ok(()) => {
                debug!(path = %dir.display(), "removed empty output directory after failed extract")
            }
            Err(error) => {
                debug!(path = %dir.display(), %error, "kept output directory after failed extract");
            }
        }
    }
}

impl CliApp {
    pub(super) fn run_extract(&self, args: ExtractCommand) -> AppRunOutcome {
        let rom_filter = args.rom_filter();
        let patch_filter = args.patch_filter();
        trace!(
            source = %args.input.display(),
            selections = args.select.len(),
            out_dir = %args.output.display(),
            split_bin = args.split_bin,
            rom_filter,
            patch_filter,
            no_ignore = args.no_ignore,
            no_nested_extract = args.no_nested_extract,
            force = args.force,
            threads = %args.threading.threads,
            "starting extract command"
        );
        let ExtractCommand {
            input: source,
            select: selections,
            filter: _,
            output: out_dir,
            split_bin,
            parent,
            no_ignore,
            no_nested_extract,
            force,
            checksum,
            checksum_rom,
            probe,
            file_names,
            clean_names,
            threading: ThreadArgs { threads },
        } = args;
        let kind_filter = Self::archive_entry_kind_filter(rom_filter, patch_filter);
        // `--checksum` hashes every output; `--checksum-rom` hashes only ROM-like outputs and is
        // safe to always pass. `--checksum` wins when both are set.
        let (checksum_algorithms, checksum_rom_only) = if checksum.is_empty() {
            (checksum_rom, true)
        } else {
            (checksum, false)
        };
        if let Some(ra) = checksum_algorithms.iter().find(|algorithm| {
            algorithm
                .trim()
                .eq_ignore_ascii_case(rom_weaver_checksum::RA_ALGORITHM)
        }) {
            return self.finish(
                "extract",
                OperationReport::failed(
                    OperationFamily::Container,
                    None,
                    "validate",
                    unsupported_checksum_algorithm_message(ra),
                    None,
                ),
            );
        }
        let context = self
            .extract_context(threads, file_names, clean_names)
            .with_extract_checksum_algorithms(checksum_algorithms)
            .with_extract_checksum_rom_only(checksum_rom_only);
        let created_dirs = register_missing_dirs(&out_dir);
        let handler = match self.probe_extract_source(&source, &out_dir, &context) {
            Ok(handler) => handler,
            Err(report) => {
                remove_created_empty_dirs(&created_dirs);
                return self.finish("extract", *report);
            }
        };
        if let Some(parent) = parent.as_deref() {
            let refusal = self.extract_parent_failure(&source, Some(parent), handler.as_ref());
            if let Some(report) = refusal {
                remove_created_empty_dirs(&created_dirs);
                return self.finish("extract", report);
            }
        }

        let (extract_split_bin, split_bin_warning) =
            if split_bin && !Self::honors_split_bin(handler.as_ref()) {
                (
                    false,
                    Some(format!(
                        "ignored --split-bin for non-disc input; matched `{}`",
                        handler.descriptor().name
                    )),
                )
            } else {
                (split_bin, None)
            };
        let run = ExtractRun {
            handler: handler.as_ref(),
            source: &source,
            out_dir: &out_dir,
            kind_filter,
            split_bin: extract_split_bin,
            ignore_common_files: !no_ignore,
            overwrite: force,
            no_nested_extract,
            parent: parent.as_deref(),
            context: &context,
        };
        let mut report = self.run_extract_stages(&run, selections, split_bin_warning);
        if report.status != OperationStatus::Succeeded {
            remove_created_empty_dirs(&created_dirs);
        }
        if probe {
            // Fold the container/platform probe metadata into the extract result so the
            // caller does not need a separate probe roundtrip. `is_single_payload_codec_container`
            // gates the fail-on-unidentified rule to bare ROM/disc-image inputs (a single
            // decoded payload); multi-entry archives keep per-entry identity granularity and
            // are never failed here.
            report = Self::attach_container_probe_details(
                report,
                None,
                self.probe_compress_recommendation(&source).as_ref(),
            );
            report = self
                .attach_extract_probe_identity(report, handler.is_single_payload_codec_container());
        }
        self.finish("extract", report)
    }

    /// The context of an `extract`. The command line writes clean names unless `--keep-names` is set.
    /// In the browser, names stay as the archive spells them unless `clean_names` is set.
    pub(super) fn extract_context(
        &self,
        threads: ThreadBudget,
        file_names: FileNameArgs,
        clean_names: bool,
    ) -> OperationContext {
        let context = self.context(threads);
        let cleans = clean_names || cfg!(not(target_arch = "wasm32"));
        if cleans && !file_names.keep_names {
            context.with_file_name_rule(file_names.rule())
        } else {
            context
        }
    }

    /// Whether `--split-bin` changes what `handler` writes.
    pub(super) fn honors_split_bin(handler: &dyn ContainerHandler) -> bool {
        ["chd", "cue", "gdi", "pbp"]
            .iter()
            .any(|name| handler.descriptor().matches_name(name))
    }

    /// Checks the input and output paths, then finds the container handler for the input.
    fn probe_extract_source(
        &self,
        source: &Path,
        out_dir: &Path,
        context: &OperationContext,
    ) -> std::result::Result<Arc<dyn ContainerHandler>, Box<OperationReport>> {
        let probe_threads = context.single_thread_execution();
        if let Some(report) = self.require_readable_file(
            OperationFamily::Container,
            None,
            source,
            probe_threads.clone(),
        ) {
            return Err(Box::new(report));
        }
        if let Some(report) = self.require_writable_output_dir(
            "extract",
            OperationFamily::Container,
            None,
            out_dir,
            probe_threads.clone(),
        ) {
            return Err(Box::new(report));
        }
        self.probe_extract_container(source, probe_threads)
    }

    /// The failure for a missing `--parent`, or for an input that is not a CHD that `--parent`
    /// applies to. A dry run checks it too.
    pub(super) fn extract_parent_failure(
        &self,
        source: &Path,
        parent: Option<&Path>,
        handler: &dyn ContainerHandler,
    ) -> Option<OperationReport> {
        let parent = parent?;
        self.require_readable_file(OperationFamily::Container, None, parent, None)
            .or_else(|| {
                Self::reject_chd_parent_for_non_chd("extract", Some(handler), Some(parent), source)
            })
    }

    /// Finds the container handler for a readable extract input.
    pub(super) fn probe_extract_container(
        &self,
        source: &Path,
        probe_threads: Option<ThreadExecution>,
    ) -> std::result::Result<Arc<dyn ContainerHandler>, Box<OperationReport>> {
        if std::fs::metadata(source).is_ok_and(|metadata| metadata.is_file() && metadata.len() == 0)
        {
            debug!(source = %source.display(), "extract refused: input file is empty");
            return Err(Box::new(OperationReport::failed(
                OperationFamily::Container,
                None,
                "probe",
                format!(
                    "input `{}` is empty (0 bytes); not a valid archive",
                    source.display()
                ),
                probe_threads,
            )));
        }

        // `.cue`/`.gdi` are not registered containers, so only `extract` reads them as one.
        if let Some(handler) = rom_weaver_containers::disc_sheet_extract_handler(source) {
            return Ok(handler);
        }
        self.containers.probe_for_extract(source).ok_or_else(|| {
            Box::new(OperationReport::failed(
                OperationFamily::Container,
                None,
                "probe",
                ValidationCodeError::new(VALIDATION_CODE_EXTRACT_NO_CONTAINER)
                    .with_message(format!(
                        "no registered container matched `{}`",
                        source.display()
                    ))
                    .to_string(),
                probe_threads,
            ))
        })
    }

    /// Resolves selections, runs the primary extract, and descends into nested containers.
    fn run_extract_stages(
        &self,
        run: &ExtractRun<'_>,
        selections: Vec<String>,
        split_bin_warning: Option<String>,
    ) -> OperationReport {
        let handler = run.handler;
        let extract_threads = Some(
            run.context
                .plan_threads(handler.capabilities().extract_threads),
        );
        // Stream an early identity/type manifest the moment the container is listed - before the
        // heavy descent below - so the host can route the drop and render its card immediately.
        // Best-effort and streaming-only; the authoritative identity still rides the terminal report.
        self.emit_probe_manifest(
            handler,
            run.source,
            run.split_bin,
            run.ignore_common_files,
            run.context,
        );
        // When interactive selection is enabled and the caller did not pin entries, extract selected
        // payload paths instead of every entry: keep unambiguous payloads whole, otherwise prompt the
        // host (the same resolution is applied per nested level during the descent below). This is
        // what lets the browser "just extract" with no separate `list` command.
        let request = ExtractSelectionRequest {
            handler,
            source: run.source,
            raw_selections: selections,
            options: SelectionResolutionOptions {
                kind_filter: run.kind_filter,
                split_bin: run.split_bin,
                ignore_common_files: run.ignore_common_files,
                source_label: "extract input",
            },
            // The browser's selection dialog has no such choice.
            offer_all_files: cfg!(not(target_arch = "wasm32")),
        };
        let selections = match self.resolved_extract_selections(request, run.context) {
            Ok(selections) => selections,
            Err(error) => {
                return OperationReport::failed_with_error(
                    OperationFamily::Container,
                    Some(handler.descriptor().name.to_string()),
                    "extract",
                    error,
                    extract_threads.clone(),
                );
            }
        };
        for label in [
            format!("extracting `{}`", run.source.display()),
            format!("preparing extraction for `{}`", run.source.display()),
        ] {
            self.emit_running(
                OperationLabel {
                    command: "extract",
                    family: OperationFamily::Container,
                    format: Some(handler.descriptor().name),
                },
                "extract",
                label,
                None,
                extract_threads.clone(),
            );
        }
        let primary_extract_started = std::time::Instant::now();
        let mut report = self
            .extract_with_selection_fallback(
                handler,
                run.source,
                SelectionExtract {
                    out_dir: run.out_dir,
                    selections: &selections,
                    kind_filter: run.kind_filter,
                    split_bin: run.split_bin,
                    ignore_common_files: run.ignore_common_files,
                    overwrite: run.overwrite,
                    source_label: "extract input",
                    allow_multi_select: true,
                    parent: run.parent,
                },
                run.context,
            )
            .unwrap_or_else(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Container,
                    Some(handler.descriptor().name.to_string()),
                    "extract",
                    error,
                    run.context.single_thread_execution(),
                )
            });
        let mut warnings = Vec::new();
        if let Some(split_bin_warning) = split_bin_warning {
            warnings.push(split_bin_warning);
        }
        if !warnings.is_empty() {
            report.label = format!("{}; warning={}", report.label, warnings.join("; "));
            Self::append_report_warnings(&mut report, warnings);
        }
        if report.status == OperationStatus::Succeeded {
            let primary_extract_elapsed_ms = primary_extract_started
                .elapsed()
                .as_millis()
                .min(u32::MAX as u128) as u32;
            report = self.attach_extracted_leaves(run, report, primary_extract_elapsed_ms);
        }
        report
    }

    /// Adds the nested-extract leaves of a succeeded primary extract to its report.
    fn attach_extracted_leaves(
        &self,
        run: &ExtractRun<'_>,
        mut report: OperationReport,
        primary_extract_elapsed_ms: u32,
    ) -> OperationReport {
        let format_name = run.handler.descriptor().name;
        match self.assemble_extracted_leaves(AssembleExtractedLeavesInputs {
            format_name,
            source: run.source,
            out_dir: run.out_dir,
            primary_report: &report,
            primary_extract_elapsed_ms,
            kind_filter: run.kind_filter,
            ignore_common_files: run.ignore_common_files,
            overwrite: run.overwrite,
            no_nested_extract: run.no_nested_extract,
            preserve_nested_formats: &[],
            discard_consumed_nfs_companions: false,
            require_decodable_nfs: false,
            context: run.context,
        }) {
            Ok((leaves, nested_count, _unpacked_dirs)) => {
                if nested_count > 0 {
                    report.label = format!(
                        "{}; recursively extracted {nested_count} nested container(s)",
                        report.label
                    );
                }
                Self::set_emitted_files_detail(report, leaves)
            }
            Err(error) => OperationReport::failed_with_error(
                OperationFamily::Container,
                Some(format_name.to_string()),
                "extract",
                error,
                run.context.single_thread_execution(),
            ),
        }
    }

    /// Resolve which container entries to extract when interactive selection is enabled and the
    /// caller pinned none: keep 0/1 logical payloads whole, otherwise prompt the host to pick (the
    /// "keep one ROM" / multi-patch dialog). Returns the caller's selections verbatim when
    /// interactive selection is off or the caller already pinned entries. Shared by `extract` and
    /// `ingest` so the browser gets identical "just extract the right payload" behavior.
    pub(super) fn resolved_extract_selections(
        &self,
        request: ExtractSelectionRequest<'_>,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let ExtractSelectionRequest {
            handler,
            source,
            raw_selections,
            options,
            offer_all_files,
        } = request;
        if !(self.interactive_selection_enabled && raw_selections.is_empty()) {
            return Ok(raw_selections);
        }
        let entries = Self::list_selection_entries(handler, source, options.split_bin, context)?;
        let resolved = self.choose_listed_payloads(&entries, source, options, offer_all_files)?;
        if resolved.is_empty() {
            Ok(raw_selections)
        } else {
            Ok(resolved)
        }
    }

    /// From a succeeded primary extract report, emit the level-0 extract step, recursively extract
    /// any nested containers among the outputs, and return the bottom/leaf `emitted_files` detail
    /// objects (folding in disc-group structure) plus the count of nested containers descended.
    /// Shared by `extract` (which wraps the leaves into its report) and `ingest` (which checksums
    /// each leaf). Reuses [`Self::extract_nested_archives`] so nested provenance
    /// is preserved identically.
    pub(super) fn assemble_extracted_leaves(
        &self,
        inputs: AssembleExtractedLeavesInputs<'_>,
    ) -> Result<(Vec<Value>, usize, crate::nested_extract::UnpackedDirs)> {
        let AssembleExtractedLeavesInputs {
            format_name,
            source,
            out_dir,
            primary_report,
            primary_extract_elapsed_ms,
            kind_filter,
            ignore_common_files,
            overwrite,
            no_nested_extract,
            preserve_nested_formats,
            discard_consumed_nfs_companions,
            require_decodable_nfs,
            context,
        } = inputs;
        // Container handlers report their COMPLETE output set in `report.details["emitted_files"]`, so
        // that report is authoritative: it is exactly what THIS extract wrote. There is deliberately no
        // out_dir filesystem scan - a scan can't tell this op's outputs from a concurrent sibling op's
        // files written into a shared out_dir, so a blind diff would mis-claim a sibling's file as an
        // emitted output and feed it to the nested-extract candidate list.
        let primary_emitted_files =
            Self::emitted_file_detail_paths(primary_report.details.as_ref());
        // Level 0 (the input container itself). Its outputs carry the inline checksums computed
        // by the handler when `--checksum` was requested.
        let primary_details = Self::build_or_existing_emitted_file_detail_values(
            primary_report.details.as_ref(),
            &primary_emitted_files,
            None,
        );
        self.emit_extract_step(ExtractStepEvent {
            format: format_name,
            depth: 0,
            source,
            out_dir,
            step_status: "succeeded",
            outputs: &primary_details,
            elapsed_ms: Some(primary_extract_elapsed_ms),
            thread_execution: primary_report.thread_execution.clone(),
        });
        let mut all_emitted_details = primary_details;
        // Canonical paths (normalized) of every container we descended into; these are the
        // intermediate archives, so they are excluded from the final leaf output set.
        let mut unreadable_nfs = None;
        let mut descended: HashSet<String> = HashSet::new();
        let mut nested_count = 0usize;
        let mut unpacked_dirs = Vec::new();
        if !no_nested_extract {
            self.emit_running(
                OperationLabel {
                    command: "extract",
                    family: OperationFamily::Container,
                    format: Some(format_name),
                },
                "nested-extract",
                "checking nested archives in extracted outputs".to_string(),
                None,
                context.single_thread_execution(),
            );
            let outcome = self.extract_nested_archives(
                crate::nested_extract::NestedExtractRequest {
                    root_source: source,
                    root_candidates: &primary_emitted_files,
                    preserve_nested_formats,
                    kind_filter,
                    ignore_common_files,
                    overwrite,
                },
                context,
            )?;
            descended = outcome.descended;
            nested_count = outcome.count;
            all_emitted_details.extend(outcome.emitted_details);
            unpacked_dirs = outcome.unpacked_dirs;
            unreadable_nfs = outcome.unreadable_nfs;
        }
        let consumed_nfs_members = if discard_consumed_nfs_companions {
            let paths = all_emitted_details
                .iter()
                .filter_map(|value| value.get("path").and_then(Value::as_str).map(str::to_owned))
                .collect::<Vec<_>>();
            Self::consumed_nfs_members(&paths, &descended)
        } else {
            HashSet::new()
        };
        // Report only the bottom/leaf outputs: any emitted file we did not further descend into. For a
        // non-nested extract `descended` is empty, so every primary output is a leaf.
        let leaves = all_emitted_details
            .into_iter()
            .filter(|value| {
                match value
                    .as_object()
                    .and_then(|map| map.get("path"))
                    .and_then(Value::as_str)
                {
                    Some(path) => !descended.contains(path) && !consumed_nfs_members.contains(path),
                    None => true,
                }
            })
            .collect::<Vec<_>>();
        if let Some(error) = unreadable_nfs {
            if require_decodable_nfs && leaves.iter().all(Self::is_nfs_dump_leaf) {
                debug!(error = %error, "NFS dump is the only payload and could not be decoded");
                return Err(error);
            }
            trace!(
                error = %error,
                "keeping raw NFS files because the extract does not need the decoded disc"
            );
        }
        // Fold disc structure (sheet text + per-track grouping) into the leaves so the host renders a
        // multi-track disc as one card without re-parsing the cue/gdi itself.
        let leaves = Self::attach_disc_group_details(leaves);
        Ok((leaves, nested_count, unpacked_dirs))
    }

    fn is_nfs_dump_leaf(leaf: &Value) -> bool {
        leaf.get("path")
            .and_then(Value::as_str)
            .is_some_and(Self::is_nfs_dump_member)
    }

    /// Ensure a `--probe` extract carries the decoded payload's platform identity and,
    /// for single-payload codec containers, fails when nothing resolves. Identity already
    /// streamed in by `--checksum` is reused as-is (no extra read); otherwise a single
    /// bounded-prefix read of the emitted output backfills it - the same detection the
    /// checksum/probe surfaces use. Multi-entry archives are left untouched (per-entry
    /// identity granularity, never failed here).
    fn attach_extract_probe_identity(
        &self,
        mut report: OperationReport,
        single_payload: bool,
    ) -> OperationReport {
        if report.status != OperationStatus::Succeeded || !single_payload {
            return report;
        }
        let mut details = match report.details.take() {
            Some(serde_json::Value::Object(map)) => map,
            other => {
                report.details = other;
                return report;
            }
        };
        let mut emitted = match details.remove("emitted_files") {
            Some(serde_json::Value::Array(items)) => items,
            other => {
                if let Some(value) = other {
                    details.insert("emitted_files".to_string(), value);
                }
                report.details = Some(serde_json::Value::Object(details));
                return report;
            }
        };
        let mut resolved_identity = false;
        let mut unresolved_names = Vec::new();
        for entry in &mut emitted {
            let Some(map) = entry.as_object_mut() else {
                continue;
            };
            if map.contains_key("platform") || map.contains_key("disc_format") {
                resolved_identity = true;
                continue;
            }
            let path = map
                .get("path")
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned);
            let Some(path) = path else {
                continue;
            };
            let identity =
                rom_weaver_checksum::detect_rom_identity_for_path(std::path::Path::new(&path));
            if !identity.is_empty() {
                identity.write_into(map);
                resolved_identity = true;
            } else if let Some(name) = std::path::Path::new(&path).file_name() {
                unresolved_names.push(format!("`{}`", name.to_string_lossy()));
            }
        }
        details.insert(
            "emitted_files".to_string(),
            serde_json::Value::Array(emitted),
        );
        report.details = Some(serde_json::Value::Object(details));
        if resolved_identity {
            return report;
        }
        OperationReport::failed(
            report.family,
            report.format.clone(),
            "probe",
            if unresolved_names.is_empty() {
                "probe: source did not resolve to a known platform".to_string()
            } else {
                format!(
                    "probe: {} did not resolve to a known platform",
                    unresolved_names.join(", ")
                )
            },
            report.thread_execution.clone(),
        )
    }
}
