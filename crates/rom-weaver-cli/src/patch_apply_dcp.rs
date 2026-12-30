//! `patch apply` support for Universal Dreamcast Patcher (`.dcp`) patches.
//!
//! A `.dcp` rebuilds a GD-ROM data track's ISO9660 filesystem rather than patching bytes. It accepts
//! a disc sheet, reassembles the disc, and emits CHD by default or a sheet with `--no-compress`.
//! `--no-compress` with a non-sheet output writes only the rebuilt data track, which the browser
//! swaps into the disc it already holds.

use std::fs::{self, File};
use std::io::{BufReader, BufWriter};

use crate::dcp::rebuild_track_to_writer;
use crate::gdrom::{GD_HIGH_DENSITY_START_LBA, GdRomFs, IsoTimestamp};

use super::patch_apply::warn_on_rom_name_mismatch;
use super::weave_apply::WeaveApplyResolution;
use super::*;
use crate::patch_apply::flag_conflict_report;

struct CompressDcpDiscInputs<'a> {
    output: &'a Path,
    extension_source: &'a Path,
    sheet: &'a Path,
    overrides: &'a [CreateInputOverride],
    compression_options: &'a PatchApplyCompressionOptions,
    context: &'a OperationContext,
    label: &'a mut String,
    single: Option<ThreadExecution>,
    force: bool,
}

/// `--no-compress` to a path that is not a `.cue`/`.gdi` writes only the
/// rebuilt data track there instead of the whole disc beside a sheet.
fn dcp_writes_track_only(
    output: &Path,
    compression_options: &PatchApplyCompressionOptions,
) -> bool {
    !compression_options.enabled && detect_disc_sheet(output).is_none()
}

/// The flags a `.dcp` apply refuses, for the run and the dry run.
pub(super) fn dcp_flag_conflict(args: &PatchApplyCommand) -> Option<&'static str> {
    // A `.dcp` rebuilds the whole data track, so the byte-level header /
    // checksum transforms and chaining do not apply.
    if args.patches.len() != 1 {
        return Some("a .dcp patch must be applied on its own (no patch chaining)");
    }
    // Per-patch checks are comma-separated and a blank value means "none".
    let has_declared_check = |checks: &[String]| {
        checks
            .iter()
            .any(|check| check.split(',').any(|token| !token.trim().is_empty()))
    };
    if !args.expect_in.is_empty()
        || !args.expect_out.is_empty()
        || has_declared_check(&args.patch_input_check)
        || has_declared_check(&args.patch_output_check)
    {
        return Some(
            "a .dcp patch cannot be combined with --expect-in, --expect-out, --patch-input-check, or --patch-output-check; checksum guards are unsupported for rebuilt GD-ROM filesystems",
        );
    }
    if args.patch_header.contains(&PatchApplyHeaderMode::Strip)
        || args.output_header.is_some()
        || args.repair_checksum
        || args
            .n64_byte_order
            .iter()
            .any(|mode| mode.target().is_some())
    {
        return Some(
            "a .dcp patch cannot be combined with --patch-header strip, --output-header, --repair-checksum, or --n64-byte-order",
        );
    }
    // A `.dcp` rebuilds the GD-ROM filesystem rather than patching ROM bytes,
    // and it auto-selects the high-density data track. Cheats (which patch
    // byte offsets) and an explicit `--target` track have no effect here, so
    // reject them instead of silently dropping them.
    if !args.codes.is_empty() {
        return Some(
            "a .dcp patch cannot be combined with --code; cheats patch ROM byte offsets, not a rebuilt GD-ROM filesystem",
        );
    }
    if !args.cheat_records.is_empty() || !args.cheat_selection.cheats.is_empty() {
        return Some(
            "a .dcp patch cannot be combined with --cheat or other database cheats; cheats patch ROM byte offsets, not a rebuilt GD-ROM filesystem",
        );
    }
    args.target.is_some().then_some("a .dcp patch ignores --target; the GD-ROM high-density data track is selected automatically")
}

impl CliApp {
    /// Fails a `.dcp` apply whose output format cannot store its disc sheet, for the run and the dry run.
    pub(super) fn plan_dcp_compression_input(&self, args: &PatchApplyCommand) -> Result<()> {
        let is_dcp = args.patches.iter().any(|patch| Self::is_dcp_patch(patch));
        if !is_dcp {
            return Ok(());
        }
        let options = Self::parse_patch_apply_compression_options(
            args.no_compress,
            args.compress_format.clone(),
            args.compress_codec.clone(),
            args.compress_level,
        )?;
        let Some(output) = args.output.as_deref() else {
            return Ok(());
        };
        // An archive input shows its disc sheet only once it is extracted.
        if detect_disc_sheet(&args.input).is_none() {
            return Ok(());
        }
        self.plan_patch_apply_compression(output, &args.input, &options, Some(&args.input))
            .map(|_plan| ())
    }

    /// Run `patch apply` for a `.dcp` patch. Invoked from
    /// [`Self::run_patch_apply`] when the patch list is a single `.dcp`.
    pub(super) fn run_dcp_apply(
        &self,
        args: PatchApplyCommand,
        weave_resolution: Option<&WeaveApplyResolution>,
        additional_sources: &[PathBuf],
    ) -> OperationReport {
        let context = self.context(args.threads);
        let single = context.single_thread_execution();
        let fail = |stage: &str, message: String| {
            OperationReport::failed(OperationFamily::Patch, None, stage, message, single.clone())
        };
        let fail_error = |stage: &str, error: RomWeaverError| {
            OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                single.clone(),
            )
        };

        if let Some(message) = dcp_flag_conflict(&args) {
            return flag_conflict_report(message, single.clone());
        }
        // Optional weave cheats are skipped like the other patch formats do;
        // a required one cannot be baked into a rebuilt GD-ROM filesystem.
        #[cfg(not(target_arch = "wasm32"))]
        let mut skipped_weave_cheats = Vec::new();
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(resolution) = weave_resolution {
            let required = resolution
                .cheats
                .iter()
                .filter(|entry| !entry.optional)
                .map(|entry| entry.id.as_str())
                .collect::<Vec<_>>();
            if !required.is_empty() {
                let weave = args.bundle.as_ref().map_or_else(
                    || "the weave".to_string(),
                    |path| format!("weave {}", path.display()),
                );
                return fail(
                    "validate",
                    format!(
                        "a .dcp patch cannot be combined with the required cheat(s) in {weave}: {}; cheats patch ROM byte offsets, not a rebuilt GD-ROM filesystem. Pass --without-cheats to apply the weave without its cheats, or mark them optional",
                        required.join(", ")
                    ),
                );
            }
            skipped_weave_cheats = resolution
                .cheats
                .iter()
                .enumerate()
                .map(|(index, entry)| crate::weave_cheats::SkippedWeaveCheat {
                    index,
                    id: entry.id.clone(),
                    reason: "a .dcp patch rebuilds a GD-ROM filesystem and cannot apply cheats"
                        .to_string(),
                })
                .collect::<Vec<_>>();
        }
        let dcp_path = args.patches[0].clone();
        if let Some(report) =
            self.require_readable_file(OperationFamily::Patch, None, &args.input, single.clone())
        {
            return report;
        }
        if let Some(report) =
            self.require_readable_file(OperationFamily::Patch, None, &dcp_path, single.clone())
        {
            return report;
        }

        let compression_options = match Self::parse_patch_apply_compression_options(
            args.no_compress,
            args.compress_format.clone(),
            args.compress_codec.clone(),
            args.compress_level,
        ) {
            Ok(options) => options,
            Err(error) => return fail_error("validate", error),
        };
        // Both run before the disc is read, so the dry run and the run refuse alike.
        if let Err(error) = self
            .validate_patch_apply_compression_plan(
                args.output
                    .as_deref()
                    .expect("output validated by run_patch_apply"),
                &args.input,
                &compression_options,
            )
            .and_then(|()| self.plan_dcp_compression_input(&args))
        {
            return fail_error("validate", error);
        }

        let disc = match self.build_dcp_disc_context(&args.input) {
            Ok(Some(disc)) => disc,
            Ok(None) => {
                return fail(
                    "validate",
                    "a .dcp patch requires a disc-sheet (.cue/.gdi) input".to_string(),
                );
            }
            Err(error) => return fail_error("prepare", error),
        };
        let mut sources = additional_sources.to_vec();
        sources.extend([args.input.clone(), dcp_path.clone()]);
        let output = args
            .output
            .as_deref()
            .expect("output validated by run_patch_apply");
        if compression_options.enabled {
            let plan = match self.resolve_patch_apply_compression_plan(
                output,
                &args.input,
                &compression_options,
            ) {
                Ok(plan) => plan,
                Err(error) => return fail_error("validate", error),
            };
            sources.extend(Self::disc_source_paths(&disc));
            if let Err(error) = Self::ensure_patch_output_preserves_sources(
                &plan.output_path,
                &sources,
                Some(plan.format.as_str()),
            ) {
                return fail_error("validate", error);
            }
        } else if dcp_writes_track_only(output, &compression_options) {
            sources.extend(Self::disc_source_paths(&disc));
            if let Err(error) = Self::ensure_patch_output_preserves_sources(output, &sources, None)
            {
                return fail_error("validate", error);
            }
        } else if let Err(error) =
            Self::validate_disc_output_destinations(&disc, output, &sources, args.force)
        {
            return fail_error("validate", error);
        }
        let expected_rom_name =
            weave_resolution.and_then(|resolution| resolution.expected_rom_name.as_deref());
        let name_warning = warn_on_rom_name_mismatch(expected_rom_name, &disc.target_file);

        let mut report = self.rebuild_and_emit_dcp(
            &args,
            &dcp_path,
            &disc,
            &compression_options,
            &context,
            single.clone(),
        );
        #[cfg(not(target_arch = "wasm32"))]
        if args.tui {
            let output_paths = if compression_options.enabled {
                match self.resolve_patch_apply_compression_plan(
                    output,
                    &args.input,
                    &compression_options,
                ) {
                    Ok(plan) => vec![plan.output_path],
                    Err(error) => return fail_error("validate", error),
                }
            } else if dcp_writes_track_only(output, &compression_options) {
                vec![output.to_path_buf()]
            } else {
                Self::disc_output_paths(&disc, output)
            };
            sources.extend(Self::disc_source_paths(&disc));
            sources.extend(output_paths);
            report = crate::interactive::protect_recipe_paths(report, &sources);
        }
        Self::append_report_warnings(&mut report, name_warning);
        #[cfg(not(target_arch = "wasm32"))]
        if report.status == OperationStatus::Succeeded && !skipped_weave_cheats.is_empty() {
            let skipped = skipped_weave_cheats
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join(", ");
            report.label = format!(
                "{}; skipped {} optional weave cheat(s): {skipped}",
                report.label,
                skipped_weave_cheats.len(),
            );
            Self::append_report_warnings(
                &mut report,
                [format!("skipped optional weave cheats: {skipped}")],
            );
        }
        report
    }

    /// Whether the rebuilt track can replace the source track in place.
    /// It must keep the source track's size, and the sheet must declare no other sector mode.
    fn dcp_track_replaces_in_place(
        disc: &super::patch_apply_disc::DiscContext,
        rebuilt_path: &Path,
    ) -> Result<bool> {
        let replacements = BTreeMap::from([(disc.target_file.clone(), rebuilt_path.to_path_buf())]);
        Ok(Self::disc_replacements_keep_track_sizes(&replacements)?
            && !disc.declares_non_raw_target()?)
    }

    /// Rebuild the data track from the `.dcp`, reassemble the disc, and emit it.
    fn rebuild_and_emit_dcp(
        &self,
        args: &PatchApplyCommand,
        dcp_path: &Path,
        disc: &super::patch_apply_disc::DiscContext,
        compression_options: &PatchApplyCompressionOptions,
        context: &OperationContext,
        single: Option<ThreadExecution>,
    ) -> OperationReport {
        let fail_error = |stage: &str, error: RomWeaverError| {
            OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                single.clone(),
            )
        };
        let fail_io = |stage: &str, error: std::io::Error| {
            OperationReport::failed(
                OperationFamily::Patch,
                None,
                stage,
                error.to_string(),
                single.clone(),
            )
            .with_error_kind(rom_weaver_core::RomWeaverErrorKind::Io)
        };
        let output = args
            .output
            .as_deref()
            .expect("output presence is validated by run_patch_apply");
        // The `.dcp` flow branches off before `run_patch_apply`'s overwrite
        // guard, so it checks its own output here.
        if let Err(error) = ensure_output_available(output, args.force) {
            return fail_error("validate", error);
        }

        self.emit_running(
            OperationLabel {
                command: "patch-apply",
                family: OperationFamily::Patch,
                format: Some("dcp"),
            },
            "apply",
            "rebuilding GD-ROM data track from .dcp".to_string(),
            Some(0.0),
            single.clone(),
        );

        // Rebuild the data track.
        let mut source = match File::open(&disc.target_file)
            .map_err(RomWeaverError::from)
            .and_then(|file| GdRomFs::open(BufReader::new(file), GD_HIGH_DENSITY_START_LBA))
        {
            Ok(fs) => fs,
            Err(error) => return fail_error("prepare", error),
        };
        let mut dcp_reader = match File::open(dcp_path) {
            Ok(file) => BufReader::new(file),
            Err(error) => return fail_io("prepare", error),
        };

        // Stream the rebuilt track straight to a temp file for staging (or to
        // the output when only the track is wanted, staged beside an existing
        // output so a failed rebuild leaves it intact) - the cooked image and
        // raw track are never fully held in memory.
        let track_only = dcp_writes_track_only(output, compression_options);
        let mut temp_paths: Vec<PathBuf> = Vec::new();
        let mut staged_output = None;
        let rebuilt_path = if track_only {
            let staged = match StagedOutput::new(output) {
                Ok(staged) => staged,
                Err(error) => return fail_error("prepare", error),
            };
            let path = staged.path().to_path_buf();
            staged_output = Some(staged);
            path
        } else {
            context
                .temp_paths()
                .next_path("dcp-rebuilt-track", Some("bin"))
        };
        trace!(
            rebuilt = %rebuilt_path.display(),
            track_only,
            target = %disc.target_name,
            "writing rebuilt GD-ROM data track"
        );
        if let Some(parent) = rebuilt_path.parent()
            && let Err(error) = fs::create_dir_all(parent)
        {
            return fail_io("apply", error);
        }
        let rebuilt = {
            let track_file = match File::create(&rebuilt_path) {
                Ok(file) => file,
                Err(error) => return fail_io("apply", error),
            };
            let mut sink = BufWriter::new(track_file);
            let summary = match rebuild_track_to_writer(
                &mut dcp_reader,
                &mut source,
                IsoTimestamp::default(),
                &mut sink,
            ) {
                Ok(summary) => summary,
                Err(error) => {
                    Self::cleanup_temp_paths(std::slice::from_ref(&rebuilt_path));
                    return fail_error("apply", error);
                }
            };
            if let Err(error) = sink.flush() {
                Self::cleanup_temp_paths(std::slice::from_ref(&rebuilt_path));
                return fail_io("apply", error);
            }
            summary
        };
        if !track_only {
            temp_paths.push(rebuilt_path.clone());
        }

        let boot_note = if rebuilt.boot_sector_replaced {
            "; IP.BIN boot sector replaced"
        } else {
            ""
        };
        let mut label = format!(
            "rebuilt GD-ROM data track from .dcp ({} files){boot_note}",
            rebuilt.file_count
        );
        for warning in &disc.warnings {
            label = format!("{label}; {warning}");
        }

        // Compress reads untouched tracks from the source disc and redirects only the
        // rebuilt track. Staging is needed when the track changes size or the sheet
        // declares another sector mode.
        let report = if compression_options.enabled {
            let prepared =
                Self::dcp_track_replaces_in_place(disc, &rebuilt_path).and_then(|in_place| {
                    if in_place {
                        let track_override =
                            self.disc_target_track_override(disc, &rebuilt_path, &mut temp_paths)?;
                        Ok((disc.sheet_path().to_path_buf(), vec![track_override]))
                    } else {
                        let staged_sheet = self.stage_disc_directory(
                            disc,
                            &rebuilt_path,
                            context,
                            &mut temp_paths,
                        )?;
                        Ok((staged_sheet, Vec::new()))
                    }
                });
            let (sheet, overrides) = match prepared {
                Ok(prepared) => prepared,
                Err(error) => {
                    Self::cleanup_temp_paths(&temp_paths);
                    return fail_error("prepare", error);
                }
            };
            self.compress_dcp_disc(CompressDcpDiscInputs {
                output,
                extension_source: &args.input,
                sheet: &sheet,
                overrides: &overrides,
                compression_options,
                context,
                label: &mut label,
                single: single.clone(),
                force: args.force,
            })
        } else if track_only {
            if let Some(staged) = staged_output.take() {
                trace!(
                    staged = staged.is_staged(),
                    output = %output.display(),
                    "publishing rebuilt data track"
                );
                if let Err(error) = staged.commit() {
                    return fail_error("apply", error);
                }
            }
            label = format!(
                "{label}; wrote rebuilt data track `{}` to `{}`",
                disc.target_name,
                output.display()
            );
            let report = OperationReport::succeeded(
                OperationFamily::Patch,
                Some("dcp".to_string()),
                "apply",
                label,
                Some(100.0),
                single.clone(),
            );
            Self::attach_emitted_files_details(report, vec![output.to_path_buf()], None)
        } else {
            let staged_sheet =
                match self.stage_disc_directory(disc, &rebuilt_path, context, &mut temp_paths) {
                    Ok(path) => path,
                    Err(error) => {
                        Self::cleanup_temp_paths(&temp_paths);
                        return fail_error("prepare", error);
                    }
                };
            match self.write_disc_output(disc, &staged_sheet, output, args.force) {
                Ok(note) => {
                    label = format!("{label}; {note}");
                    let report = OperationReport::succeeded(
                        OperationFamily::Patch,
                        Some("dcp".to_string()),
                        "apply",
                        label,
                        Some(100.0),
                        single.clone(),
                    );
                    Self::attach_emitted_files_details(
                        report,
                        Self::disc_output_paths(disc, output),
                        None,
                    )
                }
                Err(error) => fail_error("compat", error),
            }
        };

        let mut report = report;
        Self::append_report_warnings(&mut report, disc.warnings.iter().cloned());
        if report.status == OperationStatus::Succeeded {
            // Name the rebuilt track so a host holding the disc (the browser)
            // can swap it in without re-running the CLI's track selection.
            let mut details = operation_report_details(&mut report);
            details.insert(
                "dcp_data_track".to_string(),
                json!({
                    "name": disc.target_name,
                    "path": disc.target_file.to_string_lossy(),
                }),
            );
            report.details = Some(Value::Object(details));
        }
        Self::cleanup_temp_paths(&temp_paths);
        report
    }

    /// Compress the staged disc to the requested container (CHD by default).
    fn compress_dcp_disc(&self, inputs: CompressDcpDiscInputs<'_>) -> OperationReport {
        let CompressDcpDiscInputs {
            output,
            extension_source,
            sheet,
            overrides,
            compression_options,
            context,
            label,
            single,
            force,
        } = inputs;
        let fail = |stage: &str, message: String| {
            OperationReport::failed(OperationFamily::Patch, None, stage, message, single.clone())
        };
        let fail_error = |stage: &str, error: RomWeaverError| {
            OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                single.clone(),
            )
        };
        let plan = match self.resolve_patch_apply_compression_plan(
            output,
            extension_source,
            compression_options,
        ) {
            Ok(plan) => plan,
            Err(error) => return fail_error("compress", error),
        };
        // The early guard checked the path the user named; an appended
        // container extension makes the real output a different file.
        if plan.extension_appended
            && let Err(error) = ensure_output_available(&plan.output_path, force)
        {
            return fail_error("compress", error);
        }
        let mut plan = plan;
        plan.overwrite = force;
        let running_label = format!(
            "compressing rebuilt disc as {} (codec={})",
            plan.format,
            plan.codec.as_deref().unwrap_or("default")
        );
        let (compress_report, codec_label) = match self.run_patch_apply_compression(
            "patch-apply",
            &plan,
            vec![sheet.to_path_buf()],
            overrides,
            running_label,
            context,
        ) {
            Ok(result) => result,
            Err(error) => return fail_error("compress", error),
        };
        if compress_report.status != OperationStatus::Succeeded {
            let error_kind = compress_report.resolved_error_kind();
            let mut failure = fail(
                "compress",
                format!("rebuilt disc compression failed: {}", compress_report.label),
            );
            if let Some(error_kind) = error_kind {
                failure = failure.with_error_kind(error_kind);
            }
            return failure;
        }
        *label = format!(
            "{label}; rebuilt disc compressed as {} (codec={codec_label}, path=`{}`)",
            plan.format,
            plan.output_path.display()
        );
        let mut report = OperationReport::succeeded(
            OperationFamily::Patch,
            Some(plan.format.clone()),
            "compress",
            label.clone(),
            Some(100.0),
            compress_report.thread_execution,
        );
        Self::append_report_warnings(&mut report, plan.warning);
        Self::attach_emitted_files_details(report, vec![plan.output_path], Some("archive"))
    }
}

#[cfg(test)]
#[path = "../tests/unit/patch_apply_dcp.rs"]
mod tests;
