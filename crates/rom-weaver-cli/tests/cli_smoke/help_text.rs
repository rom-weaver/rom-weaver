//! What `--help` promises, and the errors that point at the same facts.

use super::shared::*;

fn help(args: &[&str]) -> String {
    let args = [args, &["--help"]].concat();
    String::from_utf8(command_stdout(&args, 0)).expect("UTF-8 help")
}

/// The help text of one flag: the lines between it and the next flag, on one line.
fn flag_help(help: &str, flag: &str) -> String {
    let mut lines = help
        .lines()
        .skip_while(|line| !line.trim_start().starts_with(flag));
    let row = lines
        .next()
        .unwrap_or_else(|| panic!("no {flag} in:\n{help}"));
    let rest = lines.take_while(|line| !line.trim_start().starts_with('-') && !line.is_empty());
    std::iter::once(row)
        .chain(rest)
        .collect::<Vec<_>>()
        .join(" ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[test]
fn stream_notes_extend_the_input_and_output_help() {
    const STDIN: &str = "- reads stdin";
    const STDOUT: &str = "- writes";
    const STDOUT_NAMED: &str = "or - for stdout";
    for (args, flag, own_help, note) in [
        (
            &["compress"][..],
            "-i, --input",
            "pass the .cue or .gdi alone",
            STDIN,
        ),
        (
            &["convert"],
            "-i, --input",
            "pass the .cue or .gdi alone",
            STDIN,
        ),
        (&["extract"], "-i, --input", "Archive or", STDIN),
        (
            &["compress"],
            "-o, --output",
            "Where to write the archive",
            STDOUT,
        ),
        (
            &["convert"],
            "-o, --output",
            "its extension sets the format",
            STDOUT,
        ),
        (&["extract"], "-o, --output", "Directory to write", STDOUT),
        (&["trim"], "-o, --output", "single trimmable input", STDOUT),
        (
            &["patch", "apply"],
            "-o, --output",
            "<name>-patched.<ext>",
            STDOUT,
        ),
        (
            &["patch", "create"],
            "-o, --output",
            "Required unless --plan",
            STDOUT,
        ),
        (
            &["patch", "undo"],
            "-o, --output",
            "the restored ROM",
            STDOUT,
        ),
        (
            &["header", "remove"],
            "-o, --output",
            "the headerless ROM",
            STDOUT,
        ),
        (
            &["header", "add"],
            "-o, --output",
            "the headered ROM",
            STDOUT,
        ),
        (
            &["header", "repair"],
            "-o, --output",
            "the repaired ROM",
            STDOUT,
        ),
        (
            &["weave", "create"],
            "-o, --output",
            "rom-weaver-weave.json",
            STDOUT_NAMED,
        ),
        (
            &["save", "create"],
            "-o, --output",
            "Required unless --dry-run",
            STDOUT_NAMED,
        ),
        (&["save", "set"], "-o, --output", "game-edited.sav", STDOUT),
        (
            &["save", "convert"],
            "-o, --output",
            "beside the input",
            STDOUT_NAMED,
        ),
    ] {
        let text = flag_help(&help(args), flag);
        assert!(text.contains(own_help), "{args:?} {flag}: {text}");
        assert!(text.contains(note), "{args:?} {flag}: {text}");
    }
}

#[test]
fn install_group_help_lists_the_groups() {
    let help = help(&["database", "install-group"]);
    for group in [
        "optional-arcade",
        "optional-computers",
        "optional-engines",
        "optional-mobile",
        "optional-extended",
    ] {
        assert!(help.contains(group), "{group}: {help}");
    }
}

#[test]
fn cheat_help_points_at_the_flag_that_takes_a_database_cheat() {
    let help = help(&["cheat"]);
    assert!(help.contains("`patch create --cheat`"), "{help}");
    assert!(!help.contains("--code"), "{help}");
}

#[test]
fn identify_offline_is_hidden_and_still_accepted() {
    assert!(!help(&["identify"]).contains("--offline"));
    let temp = setup_temp_dir();
    let rom = temp.child("game.bin");
    fs::write(rom.path(), b"abcde").expect("fixture");
    command_stdout(
        &["identify", rom.path().to_str().expect("path"), "--offline"],
        0,
    );
}

#[test]
fn options_are_listed_under_the_heading_they_belong_to() {
    let compress = help(&["compress"]);
    let position = |flag: &str| compress.find(flag).expect("compress flag");
    assert!(position("--input <") < position("--rvz-block-size"));
    assert!(position("--level <") < position("--rvz-block-size"));

    let playlist = help(&["playlist"]);
    let file = playlist.find("[FILE]...").expect("positional");
    assert!(file < playlist.find("Options:").expect("options"));

    for command in ["apply", "create"] {
        let help = help(&["patch", command]);
        let cheats = help.find("\nCheats:").expect("cheats heading");
        for flag in ["--code <", "--code-system <", "--code-kind <", "--cheat <"] {
            assert!(
                cheats < help.find(flag).expect(flag),
                "{command} {flag}: {help}"
            );
        }
    }
    assert!(!help(&["patch", "undo"]).contains("\nBasic:"));
}

#[test]
fn checksum_errors_name_only_the_forms_the_flag_takes() {
    let rejected = |args: &[&str]| {
        let assert = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(args)
            .assert()
            .code(2);
        String::from_utf8_lossy(&assert.get_output().stderr).into_owned()
    };
    let apply = ["patch", "apply", "game.bin", "--patch", "a.ips"];
    let create = [
        "patch",
        "create",
        "--original",
        "a",
        "--modified",
        "b",
        "-o",
        "c.bps",
    ];
    let validate = ["patch", "validate", "game.bin", "--patch", "a.ips"];
    for (command, flag) in [
        (&["checksum", "game.bin"][..], "--expect-in"),
        (&apply, "--assume-in"),
        (&apply, "--expect-in"),
        (&apply, "--expect-out"),
        (&create, "--assume-in"),
        (&validate, "--assume-in"),
    ] {
        for value in ["crc32", "size=4"] {
            let stderr = rejected(&[command, &[flag, value]].concat());
            assert!(
                stderr.contains("expected ALGO=HEX, as in"),
                "{flag}: {stderr}"
            );
            assert!(!stderr.contains("size=N"), "{flag} {value}: {stderr}");
        }
    }
    let stderr = rejected(&[&validate[..], &["--expect-in", "crc32"]].concat());
    assert!(
        stderr.contains("ALGO=HEX, size=N, or min-size=N"),
        "{stderr}"
    );
    let weave = ["weave", "create", "-i", "a", "--patch", "b", "-o", "c.json"];
    for value in ["crc32", "min-size=4"] {
        let stderr = rejected(&[&weave[..], &["--assume-in", value]].concat());
        assert!(
            stderr.contains("expected ALGO=HEX or size=N"),
            "{value}: {stderr}"
        );
    }
}

#[test]
fn identify_hash_without_packs_says_nothing_was_searched() {
    let temp = setup_temp_dir();
    let home = temp.path().to_str().expect("path");
    let output = command_stdout_with_env(
        &["identify", "--hash", "1234abcd", "--json"],
        &[("HOME", home), ("XDG_DATA_HOME", home)],
        0,
    );
    let report: Value = serde_json::from_slice(&output).expect("json");
    assert_eq!(report["label"], "no identify database is available");
    let identify = &report["details"]["identify"];
    assert_eq!(identify["condition"], "database_required");
    assert!(
        identify["hint"]
            .as_str()
            .expect("hint")
            .contains("rom-weaver setup"),
        "{report}"
    );
}

#[test]
fn patch_outputs_that_are_folders_say_so() {
    let temp = setup_temp_dir();
    fs::create_dir(temp.path().join("folder")).expect("folder");
    fs::write(temp.path().join("game.bin"), b"0123456789abcdef").expect("rom");
    fs::write(temp.path().join("new.bin"), b"01x3456789abcdef").expect("rom");
    let run = |args: &[&str], code: i32| {
        let assert = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .current_dir(temp.path())
            .args(args)
            .assert()
            .code(code);
        String::from_utf8_lossy(&assert.get_output().stderr).into_owned()
    };
    run(
        &[
            "patch",
            "create",
            "--original",
            "game.bin",
            "--modified",
            "new.bin",
            "-o",
            "change.ppf",
            "--ppf-undo",
        ],
        0,
    );
    for (command, rom) in [("apply", "game.bin"), ("undo", "new.bin")] {
        for extra in [&[][..], &["--dry-run"], &["--force"]] {
            let args = [
                &[
                    "patch",
                    command,
                    rom,
                    "--patch",
                    "change.ppf",
                    "-o",
                    "folder",
                ][..],
                extra,
            ]
            .concat();
            let stderr = run(&args, 1);
            assert!(
                stderr.contains("output `folder` is a directory; choose a different --output path"),
                "{args:?}: {stderr}"
            );
        }
    }
}
