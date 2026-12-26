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
    let backup = transaction.backup_dir.join("0");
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
