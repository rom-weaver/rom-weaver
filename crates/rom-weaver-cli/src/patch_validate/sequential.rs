use super::*;

impl CliApp {
    /// Validates one patch of a sequential chain and advances the chain input. Returns the
    /// patch's format name.
    pub(super) fn validate_sequential_patch(
        &self,
        chain: &mut PatchValidateChain,
        patch: &ResolvedPatch,
        index: usize,
        patch_count: usize,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> std::result::Result<String, Box<OperationReport>> {
        let patch_path = &patch.source;
        let resolved_patch_path = &patch.resolved;
        let handler = self.probe_patch_handler(
            &patch.source,
            &patch.resolved,
            index,
            patch_count,
            chain.probe_threads.clone(),
        )?;
        if !handler.capabilities().apply {
            return Err(Box::new(OperationReport::unsupported(
                OperationFamily::Patch,
                Some(handler.descriptor().name.to_string()),
                "validate",
                format!(
                    "{} does not support patch preflight",
                    handler.descriptor().name
                ),
                context.single_thread_execution(),
            )));
        }
        let format = handler.descriptor().name.to_string();

        if index > 0
            && let Err(error) = self.transition_n64_byte_order(
                ChainN64TransitionPlan {
                    mode: chain.n64_byte_order,
                    base_variant: None,
                    base_representation: None,
                },
                resolved_patch_path,
                &mut chain.current_input,
                &mut chain.n64_order,
                context,
                temp_paths,
            )
        {
            return Err(Box::new(
                OperationReport::failed(
                    OperationFamily::Patch,
                    Some(handler.descriptor().name.to_string()),
                    "prepare",
                    format!(
                        "patch {}/{} (`{}`): N64 byte-order transition failed: {error}",
                        index + 1,
                        patch_count,
                        patch_path.display()
                    ),
                    context.single_thread_execution(),
                )
                .with_error(&error),
            ));
        }

        self.emit_running(
            OperationLabel {
                command: "patch-validate",
                family: OperationFamily::Patch,
                format: Some(handler.descriptor().name),
            },
            "validate",
            if patch_count == 1 {
                format!("validating patch using {}", handler.descriptor().name)
            } else {
                format!(
                    "validating patch {}/{} using {} (`{}`)",
                    index + 1,
                    patch_count,
                    handler.descriptor().name,
                    patch_path.display()
                )
            },
            Some(patch_progress_segment_start(index, patch_count)),
            None,
        );

        let (declared_input, declared_output) = &chain.declared_checks[index];
        let enforce_checks = context.strict_patch_checksums();
        let check_failed = |flag: &str, error: RomWeaverError| {
            debug!(index, flag, %error, "declared patch check failed");
            Box::new(OperationReport::failed(
                OperationFamily::Patch,
                Some(format.clone()),
                "validate",
                format!(
                    "{flag} mismatch for patch {}/{patch_count} (`{}`): {error}",
                    index + 1,
                    patch_path.display()
                ),
                context.single_thread_execution(),
            ))
        };
        // A step declared against the base ROM had its input checks verified
        // against that ROM by the plan, exactly as `patch apply` does; the
        // intermediate is not its input.
        let declared_base = chain.validation_steps.as_ref().is_some_and(|verdicts| {
            verdicts[index].basis == PatchInputBasis::Base
                && verdicts[index].basis_source == PatchBasisSource::Declared
        });
        if declared_base && !declared_input.is_empty() {
            debug!(
                index,
                "--patch-input-check verified against the base ROM by the plan"
            );
        }
        if enforce_checks && !declared_base && !declared_input.is_empty() {
            Self::verify_chain_step_state(&chain.current_input, "input", declared_input, context)
                .map_err(|error| check_failed("--patch-input-check", error))?;
        }

        let progress_tracker = Arc::new(PatchApplyProgressTracker::default());
        let mut patch_context =
            context
                .clone()
                .with_progress_sink(Arc::new(PatchApplyProgressSink::new_for_command(
                    context.progress_sink(),
                    index,
                    patch_count,
                    progress_tracker.clone(),
                    "patch-validate",
                    "validate",
                )));
        if let Some(verdicts) = &chain.validation_steps {
            let verdict = &verdicts[index];
            if index > 0 && verdict.basis == PatchInputBasis::Base {
                patch_context = patch_context.with_patch_check_scopes(PatchCheckScopes {
                    patch_integrity: context.strict_patch_checksums(),
                    source: false,
                    target: false,
                });
            }
            if let Some(selection) = verdict.execution {
                patch_context = patch_context.with_patch_endpoint_selection(selection);
            }
        }

        let handler_failed = |error: RomWeaverError| {
            Box::new(Self::name_failed_chain_patch(
                match error {
                    RomWeaverError::Unsupported(op) => OperationReport::unsupported(
                        OperationFamily::Patch,
                        Some(handler.descriptor().name.to_string()),
                        "validate",
                        op.to_string(),
                        context.single_thread_execution(),
                    ),
                    error => OperationReport::failed_with_error(
                        OperationFamily::Patch,
                        Some(handler.descriptor().name.to_string()),
                        "validate",
                        error,
                        context.single_thread_execution(),
                    ),
                },
                index,
                patch_count,
                patch_path,
            ))
        };
        let mut validate_output = None;
        let report = if patch_count == 1 && !(enforce_checks && !declared_output.is_empty()) {
            let request = PatchValidateRequest {
                input: chain.current_input.clone(),
                patches: vec![resolved_patch_path.clone()],
            };
            handler
                .validate(&request, &patch_context)
                .map_err(handler_failed)?
        } else {
            let output = context
                .temp_paths()
                .next_path("patch-validate-output-step", Some("bin"));
            temp_paths.push(output.clone());
            if let Some(parent) = output.parent()
                && !parent.exists()
                && let Err(error) = fs::create_dir_all(parent)
            {
                return Err(Box::new(
                    OperationReport::failed(
                        OperationFamily::Patch,
                        Some(handler.descriptor().name.to_string()),
                        "prepare",
                        format!(
                            "failed to prepare validation output path `{}`: {error}",
                            output.display()
                        ),
                        context.single_thread_execution(),
                    )
                    .with_error_kind(rom_weaver_core::RomWeaverErrorKind::Io),
                ));
            }

            let request = PatchApplyRequest {
                input: chain.current_input.clone(),
                patches: vec![resolved_patch_path.clone()],
                output: output.clone(),
            };
            let report = handler
                .apply(&request, &patch_context)
                .map_err(handler_failed)?;
            validate_output = Some(output);
            report
        };
        if report.status != OperationStatus::Succeeded {
            let error_kind = report.resolved_error_kind();
            let mut failure = OperationReport::failed(
                OperationFamily::Patch,
                Some(handler.descriptor().name.to_string()),
                "validate",
                report.label,
                report
                    .thread_execution
                    .or_else(|| context.single_thread_execution()),
            );
            if let Some(error_kind) = error_kind {
                failure = failure.with_error_kind(error_kind);
            }
            return Err(Box::new(Self::name_failed_chain_patch(
                failure,
                index,
                patch_count,
                patch_path,
            )));
        }
        let mut report = report;
        Self::lift_handler_label_warnings(&mut report);
        chain
            .handler_warnings
            .extend(Self::report_warnings(&report));
        if !progress_tracker.saw_meaningful_running_progress() {
            self.emit_running(
                OperationLabel {
                    command: "patch-validate",
                    family: OperationFamily::Patch,
                    format: Some(handler.descriptor().name),
                },
                "validate",
                if patch_count == 1 {
                    format!("validated patch using {}", handler.descriptor().name)
                } else {
                    format!(
                        "validated patch {}/{} using {} (`{}`)",
                        index + 1,
                        patch_count,
                        handler.descriptor().name,
                        patch_path.display()
                    )
                },
                None,
                report.thread_execution.clone(),
            );
        }
        if let Some(output) = validate_output {
            if enforce_checks && !declared_output.is_empty() {
                Self::verify_chain_step_state(&output, "output", declared_output, context)
                    .map_err(|error| check_failed("--patch-output-check", error))?;
            }
            chain.current_input = output;
        }
        Ok(format)
    }

    /// Prefix a failed chain step with its position and file, as `patch apply`
    /// does, so a multi-patch chain says which patch failed. A single patch
    /// keeps the bare message.
    fn name_failed_chain_patch(
        mut report: OperationReport,
        index: usize,
        patch_count: usize,
        patch_path: &Path,
    ) -> OperationReport {
        if patch_count > 1 {
            debug!(
                index,
                patch_count,
                patch = %patch_path.display(),
                "naming the failed patch in a validate chain"
            );
            report.label = format!(
                "patch {}/{} (`{}`): {}",
                index + 1,
                patch_count,
                patch_path.display(),
                report.label
            );
        }
        report
    }
}
