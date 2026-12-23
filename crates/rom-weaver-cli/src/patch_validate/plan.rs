use super::*;

impl CliApp {
    /// `patch validate --plan`: resolve every patch's input basis and chain
    /// order statically via the verification planner, dry-run only the
    /// patches that consume the original input (chain position 0 and
    /// base-basis patches - mid-chain previous-basis patches are
    /// `chain_deferred`, never falsely "failed" against the wrong bytes),
    /// and emit the typed `PatchValidationPlan` under
    /// `details.patch_validation`. Mixed plan results still exit 0 (unlike
    /// native `--independent`, which exits 1); only cancellation or a non-verdict error is a hard failure.
    pub(super) fn run_patch_validate_plan(
        &self,
        inputs: PatchValidatePlanInputs<'_>,
    ) -> OperationReport {
        let PatchValidatePlanInputs {
            resolved_patches,
            validate_input,
            temp_paths,
            context,
            probe_threads,
            summary,
            flags,
        } = inputs;
        let patch_count = resolved_patches.len();
        debug!(patch_count, "patch-validate running plan resolution");
        let fail_error = |error: RomWeaverError| {
            OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "validate",
                error,
                probe_threads.clone(),
            )
        };
        let PlanResolution {
            handlers,
            plan_inputs,
            base_variants,
            resolved,
            mut per_patch,
        } = match self.resolve_validate_plan(
            resolved_patches,
            validate_input,
            context,
            probe_threads.clone(),
            &flags,
        ) {
            Ok(plan) => plan,
            Err(error) => return fail_error(error),
        };

        let ready_jobs = match Self::plan_ready_jobs(PlanReadyJobInputs {
            resolved_patches,
            validate_input,
            temp_paths,
            context,
            handlers: &handlers,
            plan_inputs: &plan_inputs,
            base_variants: &base_variants,
            per_patch: &per_patch,
        }) {
            Ok(jobs) => jobs,
            Err(error) => return fail_error(error),
        };
        let preflight_count = ready_jobs.len();
        let (preflight_verdicts, planned) = match self.validate_ready_jobs(
            &ready_jobs,
            context,
            patch_count,
            &format!("validating {preflight_count} of {patch_count} patch(es) against the input"),
        ) {
            Ok(result) => result,
            Err(report) => return *report,
        };
        apply_plan_preflight_verdicts(&mut per_patch, preflight_verdicts);
        patch_validation_plan_report(
            resolved,
            per_patch,
            &plan_inputs,
            summary,
            patch_count,
            planned,
        )
    }

    /// Resolves every patch's input basis and chain order against the
    /// prepared input with the shared verification planner. Plan mode reports
    /// the result; the sequential check uses it to honour `--patch-basis`.
    pub(super) fn resolve_validate_plan(
        &self,
        resolved_patches: &[ResolvedPatch],
        validate_input: &Path,
        context: &OperationContext,
        probe_threads: Option<ThreadExecution>,
        flags: &PlanFlagInputs,
    ) -> Result<PlanResolution> {
        let patch_count = resolved_patches.len();
        let base_representation = Self::base_representation(validate_input, None, None)?;
        let endpoint_base_inputs = [(validate_input, "raw", base_representation)];

        let metadata = Self::align_plan_metadata(flags, patch_count)?;

        // Probe handlers; a failed probe (or a format without preflight support)
        // still plans, it just cannot contribute embedded checks or a preflight verdict.
        let ProbedPlanHandlers {
            handlers,
            failures: probe_failures,
        } = self.probe_plan_handlers(resolved_patches, patch_count, probe_threads);

        let mut parse_failures = Vec::with_capacity(patch_count);
        for (patch, handler) in resolved_patches.iter().zip(&handlers) {
            let failure = match handler {
                Some(handler) => {
                    patch_structure_failure(handler.as_ref(), &patch.resolved, context)?
                }
                None => None,
            };
            parse_failures.push(failure);
        }

        let plan_inputs = Self::build_plan_patch_inputs(
            resolved_patches,
            &handlers,
            &metadata,
            flags.default_basis,
            &endpoint_base_inputs,
            context,
        )?;

        let base_variants = self.plan_base_variants(validate_input, &plan_inputs, context)?;

        let mut resolved = patch_plan::resolve_verification_plan(&base_variants, &plan_inputs);
        let mut per_patch = std::mem::take(&mut resolved.per_patch);

        // Probe failures override whatever the planner said.
        for (entry, message) in per_patch
            .iter_mut()
            .zip(probe_failures)
            .filter_map(|(entry, failure)| failure.map(|message| (entry, message)))
        {
            entry.input_verdict = PatchInputVerdict::Failed;
            (entry.message, entry.error_code) = split_verdict_message(message);
        }
        for (entry, failure) in per_patch.iter_mut().zip(parse_failures) {
            if let Some(message) = failure {
                entry.input_verdict = PatchInputVerdict::Failed;
                entry.unreadable = Some(true);
                (entry.message, entry.error_code) = split_verdict_message(message);
            }
        }
        Ok(PlanResolution {
            handlers,
            plan_inputs,
            base_variants,
            resolved,
            per_patch,
        })
    }

    /// Assembles what is known about each patch for the verification planner.
    fn build_plan_patch_inputs(
        resolved_patches: &[ResolvedPatch],
        handlers: &[Option<Arc<dyn rom_weaver_core::PatchHandler>>],
        metadata: &PlanAlignedMetadata,
        default_basis: PatchBasisMode,
        endpoint_base_inputs: &[(&Path, &str, patch_plan::BaseRepresentation)],
        context: &OperationContext,
    ) -> Result<Vec<patch_plan::PlanPatchInput>> {
        let mut plan_inputs: Vec<patch_plan::PlanPatchInput> =
            Vec::with_capacity(resolved_patches.len());
        for (index, patch) in resolved_patches.iter().enumerate() {
            let patch_path = &patch.source;
            let resolved_patch_path = &patch.resolved;
            let mut declared_input = Self::filename_plan_state(&patch.source);
            if let Some(tokens) = metadata.input_check_flags[index].as_ref() {
                let flagged = Self::parse_plan_check_tokens(tokens, "--patch-input-check")?;
                declared_input.checksums.extend(flagged.checksums);
                declared_input.size = flagged.size.or(declared_input.size);
            }
            let mut declared_output = patch_plan::PlanState::default();
            if let Some(tokens) = metadata.output_check_flags[index].as_ref() {
                declared_output = Self::parse_plan_check_tokens(tokens, "--patch-output-check")?;
            }
            let mut plan_input = Self::build_plan_patch_input(
                &patch.source,
                &patch.resolved,
                handlers[index].as_deref(),
                metadata.basis_modes[index]
                    .unwrap_or(default_basis)
                    .declared(),
                declared_input,
                declared_output,
                context,
            );
            if patch_plan::should_resolve_base_endpoints(index, plan_input.declared_basis)
                && let Some(handler) = handlers[index].as_deref()
            {
                plan_input.base_executions = match Self::resolve_base_endpoint_selections(
                    handler,
                    resolved_patch_path,
                    endpoint_base_inputs,
                    context,
                ) {
                    Ok(matches) => matches
                        .into_iter()
                        .map(|matched| matched.selection)
                        .collect(),
                    Err(RomWeaverError::Cancelled) => {
                        return Err(RomWeaverError::Cancelled);
                    }
                    Err(error) => {
                        debug!(
                            %error,
                            patch = %patch_path.display(),
                            "handler-normalized base endpoint evidence unavailable"
                        );
                        Vec::new()
                    }
                };
            }
            plan_inputs.push(plan_input);
        }
        Ok(plan_inputs)
    }

    fn plan_ready_jobs(inputs: PlanReadyJobInputs<'_>) -> Result<Vec<IndependentReadyJob>> {
        let PlanReadyJobInputs {
            resolved_patches,
            validate_input,
            temp_paths,
            context,
            handlers,
            plan_inputs,
            base_variants,
            per_patch,
        } = inputs;
        let is_speculative_base = |verdict: &PatchPlanVerdict| {
            verdict.basis == PatchInputBasis::Previous
                && verdict.basis_source == PatchBasisSource::Default
        };
        let mut ready_jobs = Vec::with_capacity(resolved_patches.len());
        for (index, patch) in resolved_patches.iter().enumerate() {
            let verdict = &per_patch[index];
            let reverse_only_base_match = plan_inputs[index].has_only_reverse_base_executions();
            // A reversible reverse match may be an ordinary forward revert
            // of the intermediate; it does not prove a speculative base step.
            if is_speculative_base(verdict) && reverse_only_base_match {
                continue;
            }
            let consumes_base = index == 0
                || verdict.basis == PatchInputBasis::Base
                || is_speculative_base(verdict);
            if !consumes_base || verdict.input_verdict == PatchInputVerdict::Failed {
                continue;
            }
            let Some(handler) = handlers[index].clone() else {
                continue;
            };
            if handler.capabilities().apply {
                ready_jobs.push(IndependentReadyJob {
                    index,
                    patch: patch.source.to_string_lossy().to_string(),
                    input: validate_input.to_path_buf(),
                    resolved: patch.resolved.clone(),
                    format: handler.descriptor().name.to_string(),
                    handler,
                    declared: None,
                });
            }
        }
        let raw_representation = base_variants
            .iter()
            .find(|variant| variant.name == "raw")
            .map(|variant| variant.representation)
            .unwrap_or_default();
        let mut staged_inputs: Vec<(patch_plan::BaseRepresentation, PathBuf)> = Vec::new();
        for job in &mut ready_jobs {
            let PatchInputMatch::Base { variant } = &per_patch[job.index].matched else {
                continue;
            };
            let Some(target) = base_variants
                .iter()
                .find(|candidate| candidate.name == *variant)
                .map(|candidate| candidate.representation)
            else {
                continue;
            };
            if target == raw_representation {
                continue;
            }
            if let Some((_, input)) = staged_inputs
                .iter()
                .find(|(representation, _)| *representation == target)
            {
                job.input = input.clone();
                continue;
            }

            let mut staged = validate_input.to_path_buf();
            if target.headerless != raw_representation.headerless {
                if target.headerless != Some(true) {
                    return Err(RomWeaverError::Validation(
                        "cannot restore a ROM header while staging patch validation".to_string(),
                    ));
                }
                context.cancel().check()?;
                let headerless = context
                    .temp_paths()
                    .next_path("patch-validate-plan-input-noheader", Some("bin"));
                temp_paths.push(headerless.clone());
                Self::strip_header_to_temp(&staged, &headerless)?;
                staged = headerless;
            }
            if target.n64_byte_order != raw_representation.n64_byte_order {
                let (Some(source), Some(target_order)) =
                    (raw_representation.n64_byte_order, target.n64_byte_order)
                else {
                    return Err(RomWeaverError::Validation(
                        "cannot resolve N64 byte order while staging patch validation".to_string(),
                    ));
                };
                context.cancel().check()?;
                let transformed = context
                    .temp_paths()
                    .next_path("patch-validate-plan-input-n64-byte-order", Some("bin"));
                temp_paths.push(transformed.clone());
                Self::rewrite_n64_byte_order(&staged, &transformed, source, target_order)?;
                staged = transformed;
            }
            staged_inputs.push((target, staged.clone()));
            job.input = staged;
        }
        Ok(ready_jobs)
    }

    /// Parse the per-patch input and output checks that sequential validation
    /// enforces against the real intermediate bytes.
    pub(super) fn declared_chain_checks(
        flags: &PlanFlagInputs,
        patch_count: usize,
    ) -> Result<Vec<(patch_plan::PlanState, patch_plan::PlanState)>> {
        let metadata = Self::align_plan_metadata(flags, patch_count)?;
        let parse = |tokens: &Option<String>, flag: &str| -> Result<patch_plan::PlanState> {
            match tokens {
                Some(tokens) => Self::parse_plan_check_tokens(tokens, flag),
                None => Ok(patch_plan::PlanState::default()),
            }
        };
        (0..patch_count)
            .map(|index| {
                Ok((
                    parse(&metadata.input_check_flags[index], "--patch-input-check")?,
                    parse(&metadata.output_check_flags[index], "--patch-output-check")?,
                ))
            })
            .collect()
    }

    pub(super) fn align_plan_metadata(
        flags: &PlanFlagInputs,
        patch_count: usize,
    ) -> Result<PlanAlignedMetadata> {
        Ok(PlanAlignedMetadata {
            basis_modes: crate::weave_create::aligned_metadata(
                &flags.basis,
                patch_count,
                "--patch-basis",
            )?,
            input_check_flags: crate::weave_create::aligned_metadata(
                &flags.input_checks,
                patch_count,
                "--patch-input-check",
            )?,
            output_check_flags: crate::weave_create::aligned_metadata(
                &flags.output_checks,
                patch_count,
                "--patch-output-check",
            )?,
        })
    }

    pub(super) fn probe_plan_handlers(
        &self,
        resolved_patches: &[ResolvedPatch],
        patch_count: usize,
        probe_threads: Option<ThreadExecution>,
    ) -> ProbedPlanHandlers {
        let mut handlers = Vec::with_capacity(patch_count);
        let mut probe_failures = vec![None; patch_count];
        for (index, patch) in resolved_patches.iter().enumerate() {
            match self.probe_patch_handler(
                &patch.source,
                &patch.resolved,
                index,
                patch_count,
                probe_threads.clone(),
            ) {
                Ok(handler) => handlers.push(Some(handler)),
                Err(report) => {
                    probe_failures[index] = Some(report.label.clone());
                    handlers.push(None);
                }
            }
        }
        ProbedPlanHandlers {
            handlers,
            failures: probe_failures,
        }
    }

    /// Parse a comma-separable `ALGO=HEX` / `size=N` flag value with the
    /// same token rules `patch apply` uses for these flags.
    pub(super) fn parse_plan_check_tokens(
        value: &str,
        flag: &str,
    ) -> Result<patch_plan::PlanState> {
        let parsed = crate::expect_tokens::parse_patch_check_value(value, flag)?;
        Ok(patch_plan::PlanState {
            checksums: parsed.checksums,
            size: parsed.size,
        })
    }

    pub(super) fn filename_plan_state(patch_path: &Path) -> patch_plan::PlanState {
        patch_path
            .file_name()
            .and_then(|name| name.to_str())
            .map(parse_filename_requirements)
            .map(|requirements| patch_plan::PlanState {
                checksums: requirements.checksums,
                size: requirements.size,
            })
            .unwrap_or_default()
    }
}

/// Folds the preflight verdicts into the planner's per-patch verdicts.
fn apply_plan_preflight_verdicts(
    per_patch: &mut [PatchPlanVerdict],
    preflight_verdicts: Vec<PerPatchVerdict>,
) {
    // Probe the base for chain heads, proven base inputs, and speculative chained inputs. A
    // checksumless patch should not appear chained merely because it follows another patch.
    let is_speculative_base = |verdict: &PatchPlanVerdict| {
        verdict.basis == PatchInputBasis::Previous
            && verdict.basis_source == PatchBasisSource::Default
    };
    for preflight in preflight_verdicts {
        let entry = &mut per_patch[preflight.index];
        let speculative = is_speculative_base(entry);
        if preflight.passed {
            if entry.input_verdict == PatchInputVerdict::Unknown
                || (speculative && entry.input_verdict == PatchInputVerdict::ChainDeferred)
            {
                entry.input_verdict = PatchInputVerdict::Passed;
                entry.message = preflight.message;
                // A guessed-chain patch that cleanly applies to the ROM consumes the base like
                // the head: present it identically (base basis, green check) so its verdict no
                // longer depends on list position.
                if speculative {
                    entry.basis = PatchInputBasis::Base;
                }
            }
        } else if preflight.unreadable || !speculative {
            // A definite base consumer that fails is a real failure. A guessed-chain patch that
            // fails to apply to the base is NOT proven bad - it may genuinely target an
            // intermediate - so its honest `chain_deferred` verdict stands.
            entry.input_verdict = PatchInputVerdict::Failed;
            entry.unreadable = preflight.unreadable.then_some(true);
            entry.message = preflight.message;
            entry.error_code = preflight.error_code;
            entry.unsupported = preflight.unsupported;
        }
    }
}
