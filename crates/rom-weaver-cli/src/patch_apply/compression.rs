//! Output compression planning and compression of the `patch apply` result.

use super::*;

pub(super) struct PatchApplyCompressionInputs<'a> {
    pub(super) report: &'a mut OperationReport,
    pub(super) compression_options: &'a PatchApplyCompressionOptions,
    pub(super) output: &'a Path,
    pub(super) output_was_inferred: bool,
    pub(super) resolved_input: &'a Path,
    pub(super) is_disc: bool,
    pub(super) raw_ready_output: &'a Path,
    pub(super) disc_track_overrides: &'a [CreateInputOverride],
    pub(super) context: &'a OperationContext,
    pub(super) temp_paths: &'a mut Vec<PathBuf>,
    pub(super) terminal_output_path: &'a mut PathBuf,
    pub(super) terminal_output_source: &'a mut PathBuf,
}

impl CliApp {
    pub(crate) fn validate_patch_apply_compression_plan(
        &self,
        output: &Path,
        extension_source: &Path,
        options: &PatchApplyCompressionOptions,
    ) -> Result<()> {
        if !options.enabled {
            return Ok(());
        }
        self.resolve_patch_apply_compression_plan(output, extension_source, options)
            .map(|_| ())
    }

    pub(super) fn compress_patch_apply_output(
        &self,
        inputs: PatchApplyCompressionInputs<'_>,
    ) -> Option<OperationReport> {
        let PatchApplyCompressionInputs {
            report,
            compression_options,
            output,
            output_was_inferred,
            resolved_input,
            is_disc,
            raw_ready_output,
            disc_track_overrides,
            context,
            temp_paths,
            terminal_output_path,
            terminal_output_source,
        } = inputs;
        if report.status != OperationStatus::Succeeded || !compression_options.enabled {
            return None;
        }
        let compression_plan = match self.resolve_patch_apply_compression_plan(
            output,
            resolved_input,
            compression_options,
        ) {
            Ok(plan) => plan,
            Err(error) => {
                return Some(OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    report.format.clone(),
                    "compress",
                    error,
                    context.single_thread_execution(),
                ));
            }
        };
        let final_output_path = compression_plan.output_path.clone();
        let mut compression_plan = compression_plan;
        if output_was_inferred {
            let extension = final_output_path
                .extension()
                .and_then(|value| value.to_str());
            let staged_output = context
                .temp_paths()
                .next_path("patch-apply-output-compressed", extension);
            temp_paths.push(staged_output.clone());
            compression_plan.output_path = staged_output;
        }
        // Disc inputs feed the original sheet to the compressor. Plain inputs
        // stage the payload under an archive-appropriate entry name.
        let archive_input = if is_disc {
            raw_ready_output.to_path_buf()
        } else {
            match Self::stage_patch_apply_archive_input(raw_ready_output, output, resolved_input) {
                Ok(path) => path,
                Err(error) => {
                    return Some(OperationReport::failed_with_error(
                        OperationFamily::Patch,
                        report.format.clone(),
                        "compress",
                        error,
                        context.single_thread_execution(),
                    ));
                }
            }
        };
        let running_label = format!(
            "compressing patched output as {} (codec={})",
            compression_plan.format,
            compression_plan.codec.as_deref().unwrap_or("default")
        );
        let (compress_report, codec_label) = match self.run_patch_apply_compression(
            "patch-apply",
            &compression_plan,
            vec![archive_input],
            disc_track_overrides,
            running_label,
            context,
        ) {
            Ok(result) => result,
            Err(error) => {
                return Some(OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    report.format.clone(),
                    "compress",
                    error,
                    context.single_thread_execution(),
                ));
            }
        };
        if compress_report.status != OperationStatus::Succeeded {
            let error_kind = compress_report.resolved_error_kind();
            let mut failure = OperationReport::failed(
                OperationFamily::Patch,
                report.format.clone(),
                "compress",
                format!("patch output compression failed: {}", compress_report.label),
                compress_report.thread_execution,
            );
            if let Some(error_kind) = error_kind {
                failure = failure.with_error_kind(error_kind);
            }
            return Some(failure);
        }
        let extension_note = if compression_plan.extension_appended {
            "; output extension appended to match container format"
        } else {
            ""
        };
        let warning_note = compression_plan
            .warning
            .as_deref()
            .map(|warning| format!("; warning: {warning}"))
            .unwrap_or_default();
        report.stage = "compress".to_string();
        report.label = format!(
            "{}; patch output compressed as {} (codec={}, path=`{}`; {}){}{}",
            report.label,
            compression_plan.format,
            codec_label,
            final_output_path.display(),
            compression_plan.note,
            extension_note,
            warning_note
        );
        Self::append_report_warnings(report, compression_plan.warning);
        Self::append_report_warnings(report, Self::report_warnings(&compress_report));
        if output_was_inferred {
            *terminal_output_source = compression_plan.output_path;
        }
        *terminal_output_path = final_output_path;
        None
    }

    /// Resolve the compression plan and re-check the resolved output path: the
    /// early guard checked the path the user named, and an appended container
    /// extension makes the real output a different file.
    pub(super) fn resolve_guarded_patch_apply_compression_plan(
        &self,
        output: &Path,
        resolved_input: &Path,
        compression_options: &PatchApplyCompressionOptions,
        force: bool,
        report_format: Option<String>,
        context: &OperationContext,
    ) -> std::result::Result<PatchApplyCompressionPlan, Box<OperationReport>> {
        let fail = |error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                report_format.clone(),
                "compress",
                error,
                context.single_thread_execution(),
            ))
        };
        let plan = self
            .resolve_patch_apply_compression_plan(output, resolved_input, compression_options)
            .map_err(&fail)?;
        if plan.extension_appended {
            ensure_output_available(&plan.output_path, force).map_err(&fail)?;
        }
        Ok(plan)
    }

    pub(crate) fn run_patch_apply_compression(
        &self,
        command: &str,
        plan: &PatchApplyCompressionPlan,
        inputs: Vec<PathBuf>,
        overrides: &[CreateInputOverride],
        running_label: String,
        context: &OperationContext,
    ) -> Result<(OperationReport, String)> {
        let Some(handler) = self.containers.find_by_name(&plan.format) else {
            return Err(RomWeaverError::Validation(
                unregistered_output_format_message(&plan.format),
            ));
        };
        let codec_label = plan.codec.as_deref().unwrap_or("default").to_string();
        let compress_threads = Some(context.plan_threads(handler.capabilities().create_threads));
        self.emit_running(
            OperationLabel {
                command,
                family: OperationFamily::Patch,
                format: Some(plan.format.as_str()),
            },
            "compress",
            running_label,
            Some(0.0),
            compress_threads,
        );
        let request = ContainerCreateRequest {
            rvz_block_size: None,
            archive_names: None,
            inputs,
            output: plan.output_path.clone(),
            format: plan.format.clone(),
            codec: plan.codec.clone(),
            level: plan.level,
            parent: None,
        };
        let compress_report = handler
            .create_with_input_overrides(&request, overrides, context)
            .unwrap_or_else(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Container,
                    Some(handler.descriptor().name.to_string()),
                    "create",
                    error,
                    context.single_thread_execution(),
                )
            });
        if compress_report.status != OperationStatus::Succeeded {
            discard_in_progress_output(&plan.output_path);
        }
        Ok((compress_report, codec_label))
    }
}
