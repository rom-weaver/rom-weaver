use super::*;
use rom_weaver_core::paths_refer_to_same_file;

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
}

#[derive(Default)]
struct TrimBatchState {
    trimmed_count: usize,
    already_trimmed_count: usize,
    failed_count: usize,
    first_error: Option<String>,
    first_error_kind: Option<rom_weaver_core::RomWeaverErrorKind>,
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
    create_threads: Option<ThreadExecution>,
}

/// Batch-level totals that the final trim report needs.
struct TrimSummary {
    report_format: String,
    processed: usize,
    skips: TrimSkips,
    dry_run: bool,
    operation: TrimOperation,
    irreversible_warning: &'static str,
    thread_execution: Option<ThreadExecution>,
}

impl CliApp {
    pub(super) fn run_compress(&self, args: CompressCommand) -> AppRunOutcome {
        match self.suggest_trim_for_xiso(&args) {
            Some(outcome) => outcome,
            None => self.run_compress_command(args),
        }
    }

    fn run_compress_command(&self, args: CompressCommand) -> AppRunOutcome {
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
            level: level_profile,
            parent,
            force,
            dry_run,
            threading: ThreadArgs { threads },
        } = args;
        let requested_format = match format {
            Some(value) => {
                let trimmed = value.trim();
                if trimmed.is_empty() {
                    return self.finish(
                        "compress",
                        OperationReport::failed(
                            OperationFamily::Container,
                            None,
                            "validate",
                            "--format cannot be empty",
                            None,
                        ),
                    );
                }
                Some(trimmed.to_string())
            }
            None => None,
        };

        let context = self.context(threads);
        let probe_threads = context.single_thread_execution();
        if rvz_block_size.is_some() {
            let validation = self
                .resolve_container_output_format(
                    requested_format.as_deref(),
                    &output,
                    "--format",
                    "",
                )
                .and_then(|resolution| {
                    ContainerCreateRequest::validate_rvz_block_size(
                        &resolution.format,
                        rvz_block_size,
                    )
                });
            if let Err(error) = validation {
                return self.finish(
                    "compress",
                    OperationReport::failed_with_error(
                        OperationFamily::Container,
                        requested_format.clone(),
                        "validate",
                        error,
                        probe_threads,
                    ),
                );
            }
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
        let mut plan = plan;
        plan.rvz_block_size = rvz_block_size;
        if let Some(parent) = parent {
            let refusal = self
                .require_readable_file(
                    OperationFamily::Container,
                    Some(plan.resolved_format.clone()),
                    &parent,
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
                            probe_threads.clone(),
                        )
                    })
                });
            if let Some(report) = refusal {
                return self.finish("compress", report);
            }
            plan.parent = Some(parent);
        }
        if let Err(error) = ensure_split_wbfs_inputs_complete(&input, &plan.resolved_format)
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
            return self.finish(
                "compress",
                OperationReport::failed(
                    OperationFamily::Container,
                    Some(plan.resolved_format.clone()),
                    "validate",
                    "--entry-name requires ZIP or 7z format and one name per input",
                    probe_threads,
                ),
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

    /// `compress` cannot write an XISO, so offer `trim` for one XDVDFS input with XISO output.
    /// Returns `None` when it does not apply or the prompt is declined.
    fn suggest_trim_for_xiso(&self, args: &CompressCommand) -> Option<AppRunOutcome> {
        let [source] = args.input.as_slice() else {
            return None;
        };
        let requested_format = args.format.as_deref().map(str::trim);
        let resolution = self
            .resolve_container_output_format(requested_format, &args.output, "--format", "")
            .ok()?;
        let handler = self.containers.find_by_name(&resolution.format)?;
        if !handler.descriptor().matches_name("xiso") || handler.capabilities().create {
            return None;
        }
        if !is_xdvdfs_image(source) {
            return None;
        }
        trace!(
            source = %source.display(),
            output = %args.output.display(),
            dry_run = args.dry_run,
            assume_yes = self.assume_yes,
            interactive = self.interactive_selection_enabled,
            "compress to XISO requested for an XDVDFS image; suggesting trim"
        );
        let message = format!(
            "compress cannot write XISO, but `{}` is already an XDVDFS image, so `trim` can write the XISO to `{}`",
            source.display(),
            args.output.display()
        );
        if !args.dry_run && !self.assume_yes {
            if !self.interactive_selection_enabled {
                return Some(self.finish(
                    "compress",
                    OperationReport::failed(
                        OperationFamily::Container,
                        Some("xiso".to_string()),
                        "validate",
                        format!(
                            "{message}; pass --yes to run trim instead, rerun in an interactive terminal, or run `rom-weaver trim -i <input> -o <output>`"
                        ),
                        None,
                    ),
                ));
            }
            if !self
                .prompter
                .confirm(&format!("{message}. Run trim instead?"), &[])
            {
                return None;
            }
        }
        Some(self.run_trim(TrimCommand::rebuild_xiso(args, source)))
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
        let fail = |format: Option<String>, stage: &str, message: String| {
            Box::new(OperationReport::failed(
                OperationFamily::Container,
                format,
                stage,
                message,
                probe_threads.clone(),
            ))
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
            return Err(fail(
                Some(resolved_format.clone()),
                "probe",
                unregistered_output_format_message(&resolved_format),
            ));
        };
        let capabilities = handler.capabilities();
        if !capabilities.probe_details && !capabilities.extract && !capabilities.create {
            return Err(fail(
                Some(resolved_format.clone()),
                "probe",
                unregistered_output_format_message(&resolved_format),
            ));
        }
        if !capabilities.create {
            return Err(fail(
                Some(handler.descriptor().name.to_string()),
                "validate",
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
        report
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
            create_threads,
        } = plan;
        self.emit_running(
            OperationLabel {
                command,
                family: OperationFamily::Container,
                format: Some(handler.descriptor().name),
            },
            "create",
            format!(
                "creating {} archive from {} input(s)",
                handler.descriptor().name,
                input.len()
            ),
            None,
            create_threads.clone(),
        );
        self.emit_running(
            OperationLabel {
                command,
                family: OperationFamily::Container,
                format: Some(handler.descriptor().name),
            },
            "create",
            format!("preparing {} archive build", handler.descriptor().name),
            None,
            create_threads.clone(),
        );

        let create_failed = |error| {
            OperationReport::failed_with_error(
                OperationFamily::Container,
                Some(handler.descriptor().name.to_string()),
                "create",
                error,
                context.single_thread_execution(),
            )
        };
        // `--force` over an existing file builds a sibling first, so a failed or
        // cancelled run keeps the original.
        let staged_output = match StagedOutput::new(&output) {
            Ok(staged_output) => staged_output,
            Err(error) => return create_failed(error),
        };
        let expected_output = output;
        let request = ContainerCreateRequest {
            rvz_block_size,
            archive_names: archive_names.clone(),
            inputs: input,
            output: staged_output.path().to_path_buf(),
            format: resolved_format.clone(),
            codec,
            level,
            parent,
        };
        let mut report = handler
            .create(&request, context)
            .unwrap_or_else(create_failed);
        if staged_output.is_staged() {
            if report.status == OperationStatus::Succeeded {
                // A cancel that lands after the create still keeps the original.
                report = match context
                    .cancel()
                    .check()
                    .and_then(|()| staged_output.commit())
                {
                    Ok(()) => report,
                    Err(error) => create_failed(error),
                };
            }
            report = rename_reported_path(report, &request.output, &expected_output);
        } else if report.status != OperationStatus::Succeeded {
            discard_in_progress_output(&expected_output);
        }
        if report.status == OperationStatus::Succeeded
            && let Some(warning) = format_warning.as_deref()
        {
            report.label = format!("{}; warning: {warning}", report.label);
            Self::append_report_warnings(&mut report, [warning.to_string()]);
        }
        if report.status == OperationStatus::Succeeded {
            let finalizing_percent = if handler.descriptor().name == "rvz" {
                Some(99.0)
            } else {
                None
            };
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
            report =
                Self::attach_emitted_files_details(report, vec![expected_output], Some("archive"));
        }
        report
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
        details.insert("writes".to_string(), json!([output.display().to_string()]));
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
                fail_error("validate", RomWeaverError::Validation(
                    "trim does not support a patch-only archive filter; use --filter rom or --no-filter".into(),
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

        let mut skips = TrimSkips::default();
        let mut cleanup_paths: Vec<PathBuf> = Vec::new();
        let collect_options = TrimCollectOptions {
            recursive,
            rom_filter,
            no_extract,
            in_place,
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
            dry_run,
            operation,
            irreversible_warning: Self::irreversible_trim_warning(operation, &state),
            thread_execution,
        };
        Self::cleanup_temp_paths(&cleanup_paths);
        let report = if state.failed_count > 0 {
            Self::trim_failure_report(summary, state)
        } else {
            Self::trim_success_report(summary, state)
        };
        self.finish("trim", report)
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

    fn trim_failure_report(summary: TrimSummary, state: TrimBatchState) -> OperationReport {
        let TrimSummary {
            report_format,
            processed,
            skips,
            dry_run,
            operation,
            irreversible_warning,
            thread_execution,
        } = summary;
        let skipped_unsupported = skips.unsupported;
        let first_error_kind = state.first_error_kind;
        let mut report = OperationReport::failed(
            OperationFamily::Command,
            Some(report_format),
            "trim",
            format!(
                "{} completed with failures; processed={} trimmed={} already_trimmed={} failed={} skipped_unsupported={}; first_error={}",
                if dry_run {
                    if operation == TrimOperation::Trim {
                        "trim simulation"
                    } else {
                        "trim revert simulation"
                    }
                } else if operation == TrimOperation::Trim {
                    "trim"
                } else {
                    "trim revert"
                },
                processed,
                state.trimmed_count,
                state.already_trimmed_count,
                state.failed_count,
                skipped_unsupported,
                state.first_error.unwrap_or_else(|| "(none)".to_string()),
            ),
            thread_execution,
        );
        report.error_kind = first_error_kind;
        report.details = Some(json!({
            "processed": processed,
            "changed": state.trimmed_count,
            "already_target": state.already_trimmed_count,
            "failed": state.failed_count,
            "skipped_unsupported": skipped_unsupported,
            "mode_counts": state.mode_counts,
            "dry_run": dry_run,
            "writes": state.planned_outputs,
        }));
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
                "would_change": state.trimmed_count,
                "already_target": state.already_trimmed_count,
                "skipped_unsupported": skipped_unsupported,
            }));
        } else {
            report.details = Some(json!({
                "processed": processed,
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
        } else if let Some(archive) = trim_source.archive_origin.as_ref() {
            Self::archive_sidecar_trim_output_path(archive, trim_source, config.extension)
        } else {
            Self::default_trim_output_path(trim_source, config.extension)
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
            let key = fs::canonicalize(&output).unwrap_or_else(|_| {
                let parent = output.parent().unwrap_or_else(|| Path::new("."));
                fs::canonicalize(parent)
                    .unwrap_or_else(|_| parent.to_path_buf())
                    .join(output.file_name().unwrap_or_default())
            });
            if let Some(previous) = outputs.insert(key, &source.path) {
                return Err(RomWeaverError::Validation(format!(
                    "trim output collision: `{}` and `{}` both write `{}`; use separate destinations",
                    previous.display(),
                    source.path.display(),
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
                    input.path.display(),
                )));
            }
        }
        Ok(())
    }

    fn process_trim_source(
        &self,
        trim_source: &TrimSource,
        config: &TrimBatchConfig<'_>,
        state: &mut TrimBatchState,
    ) {
        if !self.confirm_trim_source_repack(trim_source, config, state) {
            return;
        }
        let repack_root = trim_source.repack_root.as_ref();
        let output_path = Self::trim_destination(trim_source, config);
        // --in-place and archive repack rewrite the source on purpose, so the
        // overwrite guard only covers the new files --output/--extension name.
        let writes_new_file = repack_root.is_none() && !config.in_place;
        let output_plan = if writes_new_file {
            match self.plan_trim_output(trim_source.kind, &trim_source.path, &output_path) {
                Ok(plan) => plan,
                Err(error) => {
                    Self::record_trim_failure_with_kind(
                        state,
                        format!("{}: {error}", trim_source.path.display()),
                        Some(error.kind()),
                    );
                    return;
                }
            }
        } else {
            TrimOutputPlan::Direct
        };
        if writes_new_file
            && let Err(error) = Self::check_named_output(&output_path, config.force, config.dry_run)
        {
            Self::record_trim_failure_with_kind(state, error.to_string(), Some(error.kind()));
            return;
        }
        let output_label = if let Some(archive) = trim_source
            .archive_origin
            .as_ref()
            .filter(|_| repack_root.is_some())
        {
            format!("repack `{}`", archive.display())
        } else if config.in_place {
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
        let trim_result = self.trim_file_into_output(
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
        );
        let trim_result = match (trim_result, repack_root) {
            (Ok(outcome), Some(repack_root)) if !config.dry_run => {
                let archive = trim_source
                    .archive_origin
                    .as_ref()
                    .expect("repack source carries its archive origin");
                self.repack_archive(archive, repack_root, config.context)
                    .map(|()| outcome)
            }
            (result, _) => result,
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
            Err(error) => Self::record_trim_failure_with_kind(
                state,
                format!("{}: {error}", trim_source.path.display()),
                Some(error.kind()),
            ),
        }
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
                    format!(
                        "--in-place repack declined for `{}`; archive left unchanged",
                        archive.display()
                    ),
                );
                false
            }
            Err(error) => {
                Self::record_trim_failure_with_kind(state, error.to_string(), Some(error.kind()));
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

    fn record_trim_failure(state: &mut TrimBatchState, message: String) {
        Self::record_trim_failure_with_kind(state, message, None);
    }

    fn record_trim_failure_with_kind(
        state: &mut TrimBatchState,
        message: String,
        error_kind: Option<rom_weaver_core::RomWeaverErrorKind>,
    ) {
        state.failed_count = state.failed_count.saturating_add(1);
        if state.first_error.is_none() {
            state.first_error = Some(message);
            state.first_error_kind = error_kind;
        }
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
    /// sibling file first and renaming over the original so a failed build never destroys it.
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

        let parent = archive
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        let file_name = archive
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

        if let Err(error) = fs::rename(&temp_output, archive) {
            let _ = fs::remove_file(&temp_output);
            return Err(RomWeaverError::Validation(format!(
                "repack of `{}` could not replace the original archive: {error}",
                archive.display()
            )));
        }
        Ok(())
    }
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
    if !output.exists() {
        return Ok(());
    }
    let mut pending = inputs.to_vec();
    if format == "chd" {
        for input in inputs
            .iter()
            .filter(|input| detect_disc_sheet(input).is_some())
        {
            let mut sheets = vec![input.clone()];
            if let Some(gdi) = sibling_gdi_path(input) {
                pending.push(gdi.clone());
                sheets.push(gdi);
            }
            for sheet in sheets {
                let parent = sheet.parent().unwrap_or_else(|| Path::new("."));
                pending.extend(
                    enumerate_disc_sheet_refs(&sheet)?
                        .referenced_files
                        .into_iter()
                        .map(|name| parent.join(name)),
                );
            }
        }
    }
    while let Some(input) = pending.pop() {
        if paths_refer_to_same_file(&input, output) {
            return Err(RomWeaverError::Validation(format!(
                "compression output `{}` refers to input `{}`; choose a separate output file",
                output.display(),
                input.display()
            )));
        }
        if input.is_dir() {
            for entry in fs::read_dir(&input)? {
                let entry = entry?;
                let kind = entry.file_type()?;
                if kind.is_file() || kind.is_dir() {
                    pending.push(entry.path());
                }
            }
        }
    }
    Ok(())
}

/// Whether `path` is an XDVDFS image, judged by content. Misnamed or unreadable files are not.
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
