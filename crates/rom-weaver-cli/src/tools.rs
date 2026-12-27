use super::*;

impl CliApp {
    pub(super) fn require_tool_outputs_available(outputs: &[PathBuf], force: bool) -> Result<()> {
        for output in outputs {
            Self::check_tool_output_available(output, force)?;
            ensure_output_available(output, force)?;
        }
        Ok(())
    }

    /// Refuses an occupied output without claiming the name, for a dry run too.
    pub(super) fn check_tool_output_available(output: &Path, force: bool) -> Result<()> {
        trace!(output = %output.display(), force, "checking output availability");
        // `check_output_available` follows links and passes a dangling one, which
        // still occupies the name.
        let dangling = !output.exists() && fs::symlink_metadata(output).is_ok();
        if dangling && !force {
            return Err(overwrite_refusal(output));
        }
        check_output_available(output, force)
    }

    /// Publishes a finished output. Without `--force` the install never clobbers; a
    /// forced run over an existing output replaces it through [`StagedOutput`], which
    /// keeps the original on failure when it can stage beside it.
    pub(super) fn publish_tool_output(
        source: &Path,
        destination: &Path,
        force: bool,
    ) -> Result<()> {
        if !force || fs::symlink_metadata(destination).is_err() {
            return Self::copy_to_new_output_file(source, destination);
        }
        trace!(output = %destination.display(), "replacing existing tool output");
        let staged = StagedOutput::new(destination)?;
        rom_weaver_core::copy_file_naming_paths(source, staged.path())?;
        staged.commit()
    }

    pub(super) fn run_tools(&self, command: ToolsCommands) -> AppRunOutcome {
        match command {
            ToolsCommands::PpfUndo(args) => self.run_ppf_undo(*args),
            ToolsCommands::ChdVerify(args) => self.run_chd_verify(args),
            ToolsCommands::Msu1(args) => self.run_msu1(args),
            ToolsCommands::Lpl(args) => self.run_playlist(args.into()),
        }
    }

    /// `verify`: decode every hunk of a CHD and check its stored SHA-1s, writing
    /// nothing. The checking itself lives in the CHD handler so hosts other than this CLI can
    /// call it.
    pub(super) fn run_chd_verify(&self, args: ChdVerifyCommand) -> AppRunOutcome {
        let command = "verify";
        let format = Some(rom_weaver_containers::chd::CHD.name.to_string());
        trace!(
            input = %args.input.display(),
            parent = ?args.parent.as_ref().map(|path| path.display().to_string()),
            threads = %args.threading.threads,
            "starting chd verify"
        );
        if let Some(report) = self.chd_verify_input_failure(&args) {
            return self.finish(command, report);
        }
        let context = self.context(args.threading.threads);
        self.emit_running(
            OperationLabel {
                command,
                family: OperationFamily::Container,
                format: format.as_deref(),
            },
            "verify",
            format!("verifying `{}`", args.input.display()),
            Some(0.0),
            context.single_thread_execution(),
        );
        let report = rom_weaver_containers::chd::ChdContainerHandler
            .verify(&args.input, args.parent.as_deref(), &context)
            .unwrap_or_else(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Container,
                    format,
                    "verify",
                    error,
                    context.single_thread_execution(),
                )
            });
        self.finish(command, report)
    }

    /// The failure for a `verify` input or parent that is missing or is not a CHD. A dry run
    /// checks it too.
    pub(super) fn chd_verify_input_failure(
        &self,
        args: &ChdVerifyCommand,
    ) -> Option<OperationReport> {
        let format = Some(rom_weaver_containers::chd::CHD.name.to_string());
        for (label, path) in std::iter::once(("CHD", &args.input))
            .chain(args.parent.as_ref().map(|parent| ("parent CHD", parent)))
        {
            if let Some(report) =
                self.require_readable_file(OperationFamily::Container, format.clone(), path, None)
            {
                return Some(report);
            }
            if !rom_weaver_core::file_starts_with(path, &rom_weaver_containers::chd::CHD_SIGNATURE)
            {
                return Some(OperationReport::failed(
                    OperationFamily::Container,
                    format,
                    "validate",
                    format!(
                        "{label} `{}` is not a CHD file (no MComprHD signature); verify supports only CHD files",
                        path.display()
                    ),
                    None,
                ));
            }
        }
        None
    }

    pub(super) fn run_ppf_undo(&self, args: PpfUndoCommand) -> AppRunOutcome {
        let command = "patch-undo";
        let execution = None;
        for (label, path) in [("ROM", &args.rom), ("PPF patch", &args.patch)] {
            if let Some(report) = self.require_readable_file(
                OperationFamily::Patch,
                Some("PPF".to_string()),
                path,
                execution.clone(),
            ) {
                return self.finish(command, report);
            }
            if rom_weaver_core::paths_refer_to_same_file(path, &args.output) {
                return self.finish(
                    command,
                    OperationReport::failed(
                        OperationFamily::Patch,
                        Some("PPF".to_string()),
                        "validate",
                        format!("patch undo output and {label} resolve to the same file; choose a different --output path"),
                        execution.clone(),
                    ),
                );
            }
        }

        let context = self.context(args.threading.threads);
        let mut temp_paths = Vec::new();
        let report = self
            .prepare_and_undo_ppf(&args, &context, &mut temp_paths)
            .unwrap_or_else(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    Some("PPF".to_string()),
                    "undo",
                    error,
                    context.single_thread_execution(),
                )
            });
        Self::cleanup_temp_paths(&temp_paths);
        self.finish(command, report)
    }

    fn prepare_and_undo_ppf(
        &self,
        args: &PpfUndoCommand,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<OperationReport> {
        let compression_options = Self::parse_patch_apply_compression_options(
            args.no_compress,
            args.compress_format.clone(),
            args.compress_codec.clone(),
            args.compress_level,
        )?;
        let mut resolved_sources = Vec::new();
        let mut extracted_notes = Vec::new();
        for (label, source, select, rom_filter, patch_filter) in [
            ("PPF undo ROM", &args.rom, &args.select, true, false),
            (
                "PPF undo patch",
                &args.patch,
                &args.patch_select,
                false,
                true,
            ),
        ] {
            let resolved = self.resolve_source_with_auto_extract(
                source,
                select,
                context,
                AutoExtractResolutionLabels {
                    command: "patch-undo",
                    family: OperationFamily::Patch,
                    format: Some("PPF"),
                    source_label: label,
                    temp_prefix: "ppf-undo-input-extract",
                },
                AutoExtractResolutionFlags {
                    no_extract: args.no_extract,
                    no_ignore: args.no_ignore,
                    kind_filter: Self::archive_entry_kind_filter(rom_filter, patch_filter),
                    stop_on_single_payload_codec: false,
                },
                rom_filter,
            )?;
            let flag = if rom_filter {
                "--select"
            } else {
                "--patch-select"
            };
            Self::refuse_unused_select(
                flag,
                select,
                source,
                args.no_extract,
                resolved.extracted_archives,
            )?;
            temp_paths.extend(resolved.cleanup_paths);
            if resolved.extracted_archives > 0 {
                extracted_notes.push(format!(
                    "{label} source resolved via {} container extract step(s)",
                    resolved.extracted_archives
                ));
            }
            resolved_sources.push(resolved.source);
        }
        let resolved_rom = &resolved_sources[0];
        let patch = &resolved_sources[1];
        let disc = self.build_disc_context(resolved_rom, args.target.as_deref(), None, context)?;
        if disc.is_none() && args.target.is_some() {
            return Err(RomWeaverError::Validation(
                "--target requires a disc-sheet (.cue/.gdi) input".to_string(),
            ));
        }
        let input = disc
            .as_ref()
            .map(|disc| &disc.target_file)
            .unwrap_or(resolved_rom);
        let compression_options = self.resolve_patch_apply_output_options(
            compression_options,
            &args.output,
            resolved_rom,
        )?;
        let mut compression_plan = self.plan_patch_apply_compression(
            &args.output,
            resolved_rom,
            &compression_options,
            disc.is_none().then_some(input),
        )?;
        let output = compression_plan
            .as_ref()
            .map(|plan| plan.output_path.clone())
            .unwrap_or_else(|| args.output.clone());
        if disc.is_some() && !compression_options.enabled && detect_disc_sheet(&output).is_none() {
            return Err(RomWeaverError::Validation(format!(
                "--no-compress disc output `{}` must be a .cue/.gdi path so the tracks can be written beside it",
                output.display()
            )));
        }
        let mut sources = vec![
            args.rom.clone(),
            args.patch.clone(),
            resolved_rom.clone(),
            patch.clone(),
        ];
        let mut outputs = vec![output.clone()];
        if let Some(disc) = &disc {
            sources.extend(Self::disc_source_paths(disc));
            if !compression_options.enabled {
                outputs = Self::disc_output_paths(disc, &output);
            }
        }
        for destination in &outputs {
            for source in &sources {
                if rom_weaver_core::paths_refer_to_same_file(source, destination) {
                    return Err(RomWeaverError::Validation(format!(
                        "patch undo output and source `{}` resolve to the same file; choose a different --output path",
                        source.display()
                    )));
                }
            }
        }
        let raw_output = Self::patch_apply_raw_output_path(
            &output,
            input,
            context,
            "ppf-undo-restored",
            temp_paths,
        )?;
        self.emit_running(
            OperationLabel {
                command: "patch-undo",
                family: OperationFamily::Patch,
                format: Some("PPF"),
            },
            "undo",
            "restoring ROM from PPF undo data".to_string(),
            Some(0.0),
            context.single_thread_execution(),
        );
        let mismatched_records = rom_weaver_patches::undo_ppf(input, patch, &raw_output)
            .map_err(|error| Self::blame_requested_output(error, &raw_output, &output))?;
        let mut report = OperationReport::succeeded(
            OperationFamily::Patch,
            Some("PPF".to_string()),
            "undo",
            format!("restored ROM written to `{}`", output.display()),
            Some(100.0),
            context.single_thread_execution(),
        );
        if mismatched_records > 0 {
            let warning = format!(
                "the input ROM does not match the patched data in {mismatched_records} PPF record(s); it may not be the ROM this patch produced, so the restored ROM may be wrong"
            );
            report.label.push_str(&format!("; warning: {warning}"));
            Self::append_report_warnings(&mut report, [warning]);
        }
        let mut ready_output = raw_output;
        if let Some(plan) = compression_plan.as_mut() {
            let staged_output = context.temp_paths().next_path(
                "ppf-undo-compressed",
                output.extension().and_then(|extension| extension.to_str()),
            );
            temp_paths.push(staged_output.clone());
            plan.output_path = staged_output.clone();
            let (compression_input, overrides) = if let Some(disc) = &disc {
                let replacement =
                    self.disc_target_track_override(disc, &ready_output, temp_paths)?;
                (
                    self.primary_disc_sheet(disc).to_path_buf(),
                    vec![replacement],
                )
            } else {
                (ready_output, Vec::new())
            };
            let (compressed, codec) = self.run_patch_apply_compression(
                "patch-undo",
                plan,
                vec![compression_input],
                &overrides,
                format!("compressing restored output as {}", plan.format),
                context,
            )?;
            if compressed.status != OperationStatus::Succeeded {
                return Ok(OperationReport {
                    family: OperationFamily::Patch,
                    format: Some("PPF".to_string()),
                    stage: "compress".to_string(),
                    ..compressed
                });
            }
            Self::append_report_warnings(&mut report, Self::report_warnings(&compressed));
            ready_output = staged_output;
            report.stage = "compress".to_string();
            report.label = format!(
                "{}; restored output compressed as {} (codec={codec}; {})",
                report.label, plan.format, plan.note
            );
            if plan.extension_appended {
                report
                    .label
                    .push_str("; output extension appended to match container format");
            }
            if let Some(warning) = &plan.warning {
                report.label.push_str(&format!("; warning: {warning}"));
            }
            Self::append_report_warnings(&mut report, plan.warning.clone());
        }
        if let Some(disc) = &disc {
            Self::append_report_warnings(&mut report, disc.warnings.clone());
            if !compression_options.enabled {
                ready_output =
                    self.stage_disc_directory(disc, &ready_output, context, temp_paths)?;
            }
        }
        for note in extracted_notes {
            report.label.push_str(&format!("; {note}"));
        }
        context.cancel().check()?;
        // Preserve undo/compression diagnostics, then validate every destination
        // before publishing any part of a disc. Dangling links are occupied too.
        Self::require_tool_outputs_available(&outputs, args.force)?;
        if let Some(parent) = output
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        if let Some(disc) = &disc
            && !compression_options.enabled
        {
            let staged_outputs = Self::disc_output_paths(disc, &ready_output);
            // Install companions first and the primary sheet last. Publication
            // itself is no-clobber, so a destination created after the preflight
            // check is still preserved.
            for (source, destination) in staged_outputs
                .iter()
                .zip(&outputs)
                .skip(1)
                .chain(staged_outputs.iter().zip(&outputs).take(1))
            {
                if let Some(parent) = destination.parent()
                    && !parent.as_os_str().is_empty()
                {
                    fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
                }
                Self::publish_tool_output(source, destination, args.force)?;
            }
            report
                .label
                .push_str(&format!("; wrote full disc beside `{}`", output.display()));
        } else {
            Self::publish_tool_output(&ready_output, &output, args.force)?;
        }
        Ok(Self::attach_emitted_files_details(
            report,
            outputs,
            Some(if compression_options.enabled {
                "archive"
            } else {
                "rom"
            }),
        ))
    }
}
