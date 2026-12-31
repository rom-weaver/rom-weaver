//! Names that every filesystem accepts for the files an archive extract writes, and sheets that
//! keep naming those files.

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

use rom_weaver_core::{
    FileNameRule, OperationContext, Result, detect_disc_sheet, number_file_name,
    rename_disc_sheet_references,
};
use tracing::debug;

use super::LibarchiveExtractTask;
use crate::extract_support::{ExtractedFileChecksum, hash_extracted_file};

/// A sheet or playlist is a few KB. A larger file with such a name is something else.
const SHEET_BYTE_LIMIT: u64 = 4 * 1024 * 1024;

/// `path` as a case-insensitive filesystem compares it.
fn folded(path: &Path) -> String {
    path.to_string_lossy().to_lowercase()
}

/// Give each task whose archive name a filesystem could refuse a clean destination. Two names that
/// become the same stay two files: the later one is numbered.
pub(super) fn clean_task_names(
    tasks: &mut [LibarchiveExtractTask],
    out_dir: &Path,
    rule: FileNameRule,
) {
    let cleaned: Vec<PathBuf> = tasks
        .iter()
        .map(|task| rule.clean_path(&task.relative_path))
        .collect();
    let mut taken = HashSet::new();
    for (task, path) in tasks.iter().zip(&cleaned) {
        // Folders may merge, but a file cannot take a folder's name.
        taken.extend(path.ancestors().skip(1).map(folded));
        if task.is_dir || *path == task.relative_path {
            taken.insert(folded(path));
        }
    }
    // An archive can hold one name twice. Both keep one destination, which the extract then
    // refuses or replaces as it does for any other name.
    let mut renamed: HashMap<PathBuf, PathBuf> = HashMap::new();
    for (task, path) in tasks.iter_mut().zip(cleaned) {
        if path == task.relative_path {
            continue;
        }
        let path = if task.is_dir {
            path
        } else {
            renamed
                .entry(task.relative_path.clone())
                .or_insert_with(|| free_name(path, &mut taken))
                .clone()
        };
        debug!(from = %task.relative_path.display(), to = %path.display(), "cleaned archive entry name");
        task.output_path = out_dir.join(&path);
        task.write_path.clone_from(&task.output_path);
        task.relative_path = path;
    }
}

fn free_name(path: PathBuf, taken: &mut HashSet<String>) -> PathBuf {
    let mut candidate = path.clone();
    let mut number = 2;
    while !taken.insert(folded(&candidate)) {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        candidate = path.with_file_name(number_file_name(&name, number));
        number += 1;
    }
    candidate
}

/// The archive's own name for the file `task` writes, when the rule changed it.
fn old_name(task: &LibarchiveExtractTask, rule: FileNameRule) -> Option<&str> {
    let name = Path::new(&task.archive_name);
    (!task.is_dir && rule.clean_path(name) != name).then_some(task.archive_name.as_str())
}

/// Says that files were renamed, with the first one as the example.
pub(super) fn renamed_files_warning(
    tasks: &[LibarchiveExtractTask],
    rule: FileNameRule,
) -> Option<String> {
    let mut renamed = tasks
        .iter()
        .filter_map(|task| Some((task, old_name(task, rule)?)));
    let (first, old) = renamed.next()?;
    let example = format!("`{old}` to `{}`", first.relative_path.display());
    Some(match renamed.count() {
        0 => format!("renamed {example}, because Windows or an SD card would refuse the name"),
        more => format!(
            "renamed {} files whose names Windows or an SD card would refuse, such as {example}",
            more + 1
        ),
    })
}

/// Point each staged `.cue`, `.gdi`, and `.m3u` at the clean names of its files, and return a
/// warning for each one that could not be read.
pub(super) fn update_sheets(
    tasks: &[LibarchiveExtractTask],
    rule: FileNameRule,
    context: &OperationContext,
    checksums: &mut [ExtractedFileChecksum],
) -> Result<Vec<String>> {
    let any_renamed = tasks.iter().any(|task| old_name(task, rule).is_some());
    let files: HashMap<String, String> = tasks
        .iter()
        .filter(|task| !task.is_dir)
        .filter_map(|task| {
            let name = task
                .relative_path
                .file_name()?
                .to_string_lossy()
                .into_owned();
            Some((task.archive_name.to_lowercase(), name))
        })
        .collect();
    let mut warnings = Vec::new();
    for task in tasks.iter().filter(|task| is_sheet(task)) {
        let text = match String::from_utf8(fs::read(&task.write_path)?) {
            Ok(text) => text,
            Err(_) if any_renamed => {
                warnings.push(format!(
                    "`{}` is not UTF-8 text, so it still has the old names of any renamed files",
                    task.relative_path.display()
                ));
                continue;
            }
            Err(_) => continue,
        };
        let folder = task
            .archive_name
            .rsplit_once('/')
            .map_or("", |(dir, _)| dir);
        let updated = rename_references(&task.write_path, &text, |reference| {
            new_reference(reference, folder, &files, rule)
        });
        if updated == text {
            continue;
        }
        debug!(sheet = %task.archive_name, "updated the file names in an extracted sheet");
        fs::write(&task.write_path, updated)?;
        let checksum = checksums
            .iter_mut()
            .find(|checksum| checksum.path == task.output_path);
        if let Some(checksum) = checksum
            && let Some(mut hashed) = hash_extracted_file(context, &task.write_path)?
        {
            hashed.path.clone_from(&task.output_path);
            hashed.timing = checksum.timing.take();
            *checksum = hashed;
        }
    }
    Ok(warnings)
}

fn is_playlist(path: &Path) -> bool {
    path.extension().is_some_and(|extension| {
        extension.eq_ignore_ascii_case("m3u") || extension.eq_ignore_ascii_case("m3u8")
    })
}

fn is_sheet(task: &LibarchiveExtractTask) -> bool {
    !task.is_dir
        && task
            .logical_bytes
            .is_none_or(|bytes| bytes <= SHEET_BYTE_LIMIT)
        && (detect_disc_sheet(&task.write_path).is_some() || is_playlist(&task.write_path))
}

/// `text`, the sheet at `path`, with every file it names replaced by `rename(name)`.
fn rename_references(path: &Path, text: &str, rename: impl Fn(&str) -> String) -> String {
    if let Some(kind) = detect_disc_sheet(path) {
        return rename_disc_sheet_references(kind, text, rename);
    }
    let (byte_order_mark, lines) = rom_weaver_core::split_byte_order_mark(text);
    let mut output = byte_order_mark.to_string();
    for line in lines.split_inclusive('\n') {
        let name = line.trim();
        if name.is_empty() || name.starts_with('#') {
            output.push_str(line);
            continue;
        }
        // RetroArch reads `disc.cue|Label`.
        let (name, label) = name.split_at(name.find('|').unwrap_or(name.len()));
        let start = line.len() - line.trim_start().len();
        output.push_str(&line[..start]);
        output.push_str(&rename(name));
        output.push_str(label);
        output.push_str(&line[start + name.len() + label.len()..]);
    }
    output
}

/// What `reference`, from a sheet in the archive's `folder`, is called after the extract. A file
/// that is not in this archive may come out of one inside it, whose names are cleaned the same way.
fn new_reference(
    reference: &str,
    folder: &str,
    files: &HashMap<String, String>,
    rule: FileNameRule,
) -> String {
    if leaves_archive(reference) {
        return reference.to_string();
    }
    let mut key: Vec<&str> = folder.split('/').filter(|part| !part.is_empty()).collect();
    let mut output = String::with_capacity(reference.len());
    let mut parts = reference.split_inclusive(['/', '\\']).peekable();
    while let Some(part) = parts.next() {
        let name = part.trim_end_matches(['/', '\\']);
        match name {
            "" | "." => output.push_str(name),
            ".." => {
                key.pop();
                output.push_str(name);
            }
            _ => {
                key.push(name);
                let known = parts
                    .peek()
                    .is_none()
                    .then(|| files.get(&key.join("/").to_lowercase()))
                    .flatten();
                match known {
                    Some(name) => output.push_str(name),
                    None => output.push_str(&rule.clean_or_placeholder(name)),
                }
            }
        }
        output.push_str(&part[name.len()..]);
    }
    output
}

/// Whether `reference` is a full path or an address rather than a file beside the sheet.
fn leaves_archive(reference: &str) -> bool {
    let has_drive = matches!(reference.as_bytes(), [letter, b':', b'/' | b'\\', ..] if letter.is_ascii_alphabetic());
    has_drive || reference.starts_with(['/', '\\']) || reference.contains("://")
}

#[cfg(test)]
#[path = "../../tests/unit/clean_names.rs"]
mod tests;
