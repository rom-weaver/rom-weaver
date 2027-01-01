use super::*;

use rayon::prelude::*;

use super::patch_apply::{
    AutoHeaderEvidence, ChainN64TransitionPlan, N64AutoInference, N64TargetRequest,
    N64TargetResolution, PatchSelectors,
};
use super::patch_commands::{
    PatchApplyProgressSink, PatchApplyProgressTracker, patch_progress_segment_start,
};

mod base_variants;
mod independent;
mod plan;
mod reports;
mod sequential;
#[cfg(not(target_arch = "wasm32"))]
mod weave;

use self::reports::{
    is_implausible_output_error, patch_structure_failure, patch_validate_passed_report,
    patch_validation_plan_report, split_verdict_message,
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
            patch_header = ?args.patch_header,
            n64_byte_order = ?args.n64_byte_order,
            ignore_checksum_validation = args.ignore_checksum_validation,
            independent = args.independent,
            plan = args.plan,
            patch_basis = args.patch_basis.len(),
            default_patch_basis = ?args.default_patch_basis,
            patch_input_checks = args.patch_input_check.len(),
            patch_output_checks = args.patch_output_check.len(),
            threads = %args.threading.threads,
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
            )
            .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS);
            return self.finish("patch-validate", report);
        }
        if let Some(report) = Self::unseekable_rom_input_failure("patch validate", &args.input) {
            return self.finish("patch-validate", report);
        }
        #[cfg(not(target_arch = "wasm32"))]
        if args.patches.is_empty() || super::weave_apply::is_canonical_weave_input(&args.input) {
            return self.run_weave_validate(args);
        }
        let PatchValidateCommand {
            input,
            select,
            filter: _,
            no_extract,
            no_ignore,
            patches,
            weave: _,
            patch_select,
            assume_in,
            expect_in,
            strip_header,
            patch_header,
            n64_byte_order,
            ignore_checksum_validation,
            independent,
            plan,
            patch_basis,
            default_patch_basis,
            patch_input_check,
            patch_output_check,
            threading: ThreadArgs { threads },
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
            .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS)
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
                    patch_header,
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
        let report = Self::name_mismatched_files(report, &input, &patches);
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
        // `--select` applies to the input and to each patch archive, so one use is enough.
        let selection = SelectFlag {
            flag: "--select",
            select: args.select,
            no_extract: args.no_extract,
        };
        if !resolved_patches.used_select
            && let Err(error) = Self::refuse_unused_select(
                &selection,
                args.input,
                resolved_input.extracted_archives,
            )
        {
            Self::cleanup_temp_paths(&temp_paths);
            return Err(error);
        }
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
        let (validate_input, n64_order, header_note) =
            match self.prepare_patch_validate_input(&run, context, temp_paths) {
                Ok(prepared) => prepared,
                Err(report) => return *report,
            };
        let mut validation_labels =
            match self.check_patch_validate_input(&run, &validate_input, context) {
                Ok(labels) => labels,
                Err(report) => return *report,
            };
        validation_labels.extend(header_note);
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
    ) -> std::result::Result<PreparedValidateInput, Box<OperationReport>> {
        let compat_failed = |error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "compat",
                error,
                context.single_thread_execution(),
            ))
        };
        let (strip_header, header_note) = match run.patch_header {
            Some(PatchApplyHeaderMode::Strip) => (true, None),
            Some(PatchApplyHeaderMode::Keep) => (false, None),
            // `--plan` weighs the headered and headerless forms of the ROM itself.
            Some(PatchApplyHeaderMode::Auto) if run.plan => (false, None),
            Some(PatchApplyHeaderMode::Auto) => self.auto_header_strip_decision(
                &run.resolved_input,
                run.resolved_patches
                    .first()
                    .map(|patch| patch.resolved.as_path()),
                AutoHeaderEvidence {
                    expected_input_checksums: &run.expected_input_checksums,
                    cached_input_checksums: &run.cached_input_checksums,
                    weave_rom_headerless: false,
                },
                context,
                temp_paths,
            ),
            None => (run.strip_header, None),
        };
        let validate_input = if strip_header {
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
            return Ok((validate_input, None, header_note));
        };
        let n64_order = Some(N64ByteOrderTransform {
            from: target_order,
            to: source_order,
        });
        if source_order == target_order {
            return Ok((validate_input, n64_order, header_note));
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
        Ok((transformed_path, n64_order, header_note))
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
/// The file validation reads, its N64 byte-order change, and any header-strip reason. That reason
/// says why `--patch-header auto` stripped the header on evidence short of a checksum.
type PreparedValidateInput = (PathBuf, Option<N64ByteOrderTransform>, Option<String>);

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
    patch_header: Option<PatchApplyHeaderMode>,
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
