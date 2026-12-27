//! `apply --tui`: a light `dialoguer` wizard that collects per-patch weave
//! metadata seeded from the apply args, then hands back a `weave create`
//! command. The apply itself still runs through the normal path; this only
//! authors the accompanying `rom-weaver-weave.json`.

use std::{
    fs, io,
    path::{Component, Path, PathBuf},
};

use dialoguer::{Confirm, Input};
use rom_weaver_app::{
    PatchApplyCommand, PatchBasisMode, ThreadArgs, WeaveCreateCommand, WeaveCreatePatchSpec,
};

/// The default weave file name written by the wizard.
const DEFAULT_WEAVE_NAME: &str = "rom-weaver-weave.json";

/// Walk each `--patch` collecting name/version/author/optional, plus an output
/// name, and build the `weave create` command that mirrors the apply. Prompts
/// draw on stderr (the caller has already confirmed a terminal). Returns a
/// human-readable message on error/cancel.
pub fn run_weave_tui(apply: &PatchApplyCommand) -> Result<WeaveCreateCommand, String> {
    if apply.patches.is_empty() {
        return Err(
            "--tui needs explicit --patch files (re-opening a weave input is not supported yet); pass --patch <file> ..."
                .to_string(),
        );
    }
    if apply.bundle.is_some() || crate::weave_apply::is_canonical_weave_input(&apply.input) {
        return Err("--tui cannot re-open a weave; rerun without --tui".to_string());
    }
    if !apply.codes.is_empty()
        || !apply.cheat_selection.cheats.is_empty()
        || !apply.cheat_records.is_empty()
    {
        return Err("--tui cannot record cheat settings; rerun without --tui".to_string());
    }
    if apply.emit_bundle.is_some() {
        return Err(format!(
            "--tui always writes `{DEFAULT_WEAVE_NAME}` in the current folder; drop --emit-weave, or rerun without --tui"
        ));
    }
    // A weave has no per-patch `auto`: leaving the basis out means the shared rule.
    if apply
        .default_patch_basis
        .is_some_and(|shared| shared != PatchBasisMode::Auto)
        && (0..apply.patch_basis.len())
            .any(|index| own_basis(apply, index) == Some(PatchBasisMode::Auto))
    {
        return Err(
            "--tui cannot record --patch-basis auto beside --default-patch-basis; rerun without --tui"
                .to_string(),
        );
    }
    if apply.repair_checksum {
        return Err("--tui cannot record --repair-checksum; rerun without --tui".to_string());
    }
    if apply
        .n64_byte_order
        .iter()
        .any(|mode| *mode != crate::PatchN64ByteOrderMode::Auto)
    {
        return Err("--tui cannot record --n64-byte-order; rerun without --tui".to_string());
    }
    let recipe = Path::new(DEFAULT_WEAVE_NAME);
    let recipe_identity = prospective_path(recipe, &mut 40);
    if recipe_identity.is_none() {
        return Err(format!(
            "--tui recipe destination cannot be resolved safely; repair `{DEFAULT_WEAVE_NAME}` or choose another working directory"
        ));
    }
    if let Some(path) = std::iter::once(&apply.input)
        .chain(&apply.patches)
        .chain(&apply.output)
        .find(|path| {
            rom_weaver_core::paths_refer_to_same_file(recipe, path)
                || matches!(
                    (recipe_identity.as_ref(), prospective_path(path, &mut 40)),
                    (Some(recipe), Some(path)) if recipe == &path
                )
        })
    {
        return Err(format!(
            "--tui recipe `{DEFAULT_WEAVE_NAME}` and `{}` resolve to the same file; choose a different --output path or working directory",
            path.display()
        ));
    }

    crate::render::write_stderr(format_args!(
        "Authoring rom-weaver-weave.json for {} patch(es) applied to {}\n",
        apply.patches.len(),
        crate::render::display_text(&apply.input.to_string_lossy())
    ));
    let unrecorded = apply.unrecorded_weave_options();
    if !unrecorded.is_empty() {
        crate::render::write_stderr(format_args!(
            "warning: the weave does not record {}; anyone who applies it must pass the same option(s) to get this result\n",
            unrecorded.join(", ")
        ));
    }

    let total = apply.patches.len();
    let mut patch_specs = Vec::with_capacity(total);
    for (index, path) in apply.patches.iter().enumerate() {
        let file = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("patch");
        let stem = path
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or(file);
        crate::render::write_stderr(format_args!(
            "\nPatch {}/{}  {}\n",
            index + 1,
            total,
            crate::render::display_text(file)
        ));
        let name: String = Input::new()
            .with_prompt("  name")
            .default(stem.to_owned())
            .interact_text()
            .map_err(|error| error.to_string())?;
        let version: String = Input::new()
            .with_prompt("  version")
            .allow_empty(true)
            .default(String::new())
            .interact_text()
            .map_err(|error| error.to_string())?;
        let author: String = Input::new()
            .with_prompt("  author")
            .allow_empty(true)
            .default(String::new())
            .interact_text()
            .map_err(|error| error.to_string())?;
        let optional = Confirm::new()
            .with_prompt("  optional (starts deselected)?")
            .default(false)
            .interact()
            .map_err(|error| error.to_string())?;
        patch_specs.push(WeaveCreatePatchSpec {
            path: path.clone(),
            name: non_empty(name),
            version: non_empty(version),
            author: non_empty(author),
            optional: optional.then_some(true),
            header: apply.patch_header.get(index).copied(),
            basis: own_basis(apply, index).and_then(PatchBasisMode::declared),
            input_checks: apply
                .patch_input_check
                .get(index)
                .cloned()
                .into_iter()
                .collect(),
            output_checks: apply
                .patch_output_check
                .get(index)
                .cloned()
                .into_iter()
                .collect(),
            ..WeaveCreatePatchSpec::default()
        });
    }

    let default_output = default_output_name(apply);
    let output_name: String = Input::new()
        .with_prompt("\nOutput file name")
        .allow_empty(true)
        .default(default_output)
        .interact_text()
        .map_err(|error| error.to_string())?;

    Ok(WeaveCreateCommand {
        rom: Some(apply.input.clone()),
        output: PathBuf::from(DEFAULT_WEAVE_NAME),
        output_name: non_empty(output_name),
        output_header: apply.output_header,
        output_check: apply.expect_out.clone(),
        default_patch_basis: apply.default_patch_basis,
        threading: ThreadArgs {
            threads: apply.threads,
        },
        force: apply.force,
        patch_specs,
        ..WeaveCreateCommand::default()
    })
}

/// The `--patch-basis` given for the patch at `index`, if any.
fn own_basis(apply: &PatchApplyCommand, index: usize) -> Option<PatchBasisMode> {
    (!apply.unbound_patch_basis.contains(&index))
        .then(|| apply.patch_basis.get(index).copied())
        .flatten()
}

/// The suggested output name: the `--output` file name, else the `<stem>-patched.<ext>` that
/// `patch apply` infers. Never the input's own name, which a replay beside the ROM would refuse.
fn default_output_name(apply: &PatchApplyCommand) -> String {
    let name_of = |path: &Path| {
        path.file_name()
            .and_then(|name| name.to_str())
            .map(str::to_owned)
    };
    if let Some(output) = &apply.output {
        return name_of(output).unwrap_or_default();
    }
    let Some(stem) = apply.input.file_stem().and_then(|stem| stem.to_str()) else {
        return String::new();
    };
    match apply
        .input
        .extension()
        .and_then(|extension| extension.to_str())
    {
        Some(extension) => format!("{stem}-patched.{extension}"),
        None => format!("{stem}-patched"),
    }
}

// Check physical paths after inferred names and compression extensions settle.
// Display/report paths MUST NOT be used: they can lose native filename bytes.
pub(crate) fn protect_recipe_paths(
    mut report: rom_weaver_core::OperationReport,
    paths: &[PathBuf],
) -> rom_weaver_core::OperationReport {
    use rom_weaver_core::{OperationStatus, RomWeaverErrorKind};

    if report.status != OperationStatus::Succeeded {
        return report;
    }
    let collision = paths.iter().find(|path| {
        rom_weaver_core::paths_refer_to_same_file(Path::new(DEFAULT_WEAVE_NAME), path)
    });
    if let Some(path) = collision {
        report.status = OperationStatus::Failed;
        report.label = format!(
            "patch apply succeeded, but the TUI recipe would overwrite `{}`; choose a different --output path or working directory; the patched output was kept",
            path.display()
        );
        report = report.with_error_kind(RomWeaverErrorKind::Validation);
    }
    report
}

fn non_empty(value: String) -> Option<String> {
    let trimmed = value.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

// Only missing paths MAY be resolved prospectively; other I/O errors MUST fail
// closed. One link-expansion budget is shared across the whole recursion: links
// may form cycles, and `..` re-resolves the same link, so depth alone is not
// enough to bound the work.
fn prospective_path(path: &Path, links_left: &mut u8) -> Option<PathBuf> {
    match fs::canonicalize(path) {
        Ok(canonical) => return Some(canonical),
        Err(error) if error.kind() != io::ErrorKind::NotFound => return None,
        Err(_) => {}
    }
    let absolute = std::path::absolute(path).ok()?;
    let mut resolved = PathBuf::new();
    for component in absolute.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                resolved.pop();
            }
            component => {
                resolved.push(component.as_os_str());
                match fs::canonicalize(&resolved) {
                    Ok(canonical) => resolved = canonical,
                    Err(error) if error.kind() != io::ErrorKind::NotFound => return None,
                    Err(_) => {
                        if let Ok(target) = fs::read_link(&resolved) {
                            *links_left = links_left.checked_sub(1)?;
                            let target = resolved.parent()?.join(target);
                            resolved = prospective_path(&target, links_left)?;
                        }
                    }
                }
            }
        }
    }
    Some(resolved)
}
