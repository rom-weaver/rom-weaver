//! Test-only helpers shared by the unit suites.

use std::{
    fs,
    io::{self, Write as _},
    ops::Deref,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc,
    },
    time::Duration,
};

/// A scratch directory removed when the guard drops, with unique paths per test.
pub(crate) struct TempDir(PathBuf);

impl TempDir {
    pub(crate) fn new(label: &str) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let base = std::env::temp_dir();
        for _ in 0..100 {
            let sequence = NEXT.fetch_add(1, Ordering::Relaxed);
            let path = base.join(format!(
                "rom-weaver-{label}-{}-{sequence}",
                std::process::id()
            ));
            match fs::create_dir(&path) {
                Ok(()) => return Self(path),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => panic!("create temporary directory: {error}"),
            }
        }
        panic!("find a unique temporary directory");
    }

    pub(crate) fn path(&self) -> &Path {
        &self.0
    }

    pub(crate) fn join(&self, name: impl AsRef<Path>) -> PathBuf {
        self.0.join(name)
    }
}

impl Deref for TempDir {
    type Target = Path;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// A scratch file or directory path removed when the guard drops, so it is cleaned up after a
/// passing test, a failed assertion, and a panic. Nothing is created here; tests create what
/// they need, and an explicit removal inside the test stays harmless.
pub(crate) struct TempPath(PathBuf);

impl TempPath {
    pub(crate) fn new(path: PathBuf) -> Self {
        Self(path)
    }
}

impl Deref for TempPath {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.0
    }
}

impl AsRef<Path> for TempPath {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempPath {
    fn drop(&mut self) {
        if self.0.is_dir() {
            let _ = fs::remove_dir_all(&self.0);
        } else {
            let _ = fs::remove_file(&self.0);
        }
    }
}

/// Ends the test process when it is not dropped in time. A loop that stops advancing would hang
/// its test thread, and enough of them would keep every later test from starting.
pub(crate) struct Deadline {
    /// Dropping it disconnects the channel, which ends the wait.
    _finished: mpsc::Sender<()>,
}

impl Deadline {
    pub(crate) fn start(work: &'static str) -> Self {
        let (finished, wait) = mpsc::channel();
        std::thread::spawn(move || {
            if wait.recv_timeout(Duration::from_secs(60)) == Err(mpsc::RecvTimeoutError::Timeout) {
                // Written to the real stderr: libtest captures `eprintln!` and the exit discards it.
                let _ = writeln!(io::stderr(), "{work} did not finish within 60 seconds");
                std::process::exit(101);
            }
        });
        Self {
            _finished: finished,
        }
    }
}
