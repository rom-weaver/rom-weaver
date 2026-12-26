use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path};

use rom_weaver_containers::libarchive::{
    RegularArchiveProbeFormat, SelectedRegularArchiveEntry, list_regular_archive_entries,
    list_regular_archive_file_entries, probe_regular_archive_format,
    visit_selected_regular_archive_entries,
};
use rom_weaver_core::{TempPathAllocator, copy_cancelable, process_cancellation_token};

use super::{
    DATA_EXTENSION, IoOp, IoResultExt, PackFile, Result, RomWeaverError, fs, parse_track_name,
    stem_with_extension,
};

const ZIP_FORMAT: &str = "zip";

pub(crate) fn is_pack_archive(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extension.eq_ignore_ascii_case(ZIP_FORMAT) || extension.eq_ignore_ascii_case("msu1")
        })
}

fn check_entry_path(name: &str) -> Result<()> {
    let normalized = name.replace('\\', "/");
    let path = Path::new(&normalized);
    let has_unsafe_component = path.components().any(|component| {
        matches!(
            component,
            Component::Prefix(_) | Component::RootDir | Component::ParentDir
        )
    });
    if has_unsafe_component || name.chars().any(|ch| ch == ':' || ch.is_control()) {
        return Err(RomWeaverError::Validation(format!(
            "unsafe entry path: `{name}`"
        )));
    }
    Ok(())
}

pub(super) fn stage_archive(
    archive: &Path,
    temporary: &TempPathAllocator,
) -> Result<Vec<PackFile>> {
    stage_zip(archive, temporary).map_err(|error| match error {
        RomWeaverError::Cancelled => RomWeaverError::Cancelled,
        other => other.with_context(format!("MSU-1 pack archive `{}`", archive.display()), None),
    })
}

fn stage_zip(archive: &Path, temporary: &TempPathAllocator) -> Result<Vec<PackFile>> {
    let token = process_cancellation_token();
    token.check()?;
    if !probe_regular_archive_format(archive, ZIP_FORMAT, RegularArchiveProbeFormat::Zip)? {
        return Err(RomWeaverError::Validation(
            "expected a ZIP-formatted MSU-1 pack".to_string(),
        ));
    }
    let mut paths = BTreeMap::new();
    let mut files = Vec::new();
    // Use the raw listing for path checks and the regular-file listing to exclude links.
    let entries = list_regular_archive_entries(archive, ZIP_FORMAT)?;
    let regular_files: BTreeSet<_> = list_regular_archive_file_entries(archive, ZIP_FORMAT)?
        .into_iter()
        .map(|entry| entry.index)
        .collect();
    for entry in entries {
        token.check()?;
        check_entry_path(&entry.path)?;
        if !regular_files.contains(&entry.index) {
            continue;
        }
        let name = entry.path.rsplit(['/', '\\']).next().unwrap_or_default();
        let name = name.to_owned();
        let pack_file = PackFile {
            path: temporary.next_path("entry", None),
            source: format!("{}::{}", archive.display(), entry.path),
            name,
            folder: crate::weave_apply::parent_dir(archive),
        };
        if stem_with_extension(&pack_file.name, DATA_EXTENSION).is_some()
            || parse_track_name(&pack_file.name).is_some()
        {
            paths.insert(entry.index, (entry.path, pack_file.path.clone()));
        }
        files.push(pack_file);
    }

    if paths.is_empty() {
        return Ok(files);
    }
    create_staging_dir(temporary)?;

    let indices = paths.keys().copied().collect();
    let copied =
        visit_selected_regular_archive_entries(archive, ZIP_FORMAT, &indices, |selected| {
            token.check()?;
            if let SelectedRegularArchiveEntry::File { entry, reader } = selected
                && let Some((name, output)) = paths.get(&entry.index)
                && &entry.path == name
            {
                let mut writer = fs::File::create_new(output).io_op(IoOp::Create, output)?;
                copy_cancelable(reader, &mut writer, &token)?;
                return Ok(());
            }
            Err(RomWeaverError::Validation(
                "archive entries changed while reading the MSU-1 pack".to_string(),
            ))
        })?;
    if copied != paths.len() {
        return Err(RomWeaverError::Validation(
            "archive ended before all MSU-1 pack entries could be read".to_string(),
        ));
    }
    Ok(files)
}

fn create_staging_dir(temporary: &TempPathAllocator) -> Result<()> {
    let directory = temporary.root().join(temporary.namespace());
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder
        .recursive(true)
        .create(&directory)
        .io_op(IoOp::CreateDir, &directory)
}
