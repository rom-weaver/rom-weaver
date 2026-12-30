//! The directories that hold the user's own files while a run replaces them.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

fn originals_dirs() -> &'static Mutex<Vec<PathBuf>> {
    static PATHS: OnceLock<Mutex<Vec<PathBuf>>> = OnceLock::new();
    PATHS.get_or_init(|| Mutex::new(Vec::new()))
}

/// Track a directory that holds the user's own files while a run replaces them. Cleanup MUST
/// NOT delete anything in it; a forced exit only reports it. Native only.
pub fn register_originals_dir(path: &Path) {
    if cfg!(target_arch = "wasm32") {
        return;
    }
    originals_dirs()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .push(path.to_path_buf());
}

/// Stop tracking a directory passed to [`register_originals_dir`].
pub fn unregister_originals_dir(path: &Path) {
    originals_dirs()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .retain(|registered| registered != path);
}

/// The tracked directories that still hold a file. An exit that could not put the originals
/// back uses them to say where they are.
pub fn kept_originals_dirs() -> Vec<PathBuf> {
    originals_dirs()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .iter()
        .filter(|path| fs::read_dir(path).is_ok_and(|mut entries| entries.next().is_some()))
        .cloned()
        .collect()
}
