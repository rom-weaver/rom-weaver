//! Usability of the `patch apply` and `patch validate` command lines: the
//! positional ROM, the short help, and the wording of their errors.

use super::shared::*;

fn vcdiff_fixture(name: &str) -> String {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/vcdiff")
        .join(name)
        .to_str()
        .expect("fixture path")
        .to_owned()
}

fn archive_fixture(name: &str) -> String {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/rom-weaver-webapp/tests/fixtures/archives")
        .join(name)
        .to_str()
        .expect("fixture path")
        .to_owned()
}

/// Runs the CLI with stdin closed, so no selection prompt can open.
fn run(args: &[&str], expected_code: i32) -> (String, String) {
    let assert = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(args)
        .env("NO_COLOR", "1")
        .write_stdin("")
        .assert()
        .code(expected_code);
    let output = assert.get_output();
    (
        String::from_utf8_lossy(&output.stdout).into_owned(),
        String::from_utf8_lossy(&output.stderr).into_owned(),
    )
}

fn path(child: &assert_fs::fixture::ChildPath) -> String {
    child.path().to_str().expect("path").to_owned()
}

#[test]
fn patch_apply_and_validate_accept_a_positional_rom() {
    let temp = setup_temp_dir();
    let source = vcdiff_fixture("secondary-source.bin");
    let patch = vcdiff_fixture("secondary-djw.xdelta");
    let expected = fs::read(vcdiff_fixture("secondary-target.bin")).expect("target");

    for spelling in ["apply", "weave"] {
        let positional = temp.child(format!("{spelling}-positional.bin"));
        let named = temp.child(format!("{spelling}-named.bin"));
        run(
            &[
                "patch",
                spelling,
                &source,
                "--patch",
                &patch,
                "-o",
                &path(&positional),
                "--no-compress",
            ],
            0,
        );
        run(
            &[
                "patch",
                spelling,
                "-i",
                &source,
                "--patch",
                &patch,
                "-o",
                &path(&named),
                "--no-compress",
            ],
            0,
        );
        assert_eq!(fs::read(positional.path()).expect("positional"), expected);
        assert_eq!(fs::read(named.path()).expect("named"), expected);
    }

    let (positional, _) = run(&["patch", "validate", &source, "--patch", &patch], 0);
    let (named, _) = run(&["patch", "validate", "-i", &source, "--patch", &patch], 0);
    assert_eq!(positional, named);
    assert!(
        positional.contains("patch validation passed"),
        "{positional}"
    );

    // The ROM may also come after the patches.
    run(&["patch", "validate", "--patch", &patch, &source], 0);
}

#[test]
fn patch_commands_reject_a_positional_rom_with_input_flag() {
    for command in ["apply", "validate"] {
        let (_, stderr) = run(
            &[
                "patch", command, "one.bin", "--input", "two.bin", "--patch", "fix.bps",
            ],
            2,
        );
        assert!(
            stderr.contains("use either FILE or -i, --input, not both"),
            "{command}: {stderr}"
        );
    }
}

#[test]
fn patch_commands_name_both_input_forms_when_the_rom_is_missing() {
    for command in ["apply", "validate"] {
        let (_, stderr) = run(&["patch", command, "--patch", "fix.bps"], 2);
        assert!(
            stderr.contains("<--input <PATH>|FILE>"),
            "{command}: {stderr}"
        );
    }
}

#[test]
fn cheat_usage_lists_the_action_before_the_rom() {
    let (_, stderr) = run(&["cheat"], 2);
    assert!(
        stderr.contains("<ACTION> <FILE|--input <ROM>>"),
        "usage should match `cheat list FILE`: {stderr}"
    );
}

const ADVANCED_APPLY_FLAGS: &[&str] = &[
    "--target",
    "--filter",
    "--no-extract",
    "--no-ignore",
    "--with ",
    "--without ",
    "--without-cheats",
    "--compress-codec",
    "--compress-level",
    "--msu1",
    "--assume-in",
    "--patch-header",
    "--patch-basis",
    "--default-patch-basis",
    "--output-header",
    "--repair-checksum",
    "--n64-byte-order",
    "--ignore-checksum-validation",
    "--patch-input-check",
    "--patch-output-check",
    "--expect-out",
    "--code ",
    "--code-system",
    "--code-kind",
    "--cheat ",
    "--cheat-database",
    "--cheat-system",
    "--game",
    "--allow-cheat-conflicts",
    "--emit-weave",
    "--tui",
    "--threads",
];

const COMMON_APPLY_FLAGS: &[&str] = &[
    "--input",
    "--patch ",
    "--output",
    "--no-compress",
    "--compress-format",
    "--select",
    "--patch-select",
    "--weave",
    "--expect-in",
    "--force",
];

#[test]
fn patch_apply_short_help_shows_the_example_before_the_options() {
    for args in [
        ["patch", "apply", "-h"].as_slice(),
        ["patch", "weave", "-h"].as_slice(),
        ["weave", "--input", "game.bin", "-h"].as_slice(),
    ] {
        let (help, _) = run(args, 0);
        let example = help
            .find("rom-weaver patch apply -i game.sfc --patch hack.bps -o hacked.sfc")
            .unwrap_or_else(|| panic!("{args:?}: no example\n{help}"));
        let first_option = help
            .find("-i, --input <PATH>")
            .unwrap_or_else(|| panic!("{args:?}: no --input\n{help}"));
        assert!(
            example < first_option,
            "{args:?}: example must come before the options\n{help}"
        );
        assert!(
            help.find("Usage:").expect("usage") < example,
            "{args:?}: example must follow usage\n{help}"
        );
        assert!(help.contains("Run with --help for every option"), "{help}");
        for flag in COMMON_APPLY_FLAGS {
            assert!(help.contains(flag), "{args:?}: -h lost {flag}\n{help}");
        }
        for flag in ADVANCED_APPLY_FLAGS {
            assert!(
                !help.contains(flag),
                "{args:?}: -h should leave {flag} to --help\n{help}"
            );
        }
    }
}

#[test]
fn patch_apply_long_help_keeps_every_option() {
    for args in [
        ["patch", "apply", "--help"].as_slice(),
        ["weave", "--input", "game.bin", "--help"].as_slice(),
    ] {
        let (help, _) = run(args, 0);
        assert!(
            help.find("Example:").expect("example")
                < help.find("-i, --input <PATH>").expect("input"),
            "{args:?}\n{help}"
        );
        assert!(!help.contains("Run with --help"), "{args:?}\n{help}");
        for flag in COMMON_APPLY_FLAGS.iter().chain(ADVANCED_APPLY_FLAGS) {
            let flag = flag.trim_end();
            assert!(help.contains(flag), "{args:?}: --help lost {flag}\n{help}");
        }
    }
}

#[test]
fn patch_validate_explains_dry_run_and_plan_exit_status() {
    let source = vcdiff_fixture("secondary-source.bin");
    let patch = vcdiff_fixture("secondary-djw.xdelta");
    let mismatch = [
        "patch",
        "validate",
        "-i",
        &source,
        "--patch",
        &patch,
        "--patch-input-check",
        "crc32=00000000",
    ];

    // The existing exit codes stay as they are.
    run(&mismatch, 1);
    let (dry_run, _) = run(&[&mismatch[..], &["--dry-run"]].concat(), 0);
    assert!(
        dry_run.contains("no patches were validated"),
        "dry run must say nothing was validated:\n{dry_run}"
    );
    let (plan, _) = run(&[&mismatch[..], &["--plan"]].concat(), 0);
    assert!(plan.contains("0 passed, 1 failed"), "{plan}");

    let (json, _) = run(&[&mismatch[..], &["--dry-run", "--json"]].concat(), 0);
    let report: Value = serde_json::from_str(&json).expect("json");
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("no patches were validated"),
        "{report}"
    );

    let (help, _) = run(&["patch", "validate", "--help"], 0);
    let help = help.split_whitespace().collect::<Vec<_>>().join(" ");
    for expected in [
        "Exit 0 means they all passed; a failed check exits 1",
        "--dry-run Nothing is validated",
        "exits 0 even when a patch would fail",
        "the exit status reports whether planning succeeded, not whether the patches passed",
        "should run without --dry-run or --plan",
    ] {
        assert!(help.contains(expected), "missing {expected:?}:\n{help}");
    }
}

#[test]
fn patch_select_is_suggested_when_the_rom_selection_misses_in_a_patch_archive() {
    let temp = setup_temp_dir();
    let rom = archive_fixture("multi-rom.zip");
    let patches = archive_fixture("multi-patch.zip");
    let output = temp.child("patched.bin");
    let output = path(&output);
    let base = |command: &'static str| -> Vec<String> {
        let mut args = vec![
            "patch".to_string(),
            command.to_string(),
            "-i".to_string(),
            rom.clone(),
            "--select".to_string(),
            "game.bin".to_string(),
            "--patch".to_string(),
            patches.clone(),
        ];
        if command == "apply" {
            args.extend([
                "-o".to_string(),
                output.clone(),
                "--no-compress".to_string(),
            ]);
        }
        args
    };
    for command in ["apply", "validate"] {
        let args = base(command);
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let (_, stderr) = run(&args, 1);
        assert!(
            stderr.contains("requested selections were not found: game.bin"),
            "{command}: {stderr}"
        );
        assert!(
            stderr.contains("add --patch-select <NAME> after its --patch"),
            "{command}: {stderr}"
        );

        let mut chosen = base(command);
        chosen.extend(["--patch-select".to_string(), "change.ips".to_string()]);
        let chosen: Vec<&str> = chosen.iter().map(String::as_str).collect();
        run(&chosen, 0);
    }
}

#[test]
fn patch_validate_names_the_failing_patch_and_its_position() {
    let temp = setup_temp_dir();
    let source = vcdiff_fixture("secondary-source.bin");
    let target = vcdiff_fixture("secondary-target.bin");
    let xdelta = vcdiff_fixture("secondary-djw.xdelta");
    let followup = path(&temp.child("followup.bps"));
    let back = path(&temp.child("back.bps"));
    run(
        &[
            "patch",
            "create",
            "--original",
            &source,
            "--modified",
            &target,
            "-o",
            &followup,
        ],
        0,
    );
    run(
        &[
            "patch",
            "create",
            "--original",
            &target,
            "--modified",
            &source,
            "-o",
            &back,
        ],
        0,
    );

    let cases: [(&[&str], &str, &str); 3] = [
        (&[&xdelta, &followup], "patch 2/2", &followup),
        (&[&back, &followup], "patch 1/2", &back),
        (&[&xdelta, &back, &back], "patch 3/3", &back),
    ];
    for (chain, position, failing) in cases {
        for command in ["validate", "apply"] {
            let mut args = vec!["patch", command, "-i", source.as_str()];
            for patch in chain {
                args.extend(["--patch", patch]);
            }
            let output = path(&temp.child(format!("out-{}.bin", chain.len())));
            if command == "apply" {
                args.extend(["-o", output.as_str(), "--no-compress", "--force"]);
            }
            let (_, stderr) = run(&args, 1);
            let expected = format!("{position} (`{failing}`)");
            assert!(
                stderr.contains(&expected),
                "{command} {chain:?}: expected {expected:?} in {stderr}"
            );
            assert!(stderr.contains("Input size invalid"), "{stderr}");
        }
    }

    // A single patch keeps the bare message, as `patch apply` does.
    let (_, stderr) = run(&["patch", "validate", "-i", &source, "--patch", &back], 1);
    assert!(!stderr.contains("patch 1/1"), "{stderr}");
    assert!(stderr.contains("Input size invalid"), "{stderr}");
}
