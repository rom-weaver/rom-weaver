use super::*;

use rayon::prelude::*;

use super::patch_apply::{
    ChainN64TransitionPlan, N64AutoInference, N64TargetRequest, N64TargetResolution, PatchSelectors,
};
use super::patch_commands::{
    PatchApplyProgressSink, PatchApplyProgressTracker, patch_progress_segment_start,
};

impl CliApp {
    pub(super) fn run_patch_validate(&self, args: PatchValidateCommand) -> AppRunOutcome {
        let rom_filter = args.rom_filter();
        let patch_filter = args.patch_filter();
        trace!(
            input = %args.input.display(),
            selections = args.select.len(),
            rom_filter,
            patch_filter,
            patch_count = args.patches.len(),
            no_extract = args.no_extract,
            no_ignore = args.no_ignore,
            assume_in = args.assume_in.len(),
            expect_in = args.expect_in.len(),
            strip_header = args.strip_header,
            n64_byte_order = ?args.n64_byte_order,
            ignore_checksum_validation = args.ignore_checksum_validation,
            independent = args.independent,
            plan = args.plan,
            patch_basis = args.patch_basis.len(),
            default_patch_basis = ?args.default_patch_basis,
            patch_input_checks = args.patch_input_check.len(),
            patch_output_checks = args.patch_output_check.len(),
            threads = %args.threads,
            "starting patch-validate command"
        );
        if args.input == Path::new("-") {
            debug!("patch validate refused stdin input");
            let report = OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "patch validate does not read from stdin; pass a file path".to_string(),
                None,
            );
            return self.finish("patch-validate", report);
        }
        if let Some(report) = Self::unseekable_rom_input_failure("patch validate", &args.input) {
            return self.finish("patch-validate", report);
        }
        let PatchValidateCommand {
            input,
            select,
            filter: _,
            no_extract,
            no_ignore,
            patches,
            patch_select,
            assume_in,
            expect_in,
            strip_header,
            n64_byte_order,
            ignore_checksum_validation,
            independent,
            plan,
            patch_basis,
            default_patch_basis,
            patch_input_check,
            patch_output_check,
            threads,
        } = args;
        let input_kind_filter = Self::archive_entry_kind_filter(rom_filter, false);
        let patch_kind_filter = Self::archive_entry_kind_filter(false, patch_filter);
        let context =
            self.context(threads)
                .with_patch_checksum_validation(if ignore_checksum_validation {
                    PatchChecksumValidation::Ignore
                } else {
                    PatchChecksumValidation::Strict
                });
        let probe_threads = context.single_thread_execution();
        let fail_error = |stage: &str, error: RomWeaverError| {
            OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                probe_threads.clone(),
            )
        };
        let cached_input_checksums = match parse_expect_tokens(&assume_in, "--assume-in", false) {
            Ok(spec) => spec.checksums,
            Err(error) => {
                return self.finish("patch-validate", fail_error("validate", error));
            }
        };
        let n64_byte_order = n64_byte_order.unwrap_or_default();
        let expect_spec = match parse_expect_tokens(&expect_in, "--expect-in", true) {
            Ok(spec) => spec,
            Err(error) => {
                return self.finish("patch-validate", fail_error("validate", error));
            }
        };
        let mut expected_input_checksums = expect_spec.checksums;
        let mut effective_expected_size = expect_spec.size;
        let validate_with_min_size = expect_spec.min_size;
        // Plan mode routes every patch's filename requirements through the
        // planner as per-patch declared checks instead of folding the first
        // patch's into the hard input gate.
        if !ignore_checksum_validation
            && !plan
            && let Some(first_patch) = patches.first()
            && let Some(patch_name) = first_patch.file_name().and_then(|name| name.to_str())
            && let Some(report) = self.merge_filename_requirements(
                "patch-validate",
                first_patch,
                patch_name,
                &mut expected_input_checksums,
                &mut effective_expected_size,
                probe_threads.clone(),
            )
        {
            return self.finish("patch-validate", report);
        }
        if let Some(report) = self.require_patch_validate_paths(&input, &patches, &probe_threads) {
            return self.finish("patch-validate", report);
        }

        let (resolved_input, resolved_patch_list, mut temp_paths) = match self
            .resolve_patch_validate_sources(
                PatchValidateSourceArgs {
                    input: &input,
                    select: &select,
                    patches: &patches,
                    patch_select: &patch_select,
                    no_extract,
                    no_ignore,
                    input_kind_filter,
                    patch_kind_filter,
                    cached_input_checksums: &cached_input_checksums,
                },
                &context,
            ) {
            Ok(resolved) => resolved,
            Err(error) => {
                return self.finish("patch-validate", fail_error("prepare", error));
            }
        };

        let report = if patches.is_empty() {
            OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "at least one --patch value is required".to_string(),
                probe_threads.clone(),
            )
        } else {
            self.validate_resolved_patches(
                PatchValidateRun {
                    resolved_input: resolved_input.source,
                    extracted_archives: resolved_input.extracted_archives,
                    resolved_patches: resolved_patch_list.patches,
                    extracted_patch_notes: resolved_patch_list.extracted_notes,
                    cached_input_checksums,
                    expected_input_checksums,
                    effective_expected_size,
                    validate_with_min_size,
                    n64_byte_order,
                    strip_header,
                    plan,
                    independent,
                    plan_flags: PlanFlagInputs {
                        basis: patch_basis,
                        default_basis: default_patch_basis.unwrap_or(PatchBasisMode::Auto),
                        input_checks: patch_input_check,
                        output_checks: patch_output_check,
                    },
                    probe_threads,
                },
                &context,
                &mut temp_paths,
            )
        };

        Self::cleanup_temp_paths(&temp_paths);
        self.finish("patch-validate", report)
    }

    fn require_patch_validate_paths(
        &self,
        input: &Path,
        patches: &[PathBuf],
        probe_threads: &Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        if let Some(report) =
            self.require_readable_file(OperationFamily::Patch, None, input, probe_threads.clone())
        {
            return Some(report);
        }
        for patch_path in patches {
            if let Some(report) = self.require_readable_file(
                OperationFamily::Patch,
                None,
                patch_path,
                probe_threads.clone(),
            ) {
                return Some(report);
            }
        }
        None
    }

    /// Resolves the input and every patch (auto-extracting containers) and returns the
    /// temp paths the resolution created.
    fn resolve_patch_validate_sources(
        &self,
        args: PatchValidateSourceArgs<'_>,
        context: &OperationContext,
    ) -> Result<(ResolvedChecksumSource, ResolvedPatchList, Vec<PathBuf>)> {
        let resolved_input = self.resolve_source_with_auto_extract(
            args.input,
            args.select,
            context,
            AutoExtractResolutionLabels {
                command: "patch-validate",
                family: OperationFamily::Patch,
                format: None,
                source_label: "patch validate input",
                temp_prefix: "patch-validate-input-extract",
            },
            AutoExtractResolutionFlags {
                no_extract: args.no_extract,
                no_ignore: args.no_ignore,
                kind_filter: args.input_kind_filter,
                stop_on_single_payload_codec: false,
            },
            false,
        )?;
        // Reuse the host-provided input checksums (the CRC32 the webapp already computed during
        // staging) for the handler's source-checksum verification - preflight otherwise
        // re-reads the whole input just to re-derive a CRC32 we already have.
        context.seed_checksums(&resolved_input.source, args.cached_input_checksums);
        let mut temp_paths = resolved_input.cleanup_paths.clone();
        let resolved_patches = self.resolve_patches(
            args.patches,
            PatchSelectors {
                select: args.select,
                per_patch: args.patch_select,
            },
            context,
            AutoExtractResolutionFlags {
                no_extract: args.no_extract,
                no_ignore: args.no_ignore,
                kind_filter: args.patch_kind_filter,
                stop_on_single_payload_codec: false,
            },
            PatchResolveLabels {
                command: "patch-validate",
                noun: "patch validate",
                temp_prefix: "patch-validate-patch-extract",
            },
            &mut temp_paths,
        )?;
        Ok((resolved_input, resolved_patches, temp_paths))
    }

    /// Prepares the validate input, checks the input expectations, and dispatches to the
    /// plan, independent, or sequential validation mode.
    fn validate_resolved_patches(
        &self,
        run: PatchValidateRun,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> OperationReport {
        let (validate_input, n64_order) =
            match self.prepare_patch_validate_input(&run, context, temp_paths) {
                Ok(prepared) => prepared,
                Err(report) => return *report,
            };
        let validation_labels =
            match self.check_patch_validate_input(&run, &validate_input, context) {
                Ok(labels) => labels,
                Err(report) => return *report,
            };
        let PatchValidateRun {
            resolved_patches,
            extracted_archives,
            extracted_patch_notes,
            expected_input_checksums,
            effective_expected_size,
            validate_with_min_size,
            n64_byte_order,
            plan,
            independent,
            plan_flags,
            probe_threads,
            ..
        } = run;

        if plan {
            return self.run_patch_validate_plan(PatchValidatePlanInputs {
                resolved_patches: &resolved_patches,
                validate_input: &validate_input,
                temp_paths,
                context,
                probe_threads: probe_threads.clone(),
                summary: IndependentValidationSummary {
                    extracted_archives,
                    n64_byte_order: (n64_order.is_some()
                        || n64_byte_order != PatchN64ByteOrderMode::Auto)
                        .then_some(n64_byte_order),
                    extracted_patch_notes,
                    validation_labels,
                    min_size: validate_with_min_size,
                    expected_size: effective_expected_size,
                    expected_input_checksums: expected_input_checksums.clone(),
                },
                flags: plan_flags,
            });
        }

        if independent {
            let declared_checks =
                match Self::declared_chain_checks(&plan_flags, resolved_patches.len()) {
                    Ok(checks) => checks,
                    Err(error) => {
                        return OperationReport::failed_with_error(
                            OperationFamily::Patch,
                            None,
                            "validate",
                            error,
                            probe_threads.clone(),
                        );
                    }
                };
            return self.run_patch_validate_independent(
                &resolved_patches,
                &validate_input,
                context,
                probe_threads.clone(),
                IndependentValidationSummary {
                    extracted_archives,
                    n64_byte_order: (n64_order.is_some()
                        || n64_byte_order != PatchN64ByteOrderMode::Auto)
                        .then_some(n64_byte_order),
                    extracted_patch_notes,
                    validation_labels,
                    min_size: validate_with_min_size,
                    expected_size: effective_expected_size,
                    expected_input_checksums: expected_input_checksums.clone(),
                },
                &declared_checks,
            );
        }

        let patch_count = resolved_patches.len();
        // A mid-chain patch authored against the original ROM (inferred from
        // its checksums, or set with --patch-basis/--default-patch-basis) is
        // checked against that ROM and then run without its embedded
        // source/target checks, exactly as `patch apply` runs it.
        let validation_steps = if patch_count > 1 {
            match self.resolve_validate_plan(
                &resolved_patches,
                &validate_input,
                context,
                probe_threads.clone(),
                &plan_flags,
            ) {
                Ok(plan) => match Self::validation_steps(plan.per_patch, context) {
                    Ok(flags) => Some(flags),
                    Err(report) => return *report,
                },
                Err(error) => {
                    return OperationReport::failed_with_error(
                        OperationFamily::Patch,
                        None,
                        "validate",
                        error,
                        probe_threads.clone(),
                    );
                }
            }
        } else {
            None
        };
        let declared_checks = match Self::declared_chain_checks(&plan_flags, patch_count) {
            Ok(checks) => checks,
            Err(error) => {
                return OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    probe_threads.clone(),
                );
            }
        };
        let mut chain = PatchValidateChain {
            declared_checks,
            current_input: validate_input,
            n64_order,
            n64_byte_order,
            probe_threads,
            validation_steps,
            handler_warnings: Vec::new(),
        };
        let mut formats = Vec::with_capacity(patch_count);
        for (index, patch) in resolved_patches.iter().enumerate() {
            match self.validate_sequential_patch(
                &mut chain,
                patch,
                index,
                patch_count,
                context,
                temp_paths,
            ) {
                Ok(format) => formats.push(format),
                Err(report) => return *report,
            }
        }

        let mut validation_labels = validation_labels;
        if extracted_archives > 0 {
            validation_labels.push(format!(
                "input resolved via {extracted_archives} container extract step(s)"
            ));
        }
        if chain.n64_order.is_some() || n64_byte_order != PatchN64ByteOrderMode::Auto {
            validation_labels.push(format!("n64_byte_order={}", n64_byte_order.id()));
        }
        validation_labels.extend(extracted_patch_notes);
        let mut report = patch_validate_passed_report(
            formats,
            patch_count,
            validation_labels,
            validate_with_min_size,
            effective_expected_size,
            expected_input_checksums,
            context,
        );
        Self::append_report_warnings(&mut report, chain.handler_warnings);
        report
    }

    /// Strips the header (with `--strip-header`) and transforms the N64 byte order of the
    /// input that validation reads.
    fn prepare_patch_validate_input(
        &self,
        run: &PatchValidateRun,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> std::result::Result<(PathBuf, Option<N64ByteOrderTransform>), Box<OperationReport>> {
        let compat_failed = |error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "compat",
                error,
                context.single_thread_execution(),
            ))
        };
        let validate_input = if run.strip_header {
            self.emit_running(
                OperationLabel {
                    command: "patch-validate",
                    family: OperationFamily::Patch,
                    format: None,
                },
                "prepare",
                "stripping ROM header before patch validation",
                None,
                None,
            );
            let stripped_path = context
                .temp_paths()
                .next_path("patch-validate-input-noheader", Some("bin"));
            Self::strip_header_to_temp(&run.resolved_input, &stripped_path)
                .map_err(compat_failed)?;
            temp_paths.push(stripped_path.clone());
            stripped_path
        } else {
            run.resolved_input.clone()
        };
        // Validate stays on checksum proof. It writes nothing, so it has no
        // output bytes to protect, and its verdict has no place to report a
        // decision made on evidence rather than proof.
        let resolution = self
            .resolve_patch_n64_target(
                N64TargetRequest {
                    input: &validate_input,
                    patch: run
                        .resolved_patches
                        .first()
                        .map(|patch| patch.resolved.as_path()),
                    expected_input_checksums: &run.expected_input_checksums,
                    weave_rom_order: None,
                    mode: run.n64_byte_order,
                    inference: N64AutoInference::ChecksumOnly,
                },
                context,
                temp_paths,
            )
            .map_err(compat_failed)?;
        let Some(N64TargetResolution {
            source: source_order,
            target: target_order,
            ..
        }) = resolution
        else {
            return Ok((validate_input, None));
        };
        let n64_order = Some(N64ByteOrderTransform {
            from: target_order,
            to: source_order,
        });
        if source_order == target_order {
            return Ok((validate_input, n64_order));
        }
        self.emit_running(
            OperationLabel {
                command: "patch-validate",
                family: OperationFamily::Patch,
                format: None,
            },
            "compat",
            format!("transforming N64 input byte order to {}", target_order.id()),
            None,
            context.single_thread_execution(),
        );
        let transformed_path = context
            .temp_paths()
            .next_path("patch-validate-input-n64-byte-order", Some("bin"));
        Self::rewrite_n64_byte_order(
            &validate_input,
            &transformed_path,
            source_order,
            target_order,
        )
        .map_err(compat_failed)?;
        temp_paths.push(transformed_path.clone());
        Ok((transformed_path, n64_order))
    }

    /// Checks the input's expected size and checksums and returns their validation labels.
    fn check_patch_validate_input(
        &self,
        run: &PatchValidateRun,
        validate_input: &Path,
        context: &OperationContext,
    ) -> std::result::Result<Vec<String>, Box<OperationReport>> {
        let validate_failed = |error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "validate",
                error,
                context.single_thread_execution(),
            ))
        };
        let mut validation_labels = Vec::new();
        let transformed_checksum_hints = BTreeMap::new();
        let effective_checksum_hints = if validate_input == run.resolved_input {
            &run.cached_input_checksums
        } else {
            &transformed_checksum_hints
        };
        if run.effective_expected_size.is_some() || run.validate_with_min_size.is_some() {
            let label = Self::validate_patch_size(
                validate_input,
                "input",
                run.effective_expected_size,
                run.validate_with_min_size,
            )
            .map_err(validate_failed)?;
            validation_labels.push(label);
        }
        if !run.expected_input_checksums.is_empty() {
            self.emit_running(
                OperationLabel {
                    command: "patch-validate",
                    family: OperationFamily::Patch,
                    format: None,
                },
                "validate",
                format!(
                    "validating {} requested input checksum(s)",
                    run.expected_input_checksums.len()
                ),
                None,
                context.single_thread_execution(),
            );
            let label = Self::validate_patch_apply_expected_checksums(
                validate_input,
                &run.expected_input_checksums,
                effective_checksum_hints,
                "input",
                context,
            )
            .map_err(validate_failed)?;
            validation_labels.push(label);
        }
        Ok(validation_labels)
    }

    /// Preserves the planner's basis and reversible endpoint for each chain step.
    #[inline(never)]
    fn validation_steps(
        per_patch: Vec<PatchPlanVerdict>,
        context: &OperationContext,
    ) -> std::result::Result<Vec<PatchPlanVerdict>, Box<OperationReport>> {
        for (index, verdict) in per_patch.iter().enumerate() {
            let base = index > 0 && verdict.basis == PatchInputBasis::Base;
            if base
                && context.strict_patch_checksums()
                && verdict.input_verdict == PatchInputVerdict::Failed
            {
                // A structurally unreadable patch says nothing about the ROM, so
                // surface its parser error instead of blaming the ROM.
                let message = if verdict.unreadable == Some(true) {
                    verdict.message.clone()
                } else {
                    format!(
                        "patch {} was set to apply to the original ROM but does not match it: {}",
                        index + 1,
                        verdict.message
                    )
                };
                return Err(Box::new(
                    OperationReport::failed(
                        OperationFamily::Patch,
                        verdict.format.clone(),
                        "validate",
                        message,
                        None,
                    )
                    .with_error_kind(rom_weaver_core::RomWeaverErrorKind::Validation),
                ));
            }
        }
        Ok(per_patch)
    }

    /// Validates one patch of a sequential chain and advances the chain input. Returns the
    /// patch's format name.
    fn validate_sequential_patch(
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

    /// Validate each patch independently against the ORIGINAL prepared input (no
    /// sequential chaining). A single failing patch never aborts the others - the
    /// command collects a per-patch verdict for every patch and exits 0 so the
    /// webapp can read individual results (a hard failure would lose them). A
    /// handler error that is not a per-patch verdict (cancellation or an I/O
    /// failure) is the exception: it fails the whole call, which the webapp maps
    /// to a retryable "unknown".
    fn run_patch_validate_independent(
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
    fn validate_ready_jobs(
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

    /// `patch validate --plan`: resolve every patch's input basis and chain
    /// order statically via the verification planner, dry-run only the
    /// patches that consume the original input (chain position 0 and
    /// base-basis patches - mid-chain previous-basis patches are
    /// `chain_deferred`, never falsely "failed" against the wrong bytes),
    /// and emit the typed `PatchValidationPlan` under
    /// `details.patch_validation`. Mixed plan results still exit 0 (unlike
    /// native `--independent`, which exits 1); only cancellation or a non-verdict error is a hard failure.
    fn run_patch_validate_plan(&self, inputs: PatchValidatePlanInputs<'_>) -> OperationReport {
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
    fn resolve_validate_plan(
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
    fn declared_chain_checks(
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

    fn align_plan_metadata(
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

    fn probe_plan_handlers(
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
    fn parse_plan_check_tokens(value: &str, flag: &str) -> Result<patch_plan::PlanState> {
        let parsed = crate::expect_tokens::parse_patch_check_value(value, flag)?;
        Ok(patch_plan::PlanState {
            checksums: parsed.checksums,
            size: parsed.size,
        })
    }

    fn filename_plan_state(patch_path: &Path) -> patch_plan::PlanState {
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

    /// Build the planner record shared by plan-mode validation and apply-time
    /// basis resolution. Plan validation adds every filename declaration before
    /// calling; apply deliberately does not, because only the first patch name
    /// is part of apply's long-standing hard input gate.
    pub(super) fn build_plan_patch_input(
        patch_path: &Path,
        resolved_patch_path: &Path,
        handler: Option<&dyn rom_weaver_core::PatchHandler>,
        declared_basis: Option<PatchInputBasis>,
        declared_input: patch_plan::PlanState,
        declared_output: patch_plan::PlanState,
        context: &OperationContext,
    ) -> patch_plan::PlanPatchInput {
        let embedded = handler
            .and_then(|handler| handler.describe_metadata(resolved_patch_path, context).ok())
            .map(|report| patch_plan::parse_endpoint_variants(report.details.as_ref()))
            .unwrap_or_default();
        patch_plan::PlanPatchInput {
            name: patch_path.to_string_lossy().to_string(),
            format: handler.map(|handler| handler.descriptor().name.to_string()),
            declared_basis,
            declared_input,
            declared_input_infers_base: true,
            declared_output,
            embedded,
            base_executions: Vec::new(),
        }
    }

    /// Resolve handler-normalized base endpoints against both the exact bytes
    /// the chain consumes and the original resolved representation. Compat
    /// transforms can make either path the only one a format recognizes.
    pub(super) fn resolve_base_endpoint_selections(
        handler: &dyn rom_weaver_core::PatchHandler,
        patch_path: &Path,
        base_inputs: &[(&Path, &str, patch_plan::BaseRepresentation)],
        context: &OperationContext,
    ) -> Result<Vec<patch_plan::BaseEndpointMatch>> {
        let mut matches = Vec::new();
        let mut first_error = None;
        for &(input, variant, representation) in base_inputs {
            match handler.resolve_endpoint_selections(patch_path, input, context) {
                Ok(found) => {
                    for selection in found {
                        if !matches
                            .iter()
                            .any(|matched: &patch_plan::BaseEndpointMatch| {
                                matched.selection == selection
                            })
                        {
                            matches.push(patch_plan::BaseEndpointMatch {
                                selection,
                                variant: variant.to_string(),
                                representation,
                            });
                        }
                    }
                }
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) => {
                    debug!(
                        %error,
                        input = %input.display(),
                        "handler-normalized endpoint resolution failed for base representation"
                    );
                    first_error.get_or_insert(error);
                }
            }
        }
        if matches.is_empty()
            && let Some(error) = first_error
        {
            return Err(error);
        }
        Ok(matches)
    }

    /// Compute all base representations used by strict plan validation.
    pub(super) fn plan_base_variants(
        &self,
        validate_input: &Path,
        plan_inputs: &[patch_plan::PlanPatchInput],
        context: &OperationContext,
    ) -> Result<Vec<patch_plan::BaseVariant>> {
        let mut algorithms: Vec<String> = Vec::new();
        for input in plan_inputs {
            let mut collect = |state: &patch_plan::PlanState| {
                for algorithm in state.checksums.keys() {
                    if !algorithms.iter().any(|existing| existing == algorithm) {
                        algorithms.push(algorithm.clone());
                    }
                }
            };
            collect(&input.declared_input);
            for variant in &input.embedded {
                collect(&variant.input);
            }
        }

        let representation = Self::base_representation(validate_input, None, None)?;
        Self::base_variants_for_algorithms(
            validate_input,
            &algorithms,
            context,
            false,
            "",
            representation,
        )
    }

    /// Apply only needs extra whole-base hashes for a declared base check or
    /// when an automatic later step has embedded endpoint evidence that can
    /// distinguish base from previous. Inference-only hashing is best-effort;
    /// an explicit declared base state remains a strict validation request.
    pub(super) fn plan_apply_base_variants(
        original_input: &Path,
        original_representation: patch_plan::BaseRepresentation,
        prepared_input: &Path,
        prepared_representation: patch_plan::BaseRepresentation,
        plan_inputs: &[patch_plan::PlanPatchInput],
        first_step_reads_base: bool,
        context: &OperationContext,
    ) -> Result<Vec<patch_plan::BaseVariant>> {
        let mut algorithms = Vec::new();
        let mut has_required_base_state = false;
        for (index, input) in plan_inputs.iter().enumerate() {
            let declared_base = input.declared_basis == Some(PatchInputBasis::Base);
            // A first step that reads the base needs hashed variants only for
            // a declared base check: without them a pinned size alone decides
            // the verdict and can conflict with the headerless variant. Its
            // embedded endpoints are matched by the handler-normalized
            // endpoint selection instead. A first step reading another source
            // is verified against that source at run time.
            if (index == 0 && !(declared_base && first_step_reads_base))
                || input.declared_basis == Some(PatchInputBasis::Previous)
            {
                continue;
            }
            for algorithm in input.declared_input.checksums.keys() {
                if !algorithms.iter().any(|existing| existing == algorithm) {
                    algorithms.push(algorithm.clone());
                }
            }
            if declared_base {
                has_required_base_state |= !input.declared_input.is_empty();
            }
            if index == 0 {
                continue;
            }
            for variant in &input.embedded {
                for algorithm in variant.input.checksums.keys() {
                    if !algorithms.iter().any(|existing| existing == algorithm) {
                        algorithms.push(algorithm.clone());
                    }
                }
            }
        }
        debug!(
            ?algorithms,
            has_required_base_state, first_step_reads_base, "planning apply base variants"
        );
        let build_variants = || -> Result<Vec<patch_plan::BaseVariant>> {
            let mut variants = Self::base_variants_for_algorithms(
                original_input,
                &algorithms,
                context,
                !has_required_base_state,
                "",
                original_representation,
            )?;
            if prepared_input != original_input {
                for variant in Self::base_variants_for_algorithms(
                    prepared_input,
                    &algorithms,
                    context,
                    !has_required_base_state,
                    "prepared-",
                    prepared_representation,
                )? {
                    if !variants
                        .iter()
                        .any(|existing| existing.state == variant.state)
                    {
                        variants.push(variant);
                    }
                }
            }
            Ok(variants)
        };
        match build_variants() {
            Ok(variants) => Ok(variants),
            Err(RomWeaverError::Cancelled) => Err(RomWeaverError::Cancelled),
            Err(error) if !has_required_base_state => {
                debug!(%error, "base inference unavailable; preserving normal patch execution");
                Ok(vec![patch_plan::BaseVariant {
                    name: "raw".to_string(),
                    state: patch_plan::PlanState::default(),
                    representation: original_representation,
                }])
            }
            Err(error) => Err(error),
        }
    }

    pub(super) fn base_variants_for_algorithms(
        input: &Path,
        algorithms: &[String],
        context: &OperationContext,
        best_effort: bool,
        name_prefix: &str,
        raw_representation: patch_plan::BaseRepresentation,
    ) -> Result<Vec<patch_plan::BaseVariant>> {
        let input_size = match fs::metadata(input) {
            Ok(metadata) => Some(metadata.len()),
            Err(error) if best_effort => {
                debug!(%error, input = %input.display(), "base size unavailable for inference");
                None
            }
            Err(error) => return Err(error.into()),
        };

        if let Some(input_size) = input_size
            && !algorithms.is_empty()
            && input_size.is_multiple_of(4)
            && raw_representation.n64_byte_order.is_some()
        {
            let n64_variants = (|| {
                trace!(?algorithms, "computing N64 base byte-order checksums");
                let variants =
                    Self::hash_n64_byte_order_rows(input, algorithms, input_size, context)?
                        .into_iter()
                        .map(|(order, row)| {
                            let name = if raw_representation.n64_byte_order == Some(order) {
                                format!("{name_prefix}raw")
                            } else {
                                format!("{name_prefix}n64-{}", order.id())
                            };
                            patch_plan::BaseVariant {
                                name,
                                state: patch_plan::PlanState {
                                    checksums: row.checksums,
                                    size: Some(input_size),
                                },
                                representation: patch_plan::BaseRepresentation {
                                    n64_byte_order: Some(order),
                                    ..raw_representation
                                },
                            }
                        })
                        .collect::<Vec<_>>();
                Ok::<_, RomWeaverError>(variants)
            })();
            match n64_variants {
                Ok(variants) if variants.len() == 3 => return Ok(variants),
                Ok(_) => {}
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) if best_effort => {
                    debug!(%error, input = %input.display(), "N64 base variants unavailable for inference");
                }
                Err(error) => return Err(error),
            }
        }

        let mut raw = patch_plan::PlanState {
            checksums: BTreeMap::new(),
            size: input_size,
        };
        let mut missing = Vec::new();
        for algorithm in algorithms {
            if let Some(value) = context.seeded_checksum(input, algorithm) {
                raw.checksums
                    .insert(algorithm.clone(), value.to_ascii_lowercase());
            } else {
                missing.push(algorithm.as_str());
            }
        }
        if !missing.is_empty() {
            trace!(algorithms = ?missing, "computing base checksums for verification plan");
            match checksum_file_values(input, &missing, context) {
                Ok(computed) => raw.checksums.extend(computed),
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) if best_effort => {
                    debug!(%error, input = %input.display(), "base checksums unavailable for inference");
                }
                Err(error) => return Err(error),
            }
        }
        let mut variants = vec![patch_plan::BaseVariant {
            name: format!("{name_prefix}raw"),
            state: raw,
            representation: raw_representation,
        }];

        if let Ok(header_match) = Self::detect_strippable_rom_header(input)
            && let Some(stripped) = header_match.stripped_bytes()
        {
            let stripped = stripped as u64;
            let headerless = if algorithms.is_empty() {
                Ok(patch_plan::BaseVariant {
                    name: format!("{name_prefix}headerless"),
                    state: patch_plan::PlanState {
                        checksums: BTreeMap::new(),
                        size: input_size.map(|size| size.saturating_sub(stripped)),
                    },
                    representation: patch_plan::BaseRepresentation {
                        headerless: Some(true),
                        ..raw_representation
                    },
                })
            } else {
                (|| {
                    let mut reader = BufReader::new(File::open(input)?);
                    reader.seek(SeekFrom::Start(stripped))?;
                    let values = checksum_reader_values_with_progress(
                        &mut reader,
                        algorithms,
                        context,
                        &mut |_| {},
                    )?;
                    Ok::<_, RomWeaverError>(patch_plan::BaseVariant {
                        name: format!("{name_prefix}headerless"),
                        state: patch_plan::PlanState {
                            checksums: values.values,
                            size: input_size.map(|size| size.saturating_sub(stripped)),
                        },
                        representation: patch_plan::BaseRepresentation {
                            headerless: Some(true),
                            ..raw_representation
                        },
                    })
                })()
            };
            match headerless {
                Ok(variant) => variants.push(variant),
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) if best_effort => {
                    debug!(%error, input = %input.display(), "headerless base checksums unavailable for inference");
                }
                Err(error) => return Err(error),
            }
        }
        Ok(variants)
    }

    pub(super) fn base_representation(
        input: &Path,
        headerless: Option<bool>,
        n64_byte_order: Option<N64ByteOrder>,
    ) -> Result<patch_plan::BaseRepresentation> {
        let headerless = headerless.or_else(|| {
            Self::detect_strippable_rom_header(input)
                .ok()
                .map(|_| false)
        });
        let n64_byte_order = match n64_byte_order {
            Some(order) => Some(order),
            None => Self::detect_n64_byte_order_path(input)?,
        };
        Ok(patch_plan::BaseRepresentation {
            headerless,
            n64_byte_order,
        })
    }
}

/// Borrowed `patch validate` arguments that source resolution needs.
struct PatchValidateSourceArgs<'a> {
    input: &'a Path,
    select: &'a [String],
    patches: &'a [PathBuf],
    patch_select: &'a [String],
    no_extract: bool,
    no_ignore: bool,
    input_kind_filter: ArchiveEntryKindFilter,
    patch_kind_filter: ArchiveEntryKindFilter,
    cached_input_checksums: &'a BTreeMap<String, String>,
}

/// Resolved inputs and flags for one `patch validate` run.
struct PatchValidateRun {
    resolved_input: PathBuf,
    extracted_archives: usize,
    resolved_patches: Vec<ResolvedPatch>,
    extracted_patch_notes: Vec<String>,
    cached_input_checksums: BTreeMap<String, String>,
    expected_input_checksums: BTreeMap<String, String>,
    effective_expected_size: Option<u64>,
    validate_with_min_size: Option<u64>,
    n64_byte_order: PatchN64ByteOrderMode,
    strip_header: bool,
    plan: bool,
    independent: bool,
    plan_flags: PlanFlagInputs,
    probe_threads: Option<ThreadExecution>,
}

/// State carried from one patch to the next in a sequential validation chain.
struct PatchValidateChain {
    /// Per-patch `--patch-input-check` / `--patch-output-check` states.
    declared_checks: Vec<(patch_plan::PlanState, patch_plan::PlanState)>,
    current_input: PathBuf,
    n64_order: Option<N64ByteOrderTransform>,
    n64_byte_order: PatchN64ByteOrderMode,
    probe_threads: Option<ThreadExecution>,
    validation_steps: Option<Vec<PatchPlanVerdict>>,
    /// Warnings the handlers reported for the patches validated so far.
    handler_warnings: Vec<String>,
}

fn patch_validate_passed_report(
    formats: Vec<String>,
    patch_count: usize,
    validation_labels: Vec<String>,
    validate_with_min_size: Option<u64>,
    effective_expected_size: Option<u64>,
    expected_input_checksums: BTreeMap<String, String>,
    context: &OperationContext,
) -> OperationReport {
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
    let final_format = formats.last().cloned();
    let mut report = OperationReport::succeeded(
        OperationFamily::Patch,
        final_format.clone(),
        "validate",
        format!(
            "patch validation passed for {} patch(es) ({format_label}){suffix}",
            patch_count
        ),
        Some(100.0),
        context.single_thread_execution(),
    );
    report.details = Some(json!({
        "patch_validation": {
            "preflight": true,
            "format": final_format,
            "formats": formats,
            "patch_count": patch_count,
            "source_values": {
                "minimum_size": validate_with_min_size,
                "size": effective_expected_size,
                "checksums": expected_input_checksums,
            },
            "status": "passed",
        }
    }));
    report
}

/// Per-patch plan flags handed from `run_patch_validate` into plan mode,
/// index-aligned with `patches` (native argv alignment or wasm vectors).
struct PlanFlagInputs {
    basis: Vec<PatchBasisMode>,
    default_basis: PatchBasisMode,
    input_checks: Vec<String>,
    output_checks: Vec<String>,
}

struct PatchValidatePlanInputs<'a> {
    resolved_patches: &'a [ResolvedPatch],
    validate_input: &'a Path,
    temp_paths: &'a mut Vec<PathBuf>,
    context: &'a OperationContext,
    probe_threads: Option<ThreadExecution>,
    summary: IndependentValidationSummary,
    flags: PlanFlagInputs,
}

/// What the verification planner resolved for one validate run.
struct PlanResolution {
    handlers: Vec<Option<Arc<dyn rom_weaver_core::PatchHandler>>>,
    plan_inputs: Vec<patch_plan::PlanPatchInput>,
    base_variants: Vec<patch_plan::BaseVariant>,
    resolved: patch_plan::ResolvedPlan,
    per_patch: Vec<PatchPlanVerdict>,
}

struct PlanReadyJobInputs<'a> {
    resolved_patches: &'a [ResolvedPatch],
    validate_input: &'a Path,
    temp_paths: &'a mut Vec<PathBuf>,
    context: &'a OperationContext,
    handlers: &'a [Option<Arc<dyn rom_weaver_core::PatchHandler>>],
    plan_inputs: &'a [patch_plan::PlanPatchInput],
    base_variants: &'a [patch_plan::BaseVariant],
    per_patch: &'a [PatchPlanVerdict],
}

fn patch_structure_failure(
    handler: &dyn rom_weaver_core::PatchHandler,
    patch: &Path,
    context: &OperationContext,
) -> Result<Option<String>> {
    context.cancel().check()?;
    match handler.parse(patch, context) {
        Ok(_) | Err(RomWeaverError::Unsupported(_)) => Ok(None),
        Err(error) => {
            if !is_structural_parse_error(&error) {
                return Err(error);
            }
            // Some parse checks (trailing bytes, patch CRC, ...) are policy checks the Ignore
            // policy accepts on purpose, so the patch is still applicable with
            // `--ignore-checksum-validation`. Only a patch that fails to parse even then is
            // genuinely unreadable.
            let lenient = context
                .clone()
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore)
                .with_patch_check_scopes(PatchCheckScopes::all(false));
            match handler.parse(patch, &lenient) {
                Ok(_) | Err(RomWeaverError::Unsupported(_)) => Ok(None),
                Err(lenient_error) if is_structural_parse_error(&lenient_error) => {
                    Ok(Some(lenient_error.to_string()))
                }
                Err(lenient_error) => Err(lenient_error),
            }
        }
    }
}

fn is_implausible_output_error(error: &RomWeaverError) -> bool {
    matches!(
        error,
        RomWeaverError::ValidationCode(coded)
            if coded.code() == rom_weaver_patches::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE
    )
}

fn is_structural_parse_error(error: &RomWeaverError) -> bool {
    match error {
        RomWeaverError::Validation(_) | RomWeaverError::ValidationCode(_) => true,
        RomWeaverError::Io(source) | RomWeaverError::IoPath { source, .. } => matches!(
            source.kind(),
            std::io::ErrorKind::UnexpectedEof | std::io::ErrorKind::InvalidData
        ),
        _ => false,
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

fn patch_validation_plan_report(
    mut resolved: patch_plan::ResolvedPlan,
    per_patch: Vec<PatchPlanVerdict>,
    plan_inputs: &[patch_plan::PlanPatchInput],
    summary: IndependentValidationSummary,
    patch_count: usize,
    planned: ThreadExecution,
) -> OperationReport {
    let passed_count = per_patch
        .iter()
        .filter(|verdict| verdict.input_verdict == PatchInputVerdict::Passed)
        .count();
    let failed_count = per_patch
        .iter()
        .filter(|verdict| verdict.input_verdict == PatchInputVerdict::Failed)
        .count();
    let status = if failed_count == 0 { "passed" } else { "mixed" };
    let mut formats: Vec<String> = Vec::new();
    for verdict in &per_patch {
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
    if let Some(target_order) = n64_byte_order {
        validation_labels.push(format!("n64_byte_order={}", target_order.id()));
    }
    validation_labels.extend(extracted_patch_notes);
    if let Some(order) = &resolved.suggested_order {
        let rendered = order
            .iter()
            .map(|index| (index + 1).to_string())
            .collect::<Vec<_>>()
            .join(", ");
        validation_labels.push(format!("suggested patch order: {rendered}"));
    }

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
    resolved.output_verification = patch_plan::resolve_output_verification(plan_inputs, &per_patch);

    let plan_payload = PatchValidationPlan {
        plan: true,
        per_patch,
        suggested_order: resolved.suggested_order,
        output_verification: resolved.output_verification,
        status: status.to_string(),
        patch_count: patch_count as u32,
        passed_count: passed_count as u32,
        failed_count: failed_count as u32,
        formats: formats.clone(),
    };
    let mut payload = serde_json::to_value(&plan_payload)
        .expect("verification plan serializes")
        .as_object()
        .cloned()
        .expect("verification plan is a JSON object");
    payload.insert("preflight".to_string(), json!(true));
    payload.insert(
        "source_values".to_string(),
        json!({
            "minimum_size": min_size,
            "size": expected_size,
            "checksums": expected_input_checksums,
        }),
    );

    let mut report = OperationReport::succeeded(
        OperationFamily::Patch,
        formats.first().cloned(),
        "validate",
        format!(
            "patch verification plan {status}: {passed_count} passed, {failed_count} failed, {} deferred of {patch_count} ({format_label}){suffix}",
            patch_count - passed_count - failed_count
        ),
        Some(100.0),
        Some(planned),
    );
    report.details = Some(json!({ "patch_validation": payload }));
    report
}

struct PlanAlignedMetadata {
    basis_modes: Vec<Option<PatchBasisMode>>,
    input_check_flags: Vec<Option<String>>,
    output_check_flags: Vec<Option<String>>,
}

struct ProbedPlanHandlers {
    handlers: Vec<Option<Arc<dyn rom_weaver_core::PatchHandler>>>,
    failures: Vec<Option<String>>,
}

/// Shared input-level context threaded into independent-mode validation: the
/// notes/labels already accumulated by the shared input preparation plus the
/// expected source values, so the independent report carries the same suffix and
/// `source_values` block the chained report does.
struct IndependentValidationSummary {
    extracted_archives: usize,
    n64_byte_order: Option<PatchN64ByteOrderMode>,
    extracted_patch_notes: Vec<String>,
    validation_labels: Vec<String>,
    min_size: Option<u64>,
    expected_size: Option<u64>,
    expected_input_checksums: BTreeMap<String, String>,
}

/// A patch whose handler resolved and supports preflight, queued for the
/// parallel independent validation fan-out.
struct IndependentReadyJob {
    index: usize,
    patch: String,
    input: PathBuf,
    resolved: PathBuf,
    format: String,
    handler: Arc<dyn rom_weaver_core::PatchHandler>,
    /// `--patch-input-check` / `--patch-output-check` states enforced for this job.
    declared: Option<(patch_plan::PlanState, patch_plan::PlanState)>,
}

/// One patch's independent-mode verdict, collected regardless of pass/fail.
struct PerPatchVerdict {
    index: usize,
    patch: String,
    format: Option<String>,
    passed: bool,
    unreadable: bool,
    message: String,
    /// Stable code of the failure (see `rom_weaver_core::ERROR_CODE_WORKFLOW_CODES`).
    error_code: Option<String>,
    /// The handler refused the patch as unsupported rather than judging it against the ROM.
    unsupported: bool,
}

/// A failed verdict's message without the `[code]` suffix, and that code. The webapp shows the
/// message on the patch card and branches on the code.
fn split_verdict_message(message: String) -> (String, Option<String>) {
    match rom_weaver_core::ValidationCodeError::split_display_tag(&message) {
        Some((head, code, _)) => (head.to_owned(), Some(code)),
        None => (message, None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verdict_message_keeps_bracketed_rom_names_that_are_not_engine_codes() {
        let label = "patch 1/1: no registered patch handler matched `/r/Hack [b1] (USA).xyz` (resolved from `/o/Hack [b1] (USA).zip`)";
        assert_eq!(
            split_verdict_message(label.to_owned()),
            (label.to_owned(), None)
        );
        assert_eq!(
            split_verdict_message(
                "bad patch for `/r/Hack [v1.1] (USA).xyz` [patch.checksum_mismatch] (expected=1)"
                    .to_owned()
            ),
            (
                "bad patch for `/r/Hack [v1.1] (USA).xyz`".to_owned(),
                Some("patch.checksum_mismatch".to_owned())
            )
        );
    }

    fn cancelled_context(temp_root: PathBuf) -> OperationContext {
        let cancel = rom_weaver_core::CancellationToken::new();
        cancel.cancel();
        OperationContext::new(
            ThreadBudget::Fixed(1),
            temp_root,
            Arc::new(rom_weaver_core::NoopProgressSink),
            cancel,
        )
    }

    #[test]
    fn best_effort_base_hashing_never_swallows_cancellation() {
        let temp = assert_fs::TempDir::new().expect("temp dir");
        let raw = temp.path().join("raw.bin");
        fs::write(&raw, b"base bytes").expect("raw fixture");
        let context = cancelled_context(temp.path().join("raw-temp"));
        let error = CliApp::base_variants_for_algorithms(
            &raw,
            &["md5".to_string()],
            &context,
            true,
            "",
            patch_plan::BaseRepresentation::default(),
        )
        .expect_err("raw inference cancellation must propagate");
        assert!(matches!(error, RomWeaverError::Cancelled));

        let headered = temp.path().join("headered.nes");
        let mut bytes = b"NES\x1a".to_vec();
        bytes.resize(0x10, 0);
        bytes.resize(0x10 + 32 * 1024, 0x5a);
        fs::write(&headered, bytes).expect("headered fixture");
        let context = cancelled_context(temp.path().join("headered-temp"));
        context.seed_checksums(
            &headered,
            &BTreeMap::from([("md5".to_string(), "0".repeat(32))]),
        );
        let error = CliApp::base_variants_for_algorithms(
            &headered,
            &["md5".to_string()],
            &context,
            true,
            "",
            patch_plan::BaseRepresentation::default(),
        )
        .expect_err("headerless inference cancellation must propagate");
        assert!(matches!(error, RomWeaverError::Cancelled));
    }

    #[test]
    fn apply_base_planning_never_swallows_cancellation() {
        let temp = assert_fs::TempDir::new().expect("temp dir");
        let input = temp.path().join("base.bin");
        fs::write(&input, b"base bytes").expect("fixture");
        let plan_inputs = [
            patch_plan::PlanPatchInput::default(),
            patch_plan::PlanPatchInput {
                embedded: vec![patch_plan::PlanEndpointVariant {
                    input: patch_plan::PlanState {
                        checksums: BTreeMap::from([("md5".to_string(), "0".repeat(32))]),
                        size: None,
                    },
                    ..patch_plan::PlanEndpointVariant::default()
                }],
                ..patch_plan::PlanPatchInput::default()
            },
        ];
        let context = cancelled_context(temp.path().join("apply-temp"));

        let representation = patch_plan::BaseRepresentation::default();
        let error = CliApp::plan_apply_base_variants(
            &input,
            representation,
            &input,
            representation,
            &plan_inputs,
            true,
            &context,
        )
        .expect_err("apply inference cancellation must propagate");

        assert!(matches!(error, RomWeaverError::Cancelled));
    }

    #[test]
    fn ready_job_validation_checks_cancellation_before_the_handler() {
        let temp = assert_fs::TempDir::new().expect("temp dir");
        let app = CliApp::new(
            Arc::new(rom_weaver_core::NoopProgressSink),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let missing = temp.path().join("must-not-be-read.ips");
        let jobs = [IndependentReadyJob {
            index: 0,
            patch: missing.to_string_lossy().into_owned(),
            input: missing.clone(),
            resolved: missing,
            format: "IPS".to_string(),
            handler: app.patches.handlers()[0].clone(),
            declared: None,
        }];
        let context = cancelled_context(temp.path().join("ready-job-temp"));

        let report = match app.validate_ready_jobs(&jobs, &context, 1, "cancelled validation") {
            Ok(_) => panic!("cancelled ready job must abort the batch"),
            Err(report) => report,
        };

        assert_eq!(report.status, OperationStatus::Failed);
        assert!(report.label.to_ascii_lowercase().contains("cancel"));
    }
}

#[cfg(test)]
#[path = "../tests/unit/patch_validate.rs"]
mod unit_tests;
