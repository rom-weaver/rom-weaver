//! WBFS end-to-end coverage: split sets (`.wbfs` + `.wbf1`, `.wbf2`), RVZ/ZIP/7z
//! round trips, checksums, and probe fields, all from synthetic GameCube images.

use super::shared::*;

fn path_str(path: &Path) -> &str {
    path.to_str().expect("path")
}

/// Writes `disc.wbfs` split into `parts` files (`disc.wbfs`, `disc.wbf1`, ...)
/// and returns the original ISO bytes.
fn write_split_wbfs(temp: &TempDir, payload_len: usize, parts: usize) -> Vec<u8> {
    let iso_bytes = build_test_gamecube_iso(payload_len);
    let iso = temp.child("disc.iso");
    fs::write(iso.path(), &iso_bytes).expect("iso fixture");
    let whole = temp.child("whole.wbfs");
    write_wbfs_fixture_from_iso(iso.path(), whole.path());
    let wbfs = fs::read(whole.path()).expect("wbfs bytes");
    fs::remove_file(whole.path()).expect("remove whole wbfs");
    let chunk = wbfs.len().div_ceil(parts);
    for (index, bytes) in wbfs.chunks(chunk).enumerate() {
        let name = if index == 0 {
            "disc.wbfs".to_string()
        } else {
            format!("disc.wbf{index}")
        };
        fs::write(temp.child(name).path(), bytes).expect("write wbfs part");
    }
    iso_bytes
}

fn extract_to(temp: &TempDir, input: &Path, dir: &str) -> std::path::PathBuf {
    let out_dir = temp.child(dir);
    command_stdout(
        &[
            "extract",
            "--input",
            path_str(input),
            "--output",
            path_str(out_dir.path()),
            "--jsonl",
        ],
        0,
    );
    out_dir.path().to_path_buf()
}

#[test]
fn split_wbfs_sets_extract_byte_exactly() {
    for parts in [2, 3] {
        let temp = setup_temp_dir();
        let iso = write_split_wbfs(&temp, 0x20000, parts);
        assert!(temp.child(format!("disc.wbf{}", parts - 1)).path().exists());
        let out = extract_to(&temp, temp.child("disc.wbfs").path(), "extract");
        assert_eq!(
            fs::read(out.join("disc.iso")).expect("iso"),
            iso,
            "{parts} parts"
        );
    }
}

#[test]
fn split_wbfs_checksum_matches_the_iso_and_the_unsplit_wbfs() {
    let temp = setup_temp_dir();
    let iso = write_split_wbfs(&temp, 0x20000, 3);
    let split = checksum_value(temp.child("disc.wbfs").path(), "sha1");
    let raw = temp.child("raw.iso");
    fs::write(raw.path(), &iso).expect("raw iso");
    assert_eq!(split, checksum_value(raw.path(), "sha1"));
}

fn compress_args<'a>(inputs: &[&'a str], format: &'a str, output: &'a str) -> Vec<&'a str> {
    let mut args = vec!["compress"];
    for input in inputs {
        args.extend(["--input", input]);
    }
    args.extend(["--format", format, "--output", output, "--jsonl"]);
    args
}

#[test]
fn split_wbfs_converts_to_rvz_that_extracts_to_the_same_iso() {
    let temp = setup_temp_dir();
    let iso = write_split_wbfs(&temp, 0x20000, 2);
    let archive = temp.child("out.rvz");
    let first = path_str(temp.child("disc.wbfs").path()).to_string();
    let output = command_stdout(
        &compress_args(&[&first], "rvz", path_str(archive.path())),
        0,
    );
    let last = parse_json_lines(&output).pop().expect("terminal event");
    assert_eq!(last["status"], "succeeded", "{last}");
    let out = extract_to(&temp, archive.path(), "roundtrip");
    assert_eq!(fs::read(out.join("out.iso")).expect("iso"), iso);
}

#[test]
fn split_wbfs_converts_to_rvz_with_any_format_spelling() {
    let temp = setup_temp_dir();
    write_split_wbfs(&temp, 0x20000, 2);
    let archive = temp.child("out.rvz");
    let first = path_str(temp.child("disc.wbfs").path()).to_string();
    let output = command_stdout(
        &compress_args(&[&first], "RVZ", path_str(archive.path())),
        0,
    );
    let last = parse_json_lines(&output).pop().expect("terminal event");
    assert_eq!(last["status"], "succeeded", "{last}");
}

/// A part passed under a different spelling of its path still counts as passed.
#[test]
fn split_wbfs_parts_match_inputs_by_file_not_spelling() {
    let temp = setup_temp_dir();
    write_split_wbfs(&temp, 0x20000, 2);
    fs::create_dir(temp.child("sub").path()).expect("subdir");
    let first = path_str(temp.child("disc.wbfs").path()).to_string();
    let second = path_str(&temp.path().join("sub/../disc.wbf1")).to_string();
    let archive = temp.child("out.zip");
    let output = command_stdout(
        &compress_args(&[&first, &second], "zip", path_str(archive.path())),
        0,
    );
    let last = parse_json_lines(&output).pop().expect("terminal event");
    assert_eq!(last["status"], "succeeded", "{last}");
}

/// ZIP and 7z store the files they are given; a split set is archived by
/// passing every part, and the extracted parts still extract to the ISO.
#[test]
fn split_wbfs_parts_archive_to_zip_and_7z_and_still_extract() {
    for format in ["zip", "7z"] {
        let temp = setup_temp_dir();
        let iso = write_split_wbfs(&temp, 0x20000, 2);
        let first = path_str(temp.child("disc.wbfs").path()).to_string();
        let second = path_str(temp.child("disc.wbf1").path()).to_string();
        let archive = temp.child(format!("out.{format}"));
        let output = command_stdout(
            &compress_args(&[&first, &second], format, path_str(archive.path())),
            0,
        );
        let last = parse_json_lines(&output).pop().expect("terminal event");
        assert_eq!(last["status"], "succeeded", "{format}: {last}");
        let out = extract_to(&temp, archive.path(), "roundtrip");
        for part in ["disc.wbfs", "disc.wbf1"] {
            assert_eq!(
                fs::read(out.join(part)).unwrap_or_else(|_| panic!("{format}: missing {part}")),
                fs::read(temp.child(part).path()).expect("source part"),
                "{format} {part}"
            );
        }
        let iso_out = extract_to(&temp, &out.join("disc.wbfs"), "from-archive");
        assert_eq!(
            fs::read(iso_out.join("disc.iso")).expect("iso"),
            iso,
            "{format}"
        );
    }
}

#[test]
fn wbfs_rvz_output_matches_the_rvz_made_from_the_iso() {
    let temp = setup_temp_dir();
    let iso = write_split_wbfs(&temp, 0x20000, 2);
    let raw = temp.child("disc.iso");
    fs::write(raw.path(), &iso).expect("raw iso");
    let from_wbfs = temp.child("from-wbfs.rvz");
    let from_iso = temp.child("from-iso.rvz");
    for (input, output) in [(temp.child("disc.wbfs"), &from_wbfs), (raw, &from_iso)] {
        command_stdout(
            &[
                "compress",
                "--input",
                path_str(input.path()),
                "--format",
                "rvz",
                "--output",
                path_str(output.path()),
                "--jsonl",
            ],
            0,
        );
    }
    assert_eq!(
        fs::read(from_wbfs.path()).expect("rvz from wbfs"),
        fs::read(from_iso.path()).expect("rvz from iso")
    );
}

#[test]
fn split_wbfs_probe_reports_the_container() {
    let temp = setup_temp_dir();
    write_split_wbfs(&temp, 0x20000, 2);
    let output = command_stdout(
        &[
            "probe",
            "--input",
            path_str(temp.child("disc.wbfs").path()),
            "--no-extract",
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    assert_eq!(json["format"], "wbfs");
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["platform"], "Nintendo GameCube");
    assert_eq!(json["details"]["container"]["entries"][0], "disc.iso");
    assert_eq!(json["details"]["game_id"], "RWTEST");
    assert_eq!(json["details"]["title"], "rom-weaver-test");
    assert!(json["details"].get("partitions").is_none(), "{json}");
    assert_eq!(
        json["details"]["container"]["recommended_compress_format"],
        "rvz"
    );
    assert_eq!(json["details"]["container"]["reason"], "wii-gc-disc");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("lossless=true"), "{label}");
}

/// Archiving only the first part of a split set would silently drop the rest.
#[test]
fn split_wbfs_first_part_alone_is_refused_for_generic_archives() {
    for format in ["zip", "7z", "chd"] {
        let temp = setup_temp_dir();
        write_split_wbfs(&temp, 0x20000, 3);
        let first = path_str(temp.child("disc.wbfs").path()).to_string();
        let second = path_str(temp.child("disc.wbf1").path()).to_string();
        let archive = temp.child(format!("out.{format}"));
        for inputs in [vec![first.as_str()], vec![first.as_str(), second.as_str()]] {
            let output =
                command_stdout(&compress_args(&inputs, format, path_str(archive.path())), 1);
            let last = parse_json_lines(&output).pop().expect("terminal event");
            assert_eq!(last["status"], "failed", "{format}: {last}");
            let label = last["label"].as_str().expect("label");
            assert!(label.contains("disc.wbf2"), "{format}: {label}");
            assert!(!archive.path().exists(), "{format}: archive was written");
        }
    }
}

#[test]
fn split_wbfs_parts_missing_from_disk_are_refused_by_the_header_size() {
    for format in ["zip", "7z"] {
        let temp = setup_temp_dir();
        write_split_wbfs(&temp, 0x20000, 3);
        // The set was split in three, but only the first two parts reach the archive and the third
        // is gone, so no sibling lookup can notice; the header size still does.
        fs::remove_file(temp.child("disc.wbf2").path()).expect("remove last part");
        let first = path_str(temp.child("disc.wbfs").path()).to_string();
        let second = path_str(temp.child("disc.wbf1").path()).to_string();
        let archive = temp.child(format!("out.{format}"));
        for inputs in [vec![first.as_str()], vec![first.as_str(), second.as_str()]] {
            let output =
                command_stdout(&compress_args(&inputs, format, path_str(archive.path())), 1);
            let last = parse_json_lines(&output).pop().expect("terminal event");
            assert_eq!(last["status"], "failed", "{format}: {last}");
            let label = last["label"].as_str().expect("label");
            // The first part alone still trips the sibling lookup (disc.wbf1 is on disk); only the
            // two-part input needs the header size to see the part that is gone.
            let expected = if inputs.len() == 1 {
                "disc.wbf1"
            } else {
                "header declares"
            };
            assert!(label.contains(expected), "{format}: {label}");
            assert!(!archive.path().exists(), "{format}: archive was written");
        }
    }
}

#[test]
fn split_wbfs_parts_differing_in_case_still_count_as_a_complete_set() {
    for format in ["zip", "7z"] {
        let temp = setup_temp_dir();
        write_split_wbfs(&temp, 0x20000, 3);
        // The names the browser accepts for one set: the source's stem with any extension case.
        for (from, to) in [("disc.wbfs", "Disc.WBFS"), ("disc.wbf2", "Disc.WBF2")] {
            fs::rename(temp.child(from).path(), temp.child(to).path()).expect("rename part");
        }
        let parts: Vec<String> = ["Disc.WBFS", "disc.wbf1", "Disc.WBF2"]
            .iter()
            .map(|name| path_str(temp.child(name).path()).to_string())
            .collect();
        let inputs: Vec<&str> = parts.iter().map(String::as_str).collect();
        let archive = temp.child(format!("out.{format}"));
        let output = command_stdout(&compress_args(&inputs, format, path_str(archive.path())), 0);
        let last = parse_json_lines(&output).pop().expect("terminal event");
        assert_eq!(last["status"], "succeeded", "{format}: {last}");
    }
}

#[test]
fn split_wbfs_identifies_by_the_extracted_iso_hash() {
    let temp = setup_temp_dir();
    let iso = write_split_wbfs(&temp, 0x20000, 2);
    let raw = temp.child("raw.iso");
    fs::write(raw.path(), &iso).expect("raw iso");
    let hex = |algorithm: &str| -> Vec<u8> {
        let digest = checksum_value(raw.path(), algorithm);
        (0..digest.len() / 2)
            .map(|index| u8::from_str_radix(&digest[index * 2..index * 2 + 2], 16).expect("hex"))
            .collect()
    };
    let pack = temp.child("test.pack");
    fs::write(
        pack.path(),
        super::identify::identify_pack_for_disc(
            "Nintendo GameCube",
            iso.len() as u64,
            hex("crc32").try_into().expect("crc32"),
            hex("md5").try_into().expect("md5"),
            hex("sha1").try_into().expect("sha1"),
            "RW Test Disc",
        ),
    )
    .expect("pack");
    let output = command_stdout(
        &[
            "identify",
            "--input",
            path_str(temp.child("disc.wbfs").path()),
            "--database",
            path_str(pack.path()),
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&output);
    let identify = &json["details"]["identify"];
    assert_eq!(identify["status"], "matched", "{json}");
    assert_eq!(identify["matches"][0]["name"], "RW Test Disc");
}

const WBFS_SPLIT_4MIB_MINUS_32KIB: &str = "4161536";

fn convert_wbfs(input: &Path, output: &Path, extra: &[&str], expected_code: i32) -> Value {
    let mut args = vec![
        "convert",
        path_str(input),
        "--output",
        path_str(output),
        "--json",
    ];
    args.extend_from_slice(extra);
    parse_single_json_line(&command_stdout(&args, expected_code))
}

#[test]
fn compress_wii_iso_to_split_wbfs_and_extracts_byte_exact() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_wii_iso(4);
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), &iso_bytes).expect("wii iso");
    let output = temp.child("game.wbfs");
    let part1 = temp.child("game.wbf1");
    let events = run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--jsonl",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        0,
    );
    assert_running_percent_event(&events, "compress", "wbfs");
    let terminal = events.last().expect("compress terminal event");
    assert_eq!(terminal["status"], "succeeded", "{terminal}");
    assert_eq!(terminal["format"], "wbfs");

    let split_size = 4 * 1024 * 1024 - 32 * 1024;
    let total_bytes = 3 * TEST_WII_BLOCK_SIZE as u64;
    assert_eq!(
        fs::metadata(output.path()).expect("part0").len(),
        split_size
    );
    assert_eq!(
        fs::metadata(part1.path()).expect("part1").len(),
        total_bytes - split_size
    );
    assert!(!temp.child("game.wbf2").path().exists());
    assert_eq!(
        terminal["details"]["emitted_files"]
            .as_array()
            .expect("emitted_files")
            .len(),
        2
    );
    assert_emitted_file(terminal, output.path(), Some("archive"));
    assert_emitted_file(terminal, part1.path(), Some("archive"));

    let out = extract_to(&temp, output.path(), "extract");
    assert_eq!(
        fs::read(out.join("game.iso")).expect("extracted iso"),
        iso_bytes
    );
}

#[test]
fn compress_split_wbfs_dry_run_reports_parts_without_writing() {
    let temp = setup_temp_dir();
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), build_test_wii_iso(4)).expect("wii iso");
    let output = temp.child("dry.wbfs");
    let part1 = temp.child("dry.wbf1");
    let events = run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--dry-run",
            "--jsonl",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        0,
    );
    let terminal = events.last().expect("dry run event");
    assert_eq!(terminal["details"]["dry_run"], true, "{terminal}");
    assert_eq!(
        terminal["details"]["estimated_output_bytes"],
        3 * TEST_WII_BLOCK_SIZE as u64,
        "{terminal}"
    );
    let writes: Vec<&str> = terminal["details"]["writes"]
        .as_array()
        .expect("writes")
        .iter()
        .map(|value| value.as_str().expect("write path"))
        .collect();
    assert_eq!(writes, [path_str(output.path()), path_str(part1.path())]);
    assert!(!output.path().exists());
    assert!(!part1.path().exists());
}

#[test]
fn compress_force_replaces_split_wbfs_and_refuses_without_force() {
    let temp = setup_temp_dir();
    let big_iso = temp.child("big.iso");
    fs::write(big_iso.path(), build_test_wii_iso(4)).expect("big iso");
    let small_bytes = build_test_wii_iso(1);
    let small_iso = temp.child("small.iso");
    fs::write(small_iso.path(), &small_bytes).expect("small iso");
    let output = temp.child("game.wbfs");
    let part1 = temp.child("game.wbf1");

    run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(big_iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--jsonl",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        0,
    );
    assert!(output.path().is_file() && part1.path().is_file());
    let original = fs::read(output.path()).expect("original part0");

    let refused_events = run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(big_iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--jsonl",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        1,
    );
    let refused = refused_events.last().expect("refusal event");
    assert_eq!(refused["status"], "failed", "{refused}");
    assert!(
        refused["label"]
            .as_str()
            .expect("label")
            .contains("overwrite"),
        "{refused}"
    );
    assert_eq!(fs::read(output.path()).expect("preserved part0"), original);
    assert!(part1.path().is_file());

    let events = run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(small_iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--force",
            "--jsonl",
        ],
        &[("ROM_WEAVER_TEST_WBFS_SPLIT_BYTES", "4194304")],
        0,
    );
    let terminal = events.last().expect("overwrite event");
    assert_eq!(terminal["status"], "succeeded", "{terminal}");
    assert_eq!(
        terminal["details"]["emitted_files"]
            .as_array()
            .expect("emitted_files")
            .len(),
        1
    );
    assert!(output.path().is_file());
    assert!(!part1.path().exists(), "superseded .wbf1 must be removed");
    let out = extract_to(&temp, output.path(), "extract-small");
    assert_eq!(
        fs::read(out.join("game.iso")).expect("extracted small iso"),
        small_bytes
    );
}

#[test]
fn convert_wii_images_to_wbfs_and_refuse_non_wii_or_invalid_options() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_wii_iso(4);
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), &iso_bytes).expect("wii iso");

    let from_iso = temp.child("from-iso.wbfs");
    let report = convert_wbfs(iso.path(), from_iso.path(), &[], 0);
    assert_eq!(report["status"], "succeeded", "{report}");
    assert_eq!(report["format"], "wbfs");
    assert_emitted_file(&report, from_iso.path(), Some("archive"));
    let out = extract_to(&temp, from_iso.path(), "from-iso");
    assert_eq!(
        fs::read(out.join("from-iso.iso")).expect("extracted iso"),
        iso_bytes
    );
    let expected_wbfs = fs::read(from_iso.path()).expect("wbfs bytes");

    let rvz = temp.child("wii.rvz");
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "rvz",
            "--output",
            path_str(rvz.path()),
            "--threads",
            "1",
            "--jsonl",
        ],
        0,
    );
    let from_rvz = temp.child("from-rvz.wbfs");
    convert_wbfs(rvz.path(), from_rvz.path(), &[], 0);
    assert_eq!(fs::read(from_rvz.path()).expect("rvz wbfs"), expected_wbfs);

    let zip = temp.child("wii.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "zip",
            "--output",
            path_str(zip.path()),
            "--jsonl",
        ],
        0,
    );
    let from_zip = temp.child("from-zip.wbfs");
    convert_wbfs(zip.path(), from_zip.path(), &[], 0);
    assert_eq!(fs::read(from_zip.path()).expect("zip wbfs"), expected_wbfs);

    let split = temp.child("split.wbfs");
    run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(split.path()),
            "--jsonl",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        0,
    );
    assert!(split.path().is_file() && temp.child("split.wbf1").path().is_file());
    let whole = temp.child("whole.wbfs");
    convert_wbfs(split.path(), whole.path(), &[], 0);
    assert_eq!(fs::read(whole.path()).expect("whole wbfs"), expected_wbfs);

    let dry = temp.child("dry.wbfs");
    let dry_report = run_json_events_with_env(
        &[
            "convert",
            path_str(iso.path()),
            "--output",
            path_str(dry.path()),
            "--dry-run",
            "--json",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        0,
    )
    .pop()
    .expect("convert dry run report");
    let writes: Vec<&str> = dry_report["details"]["writes"]
        .as_array()
        .expect("writes")
        .iter()
        .map(|value| value.as_str().expect("write path"))
        .collect();
    assert_eq!(
        writes,
        [
            path_str(dry.path()),
            path_str(temp.child("dry.wbf1").path())
        ],
        "{dry_report}"
    );
    assert!(!dry.path().exists());
    assert!(!temp.child("dry.wbf1").path().exists());

    let gc_bytes = build_test_gamecube_iso(0x20000);
    let gcm = temp.child("game.gcm");
    fs::write(gcm.path(), &gc_bytes).expect("gc iso");
    let gc_wbfs = temp.child("gc.wbfs");
    let report = convert_wbfs(gcm.path(), gc_wbfs.path(), &[], 1);
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("GameCube disc image, not a Wii disc image"),
        "{report}"
    );
    assert!(!gc_wbfs.path().exists());
    let gc_rvz = temp.child("game.rvz");
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(gcm.path()),
            "--format",
            "rvz",
            "--output",
            path_str(gc_rvz.path()),
            "--threads",
            "1",
            "--jsonl",
        ],
        0,
    );
    let gc_rvz_wbfs = temp.child("gc-rvz.wbfs");
    let report = convert_wbfs(gc_rvz.path(), gc_rvz_wbfs.path(), &[], 1);
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("GameCube disc image, not a Wii disc image"),
        "{report}"
    );
    assert!(!gc_rvz_wbfs.path().exists());

    let invalid = temp.child("invalid.wbfs");
    for (extra, code) in [(&["--level", "max"][..], 2), (&["--codec", "zstd"][..], 1)] {
        let report = convert_wbfs(iso.path(), invalid.path(), extra, code);
        assert!(
            report["label"]
                .as_str()
                .expect("label")
                .contains("wbfs is not compressed"),
            "{report}"
        );
        assert!(!invalid.path().exists());
    }

    let wii_refusal = convert_wbfs(iso.path(), temp.child("wii.xiso").path(), &[], 1);
    assert!(
        wii_refusal["label"]
            .as_str()
            .expect("label")
            .contains(".wbfs"),
        "{wii_refusal}"
    );
    let gc_refusal = convert_wbfs(gcm.path(), temp.child("gc.xiso").path(), &[], 1);
    assert!(
        !gc_refusal["label"]
            .as_str()
            .expect("label")
            .contains(".wbfs"),
        "{gc_refusal}"
    );
}

#[test]
fn patch_apply_writes_split_wbfs_for_explicit_and_inferred_outputs() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_wii_iso(4);
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), &iso_bytes).expect("wii iso");
    let patch = temp.child("mod.ips");
    let patch_bytes = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: 0x100,
            data: vec![0x99, 0xA5, 0x5A],
        }],
        None,
    );
    fs::write(patch.path(), &patch_bytes).expect("ips patch");
    let mut patched = iso_bytes.clone();
    patched[0x100..0x103].copy_from_slice(&[0x99, 0xA5, 0x5A]);
    let envs = [(
        "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
        WBFS_SPLIT_4MIB_MINUS_32KIB,
    )];

    let explicit = temp.child("explicit.wbfs");
    let explicit_part1 = temp.child("explicit.wbf1");
    let events = parse_json_lines(&command_stdout_with_env(
        &[
            "patch",
            "apply",
            "--input",
            path_str(iso.path()),
            "--patch",
            path_str(patch.path()),
            "--output",
            path_str(explicit.path()),
            "--threads",
            "1",
            "--jsonl",
        ],
        &envs,
        0,
    ));
    let report = events.last().expect("explicit patch report").clone();
    assert_patch_apply_running_progress(&events, &report);
    assert_eq!(report["status"], "succeeded", "{report}");
    assert!(explicit.path().is_file() && explicit_part1.path().is_file());
    assert_eq!(
        report["details"]["emitted_files"]
            .as_array()
            .expect("emitted_files")
            .len(),
        2
    );
    let out = extract_to(&temp, explicit.path(), "explicit-extract");
    assert_eq!(
        fs::read(out.join("explicit.iso")).expect("explicit iso"),
        patched
    );

    let inferred = temp.child("wii-patched.wbfs");
    let inferred_part1 = temp.child("wii-patched.wbf1");
    let events = parse_json_lines(&command_stdout_with_env(
        &[
            "patch",
            "apply",
            "--input",
            path_str(iso.path()),
            "--patch",
            path_str(patch.path()),
            "--compress-format",
            "wbfs",
            "--threads",
            "1",
            "--jsonl",
        ],
        &envs,
        0,
    ));
    let report = events.last().expect("inferred patch report").clone();
    assert_patch_apply_running_progress(&events, &report);
    assert_eq!(report["status"], "succeeded", "{report}");
    assert!(inferred.path().is_file() && inferred_part1.path().is_file());
    assert_eq!(
        report["details"]["emitted_files"]
            .as_array()
            .expect("emitted_files")
            .len(),
        2
    );
    let out = extract_to(&temp, inferred.path(), "inferred-extract");
    assert_eq!(
        fs::read(out.join("wii-patched.iso")).expect("inferred iso"),
        patched
    );
}

#[test]
fn formats_json_reports_wbfs_create_and_extract_capabilities() {
    let report = parse_single_json_line(&command_stdout(&["formats", "--json"], 0));
    let wbfs = report["containers"]
        .as_array()
        .expect("containers")
        .iter()
        .find(|format| format["name"] == "wbfs")
        .expect("wbfs is registered");
    assert_eq!(wbfs["create"], true);
    assert_eq!(wbfs["extract"], true);
    assert_eq!(wbfs["codecs"], serde_json::json!([]));
}

#[test]
fn compress_wbfs_rejects_explicit_level_profile() {
    let temp = setup_temp_dir();
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), build_test_wii_iso(1)).expect("wii iso");
    let output = temp.child("out.wbfs");
    for (extra, code) in [
        (&["--level", "max"][..], 2),
        (&["--level", "low"][..], 2),
        (&["--codec", "zstd"][..], 1),
    ] {
        for dry_run in [false, true] {
            let mut args = vec![
                "compress",
                "--input",
                path_str(iso.path()),
                "--format",
                "wbfs",
                "--output",
                path_str(output.path()),
                "--jsonl",
            ];
            args.extend_from_slice(extra);
            if dry_run {
                args.push("--dry-run");
            }
            let events = run_json_events(&args, code);
            let terminal = events.last().expect("reject event");
            assert!(
                terminal["label"]
                    .as_str()
                    .expect("label")
                    .contains("wbfs is not compressed"),
                "{terminal}"
            );
            assert!(!output.path().exists());
        }
    }
}

#[test]
fn patch_apply_inferred_wbfs_skips_an_existing_continuation_part() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_wii_iso(4);
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), &iso_bytes).expect("wii iso");
    let patch = temp.child("mod.ips");
    let patch_bytes = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: 0x100,
            data: vec![0x99, 0xA5, 0x5A],
        }],
        None,
    );
    fs::write(patch.path(), &patch_bytes).expect("ips patch");
    let mut patched = iso_bytes;
    patched[0x100..0x103].copy_from_slice(&[0x99, 0xA5, 0x5A]);
    let decoy = temp.child("wii-patched.wbf1");
    fs::write(decoy.path(), b"decoy").expect("decoy part1");

    let events = run_json_events_with_env(
        &[
            "patch",
            "apply",
            "--input",
            path_str(iso.path()),
            "--patch",
            path_str(patch.path()),
            "--compress-format",
            "wbfs",
            "--threads",
            "1",
            "--jsonl",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        0,
    );
    let report = events.last().expect("inferred patch report").clone();
    assert_eq!(report["status"], "succeeded", "{report}");
    let chosen = temp.child("wii-patched-1.wbfs");
    assert!(chosen.path().is_file());
    assert!(temp.child("wii-patched-1.wbf1").path().is_file());
    assert_eq!(fs::read(decoy.path()).expect("decoy preserved"), b"decoy");
    let out = extract_to(&temp, chosen.path(), "inferred-suffix-extract");
    assert_eq!(
        fs::read(out.join("wii-patched-1.iso")).expect("extracted iso"),
        patched
    );
}

#[test]
fn patch_apply_refuses_split_wbfs_continuation_colliding_with_sources() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_wii_iso(4);
    let patch = temp.child("mod.ips");
    let patch_bytes = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: 0x100,
            data: vec![0x99, 0xA5, 0x5A],
        }],
        None,
    );
    fs::write(patch.path(), &patch_bytes).expect("ips patch");
    let envs = [(
        "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
        WBFS_SPLIT_4MIB_MINUS_32KIB,
    )];

    // Input named like the output's continuation part.
    let colliding_input = temp.child("coll.wbf1");
    fs::write(colliding_input.path(), &iso_bytes).expect("colliding input");
    let output = temp.child("coll.wbfs");
    let events = run_json_events_with_env(
        &[
            "patch",
            "apply",
            "--input",
            path_str(colliding_input.path()),
            "--patch",
            path_str(patch.path()),
            "--output",
            path_str(output.path()),
            "--force",
            "--threads",
            "1",
            "--jsonl",
        ],
        &envs,
        1,
    );
    let report = events.last().expect("collision report");
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("split sibling"),
        "{report}"
    );
    assert_eq!(
        fs::read(colliding_input.path()).expect("input preserved"),
        iso_bytes
    );
    assert!(!output.path().exists());

    // Patch file named like the output's continuation part.
    let input = temp.child("wii.iso");
    fs::write(input.path(), &iso_bytes).expect("wii iso");
    let colliding_patch = temp.child("coll2.wbf1");
    fs::write(colliding_patch.path(), &patch_bytes).expect("colliding patch");
    let output2 = temp.child("coll2.wbfs");
    let events = run_json_events_with_env(
        &[
            "patch",
            "apply",
            "--input",
            path_str(input.path()),
            "--patch",
            path_str(colliding_patch.path()),
            "--output",
            path_str(output2.path()),
            "--force",
            "--threads",
            "1",
            "--jsonl",
        ],
        &envs,
        1,
    );
    let report = events.last().expect("patch collision report");
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("split sibling"),
        "{report}"
    );
    assert_eq!(
        fs::read(colliding_patch.path()).expect("patch preserved"),
        patch_bytes
    );
    assert!(!output2.path().exists());
}

#[test]
fn compress_dry_run_refuses_undeclared_orphan_continuation_with_force() {
    let temp = setup_temp_dir();
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), build_test_wii_iso(1)).expect("wii iso");
    let output = temp.child("orphan.wbfs");
    let part1 = temp.child("orphan.wbf1");
    fs::write(part1.path(), b"orphan").expect("orphan part1");
    for dry_run in [true, false] {
        let mut args = vec![
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--force",
            "--jsonl",
        ];
        if dry_run {
            args.push("--dry-run");
        }
        let events =
            run_json_events_with_env(&args, &[("ROM_WEAVER_TEST_WBFS_SPLIT_BYTES", "8388608")], 1);
        let terminal = events.last().expect("orphan refusal");
        assert!(
            terminal["label"]
                .as_str()
                .expect("label")
                .contains("not declared by the replaced WBFS header"),
            "{terminal}"
        );
        assert!(!output.path().exists());
        assert_eq!(fs::read(part1.path()).expect("orphan preserved"), b"orphan");
    }
}

#[test]
fn convert_refuses_archive_input_named_as_split_continuation() {
    let temp = setup_temp_dir();
    let wii_bytes = build_test_wii_iso(4);
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), &wii_bytes).expect("wii iso");
    let zip = temp.child("wii.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "zip",
            "--output",
            path_str(zip.path()),
            "--jsonl",
        ],
        0,
    );
    let zip_bytes = fs::read(zip.path()).expect("zip bytes");

    let output = temp.child("old.wbfs");
    let part1 = temp.child("old.wbf1");
    let envs = [(
        "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
        WBFS_SPLIT_4MIB_MINUS_32KIB,
    )];
    run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--jsonl",
        ],
        &envs,
        0,
    );
    assert!(output.path().is_file() && part1.path().is_file());
    fs::write(part1.path(), &zip_bytes).expect("archive at continuation path");
    let old_base = fs::read(output.path()).expect("old base");

    for dry_run in [false, true] {
        let mut args = vec![
            "convert",
            path_str(part1.path()),
            "--output",
            path_str(output.path()),
            "--force",
            "--json",
        ];
        if dry_run {
            args.push("--dry-run");
        }
        let report = parse_single_json_line(&command_stdout_with_env(&args, &envs, 1));
        assert!(
            report["label"]
                .as_str()
                .expect("label")
                .contains("refers to input"),
            "{report}"
        );
        assert_eq!(fs::read(output.path()).expect("base preserved"), old_base);
        assert_eq!(
            fs::read(part1.path()).expect("archive preserved"),
            zip_bytes
        );
    }
}

#[test]
fn compress_dry_run_refuses_input_named_as_continuation_part() {
    let temp = setup_temp_dir();
    let output = temp.child("game.wbfs");
    let part1 = temp.child("game.wbf1");
    let envs = [(
        "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
        WBFS_SPLIT_4MIB_MINUS_32KIB,
    )];
    let iso = temp.child("old.iso");
    fs::write(iso.path(), build_test_wii_iso(4)).expect("old iso");
    run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--jsonl",
        ],
        &envs,
        0,
    );
    let input_bytes = build_test_wii_iso(1);
    fs::write(part1.path(), &input_bytes).expect("input at continuation path");
    let old_base = fs::read(output.path()).expect("old base");
    for dry_run in [false, true] {
        let mut args = vec![
            "compress",
            "--input",
            path_str(part1.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--force",
            "--jsonl",
        ];
        if dry_run {
            args.push("--dry-run");
        }
        let events = run_json_events_with_env(&args, &envs, 1);
        let terminal = events.last().expect("refusal event");
        assert!(
            terminal["label"]
                .as_str()
                .expect("label")
                .contains("refers to input"),
            "{terminal}"
        );
        assert_eq!(fs::read(output.path()).expect("base preserved"), old_base);
        assert_eq!(
            fs::read(part1.path()).expect("input preserved"),
            input_bytes
        );
    }
}

#[test]
fn patch_apply_inferred_wbfs_skips_an_existing_continuation_directory() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_wii_iso(4);
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), &iso_bytes).expect("wii iso");
    let patch = temp.child("mod.ips");
    let patch_bytes = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: 0x100,
            data: vec![0x99, 0xA5, 0x5A],
        }],
        None,
    );
    fs::write(patch.path(), &patch_bytes).expect("ips patch");
    let mut patched = iso_bytes;
    patched[0x100..0x103].copy_from_slice(&[0x99, 0xA5, 0x5A]);
    let decoy_dir = temp.child("wii-patched.wbf1");
    fs::create_dir(decoy_dir.path()).expect("decoy directory");

    let events = run_json_events_with_env(
        &[
            "patch",
            "apply",
            "--input",
            path_str(iso.path()),
            "--patch",
            path_str(patch.path()),
            "--compress-format",
            "wbfs",
            "--threads",
            "1",
            "--jsonl",
        ],
        &[(
            "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
            WBFS_SPLIT_4MIB_MINUS_32KIB,
        )],
        0,
    );
    let report = events.last().expect("inferred patch report").clone();
    assert_eq!(report["status"], "succeeded", "{report}");
    let chosen = temp.child("wii-patched-1.wbfs");
    assert!(chosen.path().is_file());
    assert!(temp.child("wii-patched-1.wbf1").path().is_file());
    assert!(decoy_dir.path().is_dir());
    let out = extract_to(&temp, chosen.path(), "inferred-dir-extract");
    assert_eq!(
        fs::read(out.join("wii-patched-1.iso")).expect("extracted iso"),
        patched
    );
}

#[test]
fn compress_and_convert_refuse_output_named_as_split_input_sibling() {
    let temp = setup_temp_dir();
    let iso = temp.child("wii.iso");
    let iso_bytes = build_test_wii_iso(4);
    fs::write(iso.path(), &iso_bytes).expect("wii iso");
    let source = temp.child("source.wbfs");
    let envs = [(
        "ROM_WEAVER_TEST_WBFS_SPLIT_BYTES",
        WBFS_SPLIT_4MIB_MINUS_32KIB,
    )];
    run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(source.path()),
            "--jsonl",
        ],
        &envs,
        0,
    );
    let sibling = temp.child("source.wbf1");
    let sibling_before = fs::read(sibling.path()).expect("source sibling");

    for tool in ["compress", "convert"] {
        let output = if tool == "compress" {
            command_stdout_with_env(
                &[
                    "compress",
                    "--input",
                    path_str(source.path()),
                    "--format",
                    "wbfs",
                    "--output",
                    path_str(sibling.path()),
                    "--force",
                    "--jsonl",
                ],
                &envs,
                1,
            )
        } else {
            command_stdout_with_env(
                &[
                    "convert",
                    "--input",
                    path_str(source.path()),
                    "--format",
                    "wbfs",
                    "--output",
                    path_str(sibling.path()),
                    "--force",
                    "--json",
                ],
                &envs,
                1,
            )
        };
        let report = if tool == "compress" {
            parse_json_lines(&output).pop().expect("compress refusal")
        } else {
            parse_single_json_line(&output)
        };
        assert!(
            report["label"]
                .as_str()
                .expect("label")
                .contains("refers to input"),
            "{tool}: {report}"
        );
        assert_eq!(
            fs::read(sibling.path()).expect("sibling preserved"),
            sibling_before,
            "{tool}"
        );
    }
    let out = extract_to(&temp, source.path(), "source-extract");
    assert_eq!(
        fs::read(out.join("source.iso")).expect("source extracted"),
        iso_bytes
    );
}

#[test]
fn compress_force_refuses_directory_as_undeclared_continuation_part() {
    let temp = setup_temp_dir();
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), build_test_wii_iso(1)).expect("wii iso");
    let output = temp.child("orphan.wbfs");
    let part1 = temp.child("orphan.wbf1");
    fs::create_dir(part1.path()).expect("directory continuation");
    let events = run_json_events_with_env(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "wbfs",
            "--output",
            path_str(output.path()),
            "--force",
            "--jsonl",
        ],
        &[("ROM_WEAVER_TEST_WBFS_SPLIT_BYTES", "8388608")],
        1,
    );
    let terminal = events.last().expect("directory refusal");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("not declared by the replaced WBFS header"),
        "{terminal}"
    );
    assert!(!output.path().exists());
    assert!(part1.path().is_dir());
}

#[test]
fn non_wbfs_commands_allow_part_and_numeric_suffix_output_names() {
    let temp = setup_temp_dir();
    let base_rom = b"0123456789abcdef".to_vec();
    let mut patched_rom = base_rom.clone();
    patched_rom[0..4].copy_from_slice(b"MOD!");
    let ips_patch = temp.child("mod.ips");
    let mut ips = b"PATCH".to_vec();
    ips.extend_from_slice(&[0x00, 0x00, 0x00, 0x00, 0x04]);
    ips.extend_from_slice(b"MOD!");
    ips.extend_from_slice(b"EOF");
    fs::write(ips_patch.path(), &ips).expect("ips patch");

    // 1. patch apply with `.part1.sfc` -> `.part2.sfc` (dry-run and real run)
    let part1_sfc = temp.child("rom.part1.sfc");
    let part2_sfc = temp.child("rom.part2.sfc");
    fs::write(part1_sfc.path(), &base_rom).expect("part1 sfc");
    for extra in [&["--dry-run"][..], &[][..]] {
        let mut args = vec![
            "patch",
            "apply",
            "--input",
            path_str(part1_sfc.path()),
            "--patch",
            path_str(ips_patch.path()),
            "--output",
            path_str(part2_sfc.path()),
            "--no-compress",
            if extra.is_empty() {
                "--jsonl"
            } else {
                "--json"
            },
        ];
        args.extend_from_slice(extra);
        let output = command_stdout(&args, 0);
        let report = if extra.is_empty() {
            parse_single_json_line(&output)
        } else {
            parse_json_lines(&output).pop().expect("dry-run terminal")
        };
        assert_eq!(report["status"], "succeeded", "{extra:?}: {report}");
    }
    assert_eq!(fs::read(part2_sfc.path()).expect("part2 sfc"), patched_rom);

    // 2. patch apply with numeric suffix `rom.1` -> `rom.2`
    let num1 = temp.child("rom.1");
    let num2 = temp.child("rom.2");
    fs::write(num1.path(), &base_rom).expect("rom.1");
    let report = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            path_str(num1.path()),
            "--patch",
            path_str(ips_patch.path()),
            "--output",
            path_str(num2.path()),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(report["status"], "succeeded", "{report}");
    assert_eq!(fs::read(num2.path()).expect("rom.2"), patched_rom);

    // 3. patch undo with `.part1.bin` -> `.part2.bin` (dry-run and real run)
    let mut undo_src = vec![0x22_u8; 0x200];
    let mut undo_dst = undo_src.clone();
    undo_src[0x100..0x104].copy_from_slice(b"NEW!");
    undo_dst[0x100..0x104].copy_from_slice(b"OLD!");
    let part1_bin = temp.child("game.part1.bin");
    let part2_bin = temp.child("game.part2.bin");
    fs::write(part1_bin.path(), &undo_src).expect("part1 bin");
    let ppf_patch = temp.child("undo.ppf");
    let mut ppf = b"PPF30\x02".to_vec();
    ppf.extend_from_slice(&[b' '; 50]);
    ppf.extend_from_slice(&[0x00, 0x00, 0x01, 0x00]); // imagetype=0, blockcheck=0, undo=1, dummy=0
    ppf.extend_from_slice(&(0x100_u64).to_le_bytes());
    ppf.push(4);
    ppf.extend_from_slice(b"NEW!");
    ppf.extend_from_slice(b"OLD!");
    fs::write(ppf_patch.path(), &ppf).expect("ppf patch");
    for extra in [&["--dry-run"][..], &[][..]] {
        let mut args = vec![
            "patch",
            "undo",
            "--input",
            path_str(part1_bin.path()),
            "--patch",
            path_str(ppf_patch.path()),
            "--output",
            path_str(part2_bin.path()),
            "--no-compress",
            "--json",
        ];
        args.extend_from_slice(extra);
        let output = command_stdout(&args, 0);
        let report = if extra.is_empty() {
            parse_single_json_line(&output)
        } else {
            parse_json_lines(&output).pop().expect("dry-run terminal")
        };
        assert_eq!(report["status"], "succeeded", "{extra:?}: {report}");
    }
    assert_eq!(fs::read(part2_bin.path()).expect("part2 bin"), undo_dst);

    // 4. compress with `.part1.zip` -> existing `.part2.zip` under `--force`
    let part1_zip = temp.child("game.part1.zip");
    let part2_zip = temp.child("game.part2.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(part1_sfc.path()),
            "--format",
            "zip",
            "--output",
            path_str(part1_zip.path()),
            "--json",
        ],
        0,
    );
    fs::write(part2_zip.path(), b"stale zip").expect("existing part2 zip");
    let events = parse_json_lines(&command_stdout(
        &[
            "compress",
            "--input",
            path_str(part1_zip.path()),
            "--format",
            "zip",
            "--output",
            path_str(part2_zip.path()),
            "--force",
            "--jsonl",
        ],
        0,
    ));
    let terminal = events.last().expect("compress terminal");
    assert_eq!(terminal["status"], "succeeded", "{terminal}");
}

#[test]
fn convert_archive_to_wbfs_dry_run_rejects_codec_and_existing_continuation_part() {
    let temp = setup_temp_dir();
    let iso = temp.child("wii.iso");
    fs::write(iso.path(), build_test_wii_iso(1)).expect("wii iso");
    let zip = temp.child("wii.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(iso.path()),
            "--format",
            "zip",
            "--output",
            path_str(zip.path()),
            "--json",
        ],
        0,
    );

    let codec_out = temp.child("codec.wbfs");
    let codec_report = parse_single_json_line(&command_stdout(
        &[
            "convert",
            path_str(zip.path()),
            "--output",
            path_str(codec_out.path()),
            "--codec",
            "zstd",
            "--dry-run",
            "--json",
        ],
        1,
    ));
    assert!(
        codec_report["label"]
            .as_str()
            .expect("label")
            .contains("wbfs is not compressed"),
        "{codec_report}"
    );
    assert!(!codec_out.path().exists());

    let orphan_out = temp.child("orphan.wbfs");
    let orphan_part1 = temp.child("orphan.wbf1");
    fs::write(orphan_part1.path(), b"keep existing part").expect("existing part1");
    let orphan_report = parse_single_json_line(&command_stdout(
        &[
            "convert",
            path_str(zip.path()),
            "--output",
            path_str(orphan_out.path()),
            "--dry-run",
            "--json",
        ],
        1,
    ));
    assert_eq!(
        orphan_report["error_code"],
        rom_weaver_core::ERROR_CODE_OUTPUT_EXISTS,
        "{orphan_report}"
    );
    assert!(
        orphan_report["label"]
            .as_str()
            .expect("label")
            .contains("refusing to overwrite existing output"),
        "{orphan_report}"
    );
    assert!(!orphan_out.path().exists());
    assert_eq!(
        fs::read(orphan_part1.path()).expect("preserved part1"),
        b"keep existing part"
    );

    let forced_report = parse_single_json_line(&command_stdout(
        &[
            "convert",
            path_str(zip.path()),
            "--output",
            path_str(orphan_out.path()),
            "--force",
            "--dry-run",
            "--json",
        ],
        1,
    ));
    assert!(
        forced_report["label"]
            .as_str()
            .expect("label")
            .contains("not declared by the replaced WBFS header"),
        "{forced_report}"
    );

    #[cfg(unix)]
    {
        let dangling_out = temp.child("dangling.wbfs");
        let dangling_part1 = temp.child("dangling.wbf1");
        let missing_target = temp.child("missing-target.wbf1");
        std::os::unix::fs::symlink(missing_target.path(), dangling_part1.path())
            .expect("dangling continuation symlink");
        let dangling_report = parse_single_json_line(&command_stdout(
            &[
                "convert",
                path_str(zip.path()),
                "--output",
                path_str(dangling_out.path()),
                "--dry-run",
                "--json",
            ],
            1,
        ));
        assert_eq!(
            dangling_report["error_code"],
            rom_weaver_core::ERROR_CODE_OUTPUT_EXISTS,
            "{dangling_report}"
        );
        assert!(!dangling_out.path().exists());
        assert_eq!(
            fs::read_link(dangling_part1.path()).expect("preserved dangling symlink"),
            missing_target.path()
        );
    }
}
