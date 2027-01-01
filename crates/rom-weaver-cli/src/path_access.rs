//! Up-front readability and writability probes for user-supplied paths.
//!
//! Permission failures are cheap to detect and expensive to hit late: a denied
//! output directory discovered after a multi-gigabyte compress wastes the whole
//! run. These probes run during command validation, and every failure they
//! produce is a [`RomWeaverError::IoPath`], so the message names the operation,
//! the path, and - for access denials - the ownership mismatch behind it.

use std::{
    fs::{self, File, OpenOptions},
    io,
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
};

use rom_weaver_core::{
    IoOp, OperationFamily, OperationReport, RomWeaverError, RomWeaverErrorKind, ThreadExecution,
};
use tracing::trace;

use super::CliApp;

/// Why a path failed its access probe. `Missing` is separated out because
/// callers word "does not exist" differently from an access denial.
pub(super) enum PathAccessError {
    Missing,
    Denied(RomWeaverError),
}

/// Confirm `path` exists and can actually be read. Directories are probed with a
/// listing, files with an open-for-read; both are the same syscalls the command
/// itself would make moments later.
pub(super) fn check_readable(path: &Path) -> Result<(), PathAccessError> {
    let metadata = match fs::metadata(path) {
        Ok(metadata) => metadata,
        // A path whose parent directory refuses traversal is not missing, and
        // saying so would send the user looking for the wrong problem.
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return Err(PathAccessError::Missing);
        }
        Err(error) => {
            return Err(denied(IoOp::Inspect, path, error));
        }
    };

    if !PROBE_ENABLED {
        return Ok(());
    }

    let (op, probe) = if metadata.is_dir() {
        (IoOp::ReadDir, fs::read_dir(path).map(|_| ()))
    } else {
        (IoOp::Open, File::open(path).map(|_| ()))
    };
    probe.map_err(|error| denied(op, path, error))
}

/// Confirm files can be created inside `directory`, creating the directory
/// itself when it is missing. "Missing" is never an outcome here - it is either
/// created or the failure to create it is the error. Directories it creates are
/// registered for removal if the run is cancelled.
pub(super) fn check_writable_dir(directory: &Path) -> Result<(), RomWeaverError> {
    if !directory.exists() {
        let created_dirs = crate::extract_command::register_missing_dirs(directory);
        if let Err(error) = fs::create_dir_all(directory) {
            return Err(denied_error(IoOp::CreateDir, directory, error));
        }
        trace!(directory = %directory.display(), created = created_dirs.len(), "created output directory");
    }

    if !PROBE_ENABLED {
        return Ok(());
    }

    // A mode check would have to reimplement the kernel's ACL, supplementary
    // group, and read-only-mount rules. Creating and removing a file asks the
    // kernel the question directly.
    loop {
        let sequence = NEXT_PROBE_ID.fetch_add(1, Ordering::Relaxed);
        let probe = directory.join(format!(
            "{PROBE_FILE_PREFIX}-{}-{sequence}",
            std::process::id()
        ));
        match OpenOptions::new().write(true).create_new(true).open(&probe) {
            Ok(file) => {
                drop(file);
                fs::remove_file(&probe)
                    .map_err(|error| denied_error(IoOp::Write, directory, error))?;
                trace!(directory = %directory.display(), "output directory is writable");
                return Ok(());
            }
            // A collision MUST leave the existing file untouched.
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(denied_error(IoOp::Write, directory, error)),
        }
    }
}

fn denied(op: IoOp, path: &Path, error: io::Error) -> PathAccessError {
    PathAccessError::Denied(denied_error(op, path, error))
}

fn denied_error(op: IoOp, path: &Path, error: io::Error) -> RomWeaverError {
    trace!(
        path = %path.display(),
        kind = ?error.kind(),
        "path access probe failed"
    );
    RomWeaverError::io_path(op, path, error)
}

/// Wording shared by every command that rejects a directory given as an input file.
pub(super) fn input_is_directory_message(path: &Path) -> String {
    format!("input is a directory, not a file: `{}`", path.display())
}

/// A preflight failure whose message needs no `RomWeaverError` prefix; it is
/// still classified as validation so JSON consumers see one `error_kind`.
fn input_validation_failure(
    family: OperationFamily,
    format: Option<String>,
    label: String,
    thread_execution: Option<ThreadExecution>,
) -> OperationReport {
    OperationReport::failed(family, format, "validate", label, thread_execution)
        .with_error_kind(RomWeaverErrorKind::Validation)
}

/// The validation failure for a `path` that is missing or cannot be read, or
/// `None` when it can be.
fn readable_path_failure(
    family: OperationFamily,
    format: Option<String>,
    path: &Path,
    thread_execution: Option<ThreadExecution>,
) -> Option<OperationReport> {
    match check_readable(path) {
        Ok(()) => None,
        Err(PathAccessError::Missing) => Some(
            input_validation_failure(
                family,
                format,
                format!("input path does not exist: `{}`", path.display()),
                thread_execution,
            )
            .with_error_code(rom_weaver_core::ERROR_CODE_INPUT_NOT_FOUND),
        ),
        Err(PathAccessError::Denied(error)) => Some(OperationReport::failed_with_error(
            family,
            format,
            "validate",
            error,
            thread_execution,
        )),
    }
}

const PROBE_FILE_PREFIX: &str = ".rom-weaver-write-probe";
static NEXT_PROBE_ID: AtomicU64 = AtomicU64::new(0);

// The browser build reaches the filesystem through the OPFS proxy, where a file
// may hold only one handle at a time and permissions do not exist. Probing there
// would risk the real open for no information, so only `metadata` runs.
const PROBE_ENABLED: bool = cfg!(not(target_arch = "wasm32"));

impl CliApp {
    /// Preflight a user-supplied input: it must exist *and* be readable. Probing
    /// up front turns a mid-run `Permission denied (os error 13)` - possibly
    /// gigabytes into a job - into one validation failure that names the path and
    /// the identity that was refused.
    pub(super) fn require_readable_path(
        &self,
        _command: &str,
        family: OperationFamily,
        format: Option<String>,
        path: &Path,
        thread_execution: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        readable_path_failure(family, format, path, thread_execution)
    }

    /// [`Self::require_readable_path`] for an input that must be a single file:
    /// a directory fails with [`input_is_directory_message`] instead of
    /// reaching a handler that can only report "no handler matched".
    pub(super) fn require_readable_file(
        &self,
        family: OperationFamily,
        format: Option<String>,
        path: &Path,
        thread_execution: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        if let Some(report) =
            readable_path_failure(family, format.clone(), path, thread_execution.clone())
        {
            return Some(report);
        }
        path.is_dir().then(|| {
            trace!(path = %path.display(), "input is a directory");
            input_validation_failure(
                family,
                format,
                input_is_directory_message(path),
                thread_execution,
            )
        })
    }

    /// Preflight the destination a command is about to write into, creating it
    /// when missing. Checking before the work starts means a read-only output
    /// directory costs a validation error rather than an entire compress.
    pub(super) fn require_writable_output_dir(
        &self,
        _command: &str,
        family: OperationFamily,
        format: Option<String>,
        directory: &Path,
        thread_execution: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        // An empty destination means "alongside the input", which the command
        // resolves later against a directory we have already probed.
        if directory.as_os_str().is_empty() {
            return None;
        }
        check_writable_dir(directory).err().map(|error| {
            OperationReport::failed_with_error(family, format, "validate", error, thread_execution)
        })
    }

    /// [`Self::require_writable_output_dir`] for a command whose `--output` names
    /// a file: the directory that has to accept it is the file's parent.
    pub(super) fn require_writable_output_parent(
        &self,
        command: &str,
        family: OperationFamily,
        format: Option<String>,
        output: &Path,
        thread_execution: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        let parent = output.parent()?;
        self.require_writable_output_dir(command, family, format, parent, thread_execution)
    }
}

/// Final component of a path-like string that may use `/` or `\\` separators,
/// regardless of host platform (weave and archive member names are authored
/// on any OS).
pub(super) fn path_basename(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

/// Write `bytes` to `path` atomically (`.part` + rename).
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), RomWeaverError> {
    let part = path.with_extension("part");
    fs::write(&part, bytes).map_err(|error| {
        RomWeaverError::Validation(format!("failed to write `{}`: {error}", part.display()))
    })?;
    fs::rename(&part, path).map_err(|error| {
        RomWeaverError::Validation(format!("failed to finalize `{}`: {error}", path.display()))
    })
}

/// Moves the finished directory `staged` to `target`. An old `target` goes to `backup` first,
/// comes back if the move fails, and is removed once the new one is in place.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn replace_directory(
    staged: &Path,
    target: &Path,
    backup: &Path,
) -> Result<(), RomWeaverError> {
    if backup.exists() {
        fs::remove_dir_all(backup)?;
    }
    if target.exists() {
        fs::rename(target, backup)
            .map_err(|error| RomWeaverError::io_path(IoOp::Write, target, error))?;
    }
    if let Err(error) = fs::rename(staged, target) {
        if backup.exists() {
            return Err(restore_backup(backup, target, error));
        }
        return Err(RomWeaverError::io_path(IoOp::Write, target, error));
    }
    if backup.exists()
        && let Err(error) = fs::remove_dir_all(backup)
    {
        tracing::warn!(path = %backup.display(), %error, "failed to remove the replaced directory");
    }
    Ok(())
}

/// The error for a replacement that could not reach `target`, after moving `backup` back.
/// When the move back fails too, the message says where the old file is.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn restore_backup(
    backup: &Path,
    target: &Path,
    replace_error: std::io::Error,
) -> RomWeaverError {
    let error = match fs::rename(backup, target) {
        Ok(()) => replace_error,
        Err(restore_error) => {
            tracing::warn!(backup = %backup.display(), target = %target.display(), %restore_error, "could not put the old file back");
            // The kind stays, because it sets the error code and the exit code.
            std::io::Error::new(
                replace_error.kind(),
                format!(
                    "{replace_error}; the old version could not be put back ({restore_error}) and is now at `{}`",
                    backup.display()
                ),
            )
        }
    };
    RomWeaverError::io_path(rom_weaver_core::IoOp::Write, target, error)
}

#[cfg(test)]
#[path = "../tests/unit/path_access.rs"]
mod tests;
