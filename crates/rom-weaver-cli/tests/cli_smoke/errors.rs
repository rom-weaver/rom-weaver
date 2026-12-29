//! What every failing command has in common: its exit code, its stable JSON code, and the text a
//! person reads.
use super::shared::*;

/// Run without the JSON flags; returns stderr.
fn human_failure(args: &[&str], code: i32) -> String {
    let output = command_output_with_env(args, &[("NO_COLOR", "1")], code);
    String::from_utf8(output.stderr).expect("UTF-8 stderr")
}

fn json_failure(args: &[&str], code: i32) -> Value {
    let args = [args, &["--json"]].concat();
    let json = run_single_json_event(&args, code);
    assert_eq!(json["status"], "failed", "{args:?}: {json}");
    assert_eq!(json["exit_code"], code, "{args:?}: {json}");
    json
}

fn write(temp: &TempDir, name: &str, bytes: &[u8]) -> String {
    let file = temp.child(name);
    fs::write(file.path(), bytes).expect("fixture");
    file.path().to_str().expect("path").to_owned()
}

fn path(temp: &TempDir, name: &str) -> String {
    temp.child(name).path().to_str().expect("path").to_owned()
}

/// Exit 2 means the command line is wrong or asks for something rom-weaver cannot do; a problem
/// with the files themselves exits 1.
#[test]
fn usage_mistakes_and_unsupported_operations_exit_2_and_other_failures_exit_1() {
    let temp = setup_temp_dir();
    let rom = write(&temp, "game.sfc", &pseudo_random_bytes(4096, 3));
    let other = write(&temp, "other.bin", &pseudo_random_bytes(4096, 5));
    let junk = write(&temp, "junk.ips", b"not a patch");
    let save = write(&temp, "blank.sav", &[0; 8192]);
    let existing = write(&temp, "existing.zip", b"keep me");
    let missing = path(&temp, "missing.bin");
    let zip = path(&temp, "out.zip");
    let rvz = path(&temp, "out.rvz");
    let rar = path(&temp, "out.rar");
    let odd = path(&temp, "out.odd");
    let bin = path(&temp, "out.sfc");

    let usage = "cli.invalid_arguments";
    let unsupported = "operation.unsupported";
    let cases: Vec<(i32, &str, Vec<&str>)> = vec![
        (
            2,
            usage,
            vec!["compress", &rom, "-o", &zip, "--codec", "bogus"],
        ),
        (
            2,
            usage,
            vec!["compress", &rom, "-o", &zip, "--codec", "zstd:99"],
        ),
        (
            2,
            usage,
            vec!["compress", &rom, "-o", &zip, "--level", "bogus"],
        ),
        (2, usage, vec!["compress", &rom, "-o", &odd]),
        (
            2,
            usage,
            vec!["compress", &rom, "-o", &odd, "--format", "bogus"],
        ),
        (2, usage, vec!["identify", "--hash", "zz"]),
        (2, usage, vec!["identify", &rom, "--system", "bogus"]),
        (
            2,
            usage,
            vec![
                "patch",
                "create",
                "--original",
                &rom,
                "--modified",
                &other,
                "-o",
                &odd,
            ],
        ),
        (2, unsupported, vec!["compress", &rom, "-o", &rar]),
        (2, unsupported, vec!["convert", &rom, "-o", &rar]),
        (2, unsupported, vec!["save", "inspect", &save]),
        (2, unsupported, vec!["save", "get", &save, "trainer.money"]),
        (
            2,
            unsupported,
            vec!["save", "set", &save, "trainer.money=1", "-o", &bin],
        ),
        (1, "input.not_found", vec!["compress", &missing, "-o", &zip]),
        (1, "output.exists", vec!["compress", &rom, "-o", &existing]),
        (
            1,
            "disc.not_gamecube_wii",
            vec!["compress", &rom, "-o", &rvz],
        ),
        (
            1,
            "IPS_HEADER_INVALID",
            vec!["patch", "apply", &rom, "--patch", &junk, "-o", &bin],
        ),
    ];
    for (code, error_code, args) in cases {
        let json = json_failure(&args, code);
        assert_eq!(json["error"]["code"], error_code, "{args:?}: {json}");
        assert_eq!(json["error"]["exit_code"], code, "{args:?}: {json}");
        human_failure(&args, code);
    }
    assert_eq!(fs::read(&existing).expect("kept"), b"keep me");
}

#[test]
fn a_missing_input_has_one_code_in_every_command() {
    let temp = setup_temp_dir();
    let rom = write(&temp, "game.bin", &[7; 4096]);
    let missing = path(&temp, "missing.bin");
    let out = path(&temp, "out.zip");
    let ips = path(&temp, "out.ips");
    let folder = path(&temp, "out");
    for args in [
        vec!["probe", &missing],
        vec!["checksum", &missing],
        vec!["identify", &missing],
        vec!["trim", &missing],
        vec!["verify", &missing],
        vec!["extract", &missing, "-o", &folder],
        vec!["compress", &missing, "-o", &out],
        vec!["convert", &missing, "-o", &out],
        vec!["save", "inspect", &missing],
        vec!["weave", "parse", &missing],
        vec!["patch", "apply", &rom, "--patch", &missing, "-o", &out],
        vec!["patch", "validate", &missing, "--patch", &rom],
        vec![
            "patch",
            "create",
            "--original",
            &rom,
            "--modified",
            &missing,
            "-o",
            &ips,
        ],
    ] {
        let json = json_failure(&args, 1);
        assert_eq!(json["error"]["code"], "input.not_found", "{args:?}: {json}");
    }
}

#[test]
fn an_existing_output_has_one_code_in_every_command() {
    let temp = setup_temp_dir();
    let mut nes = b"NES\x1a\x02\x01".to_vec();
    nes.resize(16 + 0x8000 + 0x2000, 7);
    let rom = write(&temp, "game.nes", &nes);
    let other = write(&temp, "other.nes", &vec![9; nes.len()]);
    let patch = write(&temp, "mod.ips", b"PATCH\0\0\x20\0\x01\x55EOF");
    let zip = write(&temp, "kept.zip", b"kept");
    let raw = write(&temp, "kept.nes", b"kept");
    let ips = write(&temp, "kept.ips", b"kept");
    for args in [
        vec!["compress", &rom, "-o", &zip],
        vec!["convert", &rom, "-o", &zip],
        vec!["patch", "apply", &rom, "--patch", &patch, "-o", &raw],
        vec![
            "patch",
            "create",
            "--original",
            &rom,
            "--modified",
            &other,
            "-o",
            &ips,
        ],
        vec!["header", "remove", &rom, "-o", &raw],
    ] {
        let json = json_failure(&args, 1);
        assert_eq!(json["error"]["code"], "output.exists", "{args:?}: {json}");
        let label = json["label"].as_str().expect("label");
        assert!(label.contains("--force"), "{args:?}: {label}");
    }
    for kept in [&zip, &raw, &ips] {
        assert_eq!(fs::read(kept).expect("kept"), b"kept");
    }
}

/// Every format that knows its ROM names both files, the checksum, both values at full width, and
/// what to do next.
#[test]
fn a_wrong_rom_reads_the_same_for_every_patch_format() {
    let temp = setup_temp_dir();
    let original = pseudo_random_bytes(4096, 11);
    let mut modified = original.clone();
    modified[100..110].fill(0xA5);
    // The search leaves each reported CRC32 with a leading zero, which must be printed.
    let wrong = (0_u32..)
        .map(|seed| {
            let mut bytes = original.clone();
            bytes[2000..2004].copy_from_slice(&seed.to_le_bytes());
            bytes
        })
        .find(|bytes| crc32fast::hash(bytes) < 0x0100_0000)
        .expect("a CRC32 with leading zeros");
    let expected_crc = format!("{:08x}", crc32fast::hash(&original));
    let actual_crc = format!("{:08x}", crc32fast::hash(&wrong));
    assert!(actual_crc.starts_with("00"));
    let rom = write(&temp, "right.sfc", &original);
    let target = write(&temp, "target.sfc", &modified);
    let wrong_rom = write(&temp, "wrong.sfc", &wrong);
    let output = path(&temp, "out.sfc");

    for (extension, algorithm) in [
        ("bps", "crc32"),
        ("ups", "crc32"),
        ("rup", "md5"),
        ("xdelta", "adler32"),
    ] {
        let patch = path(&temp, &format!("mod.{extension}"));
        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                &rom,
                "--modified",
                &target,
                "-o",
                &patch,
            ],
            0,
        );
        for args in [
            vec![
                "patch", "apply", &wrong_rom, "--patch", &patch, "-o", &output,
            ],
            vec!["patch", "validate", &wrong_rom, "--patch", &patch],
        ] {
            let text = human_failure(&args, 1);
            let mut lines = text.lines();
            let error = lines.next().expect("error line");
            assert!(error.starts_with("error: `"), "{text}");
            for needle in [
                "wrong.sfc`",
                &format!("mod.{extension}`"),
                &format!("checksum mismatch for {algorithm}"),
                "expected ",
                ", actual ",
            ] {
                assert!(error.contains(needle), "{args:?} lacks {needle}: {text}");
            }
            if algorithm == "crc32" {
                assert!(error.contains(&expected_crc), "{text}");
                assert!(error.contains(&actual_crc), "{text}");
            }
            let hint = lines.next().expect("hint line");
            assert!(
                hint.starts_with("hint: use the exact ROM the patch was made for"),
                "{text}"
            );
            assert!(hint.contains("--ignore-checksum-validation"), "{text}");
            assert!(!text.contains("[patch.checksum_mismatch]"), "{text}");

            let json = json_failure(&args, 1);
            assert_eq!(json["error"]["code"], "patch.checksum_mismatch", "{json}");
            assert!(
                json["error"]["hint"]
                    .as_str()
                    .expect("hint")
                    .starts_with("use the exact ROM"),
                "{json}"
            );
        }
        assert!(!temp.child("out.sfc").path().exists());
    }
}

#[test]
fn a_human_error_is_a_plain_sentence_and_verbose_adds_its_code() {
    let temp = setup_temp_dir();
    let save = write(&temp, "red.sav", &super::save::pokemon_gen1_fixture());
    let out = path(&temp, "out.sav");
    let runtime = path(&temp, "no-runtime");
    let absent = path(&temp, "absent.zip");
    for (args, exit_code, needle, code) in [
        (
            vec!["save", "get", &save, "--game", "pokemon-red", "bogus"],
            2,
            "no field `bogus`",
            "save_field_invalid",
        ),
        (
            vec![
                "save",
                "set",
                &save,
                "--game",
                "pokemon-red",
                "bogus=1",
                "-o",
                &out,
            ],
            2,
            "no field `bogus`",
            "save_field_invalid",
        ),
        (
            vec![
                "save",
                "set",
                &save,
                "--game",
                "pokemon-red",
                "trainer.money=many",
                "-o",
                &out,
            ],
            2,
            "not `many`",
            "save_value_type_invalid",
        ),
        (
            vec!["test", &save, "--runtime-dir", &runtime],
            1,
            "no emulator runtime at ",
            "cli.emulator",
        ),
        (
            vec![
                "emulator",
                "install",
                "--archive",
                &absent,
                "--sha256",
                "zz",
            ],
            2,
            "exactly 64 hexadecimal digits",
            "cli.invalid_arguments",
        ),
    ] {
        let text = human_failure(&args, exit_code);
        assert!(text.starts_with("error: "), "{args:?}: {text}");
        assert!(text.contains(needle), "{args:?}: {text}");
        for internal in ["validation failed", "i/o error", code, "(field="] {
            assert!(
                !text.contains(internal),
                "{args:?} shows {internal}: {text}"
            );
        }
        let verbose = human_failure(&[&args[..], &["-v"]].concat(), exit_code);
        assert!(
            verbose.contains(&format!("\ncode: {code}\n")),
            "{args:?}: {verbose}"
        );
        assert_eq!(json_failure(&args, exit_code)["error"]["code"], code);
    }
}

#[test]
fn an_unknown_save_field_lists_fields_and_names_inspect() {
    let temp = setup_temp_dir();
    let save = write(&temp, "red.sav", &super::save::pokemon_gen1_fixture());
    let out = path(&temp, "out.sav");
    for args in [
        vec![
            "save",
            "get",
            &save,
            "--game",
            "pokemon-red",
            "trainer.mony",
        ],
        vec![
            "save",
            "set",
            &save,
            "--game",
            "pokemon-red",
            "trainer.mony=1",
            "-o",
            &out,
        ],
    ] {
        let text = human_failure(&args, 2);
        assert!(text.contains("trainer.money"), "{args:?}: {text}");
        assert!(text.contains("rom-weaver save inspect"), "{args:?}: {text}");
    }
    assert!(!temp.child("out.sav").path().exists());
}

#[test]
fn json_argument_errors_name_the_command_the_argument_and_the_choices() {
    let json = json_failure(&["compress", "a.bin", "-o", "a.zip", "--level", "bogus"], 2);
    assert_eq!(json["command"], "compress");
    let error = &json["error"];
    assert_eq!(error["code"], "cli.invalid_arguments");
    assert_eq!(
        error["message"],
        "invalid value 'bogus' for '--level <LEVEL>'"
    );
    assert_eq!(error["arguments"], serde_json::json!(["--level <LEVEL>"]));
    assert!(
        error["valid_values"]
            .as_array()
            .expect("choices")
            .contains(&Value::from("medium")),
        "{json}"
    );

    let json = json_failure(&["patch", "apply", "--bogus"], 2);
    assert_eq!(json["command"], "patch-apply");
    let error = &json["error"];
    assert_eq!(error["message"], "unexpected argument '--bogus' found");
    assert_eq!(error["arguments"], serde_json::json!(["--bogus"]));
    // Clap names the command as the executable is named, so Windows adds `.exe`.
    let command = format!("rom-weaver{} patch apply", std::env::consts::EXE_SUFFIX);
    assert!(
        error["usage"]
            .as_str()
            .expect("usage")
            .starts_with(&command),
        "{json}"
    );

    let json = json_failure(&["compres"], 2);
    assert!(
        json["error"]["tips"].to_string().contains("compress"),
        "{json}"
    );
}

/// Mistakes in `patch create` and `compress` that hold whatever the files say exit 2, and a dry
/// run refuses them the same way.
#[test]
fn command_line_mistakes_exit_2_with_and_without_dry_run() {
    let temp = setup_temp_dir();
    let rom = write(&temp, "game.sfc", &pseudo_random_bytes(4096, 3));
    let other = write(&temp, "other.sfc", &pseudo_random_bytes(4096, 5));
    let out = path(&temp, "out.bps");
    let zip = path(&temp, "out.zip");
    let create = ["patch", "create", "--original", &rom];
    let cases: [&[&str]; 4] = [
        &["--modified", &other],
        &["--modified", &other, "--code", "7E0000:01", "-o", &out],
        &["-o", &out],
        &["--plan"],
    ];
    let compress = ["compress", &rom, "-o", &zip, "--format", " "];
    let commands = cases
        .iter()
        .map(|case| [&create[..], case].concat())
        .chain([compress.to_vec()]);
    for command in commands {
        for dry_run in [false, true] {
            let mut args = command.clone();
            if dry_run {
                args.push("--dry-run");
            }
            let json = json_failure(&args, 2);
            assert_eq!(json["error"]["code"], "cli.invalid_arguments", "{args:?}");
        }
    }
}

/// A weave archive's patch is named as the archive names it, and a ROM it holds by the archive
/// the user passed, not by their extracted copies.
#[test]
fn a_wrong_rom_for_a_weave_archive_names_no_extracted_copy() {
    let temp = setup_temp_dir();
    let rom = write(&temp, "right.sfc", &pseudo_random_bytes(4096, 3));
    let target = write(&temp, "target.sfc", &pseudo_random_bytes(4096, 4));
    let wrong = pseudo_random_bytes(4096, 5);
    let wrong_rom = write(&temp, "wrong.sfc", &wrong);
    let patch = path(&temp, "mod.bps");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            &rom,
            "--modified",
            &target,
            "-o",
            &patch,
        ],
        0,
    );
    let patch = fs::read(&patch).expect("patch");
    let weave = path(&temp, "weave.zip");
    let output = path(&temp, "out.sfc");
    let manifest = br#"{ "version": 1, "patches": [ { "path": "mod.bps" } ] }"#;
    super::msu1::write_zip(
        Path::new(&weave),
        &[("rom-weaver-weave.json", manifest), ("mod.bps", &patch)],
    );
    let separate = json_failure(
        &[
            "patch", "apply", &wrong_rom, "--weave", &weave, "-o", &output,
        ],
        1,
    );
    let label = separate["label"].as_str().expect("label");
    assert!(label.contains("does not match `mod.bps`"), "{label}");

    let manifest =
        br#"{ "version": 1, "rom": { "path": "game.sfc" }, "patches": [ { "path": "mod.bps" } ] }"#;
    super::msu1::write_zip(
        Path::new(&weave),
        &[
            ("rom-weaver-weave.json", manifest),
            ("game.sfc", &wrong),
            ("mod.bps", &patch),
        ],
    );
    let bundled = json_failure(&["patch", "apply", &weave, "-o", &output], 1);
    let label = bundled["label"].as_str().expect("label");
    assert!(
        label.contains("weave.zip` does not match `mod.bps`"),
        "{label}"
    );
}

#[test]
fn a_bad_weave_checksum_detail_carries_no_internal_tag() {
    let temp = setup_temp_dir();
    let weave = write(
        &temp,
        "bad.json",
        br#"{ "version": 1, "patches": [ { "path": "a.bps", "inputChecks": { "checksums": { "crc32": "zz" } } } ] }"#,
    );
    let json = json_failure(&["weave", "parse", &weave], 1);
    assert_eq!(json["error"]["code"], "bundle.checks.invalid", "{json}");
    let label = json["label"].as_str().expect("label");
    assert!(!label.contains("cli.invalid_arguments"), "{label}");
}

#[test]
fn a_wrong_rom_for_a_solid_patch_names_both_files_and_says_what_to_do() {
    let temp = setup_temp_dir();
    let rom = write(&temp, "right.sfc", &pseudo_random_bytes(4096, 3));
    let target = write(&temp, "target.sfc", &pseudo_random_bytes(4096, 4));
    let wrong = write(&temp, "wrong.sfc", &pseudo_random_bytes(4096, 5));
    let patch = path(&temp, "mod.solid");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            &rom,
            "--modified",
            &target,
            "-o",
            &patch,
        ],
        0,
    );
    let output = path(&temp, "out.sfc");
    let json = json_failure(
        &["patch", "apply", &wrong, "--patch", &patch, "-o", &output],
        1,
    );
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("wrong.sfc` does not match `"), "{label}");
    let hint = json["error"]["hint"].as_str().unwrap_or_default();
    assert!(hint.contains("exact ROM"), "{json}");
}
