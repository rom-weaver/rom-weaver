use super::shared::*;

#[test]
fn noninteractive_tui_suggests_valid_commands() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let patch = temp.child("change.ips");
    let output = temp.child("patched.bin");
    let weave = temp.child("recipe.json");
    fs::write(input.path(), b"abcde").expect("input fixture");
    fs::write(patch.path(), b"PATCH\x00\x00\x00\x00\x01ZEOF").expect("patch fixture");
    let command = || {
        let mut command = Command::cargo_bin("rom-weaver").expect("binary");
        command.current_dir(temp.path()).env("HOME", temp.path());
        for key in [
            "XDG_CACHE_HOME",
            "XDG_CONFIG_HOME",
            "XDG_DATA_HOME",
            "XDG_STATE_HOME",
        ] {
            command.env(key, temp.child(key).path());
        }
        command.env("NO_COLOR", "1");
        command
    };
    let expected = "--tui needs an interactive terminal; use `weave create` or `patch apply --emit-weave` for scripted runs";
    for mode in [None, Some("--json"), Some("--jsonl")] {
        let mut run = command();
        run.args([
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("input path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "--output",
            output.path().to_str().expect("output path"),
            "--no-compress",
            "--tui",
        ])
        .write_stdin("");
        if let Some(mode) = mode {
            run.arg(mode);
        }
        let result = run.assert().code(2).get_output().clone();
        let diagnostic = if let Some(mode) = mode {
            let value: Value = serde_json::from_slice(&result.stdout).expect("structured error");
            let error = if mode == "--json" {
                &value["error"]
            } else {
                &value["details"]["error"]
            };
            assert_eq!(error["code"], "cli.interactive_required");
            assert_eq!(error["exit_code"], 2);
            error["message"].as_str().expect("error message").to_owned()
        } else {
            assert!(result.stdout.is_empty());
            String::from_utf8(result.stderr).expect("human error")
        };
        assert!(
            diagnostic.contains(expected),
            "noninteractive TUI must suggest canonical patch apply command: {diagnostic}"
        );
        for suggestion in diagnostic.split('`').skip(1).step_by(2) {
            let mut help = command();
            help.args(suggestion.split_whitespace());
            if suggestion.ends_with("--emit-weave") {
                help.arg(weave.path());
            }
            help.arg("--help").assert().success();
        }
        assert!(!output.path().exists());
        assert!(!weave.path().exists());
    }
}
#[test]
fn patch_apply_help_explains_explicit_bin_output_exception() {
    let temp = setup_temp_dir();
    let home = temp.path().to_str().expect("isolated home");
    for args in [
        ["patch", "apply", "--help"].as_slice(),
        ["patch", "weave", "--help"].as_slice(),
        ["weave", "--input", "game.bin", "--help"].as_slice(),
    ] {
        let output = command_stdout_with_env(
            args,
            &[
                ("HOME", home),
                ("XDG_CACHE_HOME", home),
                ("XDG_CONFIG_HOME", home),
                ("XDG_DATA_HOME", home),
                ("XDG_STATE_HOME", home),
                ("NO_COLOR", "1"),
            ],
            0,
        );
        let help = String::from_utf8(output).expect("UTF-8 help");
        let help = help.split_whitespace().collect::<Vec<_>>().join(" ");
        for expected in [
            "except for ambiguous disc-image extensions such as .bin",
            "For explicit raw .bin output, pass --no-compress (or --raw)",
            "--compress-format <name> to choose a container",
            "collision-safe sibling named <stem>-patched.<ext>",
        ] {
            assert!(
                help.contains(expected),
                "patch apply help must explain the explicit .bin exception: {args:?} missing {expected:?}\n{help}"
            );
        }
    }
}

#[test]
fn scalar_commands_accept_a_file_before_or_after_options() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), with_nes_header(b"input")).expect("fixture");
    let path = input.path().to_str().expect("path");

    command_stdout(&["probe", path, "--no-extract", "--json"], 0);
    command_stdout(&["checksum", "--algo", "sha1", path, "--json"], 0);
    let archive = temp.child("input.zip");
    command_stdout(
        &["compress", path, "-o", archive.path().to_str().unwrap()],
        0,
    );
    let output = temp.child("extracted");
    command_stdout(
        &[
            "extract",
            archive.path().to_str().unwrap(),
            "-o",
            output.path().to_str().unwrap(),
        ],
        0,
    );
    assert_eq!(
        fs::read(output.path().join("game.bin")).unwrap(),
        fs::read(input.path()).unwrap()
    );
    let ingested = temp.child("ingested");
    command_stdout(
        &[
            "ingest",
            path,
            "--output",
            ingested.path().to_str().unwrap(),
        ],
        0,
    );
}

#[test]
fn scalar_commands_reject_a_file_with_input_flag() {
    command_stdout(&["probe", "one.bin", "--input", "two.bin"], 2);
    command_stdout(
        &["ingest", "one.bin", "--input", "two.bin", "--output", "out"],
        2,
    );
    command_stdout(&["checksum", "one.bin", "--input", "two.bin"], 2);
    command_stdout(
        &[
            "extract", "one.bin", "--input", "two.bin", "--output", "out",
        ],
        2,
    );
    command_stdout(&["identify", "one.bin", "--input", "two.bin"], 2);
}

#[test]
fn scalar_commands_keep_missing_input_errors() {
    command_stdout(&["probe"], 2);
    command_stdout(&["checksum"], 2);
    command_stdout(&["extract", "--output", "out"], 2);
    command_stdout(&["compress", "--output", "out.zip"], 2);
    command_stdout(&["trim"], 2);
}

#[test]
fn missing_input_errors_name_both_input_forms() {
    for args in [
        vec!["probe"],
        vec!["checksum"],
        vec!["extract", "--output", "out"],
        vec!["compress", "--output", "out.zip"],
        vec!["trim"],
    ] {
        let assert = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .assert()
            .code(2);
        let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
        let usage = stderr
            .lines()
            .find(|line| line.starts_with("Usage:"))
            .unwrap_or_default();
        assert!(
            stderr.contains("<--input <INPUT>|FILE>"),
            "{args:?}: {stderr}"
        );
        assert!(usage.contains("FILE"), "{args:?}: {stderr}");
    }
}

#[test]
fn inspect_and_stdin_use_the_positional_alias() {
    command_stdout_with_stdin(
        &["inspect", "-", "--no-extract", "--json"],
        &with_nes_header(b"input"),
        0,
    );
    command_stdout_with_stdin(&["checksum", "-", "--algo", "sha1", "--json"], b"input", 0);
}

#[test]
fn positional_file_accepts_a_leading_dash_after_separator() {
    let temp = setup_temp_dir();
    fs::write(temp.child("-game.nes").path(), with_nes_header(b"input")).unwrap();
    Command::new(assert_cmd::cargo::cargo_bin!("rom-weaver"))
        .current_dir(temp.path())
        .args(["probe", "--json", "--", "-game.nes"])
        .assert()
        .success();
}

#[test]
fn identify_non_file_queries_stay_valid() {
    // A fixture pack keeps the name search independent of the packs installed
    // on the machine that runs the test.
    let temp = setup_temp_dir();
    let pack = temp.child("test.pack");
    fs::write(
        pack.path(),
        super::identify::identify_pack_with_crc([0, 0, 0, 1], "Mario (USA)"),
    )
    .unwrap();
    let pack = pack.path().to_str().unwrap();
    command_stdout(&["identify", "--hash", "00000000", "--json"], 0);
    command_stdout(
        &["identify", "--name", "Mario", "--database", pack, "--json"],
        0,
    );
    command_stdout(&["identify", "database", "--help"], 0);
    let input = temp.child("sample.bin");
    fs::write(input.path(), b"sample").unwrap();
    let path = input.path().to_str().unwrap();
    let result = run_single_json_event(&["identify", path, "--json"], 0);
    assert_eq!(result["details"]["identify"]["input"], path);
    command_stdout(&["identify", path, "--hash", "00000000"], 2);
    command_stdout(
        &["identify", path, "--name", "Mario", "--database", pack],
        2,
    );
}

#[cfg(unix)]
#[test]
fn identify_preserves_backslashes_in_file_names() {
    let temp = setup_temp_dir();
    let input = temp.child("sample\\name.bin");
    fs::write(input.path(), b"sample").expect("fixture");
    let path = input.path().to_str().expect("path");
    let result = run_single_json_event(&["identify", path, "--json"], 0);
    assert_eq!(result["details"]["identify"]["input"], path);
}

#[test]
fn compress_and_trim_accept_and_order_mixed_file_inputs() {
    let temp = setup_temp_dir();
    let first = temp.child("first.bin");
    let second = temp.child("second.bin");
    fs::write(first.path(), b"first").expect("fixture");
    fs::write(second.path(), b"second").expect("fixture");
    let archive = temp.child("out.zip");

    command_stdout(
        &[
            "compress",
            first.path().to_str().expect("path"),
            "--input",
            second.path().to_str().expect("path"),
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let listing = run_single_json_event(
        &[
            "probe",
            archive.path().to_str().expect("path"),
            "--no-extract",
            "--json",
        ],
        0,
    );
    assert_eq!(listing["details"]["container"]["entries"][0], "first.bin");
    assert_eq!(listing["details"]["container"]["entries"][1], "second.bin");

    let reverse = temp.child("reverse.zip");
    command_stdout(
        &[
            "compress",
            "-i",
            second.path().to_str().unwrap(),
            first.path().to_str().unwrap(),
            "-o",
            reverse.path().to_str().unwrap(),
        ],
        0,
    );
    let listing = run_single_json_event(
        &[
            "probe",
            reverse.path().to_str().unwrap(),
            "--no-extract",
            "--json",
        ],
        0,
    );
    assert_eq!(listing["details"]["container"]["entries"][0], "second.bin");
    assert_eq!(listing["details"]["container"]["entries"][1], "first.bin");

    let planned = temp.child("planned.zip");
    let plan = run_single_json_event(
        &[
            "compress",
            first.path().to_str().unwrap(),
            second.path().to_str().unwrap(),
            "-o",
            planned.path().to_str().unwrap(),
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(plan["details"]["dry_run"], true);
    assert!(!planned.path().exists());

    command_stdout(
        &[
            "trim",
            first.path().to_str().expect("path"),
            "--input",
            second.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );
}

#[test]
fn input_alias_appears_in_native_help() {
    for args in [
        ["probe", "--help"].as_slice(),
        ["compress", "--help"].as_slice(),
        ["man", "probe"].as_slice(),
    ] {
        let output = command_stdout(args, 0);
        assert!(
            String::from_utf8_lossy(&output).contains("FILE"),
            "{args:?}"
        );
    }
    let output = command_stdout(&["completions", "zsh"], 0);
    assert!(String::from_utf8_lossy(&output).contains("File input"));
}

#[test]
fn every_single_input_command_takes_a_bare_file() {
    let temp = setup_temp_dir();
    let first = temp.child("first.bin");
    let second = temp.child("second.bin");
    fs::write(first.path(), b"abcde").expect("first fixture");
    fs::write(second.path(), b"vwxyz").expect("second fixture");
    let first = first.path().to_str().expect("path");
    let second = second.path().to_str().expect("path");

    command_stdout(&["test", first, "--dry-run", "--json"], 0);
    command_stdout(&["test", "--input", first, "--dry-run", "--json"], 0);
    command_stdout(&["test", first, "--input", second, "--dry-run"], 2);

    let both = command_stdout(
        &[
            "checksum", "-i", first, "-i", second, "--algo", "crc32", "--json",
        ],
        0,
    );
    let both = String::from_utf8(both).expect("utf-8");
    assert!(both.contains("second.bin"), "{both}");
}

#[test]
fn usage_mistakes_exit_with_code_two() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), b"abcde").expect("input fixture");
    let input = input.path().to_str().expect("path");

    command_stdout(&["patch", "create", "-i", input, "--modified", input], 2);
    command_stdout(&["identify"], 2);
    command_stdout(&["identify", "--name", "mario"], 2);
    command_stdout(&["identify", "database", "install"], 2);
    command_stdout(&["save", "create", "--game", "x"], 2);
    command_stdout(&["cheat"], 2);
}

#[test]
fn cheat_list_is_a_subcommand_with_its_own_help() {
    let help = command_stdout(&["help", "cheat", "list"], 0);
    let help = String::from_utf8(help).expect("help text");
    assert!(help.contains("--input"), "{help}");
}
