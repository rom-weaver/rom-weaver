use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Read, Seek, SeekFrom, Write},
    num::NonZeroU64,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    thread,
    thread::ThreadId,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};

use crate::parallel_heap::{parallel_heap_reserve, reserve_parallel_heap, wasm_heap_pages};
use crate::{IoOp, IoResultExt, Result, RomWeaverError, worker_builder};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileChunk {
    pub index: u64,
    pub offset: u64,
    pub len: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChunkPlanner {
    chunk_size: NonZeroU64,
}

impl ChunkPlanner {
    pub fn new(chunk_size: u64) -> Result<Self> {
        let chunk_size = NonZeroU64::new(chunk_size).ok_or_else(|| {
            RomWeaverError::Validation("chunk size must be greater than zero".into())
        })?;
        Ok(Self { chunk_size })
    }

    pub fn chunk_size(&self) -> u64 {
        self.chunk_size.get()
    }

    pub fn plan(&self, file_len: u64) -> Vec<FileChunk> {
        if file_len == 0 {
            return Vec::new();
        }

        let chunk_size = self.chunk_size();
        let chunk_count = file_len.div_ceil(chunk_size);
        (0..chunk_count)
            .map(|index| {
                let offset = index * chunk_size;
                let remaining = file_len.saturating_sub(offset);
                let len = remaining.min(chunk_size);
                FileChunk { index, offset, len }
            })
            .collect()
    }
}

pub const DEFAULT_CHUNK_SIZE_BYTES: u64 = 1 << 20;
pub const DEFAULT_BLOCK_CACHE_SIZE_BYTES: usize = 1 << 20;
pub const DEFAULT_BLOCK_CACHE_MAX_BLOCKS: usize = 32;

static NEXT_TEMP_NAMESPACE_ID: AtomicU64 = AtomicU64::new(1);

/// Random u64 fixed once per process/wasm instance, folded into every temp namespace so two
/// concurrent instances sharing an OPFS root cannot mint the same directory. `RandomState` seeds a
/// SipHash keyed from OS entropy (getrandom under the hood); finishing an empty hasher yields a
/// random value with no extra dependency.
fn namespace_entropy() -> u64 {
    use std::{
        hash::{BuildHasher, Hasher},
        sync::OnceLock,
    };
    static INSTANCE_ENTROPY: OnceLock<u64> = OnceLock::new();
    *INSTANCE_ENTROPY.get_or_init(|| {
        std::collections::hash_map::RandomState::new()
            .build_hasher()
            .finish()
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OrderedStreamingMessages {
    pub worker_closed: &'static str,
    pub result_closed: &'static str,
}

pub fn bounded_items_for_threads(effective_threads: usize) -> usize {
    let threads = effective_threads.max(1);
    threads.saturating_mul(2).max(2)
}

/// The shared output-overwrite guard. Every command that writes a named output
/// checks this before doing any work, so `--force` means the same thing and the
/// refusal reads the same everywhere.
pub fn ensure_output_available(output_path: &Path, overwrite: bool) -> Result<()> {
    check_output_available(output_path, overwrite)?;
    // Nothing was there, so a cancelled run may safely delete whatever it
    // wrote here. A dangling link occupies the name and belongs to the user.
    if !output_path.exists() && fs::symlink_metadata(output_path).is_err() {
        crate::register_in_progress_output(output_path);
    }
    Ok(())
}

/// True when the paths name one file. It covers equal or canonical paths, and the same device
/// and inode (hard links, bind mounts).
pub fn paths_refer_to_same_file(left: &Path, right: &Path) -> bool {
    left == right
        || matches!(
            (fs::canonicalize(left), fs::canonicalize(right)),
            (Ok(left), Ok(right)) if left == right
        )
        || native_file_identity_matches(left, right)
}

// Unix compares metadata. `same_file` would open a named pipe and wait for its other end.
// On Windows `same_file` compares volume serial and file index. The std equivalents are
// unstable (`windows_by_handle`, rust-lang/rust#63010).
// WASI has neither, so no two paths match there.
pub fn native_file_identity_matches(left: &Path, right: &Path) -> bool {
    #[cfg(target_family = "wasm")]
    {
        let _ = (left, right);
        false
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        matches!(
            (fs::metadata(left), fs::metadata(right)),
            (Ok(left), Ok(right)) if (left.dev(), left.ino()) == (right.dev(), right.ino())
        )
    }
    #[cfg(windows)]
    {
        same_file::is_same_file(left, right).unwrap_or(false)
    }
}

/// Creates `path` and any missing parents. On Unix, only their owner can open the new ones.
pub fn create_private_dir_all(path: &Path) -> std::io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.recursive(true).create(path)
}

/// The checks of [`ensure_output_available`] without claiming the name, for a dry run
/// that writes nothing.
pub fn check_output_available(output_path: &Path, overwrite: bool) -> Result<()> {
    if !output_path.exists() {
        return Ok(());
    }
    // `--force` cannot replace a directory, so name the real problem instead of
    // failing later with a path-less "Is a directory" or a misleading refusal.
    if output_path.is_dir() {
        return Err(RomWeaverError::Validation(format!(
            "output `{}` is a directory; choose a different --output path",
            output_path.display()
        )));
    }
    if overwrite {
        return Ok(());
    }
    Err(overwrite_refusal(output_path))
}

/// Refuses a dangling link: it occupies the name, and `--force` must not write through it.
pub fn ensure_output_not_dangling(output_path: &Path, overwrite: bool) -> Result<()> {
    if output_path.exists() || fs::symlink_metadata(output_path).is_err() {
        return Ok(());
    }
    if !overwrite {
        return Err(overwrite_refusal(output_path));
    }
    Err(RomWeaverError::Validation(format!(
        "cannot overwrite dangling symlink `{}`; remove it or choose a different output path",
        output_path.display()
    )))
}
/// The failure for an input path that does not exist.
pub fn input_not_found(path: &Path) -> RomWeaverError {
    RomWeaverError::coded(
        crate::ERROR_CODE_INPUT_NOT_FOUND,
        format!("input path does not exist: `{}`", path.display()),
    )
}

/// The refusal for an output that exists and was not forced, for callers whose own
/// occupancy check sees what [`ensure_output_available`] does not (a dangling link).
pub fn overwrite_refusal(output_path: &Path) -> RomWeaverError {
    RomWeaverError::coded(
        crate::ERROR_CODE_OUTPUT_EXISTS,
        format!(
            "refusing to overwrite existing output `{}` (pass --force to overwrite it)",
            output_path.display()
        ),
    )
}

/// Where a command writes an output that may replace an existing file. A new output
/// is written in place. Replacing a writable regular file goes through a new hidden
/// sibling that [`StagedOutput::commit`] renames over it, so a run that fails or is
/// cancelled leaves the original as it was. Dropping an uncommitted output removes the
/// sibling. The output is written in place, without that protection, when a rename could
/// lose something: other hard links, or metadata a new file would not get. Metadata here
/// means owner, group, extended attributes, ACLs, and macOS file flags. The same applies
/// where no sibling can be made or removed for reasons other than space. A full
/// volume fails at staging or while writing the sibling. A bind-mounted target is copied
/// in place, which a full volume can leave partly written.
/// Native only: the browser never replaces an existing output.
#[derive(Debug)]
pub struct StagedOutput {
    target: PathBuf,
    staged: Option<PathBuf>,
}

impl StagedOutput {
    pub fn new(output: &Path) -> Result<Self> {
        Self::with_sibling(output, |staged| {
            OpenOptions::new().write(true).create_new(true).open(staged)
        })
    }

    fn with_sibling(
        output: &Path,
        create: impl Fn(&Path) -> std::io::Result<File>,
    ) -> Result<Self> {
        let in_place = || Self {
            target: output.to_path_buf(),
            staged: None,
        };
        // Devices, directories, and files this process cannot write keep failing (or
        // writing) the way they always did; a rename would replace a read-only file.
        let metadata = match fs::metadata(output) {
            Ok(metadata) if metadata.is_file() => metadata,
            _ => return Ok(in_place()),
        };
        if cfg!(target_arch = "wasm32") || OpenOptions::new().write(true).open(output).is_err() {
            return Ok(in_place());
        }
        // A rename would leave other hard links pointing at the old content, even
        // when the volume is too full to create a sibling for the metadata checks.
        #[cfg(all(unix, not(target_family = "wasm")))]
        if std::os::unix::fs::MetadataExt::nlink(&metadata) > 1 {
            return Ok(in_place());
        }
        let target = Self::replaced_file(output)?;
        let parent = target.parent().unwrap_or_else(|| Path::new(""));
        let name = target
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let staged = crate::with_output_creation(&crate::process_cancellation_token(), || {
            let staged = Self::claim_sibling(output, parent, &name, create)?;
            if let Some(staged) = &staged {
                // A forced second Ctrl-C skips `Drop`, so track the sibling for that exit.
                crate::register_live_temp_dir(staged);
            }
            Ok(staged)
        })?;
        let Some(staged) = staged else {
            return Ok(in_place());
        };
        // The claimed sibling is a new, empty file beside the original, so it shows what
        // a rename would keep.
        let lost = crate::output_replace::rename_would_lose(&target, &metadata, &staged);
        // A macOS ACL can deny deleting the sibling, which would also stop the rename.
        let removed = fs::remove_file(&staged);
        if let Err(error) = &removed {
            tracing::debug!(%error, staged = %staged.display(), "the empty sibling stays");
        }
        let undeletable = removed
            .is_err()
            .then_some("a new file in the directory could not be removed");
        if let Some(reason) = lost.or(undeletable) {
            crate::unregister_live_temp_dir(&staged);
            tracing::debug!(output = %output.display(), reason, "replacing the output in place");
            return Ok(in_place());
        }
        tracing::debug!(
            output = %output.display(),
            staged = %staged.display(),
            "staging output that replaces an existing file"
        );
        Ok(Self {
            target,
            staged: Some(staged),
        })
    }

    /// The file to replace: the one a symlink points at, as writing through the link would.
    fn replaced_file(output: &Path) -> Result<PathBuf> {
        let is_symlink = fs::symlink_metadata(output)
            .io_op(IoOp::Inspect, output)?
            .file_type()
            .is_symlink();
        if is_symlink {
            fs::canonicalize(output).io_op(IoOp::Inspect, output)
        } else {
            Ok(output.to_path_buf())
        }
    }

    /// Claims a free sibling name by creating an empty file there, which also proves the
    /// directory takes the name. The caller removes it, so the writer creates a new
    /// output there.
    fn claim_sibling(
        output: &Path,
        parent: &Path,
        name: &str,
        create: impl Fn(&Path) -> std::io::Result<File>,
    ) -> Result<Option<PathBuf>> {
        for index in 0usize.. {
            let staged = parent.join(format!(".rw-partial-{index}-{name}"));
            match create(&staged) {
                Ok(_) => return Ok(Some(staged)),
                Err(error) => match error.kind() {
                    ErrorKind::AlreadyExists => {}
                    // Writing in place would truncate the original before running out of space.
                    ErrorKind::StorageFull | ErrorKind::QuotaExceeded => {
                        return Err(RomWeaverError::io_path(IoOp::Write, output, error));
                    }
                    _ => {
                        tracing::debug!(
                            %error,
                            staged = %staged.display(),
                            "cannot stage beside the original; writing in place"
                        );
                        return Ok(None);
                    }
                },
            }
        }
        Ok(None)
    }

    /// The path to write the output to.
    pub fn path(&self) -> &Path {
        self.staged.as_deref().unwrap_or(&self.target)
    }

    pub fn is_staged(&self) -> bool {
        self.staged.is_some()
    }

    /// Flushes the output. Call it on every part of a set before the first commit.
    /// A full disk then replaces none of them.
    pub fn sync(&self) -> Result<()> {
        // Opening a named pipe to flush it waits for a writer.
        if fs::metadata(self.path()).is_ok_and(|metadata| !metadata.is_file()) {
            return Ok(());
        }
        self.keep_permissions();
        sync_staged(self.path()).io_op(IoOp::Write, &self.target)
    }

    /// Commits a set, flushing every output first so a full disk replaces none of them.
    pub fn commit_all(outputs: Vec<Self>) -> Result<()> {
        outputs.iter().try_for_each(Self::sync)?;
        outputs.into_iter().try_for_each(Self::commit)
    }

    /// Moves a staged output over the file it replaces; a no-op for an output written
    /// in place. On failure the original is left as it was.
    pub fn commit(self) -> Result<()> {
        self.commit_with(sync_staged)
    }

    /// Gives the sibling the replaced file's permissions. A copy can carry a read-only mode.
    fn keep_permissions(&self) {
        if let Some(staged) = &self.staged
            && let Ok(metadata) = fs::metadata(&self.target)
        {
            let _ = fs::set_permissions(staged, metadata.permissions());
        }
    }

    fn commit_with(mut self, sync: impl FnOnce(&Path) -> std::io::Result<()>) -> Result<()> {
        self.keep_permissions();
        let Some(staged) = self.staged.take() else {
            return Ok(());
        };
        let replaced = sync(&staged)
            .and_then(|()| replace_file(&staged, &self.target, |from, to| fs::rename(from, to)))
            .io_op(IoOp::Write, &self.target);
        // Gone after a rename; left over after a copy or a failure.
        let _ = fs::remove_file(&staged);
        crate::unregister_live_temp_dir(&staged);
        tracing::debug!(
            target = %self.target.display(),
            committed = replaced.is_ok(),
            "staged output committed"
        );
        replaced
    }
}

/// Flushes `staged` to storage. Network filesystems can report a full disk only then,
/// after every write succeeded.
fn sync_staged(staged: &Path) -> std::io::Result<()> {
    // Windows flushes only a writable handle. Unix takes any, and the file may be read-only.
    match OpenOptions::new()
        .read(cfg!(unix))
        .write(!cfg!(unix))
        .open(staged)
        .and_then(|file| flush_to_storage(&file))
    {
        // Some filesystems cannot sync.
        Err(error)
            if matches!(
                error.kind(),
                ErrorKind::InvalidInput | ErrorKind::Unsupported
            ) =>
        {
            tracing::debug!(staged = %staged.display(), %error, "cannot sync the staged output");
            Ok(())
        }
        result => result,
    }
}

/// `File::sync_all` fails on macOS network (SMB) shares, which support only a plain `fsync`.
#[cfg(target_os = "macos")]
fn flush_to_storage(file: &File) -> std::io::Result<()> {
    use std::os::fd::AsRawFd;
    loop {
        // SAFETY: `file` keeps the descriptor open for the whole call.
        if unsafe { libc::fsync(file.as_raw_fd()) } == 0 {
            return Ok(());
        }
        let error = std::io::Error::last_os_error();
        if error.kind() == ErrorKind::Interrupted {
            continue;
        }
        if error.raw_os_error() == Some(libc::ENOTSUP) {
            return Err(ErrorKind::Unsupported.into());
        }
        return Err(error);
    }
}

#[cfg(not(target_os = "macos"))]
fn flush_to_storage(file: &File) -> std::io::Result<()> {
    file.sync_all()
}

/// Renames `staged` over `target`. A file mounted over the target (a bind mount)
/// cannot be replaced, so the finished content is copied into it in place instead.
fn replace_file(
    staged: &Path,
    target: &Path,
    rename: impl FnOnce(&Path, &Path) -> std::io::Result<()>,
) -> std::io::Result<()> {
    match rename(staged, target) {
        Err(error)
            if matches!(
                error.kind(),
                ErrorKind::ResourceBusy | ErrorKind::CrossesDevices
            ) =>
        {
            tracing::debug!(
                target = %target.display(),
                %error,
                "the output cannot be replaced; copying into it in place"
            );
            fs::copy(staged, target).map(|_| ())
        }
        result => result,
    }
}

impl Drop for StagedOutput {
    fn drop(&mut self) {
        if let Some(staged) = self.staged.take() {
            let _ = fs::remove_file(&staged);
            crate::unregister_live_temp_dir(&staged);
        }
    }
}

pub fn create_extract_output_file(output_path: &Path, overwrite: bool) -> Result<File> {
    if overwrite {
        return File::create(output_path).io_op(IoOp::Create, output_path);
    }
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output_path)
        .map_err(|error| {
            // `create_new` fails for two very different reasons. Only an existing
            // file is an overwrite refusal; a denied directory reported as one
            // sends the user hunting for a file that was never there.
            if error.kind() == ErrorKind::AlreadyExists {
                return overwrite_refusal(output_path);
            }
            RomWeaverError::io_path(IoOp::Create, output_path, error)
        })
}

pub fn file_starts_with(source: &Path, signature: &[u8]) -> bool {
    let mut bytes = vec![0u8; signature.len()];
    if let Ok(mut file) = File::open(source) {
        return file.read_exact(&mut bytes).is_ok() && bytes == signature;
    }
    false
}

/// Run `op` until it finishes with anything other than `Interrupted`.
///
/// A signal handler installed without `SA_RESTART` (libFuzzer's timers, or a host process's)
/// makes an in-flight syscall fail with `EINTR`. Only use this for operations that are safe to
/// repeat after failing that way.
pub fn retry_interrupted<T>(mut op: impl FnMut() -> std::io::Result<T>) -> std::io::Result<T> {
    // WASI does not deliver signals, so nothing interrupts I/O there; keep the module small.
    #[cfg(target_arch = "wasm32")]
    return op();
    #[cfg(not(target_arch = "wasm32"))]
    loop {
        match op() {
            Err(error) if error.kind() == ErrorKind::Interrupted => {
                tracing::trace!("io interrupted by a signal; retrying");
            }
            result => return result,
        }
    }
}

/// Fill `buffer` from `reader`, returning less than its length only when the input ends first.
///
/// A single `read` may return a short count or fail with `Interrupted`; this retries both, so
/// the result depends only on the input's bytes.
pub fn read_full(reader: &mut dyn Read, buffer: &mut [u8]) -> std::io::Result<usize> {
    let mut filled = 0;
    while filled < buffer.len() {
        match retry_interrupted(|| reader.read(&mut buffer[filled..]))? {
            0 => break,
            read => filled += read,
        }
    }
    Ok(filled)
}

const FILES_EQUAL_BUFFER_BYTES: usize = 64 * 1024;

/// True when both files have the same length and bytes. Compares lengths first, then reads in
/// chunks and stops at the first difference.
pub fn files_equal(left: &Path, right: &Path) -> Result<bool> {
    files_equal_cancelable(left, right, &crate::CancellationToken::new())
}

/// Like [`files_equal`], but checks `token` before each chunk.
pub fn files_equal_cancelable(
    left: &Path,
    right: &Path,
    token: &crate::CancellationToken,
) -> Result<bool> {
    if fs::metadata(left)?.len() != fs::metadata(right)?.len() {
        return Ok(false);
    }
    let mut left_file = File::open(left)?;
    let mut right_file = File::open(right)?;
    let mut left_buffer = vec![0u8; FILES_EQUAL_BUFFER_BYTES];
    let mut right_buffer = vec![0u8; FILES_EQUAL_BUFFER_BYTES];
    loop {
        token.check()?;
        let left_read = read_full(&mut left_file, &mut left_buffer)?;
        let right_read = read_full(&mut right_file, &mut right_buffer)?;
        if left_buffer[..left_read] != right_buffer[..right_read] {
            return Ok(false);
        }
        if left_read == 0 {
            return Ok(true);
        }
    }
}

/// Read up to `limit` bytes, returning fewer only when the input ends first. See [`read_full`].
pub fn read_up_to<R: Read>(mut reader: R, limit: usize) -> std::io::Result<Vec<u8>> {
    let mut bytes = vec![0u8; limit];
    let filled = read_full(&mut reader, &mut bytes)?;
    bytes.truncate(filled);
    Ok(bytes)
}

/// `std::io::copy` that resumes after `Interrupted`.
///
/// On Linux, `io::copy` between files runs `copy_file_range`, `sendfile`, or `splice`, and std
/// returns their `EINTR` instead of retrying it. Bytes already moved have advanced both file
/// offsets (and any `Take` limit), so calling again continues where it stopped.
pub fn copy_retrying_interrupted<R: Read + ?Sized, W: Write + ?Sized>(
    reader: &mut R,
    writer: &mut W,
) -> std::io::Result<()> {
    retry_interrupted(|| std::io::copy(reader, writer)).map(drop)
}

/// Copy `reader` to `writer` in 64 KiB blocks, checking `token`
/// around every block, and flush at EOF. Returns the bytes copied. A cancellation that
/// lands during a write wins over that write's error, so Ctrl-C is not reported as a
/// broken pipe.
pub fn copy_cancelable<R: Read + ?Sized, W: Write + ?Sized>(
    reader: &mut R,
    writer: &mut W,
    token: &crate::CancellationToken,
) -> Result<u64> {
    let mut buffer = [0; 64 * 1024];
    let mut bytes = 0_u64;
    loop {
        token.check()?;
        let count = match reader.read(&mut buffer) {
            Err(error) if error.kind() == ErrorKind::Interrupted => continue,
            result => result?,
        };
        if count == 0 {
            writer.flush()?;
            return Ok(bytes);
        }
        let written = writer.write_all(&buffer[..count]);
        token.check()?;
        written?;
        bytes += count as u64;
    }
}

/// `std::fs::copy` that retries after `Interrupted`; it uses the same kernel copy as
/// [`copy_retrying_interrupted`]. Each retry restarts the copy from the beginning.
pub fn copy_file_retrying_interrupted(from: &Path, to: &Path) -> std::io::Result<u64> {
    #[cfg(target_arch = "wasm32")]
    return fs::copy(from, to);
    #[cfg(not(target_arch = "wasm32"))]
    copy_file_retrying_with(from, to, |from, to| fs::copy(from, to))
}

/// [`copy_file_retrying_interrupted`] whose failure names the path at fault: `from` when it
/// cannot be opened, otherwise `to`.
pub fn copy_file_naming_paths(from: &Path, to: &Path) -> Result<u64> {
    copy_file_retrying_interrupted(from, to).map_err(|error| match File::open(from) {
        Ok(_) => RomWeaverError::io_path(IoOp::Create, to, error),
        Err(open_error) => RomWeaverError::io_path(IoOp::Open, from, open_error),
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn copy_file_retrying_with(
    from: &Path,
    to: &Path,
    mut copy: impl FnMut(&Path, &Path) -> std::io::Result<u64>,
) -> std::io::Result<u64> {
    let mut attempted = false;
    retry_interrupted(|| {
        // The interrupted attempt already created `to` with the source's mode; a read-only
        // source would make reopening it fail, so drop that partial copy first.
        if std::mem::replace(&mut attempted, true) {
            let _ = fs::remove_file(to);
        }
        copy(from, to)
    })
}

/// Compress queued tasks until the queue closes, a task fails, or the collector goes away.
fn run_ordered_compress_worker<TWork, TOutput, TWorkerState>(
    work_rx: &Mutex<mpsc::Receiver<(usize, TWork)>>,
    result_tx: mpsc::SyncSender<Result<(usize, TOutput)>>,
    make_worker_state: &impl Fn() -> TWorkerState,
    compress_task: &impl Fn(&mut TWorkerState, usize, TWork) -> Result<TOutput>,
) {
    let mut worker_state =
        match std::panic::catch_unwind(std::panic::AssertUnwindSafe(make_worker_state)) {
            Ok(worker_state) => worker_state,
            Err(_) => {
                let _ = result_tx.send(Err(RomWeaverError::Validation(
                    "ordered compression worker panicked while initializing".to_string(),
                )));
                return;
            }
        };
    loop {
        let received = {
            let guard = work_rx.lock().unwrap_or_else(|err| err.into_inner());
            guard.recv()
        };
        let Ok((index, work)) = received else {
            break;
        };
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            compress_task(&mut worker_state, index, work)
        }))
        .unwrap_or_else(|_| {
            Err(RomWeaverError::Validation(format!(
                "ordered compression worker panicked while processing task {index}"
            )))
        })
        .map(|output| (index, output));
        let failed = outcome.is_err();
        if result_tx.send(outcome).is_err() || failed {
            break;
        }
    }
}

pub fn ordered_streaming_compress<
    Tasks,
    TTask,
    TWork,
    TOutput,
    TWorkerState,
    ReadTask,
    MakeWorkerState,
    CompressTask,
    CollectOutput,
>(
    tasks: Tasks,
    effective_threads: usize,
    messages: OrderedStreamingMessages,
    mut read_task: ReadTask,
    make_worker_state: MakeWorkerState,
    compress_task: CompressTask,
    mut collect_output: CollectOutput,
) -> Result<()>
where
    Tasks: IntoIterator<Item = TTask>,
    Tasks::IntoIter: ExactSizeIterator,
    TWork: Send,
    TOutput: Send,
    MakeWorkerState: Fn() -> TWorkerState + Sync,
    CompressTask: Fn(&mut TWorkerState, usize, TWork) -> Result<TOutput> + Sync,
    ReadTask: FnMut(usize, TTask) -> Result<TWork>,
    CollectOutput: FnMut(usize, TOutput) -> Result<()>,
{
    let mut tasks = tasks.into_iter();
    let total = tasks.len();
    if total == 0 {
        return Ok(());
    }

    // `effective_threads` is the compute-worker budget: spawn that many workers and let the calling
    // thread (which reads source data and collects/hashes results - e.g. CHD create folds the raw
    // SHA-1 here) coordinate on top. The coordinator is intentionally not subtracted from the
    // worker count, so a configured budget of N runs N parallel compressors.
    let worker_count = effective_threads.max(1).min(total);
    let inflight = bounded_items_for_threads(worker_count).max(1);
    let (work_tx, work_rx) = mpsc::sync_channel::<(usize, TWork)>(inflight);
    let work_rx = Mutex::new(work_rx);
    let (result_tx, result_rx) = mpsc::sync_channel::<Result<(usize, TOutput)>>(inflight);

    // Each spawn below allocates a worker stack while earlier workers already run, so without a
    // reservation the heap grows mid-section and can trap a sibling on browser wasi-threads.
    reserve_parallel_heap(parallel_heap_reserve(worker_count));
    let heap_pages_before = wasm_heap_pages();
    let outcome = thread::scope(|scope| -> Result<()> {
        let mut started = 0usize;
        for index in 0..worker_count {
            let work_rx = &work_rx;
            let result_tx = result_tx.clone();
            let make_worker_state = &make_worker_state;
            let compress_task = &compress_task;
            let worker = move || {
                run_ordered_compress_worker(work_rx, result_tx, make_worker_state, compress_task)
            };
            if let Err(error) =
                worker_builder(index).and_then(|builder| builder.spawn_scoped(scope, worker))
            {
                // Each further attempt would only wait out the browser pool's spawn timeout.
                tracing::debug!(started, worker_count, %error, "ordered streaming worker refused");
                break;
            }
            started += 1;
        }
        drop(result_tx);

        if started == 0 {
            let mut worker_state = make_worker_state();
            for (index, task) in tasks.enumerate() {
                let work = read_task(index, task)?;
                collect_output(index, compress_task(&mut worker_state, index, work)?)?;
            }
            return Ok(());
        }

        let mut next_to_read = 0usize;
        let mut next_to_collect = 0usize;
        let mut outstanding = 0usize;
        let mut pending = BTreeMap::<usize, TOutput>::new();
        let mut pipeline_error: Option<RomWeaverError> = None;

        while next_to_collect < total {
            while pipeline_error.is_none() && outstanding < inflight && next_to_read < total {
                let Some(task) = tasks.next() else {
                    pipeline_error = Some(RomWeaverError::Validation(
                        "ordered compression pipeline task iterator ended early".into(),
                    ));
                    break;
                };
                match read_task(next_to_read, task) {
                    Ok(work) => {
                        if work_tx.send((next_to_read, work)).is_err() {
                            pipeline_error =
                                Some(RomWeaverError::Validation(messages.worker_closed.into()));
                            break;
                        }
                        next_to_read += 1;
                        outstanding += 1;
                    }
                    Err(error) => {
                        pipeline_error = Some(error);
                        break;
                    }
                }
            }

            if pipeline_error.is_some() || outstanding == 0 {
                break;
            }

            if let Some(output) = pending.remove(&next_to_collect) {
                if let Err(error) = collect_output(next_to_collect, output) {
                    pipeline_error = Some(error);
                    break;
                }
                next_to_collect += 1;
                outstanding -= 1;
                continue;
            }

            match result_rx.recv() {
                Ok(Ok((index, output))) => {
                    if index >= total {
                        pipeline_error = Some(RomWeaverError::Validation(format!(
                            "ordered compression pipeline produced out-of-range task {index} for {total} tasks"
                        )));
                        break;
                    }
                    if index < next_to_collect || pending.insert(index, output).is_some() {
                        pipeline_error = Some(RomWeaverError::Validation(format!(
                            "ordered compression pipeline produced duplicate task {index}"
                        )));
                        break;
                    }

                    while let Some(output) = pending.remove(&next_to_collect) {
                        if let Err(error) = collect_output(next_to_collect, output) {
                            pipeline_error = Some(error);
                            break;
                        }
                        next_to_collect += 1;
                        outstanding -= 1;
                    }
                }
                Ok(Err(error)) => {
                    pipeline_error = Some(error);
                    break;
                }
                Err(_) => {
                    pipeline_error =
                        Some(RomWeaverError::Validation(messages.result_closed.into()));
                    break;
                }
            }
        }

        drop(work_tx);
        while result_rx.recv().is_ok() {}

        match pipeline_error {
            Some(error) => Err(error),
            None => Ok(()),
        }
    });
    tracing::debug!(
        worker_count,
        heap_pages_before = ?heap_pages_before,
        heap_pages_after = ?wasm_heap_pages(),
        "ordered streaming compress workers joined"
    );
    outcome
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct IoWatermark {
    pub current_bytes: usize,
    pub max_bytes: usize,
}

impl IoWatermark {
    pub fn add_bytes(&mut self, bytes: usize) {
        self.current_bytes = self.current_bytes.saturating_add(bytes);
        self.max_bytes = self.max_bytes.max(self.current_bytes);
    }

    pub fn release_bytes(&mut self, bytes: usize) {
        self.current_bytes = self.current_bytes.saturating_sub(bytes);
    }
}

pub struct OrderedChunkWriter<W: Write> {
    writer: W,
    next_index: u64,
    max_reorder_items: usize,
    pending: BTreeMap<u64, Vec<u8>>,
    watermark: IoWatermark,
}

impl<W: Write> OrderedChunkWriter<W> {
    pub fn new(writer: W, max_reorder_items: usize) -> Result<Self> {
        if max_reorder_items == 0 {
            return Err(RomWeaverError::Validation(
                "ordered writer max_reorder_items must be greater than zero".to_string(),
            ));
        }
        Ok(Self {
            writer,
            next_index: 0,
            max_reorder_items,
            pending: BTreeMap::new(),
            watermark: IoWatermark::default(),
        })
    }

    pub fn write_chunk(&mut self, index: u64, bytes: Vec<u8>) -> Result<()> {
        let inserted_len = bytes.len();
        if self.pending.insert(index, bytes).is_none() {
            self.watermark.add_bytes(inserted_len);
        }

        if self.pending.len() > self.max_reorder_items {
            return Err(RomWeaverError::Validation(format!(
                "ordered writer exceeded max reorder window: {} > {}",
                self.pending.len(),
                self.max_reorder_items
            )));
        }

        while let Some(chunk) = self.pending.remove(&self.next_index) {
            self.writer.write_all(&chunk)?;
            self.watermark.release_bytes(chunk.len());
            self.next_index = self.next_index.saturating_add(1);
        }

        Ok(())
    }

    pub fn finish(mut self) -> Result<W> {
        if !self.pending.is_empty() {
            return Err(RomWeaverError::Validation(
                "ordered writer finished with unresolved chunk gaps".to_string(),
            ));
        }
        self.writer.flush()?;
        Ok(self.writer)
    }

    pub fn watermark(&self) -> IoWatermark {
        self.watermark
    }
}

pub struct BlockCacheReader {
    file: File,
    file_len: u64,
    block_size: usize,
    max_blocks: usize,
    cache: HashMap<u64, Vec<u8>>,
    order: VecDeque<u64>,
    watermark: IoWatermark,
    source: BlockCacheReaderSource,
}

pub struct SharedBlockCacheReader {
    block_size: usize,
    file_len: u64,
    max_blocks: usize,
    state: Mutex<SharedBlockCacheState>,
    source: BlockCacheReaderSource,
}

#[derive(Default)]
struct SharedBlockCacheState {
    cache: HashMap<u64, Arc<Vec<u8>>>,
    order: VecDeque<u64>,
}

impl SharedBlockCacheReader {
    pub fn open(path: &Path, block_size: usize, max_blocks: usize) -> Result<Self> {
        BlockCacheReader::validate_options(block_size, max_blocks)?;
        let file_len = File::open(path)?.metadata()?.len();
        Ok(Self {
            block_size,
            file_len,
            max_blocks,
            state: Mutex::new(SharedBlockCacheState::default()),
            source: BlockCacheReaderSource::new(path),
        })
    }

    pub fn read_exact_at(&self, offset: u64, output: &mut [u8]) -> Result<()> {
        if output.is_empty() {
            return Ok(());
        }
        let read_len = u64::try_from(output.len()).map_err(|_| {
            RomWeaverError::Validation("requested read length overflowed u64".to_string())
        })?;
        if offset
            .checked_add(read_len)
            .is_none_or(|end| end > self.file_len)
        {
            return Err(RomWeaverError::Validation(format!(
                "read range exceeds file bounds (offset={offset}, len={})",
                output.len()
            )));
        }

        let block_size = self.block_size as u64;
        let mut copied = 0usize;
        while copied < output.len() {
            let absolute_offset = offset.saturating_add(copied as u64);
            let block_index = absolute_offset / block_size;
            let block_offset = (absolute_offset % block_size) as usize;
            let block = self.get_block(block_index)?;
            let copy_len = (block.len() - block_offset).min(output.len() - copied);
            output[copied..copied + copy_len]
                .copy_from_slice(&block[block_offset..block_offset + copy_len]);
            copied += copy_len;
        }
        Ok(())
    }

    fn get_block(&self, block_index: u64) -> Result<Arc<Vec<u8>>> {
        {
            let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
            if let Some(block) = state.cache.get(&block_index).cloned() {
                if let Some(position) = state.order.iter().position(|value| *value == block_index) {
                    state.order.remove(position);
                }
                state.order.push_back(block_index);
                return Ok(block);
            }
        }

        // Load misses outside the lock so unrelated blocks can be read in parallel. Two workers may
        // race to load the same missing block; the second insertion simply reuses the first.
        let start = block_index.saturating_mul(self.block_size as u64);
        let remaining = self.file_len.saturating_sub(start);
        let block_len = usize::try_from(remaining.min(self.block_size as u64)).map_err(|_| {
            RomWeaverError::Validation("shared block cache length overflowed usize".to_string())
        })?;
        let mut loaded = vec![0u8; block_len];
        read_exact_from_path(&self.source.path, start, &mut loaded)?;
        let loaded = Arc::new(loaded);

        let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(block) = state.cache.get(&block_index).cloned() {
            return Ok(block);
        }
        state.cache.insert(block_index, Arc::clone(&loaded));
        state.order.push_back(block_index);
        while state.order.len() > self.max_blocks {
            if let Some(evicted) = state.order.pop_front() {
                state.cache.remove(&evicted);
            }
        }
        Ok(loaded)
    }
}

impl BlockCacheReader {
    pub fn open(path: &Path, block_size: usize, max_blocks: usize) -> Result<Self> {
        Self::open_with_source(BlockCacheReaderSource::new(path), block_size, max_blocks)
    }

    fn open_with_source(
        source: BlockCacheReaderSource,
        block_size: usize,
        max_blocks: usize,
    ) -> Result<Self> {
        Self::validate_options(block_size, max_blocks)?;
        let file = File::open(&source.path)?;
        let file_len = file.metadata()?.len();
        Ok(Self {
            file,
            file_len,
            block_size,
            max_blocks,
            cache: HashMap::new(),
            order: VecDeque::new(),
            watermark: IoWatermark::default(),
            source,
        })
    }

    fn validate_options(block_size: usize, max_blocks: usize) -> Result<()> {
        if block_size == 0 {
            return Err(RomWeaverError::Validation(
                "block cache block_size must be greater than zero".to_string(),
            ));
        }
        if max_blocks == 0 {
            return Err(RomWeaverError::Validation(
                "block cache max_blocks must be greater than zero".to_string(),
            ));
        }
        Ok(())
    }

    pub fn read_exact_at(&mut self, offset: u64, output: &mut [u8]) -> Result<()> {
        if output.is_empty() {
            return Ok(());
        }
        if !self.source.is_owned_by_current_thread() {
            return self.read_exact_at_on_current_thread(offset, output);
        }
        let read_len_u64 = u64::try_from(output.len()).map_err(|_| {
            RomWeaverError::Validation("requested read length overflowed u64".to_string())
        })?;
        if offset
            .checked_add(read_len_u64)
            .is_none_or(|end| end > self.file_len)
        {
            return Err(RomWeaverError::Validation(format!(
                "read range exceeds file bounds (offset={offset}, len={})",
                output.len()
            )));
        }

        let block_size_u64 = self.block_size as u64;
        let mut copied = 0usize;
        while copied < output.len() {
            let absolute_offset = offset.saturating_add(copied as u64);
            let block_index = absolute_offset / block_size_u64;
            let block_offset = (absolute_offset % block_size_u64) as usize;
            let block = self.get_block(block_index)?;
            let available = block.len().saturating_sub(block_offset);
            let needed = output.len().saturating_sub(copied);
            let copy_len = available.min(needed);
            if copy_len == 0 {
                return Err(RomWeaverError::Validation(format!(
                    "block cache hit empty block while reading at offset {absolute_offset}"
                )));
            }
            output[copied..copied + copy_len]
                .copy_from_slice(&block[block_offset..block_offset + copy_len]);
            copied = copied.saturating_add(copy_len);
        }

        Ok(())
    }

    pub fn read_vec_at(&mut self, offset: u64, len: usize) -> Result<Vec<u8>> {
        let mut output = vec![0u8; len];
        self.read_exact_at(offset, &mut output)?;
        Ok(output)
    }

    pub fn watermark(&self) -> IoWatermark {
        self.watermark
    }

    pub fn block_size(&self) -> usize {
        self.block_size
    }

    pub fn max_blocks(&self) -> usize {
        self.max_blocks
    }

    fn get_block(&mut self, block_index: u64) -> Result<&Vec<u8>> {
        if self.cache.contains_key(&block_index) {
            self.touch_block(block_index);
            return self.cache.get(&block_index).ok_or_else(|| {
                RomWeaverError::Validation("block cache lookup failed".to_string())
            });
        }

        let start = block_index.saturating_mul(self.block_size as u64);
        self.file.seek(SeekFrom::Start(start))?;
        let block = read_up_to(&mut self.file, self.block_size)?;
        if block.is_empty() {
            return Err(RomWeaverError::Validation(format!(
                "block cache attempted to read beyond file length at block index {block_index}"
            )));
        }

        self.watermark.add_bytes(block.len());
        self.cache.insert(block_index, block);
        self.order.push_back(block_index);
        // Each load adds one block, so at most one is over the limit.
        if self.order.len() > self.max_blocks
            && let Some(evict_index) = self.order.pop_front()
            && let Some(evicted) = self.cache.remove(&evict_index)
        {
            self.watermark.release_bytes(evicted.len());
        }

        self.cache
            .get(&block_index)
            .ok_or_else(|| RomWeaverError::Validation("block cache insert failed".to_string()))
    }

    fn touch_block(&mut self, block_index: u64) {
        if let Some(position) = self.order.iter().position(|value| *value == block_index) {
            self.order.remove(position);
            self.order.push_back(block_index);
        }
    }

    fn read_exact_at_on_current_thread(&self, offset: u64, output: &mut [u8]) -> Result<()> {
        read_exact_from_path(&self.source.path, offset, output)
    }
}

fn read_exact_from_path(path: &Path, offset: u64, output: &mut [u8]) -> Result<()> {
    if output.is_empty() {
        return Ok(());
    }
    let mut file = File::open(path)?;
    let file_len = file.metadata()?.len();
    let read_len_u64 = u64::try_from(output.len()).map_err(|_| {
        RomWeaverError::Validation("requested read length overflowed u64".to_string())
    })?;
    if offset
        .checked_add(read_len_u64)
        .is_none_or(|end| end > file_len)
    {
        return Err(RomWeaverError::Validation(format!(
            "read range exceeds file bounds (offset={offset}, len={})",
            output.len()
        )));
    }
    file.seek(SeekFrom::Start(offset))?;
    file.read_exact(output)?;
    Ok(())
}

#[derive(Clone, Debug)]
struct BlockCacheReaderSource {
    path: PathBuf,
    owner_thread_id: ThreadId,
}

impl BlockCacheReaderSource {
    fn new(path: &Path) -> Self {
        Self {
            path: path.to_path_buf(),
            owner_thread_id: std::thread::current().id(),
        }
    }

    fn is_owned_by_current_thread(&self) -> bool {
        self.owner_thread_id == std::thread::current().id()
    }
}

#[derive(Debug)]
pub struct TempPathAllocator {
    root: PathBuf,
    namespace: String,
    counter: AtomicU64,
    /// True when `root` was minted for this allocator alone, so Drop may remove all of it.
    owns_root: bool,
}

impl TempPathAllocator {
    /// An allocator whose root is a fresh directory name under `parent`, unique to this run.
    /// Nothing else uses it, so Drop removes the whole root and never has to touch a shared
    /// parent that a concurrent run might be creating subdirectories in.
    pub fn new_private(parent: &Path, prefix: &str) -> Self {
        // The root is already unique, so the inner namespace can be short.
        let entropy = namespace_entropy();
        let sequence = NEXT_TEMP_NAMESPACE_ID.fetch_add(1, Ordering::Relaxed);
        let root = parent.join(format!("{prefix}-{entropy:016x}-{sequence}"));
        crate::register_live_temp_dir(&root);
        Self {
            root,
            namespace: "t".to_string(),
            counter: AtomicU64::new(0),
            owns_root: true,
        }
    }

    pub fn new(root: PathBuf) -> Self {
        #[cfg(target_family = "wasm")]
        if let Some(run_id) = browser_opfs_run_id() {
            let sequence = NEXT_TEMP_NAMESPACE_ID.fetch_add(1, Ordering::Relaxed);
            let entropy = namespace_entropy();
            return Self {
                root,
                namespace: format!("rw-{run_id}-{sequence}-{entropy:016x}"),
                counter: AtomicU64::new(0),
                owns_root: false,
            };
        }

        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or_default();
        #[cfg(target_family = "wasm")]
        let process_id = 1u32;
        #[cfg(not(target_family = "wasm"))]
        let process_id = std::process::id();
        let sequence = NEXT_TEMP_NAMESPACE_ID.fetch_add(1, Ordering::Relaxed);
        // On wasm `process_id` is a constant and the sequence counter + coarsened browser clock
        // can collide across concurrent runtime instances sharing one OPFS root, minting an
        // identical namespace so one instance's Drop removes the other's live temp dir. Mix in a
        // per-instance random u64 (SipHash-seeded from OS entropy, no new deps) to disambiguate.
        let entropy = namespace_entropy();
        let namespace = format!("rw-{timestamp}-{process_id}-{sequence}-{entropy:016x}");
        crate::register_live_temp_dir(&root.join(&namespace));
        Self {
            root,
            namespace,
            counter: AtomicU64::new(0),
            owns_root: false,
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn namespace(&self) -> &str {
        &self.namespace
    }

    pub fn next_path(&self, purpose: &str, extension: Option<&str>) -> PathBuf {
        let sequence = self.counter.fetch_add(1, Ordering::SeqCst);
        let label = purpose
            .chars()
            .map(|value| {
                if value.is_ascii_alphanumeric() || matches!(value, '-' | '_') {
                    value
                } else {
                    '-'
                }
            })
            .collect::<String>();
        let mut file_name = format!("{label}-{sequence:08}");
        if let Some(extension) = extension {
            let extension = extension.trim_start_matches('.');
            if !extension.is_empty() {
                file_name.push('.');
                file_name.push_str(extension);
            }
        }
        self.root.join(&self.namespace).join(file_name)
    }
}

#[cfg(target_family = "wasm")]
fn browser_opfs_run_id() -> Option<String> {
    let value = std::env::var("ROM_WEAVER_OPFS_RUN_ID").ok()?;
    let valid = !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'));
    valid.then_some(value)
}

impl Drop for TempPathAllocator {
    fn drop(&mut self) {
        let namespace_dir = self.root.join(&self.namespace);
        let _ = fs::remove_dir_all(&namespace_dir);
        crate::unregister_live_temp_dir(&namespace_dir);
        if self.owns_root {
            let _ = fs::remove_dir_all(&self.root);
            crate::unregister_live_temp_dir(&self.root);
        }
    }
}

#[cfg(test)]
#[path = "../tests/unit/io.rs"]
mod tests;
