use super::shared::*;

fn report(args: &[&str]) -> Value {
    serde_json::from_slice(&command_stdout(args, 0)).expect("one complete JSON report")
}

/// The emitted `path` strings as written. Comparing these against a bare
/// `fs::canonicalize` result cannot work on Windows, where canonicalize returns
/// a verbatim path; pair them with `expected_event_path` instead.
fn emitted_paths(report: &Value) -> Vec<String> {
    report["details"]["emitted_files"]
        .as_array()
        .expect("emitted files")
        .iter()
        .map(|entry| entry["path"].as_str().expect("output path").to_string())
        .collect()
}

#[test]
fn report_output_extract_preserves_warnings_and_emitted_files() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let archive = temp.child("game.zip");
    let output = temp.child("out");
    fs::write(input.path(), b"hello world").expect("input fixture");
    command_stdout(
        &[
            "compress",
            input.path().to_str().expect("input path"),
            "-o",
            archive.path().to_str().expect("archive path"),
        ],
        0,
    );
    let result = report(&[
        "extract",
        archive.path().to_str().expect("archive path"),
        "-o",
        output.path().to_str().expect("output path"),
        "--split-bin",
        "--checksum",
        "crc32",
        "--quiet",
        "--json",
    ]);
    assert!(
        result["details"]["warnings"][0]
            .as_str()
            .expect("split-bin warning")
            .contains("ignored --split-bin for non-disc input")
    );
    let files = emitted_paths(&result);
    assert_eq!(
        files,
        [expected_event_path(output.child("game.bin").path())]
    );
    assert_eq!(
        fs::read(&files[0]).expect("extracted bytes"),
        b"hello world"
    );
    assert_eq!(
        result["details"]["emitted_files"][0]["checksums"]["crc32"],
        "0d4a1185"
    );
}

#[test]
fn report_output_format_warning_is_visible_with_quiet() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let output = temp.child("game.7z");
    fs::write(input.path(), b"hello world").expect("input fixture");
    let result = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "compress",
            input.path().to_str().expect("input path"),
            "-o",
            output.path().to_str().expect("output path"),
            "--format",
            "zip",
            "--quiet",
        ])
        .assert()
        .success()
        .get_output()
        .clone();
    assert!(result.stdout.is_empty());
    let stderr = String::from_utf8(result.stderr).expect("stderr");
    assert!(stderr.contains("warning"), "{stderr}");
    assert!(stderr.contains("zip"), "{stderr}");
    assert!(stderr.contains("7z"), "{stderr}");
    assert!(fs::read(output.path()).expect("archive").starts_with(b"PK"));
}

#[test]
fn report_output_patch_create_names_output_without_checksum_name() {
    let temp = setup_temp_dir();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("change.ips");
    fs::write(original.path(), b"hello world").expect("original fixture");
    fs::write(modified.path(), b"Hello world").expect("modified fixture");
    let result = report(&[
        "patch",
        "create",
        "--original",
        original.path().to_str().expect("original path"),
        "--modified",
        modified.path().to_str().expect("modified path"),
        "-o",
        patch.path().to_str().expect("patch path"),
        "--json",
    ]);
    assert_eq!(emitted_paths(&result), [expected_event_path(patch.path())]);
}

#[test]
fn report_output_apply_reports_failed_weave_sidecar_before_terminal_success() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let patch = temp.child("change.ips");
    let output = temp.child("patched.bin");
    let blocked_weave = temp.child("not-a-directory/weave.json");
    fs::write(input.path(), b"hello world").expect("input fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![b'H'],
            }],
            None,
        ),
    )
    .expect("patch fixture");
    fs::write(temp.child("not-a-directory").path(), b"file").expect("blocked weave parent");
    let result = report(&[
        "patch",
        "apply",
        "-i",
        input.path().to_str().expect("input path"),
        "--patch",
        patch.path().to_str().expect("patch path"),
        "-o",
        output.path().to_str().expect("output path"),
        "--no-compress",
        "--emit-weave",
        blocked_weave.path().to_str().expect("weave path"),
        "--json",
    ]);
    assert_eq!(result["status"], "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("patched bytes"),
        b"Hello world"
    );
    assert!(
        result["details"]["warnings"]
            .as_array()
            .expect("warnings")
            .iter()
            .any(|warning| warning.as_str().is_some_and(|warning| {
                warning.contains("--emit-weave") && warning.contains("failed")
            }))
    );
    assert_eq!(emitted_paths(&result), [expected_event_path(output.path())]);
}

#[test]
fn report_output_apply_emit_weave_source_overwrite_names_emit_weave_flag() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let patch = temp.child("change.ips");
    let output = temp.child("patched.bin");
    fs::write(input.path(), b"hello world").expect("input fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![b'H'],
            }],
            None,
        ),
    )
    .expect("patch fixture");
    let original = fs::read(patch.path()).expect("patch bytes");
    let result = run_single_json_event(
        &[
            "patch",
            "apply",
            "-i",
            input.path().to_str().expect("input path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "-o",
            output.path().to_str().expect("output path"),
            "--no-compress",
            "--emit-weave",
            patch.path().to_str().expect("patch path"),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(result["status"], "failed");
    assert_eq!(fs::read(patch.path()).expect("patch remains"), original);
    assert!(!output.path().exists(), "the check runs before patching");
    assert!(
        result["label"]
            .as_str()
            .expect("label")
            .contains("--emit-weave must not overwrite source"),
        "{result}"
    );
}

#[test]
fn report_output_trim_reports_final_path_and_size() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nds");
    let output = temp.child("trimmed.nds");
    fs::write(
        input.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("NDS fixture");
    let result = report(&[
        "trim",
        input.path().to_str().expect("input path"),
        "-o",
        output.path().to_str().expect("output path"),
        "--json",
    ]);
    assert_eq!(emitted_paths(&result), [expected_event_path(output.path())]);
    assert_eq!(
        result["details"]["emitted_files"][0]["size_bytes"],
        fs::metadata(output.path()).expect("output metadata").len()
    );
    assert_eq!(result["details"]["changed"], 1);
}

#[test]
fn report_output_weave_create_reports_definition_and_archive() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let patch = temp.child("change.ips");
    let definition = temp.child("rom-weaver-weave.json");
    let archive = temp.child("weave.zip");
    fs::write(input.path(), b"hello world").expect("input fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![b'H'],
            }],
            None,
        ),
    )
    .expect("patch fixture");
    let result = report(&[
        "weave",
        "create",
        "-i",
        input.path().to_str().expect("input path"),
        "--patch",
        patch.path().to_str().expect("patch path"),
        "-o",
        definition.path().to_str().expect("definition path"),
        "--weave",
        archive.path().to_str().expect("archive path"),
        "--json",
    ]);
    assert_eq!(
        emitted_paths(&result),
        [
            expected_event_path(definition.path()),
            expected_event_path(archive.path()),
        ]
    );
}

#[cfg(unix)]
#[test]
fn report_output_weave_sidecar_preserves_whitespace_in_rom_paths() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let patch = temp.child("change.ips");
    let output = temp.child("patched.bin ");
    let weave = temp.child("weave.json");
    fs::write(input.path(), b"hello world").expect("input fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![b'H'],
            }],
            None,
        ),
    )
    .expect("patch fixture");
    let result = report(&[
        "patch",
        "apply",
        "-i",
        input.path().to_str().unwrap(),
        "--patch",
        patch.path().to_str().unwrap(),
        "-o",
        output.path().to_str().unwrap(),
        "--no-compress",
        "--emit-weave",
        weave.path().to_str().unwrap(),
        "--json",
    ]);
    assert_eq!(
        emitted_paths(&result),
        [
            expected_event_path(output.path()),
            expected_event_path(weave.path()),
        ]
    );
    assert_eq!(fs::read(output.path()).unwrap(), b"Hello world");
    assert!(serde_json::from_slice::<Value>(&fs::read(weave.path()).unwrap()).is_ok());
}

#[cfg(unix)]
#[test]
fn report_output_sidecar_warning_escapes_controls_and_prints_once() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let patch = temp.child("change.ips");
    let output = temp.child("patched.bin");
    let blocked = temp.child("bad\n\x1b[31mDIR");
    fs::write(input.path(), b"hello world").expect("input fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![b'H'],
            }],
            None,
        ),
    )
    .expect("patch fixture");
    fs::write(blocked.path(), b"file").expect("blocked parent");
    for flags in [vec![], vec!["--quiet"], vec!["--verbose"], vec!["--debug"]] {
        let _ = fs::remove_file(output.path());
        let result = Command::cargo_bin("rom-weaver")
            .unwrap()
            .env_remove("ROM_WEAVER_LOG")
            .env_remove("RUST_LOG")
            .args([
                "patch",
                "apply",
                "-i",
                input.path().to_str().unwrap(),
                "--patch",
                patch.path().to_str().unwrap(),
                "-o",
                output.path().to_str().unwrap(),
                "--no-compress",
                "--emit-weave",
            ])
            .arg(blocked.child("weave.json").path())
            .args(&flags)
            .assert()
            .success()
            .get_output()
            .clone();
        let stderr = String::from_utf8(result.stderr).unwrap();
        assert!(result.stdout.is_empty());
        assert!(!stderr.contains('\x1b'), "{stderr:?}");
        assert!(!stderr.contains("bad\n"), "{stderr:?}");
        assert_eq!(
            stderr
                .lines()
                .filter(|line| line.starts_with("warning:"))
                .count(),
            1
        );
        if flags.is_empty() || flags == ["--quiet"] {
            assert_eq!(stderr.lines().count(), 1, "{stderr}");
        }
    }
}

#[test]
fn human_results_save_lists_previews_and_unchanged_values() {
    let temp = setup_temp_dir();
    let save = temp.child("fresh.srm");
    let path = save.path().to_str().expect("save path");
    let list = String::from_utf8(command_stdout(&["save", "list-games"], 0)).expect("UTF-8");
    assert!(list.lines().count() > 1, "{list}");
    assert!(!list.contains("\\n"), "{list}");
    let preview = String::from_utf8(command_stdout(
        &[
            "save",
            "create",
            "--game",
            "super-mario-world",
            "slot_1.progress.exits_completed=1",
            "--dry-run",
            "--quiet",
        ],
        0,
    ))
    .expect("UTF-8");
    assert!(preview.contains("0 -> 1"), "{preview}");
    assert!(preview.contains("no files written"), "{preview}");
    assert!(!save.path().exists());
    assert!(
        command_stdout(
            &["save", "create", "--game", "super-mario-world", "-o", path],
            0
        )
        .is_empty()
    );
    let unchanged = command_output_with_env(
        &[
            "save",
            "set",
            path,
            "slot_1.progress.exits_completed=0",
            "--game",
            "super-mario-world",
            "--quiet",
        ],
        &[],
        0,
    );
    assert!(unchanged.stdout.is_empty());
    let explanation = String::from_utf8(unchanged.stderr).expect("UTF-8");
    assert!(explanation.contains("already match"), "{explanation}");
}

#[test]
fn human_results_save_list_games_verbose_summarizes_without_repeating_the_listing() {
    let output = command_output_with_env(&["save", "list-games", "-v"], &[], 0);
    let stdout = String::from_utf8(output.stdout).expect("UTF-8");
    let stderr = String::from_utf8(output.stderr).expect("UTF-8");
    let games = stdout.lines().count();
    assert!(games > 1, "{stdout}");
    assert!(
        stderr.contains(&format!("save list-games: {games} game(s)")),
        "{stderr}"
    );
    assert!(stderr.len() < 200, "{} bytes of stderr", stderr.len());
}

#[test]
fn human_results_setup_dry_run_keeps_its_preview_with_quiet() {
    let temp = setup_temp_dir();
    let database_dir = temp.child("identify");
    let output = command_output_with_env(
        &[
            "setup",
            "--database-dir",
            database_dir.path().to_str().expect("dir path"),
            "--dry-run",
            "--quiet",
        ],
        &[],
        0,
    );
    let stdout = String::from_utf8(output.stdout).expect("UTF-8");
    assert!(stdout.starts_with("dry run: would install"), "{stdout}");
    assert!(!database_dir.path().exists());
}

#[test]
fn json_flag_with_a_value_reports_the_usage_error_as_json() {
    for flag in ["--json=1", "--jsonl=x"] {
        let report = parse_single_json_line(&command_stdout(&[flag, "formats"], 2));
        assert_eq!(
            report["details"]["error"]["code"], "cli.invalid_arguments",
            "{flag}"
        );
        assert_eq!(report["status"], "failed", "{flag}");
    }
}

#[test]
fn human_results_trim_and_empty_database_queries_explain_empty_results() {
    let temp = setup_temp_dir();
    let folder = temp.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    folder
        .child("unsupported.txt")
        .write_str("unsupported input")
        .expect("fixture");
    let trim = command_output_with_env(
        &[
            "trim",
            "-i",
            folder.path().to_str().expect("path"),
            "--quiet",
        ],
        &[],
        0,
    );
    assert!(trim.stdout.is_empty());
    let explanation = String::from_utf8(trim.stderr).expect("UTF-8");
    assert!(
        explanation.contains("no trim-eligible inputs found"),
        "{explanation}"
    );
    let database = temp.child("database");
    let status = command_stdout_with_env(
        &["identify", "database", "status"],
        &[(
            "ROM_WEAVER_DATA_DIR",
            database.path().to_str().expect("database path"),
        )],
        0,
    );
    let status = String::from_utf8(status).expect("UTF-8");
    assert!(
        !status.trim().is_empty(),
        "an empty database still has a status"
    );
}

#[test]
fn human_results_verbose_no_write_explanations_appear_once_with_elapsed_time() {
    let temp = setup_temp_dir();
    // A folder keeps trim a successful no-write run.
    let folder = temp.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    folder
        .child("unsupported.txt")
        .write_str("unsupported input")
        .expect("fixture");
    let save = temp.child("fresh.srm");
    let save_path = save.path().to_str().expect("save path");
    command_stdout(
        &[
            "save",
            "create",
            "--game",
            "super-mario-world",
            "-o",
            save_path,
        ],
        0,
    );
    for (args, explanation) in [
        (
            vec![
                "trim",
                "-i",
                folder.path().to_str().expect("path"),
                "--verbose",
            ],
            "no trim-eligible inputs found",
        ),
        (
            vec![
                "save",
                "set",
                save_path,
                "slot_1.progress.exits_completed=0",
                "--game",
                "super-mario-world",
                "--verbose",
            ],
            "The requested values already match the save",
        ),
    ] {
        let output = command_output_with_env(&args, &[], 0);
        assert!(output.stdout.is_empty());
        let stderr = String::from_utf8(output.stderr).expect("UTF-8");
        assert_eq!(stderr.matches(explanation).count(), 1, "{stderr}");
        assert!(stderr.contains("finished in"), "{stderr}");
    }
}
