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

/// Keep two entries whose clean names are the same as two files: the later one is numbered, as is a
/// renamed folder that would take a file's name. An entry whose archive name was fine keeps it.
pub(super) fn separate_task_names(
    tasks: &mut [LibarchiveExtractTask],
    out_dir: &Path,
    rule: FileNameRule,
) {
    let mut taken = HashSet::new();
    let mut kept_files = HashSet::new();
    for task in tasks.iter() {
        // Folders may merge, but a file cannot take a folder's name.
        taken.extend(task.relative_path.ancestors().skip(1).map(folded));
        if task.is_dir || !was_cleaned(task, rule) {
            taken.insert(folded(&task.relative_path));
            if !task.is_dir {
                kept_files.insert(folded(&task.relative_path));
            }
        }
    }
    let mut folders = FolderNames {
        kept_files,
        chosen: HashMap::new(),
    };
    // An archive can hold one name twice. Both keep one destination, which the extract then
    // refuses or replaces as it does for any other name.
    let mut renamed: HashMap<String, PathBuf> = HashMap::new();
    for task in tasks {
        if !was_cleaned(task, rule) {
            continue;
        }
        let path = if task.is_dir {
            folders.place(&task.relative_path, &mut taken)
        } else {
            renamed
                .entry(task.entry_path.clone())
                .or_insert_with(|| {
                    let parent = task.relative_path.parent().unwrap_or(Path::new(""));
                    let name = task.relative_path.file_name().unwrap_or_default();
                    free_name(folders.place(parent, &mut taken).join(name), &mut taken)
                })
                .clone()
        };
        debug!(from = %task.entry_path, to = %path.display(), "cleaned archive entry name");
        task.output_path = out_dir.join(&path);
        task.write_path.clone_from(&task.output_path);
        task.relative_path = path;
    }
}

/// Where each cleaned folder goes. One that would take the name of a file is numbered.
struct FolderNames {
    /// Files that keep their archive names.
    kept_files: HashSet<String>,
    chosen: HashMap<PathBuf, PathBuf>,
}

impl FolderNames {
    fn place(&mut self, folder: &Path, taken: &mut HashSet<String>) -> PathBuf {
        let mut cleaned = PathBuf::new();
        let mut placed = PathBuf::new();
        for name in folder.components() {
            cleaned.push(name);
            placed = self
                .chosen
                .entry(cleaned.clone())
                .or_insert_with(|| {
                    let candidate = placed.join(name);
                    if self.kept_files.contains(&folded(&candidate)) {
                        free_name(candidate, taken)
                    } else {
                        candidate
                    }
                })
                .clone();
        }
        placed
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

/// Whether the rule changed the archive's own path for `task`, surrounding spaces included.
fn was_cleaned(task: &LibarchiveExtractTask, rule: FileNameRule) -> bool {
    rule.clean_path(&task.entry_path) != task.entry_path
}

/// The archive's own name for the file `task` writes, when the rule changed it.
fn old_name(task: &LibarchiveExtractTask, rule: FileNameRule) -> Option<&str> {
    (!task.is_dir && was_cleaned(task, rule)).then_some(task.entry_path.as_str())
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

/// Point each staged `.cue`, `.gdi`, and `.m3u` at the clean names of its files. A sheet that cannot
/// be read fails the extract. One that is not UTF-8 text is left as it is, with a warning when any
/// file was renamed.
pub(super) fn update_sheets(
    tasks: &[LibarchiveExtractTask],
    rule: FileNameRule,
    context: &OperationContext,
    checksums: &mut [ExtractedFileChecksum],
) -> Result<Vec<String>> {
    let any_renamed = tasks.iter().any(|task| old_name(task, rule).is_some());
    let files = ExtractedFiles::new(tasks, rule);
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
            files.new_reference(reference, folder, rule)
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

/// An extracted file, as the sheets that name it know it.
struct ExtractedFile<'a> {
    archive_name: &'a str,
    /// Its path after the extract, when the rule changed the archive's.
    new_path: Option<&'a Path>,
}

/// The extracted files, by their archive names without letter case.
struct ExtractedFiles<'a>(HashMap<String, Vec<ExtractedFile<'a>>>);

impl<'a> ExtractedFiles<'a> {
    fn new(tasks: &'a [LibarchiveExtractTask], rule: FileNameRule) -> Self {
        let mut files: HashMap<String, Vec<ExtractedFile<'a>>> = HashMap::new();
        for task in tasks.iter().filter(|task| !task.is_dir) {
            files
                .entry(task.archive_name.to_lowercase())
                .or_default()
                .push(ExtractedFile {
                    archive_name: &task.archive_name,
                    new_path: was_cleaned(task, rule).then_some(task.relative_path.as_path()),
                });
        }
        Self(files)
    }

    /// The file the archive path `name` means. The exact spelling wins over another letter case,
    /// and a file that keeps its name wins over a renamed one.
    fn find(&self, name: &str) -> Option<&ExtractedFile<'a>> {
        let candidates = self.0.get(&name.to_lowercase())?;
        let has_exact = candidates.iter().any(|file| file.archive_name == name);
        candidates
            .iter()
            .filter(|file| !has_exact || file.archive_name == name)
            .min_by_key(|file| file.new_path.is_some())
    }

    /// What `reference`, from a sheet in the archive's `folder`, is called after the extract. A
    /// file that is not in this archive may come out of one inside it, whose names are cleaned the
    /// same way.
    fn new_reference(&self, reference: &str, folder: &str, rule: FileNameRule) -> String {
        if leaves_archive(reference) {
            return reference.to_string();
        }
        let mut key: Vec<&str> = folder.split('/').filter(|part| !part.is_empty()).collect();
        for part in reference.split(['/', '\\']) {
            match part {
                "" | "." => {}
                ".." => {
                    key.pop();
                }
                name => key.push(name),
            }
        }
        match self.find(&key.join("/")) {
            Some(ExtractedFile { new_path: None, .. }) => reference.to_string(),
            Some(ExtractedFile {
                new_path: Some(path),
                ..
            }) => rename_parts(reference, folder, path, rule),
            None => rename_parts(reference, folder, Path::new(""), rule),
        }
    }
}

/// `reference` with each name taken from the same depth of `new_path`, or cleaned by `rule` where
/// `new_path` has none. A folder that a later `..` leaves again is not on that path.
fn rename_parts(reference: &str, folder: &str, new_path: &Path, rule: FileNameRule) -> String {
    let new_names: Vec<_> = new_path.iter().map(|name| name.to_string_lossy()).collect();
    let parts: Vec<_> = reference
        .split_inclusive(['/', '\\'])
        .map(|part| (part, part.trim_end_matches(['/', '\\'])))
        .collect();
    let (is_left_again, unmatched_parents) =
        folders_left_again(parts.iter().map(|(_, name)| *name));
    let folder_depth = folder.split('/').filter(|part| !part.is_empty()).count();
    let mut depth = folder_depth.saturating_sub(unmatched_parents);
    let mut output = String::with_capacity(reference.len());
    for ((part, name), left_again) in parts.into_iter().zip(is_left_again) {
        match name {
            "" | "." | ".." => output.push_str(name),
            _ if left_again => output.push_str(&rule.clean_or_placeholder(name)),
            _ => {
                match new_names.get(depth) {
                    Some(new_name) => output.push_str(new_name),
                    None => output.push_str(&rule.clean_or_placeholder(name)),
                }
                depth += 1;
            }
        }
        output.push_str(&part[name.len()..]);
    }
    output
}

/// Which of a path's `names` a later `..` leaves again, and how many `..` climb above its start.
fn folders_left_again<'a>(names: impl DoubleEndedIterator<Item = &'a str>) -> (Vec<bool>, usize) {
    let mut unmatched_parents = 0_usize;
    let mut is_left_again: Vec<bool> = names
        .rev()
        .map(|name| match name {
            "" | "." => false,
            ".." => {
                unmatched_parents += 1;
                false
            }
            _ => {
                let is_left = unmatched_parents > 0;
                unmatched_parents = unmatched_parents.saturating_sub(1);
                is_left
            }
        })
        .collect();
    is_left_again.reverse();
    (is_left_again, unmatched_parents)
}

/// Whether `reference` is a full path or an address rather than a file beside the sheet.
fn leaves_archive(reference: &str) -> bool {
    let has_drive = matches!(reference.as_bytes(), [letter, b':', b'/' | b'\\', ..] if letter.is_ascii_alphabetic());
    has_drive || reference.starts_with(['/', '\\']) || reference.contains("://")
}

#[cfg(test)]
#[path = "../../tests/unit/clean_names.rs"]
mod tests;
