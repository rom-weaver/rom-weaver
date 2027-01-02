//! The stages of `patch apply` after weave resolution: settle the command,
//! resolve the route and sources, run the patch chain, then finalize, publish,
//! and report the output.

use super::*;
use crate::path_access::path_basename;
use rom_weaver_containers::libarchive::{RegularArchiveProbeFormat, probe_regular_archive_format};

use super::super::cheats_apply::CheatApplySummary;
#[cfg(not(target_arch = "wasm32"))]
use super::super::weave_cheats::SkippedWeaveCheat;

/// The state shared by the stages of [`CliApp::run_patch_apply_resolved`].
/// Each stage fills its fields in order; a field that a later stage sets holds
/// an empty default before that stage runs.
struct PatchApplyRun {
    args: PatchApplyCommand,
    weave_resolution: Option<WeaveApplyResolution>,
    original_input: PathBuf,
    local_weave: Option<PathBuf>,
    msu1_sources: Vec<PathBuf>,
    /// From [`RunPatchApplyResolvedInputs::check_dir`].
    check_dir: Option<PathBuf>,
    /// The format of each applied patch, in order.
    applied_formats: Vec<&'static str>,
    patch_step_metadata: Vec<PatchApplyStepMetadata>,
    weave_step_metadata_selected: bool,
    direct_has_step_selectors: bool,
    direct_selectors_align: bool,
    has_manual_cheats: bool,
    #[cfg(not(target_arch = "wasm32"))]
    native_cheat_selection: bool,
    #[cfg(not(target_arch = "wasm32"))]
    weave_cheats: Vec<WeaveCheatEntry>,
    has_cheats: bool,
    discover_implicit_patches: bool,
    input_kind_filter: ArchiveEntryKindFilter,
    patch_kind_filter: ArchiveEntryKindFilter,
    context: OperationContext,
    probe_threads: Option<ThreadExecution>,
    any_explicit_n64_transform: bool,
    auto_evidence_available: bool,
    any_explicit_strip: bool,
    output_header_mode: PatchApplyOutputHeaderMode,
    compression_options: PatchApplyCompressionOptions,
    cached_input_checksums: BTreeMap<String, String>,
    expected_input_checksums: BTreeMap<String, String>,
    expected_output_checksums: BTreeMap<String, String>,
    // Set by `resolve_patch_apply_route`.
    disc_context: Option<DiscContext>,
    sidecar_cleanup_paths: Vec<PathBuf>,
    expected_input_size: Option<u64>,
    // Set by `resolve_patch_apply_target`.
    resolved_input: PathBuf,
    extracted_archives: usize,
    name_warning: Option<String>,
    /// Labels for the weave `rom.checks` verified against the resolved ROM.
    weave_rom_check_labels: Vec<String>,
    /// The transformed form of the resolved ROM that the weave `rom.checks`
    /// matched when the raw file did not, for the header and N64 decision.
    weave_rom_form: Option<patch_plan::BaseRepresentation>,
    output: PathBuf,
    output_was_inferred: bool,
    temp_paths: Vec<PathBuf>,
    // Set by `resolve_patch_apply_rom_members` and `resolve_patch_apply_patches`.
    rom_member_inputs: BTreeMap<String, PathBuf>,
    resolved_patches: Vec<ResolvedPatch>,
    extracted_patch_notes: Vec<String>,
    #[cfg(not(target_arch = "wasm32"))]
    skipped_weave_cheats: Vec<SkippedWeaveCheat>,
    cheat_summary: Option<CheatApplySummary>,
    hash_for_emit: bool,
    // Set when the input resolved through exactly one archive.
    input_extract_dir: Option<PathBuf>,
    // Set by `publish_patch_apply_output` when the run succeeds.
    terminal_output: Option<PathBuf>,
    guess_notes: Vec<String>,
    emit_checks: Option<Result<EmitWeaveChecks>>,
}

impl PatchApplyRun {
    fn is_disc(&self) -> bool {
        self.disc_context.is_some()
    }

    fn source_paths(&self) -> Vec<PathBuf> {
        let mut sources = vec![
            self.original_input.clone(),
            self.args.input.clone(),
            self.resolved_input.clone(),
        ];
        sources.extend(self.local_weave.iter().cloned());
        sources.extend(self.args.patches.iter().cloned());
        sources.extend(self.msu1_sources.iter().cloned());
        sources.extend(self.rom_member_inputs.values().cloned());
        for patch in &self.resolved_patches {
            sources.extend([patch.source.clone(), patch.resolved.clone()]);
        }
        if let Some(disc) = &self.disc_context {
            sources.extend(CliApp::disc_source_paths(disc));
        }
        sources
    }

    fn validate_output_destination(
        &mut self,
        steps: &[PatchApplyStep],
    ) -> std::result::Result<(), Box<OperationReport>> {
        if let Some(report) = CliApp::inferred_output_collision_report(
            self.output_was_inferred,
            &mut self.output,
            &self.args.input,
            self.context.single_thread_execution(),
        ) {
            return Err(Box::new(report));
        }
        let mut sources = self.source_paths();
        for step in steps {
            sources.extend([step.patch.source.clone(), step.patch.resolved.clone()]);
        }
        CliApp::ensure_patch_output_preserves_sources(&self.output, &sources, None)
            .and_then(|()| ensure_output_available(&self.output, self.args.force))
            .map_err(|error| self.fail_error("validate", error))
    }

    fn cheat_patch_count(&self) -> usize {
        usize::from(!self.args.codes.is_empty())
    }

    fn fail(&self, stage: &str, message: String) -> Box<OperationReport> {
        Box::new(OperationReport::failed(
            OperationFamily::Patch,
            None,
            stage,
            message,
            self.probe_threads.clone(),
        ))
    }

    fn fail_error(&self, stage: &str, error: RomWeaverError) -> Box<OperationReport> {
        Box::new(OperationReport::failed_with_error(
            OperationFamily::Patch,
            None,
            stage,
            error,
            self.probe_threads.clone(),
        ))
    }
}

/// The patch chain as planned before it runs, plus what the apply loop adds.
struct PatchApplyChain {
    checksum_verification_labels: Vec<String>,
    apply_input: PathBuf,
    header_state: ChainHeaderState,
    n64_order: Option<N64ByteOrderTransform>,
    add_header: bool,
    strip_output_header: bool,
    patch_count: usize,
    extension_swap_note: Option<String>,
    requires_compat_finalize: bool,
    staged_output: PathBuf,
    patch_steps: Vec<PatchApplyStep>,
    shared_patch_basis: PatchBasisMode,
    target_lanes_present: bool,
    // Set by the apply loop.
    applied_formats: Vec<&'static str>,
    disc_track_replacements: BTreeMap<PathBuf, PathBuf>,
}

/// Where the finished output bytes live on their way to the terminal path.
struct PatchApplyOutputPaths {
    terminal_output_path: PathBuf,
    raw_ready_output: PathBuf,
    terminal_output_source: PathBuf,
    disc_track_overrides: Vec<CreateInputOverride>,
}

/// Destination and staged sources for publishing an inferred patch output.
struct PatchApplyInferredPublish<'a> {
    destination: &'a mut PathBuf,
    source: &'a Path,
    compressed_parts: Option<&'a [PathBuf]>,
}

impl CliApp {
    /// The body of `patch apply` after weave resolution: `args` is a plain,
    /// fully-merged command.
    pub(super) fn run_patch_apply_resolved(
        &self,
        inputs: RunPatchApplyResolvedInputs<'_>,
    ) -> OperationReport {
        let rom = inputs.original_input.clone();
        let downloaded_names = inputs
            .weave_resolution
            .as_ref()
            .map(|resolution| &resolution.downloaded_patch_names);
        let patches: Vec<PathBuf> = inputs
            .args
            .patches
            .iter()
            .map(|patch| {
                downloaded_names
                    .and_then(|names| names.get(patch))
                    .unwrap_or(patch)
                    .clone()
            })
            .collect();
        let report = self.run_resolved_chain(inputs);
        Self::name_mismatched_files(report, &rom, &patches)
    }

    fn run_resolved_chain(&self, inputs: RunPatchApplyResolvedInputs<'_>) -> OperationReport {
        let RunPatchApplyResolvedInputs {
            args,
            weave_resolution,
            original_input,
            local_weave,
            msu1_sources,
            products,
            emit_checks,
            emit_steps,
            applied_cheats,
            check_dir,
        } = inputs;
        let mut run = match self.settle_patch_apply_run(
            args,
            weave_resolution,
            original_input,
            local_weave,
        ) {
            Ok(run) => run,
            Err(report) => return *report,
        };
        run.msu1_sources = msu1_sources;
        run.check_dir = check_dir;
        run.hash_for_emit = emit_checks.is_some();
        if let Err(report) = self
            .resolve_patch_apply_route(&mut run)
            .and_then(|()| self.resolve_patch_apply_target(&mut run))
            .and_then(|()| self.resolve_patch_apply_rom_members(&mut run))
            .and_then(|()| self.resolve_patch_apply_patches(&mut run, applied_cheats))
            .and_then(|()| Self::validate_patch_apply_disc_destinations(&run))
            .and_then(|()| self.validate_patch_apply_compression_input(&run))
        {
            return *report;
        }
        let report = self.patch_apply_run_report(&mut run, emit_steps);
        if let Some(target) = emit_checks
            && let Some(checks) = run.emit_checks.take()
        {
            *target = checks;
        }
        products.formats = std::mem::take(&mut run.applied_formats);
        Self::finish_patch_apply_run(report, run, products)
    }

    fn validate_patch_apply_disc_destinations(
        run: &PatchApplyRun,
    ) -> std::result::Result<(), Box<OperationReport>> {
        let Some(disc) = run
            .disc_context
            .as_ref()
            .filter(|_| !run.compression_options.enabled)
        else {
            return Ok(());
        };
        Self::validate_disc_output_destinations(
            disc,
            &run.output,
            &run.source_paths(),
            run.args.force,
        )
        .map_err(|error| run.fail_error("validate", error))
    }

    /// Rejects a z3ds, CSO, or ZSO output that cannot store the input before any patch work, as
    /// `compress` and the dry run do. A disc run compresses its sheet, which none of them accepts.
    fn validate_patch_apply_compression_input(
        &self,
        run: &PatchApplyRun,
    ) -> std::result::Result<(), Box<OperationReport>> {
        let compressed_input = run
            .disc_context
            .as_ref()
            .map_or(run.resolved_input.as_path(), DiscContext::sheet_path);
        self.plan_patch_apply_compression(
            &run.output,
            &run.resolved_input,
            &run.compression_options,
            Some(compressed_input),
        )
        .map(|_plan| ())
        .map_err(|error| run.fail_error("compress", error))
    }

    /// Split the command into the run state and settle every flag that does not
    /// need the file system.
    fn settle_patch_apply_run(
        &self,
        mut args: PatchApplyCommand,
        weave_resolution: Option<WeaveApplyResolution>,
        original_input: PathBuf,
        local_weave: Option<PathBuf>,
    ) -> std::result::Result<PatchApplyRun, Box<OperationReport>> {
        let rom_filter = args.rom_filter();
        let patch_filter = args.patch_filter();
        let DirectPatchStepSelectors {
            steps: direct_step_metadata,
            has_selectors: direct_has_step_selectors,
            selectors_align: direct_selectors_align,
        } = prepare_direct_patch_step_selectors(
            std::mem::take(&mut args.patch_input),
            std::mem::take(&mut args.patch_target),
            std::mem::take(&mut args.patch_id),
            args.patches.len(),
        );
        let weave_step_metadata_selected = weave_resolution.is_some();
        let patch_step_metadata = weave_resolution
            .as_ref()
            .map(|resolution| resolution.steps.clone())
            .unwrap_or(direct_step_metadata);
        let has_manual_cheats = !args.codes.is_empty();
        // `--cheat` resolves to records only once the input ROM is resolved, so
        // the flag - not the (still empty) record list - decides whether this
        // run has database cheats. A weave's recorded cheats count the same.
        let native_cheat_selection = !args.cheat_selection.cheats.is_empty();
        // Native-only: resolving a weave cheat reads the local cheat database.
        #[cfg(not(target_arch = "wasm32"))]
        let weave_cheats = weave_resolution
            .as_ref()
            .map(|resolution| resolution.cheats.clone())
            .unwrap_or_default();
        #[cfg(target_arch = "wasm32")]
        let weave_cheats: Vec<WeaveCheatEntry> = Vec::new();
        let has_database_cheats =
            !args.cheat_records.is_empty() || native_cheat_selection || !weave_cheats.is_empty();
        let has_cheats = has_manual_cheats || has_database_cheats;
        let discover_implicit_patches = args.patches.is_empty() && !has_cheats && !args.no_extract;
        let input_kind_filter =
            Self::archive_entry_kind_filter(rom_filter || discover_implicit_patches, false);
        let patch_kind_filter = Self::archive_entry_kind_filter(false, patch_filter);
        let context = self.context(args.threads).with_patch_checksum_validation(
            if args.ignore_checksum_validation {
                PatchChecksumValidation::Ignore
            } else {
                PatchChecksumValidation::Strict
            },
        );
        let probe_threads = context.single_thread_execution();
        // Per-patch header modes: a missing entry inherits the last given mode;
        // an empty list means all-auto. N64 byte-order rewrites and cheat codes
        // pin offsets to the original bytes, so those runs degrade auto to keep.
        // Ignoring checksum enforcement does not discard representation evidence.
        let any_explicit_n64_transform = converts_n64_byte_order(&args);
        let auto_evidence_available = !any_explicit_n64_transform && !has_manual_cheats;
        let any_explicit_strip = args.patch_header.contains(&PatchApplyHeaderMode::Strip);
        let output_header_mode = args.output_header.unwrap_or_default();
        let fail_error = |stage: &str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                probe_threads.clone(),
            ))
        };
        if let Some(message) = code_flag_conflict(&args) {
            return Err(Box::new(flag_conflict_report(
                message,
                probe_threads.clone(),
            )));
        }
        let ParsedPatchApplyInputs {
            compression_options,
            cached_input_checksums,
            expected_input_checksums,
            expected_output_checksums,
        } = Self::parse_patch_apply_inputs(
            &args.assume_in,
            &args.expect_in,
            &args.expect_out,
            args.no_compress,
            args.compress_format.clone(),
            args.compress_codec.clone(),
            args.compress_level,
        )
        .map_err(|error| fail_error("validate", error))?;
        Ok(PatchApplyRun {
            args,
            weave_resolution,
            original_input,
            local_weave,
            msu1_sources: Vec::new(),
            check_dir: None,
            applied_formats: Vec::new(),
            patch_step_metadata,
            weave_step_metadata_selected,
            direct_has_step_selectors,
            direct_selectors_align,
            has_manual_cheats,
            #[cfg(not(target_arch = "wasm32"))]
            native_cheat_selection,
            #[cfg(not(target_arch = "wasm32"))]
            weave_cheats,
            has_cheats,
            discover_implicit_patches,
            input_kind_filter,
            patch_kind_filter,
            context,
            probe_threads,
            any_explicit_n64_transform,
            auto_evidence_available,
            any_explicit_strip,
            output_header_mode,
            compression_options,
            cached_input_checksums,
            expected_input_checksums,
            expected_output_checksums,
            disc_context: None,
            sidecar_cleanup_paths: Vec::new(),
            expected_input_size: None,
            resolved_input: PathBuf::new(),
            extracted_archives: 0,
            name_warning: None,
            weave_rom_check_labels: Vec::new(),
            weave_rom_form: None,
            output: PathBuf::new(),
            output_was_inferred: false,
            temp_paths: Vec::new(),
            rom_member_inputs: BTreeMap::new(),
            resolved_patches: Vec::new(),
            extracted_patch_notes: Vec::new(),
            #[cfg(not(target_arch = "wasm32"))]
            skipped_weave_cheats: Vec::new(),
            cheat_summary: None,
            hash_for_emit: false,
            input_extract_dir: None,
            terminal_output: None,
            guess_notes: Vec::new(),
            emit_checks: None,
        })
    }

    /// Discover RetroArch-style sidecar patches beside the input, or yield an
    /// empty set when this run does not look for them (explicit patches were
    /// given, cheats supply the work, or the input is a disc).
    fn discover_patch_apply_sidecars_for_run(
        &self,
        discover: bool,
        input: &Path,
        select: &[String],
        no_ignore: bool,
        context: &OperationContext,
    ) -> Result<DiscoveredPatchApplySidecars> {
        if !discover {
            return Ok(DiscoveredPatchApplySidecars::default());
        }
        self.discover_patch_apply_sidecars(input, select, no_ignore, context)
    }

    /// Check the input, answer a dry run, pick the disc or plain route, find
    /// sidecar patches, and merge the input and output requirements.
    fn resolve_patch_apply_route(
        &self,
        run: &mut PatchApplyRun,
    ) -> std::result::Result<(), Box<OperationReport>> {
        if let Some(report) = self.require_readable_file(
            OperationFamily::Patch,
            None,
            &run.args.input,
            run.probe_threads.clone(),
        ) {
            return Err(Box::new(report));
        }
        if run.args.dry_run {
            let flags = DiscFlags::new(&run.args, !run.expected_output_checksums.is_empty());
            if let Some(message) = flags
                .conflict()
                .filter(|_| detect_disc_sheet(&run.args.input).is_some())
            {
                return Err(Box::new(flag_conflict_report(
                    message,
                    run.probe_threads.clone(),
                )));
            }
            let mut report = self.run_patch_apply_dry_run(
                &run.args,
                &run.compression_options,
                run.probe_threads.clone(),
            );
            // Device codes apply as one extra step beside the listed patches.
            let listed = run.args.patches.len();
            let planned = listed + run.cheat_patch_count();
            if planned != listed {
                report.label = report.label.replacen(
                    &format!("would apply {listed} patch(es)"),
                    &format!("would apply {planned} patch(es)"),
                    1,
                );
                if let Some(patches) = report
                    .details
                    .as_mut()
                    .and_then(|details| details.get_mut("patches"))
                    .and_then(Value::as_array_mut)
                {
                    patches.push(json!(format!("device code: {}", run.args.codes.join(", "))));
                }
            }
            // The plan's output can differ from `--output`, so check the path it settled on.
            if let Some(output) = report
                .details
                .as_ref()
                .and_then(|details| details.get("output"))
                .and_then(Value::as_str)
                && let Err(error) = Self::ensure_patch_output_preserves_sources(
                    Path::new(output),
                    &run.msu1_sources,
                    None,
                )
            {
                report = *run.fail_error("validate", error);
            }
            return Err(Box::new(report));
        }
        run.disc_context = self.resolve_patch_apply_disc(PatchApplyDiscInputs {
            input: &run.args.input,
            target: run.args.target.as_deref(),
            patches: &run.args.patches,
            ignore_checksum_validation: run.args.ignore_checksum_validation,
            any_explicit_strip: run.any_explicit_strip,
            output_header: run.args.output_header,
            repair_checksum: run.args.repair_checksum,
            any_explicit_n64_transform: run.any_explicit_n64_transform,
            has_expected_output_checksums: !run.expected_output_checksums.is_empty(),
            context: &run.context,
        })?;
        let is_disc = run.is_disc();
        trace!(
            is_disc,
            patches = run.args.patches.len(),
            no_compress = run.args.no_compress,
            "patch apply route resolved"
        );
        let discovered_sidecars = self
            .discover_patch_apply_sidecars_for_run(
                run.discover_implicit_patches && !is_disc,
                &run.args.input,
                &run.args.select,
                run.args.no_ignore,
                &run.context,
            )
            .map_err(|error| run.fail_error("prepare", error))?;
        if run.args.patches.is_empty() {
            run.args.patches = discovered_sidecars.patches.clone();
        }
        run.sidecar_cleanup_paths = discovered_sidecars.cleanup_paths;
        if run.args.patches.is_empty() && !run.has_cheats {
            return Err(run.fail(
                    "validate",
                    "patch apply requires at least one --patch file, --code, --cheat, or RetroArch-style sidecar patch inside the input archive".to_string(),
                ));
        }
        // Input-check precedence is CLI > weave > file name; any conflict
        // names the weave source that introduced it.
        if let Some(report) =
            self.merge_patch_apply_requirements(MergePatchApplyRequirementsInputs {
                ignore_checksum_validation: run.args.ignore_checksum_validation,
                weave_resolution: run.weave_resolution.as_ref(),
                is_disc,
                patches: &run.args.patches,
                expected_input_checksums: &mut run.expected_input_checksums,
                expected_input_size: &mut run.expected_input_size,
                expected_output_checksums: &mut run.expected_output_checksums,
                probe_threads: run.probe_threads.clone(),
            })
        {
            return Err(Box::new(report));
        }
        Ok(())
    }

    /// Compare the weave's `rom.checks` with the ROM file it resolved to.
    /// A weave may be recorded from another dump of the same game, so a
    /// match against the header-stripped or another N64 byte-order form of
    /// that file is accepted too. A raw match never steers the header or
    /// byte-order decision; a transformed match may, as described on
    /// `WeaveApplyResolution::rom_checks`. `--ignore-checksum-validation`
    /// skips the checks.
    /// Returns the verification labels for the report and the matched
    /// transformed form, if the raw file did not match.
    fn verify_weave_rom_checks(
        run: &PatchApplyRun,
    ) -> Result<(Vec<String>, Option<patch_plan::BaseRepresentation>)> {
        let Some((source_label, requirements)) = run
            .weave_resolution
            .as_ref()
            .and_then(|resolution| resolution.rom_checks.as_ref())
        else {
            return Ok((Vec::new(), None));
        };
        if run.args.ignore_checksum_validation {
            debug!(source = %source_label, "weave ROM checks skipped by --ignore-checksum-validation");
            return Ok((Vec::new(), None));
        }
        trace!(
            source = %source_label,
            input = %run.resolved_input.display(),
            algorithms = ?requirements.checksums.keys().collect::<Vec<_>>(),
            size = ?requirements.size,
            "verifying weave ROM checks against the resolved ROM"
        );
        // Disc cached checksums describe the whole disc, not the track.
        let no_hints = BTreeMap::new();
        let hints = if run.disc_context.is_none() {
            &run.cached_input_checksums
        } else {
            &no_hints
        };
        let raw_size = fs::metadata(&run.resolved_input)?.len();
        let raw = (|| -> Result<Vec<String>> {
            let mut labels = Vec::new();
            if requirements.size.is_some() {
                labels.push(Self::validate_patch_size(
                    &run.resolved_input,
                    "input",
                    requirements.size,
                    None,
                )?);
            }
            if !requirements.checksums.is_empty() {
                let mut raw_values = requirements
                    .checksums
                    .keys()
                    .filter_map(|algorithm| {
                        hints
                            .get(algorithm)
                            .map(|value| (algorithm.clone(), value.clone()))
                    })
                    .collect::<BTreeMap<_, _>>();
                let missing = requirements
                    .checksums
                    .keys()
                    .filter(|algorithm| !raw_values.contains_key(*algorithm))
                    .map(String::as_str)
                    .collect::<Vec<_>>();
                if !missing.is_empty() {
                    raw_values.extend(checksum_file_values(
                        &run.resolved_input,
                        &missing,
                        &run.context,
                    )?);
                }
                // These are the file's own checksums whether or not they
                // match, so the transformed-form fallback reuses them.
                run.context.seed_checksums(&run.resolved_input, &raw_values);
                labels.push(Self::validate_patch_apply_expected_checksums(
                    &run.resolved_input,
                    &requirements.checksums,
                    &raw_values,
                    "input",
                    &run.context,
                )?);
            }
            Ok(labels)
        })();
        let raw_error =
            match raw {
                Ok(labels) => return Ok((labels, None)),
                Err(
                    error @ (RomWeaverError::Validation(_) | RomWeaverError::ValidationCode(_)),
                ) if run.disc_context.is_none() => error,
                Err(error) => return Err(error),
            };
        // Only a strippable header or an N64 byte order gives another form,
        // and its size is known before hashing.
        let size_fits = |size: u64| requirements.size.is_none_or(|expected| expected == size);
        let headerless_fits = Self::detect_strippable_rom_header(&run.resolved_input)
            .ok()
            .and_then(|header_match| header_match.stripped_bytes())
            .is_some_and(|stripped| size_fits(raw_size.saturating_sub(stripped as u64)));
        let n64_byte_order = Self::detect_n64_byte_order_path(&run.resolved_input)?;
        let reorder_fits = n64_byte_order.is_some()
            && !requirements.checksums.is_empty()
            && raw_size.is_multiple_of(4)
            && size_fits(raw_size);
        if !headerless_fits && !reorder_fits {
            debug!(%raw_error, "weave ROM checks fit no transformed form of the resolved ROM");
            return Err(raw_error);
        }
        let declared = patch_plan::PlanState {
            checksums: requirements.checksums.clone(),
            size: requirements.size,
        };
        let algorithms = requirements.checksums.keys().cloned().collect::<Vec<_>>();
        let representation = Self::base_representation(&run.resolved_input, None, n64_byte_order)?;
        let variants = Self::base_variants_for_algorithms(
            &run.resolved_input,
            &algorithms,
            &run.context,
            false,
            "",
            representation,
        )?;
        // The raw form already failed the exact comparison above.
        let Some(variant) = variants.iter().find(|variant| {
            variant.name != "raw"
                && patch_plan::base_state_verdict(&declared, std::slice::from_ref(variant))
                    == patch_plan::PatchInputVerdict::Passed
        }) else {
            debug!(%raw_error, "weave ROM checks match no form of the resolved ROM");
            return Err(raw_error);
        };
        debug!(
            variant = %variant.name,
            "weave ROM checks match a transformed form of the resolved ROM"
        );
        let rendered = declared
            .checksums
            .iter()
            .map(|(algorithm, value)| format!("{algorithm}={value}"))
            .chain(declared.size.map(|size| format!("size={size}")))
            .collect::<Vec<_>>()
            .join(", ");
        Ok((
            vec![format!(
                "input checks verified against the ROM's {} form ({rendered})",
                variant.name
            )],
            Some(variant.representation),
        ))
    }

    /// Resolve the ROM the chain starts from and the output it writes, then
    /// check that the output is free and every path is accessible.
    fn resolve_patch_apply_target(
        &self,
        run: &mut PatchApplyRun,
    ) -> std::result::Result<(), Box<OperationReport>> {
        // For a disc input the patch applies to the chosen track directly (no
        // container auto-extract); the full disc is reassembled after the apply
        // loop. Plain inputs resolve through the normal auto-extract path.
        let (resolved_input, extracted_archives, input_cleanup_paths) =
            if let Some(disc) = run.disc_context.as_ref() {
                (disc.target_file.clone(), 0usize, Vec::new())
            } else {
                let input_select = run
                    .weave_resolution
                    .as_ref()
                    .and_then(|resolution| resolution.rom_member.as_ref())
                    .map(std::slice::from_ref)
                    .unwrap_or(&run.args.select);
                let resolved = self
                    .resolve_source_with_auto_extract(
                        &run.args.input,
                        input_select,
                        &run.context,
                        AutoExtractResolutionLabels {
                            command: "patch-apply",
                            family: OperationFamily::Patch,
                            format: None,
                            source_label: "patch apply input",
                            temp_prefix: "patch-apply-input-extract",
                        },
                        AutoExtractResolutionFlags {
                            no_extract: run.args.no_extract,
                            no_ignore: run.args.no_ignore,
                            kind_filter: run.input_kind_filter,
                            stop_on_single_payload_codec: false,
                        },
                        false,
                    )
                    .map_err(|error| run.fail_error("prepare", error))?;
                let ResolvedChecksumSource {
                    source,
                    extracted_archives,
                    cleanup_paths,
                } = resolved;
                (source, extracted_archives, cleanup_paths)
            };
        run.resolved_input = resolved_input;
        run.extracted_archives = extracted_archives;
        run.name_warning = warn_on_rom_name_mismatch(
            run.weave_resolution
                .as_ref()
                .and_then(|resolution| resolution.expected_rom_name.as_deref()),
            &run.resolved_input,
        );
        if let Some(dir) = &run.check_dir {
            // A plain disc is written by its sheet, not by the patched track.
            let source = run
                .disc_context
                .as_ref()
                .map_or(run.resolved_input.as_path(), DiscContext::sheet_path);
            let extension = source.extension().unwrap_or("bin".as_ref());
            run.args.output = Some(dir.join("checked").with_extension(extension));
        }
        let (output, output_was_inferred) = self
            .resolve_patch_apply_output_path(
                run.args.output.take(),
                &run.args.input,
                &run.resolved_input,
                run.args.no_compress,
                run.args.compress_format.as_deref(),
            )
            .map_err(|error| run.fail_error("validate", error))?;
        run.output = output;
        run.output_was_inferred = output_was_inferred;
        if let Some(message) = Self::patch_apply_output_alias_message(
            &run.args.input,
            &run.args.patches,
            &run.original_input,
            run.local_weave.as_deref(),
            &run.output,
        ) {
            return Err(run.fail("validate", message));
        }
        // The implicit `<stem>-patched.<ext>` sibling keeps the ROM's own extension, so without
        // compression flags it is the raw ROM even for an otherwise ambiguous `.bin`.
        let implicit_raw_output = run.output_was_inferred
            && run.args.compress_format.is_none()
            && run.args.compress_codec.is_empty()
            && run.args.compress_level.is_none();
        if implicit_raw_output {
            debug!(output = %run.output.display(), "inferred patch output keeps the raw ROM bytes");
        }
        run.compression_options = self
            .resolve_patch_apply_compression_options(
                run.args.no_compress || implicit_raw_output,
                run.args.compress_format.clone(),
                run.args.compress_codec.clone(),
                run.args.compress_level,
                &run.output,
                &Self::output_extension_source(
                    &run.resolved_input,
                    &run.output,
                    run.args.output_header,
                ),
            )
            .map_err(|error| run.fail_error("validate", error))?;
        // Compressing can append an extension; the compression step re-checks
        // that resolved path after patch validation.
        ensure_output_available(&run.output, run.args.force)
            .map_err(|error| run.fail_error("validate", error))?;
        if let Some(report) = self.validate_patch_apply_access(
            &run.args.patches,
            &run.output,
            run.probe_threads.clone(),
        ) {
            return Err(Box::new(report));
        }
        // Seed host-provided input checksums so handler source verification skips
        // a re-read. Keyed by the resolved path; header/N64 transforms write a
        // distinct temp path whose lookup misses and recomputes. Skipped for disc
        // apply, where the cached checksums describe the whole disc, not the track.
        if run.disc_context.is_none() {
            run.context
                .seed_checksums(&run.resolved_input, &run.cached_input_checksums);
        }
        run.input_extract_dir = input_cleanup_paths
            .first()
            .filter(|_| extracted_archives == 1)
            .cloned();
        run.temp_paths = input_cleanup_paths;
        // Hashing the ROM waits until the cheap output and access checks pass.
        (run.weave_rom_check_labels, run.weave_rom_form) = Self::verify_weave_rom_checks(run)
            .map_err(|error| {
                let mut report = run.fail_error("validate", error);
                Self::append_report_warnings(&mut report, run.name_warning.clone());
                report
            })?;
        Ok(())
    }

    /// Resolve every ROM member a chain step names as its input or target.
    fn resolve_patch_apply_rom_members(
        &self,
        run: &mut PatchApplyRun,
    ) -> std::result::Result<(), Box<OperationReport>> {
        let weave_rom_member = run
            .weave_resolution
            .as_ref()
            .and_then(|resolution| resolution.rom_member.as_ref());
        let explicit_rom_members: BTreeSet<&str> = run
            .patch_step_metadata
            .iter()
            .flat_map(|step| [&step.input, &step.target])
            .filter_map(|input| match input.as_ref() {
                Some(WeavePatchInput::Rom {
                    member: Some(member),
                    ..
                }) => Some(member.as_str()),
                _ => None,
            })
            .collect();
        let fail_error = |stage: &str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                run.probe_threads.clone(),
            ))
        };
        // A bare input always stands in for the weave's `rom.member`, whether or
        // not a selected step reads that lane, and it MUST NOT stand in for any
        // second member: the bound set is `rom.member` plus every member below
        // that matches the file by name or checks.
        let mut bare_bound_member: Option<&str> =
            weave_rom_member.map(String::as_str).filter(|_| {
                run.disc_context.is_none() && self.input_is_bare_member_file(&run.args.input)
            });
        for member in explicit_rom_members {
            if let Some(disc) = run.disc_context.as_ref() {
                let path = self
                    .disc_member_path(disc, member)
                    .map_err(|error| fail_error("prepare", error))?;
                run.rom_member_inputs.insert(member.to_owned(), path);
                continue;
            }
            if weave_rom_member.is_some_and(|root_member| root_member == member) {
                run.rom_member_inputs
                    .insert(member.to_owned(), run.resolved_input.clone());
                continue;
            }
            // A bare file whose name and checks do not match the member may
            // still be an archive the probe missed (a tar with a non-tar name),
            // so fall through to the exact-member resolution below.
            let bare_input = self.input_is_bare_member_file(&run.args.input);
            if bare_input
                && self
                    .bare_input_matches_member(run, member)
                    .map_err(|error| fail_error("prepare", error))?
            {
                if let Some(first) = bare_bound_member {
                    return Err(fail_error(
                        "prepare",
                        RomWeaverError::Validation(format!(
                            "the bare input file `{}` matches several weave ROM members (`{first}`, `{member}`) and can stand in for only one; provide an archive or disc containing them",
                            run.args.input.display()
                        )),
                    ));
                }
                bare_bound_member = Some(member);
                debug!(member, input = %run.args.input.display(), "using the bare input file as the weave ROM member");
                run.rom_member_inputs
                    .insert(member.to_owned(), run.resolved_input.clone());
                continue;
            }
            trace!(member, input = %run.args.input.display(), "resolving the weave ROM member from the input by format");
            let resolved = self.resolve_exact_member_source(
                &run.args.input,
                member,
                &run.context,
                AutoExtractResolutionLabels {
                    command: "patch-apply",
                    family: OperationFamily::Patch,
                    format: None,
                    source_label: "weave ROM member",
                    temp_prefix: "patch-apply-weave-rom-member",
                },
                AutoExtractResolutionFlags {
                    no_extract: run.args.no_extract,
                    no_ignore: run.args.no_ignore,
                    kind_filter: run.input_kind_filter,
                    stop_on_single_payload_codec: false,
                },
            );
            let resolved = match resolved {
                Ok(resolved) if resolved.extracted_archives > 0 => resolved,
                _ if bare_input => {
                    return Err(fail_error(
                        "prepare",
                        RomWeaverError::Validation(format!(
                            "weave ROM member `{member}` was not found in `{}`: the input is not an archive and neither its file name nor its checks match the member",
                            run.args.input.display()
                        )),
                    ));
                }
                Ok(_) => {
                    return Err(Box::new(OperationReport::failed(
                        OperationFamily::Patch,
                        None,
                        "prepare",
                        format!("weave ROM input has no extractable member `{member}`"),
                        run.probe_threads.clone(),
                    )));
                }
                Err(error) => return Err(fail_error("prepare", error)),
            };
            run.temp_paths.extend(resolved.cleanup_paths);
            run.rom_member_inputs
                .insert(member.to_owned(), resolved.source);
        }
        Ok(())
    }

    /// Whether the input is a single bare file: no container handler and not
    /// a tar stream recognizes it, so no member can be extracted from it.
    /// The tar probe runs only for tar-family names, since libarchive reads an
    /// all-zero first block of any binary file as an empty tar archive.
    fn input_is_bare_member_file(&self, input: &Path) -> bool {
        let tar_family_name = self.containers.handlers().iter().any(|handler| {
            let descriptor = handler.descriptor();
            descriptor.name.starts_with("tar") && descriptor.matches_path(input)
        });
        input.is_file()
            && self.containers.probe(input).is_none()
            && !(tar_family_name
                && probe_regular_archive_format(input, "tar", RegularArchiveProbeFormat::Tar)
                    .unwrap_or(false))
    }

    /// Whether the bare input file stands in for `member`: its file name
    /// matches the member's, or it satisfies the checks the weave declares for
    /// that member (a step's declared input checks, or `rom.checks` when the
    /// weave names no `rom.member`, since those checks then describe the root
    /// ROM rather than a member).
    fn bare_input_matches_member(&self, run: &PatchApplyRun, member: &str) -> Result<bool> {
        let name_of = |value: &str| path_basename(value).to_lowercase();
        let input_name = run
            .resolved_input
            .file_name()
            .and_then(|name| name.to_str())
            .map(str::to_lowercase);
        if input_name.is_some_and(|name| name == name_of(member)) {
            return Ok(true);
        }
        let mut candidates: Vec<(Option<u64>, BTreeMap<String, String>)> = run
            .patch_step_metadata
            .iter()
            .filter(|step| {
                [&step.input, &step.target].into_iter().any(|reference| {
                    matches!(reference, Some(WeavePatchInput::Rom { member: Some(m), .. }) if m == member)
                })
            })
            .filter_map(|step| step.verification.as_ref()?.declared_input.as_ref())
            .map(|state| (state.size, state.checksums.clone()))
            .collect();
        if let Some((_, requirements)) = run.weave_resolution.as_ref().and_then(|resolution| {
            resolution
                .rom_member
                .is_none()
                .then_some(resolution.rom_checks.as_ref())
                .flatten()
        }) {
            candidates.push((requirements.size, requirements.checksums.clone()));
        }
        bare_input_satisfies_any(&run.resolved_input, &candidates, &run.context)
    }

    /// Resolve the patch files, check the step metadata against them, and add
    /// the cheats: database cheats as records, `--code` as a synthetic patch.
    fn resolve_patch_apply_patches(
        &self,
        run: &mut PatchApplyRun,
        applied_cheats: &mut Vec<WeaveCheatEntry>,
    ) -> std::result::Result<(), Box<OperationReport>> {
        run.temp_paths
            .extend(std::mem::take(&mut run.sidecar_cleanup_paths));
        let ResolvedPatchList {
            patches: resolved_patches,
            extracted_notes: extracted_patch_notes,
            used_select,
        } = self
            .resolve_patches(
                &run.args.patches,
                PatchSelectors {
                    select: &run.args.select,
                    per_patch: &run.args.patch_select,
                },
                &run.context,
                AutoExtractResolutionFlags {
                    no_extract: run.args.no_extract,
                    no_ignore: run.args.no_ignore,
                    kind_filter: run.patch_kind_filter,
                    stop_on_single_payload_codec: false,
                },
                PatchResolveLabels {
                    command: "patch-apply",
                    noun: "patch apply",
                    temp_prefix: "patch-apply-patch-extract",
                },
                &mut run.temp_paths,
            )
            .map_err(|error| run.fail_error("prepare", error))?;
        run.resolved_patches = resolved_patches;
        run.extracted_patch_notes = extracted_patch_notes;
        // `--select` applies to the ROM and to each patch archive, so one use is enough. A ROM
        // the weave names by member is picked without it.
        let input_ignores_select = run
            .weave_resolution
            .as_ref()
            .is_some_and(|resolution| resolution.rom_member.is_some());
        let input_archives = if input_ignores_select {
            0
        } else {
            run.extracted_archives
        };
        if !used_select
            && let Err(error) = Self::refuse_unused_select(
                &SelectFlag {
                    flag: "--select",
                    select: &run.args.select,
                    no_extract: run.args.no_extract,
                },
                &run.args.input,
                input_archives,
            )
        {
            Self::cleanup_temp_paths(&run.temp_paths);
            return Err(run.fail_error("prepare", error));
        }
        if let Err(report) = validate_resolved_patch_apply_step_metadata(
            &run.patch_step_metadata,
            run.resolved_patches.len(),
            run.weave_step_metadata_selected,
            run.direct_has_step_selectors,
            run.direct_selectors_align,
            &run.probe_threads,
        ) {
            Self::cleanup_temp_paths(&run.temp_paths);
            return Err(report);
        }

        // Resolve the weave's recorded cheats and `--cheat` against the
        // resolved input ROM. Both bake after the patch chain, like the
        // webapp's. Native-only: the cheat database lives on disk.
        #[cfg(not(target_arch = "wasm32"))]
        match self.resolve_patch_apply_cheats(
            &run.resolved_input,
            &run.weave_cheats,
            &run.args.cheat_selection,
            run.native_cheat_selection,
            &run.context,
        ) {
            Ok(cheats) => {
                run.args.cheat_records.extend(cheats.rom_records);
                applied_cheats.extend(cheats.applied);
                run.skipped_weave_cheats = cheats.skipped;
            }
            Err(error) => {
                Self::cleanup_temp_paths(&run.temp_paths);
                return Err(run.fail_error("prepare", error));
            }
        }
        #[cfg(target_arch = "wasm32")]
        let _ = applied_cheats;

        // Bake cheat codes into a synthetic IPS patch applied after the explicit
        // patches, so a cheat wins over a patch that touches the same byte and a
        // checksum-carrying patch still sees the ROM it was built for. Offsets
        // are resolved against the input ROM bytes (header strip / N64
        // byte-order rewrite are rejected above so they stay valid), which is
        // the same basis the browser workflow uses.
        if run.has_manual_cheats {
            match self.synthesize_cheat_ips(CheatIpsRequest {
                source: &run.resolved_input,
                codes: &run.args.codes,
                system_override: run.args.code_system.as_deref(),
                kind_id: &run.args.code_kind,
                context: &run.context,
                temp_paths: &mut run.temp_paths,
            }) {
                Ok((cheat_patch, summary)) => {
                    run.cheat_summary = Some(summary);
                    run.resolved_patches.push(ResolvedPatch {
                        source: cheat_patch.clone(),
                        resolved: cheat_patch,
                    });
                }
                Err(error) => {
                    Self::cleanup_temp_paths(&run.temp_paths);
                    return Err(run.fail_error("prepare", error));
                }
            }
        }
        Ok(())
    }

    /// Reject a run with nothing left to apply, or run the chain.
    fn patch_apply_run_report(
        &self,
        run: &mut PatchApplyRun,
        emit_steps: Option<&mut Vec<PatchApplyStepMetadata>>,
    ) -> OperationReport {
        // Now that the selection is resolved, the record list - not the flags -
        // says whether this run bakes anything.
        let has_database_cheats = !run.args.cheat_records.is_empty();
        #[cfg(not(target_arch = "wasm32"))]
        let every_weave_cheat_skipped = run.resolved_patches.is_empty()
            && !has_database_cheats
            && !run.skipped_weave_cheats.is_empty();
        #[cfg(target_arch = "wasm32")]
        let every_weave_cheat_skipped = false;
        if every_weave_cheat_skipped {
            // Every recorded cheat was optional and unresolvable, so the run
            // has no patch and no cheat left: say which ones went missing
            // rather than report a bare "not executed".
            #[cfg(not(target_arch = "wasm32"))]
            let detail = run
                .skipped_weave_cheats
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join(", ");
            #[cfg(target_arch = "wasm32")]
            let detail = String::new();
            OperationReport::failed(
                OperationFamily::Patch,
                Some("cheat".to_string()),
                "validate",
                format!(
                    "every cheat this weave records was skipped, so there is nothing to apply: \
                     {detail}"
                ),
                run.probe_threads.clone(),
            )
        } else if run.resolved_patches.is_empty() && !has_database_cheats {
            OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "at least one --patch, --code, or --cheat is required",
                run.probe_threads.clone(),
            )
        } else {
            self.execute_patch_apply_chain(run, has_database_cheats, emit_steps)
        }
    }

    /// Plan the chain, run it, then finalize, compress, and publish its output.
    fn execute_patch_apply_chain(
        &self,
        run: &mut PatchApplyRun,
        has_database_cheats: bool,
        emit_steps: Option<&mut Vec<PatchApplyStepMetadata>>,
    ) -> OperationReport {
        let mut chain = match self.plan_patch_apply_chain(run, has_database_cheats, emit_steps) {
            Ok(chain) => chain,
            Err(report) => return *report,
        };
        let is_disc = run.is_disc();
        let PatchApplyLoopOutcome {
            mut report,
            applied_formats,
            disc_track_replacements,
        } = match self.run_patch_apply_loop(RunPatchApplyLoopInputs {
            steps: &chain.patch_steps,
            apply_input: std::mem::take(&mut chain.apply_input),
            staged_output: &chain.staged_output,
            requested_output: (run.compression_options.enabled || run.output_was_inferred)
                .then_some(run.output.as_path()),
            plan_target_lanes: chain.target_lanes_present,
            shared_patch_basis: chain.shared_patch_basis,
            rom_member_inputs: &run.rom_member_inputs,
            generated_member_flags: AutoExtractResolutionFlags {
                no_extract: run.args.no_extract,
                no_ignore: run.args.no_ignore,
                kind_filter: run.input_kind_filter,
                stop_on_single_payload_codec: false,
            },
            disc: run.disc_context.as_ref(),
            header_state: &mut chain.header_state,
            n64_order: &mut chain.n64_order,
            probe_threads: &run.probe_threads,
            context: &run.context,
            temp_paths: &mut run.temp_paths,
            cheat_records: &run.args.cheat_records,
            cheat_positions: &run.args.cheat_positions,
            allow_cheat_conflicts: run.args.cheat_selection.allow_cheat_conflicts,
        }) {
            Ok(outcome) => outcome,
            Err(report) => return *report,
        };
        chain.applied_formats = applied_formats;
        chain.disc_track_replacements = disc_track_replacements;

        // Mid-chain transitions may have changed the header state; chains always
        // stage (patch_count > 1 forces the compat finalize), so re-resolving the
        // output-header decision and the extension swap here still lands before
        // the finalize copy chooses its destination.
        if chain.patch_count > 1 {
            (chain.add_header, chain.strip_output_header) = Self::resolve_patch_apply_output_header(
                &chain.header_state,
                run.output_header_mode,
                run.args.output_header,
                is_disc,
            );
            if report.status == OperationStatus::Succeeded
                && !is_disc
                && let Some((swapped_output, note)) = Self::resolve_header_extension_swap(
                    &run.output,
                    &chain.header_state,
                    chain.add_header,
                    chain.strip_output_header,
                    &chain.staged_output,
                )
            {
                run.output = swapped_output;
                chain.extension_swap_note = Some(note);
            }
            if report.status == OperationStatus::Succeeded
                && let Err(error_report) = run.validate_output_destination(&chain.patch_steps)
            {
                return *error_report;
            }
        }
        let mut paths = PatchApplyOutputPaths {
            terminal_output_path: run.output.clone(),
            raw_ready_output: chain.staged_output.clone(),
            terminal_output_source: chain.staged_output.clone(),
            disc_track_overrides: Vec::new(),
        };
        if report.status == OperationStatus::Succeeded
            && chain.requires_compat_finalize
            && let Err(error_report) =
                self.finalize_patch_apply_compat(run, &chain, &mut report, &mut paths)
        {
            return *error_report;
        }
        if is_disc
            && report.status == OperationStatus::Succeeded
            && let Err(error_report) =
                self.reassemble_patch_apply_disc(run, &chain, &mut report, &mut paths)
        {
            return *error_report;
        }
        self.publish_patch_apply_output(run, &mut chain, report, paths)
    }

    /// Prepare the chain input, settle the output header and staging, and
    /// resolve every step's input basis before the chain runs.
    fn plan_patch_apply_chain(
        &self,
        run: &mut PatchApplyRun,
        has_database_cheats: bool,
        emit_steps: Option<&mut Vec<PatchApplyStepMetadata>>,
    ) -> std::result::Result<PatchApplyChain, Box<OperationReport>> {
        let is_disc = run.is_disc();
        let PatchApplyPreparedChain {
            chain_header_modes,
            chain_n64_modes,
            checksum_verification_labels,
            guess_notes,
            apply_input,
            header_state,
            n64_order,
        } = self.prepare_patch_apply_chain(PatchApplyPrepareChainInputs {
            resolved_patches: &run.resolved_patches,
            resolved_input: &run.resolved_input,
            is_disc,
            has_codes: run.has_manual_cheats,
            patch_header: &run.args.patch_header,
            auto_evidence_available: run.auto_evidence_available,
            n64_byte_order: &run.args.n64_byte_order,
            expected_input_checksums: &run.expected_input_checksums,
            cached_input_checksums: &run.cached_input_checksums,
            expected_input_size: run.expected_input_size,
            repair_checksum: run.args.repair_checksum,
            weave_rom_form: run.weave_rom_form,
            context: &run.context,
            temp_paths: &mut run.temp_paths,
        })?;
        run.guess_notes = guess_notes;
        let (add_header, strip_output_header) = Self::resolve_patch_apply_output_header(
            &header_state,
            run.output_header_mode,
            run.args.output_header,
            is_disc,
        );

        let patch_count = run.resolved_patches.len() + usize::from(has_database_cheats);
        // Single-patch runs know the final header state up front, so the
        // extension swap lands before any writer chooses a path - no
        // post-hoc rename, which the browser VFS cannot observe. Chains
        // re-evaluate after the loop (they always stage).
        let mut extension_swap_note: Option<String> = None;
        if patch_count == 1
            && !is_disc
            && let Some((swapped_output, note)) = Self::resolve_header_extension_swap(
                &run.output,
                &header_state,
                add_header,
                strip_output_header,
                &run.resolved_input,
            )
        {
            run.output = swapped_output;
            extension_swap_note = Some(note);
        }
        run.validate_output_destination(&[])?;
        // Disc inputs reject the header/N64 transforms and do their own
        // reassembly, so they skip the standard compat finalize; they always
        // stage the patched track before reassembling the full disc.
        let requires_compat_finalize = !is_disc
            && (add_header
                || strip_output_header
                || run.args.repair_checksum
                || n64_order.is_some()
                || patch_count > 1);
        let failed = |stage: &str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                run.context.single_thread_execution(),
            ))
        };
        // Existing raw outputs MUST remain untouched until every output check succeeds.
        let preserve_existing_output = run.args.force
            && path_is_occupied(&run.output).map_err(|error| failed("prepare", error))?;
        let needs_staged_output = is_disc
            || requires_compat_finalize
            || run.compression_options.enabled
            || preserve_existing_output;
        let staged_output = Self::patch_apply_staged_output(
            &run.output,
            &run.resolved_input,
            run.output_was_inferred,
            needs_staged_output,
            run.compression_options.enabled,
            &run.context,
            &mut run.temp_paths,
        )
        .map_err(|error| failed("prepare", error))?;

        // Resolve every step's input basis (CLI flag > weave declaration >
        // inference against the prepared input) and verify declared
        // base-basis steps against the base once, before the chain runs.
        let cheat_patch_count = run.cheat_patch_count();
        let shared_patch_basis = run
            .weave_resolution
            .as_ref()
            .map(|resolution| resolution.patch_basis)
            .unwrap_or(run.args.default_patch_basis.unwrap_or(PatchBasisMode::Auto));
        merge_apply_step_declarations(
            &mut run.patch_step_metadata,
            &run.args.patch_input_check,
            &run.args.patch_output_check,
            run.resolved_patches.len().saturating_sub(cheat_patch_count),
            shared_patch_basis,
        )
        .map_err(|error| failed("validate", error))?;
        let mut patch_steps = normalize_patch_apply_steps(
            std::mem::take(&mut run.resolved_patches),
            &run.patch_step_metadata,
            &run.args.patch_basis,
            &chain_header_modes,
            &chain_n64_modes,
            cheat_patch_count,
        );
        // A target lane may begin from another ROM member or from a
        // generated output. Plan it only after that seed is available;
        // using the command's root input here would verify its authored
        // base checks against unrelated bytes.
        let target_lanes_present = patch_steps
            .iter()
            .any(|step| step.metadata.target.is_some());
        if !target_lanes_present {
            // Mirrors the chain loop's source selection: an explicit ROM
            // member reads the root input only when it names the weave ROM's
            // own member.
            let first_step_reads_base =
                patch_steps
                    .first()
                    .is_some_and(|step| match step.metadata.input.as_ref() {
                        None | Some(WeavePatchInput::Rom { member: None, .. }) => true,
                        Some(WeavePatchInput::Rom {
                            member: Some(member),
                            ..
                        }) => run.rom_member_inputs.get(member) == Some(&run.resolved_input),
                        Some(WeavePatchInput::Patch { .. }) => false,
                    });
            trace!(first_step_reads_base, "planning apply step verifications");
            self.plan_apply_step_verifications(
                &mut patch_steps,
                cheat_patch_count,
                shared_patch_basis,
                run.args.patch_basis.len(),
                PatchApplyBaseInputs {
                    prepared: apply_input.as_path(),
                    original: run.resolved_input.as_path(),
                    prepared_headerless: header_state.headerless.then_some(true),
                    prepared_n64_byte_order: n64_order.map(|order| order.from),
                    original_n64_byte_order: n64_order.map(|order| order.to),
                    first_step_reads_base,
                },
                &run.context,
            )
            .map_err(|error| failed("validate", error))?;
            Self::update_emit_weave_bases(emit_steps, &patch_steps);
        }
        // A first patch's inputChecks often repeat rom.checks; report the
        // same verification once.
        let mut labels = std::mem::take(&mut run.weave_rom_check_labels);
        for label in checksum_verification_labels {
            if !labels.contains(&label) {
                labels.push(label);
            }
        }
        Ok(PatchApplyChain {
            checksum_verification_labels: labels,
            apply_input,
            header_state,
            n64_order,
            add_header,
            strip_output_header,
            patch_count,
            extension_swap_note,
            requires_compat_finalize,
            staged_output,
            patch_steps,
            shared_patch_basis,
            target_lanes_present,
            applied_formats: Vec::new(),
            disc_track_replacements: BTreeMap::new(),
        })
    }

    /// Apply the output header, checksum repair, and N64 byte-order restore to
    /// the staged chain output.
    fn finalize_patch_apply_compat(
        &self,
        run: &mut PatchApplyRun,
        chain: &PatchApplyChain,
        report: &mut OperationReport,
        paths: &mut PatchApplyOutputPaths,
    ) -> std::result::Result<(), Box<OperationReport>> {
        let failed = |format: Option<String>, stage: &str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                format,
                stage,
                error,
                run.context.single_thread_execution(),
            ))
        };
        self.emit_running(
            OperationLabel {
                command: "patch-apply",
                family: OperationFamily::Patch,
                format: chain.applied_formats.last().copied(),
            },
            "compat",
            if chain.add_header || run.args.repair_checksum {
                "finalizing compatibility output transforms"
            } else {
                "finalizing multi-patch output"
            },
            None,
            run.context.single_thread_execution(),
        );
        let preserve_existing_output = run.args.force
            && path_is_occupied(&run.output)
                .map_err(|error| failed(report.format.clone(), "prepare", error))?;
        let finalized_output_path = if run.compression_options.enabled
            || run.output_was_inferred
            || preserve_existing_output
        {
            Self::patch_apply_raw_output_path(
                &run.output,
                &run.resolved_input,
                &run.context,
                "patch-apply-output-raw-final",
                &mut run.temp_paths,
            )
            .map_err(|error| failed(report.format.clone(), "prepare", error))?
        } else {
            run.output.clone()
        };
        let finalized = Self::finalize_patch_apply_output(
            &chain.staged_output,
            &finalized_output_path,
            chain.add_header,
            chain.header_state.stripped_header.as_deref(),
            chain.strip_output_header,
            run.args.repair_checksum,
            crate::header_detection_and_finalize::PatchApplyFinalizeOptions {
                repair_hint_path: Some(&run.resolved_input),
                restore_n64_order: chain.n64_order.filter(|order| order.from != order.to),
            },
        )
        .map_err(|error| failed(report.format.clone(), "compat", error))?;
        paths.raw_ready_output = finalized_output_path;
        if run.output_was_inferred {
            paths.terminal_output_source = paths.raw_ready_output.clone();
        }
        Self::append_patch_apply_repair_notes(report, finalized);
        Ok(())
    }

    /// Reassemble the full disc from the patched track. When compressing,
    /// only the patched track is redirected via a create override (untouched
    /// tracks read in place; no whole-disc scratch copy) and the original sheet
    /// feeds the compressor. With --no-compress the disc is staged and written
    /// beside `output` directly.
    fn reassemble_patch_apply_disc(
        &self,
        run: &mut PatchApplyRun,
        chain: &PatchApplyChain,
        report: &mut OperationReport,
        paths: &mut PatchApplyOutputPaths,
    ) -> std::result::Result<(), Box<OperationReport>> {
        let disc = run
            .disc_context
            .as_ref()
            .expect("disc context present for disc input");
        let failed = |format: Option<String>, stage: &str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                format,
                stage,
                error,
                run.context.single_thread_execution(),
            ))
        };
        for warning in &disc.warnings {
            report.label = format!("{}; {}", report.label, warning);
        }
        Self::append_report_warnings(report, disc.warnings.iter().cloned());
        let keep_track_sizes =
            Self::disc_replacements_keep_track_sizes(&chain.disc_track_replacements)
                .map_err(|error| failed(report.format.clone(), "prepare", error))?;
        if run.compression_options.enabled && !keep_track_sizes {
            paths.raw_ready_output = self
                .stage_disc_directory_with_tracks(
                    disc,
                    &chain.disc_track_replacements,
                    &run.context,
                    &mut run.temp_paths,
                )
                .map_err(|error| failed(report.format.clone(), "prepare", error))?;
            return Ok(());
        }
        if run.compression_options.enabled {
            paths.disc_track_overrides = self
                .disc_track_overrides(disc, &chain.disc_track_replacements)
                .map_err(|error| failed(report.format.clone(), "prepare", error))?;
            paths.raw_ready_output = disc.sheet_path().to_path_buf();
            return Ok(());
        }
        let staged_sheet = self
            .stage_disc_directory_with_tracks(
                disc,
                &chain.disc_track_replacements,
                &run.context,
                &mut run.temp_paths,
            )
            .map_err(|error| failed(report.format.clone(), "prepare", error))?;
        let disc_output = if run.output_was_inferred {
            &chain.staged_output
        } else {
            &run.output
        };
        let note = self
            .write_disc_output(disc, &staged_sheet, disc_output, run.args.force)
            .map_err(|error| failed(report.format.clone(), "compat", error))?;
        report.label = format!("{}; {}", report.label, note);
        paths.raw_ready_output = staged_sheet;
        if run.output_was_inferred {
            paths.terminal_output_source = chain.staged_output.clone();
        }
        Ok(())
    }

    /// Decorate the report, compress the output when asked, publish an
    /// inferred output, and attach the emitted file paths.
    fn publish_patch_apply_output(
        &self,
        run: &mut PatchApplyRun,
        chain: &mut PatchApplyChain,
        mut report: OperationReport,
        paths: PatchApplyOutputPaths,
    ) -> OperationReport {
        let PatchApplyOutputPaths {
            mut terminal_output_path,
            raw_ready_output,
            mut terminal_output_source,
            disc_track_overrides,
        } = paths;
        run.applied_formats.clone_from(&chain.applied_formats);
        if let Err(error_report) = self.decorate_patch_apply_report(
            &mut report,
            &mut chain.checksum_verification_labels,
            PatchApplyReportDecoration {
                patch_count: chain.patch_count,
                applied_formats: &chain.applied_formats,
                header_state: &chain.header_state,
                extension_swap_note: chain.extension_swap_note.as_deref(),
                n64_order: chain.n64_order,
                steps: &chain.patch_steps,
                extracted_archives: run.extracted_archives,
                extracted_patch_notes: &run.extracted_patch_notes,
                expected_output_checksums: &run.expected_output_checksums,
                raw_ready_output: &raw_ready_output,
                context: &run.context,
            },
        ) {
            return *error_report;
        }

        if let Err(error) =
            Self::publish_direct_patch_apply_raw_output(report.status, run, &raw_ready_output)
        {
            return *run.fail_error("publish", error);
        }

        if report.status == OperationStatus::Succeeded && run.hash_for_emit {
            run.emit_checks = Some(self.emit_weave_checks(run, &raw_ready_output));
        }

        if let Err(error_report) = self.preflight_patch_apply_compression(run, chain, &report) {
            return *error_report;
        }
        let mut compressed_output_paths: Option<Vec<PathBuf>> = None;
        if let Some(error_report) = self.compress_patch_apply_output(PatchApplyCompressionInputs {
            report: &mut report,
            compression_options: &run.compression_options,
            output: &run.output,
            output_was_inferred: run.output_was_inferred,
            force: run.args.force,
            resolved_input: &run.resolved_input,
            is_disc: run.is_disc(),
            raw_ready_output: &raw_ready_output,
            disc_track_overrides: &disc_track_overrides,
            context: &run.context,
            temp_paths: &mut run.temp_paths,
            terminal_output_path: &mut terminal_output_path,
            terminal_output_source: &mut terminal_output_source,
            compressed_output_paths: &mut compressed_output_paths,
        }) {
            return error_report;
        }

        let published_parts = match Self::publish_inferred_patch_apply_outputs(
            run,
            &report,
            PatchApplyInferredPublish {
                destination: &mut terminal_output_path,
                source: &terminal_output_source,
                compressed_parts: compressed_output_paths.as_deref(),
            },
        ) {
            Ok(parts) => parts,
            Err(error_report) => return *error_report,
        };
        run.terminal_output =
            (report.status == OperationStatus::Succeeded).then(|| terminal_output_path.clone());

        let kind_hint = run.compression_options.enabled.then_some("archive");
        let emitted_paths = Self::patch_apply_emitted_paths(
            run,
            &terminal_output_path,
            published_parts,
            compressed_output_paths.as_deref(),
        );
        #[cfg(not(target_arch = "wasm32"))]
        {
            report = Self::protect_patch_apply_recipe_paths(run, chain, report, &emitted_paths);
        }
        Self::attach_emitted_files_details(report, emitted_paths, kind_hint)
    }

    fn publish_direct_patch_apply_raw_output(
        status: OperationStatus,
        run: &PatchApplyRun,
        raw_ready_output: &Path,
    ) -> Result<()> {
        if status != OperationStatus::Succeeded {
            return Ok(());
        }
        if run.output_was_inferred
            || run.compression_options.enabled
            || run.is_disc()
            || raw_ready_output == run.output
        {
            return Ok(());
        }
        Self::copy_with_optional_header(raw_ready_output, &run.output, None)
    }

    fn preflight_patch_apply_compression(
        &self,
        run: &PatchApplyRun,
        chain: &PatchApplyChain,
        report: &OperationReport,
    ) -> std::result::Result<(), Box<OperationReport>> {
        if report.status != OperationStatus::Succeeded || !run.compression_options.enabled {
            return Ok(());
        }
        let plan = self.resolve_guarded_patch_apply_compression_plan(
            &run.output,
            &run.resolved_input,
            &run.compression_options,
            run.args.force,
            report.format.clone(),
            &run.context,
        )?;
        // Explicit compression writes directly to its extension-adjusted destination. Inferred
        // outputs instead use private staging and no-clobber publication with suffix retry.
        if run.output_was_inferred {
            return Ok(());
        }
        let mut sources = run.source_paths();
        // Chain planning has already consumed run.resolved_patches.
        for step in &chain.patch_steps {
            sources.extend([step.patch.source.clone(), step.patch.resolved.clone()]);
        }
        Self::ensure_patch_apply_compression_output_preserves_sources(&plan, &sources)
            .map_err(|error| run.fail_error("compress", error))
    }

    fn ensure_patch_apply_compression_output_preserves_sources(
        plan: &PatchApplyCompressionPlan,
        sources: &[PathBuf],
    ) -> Result<()> {
        let format = Some(plan.format.as_str());
        Self::ensure_patch_output_preserves_sources(&plan.output_path, sources, format)?;
        if !plan.format.eq_ignore_ascii_case("wbfs") {
            return Ok(());
        }
        for part in rom_weaver_containers::wbfs_existing_continuation_parts(&plan.output_path)? {
            Self::ensure_patch_output_preserves_sources(&part, sources, format)?;
        }
        Ok(())
    }

    fn publish_inferred_patch_apply_outputs(
        run: &PatchApplyRun,
        report: &OperationReport,
        publish: PatchApplyInferredPublish<'_>,
    ) -> std::result::Result<Option<Vec<PathBuf>>, Box<OperationReport>> {
        let PatchApplyInferredPublish {
            destination,
            source,
            compressed_parts,
        } = publish;
        if !run.output_was_inferred || report.status != OperationStatus::Succeeded {
            return Ok(None);
        }
        let publish_error = |error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                report.format.clone(),
                "publish",
                error,
                run.context.single_thread_execution(),
            ))
        };
        if let Some(parts) = compressed_parts.filter(|parts| parts.len() > 1) {
            return Self::publish_inferred_patch_apply_output_parts(
                parts,
                destination,
                &run.args.input,
            )
            .map(Some)
            .map_err(publish_error);
        }
        Self::publish_inferred_patch_apply_output(source, destination, &run.args.input)
            .map_err(publish_error)?;
        Ok(None)
    }

    fn patch_apply_emitted_paths(
        run: &PatchApplyRun,
        terminal_output_path: &Path,
        published_parts: Option<Vec<PathBuf>>,
        compressed_output_paths: Option<&[PathBuf]>,
    ) -> Vec<PathBuf> {
        if let Some(parts) = published_parts {
            return parts;
        }
        if let Some(parts) = compressed_output_paths.filter(|_| !run.output_was_inferred) {
            return parts.to_vec();
        }
        if !run.compression_options.enabled
            && let Some(disc) = run.disc_context.as_ref()
        {
            return Self::disc_output_paths(disc, terminal_output_path);
        }
        vec![terminal_output_path.to_path_buf()]
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn protect_patch_apply_recipe_paths(
        run: &PatchApplyRun,
        chain: &PatchApplyChain,
        report: OperationReport,
        emitted_paths: &[PathBuf],
    ) -> OperationReport {
        if !run.args.tui {
            return report;
        }
        let mut protected_paths = run.source_paths();
        for step in &chain.patch_steps {
            protected_paths.extend([step.patch.source.clone(), step.patch.resolved.clone()]);
        }
        protected_paths.extend(emitted_paths.iter().cloned());
        crate::interactive::protect_recipe_paths(report, &protected_paths)
    }

    /// Hash the files a replay of the emitted weave checks. One is the ROM an archive
    /// or disc input resolved to. The other is the patched ROM before any compression.
    fn emit_weave_checks(&self, run: &PatchApplyRun, raw_output: &Path) -> Result<EmitWeaveChecks> {
        let hash = |path: &Path| -> Result<Vec<String>> {
            trace!(path = %path.display(), "hashing a file for the emitted weave");
            let values = checksum_file_values(path, &["crc32", "md5", "sha1"], &run.context)?;
            Ok(values
                .into_iter()
                .map(|(algorithm, hex)| format!("{algorithm}={hex}"))
                .collect())
        };
        let mut checks = EmitWeaveChecks::default();
        if !paths_refer_to_same_file(&run.args.input, &run.resolved_input) {
            checks.rom.checks = hash(&run.resolved_input)?;
            let size = fs::metadata(&run.resolved_input)?.len();
            checks.rom.checks.push(format!("size={size}"));
        }
        checks.rom.member = self.picked_rom_member(run)?;
        // Only `--emit-weave` records the output's checksums.
        if !run.is_disc() && run.args.emit_bundle.is_some() {
            checks.output = hash(raw_output)?;
        }
        Ok(checks)
    }

    /// The archive member picked at the ROM selection prompt, which a replay cannot show.
    /// `None` when there was no choice, or when the name alone would not select it again.
    fn picked_rom_member(&self, run: &PatchApplyRun) -> Result<Option<String>> {
        let prompted = self.interactive_selection_enabled && run.args.select.is_empty();
        let Some(extract_dir) = run.input_extract_dir.as_deref().filter(|_| prompted) else {
            return Ok(None);
        };
        let (Some(handler), Ok(relative)) = (
            self.container_handler(&run.args.input),
            run.resolved_input.strip_prefix(extract_dir),
        ) else {
            return Ok(None);
        };
        let entries =
            Self::list_selection_entries(handler.as_ref(), &run.args.input, false, &run.context)?;
        let groups = Self::build_logical_payload_groups(
            &entries,
            run.input_kind_filter,
            !run.args.no_ignore,
        );
        if groups.len() < 2 {
            return Ok(None);
        }
        let member = normalize_archive_name(&relative.to_string_lossy());
        let mut matcher = SelectionMatcher::new(std::slice::from_ref(&member));
        let matches = entries
            .iter()
            .filter(|entry| matcher.matches(&entry.path))
            .count();
        Ok((matches == 1).then_some(member))
    }

    /// Add the run-wide warnings and cheat notes to the report, hand the
    /// terminal output to the caller, and remove the temporary files.
    fn finish_patch_apply_run(
        mut report: OperationReport,
        run: PatchApplyRun,
        products: &mut PatchApplyProducts,
    ) -> OperationReport {
        Self::append_report_warnings(&mut report, run.name_warning);
        if report.status == OperationStatus::Succeeded
            && let Some(summary) = run.cheat_summary
        {
            report.label = format!("{}; {}", report.label, summary.label());
        }
        #[cfg(not(target_arch = "wasm32"))]
        if report.status == OperationStatus::Succeeded && !run.skipped_weave_cheats.is_empty() {
            report.label = format!(
                "{}; skipped {} optional weave cheat(s): {}",
                report.label,
                run.skipped_weave_cheats.len(),
                run.skipped_weave_cheats
                    .iter()
                    .map(ToString::to_string)
                    .collect::<Vec<_>>()
                    .join(", ")
            );
            Self::append_report_warnings(
                &mut report,
                [format!(
                    "skipped optional weave cheats: {}",
                    run.skipped_weave_cheats
                        .iter()
                        .map(ToString::to_string)
                        .collect::<Vec<_>>()
                        .join(", ")
                )],
            );
        }

        products.output = run.terminal_output;
        products.guess_notes = run.guess_notes;
        Self::cleanup_temp_paths(&run.temp_paths);
        report
    }
}

/// Whether `input` satisfies any of the `(size, checksums)` requirements.
/// Checksums already seeded on `context` (from the weave ROM check or the
/// host's cached values) are reused; the rest are computed once and seeded so
/// later candidates and members do not re-read the file.
pub(super) fn bare_input_satisfies_any(
    input: &Path,
    candidates: &[(Option<u64>, BTreeMap<String, String>)],
    context: &OperationContext,
) -> Result<bool> {
    let size = fs::metadata(input)?.len();
    for (expected_size, checksums) in candidates {
        if expected_size.is_none() && checksums.is_empty() {
            continue;
        }
        if expected_size.is_some_and(|expected| expected != size) {
            continue;
        }
        if checksums.is_empty() {
            return Ok(true);
        }
        let mut actual = BTreeMap::new();
        let mut missing = Vec::new();
        for algorithm in checksums.keys() {
            match context.seeded_checksum(input, algorithm) {
                Some(value) => {
                    actual.insert(algorithm.clone(), value);
                }
                None => missing.push(algorithm.as_str()),
            }
        }
        if !missing.is_empty() {
            let computed = checksum_file_values(input, &missing, context)?;
            context.seed_checksums(input, &computed);
            actual.extend(computed);
        }
        if checksums.iter().all(|(algorithm, expected)| {
            actual
                .get(algorithm)
                .is_some_and(|value| value.eq_ignore_ascii_case(expected))
        }) {
            return Ok(true);
        }
    }
    Ok(false)
}
