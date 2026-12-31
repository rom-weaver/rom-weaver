use std::{
    collections::HashSet,
    ffi::OsStr,
    fs, io,
    path::{Component, Path, PathBuf},
};

use rom_weaver_core::{ContainerCreateRequest, FileNameRule, Result, RomWeaverError};

#[derive(Clone, Debug)]
pub(crate) struct ArchiveInputEntry {
    pub(crate) source: PathBuf,
    pub(crate) archive_name: String,
    pub(crate) is_dir: bool,
}

/// Where the entry `name` goes inside the output folder, under names cleaned by `rule`. Refuses a
/// path that leaves that folder.
pub(crate) fn sanitize_archive_relative_path_from_str(
    name: &str,
    rule: Option<FileNameRule>,
) -> Result<PathBuf> {
    let mut normalized = name.replace('\\', "/");
    if let Some(rule) = rule {
        normalized = rule.clean_path(&normalized);
    }
    let path = Path::new(&normalized);
    sanitize_archive_relative_path(path)
}

fn has_drive(name: &OsStr) -> bool {
    matches!(
        Path::new(name).components().next(),
        Some(Component::Prefix(_))
    )
}

fn sanitize_archive_relative_path(path: &Path) -> Result<PathBuf> {
    let mut sanitized = PathBuf::new();
    for component in path.components() {
        match component {
            // On Windows, pushing `C:x` would drop the folders before it.
            Component::Normal(value) if !has_drive(value) => sanitized.push(value),
            Component::CurDir => {}
            Component::Normal(_)
            | Component::Prefix(_)
            | Component::RootDir
            | Component::ParentDir => {
                return Err(RomWeaverError::Validation(format!(
                    "archive entry path is not safe for extraction: `{}`",
                    path.display()
                )));
            }
        }
    }
    if sanitized.as_os_str().is_empty() {
        return Err(RomWeaverError::Validation(format!(
            "archive entry path is empty: `{}`",
            path.display()
        )));
    }
    Ok(sanitized)
}

fn archive_path_to_name(path: &Path) -> Result<String> {
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(value) => parts.push(value.to_string_lossy().to_string()),
            Component::CurDir => {}
            Component::Prefix(_) | Component::RootDir | Component::ParentDir => {
                return Err(RomWeaverError::Validation(format!(
                    "path cannot be represented inside archive: `{}`",
                    path.display()
                )));
            }
        }
    }
    if parts.is_empty() {
        return Err(RomWeaverError::Validation(format!(
            "path cannot be represented inside archive: `{}`",
            path.display()
        )));
    }
    Ok(parts.join("/"))
}

pub(crate) fn collect_archive_inputs(inputs: &[PathBuf]) -> Result<Vec<ArchiveInputEntry>> {
    if inputs.is_empty() {
        return Err(RomWeaverError::Validation(
            "at least one input path is required".into(),
        ));
    }

    let mut entries = Vec::new();
    for input in inputs {
        let root = input.parent().unwrap_or_else(|| Path::new(""));
        collect_archive_inputs_from_path(input, root, &mut entries)?;
    }
    Ok(entries)
}

/// The entries a zip or 7z create packs from `request`: the `--entry-name` names when given,
/// else each input under its own name. Shared by `create` and `validate_create`.
pub(crate) fn collect_create_entries(
    request: &ContainerCreateRequest,
) -> Result<Vec<ArchiveInputEntry>> {
    match request.archive_names.as_deref() {
        Some(names) => collect_named_archive_inputs(&request.inputs, names),
        None => collect_archive_inputs(&request.inputs),
    }
}

pub(crate) fn collect_named_archive_inputs(
    inputs: &[PathBuf],
    names: &[String],
) -> Result<Vec<ArchiveInputEntry>> {
    if inputs.is_empty() || inputs.len() != names.len() {
        return Err(RomWeaverError::Validation(
            "named archive inputs require one safe name per input".into(),
        ));
    }
    let mut seen = HashSet::new();
    inputs
        .iter()
        .zip(names)
        .map(|(source, name)| {
            if !fs::metadata(source)?.is_file() {
                return Err(RomWeaverError::Validation(format!(
                    "named archive input is not a file: `{}`",
                    source.display()
                )));
            }
            let archive_name =
                archive_path_to_name(&sanitize_archive_relative_path_from_str(name, None)?)?;
            if !seen.insert(archive_name.clone()) {
                return Err(RomWeaverError::Validation(format!(
                    "duplicate archive entry name: `{archive_name}`"
                )));
            }
            Ok(ArchiveInputEntry {
                source: source.clone(),
                archive_name,
                is_dir: false,
            })
        })
        .collect()
}

pub(crate) fn sum_input_file_bytes(entries: &[ArchiveInputEntry]) -> u64 {
    let mut total = 0u64;
    for entry in entries {
        if !entry.is_dir
            && let Ok(metadata) = fs::metadata(&entry.source)
        {
            total = total.saturating_add(metadata.len());
        }
    }
    total
}

fn collect_archive_inputs_from_path(
    source: &Path,
    root: &Path,
    entries: &mut Vec<ArchiveInputEntry>,
) -> Result<()> {
    let metadata = fs::metadata(source)?;
    let relative = source.strip_prefix(root).map_err(|_| {
        RomWeaverError::Validation(format!(
            "failed to derive archive entry name from input `{}`",
            source.display()
        ))
    })?;
    let archive_name = archive_path_to_name(relative)?;

    if metadata.is_dir() {
        entries.push(ArchiveInputEntry {
            source: source.to_path_buf(),
            archive_name,
            is_dir: true,
        });

        let mut children = fs::read_dir(source)?.collect::<io::Result<Vec<_>>>()?;
        children.sort_by_key(|left| left.path());
        for child in children {
            let file_type = child.file_type()?;
            if file_type.is_dir() || file_type.is_file() {
                collect_archive_inputs_from_path(&child.path(), root, entries)?;
            }
        }
    } else if metadata.is_file() {
        entries.push(ArchiveInputEntry {
            source: source.to_path_buf(),
            archive_name,
            is_dir: false,
        });
    } else {
        return Err(RomWeaverError::Validation(format!(
            "unsupported input type for archive creation: `{}`",
            source.display()
        )));
    }

    Ok(())
}

#[cfg(test)]
#[path = "../tests/unit/archive_entries.rs"]
mod tests;
