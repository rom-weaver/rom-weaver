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
    with_output.extend(["-o", out.to_str().expect("utf-8")]);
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
fn playlist_folder_output_moves_discs_unless_copy_is_asked() {
    for (mode, stays) in [(&[][..], false), (&["--mode", "copy"], true)] {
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
            let json = run(&args, 1);
            assert!(json.to_string().contains("--mode copy"), "{json}");
        }
    }
    assert!(!zip.exists() && !folder.exists());
}

#[test]
fn tools_msu1_is_hidden_from_help() {
    let help = String::from_utf8(command_stdout(&["tools", "--help"], 0)).expect("utf-8");
    assert!(help.contains("ppf-undo"), "{help}");
    assert!(!help.contains("msu1"), "{help}");
}

#[test]
fn old_msu1_topic_opens_the_rename_man_page() {
    assert_eq!(
        command_stdout(&["man", "tools", "msu1"], 0),
        command_stdout(&["man", "rename"], 0)
    );
}
