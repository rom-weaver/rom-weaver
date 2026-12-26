use std::cell::Cell;
use std::io::Write as _;

use super::*;
use assert_fs::TempDir;

fn source_op(source: PathBuf, target: PathBuf) -> FileOp {
    FileOp {
        source: Some(source),
        target,
        content: OpContent::Source,
        replaces: false,
    }
}

fn text_op(source: Option<PathBuf>, target: PathBuf, text: &str) -> FileOp {
    FileOp {
        source,
        target,
        content: OpContent::Text(text.to_string()),
        replaces: false,
    }
}

/// Every file under `dir` with its bytes.
fn snapshot(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut files = Vec::new();
    let mut folders = vec![dir.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).expect("list") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                folders.push(path);
            } else {
                files.push((path.clone(), fs::read(&path).expect("read")));
            }
        }
    }
    files.sort();
    files
}

fn run(ops: &[FileOp], mode: TransferMode, calls: &FileCalls) -> Result<Vec<String>> {
    apply(ops, mode, &|_, _| Ok(()), calls)
}

fn write(dir: &Path, name: &str, bytes: &str) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, bytes).expect("fixture");
    path
}

/// A rename of two discs' files into a new folder, ending with a rewritten sheet and a playlist.
fn disc_ops(dir: &Path) -> Vec<FileOp> {
    let out = dir.join("out");
    vec![
        source_op(write(dir, "a.bin", "track a"), out.join("new.bin")),
        source_op(write(dir, "a.sbi", "sbi"), out.join("new.sbi")),
        text_op(
            Some(write(dir, "a.cue", "old sheet")),
            out.join("new.cue"),
            "new sheet",
        ),
        text_op(None, out.join("new.m3u"), "new.cue\n"),
    ]
}

#[test]
fn a_failed_rename_or_playlist_write_restores_every_original() {
    for failing in ["rename", "sheet", "playlist"] {
        let temp = TempDir::new().expect("temp");
        let ops = disc_ops(temp.path());
        let before = snapshot(temp.path());
        let renames = Cell::new(0);
        let rename = |from: &Path, to: &Path| {
            renames.set(renames.get() + 1);
            if failing == "rename" && renames.get() == 2 {
                return Err(io::Error::other("injected"));
            }
            fs::rename(from, to)
        };
        let write = |file: &mut fs::File, bytes: &[u8]| {
            let fails = match failing {
                "sheet" => bytes == b"new sheet",
                "playlist" => bytes == b"new.cue\n",
                _ => false,
            };
            if fails {
                return Err(io::Error::other("injected"));
            }
            file.write_all(bytes)
        };
        let calls = FileCalls {
            rename: &rename,
            write: &write,
            ..NATIVE_FILE_CALLS
        };

        let error = run(&ops, TransferMode::Move, &calls).expect_err(failing);

        assert!(error.to_string().contains("injected"), "{failing}: {error}");
        assert_eq!(snapshot(temp.path()), before, "{failing}");
        assert!(!temp.path().join("out").exists(), "{failing}");
    }
}

#[test]
fn a_failure_restores_replaced_and_swapped_files() {
    let temp = TempDir::new().expect("temp");
    let one = write(temp.path(), "one", "1");
    let two = write(temp.path(), "two", "2");
    let taken = write(temp.path(), "taken", "3");
    let mut ops = vec![
        source_op(one.clone(), two.clone()),
        source_op(two.clone(), taken.clone()),
        text_op(None, temp.path().join("list.m3u"), "list"),
    ];
    let before = snapshot(temp.path());
    let fail = |_: &mut fs::File, _: &[u8]| Err(io::Error::other("injected"));
    let calls = FileCalls {
        write: &fail,
        ..NATIVE_FILE_CALLS
    };
    check(&mut ops, TransferMode::Move, Some(true)).expect("forced plan");

    run(&ops, TransferMode::Move, &calls).expect_err("injected");
    assert_eq!(snapshot(temp.path()), before);

    ops.pop();
    run(&ops, TransferMode::Move, &NATIVE_FILE_CALLS).expect("swap");
    assert_eq!(fs::read(&two).expect("two"), b"1");
    assert_eq!(fs::read(&taken).expect("taken"), b"2");
    assert!(!one.exists());
    assert_eq!(snapshot(temp.path()).len(), 2);
}

/// Renames out of `dir` report a second filesystem; setting a file aside beside itself does not.
fn across_filesystems(from: &Path, to: &Path) -> io::Result<()> {
    if from.parent() == to.parent() {
        return fs::rename(from, to);
    }
    Err(io::ErrorKind::CrossesDevices.into())
}

#[test]
fn a_move_across_filesystems_copies_then_deletes_the_originals_only_on_success() {
    let calls = FileCalls {
        rename: &across_filesystems,
        ..NATIVE_FILE_CALLS
    };
    let temp = TempDir::new().expect("temp");
    let ops = disc_ops(temp.path());
    let before = snapshot(temp.path());
    let fail = |_: &mut fs::File, _: &[u8]| Err(io::Error::other("injected"));
    let failing = FileCalls {
        write: &fail,
        ..calls
    };
    run(&ops, TransferMode::Move, &failing).expect_err("injected");
    assert_eq!(snapshot(temp.path()), before);

    let warnings = run(&ops, TransferMode::Move, &calls).expect("move");
    assert!(warnings.is_empty(), "{warnings:?}");
    let out = temp.path().join("out");
    assert_eq!(fs::read(out.join("new.bin")).expect("bin"), b"track a");
    assert!(!temp.path().join("a.bin").exists());
    assert_eq!(snapshot(temp.path()).len(), 4);
}

#[test]
fn a_hardlink_across_filesystems_fails_without_copying() {
    let temp = TempDir::new().expect("temp");
    let ops = vec![source_op(
        write(temp.path(), "a.bin", "a"),
        temp.path().join("b.bin"),
    )];
    let cross = |_: &Path, _: &Path| Err(io::ErrorKind::CrossesDevices.into());
    let calls = FileCalls {
        hard_link: &cross,
        ..NATIVE_FILE_CALLS
    };

    let error = run(&ops, TransferMode::Hardlink, &calls).expect_err("cross device");

    assert!(error.to_string().contains("--mode copy"), "{error}");
    assert!(!temp.path().join("b.bin").exists());
}

#[test]
fn copy_and_hardlink_never_replace_an_original() {
    let temp = TempDir::new().expect("temp");
    let sheet = write(temp.path(), "a.cue", "old");
    let mut ops = vec![text_op(Some(sheet.clone()), sheet, "new")];
    for mode in [TransferMode::Copy, TransferMode::Hardlink] {
        let error = check(&mut ops, mode, Some(true)).expect_err("original");
        assert!(error.to_string().contains("original file"), "{error}");
    }
}

#[cfg(unix)]
#[test]
fn a_move_never_replaces_the_file_a_symlinked_source_points_to() {
    let temp = TempDir::new().expect("temp");
    let real = write(temp.path(), "real.bin", "data");
    let link = temp.path().join("link.bin");
    std::os::unix::fs::symlink(&real, &link).expect("symlink");
    let mut ops = vec![source_op(link, real)];

    let error = check(&mut ops, TransferMode::Move, Some(true)).expect_err("symlink");

    assert!(error.to_string().contains("is a link to"), "{error}");
}

#[test]
fn a_failed_rollback_never_overwrites_a_file_it_could_not_move_back() {
    let temp = TempDir::new().expect("temp");
    let source = write(temp.path(), "a", "original");
    let replaced = write(temp.path(), "b", "replaced");
    let mut ops = vec![
        source_op(source.clone(), replaced.clone()),
        text_op(None, temp.path().join("list.m3u"), "list"),
    ];
    check(&mut ops, TransferMode::Move, Some(true)).expect("forced plan");
    let fail = |_: &mut fs::File, _: &[u8]| Err(io::Error::other("injected"));
    // Moving the original back to its name fails too.
    let stuck = |from: &Path, to: &Path| {
        if to == source {
            return Err(io::Error::other("stuck"));
        }
        fs::rename(from, to)
    };
    let calls = FileCalls {
        rename: &stuck,
        write: &fail,
        ..NATIVE_FILE_CALLS
    };

    let error = run(&ops, TransferMode::Move, &calls).expect_err("injected");

    assert!(
        error.to_string().contains("could not be moved back"),
        "{error}"
    );
    let kept: Vec<Vec<u8>> = snapshot(temp.path())
        .into_iter()
        .map(|(_, bytes)| bytes)
        .collect();
    // `b` keeps the original; the file it replaced stays set aside.
    assert_eq!(kept, [b"original".to_vec(), b"replaced".to_vec()]);
    assert_eq!(fs::read(&replaced).expect("b"), b"original");
}

#[test]
fn a_move_swaps_two_names_and_restores_them_on_failure() {
    let temp = TempDir::new().expect("temp");
    let one = write(temp.path(), "one", "1");
    let two = write(temp.path(), "two", "2");
    let mut ops = vec![
        source_op(one.clone(), two.clone()),
        source_op(two.clone(), one.clone()),
        text_op(None, temp.path().join("list.m3u"), "list"),
    ];
    let before = snapshot(temp.path());
    let fail = |_: &mut fs::File, _: &[u8]| Err(io::Error::other("injected"));
    let calls = FileCalls {
        write: &fail,
        ..NATIVE_FILE_CALLS
    };
    check(&mut ops, TransferMode::Move, None).expect("a swap needs no --force");

    run(&ops, TransferMode::Move, &calls).expect_err("injected");
    assert_eq!(snapshot(temp.path()), before);

    ops.pop();
    run(&ops, TransferMode::Move, &NATIVE_FILE_CALLS).expect("swap");
    assert_eq!(fs::read(&one).expect("one"), b"2");
    assert_eq!(fs::read(&two).expect("two"), b"1");
    assert_eq!(snapshot(temp.path()).len(), 2);
}

/// `Game.bin` is either free, or a second name of `game.bin` as a case-insensitive filesystem
/// makes it, where `rename` alone does nothing.
#[test]
fn a_case_only_rename_keeps_the_file() {
    for is_same_file in [false, true] {
        let temp = TempDir::new().expect("temp");
        let source = write(temp.path(), "game.bin", "data");
        let target = temp.path().join("Game.bin");
        // A case-insensitive filesystem already resolves the new name to the source.
        if is_same_file && !target.exists() {
            fs::hard_link(&source, &target).expect("link");
        }
        let mut ops = vec![source_op(source, target.clone())];
        check(&mut ops, TransferMode::Move, None).expect("plan");

        run(&ops, TransferMode::Move, &NATIVE_FILE_CALLS).expect("rename");

        assert_eq!(
            snapshot(temp.path()),
            [(target, b"data".to_vec())],
            "{is_same_file}"
        );
    }
}

#[test]
fn a_move_refuses_one_file_under_two_names() {
    let temp = TempDir::new().expect("temp");
    let source = write(temp.path(), "a.bin", "a");
    let mut aliases = vec![source.clone()];
    #[cfg(unix)]
    {
        let link = temp.path().join("link.bin");
        std::os::unix::fs::symlink(&source, &link).expect("symlink");
        let folder = temp.path().join("folder");
        std::os::unix::fs::symlink(temp.path(), &folder).expect("folder symlink");
        aliases.extend([link, folder.join("a.bin")]);
    }
    for alias in aliases {
        let mut ops = vec![
            source_op(source.clone(), temp.path().join("one.bin")),
            source_op(alias.clone(), temp.path().join("two.bin")),
        ];

        let error = check(&mut ops, TransferMode::Move, None).expect_err("one file, two names");

        assert!(
            error.to_string().contains("two names"),
            "{}: {error}",
            alias.display()
        );
    }
}

#[cfg(unix)]
#[test]
fn a_relative_symlink_is_not_moved_or_linked_into_a_dangling_name() {
    let temp = TempDir::new().expect("temp");
    write(temp.path(), "real.bin", "data");
    let link = temp.path().join("link.bin");
    std::os::unix::fs::symlink("real.bin", &link).expect("symlink");
    let target = temp.path().join("out").join("game.bin");
    let mut ops = vec![source_op(link, target.clone())];

    let error = check(&mut ops, TransferMode::Move, None).expect_err("relative link");
    assert!(error.to_string().contains("relative link"), "{error}");

    run(&ops, TransferMode::Hardlink, &NATIVE_FILE_CALLS).expect("hardlink");
    assert_eq!(fs::read(&target).expect("linked file"), b"data");
}

#[test]
fn a_file_that_appears_during_the_run_is_not_replaced() {
    let temp = TempDir::new().expect("temp");
    let late = temp.path().join("late");
    let ops = vec![
        FileOp {
            source: None,
            target: temp.path().join("generated"),
            content: OpContent::Generated(0),
            replaces: false,
        },
        text_op(None, late.clone(), "ours"),
    ];
    let generate = |_: usize, _: &Path| {
        fs::write(&late, "theirs").expect("late file");
        Ok(())
    };

    apply(&ops, TransferMode::Copy, &generate, &NATIVE_FILE_CALLS).expect_err("taken");

    assert_eq!(snapshot(temp.path()), [(late, b"theirs".to_vec())]);
}

/// Reruns the calling test alone in a child process, since the cancel token and the registry of
/// in-progress outputs are process-wide. True in the parent, which has nothing left to do.
fn ran_in_own_process(test: &str) -> bool {
    const CHILD: &str = "ROM_WEAVER_RELOCATE_TEST_CHILD";
    if std::env::var_os(CHILD).is_some() {
        return false;
    }
    let (_, module) = module_path!().split_once("::").expect("module");
    let output = std::process::Command::new(std::env::current_exe().expect("test binary"))
        .args([&format!("{module}::{test}"), "--exact", "--nocapture"])
        .env(CHILD, "1")
        .output()
        .expect("child test");
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && stdout.contains("1 passed"),
        "{stdout}{}",
        String::from_utf8_lossy(&output.stderr)
    );
    true
}

#[test]
fn a_cancel_cleanup_after_a_rollback_keeps_the_restored_files() {
    if ran_in_own_process("a_cancel_cleanup_after_a_rollback_keeps_the_restored_files") {
        return;
    }
    let fail = |file: &mut fs::File, bytes: &[u8]| {
        if bytes == b"fail" {
            return Err(io::Error::other("injected"));
        }
        file.write_all(bytes)
    };
    let calls = FileCalls {
        write: &fail,
        ..NATIVE_FILE_CALLS
    };
    let temp = TempDir::new().expect("temp");
    let sheet = write(temp.path(), "a.cue", "old sheet");
    let one = write(temp.path(), "one", "1");
    let two = write(temp.path(), "two", "2");
    let taken = write(temp.path(), "taken", "old");
    let failing = || text_op(None, temp.path().join("list.m3u"), "fail");
    let cases = [
        (
            TransferMode::Move,
            vec![
                text_op(Some(sheet.clone()), sheet.clone(), "new sheet"),
                source_op(one.clone(), two.clone()),
                source_op(two.clone(), one.clone()),
                failing(),
            ],
        ),
        (
            TransferMode::Copy,
            vec![source_op(one.clone(), taken.clone()), failing()],
        ),
    ];
    let before = snapshot(temp.path());
    for (mode, ops) in cases {
        run(&ops, mode, &calls).expect_err("injected");
        // What `finish_run` does when the run was cancelled.
        rom_weaver_core::remove_in_progress_outputs();

        assert_eq!(snapshot(temp.path()), before, "{mode:?}");
    }
}

#[test]
fn a_cancel_seen_before_the_originals_are_deleted_restores_them() {
    if ran_in_own_process("a_cancel_seen_before_the_originals_are_deleted_restores_them") {
        return;
    }
    // The playlist is the last file written, so no later step sees the cancel first.
    let cancel = |file: &mut fs::File, bytes: &[u8]| {
        if bytes == b"new.cue\n" {
            rom_weaver_core::process_cancellation_token().cancel();
        }
        file.write_all(bytes)
    };
    let calls = FileCalls {
        rename: &across_filesystems,
        write: &cancel,
        ..NATIVE_FILE_CALLS
    };
    let temp = TempDir::new().expect("temp");
    let ops = disc_ops(temp.path());
    let before = snapshot(temp.path());

    let error = run(&ops, TransferMode::Move, &calls).expect_err("cancelled");
    rom_weaver_core::remove_in_progress_outputs();

    assert!(matches!(error, RomWeaverError::Cancelled), "{error}");
    assert_eq!(snapshot(temp.path()), before);
}

#[cfg(unix)]
#[test]
fn a_move_across_filesystems_from_a_read_only_folder_changes_nothing() {
    use std::os::unix::fs::PermissionsExt;
    let calls = FileCalls {
        rename: &across_filesystems,
        ..NATIVE_FILE_CALLS
    };
    let temp = TempDir::new().expect("temp");
    let locked = temp.path().join("locked");
    fs::create_dir(&locked).expect("folder");
    let out = temp.path().join("out");
    let ops = vec![
        source_op(write(temp.path(), "free", "f"), out.join("free")),
        source_op(write(&locked, "stuck", "s"), out.join("stuck")),
    ];
    let before = snapshot(temp.path());
    let deleted = Cell::new(false);
    let remove = |path: &Path| {
        deleted.set(true);
        fs::remove_file(path)
    };
    let calls = FileCalls {
        remove: &remove,
        ..calls
    };
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).expect("read-only");

    let result = run(&ops, TransferMode::Move, &calls);
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("writable");

    result.expect_err("the original cannot be removed");
    assert_eq!(snapshot(temp.path()), before);
    assert!(!deleted.get(), "no original is deleted");
}

/// [`disc_ops`] and one more moved file, so a copied original and a rewritten sheet are both
/// deleted before the last one.
fn disc_ops_and_one_more(dir: &Path) -> Vec<FileOp> {
    let mut ops = disc_ops(dir);
    ops.push(source_op(write(dir, "z.sbi", "z"), dir.join("out/z.sbi")));
    ops
}

#[test]
fn an_original_that_cannot_be_deleted_brings_back_those_already_deleted() {
    for deletes_anyway in [false, true] {
        let temp = TempDir::new().expect("temp");
        let ops = disc_ops_and_one_more(temp.path());
        let before = snapshot(temp.path());
        let removes = Cell::new(0);
        let remove = |path: &Path| {
            removes.set(removes.get() + 1);
            if removes.get() < 4 || deletes_anyway {
                fs::remove_file(path)?;
            }
            if removes.get() == 4 {
                return Err(io::Error::other("injected"));
            }
            Ok(())
        };
        let calls = FileCalls {
            rename: &across_filesystems,
            remove: &remove,
            ..NATIVE_FILE_CALLS
        };

        let error = run(&ops, TransferMode::Move, &calls).expect_err("injected");

        assert!(error.to_string().contains("injected"), "{error}");
        assert_eq!(snapshot(temp.path()), before, "{deletes_anyway}");
    }
}

#[cfg(unix)]
#[test]
fn an_original_that_cannot_be_put_back_keeps_every_new_file() {
    use std::os::unix::fs::PermissionsExt;
    let temp = TempDir::new().expect("temp");
    let ops = disc_ops_and_one_more(temp.path());
    let copy = temp.path().join("out/new.bin");
    let removes = Cell::new(0);
    let remove = |path: &Path| {
        removes.set(removes.get() + 1);
        if removes.get() == 4 {
            fs::set_permissions(&copy, fs::Permissions::from_mode(0o000))?;
            return Err(io::Error::other("injected"));
        }
        fs::remove_file(path)
    };
    let calls = FileCalls {
        rename: &across_filesystems,
        remove: &remove,
        ..NATIVE_FILE_CALLS
    };

    let error = run(&ops, TransferMode::Move, &calls).expect_err("injected");

    assert!(error.to_string().contains("new files are kept"), "{error}");
    fs::set_permissions(&copy, fs::Permissions::from_mode(0o644)).expect("readable");
    assert_eq!(fs::read(&copy).expect("bin"), b"track a");
    for name in ["new.sbi", "new.cue", "new.m3u", "z.sbi"] {
        assert!(temp.path().join("out").join(name).exists(), "{name}");
    }
}

#[test]
fn a_forced_exit_while_originals_are_deleted_keeps_the_new_files() {
    if ran_in_own_process("a_forced_exit_while_originals_are_deleted_keeps_the_new_files") {
        return;
    }
    let temp = TempDir::new().expect("temp");
    let ops = disc_ops(temp.path());
    // What a second Ctrl-C does before it exits.
    let remove = |path: &Path| {
        rom_weaver_core::remove_in_progress_outputs();
        fs::remove_file(path)
    };
    let calls = FileCalls {
        rename: &across_filesystems,
        remove: &remove,
        ..NATIVE_FILE_CALLS
    };

    run(&ops, TransferMode::Move, &calls).expect("move");

    assert_eq!(snapshot(temp.path()).len(), 4);
    assert!(temp.path().join("out/new.bin").exists());
}

#[test]
fn a_target_that_appears_after_the_check_is_not_set_aside() {
    for force in [None, Some(false), Some(true)] {
        let temp = TempDir::new().expect("temp");
        let source = write(temp.path(), "a.bin", "track");
        let target = temp.path().join("b.bin");
        let mut ops = vec![source_op(source, target)];
        check(&mut ops, TransferMode::Move, force).expect("free target");
        write(temp.path(), "b.bin", "someone else's");
        let before = snapshot(temp.path());

        run(&ops, TransferMode::Move, &NATIVE_FILE_CALLS).expect_err("appeared");

        assert_eq!(snapshot(temp.path()), before, "{force:?}");
    }
}

#[test]
fn a_rewritten_sheet_is_synced_before_its_original_is_deleted() {
    let temp = TempDir::new().expect("temp");
    let ops = disc_ops(temp.path());
    let before = snapshot(temp.path());
    let fail = |_: &fs::File| Err(io::Error::other("no sync"));
    let calls = FileCalls {
        sync: &fail,
        ..NATIVE_FILE_CALLS
    };

    let error = run(&ops, TransferMode::Move, &calls).expect_err("not synced");

    assert!(error.to_string().contains("no sync"), "{error}");
    assert_eq!(snapshot(temp.path()), before);
}

/// A case-insensitive filesystem that gives each spelling its own inode: the two files stand for
/// one entry, so renaming or removing either spelling takes both.
#[test]
fn a_case_only_sheet_rename_keeps_the_new_sheet_when_the_inodes_differ() {
    let temp = TempDir::new().expect("temp");
    let source = write(temp.path(), "gämé.cue", "old sheet");
    let target = temp.path().join("GÄMÉ.cue");
    write(temp.path(), "GÄMÉ.cue", "old sheet");
    let twin = |path: &Path| {
        let other = if path == source { &target } else { &source };
        if path == source || path == target {
            let _ = fs::remove_file(other);
        }
    };
    let rename = |from: &Path, to: &Path| {
        fs::rename(from, to)?;
        twin(from);
        Ok(())
    };
    let remove = |path: &Path| {
        fs::remove_file(path)?;
        twin(path);
        Ok(())
    };
    let calls = FileCalls {
        rename: &rename,
        remove: &remove,
        ..NATIVE_FILE_CALLS
    };
    let mut ops = vec![text_op(Some(source.clone()), target.clone(), "new sheet")];
    check(&mut ops, TransferMode::Move, Some(true)).expect("forced");

    run(&ops, TransferMode::Move, &calls).expect("renamed");

    assert_eq!(
        snapshot(temp.path()),
        [(target.clone(), b"new sheet".to_vec())]
    );
}

#[cfg(unix)]
#[test]
fn a_restore_that_fails_still_restores_the_rest_and_names_temporary_files() {
    use std::os::unix::fs::PermissionsExt;
    let temp = TempDir::new().expect("temp");
    let mut ops = disc_ops_and_one_more(temp.path());
    fs::create_dir(temp.path().join("out")).expect("out");
    write(temp.path(), "out/new.sbi", "replaced");
    check(&mut ops, TransferMode::Move, Some(true)).expect("forced");
    let copy = temp.path().join("out/new.bin");
    let removes = Cell::new(0);
    let remove = |path: &Path| {
        removes.set(removes.get() + 1);
        if removes.get() == 4 {
            fs::set_permissions(&copy, fs::Permissions::from_mode(0o000))?;
            return Err(io::Error::other("injected"));
        }
        fs::remove_file(path)
    };
    let calls = FileCalls {
        rename: &across_filesystems,
        remove: &remove,
        ..NATIVE_FILE_CALLS
    };

    let error = run(&ops, TransferMode::Move, &calls)
        .expect_err("injected")
        .to_string();

    fs::set_permissions(&copy, fs::Permissions::from_mode(0o644)).expect("readable");
    for (name, bytes) in [("a.sbi", "sbi"), ("a.cue", "old sheet"), ("z.sbi", "z")] {
        assert_eq!(
            fs::read_to_string(temp.path().join(name)).ok().as_deref(),
            Some(bytes),
            "{name}: {error}"
        );
    }
    assert!(error.contains("a.bin"), "{error}");
    let left: Vec<_> = snapshot(temp.path())
        .into_iter()
        .filter(|(path, _)| path.to_string_lossy().contains("rw-aside"))
        .collect();
    assert_eq!(left.len(), 1, "{error}");
    assert_eq!(left[0].1, b"replaced");
    assert!(error.contains(&left[0].0.display().to_string()), "{error}");
}

#[test]
fn a_set_aside_name_still_tells_the_tracks_of_a_disc_apart() {
    let title = "Shin Megami Tensei - Persona (USA)";
    let long_title = "\u{e9}".repeat(118);
    for title in [title, &long_title] {
        let [one, two] = [1, 2].map(|track| aside_name(&format!("{title} (Track {track}).bin"), 0));

        assert_ne!(one, two);
        assert!(one.contains(" (Track 1).bin.rw-aside-"), "{one}");
        assert!(one.len() <= MAX_NAME_BYTES, "{one}");
    }
}
