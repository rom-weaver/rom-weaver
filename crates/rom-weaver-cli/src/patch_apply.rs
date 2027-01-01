use super::*;

use super::cheats_apply::CheatIpsRequest;
use super::patch_apply_disc::DiscContext;
use super::patch_basis_decision::ChecksumBasisProof;
use super::patch_commands::{
    DiscoveredPatchApplySidecars, PatchApplyProgressSink, PatchApplyProgressTracker,
    patch_progress_segment_start,
};
use super::weave_apply::WeaveApplyResolution;
use super::weave_parse::{normalized_member_path, weave_validation};
use rom_weaver_core::paths_refer_to_same_file;

use rom_weaver_patches::basis_probe::PatchBasis;

mod chain_loop;
mod chain_source;
mod cheat_stage;
mod compression;
mod dry_run;
mod flag_conflicts;
mod header;
mod input_prep;
mod n64;
mod output_path;
mod patch_probe;
mod report;
mod requirements;
mod run;
mod step_metadata;
mod step_plan;

use self::chain_source::*;
use self::cheat_stage::*;
use self::compression::*;
pub(crate) use self::flag_conflicts::*;
pub(super) use self::header::AutoHeaderEvidence;
use self::header::*;
use self::input_prep::*;
pub(super) use self::n64::{
    ChainN64TransitionPlan, N64AutoInference, N64TargetRequest, N64TargetResolution,
};
use self::output_path::*;
use self::report::*;
use self::requirements::*;
use self::step_metadata::*;
pub(super) use self::step_metadata::{PatchApplyStepMetadata, PatchSelectors};

#[cfg(test)]
mod cheat_ordering_tests {
    use std::sync::{Arc, Mutex};

    use assert_fs::TempDir;
    use rom_weaver_core::{ProgressEvent, ProgressSink};
    use serde_json::json;

    use super::*;

    #[derive(Default)]
    struct EventSink(Mutex<Vec<ProgressEvent>>);

    impl ProgressSink for EventSink {
        fn emit(&self, event: ProgressEvent) {
            self.0.lock().unwrap().push(event);
        }
    }

    #[test]
    fn database_cheat_compare_uses_the_post_patch_rom() {
        assert_database_cheat_compare_uses_the_post_patch_rom(false);
    }

    #[test]
    fn database_cheat_compare_keeps_target_lane_metadata_patch_aligned() {
        assert_database_cheat_compare_uses_the_post_patch_rom(true);
    }

    fn assert_database_cheat_compare_uses_the_post_patch_rom(with_target_lanes: bool) {
        let temp = TempDir::new().unwrap();
        let input = temp.path().join("game.nes");
        let patch = temp.path().join("change-compare.ips");
        let output = temp.path().join("output.nes");
        let mut rom = vec![0u8; 0x8000];
        rom[0x4000] = 0xff;
        fs::write(&input, rom).unwrap();
        fs::write(
            &patch,
            [
                b'P', b'A', b'T', b'C', b'H', 0x00, 0x40, 0x00, 0x00, 0x01, 0x00, b'E', b'O', b'F',
            ],
        )
        .unwrap();

        let mut command = json!({
            "input": input,
            "patches": [patch],
            "output": output,
            "no_compress": true,
            "cheat_records": [{
                "id": "compare-cheat",
                "system": "nes",
                "gameId": "synthetic",
                "description": "Compare cheat",
                "rawCode": "C00012FF",
                "codeKind": "pro-action-replay",
                "rawFields": { "code": "C00012FF" },
                "sourceFile": "fixture.cht",
                "sourceIndex": 0,
                "sourceRevision": "test"
            }]
        });
        if with_target_lanes {
            command["patches"] = json!([patch.clone(), patch]);
            command["patch_target"] = json!([{ "rom": true }, null]);
        }
        let args: PatchApplyCommand = serde_json::from_value(command).unwrap();
        let sink = Arc::new(EventSink::default());
        let app = CliApp::new(
            sink.clone(),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let outcome = app.run(Commands::Patch(PatchCommands::Apply(Box::new(args))));
        assert_eq!(outcome.status, OperationStatus::Failed);
        let labels = sink
            .0
            .lock()
            .unwrap()
            .iter()
            .map(|event| event.label.clone())
            .collect::<Vec<_>>()
            .join("\n");
        assert!(labels.contains("compare-cheat"), "{labels}");
        assert!(labels.contains("cheat_no_compare_match"), "{labels}");
    }

    fn patch_apply_json_outcome(value: serde_json::Value) -> (OperationStatus, String) {
        let args: PatchApplyCommand = serde_json::from_value(value).unwrap();
        let sink = Arc::new(EventSink::default());
        let app = CliApp::new(
            sink.clone(),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let outcome = app.run(Commands::Patch(PatchCommands::Apply(Box::new(args))));
        let labels = sink
            .0
            .lock()
            .unwrap()
            .iter()
            .map(|event| event.label.clone())
            .collect::<Vec<_>>()
            .join("\n");
        (outcome.status, labels)
    }

    fn write_patch_apply_selector_fixture(temp: &TempDir) -> (PathBuf, PathBuf) {
        let input = temp.path().join("game.nes");
        let patch = temp.path().join("change.ips");
        fs::write(&input, vec![0u8; 0x8000]).unwrap();
        fs::write(
            &patch,
            [
                b'P', b'A', b'T', b'C', b'H', 0x00, 0x00, 0x00, 0x00, 0x01, 0x01, b'E', b'O', b'F',
            ],
        )
        .unwrap();
        (input, patch)
    }

    #[test]
    fn direct_json_patch_selector_lengths_must_match_the_patch_list() {
        let temp = TempDir::new().unwrap();
        let (input, patch) = write_patch_apply_selector_fixture(&temp);
        let (status, labels) = patch_apply_json_outcome(serde_json::json!({
            "input": input,
            "patches": [patch.clone(), patch],
            "output": temp.path().join("output.nes"),
            "no_compress": true,
            "patch_input": [{ "rom": true }]
        }));

        assert_eq!(status, OperationStatus::Failed);
        assert!(
            labels.contains("weave patch targets require one resolved file per selected patch"),
            "{labels}"
        );
    }

    #[test]
    fn direct_json_patch_id_lengths_must_match_the_patch_list() {
        let temp = TempDir::new().unwrap();
        let (input, patch) = write_patch_apply_selector_fixture(&temp);
        let (status, labels) = patch_apply_json_outcome(serde_json::json!({
            "input": input,
            "patches": [patch.clone(), patch],
            "output": temp.path().join("output.nes"),
            "no_compress": true,
            "patch_id": ["producer"]
        }));

        assert_eq!(status, OperationStatus::Failed);
        assert!(
            labels.contains("weave patch targets require one resolved file per selected patch"),
            "{labels}"
        );
    }

    #[test]
    fn direct_json_duplicate_ids_are_validated_without_selectors() {
        let temp = TempDir::new().unwrap();
        let (input, patch) = write_patch_apply_selector_fixture(&temp);
        let (status, labels) = patch_apply_json_outcome(serde_json::json!({
            "input": input,
            "patches": [patch.clone(), patch],
            "output": temp.path().join("output.nes"),
            "no_compress": true,
            "patch_id": ["producer", "producer"]
        }));

        assert_eq!(status, OperationStatus::Failed);
        assert!(
            labels.contains("patch ID at index 1 must be unique and non-empty"),
            "{labels}"
        );
    }

    #[test]
    fn database_cheat_position_changes_actual_apply_order() {
        let temp = TempDir::new().unwrap();
        let input = temp.path().join("game.nes");
        let patch = temp.path().join("change-after-cheat.ips");
        let output = temp.path().join("output.nes");
        let mut rom = vec![0u8; 0x8000];
        rom[0x4000] = 0xff;
        fs::write(&input, rom).unwrap();
        fs::write(
            &patch,
            [
                b'P', b'A', b'T', b'C', b'H', 0x00, 0x40, 0x00, 0x00, 0x01, 0x00, b'E', b'O', b'F',
            ],
        )
        .unwrap();

        let args: PatchApplyCommand = serde_json::from_value(json!({
            "input": input,
            "patches": [patch],
            "output": output,
            "no_compress": true,
            "cheat_records": [{
                "id": "compare-cheat",
                "system": "nes",
                "gameId": "synthetic",
                "description": "Compare cheat",
                "rawCode": "C00012FF",
                "codeKind": "pro-action-replay",
                "rawFields": { "code": "C00012FF" },
                "sourceFile": "fixture.cht",
                "sourceIndex": 0,
                "sourceRevision": "test"
            }],
            "cheat_positions": [0]
        }))
        .unwrap();
        let app = CliApp::new(
            Arc::new(EventSink::default()),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let outcome = app.run(Commands::Patch(PatchCommands::Apply(Box::new(args))));

        assert_eq!(outcome.status, OperationStatus::Succeeded);
        assert_eq!(fs::read(output).unwrap()[0x4000], 0);
    }

    #[test]
    fn database_cheats_at_one_position_still_detect_write_conflicts() {
        let temp = TempDir::new().unwrap();
        let input = temp.path().join("game.nes");
        let output = temp.path().join("output.nes");
        fs::write(&input, vec![0xff; 0x8000]).unwrap();
        let record = |id: &str, code: &str| {
            json!({
                "id": id,
                "system": "nes",
                "gameId": "synthetic",
                "description": id,
                "rawCode": code,
                "codeKind": "pro-action-replay",
                "rawFields": { "code": code },
                "sourceFile": "fixture.cht",
                "sourceIndex": 0,
                "sourceRevision": "test"
            })
        };
        let args: PatchApplyCommand = serde_json::from_value(json!({
            "input": input,
            "output": output,
            "no_compress": true,
            "cheat_records": [record("first", "C00012FF"), record("second", "C00013FF")],
            "cheat_positions": [0, 0]
        }))
        .unwrap();
        let sink = Arc::new(EventSink::default());
        let app = CliApp::new(
            sink.clone(),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let outcome = app.run(Commands::Patch(PatchCommands::Apply(Box::new(args))));

        assert_eq!(outcome.status, OperationStatus::Failed);
        let labels = sink
            .0
            .lock()
            .unwrap()
            .iter()
            .map(|event| event.label.clone())
            .collect::<Vec<_>>()
            .join("\n");
        assert!(labels.contains("cheat_write_conflict"), "{labels}");
    }
}

pub(super) fn warn_on_rom_name_mismatch(
    expected: Option<&str>,
    actual_path: &Path,
) -> Option<String> {
    let expected = expected?;
    let actual = actual_path.file_name().and_then(|name| name.to_str())?;
    if expected.to_lowercase() == actual.to_lowercase() {
        return None;
    }
    warn!(
        expected_rom_name = expected,
        actual_rom_name = actual,
        "weave ROM name mismatch; continuing because file-name checks are advisory"
    );
    Some(format!(
        "weave ROM name mismatch: expected `{expected}`, found `{actual}`; file-name checks are advisory"
    ))
}

/// Snapshot of a resolved apply, captured before `args` moves into the run, so
/// `--emit-weave` can describe exactly what was applied.
struct EmitWeaveInputs {
    force: bool,
    input: PathBuf,
    patches: Vec<PathBuf>,
    steps: Vec<PatchApplyStepMetadata>,
    default_basis: PatchBasisMode,
    output: Option<PathBuf>,
    output_header: Option<PatchApplyOutputHeaderMode>,
    /// Filled in after the apply.
    checks: Result<EmitWeaveChecks>,
    /// Flags of this run that a weave cannot hold.
    unrecorded: Vec<&'static str>,
    threads: ThreadBudget,
    /// The cheat selection this run applied, filled in after the apply.
    cheats: Vec<WeaveCheatEntry>,
}

/// Checksums that `--emit-weave` records, taken from the files a replay compares
/// them with.
#[derive(Default)]
struct EmitWeaveChecks {
    /// The ROM inside an archive or disc input. A plain ROM has no checks here, since its
    /// own file is hashed when the weave is written.
    rom: RecipeRom,
    /// `algo=hex` tokens of the patched ROM before compression. Empty for a disc, which
    /// has no single result file to check.
    output: Vec<String>,
}

/// The warning for options a replay of the weave at `path` needs but the weave cannot hold.
pub(crate) fn unrecorded_weave_warning(path: &Path, options: &[&str]) -> String {
    format!(
        "the weave `{}` does not record {}; anyone who applies it must pass the same option(s) to get this result",
        path.display(),
        options.join(", ")
    )
}

impl CliApp {
    /// Patch handlers seek within and size the ROM, so a pipe or device input would read as empty
    /// or fail mid-apply. Returns the failure report for such an input.
    pub(super) fn unseekable_rom_input_failure(
        command: &str,
        input: &Path,
    ) -> Option<OperationReport> {
        let metadata = fs::metadata(input).ok()?;
        if metadata.is_file() || metadata.is_dir() {
            return None;
        }
        debug!(command, input = %input.display(), "rejected a non-regular ROM input");
        Some(OperationReport::failed(
            OperationFamily::Patch,
            None,
            "validate",
            format!(
                "{command} input `{}` is not a regular file; patches need a seekable ROM, so write the stream to a file first",
                input.display()
            ),
            None,
        ))
    }

    /// The failure for a ROM input that cannot be read in place or a local `--weave` that is
    /// not a readable file, or `None` when both are usable.
    fn patch_apply_input_failure(&self, args: &PatchApplyCommand) -> Option<OperationReport> {
        Self::unseekable_rom_input_failure("patch apply", &args.input).or_else(|| {
            let weave = args.bundle.as_deref().filter(|path| path.exists())?;
            self.require_readable_file(OperationFamily::Patch, None, weave, None)
        })
    }

    /// Answer `patch apply --dry-run`: the shared planner for weave and other indirect forms,
    /// else the resolved plain plan plus the copy `--msu1` would make beside its output.
    fn plan_or_preview_patch_apply(
        &self,
        args: PatchApplyCommand,
        msu1_pack: Option<super::msu1::Msu1Pack>,
    ) -> AppRunOutcome {
        let command = Commands::Patch(PatchCommands::Apply(Box::new(args.clone())));
        if let Some(outcome) = self.plan_dry_run(&command) {
            return outcome;
        }
        if let Some(outcome) = self.refuse_unwoven_apply_flags(&args) {
            return outcome;
        }
        let original_input = args.input.clone();
        if let Some(outcome) =
            self.validate_patch_apply_output_preflight(&args, None, &original_input, None)
        {
            return outcome;
        }
        let force = args.force;
        let msu1_sources = Self::msu1_source_paths(&args.msu1, msu1_pack.as_ref());
        let report = self.run_patch_apply_resolved(RunPatchApplyResolvedInputs {
            args,
            weave_resolution: None,
            original_input,
            local_weave: None,
            msu1_sources,
            products: &mut PatchApplyProducts::default(),
            emit_checks: None,
            emit_steps: None,
            applied_cheats: &mut Vec::new(),
            check_dir: None,
        });
        let report = Self::plan_msu1_pack_beside_output(report, msu1_pack, force);
        self.finish("patch-apply", report)
    }

    /// Refuse a cheat flag that a weave without cheats leaves unused. The argument parser refuses
    /// runs it can judge without reading a weave. Its exit code is the same.
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn refuse_unused_cheat_flag(
        &self,
        args: &PatchApplyCommand,
        weave_resolution: Option<&WeaveApplyResolution>,
    ) -> Option<AppRunOutcome> {
        let weave_has_cheats =
            weave_resolution.is_some_and(|resolution| !resolution.cheats.is_empty());
        let message = args.unused_cheat_flag(weave_has_cheats)?;
        debug!(message, "patch apply refused an unused cheat flag");
        let exit_code = 2;
        let mut report = OperationReport::failed(
            OperationFamily::Patch,
            None,
            "validate",
            message.to_string(),
            None,
        );
        report.details = Some(json!({
            "error": {
                "code": "cli.invalid_arguments",
                "message": message,
                "exit_code": exit_code,
            },
        }));
        Some(AppRunOutcome {
            exit_code,
            ..self.finish("patch-apply", report)
        })
    }

    /// Refuse a planned `--select` that neither the ROM nor a patch archive can use.
    pub(super) fn plan_patch_apply_select(&self, args: &PatchApplyCommand) -> Result<()> {
        let selection = SelectFlag {
            flag: "--select",
            select: &args.select,
            no_extract: args.no_extract,
        };
        // A `.dcp` is itself a ZIP, but its apply opens no archive to pick from.
        if let Some(dcp) = args.patches.iter().find(|patch| Self::is_dcp_patch(patch)) {
            return Self::refuse_unused_select(&selection, dcp, 0);
        }
        self.plan_patch_select(&selection, &args.input, &args.patches, &args.patch_select)
    }

    /// [`Self::plan_select`] for a ROM and the patches without a `--patch-select` of their own.
    pub(super) fn plan_patch_select(
        &self,
        selection: &SelectFlag<'_>,
        input: &Path,
        patches: &[PathBuf],
        patch_select: &[String],
    ) -> Result<()> {
        let sources = std::iter::once(input)
            .chain(
                patches
                    .iter()
                    .enumerate()
                    .filter(|(index, _)| patch_select.get(*index).is_none_or(String::is_empty))
                    .map(|(_, patch)| patch.as_path()),
            )
            .collect::<Vec<_>>();
        self.plan_select(selection, &sources, false)
    }

    pub(super) fn run_patch_apply(&self, args: PatchApplyCommand) -> AppRunOutcome {
        if args.input == Path::new("-") {
            let report = OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "patch apply does not read from stdin; pass a file path".to_string(),
                None,
            )
            .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS);
            return self.finish("patch-apply", report);
        }
        if let Some(report) = self.patch_apply_input_failure(&args) {
            return self.finish("patch-apply", report);
        }
        let mut args = args;
        let msu1_pack = match Self::read_apply_msu1_pack(&args.msu1) {
            Ok(pack) => pack,
            Err(error) => {
                let report = OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    None,
                );
                return self.finish("patch-apply", report);
            }
        };
        if args.dry_run {
            return self.plan_or_preview_patch_apply(args, msu1_pack);
        }
        let rom_filter = args.rom_filter();
        let patch_filter = args.patch_filter();
        trace!(
            input = %args.input.display(),
            selections = args.select.len(),
            target = ?args.target,
            rom_filter,
            patch_filter,
            patch_count = args.patches.len(),
            output = ?args.output,
            weave = ?args.bundle,
            with_patches = args.with_patches.len(),
            without_patches = args.without_patches.len(),
            no_extract = args.no_extract,
            no_ignore = args.no_ignore,
            no_compress = args.no_compress,
            compress_format = ?args.compress_format,
            compress_codec = ?args.compress_codec,
            compress_level = ?args.compress_level,
            assume_in = args.assume_in.len(),
            expect_in = args.expect_in.len(),
            patch_header = ?args.patch_header,
            output_header = ?args.output_header,
            repair_checksum = args.repair_checksum,
            n64_byte_order = ?args.n64_byte_order,
            ignore_checksum_validation = args.ignore_checksum_validation,
            expect_out = args.expect_out.len(),
            code_count = args.codes.len(),
            cheat_record_count = args.cheat_records.len(),
            code_system = ?args.code_system,
            code_kind = %args.code_kind,
            threads = %args.threads,
            "starting patch-apply command"
        );
        // The weave context owns the temp namespace for weave-extracted
        // archive members, so it must outlive the whole apply.
        let original_input = args.input.clone();
        let local_weave = args.bundle.as_ref().filter(|path| path.exists()).cloned();
        let weave_context = self.context(args.threads);
        let mut weave_resolution = match self.resolve_weave_apply(&mut args, &weave_context) {
            Ok(resolution) => resolution,
            Err(error) => {
                let thread_execution = weave_context.single_thread_execution();
                return self.finish(
                    "patch-apply",
                    OperationReport::failed_with_error(
                        OperationFamily::Patch,
                        None,
                        "validate",
                        error,
                        thread_execution,
                    ),
                );
            }
        };
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(outcome) = self.refuse_unused_cheat_flag(&args, weave_resolution.as_ref()) {
            return outcome;
        }
        // Emission and overwrite guards MUST retain the supplied archive after DCP extraction.
        let original_patches = args.patches.clone();
        let zipped_dcp_temp_paths = self.unwrap_zipped_dcp_patch(&mut args, &weave_context);
        if let Some(outcome) = self.validate_patch_apply_output_preflight(
            &args,
            weave_resolution.as_ref(),
            &original_input,
            local_weave.as_deref(),
        ) {
            Self::cleanup_temp_paths(&zipped_dcp_temp_paths);
            return outcome;
        }
        let msu1_pack = msu1_pack.or_else(|| {
            weave_resolution
                .as_mut()
                .and_then(|weave| weave.msu1.take())
        });
        // Positions without their own `--patch-basis` follow the shared rule, which a
        // weave may supply.
        let shared_patch_basis = weave_resolution
            .as_ref()
            .map(|resolution| resolution.patch_basis)
            .unwrap_or(args.default_patch_basis.unwrap_or(PatchBasisMode::Auto));
        args.inherit_shared_patch_basis(shared_patch_basis);
        let emit_bundle = args.emit_bundle.clone();
        let recipe_rom_checks = args.recipe_rom_checks.clone();
        let force = args.force;
        let emit_sources = || {
            std::iter::once(&original_input)
                .chain(&local_weave)
                .chain(&original_patches)
        };
        let msu1_sources = Self::msu1_source_paths(&args.msu1, msu1_pack.as_ref());
        if let Err(error) =
            Self::ensure_emit_weave_destination(&args, emit_sources(), &msu1_sources)
        {
            Self::cleanup_temp_paths(&zipped_dcp_temp_paths);
            let report = OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "validate",
                error,
                weave_context.single_thread_execution(),
            );
            return self.finish("patch-apply", report);
        }
        let mut emit_steps = weave_resolution
            .as_ref()
            .map(|resolution| resolution.steps.clone())
            .unwrap_or_else(|| {
                prepare_direct_patch_step_selectors(
                    args.patch_input.clone(),
                    args.patch_target.clone(),
                    args.patch_id.clone(),
                    args.patches.len(),
                )
                .steps
            });
        emit_steps.resize_with(args.patches.len(), PatchApplyStepMetadata::default);
        emit_steps.truncate(args.patches.len());
        for (index, step) in emit_steps.iter_mut().enumerate() {
            step.emit_header = args.patch_header.get(index).copied();
            step.emit_basis = args.patch_basis.get(index).copied();
        }
        let mut emit_inputs = emit_bundle.as_ref().map(|_| EmitWeaveInputs {
            force,
            input: args.input.clone(),
            patches: original_patches.clone(),
            steps: emit_steps,
            default_basis: shared_patch_basis,
            output: args.output.clone(),
            output_header: args.output_header,
            checks: Ok(EmitWeaveChecks::default()),
            unrecorded: args.unrecorded_weave_options(),
            threads: args.threads,
            cheats: Vec::new(),
        });
        let mut products = PatchApplyProducts::default();
        let mut emit_checks = Ok(EmitWeaveChecks::default());
        let mut applied_cheats = Vec::new();
        let weave_warnings = weave_resolution
            .as_ref()
            .map(|resolution| resolution.warnings.clone())
            .unwrap_or_default();
        let mut report = if args.patches.iter().any(|patch| Self::is_dcp_patch(patch)) {
            let mut sources = vec![original_input];
            sources.extend(local_weave);
            sources.extend(msu1_sources);
            let patch = original_patches.first().unwrap_or(&args.input);
            match Self::refuse_unused_dcp_select(&args, patch, !zipped_dcp_temp_paths.is_empty()) {
                Ok(()) => {
                    sources.extend(original_patches);
                    self.run_dcp_apply(args, weave_resolution.as_ref(), &sources)
                }
                Err(error) => OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    weave_context.single_thread_execution(),
                ),
            }
        } else {
            self.run_patch_apply_resolved(RunPatchApplyResolvedInputs {
                args,
                weave_resolution,
                original_input,
                local_weave,
                msu1_sources,
                products: &mut products,
                emit_checks: (emit_bundle.is_some() || recipe_rom_checks.is_some())
                    .then_some(&mut emit_checks),
                emit_steps: emit_inputs.as_mut().map(|inputs| &mut inputs.steps),
                applied_cheats: &mut applied_cheats,
                check_dir: None,
            })
        };
        Self::cleanup_temp_paths(&zipped_dcp_temp_paths);
        Self::append_report_warnings(&mut report, weave_warnings);
        // A failed sidecar MUST preserve the completed ROM and report its warning
        // before the terminal result is emitted.
        Self::keep_finished_outputs(&report, products.output.as_deref());
        report =
            self.copy_msu1_pack_beside_output(report, msu1_pack, products.output.as_deref(), force);
        if report.status == OperationStatus::Succeeded {
            if let (Some(emit_path), Some(mut inputs)) = (emit_bundle, emit_inputs) {
                inputs.output = products.output.or(inputs.output);
                inputs.checks = emit_checks;
                inputs.cheats = applied_cheats;
                report = self.append_emitted_weave(report, emit_path, inputs);
            } else if let Some(slot) = recipe_rom_checks {
                // The slot is new for each TUI run and only this line fills it.
                let _ = slot.set(
                    emit_checks
                        .map(|checks| checks.rom)
                        .map_err(|error| error.to_string()),
                );
            }
        }
        self.finish("patch-apply", report)
    }

    /// Takes the outputs of a successful apply off the Ctrl-C cleanup list, so a cancel in a
    /// later step keeps them.
    fn keep_finished_outputs(report: &OperationReport, final_output: Option<&Path>) {
        if report.status != OperationStatus::Succeeded {
            return;
        }
        let emitted = Self::emitted_file_detail_paths(report.details.as_ref());
        for path in emitted.iter().map(PathBuf::as_path).chain(final_output) {
            rom_weaver_core::complete_in_progress_output(path);
        }
    }

    /// Writes the `--emit-weave` file of a finished apply and reports it. A failure keeps
    /// the ROM and adds a warning.
    fn append_emitted_weave(
        &self,
        mut report: OperationReport,
        emit_path: PathBuf,
        mut inputs: EmitWeaveInputs,
    ) -> OperationReport {
        let unrecorded = std::mem::take(&mut inputs.unrecorded);
        let written = Self::emitted_file_detail_paths(report.details.as_ref());
        match self.emit_apply_weave(&emit_path, &written, inputs) {
            Ok(result) => {
                Self::append_report_warnings(&mut report, result.warnings);
                if !unrecorded.is_empty() {
                    Self::append_report_warnings(
                        &mut report,
                        [unrecorded_weave_warning(&emit_path, &unrecorded)],
                    );
                }
                let mut paths = Self::emitted_file_detail_paths(report.details.as_ref());
                paths.push(emit_path);
                report = Self::attach_emitted_files_details(report, paths, None);
            }
            Err(error) => {
                tracing::debug!(
                    %error,
                    weave = %emit_path.display(),
                    "apply succeeded but --emit-weave failed",
                );
                Self::append_report_warnings(
                    &mut report,
                    [format!(
                        "apply succeeded but --emit-weave `{}` failed: {error}",
                        emit_path.display()
                    )],
                );
            }
        }
        report
    }

    /// Check the `--emit-weave` path before any patching: it MUST NOT name a source or the
    /// output, and an existing file needs `--force`. Writes nothing.
    pub(super) fn ensure_emit_weave_destination<'a>(
        args: &PatchApplyCommand,
        sources: impl IntoIterator<Item = &'a PathBuf>,
        msu1_sources: &[PathBuf],
    ) -> Result<()> {
        let Some(emit_path) = args.emit_bundle.as_deref() else {
            return Ok(());
        };
        if emit_path.is_dir() {
            return Err(RomWeaverError::Validation(format!(
                "--emit-weave `{}` is a directory; choose a different path",
                emit_path.display()
            )));
        }
        if let Some(output) = args.output.as_deref()
            && super::weave_create::weave_create_outputs_alias_after_parent_checks(
                emit_path, output,
            )
        {
            return Err(RomWeaverError::usage(
                "--output and --emit-weave must name different files",
            ));
        }
        let patch_specs = sources
            .into_iter()
            .map(|path| WeaveCreatePatchSpec {
                path: path.clone(),
                ..WeaveCreatePatchSpec::default()
            })
            .collect::<Vec<_>>();
        let sources = WeaveCreateCommand {
            rom: Some(args.input.clone()),
            output: emit_path.to_path_buf(),
            output_is_emit_weave: true,
            msu1: msu1_sources.to_vec(),
            ..WeaveCreateCommand::default()
        };
        super::weave_create::ensure_weave_create_sources_preserved(&sources, &patch_specs)?;
        check_output_available(emit_path, args.force)
    }

    /// The files an apply MUST NOT replace for its MSU-1 pack: each `--msu1` path (an archive
    /// is extracted elsewhere, so only this names it) and the pack's own files.
    pub(super) fn msu1_source_paths(
        inputs: &[PathBuf],
        pack: Option<&super::msu1::Msu1Pack>,
    ) -> Vec<PathBuf> {
        let pack_files = pack
            .into_iter()
            .flat_map(|pack| pack.materialized_files())
            .map(|(path, _)| path.to_path_buf());
        inputs.iter().cloned().chain(pack_files).collect()
    }

    /// Write a weave describing a just-completed apply. Reuses
    /// `weave_create_inner`, so the emitted weave is byte-for-byte what
    /// `weave create` would write for the same inputs.
    fn emit_apply_weave(
        &self,
        emit_path: &Path,
        written: &[PathBuf],
        inputs: EmitWeaveInputs,
    ) -> Result<WeaveCreateResult> {
        // `--force` replaces an older weave, never a file that this run just wrote.
        if let Some(path) = written
            .iter()
            .chain(&inputs.output)
            .find(|path| paths_refer_to_same_file(path, emit_path))
        {
            return Err(RomWeaverError::Validation(format!(
                "this run wrote `{}`, so the weave needs another path",
                path.display()
            )));
        }
        if inputs.patches.is_empty() && inputs.cheats.is_empty() {
            return Err(RomWeaverError::usage(
                "--emit-weave needs at least one applied --patch or --cheat",
            ));
        }
        let context = self.context(inputs.threads);
        let patch_specs = inputs
            .patches
            .iter()
            .zip(&inputs.steps)
            .map(|(path, step)| WeaveCreatePatchSpec {
                path: path.clone(),
                id: step.id.clone(),
                input: step.input.clone(),
                target: step.target.clone(),
                header: step.emit_header,
                basis: step.emit_basis.and_then(PatchBasisMode::declared),
                ..WeaveCreatePatchSpec::default()
            })
            .collect();
        let checks = inputs.checks?;
        let output_name = inputs
            .output
            .as_deref()
            .filter(|path| path.is_file())
            .and_then(|path| path.file_name())
            .and_then(|name| name.to_str())
            .map(str::to_owned);
        let create = WeaveCreateCommand {
            default_patch_basis: Some(inputs.default_basis),
            rom: Some(inputs.input),
            output: emit_path.to_path_buf(),
            output_name,
            output_header: inputs.output_header,
            assume_in: checks.rom.checks,
            rom_member: checks.rom.member,
            output_check: checks.output,
            force: inputs.force,
            threading: ThreadArgs {
                threads: inputs.threads,
            },
            patch_specs,
            cheats: inputs.cheats,
            output_is_emit_weave: true,
            ..WeaveCreateCommand::default()
        };
        let result = self.weave_create_inner(&create, &context)?;
        trace!(weave = %emit_path.display(), "emitted weave from apply");
        Ok(result)
    }

    fn update_emit_weave_bases(
        emit_steps: Option<&mut Vec<PatchApplyStepMetadata>>,
        steps: &[PatchApplyStep],
    ) {
        let Some(emit_steps) = emit_steps else {
            return;
        };
        // A synthesized `--code` cheat patch runs after the user patches, so the
        // applied steps MAY outnumber the emitted patch list; its leading steps
        // still map one-to-one onto the emitted patches.
        if emit_steps.len() > steps.len() {
            return;
        }
        let Some(bases) = steps
            .iter()
            .map(|step| {
                step.metadata
                    .verification
                    .as_ref()
                    .and_then(|verification| verification.basis)
                    .map(|basis| match basis {
                        patch_plan::PatchInputBasis::Base => PatchBasisMode::Base,
                        patch_plan::PatchInputBasis::Previous => PatchBasisMode::Previous,
                    })
            })
            .collect::<Option<Vec<_>>>()
        else {
            return;
        };
        for (emit_step, basis) in emit_steps.iter_mut().zip(bases) {
            emit_step.emit_basis = Some(basis);
        }
    }
}

/// The state carried out of [`CliApp::run_patch_apply_loop`] when every patch
/// applied successfully: the last successful apply report and the formats
/// applied in order. The fully patched bytes live at the `staged_output` path
/// the caller passed in (the final apply step writes there).
struct PatchApplyLoopOutcome {
    report: OperationReport,
    applied_formats: Vec<&'static str>,
    disc_track_replacements: BTreeMap<PathBuf, PathBuf>,
}

struct PatchApplyBaseInputs<'a> {
    prepared: &'a Path,
    original: &'a Path,
    prepared_headerless: Option<bool>,
    prepared_n64_byte_order: Option<N64ByteOrder>,
    original_n64_byte_order: Option<N64ByteOrder>,
    /// Whether the first step reads these base bytes. A step that reads
    /// another ROM member or patch output MUST NOT be verified against them.
    first_step_reads_base: bool,
}

struct RunPatchApplyLoopInputs<'a> {
    steps: &'a [PatchApplyStep],
    apply_input: PathBuf,
    staged_output: &'a Path,
    /// The output the user named when `staged_output` is a raw scratch file that takes
    /// its file name; a failure creating it is blamed on this path.
    requested_output: Option<&'a Path>,
    plan_target_lanes: bool,
    shared_patch_basis: PatchBasisMode,
    rom_member_inputs: &'a BTreeMap<String, PathBuf>,
    generated_member_flags: AutoExtractResolutionFlags,
    disc: Option<&'a DiscContext>,
    header_state: &'a mut ChainHeaderState,
    n64_order: &'a mut Option<N64ByteOrderTransform>,
    probe_threads: &'a Option<ThreadExecution>,
    context: &'a OperationContext,
    temp_paths: &'a mut Vec<PathBuf>,
    cheat_records: &'a [CheatRecord],
    cheat_positions: &'a [usize],
    allow_cheat_conflicts: bool,
}

impl CliApp {
    /// Refuse a `--select` that a `.dcp` run leaves unused: only the lookup of a `.dcp` inside an
    /// archive reads it.
    fn refuse_unused_dcp_select(
        args: &PatchApplyCommand,
        patch: &Path,
        patch_was_zipped: bool,
    ) -> Result<()> {
        let used_select = patch_was_zipped && args.patch_select.iter().all(String::is_empty);
        let selection = SelectFlag {
            flag: "--select",
            select: &args.select,
            no_extract: args.no_extract,
        };
        Self::refuse_unused_select(&selection, patch, usize::from(used_select))
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl CliApp {
    /// Runs the weave of `args` as `patch apply` would, with every output inside `check_dir`.
    /// Returns the report and how many patches ran. Emits no terminal report.
    pub(super) fn check_weave_apply(
        &self,
        mut args: PatchApplyCommand,
        check_dir: PathBuf,
        context: &OperationContext,
    ) -> Result<WeaveCheck> {
        let original_input = args.input.clone();
        let local_weave = args.bundle.clone().filter(|path| path.exists());
        let mut weave = self.resolve_weave_apply(&mut args, context)?;
        let mut warnings = weave
            .as_ref()
            .map(|weave| weave.warnings.clone())
            .unwrap_or_default();
        if let Some(pack) = weave.as_mut().and_then(|weave| weave.msu1.take()) {
            // The run copies the pack last and turns a problem with it into a warning. The weave
            // may name no output, so the pack is planned beside the ROM's own name.
            let rom = check_dir
                .join(args.input.file_name().unwrap_or("rom".as_ref()))
                .with_extension("sfc");
            match super::msu1::plan_msu1_copy(&pack, Some(&rom), true) {
                Ok(plan) => warnings.extend(plan.warnings()),
                Err(error) => {
                    warnings.push(format!("the weave's MSU-1 pack cannot be copied: {error}"));
                }
            }
        }
        let first_patch = args.patches.first().cloned();
        let zipped_dcp_temp_paths = self.unwrap_zipped_dcp_patch(&mut args, context);
        args.inherit_shared_patch_basis(
            weave
                .as_ref()
                .map_or(PatchBasisMode::Auto, |weave| weave.patch_basis),
        );
        args.no_compress = true;
        let patch_count = args.patches.len();
        let mut products = PatchApplyProducts::default();
        let mut report = if args.patches.iter().any(|patch| Self::is_dcp_patch(patch)) {
            let patch = first_patch.as_ref().unwrap_or(&args.input);
            if let Err(error) =
                Self::refuse_unused_dcp_select(&args, patch, !zipped_dcp_temp_paths.is_empty())
            {
                Self::cleanup_temp_paths(&zipped_dcp_temp_paths);
                return Err(error);
            }
            products.formats.push("dcp");
            let extension = args.input.extension().unwrap_or_default();
            args.output = Some(check_dir.join("checked").with_extension(extension));
            self.run_dcp_apply(args, weave.as_ref(), &[original_input])
        } else {
            self.run_patch_apply_resolved(RunPatchApplyResolvedInputs {
                args,
                weave_resolution: weave,
                original_input,
                local_weave,
                msu1_sources: Vec::new(),
                products: &mut products,
                emit_checks: None,
                emit_steps: None,
                applied_cheats: &mut Vec::new(),
                check_dir: Some(check_dir),
            })
        };
        Self::cleanup_temp_paths(&zipped_dcp_temp_paths);
        Self::append_report_warnings(&mut report, warnings);
        Ok(WeaveCheck {
            report,
            patch_count,
            products,
        })
    }

    /// Runs `patch apply` on plain files: no weave lookup, no sidecars, and
    /// no terminal report.
    pub(super) fn run_plain_patch_apply(
        &self,
        args: PatchApplyCommand,
    ) -> (OperationReport, PatchApplyProducts) {
        let original_input = args.input.clone();
        let mut products = PatchApplyProducts::default();
        let report = self.run_patch_apply_resolved(RunPatchApplyResolvedInputs {
            args,
            weave_resolution: None,
            original_input,
            local_weave: None,
            msu1_sources: Vec::new(),
            products: &mut products,
            emit_checks: None,
            emit_steps: None,
            applied_cheats: &mut Vec::new(),
            check_dir: None,
        });
        (report, products)
    }
}

/// What a `patch apply` run produced beyond its report.
#[derive(Default)]
pub(super) struct PatchApplyProducts {
    /// The file a successful run wrote, whose extension can differ from the requested one.
    pub(super) output: Option<PathBuf>,
    /// Why the run chose a header basis or N64 byte order without proof, for notes that are not
    /// already `warning=` segments of the report label.
    pub(super) guess_notes: Vec<String>,
    /// The format of each applied patch, in order.
    pub(super) formats: Vec<&'static str>,
}

/// What [`CliApp::check_weave_apply`] ran.
#[cfg(not(target_arch = "wasm32"))]
pub(super) struct WeaveCheck {
    pub(super) report: OperationReport,
    pub(super) patch_count: usize,
    pub(super) products: PatchApplyProducts,
}

struct RunPatchApplyResolvedInputs<'a> {
    args: PatchApplyCommand,
    weave_resolution: Option<WeaveApplyResolution>,
    original_input: PathBuf,
    local_weave: Option<PathBuf>,
    /// From [`CliApp::msu1_source_paths`].
    msu1_sources: Vec<PathBuf>,
    products: &'a mut PatchApplyProducts,
    /// Filled with the checksums an emitted weave records. `None` skips the hashing.
    emit_checks: Option<&'a mut Result<EmitWeaveChecks>>,
    emit_steps: Option<&'a mut Vec<PatchApplyStepMetadata>>,
    applied_cheats: &'a mut Vec<WeaveCheatEntry>,
    /// Set by `patch validate`: the run writes its plain ROM in this folder, whatever output its
    /// weave names, for the caller to discard.
    check_dir: Option<PathBuf>,
}

#[cfg(test)]
#[path = "../tests/unit/patch_apply.rs"]
mod tests;
