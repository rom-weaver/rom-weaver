//! `rename`: give discs or an MSU-1 pack a new name, moving, copying, or hard linking them.

use std::path::{Path, PathBuf};

use super::display_text::display_text;
use super::relocate::{self, FileOp};
use super::*;
use rom_weaver_core::shorten_file_stem;

const RENAME_COMMAND: &str = "rename";

/// What a `rename` run does, decided before anything is written.
struct RenamePlan {
    ops: Vec<FileOp>,
    mode: TransferMode,
    /// Each old and new name.
    changes: Vec<(PathBuf, PathBuf)>,
    warnings: Vec<String>,
    /// The report's `msu1` or `playlist` details; `None` when discs get no playlist.
    details: Option<(&'static str, Value)>,
    /// Holds an archive's extracted files until they are copied.
    _pack: Option<msu1::Msu1Pack>,
}

/// The verb, its -ing form, and its past tense for `mode`.
fn mode_verbs(mode: TransferMode) -> (&'static str, &'static str, &'static str) {
    match mode {
        TransferMode::Move => ("rename", "renaming", "renamed"),
        TransferMode::Copy => ("copy", "copying", "copied"),
        TransferMode::Hardlink => ("hard link", "hard linking", "hard linked"),
    }
}

/// One `old -> new` line for each pair, each starting on its own line.
pub(super) fn change_lines(changes: impl IntoIterator<Item = (PathBuf, PathBuf)>) -> String {
    changes
        .into_iter()
        .map(|(old, new)| {
            // Escaped, so only the separators added here can break a line.
            let old = old.display().to_string();
            let new = new.display().to_string();
            format!("\n{} -> {}", display_text(&old), display_text(&new))
        })
        .collect()
}

pub(super) fn is_msu1_input(input: &Path) -> bool {
    let extension = input
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase);
    input.is_dir()
        || msu1::is_pack_archive(input)
        || matches!(extension.as_deref(), Some("msu" | "pcm"))
}

/// `--name`, else the `--rom` file name without its extension.
fn new_name(args: &RenameCommand) -> Result<String> {
    if let Some(name) = &args.name {
        return Ok(name.clone());
    }
    let rom = args
        .rom
        .as_deref()
        .ok_or_else(|| RomWeaverError::usage("pass --rom or --name to say what to rename to"))?;
    Ok(msu1::Msu1Target::beside_rom(rom)?.name)
}

/// The new name of an MSU-1 pack. Emulators look for the ROM's exact name, so only a typed name is
/// cleaned.
fn pack_name(args: &RenameCommand, suffix_bytes: usize) -> Result<String> {
    let name = new_name(args)?;
    if args.name.is_none() || name.contains(['/', '\\']) || matches!(name.trim(), "." | "..") {
        return Ok(name);
    }
    let cleaned = args.file_names.rule().clean(&name);
    if cleaned.is_empty() {
        return Err(playlist::unusable_name_error(&name));
    }
    Ok(shorten_file_stem(&cleaned, suffix_bytes).to_string())
}

/// A warning when an in-place rename leaves the pack away from its ROM.
fn pack_folder_warning(args: &RenameCommand, ops: &[FileOp]) -> Result<Option<String>> {
    let (None, Some(rom)) = (&args.output, &args.rom) else {
        return Ok(None);
    };
    let rom_folder = weave_apply::parent_dir(rom);
    let rom_key = playlist::absolute_normalized(&rom_folder)?;
    for op in ops {
        let folder = weave_apply::parent_dir(&op.target);
        if playlist::absolute_normalized(&folder)? != rom_key {
            return Ok(Some(format!(
                "the pack stays in `{}`, which is not the ROM's folder, so emulators will not find it; pass `-o {}` to put it beside the ROM",
                folder.display(),
                rom_folder.display()
            )));
        }
    }
    Ok(None)
}

fn plan_pack_rename(args: &RenameCommand, mode: TransferMode) -> Result<RenamePlan> {
    if args.playlist {
        return Err(RomWeaverError::Validation(
            "--playlist lists discs; an MSU-1 pack has none".to_string(),
        ));
    }
    if mode != TransferMode::Copy
        && let Some(archive) = args
            .input
            .iter()
            .find(|input| input.is_file() && msu1::is_pack_archive(input))
    {
        return Err(RomWeaverError::Validation(format!(
            "`{}` is an archive, whose files cannot be moved or hardlinked; pass --mode copy",
            archive.display()
        )));
    }
    let pack = msu1::read_pack(&args.input)?;
    let name = pack_name(args, pack.longest_suffix_bytes())?;
    let (plan, mut ops) = msu1::plan_pack_rename(&pack, &name, args.output.as_deref())?;
    relocate::check(&mut ops, mode, Some(args.force))?;
    let changes = plan
        .files
        .iter()
        .zip(&ops)
        .map(|(file, op)| (PathBuf::from(&file.source), op.target.clone()))
        .filter(|(old, new)| !playlist::is_same_path(old, new))
        .collect();
    let mut warnings = plan.warnings();
    warnings.extend(pack_folder_warning(args, &ops)?);
    Ok(RenamePlan {
        ops,
        mode,
        changes,
        warnings,
        details: Some(("msu1", json!(plan))),
        _pack: Some(pack),
    })
}

fn plan_disc_rename(args: &RenameCommand, mode: TransferMode) -> Result<RenamePlan> {
    let job = playlist::plan_rename_command(args, &new_name(args)?, mode)?;
    let changes = job.changes();
    let details = args
        .playlist
        .then(|| ("playlist", json!(job.dry_run_plan())));
    Ok(RenamePlan {
        ops: job.ops,
        mode,
        changes,
        warnings: Vec::new(),
        details,
        _pack: None,
    })
}

/// Refuse an input that is not part of a pack, which a pack rename would leave behind.
fn check_every_input_is_msu1(inputs: &[PathBuf]) -> Result<()> {
    match inputs.iter().find(|input| !is_msu1_input(input)) {
        Some(input) => Err(RomWeaverError::Validation(format!(
            "`{}` is not an MSU-1 pack file, so it would be left out; rename discs and MSU-1 packs in separate runs",
            input.display()
        ))),
        None => Ok(()),
    }
}

fn plan_rename(args: &RenameCommand) -> Result<RenamePlan> {
    let mode = args
        .mode
        .unwrap_or_else(|| TransferMode::default_for(args.output.is_some()));
    trace!(?mode, output = ?args.output, "planning a rename");
    if args.input.iter().any(|input| is_msu1_input(input)) {
        check_every_input_is_msu1(&args.input)?;
        plan_pack_rename(args, mode)
    } else {
        plan_disc_rename(args, mode)
    }
}

fn rename_list(changes: &[(PathBuf, PathBuf)]) -> Vec<Value> {
    changes
        .iter()
        .map(|(old, new)| {
            json!({ "from": old.display().to_string(), "to": new.display().to_string() })
        })
        .collect()
}

fn rename_failure(error: RomWeaverError) -> OperationReport {
    OperationReport::failed_with_error(OperationFamily::Command, None, RENAME_COMMAND, error, None)
}

impl CliApp {
    pub(super) fn run_rename(&self, args: RenameCommand) -> AppRunOutcome {
        let report = plan_rename(&args)
            .and_then(|plan| self.apply_rename(plan))
            .unwrap_or_else(rename_failure);
        self.finish(RENAME_COMMAND, report)
    }

    fn apply_rename(&self, plan: RenamePlan) -> Result<OperationReport> {
        let (_, doing, done) = mode_verbs(plan.mode);
        self.emit_running(
            OperationLabel {
                command: RENAME_COMMAND,
                family: OperationFamily::Command,
                format: None,
            },
            RENAME_COMMAND,
            format!("{doing} {} file(s)", plan.changes.len()),
            None,
            None,
        );
        let mut warnings = plan.warnings;
        warnings.extend(relocate::apply(
            &plan.ops,
            plan.mode,
            &|_, _| Ok(()),
            &relocate::NATIVE_FILE_CALLS,
        )?);
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            None,
            RENAME_COMMAND,
            format!("{done} {} file(s)", plan.changes.len()),
            Some(100.0),
            None,
        );
        let mut details = json!({ "rename": rename_list(&plan.changes) });
        if let Some((key, value)) = plan.details {
            details[key] = value;
        }
        report.details = Some(details);
        Self::append_report_warnings(&mut report, warnings);
        let written = plan.ops.iter().map(|op| op.target.clone()).collect();
        Ok(Self::attach_emitted_files_details(report, written, None))
    }

    pub(super) fn plan_rename_dry_run(&self, args: &RenameCommand) -> AppRunOutcome {
        match plan_rename(args) {
            Ok(plan) => {
                let details = plan
                    .details
                    .unwrap_or_else(|| ("rename", json!(rename_list(&plan.changes))));
                let lines = change_lines(plan.changes);
                let (verb, ..) = mode_verbs(plan.mode);
                self.plan_report(
                    RENAME_COMMAND,
                    OperationFamily::Command,
                    &format!("dry run: would {verb} these files; nothing written{lines}"),
                    dry_run::PlanReportOptions {
                        writes: plan
                            .ops
                            .iter()
                            .map(|op| op.target.display().to_string())
                            .collect(),
                        warnings: plan.warnings,
                        command_details: Some(details),
                        ..dry_run::PlanReportOptions::default()
                    },
                )
            }
            Err(error) => self.finish(RENAME_COMMAND, rename_failure(error)),
        }
    }
}
