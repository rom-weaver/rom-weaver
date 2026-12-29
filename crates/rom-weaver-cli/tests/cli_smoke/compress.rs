use super::shared::*;

#[test]
fn compress_dry_run_does_not_create_output_directory() {
    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    input.write_str("payload").expect("fixture");
    let destination = temp.child("missing/output.zip");
    let output = command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--dry-run",
            "--jsonl",
        ],
        0,
    );
    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["details"]["dry_run"], true);
    assert!(!temp.child("missing").path().exists());
    assert_eq!(fs::read(input.path()).expect("input"), b"payload");
}

#[test]
fn compress_explicit_destination_is_silent_but_keeps_format_warning() {
    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    input.write_str("payload").expect("fixture");
    let destination = temp.child("output.7z");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--format",
            "zip",
            "--no-color",
        ])
        .assert()
        .success()
        .get_output()
        .clone();
    assert!(output.stdout.is_empty());
    let stderr = String::from_utf8(output.stderr).expect("UTF-8 diagnostic");
    assert!(stderr.contains("warning:"), "{stderr}");
    assert!(stderr.contains("extension"), "{stderr}");
    assert_eq!(stderr.matches("does not match").count(), 1, "{stderr}");
    assert!(destination.path().exists());
}

#[test]
fn compress_routes_through_registered_container_format() {
    let temp = setup_temp_dir();
    temp.child("file.bin")
        .write_str("payload")
        .expect("fixture");
    let output_path = temp.child("out.zip");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("file.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "zip");
    assert_eq!(json["status"], "succeeded");
    let emitted = json["details"]["emitted_files"]
        .as_array()
        .expect("emitted_files array");
    assert_eq!(emitted.len(), 1);
    assert_emitted_file(&json, output_path.path(), Some("archive"));
    assert!(output_path.path().exists());
}

#[test]
fn compress_force_replaces_an_existing_output_and_reports_its_real_path() {
    let temp = setup_temp_dir();
    temp.child("file.bin")
        .write_str("payload")
        .expect("fixture");
    let output_path = temp.child("out.zip");
    output_path
        .write_str("old archive")
        .expect("existing output");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("file.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            output_path.path().to_str().expect("path"),
            "--force",
            "--jsonl",
        ],
        0,
    );

    // The archive is built beside the original and renamed over it; the report
    // names the output, never the sibling.
    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains(output_path.path().to_str().expect("path")),
        "{label}"
    );
    assert!(!label.contains(".rw-partial-"), "{label}");
    assert_emitted_file(&json, output_path.path(), Some("archive"));
    assert!(
        fs::read(output_path.path())
            .expect("replaced output")
            .starts_with(b"PK"),
        "the old file was replaced by a zip"
    );
    let leftovers = fs::read_dir(temp.path())
        .expect("list output dir")
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with(".rw-partial-")
        })
        .count();
    assert_eq!(leftovers, 0);
}

fn assert_no_compressed_write_progress(events: &[Value], format: &str) {
    assert!(
        !events.iter().any(|event| {
            event["command"] == "compress"
                && event["status"] == "running"
                && event["format"] == format
                && event["stage"] == "write"
                && event["details"]["compressedBytesWritten"]
                    .as_u64()
                    .is_some()
        }),
        "expected {format} compression byte telemetry to stay out of progress events"
    );
}

fn assert_compress_extract_only_rejection(format: &str, output_name: &str) {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), b"payload").expect("fixture");
    let output_path = temp.child(output_name);

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--format",
            format,
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], format);
    assert_eq!(json["stage"], "validate");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("extract-only")
    );
    assert!(!output_path.path().exists());
}

#[test]
fn compress_gcz_rejects_extract_only_output() {
    assert_compress_extract_only_rejection("gcz", "out.gcz");
}

#[test]
fn wbfs_compress_and_extract_round_trips() {
    let temp = setup_temp_dir();
    let wii_bytes = build_test_wii_iso(4);
    let wii_path = temp.child("wii.iso");
    fs::write(wii_path.path(), &wii_bytes).expect("wii iso fixture");
    let wbfs_path = temp.child("wii.wbfs");

    let compress_output = command_stdout(
        &[
            "compress",
            "--input",
            wii_path.path().to_str().expect("path"),
            "--format",
            "wbfs",
            "--output",
            wbfs_path.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );
    let compress_events = parse_json_lines(&compress_output);
    assert_running_percent_event(&compress_events, "compress", "wbfs");
    let compress_json = compress_events.last().expect("compress terminal event");
    assert_eq!(compress_json["command"], "compress");
    assert_eq!(compress_json["family"], "container");
    assert_eq!(compress_json["format"], "wbfs");
    assert_eq!(compress_json["status"], "succeeded");
    assert_emitted_file(compress_json, wbfs_path.path(), Some("archive"));
    let emitted = compress_json["details"]["emitted_files"]
        .as_array()
        .expect("emitted_files array");
    assert_eq!(emitted.len(), 1);
    let wbfs_len = fs::metadata(wbfs_path.path()).expect("wbfs metadata").len();
    assert!(
        wbfs_len < wii_bytes.len() as u64,
        "expected compressed WBFS ({wbfs_len}) smaller than the Wii ISO ({})",
        wii_bytes.len()
    );

    let out_dir = temp.child("extract");
    let extract_output = command_stdout(
        &[
            "extract",
            "--input",
            wbfs_path.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );
    let extract_events = parse_json_lines(&extract_output);
    assert_running_percent_event(&extract_events, "extract", "wbfs");
    let extract_json = extract_events.last().expect("extract terminal event");
    assert_eq!(extract_json["command"], "extract");
    assert_eq!(extract_json["family"], "container");
    assert_eq!(extract_json["format"], "wbfs");
    assert_eq!(extract_json["requested_threads"], 8);
    assert_eq!(extract_json["effective_threads"], 8);
    assert_eq!(extract_json["used_parallelism"], true);
    assert_eq!(extract_json["status"], "succeeded");
    assert_eq!(
        fs::read(out_dir.child("wii.iso").path()).expect("extracted iso"),
        wii_bytes
    );

    // GameCube WBFS images extract byte for byte.
    let gc_bytes = build_test_gamecube_iso(0x7000);
    let gc_iso = temp.child("disc.iso");
    fs::write(gc_iso.path(), &gc_bytes).expect("gc iso fixture");
    let gc_wbfs = temp.child("disc.wbfs");
    write_wbfs_fixture_from_iso(gc_iso.path(), gc_wbfs.path());
    let gc_out = temp.child("gc-extract");
    let gc_extract = command_stdout(
        &[
            "extract",
            "--input",
            gc_wbfs.path().to_str().expect("path"),
            "--output",
            gc_out.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let gc_json = parse_single_json_line(&gc_extract);
    assert_eq!(gc_json["format"], "wbfs");
    assert_eq!(gc_json["status"], "succeeded");
    assert_eq!(
        fs::read(gc_out.child("disc.iso").path()).expect("extracted gc iso"),
        gc_bytes
    );

    // GameCube ISO images are not written as WBFS.
    let refused_wbfs = temp.child("refused.wbfs");
    let refused_output = command_stdout(
        &[
            "compress",
            "--input",
            gc_iso.path().to_str().expect("path"),
            "--format",
            "wbfs",
            "--output",
            refused_wbfs.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );
    let refused_json = parse_single_json_line(&refused_output);
    assert_eq!(refused_json["status"], "failed");
    assert!(
        refused_json["label"]
            .as_str()
            .expect("label")
            .contains("GameCube disc image, not a Wii disc image"),
        "{refused_json}"
    );
    assert!(!refused_wbfs.path().exists());
}

#[test]
fn gamecube_ciso_extracts_and_converts_byte_exact() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_gamecube_iso(0x20000);
    let iso_path = temp.child("disc.iso");
    fs::write(iso_path.path(), &iso_bytes).expect("iso fixture");
    let ciso_path = temp.child("disc.ciso");
    write_ciso_fixture_from_iso(iso_path.path(), ciso_path.path());
    assert_compress_extract_only_rejection("gc-ciso", "out.ciso");

    let extract_dir = temp.child("extract");
    command_stdout(
        &[
            "extract",
            "--input",
            ciso_path.path().to_str().expect("path"),
            "--output",
            extract_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(
        fs::read(extract_dir.child("disc.iso").path()).expect("extracted iso"),
        iso_bytes
    );

    for target in ["rvz", "zip", "7z"] {
        let output_path = temp.child(format!("out.{target}"));
        command_stdout(
            &[
                "compress",
                "--input",
                ciso_path.path().to_str().expect("path"),
                "--output",
                output_path.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );
        let round_trip = temp.child(format!("round-{target}"));
        command_stdout(
            &[
                "extract",
                "--input",
                output_path.path().to_str().expect("path"),
                "--output",
                round_trip.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        );
        // ZIP/7z keep the `.ciso` as a member; extraction recurses into it and yields the ISO.
        let mut isos = Vec::new();
        let mut pending = vec![round_trip.path().to_path_buf()];
        while let Some(dir) = pending.pop() {
            for entry in fs::read_dir(&dir).expect("round-trip dir") {
                let path = entry.expect("entry").path();
                if path.is_dir() {
                    pending.push(path);
                } else if path.extension().is_some_and(|ext| ext == "iso") {
                    isos.push(path);
                }
            }
        }
        assert_eq!(isos.len(), 1, "{target} yields one iso: {isos:?}");
        assert_eq!(
            fs::read(&isos[0]).expect("round-trip iso"),
            iso_bytes,
            "{target} round trip"
        );
    }
}

#[test]
fn cso_and_zso_compress_probe_and_extract_round_trip() {
    let temp = setup_temp_dir();
    let mut iso = pseudo_random_bytes(300 * 2048, 11);
    iso[2048..200 * 2048].fill(0x33);
    fs::write(temp.child("game.iso").path(), &iso).expect("fixture");
    for (format, codec, level) in [("cso", "deflate", 9), ("zso", "lz4", 12)] {
        let output = temp.child(format!("game.{format}"));
        let events = parse_json_lines(&command_stdout(
            &[
                "compress",
                "--input",
                temp.child("game.iso").path().to_str().expect("path"),
                "--output",
                output.path().to_str().expect("path"),
                "--jsonl",
            ],
            0,
        ));
        assert_running_percent_event(&events, "compress", format);
        let report = events.last().expect("terminal event");
        assert_eq!(report["status"], "succeeded", "{report}");
        assert_eq!(report["format"], format);
        // The default profile is the codec's highest level.
        assert_eq!(report["details"]["compression"]["codec"], codec);
        assert_eq!(report["details"]["compression"]["level"], level);
        let len = fs::metadata(output.path()).expect("output").len();
        assert!(len < iso.len() as u64 / 2, "{format}: {len} bytes");

        let probe = parse_single_json_line(&command_stdout(
            &[
                "probe",
                "--input",
                output.path().to_str().expect("path"),
                "--no-extract",
                "--jsonl",
            ],
            0,
        ));
        assert_eq!(probe["format"], format, "{probe}");
        assert!(
            probe["label"]
                .as_str()
                .expect("label")
                .contains(&format!("{} bytes uncompressed", iso.len())),
            "{probe}"
        );

        let out_dir = temp.child(format!("extract-{format}"));
        command_stdout(
            &[
                "extract",
                "--input",
                output.path().to_str().expect("path"),
                "--output",
                out_dir.path().to_str().expect("path"),
            ],
            0,
        );
        assert_eq!(
            fs::read(out_dir.child("game.iso").path()).expect("extracted"),
            iso
        );
    }
}

#[test]
fn compress_pbp_rejects_non_ps1_input() {
    let temp = setup_temp_dir();
    let input = temp.child("plain.bin");
    fs::write(input.path(), vec![0x5Au8; 8192]).expect("plain input");
    let output = temp.child("out.pbp");
    let stdout = command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("input path"),
            "--format",
            "pbp",
            "--output",
            output.path().to_str().expect("output path"),
            "--jsonl",
        ],
        1,
    );
    let terminal = parse_json_lines(&stdout).pop().expect("terminal event");
    assert_eq!(terminal["error_code"], "disc.not_ps1");
    assert!(!output.path().exists());
}

#[test]
fn compress_wia_rejects_create_but_extract_round_trips() {
    let temp = setup_temp_dir();
    let iso_bytes = build_test_gamecube_iso(0x7000);
    let iso_path = temp.child("disc.iso");
    fs::write(iso_path.path(), &iso_bytes).expect("iso fixture");
    let wia_path = temp.child("disc.wia");

    assert_compress_extract_only_rejection("wia", "out.wia");
    write_wia_fixture_from_iso(iso_path.path(), wia_path.path());

    let out_dir = temp.child("extract");
    let extract_output = command_stdout(
        &[
            "extract",
            "--input",
            wia_path.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );

    let extract_events = parse_json_lines(&extract_output);
    assert_running_percent_event(&extract_events, "extract", "wia");
    let extract_json = extract_events.last().expect("extract terminal event");
    assert_eq!(extract_json["command"], "extract");
    assert_eq!(extract_json["family"], "container");
    assert_eq!(extract_json["format"], "wia");
    assert_eq!(extract_json["requested_threads"], 8);
    assert_eq!(extract_json["effective_threads"], 8);
    assert_eq!(extract_json["used_parallelism"], true);
    assert_eq!(extract_json["status"], "succeeded");
    assert_eq!(
        fs::read(out_dir.child("disc.iso").path()).expect("extracted iso"),
        iso_bytes
    );
}

#[test]
fn compress_nfs_rejects_extract_only_output() {
    assert_compress_extract_only_rejection("nfs", "out.nfs");
}

#[test]
fn compress_tgc_rejects_extract_only_output() {
    assert_compress_extract_only_rejection("tgc", "out.tgc");
}

#[test]
fn extract_nfs_invalid_source_emits_running_progress() {
    let temp = setup_temp_dir();
    fs::write(temp.child("disc.nfs").path(), b"not-a-real-nfs").expect("fixture");
    let out_dir = temp.child("extract");

    let output = command_stdout(
        &[
            "extract",
            "--input",
            temp.child("disc.nfs").path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let events = parse_json_lines(&output);
    assert_running_event(&events, "extract", "nfs");
    let json = events.last().expect("extract terminal event");
    assert_eq!(json["command"], "extract");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "nfs");
    assert_eq!(json["status"], "failed");
}

#[test]
fn extract_tgc_invalid_source_emits_running_progress() {
    let temp = setup_temp_dir();
    fs::write(temp.child("disc.tgc").path(), b"not-a-real-tgc").expect("fixture");
    let out_dir = temp.child("extract");

    let output = command_stdout(
        &[
            "extract",
            "--input",
            temp.child("disc.tgc").path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let events = parse_json_lines(&output);
    assert_running_event(&events, "extract", "tgc");
    let json = events.last().expect("extract terminal event");
    assert_eq!(json["command"], "extract");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "tgc");
    assert_eq!(json["status"], "failed");
}

#[test]
fn extract_xiso_invalid_source_emits_running_progress() {
    let temp = setup_temp_dir();
    fs::write(temp.child("disc.xiso").path(), b"not-a-real-xiso").expect("fixture");
    let out_dir = temp.child("extract");

    let output = command_stdout(
        &[
            "extract",
            "--input",
            temp.child("disc.xiso").path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    );

    let events = parse_json_lines(&output);
    assert_running_event(&events, "extract", "xiso");
    let json = events.last().expect("extract terminal event");
    assert_eq!(json["command"], "extract");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "xiso");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("is not an Xbox XDVDFS image")
    );
}

#[test]
fn compress_rejects_unregistered_output_format() {
    let temp = setup_temp_dir();
    let source = temp.child("source.bin");
    fs::write(source.path(), [0_u8; 16]).expect("fixture");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            source.path().to_str().expect("path"),
            "--format",
            "not-a-format",
            "--output",
            temp.child("out.bin").path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("requested output format is not registered")
    );
}

#[test]
fn compress_suggests_the_closest_output_format_for_a_typo() {
    let temp = setup_temp_dir();
    let source = temp.child("source.bin");
    fs::write(source.path(), [0_u8; 16]).expect("fixture");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            source.path().to_str().expect("path"),
            "--format",
            "cdh",
            "--output",
            temp.child("out.chd").path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("requested output format is not registered"));
    assert!(label.ends_with("; did you mean `chd`?"), "{label}");
}

#[test]
fn compress_without_format_infers_7z_from_output_extension() {
    let temp = setup_temp_dir();
    let source_path = temp.child("source.iso");
    let payload = (0..(256 * 1024))
        .map(|index| ((index * 17) % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(source_path.path(), payload).expect("fixture");
    let output_path = temp.child("out.7z");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            source_path.path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "7z");
    assert_eq!(json["status"], "succeeded");
    assert!(output_path.path().exists());
}

#[test]
fn compress_without_format_infers_zip_from_output_extension() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), b"payload").expect("fixture");
    let output_path = temp.child("out.zip");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["format"], "zip");
    assert_eq!(json["status"], "succeeded");
    assert!(output_path.path().exists());
}

#[test]
fn compress_without_format_infers_rvz_from_output_extension_for_iso_inputs() {
    let temp = setup_temp_dir();
    fs::write(
        temp.child("source.iso").path(),
        build_test_gamecube_iso(512 * 1024),
    )
    .expect("fixture");
    let output_path = temp.child("out.rvz");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.iso").path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "rvz");
    assert_eq!(json["status"], "succeeded");
    assert!(output_path.path().exists());
}

#[test]
fn compress_without_format_infers_rvz_from_output_extension_for_wbfs_inputs() {
    let temp = setup_temp_dir();
    let source_iso = temp.child("source.iso");
    fs::write(source_iso.path(), build_test_gamecube_iso(512 * 1024)).expect("fixture");
    let source_wbfs = temp.child("source.wbfs");
    write_wbfs_fixture_from_iso(source_iso.path(), source_wbfs.path());
    let output_path = temp.child("out.rvz");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            source_wbfs.path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "rvz");
    assert_eq!(json["status"], "succeeded");
    assert!(output_path.path().exists());
}

#[test]
fn compress_without_format_infers_rvz_from_output_extension_for_wia_inputs() {
    let temp = setup_temp_dir();
    let source_iso = temp.child("source.iso");
    fs::write(source_iso.path(), build_test_gamecube_iso(512 * 1024)).expect("fixture");
    let source_wia = temp.child("source.wia");
    write_wia_fixture_from_iso(source_iso.path(), source_wia.path());
    let output_path = temp.child("out.rvz");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            source_wia.path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "rvz");
    assert_eq!(json["status"], "succeeded");
    assert!(output_path.path().exists());
}

#[test]
fn compress_format_flag_overrides_mismatched_extension_with_warning() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), b"payload").expect("fixture");
    // Name the output `.zip` but force 7z: the flag wins and the misleading name is warned about.
    let output_path = temp.child("out.zip");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--format",
            "7z",
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["format"], "7z");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("warning"));
    assert!(label.contains("does not match"));
    // The output keeps the exact name the user requested.
    assert!(output_path.path().exists());
}

#[test]
fn compress_without_format_rejects_extensionless_output() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), b"payload").expect("fixture");
    let output_path = temp.child("out");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("output has no file extension")
    );
    assert!(!output_path.path().exists());
}

#[test]
fn compress_without_format_rejects_extract_only_output_extension() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), b"payload").expect("fixture");
    let output_path = temp.child("out.wia");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("extract-only")
    );
    assert!(!output_path.path().exists());
}

#[test]
fn compress_rejects_auto_format_keyword() {
    let temp = setup_temp_dir();
    fs::write(
        temp.child("source.iso").path(),
        build_test_gamecube_iso(512 * 1024),
    )
    .expect("fixture");
    let output_path = temp.child("out.rvz");

    // `auto` is no longer a supported format; it resolves to no registered handler.
    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.iso").path().to_str().expect("path"),
            "--format",
            "auto",
            "--output",
            output_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("requested output format is not registered")
    );
}

#[test]
fn compress_without_format_rejects_unsupported_output_extension() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source-a.bin").path(), b"a").expect("fixture");

    // `.auto` matches no registered container; with no --format this is an error.
    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source-a.bin").path().to_str().expect("path"),
            "--output",
            temp.child("out.auto").path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("is not a supported format"));
    assert!(label.contains("--format"));
}

#[test]
fn compress_rejects_wua_output_format() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), [1_u8; 64]).expect("fixture");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--format",
            "wua",
            "--output",
            temp.child("out.wua").path().to_str().expect("path"),
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "wua");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("requested output format is not registered")
    );
}

#[test]
fn compress_rejects_invalid_codec_level_value() {
    let temp = setup_temp_dir();
    temp.child("file.bin")
        .write_str("payload")
        .expect("fixture");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("file.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            temp.child("out.zip").path().to_str().expect("path"),
            "--codec",
            "deflate:fast",
            "--jsonl",
        ],
        2,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "compress");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "zip");
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("not a valid integer")
    );
}

#[test]
fn compress_accepts_global_level_profiles_for_creatable_archives() {
    let profiles = [
        "min",
        "very-low",
        "low",
        "medium",
        "high",
        "very-high",
        "max",
    ];
    for (format, codec, extension) in [("7z", "lzma2", "7z"), ("zip", "zstd", "zip")] {
        for profile in profiles {
            let temp = setup_temp_dir();
            fs::write(temp.child("payload.bin").path(), vec![0x41; 16 * 1024]).expect("fixture");
            let output_path = temp.child(format!("out-{profile}.{extension}"));

            let output = command_stdout(
                &[
                    "compress",
                    "--input",
                    temp.child("payload.bin").path().to_str().expect("path"),
                    "--format",
                    format,
                    "--output",
                    output_path.path().to_str().expect("path"),
                    "--codec",
                    codec,
                    "--level",
                    profile,
                    "--jsonl",
                ],
                0,
            );

            let json = parse_single_json_line(&output);
            assert_eq!(json["command"], "compress");
            assert_eq!(json["family"], "container");
            assert_eq!(json["format"], format);
            assert_eq!(json["status"], "succeeded");
            assert!(output_path.path().exists());
        }
    }
}

#[test]
fn compress_rejects_extract_only_stream_formats() {
    for (format, output_name) in [
        ("gz", "out.gz"),
        ("bz2", "out.bz2"),
        ("xz", "out.xz"),
        ("zst", "out.zst"),
        ("tar", "out.tar"),
        ("tar.gz", "out.tar.gz"),
        ("tar.bz2", "out.tar.bz2"),
        ("tar.xz", "out.tar.xz"),
        ("zipx", "out.zipx"),
    ] {
        assert_compress_extract_only_rejection(format, output_name);
    }
}

#[test]
fn compress_defaults_to_max_global_level_profile() {
    for (format, codec, extension) in [("7z", "lzma2", "7z"), ("zip", "zstd", "zip")] {
        let temp = setup_temp_dir();
        let payload = vec![0x5A; 64 * 1024];
        fs::write(temp.child("payload.bin").path(), &payload).expect("fixture");

        let default_output = temp.child(format!("default.{extension}"));
        command_stdout(
            &[
                "compress",
                "--input",
                temp.child("payload.bin").path().to_str().expect("path"),
                "--format",
                format,
                "--output",
                default_output.path().to_str().expect("path"),
                "--codec",
                codec,
                "--jsonl",
            ],
            0,
        );

        let explicit_output = temp.child(format!("explicit-max.{extension}"));
        command_stdout(
            &[
                "compress",
                "--input",
                temp.child("payload.bin").path().to_str().expect("path"),
                "--format",
                format,
                "--output",
                explicit_output.path().to_str().expect("path"),
                "--codec",
                codec,
                "--level",
                "max",
                "--jsonl",
            ],
            0,
        );

        assert_eq!(
            fs::read(default_output.path()).expect("default output"),
            fs::read(explicit_output.path()).expect("explicit output")
        );
    }
}

fn run_archive_round_trip(format: &str, archive_name: &str, codec: Option<&str>) {
    let temp = setup_temp_dir();
    let payload = (0..8192)
        .map(|index| ((index * 7) % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("source.bin").path(), &payload).expect("fixture");

    let archive = temp.child(archive_name);
    let mut compress = Command::cargo_bin("rom-weaver").expect("binary");
    compress
        .arg("compress")
        .arg("--input")
        .arg(temp.child("source.bin").path())
        .arg("--format")
        .arg(format)
        .arg("--output")
        .arg(archive.path());
    if let Some(codec) = codec {
        compress.arg("--codec").arg(codec);
    }
    compress.arg("--jsonl");
    let compress_output = compress.assert().code(0).get_output().stdout.clone();

    let compress_events = parse_json_lines(&compress_output);
    assert_running_event(&compress_events, "compress", format);
    let compress_json = compress_events.last().expect("compress terminal event");
    assert_eq!(compress_json["command"], "compress");
    assert_eq!(compress_json["family"], "container");
    assert_eq!(compress_json["format"], format);
    assert_eq!(compress_json["status"], "succeeded");

    let probe_output = command_stdout(
        &[
            "probe",
            "--input",
            archive.path().to_str().expect("path"),
            "--no-extract",
            "--jsonl",
        ],
        0,
    );
    let probe_json = parse_single_json_line(&probe_output);
    assert_eq!(probe_json["command"], "probe");
    assert_eq!(probe_json["family"], "container");
    assert_eq!(probe_json["format"], format);
    assert_eq!(probe_json["status"], "succeeded");

    let out_dir = temp.child("extract");
    let extract_output = command_stdout(
        &[
            "extract",
            "--input",
            archive.path().to_str().expect("path"),
            "--select",
            "source.bin",
            "--output",
            out_dir.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );

    let extract_events = parse_json_lines(&extract_output);
    assert_running_percent_event(&extract_events, "extract", format);
    let extract_json = extract_events.last().expect("extract terminal event");
    assert_eq!(extract_json["command"], "extract");
    assert_eq!(extract_json["family"], "container");
    assert_eq!(extract_json["format"], format);
    assert_eq!(extract_json["requested_threads"], 8);
    let effective_threads = extract_json["effective_threads"]
        .as_u64()
        .expect("effective_threads");
    assert!((1..=8).contains(&effective_threads));
    assert_eq!(extract_json["thread_mode"], "fixed");
    assert_eq!(extract_json["used_parallelism"], effective_threads > 1);
    assert_eq!(extract_json["status"], "succeeded");

    let extracted = fs::read(out_dir.child("source.bin").path()).expect("read extract");
    assert_eq!(extracted, payload);
}

#[test]
fn archive_container_formats_round_trip() {
    let cases = [
        ("zip", "sample.zip", None),
        ("zip", "sample-zstd.zip", Some("zstd")),
        ("7z", "sample.7z", Some("lzma2")),
    ];

    for (format, archive_name, codec) in cases {
        run_archive_round_trip(format, archive_name, codec);
    }
}

#[test]
fn zip_zstd_large_incompressible_payload_round_trips() {
    let temp = setup_temp_dir();
    let mut payload = Vec::with_capacity(8 * 1024 * 1024);
    let mut state = 0x0BAD_C0DE_u32;
    for _ in 0..(8 * 1024 * 1024) {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        payload.push((state & 0xff) as u8);
    }
    fs::write(temp.child("source.bin").path(), &payload).expect("fixture");

    let archive = temp.child("source.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--codec",
            "zstd",
            "--threads",
            "4",
            "--jsonl",
        ],
        0,
    );

    let out_dir = temp.child("extract");
    command_stdout(
        &[
            "extract",
            "--input",
            archive.path().to_str().expect("path"),
            "--select",
            "source.bin",
            "--output",
            out_dir.path().to_str().expect("path"),
            "--threads",
            "4",
            "--jsonl",
        ],
        0,
    );

    assert_eq!(
        fs::read(out_dir.child("source.bin").path()).expect("read extracted output"),
        payload
    );
}

#[test]
fn extract_zst_reports_parallel_decode_threads() {
    let temp = setup_temp_dir();
    let payload = (0..131_072)
        .map(|index| ((index * 17) % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("source.bin").path(), &payload).expect("fixture");
    let archive = temp.child("source.bin.zst");
    let compressed = zstd::bulk::compress(&payload, 3).expect("zstd fixture");
    fs::write(archive.path(), compressed).expect("write zst fixture");

    let out_dir = temp.child("extract");
    let output = command_stdout(
        &[
            "extract",
            "--input",
            archive.path().to_str().expect("path"),
            "--select",
            "source.bin",
            "--output",
            out_dir.path().to_str().expect("path"),
            "--threads",
            "8",
            "--jsonl",
        ],
        0,
    );

    let events = parse_json_lines(&output);
    // Stream extract emits indeterminate (percent-less) running progress: learning the total for a
    // percent would decompress the whole payload a second time (see stream.rs extract_with_libarchive).
    assert!(
        events.iter().any(|event| {
            event["command"] == "extract"
                && event["status"] == "running"
                && event["format"] == "zst"
                && event["stage"] == "extract"
        }),
        "expected extract (zst) to emit a running progress event"
    );
    let json = events.last().expect("extract terminal event");
    assert_eq!(json["command"], "extract");
    assert_eq!(json["family"], "container");
    assert_eq!(json["format"], "zst");
    assert_eq!(json["requested_threads"], 8);
    assert_eq!(json["effective_threads"], 8);
    assert_eq!(json["used_parallelism"], true);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read(out_dir.child("source.bin").path()).expect("extracted"),
        payload
    );
}

#[test]
fn zip_emits_incremental_running_progress_beyond_placeholders() {
    let temp = setup_temp_dir();
    let input_dir = temp.child("input");
    fs::create_dir_all(input_dir.path()).expect("input dir");
    for index in 0..3usize {
        let payload = vec![index as u8; 10_240 + (index * 2_048)];
        fs::write(input_dir.child(format!("file-{index}.bin")).path(), payload).expect("fixture");
    }

    let archive = temp.child("sample.zip");
    let compress_output = command_stdout(
        &[
            "compress",
            "--input",
            input_dir.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let compress_events = parse_json_lines(&compress_output);
    assert!(
        compress_events.iter().any(|event| {
            event["command"] == "compress"
                && event["status"] == "running"
                && event["format"] == "zip"
                && event["stage"] == "create"
                && event["label"] == "creating `zip`"
                && event["percent"]
                    .as_f64()
                    .map(|percent| percent > 0.0 && percent < 100.0)
                    .unwrap_or(false)
        }),
        "expected zip compress to emit running create progress between 0 and 100"
    );
    assert_no_compressed_write_progress(&compress_events, "zip");
    assert!(!compress_events.iter().any(|event| {
        event["command"] == "compress"
            && event["status"] == "running"
            && event["format"] == "zip"
            && event["stage"] == "create"
            && event["percent"].as_f64() == Some(100.0)
    }));

    let out_dir = temp.child("extract");
    let extract_output = command_stdout(
        &[
            "extract",
            "--input",
            archive.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let extract_events = parse_json_lines(&extract_output);
    assert_running_percent_event_in_range(&extract_events, "extract", "zip", 1.0, 95.0);
}

fn assert_no_running_hundred_percent(events: &[Value], format: &str) {
    assert!(
        !events.iter().any(|event| {
            event["command"] == "compress"
                && event["status"] == "running"
                && event["format"] == format
                && event["percent"].as_f64() == Some(100.0)
        }),
        "expected {format} compression to keep 100% for the terminal event"
    );
}

fn assert_no_finalizing_percent(events: &[Value], format: &str) {
    assert!(
        !events.iter().any(|event| {
            event["command"] == "compress"
                && event["status"] == "running"
                && event["format"] == format
                && event["label"] == format!("finalizing `{format}` archive")
                && event["percent"].as_f64().is_some()
        }),
        "expected {format} finalization progress to stay indeterminate"
    );
}

#[test]
fn seven_z_lzma2_threaded_single_chunk_emits_codec_progress() {
    let temp = setup_temp_dir();
    let input = temp.child("input.bin");
    let payload: Vec<u8> = (0..(2 * 1024 * 1024))
        .map(|offset| (offset % 251) as u8)
        .collect();
    fs::write(input.path(), &payload).expect("fixture");

    let archive = temp.child("sample.7z");
    let compress_output = command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--format",
            "7z",
            "--output",
            archive.path().to_str().expect("path"),
            "--codec",
            "lzma2:5",
            "--threads",
            "10",
            "--jsonl",
        ],
        0,
    );
    let compress_events = parse_json_lines(&compress_output);
    assert_no_compressed_write_progress(&compress_events, "7z");
    assert_no_finalizing_percent(&compress_events, "7z");
    assert_no_running_hundred_percent(&compress_events, "7z");
    assert!(!compress_events.iter().any(|event| {
        event["command"] == "compress"
            && event["status"] == "running"
            && event["format"] == "7z"
            && event["stage"] == "create"
            && event["label"] == "queueing input for `7z`"
    }));
    assert!(compress_events.iter().any(|event| {
        event["command"] == "compress"
            && event["status"] == "running"
            && event["format"] == "7z"
            && event["stage"] == "create"
            && event["label"] == "compressing `7z`"
            && event["percent"].as_f64() == Some(99.0)
    }));

    let out_dir = temp.child("threaded-extract");
    command_stdout(
        &[
            "extract",
            "--input",
            archive.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--threads",
            "1",
        ],
        0,
    );
    assert_eq!(
        fs::read(out_dir.path().join("input.bin")).expect("extracted input"),
        payload
    );
}

#[test]
fn seven_z_lzma2_single_thread_emits_running_codec_progress() {
    let temp = setup_temp_dir();
    let input_dir = temp.child("input");
    fs::create_dir_all(input_dir.path()).expect("input dir");
    for index in 0..3usize {
        let payload: Vec<u8> = (0..(2 * 1024 * 1024 + index * 1024))
            .map(|offset| ((offset + index) % 251) as u8)
            .collect();
        fs::write(input_dir.child(format!("file-{index}.bin")).path(), payload).expect("fixture");
    }

    let archive = temp.child("sample.7z");
    let compress_output = command_stdout(
        &[
            "compress",
            "--input",
            input_dir.path().to_str().expect("path"),
            "--format",
            "7z",
            "--output",
            archive.path().to_str().expect("path"),
            "--codec",
            "lzma2",
            "--threads",
            "1",
            "--level",
            "low",
            "--jsonl",
        ],
        0,
    );
    let compress_events = parse_json_lines(&compress_output);
    assert_no_compressed_write_progress(&compress_events, "7z");
    assert_no_finalizing_percent(&compress_events, "7z");
    assert_no_running_hundred_percent(&compress_events, "7z");
    let codec_progress_event_count = compress_events
        .iter()
        .filter(|event| {
            event["command"] == "compress"
                && event["status"] == "running"
                && event["format"] == "7z"
                && event["stage"] == "create"
                && event["label"] == "compressing `7z`"
                && event["percent"]
                    .as_f64()
                    .map(|percent| percent > 0.0 && percent < 100.0)
                    .unwrap_or(false)
        })
        .count();
    assert!(
        codec_progress_event_count >= 2,
        "expected single-thread 7z/lzma2 to emit repeated codec progress"
    );

    let out_dir = temp.child("extract");
    let extract_output = command_stdout(
        &[
            "extract",
            "--input",
            archive.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let extract_events = parse_json_lines(&extract_output);
    assert_running_percent_event_in_range(&extract_events, "extract", "7z", 1.0, 95.0);
}

#[test]
fn extract_recursively_handles_nested_containers() {
    let temp = setup_temp_dir();
    let payload = (0..24_576)
        .map(|index| (index % 197) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("disc.bin").path(), &payload).expect("fixture");

    let chd_path = temp.child("disc.chd");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("disc.bin").path().to_str().expect("path"),
            "--format",
            "chd",
            "--output",
            chd_path.path().to_str().expect("path"),
            "--codec",
            "zstd",
            "--jsonl",
        ],
        0,
    );

    let zip_path = temp.child("inner.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            chd_path.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            zip_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let seven_z_path = temp.child("outer.7z");
    command_stdout(
        &[
            "compress",
            "--input",
            zip_path.path().to_str().expect("path"),
            "--format",
            "7z",
            "--output",
            seven_z_path.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let out_dir = temp.child("extract");
    let extract_output = command_stdout(
        &[
            "extract",
            "--input",
            seven_z_path.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let extract_json = parse_single_json_line(&extract_output);
    assert_eq!(extract_json["command"], "extract");
    assert_eq!(extract_json["family"], "container");
    assert_eq!(extract_json["format"], "7z");
    assert_eq!(extract_json["status"], "succeeded");
    assert!(
        extract_json["label"]
            .as_str()
            .expect("label")
            .contains("recursively extracted 2 nested container(s)")
    );

    assert_eq!(
        fs::read(out_dir.child("inner/disc/disc.bin").path()).expect("nested extract payload"),
        payload
    );
}

#[test]
fn extract_nested_checksum_reports_only_leaf_with_step_events() {
    let temp = setup_temp_dir();
    let payload = b"leaf rom payload for nested checksum test".to_vec();
    fs::write(temp.child("leaf.bin").path(), &payload).expect("fixture");

    let inner_zip = temp.child("inner.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("leaf.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            inner_zip.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let outer_7z = temp.child("outer.7z");
    command_stdout(
        &[
            "compress",
            "--input",
            inner_zip.path().to_str().expect("path"),
            "--format",
            "7z",
            "--output",
            outer_7z.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let out_dir = temp.child("extract");
    let events = run_json_events(
        &[
            "extract",
            "--input",
            outer_7z.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--checksum",
            "sha1",
            "--jsonl",
        ],
        0,
    );

    // Terminal report carries only the bottom/leaf output, with its checksum - not the intermediate
    // `inner.zip` container we descended through.
    let json = events.last().expect("extract terminal event");
    assert_eq!(json["status"], "succeeded");
    let emitted = json["details"]["emitted_files"]
        .as_array()
        .expect("emitted_files array");
    let names = emitted
        .iter()
        .filter_map(|entry| entry["file_name"].as_str())
        .collect::<Vec<_>>();
    assert_eq!(names, vec!["leaf.bin"], "expected only the leaf output");
    let leaf = emitted_file_entry(json, "leaf.bin");
    assert_eq!(
        leaf["checksums"]["sha1"].as_str().map(str::len),
        Some(40),
        "leaf output should carry a sha1 digest"
    );

    // Each descended level emits a structured `extract-step` event; the deepest level reports the
    // leaf output, and the whole command still ends with exactly one terminal event.
    let step_events = events
        .iter()
        .filter(|event| event["stage"] == "extract-step")
        .collect::<Vec<_>>();
    assert!(
        step_events
            .iter()
            .any(|event| event["details"]["extract_step"]["depth"] == 0),
        "expected a depth-0 (input container) step event"
    );
    let leaf_step = step_events.iter().find(|event| {
        event["details"]["extract_step"]["status"] == "succeeded"
            && event["details"]["extract_step"]["outputs"]
                .as_array()
                .map(|outputs| {
                    outputs
                        .iter()
                        .any(|output| output["file_name"] == "leaf.bin")
                })
                .unwrap_or(false)
    });
    assert!(
        leaf_step.is_some(),
        "expected a succeeded step event reporting the leaf output"
    );
    // Every completed level reports its own extract time so the host can render a per-level time in
    // the extraction tree (the `running` step, which precedes the work, carries none).
    for event in &step_events {
        let step = &event["details"]["extract_step"];
        if step["status"] == "succeeded" {
            assert!(
                step["extract_time_ms"].is_u64(),
                "succeeded step events must carry a per-level extract_time_ms"
            );
        }
    }
    for event in &step_events {
        assert_eq!(
            event["status"], "running",
            "step events must stay live so they are not treated as the command terminal"
        );
    }
    let terminal_count = events
        .iter()
        .filter(|event| event["status"] == "succeeded" || event["status"] == "failed")
        .count();
    assert_eq!(
        terminal_count, 1,
        "exactly one terminal finish for the command"
    );
}

#[test]
fn extract_nested_scan_ignores_existing_output_archives() {
    let temp = setup_temp_dir();
    let out_dir = temp.child("extract");
    fs::create_dir_all(out_dir.path()).expect("extract dir");

    fs::write(temp.child("fresh.bin").path(), b"fresh payload").expect("fresh fixture");
    let fresh_archive = temp.child("fresh.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("fresh.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            fresh_archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    fs::write(temp.child("stale.bin").path(), b"stale payload").expect("stale fixture");
    let stale_archive = out_dir.child("stale.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("stale.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            stale_archive.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let extract_output = command_stdout(
        &[
            "extract",
            "--input",
            fresh_archive.path().to_str().expect("path"),
            "--output",
            out_dir.path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );

    let extract_json = parse_single_json_line(&extract_output);
    assert_eq!(extract_json["command"], "extract");
    assert_eq!(extract_json["status"], "succeeded");
    assert!(
        !extract_json["label"]
            .as_str()
            .expect("label")
            .contains("recursively extracted")
    );
    assert_eq!(
        fs::read(out_dir.child("fresh.bin").path()).expect("fresh extract"),
        b"fresh payload"
    );
    assert!(stale_archive.path().exists());
    assert!(!out_dir.child("stale/stale.bin").path().exists());
}

fn assert_running_event(events: &[Value], command: &str, format: &str) {
    assert!(
        events.iter().any(|event| {
            event["command"] == command && event["status"] == "running" && event["format"] == format
        }),
        "expected {command} ({format}) to emit running progress"
    );
}

#[test]
fn compress_format_alias_mismatch_warning_names_canonical_format() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), b"payload").expect("fixture");
    let output_path = temp.child("out.zip");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--format",
            "7zip",
            "--output",
            output_path.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    let warnings = json["warnings"].to_string();
    assert!(
        warnings.contains("does not match --format `7zip`; writing `7z`"),
        "{warnings}"
    );
}

#[test]
fn compress_rvz_rejects_non_disc_input_with_hint() {
    let temp = setup_temp_dir();
    fs::write(temp.child("source.bin").path(), vec![7_u8; 4096]).expect("fixture");
    let output_path = temp.child("out.rvz");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("source.bin").path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--json",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("is not a GameCube or Wii disc image"),
        "{label}"
    );
    assert!(
        label.contains("rvz create only supports GameCube and Wii disc images"),
        "{label}"
    );
    assert!(!label.contains("Unknown disc format"), "{label}");
    assert!(!label.contains("stream fallback failed"), "{label}");
    assert!(label.contains("`source.bin`"), "{label}");
}

#[test]
fn compress_rvz_names_what_a_non_disc_input_was_detected_as() {
    let temp = setup_temp_dir();
    let mut nes = b"NES\x1a\x01\x01\x00\x00".to_vec();
    nes.resize(40_000, 0);
    fs::write(temp.child("game.nes").path(), nes).expect("fixture");
    let output_path = temp.child("out.rvz");

    let output = command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.nes").path().to_str().expect("path"),
            "--output",
            output_path.path().to_str().expect("path"),
            "--json",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("`game.nes` is not a GameCube or Wii disc image (detected: Nintendo Entertainment System)"),
        "{label}"
    );
    assert!(!output_path.path().exists());
}

#[test]
fn compress_named_disc_outputs_round_trip() {
    for format in ["zip", "7z"] {
        let temp = setup_temp_dir();
        let cue = temp.child("cue/disc.cue");
        let track = temp.child("patched/disc.cue");
        let cue_bytes =
            b"FILE \"disc [change].bin\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n";
        fs::create_dir_all(cue.path().parent().expect("cue directory")).expect("cue directory");
        fs::create_dir_all(track.path().parent().expect("track directory"))
            .expect("track directory");
        fs::write(cue.path(), cue_bytes).expect("cue fixture");
        fs::write(track.path(), b"patched track").expect("track fixture");
        let archive = temp.child(format!("disc.{format}"));
        isolated_json_event(
            &temp,
            &[
                "compress",
                "--json",
                "-i",
                cue.path().to_str().expect("cue path"),
                "--entry-name",
                "disc [change].cue",
                "-i",
                track.path().to_str().expect("track path"),
                "--entry-name",
                "disc [change].bin",
                "-f",
                format,
                "-o",
                archive.path().to_str().expect("archive path"),
            ],
            0,
        );
        let extracted = temp.child("extracted");
        isolated_json_event(
            &temp,
            &[
                "extract",
                "--json",
                "-i",
                archive.path().to_str().expect("archive path"),
                "-o",
                extracted.path().to_str().expect("output path"),
            ],
            0,
        );
        assert_eq!(
            fs::read(extracted.child("disc [change].cue").path()).expect("extracted cue"),
            cue_bytes
        );
        assert_eq!(
            fs::read(extracted.child("disc [change].bin").path()).expect("extracted track"),
            b"patched track"
        );
    }
}

#[test]
fn compress_named_inputs_reject_invalid_names_and_formats() {
    let temp = setup_temp_dir();
    let source = temp.child("source.bin");
    source.write_str("payload").expect("fixture");
    for format in ["zip", "7z"] {
        for names in [vec!["../escape.bin"], vec!["one.bin", "two.bin"]] {
            let archive = temp.child(format!("invalid.{format}"));
            let mut args = vec![
                "compress",
                "--json",
                "-i",
                source.path().to_str().expect("source path"),
                "-f",
                format,
                "-o",
                archive.path().to_str().expect("archive path"),
            ];
            for name in names {
                args.extend(["--entry-name", name]);
            }
            isolated_json_event(&temp, &args, 1);
            assert!(!archive.path().exists());
        }
    }
    let archive = temp.child("invalid.chd");
    let terminal = isolated_json_event(
        &temp,
        &[
            "compress",
            "--json",
            "-i",
            source.path().to_str().expect("source path"),
            "-f",
            "chd",
            "--entry-name",
            "logical.bin",
            "-o",
            archive.path().to_str().expect("archive path"),
        ],
        1,
    );
    assert!(
        terminal["label"]
            .as_str()
            .expect("validation label")
            .contains("--entry-name requires"),
        "{terminal}"
    );
    assert!(!archive.path().exists());
}

#[test]
fn compress_rvz_typed_block_size_controls_header_and_roundtrips() {
    let temp = setup_temp_dir();
    let source = build_test_gamecube_iso(2 * 1024 * 1024);
    let input = temp.child("source.iso");
    fs::write(input.path(), &source).expect("fixture");
    for size in [32768_u32, 65536, 1048576] {
        let output = temp.child(format!("out-{size}.rvz"));
        let request = serde_json::from_value(serde_json::json!({
            "command": {"type": "compress", "args": {
                "input": [input.path()], "output": output.path(), "codec": ["zstd:1"],
                "rvz_block_size": size, "threads": 1
            }}
        }))
        .expect("typed request");
        assert_eq!(
            rom_weaver_app::run_request(request, false),
            std::process::ExitCode::SUCCESS
        );
        let bytes = fs::read(output.path()).expect("RVZ output");
        assert_eq!(
            u32::from_be_bytes(bytes[84..88].try_into().expect("chunk size")),
            size,
            "RVZ typed rvz_block_size request was ignored"
        );
        let mut disc =
            NodDiscReader::new(output.path(), &NodDiscOptions::default()).expect("open RVZ");
        let mut extracted = Vec::new();
        std::io::Read::read_to_end(&mut disc, &mut extracted).expect("extract RVZ");
        assert_eq!(extracted, source, "RVZ full extraction parity at {size}");
    }
}

#[test]
fn compress_rvz_block_size_rejects_invalid_or_wrong_format_before_output() {
    let temp = setup_temp_dir();
    let input = temp.child("source.iso");
    fs::write(input.path(), build_test_gamecube_iso(512 * 1024)).expect("fixture");
    for format in ["rvz", "zip"] {
        for size in [0_u32, 1, 65535, 65536, 1_u32 << 31] {
            if format == "rvz" && size == 65536 {
                continue;
            }
            for dry_run in [false, true] {
                let output = temp.child(format!("missing-{format}-{size}-{dry_run}/out.{format}"));
                let request = serde_json::from_value(serde_json::json!({
                    "command": {"type": "compress", "args": {
                        "input": [input.path()], "output": output.path(), "rvz_block_size": size, "threads": 1
                    }}, "dry_run": dry_run
                })).expect("typed request");
                assert_eq!(
                    rom_weaver_app::run_request(request, false),
                    std::process::ExitCode::from(2),
                    "must reject {size} with {format}, dry_run={dry_run}"
                );
                assert!(
                    !output.path().parent().expect("output parent").exists(),
                    "invalid request touched output parent"
                );
            }
        }
    }
    let output = temp.child("existing.rvz");
    fs::write(output.path(), b"keep existing output").expect("existing fixture");
    let request = serde_json::from_value(serde_json::json!({
        "command": {"type": "compress", "args": {
            "input": [input.path()], "output": output.path(), "rvz_block_size": 1, "force": true
        }}
    }))
    .expect("typed request");
    assert_eq!(
        rom_weaver_app::run_request(request, false),
        std::process::ExitCode::from(2)
    );
    assert_eq!(
        fs::read(output.path()).expect("existing output"),
        b"keep existing output"
    );
}

#[test]
fn compress_rvz_default_block_size_preserves_output_bytes() {
    let temp = setup_temp_dir();
    let input = temp.child("source.iso");
    fs::write(input.path(), build_test_gamecube_iso(512 * 1024)).expect("fixture");
    let mut outputs = Vec::new();
    for size in [None, Some(131072_u32)] {
        let output = temp.child(format!("default-{}.rvz", outputs.len()));
        let mut args = serde_json::json!({"input": [input.path()], "output": output.path(), "codec": ["zstd:1"], "threads": 1});
        if let Some(size) = size {
            args["rvz_block_size"] = serde_json::json!(size);
        }
        let request = serde_json::from_value(
            serde_json::json!({"command": {"type": "compress", "args": args}}),
        )
        .expect("typed request");
        assert_eq!(
            rom_weaver_app::run_request(request, false),
            std::process::ExitCode::SUCCESS
        );
        let bytes = fs::read(output.path()).expect("RVZ output");
        assert_eq!(
            u32::from_be_bytes(bytes[84..88].try_into().expect("chunk size")),
            131072
        );
        outputs.push(bytes);
    }
    assert_eq!(
        outputs[0], outputs[1],
        "omitted and explicit default must be byte identical"
    );
}

#[test]
fn compress_rvz_cli_block_size_controls_header() {
    let temp = setup_temp_dir();
    let input = temp.child("source.iso");
    let output = temp.child("output.rvz");
    fs::write(input.path(), build_test_gamecube_iso(512 * 1024)).expect("fixture");
    let stdout = command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--rvz-block-size",
            "65536",
            "--codec",
            "zstd:1",
            "--threads",
            "1",
            "--jsonl",
        ],
        0,
    );
    assert_eq!(parse_single_json_line(&stdout)["status"], "succeeded");
    let bytes = fs::read(output.path()).expect("RVZ output");
    assert_eq!(
        u32::from_be_bytes(bytes[84..88].try_into().expect("chunk size")),
        65536
    );
}

#[test]
fn compress_rvz_cli_block_size_rejects_invalid_and_wrong_format() {
    let temp = setup_temp_dir();
    let input = temp.child("source.iso");
    fs::write(input.path(), build_test_gamecube_iso(32768)).expect("fixture");
    for (format, size) in [
        ("rvz", "0"),
        ("rvz", "1"),
        ("rvz", "65535"),
        ("rvz", "2147483648"),
        ("rvz", "4294967296"),
        ("zip", "65536"),
    ] {
        let output = temp.child(format!("missing-{format}-{size}/out.{format}"));
        Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args([
                "compress",
                "--input",
                input.path().to_str().expect("path"),
                "--output",
                output.path().to_str().expect("path"),
                "--rvz-block-size",
                size,
            ])
            .assert()
            .failure();
        assert!(!output.path().parent().expect("parent").exists());
    }
}

#[test]
fn compress_rvz_block_size_dry_run_matches_created_size() {
    let temp = setup_temp_dir();
    let input = temp.child("source.iso");
    fs::write(input.path(), build_test_gamecube_iso(2 * 1024 * 1024)).expect("fixture");
    for size in ["32768", "1048576"] {
        let output = temp.child(format!("output-{size}.rvz"));
        let args = [
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--rvz-block-size",
            size,
            "--codec",
            "zstd:1",
            "--threads",
            "1",
            "--jsonl",
        ];
        let mut dry_args = args.to_vec();
        dry_args.push("--dry-run");
        let dry_stdout = command_stdout(&dry_args, 0);
        assert!(!output.path().exists());
        command_stdout(&args, 0);
        let estimate = parse_single_json_line(&dry_stdout)["details"]["estimated_output_bytes"]
            .as_u64()
            .expect("dry run byte estimate");
        assert_eq!(
            estimate,
            fs::metadata(output.path()).expect("output metadata").len(),
            "dry run must use block size {size}"
        );
    }
}

/// `compress --dry-run` runs the codec, level, and input-medium checks the real run runs, so a
/// request the real run rejects fails the same way (same label and exit code) instead of reporting
/// "would write".
#[test]
fn compress_dry_run_fails_exactly_where_the_real_run_fails() {
    let temp = setup_temp_dir();
    fs::write(temp.child("data.bin").path(), vec![7_u8; 8192]).expect("bin fixture");
    fs::write(
        temp.child("data.cue").path(),
        "FILE \"data.bin\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n",
    )
    .expect("cue fixture");
    fs::write(temp.child("gc.iso").path(), build_test_gamecube_iso(0x4000)).expect("gc fixture");
    fs::write(temp.child("dvd.iso").path(), vec![0_u8; 0x10000]).expect("dvd fixture");
    let mut three_ds = vec![7_u8; 8192];
    three_ds[0x100..0x104].copy_from_slice(b"NCSD");
    fs::write(temp.child("game.3ds").path(), three_ds).expect("3ds fixture");

    let cases: [(&str, &str, &[&str], i32); 13] = [
        ("data.cue", "chd", &["--codec", "deflate"], 2),
        ("gc.iso", "rvz", &["--codec", "zstd:-8"], 2),
        ("data.bin", "zip", &["--codec", "bogus"], 2),
        ("data.bin", "zip", &["--codec", "lzma2"], 2),
        ("data.bin", "zip", &["--codec", "zstd:99"], 2),
        ("data.bin", "7z", &["--codec", "bogus"], 2),
        ("data.bin", "7z", &["--codec", "lzma2:99"], 2),
        ("data.bin", "z3ds", &["--codec", "bogus"], 2),
        ("data.bin", "z3ds", &["--codec", "zstd:99"], 2),
        ("data.bin", "z3ds", &[], 1),
        ("dvd.iso", "rvz", &[], 1),
        ("data.bin", "rvz", &["--codec", "zstd"], 1),
        ("data.bin", "rvz", &["--rvz-block-size", "1000"], 2),
    ];
    for (index, (input, extension, extra, code)) in cases.iter().enumerate() {
        let run = |dry_run: bool| {
            let output = temp.child(format!("out-{index}-{dry_run}.{extension}"));
            let input_path = temp.child(input).path().to_str().expect("path").to_owned();
            let output_path = output.path().to_str().expect("path").to_owned();
            let mut args = vec!["compress", "--input", &input_path, "--output", &output_path];
            args.extend_from_slice(extra);
            if dry_run {
                args.push("--dry-run");
            }
            args.push("--json");
            let terminal = parse_single_json_line(&command_stdout(&args, *code));
            assert!(
                !output.path().exists(),
                "{input} -> {extension} wrote output"
            );
            terminal
        };
        let real = run(false);
        let dry = run(true);
        let context = format!("{input} -> {extension} {extra:?}");
        assert_eq!(real["status"], "failed", "{context}");
        assert_eq!(dry["status"], "failed", "{context}: dry run accepted it");
        assert_eq!(dry["label"], real["label"], "{context}");
    }

    for (input, extension, extra) in [
        ("data.cue", "chd", &["--codec", "zlib"][..]),
        ("data.bin", "zip", &["--codec", "deflate:6"][..]),
        ("data.bin", "7z", &["--codec", "lzma2:5"][..]),
        ("game.3ds", "z3ds", &["--codec", "zstd:3"][..]),
        ("gc.iso", "rvz", &["--codec", "zstd:-7"][..]),
    ] {
        let output = temp.child(format!("ok.{extension}"));
        let input_path = temp.child(input).path().to_str().expect("path").to_owned();
        let mut args = vec![
            "compress",
            "--input",
            &input_path,
            "--output",
            output.path().to_str().expect("path"),
        ];
        args.extend_from_slice(extra);
        args.extend(["--dry-run", "--json"]);
        let terminal = parse_single_json_line(&command_stdout(&args, 0));
        assert_eq!(terminal["status"], "succeeded", "{input} -> {extension}");
        assert!(!output.path().exists());
    }
}

/// A cancelled compress removes the directories it created for its output, like extract does,
/// and keeps the ones that already existed.
#[cfg(unix)]
#[test]
fn cancelled_compress_removes_the_output_directories_it_created() {
    use std::os::unix::process::CommandExt;
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    fs::write(input.path(), pseudo_random_bytes(32 * 1024 * 1024, 5)).expect("fixture");
    fs::create_dir(temp.path().join("existing")).expect("existing dir");
    let output = temp.path().join("existing/new1/new2/out.7z");
    let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin("rom-weaver"));
    command
        .current_dir(temp.path())
        .args(["compress", "--level", "max", "--input"])
        .arg(input.path())
        .arg("--output")
        .arg(&output)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // SAFETY: only async-signal-safe signal() runs between fork and exec.
    unsafe {
        command.pre_exec(|| {
            libc::signal(libc::SIGINT, libc::SIG_DFL);
            Ok(())
        });
    }
    let mut child = command.spawn().expect("spawn compress");
    // The output file appears once the run is past argument handling and has its signal handler.
    let deadline = Instant::now() + Duration::from_secs(60);
    while !output.exists() {
        assert!(
            Instant::now() < deadline,
            "compress never created its output"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
    unsafe { libc::kill(child.id() as i32, libc::SIGINT) };
    let status = child.wait().expect("wait");
    assert_eq!(status.code(), Some(130), "{status:?}");
    assert!(!output.exists(), "cancelled compress left its output");
    assert!(
        !temp.path().join("existing/new1").exists(),
        "cancelled compress left the directories it created"
    );
    assert!(
        temp.path().join("existing").is_dir(),
        "cancelled compress removed a directory that already existed"
    );
}

/// A destination name over the filesystem's 255-byte limit fails at the create.
/// The error must name the operation and the path rather than surface a bare
/// `File name too long`.
#[cfg(unix)]
#[test]
fn compress_create_failure_names_the_output_path_for_every_create_format() {
    let temp = setup_temp_dir();
    let input = temp.child("source.bin");
    // Z3DS create only accepts 3DS content, so the source carries the NCSD magic.
    let mut payload = vec![0u8; 0x200];
    payload[0x100..0x104].copy_from_slice(b"NCSD");
    fs::write(input.path(), &payload).expect("fixture");
    let long_stem = "a".repeat(300);
    for extension in ["zip", "7z", "z3ds"] {
        let destination = temp.path().join(format!("{long_stem}.{extension}"));
        let json = run_single_json_event(
            &[
                "compress",
                "--input",
                input.path().to_str().expect("path"),
                "--output",
                destination.to_str().expect("path"),
                "--json",
            ],
            1,
        );
        let message = json["error"]["message"].as_str().unwrap_or_default();
        assert!(
            message.contains(&format!("cannot create `{}`", destination.display())),
            "{extension}: the failure must name the create and the path: {message}"
        );
    }
}

/// Runs the CLI with every file capped at `limit` bytes, so a longer write fails the way it
/// does on a full disk.
#[cfg(target_os = "linux")]
fn output_with_file_size_limit(args: &[&str], limit: u64) -> std::process::Output {
    use std::os::unix::process::CommandExt;

    let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin!("rom-weaver"));
    command.args(args);
    // SAFETY: the closure runs in the forked child before exec and only calls signal and
    // setrlimit, which are async-signal-safe.
    unsafe {
        command.pre_exec(move || {
            libc::signal(libc::SIGXFSZ, libc::SIG_IGN);
            let limit = libc::rlimit {
                rlim_cur: limit,
                rlim_max: limit,
            };
            if libc::setrlimit(libc::RLIMIT_FSIZE, &limit) == 0 {
                Ok(())
            } else {
                Err(std::io::Error::last_os_error())
            }
        });
    }
    command.output().expect("run rom-weaver")
}

/// A create that runs out of disk leaves no broken file under the final name, and `--force`
/// keeps the file it was going to replace.
#[cfg(target_os = "linux")]
#[test]
fn a_full_disk_leaves_no_broken_output_under_the_final_name() {
    const LIMIT: u64 = 100_000;
    let temp = setup_temp_dir();
    let path = |name: &str| temp.child(name).path().to_str().expect("path").to_string();
    fs::write(path("a.bin"), pseudo_random_bytes(400_000, 1)).expect("original");
    fs::write(path("b.bin"), pseudo_random_bytes(400_000, 2)).expect("modified");
    let mut disc = build_test_gamecube_iso(1024 * 1024);
    let half = disc.len() / 2;
    let noise = pseudo_random_bytes(disc.len() - half, 5);
    disc[half..].copy_from_slice(&noise);
    fs::write(path("disc.iso"), disc).expect("disc");
    // Fits the limit until the archive adds its headers.
    let small = pseudo_random_bytes(LIMIT as usize - 20, 3);
    fs::write(path("small.bin"), &small).expect("small ROM");
    fs::write(path("small.ips"), b"PATCH\0\0\0\0\x01\xaaEOF").expect("IPS patch");
    let (a, b, disc) = (path("a.bin"), path("b.bin"), path("disc.iso"));
    let (small, ips) = (path("small.bin"), path("small.ips"));

    let mut cases: Vec<(&str, Vec<&str>)> = vec![
        ("out.zip", vec!["compress", "--input", &a]),
        ("out.7z", vec!["compress", "--input", &a]),
        ("out.rvz", vec!["compress", "--input", &disc]),
        ("convert.rvz", vec!["convert", "--input", &disc]),
    ];
    for name in ["p.gdiff", "p.apsgba", "p.bps"] {
        cases.push((
            name,
            vec!["patch", "create", "--original", &a, "--modified", &b],
        ));
    }
    for (name, args) in &cases {
        let output = path(name);
        for force in [false, true] {
            if force {
                fs::write(&output, b"original").expect("existing output");
            }
            let mut args = args.clone();
            args.extend(["--output", &output]);
            args.extend(force.then_some("--force"));
            let result = output_with_file_size_limit(&args, LIMIT);
            let stderr = String::from_utf8_lossy(&result.stderr);
            assert_eq!(result.status.code(), Some(1), "{name}: {stderr}");
            assert!(!stderr.contains(".rw-partial-"), "{name}: {stderr}");
            if force {
                let kept = fs::read(&output).expect("kept output");
                assert_eq!(kept.len(), 8, "{name} --force damaged the existing file");
                assert_eq!(kept, b"original", "{name}");
                fs::remove_file(&output).expect("remove kept output");
            } else {
                assert!(!Path::new(&output).exists(), "{name} was left: {stderr}");
            }
        }
    }

    let applied = path("applied.zip");
    let result = output_with_file_size_limit(
        &[
            "patch", "apply", "--input", &small, "--patch", &ips, "--output", &applied,
        ],
        LIMIT,
    );
    let stderr = String::from_utf8_lossy(&result.stderr);
    assert!(stderr.contains("compression failed"), "{stderr}");
    assert!(
        !Path::new(&applied).exists(),
        "applied.zip was left: {stderr}"
    );

    let weave = path("set.zip");
    let result = output_with_file_size_limit(
        &[
            "weave",
            "create",
            "--input",
            &small,
            "--patch",
            &ips,
            "--weave",
            &weave,
            "--output",
            &path("set.json"),
        ],
        LIMIT,
    );
    let stderr = String::from_utf8_lossy(&result.stderr);
    assert!(!result.status.success(), "{stderr}");
    assert!(!Path::new(&weave).exists(), "set.zip was left: {stderr}");
    assert_eq!(
        fs::read_dir(temp.path())
            .expect("list")
            .filter(|entry| {
                let name = entry.as_ref().expect("entry").file_name();
                name.to_string_lossy().starts_with(".rw-partial-")
            })
            .count(),
        0
    );
}

/// SOLID and DPS patches store their own file name, so building a replacement elsewhere first must
/// not change what is stored.
#[test]
fn a_forced_patch_create_stores_the_name_of_the_final_file() {
    let temp = setup_temp_dir();
    let path = |name: &str| temp.child(name).path().to_str().expect("path").to_string();
    fs::write(path("a.bin"), pseudo_random_bytes(4096, 1)).expect("original");
    fs::write(path("b.bin"), pseudo_random_bytes(4096, 2)).expect("modified");
    let (a, b) = (path("a.bin"), path("b.bin"));
    for name in ["my hack.solid", "my hack.dps"] {
        let output = path(name);
        let args = [
            "patch",
            "create",
            "--force",
            "--original",
            &a,
            "--modified",
            &b,
            "--output",
            &output,
        ];
        let fresh = isolated_json_event(&temp, &[&args[..], &["--json"]].concat(), 0);
        let expected = fs::read(&output).expect("new patch");
        assert!(
            expected.windows(7).any(|window| window == b"my hack"),
            "{name} stores its name"
        );
        fs::write(&output, b"old").expect("existing patch");

        let replaced = isolated_json_event(&temp, &[&args[..], &["--json"]].concat(), 0);

        assert_eq!(
            fs::read(&output).expect("replaced patch"),
            expected,
            "{name}"
        );
        assert_eq!(replaced["label"], fresh["label"]);
        assert_eq!(
            replaced["details"]["emitted_files"],
            fresh["details"]["emitted_files"]
        );
    }
}

/// A forced `patch create` over a file that a rename would change writes it in place: the hard
/// link, its mode, and the name that SOLID and DPS store all stay.
#[cfg(unix)]
#[test]
fn a_forced_patch_create_keeps_the_links_and_mode_of_the_old_patch() {
    use std::os::unix::fs::PermissionsExt;

    let temp = setup_temp_dir();
    let path = |name: &str| temp.child(name).path().to_str().expect("path").to_string();
    fs::write(path("a.bin"), pseudo_random_bytes(4096, 1)).expect("original");
    fs::write(path("b.bin"), pseudo_random_bytes(4096, 2)).expect("modified");
    let (a, b) = (path("a.bin"), path("b.bin"));
    fs::create_dir(path("links")).expect("links folder");
    for name in ["p.bps", "p.ips", "p.solid", "p.dps"] {
        let output = path(name);
        let args = [
            "patch",
            "create",
            "--force",
            "--original",
            &a,
            "--modified",
            &b,
            "--output",
            &output,
            "--json",
        ];
        isolated_json_event(&temp, &args, 0);
        let expected = fs::read(&output).expect("new patch");
        let link = path(&format!("links/{name}"));
        fs::write(&output, b"old").expect("existing patch");
        fs::set_permissions(&output, fs::Permissions::from_mode(0o600)).expect("private patch");
        fs::hard_link(&output, &link).expect("hard link");

        isolated_json_event(&temp, &args, 0);

        for file in [&output, &link] {
            assert_eq!(fs::read(file).expect("replaced patch"), expected, "{file}");
            let mode = fs::metadata(file).expect("metadata").permissions().mode();
            assert_eq!(mode & 0o777, 0o600, "{file}");
        }
    }
}

/// A forced `patch create` needs no temporary folder, so it works from a folder that takes no
/// new files. A file stands in for that folder, because root may write to a read-only one.
#[test]
fn a_forced_patch_create_works_where_no_temporary_folder_can_be_made() {
    let temp = setup_temp_dir();
    let path = |name: &str| temp.child(name).path().to_str().expect("path").to_string();
    fs::write(path("a.bin"), pseudo_random_bytes(4096, 1)).expect("original");
    fs::write(path("b.bin"), pseudo_random_bytes(4096, 2)).expect("modified");
    let (a, b) = (path("a.bin"), path("b.bin"));
    for name in ["p.bps", "p.ips", "p.gdiff", "p.ppf", "p.rup", "p.dps"] {
        let output = path(name);
        fs::write(&output, b"old").expect("existing patch");
        let args = [
            "patch",
            "create",
            "--force",
            "--original",
            &a,
            "--modified",
            &b,
            "--output",
            &output,
            "--json",
        ];

        command_stdout_with_env(&args, &[("PWD", &a)], 0);

        assert_ne!(fs::read(&output).expect("replaced patch"), b"old", "{name}");
    }
}
