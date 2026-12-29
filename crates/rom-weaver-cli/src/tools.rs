use super::patch_apply_disc::DiscContext;
use super::*;

struct PpfUndoInputs {
    resolved_rom: PathBuf,
    patch: PathBuf,
    disc: Option<DiscContext>,
    extracted_notes: Vec<String>,
}

struct PpfUndoSource<'a> {
    label: &'a str,
    source: &'a Path,
    select: &'a [String],
    is_rom: bool,
}

struct PpfUndoOutputs {
    compression_options: PatchApplyCompressionOptions,
    compression_plan: Option<PatchApplyCompressionPlan>,
    output: PathBuf,
    outputs: Vec<PathBuf>,
    sources: Vec<PathBuf>,
}

struct PpfUndoDraft {
    report: OperationReport,
    ready_output: PathBuf,
    outputs: Vec<PathBuf>,
    compressed_parts: Option<Vec<PathBuf>>,
    manages_wbfs_parts: bool,
}

struct PpfUndoBuild<'a> {
    args: &'a PpfUndoCommand,
    context: &'a OperationContext,
    temp_paths: &'a mut Vec<PathBuf>,
    disc: &'a Option<DiscContext>,
    output: &'a Path,
    compression_options: &'a PatchApplyCompressionOptions,
    sources: &'a [PathBuf],
}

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
        rom_weaver_core::ensure_output_not_dangling(output, force)?;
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
        rom_weaver_core::ensure_output_not_dangling(destination, force)?;
        if !force || fs::symlink_metadata(destination).is_err() {
            return Self::copy_to_new_output_file(source, destination);
        }
        trace!(output = %destination.display(), "replacing existing tool output");
        Self::stage_tool_replacement(source, destination)?.commit()
    }

    /// Copies `source` beside the existing `destination`, ready to replace it.
    fn stage_tool_replacement(source: &Path, destination: &Path) -> Result<StagedOutput> {
        let staged = StagedOutput::new(destination)?;
        rom_weaver_core::copy_file_naming_paths(source, staged.path())?;
        Ok(staged)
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
        let inputs = self.resolve_ppf_undo_inputs(args, context, temp_paths)?;
        let PpfUndoOutputs {
            compression_options,
            mut compression_plan,
            output,
            outputs,
            sources,
        } = self.plan_ppf_undo_outputs(args, &inputs, compression_options)?;
        let input = inputs
            .disc
            .as_ref()
            .map(|disc| &disc.target_file)
            .unwrap_or(&inputs.resolved_rom);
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
        let mismatched_records = rom_weaver_patches::undo_ppf(input, &inputs.patch, &raw_output)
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
        let mut draft = PpfUndoDraft {
            report,
            ready_output: raw_output,
            outputs,
            compressed_parts: None,
            manages_wbfs_parts: false,
        };
        let mut build = PpfUndoBuild {
            args,
            context,
            temp_paths,
            disc: &inputs.disc,
            output: &output,
            compression_options: &compression_options,
            sources: &sources,
        };
        if let Some(plan) = compression_plan.as_mut()
            && let Some(failed) = self.compress_ppf_undo_plan(&mut build, plan, &mut draft)?
        {
            return Ok(failed);
        }
        Self::validate_ppf_undo_outputs_disjoint(
            &sources,
            &draft.outputs,
            compression_plan.as_ref().map(|plan| plan.format.as_str()),
        )?;
        if let Some(disc) = &inputs.disc {
            Self::append_report_warnings(&mut draft.report, disc.warnings.clone());
            if !compression_options.enabled {
                draft.ready_output = self.stage_disc_directory(
                    disc,
                    &draft.ready_output,
                    context,
                    build.temp_paths,
                )?;
            }
        }
        for note in &inputs.extracted_notes {
            draft.report.label.push_str(&format!("; {note}"));
        }
        context.cancel().check()?;
        // Preserve undo/compression diagnostics, then validate every destination
        // before publishing any part of a disc. Dangling links are occupied too.
        Self::publish_ppf_undo_draft(&build, &mut draft)?;
        Ok(Self::attach_emitted_files_details(
            draft.report,
            draft.outputs,
            Some(if compression_options.enabled {
                "archive"
            } else {
                "rom"
            }),
        ))
    }

    fn resolve_ppf_undo_inputs(
        &self,
        args: &PpfUndoCommand,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<PpfUndoInputs> {
        let (resolved_rom, rom_note) = self.resolve_ppf_source(
            args,
            PpfUndoSource {
                label: "PPF undo ROM",
                source: &args.rom,
                select: &args.select,
                is_rom: true,
            },
            context,
            temp_paths,
        )?;
        let (patch, patch_note) = self.resolve_ppf_source(
            args,
            PpfUndoSource {
                label: "PPF undo patch",
                source: &args.patch,
                select: &args.patch_select,
                is_rom: false,
            },
            context,
            temp_paths,
        )?;
        let disc = self.build_disc_context(&resolved_rom, args.target.as_deref(), None, context)?;
        if disc.is_none() && args.target.is_some() {
            return Err(RomWeaverError::Validation(
                "--target requires a disc-sheet (.cue/.gdi) input".to_string(),
            ));
        }
        Ok(PpfUndoInputs {
            resolved_rom,
            patch,
            disc,
            extracted_notes: [rom_note, patch_note].into_iter().flatten().collect(),
        })
    }

    fn resolve_ppf_source(
        &self,
        args: &PpfUndoCommand,
        target: PpfUndoSource<'_>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<(PathBuf, Option<String>)> {
        let rom_filter = target.is_rom;
        let resolved = self.resolve_source_with_auto_extract(
            target.source,
            target.select,
            context,
            AutoExtractResolutionLabels {
                command: "patch-undo",
                family: OperationFamily::Patch,
                format: Some("PPF"),
                source_label: target.label,
                temp_prefix: "ppf-undo-input-extract",
            },
            AutoExtractResolutionFlags {
                no_extract: args.no_extract,
                no_ignore: args.no_ignore,
                kind_filter: Self::archive_entry_kind_filter(rom_filter, !rom_filter),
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
            &SelectFlag {
                flag,
                select: target.select,
                no_extract: args.no_extract,
            },
            target.source,
            resolved.extracted_archives,
        )?;
        temp_paths.extend(resolved.cleanup_paths);
        let note = (resolved.extracted_archives > 0).then(|| {
            format!(
                "{} source resolved via {} container extract step(s)",
                target.label, resolved.extracted_archives
            )
        });
        Ok((resolved.source, note))
    }

    fn plan_ppf_undo_outputs(
        &self,
        args: &PpfUndoCommand,
        inputs: &PpfUndoInputs,
        compression_options: PatchApplyCompressionOptions,
    ) -> Result<PpfUndoOutputs> {
        let input = inputs
            .disc
            .as_ref()
            .map(|disc| &disc.target_file)
            .unwrap_or(&inputs.resolved_rom);
        let compression_options = self.resolve_patch_apply_output_options(
            compression_options,
            &args.output,
            &inputs.resolved_rom,
        )?;
        let compressed_input = inputs
            .disc
            .as_ref()
            .map_or(input.as_path(), DiscContext::sheet_path);
        let compression_plan = self.plan_patch_apply_compression(
            &args.output,
            &inputs.resolved_rom,
            &compression_options,
            Some(compressed_input),
        )?;
        let output = compression_plan
            .as_ref()
            .map(|plan| plan.output_path.clone())
            .unwrap_or_else(|| args.output.clone());
        if inputs.disc.is_some()
            && !compression_options.enabled
            && detect_disc_sheet(&output).is_none()
        {
            return Err(RomWeaverError::usage(format!(
                "--no-compress disc output `{}` must be a .cue/.gdi path so the tracks can be written beside it",
                output.display()
            )));
        }
        let mut sources = vec![
            args.rom.clone(),
            args.patch.clone(),
            inputs.resolved_rom.clone(),
            inputs.patch.clone(),
        ];
        let mut outputs = vec![output.clone()];
        if let Some(disc) = &inputs.disc {
            sources.extend(Self::disc_source_paths(disc));
            if !compression_options.enabled {
                outputs = Self::disc_output_paths(disc, &output);
            }
        }
        Self::validate_ppf_undo_outputs_disjoint(
            &sources,
            &outputs,
            compression_plan.as_ref().map(|plan| plan.format.as_str()),
        )?;
        Ok(PpfUndoOutputs {
            compression_options,
            compression_plan,
            output,
            outputs,
            sources,
        })
    }

    fn validate_ppf_undo_outputs_disjoint(
        sources: &[PathBuf],
        outputs: &[PathBuf],
        output_format: Option<&str>,
    ) -> Result<()> {
        for destination in outputs {
            for source in sources {
                if rom_weaver_core::paths_refer_to_same_file(source, destination) {
                    return Err(RomWeaverError::Validation(format!(
                        "patch undo output and source `{}` resolve to the same file; choose a different --output path",
                        source.display()
                    )));
                }
                if rom_weaver_containers::is_split_disc_collision(
                    source,
                    destination,
                    output_format,
                ) {
                    return Err(RomWeaverError::Validation(format!(
                        "patch undo output `{}` is a split sibling of source `{}`; choose a different --output path",
                        destination.display(),
                        source.display()
                    )));
                }
            }
        }
        Ok(())
    }

    fn compress_ppf_undo_plan(
        &self,
        build: &mut PpfUndoBuild<'_>,
        plan: &mut PatchApplyCompressionPlan,
        draft: &mut PpfUndoDraft,
    ) -> Result<Option<OperationReport>> {
        let staged_output = build.context.temp_paths().next_path(
            "ppf-undo-compressed",
            build
                .output
                .extension()
                .and_then(|extension| extension.to_str()),
        );
        build.temp_paths.push(staged_output.clone());
        plan.output_path = staged_output.clone();
        plan.overwrite = true;
        let (compression_input, overrides) = if let Some(disc) = build.disc {
            let replacement =
                self.disc_target_track_override(disc, &draft.ready_output, build.temp_paths)?;
            (
                self.primary_disc_sheet(disc).to_path_buf(),
                vec![replacement],
            )
        } else {
            (draft.ready_output.clone(), Vec::new())
        };
        let (compressed, codec) = self.run_patch_apply_compression(
            "patch-undo",
            plan,
            vec![compression_input],
            &overrides,
            format!("compressing restored output as {}", plan.format),
            build.context,
        )?;
        if compressed.status != OperationStatus::Succeeded {
            return Ok(Some(OperationReport {
                family: OperationFamily::Patch,
                format: Some("PPF".to_string()),
                stage: "compress".to_string(),
                ..compressed
            }));
        }
        Self::append_report_warnings(&mut draft.report, Self::report_warnings(&compressed));
        draft.manages_wbfs_parts = plan.format.eq_ignore_ascii_case("wbfs");
        let emitted = Self::emitted_file_detail_paths(compressed.details.as_ref());
        if emitted.len() > 1 {
            for extra in emitted.iter().skip(1) {
                build.temp_paths.push(extra.clone());
            }
            for index in 1..emitted.len() {
                draft
                    .outputs
                    .push(rom_weaver_containers::wbfs_split_part_path(
                        build.output,
                        u32::try_from(index).unwrap_or(u32::MAX),
                    ));
            }
            draft.compressed_parts = Some(emitted);
        }
        draft.ready_output = staged_output;
        draft.report.stage = "compress".to_string();
        draft.report.label = format!(
            "{}; restored output compressed as {} (codec={codec}; {})",
            draft.report.label, plan.format, plan.note
        );
        if plan.extension_appended {
            draft
                .report
                .label
                .push_str("; output extension appended to match container format");
        }
        if let Some(warning) = &plan.warning {
            draft
                .report
                .label
                .push_str(&format!("; warning: {warning}"));
        }
        Self::append_report_warnings(&mut draft.report, plan.warning.clone());
        Ok(None)
    }

    fn publish_ppf_undo_draft(build: &PpfUndoBuild<'_>, draft: &mut PpfUndoDraft) -> Result<()> {
        Self::require_tool_outputs_available(&draft.outputs, build.args.force)?;
        let superseded_parts = Self::ppf_undo_prepare_wbfs_continuations(build, draft)?;
        if let Some(parent) = build
            .output
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        if let Some(disc) = build.disc
            && !build.compression_options.enabled
        {
            Self::publish_ppf_undo_disc(disc, build, draft)?;
        } else if let Some(staged_parts) = &draft.compressed_parts {
            Self::publish_staged_parts(staged_parts, &draft.outputs, build.args.force)?;
        } else {
            Self::publish_tool_output(&draft.ready_output, build.output, build.args.force)?;
        }
        for part in superseded_parts {
            match fs::remove_file(&part) {
                Ok(()) => debug!(path = %part.display(), "removed superseded WBFS split part"),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        Ok(())
    }

    fn ppf_undo_prepare_wbfs_continuations(
        build: &PpfUndoBuild<'_>,
        draft: &PpfUndoDraft,
    ) -> Result<Vec<PathBuf>> {
        if !draft.manages_wbfs_parts {
            return Ok(Vec::new());
        }
        if !build.args.force {
            let existing = rom_weaver_containers::wbfs_existing_continuation_parts(build.output)?;
            Self::require_tool_outputs_available(&existing, false)?;
            return Ok(Vec::new());
        }
        Self::ppf_undo_superseded_continuation_parts(build.output, &draft.outputs, build.sources)
    }

    fn ppf_undo_superseded_continuation_parts(
        output: &Path,
        new_outputs: &[PathBuf],
        sources: &[PathBuf],
    ) -> Result<Vec<PathBuf>> {
        let existing = rom_weaver_containers::wbfs_existing_continuation_parts(output)?;
        if existing.is_empty() {
            return Ok(Vec::new());
        }
        let declared = rom_weaver_containers::wbfs_declared_continuation_parts(output);
        for part in &existing {
            if let Some(source) = sources
                .iter()
                .find(|source| rom_weaver_core::paths_refer_to_same_file(source, part))
            {
                return Err(RomWeaverError::Validation(format!(
                    "patch undo output continuation `{}` and source `{}` resolve to the same file; choose a different --output path",
                    part.display(),
                    source.display()
                )));
            }
        }
        rom_weaver_containers::wbfs_ensure_existing_parts_accounted(
            output,
            new_outputs,
            &existing,
            &declared,
        )?;
        Ok(existing
            .into_iter()
            .filter(|part| {
                !new_outputs
                    .iter()
                    .any(|candidate| rom_weaver_core::paths_refer_to_same_file(candidate, part))
            })
            .collect())
    }

    fn publish_ppf_undo_disc(
        disc: &DiscContext,
        build: &PpfUndoBuild<'_>,
        draft: &mut PpfUndoDraft,
    ) -> Result<()> {
        let staged_outputs = Self::disc_output_paths(disc, &draft.ready_output);
        // Install companions first and the primary sheet last. Publication
        // itself is no-clobber, so a destination created after the preflight
        // check is still preserved.
        for (source, destination) in staged_outputs
            .iter()
            .zip(&draft.outputs)
            .skip(1)
            .chain(staged_outputs.iter().zip(&draft.outputs).take(1))
        {
            if let Some(parent) = destination.parent()
                && !parent.as_os_str().is_empty()
            {
                fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
            }
            Self::publish_tool_output(source, destination, build.args.force)?;
        }
        draft.report.label.push_str(&format!(
            "; wrote full disc beside `{}`",
            build.output.display()
        ));
        Ok(())
    }

    /// Publishes split parts. New names are written, and existing parts staged, before any part
    /// is replaced. A failure removes the new ones.
    fn publish_staged_parts(
        staged_parts: &[PathBuf],
        outputs: &[PathBuf],
        force: bool,
    ) -> Result<()> {
        // The primary part goes last.
        let parts = staged_parts
            .iter()
            .zip(outputs)
            .skip(1)
            .chain(staged_parts.iter().zip(outputs).take(1));
        let mut created = Vec::new();
        let published = (|| {
            let mut replacements = Vec::new();
            for (source, destination) in parts {
                rom_weaver_core::ensure_output_not_dangling(destination, force)?;
                if force && fs::symlink_metadata(destination).is_ok() {
                    replacements.push(Self::stage_tool_replacement(source, destination)?);
                } else {
                    Self::copy_to_new_output_file(source, destination)?;
                    created.push(destination.clone());
                }
            }
            replacements.into_iter().try_for_each(StagedOutput::commit)
        })();
        if published.is_err() {
            Self::remove_published_files(&created);
        }
        published
    }
}
