use super::*;

impl CliApp {
    /// Validate each patch independently against the ORIGINAL prepared input (no
    /// sequential chaining). A single failing patch never aborts the others - the
    /// command collects a per-patch verdict for every patch and exits 0 so the
    /// webapp can read individual results (a hard failure would lose them). A
    /// handler error that is not a per-patch verdict (cancellation or an I/O
    /// failure) is the exception: it fails the whole call, which the webapp maps
    /// to a retryable "unknown".
    pub(super) fn run_patch_validate_independent(
        &self,
        resolved_patches: &[ResolvedPatch],
        validate_input: &Path,
        context: &OperationContext,
        probe_threads: Option<ThreadExecution>,
        summary: IndependentValidationSummary,
        declared_checks: &[(patch_plan::PlanState, patch_plan::PlanState)],
    ) -> OperationReport {
        let patch_count = resolved_patches.len();
        debug!(
            patch_count,
            "patch-validate running independent (non-chained) per-patch validation"
        );

        // Probe each patch's handler sequentially (cheap header sniffing). Patches whose handler
        // cannot be resolved - or that cannot run preflight - become already-decided "failed"
        // verdicts rather than aborting the batch.
        let mut ready_jobs: Vec<IndependentReadyJob> = Vec::new();
        let mut decided: Vec<PerPatchVerdict> = Vec::new();
        for (index, patch) in resolved_patches.iter().enumerate() {
            let patch_label = patch.source.to_string_lossy().to_string();
            match self.probe_patch_handler(
                &patch.source,
                &patch.resolved,
                index,
                patch_count,
                probe_threads.clone(),
            ) {
                Ok(handler) => {
                    let format = handler.descriptor().name.to_string();
                    if handler.capabilities().apply {
                        ready_jobs.push(IndependentReadyJob {
                            index,
                            patch: patch_label,
                            input: validate_input.to_path_buf(),
                            resolved: patch.resolved.clone(),
                            format,
                            handler,
                            declared: declared_checks.get(index).cloned(),
                        });
                    } else {
                        let message = format!("{format} does not support patch preflight");
                        trace!(
                            index,
                            patch_count, format, "independent patch verdict: failed (unsupported)"
                        );
                        decided.push(PerPatchVerdict {
                            index,
                            patch: patch_label,
                            format: Some(format),
                            passed: false,
                            unreadable: false,
                            message,
                            error_code: None,
                            unsupported: false,
                        });
                    }
                }
                Err(report) => {
                    trace!(
                        index,
                        patch_count, "independent patch verdict: failed (probe)"
                    );
                    let (message, error_code) = split_verdict_message(report.label.clone());
                    decided.push(PerPatchVerdict {
                        index,
                        patch: patch_label,
                        format: report.format.clone(),
                        passed: false,
                        unreadable: false,
                        message,
                        error_code,
                        unsupported: false,
                    });
                }
            }
        }

        let (computed, planned) = match self.validate_ready_jobs(
            &ready_jobs,
            context,
            patch_count,
            &format!("validating {patch_count} patch(es) independently"),
        ) {
            Ok(result) => result,
            Err(report) => return *report,
        };

        let mut verdicts = decided;
        verdicts.extend(computed);
        // Every enumerated patch produces exactly one decided or computed verdict, so these
        // private indices form a permutation of 0..patch_count. Place each verdict directly
        // at its index to retain input order without allocating or sorting report records.
        for index in 0..verdicts.len() {
            while verdicts[index].index != index {
                let target = verdicts[index].index;
                verdicts.swap(index, target);
            }
        }
        let passed_count = verdicts.iter().filter(|verdict| verdict.passed).count();
        let failed_count = patch_count.saturating_sub(passed_count);
        let status = if failed_count == 0 { "passed" } else { "mixed" };

        let mut formats: Vec<String> = Vec::new();
        for verdict in &verdicts {
            if let Some(format) = &verdict.format
                && !formats.iter().any(|existing| existing == format)
            {
                formats.push(format.clone());
            }
        }

        let IndependentValidationSummary {
            extracted_archives,
            n64_byte_order,
            extracted_patch_notes,
            mut validation_labels,
            min_size,
            expected_size,
            expected_input_checksums,
        } = summary;
        if extracted_archives > 0 {
            validation_labels.push(format!(
                "input resolved via {extracted_archives} container extract step(s)"
            ));
        }
        if let Some(mode) = n64_byte_order {
            validation_labels.push(format!("n64_byte_order={}", mode.id()));
        }
        validation_labels.extend(extracted_patch_notes);

        let format_label = if formats.is_empty() {
            "patch".to_string()
        } else {
            formats.join(", ")
        };
        let suffix = if validation_labels.is_empty() {
            String::new()
        } else {
            format!("; {}", validation_labels.join("; "))
        };
        // Labels render as one terminal line, so verdicts join with "; ".
        let mut verdict_lines = String::new();
        for verdict in &verdicts {
            let outcome = if verdict.passed { "pass" } else { "FAIL" };
            let name = Path::new(&verdict.patch).file_name().map_or_else(
                || verdict.patch.clone(),
                |name| name.to_string_lossy().into_owned(),
            );
            verdict_lines.push_str(&format!("; {outcome} {name}"));
            if !verdict.passed && !verdict.message.is_empty() {
                let message = verdict
                    .message
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ");
                verdict_lines.push_str(&format!(": {message}"));
            }
        }
        let mut per_patch = Vec::with_capacity(verdicts.len());
        for verdict in &verdicts {
            per_patch.push(json!({
                "index": verdict.index,
                "patch": verdict.patch,
                "format": verdict.format,
                "status": if verdict.passed { "passed" } else { "failed" },
                "message": verdict.message,
                "error_code": verdict.error_code,
                "unreadable": verdict.unreadable,
            }));
        }

        let mut report = OperationReport::succeeded(
            OperationFamily::Patch,
            formats.first().cloned(),
            "validate",
            format!(
                "independent patch validation {status}: {passed_count}/{patch_count} passed ({format_label}){suffix}{verdict_lines}"
            ),
            Some(100.0),
            Some(planned),
        );
        report.details = Some(json!({
            "patch_validation": {
                "preflight": true,
                "independent": true,
                "status": status,
                "patch_count": patch_count,
                "passed_count": passed_count,
                "failed_count": failed_count,
                "format": formats.first().cloned(),
                "formats": formats,
                "per_patch": per_patch,
                "source_values": {
                    "minimum_size": min_size,
                    "size": expected_size,
                    "checksums": expected_input_checksums,
                },
            }
        }));
        report
    }

    /// Check one independent job against its declared input and output checks,
    /// applying the patch to a temporary file when an output check exists.
    fn validate_job_with_declared_checks(
        job: &IndependentReadyJob,
        request: &PatchValidateRequest,
        input_check: &patch_plan::PlanState,
        output_check: &patch_plan::PlanState,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let mismatch = |flag: &str, error: RomWeaverError| {
            debug!(index = job.index, flag, %error, "declared patch check failed");
            RomWeaverError::Validation(format!(
                "{flag} mismatch for patch `{}`: {error}",
                job.patch
            ))
        };
        if !input_check.is_empty() {
            Self::verify_chain_step_state(&job.input, "input", input_check, context)
                .map_err(|error| mismatch("--patch-input-check", error))?;
        }
        if output_check.is_empty() {
            return job.handler.validate(request, context);
        }
        let output = context
            .temp_paths()
            .next_path("patch-validate-independent-output", Some("bin"));
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent)?;
        }
        let result = job
            .handler
            .apply(
                &PatchApplyRequest {
                    input: job.input.clone(),
                    patches: request.patches.clone(),
                    output: output.clone(),
                },
                context,
            )
            .and_then(|report| {
                if report.status == OperationStatus::Succeeded {
                    Self::verify_chain_step_state(&output, "output", output_check, context)
                        .map_err(|error| mismatch("--patch-output-check", error))?;
                }
                Ok(report)
            });
        let _ = fs::remove_file(&output);
        result
    }

    /// Fan patch preflight validations across the op's thread budget (capped at the
    /// number of runnable patches; serial on the non-threaded wasm build). A
    /// per-patch cancellation or non-verdict (e.g. I/O) error aborts the whole
    /// batch - validation errors are captured as that patch's "failed"
    /// verdict. `Err` carries the whole-batch abort report.
    pub(super) fn validate_ready_jobs(
        &self,
        ready_jobs: &[IndependentReadyJob],
        context: &OperationContext,
        patch_count: usize,
        running_label: &str,
    ) -> std::result::Result<(Vec<PerPatchVerdict>, ThreadExecution), Box<OperationReport>> {
        let run_one =
            |job: &IndependentReadyJob| -> std::result::Result<PerPatchVerdict, RomWeaverError> {
                context.cancel().check()?;
                let request = PatchValidateRequest {
                    input: job.input.clone(),
                    patches: vec![job.resolved.clone()],
                };
                let parse_failure =
                    patch_structure_failure(job.handler.as_ref(), &job.resolved, context)?;
                let mut unreadable = parse_failure.is_some();
                let (passed, message, unsupported) = if let Some(message) = parse_failure {
                    (false, message, false)
                } else {
                    let outcome = match &job.declared {
                        Some((input_check, output_check)) if context.strict_patch_checksums() => {
                            Self::validate_job_with_declared_checks(
                                job,
                                &request,
                                input_check,
                                output_check,
                                context,
                            )
                        }
                        _ => job.handler.validate(&request, context),
                    };
                    match outcome {
                        Ok(report) => (
                            report.status == OperationStatus::Succeeded,
                            report.label,
                            false,
                        ),
                        Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                        Err(RomWeaverError::Unsupported(op)) => (false, op.to_string(), true),
                        Err(error) => {
                            // An implausible output size comes from the patch's own records, so
                            // no ROM or checksum override can make it apply.
                            unreadable = is_implausible_output_error(&error);
                            (false, error.to_string(), false)
                        }
                    }
                };
                let (message, error_code) = if passed {
                    (message, None)
                } else {
                    split_verdict_message(message)
                };
                let verdict = PerPatchVerdict {
                    index: job.index,
                    patch: job.patch.clone(),
                    format: Some(job.format.clone()),
                    passed,
                    unreadable,
                    message,
                    error_code,
                    unsupported,
                };
                trace!(
                    index = verdict.index,
                    patch_count,
                    format = job.format,
                    passed = verdict.passed,
                    "patch preflight verdict"
                );
                Ok(verdict)
            };

        let capability = ThreadCapability::parallel(Some(ready_jobs.len().max(1)));
        let planned = context.plan_threads(capability.clone());
        let computed = if !ready_jobs.is_empty() {
            self.emit_running(
                OperationLabel {
                    command: "patch-validate",
                    family: OperationFamily::Patch,
                    format: None,
                },
                "validate",
                running_label.to_string(),
                None,
                None,
            );
            if planned.used_parallelism {
                let (execution, pool) = match context.build_pool(capability) {
                    Ok(built) => built,
                    Err(error) => {
                        return Err(Box::new(OperationReport::failed_with_error(
                            OperationFamily::Patch,
                            None,
                            "validate",
                            error,
                            context.single_thread_execution(),
                        )));
                    }
                };
                trace!(
                    used_parallelism = execution.used_parallelism,
                    threads = execution.effective_threads,
                    jobs = ready_jobs.len(),
                    "patch preflight fan-out (parallel)"
                );
                pool.install(|| {
                    ready_jobs
                        .par_iter()
                        .map(run_one)
                        .collect::<std::result::Result<Vec<_>, _>>()
                })
            } else {
                trace!(
                    used_parallelism = false,
                    jobs = ready_jobs.len(),
                    "patch preflight fan-out (serial)"
                );
                (|| {
                    let mut verdicts = Vec::with_capacity(ready_jobs.len());
                    for job in ready_jobs {
                        verdicts.push(run_one(job)?);
                    }
                    Ok(verdicts)
                })()
            }
        } else {
            Ok(Vec::new())
        };

        match computed {
            Ok(verdicts) => Ok((verdicts, planned)),
            // A cancellation or non-verdict error aborts the whole batch as a hard failure so the
            // webapp maps the call to a retryable "unknown" rather than reading partial verdicts.
            Err(error) => {
                debug!("patch preflight aborted: {error}");
                Err(Box::new(OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    Some(planned),
                )))
            }
        }
    }
}
