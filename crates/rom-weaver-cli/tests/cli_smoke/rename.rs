use super::shared::*;

const SHEET_TAIL: &str = " BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n";

fn sheet(track: &str) -> String {
    format!("FILE \"{track}\"{SHEET_TAIL}")
}

fn write_disc(dir: &Path, stem: &str) -> String {
    fs::create_dir_all(dir).expect("disc folder");
    fs::write(dir.join(format!("{stem}.bin")), stem).expect("bin");
    let cue = dir.join(format!("{stem}.cue"));
    fs::write(&cue, sheet(&format!("{stem}.bin"))).expect("cue");
    cue.to_str().expect("utf-8").to_string()
}

fn text(path: &Path) -> String {
    fs::read_to_string(path).expect("read")
}

/// Every file under `dir`, relative to it, with its text.
fn tree(dir: &Path) -> Vec<(String, String)> {
    let mut files = Vec::new();
    let mut folders = vec![dir.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).expect("list") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(dir).expect("under dir");
                files.push((name.to_string_lossy().replace('\\', "/"), text(&path)));
            }
        }
    }
    files.sort();
    files
}

fn run(args: &[&str], code: i32) -> Value {
    let mut args = args.to_vec();
    args.push("--json");
    run_single_json_event(&args, code)
}

#[test]
fn rename_moves_discs_their_tracks_and_sbi_and_writes_the_playlist() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let (one, two) = (write_disc(&dir, "d1"), write_disc(&dir, "d2"));
    fs::write(dir.join("d1.sbi"), "sbi").expect("sbi");
    let before = tree(&dir);
    let args = [
        "rename",
        "-i",
        &two,
        "-i",
        &one,
        "--name",
        "FF7",
        "--playlist",
    ];

    let mut dry = args.to_vec();
    dry.push("--dry-run");
    let plan = run(&dry, 0);
    let label = plan["label"].as_str().expect("label");
    let line = format!(
        "{one} -> {}",
        dir.join("FF7 (Disc 1).cue").to_str().expect("utf-8")
    );
    assert!(label.contains(&line), "{label}");
    assert_eq!(tree(&dir), before);

    let json = run(&args, 0);

    assert_eq!(json["command"], "rename", "{json}");
    let expected = [
        ("FF7 (Disc 1).bin", "d1".to_string()),
        ("FF7 (Disc 1).cue", sheet("FF7 (Disc 1).bin")),
        ("FF7 (Disc 1).sbi", "sbi".to_string()),
        ("FF7 (Disc 2).bin", "d2".to_string()),
        ("FF7 (Disc 2).cue", sheet("FF7 (Disc 2).bin")),
        (
            "FF7.m3u",
            "FF7 (Disc 1).cue\nFF7 (Disc 2).cue\n".to_string(),
        ),
    ]
    .map(|(name, text)| (name.to_string(), text));
    assert_eq!(tree(&dir), expected);
}

#[test]
fn rename_playlist_and_playlist_rename_write_the_same_files() {
    let temp = setup_temp_dir();
    let mut trees = Vec::new();
    for (folder, command) in [("a", "rename"), ("b", "playlist")] {
        let dir = temp.path().join(folder);
        let (one, two) = (write_disc(&dir, "d1"), write_disc(&dir, "d2"));
        let flag = if command == "rename" {
            "--playlist"
        } else {
            "--rename"
        };
        run(
            &[command, "-i", &two, "-i", &one, "--name", "Game", flag],
            0,
        );
        trees.push(tree(&dir));
    }
    assert_eq!(trees[0], trees[1]);
    assert_eq!(trees[0].len(), 5);
}

#[test]
fn rename_stops_before_any_change_when_a_name_is_taken() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir, "d1");
    for taken in ["Game (Disc 1).bin", "Game.m3u"] {
        fs::write(dir.join(taken), "mine").expect("taken");
        let before = tree(&dir);
        let args = ["rename", "-i", &one, "--name", "Game", "--playlist"];

        let json = run(&args, 1);

        assert!(json.to_string().contains("refusing to overwrite"), "{json}");
        assert_eq!(tree(&dir), before);
        fs::remove_file(dir.join(taken)).expect("remove");
    }
    fs::write(dir.join("Game.m3u"), "mine").expect("taken");
    run(
        &[
            "rename",
            "-i",
            &one,
            "--name",
            "Game",
            "--playlist",
            "--force",
        ],
        0,
    );
    assert_eq!(text(&dir.join("Game.m3u")), "Game (Disc 1).cue\n");
}

#[test]
fn rename_playlist_needs_output_for_discs_in_different_folders() {
    let temp = setup_temp_dir();
    let one = write_disc(&temp.path().join("a"), "d1");
    let two = write_disc(&temp.path().join("b"), "d2");
    let args = [
        "rename",
        "-i",
        &one,
        "-i",
        &two,
        "--name",
        "Game",
        "--playlist",
    ];
    let json = run(&args, 1);
    assert!(json.to_string().contains("different folders"), "{json}");

    let out = temp.path().join("out");
    let mut with_output = args.to_vec();
    with_output.extend(["-o", out.to_str().expect("utf-8"), "--mode", "move"]);
    run(&with_output, 0);

    assert_eq!(
        text(&out.join("Game.m3u")),
        "Game (Disc 1).cue\nGame (Disc 2).cue\n"
    );
    assert!(tree(&temp.path().join("a")).is_empty());
}

#[test]
fn rename_copy_and_hardlink_leave_the_originals() {
    for mode in ["copy", "hardlink"] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        let one = write_disc(&dir, "d1");
        let before = tree(&dir);
        let out = temp.path().join("out");

        run(
            &[
                "rename",
                "-i",
                &one,
                "--name",
                "Game",
                "--mode",
                mode,
                "-o",
                out.to_str().expect("utf-8"),
            ],
            0,
        );

        assert_eq!(tree(&dir), before, "{mode}");
        assert_eq!(
            text(&out.join("Game (Disc 1).cue")),
            sheet("Game (Disc 1).bin")
        );
        // The rewritten sheet is its own file, never a link to the original.
        fs::write(out.join("Game (Disc 1).cue"), "edited").expect("edit");
        assert_eq!(tree(&dir), before, "{mode}");
        fs::write(out.join("Game (Disc 1).bin"), "edited").expect("edit");
        let original = text(&dir.join("d1.bin"));
        assert_eq!(original == "edited", mode == "hardlink", "{mode}");
    }
}

#[test]
fn rename_names_an_msu1_pack_in_place_and_warns_away_from_the_rom() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("Pack");
    fs::create_dir_all(&pack).expect("pack");
    fs::write(pack.join("Old.msu"), "data").expect("msu");
    fs::write(pack.join("Old-1.pcm"), b"MSU1\0\0\0\0one!").expect("pcm");
    let rom = temp.path().join("New.sfc");
    fs::write(&rom, "rom").expect("rom");
    let pack_text = pack.to_str().expect("utf-8");
    let rom_text = rom.to_str().expect("utf-8");
    let args = ["rename", "-i", pack_text, "--rom", rom_text];

    let mut with_playlist = args.to_vec();
    with_playlist.push("--playlist");
    run(&with_playlist, 1);
    let json = run(&args, 0);

    assert!(json.to_string().contains("pass `-o"), "{json}");
    let names: Vec<String> = tree(&pack).into_iter().map(|(name, _)| name).collect();
    assert_eq!(names, ["New-1.pcm", "New.msu"]);
}

#[test]
fn rename_copies_an_msu1_archive_only_when_asked() {
    let temp = setup_temp_dir();
    let archive = temp.path().join("Pack.msu1");
    super::msu1::write_zip(&archive, &[("Old.msu", b"data")]);
    let archive_text = archive.to_str().expect("utf-8");

    for mode in [&[][..], &["--mode", "hardlink"]] {
        let mut args = vec!["rename", "-i", archive_text, "--name", "New"];
        args.extend(mode);
        let json = run(&args, 1);
        assert!(json.to_string().contains("--mode copy"), "{json}");
    }
    assert!(!temp.path().join("New.msu").exists());
    run(
        &[
            "rename",
            "-i",
            archive_text,
            "--name",
            "New",
            "--mode",
            "copy",
        ],
        0,
    );

    assert_eq!(text(&temp.path().join("New.msu")), "data");
    assert!(archive.exists());
}

#[test]
fn rename_into_a_folder_copies_unless_move_is_asked() {
    for (mode, verb, done, stays) in [
        (&[][..], "copy", "copied", true),
        (&["--mode", "move"], "rename", "renamed", false),
    ] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        let one = write_disc(&dir, "d1");
        let out = temp.path().join("out");
        let out_text = out.to_str().expect("utf-8");
        let before = tree(&dir);
        let mut args = vec!["rename", "-i", &one, "--name", "X", "-o", out_text];
        args.extend(mode);

        let plan = run(&[&args[..], &["--dry-run"]].concat(), 0);
        let label = plan["label"].as_str().expect("label");
        assert!(label.contains(&format!("would {verb} these")), "{label}");
        assert_eq!(tree(&dir), before);
        assert!(!out.exists());

        let report = run(&args, 0);
        assert_eq!(report["label"], format!("{done} 2 file(s)"));
        assert_eq!(text(&out.join("X (Disc 1).cue")), sheet("X (Disc 1).bin"));
        assert_eq!(text(&out.join("X (Disc 1).bin")), "d1");
        if stays {
            assert_eq!(tree(&dir), before);
        } else {
            assert!(tree(&dir).is_empty());
        }
    }
}

#[test]
fn rename_without_a_folder_still_renames_in_place() {
    let temp = setup_temp_dir();
    let one = write_disc(temp.path(), "d1");

    let report = run(&["rename", "-i", &one, "--name", "X"], 0);

    assert_eq!(report["label"], "renamed 2 file(s)");
    assert!(temp.path().join("X (Disc 1).cue").exists());
    assert!(!temp.path().join("d1.cue").exists());
}

#[test]
fn rename_copies_an_msu1_pack_or_archive_into_a_folder() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("Pack");
    fs::create_dir_all(&pack).expect("pack folder");
    fs::write(pack.join("Old.msu"), "data").expect("msu");
    let archive = temp.path().join("Pack.msu1");
    super::msu1::write_zip(&archive, &[("Old.msu", b"data")]);
    for (index, input) in [&pack, &archive].into_iter().enumerate() {
        let out = temp.path().join(format!("out-{index}"));
        run(
            &[
                "rename",
                "-i",
                input.to_str().expect("utf-8"),
                "--name",
                "New",
                "-o",
                out.to_str().expect("utf-8"),
            ],
            0,
        );

        assert_eq!(text(&out.join("New.msu")), "data");
        assert!(input.exists());
    }
    assert_eq!(text(&pack.join("Old.msu")), "data");
}

#[test]
fn playlist_folder_output_copies_discs_unless_move_is_asked() {
    for (mode, stays) in [(&[][..], true), (&["--mode", "move"], false)] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        let one = write_disc(&dir, "d1");
        let out = temp.path().join("out");
        let mut args = vec!["playlist", "-i", &one, "-o", out.to_str().expect("utf-8")];
        args.extend(mode);
        let before = tree(&dir);
        let mut dry = args.clone();
        dry.push("--dry-run");
        let plan = run(&dry, 0);
        let label = plan["label"].as_str().expect("label");
        let line = format!("{one} -> {}", out.join("d1.cue").display());
        assert!(label.contains(&line), "{label}");
        assert_eq!(tree(&dir), before);
        assert!(!out.exists());

        run(&args, 0);

        assert_eq!(text(&out.join("d1.bin")), "d1");
        assert_eq!(dir.join("d1.cue").exists(), stays);
        assert_eq!(dir.join("d1.bin").exists(), stays);
    }
}

#[test]
fn playlist_rename_in_place_copies_or_links_beside_the_originals() {
    for mode in ["copy", "hardlink"] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        let one = write_disc(&dir, "d1");
        let playlist = dir.join("List.m3u");

        run(
            &[
                "playlist",
                "-i",
                &one,
                "-o",
                playlist.to_str().expect("utf-8"),
                "--rename",
                "--mode",
                mode,
            ],
            0,
        );

        assert_eq!(text(&dir.join("d1.cue")), sheet("d1.bin"), "{mode}");
        assert_eq!(
            text(&dir.join("List (Disc 1).cue")),
            sheet("List (Disc 1).bin")
        );
        assert_eq!(text(&playlist), "List (Disc 1).cue\n");
        fs::write(dir.join("List (Disc 1).bin"), "edited").expect("edit");
        let original = text(&dir.join("d1.bin"));
        assert_eq!(original == "edited", mode == "hardlink", "{mode}");
    }
}

#[test]
fn playlist_zip_and_compress_refuse_an_explicit_move_or_hardlink() {
    let temp = setup_temp_dir();
    let one = write_disc(temp.path(), "d1");
    let zip = temp.path().join("Game.zip");
    let folder = temp.path().join("out");
    for (output, extra) in [(&zip, &[][..]), (&folder, &["--compress"])] {
        for mode in ["move", "hardlink"] {
            let mut args = vec![
                "playlist",
                "-i",
                &one,
                "-o",
                output.to_str().expect("utf-8"),
                "--mode",
                mode,
            ];
            args.extend(extra);
            let json = run(&args, 2);
            assert!(json.to_string().contains("--mode copy"), "{json}");
        }
    }
    assert!(!zip.exists() && !folder.exists());
}

#[test]
fn tools_msu1_is_hidden_from_help() {
    let help = String::from_utf8(command_stdout(&["tools", "--help"], 0)).expect("utf-8");
    assert!(!help.contains("msu1"), "{help}");
}

#[test]
fn old_msu1_topic_opens_the_rename_man_page() {
    assert_eq!(
        command_stdout(&["man", "tools", "msu1"], 0),
        command_stdout(&["man", "rename"], 0)
    );
}

fn human(args: &[&str]) -> String {
    String::from_utf8(command_stdout(args, 0)).expect("utf-8")
}

#[cfg(unix)]
#[test]
fn a_move_refuses_a_symlinked_disc_sheet_and_copy_keeps_the_link() {
    use std::os::unix::fs::symlink;
    for absolute in [false, true] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        let real = write_disc(&dir, "d1");
        let link = dir.join("link.cue");
        let destination = if absolute {
            Path::new(&real)
        } else {
            Path::new("d1.cue")
        };
        symlink(destination, &link).expect("link");
        let link_text = link.to_str().expect("utf-8");
        let out = temp.path().join("out");
        let out_text = out.to_str().expect("utf-8");
        let folder = format!("{out_text}/");
        let before = tree(&dir);

        for args in [
            &["rename", "-i", link_text, "--name", "X"][..],
            &[
                "rename", "-i", link_text, "--name", "X", "-o", out_text, "--mode", "move",
            ],
            &["rename", "-i", link_text, "--name", "X", "--playlist"],
            &["rename", "-i", link_text, "--name", "X", "--dry-run"],
            &["playlist", "-i", link_text, "--rename", "--name", "X"],
            &["playlist", "-i", link_text, "-o", &folder, "--mode", "move"],
        ] {
            let json = run(args, 1);

            assert!(json.to_string().contains("--mode copy"), "{json}");
            assert_eq!(tree(&dir), before, "{args:?}");
            assert!(!out.exists(), "{args:?}");
        }

        for mode in ["copy", "hardlink"] {
            let out = temp.path().join(mode);
            let out_text = out.to_str().expect("utf-8");
            run(
                &[
                    "rename", "-i", link_text, "--name", "X", "-o", out_text, "--mode", mode,
                ],
                0,
            );

            assert_eq!(text(&out.join("X (Disc 1).cue")), sheet("X (Disc 1).bin"));
            assert_eq!(text(&out.join("X (Disc 1).bin")), "d1");
            assert_eq!(tree(&dir), before, "{mode}");
            assert!(fs::symlink_metadata(&link).expect("link").is_symlink());
        }
    }
}

#[cfg(unix)]
#[test]
fn a_move_keeps_a_set_with_symlinked_tracks_and_sbi_readable() {
    use std::os::unix::fs::symlink;
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let store = temp.path().join("store");
    fs::create_dir_all(&dir).expect("discs");
    fs::create_dir_all(&store).expect("store");
    for (name, data) in [("data.bin", "track"), ("data.sbi", "sbi")] {
        fs::write(store.join(name), data).expect("data");
    }
    symlink("../store/data.bin", dir.join("d1.bin")).expect("track link");
    symlink(store.join("data.sbi"), dir.join("d1.sbi")).expect("sbi link");
    let cue = dir.join("d1.cue");
    fs::write(&cue, sheet("d1.bin")).expect("cue");

    run(
        &["rename", "-i", cue.to_str().expect("utf-8"), "--name", "X"],
        0,
    );

    assert_eq!(text(&dir.join("X (Disc 1).cue")), sheet("X (Disc 1).bin"));
    assert_eq!(text(&dir.join("X (Disc 1).bin")), "track");
    assert_eq!(text(&dir.join("X (Disc 1).sbi")), "sbi");
    assert_eq!(tree(&store).len(), 2);
}

#[test]
fn rename_refuses_a_disc_mixed_with_an_msu1_pack() {
    let temp = setup_temp_dir();
    let disc = write_disc(temp.path(), "d1");
    let msu = temp.path().join("Old.msu");
    fs::write(&msu, "data").expect("msu");
    let before = tree(temp.path());

    let json = run(
        &[
            "rename",
            "-i",
            msu.to_str().expect("utf-8"),
            "-i",
            &disc,
            "--name",
            "New",
        ],
        1,
    );

    assert!(json.to_string().contains("d1.cue"), "{json}");
    assert_eq!(tree(temp.path()), before);
}

#[test]
fn a_missing_input_names_the_command_that_ran() {
    let temp = setup_temp_dir();
    let missing = temp.path().join("missing.cue");

    let json = run(
        &[
            "rename",
            "-i",
            missing.to_str().expect("utf-8"),
            "--name",
            "X",
        ],
        1,
    );

    let label = json["label"].as_str().expect("label");
    assert!(label.contains("rename input"), "{label}");
    assert!(!label.contains("playlist"), "{label}");
}

#[test]
fn a_dry_run_prints_each_rename_on_its_own_line() {
    let temp = setup_temp_dir();
    let one = write_disc(temp.path(), "d1");
    let out = temp.path().join("out");
    let out_text = out.to_str().expect("utf-8");
    for args in [
        &[
            "rename",
            "-i",
            &one,
            "--name",
            "X",
            "-o",
            out_text,
            "--dry-run",
        ][..],
        &[
            "playlist",
            "-i",
            &one,
            "-o",
            out_text,
            "--rename",
            "--name",
            "X",
            "--dry-run",
        ],
    ] {
        let printed = human(args);

        for name in ["X (Disc 1).cue", "X (Disc 1).bin"] {
            let old = temp.path().join(if name.ends_with("cue") {
                "d1.cue"
            } else {
                "d1.bin"
            });
            let line = format!("{} -> {}", old.display(), out.join(name).display());
            assert!(printed.lines().any(|printed| printed == line), "{printed}");
        }
        let joined = printed
            .lines()
            .any(|line| line.contains(" -> ") && line.contains("\\n"));
        assert!(!joined, "{printed}");
    }
}

#[test]
fn files_already_named_right_are_not_reported_as_renamed() {
    let temp = setup_temp_dir();
    fs::write(temp.path().join("Game.msu"), "data").expect("msu");
    fs::write(temp.path().join("Game-1.pcm"), b"MSU1\0\0\0\0one!").expect("pcm");
    write_disc(temp.path(), "Disc (Disc 1)");
    for args in [
        &[
            "rename",
            "-i",
            "Game.msu",
            "-i",
            "Game-1.pcm",
            "--name",
            "Game",
        ][..],
        &["rename", "-i", "./Disc (Disc 1).cue", "--name", "Disc"],
        &[
            "playlist",
            "-i",
            "./Disc (Disc 1).cue",
            "--rename",
            "--name",
            "Disc",
        ],
    ] {
        let mut command = Command::cargo_bin("rom-weaver").expect("binary");
        command.current_dir(temp.path()).args(args).arg("--dry-run");
        let printed = command.assert().code(0).get_output().stdout.clone();
        let printed = String::from_utf8(printed).expect("utf-8");

        assert!(!printed.contains(" -> "), "{printed}");
    }
}

#[cfg(target_os = "linux")]
#[test]
fn a_move_that_cannot_delete_its_originals_fails_and_leaves_one_copy() {
    use std::os::unix::fs::PermissionsExt;
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir, "d1");
    // Usually a second filesystem, where the move copies and then deletes.
    let other = TempDir::new_in("/dev/shm").expect("shm");
    let out = other.path().join("out");
    let before = tree(&dir);
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o555)).expect("read-only");

    let json = run(
        &[
            "rename",
            "-i",
            &one,
            "--name",
            "X",
            "-o",
            out.to_str().expect("utf-8"),
            "--mode",
            "move",
        ],
        1,
    );
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).expect("writable");

    assert!(json.to_string().contains("--mode copy"), "{json}");
    assert_eq!(tree(&dir), before);
    assert!(!out.join("X (Disc 1).cue").exists() && !out.join("X (Disc 1).bin").exists());
}

#[cfg(unix)]
#[test]
fn a_ctrl_c_during_a_forced_copy_keeps_the_file_being_replaced() {
    use std::os::unix::process::CommandExt;
    use std::time::{Duration, Instant};
    const SOURCE_BYTES: u64 = 512 * 1024 * 1024;
    let temp = setup_temp_dir();
    let source = temp.path().join("big.chd");
    File::create(&source)
        .and_then(|file| file.set_len(SOURCE_BYTES))
        .expect("sparse source");
    let target = temp.path().join("X (Disc 1).chd");
    fs::write(&target, "old").expect("existing");
    let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"));
    command
        .args(["rename", "--name", "X", "--mode", "copy", "--force", "-i"])
        .arg(&source)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    // The runner can start tests with SIGINT ignored.
    // SAFETY: only async-signal-safe signal() runs between fork and exec.
    unsafe {
        command.pre_exec(|| {
            libc::signal(libc::SIGINT, libc::SIG_DFL);
            Ok(())
        });
    }
    let mut child = command.spawn().expect("spawn rename");
    let deadline = Instant::now() + Duration::from_secs(60);
    // The new copy is growing: longer than the old file, so it is not the old file.
    while !fs::metadata(&target).is_ok_and(|metadata| metadata.len() > 3) {
        assert!(Instant::now() < deadline, "the copy never started");
        assert!(child.try_wait().expect("status").is_none(), "ended early");
        std::thread::sleep(Duration::from_millis(1));
    }
    // SAFETY: the child is alive and SIGINT is a valid signal.
    assert_eq!(unsafe { libc::kill(child.id() as i32, libc::SIGINT) }, 0);

    let status = child.wait().expect("wait");

    assert_eq!(status.code(), Some(130), "{status:?}");
    assert_eq!(text(&target), "old");
    assert_eq!(fs::metadata(&source).expect("source").len(), SOURCE_BYTES);
    assert_eq!(fs::read_dir(temp.path()).expect("list").count(), 2);
}

const BOM_TRACKS: [&str; 3] = ["one", "two", "three"];

fn bom_cue(names: [&str; 3]) -> String {
    let [one, two, three] = names;
    format!(
        "\u{feff}FILE \"{one}\"{SHEET_TAIL}FILE \"{two}\"{SHEET_TAIL}FILE \"{three}\"{SHEET_TAIL}"
    )
}

fn bom_gdi(names: [&str; 3]) -> String {
    let [one, two, three] = names;
    format!(
        "\u{feff}3\n1 0 4 2352 \"{one}\" 0\n2 600 0 2352 \"{two}\" 0\n3 900 4 2352 \"{three}\" 0\n"
    )
}

/// Every track is in `dir`, and its sheet names them in order and keeps every other byte.
fn assert_tracks_and_sheet(dir: &Path, extension: &str, sheet_text: fn([&str; 3]) -> String) {
    let files: Vec<(String, String)> = tree(dir)
        .into_iter()
        .filter(|(name, _)| !name.ends_with(".m3u"))
        .collect();
    let names = BOM_TRACKS.map(|data| {
        let track = files.iter().find(|(_, text)| text == data);
        track
            .unwrap_or_else(|| panic!("`{data}` is gone: {files:?}"))
            .0
            .as_str()
    });
    let written = files.iter().find(|(name, _)| name.ends_with(extension));
    assert_eq!(written.expect("sheet").1, sheet_text(names), "{extension}");
}

#[test]
fn a_byte_order_mark_does_not_hide_the_first_track() {
    type SheetText = fn([&str; 3]) -> String;
    let sheets: [(&str, SheetText); 2] = [("cue", bom_cue), ("gdi", bom_gdi)];
    for ((extension, sheet_text), command) in sheets
        .into_iter()
        .flat_map(|sheet| ["rename", "playlist"].map(|command| (sheet, command)))
    {
        let temp = setup_temp_dir();
        let dir = temp.path().join("disc");
        fs::create_dir(&dir).expect("disc folder");
        let old = [
            "Game (Track 1).bin",
            "Game (Track 2).bin",
            "Game (Track 3).bin",
        ];
        for (name, data) in old.iter().zip(BOM_TRACKS) {
            fs::write(dir.join(name), data).expect("track");
        }
        let sheet = dir.join(format!("Game (Disc 1).{extension}"));
        fs::write(&sheet, sheet_text(old)).expect("sheet");
        let sheet = sheet.to_str().expect("utf-8");
        let out = temp.path().join("out");
        let out_arg = format!("{}/", out.display());

        if command == "rename" {
            run(&["rename", "-i", sheet, "--name", "Game", "--force"], 0);
            assert_tracks_and_sheet(&dir, extension, sheet_text);
        } else {
            run(
                &["playlist", "-i", sheet, "-o", &out_arg, "--mode", "move"],
                0,
            );
            assert_tracks_and_sheet(&out, extension, sheet_text);
            assert_eq!(
                tree(&dir),
                Vec::new(),
                "{extension}: a track was left behind"
            );
        }
    }
}

#[test]
fn playlist_moves_zipped_discs() {
    let temp = setup_temp_dir();
    let discs = ["Game (Disc 1).zip", "Game (Disc 2).zip"].map(|name| {
        let path = temp.path().join(name);
        super::msu1::write_zip(&path, &[("disc.iso", b"disc")]);
        path
    });
    let out = temp.path().join("out");
    fs::create_dir(&out).expect("output folder");

    command_stdout(
        &[
            "playlist",
            "-i",
            discs[0].to_str().expect("utf-8"),
            "-i",
            discs[1].to_str().expect("utf-8"),
            "-o",
            out.to_str().expect("utf-8"),
            "--mode",
            "move",
        ],
        0,
    );

    for disc in &discs {
        assert!(!disc.exists());
        assert!(out.join(disc.file_name().expect("file name")).is_file());
    }
}

#[test]
fn playlist_refuses_to_move_or_copy_an_msu1_file_out_of_its_pack() {
    let temp = setup_temp_dir();
    let discs = temp.path().join("discs");
    let two = write_disc(&discs, "d2");
    let pack = temp.path().join("pack");
    fs::create_dir(&pack).expect("pack");
    for name in ["Old.msu", "Old-1.pcm", "Old-2.pcm"] {
        fs::write(pack.join(name), name).expect("pack file");
    }
    let msu = pack.join("Old.msu").to_str().expect("utf-8").to_string();
    let pcm = pack.join("Old-1.pcm").to_str().expect("utf-8").to_string();
    let before = tree(temp.path());
    let out = temp.path().join("out");
    let m3u = format!("{}/X.m3u", out.display());
    let folder = format!("{}/", out.display());
    let zip = format!("{}/X.zip", temp.path().display());

    for (member, extra) in [
        (&msu, vec!["-o", &m3u, "--rename"]),
        (&msu, vec!["-o", &folder]),
        (&pcm, vec!["-o", &folder, "--mode", "copy"]),
        (&msu, vec!["-o", &folder, "--mode", "hardlink"]),
        (&pcm, vec!["-o", &zip]),
    ] {
        let mut args = vec!["playlist", "-i", &two, "-i", member];
        args.extend(extra);

        let json = run(&args, 1);

        let text = json.to_string();
        let name = Path::new(member).file_name().expect("name");
        assert!(text.contains(name.to_str().expect("utf-8")), "{json}");
        assert!(text.contains("`rename`"), "{args:?}: {json}");
        assert_eq!(tree(temp.path()), before, "{args:?}");
    }
}

#[test]
fn rename_reports_a_playlist_only_when_it_writes_one() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir, "d1");
    let args = ["rename", "-i", &one, "--name", "FF7"];
    let mut dry = args.to_vec();
    dry.push("--dry-run");

    for json in [run(&dry, 0), run(&args, 0)] {
        assert!(json["details"]["playlist"].is_null(), "{json}");
        assert!(!json.to_string().contains(".m3u"), "{json}");
    }
}

#[test]
fn an_output_that_steps_out_of_a_missing_folder_is_accepted() {
    let temp = setup_temp_dir();
    let one = write_disc(&temp.path().join("discs"), "d1");
    let out = format!("{}/new/../out/", temp.path().display());

    run(&["playlist", "-i", &one, "-o", &out, "--mode", "copy"], 0);

    assert_eq!(text(&temp.path().join("out/d1.bin")), "d1");
}

#[test]
fn a_name_near_the_length_limit_can_be_rewritten_and_replaced() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let long = "a".repeat(246);
    let cue = write_disc(&dir, &long);

    run(&["rename", "-i", &cue, "--name", "X"], 0);

    assert_eq!(text(&dir.join("X (Disc 1).bin")), long);

    // Replacing a long name sets it aside too.
    let name = "b".repeat(240);
    let replaced = dir.join(format!("{name} (Disc 1).cue"));
    fs::write(&replaced, "old").expect("existing");
    let other = write_disc(&temp.path().join("other"), "d1");
    let out = dir.to_str().expect("utf-8");
    run(
        &[
            "rename", "-i", &other, "--name", &name, "-o", out, "--force",
        ],
        0,
    );

    assert_eq!(text(&replaced), sheet(&format!("{name} (Disc 1).bin")));
    assert!(!tree(&dir).iter().any(|(name, _)| name.contains("rw-aside")));
}

/// Creating and removing a file still changes its folder's modification time.
#[cfg(unix)]
#[test]
fn a_move_dry_run_creates_no_file() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir, "d1");
    let old = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000);
    let out = format!("{}/out/", temp.path().display());
    for args in [
        vec!["rename", "-i", &one, "--name", "X", "--playlist"],
        vec!["playlist", "-i", &one, "-o", &out],
    ] {
        for folder in [temp.path(), &dir] {
            File::open(folder)
                .and_then(|folder| folder.set_modified(old))
                .expect("set time");
        }
        let mut args = args;
        args.push("--dry-run");

        run(&args, 0);

        for folder in [temp.path(), &dir] {
            let modified = fs::metadata(folder).and_then(|metadata| metadata.modified());
            assert_eq!(
                modified.expect("time"),
                old,
                "{args:?}: {}",
                folder.display()
            );
        }
    }
}

#[test]
fn a_name_that_cannot_name_a_file_is_refused_before_anything_changes() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir, "d1");
    let pack = temp.path().join("pack");
    fs::create_dir(&pack).expect("pack");
    fs::write(pack.join("Old.msu"), "data").expect("msu");
    fs::write(pack.join("Old-1.pcm"), "MSU1\0\0\0\0\0\0\0\0").expect("pcm");
    let pack = pack.to_str().expect("utf-8");
    let out = format!("{}/out/", temp.path().display());
    let before = tree(temp.path());
    let names: &[&str] = if cfg!(windows) {
        &["a/b", "a:b"]
    } else {
        &["a/b"]
    };
    for name in names {
        for args in [
            ["rename", "-i", &one, "--name", name].to_vec(),
            ["rename", "-i", pack, "--name", name].to_vec(),
            ["playlist", "-i", &one, "-o", &out, "--name", name].to_vec(),
        ] {
            let json = run(&args, 2);

            assert!(json.to_string().contains(name), "{json}");
            assert_eq!(tree(temp.path()), before, "{args:?}");
        }
    }
    if cfg!(windows) {
        let playlist = format!("{}/a:b.m3u", temp.path().display());
        let json = run(&["playlist", "-i", &one, "-o", &playlist], 2);
        assert!(json.to_string().contains("a:b"), "{json}");
        assert_eq!(tree(temp.path()), before);
    }
}

/// A full stdout pipe holds the run after its last change, so both Ctrl-C arrive late.
#[cfg(unix)]
#[test]
fn a_second_ctrl_c_after_the_changes_still_lists_the_files() {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::os::fd::{FromRawFd, OwnedFd};
    use std::os::unix::process::CommandExt;
    use std::time::{Duration, Instant};
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    fs::create_dir(&dir).expect("discs");
    let source = dir.join("d1.chd");
    fs::write(&source, "disc").expect("source");
    let target = dir.join("X (Disc 1).chd");
    fs::write(&target, "old").expect("replaced file");

    let mut ends = [0; 2];
    // SAFETY: `ends` holds the two descriptors pipe() writes.
    assert_eq!(unsafe { libc::pipe(ends.as_mut_ptr()) }, 0);
    // SAFETY: both descriptors are open and owned by nothing else.
    let (read_end, write_end) =
        unsafe { (OwnedFd::from_raw_fd(ends[0]), OwnedFd::from_raw_fd(ends[1])) };
    let mut reader = File::from(read_end);
    let mut writer = File::from(write_end);
    let set_flags = |flags: libc::c_int| {
        // SAFETY: the write end stays open for the whole test.
        assert!(unsafe { libc::fcntl(ends[1], libc::F_SETFL, flags) } >= 0);
    };
    set_flags(libc::O_NONBLOCK);
    for size in [4096, 1] {
        while writer.write(&vec![b' '; size]).is_ok() {}
    }
    set_flags(0);

    let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"));
    command
        .args(["rename", "--name", "X", "--force", "-i"])
        .arg(&source)
        .stdout(std::process::Stdio::from(OwnedFd::from(writer)))
        .stderr(std::process::Stdio::piped());
    // The runner can start tests with SIGINT ignored.
    // SAFETY: only async-signal-safe signal() runs between fork and exec.
    unsafe {
        command.pre_exec(|| {
            libc::signal(libc::SIGINT, libc::SIG_DFL);
            Ok(())
        });
    }
    let mut child = command.spawn().expect("spawn rename");
    // The command also holds the write end, which would keep the pipe from ending.
    drop(command);
    let deadline = Instant::now() + Duration::from_secs(60);
    // The run keeps the replaced file under another name until its changes are final. So a folder
    // with only the new file means Ctrl-C can no longer undo them. The move alone does not.
    let names = || -> Vec<_> {
        let entries = fs::read_dir(&dir).expect("list");
        entries
            .map(|entry| entry.expect("entry").file_name())
            .collect()
    };
    while names() != ["X (Disc 1).chd"] {
        assert!(Instant::now() < deadline, "the changes never became final");
        assert!(child.try_wait().expect("status").is_none(), "ended early");
        std::thread::sleep(Duration::from_millis(1));
    }
    let mut errors = BufReader::new(child.stderr.take().expect("stderr"));
    let mut said = String::new();
    for _ in 0..2 {
        // SAFETY: the child is alive and SIGINT is a valid signal.
        assert_eq!(unsafe { libc::kill(child.id() as i32, libc::SIGINT) }, 0);
        errors.read_line(&mut said).expect("notice");
    }

    let mut output = String::new();
    reader.read_to_string(&mut output).expect("stdout");
    let status = child.wait().expect("wait");

    assert_eq!(status.code(), Some(130), "{status:?}: {said}");
    assert!(
        output.contains("X (Disc 1).chd"),
        "{said}: {}",
        output.trim()
    );
    assert!(said.contains("already"), "{said}");
    assert_eq!(text(&target), "disc");
}

/// The `.cue` names directly in `dir`, sorted.
fn cues(dir: &Path) -> Vec<String> {
    tree(dir)
        .into_iter()
        .map(|(name, _)| name)
        .filter(|name| name.ends_with(".cue"))
        .collect()
}

/// Run `args` as a dry run and for real. Both fail naming every `expected` text. No file under
/// `dir` changes.
fn assert_refused(code: i32, dir: &Path, args: &[&str], expected: &[&str]) {
    let before = tree(dir);
    for dry_run in [&["--dry-run"][..], &[]] {
        let args = [args, dry_run].concat();
        let json = run(&args, code);
        for text in expected {
            assert!(json.to_string().contains(text), "{args:?}: {json}");
        }
        assert_eq!(tree(dir), before, "{args:?}");
    }
}

#[test]
fn rename_keeps_the_disc_number_in_a_name() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let two = write_disc(&dir, "Game (Disc 2)");

    let plan = run(&["rename", "-i", &two, "--name", "X", "--dry-run"], 0).to_string();
    assert!(plan.contains("X (Disc 2).cue"), "{plan}");
    assert!(!plan.contains("X (Disc 1)"), "{plan}");

    run(&["rename", "-i", &two, "--name", "X"], 0);

    assert_eq!(cues(&dir), ["X (Disc 2).cue"]);
    assert_eq!(text(&dir.join("X (Disc 2).bin")), "Game (Disc 2)");
}

#[test]
fn unnumbered_discs_take_the_lowest_free_numbers() {
    for command in ["rename", "playlist"] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        let discs = ["c", "b (Disc 2)", "a"].map(|stem| write_disc(&dir, stem));
        let mut args = vec![command, "--name", "X"];
        if command == "playlist" {
            args.push("--rename");
        }
        for disc in &discs {
            args.extend(["-i", disc]);
        }

        run(&args, 0);

        for (name, data) in [
            ("X (Disc 1).bin", "a"),
            ("X (Disc 2).bin", "b (Disc 2)"),
            ("X (Disc 3).bin", "c"),
        ] {
            assert_eq!(text(&dir.join(name)), data, "{command}");
        }
    }
}

#[test]
fn two_discs_with_one_number_are_refused_before_anything_changes() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir.join("a"), "Game (Disc 2)");
    let other = write_disc(&dir.join("b"), "Game (CD2)");
    let out = format!("{}/", dir.join("out").display());
    let inputs = ["-i", &one, "-i", &other, "--name", "X"];

    for command in [&["rename"][..], &["playlist", "--rename", "-o", &out]] {
        let args = [command, &inputs].concat();
        assert_refused(
            1,
            &dir,
            &args,
            &["Game (Disc 2).cue", "Game (CD2).cue", "both Disc 2"],
        );
    }
}

#[test]
fn playlist_refuses_a_mode_that_moves_nothing() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir, "Game (Disc 1)");
    let m3u = dir.join("Game.m3u").display().to_string();
    let m3u8 = dir.join("Game.m3u8").display().to_string();

    for (mode, output) in [
        ("move", &["-o", m3u.as_str()][..]),
        ("copy", &["-o", &m3u8]),
        ("hardlink", &[]),
    ] {
        let args = [&["playlist", "-i", &one, "--mode", mode], output].concat();
        assert_refused(2, &dir, &args, &["--rename", "folder --output"]);
    }
}

#[test]
fn a_forced_rename_keeps_a_track_the_sheet_does_not_list() {
    // The sheet lost its second track: renaming the third would take that track's name.
    let gap: &[&str] = &["Game (Disc 1) (Track 1).bin", "Game (Disc 1) (Track 3).bin"];
    // The sheet names another file than the image beside it, which has the disc's name.
    let other_name: &[&str] = &["data.bin"];
    for (listed, unlisted) in [
        (gap, "Game (Disc 1) (Track 2).bin"),
        (other_name, "Game (Disc 1).bin"),
    ] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        fs::create_dir(&dir).expect("discs");
        for name in listed.iter().chain([&unlisted]) {
            fs::write(dir.join(name), name).expect("track");
        }
        let cue = dir.join("Game (Disc 1).cue");
        let sheets: String = listed.iter().map(|name| sheet(name)).collect();
        fs::write(&cue, sheets).expect("cue");
        let cue = cue.to_str().expect("utf-8");

        for mode in ["move", "copy", "hardlink"] {
            let args = [
                "rename", "-i", cue, "--name", "Game", "--force", "--mode", mode,
            ];
            // Only a move may replace the sheet, so the other modes stop at it first.
            let expected: &[&str] = if mode == "move" {
                &[unlisted, "does not list it"]
            } else {
                &["original file"]
            };
            assert_refused(1, &dir, &args, expected);
        }
    }
}

#[test]
fn a_forced_rename_still_replaces_other_files() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    let one = write_disc(&dir, "d1");
    // A leftover with the new name is not named like this disc's tracks.
    fs::write(dir.join("Game (Disc 1).bin"), "old").expect("old");

    run(&["rename", "-i", &one, "--name", "Game", "--force"], 0);

    assert_eq!(text(&dir.join("Game (Disc 1).bin")), "d1");

    // An earlier copy in another folder is replaced, though its names match the disc's.
    let cue = dir.join("Game (Disc 1).cue").display().to_string();
    let out = temp.path().join("backup");
    let out_text = out.to_str().expect("utf-8");
    let args = [
        "rename", "-i", &cue, "--name", "Game", "-o", out_text, "--mode", "copy", "--force",
    ];
    run(&args, 0);
    run(&args, 0);
    assert_eq!(text(&out.join("Game (Disc 1).bin")), "d1");
}

#[test]
fn a_forced_rename_can_swap_listed_tracks() {
    let temp = setup_temp_dir();
    let dir = temp.path().to_path_buf();
    let names = ["X (Disc 1) (Track 2).bin", "X (Disc 1) (Track 1).bin"];
    for name in names {
        fs::write(dir.join(name), name).expect("track");
    }
    let cue = dir.join("X (Disc 1).cue");
    fs::write(&cue, names.map(sheet).concat()).expect("cue");
    let cue = cue.to_str().expect("utf-8");

    run(&["rename", "-i", cue, "--name", "X", "--force"], 0);

    assert_eq!(text(&dir.join(names[1])), names[0]);
    assert_eq!(text(&dir.join(names[0])), names[1]);
}

#[test]
fn a_renamed_playlist_lists_discs_by_their_new_numbers() {
    let by_number = "X (Disc 1).cue\nX (Disc 2).cue\n";
    let as_given = "X (Disc 2).cue\nX (Disc 1).cue\n";
    for (command, lines) in [
        (&["rename", "--playlist"][..], by_number),
        (&["playlist", "--rename"], by_number),
        (&["playlist", "--rename", "--no-sort"], as_given),
    ] {
        let temp = setup_temp_dir();
        let dir = temp.path().join("discs");
        // The unnumbered disc takes number 1, though numbered names sort first.
        let discs = ["b (Disc 2)", "a"].map(|stem| write_disc(&dir, stem));
        let inputs = ["--name", "X", "-i", &discs[0], "-i", &discs[1]];
        let args = [command, &inputs].concat();

        if command[0] == "playlist" {
            // The browser reads a `.zip` output's order from the dry run.
            let zip = temp.path().join("X.zip").display().to_string();
            let plan = run(&[&args[..], &["-o", &zip, "--dry-run"]].concat(), 0);
            let json = plan.to_string();
            let quoted = serde_json::to_string(lines).expect("json");
            assert!(json.contains(&quoted), "{args:?}: {json}");

            let folder = format!("{}/", temp.path().join("out").display());
            let copy = [&args[..], &["-o", &folder, "--mode", "copy"]].concat();
            run(&copy, 0);
            assert_eq!(text(&temp.path().join("out/X.m3u")), lines, "{args:?}");
        }
        run(&args, 0);

        assert_eq!(text(&dir.join("X.m3u")), lines, "{args:?}");
    }
}
