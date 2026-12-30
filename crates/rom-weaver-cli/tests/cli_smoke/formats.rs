//! `rom-weaver formats`, plus the usability guarantees that live on the
//! top-level command surface: bare invocation prints help, `--quiet` drops the
//! success summary, and `--force`/`--dry-run` guard writes.

use super::shared::*;

fn setup_temp_dir() -> TempDir {
    TempDir::new().expect("temp dir")
}

#[test]
fn formats_lists_container_patch_and_checksum_support() {
    let stdout = command_stdout(&["formats"], 0);
    let text = String::from_utf8(stdout).expect("utf8 stdout");
    assert!(text.contains("Container formats"), "{text}");
    assert!(text.contains("Patch formats"), "{text}");
    assert!(text.contains("Checksum algorithms"), "{text}");
    // A create-capable format, an extract-only one, and a codec list.
    assert!(text.contains("chd"), "{text}");
    assert!(text.contains("rar"), "{text}");
    assert!(text.contains("cdlz"), "{text}");
    assert!(text.contains("blake3"), "{text}");
}

#[test]
fn formats_json_reports_capabilities_from_the_registries() {
    let stdout = command_stdout(&["formats", "--json"], 0);
    let report: Value = serde_json::from_slice(&stdout).expect("json report");
    let containers = report["containers"].as_array().expect("containers");
    let chd = containers
        .iter()
        .find(|format| format["name"] == "chd")
        .expect("chd is registered");
    assert_eq!(chd["create"], true);
    assert_eq!(chd["extract"], true);
    // Every codec `compress --codec` accepts for CHD is listed, including the
    // ones the webapp's codec pickers omit.
    let codecs = chd["codecs"].as_array().expect("chd codecs");
    for codec in ["store", "cdzs", "avhuff"] {
        assert!(codecs.contains(&Value::from(codec)), "{codecs:?}");
    }
    let rar = containers
        .iter()
        .find(|format| format["name"] == "rar")
        .expect("rar is registered");
    assert_eq!(rar["create"], false);
    assert!(!report["patches"].as_array().expect("patches").is_empty());
    assert!(
        report["checksumAlgorithms"]
            .as_array()
            .expect("algorithms")
            .contains(&Value::from("crc32"))
    );
}

#[test]
fn formats_with_a_name_shows_only_that_container_format() {
    let expected = "\
zip (container format)
  operations: create, extract
  extensions: .zip
  codecs:
    store    no levels
    deflate  levels 0 to 9
    zstd     levels -7 to 22
";
    for name in ["zip", "ZIP"] {
        let stdout = command_stdout(&["formats", name], 0);
        assert_eq!(String::from_utf8(stdout).expect("utf8 stdout"), expected);
    }
}

#[test]
fn formats_with_a_name_covers_aliases_extract_only_and_patch_formats() {
    for (name, expected) in [
        (
            "7zip",
            "7z (container format)\n  operations: create, extract\n  extensions: .7z\n  \
             aliases: 7zip\n  codecs:\n    lzma2    levels 0 to 9\n",
        ),
        (
            "rar",
            "rar (container format)\n  operations: extract\n  extensions: .rar\n",
        ),
        (
            "bspatch",
            "BSP (patch format)\n  operations: apply, parse\n  extensions: .bsp, .bspatch\n  \
             aliases: bspatch\n",
        ),
    ] {
        let stdout = command_stdout(&["formats", name], 0);
        assert_eq!(
            String::from_utf8(stdout).expect("utf8 stdout"),
            expected,
            "{name}"
        );
    }
}

#[test]
fn formats_json_with_a_name_narrows_the_catalog() {
    let catalog: Value =
        serde_json::from_slice(&command_stdout(&["formats", "--json"], 0)).expect("JSON catalog");
    let narrowed: Value = serde_json::from_slice(&command_stdout(&["formats", "zip", "--json"], 0))
        .expect("JSON catalog");
    let zip = catalog["containers"]
        .as_array()
        .expect("containers")
        .iter()
        .find(|format| format["name"] == "zip")
        .expect("zip is registered");
    assert_eq!(narrowed["containers"], serde_json::json!([zip]));
    assert_eq!(narrowed["patches"], serde_json::json!([]));
    assert_eq!(
        narrowed["codecs"],
        serde_json::json!([
            { "name": "store", "aliases": [], "minLevel": null, "maxLevel": null },
            { "name": "deflate", "aliases": [], "minLevel": 0, "maxLevel": 9 },
            { "name": "zstd", "aliases": [], "minLevel": -7, "maxLevel": 22 },
        ])
    );
    assert!(narrowed.get("checksumAlgorithms").is_none(), "{narrowed}");

    let event = parse_single_json_line(&command_stdout(&["formats", "zip", "--jsonl"], 0));
    assert_eq!(event["details"], narrowed);
}

/// Every name and alias the catalog lists selects exactly the entry it belongs to.
#[test]
fn formats_accepts_every_name_and_alias_in_the_catalog() {
    let catalog: Value =
        serde_json::from_slice(&command_stdout(&["formats", "--json"], 0)).expect("JSON catalog");
    for family in ["containers", "patches"] {
        for format in catalog[family].as_array().expect("formats") {
            let aliases = format["aliases"].as_array().expect("aliases");
            for name in std::iter::once(&format["name"]).chain(aliases) {
                let name = name.as_str().expect("format name");
                let narrowed: Value =
                    serde_json::from_slice(&command_stdout(&["formats", name, "--json"], 0))
                        .expect("JSON catalog");
                let shown = ["containers", "patches"]
                    .iter()
                    .flat_map(|family| narrowed[family].as_array().expect("formats"))
                    .collect::<Vec<_>>();
                assert_eq!(shown, [format], "{name}");
            }
        }
    }
}

#[test]
fn formats_rejects_an_unknown_name_and_suggests_a_close_one() {
    let assert = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["formats", "chdd"])
        .assert()
        .code(2);
    let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
    assert!(stderr.contains("invalid value 'chdd'"), "{stderr}");
    assert!(stderr.contains("possible values: zip, "), "{stderr}");
    assert!(stderr.contains("similar value exists: 'chd'"), "{stderr}");

    let json = run_single_json_event(&["formats", "chdd", "--json"], 2);
    assert!(
        json["error"]["message"]
            .as_str()
            .is_some_and(|message| message.contains("invalid value 'chdd'")),
        "{json}"
    );
}

#[test]
fn man_install_json_reports_the_installed_page() {
    let temp = setup_temp_dir();
    let stdout = command_stdout(
        &[
            "man",
            "patch",
            "apply",
            "--install",
            "--json",
            "--man-dir",
            temp.path().to_str().expect("man directory"),
        ],
        0,
    );
    let report = parse_single_json_line(&stdout);
    assert_eq!(report["command"], "man");
    assert_eq!(report["status"], "succeeded");
    assert_eq!(report["details"]["installed_pages"], 1);
    assert!(temp.path().join("rom-weaver-patch-apply.1").exists());
}

#[test]
fn completions_leave_out_hidden_flags_but_the_flags_stay_accepted() {
    for shell in ["bash", "zsh", "fish", "elvish", "powershell"] {
        let script = command_stdout(&["completions", shell], 0);
        assert!(
            !String::from_utf8_lossy(&script).contains("entry-name"),
            "{shell}"
        );
    }
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let archive = temp.child("game.zip");
    fs::write(input.path(), b"rom bytes").expect("input fixture");
    command_stdout(
        &[
            "compress",
            "-i",
            input.path().to_str().expect("input"),
            "-o",
            archive.path().to_str().expect("archive"),
            "--entry-name",
            "renamed.bin",
        ],
        0,
    );
}

#[cfg(unix)]
#[test]
fn bash_completion_offers_subcommand_flags_and_values() {
    let temp = setup_temp_dir();
    let script = temp.child("completion.bash");
    fs::write(script.path(), command_stdout(&["completions", "bash"], 0))
        .expect("completion script");
    for (words, expected) in [
        ("rom-weaver ch", "checksum"),
        ("rom-weaver checksum --al", "--algo"),
        ("rom-weaver patch apply --patch-header ''", "strip"),
    ] {
        let driver = format!(
            "source \"$1\"; COMP_WORDS=({words}); COMP_CWORD=$((${{#COMP_WORDS[@]}}-1)); \
             COMPREPLY=(); _rom__weaver rom-weaver \"${{COMP_WORDS[COMP_CWORD]}}\" \
             \"${{COMP_WORDS[COMP_CWORD-1]}}\"; echo \"${{COMPREPLY[*]}}\""
        );
        let output = std::process::Command::new("bash")
            .args(["-c", &driver, "bash"])
            .arg(script.path())
            .output()
            .expect("run bash");
        let replies = String::from_utf8_lossy(&output.stdout);
        assert!(
            replies.split_whitespace().any(|word| word == expected),
            "{words}: {replies} {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
}

#[test]
fn bare_invocation_prints_full_help() {
    let mut command = Command::cargo_bin("rom-weaver").expect("binary");
    let assert = command.assert().code(2);
    let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
    // Full help, not the one-line usage error: the subcommand list is present.
    for group in ["Inspect", "Convert", "Patch", "Organize", "Setup"] {
        assert!(stderr.contains(&format!("{group}:")), "{stderr}");
    }
    assert!(stderr.contains("compress"), "{stderr}");
}

#[cfg(unix)]
#[test]
fn closed_stdout_does_not_panic_or_interrupt_file_outputs() {
    use std::os::{fd::OwnedFd, unix::net::UnixStream};

    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), b"rom bytes").expect("input fixture");
    let archive = temp.child("game.zip");
    let input_path = input.path().to_str().expect("input path");
    let archive_path = archive.path().to_str().expect("archive path");
    for args in [
        vec!["formats"],
        vec!["formats", "--json"],
        vec!["completions", "bash"],
        vec!["man", "patch", "apply"],
        vec!["weave", "schema"],
        vec!["formats", "--dry-run", "--json"],
        vec!["checksum", "-i", input_path],
        vec!["checksum", "-i", input_path, "--json"],
        vec!["compress", "-i", input_path, "-o", archive_path, "--json"],
    ] {
        let (reader, writer) = UnixStream::pair().expect("stdout pair");
        drop(reader);
        let writer: OwnedFd = writer.into();
        let output = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"))
            .args(&args)
            .stdout(writer)
            .output()
            .expect("run command");
        assert!(output.status.success(), "{args:?}: {output:?}");
        assert!(output.stderr.is_empty(), "{args:?}: {output:?}");
    }
    assert!(
        archive.path().exists(),
        "closed stdout must not abort compression"
    );
    let extracted = temp.child("extracted");
    command_stdout(
        &[
            "extract",
            "-i",
            archive_path,
            "-o",
            extracted.path().to_str().expect("extraction path"),
            "--json",
        ],
        0,
    );
    assert_eq!(
        fs::read(extracted.path().join("game.bin")).expect("extracted ROM"),
        b"rom bytes"
    );
}

#[cfg(target_os = "linux")]
#[test]
fn stdout_write_failure_has_a_controlled_nonzero_exit() {
    let output = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"))
        .arg("formats")
        .stdout(
            File::options()
                .write(true)
                .open("/dev/full")
                .expect("full device"),
        )
        .output()
        .expect("run command");
    assert_eq!(output.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(stderr.contains("cannot write stdout"), "{stderr}");
    assert!(!stderr.contains("panicked"), "{stderr}");
}

#[cfg(target_os = "linux")]
#[test]
fn stdout_write_failure_diagnostic_uses_the_error_prefix() {
    let output = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"))
        .arg("formats")
        .stdout(
            File::options()
                .write(true)
                .open("/dev/full")
                .expect("full device"),
        )
        .output()
        .expect("run command");
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.starts_with("error: cannot write stdout:"),
        "{stderr}"
    );
}

/// Runs the CLI with descriptor 1 closed (`>&-`) or pointing at /dev/null.
#[cfg(unix)]
fn run_with_stdout(args: &[&str], closed: bool) -> std::process::Output {
    use std::os::unix::process::CommandExt;
    let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"));
    command.args(args).stdout(std::process::Stdio::null());
    if closed {
        // SAFETY: only async-signal-safe close() runs between fork and exec.
        unsafe {
            command.pre_exec(|| {
                libc::close(libc::STDOUT_FILENO);
                Ok(())
            });
        }
    }
    command.output().expect("run command")
}

#[cfg(unix)]
#[test]
fn closed_stdout_is_reported_instead_of_swallowed() {
    for args in [
        &["formats"][..],
        &["--json", "formats"],
        &["--version"],
        &["--help"],
    ] {
        let output = run_with_stdout(args, true);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(1), "{args:?}: {stderr}");
        assert!(stderr.contains("cannot write stdout"), "{args:?}: {stderr}");
        assert!(!stderr.contains("panicked"), "{args:?}: {stderr}");
        // A stdout that is open but discards output is not an error.
        let output = run_with_stdout(args, false);
        assert_eq!(output.status.code(), Some(0), "{args:?}");
        assert!(output.stderr.is_empty(), "{args:?}");
    }
}

#[test]
fn compress_refuses_to_overwrite_without_force() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), b"rom bytes").expect("input fixture");
    let output = temp.child("game.zip");

    command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let refused = command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let terminal = parse_single_json_line(&refused);
    assert_eq!(terminal["status"], "failed");
    let label = terminal["label"].as_str().expect("label");
    assert!(
        label.contains("refusing to overwrite existing output"),
        "{label}"
    );
    assert!(label.contains("--force"), "{label}");

    // --force goes through.
    command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--force",
            "--json",
        ],
        0,
    );
}

#[test]
fn output_path_that_is_a_directory_is_refused_naming_the_path() {
    let temp = setup_temp_dir();
    let base_rom = temp.child("base.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("fix.ips");
    let nds = temp.child("game.nds");
    fs::write(base_rom.path(), b"abcdefgh").expect("base fixture");
    fs::write(modified.path(), b"abcdefgi").expect("modified fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 7,
                data: b"i".to_vec(),
            }],
            None,
        ),
    )
    .expect("patch fixture");
    fs::write(
        nds.path(),
        build_test_nds_rom(0x00, 0x4000, 0x4000, 0x8000, false),
    )
    .expect("nds fixture");
    let output = temp.child("taken-dir");
    fs::create_dir_all(output.path()).expect("output dir");
    let out = output.path().to_str().expect("path");
    let base_path = base_rom.path().to_str().expect("path");
    let modified_path = modified.path().to_str().expect("path");
    let patch_path = patch.path().to_str().expect("path");
    let nds_path = nds.path().to_str().expect("path");

    let commands: [&[&str]; 6] = [
        &[
            "compress", "--input", base_path, "--format", "zip", "--output", out, "--force",
        ],
        &[
            "compress", "--input", base_path, "--format", "zip", "--output", out,
        ],
        &[
            "patch",
            "apply",
            "--input",
            base_path,
            "--patch",
            patch_path,
            "--no-compress",
            "--output",
            out,
            "--force",
        ],
        &[
            "patch",
            "create",
            "--original",
            base_path,
            "--modified",
            modified_path,
            "--format",
            "ips",
            "--output",
            out,
            "--force",
        ],
        &[
            "weave", "create", "--input", base_path, "--patch", patch_path, "--output", out,
            "--force",
        ],
        &["trim", "--input", nds_path, "--output", out, "--force"],
    ];
    for args in commands {
        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(args)
            .assert()
            .code(1);
        let stderr = String::from_utf8_lossy(&result.get_output().stderr).into_owned();
        assert!(
            stderr.contains(&format!(
                "output `{out}` is a directory; choose a different --output path"
            )),
            "{args:?}: {stderr}"
        );
        assert!(
            fs::read_dir(output.path())
                .expect("output dir")
                .next()
                .is_none(),
            "{args:?} wrote into the directory"
        );
    }
}

#[test]
fn compress_force_preserves_inputs_that_alias_the_output() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let alias = temp.child("alias.zip");
    let extra = temp.child("extra.bin");
    let bytes = b"source ROM bytes must survive";
    fs::write(input.path(), bytes).expect("input fixture");
    fs::write(extra.path(), b"another ROM").expect("extra fixture");
    fs::hard_link(input.path(), alias.path()).expect("hard link");

    for output in [input.path(), alias.path()] {
        let stdout = command_stdout(
            &[
                "compress",
                "--input",
                extra.path().to_str().expect("path"),
                "--input",
                input.path().to_str().expect("path"),
                "--output",
                output.to_str().expect("path"),
                "--format",
                "zip",
                "--force",
                "--json",
            ],
            1,
        );
        let report = parse_single_json_line(&stdout);
        assert!(
            report["label"]
                .as_str()
                .expect("label")
                .contains("refers to input")
        );
        assert_eq!(fs::read(input.path()).expect("input survives"), bytes);
        assert_eq!(fs::read(alias.path()).expect("alias survives"), bytes);
    }
}

#[cfg(unix)]
#[test]
fn compress_force_preserves_symlinked_inputs() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    let output = temp.child("alias.zip");
    fs::write(input.path(), b"ROM bytes").expect("input fixture");
    std::os::unix::fs::symlink(input.path(), output.path()).expect("symlink");
    command_stdout(
        &[
            "compress",
            "-i",
            input.path().to_str().expect("path"),
            "-o",
            output.path().to_str().expect("path"),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(
        fs::read(input.path()).expect("input survives"),
        b"ROM bytes"
    );
}

#[test]
fn compress_force_preserves_directory_members() {
    let temp = setup_temp_dir();
    let input = temp.child("roms");
    fs::create_dir(input.path()).expect("input directory");
    let member = input.path().join("game.bin");
    let output = temp.child("alias.zip");
    fs::write(&member, b"ROM bytes").expect("member fixture");
    fs::hard_link(&member, output.path()).expect("hard link");
    command_stdout(
        &[
            "compress",
            "-i",
            input.path().to_str().expect("path"),
            "-o",
            output.path().to_str().expect("path"),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(fs::read(member).expect("member survives"), b"ROM bytes");
}

#[test]
fn compress_force_preserves_disc_sheet_tracks() {
    let temp = setup_temp_dir();
    let input = temp.child("game.cue");
    let track = temp.child("track.bin");
    fs::write(
        input.path(),
        b"FILE \"track.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue fixture");
    fs::write(track.path(), vec![0x55; 2352 * 16]).expect("track fixture");
    command_stdout(
        &[
            "compress",
            "-i",
            input.path().to_str().expect("path"),
            "-o",
            track.path().to_str().expect("path"),
            "--format",
            "chd",
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(
        fs::read(track.path()).expect("track survives"),
        vec![0x55; 2352 * 16]
    );
}

#[test]
fn compress_dry_run_reports_the_plan_and_writes_nothing() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), b"rom bytes").expect("input fixture");
    let output = temp.child("game.zip");

    let stdout = command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );
    let terminal = parse_single_json_line(&stdout);
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["details"]["dry_run"], true);
    assert_eq!(terminal["details"]["format"], "zip");
    assert!(!output.path().exists(), "dry run must not write the output");
}

#[test]
fn quiet_drops_the_write_summary_but_keeps_query_output() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), b"rom bytes").expect("input fixture");
    let output = temp.child("game.zip");

    let stdout = command_stdout(
        &[
            "--quiet",
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
        ],
        0,
    );
    assert!(
        String::from_utf8_lossy(&stdout).trim().is_empty(),
        "--quiet should print no compress summary"
    );
    assert!(output.path().exists());

    // A checksum's result is the answer, not a summary, so it survives --quiet.
    let stdout = command_stdout(
        &[
            "--quiet",
            "checksum",
            "--input",
            input.path().to_str().expect("path"),
            "--algo",
            "crc32",
        ],
        0,
    );
    assert!(
        !String::from_utf8_lossy(&stdout).trim().is_empty(),
        "--quiet must not hide checksum output"
    );
}

#[test]
fn trim_accepts_filter_like_its_siblings() {
    let temp = setup_temp_dir();
    let input = temp.child("game.gba");
    fs::write(input.path(), vec![0u8; 64]).expect("input fixture");

    // Both the new --filter and the retired --no-filter spelling parse.
    command_stdout(
        &[
            "trim",
            "--input",
            input.path().to_str().expect("path"),
            "--filter",
            "rom",
            "--dry-run",
            "--json",
        ],
        0,
    );
    command_stdout(
        &[
            "trim",
            "--input",
            input.path().to_str().expect("path"),
            "--no-filter",
            "--dry-run",
            "--json",
        ],
        0,
    );
}

#[test]
fn checksum_rom_conflicts_with_checksum() {
    let temp = setup_temp_dir();
    let input = temp.child("game.zip");
    fs::write(input.path(), b"not really a zip").expect("input fixture");
    let out_dir = temp.child("out");

    let mut command = Command::cargo_bin("rom-weaver").expect("binary");
    let assert = command
        .args([
            "extract",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--checksum",
            "crc32",
            "--checksum-rom",
            "sha1",
        ])
        .assert()
        .code(2);
    let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
    assert!(stderr.contains("cannot be used with"), "{stderr}");
}

#[test]
fn formats_jsonl_uses_a_terminal_event_and_preserves_the_catalog() {
    let catalog: Value =
        serde_json::from_slice(&command_stdout(&["formats", "--json"], 0)).expect("JSON catalog");
    let stdout = command_stdout(&["formats", "--jsonl"], 0);
    let text = String::from_utf8(stdout).expect("UTF-8 events");
    assert_eq!(text.lines().count(), 1);
    let event: Value = serde_json::from_str(&text).expect("terminal event");
    assert_eq!(event["command"], "formats");
    assert_eq!(event["status"], "succeeded");
    assert_eq!(event["details"], catalog);
}

#[test]
fn json_missing_subcommand_error_hides_internal_commands() {
    for args in [vec!["--json"], vec!["patch", "--json"]] {
        let json = run_single_json_event(&args, 2);
        let message = json["error"]["message"].as_str().expect("message");
        assert!(message.contains("requires a subcommand"), "{message}");
        let error = json["error"].to_string();
        for hidden in ["ingest", "plan-extract-batch", "legacy-weave-apply"] {
            assert!(!error.contains(hidden), "{hidden} leaked: {error}");
        }
    }
    let json = run_single_json_event(&["--json"], 2);
    assert!(
        json["error"]["valid_values"]
            .as_array()
            .expect("valid values")
            .contains(&serde_json::json!("compress"))
    );
}

#[test]
fn human_missing_subcommand_error_hides_internal_commands() {
    let output = command_output_with_env(&["-v"], &[], 2);
    let message = String::from_utf8(output.stderr).expect("UTF-8 error");
    assert!(message.contains("requires a subcommand"), "{message}");
    assert!(message.contains("compress"), "{message}");
    for hidden in [
        "ingest",
        "tools",
        "plan-extract-batch",
        "legacy-weave-apply",
    ] {
        assert!(!message.contains(hidden), "{hidden} leaked: {message}");
    }
}

#[test]
fn trim_output_help_keeps_the_single_input_note() {
    let help = String::from_utf8(command_stdout(&["trim", "--help"], 0)).expect("utf-8");
    assert!(
        help.contains("Only valid with a single trimmable input"),
        "{help}"
    );
}

/// The stdin and stdout notes are appended to each flag's help. They MUST NOT replace it.
#[test]
fn stream_notes_keep_the_flag_help_they_follow() {
    for (args, expected) in [
        (
            &["compress", "--help"][..],
            &[
                "pass the .cue or .gdi alone and its tracks come along. - reads stdin",
                "Where to write the archive. - writes the result to stdout",
            ][..],
        ),
        (
            &["convert", "--help"][..],
            &["pass the .cue or .gdi alone and its tracks come along. - reads stdin"][..],
        ),
        (
            &["patch", "apply", "--help"][..],
            &["beside the ROM, with a number added if that is taken. - writes one completed"][..],
        ),
        (
            &["patch", "create", "--help"][..],
            &["Required unless --plan is used. - writes one completed"][..],
        ),
        (
            &["save", "set", "--help"][..],
            &["beside the input, such as game-edited.sav. - writes one completed"][..],
        ),
    ] {
        let help = String::from_utf8(command_stdout(args, 0)).expect("utf-8");
        let help = help.split_whitespace().collect::<Vec<_>>().join(" ");
        for text in expected {
            assert!(help.contains(text), "{args:?} lost {text:?}: {help}");
        }
    }
}

#[test]
fn weave_create_per_patch_flags_all_carry_the_adjacency_note() {
    let help = String::from_utf8(command_stdout(&["weave", "create", "--help"], 0)).expect("utf-8");
    let note = "This flag describes the most recent preceding --patch.";
    let sections: Vec<&str> = help.split("\n      --").collect();
    let per_patch: Vec<&&str> = sections
        .iter()
        .filter(|section| {
            section.starts_with("patch-")
                && !section.starts_with("patch <")
                && !section.starts_with("patch-basis-")
        })
        .collect();
    assert!(per_patch.len() >= 10, "{per_patch:?}");
    for section in per_patch {
        assert!(section.contains(note), "missing note: {section}");
    }
}
