use super::shared::*;
use assert_cmd::cargo::cargo_bin_cmd;
use rom_weaver_core::OperationStatus;

/// An MSU-1 header with a zero loop point followed by `samples`.
fn track(samples: &[u8]) -> Vec<u8> {
    let mut bytes = b"MSU1\0\0\0\0".to_vec();
    bytes.extend_from_slice(samples);
    bytes
}

fn write_files(dir: &Path, files: &[(&str, Vec<u8>)]) {
    fs::create_dir_all(dir).expect("pack folder");
    for (name, bytes) in files {
        fs::write(dir.join(name), bytes).expect("pack fixture");
    }
}

fn path_str(path: &Path) -> &str {
    path.to_str().expect("utf-8 path")
}

pub(super) fn sorted_names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .expect("list folder")
        .map(|entry| {
            entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    names.sort();
    names
}

pub(super) fn write_zip(path: &Path, entries: &[(&str, &[u8])]) {
    use rom_weaver_containers::libarchive::{
        EntryFileType, EntrySpec, WriteArchive, WriteFilter, WriteFormat,
    };

    let mut archive = WriteArchive::new("fixture").expect("ZIP writer");
    archive
        .set_format(WriteFormat::Zip, "fixture")
        .expect("ZIP format");
    archive
        .add_filter(WriteFilter::None, "fixture")
        .expect("no filter");
    archive
        .open_filename(path, "fixture", "fixture")
        .expect("ZIP output");
    for (name, bytes) in entries {
        archive
            .start_entry(
                EntrySpec {
                    pathname: name,
                    file_type: EntryFileType::Regular,
                    perm: 0o644,
                    size: bytes.len() as u64,
                },
                "fixture",
            )
            .expect("ZIP entry");
        archive.write_data_all(bytes, "fixture").expect("ZIP data");
        archive.finish_entry("fixture").expect("ZIP entry end");
    }
    archive.close("fixture", "fixture").expect("ZIP close");
}

#[test]
fn rename_msu1_copies_the_pack_under_the_rom_name_and_reports_problems() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("Old Pack");
    write_files(
        &pack,
        &[
            ("Old Game.msu", b"data".to_vec()),
            ("Old Game-1.pcm", track(b"one!")),
            ("Old Game-2.pcm", track(b"two!")),
            ("Old Game-04.pcm", track(b"four")),
            ("Old Game-6.pcm", b"RIFF0000WAVE".to_vec()),
            ("Old Game-7.pcm", b"MSU1".to_vec()),
            ("other-3.pcm", track(b"other...")),
            (
                "Old Game-65536.pcm",
                track(b"past the 16-bit track register.."),
            ),
            ("readme.txt", b"notes".to_vec()),
        ],
    );
    let out = temp.path().join("roms");
    fs::create_dir_all(&out).expect("rom folder");
    let rom = out.join("New Game (v1.2).sfc");
    fs::write(&rom, b"rom").expect("rom fixture");

    let json = run_single_json_event(
        &[
            "rename",
            "--mode",
            "copy",
            "-i",
            path_str(&pack),
            "--rom",
            path_str(&rom),
            "-o",
            path_str(&out),
            "--json",
        ],
        0,
    );

    assert_eq!(json["command"], "rename", "{json}");
    assert_eq!(json["status"], "succeeded", "{json}");
    let plan = &json["details"]["msu1"];
    assert_eq!(plan["pack_name"], "Old Game");
    assert_eq!(plan["missing_tracks"], serde_json::json!([3, 5]));
    assert_eq!(plan["bad_tracks"], serde_json::json!([6, 7]));
    let warnings = json["warnings"].to_string();
    for expected in [
        "no file for track(s) 3, 5",
        "track 6",
        "MSU1 signature",
        "track 7",
        "8-byte",
        "other-3.pcm",
        "Old Game-65536.pcm",
    ] {
        assert!(warnings.contains(expected), "{expected} not in {warnings}");
    }
    assert!(!warnings.contains("readme.txt"), "{warnings}");
    assert_eq!(
        sorted_names(&out),
        [
            "New Game (v1.2)-1.pcm",
            "New Game (v1.2)-2.pcm",
            "New Game (v1.2)-4.pcm",
            "New Game (v1.2)-6.pcm",
            "New Game (v1.2)-7.pcm",
            "New Game (v1.2).msu",
            "New Game (v1.2).sfc",
        ]
    );
    assert_eq!(
        fs::read(out.join("New Game (v1.2)-4.pcm")).expect("renamed track"),
        track(b"four")
    );
    assert_eq!(
        fs::read(out.join("New Game (v1.2).msu")).expect("data"),
        b"data"
    );
    assert!(
        pack.join("Old Game-04.pcm").is_file(),
        "the source pack stays"
    );
}

#[test]
fn rename_msu1_reports_invalid_pcm_samples_and_loop_points() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(
        &pack,
        &[
            ("Game.msu", Vec::new()),
            ("Game-1.pcm", track(b"")),
            ("Game-2.pcm", track(b"12345")),
            ("Game-3.pcm", b"MSU1\x01\0\0\0abcd".to_vec()),
            ("Game-4.pcm", b"MSU1\x01\0\0\0abcdefgh".to_vec()),
        ],
    );
    let out = temp.path().join("out");
    let json = run_single_json_event(
        &[
            "rename",
            "--mode",
            "copy",
            "-i",
            path_str(&pack),
            "--name",
            "Hack",
            "-o",
            path_str(&out),
            "--dry-run",
            "--json",
        ],
        0,
    );

    let plan = &json["details"]["msu1"];
    assert_eq!(plan["bad_tracks"], serde_json::json!([1, 2, 3]), "{json}");
    let files = plan["files"].as_array().expect("planned files");
    assert_eq!(files[1]["problem"], "no_samples", "{json}");
    assert_eq!(files[2]["problem"], "partial_frame", "{json}");
    assert_eq!(files[3]["problem"], "invalid_loop_point", "{json}");
    assert!(files[4].get("problem").is_none(), "{json}");
    assert!(!out.exists());
}

#[test]
fn rename_msu1_names_a_pack_without_a_data_file_from_its_tracks() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(
        &pack,
        &[("Old-1.pcm", track(b"aaaa")), ("Old-2.pcm", track(b"bbbb"))],
    );
    let out = temp.path().join("out");

    let json = run_single_json_event(
        &[
            "rename",
            "--mode",
            "copy",
            "-i",
            path_str(&pack.join("Old-1.pcm")),
            "-i",
            path_str(&pack.join("Old-2.pcm")),
            "--name",
            "Hack",
            "-o",
            path_str(&out),
            "--json",
        ],
        0,
    );

    assert_eq!(json["details"]["msu1"]["has_data_file"], false, "{json}");
    assert!(
        json["warnings"].to_string().contains("no .msu data file"),
        "{json}"
    );
    assert_eq!(sorted_names(&out), ["Hack-1.pcm", "Hack-2.pcm"]);
}

#[test]
fn rename_msu1_refuses_packs_it_cannot_name() {
    let cases = [
        (
            "no pack",
            vec![("readme.txt", b"x".to_vec())],
            "found no MSU-1 pack files",
        ),
        (
            "two data files",
            vec![("a.msu", Vec::new()), ("b.msu", Vec::new())],
            "more than one MSU-1 data file",
        ),
        (
            "two packs of tracks",
            vec![("a-1.pcm", track(b"aaaa")), ("b-1.pcm", track(b"bbbb"))],
            "more than one MSU-1 pack",
        ),
        (
            "one track twice",
            vec![
                ("g.msu", Vec::new()),
                ("g-1.pcm", track(b"aaaa")),
                ("g-01.pcm", track(b"bbbb")),
            ],
            "track 1 has two files",
        ),
    ];
    for (case, files, message) in cases {
        let temp = setup_temp_dir();
        let pack = temp.path().join("pack");
        write_files(&pack, &files);
        let out = temp.path().join("out");
        let json = run_single_json_event(
            &[
                "rename",
                "--mode",
                "copy",
                "-i",
                path_str(&pack),
                "--name",
                "Hack",
                "-o",
                path_str(&out),
                "--json",
            ],
            1,
        );
        assert_eq!(json["status"], "failed", "{case}: {json}");
        assert!(
            json["label"].to_string().contains(message),
            "{case}: {json}"
        );
        assert!(!out.exists(), "{case}: nothing is written");
    }
}

#[test]
fn rename_msu1_refuses_to_replace_a_file_unless_forced() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(
        &pack,
        &[
            ("g.msu", Vec::new()),
            ("g-1.pcm", track(b"new1")),
            ("g-2.pcm", track(b"new2")),
        ],
    );
    let out = temp.path().join("out");
    write_files(&out, &[("Hack-2.pcm", b"keep".to_vec())]);
    let mut args = vec![
        "rename",
        "--mode",
        "copy",
        "-i",
        path_str(&pack),
        "--name",
        "Hack",
        "-o",
        path_str(&out),
        "--json",
    ];

    let json = run_single_json_event(&args, 1);
    assert!(
        json["label"].to_string().contains("refusing to overwrite"),
        "{json}"
    );
    assert_eq!(
        sorted_names(&out),
        ["Hack-2.pcm"],
        "a refused run copies nothing"
    );
    assert_eq!(fs::read(out.join("Hack-2.pcm")).expect("kept"), b"keep");

    args.push("--force");
    run_single_json_event(&args, 0);
    assert_eq!(
        fs::read(out.join("Hack-2.pcm")).expect("replaced"),
        track(b"new2")
    );
}

#[test]
fn rename_msu1_leaves_a_pack_that_already_follows_the_rom() {
    let temp = setup_temp_dir();
    let folder = temp.path().join("roms");
    write_files(
        &folder,
        &[
            ("Hack.sfc", b"rom".to_vec()),
            ("Hack.msu", Vec::new()),
            ("Hack-1.pcm", track(b"aaaa")),
        ],
    );

    let json = run_single_json_event(
        &[
            "rename",
            "--mode",
            "copy",
            "-i",
            path_str(&folder),
            "--rom",
            path_str(&folder.join("Hack.sfc")),
            "--json",
        ],
        0,
    );

    assert_eq!(json["status"], "succeeded", "{json}");
    assert_eq!(
        sorted_names(&folder),
        ["Hack-1.pcm", "Hack.msu", "Hack.sfc"]
    );
    assert_eq!(
        fs::read(folder.join("Hack-1.pcm")).expect("track"),
        track(b"aaaa")
    );
}

#[test]
fn rename_msu1_dry_run_plans_the_copy_and_writes_nothing() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(
        &pack,
        &[
            ("g.msu", Vec::new()),
            ("g-1.pcm", track(b"aaaa")),
            ("g-3.pcm", b"bad!".to_vec()),
        ],
    );
    let out = temp.path().join("out");

    let json = run_single_json_event(
        &[
            "rename",
            "--mode",
            "copy",
            "-i",
            path_str(&pack),
            "--name",
            "Hack",
            "-o",
            path_str(&out),
            "--dry-run",
            "--json",
        ],
        0,
    );

    assert_eq!(json["details"]["dry_run"], true, "{json}");
    assert_eq!(
        json["details"]["msu1"]["missing_tracks"],
        serde_json::json!([2])
    );
    assert_eq!(
        json["details"]["msu1"]["bad_tracks"],
        serde_json::json!([3])
    );
    let writes = json["details"]["writes"].to_string();
    assert!(
        writes.contains("Hack.msu") && writes.contains("Hack-3.pcm"),
        "{writes}"
    );
    assert!(json["warnings"].to_string().contains("track 3"), "{json}");
    assert!(!out.exists(), "a dry run writes nothing");
}

#[test]
fn rename_msu1_reads_zip_and_msu1_packs_and_cleans_staging() {
    let temp = setup_temp_dir();
    let scratch = temp.path().join("scratch");
    fs::create_dir(&scratch).expect("scratch");
    let envs = [
        ("TMPDIR", path_str(&scratch)),
        ("TMP", path_str(&scratch)),
        ("TEMP", path_str(&scratch)),
    ];
    let audio = track(b"1234");

    for extension in ["zip", "MSU1"] {
        let archive = temp.path().join(format!("Pack v1.2.{extension}"));
        write_zip(
            &archive,
            &[
                ("Sound Pack/Game.msu", b"data"),
                ("Sound Pack/Game-01.PCM", &audio),
                ("Sound Pack/Game-2.pcm", b"MSU1\0\0\0\0"),
                ("Extras/other.pcm", b"unrelated"),
                ("Extras/readme.txt", b"notes"),
                // What Finder adds to a ZIP.
                ("__MACOSX/Sound Pack/._Game.msu", b"resource fork"),
                ("Sound Pack/._Game-01.pcm", b"resource fork"),
            ],
        );
        let out = temp.path().join(format!("Output {extension}"));
        let run = |extra: &[&str]| {
            let mut args = vec![
                "rename",
                "--mode",
                "copy",
                "-i",
                path_str(&archive),
                "--name",
                "New Game",
                "-o",
                path_str(&out),
                "--json",
            ];
            args.extend_from_slice(extra);
            run_json_events_with_env(&args, &envs, 0)
                .pop()
                .expect("terminal event")
        };
        let dry_run = run(&["--dry-run"]);
        let plan = &dry_run["details"]["msu1"];
        assert_eq!(plan["pack_name"], "Game", "{dry_run}");
        assert_eq!(plan["bad_tracks"], serde_json::json!([2]), "{dry_run}");
        assert_eq!(
            plan["files"][1]["source"],
            format!("{}::Sound Pack/Game-01.PCM", archive.display()),
            "{dry_run}"
        );
        assert_eq!(
            plan["ignored"].as_array().expect("ignored entries").len(),
            2
        );
        assert!(!out.exists());
        assert!(sorted_names(&scratch).is_empty());

        let written = run(&[]);
        assert_eq!(&written["details"]["msu1"], plan, "{written}");
        assert_eq!(
            sorted_names(&out),
            ["New Game-1.pcm", "New Game-2.pcm", "New Game.msu"]
        );
        assert_eq!(
            fs::read(out.join("New Game-1.pcm")).expect("copied track"),
            audio
        );
        assert_eq!(
            fs::read(out.join("New Game.msu")).expect("copied data"),
            b"data"
        );
        assert!(sorted_names(&scratch).is_empty());
        assert!(archive.exists());
    }
}

#[test]
fn rename_msu1_refuses_unsafe_or_ambiguous_archive_entries() {
    let temp = setup_temp_dir();
    let scratch = temp.path().join("scratch");
    fs::create_dir(&scratch).expect("scratch");
    let envs = [
        ("TMPDIR", path_str(&scratch)),
        ("TMP", path_str(&scratch)),
        ("TEMP", path_str(&scratch)),
    ];
    let cases = [
        ("../Game-1.pcm", "unsafe entry path"),
        ("pack/../../Game-1.pcm", "unsafe entry path"),
        ("C:/Game-1.pcm", "unsafe entry path"),
        ("another/Game-01.pcm", "track 1 has two files"),
    ];
    let audio = track(b"1234");
    for (index, (entry, expected)) in cases.iter().enumerate() {
        let archive = temp.path().join(format!("Pack-{index}.msu1"));
        write_zip(
            &archive,
            &[
                ("pack/Game.msu", b""),
                ("pack/Game-1.pcm", &audio),
                (entry, &audio),
            ],
        );
        let out = temp.path().join("out");
        let json = run_json_events_with_env(
            &[
                "rename",
                "--mode",
                "copy",
                "-i",
                path_str(&archive),
                "--name",
                "New",
                "-o",
                path_str(&out),
                "--json",
            ],
            &envs,
            1,
        )
        .pop()
        .expect("terminal event");
        assert!(
            json["label"]
                .as_str()
                .expect("error label")
                .contains(expected),
            "{json}"
        );
        assert!(!out.exists());
        assert!(!temp.path().join("Game-1.pcm").exists());
        assert!(sorted_names(&scratch).is_empty());
    }
}

#[test]
fn patch_apply_msu1_copies_the_pack_beside_the_output() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(
        &pack,
        &[("Base.msu", Vec::new()), ("Base-1.pcm", track(b"aaaa"))],
    );
    let rom = temp.path().join("base.sfc");
    fs::write(&rom, vec![0_u8; 0x8000]).expect("rom fixture");
    let patch = temp.path().join("hack.ips");
    fs::write(
        &patch,
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 16,
                data: vec![1],
            }],
            None,
        ),
    )
    .expect("patch fixture");
    let out = temp.path().join("out");
    fs::create_dir_all(&out).expect("output folder");
    let apply = |output: &Path, pack: &Path, expected_code: i32, extra: &[&str]| {
        let mut args = vec![
            "patch",
            "apply",
            "-i",
            path_str(&rom),
            "--patch",
            path_str(&patch),
            "-o",
            path_str(output),
            "--msu1",
            path_str(pack),
            "--jsonl",
        ];
        args.extend_from_slice(extra);
        // A dry run emits no running progress, which `run_single_json_event` asserts on.
        run_json_events(&args, expected_code)
            .pop()
            .expect("terminal event")
    };

    let json = apply(&out.join("My Hack.sfc"), &pack, 0, &["--dry-run"]);
    let writes = json["details"]["writes"].to_string();
    assert!(
        writes.contains("My Hack.msu") && writes.contains("My Hack-1.pcm"),
        "{json}"
    );
    assert!(sorted_names(&out).is_empty(), "a dry run writes nothing");

    let json = apply(&out.join("My Hack.sfc"), &pack, 0, &[]);
    assert_eq!(json["status"], "succeeded", "{json}");
    assert_eq!(json["details"]["msu1"]["name"], "My Hack", "{json}");
    assert_eq!(
        sorted_names(&out),
        ["My Hack-1.pcm", "My Hack.msu", "My Hack.sfc"]
    );
    let emitted = json["details"]["emitted_files"].to_string();
    assert!(emitted.contains("My Hack-1.pcm"), "{emitted}");

    // A weave-style plan goes through the shared planner, which still plans the copy.
    let emit = out.join("hack.weave.json");
    let json = apply(
        &out.join("Planned.sfc"),
        &pack,
        0,
        &["--dry-run", "--emit-weave", path_str(&emit)],
    );
    assert_eq!(json["details"]["msu1"]["name"], "Planned", "{json}");
    assert!(
        sorted_names(&out)
            .iter()
            .all(|name| !name.starts_with("Planned"))
    );

    // A weave dry run with an -o file plans the copy beside it.
    let weave = temp.path().join("hack.weave.json");
    fs::write(&weave, b"{}").expect("weave fixture");
    let json = apply(
        &out.join("Woven.sfc"),
        &pack,
        0,
        &["--dry-run", "--weave", path_str(&weave)],
    );
    assert_eq!(json["details"]["msu1"]["name"], "Woven", "{json}");

    // An archive output names the pack after the ROM inside it.
    let json = apply(
        &out.join("Zipped.sfc.zip"),
        &pack,
        0,
        &["--compress-format", "zip"],
    );
    assert_eq!(json["details"]["msu1"]["name"], "Zipped", "{json}");
    assert!(out.join("Zipped.msu").exists() && out.join("Zipped-1.pcm").exists());

    // A pack that cannot be copied keeps the patched ROM and warns.
    fs::write(out.join("Taken.msu"), b"someone else's").expect("existing data file");
    let json = apply(&out.join("Taken.sfc"), &pack, 0, &[]);
    assert_eq!(json["status"], "succeeded", "{json}");
    assert!(
        json.to_string()
            .contains("apply succeeded but --msu1 failed"),
        "{json}"
    );
    assert!(out.join("Taken.sfc").exists());
    assert!(!out.join("Taken-1.pcm").exists());
    assert_eq!(
        fs::read(out.join("Taken.msu")).expect("data"),
        b"someone else's"
    );

    let archive = temp.path().join("Audio.msu1");
    let audio = track(b"base");
    write_zip(
        &archive,
        &[("Music/Base.msu", b"data"), ("Music/Base-1.pcm", &audio)],
    );
    let dry_run = apply(&out.join("Archived.sfc"), &archive, 0, &["--dry-run"]);
    assert_eq!(dry_run["details"]["msu1"]["name"], "Archived", "{dry_run}");
    assert!(!out.join("Archived-1.pcm").exists());
    let actual = apply(&out.join("Archived.sfc"), &archive, 0, &[]);
    assert_eq!(
        actual["details"]["msu1"], dry_run["details"]["msu1"],
        "{actual}"
    );
    assert_eq!(
        fs::read(out.join("Archived-1.pcm")).expect("copied track"),
        audio
    );

    let bad_archive = temp.path().join("Invalid.zip");
    fs::write(&bad_archive, b"not an archive").expect("invalid pack");
    let actual = apply(&out.join("Bad Pack.sfc"), &bad_archive, 1, &[]);
    assert!(
        actual["label"]
            .as_str()
            .expect("error label")
            .contains("--msu1"),
        "{actual}"
    );
    assert!(!out.join("Bad Pack.sfc").exists());

    let json = apply(&out.join("Other.sfc"), &temp.path().join("missing"), 1, &[]);
    assert!(json["label"].to_string().contains("--msu1"), "{json}");
    assert!(
        !out.join("Other.sfc").exists(),
        "a bad pack stops the apply first"
    );
}

#[test]
fn rom_names_keep_the_dots_that_are_not_an_extension() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("Pack");
    write_files(
        &pack,
        &[("Old.msu", b"data".to_vec()), ("Old-1.pcm", track(b"one!"))],
    );
    for (rom, name) in [
        ("Game (v1.1)-patched.zip", "Game (v1.1)-patched"),
        ("Zelda Hack v1.2.zip", "Zelda Hack v1.2"),
        ("Zelda Hack v1.2", "Zelda Hack v1.2"),
        ("Zelda Hack v1.2.SFC", "Zelda Hack v1.2"),
        ("Disc v1.2.chd", "Disc v1.2"),
        ("Disc v1.2.ccd", "Disc v1.2"),
        ("Disc v1.2.mds", "Disc v1.2"),
    ] {
        let out = temp.path().join(name).join(rom);
        cargo_bin_cmd!("rom-weaver")
            .args([
                "rename",
                "--mode",
                "copy",
                "--input",
                path_str(&pack),
                "--rom",
                rom,
            ])
            .args(["--output", path_str(&out)])
            .assert()
            .success();
        assert_eq!(
            sorted_names(&out),
            [format!("{name}-1.pcm"), format!("{name}.msu")],
            "{rom}"
        );
    }
}

#[test]
fn macos_junk_files_are_not_part_of_the_pack() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("Pack");
    write_files(
        &pack,
        &[
            ("Old.msu", b"data".to_vec()),
            ("._Old.msu", b"junk".to_vec()),
            ("Old-1.pcm", track(b"one!")),
            ("._Old-1.pcm", b"junk".to_vec()),
        ],
    );
    let out = temp.path().join("out");
    let output = cargo_bin_cmd!("rom-weaver")
        .args([
            "rename",
            "--mode",
            "copy",
            "--input",
            path_str(&pack),
            "--name",
            "Hack",
        ])
        .args(["--output", path_str(&out)])
        .assert()
        .success();
    assert!(!String::from_utf8_lossy(&output.get_output().stderr).contains("skipped"));
    assert_eq!(sorted_names(&out), ["Hack-1.pcm", "Hack.msu"]);
}

#[cfg(unix)]
#[test]
fn ctrl_c_during_the_pack_copy_keeps_the_patched_rom() {
    use std::os::unix::process::CommandExt as _;
    use std::time::{Duration, Instant};

    let temp = setup_temp_dir();
    let pack = temp.path().join("Pack");
    fs::create_dir_all(&pack).expect("pack folder");
    // Sparse, and large enough that the copy is still running when the signal arrives.
    let big = pack.join("Old-1.pcm");
    fs::write(&big, track(b"")).expect("track header");
    fs::File::options()
        .write(true)
        .open(&big)
        .and_then(|file| file.set_len(2 * 1024 * 1024 * 1024))
        .expect("grow track");
    fs::write(temp.path().join("game.sfc"), b"abcdefgh").expect("rom");
    fs::write(
        temp.path().join("change.ips"),
        b"PATCH\x00\x00\x00\x00\x01ZEOF",
    )
    .expect("patch");
    let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin!("rom-weaver"));
    command
        .args([
            "patch",
            "apply",
            "--input",
            "game.sfc",
            "--patch",
            "change.ips",
        ])
        .args(["--output", "Hack.sfc", "--no-compress", "--msu1", "Pack"])
        .current_dir(temp.path())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());
    // The runner can start tests with SIGINT ignored.
    // SAFETY: only async-signal-safe signal() runs between fork and exec.
    unsafe {
        command.pre_exec(|| {
            libc::signal(libc::SIGINT, libc::SIG_DFL);
            Ok(())
        });
    }
    let mut child = command.spawn().expect("spawn patch apply");
    let copy = temp.path().join("Hack-1.pcm");
    let deadline = Instant::now() + Duration::from_secs(120);
    while !copy.exists() {
        assert!(
            child.try_wait().expect("status").is_none() && Instant::now() < deadline,
            "the run never started to copy the pack"
        );
        std::thread::sleep(Duration::from_millis(1));
    }

    // SAFETY: the child is not reaped yet and SIGINT is a valid signal.
    unsafe { libc::kill(child.id() as i32, libc::SIGINT) };

    let output = child.wait_with_output().expect("output");
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert_eq!(output.status.code(), Some(130), "{stderr}");
    assert_eq!(
        fs::read(temp.path().join("Hack.sfc")).expect("patched ROM"),
        b"Zbcdefgh"
    );
    assert!(!copy.exists(), "{stderr}");
}

#[cfg(unix)]
#[test]
fn a_failed_msu1_copy_removes_only_the_folders_it_made() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(
        &pack,
        &[
            ("g.msu", Vec::new()),
            ("g-1.pcm", track(b"one")),
            ("g-2.pcm", track(b"two")),
        ],
    );
    let kept = temp.path().join("kept");
    fs::create_dir(&kept).expect("existing folder");
    for out in [kept.join("new/deep"), kept.clone()] {
        // The limit lets the empty data file through and fails the first track's write.
        let args = [
            "rename",
            "--mode",
            "copy",
            "-i",
            path_str(&pack),
            "--name",
            "Hack",
            "-o",
        ];
        let output = output_with_file_size_limit(&[&args[..], &[path_str(&out)]].concat(), 0);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(1), "{stderr}");
        assert!(stderr.contains("Hack-1.pcm"), "{stderr}");
        assert_eq!(sorted_names(&kept), Vec::<String>::new(), "{stderr}");
    }
}

// macOS clones the pack files, so the file size limit cannot fail the copy there.
#[cfg(target_os = "linux")]
#[test]
fn a_failed_forced_msu1_copy_replaces_no_file() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    let long = track(&[b'x'; 4096]);
    write_files(
        &pack,
        &[
            ("g.msu", Vec::new()),
            ("g-1.pcm", track(b"one")),
            ("g-2.pcm", long),
        ],
    );
    let out = temp.path().join("out");
    let names = ["Hack-1.pcm", "Hack-2.pcm", "Hack.msu"];
    write_files(&out, &names.map(|name| (name, b"old".to_vec())));
    let args = [
        "rename",
        "--mode",
        "copy",
        "-i",
        path_str(&pack),
        "--name",
        "Hack",
        "--force",
        "-o",
        path_str(&out),
    ];
    let output = output_with_file_size_limit(&args, 1024);
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert_eq!(output.status.code(), Some(1), "{stderr}");
    assert_eq!(sorted_names(&out), names, "{stderr}");
    for name in names {
        assert_eq!(
            fs::read(out.join(name)).expect("old file"),
            b"old",
            "{name}"
        );
    }
}

#[test]
fn a_forced_msu1_copy_replaces_files_from_a_read_only_pack() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(&pack, &[("g.msu", Vec::new()), ("g-1.pcm", track(b"one"))]);
    for name in ["g.msu", "g-1.pcm"] {
        let mut permissions = fs::metadata(pack.join(name))
            .expect("pack file")
            .permissions();
        permissions.set_readonly(true);
        fs::set_permissions(pack.join(name), permissions).expect("read-only pack");
    }
    let out = temp.path().join("out");
    write_files(
        &out,
        &[
            ("Hack.msu", b"old".to_vec()),
            ("Hack-1.pcm", b"old".to_vec()),
        ],
    );
    // Another hard link makes the replacement write in place.
    fs::hard_link(out.join("Hack-1.pcm"), temp.path().join("link.pcm")).expect("hard link");
    let args = [
        "rename",
        "--mode",
        "copy",
        "-i",
        path_str(&pack),
        "--name",
        "Hack",
        "--force",
        "-o",
        path_str(&out),
    ];
    command_stdout(&args, 0);
    assert_eq!(fs::read(out.join("Hack.msu")).expect("data file"), b"");
    assert_eq!(
        fs::read(out.join("Hack-1.pcm")).expect("track"),
        track(b"one")
    );
    let replaced = fs::metadata(out.join("Hack.msu")).expect("data file");
    assert!(!replaced.permissions().readonly());
}

#[test]
fn the_msu1_wire_tag_plans_and_then_copies_a_pack_beside_its_rom() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    write_files(&pack, &[("Old.msu", b"data".to_vec())]);
    let rom = temp.path().join("New.sfc");
    fs::write(&rom, b"rom").expect("rom");
    let copy = temp.path().join("New.msu");
    let request = serde_json::json!({ "input": [&pack], "rom": &rom });

    let plan = run_tools_wire("msu1", request.clone(), true);
    assert_eq!(plan.status, OperationStatus::Succeeded, "{}", plan.label);
    assert!(
        plan.label.starts_with("dry run: would copy"),
        "{}",
        plan.label
    );
    assert!(!copy.exists());

    let report = run_tools_wire("msu1", request, false);
    assert_eq!(
        report.status,
        OperationStatus::Succeeded,
        "{}",
        report.label
    );
    assert_eq!(report.command, "rename");
    assert_eq!(fs::read(copy).expect("copy"), b"data");
    assert!(pack.join("Old.msu").exists());
}
