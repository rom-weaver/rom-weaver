//! Move, copy, or hard link files to new names, all or nothing.
//!
//! [`check`] refuses a plan before anything changes. [`apply`] journals each change and undoes
//! them all on failure. An original or replaced file is deleted only after every change worked.

use std::collections::HashSet;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use super::*;
use rom_weaver_core::{CancellationToken, IoOp, IoResultExt, paths_refer_to_same_file};

/// What one planned target gets.
pub(super) enum OpContent {
    /// The source file's bytes, moved, copied, or linked as the mode says.
    Source,
    /// New text, such as a playlist or a sheet naming renamed tracks.
    Text(String),
    /// A file the caller's generator writes, identified by this index.
    Generated(usize),
}

/// One file to put at `target`.
pub(super) struct FileOp {
    /// The file this replaces or comes from; a move removes it.
    pub(super) source: Option<PathBuf>,
    pub(super) target: PathBuf,
    pub(super) content: OpContent,
}

/// The filesystem calls a test can make fail.
pub(super) struct FileCalls<'a> {
    pub(super) rename: &'a dyn Fn(&Path, &Path) -> io::Result<()>,
    pub(super) hard_link: &'a dyn Fn(&Path, &Path) -> io::Result<()>,
    pub(super) write: &'a dyn Fn(&mut fs::File, &[u8]) -> io::Result<()>,
}

fn rename_file(from: &Path, to: &Path) -> io::Result<()> {
    fs::rename(from, to)
}

fn link_file(from: &Path, to: &Path) -> io::Result<()> {
    fs::hard_link(from, to)
}

fn write_bytes(file: &mut fs::File, bytes: &[u8]) -> io::Result<()> {
    file.write_all(bytes)
}

pub(super) const NATIVE_FILE_CALLS: FileCalls<'static> = FileCalls {
    rename: &rename_file,
    hard_link: &link_file,
    write: &write_bytes,
};

fn path_key(path: &Path) -> Result<PathBuf> {
    playlist::absolute_normalized(path)
}

/// Whether `op` leaves its target as it is: it is already the source, or a copy or link of it.
fn is_unchanged(op: &FileOp, mode: TransferMode) -> Result<bool> {
    let (OpContent::Source, Some(source)) = (&op.content, &op.source) else {
        return Ok(false);
    };
    Ok(path_key(source)? == path_key(&op.target)?
        || (mode != TransferMode::Move && paths_refer_to_same_file(source, &op.target)))
}

fn is_symlink(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_symlink())
}

/// The ops that change something.
fn changes(ops: &[FileOp], mode: TransferMode) -> Result<Vec<&FileOp>> {
    let mut changes = Vec::with_capacity(ops.len());
    for op in ops {
        if !is_unchanged(op, mode)? {
            changes.push(op);
        }
    }
    Ok(changes)
}

fn check_targets_are_unique(ops: &[FileOp]) -> Result<()> {
    let mut targets = HashSet::new();
    for op in ops {
        let folded = path_key(&op.target)?.to_string_lossy().to_lowercase();
        if !targets.insert(folded) {
            return Err(RomWeaverError::Validation(format!(
                "two files would both be written as `{}`; rename one of them",
                op.target.display()
            )));
        }
    }
    Ok(())
}

/// Refuse to replace the file a symlinked source points to, which would lose its data.
fn check_link_target_is_kept(source: &Path, changes: &[&FileOp]) -> Result<()> {
    if !is_symlink(source) {
        return Ok(());
    }
    let key = path_key(source)?;
    for op in changes {
        if key != path_key(&op.target)? && paths_refer_to_same_file(source, &op.target) {
            return Err(RomWeaverError::Validation(format!(
                "`{}` is a link to `{}`, which would be replaced",
                source.display(),
                op.target.display()
            )));
        }
    }
    Ok(())
}

/// Refuse to move one file to two names, whatever path or link reaches it.
fn check_each_file_moves_once(ops: &[FileOp]) -> Result<()> {
    let mut files = HashSet::new();
    for source in ops.iter().filter_map(|op| op.source.as_deref()) {
        if !files.insert(fs::canonicalize(source).io_op(IoOp::Open, source)?) {
            return Err(RomWeaverError::Validation(format!(
                "`{}` belongs to two discs or is given twice, so it cannot take two names",
                source.display()
            )));
        }
    }
    Ok(())
}

/// Refuse to move a relative symlink to another folder, where it would point nowhere.
fn check_relative_link_still_resolves(op: &FileOp) -> Result<()> {
    let (OpContent::Source, Some(source)) = (&op.content, &op.source) else {
        return Ok(());
    };
    let is_relative_link = fs::read_link(source).is_ok_and(|destination| destination.is_relative());
    if is_relative_link && path_key(source)?.parent() != path_key(&op.target)?.parent() {
        return Err(RomWeaverError::Validation(format!(
            "`{}` is a relative link, which would break in another folder; use --mode copy",
            source.display()
        )));
    }
    Ok(())
}

/// Refuse a plan that would lose a file, before anything changes. `force` is `None` for a command
/// without `--force`.
pub(super) fn check(ops: &[FileOp], mode: TransferMode, force: Option<bool>) -> Result<()> {
    check_targets_are_unique(ops)?;
    let changes = changes(ops, mode)?;
    let sources: Vec<&Path> = changes
        .iter()
        .filter_map(|op| op.source.as_deref())
        .collect();
    for source in &sources {
        check_link_target_is_kept(source, &changes)?;
        fs::File::open(source).io_op(IoOp::Open, *source)?;
    }
    for op in &changes {
        check_target(&op.target, &sources, mode, force)?;
    }
    if mode == TransferMode::Move {
        check_each_file_moves_once(ops)?;
        for op in &changes {
            check_relative_link_still_resolves(op)?;
        }
    }
    Ok(())
}

fn check_target(
    target: &Path,
    sources: &[&Path],
    mode: TransferMode,
    force: Option<bool>,
) -> Result<()> {
    if let Some(file) = target
        .ancestors()
        .skip(1)
        .find(|dir| !dir.as_os_str().is_empty() && dir.exists())
        .filter(|dir| !dir.is_dir())
    {
        return Err(RomWeaverError::Validation(format!(
            "`{}` is a file, so it cannot hold `{}`; choose a different --output folder",
            file.display(),
            target.display()
        )));
    }
    let Ok(metadata) = fs::symlink_metadata(target) else {
        return Ok(());
    };
    if metadata.is_dir() {
        return Err(RomWeaverError::Validation(format!(
            "output `{}` is a directory; choose a different --output path",
            target.display()
        )));
    }
    let is_source = sources
        .iter()
        .any(|source| paths_refer_to_same_file(source, target));
    if is_source && mode != TransferMode::Move {
        return Err(RomWeaverError::Validation(format!(
            "`{}` is an original file, and only --mode move may replace it",
            target.display()
        )));
    }
    // A moved file leaves its name free.
    if (is_source && !metadata.is_symlink()) || force == Some(true) {
        return Ok(());
    }
    Err(match force {
        Some(_) => rom_weaver_core::overwrite_refusal(target),
        None => RomWeaverError::Validation(format!(
            "refusing to overwrite existing output `{}`; choose a different --output path",
            target.display()
        )),
    })
}

enum Step {
    Renamed { from: PathBuf, to: PathBuf },
    Created(PathBuf),
    MadeDir(PathBuf),
}

/// Rename without replacing a file, which `rename` alone would do silently.
fn rename_to_free_name(calls: &FileCalls, from: &Path, to: &Path) -> io::Result<()> {
    if fs::symlink_metadata(to).is_ok() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("`{}` exists", to.display()),
        ));
    }
    (calls.rename)(from, to)
}

struct Transaction<'a> {
    calls: &'a FileCalls<'a>,
    token: CancellationToken,
    journal: Vec<Step>,
    /// Originals and replaced files to delete once every change has worked.
    discard: Vec<PathBuf>,
}

impl Transaction<'_> {
    /// Rename `path` out of the way, beside itself.
    fn set_aside(&mut self, path: &Path) -> Result<PathBuf> {
        let name = playlist::file_name_of(path);
        let aside = (0_u32..)
            .map(|number| path.with_file_name(format!("{name}.rw-aside-{number}")))
            .find(|aside| fs::symlink_metadata(aside).is_err())
            .ok_or_else(|| {
                RomWeaverError::Validation(format!("cannot set `{}` aside", path.display()))
            })?;
        self.rename(path, &aside).io_op(IoOp::Write, path)?;
        Ok(aside)
    }

    fn rename(&mut self, from: &Path, to: &Path) -> io::Result<()> {
        rename_to_free_name(self.calls, from, to)?;
        trace!(from = %from.display(), to = %to.display(), "renamed file");
        self.journal.push(Step::Renamed {
            from: from.to_path_buf(),
            to: to.to_path_buf(),
        });
        Ok(())
    }

    fn create_parent(&mut self, target: &Path) -> Result<()> {
        let Some(parent) = target
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        else {
            return Ok(());
        };
        let missing: Vec<PathBuf> = parent
            .ancestors()
            .take_while(|dir| !dir.as_os_str().is_empty() && !dir.exists())
            .map(Path::to_path_buf)
            .collect();
        // Outermost first, so a rollback removes the innermost first.
        for dir in missing.iter().rev() {
            fs::create_dir(dir).io_op(IoOp::CreateDir, dir)?;
            self.journal.push(Step::MadeDir(dir.clone()));
        }
        Ok(())
    }

    /// Create `target`, which must not exist, journaled before anything is written to it.
    fn claim(&mut self, target: &Path) -> Result<fs::File> {
        let file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(target)
            .io_op(IoOp::Create, target)?;
        // A forced second Ctrl-C exits without unwinding; the registry still removes this.
        rom_weaver_core::register_in_progress_output(target);
        self.journal.push(Step::Created(target.to_path_buf()));
        Ok(file)
    }

    fn copy(&mut self, source: &Path, target: &Path) -> Result<()> {
        let mut made = Vec::new();
        let result = msu1::copy_to_new_file(source, target, &self.token, &mut made);
        self.journal.extend(made.into_iter().map(Step::Created));
        result
    }

    fn transfer(&mut self, source: &Path, target: &Path, mode: TransferMode) -> Result<()> {
        match mode {
            TransferMode::Copy => self.copy(source, target),
            TransferMode::Hardlink => {
                // Linking a symlink itself would break a relative one in another folder.
                let file = fs::canonicalize(source).io_op(IoOp::Open, source)?;
                (self.calls.hard_link)(&file, target).map_err(|error| {
                    if error.kind() == io::ErrorKind::CrossesDevices {
                        RomWeaverError::Validation(format!(
                            "cannot hardlink `{}` to `{}` across filesystems; use --mode copy",
                            source.display(),
                            target.display()
                        ))
                    } else {
                        RomWeaverError::io_path(IoOp::Create, target, error)
                    }
                })?;
                self.journal.push(Step::Created(target.to_path_buf()));
                Ok(())
            }
            TransferMode::Move => match self.rename(source, target) {
                Ok(()) => Ok(()),
                Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {
                    debug!(source = %source.display(), target = %target.display(), "moving across filesystems by copy");
                    self.copy(source, target)?;
                    verify_copy(source, target, &self.token)?;
                    self.discard.push(source.to_path_buf());
                    Ok(())
                }
                Err(error) => Err(RomWeaverError::io_path(IoOp::Write, target, error)),
            },
        }
    }

    fn run(
        &mut self,
        ops: &[FileOp],
        mode: TransferMode,
        generate: &dyn Fn(usize, &Path) -> Result<()>,
    ) -> Result<()> {
        let changes = changes(ops, mode)?;
        let mut sources: Vec<Option<PathBuf>> =
            changes.iter().map(|op| op.source.clone()).collect();
        if mode == TransferMode::Move {
            self.free_taken_names(ops, &mut sources)?;
        }
        // Only a target that exists now was checked, so one that appears later is not replaced.
        let existing: Vec<bool> = changes
            .iter()
            .map(|op| fs::symlink_metadata(&op.target).is_ok())
            .collect();
        for ((op, source), exists) in changes.iter().zip(&sources).zip(existing) {
            self.token.check()?;
            self.create_parent(&op.target)?;
            if exists {
                let replaced = self.set_aside(&op.target)?;
                self.discard.push(replaced);
            }
            self.place(op, source.as_deref(), mode, generate)?;
        }
        self.token.check()
    }

    /// Sources that hold a new name leave it first, so swapped and case-only names work.
    fn free_taken_names(&mut self, ops: &[FileOp], sources: &mut [Option<PathBuf>]) -> Result<()> {
        for path in sources.iter_mut().flatten() {
            let is_taken = ops
                .iter()
                .any(|op| paths_refer_to_same_file(path, &op.target));
            if is_taken {
                *path = self.set_aside(path)?;
            }
        }
        Ok(())
    }

    /// Fill `op`'s target, which does not exist, from `source`.
    fn place(
        &mut self,
        op: &FileOp,
        source: Option<&Path>,
        mode: TransferMode,
        generate: &dyn Fn(usize, &Path) -> Result<()>,
    ) -> Result<()> {
        let target = op.target.as_path();
        match &op.content {
            OpContent::Source => {
                let source = source.ok_or_else(|| {
                    RomWeaverError::Validation(format!("no source for `{}`", target.display()))
                })?;
                self.transfer(source, target, mode)
            }
            OpContent::Text(text) => {
                let mut file = self.claim(target)?;
                (self.calls.write)(&mut file, text.as_bytes()).io_op(IoOp::Write, target)?;
                if mode == TransferMode::Move {
                    self.discard.extend(source.map(Path::to_path_buf));
                }
                Ok(())
            }
            OpContent::Generated(index) => {
                // The container writer reopens the claimed target and truncates it.
                drop(self.claim(target)?);
                generate(*index, target)
            }
        }
    }

    /// Undo every change, newest first. Returns what could not be undone.
    fn roll_back(&mut self) -> Vec<String> {
        let mut failures = Vec::new();
        while let Some(step) = self.journal.pop() {
            let failure =
                match &step {
                    Step::Renamed { from, to } => rename_to_free_name(self.calls, to, from)
                        .err()
                        .map(|error| {
                            format!(
                                "`{}`, which could not be moved back to `{}`: {error}",
                                to.display(),
                                from.display()
                            )
                        }),
                    Step::Created(path) => fs::remove_file(path)
                        .err()
                        .map(|error| format!("`{}`: {error}", path.display())),
                    Step::MadeDir(path) => fs::remove_dir(path)
                        .err()
                        .map(|error| format!("`{}`: {error}", path.display())),
                };
            failures.extend(failure);
        }
        failures
    }
}

fn verify_copy(source: &Path, copy: &Path, token: &CancellationToken) -> Result<()> {
    fs::OpenOptions::new()
        .write(true)
        .open(copy)
        .and_then(|file| file.sync_all())
        .io_op(IoOp::Write, copy)?;
    let mut left = fs::File::open(source).io_op(IoOp::Open, source)?;
    let mut right = fs::File::open(copy).io_op(IoOp::Open, copy)?;
    let mut left_bytes = vec![0; 1 << 20];
    let mut right_bytes = vec![0; 1 << 20];
    loop {
        token.check()?;
        let length = left.read(&mut left_bytes).io_op(IoOp::Inspect, source)?;
        // A zero-length read is the source's end, where the copy MUST end too.
        let matches = if length == 0 {
            right.read(&mut right_bytes).io_op(IoOp::Inspect, copy)? == 0
        } else {
            right.read_exact(&mut right_bytes[..length]).is_ok()
                && left_bytes[..length] == right_bytes[..length]
        };
        if !matches {
            return Err(RomWeaverError::Validation(format!(
                "the copy `{}` does not match `{}`; the original is kept",
                copy.display(),
                source.display()
            )));
        }
        if length == 0 {
            return Ok(());
        }
    }
}

/// Carry out a plan [`check`] accepted. A failed or cancelled run restores every file. Returns a
/// warning for each original or replaced file that could not be deleted afterward.
pub(super) fn apply(
    ops: &[FileOp],
    mode: TransferMode,
    generate: &dyn Fn(usize, &Path) -> Result<()>,
    calls: &FileCalls,
) -> Result<Vec<String>> {
    let mut transaction = Transaction {
        calls,
        token: rom_weaver_core::process_cancellation_token(),
        journal: Vec::new(),
        discard: Vec::new(),
    };
    if let Err(error) = transaction.run(ops, mode, generate) {
        let failures = transaction.roll_back();
        if failures.is_empty() {
            return Err(error);
        }
        return Err(RomWeaverError::Validation(format!(
            "{error}; undoing the changes also failed for {}",
            failures.join(", ")
        )));
    }
    for step in &transaction.journal {
        if let Step::Created(path) = step {
            rom_weaver_core::complete_in_progress_output(path);
        }
    }
    let mut warnings = Vec::new();
    for path in &transaction.discard {
        if let Err(error) = fs::remove_file(path) {
            warnings.push(format!(
                "the new files are in place, but `{}` could not be removed: {error}",
                path.display()
            ));
        }
    }
    debug!(files = ops.len(), ?mode, "placed files");
    Ok(warnings)
}

#[cfg(test)]
#[path = "../tests/unit/relocate.rs"]
mod tests;
