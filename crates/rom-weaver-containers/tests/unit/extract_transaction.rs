use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use super::{LibarchiveExtractTask, LibarchiveExtractTransaction};
use crate::test_support::TempPath;

fn temp_dir() -> TempPath {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let dir = TempPath::new(std::env::temp_dir().join(format!(
        "rom-weaver-extract-transaction-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )));
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn file_task(index: usize, relative_path: &str) -> LibarchiveExtractTask {
    let relative_path = PathBuf::from(relative_path);
    LibarchiveExtractTask {
        index,
        archive_name: relative_path.to_string_lossy().into_owned(),
        entry_path: relative_path.to_string_lossy().into_owned(),
        output_path: relative_path.clone(),
        write_path: relative_path.clone(),
        relative_path,
        is_dir: false,
        logical_bytes: Some(3),
        solid_block: None,
        decoder_bytes: None,
    }
}

/// Stage `names`, writing decoded bytes for all but the ones in `undecoded`, whose install fails.
fn stage(
    transaction: &LibarchiveExtractTransaction<'_>,
    names: &[&str],
    undecoded: &[&str],
) -> Vec<LibarchiveExtractTask> {
    let tasks = names
        .iter()
        .enumerate()
        .map(|(index, name)| file_task(index, name))
        .collect::<Vec<_>>();
    let staged = transaction.stage_tasks(&tasks).expect("stage tasks");
    for (name, task) in names.iter().zip(&staged) {
        if !undecoded.contains(name) {
            fs::write(&task.write_path, b"new").expect("write staged output");
        }
    }
    staged
}

/// Every path below `root`, sorted, with folders ending in `/`.
fn tree(root: &Path) -> Vec<String> {
    fn visit(root: &Path, directory: &Path, paths: &mut Vec<String>) {
        for entry in fs::read_dir(directory).expect("read directory") {
            let path = entry.expect("directory entry").path();
            let name = path
                .strip_prefix(root)
                .expect("path below root")
                .to_string_lossy()
                .replace('\\', "/");
            if path.is_dir() {
                paths.push(format!("{name}/"));
                visit(root, &path, paths);
            } else {
                paths.push(name);
            }
        }
    }
    let mut paths = Vec::new();
    visit(root, root, &mut paths);
    paths.sort();
    paths
}

#[test]
fn a_failed_extract_removes_the_folders_it_made_and_no_others() {
    let root = temp_dir();
    fs::create_dir_all(root.join("mine/empty")).expect("existing folder");
    fs::write(root.join("mine/save.srm"), b"old").expect("existing file");
    let mut transaction =
        LibarchiveExtractTransaction::new(&root, true, "zip").expect("transaction");
    let staged = stage(
        &transaction,
        &[
            "fresh/deep/a.bin",
            "mine/b.bin",
            "mine/save.srm",
            "late.bin",
        ],
        &["late.bin"],
    );

    let error = transaction
        .commit(&staged)
        .expect_err("a missing decoded file fails the commit")
        .to_string();
    drop(transaction);

    assert!(error.contains("late.bin"), "{error}");
    assert!(!error.contains("rollback failed"), "{error}");
    assert_eq!(tree(&root), ["mine/", "mine/empty/", "mine/save.srm"]);
    assert_eq!(
        fs::read(root.join("mine/save.srm")).expect("read original"),
        b"old"
    );
}

#[test]
fn a_failed_extract_keeps_a_file_someone_added_to_its_new_folder() {
    let root = temp_dir();
    let mut transaction =
        LibarchiveExtractTransaction::new(&root, false, "zip").expect("transaction");
    let staged = stage(&transaction, &["fresh/a.bin"], &[]);
    transaction
        .commit_file(&staged[0])
        .expect("install the first file");
    fs::write(root.join("fresh/notes.txt"), b"mine").expect("add a file");

    assert_eq!(transaction.rollback(), Ok(()));
    drop(transaction);

    assert_eq!(tree(&root), ["fresh/", "fresh/notes.txt"]);
}

#[test]
fn an_original_that_cannot_go_back_stays_in_the_backup_folder() {
    let root = temp_dir();
    let destination = root.join("a.bin");
    fs::write(&destination, b"the only copy").expect("existing file");
    let mut transaction =
        LibarchiveExtractTransaction::new(&root, true, "zip").expect("transaction");
    let backup_dir = transaction.backup_dir.clone();
    let staged = stage(&transaction, &["a.bin"], &[]);
    transaction
        .commit_file(&staged[0])
        .expect("replace the original");
    // A folder with something in it now blocks the way back.
    fs::remove_file(&destination).expect("remove installed file");
    fs::create_dir(&destination).expect("block with a folder");
    fs::write(destination.join("other.txt"), b"other").expect("fill the folder");

    let error = transaction.rollback().expect_err("the original is blocked");
    drop(transaction);

    let kept = tree(&backup_dir);
    assert_eq!(kept.len(), 1, "only the original is kept: {kept:?}");
    let backup = backup_dir.join(&kept[0]);
    assert!(
        error.contains("restore") && error.contains(&backup.display().to_string()),
        "the error must say where the original is: {error}"
    );
    assert_eq!(
        fs::read(&backup).expect("read the kept original"),
        b"the only copy"
    );
    assert_eq!(
        fs::read(destination.join("other.txt")).expect("read blocking file"),
        b"other"
    );
}

#[test]
fn an_extract_never_replaces_a_folder_with_a_file_or_a_file_with_a_folder() {
    for (entry, reason) in [
        ("roms", "refusing to replace non-file extraction output"),
        (
            "roms/game.bin/track.bin",
            "refusing to replace non-directory extraction parent",
        ),
    ] {
        for overwrite in [true, false] {
            let root = temp_dir();
            fs::create_dir(root.join("roms")).expect("existing folder");
            fs::write(root.join("roms/game.bin"), b"old").expect("existing file");
            let mut transaction =
                LibarchiveExtractTransaction::new(&root, overwrite, "zip").expect("transaction");
            let staged = stage(&transaction, &["first.bin", entry], &[]);

            let error = transaction
                .commit(&staged)
                .expect_err("the paths clash")
                .to_string();
            drop(transaction);

            assert!(error.contains(reason), "{entry}: {error}");
            assert_eq!(tree(&root), ["roms/", "roms/game.bin"], "{entry}");
            assert_eq!(
                fs::read(root.join("roms/game.bin")).expect("read original"),
                b"old"
            );
        }
    }
}

#[cfg(unix)]
#[test]
fn an_original_keeps_its_name_until_its_replacement_is_installed() {
    let root = temp_dir();
    let original = root.join("a.bin");
    let backup = root.join("backup.bin");
    fs::write(&original, b"old").expect("existing file");

    super::backup_extract_output(&original, &backup).expect("back up");

    assert_eq!(fs::read(&original).expect("read original"), b"old");
    assert_eq!(fs::read(&backup).expect("read backup"), b"old");
    super::restore_extract_backup(&backup, &original).expect("restore over itself");
    assert_eq!(fs::read(&original).expect("read restored"), b"old");
}

#[cfg(unix)]
#[test]
fn staging_removal_never_deletes_through_a_link() {
    let root = temp_dir();
    let outside = temp_dir();
    fs::write(outside.join("keep.bin"), b"keep").expect("outside file");
    let transaction =
        LibarchiveExtractTransaction::new(&root, false, "zip").expect("start transaction");
    fs::remove_dir(&transaction.staged_outputs_dir).expect("remove staging new");
    std::os::unix::fs::symlink(&*outside, &transaction.staged_outputs_dir).expect("link");

    drop(transaction);

    assert_eq!(tree(&outside), ["keep.bin"]);
    assert_eq!(tree(&root), Vec::<String>::new());
}

/// The cleanup a forced second Ctrl-C runs right before the process ends. It closes the
/// process-wide registry, so each case runs in its own process.
mod forced_exit {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    use rom_weaver_core::{
        kept_originals_dirs, register_originals_dir, remove_in_progress_outputs,
        remove_live_temp_dirs,
    };

    use super::*;

    const CHILD: &str = "ROM_WEAVER_EXTRACT_FORCED_EXIT_CHILD";

    /// Whether this is the child process. The parent runs `test` in one and checks it.
    fn is_child(test: &str) -> bool {
        if std::env::var_os(CHILD).is_some() {
            return true;
        }
        let name = format!(
            "{}::{test}",
            module_path!().split_once("::").expect("module path").1
        );
        let output = Command::new(std::env::current_exe().expect("test executable"))
            .args(["--exact", &name, "--nocapture"])
            .env(CHILD, "1")
            .stdin(Stdio::null())
            .output()
            .expect("run the forced exit case");
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(output.status.success(), "{stdout}\n{stderr}");
        assert!(stdout.contains("1 passed; 0 failed"), "{stdout}");
        false
    }

    #[test]
    fn while_decoding_removes_the_staging_folder() {
        if !is_child("while_decoding_removes_the_staging_folder") {
            return;
        }
        let root = temp_dir();
        fs::write(root.join("a.bin"), b"old").expect("existing file");
        let transaction =
            LibarchiveExtractTransaction::new(&root, true, "zip").expect("transaction");
        stage(&transaction, &["a.bin", "b.bin"], &[]);

        remove_live_temp_dirs();
        remove_in_progress_outputs();

        assert_eq!(tree(&root), ["a.bin"]);
        assert_eq!(fs::read(root.join("a.bin")).expect("read"), b"old");
        assert_eq!(kept_originals_dirs(), Vec::<PathBuf>::new());
        std::mem::forget(transaction);
    }

    #[test]
    fn while_replacing_files_waits_until_none_is_missing() {
        if !is_child("while_replacing_files_waits_until_none_is_missing") {
            return;
        }
        const FILES: usize = 300;
        let root = temp_dir();
        let names = (0..FILES)
            .map(|index| format!("{index}.bin"))
            .collect::<Vec<_>>();
        for name in &names {
            fs::write(root.join(name), b"old").expect("existing file");
        }
        let names = names.iter().map(String::as_str).collect::<Vec<_>>();
        let mut transaction =
            LibarchiveExtractTransaction::new(&root, true, "zip").expect("transaction");
        let staged = stage(&transaction, &names, &[]);
        let backup_dir = transaction.backup_dir.clone();

        std::thread::scope(|scope| {
            let commit = scope.spawn(|| transaction.commit(&staged));
            let deadline = Instant::now() + Duration::from_secs(30);
            while !fs::read_dir(&backup_dir).is_ok_and(|mut entries| entries.next().is_some()) {
                assert!(Instant::now() < deadline, "the commit never started");
            }

            remove_live_temp_dirs();
            remove_in_progress_outputs();

            let left = tree(&root);
            assert_eq!(left.len(), FILES, "{:?}", left.first());
            for name in &names {
                assert_eq!(fs::read(root.join(name)).expect(name), b"new", "{name}");
            }
            assert_eq!(kept_originals_dirs(), Vec::<PathBuf>::new());
            commit.join().expect("commit thread").expect("commit");
        });
    }

    #[test]
    fn never_removes_originals_and_says_where_they_are() {
        if !is_child("never_removes_originals_and_says_where_they_are") {
            return;
        }
        let root = temp_dir();
        fs::write(root.join("a.bin"), b"the only copy").expect("existing file");
        let mut transaction =
            LibarchiveExtractTransaction::new(&root, true, "zip").expect("transaction");
        let staged = stage(&transaction, &["a.bin", "b.bin"], &[]);
        transaction.commit_file(&staged[0]).expect("replace");
        // Tracked too, but it holds nothing, so there is nothing to report.
        register_originals_dir(&root.join("missing"));

        remove_live_temp_dirs();
        remove_in_progress_outputs();

        let backup = transaction.backup_dir.join("0");
        assert_eq!(fs::read(backup).expect("read original"), b"the only copy");
        assert!(!transaction.staged_outputs_dir.exists());
        assert_eq!(kept_originals_dirs(), [transaction.backup_dir.clone()]);
        std::mem::forget(transaction);
    }
}
