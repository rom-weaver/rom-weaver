use super::shared::*;

#[test]
fn patch_weave_dry_run_lists_the_remote_source_without_downloading_it() {
    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    input.write_str("source").expect("fixture");
    let destination = temp.child("output.zip");
    let url = "https://example.invalid/rom-weaver-weave.json";
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--weave",
            url,
            "--output",
            destination.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );
    let events = parse_json_lines(&output);
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["details"]["downloads"], serde_json::json!([url]));
    assert!(!destination.path().exists());
}

#[test]
fn dry_run_keeps_patch_weave_and_ingest_destinations_untouched() {
    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("change.ips");
    input.write_str("original").expect("input");
    modified.write_str("modified").expect("modified");
    patch.write_str("PATCHEOF").expect("patch");
    let input_path = input.path().to_str().expect("path");
    let modified_path = modified.path().to_str().expect("path");
    let patch_path = patch.path().to_str().expect("path");
    let cases = [
        (
            vec![
                "patch",
                "create",
                "--original",
                input_path,
                "--modified",
                modified_path,
            ],
            "result.bps",
        ),
        (
            vec![
                "weave", "create", "--input", input_path, "--patch", patch_path,
            ],
            "rom-weaver-weave.json",
        ),
        (
            vec!["weave", "parse", "--input", input_path],
            "weave-members",
        ),
        (vec!["ingest", "--input", input_path], "ingested"),
    ];
    for (mut args, name) in cases {
        let destination = temp.child(name);
        args.extend([
            "--output",
            destination.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ]);
        let report = run_single_json_event(&args, 0);
        assert_eq!(report["details"]["dry_run"], true, "{args:?}");
        assert_eq!(report["details"]["read_only"], false, "{args:?}");
        assert!(!destination.path().exists(), "{args:?}");
    }
    assert_eq!(fs::read(input.path()).expect("input"), b"original");
    assert_eq!(fs::read(modified.path()).expect("modified"), b"modified");
    assert_eq!(fs::read(patch.path()).expect("patch"), b"PATCHEOF");
}

#[test]
fn dry_run_preserves_existing_database_files() {
    let temp = setup_temp_dir();
    let pack = temp.child("nintendo-nes.pack");
    pack.write_str("installed pack").expect("pack fixture");
    let report = run_single_json_event(
        &[
            "identify",
            "database",
            "remove",
            "nes",
            "--database-dir",
            temp.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(report["details"]["dry_run"], true);
    assert_eq!(fs::read(pack.path()).expect("pack"), b"installed pack");
}

#[test]
fn quiet_dry_run_prints_the_requested_plan() {
    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    input.write_str("source").expect("fixture");
    let destination = temp.child("output.zip");
    let output = command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--dry-run",
            "--quiet",
            "--no-color",
        ],
        0,
    );
    let output = String::from_utf8(output).expect("UTF-8 output");
    assert!(output.contains("dry run:"), "{output}");
    assert!(output.contains("nothing written"), "{output}");
    assert!(!destination.path().exists());
}

#[test]
fn extract_dry_run_reports_a_plan_without_creating_the_output_directory() {
    let temp = setup_temp_dir();
    let source = temp.child("input.bin");
    let input = temp.child("input.tar.gz");
    let output = temp.child("new-output");
    fs::write(source.path(), b"input").expect("source fixture");
    write_tar_gz_fixture(&[(source.path(), "input.bin")], input.path());

    let report = run_single_json_event(
        &[
            "--dry-run",
            "extract",
            "--input",
            input.path().to_str().expect("input path"),
            "--output",
            output.path().to_str().expect("output path"),
            "--json",
        ],
        0,
    );

    assert_eq!(report["status"], "succeeded");
    assert_eq!(report["details"]["dry_run"], true);
    assert_eq!(
        report["details"]["writes"],
        serde_json::json!([output.path().display().to_string()])
    );
    assert_eq!(report["details"]["downloads"], serde_json::json!([]));
    assert!(
        !output.path().exists(),
        "dry run must not create an output directory"
    );
}

#[test]
fn setup_dry_run_plans_the_download_without_creating_the_database_directory() {
    let temp = setup_temp_dir();
    let database_dir = temp.child("identify-database");

    let report = run_single_json_event(
        &[
            "setup",
            "--database-dir",
            database_dir.path().to_str().expect("database dir"),
            "--dry-run",
            "--json",
        ],
        0,
    );

    assert_eq!(report["status"], "succeeded");
    assert_eq!(report["details"]["dry_run"], true);
    assert_eq!(
        report["details"]["writes"],
        serde_json::json!([database_dir.path().display().to_string()])
    );
    assert_eq!(
        report["details"]["downloads"],
        serde_json::json!(["identify database release assets"])
    );
    assert!(
        !database_dir.path().exists(),
        "dry run must not create the database directory"
    );
}

#[test]
fn ppf_undo_dry_run_does_not_write_the_restored_rom() {
    let temp = setup_temp_dir();
    let rom = temp.child("patched.bin");
    let patch = temp.child("undo.ppf");
    let output = temp.child("restored.bin");
    fs::write(rom.path(), b"patched").expect("rom fixture");
    fs::write(patch.path(), b"PPF30").expect("patch fixture");

    let report = run_single_json_event(
        &[
            "patch",
            "undo",
            "--no-compress",
            "--input",
            rom.path().to_str().expect("rom path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "--output",
            output.path().to_str().expect("output path"),
            "--dry-run",
            "--json",
        ],
        0,
    );

    assert_eq!(report["status"], "succeeded");
    assert_eq!(
        report["details"]["writes"],
        serde_json::json!([output.path().display().to_string()])
    );
    assert!(
        !output.path().exists(),
        "dry run must not write the restored ROM"
    );
}

#[test]
fn native_read_only_commands_emit_the_standard_dry_run_plan() {
    for args in [
        ["formats", "--dry-run", "--json"].as_slice(),
        ["completions", "bash", "--dry-run", "--json"].as_slice(),
        ["weave", "schema", "--dry-run", "--json"].as_slice(),
    ] {
        let report = run_single_json_event(args, 0);
        assert_eq!(report["status"], "succeeded", "args={args:?}");
        assert_eq!(report["stage"], "plan", "args={args:?}");
        assert_eq!(report["details"]["dry_run"], true, "args={args:?}");
        assert_eq!(report["details"]["read_only"], true, "args={args:?}");
        assert_eq!(
            report["details"]["writes"],
            serde_json::json!([]),
            "args={args:?}"
        );
    }
}

#[test]
fn man_install_dry_run_does_not_create_its_destination() {
    let temp = setup_temp_dir();
    let output = temp.child("man-pages");

    let report = run_single_json_event(
        &[
            "man",
            "--install",
            "--man-dir",
            output.path().to_str().expect("man dir"),
            "--dry-run",
            "--json",
        ],
        0,
    );

    assert_eq!(report["status"], "succeeded");
    assert_eq!(report["details"]["dry_run"], true);
    assert_eq!(
        report["details"]["writes"],
        serde_json::json!([output.path().display().to_string()])
    );
    assert!(
        !output.path().exists(),
        "dry run must not create the man directory"
    );
}

#[test]
fn ppf_undo_dry_run_resolves_compression_path_and_warnings_without_writes() {
    let temp = setup_temp_dir();
    let rom = temp.child("patched.gba");
    let patch = temp.child("undo.ppf");
    fs::write(rom.path(), b"patched").expect("ROM fixture");
    fs::write(patch.path(), b"PPF30").expect("patch fixture");
    let output = temp.child("restored");
    let report = run_single_json_event(
        &[
            "patch",
            "undo",
            "--input",
            rom.path().to_str().expect("ROM"),
            "--patch",
            patch.path().to_str().expect("patch"),
            "--output",
            output.path().to_str().expect("output"),
            "--compress-format",
            "zip",
            "--compress-codec",
            "store",
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(report["details"]["format"], "zip");
    assert_eq!(report["details"]["codec"], "store");
    assert_eq!(
        report["details"]["writes"],
        serde_json::json!([temp.child("restored.zip").path().display().to_string()])
    );
    assert!(!output.path().exists());
    assert!(!temp.child("restored.zip").path().exists());
    let mismatched_output = temp.child("restored.7z");
    let report = run_single_json_event(
        &[
            "patch",
            "undo",
            "--input",
            rom.path().to_str().expect("ROM"),
            "--patch",
            patch.path().to_str().expect("patch"),
            "--output",
            mismatched_output.path().to_str().expect("output"),
            "--compress-format",
            "zip",
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(report["warnings"].as_array().expect("warnings").len(), 1);
    assert!(!mismatched_output.path().exists());
}

#[test]
fn ppf_undo_dry_run_rejects_invalid_compression_without_touching_output() {
    let temp = setup_temp_dir();
    let rom = temp.child("patched.gba");
    let patch = temp.child("undo.ppf");
    let output = temp.child("restored.zip");
    fs::write(rom.path(), b"patched").expect("ROM fixture");
    fs::write(patch.path(), b"PPF30").expect("patch fixture");
    fs::write(output.path(), b"keep output").expect("output fixture");
    let report = run_single_json_event(
        &[
            "patch",
            "undo",
            "--input",
            rom.path().to_str().expect("ROM"),
            "--patch",
            patch.path().to_str().expect("patch"),
            "--output",
            output.path().to_str().expect("output"),
            "--compress-codec",
            "lzma2",
            "--dry-run",
            "--json",
        ],
        2,
    );
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("unsupported zip codec")
    );
    assert_eq!(fs::read(output.path()).expect("output"), b"keep output");
}

#[test]
fn ppf_undo_dry_run_defers_raw_output_validation_until_archive_selection() {
    let temp = setup_temp_dir();
    let rom = temp.child("patched.gba");
    let packed = temp.child("rom.tar.gz");
    let patch = temp.child("undo.ppf");
    let output = temp.child("restored.gba");
    fs::write(rom.path(), b"patched").expect("ROM fixture");
    fs::write(patch.path(), b"PPF30").expect("patch fixture");
    write_tar_gz_fixture(&[(rom.path(), "patched.gba")], packed.path());
    let report = run_single_json_event(
        &[
            "patch",
            "undo",
            "--input",
            packed.path().to_str().expect("packed"),
            "--patch",
            patch.path().to_str().expect("patch"),
            "--output",
            output.path().to_str().expect("output"),
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(report["details"]["format"], "unresolved");
    assert!(
        report["details"]["notes"][0]
            .as_str()
            .expect("note")
            .contains("awaits archive payload selection")
    );
    assert!(!output.path().exists());
}

#[test]
fn ppf_undo_dry_run_marks_raw_disc_companion_outputs_unknown() {
    let temp = setup_temp_dir();
    let sheet = temp.child("disc.cue");
    let track = temp.child("track.bin");
    let patch = temp.child("undo.ppf");
    fs::write(
        sheet.path(),
        "FILE \"track.bin\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n",
    )
    .expect("disc sheet");
    fs::write(track.path(), [0u8; 2048]).expect("track");
    fs::write(patch.path(), b"PPF30").expect("patch");
    for (name, flags, unknown) in [
        ("out/restored.cue", vec!["--no-compress"], true),
        ("out/restored.zip", Vec::new(), false),
    ] {
        let output = temp.child(name);
        let mut args = vec![
            "patch",
            "undo",
            "--input",
            sheet.path().to_str().expect("sheet path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "--output",
            output.path().to_str().expect("output path"),
            "--dry-run",
            "--json",
        ];
        args.extend(flags);
        let report = run_single_json_event(&args, 0);
        assert_eq!(report["details"]["outputs_unknown"], unknown, "{name}");
        assert!(!output.path().exists());
        assert_eq!(
            fs::read(track.path()).expect("unchanged track"),
            [0u8; 2048]
        );
    }
}

#[test]
fn read_only_subcommand_dry_runs_report_a_read_only_plan() {
    let temp = setup_temp_dir();
    let rom = temp.child("game.nes");
    fs::write(rom.path(), [0u8; 32]).expect("rom fixture");
    let save = temp.child("x.sav");
    fs::write(save.path(), [0u8; 32]).expect("save fixture");
    let rom_s = rom.path().to_str().expect("path");
    let save_s = save.path().to_str().expect("path");
    for args in [
        ["cheat", "list", "-n", "-i", rom_s, "--json"].as_slice(),
        ["identify", "database", "list", "-n", "--json"].as_slice(),
        ["identify", "database", "path", "-n", "--json"].as_slice(),
        ["save", "inspect", "-n", save_s, "--json"].as_slice(),
    ] {
        let report = run_single_json_event(args, 0);
        assert_eq!(report["details"]["dry_run"], true, "args={args:?}");
        assert_eq!(report["details"]["read_only"], true, "args={args:?}");
        assert_eq!(report["details"]["outputs_unknown"], false, "args={args:?}");
    }
}

#[test]
fn man_accepts_alternate_command_names() {
    let canonical = command_stdout(&["man", "probe"], 0);
    assert_eq!(command_stdout(&["man", "inspect"], 0), canonical);
    assert!(!canonical.is_empty());
}

#[test]
fn help_accepts_a_trailing_help_flag() {
    let plain = command_stdout(&["patch", "--help"], 0);
    assert_eq!(command_stdout(&["help", "patch", "--help"], 0), plain);
    assert!(!command_stdout(&["help", "--help"], 0).is_empty());
    // A help flag anywhere after `help`, with global flags before it.
    assert_eq!(command_stdout(&["help", "-h", "patch"], 0), plain);
    assert_eq!(
        command_stdout(&["--quiet", "help", "patch", "-h"], 0),
        plain
    );
    let root = command_stdout(&["--help"], 0);
    assert_eq!(
        command_stdout(&["--json", "help", "--help"], 0),
        command_stdout(&["--json", "--help"], 0)
    );
    assert_eq!(command_stdout(&["help", "help", "--help"], 0), root);
}

#[test]
fn read_only_commands_skip_stdin_during_dry_run() {
    for args in [
        ["identify", "-", "-n"].as_slice(),
        ["checksum", "-", "-n"].as_slice(),
        ["probe", "-", "-n"].as_slice(),
    ] {
        command_stdout_with_stdin(args, b"x", 0);
    }
    for args in [
        ["compress", "-", "-n"].as_slice(),
        ["extract", "-", "-n"].as_slice(),
    ] {
        command_stdout_with_stdin(args, b"x", 2);
    }
}

/// Runs `args` as a dry run, then for real, and checks that both fail with the same error.
fn assert_dry_run_fails_like_the_real_run(args: &[&str], expected: &str) {
    let [dry, real] = [&["--dry-run"][..], &[]].map(|extra| {
        let args = [args, extra, &["--json"]].concat();
        let report = run_single_json_event(&args, 1);
        assert_eq!(report["status"], "failed", "args={args:?}");
        report
    });
    let label = dry["label"].as_str().expect("label");
    assert!(label.contains(expected), "args={args:?}: {label}");
    for key in ["label", "format", "stage", "error_kind", "error_code"] {
        assert_eq!(dry[key], real[key], "{key} differs, args={args:?}");
    }
}

#[test]
fn patch_create_dry_run_exits_and_refuses_like_the_real_run() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let output = temp.child("change.bps");
    fs::write(original.path(), b"original").expect("original fixture");
    fs::write(modified.path(), b"modified").expect("modified fixture");
    let original = original.path().to_str().expect("path");
    let modified = modified.path().to_str().expect("path");
    let output = output.path().to_str().expect("path");
    let cheat_conflict = Some("--cheat cannot be combined with --modified or --code");
    for (extra, exit_code, refusal) in [
        (
            &[
                "--modified",
                modified,
                "--format",
                "bps",
                "-o",
                original,
                "--force",
            ][..],
            1,
            Some("input and output resolve to the same file"),
        ),
        (
            &["--modified", modified, "--cheat", "X", "-o", output][..],
            2,
            cheat_conflict,
        ),
        (
            &["--code", "7E0000:01", "--cheat", "X", "-o", output],
            2,
            cheat_conflict,
        ),
        (
            &["--modified", "missing.bin", "--cheat", "X", "-o", output],
            2,
            cheat_conflict,
        ),
        (
            &[
                "--modified",
                "missing.bin",
                "--code",
                "7E0000:01",
                "-o",
                output,
            ],
            2,
            Some("--modified cannot be combined with --code"),
        ),
        (
            &["--plan", "--modified", modified, "--code", "7E0000:01"],
            0,
            None,
        ),
        (
            &["--plan", "--ppf-undo"],
            2,
            Some("--ppf-undo cannot be combined with --plan"),
        ),
        (
            &["--plan", "--modified", modified, "--ppf-undo"],
            2,
            Some("--ppf-undo cannot be combined with --plan"),
        ),
        (
            &["--plan", "--modified", modified, "--solid-author", "a"],
            2,
            Some("SOLID metadata options cannot be combined with --plan"),
        ),
        (
            &["--modified", modified, "--ppf-undo", "-o", output],
            2,
            Some("--ppf-undo requires --format ppf"),
        ),
        (
            &["--modified", modified, "--solid-game", "g", "-o", output],
            2,
            Some("SOLID metadata options require --format solid"),
        ),
        (
            &[
                "--modified",
                modified,
                "--xdelta-secondary",
                "lzma",
                "-o",
                output,
            ],
            2,
            Some("--xdelta-secondary lzma requires --format xdelta"),
        ),
        (
            &["--modified", "missing.bin", "--ppf-undo", "-o", output],
            2,
            Some("--ppf-undo requires --format ppf"),
        ),
        (
            &[
                "--patch",
                "missing.ips",
                "--modified",
                modified,
                "-o",
                output,
            ],
            2,
            Some("--patch cannot be combined with --modified"),
        ),
    ] {
        let args = [&["patch", "create", "--original", original], extra].concat();
        let [dry, real] = [&["--dry-run"][..], &[]].map(|mode| {
            let args = [&args[..], mode, &["--json"]].concat();
            run_json_events(&args, exit_code)
                .pop()
                .expect("terminal event")
        });
        if let Some(refusal) = refusal {
            let label = dry["label"].as_str().expect("label");
            assert!(label.contains(refusal), "args={args:?}: {label}");
            for key in ["label", "stage", "error_kind", "error_code"] {
                assert_eq!(dry[key], real[key], "{key} differs, args={args:?}");
            }
        } else {
            assert_eq!(dry["status"], "succeeded", "args={args:?}");
        }
    }
}

#[test]
fn compress_dry_run_refuses_parent_and_entry_name_like_the_real_run() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let output = temp.child("out.zip");
    fs::write(input.path(), b"input").expect("input fixture");
    let input = input.path().to_str().expect("path");
    let output = output.path().to_str().expect("path");
    let base = [
        "compress", "--input", input, "--format", "zip", "--output", output, "--json",
    ];
    for (extra, refusal) in [
        (&["--parent", input][..], "needs CHD output"),
        (
            &["--entry-name", "a", "--entry-name", "b"],
            "--entry-name requires",
        ),
    ] {
        let [dry, real] = [&["--dry-run"][..], &[]].map(|mode| {
            let args = [&base[..], extra, mode].concat();
            run_json_events(&args, 2).pop().expect("terminal event")
        });
        let label = dry["label"].as_str().expect("label");
        assert!(label.contains(refusal), "extra={extra:?}: {label}");
        for key in ["label", "stage", "error_kind", "error_code"] {
            assert_eq!(dry[key], real[key], "{key} differs, extra={extra:?}");
        }
    }
}

fn assert_dry_run_succeeds(args: &[&str]) {
    let args = [args, &["--dry-run", "--json"]].concat();
    let events = run_json_events(&args, 0);
    let report = events.last().expect("terminal event");
    assert_eq!(report["status"], "succeeded", "args={args:?}");
    assert_eq!(report["details"]["dry_run"], true, "args={args:?}");
}

fn compress_fixture(input: &Path, output: &Path, extra: &[&str]) {
    let args = [
        &[
            "compress",
            "--input",
            input.to_str().expect("input path"),
            "--output",
            output.to_str().expect("output path"),
            "--json",
        ],
        extra,
    ]
    .concat();
    command_stdout(&args, 0);
}

/// `roms.zip`, which holds `game.bin` and `bonus.sfc`.
fn zip_fixture(temp: &TempDir) -> PathBuf {
    let path = |name: &str| temp.path().join(name);
    fs::write(path("game.bin"), b"game").expect("game fixture");
    fs::write(path("bonus.sfc"), b"bonus").expect("bonus fixture");
    command_stdout(
        &[
            "compress",
            "--input",
            path("game.bin").to_str().expect("path"),
            path("bonus.sfc").to_str().expect("path"),
            "--output",
            path("roms.zip").to_str().expect("path"),
            "--json",
        ],
        0,
    );
    path("roms.zip")
}

/// One extract input per planner: libarchive, a CD, GD, and raw CHD, a PBP, a stream, an XISO,
/// and the shared single-output default. Each comes with an entry it holds and a file that
/// selecting that entry writes.
fn extract_fixtures(temp: &TempDir) -> Vec<(PathBuf, &'static str, &'static str)> {
    let path = |name: &str| temp.path().join(name);
    let zip = zip_fixture(temp);

    fs::write(path("cd.bin"), pseudo_random_bytes(4 * 2352, 1)).expect("cd track");
    fs::write(
        path("cd.cue"),
        "FILE \"cd.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue fixture");
    compress_fixture(&path("cd.cue"), &path("cd.chd"), &[]);

    fs::write(path("gd-1.bin"), pseudo_random_bytes(4 * 2352, 2)).expect("gd track 1");
    fs::write(path("gd-2.bin"), pseudo_random_bytes(4 * 2048, 3)).expect("gd track 2");
    fs::write(
        path("gd.gdi"),
        "2\n1 0 4 2352 gd-1.bin 0\n2 4 4 2048 gd-2.bin 0\n",
    )
    .expect("gdi fixture");
    compress_fixture(&path("gd.gdi"), &path("gd.chd"), &[]);

    fs::write(path("raw.img"), pseudo_random_bytes(8192, 4)).expect("raw fixture");
    compress_fixture(&path("raw.img"), &path("raw.chd"), &["--format", "chd-raw"]);

    fs::write(
        path("psx.pbp"),
        build_test_pbp_fixture(vec![("SLUS00001", build_test_pbp_iso(72, 7))]),
    )
    .expect("pbp fixture");

    let mut stream = GzEncoder::new(
        File::create(path("stream.sfc.gz")).expect("gz fixture"),
        DeflateCompression::default(),
    );
    stream.write_all(b"stream").expect("gz payload");
    stream.finish().expect("gz fixture");

    write_xiso_fixture_from_directory(&path("xbox"), &path("disc.xiso.iso"));

    fs::write(path("gc.iso"), build_test_gamecube_iso(0x8000)).expect("gamecube fixture");
    write_ciso_fixture_from_iso(&path("gc.iso"), &path("gc.ciso"));

    vec![
        (zip, "game.bin", "game.bin"),
        // Selecting only the sheet writes its tracks too.
        (path("cd.chd"), "cd.cue", "cd.bin"),
        (path("gd.chd"), "gd.gdi", "gd (Track 1).bin"),
        (path("raw.chd"), "raw.*", "raw.bin"),
        (path("psx.pbp"), "psx.cue", "psx.bin"),
        (path("stream.sfc.gz"), "stream.sfc", "stream.sfc"),
        (path("disc.xiso.iso"), "disc.iso", "disc.iso"),
        (path("gc.ciso"), "gc.iso", "gc.iso"),
    ]
}

#[test]
fn extract_dry_run_rejects_a_selection_that_matches_no_entry() {
    let temp = setup_temp_dir();
    let out = temp.child("out");
    for (input, entry, _) in extract_fixtures(&temp) {
        let args = [
            "extract",
            input.to_str().expect("input path"),
            "--output",
            out.path().to_str().expect("output path"),
        ];
        assert_dry_run_succeeds(&args);
        assert_dry_run_succeeds(&[&args[..], &["--select", entry]].concat());
        assert_dry_run_fails_like_the_real_run(
            &[&args[..], &["--select", "missing.bin"]].concat(),
            "requested selections were not found: missing.bin",
        );
        assert!(
            !out.path().exists(),
            "{input:?} created the output directory"
        );
    }
}

#[test]
fn extract_dry_run_refuses_an_existing_output_unless_forced() {
    let temp = setup_temp_dir();
    for (input, entry, written) in extract_fixtures(&temp) {
        let out = temp.child(format!("out-{written}"));
        let existing = out.path().join(written);
        fs::create_dir(out.path()).expect("output directory");
        fs::write(&existing, b"keep me").expect("existing output");
        let args = [
            "extract",
            input.to_str().expect("input path"),
            "--output",
            out.path().to_str().expect("output path"),
            "--select",
            entry,
        ];
        assert_dry_run_fails_like_the_real_run(&args, "refusing to overwrite existing output");
        assert_dry_run_succeeds(&[&args[..], &["--force"]].concat());
        assert_eq!(
            fs::read(&existing).expect("existing output"),
            b"keep me",
            "{input:?}"
        );
        assert_eq!(
            fs::read_dir(out.path()).expect("output directory").count(),
            1,
            "{input:?} wrote another file"
        );
    }
}

#[test]
fn forced_extract_refuses_to_write_over_its_own_source() {
    let temp = setup_temp_dir();
    let path = |name: &str| temp.path().join(name);
    let mut fixtures = extract_fixtures(&temp);
    let mut cartridge = pseudo_random_bytes(8192, 5);
    cartridge[0x100..0x104].copy_from_slice(b"NCSD");
    fs::write(path("cartridge.3ds"), cartridge).expect("3ds fixture");
    compress_fixture(
        &path("cartridge.3ds"),
        &path("cart.zcci"),
        &["--format", "z3ds"],
    );
    fixtures.push((path("cart.zcci"), "cart.cci", "cart.cci"));
    compress_fixture(&path("gc.iso"), &path("wii.rvz"), &["--format", "rvz"]);
    fixtures.push((path("wii.rvz"), "wii.iso", "wii.iso"));

    for (input, entry, written) in fixtures {
        let out = temp.child(format!("own-{written}"));
        fs::create_dir(out.path()).expect("output directory");
        fs::hard_link(&input, out.path().join(written)).expect("link the source");
        let before = fs::read(&input).expect("source");
        assert_dry_run_fails_like_the_real_run(
            &[
                "extract",
                input.to_str().expect("input path"),
                "--output",
                out.path().to_str().expect("output path"),
                "--select",
                entry,
                "--force",
            ],
            "over its own source file",
        );
        assert!(
            fs::read(&input).expect("source") == before,
            "{input:?} changed"
        );
        assert_eq!(
            fs::read_dir(out.path()).expect("output directory").count(),
            1,
            "{input:?} wrote or removed a file"
        );
    }
}

#[test]
fn extract_dry_run_only_checks_the_outputs_it_would_write() {
    let temp = setup_temp_dir();
    let out = temp.child("out");
    let zip = zip_fixture(&temp);
    fs::create_dir(out.path()).expect("output directory");
    fs::write(out.path().join("game.bin"), b"keep me").expect("existing output");
    let args = [
        "extract",
        zip.to_str().expect("zip path"),
        "--output",
        out.path().to_str().expect("output path"),
    ];
    assert_dry_run_fails_like_the_real_run(&args, "refusing to overwrite existing output");
    assert_dry_run_succeeds(&[&args[..], &["--select", "bonus.sfc"]].concat());
    assert_dry_run_fails_like_the_real_run(
        &[&args[..], &["--filter", "patch"]].concat(),
        "matched --filter patch",
    );
}

#[test]
fn extract_dry_run_rejects_an_input_or_destination_the_real_run_cannot_use() {
    let temp = setup_temp_dir();
    let zip = zip_fixture(&temp);
    let plain = temp.child("game.bin");
    let empty = temp.child("empty.zip");
    fs::write(empty.path(), b"").expect("empty fixture");
    let out = temp.child("out");
    for (input, expected) in [
        (plain.path(), "no registered container matched"),
        (empty.path(), "is empty (0 bytes)"),
    ] {
        assert_dry_run_fails_like_the_real_run(
            &[
                "extract",
                input.to_str().expect("input path"),
                "--output",
                out.path().to_str().expect("output path"),
            ],
            expected,
        );
    }
    // The operating system words this one, so only the refusal itself is compared.
    let report = run_single_json_event(
        &[
            "extract",
            zip.to_str().expect("zip path"),
            "--output",
            plain.path().to_str().expect("output path"),
            "--dry-run",
            "--json",
        ],
        1,
    );
    let label = report["label"].as_str().expect("label");
    assert!(label.contains("cannot write to"), "{label}");
    assert_eq!(fs::read(plain.path()).expect("plain file"), b"game");
}

#[test]
fn dry_runs_refuse_an_existing_output_unless_forced() {
    let temp = setup_temp_dir();
    let path = |name: &str| temp.path().join(name).to_str().expect("path").to_string();
    fs::write(path("old.gba"), build_test_gba_rom(0x8000)).expect("original fixture");
    let mut modified = build_test_gba_rom(0x8000);
    modified[0x4000] ^= 0xff;
    fs::write(path("new.gba"), &modified).expect("modified fixture");
    fs::write(path("fix.ips"), b"PATCHEOF").expect("patch fixture");
    compress_fixture(
        Path::new(&path("old.gba")),
        Path::new(&path("old.zip")),
        &[],
    );
    let mut padded = build_test_gba_rom(0x8000);
    padded.resize(0x40_0000, 0xff);
    fs::write(path("padded.gba"), padded).expect("padded fixture");
    let (old, new, patch) = (path("old.gba"), path("new.gba"), path("fix.ips"));
    let (zipped, padded, weave) = (path("old.zip"), path("padded.gba"), path("source.json"));
    command_stdout(
        &[
            "weave", "create", "--input", &old, "--patch", &patch, "--output", &weave, "--json",
        ],
        0,
    );

    let cases: [(&[&str], &str); 6] = [
        (&["compress", &old], "existing.zip"),
        (&["trim", &padded], "existing.gba"),
        (
            &["patch", "create", "--original", &old, "--modified", &new],
            "existing.bps",
        ),
        (
            &["weave", "create", "--input", &old, "--patch", &patch],
            "existing.json",
        ),
        (
            &["patch", "apply", "--input", &zipped, "--patch", &patch],
            "from-archive.gba",
        ),
        (
            &["patch", "apply", "--input", &old, "--weave", &weave],
            "from-weave.gba",
        ),
    ];
    for (command, name) in cases {
        let output = path(name);
        fs::write(&output, b"keep me").expect("existing output");
        let args = [command, &["--output", &output]].concat();
        let [dry, real] = [&["--dry-run"][..], &[]].map(|extra| {
            let args = [&args[..], extra, &["--json"]].concat();
            let report = run_single_json_event(&args, 1);
            let label = report["label"].as_str().expect("label").to_string();
            assert!(
                label.contains("refusing to overwrite existing output"),
                "{args:?}: {label}"
            );
            report
        });
        assert_eq!(dry["error_kind"], real["error_kind"], "{command:?}");
        assert_dry_run_succeeds(&[&args[..], &["--force"]].concat());
        assert_eq!(
            fs::read(&output).expect("output"),
            b"keep me",
            "{command:?}"
        );
    }
}

#[test]
fn patch_create_dry_run_skips_the_output_check_when_the_name_is_not_settled() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let output = temp.child("change.bps");
    fs::write(original.path(), b"original").expect("original fixture");
    fs::write(modified.path(), b"modified").expect("modified fixture");
    fs::write(output.path(), b"keep me").expect("existing output");
    assert_dry_run_succeeds(&[
        "patch",
        "create",
        "--original",
        original.path().to_str().expect("path"),
        "--modified",
        modified.path().to_str().expect("path"),
        "--output",
        output.path().to_str().expect("path"),
        "--checksum-name",
    ]);
    assert_eq!(fs::read(output.path()).expect("output"), b"keep me");
}

#[test]
fn ppf_undo_dry_run_refuses_an_existing_output_unless_forced() {
    let temp = setup_temp_dir();
    let rom = temp.child("patched.bin");
    let patch = temp.child("undo.ppf");
    let output = temp.child("restored.bin");
    fs::write(rom.path(), b"patched").expect("rom fixture");
    fs::write(patch.path(), b"PPF30").expect("patch fixture");
    fs::write(output.path(), b"keep me").expect("existing output");
    let args = [
        "patch",
        "undo",
        "--no-compress",
        "--input",
        rom.path().to_str().expect("rom path"),
        "--patch",
        patch.path().to_str().expect("patch path"),
        "--output",
        output.path().to_str().expect("output path"),
    ];
    let report = run_single_json_event(&[&args[..], &["--dry-run", "--json"]].concat(), 1);
    let label = report["label"].as_str().expect("label");
    assert!(
        label.contains("refusing to overwrite existing output"),
        "{label}"
    );
    assert_dry_run_succeeds(&[&args[..], &["--force"]].concat());
    assert_eq!(fs::read(output.path()).expect("output"), b"keep me");
}
