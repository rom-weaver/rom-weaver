use super::*;
use rom_weaver_core::{enumerate_disc_sheet_file_names, paths_refer_to_same_file};

struct TrimBatchConfig<'a> {
    explicit_output: Option<&'a Path>,
    extension: &'a str,
    in_place: bool,
    dry_run: bool,
    force: bool,
    operation: TrimOperation,
    revert_marker: bool,
    context: &'a OperationContext,
    thread_execution: &'a Option<ThreadExecution>,
    source_count: usize,
    /// The files the user named, as opposed to the ones a folder scan found.
    named: &'a BTreeSet<PathBuf>,
}

/// One source a trim run could not process.
struct TrimFailure {
    /// The file, or the archive that holds it.
    path: PathBuf,
    /// The ROM inside the archive at `path`.
    member: Option<String>,
    message: String,
    error_kind: Option<rom_weaver_core::RomWeaverErrorKind>,
}

impl TrimFailure {
    fn to_json(&self) -> Value {
        let mut failure = json!({
            "path": self.path.display().to_string(),
            "message": self.message,
        });
        if let Some(member) = &self.member {
            failure["member"] = json!(member);
        }
        if let Some(kind) = self.error_kind {
            failure["error_kind"] = json!(kind);
        }
        failure
    }
}

#[derive(Default)]
struct TrimBatchState {
    trimmed_count: usize,
    already_trimmed_count: usize,
    failures: Vec<TrimFailure>,
    /// Existing outputs a folder scan left as they were.
    kept_outputs: Vec<PathBuf>,
    mode_counts: BTreeMap<&'static str, usize>,
    single_detail: Option<String>,
    single_metadata: Option<Value>,
    irreversible_xiso: bool,
    planned_outputs: Vec<String>,
    emitted_outputs: Vec<PathBuf>,
}

/// The resolved output format, codec, level, and handler for one `compress` or `convert` run.
pub(super) struct CompressPlan {
    /// The command whose progress events the create step reports.
    pub(super) command: &'static str,
    pub(super) handler: Arc<dyn ContainerHandler>,
    pub(super) resolved_format: String,
    pub(super) format_warning: Option<String>,
    pub(super) archive_names: Option<Vec<String>>,
    pub(super) codec: Option<String>,
    pub(super) level: Option<i32>,
    pub(super) rvz_block_size: Option<u32>,
    /// Parent CHD for a differential CHD (`compress --parent`).
    pub(super) parent: Option<PathBuf>,
    pub(super) force: bool,
    create_threads: Option<ThreadExecution>,
}

/// Batch-level totals that the final trim report needs.
struct TrimSummary {
    report_format: String,
    processed: usize,
    skips: TrimSkips,
    /// Scanned files left out because they are the output of another source.
    skipped_outputs: Vec<PathBuf>,
    dry_run: bool,
    operation: TrimOperation,
    irreversible_warning: &'static str,
    thread_execution: Option<ThreadExecution>,
}

impl CliApp {
    pub(super) fn run_compress(&self, args: CompressCommand) -> AppRunOutcome {
        trace!(
            input_count = args.input.len(),
            output = %args.output.display(),
            requested_format = ?args.format,
            codec = ?args.codec,
            level = ?args.level,
            rvz_block_size = ?args.rvz_block_size,
            parent = ?args.parent.as_ref().map(|path| path.display().to_string()),
            threads = %args.threading.threads,
            "starting compress command"
        );
        let CompressCommand {
            rvz_block_size,
            input,
            entry_names,
            format,
            output,
            codec,
            level,
            parent,
            force,
            dry_run,
            threading: ThreadArgs { threads },
        } = args;
        let level_explicit = level.is_some();
        let level_profile = level.unwrap_or_default();
        let requested_format = match Self::normalize_compress_format(format) {
            Ok(format) => format,
            Err(report) => return self.finish("compress", *report),
        };

        let context = self.context(threads);
        let probe_threads = context.single_thread_execution();
        if let Some(report) = self.compress_rvz_block_size_report(
            requested_format.as_deref(),
            &output,
            rvz_block_size,
            probe_threads.clone(),
        ) {
            return self.finish("compress", report);
        }
        if let Some(report) = self.validate_compress_paths(
            &input,
            &output,
            &requested_format,
            dry_run,
            force,
            &probe_threads,
        ) {
            return self.finish("compress", report);
        }
        let plan = match self.plan_compress(
            requested_format,
            &output,
            codec,
            level_profile,
            &context,
            &probe_threads,
        ) {
            Ok(plan) => plan,
            Err(report) => return self.finish("compress", *report),
        };
        if let Some(report) =
            Self::compress_explicit_level_report(&plan, level_explicit, probe_threads.clone())
        {
            return self.finish("compress", report);
        }
        let mut plan = plan;
        plan.rvz_block_size = rvz_block_size;
        plan.force = force;
        if let Some(parent) = parent {
            if let Some(report) =
                self.compress_parent_refusal(&plan, &parent, probe_threads.clone())
            {
                return self.finish("compress", report);
            }
            plan.parent = Some(parent);
        }
        if let Err(error) = input
            .iter()
            .try_for_each(|source| {
                Self::refuse_gamecube_wii_block_image(&plan.resolved_format, source)
            })
            .and_then(|()| ensure_split_wbfs_inputs_complete(&input, &plan.resolved_format))
            .and_then(|()| ensure_compress_preserves_inputs(&input, &output, &plan.resolved_format))
        {
            return self.finish(
                "compress",
                OperationReport::failed_with_error(
                    OperationFamily::Container,
                    Some(plan.resolved_format.clone()),
                    "validate",
                    error,
                    probe_threads,
                ),
            );
        }
        if !entry_names.is_empty()
            && (!(plan.handler.descriptor().matches_name("zip")
                || plan.handler.descriptor().matches_name("7z"))
                || entry_names.len() != input.len())
        {
            let report = OperationReport::failed(
                OperationFamily::Container,
                Some(plan.resolved_format.clone()),
                "validate",
                "--entry-name requires ZIP or 7z format and one name per input",
                probe_threads,
            );
            return self.finish(
                "compress",
                report.with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            );
        }
        plan.archive_names = (!entry_names.is_empty()).then_some(entry_names);
        let report = if dry_run {
            Self::compress_dry_run(&plan, &input, &output, level_profile, &context)
        } else {
            self.compress_create(plan, input, output, &context)
        };
        self.finish("compress", report)
    }

    fn normalize_compress_format(
        format: Option<String>,
    ) -> std::result::Result<Option<String>, Box<OperationReport>> {
        let Some(value) = format else {
            return Ok(None);
        };
        let trimmed = value.trim();
        if trimmed.is_empty() {
            return Err(Box::new(
                OperationReport::failed(
                    OperationFamily::Container,
                    None,
                    "validate",
                    "--format cannot be empty",
                    None,
                )
                .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            ));
        }
        Ok(Some(trimmed.to_string()))
    }

    fn compress_rvz_block_size_report(
        &self,
        requested_format: Option<&str>,
        output: &Path,
        rvz_block_size: Option<u32>,
        probe_threads: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        rvz_block_size?;
        let validation = self
            .resolve_container_output_format(requested_format, output, "--format", "")
            .and_then(|resolution| {
                ContainerCreateRequest::validate_rvz_block_size(&resolution.format, rvz_block_size)
            });
        validation.err().map(|error| {
            OperationReport::failed_with_error(
                OperationFamily::Container,
                requested_format.map(str::to_string),
                "validate",
                error,
                probe_threads,
            )
        })
    }

    /// Matches the handler's own name. Aliases such as `7zip` or `chd-cd` count as its format.
    pub(super) fn takes_level(plan: &CompressPlan) -> bool {
        Self::default_profile_codec_kind_for_format(plan.handler.descriptor().name).is_some()
    }

    fn compress_explicit_level_report(
        plan: &CompressPlan,
        level_explicit: bool,
        probe_threads: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        if !level_explicit
            || plan.level.is_some()
            || plan.codec.is_some()
            || Self::takes_level(plan)
        {
            return None;
        }
        Some(OperationReport::failed_with_error(
            OperationFamily::Container,
            Some(plan.resolved_format.clone()),
            "validate",
            RomWeaverError::usage(format!(
                "{} is not compressed, so it takes no --level",
                plan.resolved_format
            )),
            probe_threads,
        ))
    }

    fn compress_parent_refusal(
        &self,
        plan: &CompressPlan,
        parent: &Path,
        probe_threads: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        self.require_readable_file(
            OperationFamily::Container,
            Some(plan.resolved_format.clone()),
            parent,
            probe_threads.clone(),
        )
        .or_else(|| {
            (!plan.handler.descriptor().matches_name("chd")).then(|| {
                OperationReport::failed(
                    OperationFamily::Container,
                    Some(plan.resolved_format.clone()),
                    "validate",
                    format!(
                        "--parent writes a differential CHD, so it needs CHD output; the output format is {}",
                        plan.resolved_format
                    ),
                    probe_threads,
                )
                .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS)
            })
        })
    }

    /// The overwrite guard for a named output. A dry run gets the same refusal but does not
    /// claim the name, since it writes nothing there.
    fn check_named_output(output: &Path, force: bool, dry_run: bool) -> Result<()> {
        if dry_run {
            check_output_available(output, force)
        } else {
            ensure_output_available(output, force)
        }
    }

    fn validate_compress_paths(
        &self,
        input: &[PathBuf],
        output: &Path,
        requested_format: &Option<String>,
        dry_run: bool,
        force: bool,
        probe_threads: &Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        for input in input {
            if let Some(report) = self.require_readable_path(
                "compress",
                OperationFamily::Container,
                requested_format.clone(),
                input,
                probe_threads.clone(),
            ) {
                return Some(report);
            }
        }
        if !dry_run
            && let Some(report) = self.require_writable_output_parent(
                "compress",
                OperationFamily::Container,
                requested_format.clone(),
                output,
                probe_threads.clone(),
            )
        {
            return Some(report);
        }
        if let Err(error) = Self::check_named_output(output, force, dry_run) {
            return Some(OperationReport::failed_with_error(
                OperationFamily::Container,
                requested_format.clone(),
                "validate",
                error,
                probe_threads.clone(),
            ));
        }
        None
    }

    /// Resolves the output format, codec, level, and create-capable handler for `compress`.
    pub(super) fn plan_compress(
        &self,
        requested_format: Option<String>,
        output: &Path,
        codec: Vec<String>,
        level_profile: CompressionLevelProfile,
        context: &OperationContext,
        probe_threads: &Option<ThreadExecution>,
    ) -> std::result::Result<CompressPlan, Box<OperationReport>> {
        let fail_coded =
            |format: Option<String>, stage: &str, code: &'static str, message: String| {
                Box::new(
                    OperationReport::failed(
                        OperationFamily::Container,
                        format,
                        stage,
                        message,
                        probe_threads.clone(),
                    )
                    .with_error_code(code),
                )
            };
        let fail_error = |format: Option<String>, stage: &str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Container,
                format,
                stage,
                error,
                probe_threads.clone(),
            ))
        };
        // The output format is derived from the output filename's extension; an explicit --format
        // overrides it (with a warning when they disagree) and is required when the output has no
        // extension. There is no auto selection.
        let resolution = self
            .resolve_container_output_format(requested_format.as_deref(), output, "--format", "")
            .map_err(|error| fail_error(requested_format.clone(), "validate", error))?;
        let resolved_format = resolution.format;
        let format_warning = resolution.warning;
        if let Some(warning) = format_warning.as_deref() {
            debug!(
                command = "compress",
                format = %resolved_format,
                output = %output.display(),
                "{warning}"
            );
        }
        let (codec, explicit_level) = Self::resolve_codec_level(codec, "--codec")
            .map_err(|error| fail_error(Some(resolved_format.clone()), "validate", error))?;
        let level = Self::resolve_compression_level_for_profile(
            &resolved_format,
            Self::primary_codec_name(codec.as_deref()),
            explicit_level,
            level_profile,
        );

        let Some(handler) = self.containers.find_by_name(&resolved_format) else {
            return Err(fail_coded(
                Some(resolved_format.clone()),
                "probe",
                rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS,
                unregistered_output_format_message(&resolved_format),
            ));
        };
        let capabilities = handler.capabilities();
        if !capabilities.probe_details && !capabilities.extract && !capabilities.create {
            return Err(fail_coded(
                Some(resolved_format.clone()),
                "probe",
                rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS,
                unregistered_output_format_message(&resolved_format),
            ));
        }
        if !capabilities.create {
            return Err(fail_coded(
                Some(handler.descriptor().name.to_string()),
                "validate",
                rom_weaver_core::ERROR_CODE_OPERATION_UNSUPPORTED,
                extract_only_create_validation_message(handler.descriptor().name),
            ));
        }
        let create_threads = Some(context.plan_threads(capabilities.create_threads.clone()));
        Ok(CompressPlan {
            command: "compress",
            handler,
            resolved_format,
            format_warning,
            archive_names: None,
            codec,
            level,
            rvz_block_size: None,
            parent: None,
            force: false,
            create_threads,
        })
    }

    fn compress_dry_run(
        plan: &CompressPlan,
        input: &[PathBuf],
        output: &Path,
        level_profile: CompressionLevelProfile,
        context: &OperationContext,
    ) -> OperationReport {
        let request = ContainerCreateRequest {
            rvz_block_size: plan.rvz_block_size,
            archive_names: plan.archive_names.clone(),
            inputs: input.to_vec(),
            output: output.to_path_buf(),
            format: plan.resolved_format.clone(),
            codec: plan.codec.clone(),
            level: plan.level,
            parent: plan.parent.clone(),
            overwrite: plan.force,
        };
        // The real run's create fails on a bad codec, level, entry name, or input medium; a
        // dry run must fail the same way instead of promising a write that cannot happen.
        let failed = |error: RomWeaverError| {
            debug!(
                command = "compress",
                format = %plan.resolved_format,
                error = %error,
                "compress dry run rejected the request"
            );
            OperationReport::failed_with_error(
                OperationFamily::Container,
                Some(plan.handler.descriptor().name.to_string()),
                "create",
                error,
                context.single_thread_execution(),
            )
        };
        if let Err(error) = plan.handler.validate_create(&request, context) {
            return failed(error);
        }
        let estimated = match plan.handler.create_dry_run_size(&request, context) {
            Ok(bytes) => Some(bytes),
            Err(RomWeaverError::Unsupported(UnsupportedOp::FormatOperation {
                operation: FormatOperationKind::CreateDryRunSize,
                ..
            })) => None,
            Err(error) => return failed(error),
        };
        let mut report = Self::compress_dry_run_report(
            input,
            output,
            &plan.resolved_format,
            plan.codec.as_deref(),
            level_profile,
            estimated,
            plan.create_threads.clone(),
        );
        if let Some(warning) = plan.format_warning.as_deref() {
            report.label = format!("{}; warning: {warning}", report.label);
            Self::append_report_warnings(&mut report, [warning.to_string()]);
        }
        Self::append_report_warnings(
            &mut report,
            Self::output_loss_warning(&plan.resolved_format),
        );
        report
    }

    /// The warning for an output format that cannot hold everything its source does.
    pub(super) fn output_loss_warning(format: &str) -> Option<String> {
        format
            .eq_ignore_ascii_case("xiso")
            .then(|| XISO_REBUILD_WARNING.to_string())
    }

    pub(super) fn compress_create(
        &self,
        plan: CompressPlan,
        input: Vec<PathBuf>,
        output: PathBuf,
        context: &OperationContext,
    ) -> OperationReport {
        let CompressPlan {
            command,
            rvz_block_size,
            handler,
            resolved_format,
            format_warning,
            archive_names,
            codec,
            level,
            parent,
            force,
            create_threads,
        } = plan;
        self.emit_compress_create_start(command, handler.as_ref(), input.len(), create_threads);
        let create_failed = |error| {
            OperationReport::failed_with_error(
                OperationFamily::Container,
                Some(handler.descriptor().name.to_string()),
                "create",
                error,
                context.single_thread_execution(),
            )
        };
        // WBFS stages every split part internally; single-file formats use one outer sibling stage.
        let staged_output = if handler.descriptor().matches_name("wbfs") {
            None
        } else {
            match StagedOutput::new(&output) {
                Ok(staged_output) => Some(staged_output),
                Err(error) => return create_failed(error),
            }
        };
        let request_output = staged_output
            .as_ref()
            .map_or_else(|| output.clone(), |staged| staged.path().to_path_buf());
        let request = ContainerCreateRequest {
            rvz_block_size,
            archive_names: archive_names.clone(),
            inputs: input,
            output: request_output.clone(),
            format: resolved_format.clone(),
            codec,
            level,
            parent,
            overwrite: force,
        };
        let report = handler
            .create(&request, context)
            .unwrap_or_else(create_failed);
        let report = match staged_output {
            Some(staged_output) => {
                match commit_staged_output(context, staged_output, report, &output) {
                    Ok(report) => report,
                    Err(error) => return create_failed(error),
                }
            }
            None => report,
        };
        if report.status != OperationStatus::Succeeded {
            return report;
        }
        let mut report = report;
        if let Some(warning) = format_warning.as_deref() {
            report.label = format!("{}; warning: {warning}", report.label);
            Self::append_report_warnings(&mut report, [warning.to_string()]);
        }
        self.finalize_compress_create_report(command, handler.as_ref(), &output, report)
    }

    fn emit_compress_create_start(
        &self,
        command: &'static str,
        handler: &dyn ContainerHandler,
        input_count: usize,
        create_threads: Option<ThreadExecution>,
    ) {
        let label = OperationLabel {
            command,
            family: OperationFamily::Container,
            format: Some(handler.descriptor().name),
        };
        self.emit_running(
            label,
            "create",
            format!(
                "creating {} archive from {input_count} input(s)",
                handler.descriptor().name
            ),
            None,
            create_threads.clone(),
        );
        self.emit_running(
            label,
            "create",
            format!("preparing {} archive build", handler.descriptor().name),
            None,
            create_threads,
        );
    }

    fn finalize_compress_create_report(
        &self,
        command: &'static str,
        handler: &dyn ContainerHandler,
        expected_output: &Path,
        report: OperationReport,
    ) -> OperationReport {
        let finalizing_percent = (handler.descriptor().name == "rvz").then_some(99.0);
        self.emit_running(
            OperationLabel {
                command,
                family: OperationFamily::Container,
                format: Some(handler.descriptor().name),
            },
            "create",
            format!("finalizing `{}` archive", handler.descriptor().name),
            finalizing_percent,
            report.thread_execution.clone(),
        );
        let emitted_paths = Self::emitted_file_detail_paths(report.details.as_ref());
        let emitted_paths = if emitted_paths.is_empty() {
            vec![expected_output.to_path_buf()]
        } else {
            emitted_paths
        };
        Self::attach_emitted_files_details(report, emitted_paths, Some("archive"))
    }

    /// The `--dry-run` answer for `compress`: everything that was resolved, and
    /// the handler's size estimate when it can produce one. Nothing is written.
    fn compress_dry_run_report(
        inputs: &[PathBuf],
        output: &Path,
        format: &str,
        codec: Option<&str>,
        level: CompressionLevelProfile,
        estimated_output_bytes: Option<u64>,
        thread_execution: Option<ThreadExecution>,
    ) -> OperationReport {
        let mut details = Map::new();
        details.insert("dry_run".to_string(), json!(true));
        details.insert("command".to_string(), json!("compress"));
        let writes: Vec<String> =
            match (format.eq_ignore_ascii_case("wbfs"), estimated_output_bytes) {
                (true, Some(bytes)) => rom_weaver_containers::wbfs_planned_part_paths(
                    output,
                    bytes,
                    rom_weaver_containers::wbfs_split_size(),
                )
                .into_iter()
                .map(|path| path.display().to_string())
                .collect(),
                _ => vec![output.display().to_string()],
            };
        details.insert("writes".to_string(), json!(writes));
        details.insert("downloads".to_string(), json!([]));
        details.insert("read_only".to_string(), json!(false));
        details.insert(
            "notes".to_string(),
            json!(["destination write access is not validated during dry run"]),
        );
        details.insert(
            "inputs".to_string(),
            json!(
                inputs
                    .iter()
                    .map(|path| path.display().to_string())
                    .collect::<Vec<_>>()
            ),
        );
        details.insert("output".to_string(), json!(output.display().to_string()));
        details.insert("format".to_string(), json!(format));
        details.insert("codec".to_string(), json!(codec));
        details.insert("level".to_string(), json!(level.name()));
        if let Some(bytes) = estimated_output_bytes {
            details.insert("estimated_output_bytes".to_string(), json!(bytes));
        }
        let label = format!(
            "dry run: would write `{}` as {format} (codec {}, level {}) from {} input(s); nothing written",
            output.display(),
            codec.unwrap_or("default"),
            level.name(),
            inputs.len()
        );
        let mut report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(format.to_string()),
            "plan",
            label,
            None,
            thread_execution,
        );
        report.details = Some(Value::Object(details));
        report
    }

    pub(super) fn run_trim(&self, args: TrimCommand) -> AppRunOutcome {
        trace!(
            source_count = args.input.len(),
            output = ?args.output.as_ref().map(|path| path.display().to_string()),
            extension = ?args.extension,
            in_place = args.in_place,
            dry_run = args.dry_run,
            revert = args.revert,
            recursive = args.recursive,
            rom_filter = args.rom_filter_enabled(),
            no_extract = args.no_extract,
            selections = args.select.len(),
            revert_marker = args.revert_marker,
            threads = %args.threading.threads,
            "starting trim command"
        );
        let filter_patches_only = args.rom_filter
            && !args.filter.is_empty()
            && !args
                .filter
                .iter()
                .any(|kind| matches!(kind, FilterKind::Rom));
        let rom_filter = args.rom_filter_enabled();
        let TrimCommand {
            input: source,
            output,
            extension,
            in_place,
            dry_run,
            revert,
            recursive,
            filter: _,
            rom_filter: _,
            no_extract,
            select,
            revert_marker,
            force,
            threading: ThreadArgs { threads },
        } = args;
        let operation = if revert {
            TrimOperation::Revert
        } else {
            TrimOperation::Trim
        };
        let context = self.context(threads);
        let thread_execution = context.single_thread_execution();
        // Pre-collection validation failures (bad extension, nothing collected,
        // too many sources for --output) have no determined trim kind yet, so
        // they carry no format. Kind-specific reports below use the format
        // derived from the collected sources.
        let fail_error = |stage: &str, error: RomWeaverError| {
            OperationReport::failed_with_error(
                OperationFamily::Command,
                None,
                stage,
                error,
                thread_execution.clone(),
            )
        };
        if !rom_filter && filter_patches_only {
            return self.finish(
                "trim",
                fail_error("validate", RomWeaverError::usage(
                    "trim does not support a patch-only archive filter; omit --filter, or use --no-filter to consider every file",
                )),
            );
        }
        let extension = extension
            .unwrap_or_else(|| Self::default_trim_extension_pattern(operation).to_string());
        let extension = match Self::normalize_trim_extension(&extension) {
            Ok(value) => value,
            Err(error) => {
                return self.finish("trim", fail_error("validate", error));
            }
        };

        if let Some(report) = self.require_readable_trim_inputs(&source, &thread_execution) {
            return self.finish("trim", report);
        }

        if no_extract
            && !select.is_empty()
            && let Some(first) = source.first()
        {
            return self.finish(
                "trim",
                fail_error(
                    "validate",
                    source_resolution::select_without_archive("--select", first, true),
                ),
            );
        }

        let mut skips = TrimSkips::default();
        let mut cleanup_paths: Vec<PathBuf> = Vec::new();
        let selection = RefCell::new(TrimSelection::new(&select));
        let collect_options = TrimCollectOptions {
            recursive,
            rom_filter,
            no_extract,
            in_place,
            selection: &selection,
            context: &context,
        };
        let trim_sources = match self.collect_trim_input_files(
            &source,
            collect_options,
            &mut cleanup_paths,
            &mut skips,
        ) {
            Ok(paths) => paths,
            Err(error) => {
                Self::cleanup_temp_paths(&cleanup_paths);
                return self.finish("trim", fail_error("validate", error));
            }
        };

        if let Err(error) =
            Self::require_select_reached(&select, &source, &trim_sources, selection.into_inner())
        {
            Self::cleanup_temp_paths(&cleanup_paths);
            return self.finish("trim", fail_error("validate", error));
        }

        let named = Self::named_trim_files(&source);
        let (trim_sources, skipped_outputs) = if in_place || output.is_some() {
            (trim_sources, Vec::new())
        } else {
            Self::split_trim_outputs(trim_sources, &named, &extension, force)
        };

        // Report format reflects the kind(s) actually collected, so xiso trims are not
        // mislabeled `nds`.
        let report_format = Self::trim_report_format(&trim_sources);

        if trim_sources.is_empty() {
            Self::cleanup_temp_paths(&cleanup_paths);
            return self.finish(
                "trim",
                Self::trim_empty_report(report_format, skips, dry_run, thread_execution),
            );
        }

        if let Some(report) = self.validate_trim_output(
            output.as_deref(),
            trim_sources.len(),
            &report_format,
            dry_run,
            &thread_execution,
        ) {
            Self::cleanup_temp_paths(&cleanup_paths);
            return self.finish("trim", report);
        }

        let config = TrimBatchConfig {
            explicit_output: output.as_deref(),
            extension: &extension,
            in_place,
            dry_run,
            force,
            operation,
            revert_marker,
            context: &context,
            thread_execution: &thread_execution,
            source_count: trim_sources.len(),
            named: &named,
        };
        if let Err(error) = Self::validate_trim_batch_destinations(&trim_sources, &config) {
            Self::cleanup_temp_paths(&cleanup_paths);
            return self.finish("trim", fail_error("validate", error));
        }
        let mut state = TrimBatchState::default();
        for trim_source in &trim_sources {
            self.process_trim_source(trim_source, &config, &mut state);
        }

        let summary = TrimSummary {
            report_format,
            processed: trim_sources.len(),
            skips,
            skipped_outputs,
            dry_run,
            operation,
            irreversible_warning: Self::irreversible_trim_warning(operation, &state),
            thread_execution,
        };
        Self::cleanup_temp_paths(&cleanup_paths);
        let report = if !state.failures.is_empty() {
            Self::trim_failure_report(summary, state)
        } else {
            Self::trim_success_report(summary, state)
        };
        self.finish("trim", report)
    }

    /// Every `--select` pattern MUST pick a ROM inside an archive. A lone input that yields
    /// nothing is refused, as it is without the flag.
    fn require_select_reached(
        select: &[String],
        inputs: &[PathBuf],
        trim_sources: &[TrimSource],
        selection: TrimSelection,
    ) -> Result<()> {
        let Some(first) = inputs.first().filter(|_| !select.is_empty()) else {
            return Ok(());
        };
        if !selection.opened_archive {
            return Err(source_resolution::select_without_archive(
                "--select", first, false,
            ));
        }
        selection.matcher.ensure_all_matched()?;
        if trim_sources.is_empty() && inputs.len() == 1 && first.is_file() {
            return Err(Self::unsupported_trim_input_error(first));
        }
        Ok(())
    }

    /// Unreadable named inputs must fail up front: collection would otherwise count
    /// them as unsupported. Directories pass, since trim walks them.
    fn require_readable_trim_inputs(
        &self,
        sources: &[PathBuf],
        thread_execution: &Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        sources.iter().find_map(|named| {
            self.require_readable_path(
                "trim",
                OperationFamily::Command,
                None,
                named,
                thread_execution.clone(),
            )
        })
    }

    /// The note about skipped GameCube/Wii discs, or `None` when none were skipped.
    fn gamecube_wii_skip_note(skips: TrimSkips) -> Option<String> {
        (skips.gamecube_wii > 0).then(|| {
            format!(
                "{} GameCube/Wii disc(s) were not trimmed because trim does not support them; use `rom-weaver compress` to convert them to RVZ",
                skips.gamecube_wii
            )
        })
    }

    fn trim_empty_report(
        report_format: String,
        skips: TrimSkips,
        dry_run: bool,
        thread_execution: Option<ThreadExecution>,
    ) -> OperationReport {
        let skipped_unsupported = skips.unsupported;
        let mut label =
            format!("no trim-eligible inputs found; skipped_unsupported={skipped_unsupported}");
        if skips.gamecube_wii > 0 {
            label.push_str(&format!(
                "; GameCube/Wii discs are not trimmed (skipped_gamecube_wii={}); use `rom-weaver compress` to convert them to RVZ",
                skips.gamecube_wii
            ));
        }
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some(report_format),
            "trim",
            label,
            Some(100.0),
            thread_execution,
        );
        let mut details = json!({
            "processed": 0,
            "trimmed": 0,
            "already_target": 0,
            "skipped_unsupported": skipped_unsupported,
        });
        if skips.gamecube_wii > 0 {
            details["skipped_gamecube_wii"] = json!(skips.gamecube_wii);
        }
        if dry_run {
            details["dry_run"] = json!(true);
            details["command"] = json!("trim");
            details["writes"] = json!([]);
            details["downloads"] = json!([]);
            details["read_only"] = json!(false);
        }
        report.details = Some(details);
        report
    }

    fn validate_trim_output(
        &self,
        output: Option<&Path>,
        source_count: usize,
        report_format: &str,
        dry_run: bool,
        thread_execution: &Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        if !dry_run
            && let Some(report) = output.and_then(|output| {
                self.require_writable_output_parent(
                    "trim",
                    OperationFamily::Container,
                    Some(report_format.to_string()),
                    output,
                    thread_execution.clone(),
                )
            })
        {
            return Some(report);
        }

        if output.is_some() && source_count != 1 {
            return Some(OperationReport::failed(
                OperationFamily::Command,
                None,
                "validate",
                "--output requires exactly one trim-eligible source file".to_string(),
                thread_execution.clone(),
            ));
        }
        None
    }

    fn irreversible_trim_warning(operation: TrimOperation, state: &TrimBatchState) -> &'static str {
        if operation != TrimOperation::Trim {
            ""
        } else if state.irreversible_xiso {
            "; warning=trimmed xiso output cannot be reverted to original padding; keep backup"
        } else {
            ""
        }
    }

    /// The files the user named, by canonical path. Folder arguments are left out.
    fn named_trim_files(inputs: &[PathBuf]) -> BTreeSet<PathBuf> {
        inputs
            .iter()
            .filter(|input| input.is_file())
            .map(|input| Self::trim_path_key(input))
            .collect()
    }

    /// The canonical form of `path`, or of its folder when the file does not exist yet.
    fn trim_path_key(path: &Path) -> PathBuf {
        fs::canonicalize(path).unwrap_or_else(|_| {
            let parent = path.parent().unwrap_or_else(|| Path::new("."));
            fs::canonicalize(parent)
                .unwrap_or_else(|_| parent.to_path_buf())
                .join(path.file_name().unwrap_or_default())
        })
    }

    /// The file on disk a source came from: itself, or the archive that holds it.
    fn trim_source_file(source: &TrimSource) -> &Path {
        source.archive_origin.as_deref().unwrap_or(&source.path)
    }

    /// The name of an extracted ROM inside its archive, or `None` for a loose file.
    fn trim_source_member(source: &TrimSource) -> Option<String> {
        source.archive_origin.as_ref()?;
        let member = source
            .repack_root
            .as_ref()
            .and_then(|root| source.path.strip_prefix(root).ok())
            .or_else(|| source.path.file_name().map(Path::new))
            .unwrap_or(&source.path);
        Some(member.display().to_string())
    }

    /// How a message names a source: its path, or `ARCHIVE (MEMBER)`.
    fn trim_source_label(source: &TrimSource) -> String {
        trim_subject(
            &Self::trim_source_file(source).display().to_string(),
            Self::trim_source_member(source).as_deref(),
        )
    }

    /// Splits off scanned outputs of other sources, so a rerun does not trim them. Keeps
    /// user-named files, multi-ROM archives (trim packs one ROM per archive) and, under `--force`,
    /// self-overwriting sources, so that clash is still reported.
    fn split_trim_outputs(
        sources: Vec<TrimSource>,
        named: &BTreeSet<PathBuf>,
        extension: &str,
        force: bool,
    ) -> (Vec<TrimSource>, Vec<PathBuf>) {
        let files: Vec<PathBuf> = sources
            .iter()
            .map(|source| Self::trim_path_key(Self::trim_source_file(source)))
            .collect();
        let outputs: Vec<PathBuf> = sources
            .iter()
            .map(|source| Self::trim_path_key(&Self::sibling_trim_output_path(source, extension)))
            .collect();
        let mut sources_per_file = BTreeMap::new();
        let mut producers = BTreeMap::new();
        for (index, (file, output)) in files.iter().zip(&outputs).enumerate() {
            *sources_per_file.entry(file).or_insert(0_usize) += 1;
            if file != output {
                producers
                    .entry((output, sources[index].kind.mode_label()))
                    .or_insert(index);
            }
        }
        let producer_of = |index: usize| -> Option<usize> {
            let file = &files[index];
            if named.contains(file)
                || sources_per_file[file] > 1
                || (force && *file == outputs[index])
            {
                return None;
            }
            producers
                .get(&(file, sources[index].kind.mode_label()))
                .copied()
        };
        // Archives can name each other's outputs in a loop, which has no original to trace back to.
        let is_output = |index: usize| {
            let mut current = index;
            for _ in 0..sources.len() {
                match producer_of(current) {
                    Some(producer) => current = producer,
                    None => return current != index,
                }
            }
            false
        };
        let is_output: Vec<bool> = (0..sources.len()).map(is_output).collect();
        let mut kept = Vec::new();
        let mut skipped = Vec::new();
        for (source, is_output) in sources.into_iter().zip(is_output) {
            if is_output {
                debug!(path = %source.path.display(), "trim skipped the output of another source");
                skipped.push(Self::trim_source_file(&source).to_path_buf());
            } else {
                kept.push(source);
            }
        }
        (kept, skipped)
    }

    /// Report the outputs of an earlier run that this one left alone, so a file that only looks
    /// like one is never passed over in silence.
    fn attach_trim_outputs(
        report: &mut OperationReport,
        kept_outputs: &[PathBuf],
        skipped_outputs: &[PathBuf],
    ) {
        const LISTED: usize = 5;
        let list = |paths: &[&PathBuf]| {
            let mut names: Vec<String> = paths
                .iter()
                .take(LISTED)
                .map(|path| format!("`{}`", path.display()))
                .collect();
            if paths.len() > LISTED {
                names.push(format!("and {} more", paths.len() - LISTED));
            }
            names.join(", ")
        };
        let paths = |paths: &[PathBuf]| -> Vec<String> {
            paths
                .iter()
                .map(|path| path.display().to_string())
                .collect()
        };
        if let Some(Value::Object(details)) = report.details.as_mut() {
            if !kept_outputs.is_empty() {
                details.insert("kept_outputs".into(), json!(paths(kept_outputs)));
            }
            if !skipped_outputs.is_empty() {
                details.insert("skipped_outputs".into(), json!(paths(skipped_outputs)));
            }
        }
        let mut warnings = Vec::new();
        if !kept_outputs.is_empty() {
            warnings.push(format!(
                "{} output(s) already exist and were left as they are; pass --force to write them again: {}",
                kept_outputs.len(),
                list(&kept_outputs.iter().collect::<Vec<_>>())
            ));
        }
        let kept: BTreeSet<PathBuf> = kept_outputs
            .iter()
            .map(|path| Self::trim_path_key(path))
            .collect();
        let unlisted: Vec<&PathBuf> = skipped_outputs
            .iter()
            .filter(|path| !kept.contains(&Self::trim_path_key(path)))
            .collect();
        if !unlisted.is_empty() {
            warnings.push(format!(
                "{} file(s) were not used as input because they are the outputs of other files in this run: {}",
                unlisted.len(),
                list(&unlisted)
            ));
        }
        Self::append_report_warnings(report, warnings);
    }

    fn trim_failure_report(summary: TrimSummary, state: TrimBatchState) -> OperationReport {
        let TrimSummary {
            report_format,
            processed,
            skips,
            skipped_outputs,
            dry_run,
            operation,
            irreversible_warning,
            thread_execution,
        } = summary;
        let first_error_kind = state
            .failures
            .first()
            .and_then(|failure| failure.error_kind);
        let failures: Vec<Value> = state.failures.iter().map(TrimFailure::to_json).collect();
        let details = json!({
            "processed": processed,
            "operation": match operation {
                TrimOperation::Trim => "trim",
                TrimOperation::Revert => "revert",
            },
            "trimmed": state.trimmed_count,
            "changed": state.trimmed_count,
            "already_target": state.already_trimmed_count,
            "failed": failures.len(),
            "failures": failures,
            "skipped_unsupported": skips.unsupported,
            "mode_counts": state.mode_counts,
            "dry_run": dry_run,
            "writes": state.planned_outputs,
        });
        let first_failure = details["failures"]
            .get(0)
            .map(|failure| {
                let (subject, message) = trim_failure_parts(failure);
                format!("{subject}: {message}")
            })
            .unwrap_or_default();
        let label = match trim_failure_summary(&details) {
            Some(summary) => format!("{summary}; first failure: {first_failure}"),
            None => first_failure,
        };
        let mut report = OperationReport::failed(
            OperationFamily::Command,
            Some(report_format),
            "trim",
            label,
            thread_execution,
        );
        report.error_kind = first_error_kind;
        report.details = Some(details);
        Self::attach_trim_outputs(&mut report, &state.kept_outputs, &skipped_outputs);
        Self::attach_gamecube_wii_skips(&mut report, skips);
        let emitted = Self::build_emitted_file_detail_values(
            report.details.as_ref(),
            &state.emitted_outputs,
            None,
        );
        report = Self::set_emitted_files_detail(report, emitted);
        if let Some(warning) = irreversible_warning.strip_prefix("; warning=") {
            Self::append_report_warnings(&mut report, [warning.to_string()]);
        }
        report
    }

    /// Record skipped GameCube/Wii discs: a `skipped_gamecube_wii` count plus a warning that
    /// points to `compress`, so every output mode shows it.
    fn attach_gamecube_wii_skips(report: &mut OperationReport, skips: TrimSkips) {
        let Some(note) = Self::gamecube_wii_skip_note(skips) else {
            return;
        };
        if let Some(Value::Object(details)) = report.details.as_mut() {
            details.insert(
                "skipped_gamecube_wii".to_string(),
                json!(skips.gamecube_wii),
            );
        }
        Self::append_report_warnings(report, [note]);
    }

    fn trim_success_report(summary: TrimSummary, state: TrimBatchState) -> OperationReport {
        let TrimSummary {
            report_format,
            processed,
            skips,
            skipped_outputs,
            dry_run,
            operation,
            irreversible_warning,
            thread_execution,
        } = summary;
        let skipped_unsupported = skips.unsupported;
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some(report_format),
            "trim",
            match state.single_detail {
                Some(single_detail) => format!(
                    "{single_detail}; {}; processed={} trimmed={} already_trimmed={} changed={} already_target={} skipped_unsupported={} mode_counts={}{}",
                    operation.summary_label(dry_run),
                    processed,
                    state.trimmed_count,
                    state.already_trimmed_count,
                    state.trimmed_count,
                    state.already_trimmed_count,
                    skipped_unsupported,
                    Self::format_mode_counts(&state.mode_counts),
                    irreversible_warning,
                ),
                None => format!(
                    "{}; processed={} trimmed={} already_trimmed={} changed={} already_target={} skipped_unsupported={} mode_counts={}{}",
                    operation.summary_label(dry_run),
                    processed,
                    state.trimmed_count,
                    state.already_trimmed_count,
                    state.trimmed_count,
                    state.already_trimmed_count,
                    skipped_unsupported,
                    Self::format_mode_counts(&state.mode_counts),
                    irreversible_warning,
                ),
            },
            Some(100.0),
            thread_execution,
        );
        if dry_run {
            report.details = Some(json!({
                "dry_run": true,
                "command": "trim",
                "writes": state.planned_outputs,
                "downloads": [],
                "read_only": false,
                "processed": processed,
                "notes": ["destination write access is not validated during dry run"],
                "trimmed": state.trimmed_count,
                "would_change": state.trimmed_count,
                "already_target": state.already_trimmed_count,
                "skipped_unsupported": skipped_unsupported,
            }));
        } else {
            report.details = Some(json!({
                "processed": processed,
                "trimmed": state.trimmed_count,
                "changed": state.trimmed_count,
                "already_target": state.already_trimmed_count,
                "skipped_unsupported": skipped_unsupported,
                "mode_counts": state.mode_counts,
            }));
            report = Self::attach_emitted_files_details(report, state.emitted_outputs, None);
        }
        if let (Some(Value::Object(details)), Some(Value::Object(metadata))) =
            (report.details.as_mut(), state.single_metadata)
        {
            details.extend(metadata);
        }
        Self::attach_trim_outputs(&mut report, &state.kept_outputs, &skipped_outputs);
        Self::attach_gamecube_wii_skips(&mut report, skips);
        if let Some(warning) = irreversible_warning.strip_prefix("; warning=") {
            Self::append_report_warnings(&mut report, [warning.to_string()]);
        }
        report
    }

    fn trim_destination(trim_source: &TrimSource, config: &TrimBatchConfig<'_>) -> PathBuf {
        if trim_source.repack_root.is_some() {
            trim_source.path.clone()
        } else if let Some(explicit_output) = config.explicit_output {
            explicit_output.to_path_buf()
        } else if config.in_place {
            trim_source.path.clone()
        } else {
            Self::sibling_trim_output_path(trim_source, config.extension)
        }
    }

    /// Where `--extension` puts the output: beside the source, or beside its archive.
    fn sibling_trim_output_path(trim_source: &TrimSource, extension: &str) -> PathBuf {
        match trim_source.archive_origin.as_ref() {
            Some(archive) => {
                Self::archive_sidecar_trim_output_path(archive, trim_source, extension)
            }
            None => Self::default_trim_output_path(trim_source, extension),
        }
    }

    fn validate_trim_batch_destinations(
        sources: &[TrimSource],
        config: &TrimBatchConfig<'_>,
    ) -> Result<()> {
        if config.in_place {
            return Ok(());
        }
        let mut outputs = BTreeMap::new();
        for source in sources {
            let output = Self::trim_destination(source, config);
            let key = Self::trim_path_key(&output);
            if let Some(previous) = outputs.insert(key, source) {
                return Err(RomWeaverError::Validation(format!(
                    "trim output collision: `{}` and `{}` both write `{}`; use separate destinations",
                    Self::trim_source_label(previous),
                    Self::trim_source_label(source),
                    output.display(),
                )));
            }
            if output.exists()
                && let Some(input) = sources.iter().find(|input| {
                    paths_refer_to_same_file(&output, &input.path)
                        || input
                            .archive_origin
                            .as_ref()
                            .is_some_and(|archive| paths_refer_to_same_file(&output, archive))
                })
            {
                return Err(RomWeaverError::Validation(format!(
                    "trim output `{}` would overwrite input `{}`; use --in-place for intentional replacement",
                    output.display(),
                    Self::trim_source_label(input),
                )));
            }
        }
        Ok(())
    }

    /// A rerun over a folder finishes what is missing. An output the user named, or one whose
    /// source they named, is refused by the overwrite guard instead.
    fn keeps_existing_trim_output(
        trim_source: &TrimSource,
        config: &TrimBatchConfig<'_>,
        output_path: &Path,
    ) -> bool {
        !config.force
            && config.explicit_output.is_none()
            && output_path.is_file()
            && !config
                .named
                .contains(&Self::trim_path_key(Self::trim_source_file(trim_source)))
    }

    fn process_trim_source(
        &self,
        trim_source: &TrimSource,
        config: &TrimBatchConfig<'_>,
        state: &mut TrimBatchState,
    ) {
        let repack_root = trim_source.repack_root.as_ref();
        let unchanged = if repack_root.is_some() {
            match self.unchanged_repack_outcome(trim_source, config) {
                Ok(outcome) => outcome,
                Err(error) => {
                    Self::record_trim_error(state, trim_source, &error);
                    return;
                }
            }
        } else {
            None
        };
        if unchanged.is_none() && !self.confirm_trim_source_repack(trim_source, config, state) {
            return;
        }
        let output_path = Self::trim_destination(trim_source, config);
        // --in-place and archive repack rewrite the source on purpose, so the
        // overwrite guard only covers the new files --output/--extension name.
        let writes_new_file = repack_root.is_none() && !config.in_place;
        let output_plan = if writes_new_file {
            match self.plan_trim_output(trim_source.kind, &trim_source.path, &output_path) {
                Ok(plan) => plan,
                Err(error) => {
                    Self::record_trim_error(state, trim_source, &error);
                    return;
                }
            }
        } else {
            TrimOutputPlan::Direct
        };
        if writes_new_file && Self::keeps_existing_trim_output(trim_source, config, &output_path) {
            debug!(
                path = %trim_source.path.display(),
                output = %output_path.display(),
                "trim kept an existing output"
            );
            state.already_trimmed_count = state.already_trimmed_count.saturating_add(1);
            state.kept_outputs.push(output_path);
            return;
        }
        if writes_new_file
            && let Err(error) = Self::check_named_output(&output_path, config.force, config.dry_run)
        {
            Self::record_trim_error(state, trim_source, &error);
            return;
        }
        let output_label = if let Some(archive) = trim_source
            .archive_origin
            .as_ref()
            .filter(|_| repack_root.is_some() && unchanged.is_none())
        {
            format!("repack `{}`", archive.display())
        } else if config.in_place {
            // Also an archive that needs no repack.
            "in-place".to_string()
        } else {
            output_path.display().to_string()
        };
        self.emit_running(
            OperationLabel {
                command: "trim",
                family: OperationFamily::Command,
                format: Some(trim_source.kind.mode_label()),
            },
            config.operation.stage(),
            format!(
                "{} `{}` -> `{output_label}`",
                config.operation.running_label(config.dry_run),
                trim_source.path.display()
            ),
            Some(0.0),
            config.thread_execution.clone(),
        );

        // Read before the run: an in-place revert removes the footer it reports.
        let revert_marker = (config.source_count == 1 && config.operation == TrimOperation::Revert)
            .then(|| {
                Self::read_revert_footer(&trim_source.path).is_ok_and(|footer| footer.is_some())
            });
        let trim_result = match unchanged {
            Some(outcome) => Ok(outcome),
            None => self
                .trim_file_into_output(
                    &trim_source.path,
                    &output_path,
                    &output_plan,
                    TrimRequest {
                        in_place: config.in_place || repack_root.is_some(),
                        dry_run: config.dry_run,
                        operation: config.operation,
                        kind: trim_source.kind,
                        revert_marker: config.revert_marker,
                    },
                    config.context,
                )
                .and_then(|outcome| {
                    if let Some(repack_root) = repack_root
                        && !config.dry_run
                    {
                        let archive = Self::trim_source_file(trim_source);
                        self.repack_archive(archive, repack_root, config.context)?;
                    }
                    Ok(outcome)
                }),
        };
        match trim_result {
            Ok(outcome) => {
                let destination = trim_source
                    .archive_origin
                    .as_ref()
                    .filter(|_| repack_root.is_some())
                    .unwrap_or(&outcome.output_path);
                if config.dry_run {
                    let destination = destination.display().to_string();
                    if !state.planned_outputs.contains(&destination) {
                        state.planned_outputs.push(destination);
                    }
                } else if !state.emitted_outputs.contains(destination) {
                    state.emitted_outputs.push(destination.clone());
                }
                // A finished output must leave the cancel registry, or a later
                // Ctrl-C in this batch would delete it along with the file in
                // flight.
                if writes_new_file && !config.dry_run {
                    rom_weaver_core::complete_in_progress_output(&output_path);
                }
                // The format of what the run wrote, so a caller that named the destination without
                // an extension learns it from the same run instead of probing or running twice.
                if config.source_count == 1 && trim_source.kind == TrimInputKind::Xiso {
                    let mut metadata = serde_json::Map::new();
                    // An archive repack rewrites the archive, so the trimmed image's own format
                    // does not describe the file the run emitted.
                    if repack_root.is_none() {
                        let packed_format = match &output_plan {
                            TrimOutputPlan::Pack { handler, .. } => Some(handler.descriptor().name),
                            TrimOutputPlan::Direct => None,
                        };
                        let direct_format = trim_source.kind.direct_output_format();
                        metadata.insert(
                            "output_format".into(),
                            json!(packed_format.or(direct_format)),
                        );
                    }
                    state.single_metadata = Some(Value::Object(metadata));
                }
                // Whether a revert restores recorded padding or reconstructs it by convention, so a
                // caller can tell a marked trim apart from a merely unpadded file.
                if let Some(revert_marker) = revert_marker {
                    trace!(revert_marker, path = %trim_source.path.display(), "trim revert footer probe");
                    let metadata = state
                        .single_metadata
                        .get_or_insert_with(|| Value::Object(serde_json::Map::new()));
                    if let Value::Object(metadata) = metadata {
                        metadata.insert("revert_marker".into(), json!(revert_marker));
                    }
                }
                Self::record_trim_outcome(outcome, config, state);
            }
            Err(error) => {
                // A rerun counts any file at the output path as already trimmed.
                discard_in_progress_output(&output_path);
                Self::record_trim_error(state, trim_source, &error);
            }
        }
    }

    /// The outcome of an `--in-place` archive whose ROM is already at its target size, or `None`
    /// when the archive has to be rebuilt. Measured without writing, so an archive with nothing to
    /// change is neither confirmed nor touched.
    fn unchanged_repack_outcome(
        &self,
        trim_source: &TrimSource,
        config: &TrimBatchConfig<'_>,
    ) -> Result<Option<NdsTrimOutcome>> {
        let outcome = self.trim_file(
            &trim_source.path,
            &trim_source.path,
            TrimRequest {
                in_place: true,
                dry_run: true,
                operation: config.operation,
                kind: trim_source.kind,
                revert_marker: config.revert_marker,
            },
        )?;
        trace!(
            archive = %Self::trim_source_file(trim_source).display(),
            already_target_size = outcome.already_target_size,
            "measured the ROM of an in-place archive"
        );
        Ok(outcome.already_target_size.then_some(outcome))
    }

    fn confirm_trim_source_repack(
        &self,
        trim_source: &TrimSource,
        config: &TrimBatchConfig<'_>,
        state: &mut TrimBatchState,
    ) -> bool {
        let Some(repack_root) = trim_source.repack_root.as_ref() else {
            return true;
        };
        let archive = trim_source
            .archive_origin
            .as_ref()
            .expect("repack source carries its archive origin");
        let confirmation = self
            .reject_xiso_chd_repack(archive, &trim_source.path, trim_source.kind)
            .and_then(|()| {
                self.confirm_archive_repack(
                    archive,
                    repack_root,
                    &trim_source.path,
                    trim_source.kind,
                    config.dry_run,
                )
            });
        match confirmation {
            Ok(true) => true,
            Ok(false) => {
                Self::record_trim_failure(
                    state,
                    trim_source,
                    format!(
                        "--in-place repack declined for `{}`; archive left unchanged",
                        archive.display()
                    ),
                    None,
                );
                false
            }
            Err(error) => {
                Self::record_trim_error(state, trim_source, &error);
                self.emit_running(
                    OperationLabel {
                        command: "trim",
                        family: OperationFamily::Command,
                        format: Some(trim_source.kind.mode_label()),
                    },
                    config.operation.stage(),
                    error.to_string(),
                    None,
                    config.thread_execution.clone(),
                );
                false
            }
        }
    }

    /// An in-place repack rebuilds the archive in its own format, and the engine refuses to store an
    /// Xbox XISO as CHD. Reject it before anything is trimmed so dry and real runs agree, instead of
    /// failing in CHD create after the work is done.
    fn reject_xiso_chd_repack(
        &self,
        archive: &Path,
        rom_path: &Path,
        kind: TrimInputKind,
    ) -> Result<()> {
        if kind != TrimInputKind::Xiso
            || !self
                .containers
                .probe(archive)
                .is_some_and(|handler| handler.descriptor().matches_name("chd"))
        {
            return Ok(());
        }
        debug!(
            archive = %archive.display(),
            payload = %rom_path.display(),
            "trim --in-place rejected: Xbox XISO inside a CHD cannot be repacked as CHD"
        );
        Err(RomWeaverError::Validation(format!(
            "`{}` holds an Xbox XISO image, which cannot be stored as CHD, so --in-place cannot repack it: use --output <name>.xiso, <name>.zip, or <name>.7z",
            archive.display()
        )))
    }

    fn record_trim_error(
        state: &mut TrimBatchState,
        trim_source: &TrimSource,
        error: &RomWeaverError,
    ) {
        Self::record_trim_failure(state, trim_source, error.to_string(), Some(error.kind()));
    }

    fn record_trim_failure(
        state: &mut TrimBatchState,
        trim_source: &TrimSource,
        mut message: String,
        error_kind: Option<rom_weaver_core::RomWeaverErrorKind>,
    ) {
        let member = Self::trim_source_member(trim_source);
        if let Some(member) = &member {
            // The extracted copy is gone by the time the user reads this.
            message = message.replace(&trim_source.path.display().to_string(), member);
        }
        state.failures.push(TrimFailure {
            path: Self::trim_source_file(trim_source).to_path_buf(),
            member,
            message,
            error_kind,
        });
    }

    fn record_trim_outcome(
        outcome: NdsTrimOutcome,
        config: &TrimBatchConfig<'_>,
        state: &mut TrimBatchState,
    ) {
        let mode_count = state.mode_counts.entry(outcome.mode).or_insert(0);
        *mode_count = mode_count.saturating_add(1);
        if config.operation == TrimOperation::Trim && !outcome.revert_supported {
            state.irreversible_xiso |= outcome.mode == TrimInputKind::Xiso.mode_label();
        }
        if outcome.already_target_size {
            state.already_trimmed_count = state.already_trimmed_count.saturating_add(1);
        } else {
            state.trimmed_count = state.trimmed_count.saturating_add(1);
        }
        if config.source_count == 1 {
            let status = match (outcome.already_target_size, config.operation) {
                (true, TrimOperation::Trim) => "already-trimmed",
                (true, TrimOperation::Revert) => "already-untrimmed",
                (false, TrimOperation::Trim) => "trimmed",
                (false, TrimOperation::Revert) => "reverted",
            };
            let result_size_label = match config.operation {
                TrimOperation::Trim => "trimmed_size",
                TrimOperation::Revert => "reverted_size",
            };
            state.single_detail = Some(format!(
                "{status} mode={} original_size={} {result_size_label}={} preserved_download_play_cert={} revert_supported={} output={}",
                outcome.mode,
                outcome.original_size,
                outcome.result_size,
                outcome.preserved_download_play_cert,
                outcome.revert_supported,
                outcome.output_path.display()
            ));
        }
    }

    /// Report `format` for a trim run: the shared trim kind's label when every
    /// collected source is the same kind (so an xiso batch is not
    /// mislabeled `nds`), or a generic `trim` when the kinds differ or none were
    /// collected.
    fn trim_report_format(sources: &[TrimSource]) -> String {
        let mut kinds = sources.iter().map(|source| source.kind);
        match kinds.next() {
            Some(first) if kinds.all(|kind| kind == first) => first.mode_label().to_string(),
            _ => "trim".to_string(),
        }
    }

    /// Files staged for repack besides the ROM being trimmed, used to decide whether `--in-place`
    /// needs confirmation before rewriting the archive.
    pub(super) fn repack_other_files(repack_root: &Path, rom_path: &Path) -> Result<Vec<PathBuf>> {
        let mut others = Vec::new();
        let mut directories = vec![repack_root.to_path_buf()];
        while let Some(directory) = directories.pop() {
            for entry in fs::read_dir(&directory)? {
                let path = entry?.path();
                if path.is_dir() {
                    directories.push(path);
                } else if path.is_file() && path != rom_path {
                    others.push(path);
                }
            }
        }
        others.sort();
        Ok(others)
    }

    /// Decide whether an `--in-place` archive repack may proceed. Archives that only contain the
    /// ROM repack freely. When other files are present the rewrite is destructive, so a dry run
    /// just reports it, non-interactive runs fail, and interactive runs prompt for confirmation.
    pub(super) fn confirm_archive_repack(
        &self,
        archive: &Path,
        repack_root: &Path,
        rom_path: &Path,
        kind: TrimInputKind,
        dry_run: bool,
    ) -> Result<bool> {
        let others = Self::repack_other_files(repack_root, rom_path)?;
        trace!(
            archive = %archive.display(),
            other_file_count = others.len(),
            dry_run,
            interactive = self.interactive_selection_enabled,
            "evaluating in-place archive repack confirmation"
        );
        if others.is_empty() {
            return Ok(true);
        }
        if dry_run {
            self.emit_running(
                OperationLabel {
                    command: "trim",
                    family: OperationFamily::Command,
                    format: Some(kind.mode_label()),
                },
                "trim",
                format!(
                    "would repack `{}` in place, preserving {} other file(s)",
                    archive.display(),
                    others.len()
                ),
                None,
                None,
            );
            return Ok(true);
        }
        // `--yes` is the scripted answer to the same question the prompt asks.
        if self.assume_yes {
            return Ok(true);
        }
        if !self.interactive_selection_enabled {
            return Err(RomWeaverError::Validation(format!(
                "refusing to repack `{}` in place: it contains {} other file(s) that would be rewritten; pass --yes to confirm, rerun in an interactive terminal, or omit --in-place to write the trimmed ROM beside the archive",
                archive.display(),
                others.len()
            )));
        }

        let heading = format!(
            "About to repack `{}` in place. This rewrites the archive and preserves {} other file(s):",
            archive.display(),
            others.len()
        );
        let detail_lines = others
            .iter()
            .map(|other| {
                other
                    .strip_prefix(repack_root)
                    .unwrap_or(other)
                    .display()
                    .to_string()
            })
            .collect::<Vec<_>>();
        Ok(self.prompter.confirm(&heading, &detail_lines))
    }

    /// Rebuild `archive` from the trimmed contents staged in `repack_root`, writing to a temporary
    /// sibling file first and renaming over the original so a failed build never destroys it. A
    /// symlink keeps pointing at the archive, and the archive keeps its permissions.
    pub(super) fn repack_archive(
        &self,
        archive: &Path,
        repack_root: &Path,
        context: &OperationContext,
    ) -> Result<()> {
        let Some(handler) = self.containers.probe(archive) else {
            return Err(RomWeaverError::Validation(format!(
                "cannot repack `{}`: no container handler matched the original archive",
                archive.display()
            )));
        };
        let format = handler.descriptor().name.to_string();
        if !handler.capabilities().create {
            return Err(RomWeaverError::Validation(format!(
                "cannot repack `{}`: the `{format}` format cannot be recreated",
                archive.display()
            )));
        }

        let mut inputs = fs::read_dir(repack_root)?
            .map(|entry| entry.map(|entry| entry.path()))
            .collect::<std::result::Result<Vec<_>, _>>()?;
        inputs.sort();
        if inputs.is_empty() {
            return Err(RomWeaverError::Validation(format!(
                "cannot repack `{}`: staged contents are empty",
                archive.display()
            )));
        }

        let target = fs::canonicalize(archive).unwrap_or_else(|_| archive.to_path_buf());
        let parent = target
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        let file_name = target
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("archive");
        let mut temp_output = parent.join(format!("{file_name}.rwtrim-repack"));
        for index in 1usize.. {
            if !temp_output.exists() {
                break;
            }
            temp_output = parent.join(format!("{file_name}.rwtrim-repack-{index}"));
        }

        self.emit_running(
            OperationLabel {
                command: "trim",
                family: OperationFamily::Container,
                format: Some(handler.descriptor().name),
            },
            "create",
            format!("repacking `{}`", archive.display()),
            None,
            Some(context.plan_threads(handler.capabilities().create_threads.clone())),
        );
        trace!(
            archive = %archive.display(),
            format = %format,
            input_count = inputs.len(),
            temp_output = %temp_output.display(),
            "rebuilding archive for in-place trim repack"
        );

        let request = ContainerCreateRequest {
            rvz_block_size: None,
            archive_names: None,
            inputs,
            output: temp_output.clone(),
            format: format.clone(),
            codec: None,
            level: None,
            parent: None,
            overwrite: true,
        };
        let report = match handler.create(&request, context) {
            Ok(report) => report,
            Err(error) => {
                // A failed or cancelled create leaves a partial archive.
                let _ = fs::remove_file(&temp_output);
                return Err(error);
            }
        };
        if report.status != OperationStatus::Succeeded {
            let _ = fs::remove_file(&temp_output);
            return Err(RomWeaverError::Validation(format!(
                "repack of `{}` failed: {}",
                archive.display(),
                report.label
            )));
        }

        if let Ok(metadata) = fs::metadata(&target) {
            let _ = fs::set_permissions(&temp_output, metadata.permissions());
        }
        if let Err(error) = fs::rename(&temp_output, &target) {
            let _ = fs::remove_file(&temp_output);
            return Err(RomWeaverError::Validation(format!(
                "repack of `{}` could not replace the original archive: {error}",
                archive.display()
            )));
        }
        Ok(())
    }
}

/// The file and message of one entry of a trim report's `failures`.
pub(super) fn trim_failure_parts(failure: &Value) -> (String, &str) {
    let text = |key: &str| failure.get(key).and_then(Value::as_str);
    let subject = trim_subject(text("path").unwrap_or_default(), text("member"));
    (subject, text("message").unwrap_or_default())
}

fn trim_subject(path: &str, member: Option<&str>) -> String {
    match member {
        Some(member) => format!("{path} ({member})"),
        None => path.to_string(),
    }
}

/// The closing line of a trim batch with failures. A single file needs none: its failure says it all.
pub(super) fn trim_failure_summary(details: &Value) -> Option<String> {
    let count = |key: &str| details.get(key).and_then(Value::as_u64).unwrap_or(0);
    let processed = count("processed");
    if processed <= 1 {
        return None;
    }
    let dry_run = details.get("dry_run").and_then(Value::as_bool) == Some(true);
    let (action, done, unchanged) = if details.get("operation") == Some(&json!("revert")) {
        ("restore", "restored", "already full size")
    } else {
        ("trim", "trimmed", "already trimmed")
    };
    let (failed_to, would_be) = if dry_run {
        ("would fail to", "would be ")
    } else {
        ("failed to", "")
    };
    Some(format!(
        "{} of {processed} files {failed_to} {action}; {} {would_be}{done}, {} {unchanged}",
        count("failed"),
        count("trimmed"),
        count("already_target"),
    ))
}

/// Commits a staged create output, keeping the original when a late cancel or commit fails.
pub(super) fn commit_staged_output(
    context: &OperationContext,
    staged_output: StagedOutput,
    mut report: OperationReport,
    destination: &Path,
) -> Result<OperationReport> {
    let staged_path = staged_output.path().to_path_buf();
    if staged_output.is_staged() {
        if report.status == OperationStatus::Succeeded {
            context
                .cancel()
                .check()
                .and_then(|()| staged_output.commit())?;
        }
        report = rename_reported_path(report, &staged_path, destination);
    } else if report.status != OperationStatus::Succeeded {
        discard_in_progress_output(destination);
    }
    Ok(report)
}

/// A staged create reports the sibling it wrote; name the output the user asked for.
pub(super) fn rename_reported_path(
    mut report: OperationReport,
    from: &Path,
    to: &Path,
) -> OperationReport {
    fn replace_strings(value: &mut Value, from: &str, to: &str) {
        match value {
            Value::String(text) if text.contains(from) => *text = text.replace(from, to),
            Value::Array(items) => items
                .iter_mut()
                .for_each(|item| replace_strings(item, from, to)),
            Value::Object(map) => map
                .values_mut()
                .for_each(|item| replace_strings(item, from, to)),
            _ => {}
        }
    }
    let (from, to) = (from.display().to_string(), to.display().to_string());
    report.label = report.label.replace(&from, &to);
    if let Some(details) = report.details.as_mut() {
        replace_strings(details, &from, &to);
    }
    report
}

pub(super) fn ensure_compress_preserves_inputs(
    inputs: &[PathBuf],
    output: &Path,
    format: &str,
) -> Result<()> {
    let targets = compress_preserved_target_paths(output, format)?;
    if targets.is_empty() {
        return Ok(());
    }
    let mut pending = inputs.to_vec();
    push_sheet_references(inputs, format, &mut pending)?;
    while let Some(input) = pending.pop() {
        if let Some(target) = targets.iter().find(|target| {
            paths_refer_to_same_file(&input, target)
                || rom_weaver_containers::is_split_disc_collision(&input, target, Some(format))
        }) {
            return Err(RomWeaverError::Validation(format!(
                "compression output `{}` refers to input `{}`; choose a separate output file",
                target.display(),
                input.display()
            )));
        }
        if input.is_dir() {
            push_directory_inputs(&input, &mut pending)?;
        }
    }
    Ok(())
}

fn compress_preserved_target_paths(output: &Path, format: &str) -> Result<Vec<PathBuf>> {
    if !format.eq_ignore_ascii_case("wbfs") {
        return Ok(if output.exists() {
            vec![output.to_path_buf()]
        } else {
            Vec::new()
        });
    }
    let mut targets = vec![output.to_path_buf()];
    for part in rom_weaver_containers::wbfs_existing_continuation_parts(output)? {
        if !targets
            .iter()
            .any(|target| paths_refer_to_same_file(target, &part))
        {
            targets.push(part);
        }
    }
    Ok(targets)
}

fn push_sheet_references(
    inputs: &[PathBuf],
    format: &str,
    pending: &mut Vec<PathBuf>,
) -> Result<()> {
    let reads_tracks = format.eq_ignore_ascii_case("chd") || format.eq_ignore_ascii_case("pbp");
    for input in inputs
        .iter()
        .filter(|input| detect_disc_sheet(input).is_some())
    {
        match disc_sheet_files(input) {
            Ok(files) => pending.extend(files),
            Err(error) if reads_tracks => return Err(error),
            // The other formats store the sheet as it is, so one that cannot be parsed is fine.
            Err(error) => trace!(sheet = %input.display(), %error, "sheet names no tracks"),
        }
    }
    Ok(())
}

/// The files a `.cue`/`.gdi` names, plus the sheet of the other kind beside it and its files.
fn disc_sheet_files(sheet: &Path) -> Result<Vec<PathBuf>> {
    let other_extension = match detect_disc_sheet(sheet) {
        Some(DiscSheetKind::Cue) => "gdi",
        _ => "cue",
    };
    let neighbor = Some(sheet.with_extension(other_extension)).filter(|path| path.is_file());
    let mut files = Vec::new();
    for sheet in std::iter::once(sheet).chain(neighbor.as_deref()) {
        let parent = sheet.parent().unwrap_or_else(|| Path::new("."));
        files.extend(
            enumerate_disc_sheet_file_names(sheet)?
                .into_iter()
                .map(|name| parent.join(name.replace('\\', "/"))),
        );
    }
    files.extend(neighbor);
    Ok(files)
}

/// The refusal for an output that is also a file the conversion reads.
pub(super) fn source_track_is_output(path: &Path) -> RomWeaverError {
    RomWeaverError::Validation(format!(
        "`{}` is both a source track and an output; choose a different --output",
        path.display()
    ))
}

/// Refuse an `output` that is a file `input` names as a disc sheet, so `--force` cannot replace it.
pub(super) fn ensure_output_is_not_a_sheet_file(input: &Path, output: &Path) -> Result<()> {
    if detect_disc_sheet(input).is_none() || !output.exists() {
        return Ok(());
    }
    if disc_sheet_files(input)?
        .iter()
        .any(|file| paths_refer_to_same_file(file, output))
    {
        return Err(source_track_is_output(output));
    }
    Ok(())
}

fn push_directory_inputs(input: &Path, pending: &mut Vec<PathBuf>) -> Result<()> {
    for entry in fs::read_dir(input)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_file() || kind.is_dir() {
            pending.push(entry.path());
        }
    }
    Ok(())
}

/// Whether `path` is an XDVDFS image, judged by content. Misnamed or unreadable files are not.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn is_xdvdfs_image(path: &Path) -> bool {
    File::open(path).is_ok_and(|file| XdvdfsOffsetWrapper::new(BufReader::new(file)).is_ok())
}

#[cfg(test)]
mod trim_report_format_tests {
    use std::path::PathBuf;

    use crate::{CliApp, TrimInputKind, TrimSource};

    fn source(kind: TrimInputKind) -> TrimSource {
        TrimSource {
            path: PathBuf::from("rom.bin"),
            kind,
            archive_origin: None,
            repack_root: None,
        }
    }

    #[test]
    fn unanimous_kind_uses_that_kinds_label() {
        let sources = vec![source(TrimInputKind::Xiso), source(TrimInputKind::Xiso)];
        assert_eq!(CliApp::trim_report_format(&sources), "xiso");
    }

    #[test]
    fn single_xiso_is_not_mislabeled_nds() {
        let sources = vec![source(TrimInputKind::Xiso)];
        assert_eq!(CliApp::trim_report_format(&sources), "xiso");
    }

    #[test]
    fn mixed_kinds_fall_back_to_generic_trim() {
        let sources = vec![
            source(TrimInputKind::NdsFamily),
            source(TrimInputKind::Xiso),
        ];
        assert_eq!(CliApp::trim_report_format(&sources), "trim");
    }

    #[test]
    fn empty_sources_fall_back_to_generic_trim() {
        assert_eq!(CliApp::trim_report_format(&[]), "trim");
    }
}
