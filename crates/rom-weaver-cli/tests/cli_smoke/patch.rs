use super::shared::*;

fn run_output_preservation_event(temp: &TempDir, args: &[&str], code: i32) -> Value {
    let root = temp.path().to_str().unwrap();
    parse_single_json_line(&command_stdout_with_env(
        args,
        &[
            ("HOME", root),
            ("XDG_CACHE_HOME", root),
            ("XDG_CONFIG_HOME", root),
            ("XDG_DATA_HOME", root),
            ("XDG_STATE_HOME", root),
        ],
        code,
    ))
}

#[test]
fn forced_patch_apply_preserves_existing_output_on_checksum_rejection() {
    let temp = setup_temp_dir();
    let (rom, first, second) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let mut lost = Vec::new();
    for compressed in [false, true] {
        for patch_count in [1, 2] {
            for gate in ["--expect-out", "--patch-output-check"] {
                for gate_index in 0..if gate == "--expect-out" {
                    1
                } else {
                    patch_count
                } {
                    let output = temp.child(if compressed { "out.zip" } else { "out.bin" });
                    fs::write(output.path(), b"SENTINEL").expect("existing output");
                    let mut args = vec![
                        "patch",
                        "apply",
                        "--input",
                        rom.to_str().unwrap(),
                        "--output",
                        output.path().to_str().unwrap(),
                        "--force",
                        "--jsonl",
                    ];
                    if compressed {
                        args.extend(["--compress-format", "zip"]);
                    } else {
                        args.push("--no-compress");
                    }
                    for (index, patch) in
                        [&first, &second].into_iter().take(patch_count).enumerate()
                    {
                        args.extend(["--patch", patch.to_str().unwrap()]);
                        if gate == "--patch-output-check" && index == gate_index {
                            args.extend([gate, "crc32=deadbeef"]);
                        }
                    }
                    if gate == "--expect-out" {
                        args.extend([gate, "crc32=deadbeef"]);
                    }
                    let event = run_output_preservation_event(&temp, &args, 1);
                    assert_eq!(event["status"], "failed", "{event}");
                    assert_eq!(event["stage"], "validate", "{event}");
                    assert!(
                        event["label"].as_str().unwrap().contains("output"),
                        "{event}"
                    );
                    if gate == "--patch-output-check" {
                        assert!(
                            event["label"]
                                .as_str()
                                .unwrap()
                                .contains(&format!("patch_index={gate_index}")),
                            "{event}"
                        );
                    }
                    if fs::read(output.path()).ok().as_deref() != Some(b"SENTINEL") {
                        lost.push((compressed, patch_count, gate, gate_index));
                    }
                    assert_eq!(fs::read(&rom).unwrap(), [0; 64]);
                }
            }
        }
    }
    assert!(lost.is_empty(), "existing output lost: {lost:?}");
}

#[test]
fn forced_patch_apply_publishes_verified_raw_output() {
    use std::io::Read;

    let temp = setup_temp_dir();
    let (rom, first, second) = write_zero_rom_and_two_ips(&temp, "base.bin");
    for patch_count in [1, 2] {
        for existing in [false, true] {
            for gate in ["--expect-out", "--patch-output-check"] {
                let output = temp.child(format!("out-{patch_count}-{existing}-{gate}.bin"));
                if existing {
                    fs::write(output.path(), b"SENTINEL").unwrap();
                }
                let retained_output = existing.then(|| File::open(output.path()).unwrap());
                let mut expected = [0u8; 64];
                expected[0] = 1;
                if patch_count == 2 {
                    expected[10] = 2;
                }
                let checksum = format!("crc32={:08x}", crc32fast::hash(&expected));
                let mut args = vec![
                    "patch",
                    "apply",
                    "--input",
                    rom.to_str().unwrap(),
                    "--output",
                    output.path().to_str().unwrap(),
                    "--no-compress",
                    "--force",
                    "--jsonl",
                ];
                for patch in [&first, &second].into_iter().take(patch_count) {
                    args.extend(["--patch", patch.to_str().unwrap()]);
                }
                args.extend([gate, &checksum]);
                let event = run_output_preservation_event(&temp, &args, 0);
                assert_eq!(event["status"], "succeeded", "{event}");
                assert_eq!(fs::read(output.path()).unwrap(), expected);
                if let Some(mut retained_output) = retained_output {
                    let mut bytes = Vec::new();
                    retained_output.read_to_end(&mut bytes).unwrap();
                    assert_eq!(
                        bytes, expected,
                        "existing output handle must see published bytes"
                    );
                }
                assert_eq!(fs::read(&rom).unwrap(), [0; 64]);
            }
        }
    }
}

#[test]
fn malformed_bsp_apply_preserves_existing_output() {
    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    let patch = temp.child("bad.bsp");
    let output = temp.child("output.bin");
    fs::write(input.path(), b"abc").unwrap();
    let mut lost = Vec::new();
    for bytes in [
        vec![],
        vec![0x06],
        vec![0xc0],
        vec![0x18, 0x5a, 0xc0],
        vec![0x06, 1, 0, 0, 0],
    ] {
        fs::write(patch.path(), &bytes).unwrap();
        for force in [false, true] {
            fs::write(output.path(), b"SENTINEL").unwrap();
            let mut args = vec![
                "patch",
                "apply",
                "--input",
                input.path().to_str().unwrap(),
                "--patch",
                patch.path().to_str().unwrap(),
                "--output",
                output.path().to_str().unwrap(),
                "--no-compress",
                "--jsonl",
            ];
            if force {
                args.push("--force");
            }
            let event = run_output_preservation_event(&temp, &args, 1);
            assert_eq!(event["status"], "failed", "{event}");
            assert_eq!(event["error_kind"], "validation", "{event}");
            if fs::read(output.path()).ok().as_deref() != Some(b"SENTINEL") {
                lost.push((bytes.clone(), force));
            }
            assert_eq!(fs::read(input.path()).unwrap(), b"abc");
        }
    }
    assert!(lost.is_empty(), "existing BSP output lost: {lost:?}");
}

#[test]
fn patch_apply_repair_checksum_game_boy_uses_final_header() {
    let temp = setup_temp_dir();
    let patch = temp.child("noop.ips");
    fs::write(patch.path(), b"PATCHEOF").expect("no-op IPS");
    for old_header in [0, 0xFF] {
        let input = temp.child(format!("input-{old_header}.gb"));
        let output = temp.child(format!("output-{old_header}.gb"));
        let repeated = temp.child(format!("repeated-{old_header}.gb"));
        let mut expected = build_test_game_boy_rom(32768);
        expected[0x7FC0..0x7FD5].copy_from_slice(b"ROM WEAVER SNES TEST ");
        expected[0x14D] = old_header;
        expected[0x14E..0x150].copy_from_slice(&[0xAB, 0xCD]);
        fs::write(input.path(), &expected).expect("Game Boy fixture");

        // Pan Docs: https://gbdev.io/pandocs/The_Cartridge_Header.html
        // The global checksum MUST include the repaired header checksum.
        expected[0x14D] =
            (0x134..=0x14C).fold(0_u8, |sum, i| sum.wrapping_sub(expected[i]).wrapping_sub(1));
        let global = expected.iter().enumerate().fold(0_u16, |sum, (i, byte)| {
            if (0x14E..0x150).contains(&i) {
                sum
            } else {
                sum.wrapping_add(u16::from(*byte))
            }
        });
        expected[0x14E..0x150].copy_from_slice(&global.to_be_bytes());

        for (source, target) in [
            (input.path(), output.path()),
            (output.path(), repeated.path()),
        ] {
            let event = isolated_json_event(
                &temp,
                &[
                    "patch",
                    "apply",
                    "--input",
                    source.to_str().expect("input path"),
                    "--patch",
                    patch.path().to_str().expect("patch path"),
                    "--output",
                    target.to_str().expect("output path"),
                    "--repair-checksum",
                    "--patch-header",
                    "keep",
                    "--output-header",
                    "keep",
                    "--no-compress",
                    "--jsonl",
                ],
                0,
            );
            assert_eq!(event["status"], "succeeded");
            assert_eq!(
                fs::read(target).expect("repaired ROM"),
                expected,
                "Game Boy repair must include the final header and be idempotent"
            );
        }
    }
}

#[test]
fn patch_create_rejects_input_output_aliases_with_force() {
    let temp = setup_temp_dir();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    let original_bytes = b"original ROM bytes";
    let modified_bytes = b"modified ROM bytes";
    fs::write(original.path(), original_bytes).expect("original fixture");
    fs::write(modified.path(), modified_bytes).expect("modified fixture");
    let nested = temp.child("nested");
    fs::create_dir(nested.path()).expect("nested directory");

    for input in [original.path(), modified.path()] {
        let hardlink = temp.child("alias.ips");
        fs::hard_link(input, hardlink.path()).expect("hard link");
        let mut aliases = vec![
            input.to_path_buf(),
            nested.path().join("..").join(input.file_name().unwrap()),
            hardlink.path().to_path_buf(),
        ];
        #[cfg(unix)]
        let symlink = temp.child("symlink.ips");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(input, symlink.path()).expect("symlink");
            aliases.push(symlink.path().to_path_buf());
        }
        for output in aliases {
            let event = run_single_json_event(
                &[
                    "patch",
                    "create",
                    "--original",
                    original.path().to_str().expect("original path"),
                    "--modified",
                    modified.path().to_str().expect("modified path"),
                    "--format",
                    "ips",
                    "--output",
                    output.to_str().expect("output path"),
                    "--force",
                    "--jsonl",
                ],
                1,
            );
            assert_eq!(event["stage"], "validate", "{event}");
            assert_eq!(event["error_kind"], "validation", "{event}");
            assert!(
                event["label"]
                    .as_str()
                    .expect("label")
                    .contains("input and output resolve to the same file"),
                "{event}"
            );
            assert_eq!(
                fs::read(original.path()).expect("original remains"),
                original_bytes
            );
            assert_eq!(
                fs::read(modified.path()).expect("modified remains"),
                modified_bytes
            );
        }
        fs::remove_file(hardlink.path()).expect("remove hard link");
        #[cfg(unix)]
        fs::remove_file(symlink.path()).expect("remove symlink");
    }
}

#[test]
fn patch_apply_chain_transition_preserves_contextual_error_kind() {
    let temp = setup_temp_dir();
    let input = temp.child("base.z64");
    let mut bytes = vec![0_u8; 64];
    bytes[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    fs::write(input.path(), bytes).expect("N64 fixture");
    let first = temp.child("first.ips");
    let second = temp.child("second.ips");
    for (patch, offset, data) in [(&first, 0, vec![0; 4]), (&second, 8, vec![1])] {
        fs::write(
            patch.path(),
            build_ips_patch(vec![TestIpsRecord::Literal { offset, data }], None),
        )
        .expect("patch fixture");
    }
    let output = temp.child("output.z64");
    let event = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("input path"),
            "--patch",
            first.path().to_str().expect("first patch path"),
            "--patch",
            second.path().to_str().expect("second patch path"),
            "--patch-header",
            "keep",
            "--n64-byte-order",
            "keep",
            "--n64-byte-order",
            "byte-swapped",
            "--output",
            output.path().to_str().expect("output path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    assert_eq!(event["stage"], "prepare");
    assert_eq!(event["error_kind"], "validation");
    assert!(
        event["label"]
            .as_str()
            .expect("failure label")
            .contains("N64 byte-order transition failed: validation failed:"),
        "{event}"
    );
    assert!(!output.path().exists());
}

#[test]
fn patch_apply_dry_run_does_not_emit_weave_or_create_output_directory() {
    let temp = setup_temp_dir();
    let source = temp.child("source.sfc");
    source.write_str("source bytes").expect("fixture");
    let patch = temp.child("change.ips");
    patch.write_str("PATCHEOF").expect("patch fixture");
    let destination = temp.child("missing/patched.sfc");
    let weave = temp.child("preview.json");
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            source.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--emit-weave",
            weave.path().to_str().expect("path"),
            "--no-compress",
            "--dry-run",
            "--jsonl",
        ],
        0,
    );
    let events = parse_json_lines(&output);
    assert_eq!(events.len(), 1, "a dry run must not apply patches");
    let terminal = &events[0];
    assert_eq!(terminal["details"]["dry_run"], true);
    assert!(!temp.child("missing").path().exists());
    assert!(!weave.path().exists());
    assert_eq!(fs::read(source.path()).expect("source"), b"source bytes");
}

#[test]
fn patch_apply_dry_run_resolves_raw_rom_extension() {
    let temp = setup_temp_dir();
    let source = temp.child("source.nes");
    source.write_str("source bytes").expect("fixture");
    let patch = temp.child("change.ips");
    patch.write_str("PATCHEOF").expect("patch fixture");
    let destination = temp.child("missing/patched.nes");
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            source.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );
    let terminal = parse_json_lines(&output).pop().expect("terminal report");
    assert_eq!(terminal["details"]["format"], "raw");
    assert_eq!(terminal["details"]["dry_run"], true);
    assert!(!temp.child("missing").path().exists());
}

#[test]
fn patch_apply_dry_run_defers_archive_leaf_extension() {
    let temp = setup_temp_dir();
    let source = temp.child("source.nes");
    source.write_str("source bytes").expect("fixture");
    let archive = temp.child("source.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            archive.path().to_str().expect("path"),
        ],
        0,
    );
    let patch = temp.child("change.ips");
    patch.write_str("PATCHEOF").expect("patch fixture");
    let destination = temp.child("missing/patched.nes");
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );
    let terminal = parse_json_lines(&output).pop().expect("terminal report");
    assert_eq!(terminal["details"]["format"], "unresolved");
    assert!(
        terminal["details"]["notes"]
            .to_string()
            .contains("until the archive member")
    );
    assert!(!temp.child("missing").path().exists());
}

#[test]
fn patch_create_format_warning_is_emitted_once() {
    let temp = setup_temp_dir();
    let original = temp.child("source.nes");
    original.write_str("source bytes").expect("fixture");
    let modified = temp.child("modified.nes");
    modified.write_str("modified bytes").expect("fixture");
    for (name, flags) in [
        ("human", vec![]),
        ("json", vec!["--json"]),
        ("jsonl", vec!["--jsonl"]),
    ] {
        let destination = temp.child(format!("{name}.ips"));
        let output = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args([
                "patch",
                "create",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--output",
                destination.path().to_str().expect("path"),
                "--format",
                "bps",
            ])
            .args(&flags)
            .assert()
            .success()
            .get_output()
            .clone();
        let stderr = String::from_utf8(output.stderr).expect("diagnostic");
        assert_eq!(
            stderr.matches("does not match").count(),
            1,
            "{name}: {stderr}"
        );
        if !flags.is_empty() {
            let report = parse_json_lines(&output.stdout)
                .pop()
                .expect("terminal report");
            assert_eq!(
                report["details"]["warnings"]
                    .as_array()
                    .expect("warnings")
                    .len(),
                1
            );
        }
    }
}

#[test]
fn patch_apply_pat_chain_names_each_patch_that_skipped_records() {
    let temp = setup_temp_dir();
    let source = temp.child("source.bin");
    fs::write(source.path(), b"xbcde").expect("source");
    let first = temp.child("first.pat");
    let second = temp.child("second.pat");
    // Each patch skips exactly one record (offset 0 holds neither byte).
    first
        .write_str("00000000 61 41\n00000001 62 42\n")
        .expect("first patch");
    second
        .write_str("00000000 61 41\n00000002 63 43\n")
        .expect("second patch");
    let destination = temp.child("out.bin");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .env("HOME", temp.path())
        .env("XDG_CONFIG_HOME", temp.child("config").path())
        .env("XDG_CACHE_HOME", temp.child("cache").path())
        .env("XDG_STATE_HOME", temp.child("state").path())
        .env("XDG_DATA_HOME", temp.child("data").path())
        .args([
            "patch",
            "apply",
            "--input",
            source.path().to_str().expect("source path"),
            "--patch",
            first.path().to_str().expect("first path"),
            "--patch",
            second.path().to_str().expect("second path"),
            "--output",
            destination.path().to_str().expect("output path"),
            "--no-compress",
            "--no-color",
            "--json",
        ])
        .assert()
        .success()
        .get_output()
        .clone();
    let report = parse_json_lines(&output.stdout).pop().expect("report");
    let warnings = report["details"]["warnings"].as_array().expect("warnings");
    for patch in [&first, &second] {
        let expected = format!(
            "PAT skipped 1 record(s) from {} due to unexpected input byte",
            patch
                .path()
                .file_name()
                .expect("patch name")
                .to_string_lossy()
        );
        assert!(
            warnings.iter().any(|warning| warning == &expected),
            "missing {expected}: {warnings:?}"
        );
    }
    assert_eq!(warnings.len(), 2, "{warnings:?}");
}

#[test]
fn patch_apply_pat_skipped_records_warn_in_every_output_mode() {
    let temp = setup_temp_dir();
    let source = temp.child("source.bin");
    let patch = temp.child("change.pat");
    patch
        .write_str(
            "00000000 61 41\n00000001 62 42\n00000002 63 43\n00000003 64 44\n00000004 65 45\n",
        )
        .expect("patch fixture");
    for (case, (input, expected, skipped)) in [
        (b"xxxxx", b"xxxxx", 5),
        (b"xbcde", b"xBCDE", 1),
        (b"abcde", b"ABCDE", 0),
        (b"ABCDE", b"abcde", 0),
    ]
    .into_iter()
    .enumerate()
    {
        fs::write(source.path(), input).expect("source fixture");
        let warning = format!(
            "PAT skipped {skipped} record(s) from {} due to unexpected input byte",
            patch
                .path()
                .file_name()
                .expect("patch name")
                .to_string_lossy()
        );
        for (mode, flags) in [
            ("human", vec![]),
            ("verbose", vec!["--verbose"]),
            ("quiet", vec!["--quiet"]),
            ("json", vec!["--json"]),
            ("jsonl", vec!["--jsonl"]),
        ] {
            let destination = temp.child(format!("{case}-{mode}.bin"));
            let output = Command::cargo_bin("rom-weaver")
                .expect("binary")
                .env("HOME", temp.path())
                .env("XDG_CONFIG_HOME", temp.child("config").path())
                .env("XDG_CACHE_HOME", temp.child("cache").path())
                .env("XDG_STATE_HOME", temp.child("state").path())
                .env("XDG_DATA_HOME", temp.child("data").path())
                .args([
                    "patch",
                    "apply",
                    "--input",
                    source.path().to_str().expect("source path"),
                    "--patch",
                    patch.path().to_str().expect("patch path"),
                    "--output",
                    destination.path().to_str().expect("output path"),
                    "--no-compress",
                    "--no-color",
                ])
                .args(&flags)
                .assert()
                .success()
                .get_output()
                .clone();
            assert_eq!(fs::read(destination.path()).expect("output"), expected);
            let stderr = String::from_utf8(output.stderr).expect("diagnostic");
            let structured = mode == "json" || mode == "jsonl";
            let warning_marker = if structured { "\"WARN\"" } else { "warning:" };
            assert_eq!(
                stderr.matches(warning_marker).count(),
                usize::from(skipped > 0),
                "PAT skipped-record warnings must reach stderr: {mode}, {skipped}: {stderr}"
            );
            if skipped > 0 {
                assert!(stderr.contains(&warning), "{mode}: {stderr}");
            }
            if structured {
                let report = parse_json_lines(&output.stdout).pop().expect("report");
                assert_eq!(report["status"], "succeeded");
                let warnings = report["details"]["warnings"].as_array();
                assert_eq!(warnings.map_or(0, Vec::len), usize::from(skipped > 0));
                if mode == "json" {
                    assert_eq!(
                        report["warnings"].as_array().expect("warnings").len(),
                        usize::from(skipped > 0)
                    );
                }
                if skipped > 0 {
                    assert_eq!(warnings.expect("skip warning")[0], warning);
                }
            } else {
                assert!(output.stdout.is_empty(), "{mode}");
            }
        }
    }
}

#[test]
fn patch_apply_format_warning_is_emitted_once_and_retained_in_dry_run() {
    let temp = setup_temp_dir();
    let (source, patch) = make_bps_patch_fixture(&temp);
    for (name, flags) in [
        ("human", vec![]),
        ("json", vec!["--json"]),
        ("jsonl", vec!["--jsonl"]),
        ("dry", vec!["--json", "--dry-run"]),
        ("quiet", vec!["--quiet"]),
    ] {
        let destination = temp.child(format!("{name}.7z"));
        let output = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args([
                "patch",
                "apply",
                "--input",
                source.path().to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--output",
                destination.path().to_str().expect("path"),
                "--compress-format",
                "zip",
                "--no-color",
            ])
            .args(&flags)
            .assert()
            .success()
            .get_output()
            .clone();
        let stderr = String::from_utf8(output.stderr).expect("diagnostic");
        assert_eq!(
            stderr.matches("does not match").count(),
            1,
            "{name}: {stderr}"
        );
        if flags.contains(&"--json") || flags.contains(&"--jsonl") {
            let report = parse_json_lines(&output.stdout)
                .pop()
                .expect("terminal report");
            assert_eq!(
                report["details"]["warnings"]
                    .as_array()
                    .expect("warnings")
                    .len(),
                1
            );
        }
        assert_eq!(destination.path().exists(), name != "dry");
    }
}

// Table-driven per-format smoke tests.
//
// Shared runners cover create/apply/probe/ignore-checksum orchestration; unique
// format behavior remains in standalone tests below.

/// One `patch create` -> `patch apply` round-trip for a single format.
struct RoundTrip {
    /// `--format` flag passed to `patch create`.
    format: &'static str,
    /// Expected JSON `format` value (uppercased; some formats normalise,
    /// e.g. "xdelta3" -> "xdelta").
    expect_format: &'static str,
    /// Extension for the generated patch file.
    patch_ext: &'static str,
    original: &'static [u8],
    modified: &'static [u8],
    /// Extra flags appended to the `patch apply` command (before `--json`).
    apply_extra: &'static [&'static str],
    /// Optional assertion over the created patch bytes.
    patch_assert: Option<fn(&[u8])>,
}

fn run_round_trip(rt: &RoundTrip) {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child(format!("update.{}", rt.patch_ext));
    let output = temp.child("output.bin");
    fs::write(original.path(), rt.original).expect("fixture");
    fs::write(modified.path(), rt.modified).expect("fixture");

    let original_s = original.path().to_str().expect("path").to_owned();
    let patch_s = patch.path().to_str().expect("path").to_owned();
    let modified_s = modified.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    let create = run_single_json_event(
        &[
            "patch",
            "create",
            "--original",
            &original_s,
            "--modified",
            &modified_s,
            "--format",
            rt.format,
            "--output",
            &patch_s,
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );
    assert_eq!(create["command"], "patch-create");
    assert_eq!(create["family"], "patch");
    assert_eq!(create["format"], rt.expect_format);
    assert_eq!(create["requested_threads"], 8);
    assert_eq!(create["effective_threads"], 1);
    assert_eq!(create["used_parallelism"], false);
    assert_eq!(create["status"], "succeeded");

    if let Some(check) = rt.patch_assert {
        check(&fs::read(patch.path()).expect("patch bytes"));
    }

    let mut apply_args = vec![
        "patch",
        "apply",
        "--input",
        &original_s,
        "--patch",
        &patch_s,
        "--output",
        &output_s,
        "--no-compress",
    ];
    apply_args.extend_from_slice(rt.apply_extra);
    apply_args.push("--jsonl");
    let apply = run_single_json_event(&apply_args, 0);
    assert_patch_envelope(&apply, "patch-apply", rt.expect_format, "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output").as_slice(),
        rt.modified
    );
}

macro_rules! round_trip_test {
    ($name:ident, $spec:expr) => {
        #[test]
        fn $name() {
            run_round_trip(&$spec);
        }
    };
}

round_trip_test!(
    patch_create_succeeds_for_ips_and_round_trips,
    RoundTrip {
        format: "ips",
        expect_format: "IPS",
        patch_ext: "ips",
        original: b"abcdefgh",
        modified: b"a1XYZf!!!",
        apply_extra: &["--ignore-checksum-validation"],
        patch_assert: None,
    }
);
round_trip_test!(
    patch_create_succeeds_for_ebp_and_round_trips,
    RoundTrip {
        format: "ebp",
        expect_format: "EBP",
        patch_ext: "ebp",
        original: b"abcdefgh",
        modified: b"a1XYZf!!",
        apply_extra: &[],
        patch_assert: Some(|bytes| {
            assert!(bytes.ends_with(
            br#"{"patcher":"EBPatcher","author":"Unknown","title":"Untitled","description":"No description"}"#
        ));
        }),
    }
);
round_trip_test!(
    patch_create_succeeds_for_solid_and_round_trips,
    RoundTrip {
        format: "solid",
        expect_format: "SOLID",
        patch_ext: "solid",
        original: b"1234567890abcdef",
        modified: b"1234XY7890abc!",
        apply_extra: &[],
        patch_assert: None,
    }
);

#[test]
fn patch_create_accepts_typed_solid_metadata() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.solid");
    fs::write(original.path(), b"abcdefgh").expect("fixture");
    fs::write(modified.path(), b"abcXefgh").expect("fixture");

    let event = run_single_json_event(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            patch.path().to_str().expect("path"),
            "--solid-system",
            "NDS",
            "--solid-game",
            "Example Game",
            "--solid-hack",
            "Example Hack",
            "--solid-version",
            "v1.0",
            "--jsonl",
        ],
        0,
    );
    assert_eq!(event["status"], "succeeded");

    let bytes = fs::read(patch.path()).expect("patch bytes");
    assert_ne!(bytes[3] & 0x40, 0, "extended metadata flag");
    assert!(
        bytes
            .windows(b"NDS\0Example Game\0Example Hack\0v1.0\0".len())
            .any(|window| { window == b"NDS\0Example Game\0Example Hack\0v1.0\0" })
    );

    let blank_extended = temp.child("blank.solid");
    let blank_event = run_single_json_event(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            blank_extended.path().to_str().expect("path"),
            "--solid-extended",
            "--jsonl",
        ],
        0,
    );
    assert_eq!(blank_event["status"], "succeeded");
    assert_ne!(
        fs::read(blank_extended.path()).expect("patch bytes")[3] & 0x40,
        0,
        "explicit extended metadata flag"
    );
}

#[test]
fn patch_create_rejects_solid_metadata_when_it_cannot_be_used() {
    let non_solid = run_single_json_event(
        &[
            "patch",
            "create",
            "--original",
            "missing-old.bin",
            "--modified",
            "missing-new.bin",
            "--output",
            "update.ips",
            "--solid-system",
            "NDS",
            "--jsonl",
        ],
        2,
    );
    assert!(
        non_solid["label"]
            .as_str()
            .expect("label")
            .contains("require --format solid")
    );

    let plan = run_single_json_event(
        &[
            "patch",
            "create",
            "--original",
            "missing-old.bin",
            "--modified",
            "missing-new.bin",
            "--plan",
            "--solid-author",
            "rom-weaver",
            "--jsonl",
        ],
        2,
    );
    assert!(
        plan["label"]
            .as_str()
            .expect("label")
            .contains("cannot be combined with --plan")
    );
}
round_trip_test!(
    patch_create_succeeds_for_vcdiff_and_round_trips,
    RoundTrip {
        format: "vcdiff",
        expect_format: "VCDIFF",
        patch_ext: "vcdiff",
        original: b"hello old world",
        modified: b"hello new world",
        apply_extra: &[],
        // Plain VCDIFF carries no application header, secondary compression, or code table.
        patch_assert: Some(|bytes| assert_eq!(bytes[4], 0, "Hdr_Indicator of {bytes:02x?}")),
    }
);
round_trip_test!(
    patch_create_succeeds_for_xdelta_and_round_trips,
    RoundTrip {
        format: "xdelta",
        expect_format: "xdelta",
        patch_ext: "xdelta",
        original: b"hello old world",
        modified: b"hello new world",
        apply_extra: &[],
        // xdelta declares an application header: `new//old/`, a NUL, then the rom-weaver tag.
        patch_assert: Some(|bytes| {
            assert_eq!(bytes[4] & 0x04, 0x04, "Hdr_Indicator of {bytes:02x?}");
            let header = String::from_utf8_lossy(&bytes[6..]);
            assert!(
                header.starts_with("new.bin//old.bin/\0rom-weaver "),
                "{header:?}"
            );
        }),
    }
);
#[test]
fn patch_create_rejects_xdelta_secondary_for_formats_that_cannot_use_it() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    // Each case is `(--format, output name)`; `--format` is omitted when it is `None`.
    for (format, name) in [
        (Some("vcdiff"), "p.vcdiff"),
        (None, "p.vcdiff"),
        (Some("bps"), "p.bps"),
    ] {
        let destination = temp.child(name);
        let mut args = vec![
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--xdelta-secondary",
            "lzma",
            "--jsonl",
        ];
        if let Some(format) = format {
            args.extend(["--format", format]);
        }
        let json = run_single_json_event(&args, 2);
        assert_eq!(json["status"], "failed", "{format:?} {name}: {json}");
        assert_eq!(json["stage"], "validate", "{format:?} {name}");
        assert!(
            json["label"]
                .as_str()
                .expect("label")
                .contains("--xdelta-secondary lzma requires --format xdelta"),
            "{format:?} {name}: {json}"
        );
        assert!(!destination.path().exists(), "{format:?} {name}");
    }
}
#[test]
fn patch_create_vcdiff_flag_matches_the_vcdiff_extension() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    let create = |name: &str, format: Option<&str>| {
        let destination = temp.child(name);
        let mut command = Command::cargo_bin("rom-weaver").expect("binary");
        command.args([
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
        ]);
        if let Some(format) = format {
            command.args(["--format", format]);
        }
        let output = command.assert().success().get_output().clone();
        let stderr = String::from_utf8(output.stderr).expect("diagnostic");
        (fs::read(destination.path()).expect("patch bytes"), stderr)
    };

    let (by_extension, _) = create("by-extension.vcdiff", None);
    for format in ["vcdiff", "VCDIFF"] {
        let (by_flag, stderr) = create("by-flag.vcdiff", Some(format));
        assert!(!stderr.contains("does not match"), "{format}: {stderr}");
        assert_eq!(by_flag, by_extension, "--format {format}");
        fs::remove_file(temp.child("by-flag.vcdiff").path()).expect("remove patch");
    }
}
round_trip_test!(
    patch_create_succeeds_for_bps_and_round_trips,
    RoundTrip {
        format: "bps",
        expect_format: "BPS",
        patch_ext: "bps",
        original: b"hello old world",
        modified: b"hello new world",
        apply_extra: &[],
        patch_assert: None,
    }
);
round_trip_test!(
    patch_create_succeeds_for_bdf_and_round_trips,
    RoundTrip {
        format: "bdf",
        expect_format: "BDF/BSDIFF40",
        patch_ext: "bdf",
        original: b"The quick brown fox jumps over the lazy dog.",
        modified: b"The quick brown cat jumps over two lazy dogs!",
        apply_extra: &[],
        patch_assert: Some(|bytes| {
            assert_eq!(&bytes[..8], b"BSDIFF40");
        }),
    }
);
round_trip_test!(
    patch_create_succeeds_for_ups_and_round_trips,
    RoundTrip {
        format: "ups",
        expect_format: "UPS",
        patch_ext: "ups",
        original: b"hello old world",
        modified: b"hello new world",
        apply_extra: &[],
        patch_assert: None,
    }
);
round_trip_test!(
    patch_create_succeeds_for_ppf_and_round_trips,
    RoundTrip {
        format: "ppf",
        expect_format: "PPF",
        patch_ext: "ppf",
        original: b"hello old world",
        modified: b"hello new world\0\0",
        apply_extra: &[],
        patch_assert: None,
    }
);
round_trip_test!(
    patch_create_succeeds_for_mod_and_round_trips,
    RoundTrip {
        format: "mod",
        expect_format: "MOD",
        patch_ext: "mod",
        original: &[0x01, 0x02],
        modified: &[0x01, 0x02, 0x00, 0x00],
        apply_extra: &["--ignore-checksum-validation"],
        patch_assert: None,
    }
);
round_trip_test!(
    patch_create_succeeds_for_dps_and_round_trips,
    RoundTrip {
        format: "dps",
        expect_format: "DPS",
        patch_ext: "dps",
        original: b"hello old world",
        modified: b"hello new world + dps",
        apply_extra: &[],
        patch_assert: Some(|bytes| {
            assert!(bytes.len() >= 198);
            assert_eq!(bytes[193], 1);
            assert_ne!(&bytes[..2], b"PK");
            assert_eq!(
                u32::from_le_bytes([bytes[194], bytes[195], bytes[196], bytes[197]]),
                15
            );
        }),
    }
);
round_trip_test!(
    patch_create_succeeds_for_pat_and_round_trips,
    RoundTrip {
        format: "pat",
        expect_format: "PAT",
        patch_ext: "pat",
        original: b"hello old world",
        modified: b"HELlo old worlD",
        apply_extra: &[],
        patch_assert: Some(|bytes| {
            assert!(String::from_utf8_lossy(bytes).contains("00000000: 68 48"));
        }),
    }
);

round_trip_test!(
    patch_create_succeeds_for_ips32_and_round_trips,
    RoundTrip {
        format: "ips32",
        expect_format: "IPS32",
        patch_ext: "ips32",
        original: b"abcdefgh",
        modified: b"a1XYZf!!!",
        apply_extra: &["--ignore-checksum-validation"],
        patch_assert: Some(|bytes| {
            assert!(bytes.starts_with(b"IPS32"));
            assert!(bytes.ends_with(b"EEOF"));
        }),
    }
);
round_trip_test!(
    patch_create_succeeds_for_apsgba_and_round_trips,
    RoundTrip {
        format: "apsgba",
        expect_format: "APSGBA",
        patch_ext: "aps",
        original: b"GBA source image with a few bytes to change",
        modified: b"GBA target image with a few bytes to change!",
        apply_extra: &["--ignore-checksum-validation"],
        patch_assert: Some(|bytes| {
            assert!(bytes.starts_with(b"APS1"));
        }),
    }
);

/// Thread-mode assertion for `patch apply` (always invoked with `--threads 8`).
enum ApplyThreads {
    /// Single-threaded format: effective=1, used_parallelism=false.
    Single,
    /// Opportunistically parallel: effective in 1..=8, used = effective>1.
    Range,
}

/// Apply `patch`, asserting the standard envelope, thread mode, and output bytes.
fn run_patch_apply(
    input: &[u8],
    patch_name: &str,
    patch: &[u8],
    expect_format: &str,
    threads: ApplyThreads,
    extra: &[&str],
    expected: &[u8],
) {
    let temp = setup_temp_dir();
    let in_child = temp.child("input.bin");
    let patch_child = temp.child(patch_name);
    let out_child = temp.child("output.bin");
    fs::write(in_child.path(), input).expect("fixture");
    fs::write(patch_child.path(), patch).expect("fixture");
    let in_s = in_child.path().to_str().expect("path").to_owned();
    let patch_s = patch_child.path().to_str().expect("path").to_owned();
    let out_s = out_child.path().to_str().expect("path").to_owned();

    let mut args = vec![
        "patch",
        "apply",
        "--input",
        &in_s,
        "--patch",
        &patch_s,
        "--output",
        &out_s,
        "--threads",
        "8",
    ];
    args.extend_from_slice(extra);
    args.push("--no-compress");
    args.push("--jsonl");
    let json = run_single_json_event(&args, 0);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["format"], expect_format);
    assert_eq!(json["requested_threads"], 8);
    match threads {
        ApplyThreads::Single => {
            assert_eq!(json["effective_threads"], 1);
            assert_eq!(json["used_parallelism"], false);
        }
        ApplyThreads::Range => {
            let effective = json["effective_threads"]
                .as_u64()
                .expect("effective_threads");
            assert!((1..=8).contains(&effective));
            assert_eq!(json["used_parallelism"], effective > 1);
        }
    }
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(out_child.path()).expect("output").as_slice(),
        expected
    );
}

/// Create a patch via the CLI (from `original`/`modified`) and return its bytes.
fn create_patch_bytes(format: &str, patch_ext: &str, original: &[u8], modified: &[u8]) -> Vec<u8> {
    let temp = setup_temp_dir();
    let original_child = temp.child("create-old.bin");
    let modified_child = temp.child("create-new.bin");
    let patch_child = temp.child(format!("create.{patch_ext}"));
    fs::write(original_child.path(), original).expect("fixture");
    fs::write(modified_child.path(), modified).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original_child.path().to_str().expect("path"),
            "--modified",
            modified_child.path().to_str().expect("path"),
            "--format",
            format,
            "--output",
            patch_child.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    fs::read(patch_child.path()).expect("patch bytes")
}

#[test]
fn patch_apply_succeeds_for_valid_ips_patch() {
    run_patch_apply(
        b"abcdefgh",
        "update.ips",
        &build_ips_patch(
            vec![
                TestIpsRecord::Literal {
                    offset: 2,
                    data: b"XYZ".to_vec(),
                },
                TestIpsRecord::Rle {
                    offset: 7,
                    len: 4,
                    value: b'!',
                },
            ],
            Some(11),
        ),
        "IPS",
        ApplyThreads::Single,
        &[],
        b"abXYZfg!!!!",
    );
}

#[test]
fn patch_apply_rejects_output_aliases_without_modifying_sources() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.ips");
    let original = b"abcdefgh";
    fs::write(input.path(), original).expect("input fixture");
    let patch_bytes = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: 0,
            data: b"Z".to_vec(),
        }],
        None,
    );
    fs::write(patch.path(), &patch_bytes).expect("patch fixture");

    let apply = |output: &Path| {
        run_single_json_event(
            &[
                "patch",
                "apply",
                "--input",
                input.path().to_str().expect("input path"),
                "--patch",
                patch.path().to_str().expect("patch path"),
                "--output",
                output.to_str().expect("output path"),
                "--no-compress",
                "--jsonl",
            ],
            1,
        )
    };

    let nested = temp.child("nested");
    fs::create_dir_all(nested.path()).expect("nested directory");
    let canonical_alias = nested.path().join("..").join("input.bin");
    let hardlink_alias = temp.child("input-hardlink.bin");
    fs::hard_link(input.path(), hardlink_alias.path()).expect("hard link");

    for output in [
        input.path(),
        canonical_alias.as_path(),
        hardlink_alias.path(),
    ] {
        let json = apply(output);
        assert_eq!(json["status"], "failed");
        assert_eq!(json["stage"], "validate");
        assert!(
            json["label"]
                .as_str()
                .expect("label")
                .contains("input and output resolve to the same file")
        );
        assert_eq!(fs::read(input.path()).expect("input remains"), original);
    }

    let canonical_patch_alias = nested.path().join("..").join("update.ips");
    let patch_hardlink = temp.child("patch-hardlink.ips");
    fs::hard_link(patch.path(), patch_hardlink.path()).expect("patch hard link");
    let mut patch_aliases = vec![
        patch.path().to_path_buf(),
        canonical_patch_alias,
        patch_hardlink.path().to_path_buf(),
    ];
    #[cfg(unix)]
    {
        let patch_symlink = temp.child("patch-symlink.ips");
        std::os::unix::fs::symlink(patch.path(), patch_symlink.path()).expect("patch symlink");
        patch_aliases.push(patch_symlink.path().to_path_buf());
    }

    for output in patch_aliases {
        let json = apply(&output);
        assert_eq!(json["status"], "failed");
        assert_eq!(json["stage"], "validate");
        assert!(
            json["label"]
                .as_str()
                .expect("label")
                .contains("output and patch file")
        );
        assert_eq!(fs::read(patch.path()).expect("patch remains"), patch_bytes);
    }
}

#[test]
fn patch_apply_succeeds_for_valid_ebp_patch() {
    run_patch_apply(
        b"abcdefgh",
        "update.ebp",
        &build_ebp_patch(
            vec![
                TestIpsRecord::Literal {
                    offset: 2,
                    data: b"XYZ".to_vec(),
                },
                TestIpsRecord::Rle {
                    offset: 7,
                    len: 2,
                    value: b'!',
                },
            ],
            r#"{"patcher":"EBPatcher","Title":"Smoke"}"#,
        ),
        "EBP",
        ApplyThreads::Single,
        &["--ignore-checksum-validation"],
        b"abXYZfg!!",
    );
}

#[test]
fn patch_apply_succeeds_for_valid_solid_patch() {
    let patch = create_patch_bytes("solid", "solid", b"abcdefghij", b"abCDfgh");
    run_patch_apply(
        b"abcdefghij",
        "update.solid",
        &patch,
        "SOLID",
        ApplyThreads::Single,
        &["--ignore-checksum-validation"],
        b"abCDfgh",
    );
}

#[test]
fn patch_apply_succeeds_for_valid_gdiff_patch() {
    run_patch_apply(
        b"abcdefgh",
        "update.gdiff",
        &build_gdiff_patch(vec![
            TestGdiffCommand::Copy { offset: 0, len: 2 },
            TestGdiffCommand::Data(b"XY".to_vec()),
            TestGdiffCommand::Copy { offset: 4, len: 4 },
        ]),
        "GDIFF",
        ApplyThreads::Range,
        &[],
        b"abXYefgh",
    );
}

#[test]
fn patch_apply_succeeds_for_valid_ffp_patch() {
    run_patch_apply(
        b"abcdefgh",
        "update.ffp",
        b"comment line\n00000000 61 41\n00000001 62 42\n",
        "PAT",
        ApplyThreads::Range,
        &[],
        b"ABcdefgh",
    );
}

#[test]
fn patch_apply_succeeds_for_valid_xdelta_patch() {
    let expected = b"abcabcZZabcabc";
    let patch = build_patch(
        Some(b"xdelta-cli"),
        vec![TestWindow {
            win_indicator: 0x01 | 0x04,
            source_segment_size: Some(12),
            source_segment_position: Some(0),
            target_window_size: expected.len() as u64,
            checksum: Some(adler32(expected)),
            data: b"ZZ".to_vec(),
            inst: vec![22, 3, 22],
            addr: encode_all_varints(&[0, 6]),
        }],
    );
    run_patch_apply(
        b"abcabcabcabc",
        "update.xdelta",
        &patch,
        "xdelta",
        ApplyThreads::Single,
        &[],
        expected,
    );
}

#[test]
fn patch_apply_succeeds_for_valid_bps_patch() {
    run_patch_apply(
        b"abcabcabcabc",
        "update.bps",
        &SIMPLE_BPS_PATCH,
        "BPS",
        ApplyThreads::Range,
        &[],
        b"abcabcZZabcabc",
    );
}

#[test]
fn patch_apply_succeeds_for_valid_ppf_patch() {
    run_patch_apply(
        b"abcabcabcabc",
        "update.ppf",
        &build_ppf1_patch(
            "cli test patch",
            vec![TestPpfRecord {
                offset: 6,
                data: b"ZZ".to_vec(),
            }],
        ),
        "PPF",
        ApplyThreads::Single,
        &[],
        b"abcabcZZcabc",
    );
}

#[test]
fn patch_apply_succeeds_for_valid_aps_patch() {
    let mut source = vec![0u8; APS_GBA_BLOCK_SIZE];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 17 + (index >> 5)) & 0xff) as u8;
    }
    let mut target = source.clone();
    target[0x0123] ^= 0x3f;
    target[0x8000] = 0x5a;
    run_patch_apply(
        &source,
        "update.aps",
        &build_apsgba_patch(&source, &target),
        // Signature-based probing routes APS1 payloads to APSGBA even with a .aps name.
        "APSGBA",
        ApplyThreads::Single,
        &[],
        &target,
    );
}

#[test]
fn patch_apply_succeeds_for_valid_mod_patch() {
    run_patch_apply(
        b"ORIGINAL",
        "update.mod",
        &build_mod_patch(vec![(1, b"X".to_vec())]),
        "MOD",
        ApplyThreads::Single,
        &["--ignore-checksum-validation"],
        b"OXIGINAL",
    );
}

/// Probe `patch`, asserting the standard probe envelope.
fn run_probe_success(patch_name: &str, patch: &[u8], expect_format: &str) {
    let temp = setup_temp_dir();
    let patch_child = temp.child(patch_name);
    fs::write(patch_child.path(), patch).expect("fixture");
    let json = run_single_json_event(
        &[
            "probe",
            "--input",
            patch_child.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&json, "probe", expect_format, "succeeded");
}

#[test]
fn probe_succeeds_for_valid_mod_patch() {
    run_probe_success(
        "update.mod",
        &build_mod_patch(vec![(1, b"X".to_vec())]),
        "MOD",
    );
}

#[test]
fn probe_succeeds_for_valid_dldi_patch() {
    run_probe_success(
        "update.dldi",
        &build_dldi_driver(8, 0xBF80_0000u32 as i32, "Probe driver"),
        "DLDI",
    );
}

#[test]
fn probe_succeeds_for_valid_gdiff_patch() {
    run_probe_success(
        "update.gdiff",
        &build_gdiff_patch(vec![
            TestGdiffCommand::Copy { offset: 0, len: 2 },
            TestGdiffCommand::Data(b"XY".to_vec()),
            TestGdiffCommand::Copy { offset: 2, len: 2 },
        ]),
        "GDIFF",
    );
}

#[test]
fn probe_succeeds_for_valid_hdiffpatch_patch() {
    run_probe_success(
        "update.hpatchz",
        &build_hdiff13_nocomp_patch(b"source bytes", b"target bytes for hdiffpatch"),
        "HDiffPatch/HPatchZ",
    );
}

#[test]
fn probe_succeeds_for_valid_ebp_patch() {
    run_probe_success(
        "update.ebp",
        &build_ebp_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: b"A".to_vec(),
            }],
            r#"{"patcher":"EBPatcher","Title":"Probe"}"#,
        ),
        "EBP",
    );
}

#[test]
fn probe_succeeds_for_valid_ips32_patch() {
    run_probe_success(
        "update.ips32",
        &build_ips32_patch(vec![TestIpsRecord::Literal {
            offset: 0x0100_0000,
            data: b"A".to_vec(),
        }]),
        "IPS32",
    );
}

#[test]
fn probe_succeeds_for_ips32_patch_with_ips_extension() {
    run_probe_success(
        "update.ips",
        &build_ips32_patch(vec![TestIpsRecord::Literal {
            offset: 0x0100_0000,
            data: b"A".to_vec(),
        }]),
        "IPS32",
    );
}

#[test]
fn probe_succeeds_for_valid_dps_patch() {
    let patch = create_patch_bytes("dps", "dps", b"01234567", b"0123ZZ67");
    run_probe_success("update.dps", &patch, "DPS");
}

#[test]
fn probe_succeeds_for_valid_solid_patch() {
    let patch = create_patch_bytes("solid", "solid", b"abcdefgh", b"abcZefgh");
    run_probe_success("update.solid", &patch, "SOLID");
}

/// Strict apply fails on a checksum/size mismatch; `--ignore-checksum-validation`
/// succeeds and produces `expected`.
fn run_can_ignore_checksum(
    input_name: &str,
    input: &[u8],
    patch_name: &str,
    patch: &[u8],
    expect_format: &str,
    strict_label: &str,
    expected: &[u8],
) {
    let temp = setup_temp_dir();
    let in_child = temp.child(input_name);
    let patch_child = temp.child(patch_name);
    let strict_out = temp.child("strict-output.bin");
    let out_child = temp.child("output.bin");
    fs::write(in_child.path(), input).expect("fixture");
    fs::write(patch_child.path(), patch).expect("fixture");
    let in_s = in_child.path().to_str().expect("path").to_owned();
    let patch_s = patch_child.path().to_str().expect("path").to_owned();

    let strict = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            &in_s,
            "--patch",
            &patch_s,
            "--output",
            strict_out.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    assert_patch_envelope(&strict, "patch-apply", expect_format, "failed");
    assert!(
        strict["label"]
            .as_str()
            .expect("label")
            .contains(strict_label)
    );

    let ignored = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            &in_s,
            "--patch",
            &patch_s,
            "--output",
            out_child.path().to_str().expect("path"),
            "--ignore-checksum-validation",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&ignored, "patch-apply", expect_format, "succeeded");
    assert!(
        ignored["label"]
            .as_str()
            .expect("label")
            .contains("checksum validation skipped")
    );
    assert_eq!(
        fs::read(out_child.path()).expect("output").as_slice(),
        expected
    );
}

#[test]
fn patch_apply_can_ignore_checksum_validation_for_bps() {
    let patch = create_patch_bytes("bps", "bps", b"hello old world", b"hello new world");
    run_can_ignore_checksum(
        "old-mismatch.bin",
        b"hello zld world",
        "update.bps",
        &patch,
        "BPS",
        "input checksum mismatch for crc32; expected",
        b"hello new world",
    );
}

#[test]
fn patch_apply_can_ignore_checksum_validation_for_dps() {
    let patch = create_patch_bytes("dps", "dps", b"hello old world", b"hello new world + dps");
    run_can_ignore_checksum(
        "old-mismatch.bin",
        b"hello old world!",
        "update.dps",
        &patch,
        "DPS",
        "input size mismatch; expected",
        b"hello new world + dps",
    );
}

#[test]
fn patch_apply_can_ignore_checksum_validation_for_xdelta() {
    let expected = b"abcabcZZabcabc";
    let patch = build_patch(
        Some(b"xdelta-cli"),
        vec![TestWindow {
            win_indicator: 0x01 | 0x04,
            source_segment_size: Some(12),
            source_segment_position: Some(0),
            target_window_size: expected.len() as u64,
            checksum: Some(adler32(expected) ^ 0x0000_0001),
            data: b"ZZ".to_vec(),
            inst: vec![22, 3, 22],
            addr: encode_all_varints(&[0, 6]),
        }],
    );
    run_can_ignore_checksum(
        "input.bin",
        b"abcabcabcabc",
        "update.xdelta",
        &patch,
        "xdelta",
        "checksum mismatch",
        expected,
    );
}

#[test]
fn patch_flat_commands_are_rejected() {
    Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["patch-apply", "--help"])
        .assert()
        .code(2);
}

#[test]
fn patch_apply_validates_output_checksum() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcdefgh").expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![
                TestIpsRecord::Literal {
                    offset: 2,
                    data: b"XYZ".to_vec(),
                },
                TestIpsRecord::Rle {
                    offset: 7,
                    len: 4,
                    value: b'!',
                },
            ],
            Some(11),
        ),
    )
    .expect("fixture");

    // Correct output checksums (crc32 + sha1) succeed and are reported in the label.
    let ok_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--expect-out",
            "crc32=3fc13708",
            "--expect-out",
            "sha1=10c54c25716315070c5c7336ae9fcd483991f6e7",
            "--jsonl",
        ],
        0,
    );
    let ok_json = parse_single_json_line(&ok_output);
    assert_eq!(ok_json["status"], "succeeded");
    assert!(
        ok_json["label"]
            .as_str()
            .expect("label")
            .contains("output checksum(s) verified")
    );

    // A wrong output checksum fails the apply.
    let bad_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("bad-output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--expect-out",
            "crc32=deadbeef",
            "--jsonl",
        ],
        1,
    );
    let bad_json = parse_single_json_line(&bad_output);
    assert_eq!(bad_json["status"], "failed");
    assert!(
        bad_json["label"]
            .as_str()
            .expect("label")
            .contains("output checksum mismatch for crc32")
    );
    assert!(
        !temp.child("bad-output.bin").path().exists(),
        "a ROM that failed --expect-out must not be left at the output path"
    );
}

#[test]
fn patch_apply_can_ignore_recoverable_ips_validation() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcdefgh").expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Rle {
                offset: 0,
                len: 0,
                value: 0xFF,
            }],
            None,
        ),
    )
    .expect("fixture");

    let strict_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("strict-output.bin")
                .path()
                .to_str()
                .expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    let strict_json = parse_single_json_line(&strict_output);
    assert_eq!(strict_json["command"], "patch-apply");
    assert_eq!(strict_json["format"], "IPS");
    assert_eq!(strict_json["status"], "failed");
    assert!(
        strict_json["label"]
            .as_str()
            .expect("label")
            .contains("invalid zero-length IPS RLE record")
    );

    let ignored_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("ignored-output.bin")
                .path()
                .to_str()
                .expect("path"),
            "--ignore-checksum-validation",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let ignored_json = parse_single_json_line(&ignored_output);
    assert_eq!(ignored_json["command"], "patch-apply");
    assert_eq!(ignored_json["format"], "IPS");
    assert_eq!(ignored_json["status"], "succeeded");
    assert!(
        ignored_json["label"]
            .as_str()
            .expect("label")
            .contains("warning=ignored zero-length IPS RLE record at offset 0")
    );
    assert_eq!(
        fs::read(temp.child("ignored-output.bin").path()).expect("output"),
        b"abcdefgh"
    );
}

#[test]
fn patch_apply_warns_when_ips_does_not_change_output() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcdefgh").expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 2,
                data: b"c".to_vec(),
            }],
            None,
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["format"], "IPS");
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("warning=IPS patch did not change output")
    );
    assert!(
        json["details"]["warnings"]
            .as_array()
            .expect("warnings")
            .iter()
            .any(|warning| warning
                .as_str()
                .is_some_and(|text| text.starts_with("IPS patch did not change output"))),
        "handler warnings must reach the terminal-visible warnings list"
    );
    assert_eq!(
        fs::read(temp.child("output.bin").path()).expect("output"),
        b"abcdefgh"
    );
}

#[test]
fn patch_apply_reports_pds_as_explicitly_unsupported() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcdefgh").expect("fixture");
    fs::write(temp.child("update.pds").path(), b"not-a-supported-pds").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.pds").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-apply", "PDS", "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("explicitly not supported")
    );
}

fn patch_create_label_for_format(temp: &TempDir, format: &str) -> String {
    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("original.bin").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.bin").path().to_str().expect("path"),
            "--output",
            temp.child("update.bin").path().to_str().expect("path"),
            "--format",
            format,
            "--jsonl",
        ],
        2,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    json["label"].as_str().expect("label").to_string()
}

#[test]
fn patch_create_suggests_the_closest_create_format_for_a_typo() {
    let temp = setup_temp_dir();
    fs::write(temp.child("original.bin").path(), b"abcdefgh").expect("fixture");
    fs::write(temp.child("modified.bin").path(), b"abcdefgi").expect("fixture");

    let label = patch_create_label_for_format(&temp, "ipss");
    assert!(
        label.contains("requested patch format is not registered"),
        "{label}"
    );
    assert!(label.ends_with("; did you mean `IPS`?"), "{label}");

    // NINJA1 is apply-only, so a near miss of it MUST NOT be suggested or listed.
    let label = patch_create_label_for_format(&temp, "ninja");
    assert!(label.contains("not registered: `ninja`;"), "{label}");
    assert!(!label.contains("did you mean"), "{label}");
    let supported = label
        .split_once("supported create formats are ")
        .expect("supported formats")
        .1;
    assert!(!supported.contains("NINJA"), "{label}");

    // The rejection names the bad value and lists what would have worked.
    let label = patch_create_label_for_format(&temp, "not-a-format");
    assert!(label.contains("not registered: `not-a-format`;"), "{label}");
    assert!(
        label.contains("supported create formats are IPS, "),
        "{label}"
    );
    let supported = label
        .split_once("supported create formats are ")
        .expect("supported formats")
        .1;
    assert!(supported.contains("BPS"), "{label}");
}

#[test]
fn patch_apply_compresses_with_explicit_format_and_appends_extension() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let output_base = temp.child("patched-output");

    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    // Extensionless output requires an explicit --compress-format; the container extension is then
    // appended to the output name.
    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output_base.path().to_str().expect("path"),
            "--compress-format",
            "7z",
            "--jsonl",
        ],
        0,
    );
    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    let apply_label = apply_json["label"].as_str().expect("label");
    assert!(apply_label.contains("patch output compressed as 7z"));
    assert!(apply_label.contains("explicit format=7z"));

    let compressed_path = temp.child("patched-output.7z");
    let emitted = apply_json["details"]["emitted_files"]
        .as_array()
        .expect("emitted_files array");
    assert_eq!(emitted.len(), 1);
    assert_emitted_file(&apply_json, compressed_path.path(), Some("archive"));
    assert!(compressed_path.path().exists());
    assert!(!output_base.path().exists());

    let out_dir = temp.child("extract");
    command_stdout(
        &[
            "extract",
            "--input",
            compressed_path.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(
        fs::read(out_dir.child("patched-output.bin").path()).expect("archive entry"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_z3ds_compression_uses_matching_container_suffix() {
    let temp = setup_temp_dir();
    let cases = [
        ("3ds", "zcci"),
        ("cci", "zcci"),
        ("cia", "zcia"),
        ("cxi", "zcxi"),
        ("3dsx", "z3dsx"),
    ];

    for (input_extension, compressed_extension) in cases {
        let original = temp.child(format!("old-{input_extension}.{input_extension}"));
        let modified = temp.child(format!("new-{input_extension}.{input_extension}"));
        let patch = temp.child(format!("update-{input_extension}.bps"));
        let output_base = temp.child(format!("patched-{input_extension}"));

        fs::write(original.path(), three_ds_fixture(b"hello old world")).expect("fixture");
        fs::write(modified.path(), three_ds_fixture(b"hello new world")).expect("fixture");

        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--format",
                "bps",
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );

        let apply_output = command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                original.path().to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--output",
                output_base.path().to_str().expect("path"),
                "--compress-format",
                "z3ds",
                "--jsonl",
            ],
            0,
        );
        let apply_json = parse_single_json_line(&apply_output);
        assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
        let apply_label = apply_json["label"].as_str().expect("label");
        assert!(apply_label.contains("patch output compressed as z3ds"));

        let compressed_path =
            temp.child(format!("patched-{input_extension}.{compressed_extension}"));
        assert!(compressed_path.path().exists());
        assert_emitted_file(&apply_json, compressed_path.path(), Some("archive"));
    }
}

#[test]
fn patch_apply_names_a_compressed_3ds_file_by_its_content() {
    let cartridge = |magic: &[u8]| {
        let mut bytes = vec![0_u8; 0x104];
        bytes[0x100..].copy_from_slice(magic);
        bytes
    };
    let mut cia = vec![0x20, 0x20, 0, 0];
    cia.resize(0x104, 0);
    let mut homebrew = b"3DSX".to_vec();
    homebrew.resize(0x104, 0);
    for (head, compressed, extracted) in [
        (cartridge(b"NCSD"), "patched.zcci", "patched.cci"),
        (cartridge(b"NCCH"), "patched.zcxi", "patched.cxi"),
        (cia, "patched.zcia", "patched.cia"),
        (homebrew, "patched.z3dsx", "patched.3dsx"),
    ] {
        let temp = setup_temp_dir();
        let original = temp.child("game.3ds");
        let modified = temp.child("changed.3ds");
        let patch = temp.child("update.bps");
        fs::write(original.path(), [&head[..], b"hello old world"].concat()).expect("fixture");
        fs::write(modified.path(), [&head[..], b"hello new world"].concat()).expect("fixture");
        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--format",
                "bps",
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );

        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                original.path().to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--output",
                temp.child("patched").path().to_str().expect("path"),
                "--compress-format",
                "z3ds",
                "--jsonl",
            ],
            0,
        );

        let out_dir = temp.child("extracted");
        command_stdout(
            &[
                "extract",
                "--input",
                temp.child(compressed).path().to_str().expect("path"),
                "--output",
                out_dir.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );
        assert_eq!(
            fs::read(out_dir.child(extracted).path()).expect(extracted),
            fs::read(modified.path()).expect("modified"),
        );
    }
}

#[test]
fn patch_apply_infers_zip_from_output_extension() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let input_zip = temp.child("input.zip");
    let output_base = temp.child("patched-out.zip");

    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            original.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            input_zip.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input_zip.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output_base.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    let apply_label = apply_json["label"].as_str().expect("label");
    assert!(apply_label.contains("patch output compressed as zip"));
    assert!(apply_label.contains("format=zip from output extension"));

    let compressed_path = temp.child("patched-out.zip");
    assert!(compressed_path.path().exists());

    let out_dir = temp.child("extract");
    command_stdout(
        &[
            "extract",
            "--input",
            compressed_path.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(
        read_single_file_bytes(out_dir.path()),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_infers_raw_output_from_rom_extension() {
    let temp = setup_temp_dir();
    let original = temp.child("old.sfc");
    let modified = temp.child("new.sfc");
    let patch = temp.child("update.bps");
    let output = temp.child("patched.sfc");

    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    ));
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert!(
        !apply_json["label"]
            .as_str()
            .expect("label")
            .contains("compressed as")
    );
    assert_eq!(
        fs::read(output.path()).expect("raw output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_default_output_is_collision_safe() {
    let temp = setup_temp_dir();
    let original = temp.child("game.sfc");
    let modified = temp.child("changed.sfc");
    let patch = temp.child("update.bps");
    let existing = temp.child("game-patched.sfc");
    let inferred = temp.child("game-patched-1.sfc");

    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");
    fs::write(existing.path(), b"keep this file").expect("collision fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    ));
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert_eq!(
        fs::read(existing.path()).expect("existing output"),
        b"keep this file"
    );
    assert_eq!(
        fs::read(inferred.path()).expect("inferred output"),
        fs::read(modified.path()).expect("modified")
    );
}

/// Bytes z3ds create accepts as 3DS content: NCSD magic at 0x100, then `tail`.
fn three_ds_fixture(tail: &[u8]) -> Vec<u8> {
    let mut bytes = vec![0_u8; 0x104];
    bytes[0x100..].copy_from_slice(b"NCSD");
    bytes.extend_from_slice(tail);
    bytes
}

#[test]
fn patch_apply_infers_z3ds_subtype_from_source_extension() {
    let temp = setup_temp_dir();
    let original = temp.child("game.cia");
    let modified = temp.child("changed.cia");
    let patch = temp.child("update.bps");

    fs::write(original.path(), three_ds_fixture(b"hello old world")).expect("fixture");
    fs::write(modified.path(), three_ds_fixture(b"hello new world")).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--format",
            "z3ds",
            "--jsonl",
        ],
        0,
    ));
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert!(temp.child("game-patched.zcia").path().is_file());
    assert!(!temp.child("game-patched.z3ds").path().exists());
}

#[test]
fn patch_apply_rejects_non_3ds_z3ds_before_patching() {
    let temp = setup_temp_dir();
    let (_original, patch) = make_bps_patch_fixture(&temp);
    // The patch does not fit this input, so a failure naming the 3DS check shows it ran first.
    let input = temp.child("other.bin");
    fs::write(input.path(), b"not the patch source").expect("fixture");
    let output = temp.child("out.z3ds");

    let json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--format",
            "z3ds",
            "--output",
            output.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    ));

    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("is not a 3DS image"), "{label}");
    assert!(!output.path().exists(), "z3ds output was written");
}

#[test]
fn patch_apply_dry_run_checks_a_z3ds_output_input_for_3ds_content() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let three_ds = temp.child("game.3ds");
    fs::write(three_ds.path(), three_ds_fixture(b"hello old world")).expect("fixture");

    for (input, expected_code) in [(original.path(), 1), (three_ds.path(), 0)] {
        let output = temp.child("out.z3ds");
        let events = parse_json_lines(&command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                input.to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--format",
                "z3ds",
                "--output",
                output.path().to_str().expect("path"),
                "--dry-run",
                "--json",
            ],
            expected_code,
        ));
        let json = events.last().expect("terminal event");
        let failed = expected_code == 1;
        assert_eq!(json["status"], if failed { "failed" } else { "succeeded" });
        if failed {
            let label = json["label"].as_str().expect("label");
            assert!(label.contains("is not a 3DS image"), "{label}");
        }
        assert!(!output.path().exists(), "dry run wrote the output");
    }
}

#[test]
fn patch_apply_no_extract_checks_an_archive_input_in_a_dry_run() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let archive = temp.child("source.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            original.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let cases: [(&str, &[&str], &str, i32); 2] = [
        ("out.z3ds", &["--format", "z3ds"], "is not a 3DS image", 1),
        (
            "out.bin",
            &[],
            "neither a registered container nor the selected ROM leaf extension",
            2,
        ),
    ];
    for (name, extra_args, expected, code) in cases {
        for dry_run in [true, false] {
            let output = temp.child(name);
            let mut args = vec![
                "patch",
                "apply",
                "--input",
                archive.path().to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--no-extract",
                "--output",
                output.path().to_str().expect("path"),
                "--jsonl",
            ];
            args.extend(extra_args);
            if dry_run {
                args.push("--dry-run");
            }
            let json = parse_single_json_line(&command_stdout(&args, code));
            assert_eq!(json["status"], "failed", "{name} dry_run={dry_run}");
            let label = json["label"].as_str().expect("label");
            assert!(
                label.contains(expected),
                "{name} dry_run={dry_run}: {label}"
            );
            assert!(!output.path().exists(), "{name} dry_run={dry_run}");
        }
    }
}

#[test]
fn patch_apply_dry_run_refuses_an_existing_output_like_the_real_run() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let output = temp.child("out.bin");
    fs::write(output.path(), b"keep me").expect("existing output");

    for dry_run in [true, false] {
        let mut args = vec![
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--no-compress",
            "--output",
            output.path().to_str().expect("path"),
            "--jsonl",
        ];
        if dry_run {
            args.push("--dry-run");
        }
        let json = parse_single_json_line(&command_stdout(&args, 1));
        assert_eq!(json["status"], "failed", "dry_run={dry_run}");
        let label = json["label"].as_str().expect("label");
        assert!(
            label.contains("refusing to overwrite existing output"),
            "{label}"
        );
        assert_eq!(fs::read(output.path()).expect("output"), b"keep me");
    }

    let forced = parse_json_lines(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--no-compress",
            "--force",
            "--output",
            output.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    ));
    assert_eq!(
        forced.last().expect("terminal event")["status"],
        "succeeded"
    );
    assert_eq!(fs::read(output.path()).expect("output"), b"keep me");
}

#[test]
fn ppf_undo_checks_a_z3ds_output_input_for_3ds_content_before_undoing() {
    let temp = setup_temp_dir();
    let rom = temp.child("patched.bin");
    // Not a valid PPF: a failure naming the 3DS check shows it ran before the undo.
    let patch = temp.child("undo.ppf");
    fs::write(rom.path(), b"patched").expect("rom fixture");
    fs::write(patch.path(), b"PPF30").expect("patch fixture");

    for dry_run in [true, false] {
        let output = temp.child("restored.z3ds");
        let mut args = vec![
            "patch",
            "undo",
            "--input",
            rom.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--compress-format",
            "z3ds",
            "--jsonl",
        ];
        if dry_run {
            args.push("--dry-run");
        }
        let json = parse_single_json_line(&command_stdout(&args, 1));
        assert_eq!(json["status"], "failed", "dry_run={dry_run}");
        let label = json["label"].as_str().expect("label");
        assert!(label.contains("is not a 3DS image"), "{label}");
        assert!(!output.path().exists(), "dry_run={dry_run}");
    }
}

#[test]
fn patch_apply_emit_weave_records_inferred_container_output() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let weave = temp.child("rom-weaver-weave.json");
    let output = temp.child("old-patched.zip");

    let events = parse_json_lines(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--format",
            "zip",
            "--default-patch-basis",
            "previous",
            "--emit-weave",
            weave.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    ));
    let apply_json = events
        .iter()
        .find(|event| event["command"] == "patch-apply" && event["status"] == "succeeded")
        .expect("successful patch-apply event");
    assert_patch_envelope(apply_json, "patch-apply", "BPS", "succeeded");
    assert!(output.path().is_file());

    let emitted: Value = serde_json::from_slice(&fs::read(weave.path()).expect("weave bytes"))
        .expect("valid emitted weave");
    assert_eq!(emitted["patchBasis"], "previous");
    assert_eq!(emitted["output"]["name"], "old-patched.zip");
}

#[test]
fn patch_apply_emit_weave_records_appended_output_extension() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let weave = temp.child("rom-weaver-weave.json");
    let requested_output = temp.child("custom-output");

    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            requested_output.path().to_str().expect("path"),
            "--format",
            "zip",
            "--emit-weave",
            weave.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let emitted: Value = serde_json::from_slice(&fs::read(weave.path()).expect("weave bytes"))
        .expect("valid emitted weave");
    assert_eq!(emitted["output"]["name"], "custom-output.zip");
    assert!(temp.child("custom-output.zip").path().is_file());
}

/// A weave's checks describe raw ROMs. A compressed input or output MUST NOT add its
/// container checksum to the emitted weave.
#[test]
fn patch_apply_emit_weave_replays_when_the_input_or_output_is_an_archive() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let archive = temp.child("game.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            original.path().to_str().expect("path"),
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    for (case, input, output, extra) in [
        ("zip-output", &original, "zip-output.zip", None),
        (
            "zip-input",
            &archive,
            "zip-input.bin",
            Some("--no-compress"),
        ),
    ] {
        let weave = temp.child(format!("{case}.json"));
        let output = temp.child(output);
        let replay = temp.child(format!("{case}-replay.bin"));
        let mut args = vec![
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--emit-weave",
            weave.path().to_str().expect("path"),
            "--json",
        ];
        args.extend(extra);
        let events = String::from_utf8(command_stdout(&args, 0)).expect("UTF-8 report");
        assert!(!events.contains("does not record"), "{case}: {events}");

        let emitted = fs::read_to_string(weave.path()).expect("emitted weave");
        for rom in [b"hello old world", b"hello new world"] {
            let checksum = format!("{:08x}", crc32fast::hash(rom));
            assert!(emitted.contains(&checksum), "{case}: {emitted}");
        }

        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                weave.path().to_str().expect("path"),
                "--output",
                replay.path().to_str().expect("path"),
                "--no-compress",
                "--json",
            ],
            0,
        );
        assert_eq!(
            fs::read(replay.path()).expect("replayed ROM"),
            b"hello new world",
            "{case}"
        );
    }
}

#[test]
fn patch_apply_emit_weave_records_the_output_header_and_names_what_it_cannot_record() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let weave = temp.child("recipe.json");
    let output = temp.child("out.bin");
    let events = String::from_utf8(command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--output-header",
            "keep",
            "--n64-byte-order",
            "keep",
            "--ignore-checksum-validation",
            "--emit-weave",
            weave.path().to_str().expect("path"),
            "--json",
        ],
        0,
    ))
    .expect("UTF-8 report");
    assert!(
        events.contains("does not record --n64-byte-order, --ignore-checksum-validation;"),
        "{events}"
    );
    let emitted: Value = serde_json::from_slice(&fs::read(weave.path()).expect("weave bytes"))
        .expect("valid emitted weave");
    assert_eq!(emitted["output"]["header"], "keep");
}

#[test]
fn patch_apply_rejects_invalid_codec_before_patching() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let output = temp.child("invalid-codec.zip");

    let apply_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--format",
            "zip",
            "--codec",
            "not-a-codec",
            "--jsonl",
        ],
        2,
    ));
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["status"], "failed");
    assert_eq!(apply_json["stage"], "validate");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("failure label")
            .contains("unsupported zip codec")
    );
    assert!(!output.path().exists());
}

#[cfg(unix)]
#[test]
fn patch_apply_compression_failure_keeps_error_kind_in_contextual_label() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let output = temp.child("blocked.zip");
    // A dangling link passes the up-front output checks but cannot be created.
    std::os::unix::fs::symlink("missing-dir/out.zip", output.path())
        .expect("block output path with a dangling link");

    let apply_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--format",
            "zip",
            "--force",
            "--jsonl",
        ],
        1,
    ));

    assert_eq!(apply_json["status"], "failed");
    assert_eq!(apply_json["stage"], "compress");
    assert_eq!(apply_json["error_kind"], "io");
    let label = apply_json["label"].as_str().expect("failure label");
    assert!(label.contains("patch output compression failed"), "{label}");
    assert!(label.contains("i/o error:"), "{label}");
    assert!(!temp.child("missing-dir").path().exists());
}

#[test]
fn patch_apply_rejects_invalid_chd_codec_combination_before_patching() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let output = temp.child("invalid-codec.chd");

    let apply_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--format",
            "chd",
            "--codec",
            "zstd,avhuff",
            "--jsonl",
        ],
        2,
    ));
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["status"], "failed");
    assert_eq!(apply_json["stage"], "validate");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("failure label")
            .contains("avhuff` must be the first codec")
    );
    assert!(!output.path().exists());
}

#[test]
fn patch_apply_rejects_unknown_or_ambiguous_output_extensions() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);

    for (name, expected) in [
        ("patched.unknown", "neither a registered container"),
        (
            "patched.bin",
            "ambiguous between a raw ROM and a disc image",
        ),
    ] {
        let output = temp.child(name);
        let apply_json = parse_single_json_line(&command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                original.path().to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--output",
                output.path().to_str().expect("path"),
                "--jsonl",
            ],
            2,
        ));
        assert_eq!(apply_json["command"], "patch-apply");
        assert_eq!(apply_json["status"], "failed");
        assert!(
            apply_json["label"]
                .as_str()
                .expect("label")
                .contains(expected),
            "{}",
            apply_json["label"]
        );
        assert!(!output.path().exists());
    }
}

#[test]
fn patch_apply_accepts_raw_and_compression_flag_aliases() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let raw_output = temp.child("aliased.raw");
    let compressed_base = temp.child("aliased-container");

    let raw_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            raw_output.path().to_str().expect("path"),
            "--raw",
            "--jsonl",
        ],
        0,
    ));
    assert_patch_envelope(&raw_json, "patch-apply", "BPS", "succeeded");
    assert_eq!(
        fs::read(raw_output.path()).expect("raw output"),
        fs::read(temp.child("new.bin").path()).expect("modified")
    );

    let compressed_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            compressed_base.path().to_str().expect("path"),
            "--format",
            "zip",
            "--codec",
            "deflate",
            "--level",
            "high",
            "--jsonl",
        ],
        0,
    ));
    assert_patch_envelope(&compressed_json, "patch-apply", "BPS", "succeeded");
    assert!(temp.child("aliased-container.zip").path().exists());

    let inferred_compressed_json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--format",
            "zip",
            "--jsonl",
        ],
        0,
    ));
    assert_patch_envelope(&inferred_compressed_json, "patch-apply", "BPS", "succeeded");
    assert!(temp.child("old-patched.zip").path().exists());
}

fn make_bps_patch_fixture(
    temp: &assert_fs::TempDir,
) -> (assert_fs::fixture::ChildPath, assert_fs::fixture::ChildPath) {
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    (original, patch)
}

#[test]
fn patch_apply_rejects_extensionless_output_without_format() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let output_base = temp.child("patched-output");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output_base.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );
    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["status"], "failed");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("output has no file extension"));
    assert!(label.contains("--no-compress"));
}

#[test]
fn patch_apply_compress_format_overrides_mismatched_extension_with_warning() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    // Name the output `.zip` but force 7z: the flag wins, the file keeps its exact name, and the
    // mismatch is warned about.
    let output_base = temp.child("patched.zip");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output_base.path().to_str().expect("path"),
            "--compress-format",
            "7z",
            "--jsonl",
        ],
        0,
    );
    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["status"], "succeeded");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("patch output compressed as 7z"));
    assert!(label.contains("warning"));
    assert!(label.contains("does not match"));
    // Output keeps the exact requested name; no extension is appended.
    assert!(output_base.path().exists());
    assert!(!temp.child("patched.zip.7z").path().exists());
}

#[test]
fn patch_apply_rejects_extract_only_output_extension() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let output_base = temp.child("patched.wia");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output_base.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );
    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["status"], "failed");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("extract-only")
    );
}

#[test]
fn patch_apply_accepts_explicit_compress_format_and_codec() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let output_base = temp.child("patched");

    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output_base.path().to_str().expect("path"),
            "--compress-format",
            "zip",
            "--compress-codec",
            "deflate",
            "--compress-level",
            "very-high",
            "--jsonl",
        ],
        0,
    );
    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    let apply_label = apply_json["label"].as_str().expect("label");
    assert!(apply_label.contains("patch output compressed as zip"));
    assert!(apply_label.contains("codec=deflate"));
    assert!(apply_label.contains("explicit format=zip"));

    let compressed_path = temp.child("patched.zip");
    assert!(compressed_path.path().exists());
    assert!(!output_base.path().exists());
}

#[test]
fn patch_apply_rejects_no_compress_with_compress_flags() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let output = temp.child("output.bin");

    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--compress-format",
            "zip",
            "--jsonl",
        ],
        2,
    );
    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["status"], "failed");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("--no-compress cannot be combined with --compress-format")
    );
}

#[test]
fn patch_apply_applies_multiple_patches_in_order() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let intermediate = temp.child("intermediate.bin");
    let expected = temp.child("expected.bin");
    let first_patch = temp.child("update-step-1.bps");
    let second_patch = temp.child("update-step-2.ips");
    let output = temp.child("output.bin");

    fs::write(input.path(), b"abcabcabcabc").expect("fixture");
    fs::write(intermediate.path(), b"abcabcZZabcabc").expect("fixture");
    fs::write(expected.path(), b"abcabcYYabcabc").expect("fixture");
    fs::write(first_patch.path(), SIMPLE_BPS_PATCH).expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            intermediate.path().to_str().expect("path"),
            "--modified",
            expected.path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            second_patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let events = parse_json_lines(&apply_output);
    assert_running_percent_event_in_range(&events, "patch-apply", "BPS", 0.0, 50.1);
    assert!(events.iter().any(|event| {
        event["command"] == "patch-apply"
            && event["status"] == "running"
            && event["stage"] == "apply"
            && event["format"] == "IPS"
            && event["percent"].is_null()
    }));
    let json = events.last().expect("json line");
    assert_patch_envelope(json, "patch-apply", "IPS", "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("applied 2 patches sequentially")
    );
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(expected.path()).expect("expected")
    );
}

#[test]
fn patch_apply_succeeds_for_valid_ips32_patch() {
    let temp = setup_temp_dir();
    write_sparse_bytes(
        temp.child("input.bin").path(),
        0x0100_0002,
        0x0100_0000,
        b"ab",
    );
    fs::write(
        temp.child("update.ips32").path(),
        build_ips32_patch(vec![TestIpsRecord::Literal {
            offset: 0x0100_0001,
            data: b"Z".to_vec(),
        }]),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips32").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["format"], "IPS32");
    assert_eq!(json["requested_threads"], 8);
    assert_eq!(json["effective_threads"], 8);
    assert_eq!(json["used_parallelism"], true);
    assert_eq!(json["status"], "succeeded");

    let output_bytes = fs::read(temp.child("output.bin").path()).expect("output");
    assert_eq!(output_bytes.len(), 0x0100_0002);
    assert_eq!(output_bytes[0x0100_0000], b'a');
    assert_eq!(output_bytes[0x0100_0001], b'Z');
}

#[test]
fn patch_apply_succeeds_for_ips32_patch_with_ips_extension() {
    let temp = setup_temp_dir();
    write_sparse_bytes(
        temp.child("input.bin").path(),
        0x0100_0002,
        0x0100_0000,
        b"ab",
    );
    fs::write(
        temp.child("update.ips").path(),
        build_ips32_patch(vec![TestIpsRecord::Literal {
            offset: 0x0100_0001,
            data: b"Z".to_vec(),
        }]),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-apply", "IPS32", "succeeded");

    let output_bytes = fs::read(temp.child("output.bin").path()).expect("output");
    assert_eq!(output_bytes.len(), 0x0100_0002);
    assert_eq!(output_bytes[0x0100_0000], b'a');
    assert_eq!(output_bytes[0x0100_0001], b'Z');
}

/// Every creatable format that accepts identical inputs writes its patch and exits 0 with one
/// CLI-level warning. PAT is left out because it rejects identical inputs outright, and DLDI
/// because it needs a patchable DLDI section.
#[test]
fn patch_create_warns_once_for_identical_inputs_in_every_format() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let identical = temp.child("same.bin");
    let different = temp.child("new.bin");
    let original_bytes = b"unchanged-input".repeat(1024);
    let mut different_bytes = original_bytes.clone();
    different_bytes[100] ^= 0xff;
    fs::write(original.path(), &original_bytes).expect("fixture");
    fs::write(identical.path(), &original_bytes).expect("fixture");
    fs::write(different.path(), &different_bytes).expect("fixture");

    let identical_warnings = |format: &str, modified: &Path| -> Vec<String> {
        let patch = temp.child(format!(
            "output-{format}-{}.patch",
            modified
                .file_stem()
                .and_then(|stem| stem.to_str())
                .expect("stem")
        ));
        let output = command_stdout(
            &[
                "patch",
                "create",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                modified.to_str().expect("path"),
                "--format",
                format,
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );
        let json = parse_single_json_line(&output);
        assert_eq!(json["command"], "patch-create", "{format}");
        assert_eq!(json["status"], "succeeded", "{format}");
        assert!(patch.path().exists(), "{format}: patch was not written");
        json["details"]["warnings"]
            .as_array()
            .map(|warnings| warnings.iter().filter_map(Value::as_str))
            .into_iter()
            .flatten()
            .filter(|warning| warning.contains("identical"))
            .map(str::to_owned)
            .collect()
    };

    for format in [
        "ips", "ips32", "ebp", "solid", "bps", "ups", "vcdiff", "xdelta", "gdiff", "aps", "apsgba",
        "rup", "ppf", "bdf", "mod", "dps",
    ] {
        assert_eq!(
            identical_warnings(format, identical.path()),
            ["Original and Modified are identical; the patch will not change the output"],
            "{format}"
        );
    }
    for format in ["ips", "bps", "xdelta", "ppf"] {
        assert_eq!(
            identical_warnings(format, different.path()),
            Vec::<String>::new(),
            "{format}: differing inputs must not warn"
        );
    }
}

#[test]
fn patch_create_candidates_default_to_bps_for_small_inputs() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-create", "bps", "succeeded");
    let candidates = &json["details"]["patch_create_format_candidates"];
    assert_eq!(candidates["default"], "bps");
    let formats = candidates["formats"].as_array().expect("formats array");
    assert_eq!(
        formats
            .iter()
            .map(|value| value.as_str().expect("format"))
            .collect::<Vec<_>>(),
        vec![
            "bps", "xdelta", "aps", "bdf", "ebp", "ips", "ppf", "rup", "ups",
        ]
    );
    assert_eq!(candidates["source_values"]["original"]["size"], 15);
    assert_eq!(candidates["source_values"]["modified"]["size"], 15);
}

#[test]
fn patch_create_candidates_exclude_pmsr_for_shrinking_valid_source() {
    let temp = setup_temp_dir();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("update.pmsr");
    let applied = temp.child("applied.bin");
    let original_size = 41_943_040;
    let mut bytes = vec![0_u8; original_size];
    bytes[original_size - 4..].copy_from_slice(&[0xac, 0xd5, 0xd4, 0xef]);
    assert_eq!(crc32fast::hash(&bytes), 0xa7f5_cd7e);
    fs::write(original.path(), &bytes).expect("valid synthetic PMSR source");
    bytes[123] = 1;
    bytes.push(0);
    let home = temp.path().to_str().expect("home path");
    let run = |args: &[&str]| {
        parse_single_json_line(&command_stdout_with_env(
            args,
            &[
                ("HOME", home),
                ("XDG_CONFIG_HOME", home),
                ("XDG_CACHE_HOME", home),
                ("XDG_STATE_HOME", home),
            ],
            0,
        ))
    };

    for modified_size in [original_size - 1, original_size + 1, original_size] {
        fs::write(modified.path(), &bytes[..modified_size]).expect("modified fixture");
        let plan = run(&[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ]);
        let formats = plan["details"]["patch_create_format_candidates"]["formats"]
            .as_array()
            .expect("candidate formats");
        assert_eq!(
            formats.iter().any(|format| format == "pmsr"),
            modified_size >= original_size,
            "PMSR candidates must respect target size: {modified_size}: {plan}"
        );
    }

    let created = run(&[
        "patch",
        "create",
        "--original",
        original.path().to_str().expect("path"),
        "--modified",
        modified.path().to_str().expect("path"),
        "--format",
        "pmsr",
        "--output",
        patch.path().to_str().expect("path"),
        "--jsonl",
    ]);
    assert_eq!(created["status"], "succeeded");
    let result = run(&[
        "patch",
        "apply",
        "--input",
        original.path().to_str().expect("path"),
        "--patch",
        patch.path().to_str().expect("path"),
        "--output",
        applied.path().to_str().expect("path"),
        "--no-compress",
        "--jsonl",
    ]);
    assert_eq!(result["status"], "succeeded");
    assert_eq!(
        fs::read(applied.path()).expect("applied bytes"),
        bytes[..original_size]
    );
}

#[test]
fn patch_create_candidates_drop_formats_that_cannot_shrink_the_output() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    fs::write(original.path(), b"hello old world, longer").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    let formats = json["details"]["patch_create_format_candidates"]["formats"]
        .as_array()
        .expect("formats array")
        .iter()
        .map(|value| value.as_str().expect("format"))
        .collect::<Vec<_>>();
    assert_eq!(
        formats,
        vec!["bps", "xdelta", "aps", "bdf", "ips", "rup", "ups"]
    );
}

#[test]
fn patch_create_candidates_do_not_infer_shrink_from_compressed_file_sizes() {
    for (original_name, modified_name) in [
        ("old.zip", "new.7z"),
        ("old.zip", "new.bin"),
        ("old.bin", "new.7z"),
        ("old.chd", "new.bin"),
        ("old.bin", "new.rvz"),
    ] {
        let temp = setup_temp_dir();
        let original = temp.child(original_name);
        let modified = temp.child(modified_name);
        fs::write(original.path(), [0; 128]).expect("fixture");
        fs::write(modified.path(), [1; 64]).expect("fixture");

        let home = temp.path().to_str().expect("home path");
        let output = command_stdout_with_env(
            &[
                "patch",
                "create",
                "--plan",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--jsonl",
            ],
            &[
                ("HOME", home),
                ("XDG_CONFIG_HOME", home),
                ("XDG_CACHE_HOME", home),
                ("XDG_STATE_HOME", home),
            ],
            0,
        );
        let json = parse_single_json_line(&output);
        let candidates = &json["details"]["patch_create_format_candidates"];
        assert_eq!(candidates["source_values"]["original"]["size"], 128);
        assert_eq!(candidates["source_values"]["modified"]["size"], 64);
        let formats = candidates["formats"].as_array().expect("formats array");
        for format in ["ebp", "ppf"] {
            assert!(
                formats.iter().any(|value| value == format),
                "{original_name} -> {modified_name} lost {format}: {json}"
            );
        }
    }
}

#[test]
fn patch_create_rejects_formats_that_cannot_shrink_before_writing_output() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    fs::write(original.path(), b"hello old world, longer").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    for format in ["ebp", "ips32", "pmsr", "mod", "ppf"] {
        let patch = temp.child(format!("new.{format}"));
        let output = command_stdout(
            &[
                "patch",
                "create",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--output",
                patch.path().to_str().expect("path"),
                "--format",
                format,
                "--jsonl",
            ],
            1,
        );
        let json = parse_single_json_line(&output);
        assert_eq!(json["status"], "failed", "{format}");
        assert!(
            json["label"]
                .as_str()
                .expect("label")
                .contains("cannot shrink the output"),
            "{format}: {json}"
        );
        assert!(!patch.path().exists(), "{format} left an output file");
    }
}

#[test]
fn patch_create_candidates_default_to_xdelta_for_special_compression_inputs() {
    let temp = setup_temp_dir();
    let original = temp.child("old.chd");
    let modified = temp.child("new.bin");
    fs::write(original.path(), b"compressed disc").expect("fixture");
    fs::write(modified.path(), b"raw disc").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "xdelta");
    assert_eq!(json["status"], "succeeded");
    let candidates = &json["details"]["patch_create_format_candidates"];
    assert_eq!(candidates["default"], "xdelta");
    assert_eq!(
        candidates["source_values"]["original"]["special_compression"],
        true
    );
    assert_eq!(
        candidates["source_values"]["modified"]["special_compression"],
        false
    );
}

#[test]
fn patch_create_candidates_default_to_xdelta_for_archives_above_64_mib() {
    let temp = setup_temp_dir();
    let original = temp.child("old.zip");
    let modified = temp.child("new.bin");
    let len = 64 * 1024 * 1024 + 1;
    write_sparse_bytes(original.path(), len, 0, &[0]);
    fs::write(modified.path(), b"raw rom").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "xdelta");
    assert_eq!(json["status"], "succeeded");
    let candidates = &json["details"]["patch_create_format_candidates"];
    assert_eq!(candidates["default"], "xdelta");
    assert_eq!(
        candidates["limits"]["archive_default_size_bytes"],
        64 * 1024 * 1024
    );
    assert_eq!(candidates["source_values"]["original"]["archive"], true);
    assert_eq!(candidates["source_values"]["original"]["size"], len);
}

#[test]
fn patch_create_candidates_default_to_xdelta_from_128_mib() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let len = 128 * 1024 * 1024;
    write_sparse_bytes(original.path(), len, 0, &[0]);
    write_sparse_bytes(modified.path(), len, 0, &[1]);

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "xdelta");
    assert_eq!(json["status"], "succeeded");
    let candidates = &json["details"]["patch_create_format_candidates"];
    assert_eq!(candidates["default"], "xdelta");
    assert_eq!(
        candidates["formats"]
            .as_array()
            .expect("formats array")
            .iter()
            .map(|value| value.as_str().expect("format"))
            .collect::<Vec<_>>(),
        vec!["xdelta", "aps", "bdf", "ppf", "rup", "ups"],
        "two 128 MiB files exceed the BPS combined size cap"
    );
}

#[test]
fn patch_create_candidates_offer_bps_for_a_pair_inside_the_combined_size_cap() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let len = 100 * 1024 * 1024;
    write_sparse_bytes(original.path(), len, 0, &[0]);
    write_sparse_bytes(modified.path(), len, 0, &[1]);

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    let candidates = &json["details"]["patch_create_format_candidates"];
    assert_eq!(candidates["default"], "bps");
    assert!(
        candidates["formats"]
            .as_array()
            .expect("formats array")
            .iter()
            .any(|value| value == "bps")
    );
}

#[test]
fn patch_create_rejects_bps_beyond_the_combined_size_cap_before_reading_inputs() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("output.bps");
    let len = 128 * 1024 * 1024;
    write_sparse_bytes(original.path(), len, 0, &[0]);
    write_sparse_bytes(modified.path(), len, 0, &[1]);

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["format"], "BPS");
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("at most 214748364 bytes"), "{label}");
    assert!(label.contains("use xdelta"), "{label}");
    assert!(!patch.path().exists());
}

#[test]
fn patch_create_rejects_bps_beyond_the_size_cap_before_applying_cheat_codes() {
    let temp = setup_temp_dir();
    let original = temp.child("old.nes");
    let patch = temp.child("output.bps");
    // The cheat-patched ROM keeps the original's length, so 110 MiB twice exceeds the cap. The code is
    // invalid on purpose: an early size check reports the cap, while reading the ROM first would
    // report the bad code.
    write_sparse_bytes(
        original.path(),
        110 * 1024 * 1024,
        0,
        b"NES\x1a\x01\x01\x00\x00",
    );

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--code",
            "NOT-A-CODE",
            "--code-system",
            "nes",
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("at most 214748364 bytes"), "{label}");
    assert!(label.contains("use xdelta"), "{label}");
    assert!(!patch.path().exists());
}

#[test]
fn patch_create_candidates_default_to_xdelta_above_256_mib_while_allowing_ppf() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let len = 256 * 1024 * 1024 + 1;
    write_sparse_bytes(original.path(), len, 0, &[0]);
    write_sparse_bytes(modified.path(), len, 0, &[1]);

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--plan",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "xdelta");
    assert_eq!(json["status"], "succeeded");
    let candidates = &json["details"]["patch_create_format_candidates"];
    assert_eq!(candidates["default"], "xdelta");
    assert_eq!(
        candidates["formats"]
            .as_array()
            .expect("formats array")
            .iter()
            .map(|value| value.as_str().expect("format"))
            .collect::<Vec<_>>(),
        vec!["xdelta", "ppf"]
    );
    assert_eq!(
        candidates["limits"]["legacy_size_limit_bytes"],
        256 * 1024 * 1024
    );
    assert_eq!(
        candidates["limits"]["bps_max_combined_input_bytes"],
        214_748_364
    );
}

#[test]
fn patch_create_allows_ppf_above_256_mib_when_requested() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("output.ppf");
    let len = 256 * 1024 * 1024 + 1;
    write_sparse_bytes(original.path(), len, len - 1, &[0]);
    write_sparse_bytes(modified.path(), len, len - 1, &[1]);

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "ppf",
            "--output",
            patch.path().to_str().expect("path"),
            "--threads",
            "1",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "PPF");
    assert_eq!(json["status"], "succeeded");
    assert!(fs::read(patch.path()).expect("patch").starts_with(b"PPF30"));
}

#[test]
fn patch_create_rejects_non_xdelta_ppf_formats_above_256_mib() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("output.bps");
    let len = 256 * 1024 * 1024 + 1;
    write_sparse_bytes(original.path(), len, 0, &[0]);
    write_sparse_bytes(modified.path(), len, 0, &[1]);

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "BPS");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("above 268.44 MB")
    );
}

#[test]
fn patch_create_rejects_classic_ips_at_size_limit_even_when_validation_ignored() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("output.ips");
    let len = 0x0100_0001;
    write_sparse_bytes(original.path(), len, 0, &[0]);
    write_sparse_bytes(modified.path(), len, 0, &[0x5A]);

    let strict_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let strict_json = parse_single_json_line(&strict_output);
    assert_eq!(strict_json["command"], "patch-create");
    assert_eq!(strict_json["format"], "IPS");
    assert_eq!(strict_json["status"], "failed");
    assert!(
        strict_json["label"]
            .as_str()
            .expect("label")
            .contains("at or above 16.78 MB")
    );

    let ignored_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            patch.path().to_str().expect("path"),
            "--ignore-checksum-validation",
            "--jsonl",
        ],
        1,
    );

    let ignored_json = parse_single_json_line(&ignored_output);
    assert_eq!(ignored_json["command"], "patch-create");
    assert_eq!(ignored_json["format"], "IPS");
    assert_eq!(ignored_json["status"], "failed");
    assert!(
        ignored_json["label"]
            .as_str()
            .expect("label")
            .contains("at or above 16.78 MB")
    );
}

#[test]
fn patch_create_reports_pds_as_explicitly_unsupported() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    fs::write(original.path(), b"abcdefgh").expect("fixture");
    fs::write(modified.path(), b"a1XYZf!!!").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "pds",
            "--output",
            temp.child("output.pds").path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-create", "pds", "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("explicitly not supported")
    );
}

#[test]
fn patch_create_writes_ips32_past_the_24_bit_ips_offset_limit() {
    // IPS32's 32-bit offsets reach bytes that 24-bit IPS records cannot address.
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("output.ips32");
    let output = temp.child("output.bin");
    write_sparse_bytes(original.path(), 0x0100_0002, 0x0100_0000, b"ab");
    write_sparse_bytes(modified.path(), 0x0100_0002, 0x0100_0000, b"aZ");
    let original_s = original.path().to_str().expect("path");
    let patch_s = patch.path().to_str().expect("path");

    let create = run_single_json_event(
        &[
            "patch",
            "create",
            "--original",
            original_s,
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "ips32",
            "--output",
            patch_s,
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&create, "patch-create", "IPS32", "succeeded");

    let apply = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            original_s,
            "--patch",
            patch_s,
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&apply, "patch-apply", "IPS32", "succeeded");
    assert!(
        fs::read(output.path()).expect("output") == fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_supports_patch_header_strip_with_output_modes() {
    let temp = setup_temp_dir();
    let base = b"abcdefgh".to_vec();
    let headered = with_header(&base);
    fs::write(temp.child("input.bin").path(), &headered).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: b"Z".to_vec(),
            }],
            Some(base.len() as u32),
        ),
    )
    .expect("fixture");

    let stripped_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output-stripped.bin")
                .path()
                .to_str()
                .expect("path"),
            "--patch-header",
            "strip",
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let stripped_json = parse_single_json_line(&stripped_output);
    assert_eq!(stripped_json["command"], "patch-apply");
    assert_eq!(stripped_json["family"], "patch");
    assert_eq!(stripped_json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-stripped.bin").path()).expect("output"),
        b"Zbcdefgh".to_vec()
    );

    let headered_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output-headered.bin")
                .path()
                .to_str()
                .expect("path"),
            "--patch-header",
            "strip",
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let headered_json = parse_single_json_line(&headered_output);
    assert_eq!(headered_json["command"], "patch-apply");
    assert_eq!(headered_json["family"], "patch");
    assert_eq!(headered_json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-headered.bin").path()).expect("output"),
        with_header(b"Zbcdefgh")
    );
}

#[test]
fn patch_apply_supports_nes_patch_header_strip_with_output_modes() {
    let temp = setup_temp_dir();
    let base = b"abcdefgh".to_vec();
    let headered = with_nes_header(&base);
    fs::write(temp.child("input.nes").path(), &headered).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: b"Z".to_vec(),
            }],
            Some(base.len() as u32),
        ),
    )
    .expect("fixture");

    let stripped_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output-stripped.nes")
                .path()
                .to_str()
                .expect("path"),
            "--patch-header",
            "strip",
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let stripped_json = parse_single_json_line(&stripped_output);
    assert_eq!(stripped_json["command"], "patch-apply");
    assert_eq!(stripped_json["family"], "patch");
    assert_eq!(stripped_json["status"], "succeeded");
    assert!(
        stripped_json["label"]
            .as_str()
            .expect("label")
            .contains("input header stripped (16 bytes, No-Intro_NES.xml)")
    );
    assert_eq!(
        fs::read(temp.child("output-stripped.nes").path()).expect("output"),
        b"Zbcdefgh".to_vec()
    );

    let headered_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output-headered.nes")
                .path()
                .to_str()
                .expect("path"),
            "--patch-header",
            "strip",
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let headered_json = parse_single_json_line(&headered_output);
    assert_eq!(headered_json["command"], "patch-apply");
    assert_eq!(headered_json["family"], "patch");
    assert_eq!(headered_json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-headered.nes").path()).expect("output"),
        with_nes_header(b"Zbcdefgh")
    );
}

#[test]
fn patch_apply_patch_header_strip_readds_nes_header_via_output_auto() {
    let temp = setup_temp_dir();
    let base = b"abcdefgh".to_vec();
    fs::write(temp.child("input.nes").path(), with_nes_header(&base)).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: b"Z".to_vec(),
            }],
            Some(base.len() as u32),
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output-remove.nes")
                .path()
                .to_str()
                .expect("path"),
            "--patch-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["status"], "succeeded");
    // `--patch-header strip` patches the headerless bytes; the default output-header
    // auto re-adds the emulator-required iNES header.
    assert_eq!(
        fs::read(temp.child("output-remove.nes").path()).expect("output"),
        with_nes_header(b"Zbcdefgh")
    );
}

#[test]
fn patch_apply_positional_patch_header_binds_to_preceding_patch() {
    let temp = setup_temp_dir();
    let base = b"hello old world".to_vec();
    let headered = with_nes_header(&base);
    fs::write(temp.child("input.nes").path(), &headered).expect("fixture");
    // `headered.ips` targets the HEADERED layout (offset 16 = payload byte 0);
    // `headerless.ips` targets the stripped layout (offset 1 = payload byte 1).
    fs::write(
        temp.child("headered.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 16,
                data: b"A".to_vec(),
            }],
            Some(headered.len() as u32),
        ),
    )
    .expect("fixture");
    fs::write(
        temp.child("headerless-first.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: b"A".to_vec(),
            }],
            Some(base.len() as u32),
        ),
    )
    .expect("fixture");
    fs::write(
        temp.child("headerless-second.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 1,
                data: b"B".to_vec(),
            }],
            Some(base.len() as u32),
        ),
    )
    .expect("fixture");
    let expected = with_nes_header(b"ABllo old world");

    // `--patch a --patch b --patch-header strip`: the occurrence binds to the
    // SECOND patch only - the first applies to the headered bytes, the header is
    // stripped between the steps, and output auto re-adds the iNES header.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("headered.ips").path().to_str().expect("path"),
            "--patch",
            temp.child("headerless-second.ips")
                .path()
                .to_str()
                .expect("path"),
            "--patch-header",
            "strip",
            "--output",
            temp.child("output-second.nes")
                .path()
                .to_str()
                .expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-second.nes").path()).expect("output"),
        expected
    );

    // `--patch a --patch-header strip --patch b`: the occurrence binds to the
    // first patch and CARRIES FORWARD to the second - both apply headerless.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("headerless-first.ips")
                .path()
                .to_str()
                .expect("path"),
            "--patch-header",
            "strip",
            "--patch",
            temp.child("headerless-second.ips")
                .path()
                .to_str()
                .expect("path"),
            "--output",
            temp.child("output-carry.nes")
                .path()
                .to_str()
                .expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-carry.nes").path()).expect("output"),
        expected
    );
}

/// `weave` and `patch weave` are aliases of `patch apply`. Top-level `weave`
/// nests the apply args one level shallower, so cover the positional
/// `--patch-header` alignment (which reads raw argv matches) on both spellings.
#[test]
fn weave_aliases_match_patch_apply() {
    let temp = setup_temp_dir();
    let base = b"hello old world".to_vec();
    let headered = with_nes_header(&base);
    fs::write(temp.child("input.nes").path(), &headered).expect("fixture");
    fs::write(
        temp.child("headered.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 16,
                data: b"A".to_vec(),
            }],
            Some(headered.len() as u32),
        ),
    )
    .expect("fixture");
    fs::write(
        temp.child("headerless-second.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 1,
                data: b"B".to_vec(),
            }],
            Some(base.len() as u32),
        ),
    )
    .expect("fixture");
    let expected = with_nes_header(b"ABllo old world");

    let input = temp.child("input.nes");
    let input = input.path().to_str().expect("path").to_string();
    let headered = temp.child("headered.ips");
    let headered = headered.path().to_str().expect("path").to_string();
    let second = temp.child("headerless-second.ips");
    let second = second.path().to_str().expect("path").to_string();

    for (index, spelling) in [vec!["weave"], vec!["patch", "weave"]].iter().enumerate() {
        let output_name = format!("output-weave-{index}.nes");
        let output_child = temp.child(&output_name);
        let output_path = output_child.path().to_str().expect("path").to_string();
        let mut args = spelling.clone();
        args.extend_from_slice(&[
            "--input",
            &input,
            "--patch",
            &headered,
            "--patch",
            &second,
            // Binds to the SECOND patch only - same argv-order semantics as apply.
            "--patch-header",
            "strip",
            "--output",
            &output_path,
            "--no-compress",
            "--jsonl",
        ]);

        let output = command_stdout(&args, 0);
        let json = parse_single_json_line(&output);
        // The alias normalizes to the canonical command before dispatch.
        assert_eq!(json["command"], "patch-apply");
        assert_eq!(json["status"], "succeeded");
        assert_eq!(
            fs::read(temp.child(&output_name).path()).expect("output"),
            expected
        );
    }
}

#[test]
fn patch_apply_auto_header_strips_when_patch_targets_headerless_bytes() {
    let temp = setup_temp_dir();
    let base = b"hello old world".to_vec();
    let modified = temp.child("new.bin");
    fs::write(temp.child("base.bin").path(), &base).expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");
    // BPS authored against the HEADERLESS bytes embeds their crc32 as the required
    // source checksum - the evidence default-auto strips on.
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.bin").path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            temp.child("update.bps").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    fs::write(temp.child("input.nes").path(), with_nes_header(&base)).expect("fixture");

    // No header flags at all: `auto` is the default.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output.nes").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("input header stripped (16 bytes, No-Intro_NES.xml)")
    );
    // The header is re-added after apply, so the output stays a playable .nes.
    assert_eq!(
        fs::read(temp.child("output.nes").path()).expect("output"),
        with_nes_header(b"hello new world")
    );
}

#[test]
fn patch_apply_auto_n64_byte_order_matches_patch_and_restores_input_order() {
    let temp = setup_temp_dir();
    let z64 = [
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let mut modified_z64 = z64;
    modified_z64[12..].copy_from_slice(&[0xde, 0xad, 0xbe, 0xef]);
    fs::write(temp.child("original.z64").path(), z64).expect("fixture");
    fs::write(temp.child("modified.z64").path(), modified_z64).expect("fixture");
    fs::write(temp.child("input.v64").path(), byte_swap_pairs(&z64)).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("original.z64").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.z64").path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            temp.child("update.bps").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let validate = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            temp.child("input.v64").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(parse_single_json_line(&validate)["status"], "succeeded");

    let auto = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.v64").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let auto_json = parse_single_json_line(&auto);
    assert_eq!(auto_json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output.v64").path()).expect("output"),
        byte_swap_pairs(&modified_z64)
    );

    let keep = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.v64").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--n64-byte-order",
            "keep",
            "--output",
            temp.child("keep.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    assert_eq!(parse_single_json_line(&keep)["status"], "failed");
}

#[test]
fn patch_apply_multi_patch_n64_inference_uses_converted_base() {
    let temp = setup_temp_dir();
    let base_z64 = vec![
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let input = temp.child("base.v64");
    fs::write(input.path(), byte_swap_pairs(&base_z64)).expect("fixture");

    let mut first_target = base_z64.clone();
    first_target[8] ^= 0x31;
    let first_target_path = temp.child("first-target.z64");
    fs::write(first_target_path.path(), &first_target).expect("fixture");
    let first_patch = temp.child("first.bps");
    let base_z64_path = temp.child("base.z64");
    fs::write(base_z64_path.path(), &base_z64).expect("fixture");
    create_bps_patch(
        base_z64_path.path(),
        first_target_path.path(),
        first_patch.path(),
    );

    let mut second_target = base_z64.clone();
    second_target[12] ^= 0x62;
    let second_target_path = temp.child("second-target.z64");
    fs::write(second_target_path.path(), &second_target).expect("fixture");
    let second_patch = temp.child("second.bps");
    create_bps_patch(
        base_z64_path.path(),
        second_target_path.path(),
        second_patch.path(),
    );

    let output = temp.child("output.v64");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "BPS", "succeeded");
    let mut expected = base_z64;
    expected[8] ^= 0x31;
    expected[12] ^= 0x62;
    assert_eq!(
        fs::read(output.path()).expect("output"),
        byte_swap_pairs(&expected)
    );
}

#[test]
fn patch_validate_and_apply_later_base_step_match_third_n64_order() {
    let temp = setup_temp_dir();
    let base_z64 = vec![
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let input = temp.child("base.z64");
    fs::write(input.path(), &base_z64).expect("fixture");

    let first_base = temp.child("base.v64");
    fs::write(first_base.path(), byte_swap_pairs(&base_z64)).expect("fixture");
    let mut first_target_z64 = base_z64.clone();
    first_target_z64[8] ^= 0x31;
    let first_target = temp.child("first-target.v64");
    fs::write(first_target.path(), byte_swap_pairs(&first_target_z64)).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(first_base.path(), first_target.path(), first_patch.path());

    let second_base = temp.child("base.n64");
    fs::write(second_base.path(), reverse_n64_words(&base_z64)).expect("fixture");
    let mut second_target_z64 = base_z64.clone();
    second_target_z64[12] ^= 0x62;
    let second_target = temp.child("second-target.n64");
    fs::write(second_target.path(), reverse_n64_words(&second_target_z64)).expect("fixture");
    let second_patch = temp.child("second.bps");
    create_bps_patch(
        second_base.path(),
        second_target.path(),
        second_patch.path(),
    );

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let per_patch = plan["details"]["patch_validation"]["per_patch"]
        .as_array()
        .expect("per_patch array");
    assert_eq!(per_patch[0]["input_verdict"], "passed", "plan: {plan}");
    assert_eq!(per_patch[0]["matched"]["variant"], "raw", "plan: {plan}");
    assert_eq!(per_patch[1]["input_verdict"], "passed", "plan: {plan}");
    assert_eq!(
        per_patch[1]["matched"]["variant"], "n64-little-endian",
        "plan: {plan}"
    );

    let output = temp.child("output.z64");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "BPS", "succeeded");

    let mut expected = base_z64;
    expected[8] ^= 0x31;
    expected[12] ^= 0x62;
    assert_eq!(fs::read(output.path()).expect("output"), expected);

    let ignored_output = temp.child("output-ignore.z64");
    let ignored = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--output",
            ignored_output.path().to_str().expect("path"),
            "--no-compress",
            "--ignore-checksum-validation",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&ignored, "patch-apply", "BPS", "succeeded");
    assert_eq!(
        fs::read(ignored_output.path()).expect("ignore output"),
        fs::read(output.path()).expect("strict output"),
        "ignore mode must preserve strict mode's inferred N64 representation"
    );
}

#[test]
fn patch_apply_base_step_restores_original_n64_order_after_magic_changes() {
    let temp = setup_temp_dir();
    let base_z64 = vec![
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let input = temp.child("base.z64");
    fs::write(input.path(), &base_z64).expect("fixture");

    let base_v64 = byte_swap_pairs(&base_z64);
    let first_base = temp.child("base.v64");
    fs::write(first_base.path(), &base_v64).expect("fixture");
    let mut first_target_v64 = base_v64;
    first_target_v64[0] ^= 0x55; // Break the magic that later auto-detection relied on.
    let first_target = temp.child("first-target.v64");
    fs::write(first_target.path(), &first_target_v64).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(first_base.path(), first_target.path(), first_patch.path());

    let mut second_target_z64 = base_z64.clone();
    second_target_z64[12] ^= 0x62;
    let second_target = temp.child("second-target.z64");
    fs::write(second_target.path(), &second_target_z64).expect("fixture");
    let second_patch = temp.child("second.bps");
    create_bps_patch(input.path(), second_target.path(), second_patch.path());

    let output = temp.child("output.z64");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "BPS", "succeeded");

    let mut expected = base_z64;
    expected[1] ^= 0x55;
    expected[12] ^= 0x62;
    assert_eq!(fs::read(output.path()).expect("output"), expected);
}

#[test]
fn patch_apply_auto_output_header_drops_snes_copier_header() {
    let temp = setup_temp_dir();
    // 512-byte copier header + 32 KiB payload: SNES copier size rule (len % 1024 == 512).
    let base = vec![0xA5_u8; 32768];
    let mut modified = base.clone();
    modified[0] = b'Z';
    fs::write(temp.child("base.sfc").path(), &base).expect("fixture");
    fs::write(temp.child("modified.sfc").path(), &modified).expect("fixture");
    fs::write(temp.child("input.smc").path(), with_header(&base)).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.sfc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.sfc").path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            temp.child("update.bps").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    // Default auto everywhere: strip proven by the BPS source checksum, and the SNES
    // copier header is junk - the output stays headerless (.sfc convention).
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output-auto.sfc").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-auto.sfc").path()).expect("output"),
        modified
    );

    // Explicit keep re-adds the captured copier header bytes.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output-keep.smc").path().to_str().expect("path"),
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-keep.smc").path()).expect("output"),
        with_header(&modified)
    );
}

#[test]
fn patch_apply_auto_output_header_retains_nsrt_snes_copier_header() {
    let temp = setup_temp_dir();
    // 512-byte NSRT-signed copier header + 32 KiB payload: still matches the SNES
    // copier size rule, but the NSRT signature marks it as real dump metadata.
    let base = vec![0xA5_u8; 32768];
    let mut modified = base.clone();
    modified[0] = b'Z';
    fs::write(temp.child("base.sfc").path(), &base).expect("fixture");
    fs::write(temp.child("modified.sfc").path(), &modified).expect("fixture");
    fs::write(temp.child("input.smc").path(), with_nsrt_header(&base)).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.sfc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.sfc").path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            temp.child("update.bps").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    // Default auto everywhere: strip proven by the BPS source checksum, but the
    // NSRT header comes back on the output - it carries dump metadata, matching
    // the RUP handler's own normalization rules.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output-auto.smc").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-auto.smc").path()).expect("output"),
        with_nsrt_header(&modified)
    );

    // Explicit `--output-header strip` still overrides NSRT retention.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output-strip.sfc")
                .path()
                .to_str()
                .expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output-strip.sfc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_output_header_strip_removes_kept_header() {
    let temp = setup_temp_dir();
    let base = b"abcdefgh".to_vec();
    let headered = with_nes_header(&base);
    fs::write(temp.child("input.nes").path(), &headered).expect("fixture");
    // IPS with no requirements: auto keeps the header for the apply; the explicit
    // output strip then removes it from the patched output.
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 16,
                data: b"Z".to_vec(),
            }],
            Some(headered.len() as u32),
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.nes").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output.nes").path()).expect("output"),
        b"Zbcdefgh".to_vec()
    );
}

#[test]
fn patch_apply_adjusts_smc_extension_for_headerless_output() {
    let temp = setup_temp_dir();
    // 512-byte copier header + 32 KiB payload: SNES copier size rule (len % 1024 == 512).
    let base = vec![0xA5_u8; 32768];
    let mut modified = base.clone();
    modified[0] = b'Z';
    fs::write(temp.child("base.sfc").path(), &base).expect("fixture");
    fs::write(temp.child("modified.sfc").path(), &modified).expect("fixture");
    fs::write(temp.child("input.smc").path(), with_header(&base)).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.sfc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.sfc").path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            temp.child("update.bps").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    // Auto strips (BPS source checksum proof) and auto drops the junk copier
    // header - the requested `.smc` output lands as `.sfc` to match.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output.smc").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("output extension adjusted (.smc -> .sfc) to match headerless output")
    );
    assert!(!temp.child("output.smc").path().exists());
    assert_eq!(
        fs::read(temp.child("output.sfc").path()).expect("output"),
        modified
    );

    // The reverse: keeping the header on a `.sfc`-named output moves it to `.smc`.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("kept.sfc").path().to_str().expect("path"),
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("output extension adjusted (.sfc -> .smc) to match headered output")
    );
    assert!(!temp.child("kept.sfc").path().exists());
    assert_eq!(
        fs::read(temp.child("kept.smc").path()).expect("output"),
        with_header(&modified)
    );

    // Unrelated extensions are never touched.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output.rom").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        !json["label"]
            .as_str()
            .expect("label")
            .contains("output extension adjusted")
    );
    assert_eq!(
        fs::read(temp.child("output.rom").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_keeps_header_when_patch_targets_raw_bytes() {
    let temp = setup_temp_dir();
    let base = b"hello old world".to_vec();
    let headered = with_nes_header(&base);
    let mut modified_headered = headered.clone();
    modified_headered[16] = b'H';
    fs::write(temp.child("input.nes").path(), &headered).expect("fixture");
    fs::write(temp.child("modified.nes").path(), &modified_headered).expect("fixture");
    // BPS authored against the FULL headered bytes: auto must keep the header, or the
    // handler's source-checksum validation would reject the stripped input.
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("input.nes").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.nes").path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            temp.child("update.bps").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output.nes").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["status"], "succeeded");
    assert!(
        !json["label"]
            .as_str()
            .expect("label")
            .contains("input header stripped")
    );
    assert_eq!(
        fs::read(temp.child("output.nes").path()).expect("output"),
        modified_headered
    );
}

/// Helper for the chain tests: `patch create --format bps` from `original` to
/// `modified`, writing the patch at `output`.
fn create_bps_patch(
    original: &std::path::Path,
    modified: &std::path::Path,
    output: &std::path::Path,
) {
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.to_str().expect("path"),
            "--modified",
            modified.to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            output.to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
}

fn create_rup_patch(
    original: &std::path::Path,
    modified: &std::path::Path,
    output: &std::path::Path,
) {
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.to_str().expect("path"),
            "--modified",
            modified.to_str().expect("path"),
            "--format",
            "rup",
            "--output",
            output.to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
}

fn set_single_rup_rom_type(patch: &std::path::Path, rom_type: u8) {
    let mut bytes = fs::read(patch).expect("RUP patch");
    assert_eq!(&bytes[..6], b"NINJA2");
    assert_eq!(bytes[0x800], 0x01, "RUP open-file command");
    assert_eq!(bytes[0x801], 0x00, "empty RUP file name");
    bytes[0x802] = rom_type;
    fs::write(patch, bytes).expect("typed RUP patch");
}

fn byte_swap_pairs(bytes: &[u8]) -> Vec<u8> {
    let mut swapped = bytes.to_vec();
    for pair in swapped.chunks_exact_mut(2) {
        pair.swap(0, 1);
    }
    swapped
}

fn reverse_n64_words(bytes: &[u8]) -> Vec<u8> {
    let mut reversed = bytes.to_vec();
    for word in reversed.chunks_exact_mut(4) {
        word.reverse();
    }
    reversed
}

fn deinterleave_snes_payload(payload: &[u8]) -> Vec<u8> {
    const BANK_SIZE: usize = 32 * 1024;
    let bank_count = payload.len() / BANK_SIZE;
    let mut output = vec![0u8; payload.len()];
    for index in 0..(bank_count / 2) {
        let high_source = (index + (bank_count / 2)) * BANK_SIZE;
        let low_source = index * BANK_SIZE;
        let even_dest = (index * 2) * BANK_SIZE;
        let odd_dest = ((index * 2) + 1) * BANK_SIZE;
        output[even_dest..even_dest + BANK_SIZE]
            .copy_from_slice(&payload[high_source..high_source + BANK_SIZE]);
        output[odd_dest..odd_dest + BANK_SIZE]
            .copy_from_slice(&payload[low_source..low_source + BANK_SIZE]);
    }
    output
}

fn unif_fixture(prg: &[u8], chr: &[u8]) -> Vec<u8> {
    fn push_chunk(bytes: &mut Vec<u8>, id: &[u8; 4], data: &[u8]) {
        bytes.extend_from_slice(id);
        bytes.extend_from_slice(&(data.len() as u32).to_le_bytes());
        bytes.extend_from_slice(data);
    }

    let mut bytes = b"UNIF".to_vec();
    bytes.resize(0x20, 0);
    push_chunk(&mut bytes, b"NAME", b"keep");
    push_chunk(&mut bytes, b"PRG0", prg);
    push_chunk(&mut bytes, b"CHR0", chr);
    bytes
}

/// IPS carries no source checksum, so a patch built this way gives the planner
/// zero evidence about what its input state is - the `default`-source case.
fn create_ips_patch(
    original: &std::path::Path,
    modified: &std::path::Path,
    output: &std::path::Path,
) {
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.to_str().expect("path"),
            "--modified",
            modified.to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            output.to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
}

#[test]
fn patch_apply_auto_strips_mid_chain_on_embedded_checksum() {
    let temp = setup_temp_dir();
    let base = b"hello old world".to_vec();
    let headered = with_nes_header(&base);
    fs::write(temp.child("input.nes").path(), &headered).expect("fixture");
    // Patch 1 targets the HEADERED bytes; patch 2 targets the HEADERLESS bytes of
    // patch 1's result - auto must strip the header between the two steps.
    let modified1 = b"Xello old world".to_vec();
    let modified1_headered = with_nes_header(&modified1);
    let modified2 = b"XYllo old world".to_vec();
    fs::write(temp.child("m1.nes").path(), &modified1_headered).expect("fixture");
    fs::write(temp.child("m1.bin").path(), &modified1).expect("fixture");
    fs::write(temp.child("m2.bin").path(), &modified2).expect("fixture");
    create_bps_patch(
        temp.child("input.nes").path(),
        temp.child("m1.nes").path(),
        temp.child("first.bps").path(),
    );
    create_bps_patch(
        temp.child("m1.bin").path(),
        temp.child("m2.bin").path(),
        temp.child("second.bps").path(),
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("first.bps").path().to_str().expect("path"),
            "--patch",
            temp.child("second.bps").path().to_str().expect("path"),
            "--default-patch-basis",
            "auto",
            "--output",
            temp.child("output.nes").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("input header stripped (16 bytes, No-Intro_NES.xml)")
    );
    // Output auto re-adds the emulator-required iNES header after the chain.
    assert_eq!(
        fs::read(temp.child("output.nes").path()).expect("output"),
        with_nes_header(&modified2)
    );
}

#[test]
fn patch_apply_auto_restores_header_mid_chain_on_embedded_checksum() {
    let temp = setup_temp_dir();
    let base = b"hello old world".to_vec();
    fs::write(temp.child("input.nes").path(), with_nes_header(&base)).expect("fixture");
    // Patch 1 targets the HEADERLESS bytes (auto strips up front); patch 2 targets
    // the RE-HEADERED bytes of patch 1's result - auto must restore the captured
    // header between the two steps.
    let modified1 = b"Aello old world".to_vec();
    let modified1_headered = with_nes_header(&modified1);
    let modified2_headered = with_nes_header(b"ABllo old world");
    fs::write(temp.child("base.bin").path(), &base).expect("fixture");
    fs::write(temp.child("m1.bin").path(), &modified1).expect("fixture");
    fs::write(temp.child("m1.nes").path(), &modified1_headered).expect("fixture");
    fs::write(temp.child("m2.nes").path(), &modified2_headered).expect("fixture");
    create_bps_patch(
        temp.child("base.bin").path(),
        temp.child("m1.bin").path(),
        temp.child("first.bps").path(),
    );
    create_bps_patch(
        temp.child("m1.nes").path(),
        temp.child("m2.nes").path(),
        temp.child("second.bps").path(),
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nes").path().to_str().expect("path"),
            "--patch",
            temp.child("first.bps").path().to_str().expect("path"),
            "--patch",
            temp.child("second.bps").path().to_str().expect("path"),
            "--default-patch-basis",
            "auto",
            "--output",
            temp.child("output.nes").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    // The chain ends headered (patch 2 ran on the restored bytes), so the output
    // is exactly patch 2's result - no extra re-add.
    assert_eq!(
        fs::read(temp.child("output.nes").path()).expect("output"),
        modified2_headered
    );
}

#[test]
fn patch_apply_repair_checksum_repairs_genesis_header() {
    let temp = setup_temp_dir();
    let mut input = vec![0_u8; 0x260];
    input[0x100..0x104].copy_from_slice(b"SEGA");
    fs::write(temp.child("input.bin").path(), &input).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0x200,
                data: vec![0x12, 0x34, 0x56],
            }],
            Some(input.len() as u32),
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--repair-checksum",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("repaired checksum (sega-genesis)")
    );

    let output_bytes = fs::read(temp.child("output.bin").path()).expect("output");
    let expected = sega_genesis_checksum(&output_bytes);
    let actual = u16::from_be_bytes([output_bytes[0x18E], output_bytes[0x18F]]);
    assert_eq!(actual, expected);
}

#[test]
fn patch_apply_repair_checksum_repairs_gba_header() {
    let temp = setup_temp_dir();
    let mut input = build_test_gba_rom(0x4000);
    input[0xBD] ^= 0x7F;
    fs::write(temp.child("input.gba").path(), &input).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0x200,
                data: vec![0xFE],
            }],
            Some(input.len() as u32),
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.gba").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.gba").path().to_str().expect("path"),
            "--repair-checksum",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("repaired checksum (gba)")
    );

    let output_bytes = fs::read(temp.child("output.gba").path()).expect("output");
    assert_eq!(output_bytes[0xBD], gba_header_checksum(&output_bytes));
}

#[test]
fn patch_apply_repair_checksum_repairs_nds_header_crc() {
    let temp = setup_temp_dir();
    let mut input = build_test_nds_rom(0x00, 0x3200, 0x3200, 0x6000, false);
    input[0xC0..0xC4].copy_from_slice(&[0x24, 0xFF, 0xAE, 0x51]);
    input[0x15E] = 0;
    input[0x15F] = 0;
    fs::write(temp.child("input.nds").path(), &input).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0x2000,
                data: vec![0xAB],
            }],
            Some(input.len() as u32),
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.nds").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.nds").path().to_str().expect("path"),
            "--repair-checksum",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("repaired checksum (nds)")
            || (label.contains("repaired headers (") && label.contains("nds")),
        "unexpected label: {label}"
    );

    let output_bytes = fs::read(temp.child("output.nds").path()).expect("output");
    let crc = nds_crc16(&output_bytes[..0x15E]);
    assert_eq!(
        u16::from_le_bytes([output_bytes[0x15E], output_bytes[0x15F]]),
        crc
    );
}

#[test]
fn patch_apply_repair_checksum_warns_for_unsupported_targets() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"plain-bytes").expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![0x41],
            }],
            Some(10),
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--repair-checksum",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("warning=no supported header repair profile matched; output left unchanged")
    );
}

/// Applies an empty IPS patch with `--repair-checksum`, so any output change comes from the repair.
fn repair_with_empty_patch(temp: &TempDir, name: &str, rom: &[u8]) -> (Vec<u8>, Value) {
    let input = temp.child(name);
    let patch = temp.child("empty.ips");
    let output = temp.child(format!("repaired-{name}.out"));
    fs::write(input.path(), rom).expect("fixture");
    fs::write(patch.path(), b"PATCHEOF").expect("fixture");
    let stdout = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-extract",
            "--no-compress",
            "--repair-checksum",
            "--jsonl",
        ],
        0,
    );
    let repaired = fs::read(output.path()).expect("repaired output");
    (repaired, parse_single_json_line(&stdout))
}

fn plant_snes_titles(rom: &mut [u8]) {
    for offset in [0x7FC0, 0xFFC0] {
        if let Some(title) = rom.get_mut(offset..offset + 21) {
            title.copy_from_slice(b"NOT A SNES ROM TITLE ");
        }
    }
}

/// A Mega Drive cartridge with a correct checksum and text at the SNES title offsets.
fn mega_drive_with_snes_titles(console: &[u8; 16]) -> Vec<u8> {
    let mut rom = vec![0_u8; 0x2_0000];
    rom[0x100..0x110].copy_from_slice(console);
    plant_snes_titles(&mut rom);
    let sum = rom[0x200..].chunks_exact(2).fold(0_u16, |sum, pair| {
        sum.wrapping_add(u16::from_be_bytes([pair[0], pair[1]]))
    });
    rom[0x18E..0x190].copy_from_slice(&sum.to_be_bytes());
    rom
}

fn rom_with_snes_titles(len: usize, marks: &[(usize, &[u8])]) -> Vec<u8> {
    let mut rom = vec![0_u8; len];
    plant_snes_titles(&mut rom);
    for (offset, bytes) in marks {
        rom[*offset..*offset + bytes.len()].copy_from_slice(bytes);
    }
    rom
}

#[test]
fn patch_apply_repair_checksum_writes_no_snes_checksum_into_another_system() {
    let temp = setup_temp_dir();
    let genesis = mega_drive_with_snes_titles(b"SEGA MEGA DRIVE ");
    let nds_logo: (usize, &[u8]) = (0xC0, &[0x24, 0xFF, 0xAE, 0x51]);
    let roms: Vec<(&str, Vec<u8>)> = vec![
        ("game.md", genesis.clone()),
        ("genesis.bin", genesis),
        (
            "game.z64",
            rom_with_snes_titles(0x10_1000, &[(0, &[0x80, 0x37, 0x12, 0x40])]),
        ),
        ("game.nds", rom_with_snes_titles(0x2_0000, &[nds_logo])),
        (
            "game.sms",
            rom_with_snes_titles(0x2_0000, &[(0x7FF0, b"TMR SEGA")]),
        ),
        (
            "game.gg",
            rom_with_snes_titles(0x2_0000, &[(0x7FF0, b"TMR SEGA")]),
        ),
        ("plain.sms", rom_with_snes_titles(0x2_0000, &[])),
        (
            "game.nes",
            rom_with_snes_titles(0x2_0010, &[(0, b"NES\x1A")]),
        ),
        (
            "game.smd",
            // SNES repair reads past a 512-byte copier header, so the title sits 512 bytes later.
            rom_with_snes_titles(
                0x2_0200,
                &[(8, &[0xAA, 0xBB, 0x06]), (0x81C0, b"NOT A SNES ROM TITLE ")],
            ),
        ),
        ("game.pce", rom_with_snes_titles(0x2_0000, &[])),
        ("game.vb", rom_with_snes_titles(0x2_0000, &[])),
        (
            "game.ngc",
            rom_with_snes_titles(0x2_0000, &[(0, b" LICENSED BY SNK")]),
        ),
        ("game.mx1", rom_with_snes_titles(0x1_0000, &[(0, b"AB")])),
        (
            "disc.bin",
            rom_with_snes_titles(0x2_0000, &[(0x8000, b"\x01CD001\x01")]),
        ),
    ];
    // The same ROMs with an extension that names no system. Only the header can stop the write.
    let headers_only = roms
        .iter()
        .filter(|(name, _)| {
            [
                "game.z64", "game.nds", "game.sms", "game.nes", "game.smd", "game.ngc",
            ]
            .contains(name)
        })
        .map(|(name, rom)| (format!("{name}.bin"), rom.clone()))
        .collect::<Vec<_>>();
    let mut written = Vec::new();
    for (name, rom) in roms
        .into_iter()
        .map(|(name, rom)| (name.to_string(), rom))
        .chain(headers_only)
    {
        let (repaired, _) = repair_with_empty_patch(&temp, &name, &rom);
        let touched = [0x7FDC, 0x81DC, 0xFFDC]
            .iter()
            .any(|&offset| rom.get(offset..offset + 4) != repaired.get(offset..offset + 4));
        if touched && repaired.len() == rom.len() {
            written.push(name);
        }
    }
    assert!(written.is_empty(), "SNES checksum written into {written:?}");
}

#[test]
fn patch_apply_repair_checksum_leaves_other_extensions_unchanged() {
    let temp = setup_temp_dir();
    let rom = rom_with_snes_titles(0x2_0000, &[]);
    let mut changed = Vec::new();
    for extension in [
        "3ds", "3dsx", "a52", "app", "cci", "ccd", "chd", "cia", "ciso", "cso", "cxi", "dol",
        "ecm", "gcz", "lyx", "mdf", "mds", "nfs", "rvz", "tgc", "toc", "unf", "unif", "wia",
        "xiso", "z3ds", "z3dsx", "zcci", "zcia", "zcxi", "zso",
    ] {
        let (repaired, _) = repair_with_empty_patch(&temp, &format!("game.{extension}"), &rom);
        if repaired != rom {
            changed.push(extension);
        }
    }
    assert!(changed.is_empty(), "changed: {changed:?}");
}

#[test]
fn patch_apply_repair_checksum_writes_msx_bytes_only_into_msx_roms() {
    let temp = setup_temp_dir();
    let marked = |len: usize, marks: &[(usize, &[u8])]| {
        let mut rom = vec![0xA5_u8; len];
        rom[..16].copy_from_slice(b"ABCDEFGHIJKLMNOP");
        for (offset, bytes) in marks {
            rom[*offset..*offset + bytes.len()].copy_from_slice(bytes);
        }
        rom
    };
    let nds = marked(0x2_0000, &[(0xC0, &[0x24, 0xFF, 0xAE, 0x51])]);
    let snes_extension = marked(0x2_0000, &[]);
    let snes_title = marked(0x2_0000, &[(0x7FC0, b"SMOKE TEST CART      ")]);
    for (name, rom) in [
        ("title.nds", nds),
        ("game.sfc", snes_extension),
        ("generic.bin", snes_title),
    ] {
        let (repaired, _) = repair_with_empty_patch(&temp, name, &rom);
        assert_eq!(repaired[..16], rom[..16], "{name}");
    }

    let msx = marked(0x2_0000, &[(0x7FC0, b"NOT A SNES ROM TITLE ")]);
    for name in ["game.rom", "game.msx", "game.mx1", "game.mx2"] {
        let (repaired, _) = repair_with_empty_patch(&temp, name, &msx);
        assert_eq!(&repaired[..16], b"ABCDEFGHIJ\0\0\0\0\0\0", "{name}");
        assert_eq!(repaired[16..], msx[16..], "{name}");
    }
}

/// A 64-sector Sega CD image, cooked (2048-byte sectors) or raw (2352-byte sectors).
fn sega_cd(signature: &[u8; 16], raw: bool) -> Vec<u8> {
    let mut boot = vec![0_u8; 2048];
    boot[..16].copy_from_slice(signature);
    boot[0x100..0x10F].copy_from_slice(b"SEGA MEGA DRIVE");
    boot[0x18E..0x190].copy_from_slice(&[0x12, 0x34]);
    let mut disc = Vec::new();
    for index in 0..64 {
        let user = if index == 0 {
            boot.clone()
        } else {
            vec![0x5A; 2048]
        };
        if raw {
            disc.push(0);
            disc.extend_from_slice(&[0xFF; 10]);
            disc.push(0);
            disc.extend_from_slice(&[0x00, 0x02, index, 0x01]);
            disc.extend(user);
            disc.extend_from_slice(&[0; 288]);
        } else {
            disc.extend(user);
        }
    }
    disc
}

#[test]
fn patch_apply_repair_checksum_leaves_sega_cd_discs_unchanged() {
    let temp = setup_temp_dir();
    for (name, signature, raw) in [
        ("cd.iso", b"SEGADISCSYSTEM  ", false),
        ("boot.iso", b"SEGABOOTDISC    ", false),
        ("cd.img", b"SEGADISCSYSTEM  ", false),
        ("raw.bin", b"SEGADISCSYSTEM  ", true),
    ] {
        let disc = sega_cd(signature, raw);
        let (repaired, _) = repair_with_empty_patch(&temp, name, &disc);
        assert!(repaired == disc, "{name} was changed");
    }
}

#[test]
fn patch_apply_repair_checksum_still_repairs_mega_drive_and_32x_cartridges() {
    let temp = setup_temp_dir();
    for (name, console) in [
        ("game.md", b"SEGA MEGA DRIVE "),
        ("game.32x", b"SEGA 32X        "),
    ] {
        let rom = mega_drive_with_snes_titles(console);
        let mut broken = rom.clone();
        broken[0x18E] ^= 0xFF;
        let (repaired, _) = repair_with_empty_patch(&temp, name, &broken);
        assert!(repaired == rom, "{name}");
    }
}

#[test]
fn patch_apply_repair_checksum_still_repairs_a_snes_rom_in_a_generic_file() {
    let temp = setup_temp_dir();
    let mut rom = vec![0xA5_u8; 0x8_0000];
    rom[0x7FC0..0x7FD5].copy_from_slice(b"SMOKE TEST CART      ");
    let (repaired, json) = repair_with_empty_patch(&temp, "game.bin", &rom);
    assert_ne!(repaired[0x7FDC..0x7FE0], rom[0x7FDC..0x7FE0]);
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("repaired checksum (snes)"), "{label}");
}

#[test]
fn patch_apply_repair_checksum_leaves_unsupported_n64_boot_chips_unchanged() {
    let temp = setup_temp_dir();
    // Trailer bytes force the CRC32 of the boot code to each chip's value.
    for (chip, trailer) in [
        ("6103", [0x87, 0x5E, 0x92, 0x3F]),
        ("6105", [0x8F, 0xE6, 0x5E, 0x21]),
        ("6106", [0xED, 0x93, 0xDC, 0xB9]),
    ] {
        let mut rom = vec![0_u8; 0x10_1000];
        rom[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
        rom[0x0FFC..0x1000].copy_from_slice(&trailer);
        let (repaired, json) = repair_with_empty_patch(&temp, &format!("{chip}.z64"), &rom);
        assert!(repaired == rom, "{chip} was changed");
        let label = json["label"].as_str().expect("label");
        let warning =
            format!("warning=N64 CIC-{chip} checksum is not supported; output left unchanged");
        assert!(label.contains(&warning), "{label}");
    }
}

#[test]
fn patch_apply_repair_checksum_keeps_the_neo_geo_pocket_title() {
    let temp = setup_temp_dir();
    let mut rom = vec![0_u8; 0x8000];
    rom[..16].copy_from_slice(b"COPYRIGHT BY SNK");
    rom[0x24..0x30].copy_from_slice(b"SMOKE TITLE ");
    let (repaired, _) = repair_with_empty_patch(&temp, "game.ngp", &rom);
    assert!(repaired == rom);
}

#[test]
fn patch_apply_repair_checksum_says_it_removed_a_pc_engine_copier_header() {
    let temp = setup_temp_dir();
    let (repaired, json) = repair_with_empty_patch(&temp, "game.pce", &vec![0x11_u8; 0x2000 + 512]);
    assert_eq!(repaired.len(), 0x2000);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("removed 512-byte copier header (pce-tg16)"),
        "{label}"
    );
}

#[test]
fn patch_apply_repair_checksum_warns_on_stderr_when_streaming_the_rom() {
    let temp = setup_temp_dir();
    let plain = vec![0x11_u8; 0x4000];
    fs::write(temp.child("plain.bin").path(), &plain).expect("fixture");
    fs::write(temp.child("empty.ips").path(), b"PATCHEOF").expect("fixture");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "patch",
            "apply",
            "--input",
            temp.child("plain.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("empty.ips").path().to_str().expect("path"),
            "--output",
            "-",
            "--no-compress",
            "--repair-checksum",
        ])
        .assert()
        .code(0)
        .get_output()
        .clone();
    assert!(output.stdout == plain);
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("warning: no supported header repair profile matched"),
        "{stderr}"
    );
}

#[test]
fn patch_apply_auto_extracts_single_payload_by_default() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let archive = temp.child("input.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            original.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("patch apply input source resolved via 1 container extract step(s)")
    );
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_discovers_libretro_sidecar_patches_inside_input_archive() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let modified = temp.child("game-modified.bin");
    let patch = temp.child("game [Hack].bps");
    let archive = temp.child("softpatch.tar.gz");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    write_tar_gz_fixture(
        &[
            (original.path(), "weave/game.bin"),
            (patch.path(), "weave/game [Hack].bps"),
            (patch.path(), "weave/other.bps"),
        ],
        archive.path(),
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_no_extract_uses_raw_container_bytes() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let archive = temp.child("input.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            original.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-extract",
            "--no-compress",
            "--jsonl",
        ],
        1,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "failed");
    assert!(
        !apply_json["label"]
            .as_str()
            .expect("label")
            .contains("patch apply input source resolved via")
    );
}

#[test]
fn patch_apply_auto_extract_ambiguity_requires_select() {
    let temp = setup_temp_dir();
    let alpha = temp.child("alpha.bin");
    let alpha_modified = temp.child("alpha-modified.bin");
    let beta = temp.child("beta.bin");
    let patch = temp.child("update.bps");
    let archive = temp.child("weave.zip");
    let output = temp.child("output.bin");
    fs::write(alpha.path(), b"alpha payload").expect("alpha fixture");
    fs::write(alpha_modified.path(), b"alpha payload patched").expect("alpha modified fixture");
    fs::write(beta.path(), b"beta payload").expect("beta fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            alpha.path().to_str().expect("path"),
            "--modified",
            alpha_modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            alpha.path().to_str().expect("path"),
            "--input",
            beta.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["family"], "patch");
    assert_eq!(apply_json["status"], "failed");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("ambiguous"));
    assert!(label.contains("alpha.bin"));
    assert!(label.contains("beta.bin"));
    assert!(label.contains("--select"));
}

#[test]
fn patch_apply_auto_extract_pbp_multi_disc_requires_select() {
    let temp = setup_temp_dir();
    let disc1 = build_test_pbp_iso(72, 53);
    let mut disc1_modified = disc1.clone();
    disc1_modified[2048..2065].copy_from_slice(b"patched-disc1-rom");
    let disc2 = build_test_pbp_iso(80, 71);
    let patch_source = temp.child("disc1.bin");
    let patch_target = temp.child("disc1-modified.bin");
    fs::write(patch_source.path(), &disc1).expect("disc1");
    fs::write(patch_target.path(), &disc1_modified).expect("disc1 modified");

    let pbp = build_test_pbp_fixture(vec![("SLUS00001", disc1), ("SLUS00002", disc2)]);
    let source = temp.child("multi.pbp");
    fs::write(source.path(), pbp).expect("pbp fixture");

    let patch = temp.child("update.bps");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            patch_source.path().to_str().expect("path"),
            "--modified",
            patch_target.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let output = temp.child("output.bin");
    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            source.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["status"], "failed");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("ambiguous"));
    assert!(label.contains("multi.disc01.bin"));
    assert!(label.contains("--select"));
}

#[test]
fn patch_apply_auto_extract_select_resolves_ambiguity() {
    let temp = setup_temp_dir();
    let alpha = temp.child("alpha.bin");
    let alpha_modified = temp.child("alpha-modified.bin");
    let beta = temp.child("beta.bin");
    let patch = temp.child("update.bps");
    let archive = temp.child("weave.zip");
    let output = temp.child("output.bin");
    fs::write(alpha.path(), b"alpha payload").expect("alpha fixture");
    fs::write(alpha_modified.path(), b"alpha payload patched").expect("alpha modified fixture");
    fs::write(beta.path(), b"beta payload").expect("beta fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            alpha.path().to_str().expect("path"),
            "--modified",
            alpha_modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            alpha.path().to_str().expect("path"),
            "--input",
            beta.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--select",
            "alpha.bin",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("patch apply input source resolved via 1 container extract step(s)")
    );
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(alpha_modified.path()).expect("alpha modified")
    );
}

#[test]
fn patch_apply_auto_extract_filters_input_and_patch_roles() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let modified = temp.child("game-modified.bin");
    let patch = temp.child("update.bps");
    let input_archive = temp.child("input-weave.zip");
    let patch_archive = temp.child("patch-weave.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"game payload").expect("original fixture");
    fs::write(modified.path(), b"game payload patched").expect("modified fixture");
    fs::write(temp.child("decoy.bin").path(), b"decoy payload").expect("decoy fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            original.path().to_str().expect("path"),
            "--input",
            patch.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            input_archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            patch.path().to_str().expect("path"),
            "--input",
            temp.child("decoy.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            patch_archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input_archive.path().to_str().expect("path"),
            "--patch",
            patch_archive.path().to_str().expect("path"),
            "--filter",
            "rom",
            "--filter",
            "patch",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("patch apply input source resolved via 1 container extract step(s)"));
    assert!(label.contains("patch apply patch source resolved via 1 container extract step(s)"));
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_auto_extract_patch_archive_ambiguity_requires_select() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let modified_a = temp.child("game-mod-a.bin");
    let modified_b = temp.child("game-mod-b.bin");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    let patch_archive = temp.child("patches.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"game payload").expect("fixture");
    fs::write(modified_a.path(), b"game payload patched A").expect("fixture");
    fs::write(modified_b.path(), b"game payload patched B").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified_a.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch_a.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified_b.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch_b.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            patch_a.path().to_str().expect("path"),
            "--input",
            patch_b.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            patch_archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch_archive.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["family"], "patch");
    assert_eq!(apply_json["status"], "failed");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("ambiguous"));
    assert!(label.contains("update-a.bps"));
    assert!(label.contains("update-b.bps"));
    assert!(label.contains("--select"));
}

#[test]
fn patch_apply_auto_extract_patch_archive_select_resolves_ambiguity() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let modified_a = temp.child("game-mod-a.bin");
    let modified_b = temp.child("game-mod-b.bin");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    let patch_archive = temp.child("patches.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"game payload").expect("fixture");
    fs::write(modified_a.path(), b"game payload patched A").expect("fixture");
    fs::write(modified_b.path(), b"game payload patched B").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified_a.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch_a.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified_b.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch_b.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            patch_a.path().to_str().expect("path"),
            "--input",
            patch_b.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            patch_archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch_archive.path().to_str().expect("path"),
            "--select",
            "update-a.bps",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("patch apply patch source resolved via 1 container extract step(s)")
    );
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified_a.path()).expect("modified")
    );
}

fn create_bps(original: &std::path::Path, modified: &std::path::Path, output: &std::path::Path) {
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.to_str().expect("path"),
            "--modified",
            modified.to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            output.to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
}

fn zip_files(inputs: &[&std::path::Path], output: &std::path::Path) {
    let mut args = vec!["compress".to_string()];
    for input in inputs {
        args.push("--input".to_string());
        args.push(input.to_str().expect("path").to_string());
    }
    args.push("--format".to_string());
    args.push("zip".to_string());
    args.push("--output".to_string());
    args.push(output.to_str().expect("path").to_string());
    args.push("--jsonl".to_string());
    let borrowed: Vec<&str> = args.iter().map(String::as_str).collect();
    command_stdout(&borrowed, 0);
}

/// An archive input and an archive patch each need their own selector; before
/// `--patch-select` the single `--select` had to satisfy both, which no
/// pattern can do.
#[test]
fn patch_apply_patch_select_scopes_the_selector_to_the_patch_archive() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let sibling = temp.child("other.bin");
    let modified_a = temp.child("game-mod-a.bin");
    let modified_b = temp.child("game-mod-b.bin");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    let input_archive = temp.child("input.zip");
    let patch_archive = temp.child("patches.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"game payload").expect("fixture");
    fs::write(sibling.path(), b"other payload").expect("fixture");
    fs::write(modified_a.path(), b"game payload patched A").expect("fixture");
    fs::write(modified_b.path(), b"game payload patched B").expect("fixture");

    create_bps(original.path(), modified_a.path(), patch_a.path());
    create_bps(original.path(), modified_b.path(), patch_b.path());
    zip_files(&[original.path(), sibling.path()], input_archive.path());
    zip_files(&[patch_a.path(), patch_b.path()], patch_archive.path());

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input_archive.path().to_str().expect("path"),
            "--select",
            "game.bin",
            "--patch",
            patch_archive.path().to_str().expect("path"),
            "--patch-select",
            "update-a.bps",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified_a.path()).expect("modified")
    );
}

/// Each `--patch-select` binds to the `--patch` before it, so two archives
/// take different selectors and swapping the pairs swaps the result.
#[test]
fn patch_apply_patch_select_binds_to_the_preceding_patch() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let step_one = temp.child("game-step-1.bin");
    let step_two = temp.child("game-step-2.bin");
    let decoy = temp.child("game-decoy.bin");
    let first_a = temp.child("first-a.bps");
    let first_b = temp.child("first-b.bps");
    let second_a = temp.child("second-a.bps");
    let second_b = temp.child("second-b.bps");
    let first_archive = temp.child("first.zip");
    let second_archive = temp.child("second.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"game payload").expect("fixture");
    fs::write(step_one.path(), b"game payload step one").expect("fixture");
    fs::write(step_two.path(), b"game payload step one step two").expect("fixture");
    fs::write(decoy.path(), b"game payload decoy").expect("fixture");

    create_bps(original.path(), step_one.path(), first_a.path());
    create_bps(original.path(), decoy.path(), first_b.path());
    create_bps(step_one.path(), step_two.path(), second_a.path());
    create_bps(step_one.path(), decoy.path(), second_b.path());
    zip_files(&[first_a.path(), first_b.path()], first_archive.path());
    zip_files(&[second_a.path(), second_b.path()], second_archive.path());

    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            first_archive.path().to_str().expect("path"),
            "--patch-select",
            "first-a.bps",
            "--patch",
            second_archive.path().to_str().expect("path"),
            "--patch-select",
            "second-a.bps",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(step_two.path()).expect("chained result")
    );
}

/// `patch validate` resolves patches through the same helper, so it takes the
/// selector too.
#[test]
fn patch_validate_chain_honors_patches_authored_against_the_original_rom() {
    let temp = setup_temp_dir();
    let original: Vec<u8> = (0..4096u32).map(|index| (index * 7 % 251) as u8).collect();
    let mut first = original.clone();
    first[100..110].copy_from_slice(b"HELLOWORLD");
    let mut second = original.clone();
    second[2000..2004].copy_from_slice(b"ABCD");
    fs::write(temp.child("original.bin").path(), &original).expect("fixture");
    fs::write(temp.child("first.bin").path(), &first).expect("fixture");
    fs::write(temp.child("second.bin").path(), &second).expect("fixture");
    // Both patches were made from the ORIGINAL ROM, so the second one's
    // embedded source checksum does not describe the first one's output.
    create_bps_patch(
        temp.child("original.bin").path(),
        temp.child("first.bin").path(),
        temp.child("first.bps").path(),
    );
    create_bps_patch(
        temp.child("original.bin").path(),
        temp.child("second.bin").path(),
        temp.child("second.bps").path(),
    );

    let original_path = temp.child("original.bin");
    let first_patch = temp.child("first.bps");
    let second_patch = temp.child("second.bps");
    for extra in [
        &[][..],
        &["--default-patch-basis", "base"][..],
        &["--patch-basis", "auto", "--patch-basis", "base"][..],
    ] {
        let mut args = vec![
            "patch",
            "validate",
            "--input",
            original_path.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--jsonl",
        ];
        args.extend_from_slice(extra);
        let json = parse_single_json_line(&command_stdout(&args, 0));
        assert_eq!(json["status"], "succeeded", "{extra:?}");
    }

    // Declared `previous` keeps the strict chain, so the second patch's source
    // checksum is rejected against the first patch's output.
    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            original_path.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--default-patch-basis",
            "previous",
            "--jsonl",
        ],
        1,
    );
    assert_eq!(parse_single_json_line(&output)["status"], "failed");
}

#[test]
fn patch_validate_base_chain_honors_ignored_checksums() {
    let temp = setup_temp_dir();
    let original = temp.child("original.bin");
    let first = temp.child("first.bin");
    let other = temp.child("other.bin");
    let modified = temp.child("modified.bin");
    let first_patch = temp.child("first.bps");
    let other_patch = temp.child("other.bps");
    original.write_str("0123456789abcdefghij").unwrap();
    first.write_str("01X3456789abcdefghij").unwrap();
    other.write_str("Z123456789abcdefghij").unwrap();
    modified.write_str("Z1234567W9abcdefghij").unwrap();
    create_bps_patch(original.path(), first.path(), first_patch.path());
    create_bps_patch(other.path(), modified.path(), other_patch.path());
    let args = [
        "patch",
        "validate",
        "--input",
        original.path().to_str().unwrap(),
        "--patch",
        first_patch.path().to_str().unwrap(),
        "--patch",
        other_patch.path().to_str().unwrap(),
        "--default-patch-basis",
        "base",
        "--ignore-checksum-validation",
        "--json",
    ];
    let json = parse_single_json_line(&command_stdout(&args, 0));
    assert_eq!(json["status"], "succeeded");
}

#[test]
fn patch_validate_base_chain_preserves_reverse_endpoint() {
    let temp = setup_temp_dir();
    let original = temp.child("original.bin");
    let first = temp.child("first.bin");
    let short = temp.child("short.bin");
    let combined = temp.child("combined.bin");
    let final_rom = temp.child("final.bin");
    let first_patch = temp.child("first.bps");
    let reverse_patch = temp.child("reverse.rup");
    let final_patch = temp.child("final.bps");
    original.write_str("0123456789abcdefghij").unwrap();
    first.write_str("01X3456789abcdefghij").unwrap();
    short.write_str("01234567Y9ab").unwrap();
    combined.write_str("01X34567Y9ab").unwrap();
    final_rom.write_str("Q1X34567Y9ab").unwrap();
    create_bps_patch(original.path(), first.path(), first_patch.path());
    create_rup_patch(short.path(), original.path(), reverse_patch.path());
    create_bps_patch(combined.path(), final_rom.path(), final_patch.path());
    let args = [
        "patch",
        "validate",
        "--input",
        original.path().to_str().unwrap(),
        "--patch",
        first_patch.path().to_str().unwrap(),
        "--patch-basis",
        "previous",
        "--patch",
        reverse_patch.path().to_str().unwrap(),
        "--patch-basis",
        "base",
        "--patch",
        final_patch.path().to_str().unwrap(),
        "--patch-basis",
        "previous",
        "--json",
    ];
    let json = parse_single_json_line(&command_stdout(&args, 0));
    assert_eq!(json["status"], "succeeded");
}

#[test]
fn patch_validate_accepts_a_patch_select_per_patch() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let modified_a = temp.child("game-mod-a.bin");
    let modified_b = temp.child("game-mod-b.bin");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    let patch_archive = temp.child("patches.zip");
    fs::write(original.path(), b"game payload").expect("fixture");
    fs::write(modified_a.path(), b"game payload patched A").expect("fixture");
    fs::write(modified_b.path(), b"game payload patched B").expect("fixture");

    create_bps(original.path(), modified_a.path(), patch_a.path());
    create_bps(original.path(), modified_b.path(), patch_b.path());
    zip_files(&[patch_a.path(), patch_b.path()], patch_archive.path());

    let validate_output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch_archive.path().to_str().expect("path"),
            "--patch-select",
            "update-a.bps",
            "--jsonl",
        ],
        0,
    );

    let validate_json = parse_single_json_line(&validate_output);
    assert_eq!(validate_json["status"], "succeeded");
}

#[test]
fn patch_apply_auto_extract_ignores_sidecars_unless_no_ignore() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let modified = temp.child("game-modified.bin");
    let sidecar_txt = temp.child("notes.txt");
    let sidecar_json = temp.child("meta.json");
    let patch = temp.child("update.bps");
    let archive = temp.child("weave.zip");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"game payload").expect("fixture");
    fs::write(modified.path(), b"game payload patched").expect("fixture");
    fs::write(sidecar_txt.path(), b"ignore txt").expect("fixture");
    fs::write(sidecar_json.path(), b"{}").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    command_stdout(
        &[
            "compress",
            "--input",
            original.path().to_str().expect("path"),
            "--input",
            sidecar_txt.path().to_str().expect("path"),
            "--input",
            sidecar_json.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let default_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let default_json = parse_single_json_line(&default_output);
    assert_eq!(default_json["command"], "patch-apply");
    assert_eq!(default_json["status"], "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );

    let no_ignore_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            archive.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            // The run above already wrote this output; patch apply now refuses
            // to overwrite without --force.
            "--force",
            "--no-ignore",
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    let no_ignore_json = parse_single_json_line(&no_ignore_output);
    assert_eq!(no_ignore_json["command"], "patch-apply");
    assert_eq!(no_ignore_json["status"], "failed");
    let no_ignore_label = no_ignore_json["label"].as_str().expect("label");
    assert!(no_ignore_label.contains("ambiguous"));
    assert!(no_ignore_label.contains("--select"));
}

#[test]
fn patch_apply_accepts_multiple_validate_with_checksum_values() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let input_crc32 = checksum_value(original.path(), "crc32");
    let input_sha1 = checksum_value(original.path(), "sha1");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--expect-in",
            &format!("crc32={input_crc32}"),
            "--expect-in",
            &format!("sha1={input_sha1}"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("input checksum(s) verified"));
    assert!(label.contains("crc32="));
    assert!(label.contains("sha1="));
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_fails_on_mismatched_validate_with_checksum_value() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--expect-in",
            "crc32=00000000",
            "--no-compress",
            "--jsonl",
        ],
        1,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["family"], "patch");
    assert_eq!(apply_json["status"], "failed");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("input checksum mismatch for crc32")
    );
}

#[test]
fn patch_apply_uses_checksum_cache_hint_for_validation() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--assume-in",
            "sha1=0000000000000000000000000000000000000000",
            "--expect-in",
            "sha1=0000000000000000000000000000000000000000",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "BPS", "succeeded");
    let label = apply_json["label"].as_str().expect("label");
    assert!(label.contains("input checksum(s) verified"));
    assert!(label.contains("sha1=0000000000000000000000000000000000000000"));
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn probe_patch_reports_expected_checksums_for_bps() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let probe_output = command_stdout(
        &[
            "probe",
            "--input",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let probe_json = parse_single_json_line(&probe_output);
    assert_patch_envelope(&probe_json, "probe", "BPS", "succeeded");
    assert_eq!(probe_json["details"]["patch"]["format"], "BPS");
    assert_eq!(probe_json["details"]["patch"]["source_size"], 15);
    assert_eq!(probe_json["details"]["patch"]["target_size"], 15);
    assert!(probe_json["details"]["patch"]["source_crc32"].is_number());
    assert!(probe_json["details"]["patch"]["target_crc32"].is_number());
    assert!(probe_json["details"]["patch"]["patch_crc32"].is_number());
    assert!(probe_json["details"]["patch"]["record_count"].is_number());
}

#[test]
fn probe_patch_reports_structured_summary_for_ups() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.ups");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "ups",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let probe_output = command_stdout(
        &[
            "probe",
            "--input",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let probe_json = parse_single_json_line(&probe_output);
    assert_patch_envelope(&probe_json, "probe", "UPS", "succeeded");
    assert_eq!(probe_json["details"]["patch"]["format"], "UPS");
    assert_eq!(probe_json["details"]["patch"]["source_size"], 15);
    assert_eq!(probe_json["details"]["patch"]["target_size"], 15);
    assert!(probe_json["details"]["patch"]["source_crc32"].is_number());
    assert!(probe_json["details"]["patch"]["target_crc32"].is_number());
    assert!(probe_json["details"]["patch"]["patch_crc32"].is_number());
    assert!(probe_json["details"]["patch"]["record_count"].is_number());
}

#[test]
fn patch_apply_succeeds_for_valid_bsp_patch() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    fs::write(original.path(), [0x01, 0x02, 0x03]).expect("fixture");

    for extension in ["bsp", "bspatch"] {
        let patch = temp.child(format!("update.{extension}"));
        let output = temp.child(format!("output-{extension}.bin"));
        fs::write(patch.path(), [0x18, 0xFF, 0x06, 0x00, 0x00, 0x00, 0x00]).expect("fixture");

        let apply_output = command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                original.path().to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--output",
                output.path().to_str().expect("path"),
                "--no-compress",
                "--jsonl",
            ],
            0,
        );

        let apply_json = parse_single_json_line(&apply_output);
        assert_eq!(apply_json["command"], "patch-apply");
        assert_eq!(apply_json["format"], "BSP");
        assert_eq!(apply_json["status"], "succeeded");
        assert_eq!(
            fs::read(output.path()).expect("output"),
            vec![0xFF, 0x02, 0x03]
        );
    }
}

#[test]
fn patch_apply_reports_repeated_bsp_prints_as_separate_numbered_warnings() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let patch = temp.child("repeat.bsp");
    let output = temp.child("output.bin");
    fs::write(original.path(), [0x01, 0x02, 0x03]).expect("fixture");

    // `print "dup"; print "dup"; exit 0`, with the string right after the 15 bytes of code.
    let mut script = Vec::new();
    for _ in 0..2 {
        script.push(0x68);
        script.extend_from_slice(&15u32.to_le_bytes());
    }
    script.push(0x06);
    script.extend_from_slice(&0u32.to_le_bytes());
    assert_eq!(script.len(), 15);
    script.extend_from_slice(b"dup\0");
    fs::write(patch.path(), script).expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--json",
        ],
        0,
    );

    let apply_json: serde_json::Value = serde_json::from_slice(&apply_output).expect("json");
    let warnings: Vec<&str> = apply_json["details"]["warnings"]
        .as_array()
        .expect("warnings")
        .iter()
        .map(|warning| warning.as_str().expect("warning text"))
        .collect();
    assert_eq!(
        warnings,
        vec!["BSP message 1: dup", "BSP message 2: dup"],
        "{apply_json}"
    );
    assert_eq!(
        fs::read(output.path()).expect("output"),
        vec![0x01, 0x02, 0x03]
    );
}

#[test]
fn patch_apply_failing_bsp_script_reports_its_printed_message() {
    let temp = setup_temp_dir();
    let input = temp.child("old.bin");
    let patch = temp.child("refuse.bsp");
    let output = temp.child("output.bin");
    fs::write(input.path(), [0x01, 0x02, 0x03]).expect("fixture");

    // `print "Use the USA v1.0 ROM"; exit 1`, with the string right after the 10 bytes of code.
    let mut script = vec![0x68];
    script.extend_from_slice(&10u32.to_le_bytes());
    script.push(0x06);
    script.extend_from_slice(&1u32.to_le_bytes());
    assert_eq!(script.len(), 10);
    script.extend_from_slice(b"Use the USA v1.0 ROM\0");
    fs::write(patch.path(), script).expect("fixture");

    let event = run_output_preservation_event(
        &temp,
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    assert_eq!(event["status"], "failed", "{event}");
    assert_eq!(event["error_kind"], "validation", "{event}");
    assert!(
        event
            .to_string()
            .contains("failure status 1; BSP message 1: Use the USA v1.0 ROM"),
        "{event}"
    );
}

#[test]
fn patch_create_succeeds_for_rup_and_round_trips() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.rup");
    let output = temp.child("output.bin");
    let reverse = temp.child("reverse.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world + tail").expect("fixture");

    let create_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "rup",
            "--output",
            patch.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );

    let create_json = parse_single_json_line(&create_output);
    assert_eq!(create_json["command"], "patch-create");
    assert_eq!(create_json["family"], "patch");
    assert_eq!(create_json["format"], "RUP");
    assert_eq!(create_json["requested_threads"], 8);
    assert_eq!(create_json["effective_threads"], 1);
    assert_eq!(create_json["used_parallelism"], false);
    assert_eq!(create_json["status"], "succeeded");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["format"], "RUP");
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );

    let reverse_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            output.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            reverse.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let reverse_json = parse_single_json_line(&reverse_output);
    assert_eq!(reverse_json["command"], "patch-apply");
    assert_eq!(reverse_json["format"], "RUP");
    assert_eq!(reverse_json["status"], "succeeded");
    assert_eq!(
        fs::read(reverse.path()).expect("reverse"),
        fs::read(original.path()).expect("original")
    );
}

#[test]
fn patch_create_succeeds_for_aps_and_round_trips() {
    let temp = setup_temp_dir();
    let original = temp.child("old.gba");
    let modified = temp.child("new.gba");
    let patch = temp.child("update.aps");
    let output = temp.child("output.gba");

    let mut source = vec![0u8; APS_GBA_BLOCK_SIZE];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 17 + (index >> 5)) & 0xff) as u8;
    }
    let mut target = source.clone();
    target[0x1234] ^= 0xff;
    target[0x8000] = 0x5a;

    fs::write(original.path(), &source).expect("fixture");
    fs::write(modified.path(), &target).expect("fixture");

    let create_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "aps",
            "--output",
            patch.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );

    let create_json = parse_single_json_line(&create_output);
    assert_eq!(create_json["command"], "patch-create");
    assert_eq!(create_json["family"], "patch");
    assert_eq!(create_json["format"], "APS");
    assert_eq!(create_json["requested_threads"], 8);
    assert_eq!(create_json["effective_threads"], 1);
    assert_eq!(create_json["used_parallelism"], false);
    assert_eq!(create_json["status"], "succeeded");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["format"], "APS");
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(fs::read(output.path()).expect("output"), target);
}

#[test]
fn patch_create_succeeds_for_dldi_and_round_trips() {
    let temp = setup_temp_dir();
    let original = temp.child("old.nds");
    let seed_patch = temp.child("seed.dldi");
    let modified = temp.child("new.nds");
    let patch = temp.child("update.dldi");
    let output = temp.child("output.nds");

    fs::write(
        original.path(),
        build_nds_with_dldi_slot(0x300, 12, 0x0200_0000, "Default driver"),
    )
    .expect("fixture");
    fs::write(
        seed_patch.path(),
        build_dldi_driver(8, 0xBF80_0000u32 as i32, "Roundtrip driver"),
    )
    .expect("fixture");

    let seed_apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            seed_patch.path().to_str().expect("path"),
            "--output",
            modified.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let seed_apply_json = parse_single_json_line(&seed_apply_output);
    assert_eq!(seed_apply_json["command"], "patch-apply");
    assert_eq!(seed_apply_json["family"], "patch");
    assert_eq!(seed_apply_json["format"], "DLDI");
    assert_eq!(seed_apply_json["requested_threads"], 8);
    assert_eq!(seed_apply_json["effective_threads"], 1);
    assert_eq!(seed_apply_json["used_parallelism"], false);
    assert_eq!(seed_apply_json["status"], "succeeded");

    let create_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "dldi",
            "--output",
            patch.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );

    let create_json = parse_single_json_line(&create_output);
    assert_eq!(create_json["command"], "patch-create");
    assert_eq!(create_json["family"], "patch");
    assert_eq!(create_json["format"], "DLDI");
    assert_eq!(create_json["requested_threads"], 8);
    assert_eq!(create_json["effective_threads"], 1);
    assert_eq!(create_json["used_parallelism"], false);
    assert_eq!(create_json["status"], "succeeded");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["format"], "DLDI");
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_apply_warns_and_succeeds_for_oversized_dldi_driver() {
    let temp = setup_temp_dir();
    let original = temp.child("old.nds");
    let patch = temp.child("oversized.dldi");
    let output = temp.child("output.nds");

    fs::write(
        original.path(),
        build_nds_with_dldi_slot(0x500, 8, 0x0220_0000, "Default driver"),
    )
    .expect("fixture");
    fs::write(
        patch.path(),
        build_dldi_driver(12, 0xBF82_0000u32 as i32, "Oversized driver"),
    )
    .expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "DLDI", "succeeded");
    let label = apply_json["label"].as_str().expect("label");
    assert!(
        label.contains(
            "warning=not enough space for DLDI patch (available 256 byte(s), need 4096 byte(s))"
        ),
        "expected oversize warning in label: {label}"
    );

    let output_bytes = fs::read(output.path()).expect("output");
    assert_eq!(output_bytes.len(), 0x500 + (1 << 12));
    assert_eq!(output_bytes[0x500 + DLDI_DO_ALLOCATED_SPACE], 8);
    assert_eq!(output_bytes[0x500 + DLDI_DO_DRIVER_SIZE], 12);
}

#[test]
fn patch_apply_reports_unsupported_for_misaligned_dldi_slot() {
    let temp = setup_temp_dir();
    let input = temp.child("misaligned.nds");
    let patch = temp.child("patch.dldi");
    let output = temp.child("output.nds");

    let aligned = build_nds_with_dldi_slot(0x300, 12, 0x0200_0000, "Default driver");
    let mut misaligned = Vec::with_capacity(aligned.len() + 1);
    misaligned.push(0);
    misaligned.extend_from_slice(&aligned);

    fs::write(input.path(), misaligned).expect("fixture");
    fs::write(
        patch.path(),
        build_dldi_driver(8, 0xBF80_0000u32 as i32, "Patch driver"),
    )
    .expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        2,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply_json, "patch-apply", "DLDI", "unsupported");
    assert_eq!(
        apply_json["label"],
        "input does not contain a patchable DLDI section"
    );
}

#[test]
fn patch_create_succeeds_for_gdiff_and_round_trips() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.gdiff");
    let output = temp.child("output.bin");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), vec![0x42; 700]).expect("fixture");

    let create_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "gdiff",
            "--output",
            patch.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );

    let create_json = parse_single_json_line(&create_output);
    assert_eq!(create_json["command"], "patch-create");
    assert_eq!(create_json["family"], "patch");
    assert_eq!(create_json["format"], "GDIFF");
    assert_eq!(create_json["requested_threads"], 8);
    assert_eq!(create_json["effective_threads"], 1);
    assert_eq!(create_json["used_parallelism"], false);
    assert_eq!(create_json["status"], "succeeded");

    let patch_bytes = fs::read(patch.path()).expect("patch");
    assert_eq!(&patch_bytes[..5], &[0xD1, 0xFF, 0xD1, 0xFF, 4]);
    assert_eq!(patch_bytes[5], 247);

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["family"], "patch");
    assert_eq!(apply_json["format"], "GDIFF");
    assert_eq!(apply_json["requested_threads"], 8);
    assert_eq!(apply_json["effective_threads"], 1);
    assert_eq!(apply_json["used_parallelism"], false);
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn patch_create_reports_unsupported_for_hdiffpatch() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.hdiff");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), vec![0x5a; 1024]).expect("fixture");

    let create_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "hdiffpatch",
            "--output",
            patch.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        2,
    );

    let create_json = parse_single_json_line(&create_output);
    assert_patch_envelope(
        &create_json,
        "patch-create",
        "HDiffPatch/HPatchZ",
        "unsupported",
    );
    assert!(
        create_json["label"]
            .as_str()
            .unwrap_or_default()
            .contains("patch creation is disabled")
    );
}

#[test]
fn patch_apply_hdiffpatch_reports_parallel_execution_for_multi_chunk_patch() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.hdiff");
    let output = temp.child("output.bin");
    let source = vec![0x5au8; 1024];
    fs::write(input.path(), &source).expect("fixture");
    fs::write(
        patch.path(),
        build_hdiff13_identity_patch_with_cover_and_rle(&source),
    )
    .expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["family"], "patch");
    assert_eq!(apply_json["format"], "HDiffPatch/HPatchZ");
    assert_eq!(apply_json["requested_threads"], 8);
    let effective_threads = apply_json["effective_threads"]
        .as_u64()
        .expect("effective_threads");
    assert!(effective_threads > 1);
    assert_eq!(apply_json["used_parallelism"], true);
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(fs::read(output.path()).expect("output"), source);
}

#[test]
fn patch_apply_hpatchz_sf20_reports_parallel_execution_for_multi_step_payload() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.hpatchz");
    let output = temp.child("output.bin");
    let source = vec![0x6bu8; 1024];
    fs::write(input.path(), &source).expect("fixture");
    fs::write(
        patch.path(),
        build_hdiffsf20_nocomp_identity_two_steps(&source),
    )
    .expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["family"], "patch");
    assert_eq!(apply_json["format"], "HDiffPatch/HPatchZ");
    assert_eq!(apply_json["requested_threads"], 8);
    let effective_threads = apply_json["effective_threads"]
        .as_u64()
        .expect("effective_threads");
    assert!(effective_threads > 1);
    assert_eq!(apply_json["used_parallelism"], true);
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(fs::read(output.path()).expect("output"), source);
}

#[test]
fn patch_apply_hpatchz_sf20_stays_serial_when_thread_pool_build_fails() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.hpatchz");
    let output = temp.child("output.bin");
    let source = vec![0x6bu8; 1024];
    fs::write(input.path(), &source).expect("fixture");
    fs::write(
        patch.path(),
        build_hdiffsf20_nocomp_identity_two_steps(&source),
    )
    .expect("fixture");

    let apply_output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .env("ROM_WEAVER_TEST_THREAD_POOL_FAIL", "multi")
        .args([
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ])
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["format"], "HDiffPatch/HPatchZ");
    assert_eq!(apply_json["effective_threads"], 1);
    assert_eq!(apply_json["used_parallelism"], false);
    assert_eq!(apply_json["thread_fallback"], true);
    // The two-step payload has independent steps, so the only fallback cause is
    // the pool build failure, and it MUST be the reported reason.
    let reason = apply_json["thread_fallback_reason"]
        .as_str()
        .expect("thread fallback reason");
    assert!(
        reason.contains("forced thread pool build failure"),
        "{reason}"
    );
    assert!(!reason.contains("step-level"), "{reason}");
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(fs::read(output.path()).expect("output"), source);
}

#[test]
fn patch_apply_hpatchz_sf20_reports_parallel_fallback_for_single_step_payload() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.hpatchz");
    let output = temp.child("output.bin");
    let source = vec![0x33u8; 1024];
    fs::write(input.path(), &source).expect("fixture");
    fs::write(
        patch.path(),
        build_hdiffsf20_nocomp_identity_single_step_two_covers(&source),
    )
    .expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["family"], "patch");
    assert_eq!(apply_json["format"], "HDiffPatch/HPatchZ");
    assert_eq!(apply_json["requested_threads"], 8);
    assert_eq!(apply_json["effective_threads"], 1);
    assert_eq!(apply_json["used_parallelism"], false);
    assert_eq!(apply_json["thread_fallback"], true);
    assert!(
        apply_json["thread_fallback_reason"]
            .as_str()
            .expect("thread fallback reason")
            .contains("no independent step-level parallel work")
    );
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(fs::read(output.path()).expect("output"), source);
}

#[test]
fn patch_apply_hdiff19_directory_patch_reports_unsupported() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.hdiff");
    let output = temp.child("output.bin");
    fs::write(input.path(), b"any source bytes").expect("fixture");
    fs::write(patch.path(), build_hdiff19_nocomp_directory_patch()).expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        2,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(
        &apply_json,
        "patch-apply",
        "HDiffPatch/HPatchZ",
        "unsupported",
    );
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("directory patches (HDIFF19) are not supported")
    );
}

#[test]
fn patch_apply_hdiffw26_windowed_patch_reports_unsupported() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.hdiff");
    let output = temp.child("output.bin");
    fs::write(input.path(), b"any source bytes").expect("fixture");
    let mut windowed = b"HDIFFW26\x51\x00zstd&xxh128\0".to_vec();
    windowed.extend_from_slice(&[0; 16]);
    fs::write(patch.path(), windowed).expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        2,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_patch_envelope(
        &apply_json,
        "patch-apply",
        "HDiffPatch/HPatchZ",
        "unsupported",
    );
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("recognized but not supported: HDIFFW26 windowed patch")
    );
    assert!(!output.path().exists());
}

#[test]
fn patch_create_succeeds_for_xdelta_with_secondary_when_helpful() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.xdelta");
    let output = temp.child("output.bin");
    fs::copy(fixture_path("secondary-source.bin"), original.path()).expect("copy source fixture");
    fs::copy(fixture_path("secondary-target.bin"), modified.path()).expect("copy target fixture");

    let create_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "xdelta",
            "--output",
            patch.path().to_str().expect("path"),
            "--threads",
            "8",
            "--xdelta-secondary",
            "auto",
            "--jsonl",
        ],
        0,
    );

    let create_json = parse_single_json_line(&create_output);
    assert_eq!(create_json["command"], "patch-create");
    assert_eq!(create_json["family"], "patch");
    assert_eq!(create_json["format"], "xdelta");
    assert_eq!(create_json["requested_threads"], 8);
    assert!(
        (1..=8).contains(
            &create_json["effective_threads"]
                .as_u64()
                .expect("effective_threads")
        )
    );
    assert_eq!(create_json["used_parallelism"], true);
    assert_eq!(create_json["status"], "succeeded");

    let patch_bytes = fs::read(patch.path()).expect("patch");
    assert_eq!(&patch_bytes[..4], &[0xD6, 0xC3, 0xC4, 0x00]);
    assert_ne!(
        patch_bytes[4] & 0x01,
        0,
        "expected secondary-compressed xdelta output"
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["command"], "patch-apply");
    assert_eq!(apply_json["format"], "xdelta");
    assert_eq!(apply_json["status"], "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );
}

#[test]
fn probe_succeeds_for_valid_vcdiff_patch() {
    let temp = setup_temp_dir();
    let patch = build_patch(
        None,
        vec![TestWindow {
            win_indicator: 1 | 4,
            source_segment_size: Some(5),
            source_segment_position: Some(0),
            target_window_size: 5,
            checksum: Some(0x1234_5678),
            data: Vec::new(),
            inst: vec![21],
            addr: encode_all_varints(&[0]),
        }],
    );
    fs::write(temp.child("update.vcdiff").path(), patch).expect("fixture");

    let output = command_stdout(
        &[
            "probe",
            "--input",
            temp.child("update.vcdiff").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "probe", "VCDIFF", "succeeded");
    assert_eq!(json["details"]["patch"]["format"], "VCDIFF");
    assert_eq!(json["details"]["patch"]["minimum_source_size"], 5);
    assert_eq!(json["details"]["patch"]["target_size"], 5);
    assert_eq!(json["details"]["patch"]["record_count"], 1);
    assert_eq!(json["details"]["patch"]["source_window_count"], 1);
    assert_eq!(json["details"]["patch"]["target_window_count"], 0);
    assert_eq!(json["details"]["patch"]["window_checksum_count"], 1);
    assert!(json["details"]["patch"].get("window_adler32").is_none());
    assert!(
        json["details"]["patch"]
            .get("window_adler32_checksums")
            .is_none()
    );
}

#[test]
fn patch_validate_detects_xdelta_window_checksum_mismatch() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcabcabcabc").expect("fixture");
    let expected = b"abcabcZZabcabc";
    let patch = build_patch(
        Some(b"xdelta-cli"),
        vec![TestWindow {
            win_indicator: 0x01 | 0x04,
            source_segment_size: Some(12),
            source_segment_position: Some(0),
            target_window_size: expected.len() as u64,
            checksum: Some(adler32(expected) ^ 0x0000_0001),
            data: b"ZZ".to_vec(),
            inst: vec![22, 3, 22],
            addr: encode_all_varints(&[0, 6]),
        }],
    );
    fs::write(temp.child("update.xdelta").path(), patch).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.xdelta").path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-validate", "xdelta", "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("checksum mismatch")
    );
}

#[test]
fn patch_validate_succeeds_with_source_values() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");

    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let input_crc32 = checksum_value(original.path(), "crc32");
    let input_size = fs::metadata(original.path())
        .expect("metadata")
        .len()
        .to_string();
    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--expect-in",
            &format!("size={input_size}"),
            "--expect-in",
            &format!("crc32={input_crc32}"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-validate", "BPS", "succeeded");
    assert_eq!(json["details"]["patch_validation"]["preflight"], true);
    assert_eq!(json["details"]["patch_validation"]["status"], "passed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("patch validation passed"));
    assert!(label.contains("input size verified"));
    assert!(label.contains("input checksum(s) verified"));
}

#[test]
fn patch_validate_succeeds_for_native_validate_formats() {
    let temp = setup_temp_dir();

    fs::write(temp.child("ppf-input.bin").path(), b"abcabcabcabc").expect("fixture");
    fs::write(
        temp.child("update.ppf").path(),
        build_ppf1_patch(
            "cli validate patch",
            vec![TestPpfRecord {
                offset: 6,
                data: b"ZZ".to_vec(),
            }],
        ),
    )
    .expect("fixture");

    let mut gba_source = vec![0u8; APS_GBA_BLOCK_SIZE];
    for (index, byte) in gba_source.iter_mut().enumerate() {
        *byte = ((index * 17 + (index >> 5)) & 0xff) as u8;
    }
    let mut gba_target = gba_source.clone();
    gba_target[0x0123] ^= 0x3f;
    gba_target[0x8000] = 0x5a;
    fs::write(temp.child("input.gba").path(), &gba_source).expect("fixture");
    fs::write(
        temp.child("update.aps").path(),
        build_apsgba_patch(&gba_source, &gba_target),
    )
    .expect("fixture");

    fs::write(temp.child("gdiff-input.bin").path(), b"abcd").expect("fixture");
    fs::write(
        temp.child("update.gdiff").path(),
        build_gdiff_patch(vec![
            TestGdiffCommand::Copy { offset: 0, len: 2 },
            TestGdiffCommand::Data(b"XY".to_vec()),
            TestGdiffCommand::Copy { offset: 2, len: 2 },
        ]),
    )
    .expect("fixture");

    let hdiff_source = b"source bytes";
    let hdiff_target = b"target bytes for hdiffpatch";
    fs::write(temp.child("hdiff-input.bin").path(), hdiff_source).expect("fixture");
    fs::write(
        temp.child("update.hpatchz").path(),
        build_hdiff13_nocomp_patch(hdiff_source, hdiff_target),
    )
    .expect("fixture");

    for (input_name, patch_name, expected_format) in [
        ("ppf-input.bin", "update.ppf", "PPF"),
        ("input.gba", "update.aps", "APSGBA"),
        ("gdiff-input.bin", "update.gdiff", "GDIFF"),
        ("hdiff-input.bin", "update.hpatchz", "HDiffPatch/HPatchZ"),
    ] {
        let output = command_stdout(
            &[
                "patch",
                "validate",
                "--input",
                temp.child(input_name).path().to_str().expect("path"),
                "--patch",
                temp.child(patch_name).path().to_str().expect("path"),
                "--threads",
                "8",
                "--jsonl",
            ],
            0,
        );

        let json = parse_single_json_line(&output);
        assert_patch_envelope(&json, "patch-validate", expected_format, "succeeded");
        assert_eq!(json["details"]["patch_validation"]["status"], "passed");
        assert!(
            json["label"]
                .as_str()
                .expect("label")
                .contains("patch validation passed")
        );
    }
}

#[test]
fn patch_validate_rejects_apsgba_checksum_mismatch() {
    let temp = setup_temp_dir();
    let mut source = vec![0u8; APS_GBA_BLOCK_SIZE];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 17 + (index >> 5)) & 0xff) as u8;
    }
    let mut target = source.clone();
    target[0x0123] ^= 0x3f;
    fs::write(temp.child("input.gba").path(), &source).expect("fixture");
    fs::write(
        temp.child("update.aps").path(),
        build_apsgba_patch(&source, &target),
    )
    .expect("fixture");
    source[0x0100] ^= 0xff;
    fs::write(temp.child("wrong-input.gba").path(), &source).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            temp.child("wrong-input.gba").path().to_str().expect("path"),
            "--patch",
            temp.child("update.aps").path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-validate", "APSGBA", "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("input checksum mismatch for crc16 at offset")
    );
}

#[test]
fn patch_validate_independent_reports_all_passed() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    // Two BPS patches built from the SAME source both validate against that source.
    fs::write(temp.child("mod-a.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"hello cool world").expect("fixture");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    create_bps_patch(input.path(), temp.child("mod-a.bin").path(), patch_a.path());
    create_bps_patch(input.path(), temp.child("mod-b.bin").path(), patch_b.path());

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--independent",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-validate", "BPS", "succeeded");
    let validation = &json["details"]["patch_validation"];
    assert_eq!(validation["independent"], true);
    assert_eq!(validation["status"], "passed");
    assert_eq!(validation["patch_count"], 2);
    assert_eq!(validation["passed_count"], 2);
    assert_eq!(validation["failed_count"], 0);
    let per_patch = validation["per_patch"].as_array().expect("per_patch array");
    assert_eq!(per_patch.len(), 2);
    for (index, entry) in per_patch.iter().enumerate() {
        assert_eq!(entry["index"], index);
        assert_eq!(entry["status"], "passed");
        assert_eq!(entry["format"], "BPS");
    }
}

#[test]
fn patch_validate_independent_reports_mixed_without_aborting() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    // A good BPS built from `input` passes; a BPS built from a DIFFERENT source embeds a source
    // checksum that fails against `input` - but it must NOT abort the good patch's verdict.
    fs::write(temp.child("mod-good.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("other.bin").path(), b"totally other src").expect("fixture");
    fs::write(temp.child("mod-other.bin").path(), b"totally other dst").expect("fixture");
    let patch_good = temp.child("good.bps");
    let patch_bad = temp.child("bad.bps");
    create_bps_patch(
        input.path(),
        temp.child("mod-good.bin").path(),
        patch_good.path(),
    );
    create_bps_patch(
        temp.child("other.bin").path(),
        temp.child("mod-other.bin").path(),
        patch_bad.path(),
    );

    // A failing verdict exits 1, but every verdict is still reported.
    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_good.path().to_str().expect("path"),
            "--patch",
            patch_bad.path().to_str().expect("path"),
            "--independent",
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-validate");
    assert_eq!(json["status"], "failed");
    let validation = &json["details"]["patch_validation"];
    assert_eq!(validation["independent"], true);
    assert_eq!(validation["status"], "mixed");
    assert_eq!(validation["patch_count"], 2);
    assert_eq!(validation["passed_count"], 1);
    assert_eq!(validation["failed_count"], 1);
    let per_patch = validation["per_patch"].as_array().expect("per_patch array");
    assert_eq!(per_patch.len(), 2);
    assert_eq!(per_patch[0]["index"], 0);
    assert_eq!(per_patch[0]["status"], "passed");
    assert_eq!(per_patch[1]["index"], 1);
    assert_eq!(per_patch[1]["status"], "failed");
    assert!(
        !per_patch[1]["message"]
            .as_str()
            .expect("failure message")
            .is_empty()
    );
}

fn independent_validate_fixture(temp: &assert_fs::TempDir, fail: bool) -> Vec<String> {
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");
    fs::write(temp.child("mod-good.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("other.bin").path(), b"totally other src").expect("fixture");
    fs::write(temp.child("mod-other.bin").path(), b"totally other dst").expect("fixture");
    let good = temp.child("good.bps");
    let second = temp.child("second.bps");
    create_bps_patch(input.path(), temp.child("mod-good.bin").path(), good.path());
    if fail {
        create_bps_patch(
            temp.child("other.bin").path(),
            temp.child("mod-other.bin").path(),
            second.path(),
        );
    } else {
        create_bps_patch(
            input.path(),
            temp.child("mod-other.bin").path(),
            second.path(),
        );
    }
    [
        "patch",
        "validate",
        "--input",
        input.path().to_str().expect("path"),
        "--patch",
        good.path().to_str().expect("path"),
        "--patch",
        second.path().to_str().expect("path"),
        "--independent",
    ]
    .map(str::to_string)
    .to_vec()
}

#[test]
fn patch_validate_independent_exit_code_follows_verdicts() {
    for (fail, code) in [(true, 1), (false, 0)] {
        let temp = setup_temp_dir();
        let base = independent_validate_fixture(&temp, fail);
        let run = |extra: Option<&str>| {
            let mut args: Vec<&str> = base.iter().map(String::as_str).collect();
            args.extend(extra);
            command_stdout(&args, code)
        };
        run(None);
        let json: serde_json::Value =
            serde_json::from_slice(&run(Some("--json"))).expect("json document");
        assert_eq!(json["exit_code"], code);
        assert_eq!(
            json["status"],
            if fail { "failed" } else { "succeeded" },
            "{json}"
        );
        let verdicts = &json["details"]["patch_validation"];
        assert_eq!(verdicts["failed_count"], u64::from(fail));
        assert_eq!(
            verdicts["per_patch"].as_array().expect("per_patch").len(),
            2
        );
        let line = parse_single_json_line(&run(Some("--jsonl")));
        assert_eq!(line["status"], if fail { "failed" } else { "succeeded" });
    }
}

#[test]
fn patch_validate_plan_reports_endpoint_resolution_failure_without_aborting() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let good_target = temp.child("good-target.bin");
    let named_target = temp.child("named-target.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");
    fs::write(good_target.path(), b"hello new world").expect("fixture");
    fs::write(named_target.path(), b"hello RUP world").expect("fixture");

    let good_patch = temp.child("good.bps");
    create_bps_patch(input.path(), good_target.path(), good_patch.path());
    let named_patch = temp.child("named.rup");
    create_rup_patch(input.path(), named_target.path(), named_patch.path());
    let mut named_bytes = fs::read(named_patch.path()).expect("RUP patch");
    assert_eq!(named_bytes[0x800], 0x01, "RUP open-file command");
    assert_eq!(named_bytes[0x801], 0x00, "empty RUP file name");
    let name = b"nested.bin";
    named_bytes.splice(
        0x801..0x802,
        [1, name.len() as u8]
            .into_iter()
            .chain(name.iter().copied()),
    );
    fs::write(named_patch.path(), named_bytes).expect("named RUP patch");

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            good_patch.path().to_str().expect("path"),
            "--patch",
            named_patch.path().to_str().expect("path"),
            "--plan",
            "--jsonl",
        ],
        0,
    );

    let validation = &plan["details"]["patch_validation"];
    assert_eq!(validation["status"], "mixed");
    assert_eq!(validation["passed_count"], 1);
    assert_eq!(validation["failed_count"], 1);
    let per_patch = validation["per_patch"].as_array().expect("per_patch array");
    assert_eq!(per_patch[0]["input_verdict"], "passed");
    assert_eq!(per_patch[1]["input_verdict"], "failed");
    assert!(
        per_patch[1]["message"]
            .as_str()
            .expect("failure message")
            .contains("named file entries")
    );

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            good_patch.path().to_str().expect("path"),
            "--patch",
            named_patch.path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        2,
    );
    let apply = parse_single_json_line(&apply_output);
    assert_patch_envelope(&apply, "patch-apply", "RUP", "unsupported");
    assert!(
        apply["label"]
            .as_str()
            .expect("label")
            .contains("named file entries")
    );
}

#[test]
fn patch_validate_plan_resolves_same_base_patches() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    // Two BPS patches authored against the SAME source: both resolve to the
    // base, verify against it once, and neither is falsely chained.
    fs::write(temp.child("mod-a.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"hello cool world").expect("fixture");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    create_bps_patch(input.path(), temp.child("mod-a.bin").path(), patch_a.path());
    create_bps_patch(input.path(), temp.child("mod-b.bin").path(), patch_b.path());

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--default-patch-basis",
            "auto",
            "--plan",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-validate", "BPS", "succeeded");
    let validation = &json["details"]["patch_validation"];
    assert_eq!(validation["plan"], true);
    assert_eq!(validation["status"], "passed");
    assert_eq!(validation["patch_count"], 2);
    assert_eq!(validation["passed_count"], 2);
    assert_eq!(validation["failed_count"], 0);
    assert!(validation["suggested_order"].is_null());
    let per_patch = validation["per_patch"].as_array().expect("per_patch array");
    assert_eq!(per_patch.len(), 2);
    for entry in per_patch {
        assert_eq!(entry["basis"], "base");
        assert_eq!(entry["input_verdict"], "passed");
        assert_eq!(entry["matched"]["kind"], "base");
        assert_eq!(entry["matched"]["variant"], "raw");
    }
    assert_eq!(per_patch[1]["basis_source"], "inferred_base");
    // The last patch's embedded target describes patch(base), not the
    // combined result of both patches.
    let outputs = validation["output_verification"]
        .as_array()
        .expect("output_verification array");
    let embedded = outputs
        .iter()
        .find(|entry| entry["source"] == "embedded target checks")
        .expect("embedded target entry");
    assert_eq!(embedded["enforceable"], false);
}

#[test]
fn patch_validate_plan_verifies_checksumless_alternatives_against_base() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"ORIGINAL-ROM\n").expect("fixture");

    // Two IPS patches, each an alternative edit of the SAME base byte. IPS carries no source
    // checksum. Auto falls back to the original ROM for checksumless IPS
    // patches, so both alternatives verify regardless of their order.
    fs::write(temp.child("mod-a.bin").path(), b"ORIGINXL-ROM\n").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"ORIGINYL-ROM\n").expect("fixture");
    let patch_a = temp.child("alt-a.ips");
    let patch_b = temp.child("alt-b.ips");
    create_ips_patch(input.path(), temp.child("mod-a.bin").path(), patch_a.path());
    create_ips_patch(input.path(), temp.child("mod-b.bin").path(), patch_b.path());

    for order in [[&patch_a, &patch_b], [&patch_b, &patch_a]] {
        let output = command_stdout(
            &[
                "patch",
                "validate",
                "--input",
                input.path().to_str().expect("path"),
                "--patch",
                order[0].path().to_str().expect("path"),
                "--patch",
                order[1].path().to_str().expect("path"),
                "--plan",
                "--jsonl",
            ],
            0,
        );

        let json = parse_single_json_line(&output);
        assert_patch_envelope(&json, "patch-validate", "IPS", "succeeded");
        let validation = &json["details"]["patch_validation"];
        assert_eq!(validation["status"], "passed");
        assert_eq!(validation["passed_count"], 2);
        assert_eq!(validation["failed_count"], 0);
        let per_patch = validation["per_patch"].as_array().expect("per_patch array");
        assert_eq!(per_patch.len(), 2);
        for entry in per_patch {
            assert_eq!(entry["basis"], "base");
            assert_eq!(entry["basis_source"], "default");
            assert_eq!(entry["input_verdict"], "passed");
            assert_eq!(entry["matched"]["kind"], "none");
        }
    }
}

#[test]
fn patch_validate_plan_defers_mid_chain_patch() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    // A true chain: b was authored against a's output. b must be deferred,
    // never dry-run against the original input (the false "invalid" the
    // independent mode reports today).
    fs::write(temp.child("mod-a.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"hello newer world").expect("fixture");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    create_bps_patch(input.path(), temp.child("mod-a.bin").path(), patch_a.path());
    create_bps_patch(
        temp.child("mod-a.bin").path(),
        temp.child("mod-b.bin").path(),
        patch_b.path(),
    );

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--default-patch-basis",
            "auto",
            "--plan",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "patch-validate", "BPS", "succeeded");
    let validation = &json["details"]["patch_validation"];
    assert_eq!(validation["status"], "passed");
    assert_eq!(validation["passed_count"], 1);
    assert_eq!(validation["failed_count"], 0);
    let per_patch = validation["per_patch"].as_array().expect("per_patch array");
    assert_eq!(per_patch[0]["basis"], "base");
    assert_eq!(per_patch[0]["input_verdict"], "passed");
    assert_eq!(per_patch[1]["basis"], "previous");
    assert_eq!(per_patch[1]["basis_source"], "inferred_chain");
    assert_eq!(per_patch[1]["input_verdict"], "chain_deferred");
    assert_eq!(per_patch[1]["matched"]["kind"], "patch_output");
    assert_eq!(per_patch[1]["matched"]["index"], 0);
    // An unbroken statically-proven chain makes the last embedded target
    // enforceable for the final output.
    let outputs = validation["output_verification"]
        .as_array()
        .expect("output_verification array");
    let embedded = outputs
        .iter()
        .find(|entry| entry["source"] == "embedded target checks")
        .expect("embedded target entry");
    assert_eq!(embedded["enforceable"], true);
}

#[test]
fn patch_validate_plan_suggests_reorder_for_out_of_order_chain() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    // p1: base -> m1, p2: m1 -> m2, p3: m2 -> m3, passed as [p1, p3, p2].
    fs::write(temp.child("m1.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("m2.bin").path(), b"hello newer world").expect("fixture");
    fs::write(temp.child("m3.bin").path(), b"hello newest world").expect("fixture");
    let patch_1 = temp.child("p1.bps");
    let patch_2 = temp.child("p2.bps");
    let patch_3 = temp.child("p3.bps");
    create_bps_patch(input.path(), temp.child("m1.bin").path(), patch_1.path());
    create_bps_patch(
        temp.child("m1.bin").path(),
        temp.child("m2.bin").path(),
        patch_2.path(),
    );
    create_bps_patch(
        temp.child("m2.bin").path(),
        temp.child("m3.bin").path(),
        patch_3.path(),
    );

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_1.path().to_str().expect("path"),
            "--patch",
            patch_3.path().to_str().expect("path"),
            "--patch",
            patch_2.path().to_str().expect("path"),
            "--default-patch-basis",
            "auto",
            "--plan",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    let validation = &json["details"]["patch_validation"];
    let per_patch = validation["per_patch"].as_array().expect("per_patch array");
    // p3 (at position 1) expects p2's output (at position 2).
    assert_eq!(per_patch[1]["expected_predecessor"], 2);
    assert_eq!(per_patch[1]["input_verdict"], "chain_deferred");
    assert_eq!(validation["suggested_order"], serde_json::json!([0, 2, 1]));
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("suggested patch order: 1, 3, 2")
    );
}

fn run_same_base_chain_contract(format: &str, extension: &str, expected_format: &str) {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"0123456789abcdef").expect("fixture");

    fs::write(temp.child("mod-a.bin").path(), b"0123AA6789abcdef").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"0123456789abZZef").expect("fixture");
    let patch_a = temp.child(format!("update-a.{extension}"));
    let patch_b = temp.child(format!("update-b.{extension}"));
    for (modified, patch) in [
        (temp.child("mod-a.bin"), &patch_a),
        (temp.child("mod-b.bin"), &patch_b),
    ] {
        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                input.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--format",
                format,
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );
    }

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--plan",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&plan, "patch-validate", expected_format, "succeeded");
    let planned = plan["details"]["patch_validation"]["per_patch"]
        .as_array()
        .expect("per_patch array");
    assert_eq!(planned.len(), 2);
    for entry in planned {
        assert_eq!(entry["basis"], "base");
        assert_eq!(entry["matched"]["kind"], "base");
        assert_eq!(entry["matched"]["variant"], "raw");
    }
    assert_eq!(planned[1]["basis_source"], "inferred_base");

    let strict_output = temp.child("output-strict.bin");
    let strict = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--output",
            strict_output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&strict, "patch-apply", expected_format, "succeeded");

    let ignore_output = temp.child("output-ignore.bin");
    let ignored = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--output",
            ignore_output.path().to_str().expect("path"),
            "--no-compress",
            "--ignore-checksum-validation",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&ignored, "patch-apply", expected_format, "succeeded");
    let expected = b"0123AA6789abZZef";
    assert_eq!(
        fs::read(strict_output.path()).expect("strict output"),
        expected
    );
    assert_eq!(
        fs::read(ignore_output.path()).expect("ignore output"),
        expected
    );
}

#[test]
fn patch_apply_same_base_bps_chain_succeeds_in_strict_mode() {
    run_same_base_chain_contract("bps", "bps", "BPS");
}

#[test]
fn patch_apply_same_base_solid_chain_uses_plan_basis() {
    run_same_base_chain_contract("solid", "solid", "SOLID");
}

#[test]
fn patch_apply_same_base_rup_chain_uses_plan_basis() {
    run_same_base_chain_contract("rup", "rup", "RUP");
}

#[test]
fn patch_validate_plan_hashes_headerless_md5_and_sha1_variants() {
    let temp = setup_temp_dir();
    let payload = temp.child("base.sfc");
    let mut payload_bytes = vec![0u8; 32 * 1024];
    for (index, byte) in payload_bytes.iter_mut().enumerate() {
        *byte = ((index * 17 + 3) & 0xff) as u8;
    }
    fs::write(payload.path(), &payload_bytes).expect("fixture");

    let input = temp.child("base.smc");
    let mut headered = vec![0x5au8; 0x200];
    headered.extend_from_slice(&payload_bytes);
    fs::write(input.path(), &headered).expect("fixture");
    let mut first_modified = headered.clone();
    first_modified[0x200 + 11] ^= 0x44;
    let first_modified_path = temp.child("first-modified.smc");
    fs::write(first_modified_path.path(), first_modified).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(input.path(), first_modified_path.path(), first_patch.path());

    let mut second_modified = payload_bytes.clone();
    second_modified[29] ^= 0x91;
    let second_modified_path = temp.child("second-modified.sfc");
    fs::write(second_modified_path.path(), second_modified).expect("fixture");

    for algorithm in ["md5", "sha1"] {
        let digest = checksum_value(payload.path(), algorithm);
        let second_patch = temp.child(format!("second [{algorithm}:{digest}].ips"));
        create_ips_patch(
            payload.path(),
            second_modified_path.path(),
            second_patch.path(),
        );
        let plan = run_single_json_event(
            &[
                "patch",
                "validate",
                "--input",
                input.path().to_str().expect("path"),
                "--patch",
                first_patch.path().to_str().expect("path"),
                "--patch",
                second_patch.path().to_str().expect("path"),
                "--plan",
                "--jsonl",
            ],
            0,
        );
        let second = &plan["details"]["patch_validation"]["per_patch"][1];
        assert_eq!(second["basis"], "base", "{algorithm} plan: {plan}");
        assert_eq!(
            second["input_verdict"], "passed",
            "{algorithm} plan: {plan}"
        );
        assert_eq!(
            second["matched"]["kind"], "base",
            "{algorithm} plan: {plan}"
        );
        assert_eq!(
            second["matched"]["variant"], "headerless",
            "{algorithm} plan: {plan}"
        );
    }
}

#[test]
fn patch_validate_plan_accepts_declared_headerless_size() {
    let temp = setup_temp_dir();
    let payload_bytes = vec![0x3cu8; 32 * 1024];
    let payload = temp.child("base.sfc");
    fs::write(payload.path(), &payload_bytes).expect("fixture");

    let input = temp.child("base.smc");
    let mut headered = vec![0x5au8; 0x200];
    headered.extend_from_slice(&payload_bytes);
    fs::write(input.path(), headered).expect("fixture");

    let mut modified_bytes = payload_bytes;
    modified_bytes[29] ^= 0x91;
    let modified = temp.child("modified.sfc");
    fs::write(modified.path(), modified_bytes).expect("fixture");
    let patch = temp.child("headerless [size:32768].ips");
    create_ips_patch(payload.path(), modified.path(), patch.path());

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let verdict = &plan["details"]["patch_validation"]["per_patch"][0];
    assert_eq!(verdict["basis"], "base");
    assert_eq!(verdict["input_verdict"], "passed");
    assert_eq!(verdict["matched"]["variant"], "headerless");
}

/// APSGBA and DPS pin only endpoint sizes. A patch made against the headered
/// ROM fits its raw size; the headerless sibling's different size must not
/// turn that into an input mismatch.
#[test]
fn patch_validate_plan_accepts_size_only_endpoints_of_headered_nes() {
    let temp = setup_temp_dir();
    let payload: Vec<u8> = (0..24 * 1024).map(|index| (index * 7 + 1) as u8).collect();
    let input = temp.child("original.nes");
    let headered = with_nes_header(&payload);
    fs::write(input.path(), &headered).expect("fixture");
    let mut expected = headered.clone();
    expected[0x10 + 300] ^= 0x5a;
    let modified = temp.child("expected.nes");
    fs::write(modified.path(), &expected).expect("fixture");
    let mut wrong_content = headered.clone();
    wrong_content[0x10 + 301] ^= 0x01;
    let wrong_content_input = temp.child("wrong-content.nes");
    fs::write(wrong_content_input.path(), wrong_content).expect("fixture");
    let wrong_size_input = temp.child("wrong-size.nes");
    fs::write(wrong_size_input.path(), &headered[..headered.len() - 1024]).expect("fixture");

    let plan_verdict = |input: &std::path::Path, patch: &std::path::Path, basis: &[&str]| {
        let args = [
            &["patch", "validate", "--input"][..],
            &[input.to_str().expect("path")],
            &[
                "--patch",
                patch.to_str().expect("path"),
                "--plan",
                "--jsonl",
            ],
            basis,
        ]
        .concat();
        let plan = parse_single_json_line(
            &Command::cargo_bin("rom-weaver")
                .expect("binary")
                .args(normalize_cli_args(&args))
                .output()
                .expect("run")
                .stdout,
        );
        plan["details"]["patch_validation"]["per_patch"][0]["input_verdict"].clone()
    };

    for format in ["apsgba", "dps"] {
        let patch = temp.child(format!("change.{format}"));
        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                input.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--format",
                format,
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );

        for basis in [&[][..], &["--patch-basis", "base"][..]] {
            assert_eq!(
                plan_verdict(input.path(), patch.path(), basis),
                "passed",
                "{format} {basis:?}"
            );
        }
        assert_eq!(
            plan_verdict(wrong_size_input.path(), patch.path(), &[]),
            "failed",
            "{format} wrong size"
        );

        let output = temp.child(format!("roundtrip-{format}.nes"));
        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                input.path().to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--patch-basis",
                "base",
                "--output",
                output.path().to_str().expect("path"),
                "--no-compress",
                "--jsonl",
            ],
            0,
        );
        assert_eq!(
            fs::read(output.path()).expect("output"),
            expected,
            "{format}"
        );
    }
    // APSGBA's per-block crc16s still reject same-size wrong content.
    assert_eq!(
        plan_verdict(
            wrong_content_input.path(),
            temp.child("change.apsgba").path(),
            &[]
        ),
        "failed"
    );
}

#[test]
fn patch_apply_mixed_header_chain_enforces_inferred_headerless_base() {
    let temp = setup_temp_dir();
    let payload = temp.child("base.sfc");
    let mut payload_bytes = vec![0u8; 32 * 1024];
    for (index, byte) in payload_bytes.iter_mut().enumerate() {
        *byte = ((index * 13 + 7) & 0xff) as u8;
    }
    fs::write(payload.path(), &payload_bytes).expect("fixture");

    let input = temp.child("base.nes");
    let headered = with_nes_header(&payload_bytes);
    fs::write(input.path(), &headered).expect("fixture");

    let mut first_modified = headered.clone();
    first_modified[0x10 + 41] ^= 0x31;
    let first_modified_path = temp.child("first-modified.nes");
    fs::write(first_modified_path.path(), &first_modified).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(input.path(), first_modified_path.path(), first_patch.path());

    let mut second_modified = payload_bytes.clone();
    second_modified[97] ^= 0x62;
    let second_modified_path = temp.child("second-modified.sfc");
    fs::write(second_modified_path.path(), &second_modified).expect("fixture");
    let second_patch = temp.child("second.solid");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            payload.path().to_str().expect("path"),
            "--modified",
            second_modified_path.path().to_str().expect("path"),
            "--format",
            "solid",
            "--output",
            second_patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let per_patch = plan["details"]["patch_validation"]["per_patch"]
        .as_array()
        .expect("per_patch array");
    assert_eq!(per_patch[0]["input_verdict"], "passed", "plan: {plan}");
    assert_eq!(per_patch[0]["matched"]["variant"], "raw", "plan: {plan}");
    assert_eq!(per_patch[1]["input_verdict"], "passed", "plan: {plan}");
    assert_eq!(
        per_patch[1]["matched"]["variant"], "headerless",
        "plan: {plan}"
    );

    let output = temp.child("output.bin");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--patch-header",
            "keep",
            "--patch-header",
            "auto",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "SOLID", "succeeded");
    let mut expected = payload_bytes;
    expected[41] ^= 0x31;
    expected[97] ^= 0x62;
    assert_eq!(
        fs::read(output.path()).expect("output"),
        with_nes_header(&expected)
    );

    let ignored_output = temp.child("output-ignore.bin");
    let ignored = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--patch-header",
            "keep",
            "--patch-header",
            "auto",
            "--output",
            ignored_output.path().to_str().expect("path"),
            "--no-compress",
            "--ignore-checksum-validation",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&ignored, "patch-apply", "SOLID", "succeeded");
    assert_eq!(
        fs::read(ignored_output.path()).expect("ignore output"),
        fs::read(output.path()).expect("strict output"),
        "ignore mode must preserve strict mode's inferred header representation"
    );

    let rejected = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--patch-header",
            "keep",
            "--patch-header",
            "keep",
            "--output",
            temp.child("rejected.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    assert!(
        rejected["label"]
            .as_str()
            .expect("label")
            .contains("patch.base.header_mode_mismatch"),
        "unexpected failure: {rejected}"
    );
}

#[test]
fn patch_validate_plan_disables_declared_output_after_preflight_failure() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("malformed.ips");
    fs::write(input.path(), b"original input").expect("fixture");
    fs::write(patch.path(), b"PATCH").expect("fixture");

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--patch-output-check",
            "crc32=00000000",
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let validation = &plan["details"]["patch_validation"];
    assert_eq!(validation["per_patch"][0]["input_verdict"], "failed");
    let declared = validation["output_verification"]
        .as_array()
        .expect("output_verification array")
        .iter()
        .find(|entry| entry["source"] == "declared output checks")
        .expect("declared output entry");
    assert_eq!(declared["enforceable"], false, "plan: {plan}");
    assert_eq!(
        declared["standdown_reason"],
        "an upstream patch is out of order or failed its input checks"
    );
}

#[test]
fn patch_apply_base_step_restores_original_headered_representation() {
    let temp = setup_temp_dir();
    let mut payload_bytes = vec![0u8; 32 * 1024];
    for (index, byte) in payload_bytes.iter_mut().enumerate() {
        *byte = ((index * 19 + 5) & 0xff) as u8;
    }
    let payload = temp.child("base.sfc");
    fs::write(payload.path(), &payload_bytes).expect("fixture");

    let headered_base = with_nes_header(&payload_bytes);
    let input = temp.child("base.nes");
    fs::write(input.path(), &headered_base).expect("fixture");

    let mut first_target_bytes = payload_bytes.clone();
    first_target_bytes[41] ^= 0x31;
    let first_target = temp.child("first-target.sfc");
    fs::write(first_target.path(), &first_target_bytes).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(payload.path(), first_target.path(), first_patch.path());

    let mut second_target_bytes = headered_base;
    second_target_bytes[0x10 + 97] ^= 0x62;
    let second_target = temp.child("second-target.nes");
    fs::write(second_target.path(), &second_target_bytes).expect("fixture");
    let second_patch = temp.child("second.bps");
    create_bps_patch(input.path(), second_target.path(), second_patch.path());

    let output = temp.child("output.nes");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "BPS", "succeeded");

    let mut expected = payload_bytes;
    expected[41] ^= 0x31;
    expected[97] ^= 0x62;
    assert_eq!(
        fs::read(output.path()).expect("output"),
        with_nes_header(&expected)
    );
}

#[test]
fn patch_apply_declared_rup_reverse_base_step_honors_planned_direction() {
    let temp = setup_temp_dir();
    let base = temp.child("base.bin");
    let base_bytes = b"0123456789abcdefghij".to_vec();
    fs::write(base.path(), &base_bytes).expect("fixture");

    let mut first_modified = base_bytes.clone();
    first_modified[2] = b'X';
    let first_modified_path = temp.child("first-modified.bin");
    fs::write(first_modified_path.path(), &first_modified).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(base.path(), first_modified_path.path(), first_patch.path());

    let mut reverse_target = base_bytes[..12].to_vec();
    reverse_target[8] = b'Y';
    let reverse_target_path = temp.child("reverse-target.bin");
    fs::write(reverse_target_path.path(), &reverse_target).expect("fixture");
    let reverse_patch = temp.child("reverse.rup");
    // The patch is authored short -> base. Applying it to base is therefore
    // RUP undo/reverse, including the shrinking overflow direction.
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            reverse_target_path.path().to_str().expect("path"),
            "--modified",
            base.path().to_str().expect("path"),
            "--format",
            "rup",
            "--output",
            reverse_patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            base.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            reverse_patch.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let second = &plan["details"]["patch_validation"]["per_patch"][1];
    assert_eq!(second["basis"], "base");
    assert_eq!(second["basis_source"], "declared");
    assert_eq!(second["execution"]["variant"], 0);
    assert_eq!(second["execution"]["direction"], "reverse");

    let single_output = temp.child("single-ignore.bin");
    let single = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            base.path().to_str().expect("path"),
            "--patch",
            reverse_patch.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--output",
            single_output.path().to_str().expect("path"),
            "--no-compress",
            "--ignore-checksum-validation",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&single, "patch-apply", "RUP", "succeeded");
    assert_eq!(
        fs::read(single_output.path()).expect("single output"),
        reverse_target
    );

    let output = temp.child("output.bin");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            base.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            reverse_patch.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");
    reverse_target[2] = b'X';
    assert_eq!(fs::read(output.path()).expect("output"), reverse_target);

    let ignored_output = temp.child("output-ignore.bin");
    let ignored = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            base.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            reverse_patch.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--output",
            ignored_output.path().to_str().expect("path"),
            "--no-compress",
            "--ignore-checksum-validation",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&ignored, "patch-apply", "RUP", "succeeded");
    assert_eq!(
        fs::read(ignored_output.path()).expect("ignored output"),
        reverse_target
    );
}

#[test]
fn patch_apply_rup_revert_step_uses_previous_rule() {
    let temp = setup_temp_dir();
    let base = temp.child("base.bin");
    let base_bytes = b"0123456789abcdefghij".to_vec();
    fs::write(base.path(), &base_bytes).expect("fixture");

    let mut intermediate_bytes = base_bytes.clone();
    intermediate_bytes[2] = b'X';
    let intermediate = temp.child("intermediate.bin");
    fs::write(intermediate.path(), &intermediate_bytes).expect("fixture");
    let first_patch = temp.child("forward.bps");
    create_bps_patch(base.path(), intermediate.path(), first_patch.path());

    // The base is this RUP's target, so endpoint discovery sees a reverse hit.
    // The previous rule still makes this ordinary revert consume the first
    // patch's output.
    let revert_patch = temp.child("revert.rup");
    create_rup_patch(intermediate.path(), base.path(), revert_patch.path());

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            base.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            revert_patch.path().to_str().expect("path"),
            "--default-patch-basis",
            "previous",
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let second = &plan["details"]["patch_validation"]["per_patch"][1];
    assert_eq!(second["basis"], "previous", "plan: {plan}");
    assert_eq!(second["basis_source"], "declared", "plan: {plan}");

    let output = temp.child("output.bin");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            base.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            revert_patch.path().to_str().expect("path"),
            "--default-patch-basis",
            "previous",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");
    assert_eq!(fs::read(output.path()).expect("output"), base_bytes);
}

#[test]
fn patch_apply_typed_rup_base_step_uses_handler_normalized_n64_identity() {
    let temp = setup_temp_dir();
    let base_native = vec![
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let base_v64 = byte_swap_pairs(&base_native);
    let input = temp.child("base.v64");
    fs::write(input.path(), &base_v64).expect("fixture");

    let mut first_modified_v64 = base_v64.clone();
    first_modified_v64[0] ^= 0x31; // Break the magic before the typed RUP step.
    let first_modified = temp.child("first-modified.v64");
    fs::write(first_modified.path(), &first_modified_v64).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(input.path(), first_modified.path(), first_patch.path());

    let native_base = temp.child("base.z64");
    fs::write(native_base.path(), &base_native).expect("fixture");
    let mut rup_target_native = base_native.clone();
    rup_target_native[10] ^= 0x62;
    let rup_target = temp.child("rup-target.z64");
    fs::write(rup_target.path(), &rup_target_native).expect("fixture");
    let typed_rup = temp.child("typed.rup");
    create_rup_patch(native_base.path(), rup_target.path(), typed_rup.path());
    set_single_rup_rom_type(typed_rup.path(), 4); // MultiPatch ROM type: N64.

    let output = temp.child("output.v64");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            typed_rup.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");

    let mut expected = base_native;
    expected[1] ^= 0x31;
    expected[10] ^= 0x62;
    assert_eq!(
        fs::read(output.path()).expect("output"),
        byte_swap_pairs(&expected)
    );
}

#[test]
fn patch_apply_single_typed_rup_restores_original_n64_order() {
    let temp = setup_temp_dir();
    let base_native = vec![
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let input = temp.child("base.v64");
    fs::write(input.path(), byte_swap_pairs(&base_native)).expect("fixture");

    let native_base = temp.child("base.z64");
    fs::write(native_base.path(), &base_native).expect("fixture");
    let mut target_native = base_native;
    target_native[10] ^= 0x62;
    let target = temp.child("target.z64");
    fs::write(target.path(), &target_native).expect("fixture");
    let patch = temp.child("typed.rup");
    create_rup_patch(native_base.path(), target.path(), patch.path());
    set_single_rup_rom_type(patch.path(), 4);

    let output = temp.child("output.v64");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        byte_swap_pairs(&target_native)
    );
}

#[test]
fn patch_apply_single_typed_rup_restores_original_little_endian_n64_order() {
    let temp = setup_temp_dir();
    let base_native = vec![
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let input = temp.child("base.n64");
    fs::write(input.path(), reverse_n64_words(&base_native)).expect("fixture");

    let native_base = temp.child("base.z64");
    fs::write(native_base.path(), &base_native).expect("fixture");
    let mut target_native = base_native;
    target_native[10] ^= 0x62;
    let target = temp.child("target.z64");
    fs::write(target.path(), &target_native).expect("fixture");
    let patch = temp.child("typed.rup");
    create_rup_patch(native_base.path(), target.path(), patch.path());
    set_single_rup_rom_type(patch.path(), 4);

    let output = temp.child("output.n64");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        reverse_n64_words(&target_native)
    );
}

#[test]
fn patch_apply_first_typed_rup_uses_prepared_n64_order_hint() {
    let temp = setup_temp_dir();
    let base_native = vec![
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let input = temp.child("base.v64");
    fs::write(input.path(), byte_swap_pairs(&base_native)).expect("fixture");

    let native_base = temp.child("base.z64");
    fs::write(native_base.path(), &base_native).expect("fixture");
    let mut rup_target_native = base_native.clone();
    rup_target_native[10] ^= 0x62;
    let rup_target = temp.child("rup-target.z64");
    fs::write(rup_target.path(), &rup_target_native).expect("fixture");
    let typed_rup = temp.child("typed.rup");
    create_rup_patch(native_base.path(), rup_target.path(), typed_rup.path());
    set_single_rup_rom_type(typed_rup.path(), 4);

    let mut final_native = rup_target_native;
    final_native[14] ^= 0x45;
    let final_path = temp.child("final.z64");
    fs::write(final_path.path(), &final_native).expect("fixture");
    let second_patch = temp.child("second.bps");
    create_bps_patch(rup_target.path(), final_path.path(), second_patch.path());

    let output = temp.child("output.v64");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            typed_rup.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--default-patch-basis",
            "auto",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "BPS", "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        byte_swap_pairs(&final_native)
    );
}

#[test]
fn patch_apply_selected_snes_rup_base_step_uses_normalized_forward_endpoint() {
    let temp = setup_temp_dir();
    let mut interleaved_base = vec![0u8; 0x10000];
    for (index, byte) in interleaved_base.iter_mut().enumerate() {
        *byte = ((index * 7) & 0xff) as u8;
    }
    interleaved_base[0x7fd5] = 1;
    interleaved_base[0x7fdc..0x7fde].copy_from_slice(&0x1357u16.to_le_bytes());
    interleaved_base[0x7fde..0x7fe0].copy_from_slice(&0xeca8u16.to_le_bytes());
    let input = temp.child("base.smc");
    fs::write(input.path(), &interleaved_base).expect("fixture");

    let mut first_target = interleaved_base.clone();
    first_target[0x20] ^= 0x45;
    let first_target_path = temp.child("first-target.smc");
    fs::write(first_target_path.path(), &first_target).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(input.path(), first_target_path.path(), first_patch.path());

    let native_base = deinterleave_snes_payload(&interleaved_base);
    let native_base_path = temp.child("base.sfc");
    fs::write(native_base_path.path(), &native_base).expect("fixture");
    let mut rup_target = native_base.clone();
    rup_target[0x100] ^= 0x33;
    let rup_target_path = temp.child("rup-target.sfc");
    fs::write(rup_target_path.path(), &rup_target).expect("fixture");
    let rup_patch = temp.child("typed-snes.rup");
    create_rup_patch(
        native_base_path.path(),
        rup_target_path.path(),
        rup_patch.path(),
    );
    set_single_rup_rom_type(rup_patch.path(), 3);

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            rup_patch.path().to_str().expect("path"),
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let second = &plan["details"]["patch_validation"]["per_patch"][1];
    assert_eq!(second["basis"], "base");
    assert_eq!(second["execution"]["variant"], 0);
    assert_eq!(second["execution"]["direction"], "forward");

    let output = temp.child("output.sfc");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            rup_patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");
    let mut expected = deinterleave_snes_payload(&first_target);
    expected[0x100] ^= 0x33;
    assert_eq!(fs::read(output.path()).expect("output"), expected);
}

#[test]
fn patch_apply_declared_unif_rup_base_step_uses_normalized_reverse_endpoint() {
    let temp = setup_temp_dir();
    let base = unif_fixture(b"PRG1", b"CHR1");
    let input = temp.child("base.unif");
    fs::write(input.path(), &base).expect("fixture");

    let mut first_target = base.clone();
    first_target[0x28] = b'K';
    let first_target_path = temp.child("first-target.unif");
    fs::write(first_target_path.path(), &first_target).expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(input.path(), first_target_path.path(), first_patch.path());

    let rup_original = temp.child("rup-original.bin");
    let rup_modified = temp.child("rup-modified.bin");
    fs::write(rup_original.path(), b"PRG2CHR2").expect("fixture");
    fs::write(rup_modified.path(), b"PRG1CHR1").expect("fixture");
    let rup_patch = temp.child("typed-unif.rup");
    create_rup_patch(rup_original.path(), rup_modified.path(), rup_patch.path());
    set_single_rup_rom_type(rup_patch.path(), 1);

    let plan = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            rup_patch.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let second = &plan["details"]["patch_validation"]["per_patch"][1];
    assert_eq!(second["basis"], "base");
    assert_eq!(second["basis_source"], "declared");
    assert_eq!(second["execution"]["variant"], 0);
    assert_eq!(second["execution"]["direction"], "reverse");

    let output = temp.child("output.unif");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            rup_patch.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");
    let mut expected = unif_fixture(b"PRG2", b"CHR2");
    expected[0x28] = b'K';
    assert_eq!(fs::read(output.path()).expect("output"), expected);
}

#[test]
fn patch_apply_multi_variant_rup_chain_keeps_ambiguous_input_fail_closed() {
    let temp = setup_temp_dir();
    let base = temp.child("base.bin");
    let target_a = temp.child("target-a.bin");
    let target_b = temp.child("target-b.bin");
    fs::write(base.path(), b"same-source").expect("fixture");
    fs::write(target_a.path(), b"target-one!").expect("fixture");
    fs::write(target_b.path(), b"target-two!").expect("fixture");

    let variant_a = temp.child("variant-a.rup");
    let variant_b = temp.child("variant-b.rup");
    for (target, patch) in [(&target_a, &variant_a), (&target_b, &variant_b)] {
        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                base.path().to_str().expect("path"),
                "--modified",
                target.path().to_str().expect("path"),
                "--format",
                "rup",
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );
    }

    let mut ambiguous_bytes = fs::read(variant_a.path()).expect("variant A");
    let variant_b_bytes = fs::read(variant_b.path()).expect("variant B");
    assert_eq!(ambiguous_bytes.pop(), Some(0x00), "RUP end command");
    assert_eq!(variant_b_bytes[0x800], 0x01, "RUP open-file command");
    ambiguous_bytes.extend_from_slice(&variant_b_bytes[0x800..variant_b_bytes.len() - 1]);
    ambiguous_bytes.push(0x00);
    let ambiguous = temp.child("ambiguous.rup");
    fs::write(ambiguous.path(), ambiguous_bytes).expect("multi-variant RUP");

    // If the planner silently chooses variant 0, this BPS patch makes the
    // whole chain succeed. Correct behavior fails before either patch runs.
    let final_path = temp.child("final.bin");
    fs::write(final_path.path(), b"target-final").expect("fixture");
    let followup = temp.child("followup.bps");
    create_bps_patch(target_a.path(), final_path.path(), followup.path());

    let failed = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            base.path().to_str().expect("path"),
            "--patch",
            ambiguous.path().to_str().expect("path"),
            "--patch",
            followup.path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    assert_eq!(failed["command"], "patch-apply");
    assert_eq!(failed["status"], "failed");
    assert!(
        failed["label"]
            .as_str()
            .expect("label")
            .contains("multiple reversible endpoints"),
        "unexpected failure: {failed}"
    );
}

#[test]
fn patch_apply_ignores_later_filename_checksum_for_basis_inference() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"0123456789abcdef").expect("fixture");

    let first_modified = temp.child("first-modified.bin");
    fs::write(first_modified.path(), b"0123AA6789abcdef").expect("fixture");
    let second_modified = temp.child("second-modified.bin");
    fs::write(second_modified.path(), b"0123456789abZZef").expect("fixture");
    let first_patch = temp.child("first.bps");
    create_bps_patch(input.path(), first_modified.path(), first_patch.path());

    // This later filename describes patch 1's output. It must not override the
    // BPS file's embedded source checksum, which correctly describes the base.
    let misleading_crc = checksum_value(first_modified.path(), "crc32");
    let second_patch = temp.child(format!("second [crc32:{misleading_crc}].bps"));
    create_bps_patch(input.path(), second_modified.path(), second_patch.path());

    let output = temp.child("output.bin");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_patch_envelope(&applied, "patch-apply", "BPS", "succeeded");
    assert_eq!(
        fs::read(output.path()).expect("output"),
        b"0123AA6789abZZef"
    );
}

#[test]
fn patch_apply_declared_basis_previous_overrides_base_inference() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    fs::write(temp.child("mod-a.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"hello cool world").expect("fixture");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    create_bps_patch(input.path(), temp.child("mod-a.bin").path(), patch_a.path());
    create_bps_patch(input.path(), temp.child("mod-b.bin").path(), patch_b.path());

    // Forcing the second patch to previous re-enables its embedded source
    // check against the intermediate, which cannot match a base-authored
    // patch - the declaration wins over the base inference.
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--patch-basis",
            "previous",
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("input checksum mismatch for crc32; expected")
    );
}

#[test]
fn patch_apply_declared_previous_skips_irrelevant_base_endpoint_resolution() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"seed").expect("fixture");

    // The first patch turns a non-SNES base into a valid SNES-sized
    // intermediate. The typed RUP must consume that intermediate; base endpoint
    // discovery is irrelevant for an explicitly previous step.
    let mut intermediate_bytes = vec![0u8; 0x10000];
    for (index, byte) in intermediate_bytes.iter_mut().enumerate() {
        *byte = ((index * 11 + 3) & 0xff) as u8;
    }
    let intermediate = temp.child("intermediate.sfc");
    fs::write(intermediate.path(), &intermediate_bytes).expect("fixture");
    let first_patch = temp.child("expand.bps");
    create_bps_patch(input.path(), intermediate.path(), first_patch.path());

    let mut target_bytes = intermediate_bytes.clone();
    target_bytes[0x321] ^= 0x5a;
    let target = temp.child("target.sfc");
    fs::write(target.path(), &target_bytes).expect("fixture");
    let second_patch = temp.child("typed-snes.rup");
    create_rup_patch(intermediate.path(), target.path(), second_patch.path());
    set_single_rup_rom_type(second_patch.path(), 3);

    let output = temp.child("output.sfc");
    let applied = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            first_patch.path().to_str().expect("path"),
            "--patch",
            second_patch.path().to_str().expect("path"),
            "--patch-basis",
            "previous",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    assert_patch_envelope(&applied, "patch-apply", "RUP", "succeeded");
    assert_eq!(fs::read(output.path()).expect("output"), target_bytes);
}

#[test]
fn patch_apply_declared_basis_base_rejects_non_base_patch() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    // b was authored against a's output; declaring it base must fail the
    // up-front base verification, before anything is written.
    fs::write(temp.child("mod-a.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"hello newer world").expect("fixture");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    create_bps_patch(input.path(), temp.child("mod-a.bin").path(), patch_a.path());
    create_bps_patch(
        temp.child("mod-a.bin").path(),
        temp.child("mod-b.bin").path(),
        patch_b.path(),
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--patch-basis",
            "base",
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("patch.base.input_mismatch")
    );
}

#[test]
fn patch_validate_plan_honors_declared_basis_flag() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");

    // Both patches were authored against the base; forcing the second to
    // `previous` overrides the base inference and defers it.
    fs::write(temp.child("mod-a.bin").path(), b"hello new world").expect("fixture");
    fs::write(temp.child("mod-b.bin").path(), b"hello cool world").expect("fixture");
    let patch_a = temp.child("update-a.bps");
    let patch_b = temp.child("update-b.bps");
    create_bps_patch(input.path(), temp.child("mod-a.bin").path(), patch_a.path());
    create_bps_patch(input.path(), temp.child("mod-b.bin").path(), patch_b.path());

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch_a.path().to_str().expect("path"),
            "--patch",
            patch_b.path().to_str().expect("path"),
            "--patch-basis",
            "previous",
            "--plan",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    let validation = &json["details"]["patch_validation"];
    let per_patch = validation["per_patch"].as_array().expect("per_patch array");
    assert_eq!(per_patch[0]["basis"], "base");
    assert_eq!(per_patch[1]["basis"], "previous");
    assert_eq!(per_patch[1]["basis_source"], "declared");
    assert_eq!(per_patch[1]["input_verdict"], "chain_deferred");
}

#[test]
fn patch_apply_uses_parallel_threads_for_large_ips_patch() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), []).expect("fixture");

    let total_len = (2 * 1024 * 1024 + 321) as u32;
    let mut records = Vec::new();
    let mut offset = 0u32;
    while offset < total_len {
        let remaining = total_len - offset;
        let len = remaining.min(u16::MAX as u32) as u16;
        records.push(TestIpsRecord::Rle {
            offset,
            len,
            value: b'Z',
        });
        offset += u32::from(len);
    }

    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(records, Some(total_len)),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["format"], "IPS");
    assert_eq!(json["requested_threads"], 8);
    assert_eq!(json["effective_threads"], 2);
    assert_eq!(json["used_parallelism"], true);
    assert_eq!(json["status"], "succeeded");

    let output_bytes = fs::read(temp.child("output.bin").path()).expect("output");
    assert_eq!(output_bytes.len(), total_len as usize);
    assert!(output_bytes.iter().all(|byte| *byte == b'Z'));
}

#[test]
fn patch_apply_falls_back_to_single_thread_when_pool_build_fails() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), []).expect("fixture");

    let total_len = (2 * 1024 * 1024 + 321) as u32;
    let mut records = Vec::new();
    let mut offset = 0u32;
    while offset < total_len {
        let remaining = total_len - offset;
        let len = remaining.min(u16::MAX as u32) as u16;
        records.push(TestIpsRecord::Rle {
            offset,
            len,
            value: b'Z',
        });
        offset += u32::from(len);
    }

    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(records, Some(total_len)),
    )
    .expect("fixture");

    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .env("ROM_WEAVER_TEST_THREAD_POOL_FAIL", "multi")
        .args([
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ])
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["format"], "IPS");
    assert_eq!(json["requested_threads"], 8);
    assert_eq!(json["effective_threads"], 1);
    assert_eq!(json["thread_mode"], "fixed");
    assert_eq!(json["used_parallelism"], false);
    assert_eq!(json["thread_fallback"], true);
    assert!(
        json["thread_fallback_reason"]
            .as_str()
            .expect("thread fallback reason")
            .contains("forced thread pool build failure (multi)")
    );
    assert_eq!(json["status"], "succeeded");

    let output_bytes = fs::read(temp.child("output.bin").path()).expect("output");
    assert_eq!(output_bytes.len(), total_len as usize);
    assert!(output_bytes.iter().all(|byte| *byte == b'Z'));
}

#[test]
fn patch_apply_succeeds_for_secondary_xdelta_patch_with_parallel_threads() {
    let temp = setup_temp_dir();
    fs::copy(
        fixture_path("secondary-source.bin"),
        temp.child("input.bin").path(),
    )
    .expect("copy source fixture");
    fs::copy(
        fixture_path("secondary-djw.xdelta"),
        temp.child("update.xdelta").path(),
    )
    .expect("copy patch fixture");
    let expected = fs::read(fixture_path("secondary-target.bin")).expect("read target fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.xdelta").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["format"], "xdelta");
    assert_eq!(json["thread_mode"], "fixed");
    assert_eq!(json["requested_threads"], 8);
    assert_eq!(json["effective_threads"], 1);
    assert_eq!(json["used_parallelism"], false);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output.bin").path()).expect("output"),
        expected
    );
}

#[test]
fn patch_apply_uses_parallel_threads_for_multi_window_xdelta_patch() {
    let temp = setup_temp_dir();
    let input = b"hello old world";
    let expected = b"hello new world";
    fs::write(temp.child("input.bin").path(), input).expect("fixture");
    let patch = build_patch(
        Some(b"xdelta-cli"),
        vec![
            TestWindow {
                win_indicator: 0x01,
                source_segment_size: Some(input.len() as u64),
                source_segment_position: Some(0),
                target_window_size: 6,
                checksum: None,
                data: Vec::new(),
                inst: vec![22],
                addr: encode_all_varints(&[0]),
            },
            TestWindow {
                win_indicator: 0x01,
                source_segment_size: Some(input.len() as u64),
                source_segment_position: Some(0),
                target_window_size: 9,
                checksum: None,
                data: b"new".to_vec(),
                inst: vec![4, 22],
                addr: encode_all_varints(&[9]),
            },
        ],
    );
    fs::write(temp.child("update.xdelta").path(), patch).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            temp.child("update.xdelta").path().to_str().expect("path"),
            "--output",
            temp.child("output.bin").path().to_str().expect("path"),
            "--threads",
            "8",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-apply");
    assert_eq!(json["family"], "patch");
    assert_eq!(json["format"], "xdelta");
    assert_eq!(json["requested_threads"], 8);
    assert_eq!(json["effective_threads"], 2);
    assert_eq!(json["used_parallelism"], true);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(temp.child("output.bin").path()).expect("output"),
        expected
    );
}

#[test]
fn probe_reports_invalid_vcdiff_content_as_failed() {
    let temp = setup_temp_dir();
    temp.child("broken.vcdiff")
        .write_str("not-a-patch")
        .expect("fixture");

    let output = command_stdout(
        &[
            "probe",
            "--input",
            temp.child("broken.vcdiff").path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "probe", "VCDIFF", "failed");
}

#[test]
fn probe_reports_unknown_formats_cleanly() {
    let temp = setup_temp_dir();
    temp.child("unknown.bin")
        .write_str("payload")
        .expect("fixture");

    let output = command_stdout(
        &[
            "probe",
            "--input",
            temp.child("unknown.bin").path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "probe");
    assert_eq!(json["family"], "command");
    assert!(json["format"].is_null());
    assert_eq!(json["stage"], "probe");
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("no registered handler matched"));
}

#[test]
fn probe_reports_pds_as_explicitly_unsupported() {
    let temp = setup_temp_dir();
    temp.child("legacy.pds")
        .write_str("obsolete format")
        .expect("fixture");

    let output = command_stdout(
        &[
            "probe",
            "--input",
            temp.child("legacy.pds").path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_patch_envelope(&json, "probe", "PDS", "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("explicitly not supported")
    );
}

#[test]
fn patch_create_infers_format_from_output_extension() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.bps");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    // No --format: the `.bps` output extension determines the patch format.
    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "BPS");
    assert_eq!(json["status"], "succeeded");
    assert!(patch.path().exists());
}

#[test]
fn patch_create_rejects_extensionless_output_without_format() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("output has no file extension")
    );
    assert!(!patch.path().exists());
}

#[test]
fn patch_create_format_flag_overrides_mismatched_extension_with_warning() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    // Name the output `.ips` but force bps: the flag wins and the mismatch is warned about.
    let patch = temp.child("update.ips");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "patch-create");
    assert_eq!(json["format"], "BPS");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("warning"));
    assert!(label.contains("does not match"));
    assert!(patch.path().exists());
}

#[test]
fn patch_create_checksum_name_embeds_crc32_and_apply_validates_input() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("hack.ips");
    fs::write(original.path(), b"abcdefgh").expect("fixture");
    fs::write(modified.path(), b"a1XYZf!!!").expect("fixture");

    let create_output = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            patch.path().to_str().expect("path"),
            "--checksum-name",
            "--jsonl",
        ],
        0,
    );
    let create_json = parse_single_json_line(&create_output);
    assert_eq!(create_json["status"], "succeeded");
    let emitted = create_json["details"]["emitted_files"]
        .as_array()
        .expect("emitted_files array");
    let file_name = emitted[0]["file_name"].as_str().expect("file_name");
    assert!(
        file_name.starts_with("hack [crc32:") && file_name.ends_with("].ips"),
        "unexpected checksum-name output: {file_name}"
    );
    let token_start = file_name.find("[crc32:").expect("token") + "[crc32:".len();
    let crc = &file_name[token_start..token_start + 8];
    assert!(crc.bytes().all(|byte| byte.is_ascii_hexdigit()));
    let named_patch = temp.child(file_name);
    assert!(named_patch.path().exists());

    // Applying to the correct ROM validates the file-name crc32 and succeeds.
    let ok_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            named_patch.path().to_str().expect("path"),
            "--output",
            temp.child("ok.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let ok_json = parse_single_json_line(&ok_output);
    assert_eq!(ok_json["status"], "succeeded");
    assert!(
        ok_json["label"]
            .as_str()
            .expect("label")
            .contains("input checksum(s) verified")
    );
    assert_eq!(
        fs::read(temp.child("ok.bin").path()).expect("output"),
        fs::read(modified.path()).expect("modified")
    );

    // Applying to the wrong ROM is rejected before patching by the file-name crc32.
    let wrong = temp.child("wrong.bin");
    fs::write(wrong.path(), b"ABCDEFGH").expect("fixture");
    let bad_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            wrong.path().to_str().expect("path"),
            "--patch",
            named_patch.path().to_str().expect("path"),
            "--output",
            temp.child("bad.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    let bad_json = parse_single_json_line(&bad_output);
    assert_eq!(bad_json["status"], "failed");
    assert!(
        bad_json["label"]
            .as_str()
            .expect("label")
            .contains("input checksum mismatch for crc32")
    );

    // `--ignore-checksum-validation` skips the file-name requirement entirely.
    let ignored_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            wrong.path().to_str().expect("path"),
            "--patch",
            named_patch.path().to_str().expect("path"),
            "--output",
            temp.child("ignored.bin").path().to_str().expect("path"),
            "--ignore-checksum-validation",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let ignored_json = parse_single_json_line(&ignored_output);
    assert_eq!(ignored_json["status"], "succeeded");
}

#[test]
fn patch_apply_validates_bare_enclosed_crc32_from_patch_name() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcdefgh").expect("fixture");
    let patch_bytes = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: 2,
            data: b"XYZ".to_vec(),
        }],
        Some(8),
    );

    // Learn the input crc32 by letting create embed a labelled token, then reuse
    // the value in a bare, bracket-enclosed patch name (No-Intro style).
    let labeled = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("input.bin").path().to_str().expect("path"),
            "--modified",
            temp.child("input.bin").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            temp.child("probe.ips").path().to_str().expect("path"),
            "--checksum-name",
            "--ignore-checksum-validation",
            "--jsonl",
        ],
        0,
    );
    let labeled_json = parse_single_json_line(&labeled);
    let probe_name = labeled_json["details"]["emitted_files"][0]["file_name"]
        .as_str()
        .expect("file_name");
    let token_start = probe_name.find("[crc32:").expect("token") + "[crc32:".len();
    let crc = probe_name[token_start..token_start + 8].to_string();

    let bare_patch = temp.child(format!("Cool Hack ({crc}).ips"));
    fs::write(bare_patch.path(), &patch_bytes).expect("fixture");

    let apply_output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            bare_patch.path().to_str().expect("path"),
            "--output",
            temp.child("bare-out.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let apply_json = parse_single_json_line(&apply_output);
    assert_eq!(apply_json["status"], "succeeded");
    assert!(
        apply_json["label"]
            .as_str()
            .expect("label")
            .contains("input checksum(s) verified")
    );
    assert_eq!(
        fs::read(temp.child("bare-out.bin").path()).expect("output"),
        b"abXYZfgh"
    );
}

#[test]
fn patch_apply_validates_size_requirement_from_patch_name() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcdefgh").expect("fixture");
    let patch_bytes = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: 2,
            data: b"XYZ".to_vec(),
        }],
        Some(8),
    );
    // The input is 8 bytes; encode a mismatching size requirement in the name.
    let patch = temp.child("hack [size:4096].ips");
    fs::write(patch.path(), &patch_bytes).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            temp.child("out.bin").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("input size mismatch")
    );
}

fn read_single_file_bytes(dir: &std::path::Path) -> Vec<u8> {
    let mut files = fs::read_dir(dir)
        .expect("read dir")
        .map(|entry| entry.expect("dir entry").path())
        .filter(|path| path.is_file())
        .collect::<Vec<_>>();
    files.sort();
    assert_eq!(files.len(), 1, "expected one extracted file");
    fs::read(&files[0]).expect("read extracted file")
}

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/vcdiff")
        .join(name)
}

fn build_hdiff13_nocomp_patch(old: &[u8], new: &[u8]) -> Vec<u8> {
    let new_size = u64::try_from(new.len()).expect("new size");
    let rle_ctrl = hdiff_rle0_ctrl(new_size);
    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&nocomp");
    patch.push(0);
    patch.extend_from_slice(&encode_all_varints(&[
        new_size,
        u64::try_from(old.len()).expect("old size"),
        0, // cover_count
        0, // cover_buf_size
        0, // compress_cover_buf_size
        u64::try_from(rle_ctrl.len()).expect("rle ctrl size"),
        0,        // compress_rle_ctrl_buf_size
        0,        // rle_code_buf_size
        0,        // compress_rle_code_buf_size
        new_size, // new_data_diff_size
        0,        // compress_new_data_diff_size
    ]));
    patch.extend_from_slice(&rle_ctrl);
    patch.extend_from_slice(new);
    patch
}

/// HDiffPatch RLE control bytes for a zero run of `len` bytes. patch.c reads the RLE stream
/// across gaps, so every new byte needs coverage.
fn hdiff_rle0_ctrl(len: u64) -> Vec<u8> {
    let Some(mut value) = len.checked_sub(1) else {
        return Vec::new();
    };
    let mut low_groups = Vec::new();
    while value >= 1 << 5 {
        low_groups.push((value & 0x7f) as u8);
        value >>= 7;
    }
    let continues = if low_groups.is_empty() { 0 } else { 0x20 };
    let mut ctrl = vec![value as u8 | continues];
    while let Some(group) = low_groups.pop() {
        let continues = if low_groups.is_empty() { 0 } else { 0x80 };
        ctrl.push(group | continues);
    }
    ctrl
}

fn build_hdiff13_identity_patch_with_cover_and_rle(source: &[u8]) -> Vec<u8> {
    let source_size = u64::try_from(source.len()).expect("source size");
    let mut cover = Vec::new();
    cover.push(0); // old sign=0, old_delta=0
    encode_varint(&mut cover, 0); // copy_length
    encode_varint(&mut cover, source_size); // cover_length
    let mut rle_ctrl = vec![0xC0]; // rle_type=copy, length=1
    rle_ctrl.extend_from_slice(&hdiff_rle0_ctrl(source_size - 1));

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&nocomp");
    patch.push(0);
    patch.extend_from_slice(&encode_all_varints(&[
        source_size, // new_data_size
        source_size, // old_data_size
        1,           // cover_count
        u64::try_from(cover.len()).expect("cover size"),
        0, // compress_cover_buf_size
        u64::try_from(rle_ctrl.len()).expect("rle ctrl size"),
        0, // compress_rle_ctrl_buf_size
        1, // rle_code_buf_size
        0, // compress_rle_code_buf_size
        0, // new_data_diff_size
        0, // compress_new_data_diff_size
    ]));
    patch.extend_from_slice(&cover);
    patch.extend_from_slice(&rle_ctrl);
    patch.push(0x00); // add 0 to keep bytes unchanged
    patch
}

fn build_hdiffsf20_nocomp_identity_two_steps(source: &[u8]) -> Vec<u8> {
    assert!(source.len() >= 2, "fixture requires at least two bytes");
    let split = source.len() / 2;
    let tail = source.len() - split;
    assert!(split > 0 && tail > 0, "fixture split invalid");

    let mut payload = Vec::new();

    let mut cover1 = Vec::new();
    cover1.push(0); // old sign=0, old_delta=0
    encode_varint(&mut cover1, 0); // new_gap
    encode_varint(&mut cover1, u64::try_from(split).expect("split"));
    let mut rle1 = Vec::new();
    encode_varint(&mut rle1, u64::try_from(split).expect("split"));
    encode_varint(
        &mut payload,
        u64::try_from(cover1.len()).expect("cover1 len"),
    );
    encode_varint(&mut payload, u64::try_from(rle1.len()).expect("rle1 len"));
    payload.extend_from_slice(&cover1);
    payload.extend_from_slice(&rle1);

    let mut cover2 = Vec::new();
    cover2.push(0); // old sign=0, old_delta=0
    encode_varint(&mut cover2, 0); // new_gap
    encode_varint(&mut cover2, u64::try_from(tail).expect("tail"));
    let mut rle2 = Vec::new();
    encode_varint(&mut rle2, u64::try_from(tail).expect("tail"));
    encode_varint(
        &mut payload,
        u64::try_from(cover2.len()).expect("cover2 len"),
    );
    encode_varint(&mut payload, u64::try_from(rle2.len()).expect("rle2 len"));
    payload.extend_from_slice(&cover2);
    payload.extend_from_slice(&rle2);

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFFSF20&nocomp");
    patch.push(0);
    patch.extend_from_slice(&encode_all_varints(&[
        u64::try_from(source.len()).expect("new size"),
        u64::try_from(source.len()).expect("old size"),
        2,   // cover_count
        256, // step_mem_size
        u64::try_from(payload.len()).expect("payload size"),
        0, // compressed_size
    ]));
    patch.extend_from_slice(&payload);
    patch
}

fn build_hdiffsf20_nocomp_identity_single_step_two_covers(source: &[u8]) -> Vec<u8> {
    assert!(source.len() >= 2, "fixture requires at least two bytes");
    let split = source.len() / 2;
    let tail = source.len() - split;
    assert!(split > 0 && tail > 0, "fixture split invalid");

    let mut cover = Vec::new();
    cover.push(0); // old sign=0, old_delta=0
    encode_varint(&mut cover, 0); // new_gap
    encode_varint(&mut cover, u64::try_from(split).expect("split"));
    cover.push(0); // old sign=0, old_delta=0
    encode_varint(&mut cover, 0); // new_gap
    encode_varint(&mut cover, u64::try_from(tail).expect("tail"));

    let mut rle = Vec::new();
    encode_varint(&mut rle, u64::try_from(split).expect("split"));
    encode_varint(&mut rle, 0); // len_value for second cover transition
    encode_varint(&mut rle, u64::try_from(tail).expect("tail"));

    let mut payload = Vec::new();
    encode_varint(&mut payload, u64::try_from(cover.len()).expect("cover len"));
    encode_varint(&mut payload, u64::try_from(rle.len()).expect("rle len"));
    payload.extend_from_slice(&cover);
    payload.extend_from_slice(&rle);

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFFSF20&nocomp");
    patch.push(0);
    patch.extend_from_slice(&encode_all_varints(&[
        u64::try_from(source.len()).expect("new size"),
        u64::try_from(source.len()).expect("old size"),
        2,   // cover_count
        256, // step_mem_size
        u64::try_from(payload.len()).expect("payload size"),
        0, // compressed_size
    ]));
    patch.extend_from_slice(&payload);
    patch
}

fn build_hdiff19_nocomp_directory_patch() -> Vec<u8> {
    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF19&nocomp");
    patch.push(0);
    patch.push(1); // is_input_dir
    patch.push(1); // is_output_dir
    patch.extend_from_slice(&encode_all_varints(&[
        0, // input_dir_count
        0, // input_sum_size
        0, // output_dir_count
        0, // output_sum_size
    ]));
    patch
}

struct TestWindow {
    pub(crate) win_indicator: u8,
    pub(crate) source_segment_size: Option<u64>,
    pub(crate) source_segment_position: Option<u64>,
    pub(crate) target_window_size: u64,
    pub(crate) checksum: Option<u32>,
    pub(crate) data: Vec<u8>,
    pub(crate) inst: Vec<u8>,
    pub(crate) addr: Vec<u8>,
}

fn build_patch(app_header: Option<&[u8]>, windows: Vec<TestWindow>) -> Vec<u8> {
    const MAGIC: [u8; 4] = [0xD6, 0xC3, 0xC4, 0x00];
    const HDR_APP_HEADER: u8 = 0x04;

    let mut bytes = Vec::new();
    bytes.extend_from_slice(&MAGIC);
    if let Some(header) = app_header {
        bytes.push(HDR_APP_HEADER);
        encode_varint(&mut bytes, header.len() as u64);
        bytes.extend_from_slice(header);
    } else {
        bytes.push(0);
    }

    for window in windows {
        bytes.push(window.win_indicator);
        if let (Some(size), Some(position)) =
            (window.source_segment_size, window.source_segment_position)
        {
            encode_varint(&mut bytes, size);
            encode_varint(&mut bytes, position);
        }

        let mut delta = Vec::new();
        encode_varint(&mut delta, window.target_window_size);
        delta.push(0);
        encode_varint(&mut delta, window.data.len() as u64);
        encode_varint(&mut delta, window.inst.len() as u64);
        encode_varint(&mut delta, window.addr.len() as u64);
        if let Some(checksum) = window.checksum {
            delta.extend_from_slice(&checksum.to_be_bytes());
        }
        delta.extend_from_slice(&window.data);
        delta.extend_from_slice(&window.inst);
        delta.extend_from_slice(&window.addr);

        encode_varint(&mut bytes, delta.len() as u64);
        bytes.extend_from_slice(&delta);
    }

    bytes
}

const APS_GBA_BLOCK_SIZE: usize = 0x01_0000;

const DLDI_VERSION: u8 = 1;

const DLDI_MAGIC: [u8; 12] = [
    0xED, 0xA5, 0x8D, 0xBF, b' ', b'C', b'h', b'i', b's', b'h', b'm', 0x00,
];

const DLDI_FIX_ALL: u8 = 0x01;

const DLDI_FIX_GLUE: u8 = 0x02;

const DLDI_FIX_GOT: u8 = 0x04;

const DLDI_FIX_BSS: u8 = 0x08;

const DLDI_DO_MAGIC_STRING: usize = 0x00;

const DLDI_DO_VERSION: usize = 0x0C;

const DLDI_DO_DRIVER_SIZE: usize = 0x0D;

const DLDI_DO_FIX_SECTIONS: usize = 0x0E;

const DLDI_DO_ALLOCATED_SPACE: usize = 0x0F;

const DLDI_DO_FRIENDLY_NAME: usize = 0x10;

const DLDI_DO_TEXT_START: usize = 0x40;

const DLDI_DO_DATA_END: usize = 0x44;

const DLDI_DO_GLUE_START: usize = 0x48;

const DLDI_DO_GLUE_END: usize = 0x4C;

const DLDI_DO_GOT_START: usize = 0x50;

const DLDI_DO_GOT_END: usize = 0x54;

const DLDI_DO_BSS_START: usize = 0x58;

const DLDI_DO_BSS_END: usize = 0x5C;

const DLDI_DO_STARTUP: usize = 0x68;

const DLDI_DO_READ_SECTORS: usize = 0x70;

const DLDI_DO_WRITE_SECTORS: usize = 0x74;

const DLDI_DO_SHUTDOWN: usize = 0x7C;

const DLDI_DO_CODE: usize = 0x80;

fn build_ips32_patch(records: Vec<TestIpsRecord>) -> Vec<u8> {
    let mut bytes = b"IPS32".to_vec();
    for record in records {
        match record {
            TestIpsRecord::Literal { offset, data } => {
                write_u32(&mut bytes, offset);
                let len = u16::try_from(data.len()).expect("literal len");
                bytes.extend_from_slice(&len.to_be_bytes());
                bytes.extend_from_slice(&data);
            }
            TestIpsRecord::Rle { offset, len, value } => {
                write_u32(&mut bytes, offset);
                bytes.extend_from_slice(&0u16.to_be_bytes());
                bytes.extend_from_slice(&len.to_be_bytes());
                bytes.push(value);
            }
        }
    }
    bytes.extend_from_slice(b"EEOF");
    bytes
}

fn build_ebp_patch(records: Vec<TestIpsRecord>, metadata_json: &str) -> Vec<u8> {
    let mut bytes = build_ips_patch(records, None);
    bytes.extend_from_slice(metadata_json.as_bytes());
    bytes
}

fn write_sparse_bytes(path: &std::path::Path, len: u64, offset: u64, bytes: &[u8]) {
    let mut file = File::create(path).expect("create sparse file");
    file.set_len(len).expect("set len");
    file.seek(std::io::SeekFrom::Start(offset)).expect("seek");
    file.write_all(bytes).expect("write bytes");
    file.flush().expect("flush");
}

struct TestPpfRecord {
    pub(crate) offset: u32,
    pub(crate) data: Vec<u8>,
}

fn build_ppf1_patch(description: &str, records: Vec<TestPpfRecord>) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"PPF10");
    bytes.push(0);

    let mut desc = [0u8; 50];
    let src = description.as_bytes();
    let copy_len = src.len().min(desc.len());
    desc[..copy_len].copy_from_slice(&src[..copy_len]);
    bytes.extend_from_slice(&desc);

    for record in records {
        bytes.extend_from_slice(&record.offset.to_le_bytes());
        bytes.push(record.data.len() as u8);
        bytes.extend_from_slice(&record.data);
    }

    bytes
}

fn build_apsgba_patch(source: &[u8], target: &[u8]) -> Vec<u8> {
    assert_eq!(source.len(), APS_GBA_BLOCK_SIZE);
    assert_eq!(target.len(), APS_GBA_BLOCK_SIZE);

    let mut xor_bytes = vec![0u8; APS_GBA_BLOCK_SIZE];
    for (index, byte) in xor_bytes.iter_mut().enumerate() {
        *byte = source[index] ^ target[index];
    }

    let mut bytes = Vec::with_capacity(12 + 4 + 2 + 2 + APS_GBA_BLOCK_SIZE);
    bytes.extend_from_slice(b"APS1");
    bytes.extend_from_slice(&(source.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&(target.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&0u32.to_le_bytes());
    bytes.extend_from_slice(&crc16(source).to_le_bytes());
    bytes.extend_from_slice(&crc16(target).to_le_bytes());
    bytes.extend_from_slice(&xor_bytes);
    bytes
}

fn build_mod_patch(records: Vec<(u32, Vec<u8>)>) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"PMSR");
    bytes.extend_from_slice(&(records.len() as u32).to_be_bytes());
    for (offset, data) in records {
        bytes.extend_from_slice(&offset.to_be_bytes());
        bytes.extend_from_slice(&(data.len() as u32).to_be_bytes());
        bytes.extend_from_slice(&data);
    }
    bytes
}

enum TestGdiffCommand {
    Data(Vec<u8>),
    Copy { offset: u64, len: u64 },
}

fn build_gdiff_patch(commands: Vec<TestGdiffCommand>) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&[0xD1, 0xFF, 0xD1, 0xFF, 4]);
    for command in commands {
        match command {
            TestGdiffCommand::Data(data) => {
                if data.len() <= 246 {
                    bytes.push(u8::try_from(data.len()).expect("len <= 246"));
                } else if data.len() <= usize::from(u16::MAX) {
                    bytes.push(247);
                    bytes.extend_from_slice(
                        &u16::try_from(data.len())
                            .expect("len <= u16::MAX")
                            .to_be_bytes(),
                    );
                } else {
                    bytes.push(248);
                    bytes.extend_from_slice(
                        &i32::try_from(data.len())
                            .expect("len <= i32::MAX")
                            .to_be_bytes(),
                    );
                }
                bytes.extend_from_slice(&data);
            }
            TestGdiffCommand::Copy { offset, len } => {
                if offset <= u64::from(u16::MAX) && len <= u64::from(u8::MAX) {
                    bytes.push(249);
                    bytes.extend_from_slice(&(offset as u16).to_be_bytes());
                    bytes.push(len as u8);
                } else if offset <= u64::from(u16::MAX) && len <= u64::from(u16::MAX) {
                    bytes.push(250);
                    bytes.extend_from_slice(&(offset as u16).to_be_bytes());
                    bytes.extend_from_slice(&(len as u16).to_be_bytes());
                } else if offset <= u64::from(i32::MAX as u32) && len <= u64::from(u8::MAX) {
                    bytes.push(252);
                    bytes.extend_from_slice(&(offset as u32).to_be_bytes());
                    bytes.push(len as u8);
                } else if offset <= u64::from(i32::MAX as u32) && len <= u64::from(u16::MAX) {
                    bytes.push(253);
                    bytes.extend_from_slice(&(offset as u32).to_be_bytes());
                    bytes.extend_from_slice(&(len as u16).to_be_bytes());
                } else if offset <= u64::from(i32::MAX as u32) && len <= u64::from(i32::MAX as u32)
                {
                    bytes.push(254);
                    bytes.extend_from_slice(&(offset as u32).to_be_bytes());
                    bytes.extend_from_slice(&(len as u32).to_be_bytes());
                } else {
                    bytes.push(255);
                    bytes.extend_from_slice(
                        &i64::try_from(offset)
                            .expect("offset <= i64::MAX")
                            .to_be_bytes(),
                    );
                    bytes.extend_from_slice(
                        &i32::try_from(len).expect("len <= i32::MAX").to_be_bytes(),
                    );
                }
            }
        }
    }
    bytes.push(0);
    bytes
}

fn build_dldi_driver(driver_log2: u8, base_address: i32, friendly_name: &str) -> Vec<u8> {
    let size = 1usize << driver_log2;
    let mut bytes = vec![0u8; size];

    bytes[DLDI_DO_MAGIC_STRING..DLDI_DO_MAGIC_STRING + DLDI_MAGIC.len()]
        .copy_from_slice(&DLDI_MAGIC);
    bytes[DLDI_DO_VERSION] = DLDI_VERSION;
    bytes[DLDI_DO_DRIVER_SIZE] = driver_log2;
    bytes[DLDI_DO_FIX_SECTIONS] = DLDI_FIX_ALL | DLDI_FIX_GLUE | DLDI_FIX_GOT | DLDI_FIX_BSS;
    bytes[DLDI_DO_ALLOCATED_SPACE] = driver_log2;

    let name_bytes = friendly_name.as_bytes();
    let max_name_len = DLDI_DO_TEXT_START - DLDI_DO_FRIENDLY_NAME;
    let copy_len = name_bytes.len().min(max_name_len.saturating_sub(1));
    bytes[DLDI_DO_FRIENDLY_NAME..DLDI_DO_FRIENDLY_NAME + copy_len]
        .copy_from_slice(&name_bytes[..copy_len]);

    let size_i32 = i32::try_from(size).expect("size fits");
    write_i32_le(&mut bytes, DLDI_DO_TEXT_START, base_address);
    write_i32_le(&mut bytes, DLDI_DO_DATA_END, base_address + size_i32);
    write_i32_le(&mut bytes, DLDI_DO_GLUE_START, base_address + 0xA0);
    write_i32_le(&mut bytes, DLDI_DO_GLUE_END, base_address + 0xA8);
    write_i32_le(&mut bytes, DLDI_DO_GOT_START, base_address + 0xA8);
    write_i32_le(&mut bytes, DLDI_DO_GOT_END, base_address + 0xB0);
    write_i32_le(&mut bytes, DLDI_DO_BSS_START, base_address + 0xB0);
    write_i32_le(&mut bytes, DLDI_DO_BSS_END, base_address + 0xC0);
    write_i32_le(
        &mut bytes,
        DLDI_DO_STARTUP,
        base_address + i32::try_from(DLDI_DO_CODE).expect("fits"),
    );
    write_i32_le(
        &mut bytes,
        DLDI_DO_READ_SECTORS,
        base_address + i32::try_from(DLDI_DO_CODE + 8).expect("fits"),
    );
    write_i32_le(
        &mut bytes,
        DLDI_DO_WRITE_SECTORS,
        base_address + i32::try_from(DLDI_DO_CODE + 12).expect("fits"),
    );
    write_i32_le(
        &mut bytes,
        DLDI_DO_SHUTDOWN,
        base_address + i32::try_from(DLDI_DO_CODE + 16).expect("fits"),
    );

    write_i32_le(&mut bytes, DLDI_DO_CODE + 4, base_address + 0xD0);
    write_i32_le(&mut bytes, DLDI_DO_CODE + 12, base_address + 0xD8);
    write_i32_le(&mut bytes, 0xA0, base_address + 0x80);
    write_i32_le(&mut bytes, 0xA8, base_address + 0x84);
    bytes[0xB0..0xC0].fill(0x7F);
    bytes
}

fn build_nds_with_dldi_slot(
    slot_offset: usize,
    allocated_log2: u8,
    base_address: i32,
    friendly_name: &str,
) -> Vec<u8> {
    let slot_size = 1usize << allocated_log2;
    let mut file = vec![0xCDu8; slot_offset + slot_size + 0x80];
    let mut slot = build_dldi_driver(allocated_log2, base_address, friendly_name);
    slot[DLDI_DO_ALLOCATED_SPACE] = allocated_log2;
    file[slot_offset..slot_offset + slot_size].copy_from_slice(&slot);
    file
}

#[test]
fn patch_apply_auto_header_strips_for_a_checksumless_ips_patch() {
    let temp = setup_temp_dir();
    // 512-byte copier header + 32 KiB payload: SNES copier size rule
    // (len % 1024 == 512). IPS carries no source checksum, so `auto` has no
    // proof to work from and falls back to structural evidence.
    let base = vec![0xA5_u8; 32768];
    let mut modified = base.clone();
    // Offset 0 lands inside the copier header on the raw basis. Copier padding
    // is junk no author patches, so the record proves the offsets are
    // header-relative.
    modified[0] = b'Z';
    fs::write(temp.child("base.sfc").path(), &base).expect("fixture");
    fs::write(temp.child("modified.sfc").path(), &modified).expect("fixture");
    fs::write(temp.child("input.smc").path(), with_header(&base)).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.sfc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.sfc").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            temp.child("update.ips").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("input header stripped (512 bytes"),
        "label mismatch: {}",
        json["label"]
    );
    // Applied against the headerless bytes, so the payload byte changed and the
    // copier header was not written through.
    assert_eq!(
        fs::read(temp.child("output.sfc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_keeps_the_header_for_a_headered_ips_patch() {
    let temp = setup_temp_dir();
    // The same ambiguity the other way: this patch was authored against the
    // headered dump, so a record sits past the end of the headerless bytes and
    // only the raw basis can hold it.
    let headered = with_header(&vec![0xA5_u8; 32768]);
    let mut modified = headered.clone();
    modified[33000] = b'Z';
    fs::write(temp.child("base.smc").path(), &headered).expect("fixture");
    fs::write(temp.child("modified.smc").path(), &modified).expect("fixture");
    fs::write(temp.child("input.smc").path(), &headered).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.smc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.smc").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            temp.child("update.ips").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.smc").path().to_str().expect("path"),
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        !json["label"]
            .as_str()
            .expect("label")
            .contains("input header stripped"),
        "header must not be stripped: {}",
        json["label"]
    );
    assert_eq!(
        fs::read(temp.child("output.smc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_tiebreaks_on_the_internal_rom_header() {
    let temp = setup_temp_dir();
    // Record geometry cannot separate the two bases here: the single record sits
    // past the copier header, inside both candidates, with no truncate footer
    // and too few records to compare edges. What separates them is where the
    // record lands - on the raw basis it overwrites the SNES internal header at
    // 0x81C0 and the platform stops recognising its own ROM, so the tiebreaker
    // strips. Stripping is not the fallback default, so only the tiebreaker can
    // produce this result.
    const TITLE_AT: usize = 0x7FC0;
    const RECORD_AT: usize = 0x81C0;
    let title = b"ROM WEAVER TEST TITLE";
    let mut body = vec![0xA5_u8; 65536];
    body[TITLE_AT..TITLE_AT + title.len()].copy_from_slice(title);
    fs::write(temp.child("input.smc").path(), with_header(&body)).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: RECORD_AT as u32,
                data: vec![0x00; title.len()],
            }],
            None,
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("input header stripped (512 bytes"),
        "label mismatch: {}",
        json["label"]
    );

    // Headerless basis: the record writes ROM payload and the internal header
    // survives.
    let mut expected = body.clone();
    expected[RECORD_AT..RECORD_AT + title.len()].copy_from_slice(&[0x00; 21]);
    let applied = fs::read(temp.child("output.sfc").path()).expect("output");
    assert_eq!(applied, expected);
    assert_eq!(&applied[TITLE_AT..TITLE_AT + title.len()], title);
}

/// A deterministic pseudo-random SNES-shaped ROM body carrying a readable
/// internal title at the LoROM header offset, so the per-platform routines
/// recognise it.
fn snes_rom_body() -> Vec<u8> {
    let title = b"ROM WEAVER TEST TITLE";
    let mut state = 7_u64;
    let mut body = (0..65536_usize)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 24) as u8
        })
        .collect::<Vec<u8>>();
    body[0x7FC0..0x7FC0 + title.len()].copy_from_slice(title);
    body
}

/// Build an IPS patch with rom-weaver's own creator from a headered original,
/// so the patch's basis is unambiguously the raw bytes, then apply it with
/// `--patch-header auto` and return the applied output.
fn apply_auto_header_ips(temp: &TempDir, headered: &[u8], modified: &[u8]) -> Vec<u8> {
    fs::write(temp.child("headered.smc").path(), headered).expect("fixture");
    fs::write(temp.child("modified.smc").path(), modified).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("headered.smc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.smc").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            temp.child("update.ips").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("headered.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("applied.smc").path().to_str().expect("path"),
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_eq!(parse_single_json_line(&output)["status"], "succeeded");
    fs::read(temp.child("applied.smc").path()).expect("output")
}

#[test]
fn patch_apply_auto_header_keeps_the_header_for_an_expanding_raw_ips_patch() {
    // The tiebreaker compares two speculative applies. Both must be scored as
    // the same shape: the per-platform routines pick their header offset from
    // the file length (SNES reads a copier header only when `len % 1024 ==
    // 512`), so an expansion patch that lands the raw output on a different
    // residue than the headerless one once made the tiebreaker compare file
    // shapes instead of patch correctness, and strip a raw-basis patch.
    let temp = setup_temp_dir();
    let mut headered = vec![0_u8; 512];
    headered.extend_from_slice(&snes_rom_body());
    let mut modified = headered.clone();
    for index in 0..12_usize {
        let at = 0x1000 + index * 0x1000;
        modified[at..at + 32].copy_from_slice(&[0xC0 + index as u8; 32]);
    }
    // The appended run starts with zeros so the differ leaves a gap record on
    // both candidates, keeping the cheap geometry rules silent and forcing the
    // tiebreaker to decide.
    modified.extend_from_slice(&[0x00; 1000]);
    modified.extend_from_slice(&[0xEE; 2984]);
    assert_eq!(
        modified.len() % 1024,
        400,
        "fixture must not land on the copier residue"
    );

    assert_eq!(apply_auto_header_ips(&temp, &headered, &modified), modified);
}

#[test]
fn patch_apply_auto_header_keeps_the_header_for_a_shrinking_raw_ips_patch() {
    // An IPS truncate footer states the OUTPUT size, not the size of the bytes
    // the author patched. A raw-basis patch that shrinks a headered dump to
    // exactly its headerless length must not be read as evidence of a
    // headerless basis.
    let temp = setup_temp_dir();
    let mut headered = vec![0_u8; 512];
    headered.extend_from_slice(&snes_rom_body());
    let mut modified = headered[..65536].to_vec();
    modified[0x3000..0x3010].copy_from_slice(&[0xC7; 16]);
    assert_eq!(
        modified.len(),
        headered.len() - 512,
        "fixture must shrink to the headerless length"
    );

    assert_eq!(apply_auto_header_ips(&temp, &headered, &modified), modified);
}

#[test]
fn patch_apply_auto_header_reports_an_inferred_basis() {
    // Inferring the basis changes output bytes on evidence rather than proof,
    // so the report has to say so - a silent guess is indistinguishable from a
    // checksum-proved decision.
    let temp = setup_temp_dir();
    let base = vec![0xA5_u8; 32768];
    let mut modified = base.clone();
    modified[0] = b'Z';
    fs::write(temp.child("base.sfc").path(), &base).expect("fixture");
    fs::write(temp.child("modified.sfc").path(), &modified).expect("fixture");
    fs::write(temp.child("input.smc").path(), with_header(&base)).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.sfc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.sfc").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            temp.child("update.ips").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch header basis inferred as headerless"),
        "label must report the inferred basis: {label}"
    );
    assert!(
        label.contains("copier header"),
        "label must give the reason: {label}"
    );
}

#[test]
fn patch_apply_auto_header_tiebreaker_can_choose_the_raw_basis() {
    // The mirror of the headerless tiebreak: the record lands on the internal
    // ROM header only when applied to the headerless bytes, so raw wins. Raw
    // and "gave up" produce identical bytes, so this asserts the report note -
    // without it a tiebreaker hardcoded to one answer would still pass.
    const TITLE_AT: usize = 0x7FC0;
    let temp = setup_temp_dir();
    let title = b"ROM WEAVER TEST TITLE";
    let mut body = vec![0xA5_u8; 65536];
    body[TITLE_AT..TITLE_AT + title.len()].copy_from_slice(title);
    fs::write(temp.child("input.smc").path(), with_header(&body)).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: TITLE_AT as u32,
                data: vec![0x00; title.len()],
            }],
            None,
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.smc").path().to_str().expect("path"),
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch header basis inferred as raw"),
        "label must report the raw basis: {label}"
    );
    // Raw basis: the record wrote ROM payload and the internal header survived.
    let applied = fs::read(temp.child("output.smc").path()).expect("output");
    assert_eq!(
        &applied[512 + TITLE_AT..512 + TITLE_AT + title.len()],
        title
    );
}

#[test]
fn patch_apply_auto_header_infers_a_basis_from_a_read_only_input() {
    // Preserved dumps are routinely read-only, and the apply path must infer a
    // basis from one just like any other input. The permission handling this
    // relies on is covered directly in the `header_repair` unit tests; this is
    // the end-to-end scenario.
    const TITLE_AT: usize = 0x7FC0;
    const RECORD_AT: usize = 0x81C0;
    let temp = setup_temp_dir();
    let title = b"ROM WEAVER TEST TITLE";
    let mut body = vec![0xA5_u8; 65536];
    body[TITLE_AT..TITLE_AT + title.len()].copy_from_slice(title);
    let input = temp.child("input.smc");
    fs::write(input.path(), with_header(&body)).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: RECORD_AT as u32,
                data: vec![0x00; title.len()],
            }],
            None,
        ),
    )
    .expect("fixture");
    let mut permissions = fs::metadata(input.path()).expect("metadata").permissions();
    permissions.set_readonly(true);
    fs::set_permissions(input.path(), permissions).expect("read-only input");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch header basis inferred as headerless"),
        "a read-only input must not disable the tiebreaker: {label}"
    );
}

#[test]
fn patch_apply_auto_header_does_not_call_an_nsrt_header_copier_junk() {
    // The header-write rule rests on copier headers being padding nobody edits.
    // An NSRT-signed SNES copier header is not padding - it carries real dump
    // metadata, which is why the output policy keeps it - so a record inside it
    // is an ordinary edit and proves nothing about the basis.
    let temp = setup_temp_dir();
    let body = vec![0xA5_u8; 32768];
    fs::write(temp.child("input.smc").path(), with_nsrt_header(&body)).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0x100,
                data: vec![0x5A; 4],
            }],
            None,
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.smc").path().to_str().expect("path"),
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        !label.contains("patch header basis inferred as headerless"),
        "an NSRT header edit must not be read as a headerless basis: {label}"
    );
    // Kept the header, so the record landed inside the NSRT block as authored.
    let applied = fs::read(temp.child("output.smc").path()).expect("output");
    assert_eq!(&applied[0x100..0x104], &[0x5A; 4]);
    assert_eq!(&applied[0x1e8..0x1ec], b"NSRT");
}

#[test]
fn patch_apply_auto_header_keeps_a_super_magic_drive_header() {
    // Every .smd dump is 512 % 1024 bytes long, exactly the shape the size-based
    // copier-header test looks for, so a misnamed one used to read as a headered
    // SNES ROM and get its first 512 bytes stripped. Behind those bytes is
    // interleaved Genesis data, not a shorter ROM: no basis this code can
    // express is there, so the right answer is to leave the dump alone.
    let temp = setup_temp_dir();
    let mut plain = pseudo_random_bytes(64 * 1024, 22);
    plain[0x100..0x104].copy_from_slice(b"SEGA");
    let dump = super_magic_drive_dump(&plain);
    assert_eq!(dump.len() % 1024, 512, "fixture must look copier-headered");
    fs::write(temp.child("input.smc").path(), &dump).expect("fixture");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![
                TestIpsRecord::Literal {
                    offset: 0x100,
                    data: vec![0x5A; 4],
                },
                TestIpsRecord::Literal {
                    offset: 0x2000,
                    data: vec![0x5B; 4],
                },
            ],
            None,
        ),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.smc").path().to_str().expect("path"),
            "--patch-header",
            "auto",
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        !label.contains("input header stripped"),
        "an interleaved Genesis dump has no removable header: {label}"
    );

    // The records landed where the patch put them, with the .smd header intact.
    let mut expected = dump;
    expected[0x100..0x104].copy_from_slice(&[0x5A; 4]);
    expected[0x2000..0x2004].copy_from_slice(&[0x5B; 4]);
    assert_eq!(
        fs::read(temp.child("output.smc").path()).expect("output"),
        expected
    );
}

/// Build a patch with rom-weaver's own creator from `original` to `modified`,
/// so the basis it was authored against is unambiguous by construction.
fn create_basis_patch(
    temp: &TempDir,
    format: &str,
    original: &[u8],
    modified: &[u8],
    patch_name: &str,
) -> PathBuf {
    fs::write(temp.child("basis-original.bin").path(), original).expect("fixture");
    fs::write(temp.child("basis-modified.bin").path(), modified).expect("fixture");
    let patch = temp.child(patch_name).path().to_path_buf();
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("basis-original.bin")
                .path()
                .to_str()
                .expect("path"),
            "--modified",
            temp.child("basis-modified.bin")
                .path()
                .to_str()
                .expect("path"),
            "--format",
            format,
            "--output",
            patch.to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    patch
}

/// A body whose 12 scattered edits leave the structural rules with nothing to
/// say: no record starts past the shorter candidate's end, none lands in the
/// copier header, and both candidates score alike after applying. Only
/// checksum proof can decide a basis here.
fn evidence_free_edits(body: &[u8]) -> Vec<u8> {
    let mut modified = body.to_vec();
    for index in 0..12_usize {
        let at = 0x1000 + index * 0x1000;
        modified[at..at + 32].copy_from_slice(&[0xC0 + index as u8; 32]);
    }
    modified
}

#[test]
fn patch_apply_auto_header_proves_the_basis_from_a_declared_md5() {
    // The auto decision used to compare crc32 and nothing else, so a checksum
    // pinned under any other algorithm was ignored and the run fell through to
    // guessing. This patch gives the structural rules nothing, so the declared
    // md5 is the only thing that can decide it.
    let temp = setup_temp_dir();
    let body = snes_rom_body();
    let modified = evidence_free_edits(&body);
    let patch = create_basis_patch(&temp, "ips", &body, &modified, "update.ips");
    fs::write(temp.child("input.smc").path(), with_header(&body)).expect("fixture");
    // `basis-original.bin` is the headerless body the patch was authored from.
    let headerless_md5 = checksum_value(temp.child("basis-original.bin").path(), "md5");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            patch.to_str().expect("path"),
            "--expect-in",
            &format!("md5={headerless_md5}"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert_eq!(json["status"], "succeeded", "label: {label}");
    assert!(
        !label.contains("patch header basis inferred"),
        "a checksum-proved basis is proof, not inference: {label}"
    );
    assert_eq!(
        fs::read(temp.child("output.sfc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_proves_the_basis_from_an_embedded_md5() {
    // RUP stores a per-variant source md5 and no crc32 at all, so its proof was
    // invisible to the auto decision and the basis came from a fallback rule
    // instead. Proof must decide it, and a proved decision carries no inferred
    // note.
    let temp = setup_temp_dir();
    let body = snes_rom_body();
    let modified = evidence_free_edits(&body);
    let patch = create_basis_patch(&temp, "rup", &body, &modified, "update.rup");
    fs::write(temp.child("input.smc").path(), with_header(&body)).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            patch.to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("input header stripped (512 bytes"),
        "the embedded md5 must strip the header: {label}"
    );
    assert!(
        !label.contains("patch header basis inferred"),
        "a checksum-proved basis is proof, not inference: {label}"
    );
    assert_eq!(
        fs::read(temp.child("output.sfc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_tiebreaks_a_patch_with_no_record_geometry() {
    // The record-geometry probe reads IPS records only, and a patch it cannot
    // read used to end the decision before the tiebreak ever ran. VCDIFF has no
    // records to probe and states no whole-file checksum, but it does carry a
    // per-window target checksum: decoded against the wrong source it cannot
    // reproduce the output it promised, so the format itself rules that
    // candidate out.
    let temp = setup_temp_dir();
    let body = snes_rom_body();
    let modified = evidence_free_edits(&body);
    let patch = create_basis_patch(&temp, "xdelta", &body, &modified, "update.xdelta");
    fs::write(temp.child("input.smc").path(), with_header(&body)).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            patch.to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch header basis inferred as headerless"),
        "a basis decided on evidence must be reported: {label}"
    );
    assert_eq!(
        fs::read(temp.child("output.sfc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_tiebreak_keeps_a_raw_basis_with_no_record_geometry() {
    // The mirror of the case above: the same recordless format authored against
    // the headered dump must keep its header. Without this a tiebreak that
    // always answered "headerless" would look correct.
    let temp = setup_temp_dir();
    let headered = with_header(&snes_rom_body());
    let modified = evidence_free_edits(&headered);
    let patch = create_basis_patch(&temp, "xdelta", &headered, &modified, "update.xdelta");
    fs::write(temp.child("input.smc").path(), &headered).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            patch.to_str().expect("path"),
            "--output",
            temp.child("output.smc").path().to_str().expect("path"),
            "--output-header",
            "keep",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        !label.contains("input header stripped"),
        "a raw-basis patch must keep the header: {label}"
    );
    assert_eq!(
        fs::read(temp.child("output.smc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_reads_a_rejected_apply_as_proof() {
    // APS GBA verifies its input: an exact source size plus a per-block source
    // CRC16. It cannot state a whole-file checksum, so the tiebreak asks the
    // format itself - the basis it refuses to apply to is not the one it was
    // authored against.
    let temp = setup_temp_dir();
    let body = snes_rom_body();
    let modified = evidence_free_edits(&body);
    let patch = create_basis_patch(&temp, "apsgba", &body, &modified, "update.aps");
    fs::write(temp.child("input.smc").path(), with_header(&body)).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            patch.to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch header basis inferred as headerless"),
        "a basis decided on evidence must be reported: {label}"
    );
    assert!(
        label.contains("rejects the raw"),
        "the report must name the evidence: {label}"
    );
    assert_eq!(
        fs::read(temp.child("output.sfc").path()).expect("output"),
        modified
    );
}

#[test]
fn patch_apply_auto_header_still_tiebreaks_when_checksums_are_ignored() {
    // APS GBA states an exact source size and a per-block source CRC16. A dump
    // that differs from the author's original inside a patched block fails the
    // CRC16 as the headerless candidate and the size as the raw one, so the
    // format refuses both and the tiebreak used to stop right there: the header
    // stayed on and, with validation ignored, every change landed 512 bytes off
    // with nothing to say so. Those refusals are the ones the user asked to
    // ignore, so the ROM-header comparison decides instead - it reads no
    // checksum at all.
    let temp = setup_temp_dir();
    let body = snes_rom_body();
    let modified = evidence_free_edits(&body);
    let patch = create_basis_patch(&temp, "apsgba", &body, &modified, "update.aps");

    let mut dump = body.clone();
    dump[0x1001] ^= 0xFF;
    fs::write(temp.child("input.smc").path(), with_header(&dump)).expect("fixture");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            patch.to_str().expect("path"),
            "--output",
            temp.child("output.sfc").path().to_str().expect("path"),
            "--ignore-checksum-validation",
            "--output-header",
            "strip",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch header basis inferred as headerless"),
        "ignoring checksum validation must not silence the tiebreak: {label}"
    );
    // The patch XORs its payload onto the source, so the one differing byte
    // carries through; every other byte proves the basis was right.
    let mut expected = modified.clone();
    expected[0x1001] ^= 0xFF;
    assert_eq!(
        fs::read(temp.child("output.sfc").path()).expect("output"),
        expected
    );
}

/// Shortest N64 ROM that carries a boot checksum: it covers 0x1000..0x101000.
const N64_BOOT_CHECKSUM_END: usize = 0x101000;

/// A big-endian N64 ROM with a deterministic pseudo-random body, long enough to
/// carry a boot checksum. The stored checksum at 0x10..0x18 is left wrong;
/// `repair_n64_rom` fixes it with rom-weaver's own repair pass.
fn n64_big_endian_rom(seed: u64) -> Vec<u8> {
    // Mix the seed before use: a bare `seed | 1` collides on consecutive seeds,
    // which would quietly hand two fixtures the same body.
    let mut state = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
    let mut rom = vec![0x80, 0x37, 0x12, 0x40];
    rom.extend((0..N64_BOOT_CHECKSUM_END - 4).map(|_| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state >> 24) as u8
    }));
    rom
}

/// Put a correct boot checksum in a fixture with rom-weaver's own repair pass,
/// so no copy of the checksum algorithm lives in the tests. The patch is a
/// record that rewrites one byte with the value already there, because
/// `--repair-checksum` only runs as part of an apply.
fn repair_n64_rom(temp: &TempDir, rom: &[u8], name: &str) -> Vec<u8> {
    let source = temp.child(format!("{name}-stale.z64"));
    let patch = temp.child(format!("{name}-noop.ips"));
    let output = temp.child(format!("{name}.z64"));
    fs::write(source.path(), rom).expect("fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0x40,
                data: vec![rom[0x40]],
            }],
            None,
        ),
    )
    .expect("fixture");
    let report = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            source.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--repair-checksum",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&report);
    assert_eq!(json["status"], "succeeded");
    let repaired = fs::read(output.path()).expect("repaired fixture");
    // Only the stored checksum may move; anything else means another platform's
    // repair pass also claimed the fixture and the test would be measuring that.
    for (offset, (before, after)) in rom.iter().zip(&repaired).enumerate() {
        assert!(
            before == after || (0x10..0x18).contains(&offset),
            "repair changed offset {offset:#x} outside the stored checksum"
        );
    }
    repaired
}

#[test]
fn patch_apply_auto_n64_order_infers_from_the_internal_boot_checksum() {
    // The realistic checksumless case: an IPS hack authored against the .z64
    // dump, handed to a user who has the .v64. The patch fixes the boot checksum
    // the way an N64 hack has to, and only the author's order leaves that
    // checksum correct - so applying all three ways and asking which result the
    // console would still boot names the order.
    let temp = setup_temp_dir();
    let original = repair_n64_rom(&temp, &n64_big_endian_rom(1), "original");
    let mut modified = original.clone();
    // Inside 0x1000..0x101000, so the boot checksum changes with it and the
    // patch has to carry a new one.
    modified[0x2000..0x2020].copy_from_slice(&[0xC3; 32]);
    let modified = repair_n64_rom(&temp, &modified, "modified");
    assert_ne!(
        original[0x10..0x18],
        modified[0x10..0x18],
        "the fixture must change the stored checksum"
    );

    let patch = temp.child("update.ips");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("original.z64").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.z64").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let input = temp.child("input.v64");
    fs::write(input.path(), byte_swap_pairs(&original)).expect("fixture");
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            temp.child("output.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch N64 byte order inferred as big-endian"),
        "label must report the inferred order: {label}"
    );
    assert!(
        label.contains("boot checksum"),
        "label must give the reason: {label}"
    );
    // Applied against the big-endian bytes and written back in the order the
    // input arrived in.
    assert_eq!(
        fs::read(temp.child("output.v64").path()).expect("output"),
        byte_swap_pairs(&modified)
    );
}

#[test]
fn patch_apply_auto_n64_order_keeps_the_order_when_the_input_is_not_the_base() {
    // The same patch against a ROM it was never made for. No order leaves a
    // correct boot checksum, so nothing is inferred and the bytes stay where the
    // user put them - the outcome that keeps a wrong guess from corrupting a
    // dump silently.
    let temp = setup_temp_dir();
    let original = repair_n64_rom(&temp, &n64_big_endian_rom(2), "original");
    let mut modified = original.clone();
    modified[0x2000..0x2020].copy_from_slice(&[0xC3; 32]);
    let modified = repair_n64_rom(&temp, &modified, "modified");

    let patch = temp.child("update.ips");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("original.z64").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.z64").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let stranger = byte_swap_pairs(&repair_n64_rom(&temp, &n64_big_endian_rom(3), "stranger"));
    let input = temp.child("input.v64");
    fs::write(input.path(), &stranger).expect("fixture");
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            temp.child("output.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        !label.contains("patch N64 byte order inferred"),
        "no order may be inferred from a ROM the patch was not made for: {label}"
    );
    // Kept the input's order, so the records landed exactly where they were
    // addressed.
    let mut expected = stranger;
    expected[0x10..0x18].copy_from_slice(&modified[0x10..0x18]);
    expected[0x2000..0x2020].copy_from_slice(&[0xC3; 32]);
    assert_eq!(
        fs::read(temp.child("output.v64").path()).expect("output"),
        expected
    );
}

/// A short big-endian N64 ROM plus an IPS patch that rewrites the first 16
/// header bytes, magic included. The magic it writes is what names the order the
/// patch was authored in.
fn n64_header_rewrite_fixture(temp: &TempDir) -> (Vec<u8>, Vec<u8>) {
    let mut z64 = vec![0x80, 0x37, 0x12, 0x40];
    z64.extend((0..0x100 - 4).map(|index| (index as u8).wrapping_mul(7).wrapping_add(3)));
    let mut header = vec![0x80, 0x37, 0x12, 0x40];
    header.extend_from_slice(&[0x00, 0x00, 0x00, 0x0F]);
    header.extend_from_slice(&[0x00, 0x00, 0x04, 0x00]);
    header.extend_from_slice(&[0x00, 0x00, 0x14, 0x44]);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: header.clone(),
            }],
            None,
        ),
    )
    .expect("fixture");
    fs::write(temp.child("input.v64").path(), byte_swap_pairs(&z64)).expect("fixture");
    let mut applied = z64;
    applied[..header.len()].copy_from_slice(&header);
    (applied, header)
}

#[test]
fn patch_apply_auto_n64_order_infers_from_a_written_magic() {
    // A patch whose first record rewrites the ROM header carries the magic it
    // was authored against. Only one order spells that magic, so this settles
    // the question outright - no speculative applies needed.
    let temp = setup_temp_dir();
    let (applied_z64, _) = n64_header_rewrite_fixture(&temp);

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.v64").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--output",
            temp.child("output.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("patch N64 byte order inferred as big-endian"),
        "label must report the inferred order: {label}"
    );
    assert!(
        label.contains("magic"),
        "label must give the reason: {label}"
    );
    assert_eq!(
        fs::read(temp.child("output.v64").path()).expect("output"),
        byte_swap_pairs(&applied_z64)
    );
}

#[test]
fn patch_apply_n64_order_keep_overrides_the_inference() {
    // `keep` is an instruction, not a hint. Even with a magic that names another
    // order, the bytes stay exactly where the user asked for them.
    let temp = setup_temp_dir();
    let (_, header) = n64_header_rewrite_fixture(&temp);
    let input = fs::read(temp.child("input.v64").path()).expect("input");

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.v64").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--n64-byte-order",
            "keep",
            "--output",
            temp.child("output.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        !label.contains("patch N64 byte order inferred"),
        "keep must not infer anything: {label}"
    );
    let mut expected = input;
    expected[..header.len()].copy_from_slice(&header);
    assert_eq!(
        fs::read(temp.child("output.v64").path()).expect("output"),
        expected
    );
}

#[test]
fn patch_apply_auto_n64_order_leaves_a_checksummed_patch_alone() {
    // Checksum proof still owns the decision when a format carries it: this BPS
    // patch names its source exactly, and the structural fallback must not run
    // at all. Regression guard for the fallback reaching past its case.
    let temp = setup_temp_dir();
    let z64 = [
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let mut modified_z64 = z64;
    modified_z64[12..].copy_from_slice(&[0xde, 0xad, 0xbe, 0xef]);
    fs::write(temp.child("original.z64").path(), z64).expect("fixture");
    fs::write(temp.child("modified.z64").path(), modified_z64).expect("fixture");
    fs::write(temp.child("input.v64").path(), byte_swap_pairs(&z64)).expect("fixture");
    create_bps_patch(
        temp.child("original.z64").path(),
        temp.child("modified.z64").path(),
        temp.child("update.bps").path(),
    );

    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.v64").path().to_str().expect("path"),
            "--patch",
            temp.child("update.bps").path().to_str().expect("path"),
            "--output",
            temp.child("output.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        !label.contains("patch N64 byte order inferred"),
        "a checksum-proved order is not an inference: {label}"
    );
    assert_eq!(
        fs::read(temp.child("output.v64").path()).expect("output"),
        byte_swap_pairs(&modified_z64)
    );
}

fn xdelta_create_in(cwd: &Path, index: usize) -> std::process::Output {
    let original = cwd.join(format!("original-{index}.bin"));
    let modified = cwd.join(format!("modified-{index}.bin"));
    let patch = cwd.join(format!("update-{index}.xdelta"));
    fs::write(&original, pseudo_random_bytes(64 * 1024, 1)).expect("original");
    let mut changed = pseudo_random_bytes(64 * 1024, 1);
    changed[1000] ^= 0xff;
    fs::write(&modified, changed).expect("modified");
    let mut command = Command::cargo_bin("rom-weaver").expect("binary");
    command
        .current_dir(cwd)
        // The CLI resolves its temp parent from PWD, which a child does not update itself.
        .env("PWD", cwd)
        .args(["--json", "patch", "create", "--original"])
        .arg(&original)
        .arg("--modified")
        .arg(&modified)
        .args(["--format", "xdelta", "--output"])
        .arg(&patch)
        .args(["--force"]);
    let output = command.output().expect("run rom-weaver");
    assert!(
        output.status.success(),
        "run {index} failed: {}",
        String::from_utf8_lossy(&output.stdout)
    );
    assert!(patch.exists(), "run {index} wrote its patch");
    output
}

fn assert_no_temp_folder_left(cwd: &Path) {
    let leftovers: Vec<_> = fs::read_dir(cwd)
        .expect("read cwd")
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("rom-weaver-out")
        })
        .collect();
    assert!(leftovers.is_empty(), "leftover temp folders: {leftovers:?}");
}

#[test]
fn xdelta_create_leaves_no_temp_folder_in_the_working_directory() {
    let temp = setup_temp_dir();
    xdelta_create_in(temp.path(), 0);
    assert_no_temp_folder_left(temp.path());
}

#[test]
fn concurrent_xdelta_runs_in_one_directory_all_succeed_and_clean_up() {
    let temp = setup_temp_dir();
    let cwd = temp.path().to_path_buf();
    let handles: Vec<_> = (0..8)
        .map(|index| {
            let cwd = cwd.clone();
            std::thread::spawn(move || {
                for round in 0..3 {
                    xdelta_create_in(&cwd, index * 10 + round);
                }
            })
        })
        .collect();
    for handle in handles {
        handle.join().expect("worker run");
    }
    assert_no_temp_folder_left(&cwd);
}

#[cfg(unix)]
mod termination_signals {
    use super::*;
    use std::os::unix::process::{CommandExt, ExitStatusExt};
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    /// A long compressing apply in `cwd`, returned once it has created its private temp folder.
    fn spawn_long_apply(cwd: &Path, ignored_signal: Option<i32>) -> std::process::Child {
        let original = cwd.join("original.bin");
        let modified = cwd.join("modified.bin");
        let patch = cwd.join("update.xdelta");
        fs::write(&original, pseudo_random_bytes(48 * 1024 * 1024, 7)).expect("original");
        let mut changed = pseudo_random_bytes(48 * 1024 * 1024, 7);
        changed[1000] ^= 0xff;
        fs::write(&modified, changed).expect("modified");
        let bin = assert_cmd::cargo::cargo_bin("rom-weaver");
        let status = std::process::Command::new(&bin)
            .current_dir(cwd)
            .env("PWD", cwd)
            .args(["patch", "create", "--original"])
            .arg(&original)
            .arg("--modified")
            .arg(&modified)
            .args(["--format", "xdelta", "--output"])
            .arg(&patch)
            .output()
            .expect("create")
            .status;
        assert!(status.success());
        let mut command = std::process::Command::new(&bin);
        command
            .current_dir(cwd)
            .env("PWD", cwd)
            .args(["patch", "apply", "--input"])
            .arg(&original)
            .arg("--patch")
            .arg(&patch)
            .args(["--output"])
            .arg(cwd.join("out.7z"))
            .args(["--compress-level", "max"])
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // Set every signal either way so the result does not depend on the runner's inherited dispositions.
        // SAFETY: only async-signal-safe signal() runs between fork and exec.
        unsafe {
            command.pre_exec(move || {
                for signal in [libc::SIGINT, libc::SIGHUP, libc::SIGTERM] {
                    let disposition = if ignored_signal == Some(signal) {
                        libc::SIG_IGN
                    } else {
                        libc::SIG_DFL
                    };
                    libc::signal(signal, disposition);
                }
                Ok(())
            });
        }
        let child = command.spawn().expect("spawn apply");
        let deadline = Instant::now() + Duration::from_secs(60);
        while !fs::read_dir(cwd).expect("read cwd").flatten().any(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("rom-weaver-out")
        }) {
            assert!(Instant::now() < deadline, "temp folder never appeared");
            std::thread::sleep(Duration::from_millis(5));
        }
        child
    }

    #[test]
    fn sigterm_cancels_cleanly_and_leaves_no_temp_folder() {
        let temp = setup_temp_dir();
        let mut child = spawn_long_apply(temp.path(), None);
        unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
        let status = child.wait().expect("wait");
        assert_eq!(status.code(), Some(130), "{status:?}");
        assert_no_temp_folder_left(temp.path());
    }

    #[test]
    fn inherited_ignored_sighup_still_lets_the_run_finish() {
        let temp = setup_temp_dir();
        let mut child = spawn_long_apply(temp.path(), Some(libc::SIGHUP));
        unsafe { libc::kill(child.id() as i32, libc::SIGHUP) };
        let status = child.wait().expect("wait");
        assert!(status.success(), "{status:?} signal {:?}", status.signal());
        assert!(temp.path().join("out.7z").exists());
        assert_no_temp_folder_left(temp.path());
    }

    /// A shell's background job starts with SIGINT ignored, so a terminal Ctrl-C aimed at the
    /// foreground job must not cancel it.
    #[test]
    fn inherited_ignored_sigint_still_lets_the_run_finish() {
        let temp = setup_temp_dir();
        let mut child = spawn_long_apply(temp.path(), Some(libc::SIGINT));
        unsafe { libc::kill(child.id() as i32, libc::SIGINT) };
        let status = child.wait().expect("wait");
        assert!(status.success(), "{status:?} signal {:?}", status.signal());
        assert!(temp.path().join("out.7z").exists());
        assert_no_temp_folder_left(temp.path());
    }

    /// The first SIGINT must stop the VCDIFF window loops, sequential (`--threads 1`) and
    /// parallel, instead of letting the whole diff finish before the run reports 130.
    #[test]
    fn first_sigint_stops_an_xdelta_create_before_the_diff_finishes() {
        use std::io::{BufRead, BufReader, Read};

        for threads in ["1", "2"] {
            let temp = setup_temp_dir();
            let original = temp.path().join("original.bin");
            let modified = temp.path().join("modified.bin");
            fs::write(&original, pseudo_random_bytes(96 * 1024 * 1024, 11)).expect("original");
            let mut changed = pseudo_random_bytes(96 * 1024 * 1024, 11);
            changed[1000] ^= 0xff;
            fs::write(&modified, changed).expect("modified");
            // The output sits in directories the run creates, which a cancel must also remove.
            let patch = temp.path().join("new1/new2/update.xdelta");
            let mut command =
                std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"));
            command
                .current_dir(temp.path())
                .env("PWD", temp.path())
                .args(["patch", "create", "--original"])
                .arg(&original)
                .arg("--modified")
                .arg(&modified)
                .args([
                    "--format",
                    "xdelta",
                    "--log-level",
                    "debug",
                    "--threads",
                    threads,
                ])
                .arg("--output")
                .arg(&patch)
                .stdout(Stdio::null())
                .stderr(Stdio::piped());
            // SAFETY: only async-signal-safe signal() runs between fork and exec.
            unsafe {
                command.pre_exec(|| {
                    libc::signal(libc::SIGINT, libc::SIG_DFL);
                    Ok(())
                });
            }
            let mut child = command.spawn().expect("spawn create");
            let mut stderr = BufReader::new(child.stderr.take().expect("stderr"));
            let mut log = String::new();
            // The run installs its signal handler before it logs the start of the diff.
            while !log.contains("xdelta create start") {
                let read = stderr.read_line(&mut log).expect("read stderr");
                assert!(read > 0, "create ended before the diff started: {log}");
            }
            unsafe { libc::kill(child.id() as i32, libc::SIGINT) };
            stderr.read_to_string(&mut log).expect("read stderr");
            let status = child.wait().expect("wait");
            assert_eq!(
                status.code(),
                Some(130),
                "threads {threads}: {status:?}\n{log}"
            );
            assert!(
                !log.contains("xdelta create phase timings"),
                "threads {threads}: the diff ran to completion after SIGINT\n{log}"
            );
            assert!(
                !temp.path().join("new1").exists(),
                "threads {threads}: a cancelled create left its output directories"
            );
        }
    }

    /// The second signal takes the forced `process::exit(130)` path, which skips every `Drop`; the
    /// gap lets the first signal land first (back-to-back kills merge into one delivery).
    #[test]
    fn second_sigterm_after_a_gap_exits_130_and_leaves_no_temp_folder() {
        let temp = setup_temp_dir();
        let preserved = temp.path().join("completed.bin");
        fs::write(&preserved, b"completed before cancellation").expect("completed output");
        let mut child = spawn_long_apply(temp.path(), None);
        unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
        std::thread::sleep(Duration::from_millis(30));
        unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
        let status = child.wait().expect("wait");
        assert_eq!(status.code(), Some(130), "{status:?}");
        assert_no_temp_folder_left(temp.path());
        assert_eq!(
            fs::read(preserved).expect("preserved output"),
            b"completed before cancellation"
        );
    }

    /// An output FIFO with no reader blocks the main thread inside output creation; the second
    /// signal must still exit 130 instead of hanging behind the creation gate.
    #[test]
    fn second_sigterm_while_blocked_opening_a_fifo_output_exits_130() {
        let temp = setup_temp_dir();
        let original = temp.path().join("original.bin");
        let modified = temp.path().join("modified.bin");
        let patch = temp.path().join("update.xdelta");
        fs::write(&original, pseudo_random_bytes(64 * 1024, 3)).expect("original");
        let mut changed = pseudo_random_bytes(64 * 1024, 3);
        changed[100] ^= 0xff;
        fs::write(&modified, changed).expect("modified");
        let bin = assert_cmd::cargo::cargo_bin("rom-weaver");
        let status = std::process::Command::new(&bin)
            .current_dir(temp.path())
            .env("PWD", temp.path())
            .args(["patch", "create", "--original"])
            .arg(&original)
            .arg("--modified")
            .arg(&modified)
            .args(["--format", "xdelta", "--output"])
            .arg(&patch)
            .output()
            .expect("create")
            .status;
        assert!(status.success());
        let fifo = temp.path().join("out.bin");
        let c_path = std::ffi::CString::new(fifo.to_str().expect("utf8 path")).expect("c path");
        // SAFETY: c_path is a valid NUL-terminated string.
        assert_eq!(unsafe { libc::mkfifo(c_path.as_ptr(), 0o600) }, 0);
        let mut command = std::process::Command::new(&bin);
        command
            .current_dir(temp.path())
            .env("PWD", temp.path())
            .args(["patch", "apply", "--input"])
            .arg(&original)
            .arg("--patch")
            .arg(&patch)
            .arg("--output")
            .arg(&fifo)
            .arg("--force")
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // SAFETY: only async-signal-safe signal() runs between fork and exec.
        unsafe {
            command.pre_exec(|| {
                libc::signal(libc::SIGTERM, libc::SIG_DFL);
                Ok(())
            });
        }
        let mut child = command.spawn().expect("spawn apply");
        // Let the run reach the blocking open of the reader-less FIFO.
        std::thread::sleep(Duration::from_millis(1500));
        unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
        std::thread::sleep(Duration::from_millis(100));
        unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
        let deadline = Instant::now() + Duration::from_secs(10);
        let status = loop {
            if let Some(status) = child.try_wait().expect("try_wait") {
                break status;
            }
            if Instant::now() >= deadline {
                let _ = child.kill();
                let _ = child.wait();
                panic!("process did not exit after two SIGTERMs");
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        assert_eq!(status.code(), Some(130), "{status:?}");
    }

    /// A stdin compress stages the piped bytes under `$TMPDIR/rom-weaver-stream-*`; the forced exit
    /// must remove that too.
    #[test]
    fn second_sigterm_during_a_stdin_compress_leaves_no_staging() {
        use std::io::Write;

        let temp = setup_temp_dir();
        let scratch = temp.path().join("tmp");
        fs::create_dir_all(&scratch).expect("scratch tmp");
        let payload = pseudo_random_bytes(48 * 1024 * 1024, 11);
        let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"));
        command
            .current_dir(temp.path())
            .env("PWD", temp.path())
            .env("TMPDIR", &scratch)
            .args([
                "compress", "--input", "-", "--format", "7z", "--level", "max",
            ])
            .arg("--output")
            .arg(temp.path().join("out.7z"))
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // SAFETY: only async-signal-safe signal() runs between fork and exec.
        unsafe {
            command.pre_exec(|| {
                libc::signal(libc::SIGTERM, libc::SIG_DFL);
                Ok(())
            });
        }
        let mut child = command.spawn().expect("spawn compress");
        let mut stdin = child.stdin.take().expect("stdin");
        let writer = std::thread::spawn(move || {
            let _ = stdin.write_all(&payload);
        });
        // The spool reaching its full size means stdin is drained and the compress is running.
        let deadline = Instant::now() + Duration::from_secs(60);
        loop {
            let spooled = fs::read_dir(&scratch)
                .expect("read scratch")
                .flatten()
                .any(|dir| {
                    dir.path()
                        .join("input")
                        .join("stdin.bin")
                        .metadata()
                        .is_ok_and(|meta| meta.len() == 48 * 1024 * 1024)
                });
            if spooled {
                break;
            }
            assert!(Instant::now() < deadline, "stdin was never fully staged");
            std::thread::sleep(Duration::from_millis(5));
        }
        unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
        std::thread::sleep(Duration::from_millis(30));
        unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
        let status = child.wait().expect("wait");
        writer.join().expect("writer");
        assert_eq!(status.code(), Some(130), "{status:?}");
        let leftovers: Vec<_> = fs::read_dir(&scratch)
            .expect("read scratch")
            .flatten()
            .map(|entry| entry.file_name())
            .collect();
        assert!(leftovers.is_empty(), "leftover temp entries: {leftovers:?}");
        assert_no_temp_folder_left(temp.path());
    }

    /// `checksum --input -` spools stdin to `$TMPDIR/rom-weaver-stdin-*.tmp`, then hashes that file.
    /// While the hash runs the forced exit skips `Drop`, so only the live-temp registration can
    /// remove the spool. (A spool still being drained cancels cleanly within milliseconds and would
    /// not exercise it.)
    #[test]
    fn second_sigterm_while_hashing_a_stdin_spool_leaves_no_spool_file() {
        use std::io::Write;

        const PAYLOAD: usize = 256 * 1024 * 1024;
        let temp = setup_temp_dir();
        let scratch = temp.path().join("tmp");
        fs::create_dir_all(&scratch).expect("scratch tmp");
        let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"));
        command
            .current_dir(temp.path())
            .env("PWD", temp.path())
            .env("TMPDIR", &scratch)
            .args([
                "checksum",
                "--input",
                "-",
                "--algo",
                "sha256,sha1,md5,blake3,crc32",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // SAFETY: only async-signal-safe signal() runs between fork and exec.
        unsafe {
            command.pre_exec(|| {
                libc::signal(libc::SIGTERM, libc::SIG_DFL);
                Ok(())
            });
        }
        let mut child = command.spawn().expect("spawn checksum");
        let mut stdin = child.stdin.take().expect("stdin");
        let payload = pseudo_random_bytes(PAYLOAD, 13);
        let writer = std::thread::spawn(move || {
            let _ = stdin.write_all(&payload);
        });
        let spool_len = || {
            fs::read_dir(&scratch)
                .expect("read scratch")
                .flatten()
                .filter(|entry| {
                    let name = entry.file_name();
                    let name = name.to_string_lossy();
                    name.starts_with("rom-weaver-stdin-") && name.ends_with(".tmp")
                })
                .filter_map(|entry| entry.metadata().ok())
                .map(|meta| meta.len())
                .max()
        };
        // A full-size spool means stdin hit EOF and the hash is running.
        let deadline = Instant::now() + Duration::from_secs(120);
        while spool_len() != Some(PAYLOAD as u64) {
            assert!(Instant::now() < deadline, "stdin spool never filled");
            std::thread::sleep(Duration::from_millis(2));
        }
        // Cancellation unwinds within milliseconds, so a spaced second signal would arrive after a
        // clean exit; burst signals until the process is gone so one lands mid-unwind.
        let status = loop {
            unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
            if let Some(status) = child.try_wait().expect("try_wait") {
                break status;
            }
            std::thread::sleep(Duration::from_micros(200));
        };
        writer.join().expect("writer");
        assert_eq!(status.code(), Some(130), "{status:?}");
        let leftovers: Vec<_> = fs::read_dir(&scratch)
            .expect("read scratch")
            .flatten()
            .map(|entry| entry.file_name())
            .collect();
        assert!(leftovers.is_empty(), "leftover temp entries: {leftovers:?}");
    }
}

#[test]
fn patch_validate_explains_that_stdin_input_is_unsupported() {
    let temp = setup_temp_dir();
    let patch = temp.child("fix.ips");
    fs::write(patch.path(), b"PATCHEOF").expect("patch fixture");
    let json = run_single_json_event(
        &[
            "patch",
            "validate",
            "-i",
            "-",
            "--patch",
            patch.path().to_str().expect("patch path"),
            "--json",
        ],
        2,
    );
    assert_eq!(
        json["label"],
        "patch validate does not read from stdin; pass a file path"
    );
}

#[test]
fn patch_apply_explains_that_stdin_input_is_unsupported() {
    let temp = setup_temp_dir();
    let patch = temp.child("fix.ips");
    fs::write(patch.path(), b"PATCHEOF").expect("patch fixture");
    let output = temp.child("out.bin");
    for extra in [&[][..], &["--dry-run"][..]] {
        let mut args = vec![
            "patch",
            "apply",
            "-i",
            "-",
            "--patch",
            patch.path().to_str().expect("patch path"),
            "-o",
            output.path().to_str().expect("output path"),
            "--json",
        ];
        args.extend_from_slice(extra);
        let json = run_single_json_event(&args, 2);
        assert_eq!(
            json["label"],
            "patch apply does not read from stdin; pass a file path"
        );
    }
}

#[test]
fn patch_apply_output_header_strip_accepts_headerless_extension() {
    let temp = setup_temp_dir();
    let input = temp.child("game.smc");
    let patch = temp.child("hack.ips");
    let output = temp.child("patched.sfc");
    // 512-byte copier header + 256 KiB ROM body.
    let rom = vec![0_u8; 512 + 256 * 1024];
    fs::write(input.path(), &rom).expect("rom fixture");
    // IPS: one byte at headerless offset 0x100.
    let mut ips = b"PATCH".to_vec();
    ips.extend_from_slice(&[0x00, 0x01, 0x00, 0x00, 0x01, 0xAA]);
    ips.extend_from_slice(b"EOF");
    fs::write(patch.path(), ips).expect("patch fixture");

    let args = [
        "patch",
        "apply",
        "--input",
        input.path().to_str().expect("path"),
        "--patch",
        patch.path().to_str().expect("path"),
        "--output",
        output.path().to_str().expect("path"),
        "--patch-header",
        "strip",
        "--output-header",
        "strip",
        "--jsonl",
    ];
    // A dry run must accept the same output name as the real run.
    let mut dry_run = args.to_vec();
    dry_run.push("--dry-run");
    command_stdout(&dry_run, 0);
    assert!(!output.path().exists(), "dry run must not write");

    command_stdout(&args, 0);

    let written = fs::read(output.path()).expect("headerless output");
    assert_eq!(written.len(), 256 * 1024);
    assert_eq!(written[0x100], 0xAA);

    // A requested headered `.smc` output is still renamed to `.sfc`.
    let headered_request = temp.child("renamed.smc");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            headered_request.path().to_str().expect("path"),
            "--output-header",
            "strip",
            "--jsonl",
        ],
        0,
    );
    assert!(!headered_request.path().exists());
    let renamed = fs::read(temp.child("renamed.sfc").path()).expect("renamed headerless output");
    assert_eq!(renamed.len(), 256 * 1024);
}

fn header_extension_swap_command(temp: &TempDir) -> Command {
    let mut command = Command::cargo_bin("rom-weaver").expect("binary");
    for name in [
        "HOME",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
        "XDG_DATA_HOME",
        "XDG_STATE_HOME",
    ] {
        let directory = temp.child(name);
        fs::create_dir_all(directory.path()).expect("isolated user directory");
        command.env(name, directory.path());
    }
    command.current_dir(temp.path());
    command
}

fn header_extension_swap_fixture(temp: &TempDir) -> (Vec<u8>, Vec<u8>) {
    let base = vec![0xa5; 32_768];
    let mut modified = base.clone();
    modified[0] = b'Z';
    let mut input = vec![0; 512];
    input.extend_from_slice(&base);
    fs::write(temp.child("base.sfc").path(), &base).expect("base");
    fs::write(temp.child("modified.sfc").path(), &modified).expect("modified");
    fs::write(temp.child("input.smc").path(), &input).expect("headered input");
    for (original, patch) in [("base.sfc", "update.bps"), ("modified.sfc", "identity.bps")] {
        header_extension_swap_command(temp)
            .args([
                "patch",
                "create",
                "--original",
                original,
                "--modified",
                "modified.sfc",
                "--format",
                "bps",
                "--output",
                patch,
                "--jsonl",
            ])
            .assert()
            .success();
    }
    (input, modified)
}

fn check_header_extension_swap_existing_output(force: bool, reject_output: bool) {
    for patch_count in [1, 2] {
        let temp = setup_temp_dir();
        let (input, modified) = header_extension_swap_fixture(&temp);
        let output = temp.child("output.sfc");
        fs::write(output.path(), b"SENTINEL").expect("existing output");
        let mut command = header_extension_swap_command(&temp);
        command.args([
            "patch",
            "apply",
            "--input",
            "input.smc",
            "--patch",
            "update.bps",
            "--output",
            "output.smc",
            "--no-compress",
            "--jsonl",
        ]);
        if patch_count == 2 {
            command.args(["--patch", "identity.bps"]);
        }
        if force {
            command.arg("--force");
        }
        if reject_output {
            command.args(["--expect-out", "crc32=deadbeef"]);
        }
        let succeeds = force && !reject_output;
        let result = command.assert().code(if succeeds { 0 } else { 1 });
        let event = parse_single_json_line(&result.get_output().stdout);
        let label = event["label"].as_str().expect("terminal label");
        if !force {
            assert!(
                label.contains("refusing to overwrite existing output"),
                "{label}"
            );
            assert!(label.contains("output.sfc"), "{label}");
            assert!(label.contains("--force"), "{label}");
        } else if reject_output {
            assert!(
                label.contains("output checksum mismatch for crc32"),
                "{label}"
            );
        }
        assert_eq!(
            fs::read(output.path()).expect("resolved output retained"),
            if succeeds {
                modified
            } else {
                b"SENTINEL".to_vec()
            },
            "patch_count={patch_count}, force={force}, reject_output={reject_output}"
        );
        assert_eq!(
            fs::read(temp.child("input.smc").path()).expect("input"),
            input
        );
        assert!(!temp.child("output.smc").path().exists());
    }
}

#[test]
fn patch_apply_header_extension_swap_rejects_existing_output() {
    check_header_extension_swap_existing_output(false, false);
}

#[test]
fn patch_apply_header_extension_swap_rejects_existing_output_before_expect_out() {
    check_header_extension_swap_existing_output(false, true);
}

#[test]
fn patch_apply_header_extension_swap_replaces_existing_output_with_force() {
    check_header_extension_swap_existing_output(true, false);
}

#[test]
fn patch_apply_header_extension_swap_keeps_existing_output_when_forced_expect_out_fails() {
    check_header_extension_swap_existing_output(true, true);
}

#[test]
fn patch_apply_header_extension_swap_rejects_source_aliases_with_force() {
    for patch_count in [1, 2] {
        for source in ["input.smc", "update.bps"] {
            let temp = setup_temp_dir();
            header_extension_swap_fixture(&temp);
            let source_path = temp.child(source);
            let original = fs::read(source_path.path()).expect("source");
            let output = temp.child("output.sfc");
            fs::hard_link(source_path.path(), output.path()).expect("source alias");
            let mut command = header_extension_swap_command(&temp);
            command.args([
                "patch",
                "apply",
                "--input",
                "input.smc",
                "--patch",
                "update.bps",
                "--output",
                "output.smc",
                "--no-compress",
                "--force",
                "--jsonl",
            ]);
            if patch_count == 2 {
                command.args(["--patch", "identity.bps"]);
            }
            let result = command.assert().code(1);
            let event = parse_single_json_line(&result.get_output().stdout);
            let label = event["label"].as_str().expect("terminal label");
            assert!(label.contains("resolve to the same file"), "{label}");
            assert!(label.contains("output.sfc"), "{label}");
            assert_eq!(fs::read(source_path.path()).expect("source kept"), original);
            assert_eq!(fs::read(output.path()).expect("alias kept"), original);
            assert!(!temp.child("output.smc").path().exists());
        }
    }
}

#[test]
fn patch_validate_independent_lists_every_patch_verdict_in_human_output() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), b"hello old world").expect("rom fixture");
    let good = temp.child("good.bps");
    let modified = temp.child("new.bin");
    fs::write(modified.path(), b"hello new world").expect("modified fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            input.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            good.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    // A patch made for a different source fails its source check.
    let other = temp.child("other.bin");
    let bad = temp.child("bad.bps");
    fs::write(other.path(), b"entirely different").expect("other fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            other.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "bps",
            "--output",
            bad.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    // A failed run reports on stderr.
    let stdout = String::from_utf8(
        command_output_with_env(
            &[
                "patch",
                "validate",
                "--input",
                input.path().to_str().expect("path"),
                "--independent",
                "--patch",
                good.path().to_str().expect("path"),
                "--patch",
                bad.path().to_str().expect("path"),
            ],
            &[],
            1,
        )
        .stderr,
    )
    .expect("utf8 stderr");

    assert!(stdout.contains("1/2 passed"), "{stdout}");
    assert!(stdout.contains("; pass good.bps"), "{stdout}");
    assert!(stdout.contains("; FAIL bad.bps: "), "{stdout}");
    assert!(
        !stdout.contains("\\n"),
        "verdicts must not carry escaped newlines: {stdout}"
    );
}

fn run_patch_check_command(
    command: &str,
    original: &assert_fs::fixture::ChildPath,
    patch: &assert_fs::fixture::ChildPath,
    output: Option<&assert_fs::fixture::ChildPath>,
    checks: &[(&str, String)],
    expected_code: i32,
) -> serde_json::Value {
    let mut args = vec![
        "patch",
        command,
        "--input",
        original.path().to_str().expect("path"),
        "--patch",
        patch.path().to_str().expect("path"),
    ];
    if let Some(output) = output {
        args.extend([
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
        ]);
    }
    for (flag, value) in checks {
        args.extend([*flag, value.as_str()]);
    }
    args.push("--jsonl");
    run_single_json_event(&args, expected_code)
}

#[test]
fn patch_apply_enforces_patch_input_and_output_checks() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let input_crc = checksum_value(original.path(), "crc32");
    let output_crc = checksum_value(temp.child("new.bin").path(), "crc32");

    for (name, checks, expected_flag) in [
        (
            "bad-input.bin",
            vec![("--patch-input-check", "crc32=deadbeef".to_string())],
            "--patch-input-check",
        ),
        (
            "bad-output.bin",
            vec![("--patch-output-check", "crc32=deadbeef".to_string())],
            "--patch-output-check",
        ),
        (
            "bad-both.bin",
            vec![
                ("--patch-input-check", format!("crc32={input_crc}")),
                ("--patch-output-check", "crc32=deadbeef".to_string()),
            ],
            "--patch-output-check",
        ),
    ] {
        let output = temp.child(name);
        let event = run_patch_check_command("apply", &original, &patch, Some(&output), &checks, 1);
        assert_eq!(event["status"], "failed", "{name}");
        let label = event["label"].as_str().expect("label");
        assert!(label.contains(expected_flag), "{name}: {label}");
        assert!(label.contains("update.bps"), "{name}: {label}");
        assert!(label.contains("expected deadbeef"), "{name}: {label}");
        assert!(label.contains("actual"), "{name}: {label}");
        assert!(!output.path().exists(), "{name} left an output behind");
    }

    // Either flag may be given alone.
    for (name, checks) in [
        (
            "ok-input.bin",
            vec![("--patch-input-check", format!("crc32={input_crc}"))],
        ),
        (
            "ok-output.bin",
            vec![("--patch-output-check", format!("crc32={output_crc}"))],
        ),
    ] {
        let output = temp.child(name);
        let event = run_patch_check_command("apply", &original, &patch, Some(&output), &checks, 0);
        assert_eq!(event["status"], "succeeded", "{name}");
        assert_eq!(
            fs::read(output.path()).expect("output"),
            b"hello new world",
            "{name}"
        );
    }
}

#[test]
fn patch_validate_enforces_patch_input_and_output_checks() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let input_crc = checksum_value(original.path(), "crc32");
    let output_crc = checksum_value(temp.child("new.bin").path(), "crc32");

    for flag in ["--patch-input-check", "--patch-output-check"] {
        let checks = [(flag, "crc32=deadbeef".to_string())];
        let event = run_patch_check_command("validate", &original, &patch, None, &checks, 1);
        assert_eq!(event["status"], "failed", "{flag}");
        let label = event["label"].as_str().expect("label");
        assert!(label.contains(flag), "{flag}: {label}");
        assert!(label.contains("update.bps"), "{flag}: {label}");
        assert!(label.contains("expected deadbeef"), "{flag}: {label}");
    }

    let checks = [
        ("--patch-input-check", format!("crc32={input_crc}")),
        ("--patch-output-check", format!("crc32={output_crc}")),
    ];
    let event = run_patch_check_command("validate", &original, &patch, None, &checks, 0);
    assert_eq!(event["status"], "succeeded");
}

/// 64 zero bytes (crc32 758d6336) plus two IPS patches written against it:
/// `first.ips` sets byte 0 to 1, `second.ips` sets byte 10 to 2.
fn write_zero_rom_and_two_ips(temp: &TempDir, rom_name: &str) -> (PathBuf, PathBuf, PathBuf) {
    let rom = temp.child(rom_name).path().to_path_buf();
    fs::write(&rom, [0u8; 64]).expect("rom fixture");
    let first = temp.child("first.ips").path().to_path_buf();
    let second = temp.child("second.ips").path().to_path_buf();
    for (path, offset, value) in [(&first, 0, 1u8), (&second, 10, 2u8)] {
        let records = vec![TestIpsRecord::Literal {
            offset,
            data: vec![value],
        }];
        fs::write(path, build_ips_patch(records, None)).expect("ips fixture");
    }
    (rom, first, second)
}

#[test]
fn patch_validate_checks_a_base_step_input_against_the_base_rom_like_apply() {
    let temp = setup_temp_dir();
    let (rom, first, second) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let output = temp.child("out.bin");
    let path = |path: &Path| path.to_str().expect("path").to_string();
    let chain = |command: &str, check: &str| {
        let mut args = vec![
            "patch".to_string(),
            command.to_string(),
            "--input".to_string(),
            path(&rom),
            "--patch".to_string(),
            path(&first),
            "--patch".to_string(),
            path(&second),
            "--patch-basis".to_string(),
            "base".to_string(),
            "--patch-input-check".to_string(),
            check.to_string(),
        ];
        if command == "apply" {
            args.extend(["--no-compress", "--force", "-o"].map(str::to_string));
            args.push(path(output.path()));
        }
        args
    };
    for (check, code) in [("crc32=758d6336", 0), ("crc32=deadbeef", 1)] {
        for command in ["apply", "validate"] {
            let args = chain(command, check);
            let args: Vec<&str> = args.iter().map(String::as_str).collect();
            command_output_with_env(&args, &[], code);
        }
    }
}

#[test]
fn default_patch_basis_base_checks_a_step_input_against_the_base_rom_in_apply_and_validate() {
    let temp = setup_temp_dir();
    let (rom, first, second) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let output = temp.child("out.bin");
    let rom = rom.to_str().expect("path");
    let first = first.to_str().expect("path");
    let second = second.to_str().expect("path");
    let out = output.path().to_str().expect("path");
    // Base ROM 758d6336 passes; the intermediate after first.ips (fab84ea3)
    // is not what the base-basis step reads, so it fails.
    for (check, code) in [("crc32=758d6336", 0), ("crc32=fab84ea3", 1)] {
        let chain = [
            "--input",
            rom,
            "--patch",
            first,
            "--patch-input-check",
            "",
            "--patch",
            second,
            "--default-patch-basis",
            "base",
            "--patch-input-check",
            check,
        ];
        let mut apply = vec!["patch", "apply"];
        apply.extend(chain);
        apply.extend(["--no-compress", "--force", "-o", out]);
        command_output_with_env(&apply, &[], code);
        let mut validate = vec!["patch", "validate"];
        validate.extend(chain);
        command_output_with_env(&validate, &[], code);
    }
}

/// One `--patch-basis` MUST NOT cancel `--default-patch-basis` for the other patches.
#[test]
fn a_patch_without_its_own_basis_keeps_the_shared_rule_in_apply_and_validate() {
    let temp = setup_temp_dir();
    let (rom, first, second) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let output = temp.child("out.bin");
    let rom = rom.to_str().expect("path");
    let first = first.to_str().expect("path");
    let second = second.to_str().expect("path");
    let out = output.path().to_str().expect("path");
    // As above: base ROM 758d6336 passes. The intermediate fab84ea3 fails only
    // while the second patch keeps the shared base rule.
    for (check, code) in [("crc32=758d6336", 0), ("crc32=fab84ea3", 1)] {
        let chain = [
            "--input",
            rom,
            "--patch",
            first,
            "--patch-basis",
            "base",
            "--patch",
            second,
            "--patch-input-check",
            check,
            "--default-patch-basis",
            "base",
        ];
        let mut apply = vec!["patch", "apply"];
        apply.extend(chain);
        apply.extend(["--no-compress", "--force", "-o", out]);
        command_output_with_env(&apply, &[], code);
        let mut validate = vec!["patch", "validate"];
        validate.extend(chain);
        command_output_with_env(&validate, &[], code);
    }
}

/// The shared rule can also come from a weave whose patch list `--patch` replaces.
#[test]
fn a_patch_without_its_own_basis_keeps_the_shared_rule_of_a_weave() {
    let temp = setup_temp_dir();
    let (rom, first, second) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let weave = temp.child("recipe.json");
    weave
        .write_str(
            r#"{
                "version": 2,
                "patchBasis": "base",
                "rom": { "path": "base.bin" },
                "patches": [{ "path": "first.ips" }]
            }"#,
        )
        .expect("weave fixture");
    let output = temp.child("out.bin");
    for (check, code) in [("crc32=758d6336", 0), ("crc32=fab84ea3", 1)] {
        command_output_with_env(
            &[
                "patch",
                "apply",
                "--input",
                rom.to_str().expect("path"),
                "--weave",
                weave.path().to_str().expect("path"),
                "--patch",
                first.to_str().expect("path"),
                "--patch-basis",
                "base",
                "--patch",
                second.to_str().expect("path"),
                "--patch-input-check",
                check,
                "--no-compress",
                "--force",
                "-o",
                output.path().to_str().expect("path"),
            ],
            &[],
            code,
        );
    }
}

#[test]
fn patch_validate_accepts_and_enforces_size_checks_like_apply() {
    let temp = setup_temp_dir();
    let (rom, first, _) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let output = temp.child("out.bin");
    let rom = rom.to_str().expect("path");
    let first = first.to_str().expect("path");
    let out = output.path().to_str().expect("path");
    for flag in ["--patch-input-check", "--patch-output-check"] {
        for (check, code) in [
            ("size=64", 0),
            ("crc32=758d6336,size=64", 0),
            ("size=65", 1),
        ] {
            if !check.contains(',') {
                command_output_with_env(
                    &[
                        "patch",
                        "apply",
                        "--input",
                        rom,
                        "--patch",
                        first,
                        flag,
                        check,
                        "--no-compress",
                        "--force",
                        "-o",
                        out,
                    ],
                    &[],
                    code,
                );
            }
            let check = if flag == "--patch-output-check" {
                check.replace("758d6336", "fab84ea3")
            } else {
                check.to_string()
            };
            command_output_with_env(
                &[
                    "patch", "validate", "--input", rom, "--patch", first, flag, &check,
                ],
                &[],
                code,
            );
        }
    }
}

#[test]
fn patch_apply_accepts_comma_separated_patch_check_values() {
    let temp = setup_temp_dir();
    let (rom, first, _) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let output = temp.child("out.bin");
    let rom = rom.to_str().expect("path");
    let first = first.to_str().expect("path");
    let out = output.path().to_str().expect("path");
    for (flag, check, code) in [
        ("--patch-input-check", "crc32=758d6336,size=64", 0),
        ("--patch-input-check", "crc32=758d6336, size=65", 1),
        ("--patch-output-check", "crc32=fab84ea3,size=64", 0),
        ("--patch-output-check", "crc32=758d6336,size=64", 1),
    ] {
        command_output_with_env(
            &[
                "patch",
                "apply",
                "--input",
                rom,
                "--patch",
                first,
                flag,
                check,
                "--no-compress",
                "--force",
                "-o",
                out,
            ],
            &[],
            code,
        );
    }
}

#[test]
fn repeated_patch_checks_accumulate_per_patch_in_apply_and_validate() {
    let temp = setup_temp_dir();
    let (rom, first, second) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let output = temp.child("out.bin");
    let rom = rom.to_str().expect("path");
    let first = first.to_str().expect("path");
    let second = second.to_str().expect("path");
    let out = output.path().to_str().expect("path");
    for (flag, first_check, second_check, code) in [
        ("--patch-input-check", "crc32=00000000", "size=64", 1),
        ("--patch-input-check", "crc32=758d6336", "size=64", 0),
        ("--patch-output-check", "crc32=00000000", "size=64", 1),
        ("--patch-output-check", "crc32=fab84ea3", "size=64", 0),
    ] {
        command_output_with_env(
            &[
                "patch",
                "apply",
                "--input",
                rom,
                "--patch",
                first,
                flag,
                first_check,
                flag,
                second_check,
                "--no-compress",
                "--force",
                "-o",
                out,
            ],
            &[],
            code,
        );
        command_output_with_env(
            &[
                "patch",
                "validate",
                "--input",
                rom,
                "--patch",
                first,
                flag,
                first_check,
                flag,
                second_check,
            ],
            &[],
            code,
        );
    }
    // Separate patches keep their accumulated checks independent.
    for (second_input_crc, code) in [("crc32=fab84ea3", 0), ("crc32=00000000", 1)] {
        command_output_with_env(
            &[
                "patch",
                "apply",
                "--input",
                rom,
                "--patch",
                first,
                "--patch-input-check",
                "crc32=758d6336",
                "--patch-input-check",
                "size=64",
                "--patch-output-check",
                "crc32=fab84ea3",
                "--patch-output-check",
                "size=64",
                "--patch",
                second,
                "--patch-basis",
                "previous",
                "--patch-input-check",
                second_input_crc,
                "--patch-input-check",
                "size=64",
                "--no-compress",
                "--force",
                "-o",
                out,
            ],
            &[],
            code,
        );
        command_output_with_env(
            &[
                "patch",
                "validate",
                "--input",
                rom,
                "--patch",
                first,
                "--patch-input-check",
                "crc32=758d6336",
                "--patch-input-check",
                "size=64",
                "--patch-output-check",
                "crc32=fab84ea3",
                "--patch-output-check",
                "size=64",
                "--patch",
                second,
                "--patch-basis",
                "previous",
                "--patch-input-check",
                second_input_crc,
                "--patch-input-check",
                "size=64",
            ],
            &[],
            code,
        );
    }
}

#[test]
fn patch_checks_reject_min_size_in_apply_and_validate() {
    let temp = setup_temp_dir();
    let (rom, first, _) = write_zero_rom_and_two_ips(&temp, "base.bin");
    let output = temp.child("out.bin");
    let rom = rom.to_str().expect("path");
    let first = first.to_str().expect("path");
    let out = output.path().to_str().expect("path");
    for flag in ["--patch-input-check", "--patch-output-check"] {
        let apply = [
            "patch",
            "apply",
            "--input",
            rom,
            "--patch",
            first,
            flag,
            "min-size=10",
            "--no-compress",
            "--force",
            "-o",
            out,
        ];
        let validate = [
            "patch",
            "validate",
            "--input",
            rom,
            "--patch",
            first,
            flag,
            "min-size=10",
        ];
        for args in [apply.as_slice(), validate.as_slice()] {
            let stderr = command_output_with_env(args, &[], 2).stderr;
            let stderr = String::from_utf8_lossy(&stderr);
            assert!(
                stderr.contains(&format!("{flag} does not accept min-size=N")),
                "{args:?}: {stderr}"
            );
        }
    }
}

#[test]
fn patch_apply_uses_a_raw_rom_whose_bytes_start_like_a_container_signature() {
    let temp = setup_temp_dir();
    let (rom, first, _) = write_zero_rom_and_two_ips(&temp, "weird.gba");
    // A gzip signature by chance; the .gba name says this is not a gzip file.
    let mut bytes = vec![0x1f, 0x8b, 0x08];
    bytes.resize(256, 0);
    fs::write(&rom, &bytes).expect("rom fixture");
    let output = temp.child("weird-out.gba");
    command_output_with_env(
        &[
            "patch",
            "apply",
            "--input",
            rom.to_str().expect("path"),
            "--patch",
            first.to_str().expect("path"),
            "--no-compress",
            "-o",
            output.path().to_str().expect("path"),
        ],
        &[],
        0,
    );
    let mut expected = bytes;
    expected[0] = 1;
    assert_eq!(fs::read(output.path()).expect("output"), expected);
}

#[cfg(unix)]
#[test]
fn patch_create_rejects_non_regular_modified_input_without_leaving_output() {
    let temp = setup_temp_dir();
    let original = temp.child("original.bin");
    fs::write(original.path(), b"original ROM bytes").expect("original fixture");
    let fifo = temp.child("modified.fifo");
    assert!(
        std::process::Command::new("mkfifo")
            .arg(fifo.path())
            .status()
            .expect("mkfifo")
            .success()
    );
    // Holding the FIFO open read-write keeps any open by the command from blocking.
    let _hold = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(fifo.path())
        .expect("open fifo");

    for name in ["from-fifo.bps", "from-fifo.ips"] {
        let output = temp.child(name);
        let event = run_single_json_event(
            &[
                "patch",
                "create",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                fifo.path().to_str().expect("path"),
                "--output",
                output.path().to_str().expect("path"),
                "--jsonl",
            ],
            1,
        );
        assert_eq!(event["status"], "failed", "{name}");
        assert!(
            event["label"]
                .as_str()
                .expect("label")
                .contains("not a regular file"),
            "{name}: {}",
            event["label"]
        );
        assert!(!output.path().exists(), "{name} left an output behind");
    }
}

#[test]
fn patch_validate_independent_enforces_patch_input_and_output_checks() {
    let temp = setup_temp_dir();
    let (original, patch) = make_bps_patch_fixture(&temp);
    let input_crc = checksum_value(original.path(), "crc32");
    let output_crc = checksum_value(temp.child("new.bin").path(), "crc32");
    let run = |checks: &[(&str, String)], code: i32| {
        let mut args = vec![
            "patch",
            "validate",
            "--independent",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
        ];
        for (flag, value) in checks {
            args.extend([*flag, value.as_str()]);
        }
        args.push("--jsonl");
        run_single_json_event(&args, code)
    };

    for flag in ["--patch-input-check", "--patch-output-check"] {
        let event = run(&[(flag, "crc32=deadbeef".to_string())], 1);
        let label = event["label"].as_str().expect("label");
        assert!(label.contains("FAIL update.bps"), "{flag}: {label}");
        assert!(label.contains(flag), "{flag}: {label}");
    }
    let event = run(
        &[
            ("--patch-input-check", format!("crc32={input_crc}")),
            ("--patch-output-check", format!("crc32={output_crc}")),
        ],
        0,
    );
    assert!(
        event["label"]
            .as_str()
            .expect("label")
            .contains("pass update.bps")
    );
}

#[test]
fn patch_create_mod_warns_when_original_is_not_paper_mario() {
    let temp = setup_temp_dir();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let output = temp.child("out.mod");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");

    let json = run_single_json_event(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let text = json.to_string();
    assert!(text.contains("Paper Mario (USA) v1.0"), "{text}");
}

#[test]
fn patch_apply_auto_n64_warns_when_ips_order_is_a_guess_on_v64_input() {
    let temp = setup_temp_dir();
    let mut z64: Vec<u8> = (0..0x2000_u32)
        .map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8)
        .collect();
    z64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    let mut modified_z64 = z64.clone();
    for offset in (0x1000..0x1800).step_by(0x101) {
        modified_z64[offset] ^= 0xff;
    }
    fs::write(temp.child("a.z64").path(), &z64).expect("fixture");
    fs::write(temp.child("b.z64").path(), &modified_z64).expect("fixture");
    fs::write(temp.child("a.v64").path(), byte_swap_pairs(&z64)).expect("fixture");
    create_ips_patch(
        temp.child("a.z64").path(),
        temp.child("b.z64").path(),
        temp.child("p.ips").path(),
    );

    let json = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("a.v64").path().to_str().expect("path"),
            "--patch",
            temp.child("p.ips").path().to_str().expect("path"),
            "--output",
            temp.child("out.v64").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    let warnings = json["details"]["warnings"].to_string();
    assert!(warnings.contains("--n64-byte-order"), "{json}");
    assert!(warnings.contains("byte-swapped"), "{json}");
}

#[test]
fn patch_apply_dry_run_plan_lists_device_code_step() {
    let temp = setup_temp_dir();
    let input = temp.child("g.nes");
    let mut rom = b"NES\x1a\x01\x01\x00\x00".to_vec();
    rom.resize(16 + 16384 + 8192, 0);
    fs::write(input.path(), rom).expect("fixture");
    let output = temp.child("d.nes");
    let json = parse_json_lines(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--code",
            "SXIOPO",
            "-n",
            "--output",
            output.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    ))
    .pop()
    .expect("event");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("would apply 1 patch(es)")
    );
    let patches = json["details"]["patches"].as_array().expect("patches");
    assert_eq!(patches.len(), 1, "{json}");
    assert!(
        patches[0].as_str().expect("entry").contains("SXIOPO"),
        "{json}"
    );
    assert!(!output.path().exists());
}

#[cfg(unix)]
#[test]
fn patch_apply_and_validate_reject_a_piped_rom_input() {
    let temp = setup_temp_dir();
    let patch = temp.child("change.ips");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 4,
                data: vec![0xaa; 4],
            }],
            None,
        ),
    )
    .expect("ips fixture");
    let output = temp.child("out.bin");
    let patch_arg = patch.path().to_str().expect("path");
    let output_arg = output.path().to_str().expect("path");
    let rom = vec![0x11_u8; 64];
    for args in [
        vec![
            "patch",
            "apply",
            "--input",
            "/dev/stdin",
            "--patch",
            patch_arg,
            "--output",
            output_arg,
            "--no-compress",
        ],
        vec![
            "patch",
            "validate",
            "--input",
            "/dev/stdin",
            "--patch",
            patch_arg,
        ],
    ] {
        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .write_stdin(rom.clone())
            .assert()
            .code(1)
            .get_output()
            .clone();
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert!(stderr.contains("is not a regular file"), "{stderr}");
        assert!(!output.path().exists(), "{args:?} wrote an output");
    }
}

#[test]
fn corrupt_solid_patch_fails_apply_without_output_and_fails_validate() {
    let temp = setup_temp_dir();
    let rom = temp.child("game.bin");
    fs::write(rom.path(), [0x11_u8; 64]).expect("rom fixture");
    // SOLID v4, 4-byte base addresses, one literal primitive at 0xff000000, as a flipped
    // high address byte produces. Gaps are zero-filled, so the address alone would size a
    // 4 GiB output.
    let mut solid = b"SP\x04\x03".to_vec();
    solid.extend_from_slice(&1_u32.to_le_bytes());
    solid.extend_from_slice(&[0; 16 + 3]);
    solid.extend_from_slice(&[0, 0, 0]);
    solid.extend_from_slice(&[0x00, 0x01, 0x00, 0x00, 0x00, 0xff, b'Z']);
    let patch = temp.child("corrupt.solid");
    fs::write(patch.path(), solid).expect("solid fixture");
    let output = temp.child("out.bin");
    let rom_arg = rom.path().to_str().expect("path");
    let patch_arg = patch.path().to_str().expect("path");
    for args in [
        vec![
            "patch",
            "apply",
            "--input",
            rom_arg,
            "--patch",
            patch_arg,
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--ignore-checksum-validation",
        ],
        vec![
            "patch",
            "validate",
            "--input",
            rom_arg,
            "--patch",
            patch_arg,
            "--ignore-checksum-validation",
        ],
    ] {
        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .arg("-v")
            .assert()
            .code(1)
            .get_output()
            .clone();
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert!(
            stderr.contains("code: patch.output_size_implausible"),
            "{stderr}"
        );
        assert!(!output.path().exists(), "{args:?} left an output");
    }
}

#[test]
fn patch_apply_keeps_an_existing_output_when_a_forced_apply_fails() {
    let temp = setup_temp_dir();
    let rom = temp.child("rom.bin");
    fs::write(rom.path(), pseudo_random_bytes(4096, 3)).expect("rom");
    let output = temp.child("out.bin");
    fs::write(output.path(), b"keep").expect("existing output");
    let patch = temp.child("broken.bps");
    fs::write(patch.path(), b"BPS1 not a real patch").expect("patch");
    Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "patch",
            "apply",
            "--input",
            rom.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--force",
        ])
        .assert()
        .code(1);
    assert_eq!(fs::read(output.path()).expect("output kept"), b"keep");
}

#[test]
fn patch_apply_removes_the_output_when_the_handler_fails_after_writing() {
    let temp = setup_temp_dir();
    let original = temp.child("orig.bin");
    let modified = temp.child("mod.bin");
    fs::write(original.path(), pseudo_random_bytes(4096, 7)).expect("original");
    let mut changed = pseudo_random_bytes(4096, 7);
    changed[100] ^= 0xff;
    fs::write(modified.path(), changed).expect("modified");
    let patch = temp.child("change.bps");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            patch.path().to_str().expect("path"),
        ],
        0,
    );
    // Break the declared target CRC but keep the patch CRC valid, so BPS only fails after
    // writing the output.
    let mut bps = fs::read(patch.path()).expect("bps");
    let footer = bps.len() - 8;
    bps[footer] ^= 0xff;
    let mut crc = flate2::Crc::new();
    crc.update(&bps[..bps.len() - 4]);
    let patch_crc_at = bps.len() - 4;
    bps[patch_crc_at..].copy_from_slice(&crc.sum().to_le_bytes());
    fs::write(patch.path(), bps).expect("bad target crc bps");

    let output = temp.child("out.bin");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
        ],
        1,
    );
    assert!(
        !output.path().exists(),
        "a failed apply left a partial output"
    );
}

#[test]
fn patch_apply_without_output_writes_a_raw_bin_sibling() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let modified = temp.child("modified.rom");
    fs::write(original.path(), pseudo_random_bytes(2048, 11)).expect("original");
    let mut changed = pseudo_random_bytes(2048, 11);
    changed[7] ^= 0x5a;
    fs::write(modified.path(), &changed).expect("modified");
    let patch = temp.child("change.bps");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            patch.path().to_str().expect("path"),
        ],
        0,
    );

    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
        ],
        0,
    );

    assert_eq!(
        fs::read(temp.child("game-patched.bin").path()).expect("inferred sibling"),
        changed
    );
}

#[test]
fn patch_output_size_check_mismatch_names_the_output() {
    let temp = setup_temp_dir();
    let rom = temp.child("game.bin");
    fs::write(rom.path(), [0x22_u8; 32]).expect("rom fixture");
    let patch = temp.child("change.ips");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 2,
                data: vec![0x33; 2],
            }],
            None,
        ),
    )
    .expect("ips fixture");
    let output = temp.child("out.bin");
    let rom_arg = rom.path().to_str().expect("path");
    let patch_arg = patch.path().to_str().expect("path");
    for args in [
        vec![
            "patch",
            "validate",
            "--input",
            rom_arg,
            "--patch",
            patch_arg,
            "--patch-output-check",
            "size=1",
        ],
        vec![
            "patch",
            "apply",
            "--input",
            rom_arg,
            "--patch",
            patch_arg,
            "--patch-output-check",
            "size=1",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
        ],
    ] {
        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .assert()
            .code(1)
            .get_output()
            .clone();
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert!(
            stderr.contains("output size mismatch; expected 1 byte(s), actual 32"),
            "{stderr}"
        );
    }
}

#[test]
fn zero_window_vcdiff_applies_and_validates_with_an_empty_rom_warning() {
    let temp = setup_temp_dir();
    let rom = temp.child("game.bin");
    fs::write(rom.path(), [0x44_u8; 64]).expect("rom fixture");
    // A VCDIFF header with no windows, as older `patch create` builds wrote for an empty target.
    let patch = temp.child("empty.vcdiff");
    fs::write(patch.path(), [0xd6, 0xc3, 0xc4, 0x00, 0x00]).expect("vcdiff fixture");
    let output = temp.child("out.bin");
    let rom_arg = rom.path().to_str().expect("path");
    let patch_arg = patch.path().to_str().expect("path");
    for args in [
        vec![
            "patch",
            "apply",
            "--input",
            rom_arg,
            "--patch",
            patch_arg,
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
        ],
        vec![
            "patch", "validate", "--input", rom_arg, "--patch", patch_arg,
        ],
    ] {
        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .assert()
            .code(0)
            .get_output()
            .clone();
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert!(
            stderr.contains("warning: VCDIFF patch `")
                && stderr.contains("has no delta windows; it produces an empty ROM"),
            "{args:?}: {stderr}"
        );
    }
    assert_eq!(fs::metadata(output.path()).expect("output").len(), 0);
}

#[test]
fn created_empty_target_vcdiff_and_xdelta_patches_carry_a_window_and_apply_without_warning() {
    // xdelta3 rejects a window-less delta ("nothing to output"), so `patch create` writes the
    // single empty window xdelta3 itself writes for an empty target.
    for (format, extension) in [("vcdiff", "vcdiff"), ("xdelta", "xdelta")] {
        let temp = setup_temp_dir();
        let rom = temp.child("base.bin");
        fs::write(rom.path(), [0x44_u8; 64]).expect("rom fixture");
        let modified = temp.child("empty.bin");
        fs::write(modified.path(), b"").expect("empty fixture");
        let patch = temp.child(format!("empty.{extension}"));
        let output = temp.child("out.bin");
        let rom_arg = rom.path().to_str().expect("path");
        let patch_arg = patch.path().to_str().expect("path");

        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                rom_arg,
                "--modified",
                modified.path().to_str().expect("path"),
                "--format",
                format,
                "--output",
                patch_arg,
            ],
            0,
        );
        let bytes = fs::read(patch.path()).expect("patch bytes");
        assert!(
            bytes.len() > 5,
            "{format}: the created patch must hold a window after its header: {bytes:02x?}"
        );

        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args([
                "patch",
                "apply",
                "--input",
                rom_arg,
                "--patch",
                patch_arg,
                "--output",
                output.path().to_str().expect("path"),
                "--no-compress",
            ])
            .assert()
            .code(0)
            .get_output()
            .clone();
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert!(!stderr.contains("no delta windows"), "{format}: {stderr}");
        assert_eq!(fs::metadata(output.path()).expect("output").len(), 0);
    }
}

/// Apply a structurally neutral IPS patch (one record deep inside the payload) whose file name
/// declares `[crc32:<token>]`, and report whether `--patch-header auto` stripped the input header.
fn apply_auto_header_with_filename_crc32(declare_headerless: bool) -> bool {
    let temp = setup_temp_dir();
    let payload = vec![0xA5_u8; 32768];
    let headered = with_header(&payload);
    let mut modified = headered.clone();
    modified[1000] = b'Z';
    fs::write(temp.child("base.smc").path(), &headered).expect("fixture");
    fs::write(temp.child("modified.smc").path(), &modified).expect("fixture");
    fs::write(temp.child("input.smc").path(), &headered).expect("fixture");
    fs::write(temp.child("payload.sfc").path(), &payload).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            temp.child("base.smc").path().to_str().expect("path"),
            "--modified",
            temp.child("modified.smc").path().to_str().expect("path"),
            "--format",
            "ips",
            "--output",
            temp.child("update.ips").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let declared_source = temp.child(if declare_headerless {
        "payload.sfc"
    } else {
        "input.smc"
    });
    let declared = checksum_value(declared_source.path(), "crc32");
    let patch = temp.child(format!("hack [crc32:{declared}].ips"));
    fs::copy(temp.child("update.ips").path(), patch.path()).expect("rename patch");
    let output = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.smc").path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            temp.child("output.smc").path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    json["label"]
        .as_str()
        .expect("label")
        .contains("input header stripped")
}

#[test]
fn patch_apply_auto_header_follows_a_filename_crc32_of_the_headerless_bytes() {
    assert!(apply_auto_header_with_filename_crc32(true));
}

#[test]
fn patch_apply_auto_header_follows_a_filename_crc32_of_the_headered_bytes() {
    assert!(!apply_auto_header_with_filename_crc32(false));
}

#[test]
fn patch_validate_classifies_structurally_unreadable_patches() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let target = temp.child("target.bin");
    let good = temp.child("good.bps");
    let malformed = temp.child("malformed.ips");
    fs::write(input.path(), b"hello old world").expect("fixture");
    fs::write(target.path(), b"hello new world").expect("fixture");
    create_bps_patch(input.path(), target.path(), good.path());
    for bytes in [b"PATCHbad".as_slice(), b"PATCH\0".as_slice()] {
        fs::write(malformed.path(), bytes).expect("fixture");
        for mode in ["--plan", "--independent"] {
            let event = run_single_json_event(
                &[
                    "patch",
                    "validate",
                    "--input",
                    input.path().to_str().expect("path"),
                    "--patch",
                    malformed.path().to_str().expect("path"),
                    mode,
                    "--jsonl",
                ],
                if mode == "--plan" { 0 } else { 1 },
            );
            let verdict = &event["details"]["patch_validation"]["per_patch"][0];
            assert_eq!(
                verdict["unreadable"], true,
                "malformed patch must be unreadable: {event}"
            );
            assert!(!verdict["message"].as_str().expect("message").is_empty());
        }
        let event = run_single_json_event(
            &[
                "patch",
                "validate",
                "--input",
                input.path().to_str().expect("path"),
                "--patch",
                good.path().to_str().expect("path"),
                "--patch-input-check",
                "size=15",
                "--patch",
                malformed.path().to_str().expect("path"),
                "--patch-basis",
                "previous",
                "--patch-input-check",
                "size=999",
                "--plan",
                "--jsonl",
            ],
            0,
        );
        let verdict = &event["details"]["patch_validation"]["per_patch"][1];
        assert_eq!(
            verdict["unreadable"], true,
            "malformed patch must be unreadable: {event}"
        );
        assert_eq!(verdict["input_verdict"], "failed", "{event}");
    }
    fs::write(input.path(), b"hello BAD world").expect("wrong ROM");
    for mode in ["--plan", "--independent"] {
        let event = run_single_json_event(
            &[
                "patch",
                "validate",
                "--input",
                input.path().to_str().expect("path"),
                "--patch",
                good.path().to_str().expect("path"),
                mode,
                "--jsonl",
            ],
            if mode == "--plan" { 0 } else { 1 },
        );
        let verdict = &event["details"]["patch_validation"]["per_patch"][0];
        assert_ne!(verdict["unreadable"], true, "{event}");
        assert_eq!(
            verdict[if mode == "--plan" {
                "input_verdict"
            } else {
                "status"
            }],
            "failed",
            "{event}"
        );
    }
}

#[test]
fn patch_validate_keeps_ignorable_ips_trailing_bytes_readable() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("trailing.ips");
    let output = temp.child("out.bin");
    fs::write(input.path(), b"hello old world").expect("fixture");
    // PATCH, one record (offset 0, size 2, "HE"), EOF, one extra trailing byte.
    fs::write(
        patch.path(),
        b"PATCH\x00\x00\x00\x00\x02HEEOF\x00".as_slice(),
    )
    .expect("fixture");
    let event = run_single_json_event(
        &[
            "patch",
            "validate",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--plan",
            "--jsonl",
        ],
        0,
    );
    let verdict = &event["details"]["patch_validation"]["per_patch"][0];
    assert_ne!(
        verdict["unreadable"], true,
        "ignorable trailing bytes must not hide Apply anyway: {event}"
    );
    run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--ignore-checksum-validation",
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_eq!(fs::read(output.path()).expect("output"), b"HEllo old world");
}

#[test]
fn patch_validate_sequential_reports_truncated_ips_parser_error_not_wrong_rom() {
    let temp = setup_temp_dir();
    let original = temp.child("rom.bin");
    let modified = temp.child("modified.bin");
    let good = temp.child("good.bps");
    let truncated = temp.child("truncated.ips");
    fs::write(original.path(), b"hello old world").expect("fixture");
    fs::write(modified.path(), b"hello new world").expect("fixture");
    create_bps(original.path(), modified.path(), good.path());
    // PATCH, one record (offset 0, size 4) whose data stops after 2 bytes.
    fs::write(truncated.path(), b"PATCH\x00\x00\x00\x00\x04HE".as_slice()).expect("fixture");
    for format_flag in ["--jsonl", "--json", ""] {
        let mut args = vec![
            "patch",
            "validate",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            good.path().to_str().expect("path"),
            "--patch",
            truncated.path().to_str().expect("path"),
            "--default-patch-basis",
            "base",
        ];
        if !format_flag.is_empty() {
            args.push(format_flag);
        }
        let output = command_output_with_env(&args, &[], 1);
        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(
            text.contains("IPS patch ended unexpectedly"),
            "{format_flag}: {text}"
        );
        assert!(!text.contains("does not match"), "{format_flag}: {text}");
    }
}

fn ups_size_change_fixture() -> (
    TempDir,
    std::path::PathBuf,
    std::path::PathBuf,
    std::path::PathBuf,
) {
    let temp = setup_temp_dir();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("change.ups");
    fs::write(original.path(), [0u8, 1, 2, 3]).expect("fixture");
    fs::write(modified.path(), [0u8, 1, 9, 3, 4, 5]).expect("fixture");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--format",
            "ups",
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let (o, m, p) = (
        original.path().to_path_buf(),
        modified.path().to_path_buf(),
        patch.path().to_path_buf(),
    );
    (temp, o, m, p)
}

#[test]
fn patch_apply_ups_size_change_accepts_declared_base_basis_forward_and_reverse() {
    let (temp, original, modified, patch) = ups_size_change_fixture();
    for (input, expected) in [(&original, &modified), (&modified, &original)] {
        let output = temp.child("out.bin");
        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                input.to_str().expect("path"),
                "--patch",
                patch.to_str().expect("path"),
                "--patch-basis",
                "base",
                "--output",
                output.path().to_str().expect("path"),
                "--force",
                "--no-compress",
                "--jsonl",
            ],
            0,
        );
        assert_eq!(
            fs::read(output.path()).expect("output"),
            fs::read(expected).expect("expected")
        );
    }
}

#[test]
fn patch_apply_ups_size_change_rejects_wrong_base_with_base_basis() {
    let (temp, _original, _modified, patch) = ups_size_change_fixture();
    let wrong = temp.child("wrong.bin");
    fs::write(wrong.path(), [7u8, 7, 7, 7]).expect("fixture");
    let output = temp.child("out.bin");
    let events = run_json_events(
        &[
            "patch",
            "apply",
            "--input",
            wrong.path().to_str().expect("path"),
            "--patch",
            patch.to_str().expect("path"),
            "--patch-basis",
            "base",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    );
    assert!(
        events.iter().any(|e| e["label"]
            .as_str()
            .is_some_and(|l| l.contains("input checks do not match")
                || l.contains("input checksum mismatch for crc32; expected"))),
        "{events:?}"
    );
    assert!(!output.path().exists());
}

const INTERACTIVE_BSP_MENU_HEX: &str = "60000000006a00400000005400000000001c000000184106000000001842060000000000000000000000000000000000000000000000000000000000000000005000000052000000ffffffff0000000041004200";

#[test]
fn patch_validate_plan_flags_interactive_bsp_menu_as_unsupported_not_a_rom_mismatch() {
    let temp = setup_temp_dir();
    let input = temp.child("menu-input.bin");
    let patch = temp.child("interactive-menu.bsp");
    fs::write(input.path(), [0u8]).expect("input");
    let bytes: Vec<u8> = (0..INTERACTIVE_BSP_MENU_HEX.len())
        .step_by(2)
        .map(|index| {
            u8::from_str_radix(&INTERACTIVE_BSP_MENU_HEX[index..index + 2], 16).expect("hex")
        })
        .collect();
    fs::write(patch.path(), bytes).expect("patch");

    let output = command_stdout(
        &[
            "patch",
            "validate",
            "--plan",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let verdict = &json["details"]["patch_validation"]["per_patch"][0];
    assert_eq!(verdict["input_verdict"], "failed");
    assert_eq!(verdict["unsupported"], true, "verdict: {verdict}");
    assert!(
        verdict["message"]
            .as_str()
            .expect("message")
            .contains("interactive BSP menus are not supported")
    );
}

#[test]
fn patch_apply_repair_checksum_gba_preserves_unrelated_bytes() {
    let temp = setup_temp_dir();
    let patch = temp.child("noop.ips");
    fs::write(patch.path(), b"PATCHEOF").expect("no-op IPS");
    for len in [0xBD, 0xBE, 0xBF, 0xC0, 0x1BD, 0x1BE, 32768] {
        let input = temp.child(format!("input-{len}.gba"));
        let output = temp.child(format!("output-{len}.gba"));
        let mut expected = build_test_gba_rom(len);
        expected.truncate(len);
        if let Some(byte) = expected.get_mut(0x1BD) {
            *byte = 0xA5;
        }
        if len > 0xBD {
            expected[0xBD] = 0;
        }
        fs::write(input.path(), &expected).expect("GBA fixture");
        // gbafix: https://github.com/devkitPro/gba-tools/blob/master/src/gbafix.c
        // The complement MUST make 0xA0..=0xBD plus 0x19 sum to zero modulo 256.
        if len > 0xBD {
            let sum: u32 = expected[0xA0..0xBD].iter().map(|b| u32::from(*b)).sum();
            expected[0xBD] = (0_u32.wrapping_sub(sum + 0x19) & 0xFF) as u8;
        }
        for pass in 0..2 {
            let source = if pass == 0 {
                input.path()
            } else {
                output.path()
            };
            let target = temp.child(format!("pass-{len}-{pass}.gba"));
            let event = isolated_json_event(
                &temp,
                &[
                    "patch",
                    "apply",
                    "--input",
                    source.to_str().expect("input path"),
                    "--patch",
                    patch.path().to_str().expect("patch path"),
                    "--output",
                    target.path().to_str().expect("output path"),
                    "--repair-checksum",
                    "--patch-header",
                    "keep",
                    "--output-header",
                    "keep",
                    "--no-compress",
                    "--jsonl",
                ],
                0,
            );
            assert_eq!(event["status"], "succeeded");
            let actual = fs::read(target.path()).expect("repaired ROM");
            assert_eq!(
                actual, expected,
                "GBA repair must only change 0xBD, length={len:#x}"
            );
            if len > 0xBD {
                assert_eq!(
                    actual[0xA0..=0xBD]
                        .iter()
                        .fold(0x19_u8, |s, b| s.wrapping_add(*b)),
                    0
                );
            }
            fs::copy(target.path(), output.path()).expect("repeat input");
        }
    }
}

#[test]
fn patch_apply_repair_checksum_snes_includes_checksum_pair() {
    let temp = setup_temp_dir();
    let patch = temp.child("noop.ips");
    fs::write(patch.path(), b"PATCHEOF").expect("no-op IPS");
    for header in [0x7FC0, 0xFFC0] {
        for (len, copier) in [(0x40000, 0), (0x40000, 512), (0x60000, 0), (0x60000, 512)] {
            let input = temp.child(format!("input-{header}-{len}-{copier}.sfc"));
            let output = temp.child(format!("output-{header}-{len}-{copier}.sfc"));
            let mut expected = vec![0_u8; copier + len];
            expected[..copier].fill(0x5A);
            for (index, byte) in expected[copier..].iter_mut().enumerate() {
                *byte = ((index * 17 + index / 0x8000) % 251) as u8;
            }
            for candidate in [0x7FC0, 0xFFC0] {
                expected[copier + candidate..copier + candidate + 0x30].fill(0);
            }
            let offset = copier + header;
            expected[offset..offset + 21].copy_from_slice(b"ROM WEAVER SNES TEST ");
            expected[offset + 0x15] = if header == 0x7FC0 { 0x20 } else { 0x21 };
            expected[offset + 0x17] = if len == 0x40000 { 8 } else { 9 };
            expected[offset + 0x19] = 1;
            expected[offset + 0x3C..offset + 0x3E].copy_from_slice(&0x8000_u16.to_le_bytes());
            expected[offset + 0x1C..offset + 0x20].copy_from_slice(&[0x12, 0x34, 0x56, 0x78]);
            fs::write(input.path(), &expected).expect("SNES fixture");
            expected[offset + 0x1C..offset + 0x20].fill(0);
            // Snes9x: https://github.com/snes9xgit/snes9x/blob/master/memmap.cpp
            // The checksum MUST include the final pair and mirrored trailing bytes.
            let mut mirrored = expected[copier..].to_vec();
            if len == 0x60000 {
                mirrored.extend_from_slice(&expected[copier + 0x40000..]);
            }
            let checksum = mirrored
                .iter()
                .fold(0x1FE_u16, |s, b| s.wrapping_add(u16::from(*b)));
            expected[offset + 0x1C..offset + 0x1E].copy_from_slice(&(!checksum).to_le_bytes());
            expected[offset + 0x1E..offset + 0x20].copy_from_slice(&checksum.to_le_bytes());
            for pass in 0..2 {
                let source = if pass == 0 {
                    input.path()
                } else {
                    output.path()
                };
                let target = temp.child(format!("pass-{header}-{len}-{copier}-{pass}.sfc"));
                let event = isolated_json_event(
                    &temp,
                    &[
                        "patch",
                        "apply",
                        "--input",
                        source.to_str().expect("input path"),
                        "--patch",
                        patch.path().to_str().expect("patch path"),
                        "--output",
                        target.path().to_str().expect("output path"),
                        "--repair-checksum",
                        "--patch-header",
                        "keep",
                        "--output-header",
                        "keep",
                        "--no-compress",
                        "--jsonl",
                    ],
                    0,
                );
                assert_eq!(event["status"], "succeeded");
                let actual = fs::read(target.path()).expect("repaired SNES ROM");
                assert_eq!(
                    actual, expected,
                    "SNES repair must include the checksum pair contribution"
                );
                let mut mirrored = actual[copier..].to_vec();
                if len == 0x60000 {
                    mirrored.extend_from_slice(&actual[copier + 0x40000..]);
                }
                assert_eq!(
                    mirrored
                        .iter()
                        .fold(0_u16, |s, b| s.wrapping_add(u16::from(*b))),
                    checksum
                );
                fs::copy(target.path(), output.path()).expect("repeat input");
            }
        }
    }
}

#[test]
fn patch_apply_xiso_system_area_is_not_a_copier_header() {
    let temp = setup_temp_dir();
    let original = temp.child("original.xiso");
    write_xiso_fixture_from_directory(temp.child("tree").path(), original.path());
    let mut expected = fs::read(original.path()).expect("XISO fixture");
    assert_eq!(&expected[0x10000..0x10014], b"MICROSOFT*XBOX*MEDIA");
    assert_eq!(&expected[0x107EC..0x10800], b"MICROSOFT*XBOX*MEDIA");
    let patch = temp.child("change.ips");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 16,
                data: vec![0x42],
            }],
            None,
        ),
    )
    .expect("IPS fixture");
    expected[16] = 0x42;
    for extension in ["xiso", "iso", "bin", "sfc"] {
        let input = temp.child(format!("disc.{extension}"));
        fs::copy(original.path(), input.path()).expect("named input");
        for keep in [false, true] {
            let output = temp.child(format!("patched-{extension}-{keep}.bin"));
            let mut args = vec![
                "patch",
                "apply",
                "--input",
                input.path().to_str().expect("input path"),
                "--patch",
                patch.path().to_str().expect("patch path"),
                "--output",
                output.path().to_str().expect("output path"),
                "--no-compress",
                "--jsonl",
            ];
            if keep {
                args.extend(["--patch-header", "keep", "--output-header", "keep"]);
            }
            let event = isolated_json_event(&temp, &args, 0);
            assert_eq!(event["status"], "succeeded");
            let actual = fs::read(output.path()).expect("patched XISO");
            assert_eq!(
                actual.len(),
                expected.len(),
                "XISO system area must not be stripped"
            );
            assert_eq!(
                actual, expected,
                "XISO patch must preserve all unrelated bytes"
            );
            let reader = std::io::BufReader::new(File::open(output.path()).expect("patched XISO"));
            let mut image = XdvdfsOffsetWrapper::new(reader).expect("XDVDFS partition");
            let volume = rom_weaver_containers::xdvdfs::read::read_volume(&mut image)
                .expect("XDVDFS descriptor remains readable");
            assert!(
                !volume
                    .root_table
                    .walk_dirent_tree(&mut image)
                    .expect("root entries")
                    .is_empty()
            );
            assert!(
                !event["label"]
                    .as_str()
                    .expect("label")
                    .contains("input header stripped")
            );
        }
    }
}

#[test]
fn patch_create_warns_that_container_inputs_require_raw_application() {
    for (original_zip, modified_zip) in [(true, true), (true, false), (false, true), (false, false)]
    {
        let temp = setup_temp_dir();
        let home = temp.path().to_str().expect("home");
        let envs = [
            ("HOME", home),
            ("XDG_CONFIG_HOME", home),
            ("XDG_CACHE_HOME", home),
            ("XDG_STATE_HOME", home),
        ];
        let run = |args: &[&str], code| command_stdout_with_env(args, &envs, code);
        let original = temp.child("original.bin");
        let modified = temp.child("modified.bin");
        fs::write(original.path(), b"abcdefgh").expect("original");
        fs::write(modified.path(), b"abcXefgh").expect("modified");
        let original_archive = temp.child("original.zip");
        let modified_archive = temp.child("modified.zip");
        for (input, archive) in [
            (&original, &original_archive),
            (&modified, &modified_archive),
        ] {
            run(
                &[
                    "compress",
                    "--input",
                    input.path().to_str().expect("path"),
                    "--format",
                    "zip",
                    "--output",
                    archive.path().to_str().expect("path"),
                    "--jsonl",
                ],
                0,
            );
        }
        let original = if original_zip {
            original_archive.path()
        } else {
            original.path()
        };
        let modified = if modified_zip {
            modified_archive.path()
        } else {
            modified.path()
        };
        let patch = temp.child("change.bps");
        let output = temp.child(if modified_zip {
            "rebuilt.zip"
        } else {
            "rebuilt.bin"
        });
        let event = parse_single_json_line(&run(
            &[
                "patch",
                "create",
                "--original",
                original.to_str().expect("path"),
                "--modified",
                modified.to_str().expect("path"),
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        ));
        let plan = parse_single_json_line(&run(
            &[
                "patch",
                "create",
                "--original",
                original.to_str().expect("path"),
                "--modified",
                modified.to_str().expect("path"),
                "--plan",
                "--jsonl",
            ],
            0,
        ));
        for event in [event, plan] {
            let warnings = event["details"]["warnings"].as_array();
            let has_raw_warning = warnings.is_some_and(|warnings| {
                warnings.iter().any(|warning| {
                    warning.as_str().is_some_and(|warning| {
                        warning.contains("raw container bytes")
                            && warning.contains("--no-extract")
                            && warning.contains("--no-compress")
                            && warning.contains("Extract both ROMs")
                    })
                })
            });
            assert_eq!(has_raw_warning, original_zip || modified_zip, "{event}");
        }
        run(
            &[
                "patch",
                "apply",
                "--input",
                original.to_str().expect("path"),
                "--patch",
                patch.path().to_str().expect("path"),
                "--output",
                output.path().to_str().expect("path"),
                "--no-extract",
                "--no-compress",
                "--jsonl",
            ],
            0,
        );
        assert_eq!(
            fs::read(output.path()).expect("output"),
            fs::read(modified).expect("modified")
        );
    }
}

#[test]
fn patch_create_does_not_warn_for_raw_rom_with_container_like_signature() {
    let temp = setup_temp_dir();
    let home = temp.path().to_str().expect("home");
    let envs = [
        ("HOME", home),
        ("XDG_CONFIG_HOME", home),
        ("XDG_CACHE_HOME", home),
        ("XDG_STATE_HOME", home),
    ];
    let run = |args: &[&str], code| command_stdout_with_env(args, &envs, code);
    let original = temp.child("original.sfc");
    let modified = temp.child("modified.sfc");
    let mut original_bytes = vec![0x1F, 0x8B, 0x00];
    original_bytes.extend_from_slice(b"abcdefghijklm");
    let mut modified_bytes = original_bytes.clone();
    modified_bytes[8] = b'X';
    fs::write(original.path(), &original_bytes).expect("original");
    fs::write(modified.path(), &modified_bytes).expect("modified");
    let patch = temp.child("change.bps");
    let output = temp.child("rebuilt.sfc");
    let event = parse_single_json_line(&run(
        &[
            "patch",
            "create",
            "--original",
            original.path().to_str().expect("path"),
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            patch.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    ));
    let has_raw_warning = event["details"]["warnings"]
        .as_array()
        .is_some_and(|warnings| {
            warnings.iter().any(|warning| {
                warning
                    .as_str()
                    .is_some_and(|warning| warning.contains("raw container bytes"))
            })
        });
    assert!(!has_raw_warning, "{event}");
    run(
        &[
            "patch",
            "apply",
            "--input",
            original.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(fs::read(output.path()).expect("output"), modified_bytes);
}

#[test]
fn patch_create_ips32_rejects_shrink_and_empty_targets() {
    for modified_bytes in [b"abc".as_slice(), b""] {
        for ignore in [false, true] {
            let temp = setup_temp_dir();
            let home = temp.path().to_str().expect("home");
            let envs = [
                ("HOME", home),
                ("XDG_CONFIG_HOME", home),
                ("XDG_CACHE_HOME", home),
                ("XDG_STATE_HOME", home),
            ];
            let original = temp.child("original.bin");
            let modified = temp.child("modified.bin");
            let patch = temp.child("change.ips32");
            fs::write(original.path(), b"abcdefgh").expect("original");
            fs::write(modified.path(), modified_bytes).expect("modified");
            let mut args = vec![
                "patch",
                "create",
                "--original",
                original.path().to_str().expect("path"),
                "--modified",
                modified.path().to_str().expect("path"),
                "--output",
                patch.path().to_str().expect("path"),
                "--jsonl",
            ];
            if ignore {
                args.push("--ignore-checksum-validation");
            }
            let event = parse_single_json_line(&command_stdout_with_env(&args, &envs, 1));
            let label = event["label"].as_str().expect("label");
            assert!(
                label.contains("IPS32 patches cannot shrink the output"),
                "{event}"
            );
            assert!(label.contains("BPS"), "{event}");
            assert!(!patch.path().exists());
        }
    }
}

#[test]
fn patch_apply_rejects_compress_level_with_no_compress() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let patch = temp.child("update.ips");
    let output = temp.child("out.bin");
    fs::write(input.path(), b"abcdefgh").expect("input fixture");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: b"Z".to_vec(),
            }],
            None,
        ),
    )
    .expect("patch fixture");
    let event = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--no-compress",
            "--compress-level",
            "high",
            "--output",
            output.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );
    let label = event["label"].as_str().expect("label");
    assert!(
        label.contains("--no-compress cannot be combined with --compress-level"),
        "{label}"
    );
    assert!(!output.path().exists());
}

#[test]
fn code_system_is_validated_by_clap_and_lists_every_cheat_system() {
    for args in [
        vec![
            "patch",
            "apply",
            "--input",
            "game.sfc",
            "--patch",
            "hack.bps",
            "--code",
            "000-000",
            "--code-system",
            "bogus",
            "--output",
            "out.sfc",
        ],
        vec![
            "patch",
            "create",
            "--original",
            "game.sfc",
            "--code",
            "000-000",
            "--code-system",
            "bogus",
            "--output",
            "out.bps",
        ],
    ] {
        let assert = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .assert()
            .code(2);
        let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
        assert!(stderr.contains("unknown system"), "{args:?}: {stderr}");
        assert!(stderr.contains("gameboy-color"), "{args:?}: {stderr}");
    }
    for subcommand in ["apply", "create"] {
        let help = command_stdout(&["patch", subcommand, "--help"], 0);
        let help = String::from_utf8_lossy(&help);
        assert!(
            help.contains("--code-system <SYSTEM>"),
            "{subcommand}: {help}"
        );
        assert!(help.contains("gameboy-color"), "{subcommand}: {help}");
    }
}

#[test]
fn patch_apply_weave_value_name_is_not_the_legacy_bundle() {
    let help = command_stdout(&["patch", "apply", "--help"], 0);
    let help = String::from_utf8_lossy(&help);
    assert!(help.contains("--weave <WEAVE>"), "{help}");
    assert!(!help.contains("BUNDLE"), "{help}");
}

/// A destination name over the filesystem's 255-byte limit fails at the create.
/// The error must name the operation and the path rather than surface a bare
/// `File name too long`.
#[cfg(unix)]
#[test]
fn patch_apply_no_compress_failure_names_the_output_path() {
    let temp = setup_temp_dir();
    let rom = temp.child("rom.bin");
    fs::write(rom.path(), b"abcdefgh").expect("ROM");
    let patch = temp.child("fix.ips");
    fs::write(patch.path(), b"PATCH\x00\x00\x03\x00\x01XEOF").expect("patch");
    let long_stem = "a".repeat(300);
    let output = temp.path().join(format!("{long_stem}.bin"));
    let json = run_single_json_event(
        &[
            "patch",
            "apply",
            "--no-compress",
            "--input",
            rom.path().to_str().expect("path"),
            "--patch",
            patch.path().to_str().expect("path"),
            "--output",
            output.to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let message = json["error"]["message"].as_str().unwrap_or_default();
    assert!(
        message.contains(&format!("cannot create `{}`", output.display())),
        "the failure must name the create and the path: {message}"
    );
}

/// A compressed output stages the patched bytes in a scratch file that takes the
/// requested file name; the failure must name the requested path, not the scratch one.
#[cfg(unix)]
#[test]
fn patch_apply_compressed_failure_names_the_requested_output_path() {
    let temp = setup_temp_dir();
    let long_stem = "a".repeat(300);
    let output = temp.path().join(format!("{long_stem}.7z"));
    let json = run_single_json_event(
        &[
            "patch",
            "apply",
            "--input",
            fixture_path("secondary-source.bin").to_str().expect("path"),
            "--patch",
            fixture_path("secondary-djw.xdelta").to_str().expect("path"),
            "--output",
            output.to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let message = json["error"]["message"].as_str().unwrap_or_default();
    assert!(
        message.contains(&format!("cannot create `{}`", output.display())),
        "the failure must name the requested output, not its scratch file: {message}"
    );
}
