//! The `patch apply --dry-run` path.

use super::*;

impl CliApp {
    fn patch_apply_dry_run_source_is_unresolved(&self, args: &PatchApplyCommand) -> bool {
        let input = args.input.as_path();
        // With --no-extract the archive is the ROM itself, so no member is chosen later.
        (!args.no_extract && self.containers.probe(input).is_some())
            || input
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| {
                    ext.eq_ignore_ascii_case("cue") || ext.eq_ignore_ascii_case("gdi")
                })
    }

    /// Validate the `--dry-run` preconditions, then plan the apply without
    /// writing bytes. An archive or disc input MUST pass `--output` because no
    /// member is selected yet; a plain file infers its sibling output path.
    pub(super) fn run_patch_apply_dry_run(
        &self,
        args: &PatchApplyCommand,
        compression_options: &PatchApplyCompressionOptions,
        probe_threads: Option<ThreadExecution>,
    ) -> OperationReport {
        if args.output.is_none() && self.patch_apply_dry_run_source_is_unresolved(args) {
            return OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "--dry-run requires --output when the output path cannot be inferred before selecting an archive member".to_string(),
                probe_threads,
            );
        }
        let (output, output_was_inferred) = match self.resolve_patch_apply_output_path(
            args.output.clone(),
            &args.input,
            &args.input,
            args.no_compress,
            args.compress_format.as_deref(),
        ) {
            Ok(resolved) => resolved,
            Err(error) => {
                return OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    probe_threads,
                );
            }
        };
        for patch in &args.patches {
            if let Some(report) = self.require_readable_file(
                OperationFamily::Patch,
                None,
                patch,
                probe_threads.clone(),
            ) {
                return report;
            }
        }
        let mut compression_options = compression_options.clone();
        let implicit_raw_output = output_was_inferred
            && args.compress_format.is_none()
            && args.compress_codec.is_empty()
            && args.compress_level.is_none();
        if implicit_raw_output {
            compression_options.enabled = false;
        }
        self.patch_apply_dry_run(args, &output, &compression_options, probe_threads)
    }

    pub(super) fn patch_apply_dry_run(
        &self,
        args: &PatchApplyCommand,
        output: &Path,
        compression_options: &PatchApplyCompressionOptions,
        thread_execution: Option<ThreadExecution>,
    ) -> OperationReport {
        let input = args.input.as_path();
        let patches = args.patches.as_slice();
        // Validate the output extension the same way the real run does.
        let extension_source = Self::output_extension_source(input, output, args.output_header);
        let explicit_compression = compression_options.requested_format.is_some()
            || compression_options.codec.is_some()
            || compression_options.level_explicit;
        let unresolved_source = self.patch_apply_dry_run_source_is_unresolved(args);
        if compression_options.enabled
            && !explicit_compression
            && unresolved_source
            && self.containers.find_by_output_extension(output).is_none()
        {
            if let Err(error) = check_output_available(output, args.force) {
                return OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    thread_execution,
                );
            }
            let mut report =
                Self::patch_apply_dry_run_report(input, patches, output, None, thread_execution);
            report.label = format!(
                "dry run: would apply {} patch(es) and write `{}`; output format awaits source selection; nothing written",
                patches.len(),
                output.display(),
            );
            if let Some(details) = report.details.as_mut() {
                details["format"] = json!("unresolved");
                details["notes"].as_array_mut().expect("plan notes").push(json!(
                    "raw output extension is not validated until the archive member or disc payload is selected"
                ));
            }
            return report;
        }
        let compression_options = match self.resolve_patch_apply_output_options(
            compression_options.clone(),
            output,
            &extension_source,
        ) {
            Ok(options) => options,
            Err(error) => {
                return OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    thread_execution,
                );
            }
        };
        // An archive is resolved to its payload only during the run. A disc sheet is compressed as
        // itself, so it is checked here.
        let is_disc_sheet = detect_disc_sheet(input).is_some();
        let planned_output = match self.plan_patch_apply_compression(
            output,
            &extension_source,
            &compression_options,
            (args.no_extract || !unresolved_source || is_disc_sheet).then_some(input),
        ) {
            Ok(plan) => plan,
            Err(error) => {
                return OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    thread_execution,
                );
            }
        };
        let planned_output_path = planned_output
            .as_ref()
            .map(|plan| plan.output_path.clone())
            .unwrap_or_else(|| output.to_path_buf());
        if let Err(error) = check_output_available(&planned_output_path, args.force) {
            return OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "validate",
                error,
                thread_execution,
            );
        }
        let mut sources = vec![input.to_path_buf()];
        sources.extend(patches.iter().cloned());
        if let Err(error) = Self::validate_patch_apply_dry_run_wbfs(
            &planned_output_path,
            planned_output.as_ref(),
            args.force,
            &sources,
        ) {
            return OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "validate",
                error,
                thread_execution,
            );
        }
        Self::patch_apply_dry_run_report(
            input,
            patches,
            &planned_output_path,
            planned_output.as_ref(),
            thread_execution,
        )
    }

    fn validate_patch_apply_dry_run_wbfs(
        planned_output_path: &Path,
        planned_output: Option<&PatchApplyCompressionPlan>,
        force: bool,
        sources: &[PathBuf],
    ) -> Result<()> {
        let format = planned_output.map(|plan| plan.format.as_str());
        Self::ensure_patch_output_preserves_sources(planned_output_path, sources, format)?;
        if !planned_output.is_some_and(|plan| plan.format.eq_ignore_ascii_case("wbfs")) {
            return Ok(());
        }
        for part in rom_weaver_containers::wbfs_existing_continuation_parts(planned_output_path)? {
            Self::ensure_patch_output_preserves_sources(&part, sources, format)?;
        }
        rom_weaver_containers::wbfs_check_existing_outputs(planned_output_path, force)?;
        Ok(())
    }

    /// The `--dry-run` answer for `patch apply`: the resolved inputs, patch
    /// chain, output path, and compression choices. Nothing is written.
    pub(super) fn patch_apply_dry_run_report(
        input: &Path,
        patches: &[PathBuf],
        output: &Path,
        compression: Option<&PatchApplyCompressionPlan>,
        thread_execution: Option<ThreadExecution>,
    ) -> OperationReport {
        let mut details = Map::new();
        details.insert("dry_run".to_string(), json!(true));
        details.insert("command".to_string(), json!("patch-apply"));
        details.insert("writes".to_string(), json!([output.display().to_string()]));
        details.insert("downloads".to_string(), json!([]));
        details.insert("read_only".to_string(), json!(false));
        details.insert("notes".to_string(), json!([
            "patch contents, checksums, archive members, and destination write access are not validated during dry run"
        ]));
        details.insert("input".to_string(), json!(input.display().to_string()));
        details.insert(
            "patches".to_string(),
            json!(
                patches
                    .iter()
                    .map(|patch| patch.display().to_string())
                    .collect::<Vec<_>>()
            ),
        );
        details.insert("output".to_string(), json!(output.display().to_string()));
        match compression {
            Some(plan) => {
                details.insert("format".to_string(), json!(plan.format));
                details.insert("codec".to_string(), json!(plan.codec));
                details.insert("level".to_string(), json!(plan.level));
                let warnings: Vec<String> = plan
                    .warning
                    .clone()
                    .into_iter()
                    .chain(Self::output_loss_warning(&plan.format))
                    .collect();
                if !warnings.is_empty() {
                    details.insert("warnings".to_string(), json!(warnings));
                }
            }
            None => {
                details.insert("format".to_string(), json!("raw"));
            }
        }
        let format_label = compression
            .map(|plan| plan.format.clone())
            .unwrap_or_else(|| "raw (no compression)".to_string());
        let label = format!(
            "dry run: would apply {} patch(es) to `{}` and write `{}` as {format_label}; nothing written",
            patches.len(),
            input.display(),
            output.display()
        );
        let mut report = OperationReport::succeeded(
            OperationFamily::Patch,
            compression.map(|plan| plan.format.clone()),
            "plan",
            label,
            None,
            thread_execution,
        );
        report.details = Some(Value::Object(details));
        report
    }
}
