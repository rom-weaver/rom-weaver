//! Move, copy, or hard link files to new names, all or nothing.
//!
//! [`check`] refuses a plan before anything changes. [`apply`] journals each change and undoes
//! them all on failure. An original or replaced file is deleted only after every change worked.

use std::collections::{HashMap, HashSet};
use std::io::{self, Write};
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
    /// Set by [`check`]: the file now at `target` may be replaced.
    pub(super) replaces: bool,
}

/// The filesystem calls a test can make fail.
pub(super) struct FileCalls<'a> {
    pub(super) rename: &'a dyn Fn(&Path, &Path) -> io::Result<()>,
    pub(super) hard_link: &'a dyn Fn(&Path, &Path) -> io::Result<()>,
    pub(super) write: &'a dyn Fn(&mut fs::File, &[u8]) -> io::Result<()>,
    /// Flushes a written file to disk.
    pub(super) sync: &'a dyn Fn(&fs::File) -> io::Result<()>,
    /// Deletes an original a move has finished with.
    pub(super) remove: &'a dyn Fn(&Path) -> io::Result<()>,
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

fn sync_file(file: &fs::File) -> io::Result<()> {
    file.sync_all()
}

fn remove_original(path: &Path) -> io::Result<()> {
    fs::remove_file(path)
}

pub(super) const NATIVE_FILE_CALLS: FileCalls<'static> = FileCalls {
    rename: &rename_file,
    hard_link: &link_file,
    write: &write_bytes,
    sync: &sync_file,
    remove: &remove_original,
};

fn path_key(path: &Path) -> Result<PathBuf> {
    playlist::absolute_normalized(path)
}

/// `path` as a case-insensitive filesystem compares it.
pub(super) fn folded_key(path: &Path) -> Result<String> {
    Ok(path_key(path)?.to_string_lossy().to_lowercase())
}

/// Whether `op` leaves its target as it is: it is already the source, or a copy or link of it.
fn is_unchanged(op: &FileOp, mode: TransferMode) -> Result<bool> {
    let (OpContent::Source, Some(source)) = (&op.content, &op.source) else {
        return Ok(false);
    };
    Ok(path_key(source)? == path_key(&op.target)?
        || (mode != TransferMode::Move && paths_refer_to_same_file(source, &op.target)))
}

pub(super) fn is_symlink(path: &Path) -> bool {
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
        if !targets.insert(folded_key(&op.target)?) {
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

/// Refuse to move a symlinked disc sheet: the sheet it points to would keep naming the old tracks.
fn check_sheet_is_not_a_link(source: &Path) -> Result<()> {
    if is_symlink(source) && rom_weaver_core::detect_disc_sheet(source).is_some() {
        return Err(RomWeaverError::Validation(format!(
            "`{}` is a link to a disc sheet, which would be left naming tracks that are gone; use --mode copy",
            source.display()
        )));
    }
    Ok(())
}

/// Refuse to move a file out of a folder it cannot be deleted from. A dry run calls this, so it
/// asks without creating a file. Elsewhere the rename itself fails and the run is undone.
#[cfg(unix)]
fn check_can_be_removed(source: &Path, remedy: &str) -> Result<()> {
    use std::os::unix::ffi::OsStrExt;
    let folder = weave_apply::parent_dir(source);
    let name = std::ffi::CString::new(folder.as_os_str().as_bytes())
        .map_err(|error| RomWeaverError::Validation(format!("`{}`: {error}", folder.display())))?;
    // SAFETY: `name` is a NUL-terminated string that outlives the call.
    if unsafe { libc::access(name.as_ptr(), libc::W_OK | libc::X_OK) } == 0 {
        return Ok(());
    }
    Err(RomWeaverError::Validation(format!(
        "`{}` cannot be moved: `{}` is not writable: {}; {remedy}",
        source.display(),
        folder.display(),
        io::Error::last_os_error()
    )))
}

/// Refuse a plan that would lose a file, before anything changes, and mark the targets [`apply`]
/// may replace. `force` is `None` for a command without `--force`.
pub(super) fn check(ops: &mut [FileOp], mode: TransferMode, force: Option<bool>) -> Result<()> {
    check_with_remedy(ops, mode, force, "use --mode copy")
}

/// Like [`check`], for the moves of a command that has neither `--mode` nor `--force`.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn check_renames_in_place(ops: &mut [FileOp]) -> Result<()> {
    check_with_remedy(
        ops,
        TransferMode::Move,
        None,
        "make the folder writable, then run again",
    )
}

fn check_with_remedy(
    ops: &mut [FileOp],
    mode: TransferMode,
    force: Option<bool>,
    read_only_remedy: &str,
) -> Result<()> {
    // Only Unix asks in advance whether a folder lets a file leave.
    #[cfg(not(unix))]
    let _ = read_only_remedy;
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
    let mut replaced = HashSet::new();
    for op in &changes {
        if check_target(&op.target, &sources, mode, force)? {
            replaced.insert(op.target.clone());
        }
    }
    if mode == TransferMode::Move {
        check_each_file_moves_once(ops)?;
        for source in &sources {
            check_sheet_is_not_a_link(source)?;
            #[cfg(unix)]
            check_can_be_removed(source, read_only_remedy)?;
        }
        for op in &changes {
            check_relative_link_still_resolves(op)?;
        }
    }
    for op in ops {
        op.replaces = replaced.contains(&op.target);
    }
    Ok(())
}

/// Whether a file that this run may replace is at `target`.
fn check_target(
    target: &Path,
    sources: &[&Path],
    mode: TransferMode,
    force: Option<bool>,
) -> Result<bool> {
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
        return Ok(false);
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
        return Ok(true);
    }
    Err(match force {
        Some(_) => rom_weaver_core::overwrite_refusal(target),
        None => RomWeaverError::coded(
            rom_weaver_core::ERROR_CODE_OUTPUT_EXISTS,
            format!(
                "refusing to overwrite existing output `{}`; choose a different --output path",
                target.display()
            ),
        ),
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

/// An original a move deletes once every new file is in place.
struct Original {
    /// Where it waits to be deleted, beside its old name.
    aside: PathBuf,
    /// A verified copy with the same bytes; `None` for a sheet rewritten under its new name.
    copy: Option<PathBuf>,
}

/// What can bring a deleted original back.
enum Kept<'a> {
    Copy(&'a Path),
    Bytes(Vec<u8>),
}

impl Kept<'_> {
    /// Recreate the deleted `path`. A partial file MUST NOT be left to pass for the original.
    fn restore(&self, path: &Path) -> Result<()> {
        match self {
            Self::Copy(copy) => {
                // A cancel MUST NOT stop a restore.
                let token = CancellationToken::new();
                let mut made = Vec::new();
                let result = msu1::copy_to_new_file(copy, path, &token, &mut made)
                    .and_then(|()| verify_copy(copy, path, &token));
                if result.is_err() {
                    for file in &made {
                        let _ = fs::remove_file(file);
                    }
                }
                rom_weaver_core::complete_in_progress_output(path);
                result
            }
            Self::Bytes(bytes) => {
                let mut file = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(path)
                    .io_op(IoOp::Create, path)?;
                file.write_all(bytes)
                    .and_then(|()| file.sync_all())
                    .inspect_err(|_| {
                        let _ = fs::remove_file(path);
                    })
                    .io_op(IoOp::Write, path)
            }
        }
    }
}

/// The longest file name common filesystems take.
pub(super) const MAX_NAME_BYTES: usize = 255;

/// `name` with a suffix that marks it as set aside. The process ID keeps two runs in one folder
/// apart. A name too long for the suffix loses its middle, never its track number or extension.
fn aside_name(name: &str, number: u32) -> String {
    let suffix = format!(".rw-aside-{}-{number}", std::process::id());
    let room = MAX_NAME_BYTES - suffix.len();
    if name.len() <= room {
        return format!("{name}{suffix}");
    }
    let half = room / 2;
    let start = &name[..name.floor_char_boundary(half)];
    let end = &name[name.ceil_char_boundary(name.len() - half)..];
    format!("{start}{end}{suffix}")
}

struct Transaction<'a> {
    calls: &'a FileCalls<'a>,
    token: CancellationToken,
    journal: Vec<Step>,
    /// Every path a file has been set aside to, with the path it had.
    asides: HashMap<PathBuf, PathBuf>,
    originals: Vec<Original>,
    /// Files `--force` replaced, to delete once every original is gone.
    replaced: Vec<PathBuf>,
}

impl Transaction<'_> {
    /// Rename `path` out of the way, beside itself.
    fn set_aside(&mut self, path: &Path) -> Result<PathBuf> {
        let name = playlist::file_name_of(path);
        let aside = (0_u32..)
            .map(|number| path.with_file_name(aside_name(&name, number)))
            .find(|aside| fs::symlink_metadata(aside).is_err())
            .ok_or_else(|| {
                RomWeaverError::Validation(format!("cannot set `{}` aside", path.display()))
            })?;
        self.rename(path, &aside).io_op(IoOp::Write, path)?;
        self.asides.insert(aside.clone(), path.to_path_buf());
        Ok(aside)
    }

    /// Schedule `source` for deletion. It is renamed first, which fails wherever deleting it
    /// would, while a rollback can still undo everything.
    fn retire(&mut self, source: &Path, copy: Option<&Path>) -> Result<()> {
        let aside = if self.asides.contains_key(source) {
            source.to_path_buf()
        } else {
            self.set_aside(source)?
        };
        self.originals.push(Original {
            aside,
            copy: copy.map(Path::to_path_buf),
        });
        Ok(())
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
            match fs::create_dir(dir) {
                Ok(()) => self.journal.push(Step::MadeDir(dir.clone())),
                // Such as `new/..`, which exists once `new` does.
                Err(_) if dir.is_dir() => {}
                Err(error) => return Err(RomWeaverError::io_path(IoOp::CreateDir, dir, error)),
            }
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
                    self.retire(source, Some(target))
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
        // Only a target `check` saw may be replaced. One that appears later stops the run.
        let existing: Vec<bool> = changes
            .iter()
            .map(|op| op.replaces && fs::symlink_metadata(&op.target).is_ok())
            .collect();
        for ((op, source), exists) in changes.iter().zip(&sources).zip(existing) {
            self.token.check()?;
            self.create_parent(&op.target)?;
            if exists {
                let replaced = self.set_aside(&op.target)?;
                self.replaced.push(replaced);
            }
            self.place(op, source.as_deref(), mode, generate)?;
        }
        Ok(())
    }

    /// Keep the new files, then delete the originals and the replaced files. Returns a warning
    /// for each replaced file that could not be deleted.
    fn commit(&mut self) -> Result<Vec<String>> {
        for step in &self.journal {
            if let Step::Created(path) = step {
                rom_weaver_core::complete_in_progress_output(path);
            }
        }
        // A forced second Ctrl-C deletes the registered outputs, and only follows a cancel. So a
        // run not cancelled by now still has them all.
        self.token.check()?;
        rom_weaver_core::mark_changes_committed();
        self.delete_originals()?;
        let mut warnings = Vec::new();
        for path in &self.replaced {
            if let Err(error) = fs::remove_file(path) {
                warnings.push(format!(
                    "the new files are in place, but `{}` could not be removed: {error}",
                    path.display()
                ));
            }
        }
        Ok(warnings)
    }

    /// Delete the moved originals. When one cannot be deleted, those already gone are put back
    /// so the run can be rolled back.
    fn delete_originals(&mut self) -> Result<()> {
        let mut kept: Vec<(&Path, Kept)> = Vec::with_capacity(self.originals.len());
        let mut failure = None;
        for original in &self.originals {
            let aside = original.aside.as_path();
            let data = match &original.copy {
                Some(copy) => Ok(Kept::Copy(copy)),
                None => fs::read(aside).map(Kept::Bytes),
            };
            let removed = data.and_then(|data| {
                kept.push((aside, data));
                (self.calls.remove)(aside)
            });
            if let Err(error) = removed {
                failure = Some(RomWeaverError::io_path(IoOp::Write, aside, error));
                break;
            }
        }
        let Some(error) = failure else {
            return Ok(());
        };
        let lost: Vec<String> = kept
            .iter()
            .filter(|(aside, _)| fs::symlink_metadata(aside).is_err())
            .filter_map(|(aside, data)| {
                let error = data.restore(aside).err()?;
                let original = self.asides.get(*aside).map_or(*aside, PathBuf::as_path);
                Some(format!("`{}`: {error}", original.display()))
            })
            .collect();
        if lost.is_empty() {
            return Err(error);
        }
        // The new files are then the only good copies, so none of them is removed.
        let stranded = self.restore_set_aside_files();
        self.journal.clear();
        let mut message = format!(
            "{error}; the new files are kept, because these originals could not be put back: {}",
            lost.join(", ")
        );
        if !stranded.is_empty() {
            message = format!(
                "{message}; these files are left under temporary names: {}",
                stranded.join(", ")
            );
        }
        Err(RomWeaverError::Validation(message))
    }

    /// Give each set-aside file its own name back where that is free. Returns those left.
    fn restore_set_aside_files(&self) -> Vec<String> {
        let mut stranded: Vec<String> = self
            .asides
            .iter()
            .filter(|(aside, _)| fs::symlink_metadata(aside).is_ok())
            .filter_map(|(aside, original)| {
                rename_to_free_name(self.calls, aside, original).err()?;
                Some(format!(
                    "`{}` (was `{}`)",
                    aside.display(),
                    original.display()
                ))
            })
            .collect();
        stranded.sort();
        stranded
    }

    /// Sources that hold a new name leave it first, so swapped and case-only names work.
    fn free_taken_names(&mut self, ops: &[FileOp], sources: &mut [Option<PathBuf>]) -> Result<()> {
        let target_names = ops
            .iter()
            .map(|op| folded_key(&op.target))
            .collect::<Result<HashSet<_>>>()?;
        // Only a target that exists can be one of the sources, so a large rename into free names
        // does not compare every pair of files.
        let existing: Vec<&Path> = ops
            .iter()
            .map(|op| op.target.as_path())
            .filter(|target| target.exists())
            .collect();
        for path in sources.iter_mut().flatten() {
            // Names that differ only by case can be one file, whatever its inode numbers say.
            let is_taken = target_names.contains(&folded_key(path)?)
                || existing
                    .iter()
                    .any(|target| paths_refer_to_same_file(path, target));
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
                (self.calls.write)(&mut file, text.as_bytes())
                    .and_then(|()| (self.calls.sync)(&file))
                    .io_op(IoOp::Write, target)?;
                if mode == TransferMode::Move
                    && let Some(source) = source
                {
                    self.retire(source, None)?;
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
                    Step::Created(path) => {
                        let removed = fs::remove_file(path);
                        // An original may be renamed back to this path, so a cancelled run
                        // MUST NOT delete what is there.
                        rom_weaver_core::complete_in_progress_output(path);
                        removed
                            .err()
                            .map(|error| format!("`{}`: {error}", path.display()))
                    }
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
    let matches = rom_weaver_core::files_equal_cancelable(source, copy, token).map_err(
        |error| match error {
            RomWeaverError::Io(error) => RomWeaverError::io_path(IoOp::Inspect, copy, error),
            other => other,
        },
    )?;
    if !matches {
        return Err(RomWeaverError::Validation(format!(
            "the copy `{}` does not match `{}`; the original is kept",
            copy.display(),
            source.display()
        )));
    }
    Ok(())
}

/// Carry out a plan [`check`] accepted. A failed or cancelled run restores every file it can.
/// Returns a warning for each replaced file that could not be deleted afterward.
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
        asides: HashMap::new(),
        originals: Vec::new(),
        replaced: Vec::new(),
    };
    let outcome = transaction
        .run(ops, mode, generate)
        .and_then(|()| transaction.commit());
    match outcome {
        Ok(warnings) => {
            debug!(files = ops.len(), ?mode, "placed files");
            Ok(warnings)
        }
        Err(error) => {
            let failures = transaction.roll_back();
            if failures.is_empty() {
                return Err(error);
            }
            Err(RomWeaverError::Validation(format!(
                "{error}; undoing the changes also failed for {}",
                failures.join(", ")
            )))
        }
    }
}

#[cfg(test)]
#[path = "../tests/unit/relocate.rs"]
mod tests;
