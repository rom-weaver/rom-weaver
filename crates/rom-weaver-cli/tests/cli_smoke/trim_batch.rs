use super::shared::*;
use serde_json::json;

#[test]
fn trim_reports_percent_100_in_json() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.nds");
    let output = temp.child("sample.trim.nds");
    let rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
    fs::write(source.path(), &rom).expect("fixture");

    let trim_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_json_lines(&trim_output)
        .into_iter()
        .last()
        .expect("trim terminal event");
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["family"], "command");
    assert_eq!(terminal["format"], "nds");
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["percent"], 100.0);
}

#[test]
fn trim_nds_preserves_download_play_certificate_boundary() {
    let temp = setup_temp_dir();
    let source = temp.child("downloadplay.nds");
    let rom = build_test_nds_rom(0x00, 0x3200, 0x3200, 0x6000, true);
    fs::write(source.path(), &rom).expect("fixture");

    let trim_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&trim_output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["family"], "command");
    assert_eq!(terminal["format"], "nds");
    assert_eq!(terminal["status"], "succeeded");

    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("mode=ds"));
    assert!(label.contains("preserved_download_play_cert=true"));
    assert!(label.contains("trimmed_size=12936"));

    let trimmed_path = source.path().with_extension("trim.nds");
    let trimmed = fs::read(&trimmed_path).expect("trimmed output");
    assert_eq!(trimmed.len(), 0x3200 + 0x88);
    assert_eq!(&trimmed[..trimmed.len()], &rom[..trimmed.len()]);
}

#[test]
fn trim_dsi_uses_ntr_twl_size_boundary() {
    let temp = setup_temp_dir();
    let source = temp.child("enhanced.nds");
    let output = temp.child("enhanced.out.nds");
    let rom = build_test_nds_rom(0x02, 0x2800, 0x3A00, 0x7000, false);
    fs::write(source.path(), &rom).expect("fixture");

    let trim_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&trim_output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("mode=dsi"));
    assert!(label.contains("trimmed_size=14848"));
    assert!(label.contains("preserved_download_play_cert=false"));

    let trimmed = fs::read(output.path()).expect("trimmed output");
    assert_eq!(trimmed.len(), 0x3A00);
    assert_eq!(&trimmed[..], &rom[..0x3A00]);
}

fn assert_trim_fixture_parity_and_determinism(
    fixture_base: &str,
    expected_mode: &str,
    expected_trimmed_size: usize,
    expected_download_play_cert: bool,
) {
    let temp = setup_temp_dir();
    let source = temp.child(format!("{fixture_base}.input.nds"));
    let output_a = temp.child(format!("{fixture_base}.trim-a.nds"));
    let output_b = temp.child(format!("{fixture_base}.trim-b.nds"));

    let source_fixture = trim_fixture_path(&format!("{fixture_base}.input.nds"));
    let expected_fixture = trim_fixture_path(&format!("{fixture_base}.expected.trim.nds"));
    fs::copy(&source_fixture, source.path()).expect("copy input fixture");
    let expected = fs::read(expected_fixture).expect("expected trimmed fixture");

    let first_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            output_a.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let first_terminal = parse_single_json_line(&first_output);
    assert_eq!(first_terminal["command"], "trim");
    assert_eq!(first_terminal["family"], "command");
    assert_eq!(first_terminal["format"], "nds");
    assert_eq!(first_terminal["status"], "succeeded");

    let first_label = first_terminal["label"].as_str().expect("label");
    assert!(first_label.contains(&format!("mode={expected_mode}")));
    assert!(first_label.contains(&format!("trimmed_size={expected_trimmed_size}")));
    assert!(first_label.contains(&format!(
        "preserved_download_play_cert={expected_download_play_cert}"
    )));

    let first_trimmed = fs::read(output_a.path()).expect("first trimmed output");
    assert_eq!(first_trimmed, expected);

    let second_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            output_b.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let second_terminal = parse_single_json_line(&second_output);
    assert_eq!(second_terminal["command"], "trim");
    assert_eq!(second_terminal["family"], "command");
    assert_eq!(second_terminal["format"], "nds");
    assert_eq!(second_terminal["status"], "succeeded");

    let second_trimmed = fs::read(output_b.path()).expect("second trimmed output");
    assert_eq!(second_trimmed, expected);
    assert_eq!(first_trimmed, second_trimmed);
}

#[test]
fn trim_nds_fixture_matches_expected_output_deterministically() {
    assert_trim_fixture_parity_and_determinism("nds-downloadplay", "ds", 0x3200 + 0x88, true);
}

#[test]
fn trim_dsi_fixture_matches_expected_output_deterministically() {
    assert_trim_fixture_parity_and_determinism("dsi-ntr-twl", "dsi", 0x3A00, false);
}

#[test]
fn trim_rejects_invalid_header_crc() {
    let temp = setup_temp_dir();
    let source = temp.child("bad.nds");
    let mut rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
    rom[0x15E] ^= 0x01;
    fs::write(source.path(), &rom).expect("fixture");

    let trim_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ],
        1,
    );

    let terminal = parse_single_json_line(&trim_output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["family"], "command");
    assert_eq!(terminal["format"], "nds");
    assert_eq!(terminal["status"], "failed");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("header CRC mismatch")
    );
}

#[test]
fn trim_supports_batch_inputs_with_custom_extension() {
    let temp = setup_temp_dir();
    let source_a = temp.child("a.nds");
    let source_b = temp.child("b.nds");
    fs::write(
        source_a.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("fixture");
    fs::write(
        source_b.path(),
        build_test_nds_rom(0x00, 0x3200, 0x3200, 0x5800, true),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source_a.path().to_str().expect("path"),
            "--input",
            source_b.path().to_str().expect("path"),
            "--extension",
            "tokyo.nds",
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("processed=2"));
    assert!(label.contains("trimmed=2"));

    let trimmed_a = source_a.path().with_extension("tokyo.nds");
    let trimmed_b = source_b.path().with_extension("tokyo.nds");
    assert_eq!(fs::read(trimmed_a).expect("trimmed a").len(), 0x3000);
    assert_eq!(fs::read(trimmed_b).expect("trimmed b").len(), 0x3200 + 0x88);
}

#[test]
fn trim_recursively_scans_directories_by_default() {
    let temp = setup_temp_dir();
    let root = temp.child("input");
    fs::create_dir_all(root.child("nested").path()).expect("mkdir");

    let top_level = root.child("top.nds");
    let nested = root.child("nested/deep.nds");
    fs::write(
        top_level.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("fixture");
    fs::write(
        nested.path(),
        build_test_nds_rom(0x00, 0x3200, 0x3200, 0x6000, true),
    )
    .expect("fixture");
    fs::write(root.child("readme.txt").path(), b"ignore me").expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            root.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("processed=2"));
    assert!(label.contains("skipped_unsupported=1"));
    assert!(top_level.path().with_extension("trim.nds").exists());
    assert!(nested.path().with_extension("trim.nds").exists());
}

#[test]
fn trim_on_a_directory_names_the_file_it_chose() {
    let temp = setup_temp_dir();
    let root = temp.child("input");
    fs::create_dir_all(root.path()).expect("mkdir");
    let rom = root.child("top.nds");
    fs::write(
        rom.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("fixture");
    let root_s = root.path().to_str().expect("path");

    let quiet = command_output_with_env(&["trim", "--input", root_s], &[], 0);
    assert_eq!(
        String::from_utf8_lossy(&quiet.stdout).trim_end(),
        expected_event_path(&rom.path().with_extension("trim.nds")).as_str()
    );
    assert!(rom.path().with_extension("trim.nds").exists());

    fs::remove_file(rom.path().with_extension("trim.nds")).expect("remove first output");
    let verbose = command_output_with_env(&["trim", "--input", root_s, "-v"], &[], 0);
    let streams = format!(
        "{}{}",
        String::from_utf8_lossy(&verbose.stdout),
        String::from_utf8_lossy(&verbose.stderr)
    );
    assert!(streams.contains("top.trim.nds"), "{streams}");
}

#[test]
fn trim_no_recursive_only_processes_top_level() {
    let temp = setup_temp_dir();
    let root = temp.child("input");
    fs::create_dir_all(root.child("nested").path()).expect("mkdir");

    let top_level = root.child("top.nds");
    let nested = root.child("nested/deep.nds");
    fs::write(
        top_level.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("fixture");
    fs::write(
        nested.path(),
        build_test_nds_rom(0x00, 0x3200, 0x3200, 0x6000, true),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            root.path().to_str().expect("path"),
            "--no-recursive",
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("processed=1"));
    assert!(top_level.path().with_extension("trim.nds").exists());
    assert!(!nested.path().with_extension("trim.nds").exists());
}

#[test]
fn trim_dry_run_does_not_write_outputs() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.nds");
    fs::write(
        source.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("trim simulation complete")
    );
    assert!(!source.path().with_extension("trim.nds").exists());
}

#[test]
fn trim_dry_run_does_not_create_output_directory() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.nds");
    let original = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
    fs::write(source.path(), &original).expect("fixture");
    let destination = temp.child("missing/output.nds");
    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            destination.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );
    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["status"], "succeeded");
    assert!(!temp.child("missing").path().exists());
    assert_eq!(fs::read(source.path()).expect("source"), original);
}

#[test]
fn trim_simulate_alias_does_not_write_outputs() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.nds");
    fs::write(
        source.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("trim simulation complete")
    );
    assert!(!source.path().with_extension("trim.nds").exists());
}

#[test]
fn trim_xiso_simulate_does_not_write_outputs() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    let source = temp.child("disc.xiso");
    write_xiso_fixture_from_directory(source_tree.path(), source.path());
    let mut source_file = File::options()
        .read(true)
        .write(true)
        .open(source.path())
        .expect("open xiso");
    source_file
        .seek(std::io::SeekFrom::End(0))
        .expect("seek xiso end");
    source_file
        .write_all(&vec![0_u8; 64 * 2048])
        .expect("append xiso padding");
    source_file.flush().expect("flush xiso padding");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("trim simulation complete"));
    assert!(label.contains("mode=xiso"));
    assert!(!source.path().with_extension("trim.xiso").exists());
}

#[test]
fn trim_short_inplace_flag_trims_source_file() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.nds");
    let rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, true);
    fs::write(source.path(), &rom).expect("fixture");
    let original_len = fs::metadata(source.path()).expect("metadata").len();

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--in-place",
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("output=")
    );
    let trimmed_len = fs::metadata(source.path()).expect("trimmed metadata").len();
    assert!(trimmed_len < original_len);
    assert_eq!(trimmed_len, 0x3000 + 0x88);
}

#[test]
fn trim_gba_uses_zero_padding_boundary() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.gba");
    fs::write(source.path(), build_test_padded_rom(0x3456, 0x4000, 0x00)).expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("mode=gba"));
    assert!(label.contains("trimmed_size=13398"));

    let trimmed = source.path().with_extension("trim.gba");
    assert_eq!(fs::read(trimmed).expect("trimmed gba").len(), 0x3456);
}

#[test]
fn trim_gba_detects_ff_padding_boundary() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.gba");
    // Real GBA carts pad with 0xFF; trim must auto-detect and remove it just like 0x00 padding.
    fs::write(source.path(), build_test_padded_rom(0x3456, 0x4000, 0xFF)).expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("mode=gba"));
    assert!(label.contains("trimmed_size=13398"));

    let trimmed = source.path().with_extension("trim.gba");
    assert_eq!(fs::read(trimmed).expect("trimmed gba").len(), 0x3456);
}

#[test]
fn trim_3ds_uses_ff_padding_boundary() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.3ds");
    let mut rom = build_test_padded_rom(0x4567, 0x8000, 0xFF);
    rom[0x100..0x104].copy_from_slice(b"NCCH");
    rom[0x104..0x108].copy_from_slice(&0x22_u32.to_le_bytes());
    rom[0x18E] = 0;
    fs::write(source.path(), rom).expect("fixture");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("mode=3ds"));
    assert!(label.contains("trimmed_size=17767"));

    let trimmed = source.path().with_extension("trim.3ds");
    assert_eq!(fs::read(trimmed).expect("trimmed 3ds").len(), 0x4567);
}

#[test]
fn trim_xiso_rebuilds_and_warns_irreversible() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    let source = temp.child("source.iso");
    write_xiso_fixture_from_directory(source_tree.path(), source.path());

    let mut source_file = File::options()
        .append(true)
        .open(source.path())
        .expect("open xiso");
    source_file
        .write_all(&vec![0_u8; 64 * 1024])
        .expect("append trailing padding");
    source_file.flush().expect("flush xiso padding");
    drop(source_file);

    let original_len = fs::metadata(source.path()).expect("source metadata").len();
    let output = temp.child("trimmed.xiso");

    let trim_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&trim_output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["family"], "command");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("mode=xiso"));
    assert_eq!(terminal["details"]["output_format"], "xiso");
    assert!(label.contains("revert_supported=false"));
    assert!(label.contains(
        "warning=trimmed xiso output cannot be reverted to original padding; keep backup"
    ));

    let trimmed_len = fs::metadata(output.path()).expect("trimmed metadata").len();
    assert!(trimmed_len < original_len);

    let output_file = File::open(output.path()).expect("trimmed xiso output");
    let output_reader = std::io::BufReader::new(output_file);
    let mut output_image = XdvdfsOffsetWrapper::new(output_reader).expect("offset wrapper");
    let volume =
        rom_weaver_containers::xdvdfs::read::read_volume(&mut output_image).expect("xdvdfs volume");
    let root_entries = volume
        .root_table
        .walk_dirent_tree(&mut output_image)
        .expect("root entry tree");
    let names = root_entries
        .into_iter()
        .map(|entry| {
            entry
                .name_str::<std::io::Error>()
                .expect("entry name")
                .into_owned()
        })
        .collect::<Vec<_>>();
    assert!(
        names
            .iter()
            .any(|name| name.eq_ignore_ascii_case("default.xbe"))
    );
}

/// Runs `compress` on an XDVDFS image with an `.xiso` output and checks that it wrote the XISO.
fn assert_compress_writes_an_xiso(extra_args: &[&str]) {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    let source = temp.child("source.iso");
    write_xiso_fixture_from_directory(source_tree.path(), source.path());
    let output = temp.child("out.xiso");

    let mut args = vec![
        "compress",
        "--input",
        source.path().to_str().expect("path"),
        "--output",
        output.path().to_str().expect("path"),
        "--json",
    ];
    args.extend_from_slice(extra_args);
    let terminal = parse_single_json_line(&command_stdout(&args, 0));

    assert_eq!(terminal["command"], "compress", "{terminal}");
    assert_eq!(terminal["format"], "xiso", "{terminal}");
    assert_eq!(terminal["status"], "succeeded", "{terminal}");
    let written = fs::read(output.path()).expect("xiso output");
    assert_eq!(&written[32 * 2048..][..20], b"MICROSOFT*XBOX*MEDIA");
}

#[test]
fn compress_to_xiso_from_xdvdfs_input_writes_it_with_yes() {
    assert_compress_writes_an_xiso(&["--yes"]);
}

#[test]
fn compress_to_xiso_from_xdvdfs_input_writes_it_without_yes() {
    assert_compress_writes_an_xiso(&[]);
}

#[test]
fn compress_to_xiso_from_a_missing_or_non_xdvdfs_input_keeps_the_normal_error() {
    let temp = setup_temp_dir();
    let fake = temp.child("fake.xiso");
    fs::write(fake.path(), b"not an xdvdfs image").expect("fake xiso");
    for source in [temp.child("missing.xiso"), fake] {
        let output = temp.child("out.xiso");
        let stdout = command_stdout(
            &[
                "compress",
                "--input",
                source.path().to_str().expect("path"),
                "--output",
                output.path().to_str().expect("path"),
                "--json",
            ],
            1,
        );
        let text = parse_single_json_line(&stdout).to_string();
        assert!(!text.contains("already an XDVDFS image"), "{text}");
        assert!(!output.path().exists());
    }
}

#[test]
fn trim_xiso_revert_is_rejected() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    let source = temp.child("source.iso");
    write_xiso_fixture_from_directory(source_tree.path(), source.path());

    let trim_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--revert",
            "--json",
        ],
        1,
    );

    let terminal = parse_single_json_line(&trim_output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["family"], "command");
    assert_eq!(terminal["status"], "failed");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("xiso trim revert is not supported")
    );
}

/// The failure label a single rejected trim input reports: its path, then the engine's message.
fn rejected_trim_label(source: &Path, message: &str) -> String {
    format!("{}: validation failed: {message}", source.display())
}

/// One of each GameCube/Wii disc form trim used to convert to RVZ: a raw `.iso`, a `.gcm` copy of
/// it, a `.wbfs`, and an `.rvz` made by `compress`.
fn write_gamecube_wii_trim_fixtures(temp: &TempDir) -> Vec<std::path::PathBuf> {
    let iso = temp.child("disc.iso");
    fs::write(iso.path(), build_test_gamecube_iso(0x4000)).expect("iso fixture");
    let gcm = temp.child("disc.gcm");
    fs::copy(iso.path(), gcm.path()).expect("gcm fixture");
    let wbfs = temp.child("disc.wbfs");
    write_wbfs_fixture_from_iso(iso.path(), wbfs.path());
    let rvz = temp.child("disc.rvz");
    command_stdout(
        &[
            "compress",
            "--input",
            iso.path().to_str().expect("path"),
            "--output",
            rvz.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    vec![
        iso.path().to_path_buf(),
        gcm.path().to_path_buf(),
        wbfs.path().to_path_buf(),
        rvz.path().to_path_buf(),
    ]
}

#[test]
fn trim_rejects_gamecube_wii_discs_and_points_to_compress() {
    let temp = setup_temp_dir();
    for source in write_gamecube_wii_trim_fixtures(&temp) {
        for extra in [&["--dry-run"][..], &["--revert"][..], &[][..]] {
            let mut args = vec!["trim", "--input", source.to_str().expect("path"), "--json"];
            args.extend_from_slice(extra);
            let terminal = parse_single_json_line(&command_stdout(&args, 1));
            assert_eq!(terminal["command"], "trim", "{}", source.display());
            assert_eq!(terminal["status"], "failed", "{}", source.display());
            assert_eq!(
                terminal["label"],
                format!(
                    "validation failed: `{}` is a GameCube/Wii disc, which trim does not support; use `rom-weaver compress` to convert it to RVZ [trim.unsupported_disc]",
                    source.display()
                ),
                "{extra:?}"
            );
        }
        // Nothing is written next to the source, whatever the extension.
        let siblings = fs::read_dir(source.parent().expect("parent"))
            .expect("read dir")
            .count();
        assert_eq!(
            siblings,
            4,
            "{} must not create an output",
            source.display()
        );
    }
}

#[test]
fn trim_batch_skips_gamecube_wii_discs_as_unsupported() {
    let temp = setup_temp_dir();
    let folder = temp.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    let nds = folder.child("game.nds");
    fs::write(
        nds.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let discs = write_gamecube_wii_trim_fixtures(&temp);
    for disc in &discs {
        fs::copy(disc, folder.path().join(disc.file_name().expect("name"))).expect("copy disc");
    }

    let terminal = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            folder.path().to_str().expect("path"),
            "--json",
        ],
        0,
    ));
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["details"]["processed"], 1);
    assert_eq!(terminal["details"]["skipped_unsupported"], 4);
    assert_eq!(terminal["details"]["skipped_gamecube_wii"], 4);
    let warnings = terminal["details"]["warnings"].to_string();
    assert!(
        warnings.contains("4 GameCube/Wii disc(s) were not trimmed")
            && warnings.contains(COMPRESS_HINT),
        "{warnings}"
    );
    assert!(folder.child("game.trim.nds").path().exists());
    for disc in &discs {
        let name = disc.file_name().expect("name").to_string_lossy();
        let stem = name.rsplit_once('.').expect("extension").0;
        for output in ["trim.rvz", "trim.iso", "trim.gcm", "trim.wbfs"] {
            assert!(
                !folder.child(format!("{stem}.{output}")).path().exists(),
                "{name} must not produce {output}"
            );
        }
    }
}

#[test]
fn trim_batch_of_only_gamecube_wii_discs_reports_them_unsupported() {
    let temp = setup_temp_dir();
    let discs = write_gamecube_wii_trim_fixtures(&temp);
    let mut args = vec!["trim", "--json"];
    for disc in &discs {
        args.push("--input");
        args.push(disc.to_str().expect("path"));
    }
    let terminal = parse_single_json_line(&command_stdout(&args, 0));
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["details"]["processed"], 0);
    assert_eq!(terminal["details"]["skipped_unsupported"], 4);
}

const COMPRESS_HINT: &str = "use `rom-weaver compress` to convert";

/// A small GameCube disc written as RVZ and then packed into `archive` (a `.zip` or `.7z`),
/// leaving only the archive on disk next to `temp`'s other files.
fn write_gamecube_disc_archive(temp: &TempDir, name: &str) -> std::path::PathBuf {
    let iso = temp.child(format!("{name}.iso"));
    fs::write(iso.path(), build_test_gamecube_iso(0x4000)).expect("iso fixture");
    let rvz = temp.child(format!("{name}.rvz"));
    command_stdout(
        &[
            "compress",
            "--input",
            iso.path().to_str().expect("path"),
            "--output",
            rvz.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let archive = temp.child(name);
    command_stdout(
        &[
            "compress",
            "--input",
            rvz.path().to_str().expect("path"),
            "--format",
            if name.ends_with(".7z") { "7z" } else { "zip" },
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    fs::remove_file(iso.path()).expect("remove iso");
    fs::remove_file(rvz.path()).expect("remove rvz");
    archive.path().to_path_buf()
}

#[test]
fn trim_batch_never_extracts_gamecube_wii_discs_inside_archives() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let archive = write_gamecube_disc_archive(&staging, "kururin.zip");
    let folder = temp.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    fs::copy(&archive, folder.path().join("kururin.zip")).expect("copy archive");
    fs::write(
        folder.child("game.nds").path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");

    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            folder.path().to_str().expect("path"),
            "--json",
        ],
        &[],
        0,
    );
    let terminal = parse_single_json_line(&output.stdout);
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["details"]["processed"], 1);
    assert_eq!(terminal["details"]["skipped_unsupported"], 1);
    assert_eq!(terminal["details"]["skipped_gamecube_wii"], 1);
    let warnings = terminal["details"]["warnings"].to_string();
    assert!(
        warnings.contains("GameCube/Wii disc") && warnings.contains(COMPRESS_HINT),
        "{warnings}"
    );
    assert!(folder.child("game.trim.nds").path().exists());

    // The zip is listed to look inside, but the disc it holds is never written to temp space.
    let extractions = trim_extraction_lines(&output.stderr);
    assert!(
        extractions.is_empty(),
        "the zip holds no trim input to extract: {extractions:#?}"
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        !stderr.contains("\"format\":\"rvz\""),
        "the disc must not be decoded by the rvz handler"
    );
}

#[test]
fn trim_rejects_a_lone_archive_that_holds_only_gamecube_wii_discs() {
    let temp = setup_temp_dir();
    for name in ["Kururin Squash! (Japan).zip", "Kururin Squash! (Japan).7z"] {
        let archive = write_gamecube_disc_archive(&temp, name);
        for extra in [&["--dry-run"][..], &[][..]] {
            let mut args = vec!["trim", "--input", archive.to_str().expect("path"), "--json"];
            args.extend_from_slice(extra);
            let terminal = parse_single_json_line(&command_stdout(&args, 1));
            assert_eq!(terminal["status"], "failed", "{name}");
            assert_eq!(
                terminal["label"],
                format!(
                    "validation failed: `{}` holds a GameCube/Wii disc, which trim does not support; {COMPRESS_HINT} it to RVZ [trim.unsupported_disc]",
                    archive.display()
                ),
                "{name} {extra:?}"
            );
        }
        // Nothing is written beside the archive.
        let siblings = fs::read_dir(temp.path()).expect("read dir").count();
        assert_eq!(siblings, 1 + usize::from(name.ends_with(".7z")));
    }
}

/// Pack `inputs` into a new archive at `archive` with `compress` (zip or 7z by its extension).
fn pack_archive(archive: &std::path::Path, inputs: &[&std::path::Path]) {
    let mut args = vec!["compress"];
    for input in inputs {
        args.extend(["--input", input.to_str().expect("path")]);
    }
    let is_7z = archive
        .extension()
        .is_some_and(|extension| extension == "7z");
    args.extend([
        "--format",
        if is_7z { "7z" } else { "zip" },
        "--output",
        archive.to_str().expect("path"),
        "--json",
    ]);
    command_stdout(&args, 0);
}

/// The `--log-level trace` stderr lines where trim extracts an archive to temp space.
fn trim_extraction_lines(stderr: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(stderr)
        .lines()
        .filter(|line| {
            line.contains("extracting archive for trim")
                || line.contains("extracting full archive contents for in-place trim repack")
        })
        .map(str::to_string)
        .collect()
}

#[test]
fn trim_classifies_gamecube_wii_discs_in_archives_without_extracting_them() {
    let staging = setup_temp_dir();
    let iso = staging.child("disc.iso");
    fs::write(iso.path(), build_test_gamecube_iso(0x4000)).expect("iso fixture");
    let wbfs = staging.child("disc.wbfs");
    write_wbfs_fixture_from_iso(iso.path(), wbfs.path());
    let rvz = staging.child("disc.rvz");
    command_stdout(
        &[
            "compress",
            "--input",
            iso.path().to_str().expect("path"),
            "--output",
            rvz.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    // A raw `.iso` is recognized from its header; the other forms by name.
    for disc in [rvz.path(), wbfs.path(), iso.path()] {
        for archive_extension in ["zip", "7z"] {
            let temp = setup_temp_dir();
            let archive = temp.child(format!("Kururin Squash! (Japan).{archive_extension}"));
            pack_archive(archive.path(), &[disc]);
            for extra in [&["--dry-run"][..], &[][..], &["--in-place", "--yes"][..]] {
                let mut args = vec![
                    "--log-level",
                    "trace",
                    "trim",
                    "--input",
                    archive.path().to_str().expect("path"),
                    "--json",
                ];
                args.extend_from_slice(extra);
                let output = command_output_with_env(&args, &[], 1);
                let terminal = parse_single_json_line(&output.stdout);
                let case = format!("{} in {archive_extension} {extra:?}", disc.display());
                assert_eq!(
                    terminal["label"],
                    format!(
                        "validation failed: `{}` holds a GameCube/Wii disc, which trim does not support; {COMPRESS_HINT} it to RVZ [trim.unsupported_disc]",
                        archive.path().display()
                    ),
                    "{case}"
                );
                let extractions = trim_extraction_lines(&output.stderr);
                assert!(
                    extractions.is_empty(),
                    "{case}: the disc must not be extracted: {extractions:#?}"
                );
            }
        }
    }
}

#[test]
fn trim_skips_a_disc_inside_an_archive_folder() {
    let staging = setup_temp_dir();
    let folder = staging.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    fs::write(
        folder.child("game.nds").path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let iso = staging.child("disc.iso");
    fs::write(iso.path(), build_test_gamecube_iso(0x4000)).expect("iso fixture");
    command_stdout(
        &[
            "compress",
            "--input",
            iso.path().to_str().expect("path"),
            "--output",
            folder.child("disc.rvz").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    for archive_extension in ["zip", "7z"] {
        let temp = setup_temp_dir();
        let archive = temp.child(format!("roms.{archive_extension}"));
        pack_archive(archive.path(), &[folder.path()]);
        let output = command_output_with_env(
            &[
                "--log-level",
                "trace",
                "trim",
                "--input",
                archive.path().to_str().expect("path"),
                "--json",
            ],
            &[],
            0,
        );
        let terminal = parse_single_json_line(&output.stdout);
        assert_eq!(terminal["details"]["processed"], 1, "{archive_extension}");
        assert_eq!(
            terminal["details"]["skipped_gamecube_wii"], 1,
            "{archive_extension}"
        );
        let extractions = trim_extraction_lines(&output.stderr);
        assert_eq!(
            extractions.len(),
            1,
            "{archive_extension}: {extractions:#?}"
        );
        assert!(
            extractions[0].contains("\"selections\":1"),
            "{archive_extension}: only the ROM may be selected: {}",
            extractions[0]
        );
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(
            !stderr.contains("trim skipped a GameCube/Wii disc inside an archive"),
            "{archive_extension}: the disc must be skipped before extraction"
        );
    }
}

/// Writes a small GameCube disc as `name` in `dir`.
fn write_gamecube_iso(dir: &TempDir, name: &str) -> std::path::PathBuf {
    let iso = dir.child(name);
    fs::write(iso.path(), build_test_gamecube_iso(0x4000)).expect("iso fixture");
    iso.path().to_path_buf()
}

#[test]
fn trim_no_filter_opens_members_with_unknown_names() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let rom = staging.child("game.nds");
    fs::write(
        rom.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let inner = staging.child("inner.zip");
    pack_archive(inner.path(), &[rom.path()]);
    let bundle = staging.child("bundle.dat");
    fs::rename(inner.path(), bundle.path()).expect("rename inner archive");
    let archive = temp.child("pack.zip");
    pack_archive(archive.path(), &[bundle.path()]);
    let archive_path = archive.path().to_str().expect("path");

    // By default a member with an unknown name is not a trim input.
    let filtered = parse_single_json_line(&command_stdout(
        &["trim", "--input", archive_path, "--dry-run", "--json"],
        1,
    ));
    assert_eq!(
        filtered["error_code"], "trim.unsupported_input",
        "{filtered}"
    );
    // `--no-filter` opens it and finds the ROM by content.
    let unfiltered = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            archive_path,
            "--no-filter",
            "--dry-run",
            "--json",
        ],
        0,
    ));
    assert_eq!(unfiltered["details"]["processed"], 1, "{unfiltered}");
}

#[test]
fn trim_reads_the_header_of_a_compressed_disc_without_extracting_it() {
    let temp = setup_temp_dir();
    let iso = write_gamecube_iso(&temp, "disc.iso");
    let gz = temp.child("disc.iso.gz");
    let mut encoder = GzEncoder::new(
        fs::File::create(gz.path()).expect("create gz"),
        DeflateCompression::default(),
    );
    encoder
        .write_all(&fs::read(&iso).expect("read iso"))
        .expect("write gz");
    encoder.finish().expect("finish gz");
    fs::remove_file(&iso).expect("remove iso");
    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            gz.path().to_str().expect("path"),
            "--json",
        ],
        &[],
        1,
    );
    let terminal = parse_single_json_line(&output.stdout);
    assert_eq!(
        terminal["label"],
        format!(
            "validation failed: `{}` holds a GameCube/Wii disc, which trim does not support; {COMPRESS_HINT} it to RVZ [trim.unsupported_disc]",
            gz.path().display()
        )
    );
    let extractions = trim_extraction_lines(&output.stderr);
    assert!(extractions.is_empty(), "{extractions:#?}");
    assert!(
        !String::from_utf8_lossy(&output.stderr).contains("\"stream probe\""),
        "the disc header MUST settle the input before the stream is decoded in full"
    );
}

#[test]
fn probe_reports_the_members_trim_would_extract() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let rom = staging.child("game.nds");
    fs::write(
        rom.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let iso = write_gamecube_iso(&staging, "disc.iso");
    let probe = |archive: &std::path::Path| {
        let output = command_output_with_env(
            &[
                "--log-level",
                "trace",
                "probe",
                "--input",
                archive.to_str().expect("path"),
                "--trim-members",
                "--json",
            ],
            &[],
            0,
        );
        assert!(
            !String::from_utf8_lossy(&output.stderr).contains("extract start"),
            "probe MUST NOT extract"
        );
        parse_single_json_line(&output.stdout)["details"]["trim_members"].clone()
    };

    let discs = temp.child("discs.7z");
    pack_archive(discs.path(), &[&iso]);
    assert_eq!(
        probe(discs.path()),
        serde_json::json!({"extract": [], "gamecube_wii_discs": 1})
    );
    let mixed = temp.child("mixed.zip");
    pack_archive(mixed.path(), &[rom.path(), &iso]);
    // The ROM settles the answer, so the disc's header is never read.
    assert_eq!(
        probe(mixed.path()),
        serde_json::json!({"extract": ["game.nds"], "gamecube_wii_discs": 0})
    );
    // Reading stops at the first `.iso` that is not a GameCube/Wii disc.
    let plain = staging.child("a-plain.iso");
    fs::write(plain.path(), vec![0_u8; 0x4000]).expect("plain iso");
    let later = write_gamecube_iso(&staging, "b-disc.iso");
    let first_extract = temp.child("first-extract.7z");
    pack_archive(first_extract.path(), &[plain.path(), &later]);
    assert_eq!(
        probe(first_extract.path()),
        serde_json::json!({"extract": ["a-plain.iso"], "gamecube_wii_discs": 0})
    );
    // A lone ROM would be extracted and probed by default; `--trim-members` reports the archive.
    let single = temp.child("single.zip");
    pack_archive(single.path(), &[rom.path()]);
    assert_eq!(
        probe(single.path()),
        serde_json::json!({"extract": ["game.nds"], "gamecube_wii_discs": 0})
    );
}

#[test]
fn trim_reads_every_disc_header_in_a_solid_block() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let first = write_gamecube_iso(&staging, "a-disc.iso");
    // Compresses to almost nothing, but reaching the second disc decodes all 72 MiB.
    let filler = staging.child("b-filler.bin");
    fs::write(filler.path(), vec![0_u8; 72 * 1024 * 1024]).expect("filler");
    let second = write_gamecube_iso(&staging, "c-disc.iso");
    let archive = temp.child("solid.7z");
    pack_archive(archive.path(), &[&first, filler.path(), &second]);
    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        &[],
        1,
    );
    let extractions = trim_extraction_lines(&output.stderr);
    assert!(extractions.is_empty(), "{extractions:#?}");
    let terminal = parse_single_json_line(&output.stdout);
    assert!(
        terminal["label"]
            .as_str()
            .is_some_and(|label| label.contains("holds GameCube/Wii discs")),
        "{terminal}"
    );
}

#[test]
fn trim_extracts_only_the_rom_from_an_archive_beside_a_disc() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let rom = staging.child("game.nds");
    fs::write(
        rom.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let iso = staging.child("disc.iso");
    fs::write(iso.path(), build_test_gamecube_iso(0x4000)).expect("iso fixture");
    let rvz = staging.child("disc.rvz");
    command_stdout(
        &[
            "compress",
            "--input",
            iso.path().to_str().expect("path"),
            "--output",
            rvz.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let archive = temp.child("mixed.7z");
    pack_archive(archive.path(), &[rom.path(), rvz.path(), iso.path()]);

    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        &[],
        0,
    );
    let terminal = parse_single_json_line(&output.stdout);
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["details"]["processed"], 1);
    assert_eq!(terminal["details"]["skipped_gamecube_wii"], 2);
    assert!(temp.child("game.trim.nds").path().exists());

    let extractions = trim_extraction_lines(&output.stderr);
    assert_eq!(extractions.len(), 1, "{extractions:#?}");
    assert!(
        extractions[0].contains("\"selections\":1"),
        "only the ROM may be selected: {}",
        extractions[0]
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        !stderr.contains("trim skipped a GameCube/Wii disc inside an archive"),
        "the discs must be skipped before extraction"
    );
    assert!(
        !stderr.contains("\"format\":\"rvz\""),
        "the disc must not be decoded by the rvz handler"
    );
}

#[test]
fn trim_batch_of_only_gamecube_wii_discs_points_to_compress() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let folder = temp.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    for disc in write_gamecube_wii_trim_fixtures(&staging) {
        fs::copy(&disc, folder.path().join(disc.file_name().expect("name"))).expect("copy disc");
    }
    let archive = write_gamecube_disc_archive(&staging, "inside.zip");
    fs::copy(&archive, folder.path().join("inside.zip")).expect("copy archive");

    let args = [
        "trim",
        "--input",
        folder.path().to_str().expect("path"),
        "--json",
    ];
    let terminal = parse_single_json_line(&command_stdout(&args, 0));
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["details"]["processed"], 0);
    assert_eq!(terminal["details"]["skipped_unsupported"], 5);
    assert_eq!(terminal["details"]["skipped_gamecube_wii"], 5);
    assert_eq!(
        terminal["label"],
        "no trim-eligible inputs found; skipped_unsupported=5; GameCube/Wii discs are not trimmed (skipped_gamecube_wii=5); use `rom-weaver compress` to convert them to RVZ"
    );

    // The human summary carries the same hint.
    let human =
        String::from_utf8_lossy(&command_output_with_env(&args[..3], &[], 0).stderr).into_owned();
    assert!(
        human.contains("GameCube/Wii discs are not trimmed")
            && human.contains("rom-weaver compress"),
        "{human}"
    );
}

#[test]
fn trim_batch_without_gamecube_wii_discs_reports_no_disc_note() {
    let temp = setup_temp_dir();
    let folder = temp.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    fs::write(folder.child("notes.txt").path(), b"not a rom").expect("text fixture");

    let terminal = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            folder.path().to_str().expect("path"),
            "--json",
        ],
        0,
    ));
    assert_eq!(
        terminal["label"],
        "no trim-eligible inputs found; skipped_unsupported=1"
    );
    assert!(terminal["details"].get("skipped_gamecube_wii").is_none());
}

#[test]
fn trim_revert_restores_gba_to_next_power_of_two() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.gba");
    fs::write(source.path(), build_test_padded_rom(0x3456, 0x4000, 0x00)).expect("fixture");

    let trim_output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let trim_terminal = parse_single_json_line(&trim_output);
    assert_eq!(trim_terminal["status"], "succeeded");

    let trimmed = source.path().with_extension("trim.gba");
    assert_eq!(fs::read(&trimmed).expect("trimmed gba").len(), 0x3456);

    let revert_output = command_stdout(
        &[
            "trim",
            "--input",
            trimmed.to_str().expect("path"),
            "--revert",
            "--json",
        ],
        0,
    );

    let revert_terminal = parse_single_json_line(&revert_output);
    assert_eq!(revert_terminal["command"], "trim");
    assert_eq!(revert_terminal["status"], "succeeded");
    assert!(
        revert_terminal["label"]
            .as_str()
            .expect("label")
            .contains("reverted_size=16384")
    );
    assert!(
        revert_terminal["label"]
            .as_str()
            .expect("label")
            .contains("mode=gba")
    );

    let reverted = trimmed.with_extension("untrim.gba");
    assert_eq!(fs::read(reverted).expect("reverted gba").len(), 0x4000);
}

#[test]
fn trim_and_revert_accept_a_cci_cart_image() {
    // Z3DS cart images extract as `.cci`, so a trimmed `.z3ds` must trim and restore under that name.
    let temp = setup_temp_dir();
    let source = temp.child("sample.cci");
    let mut rom = build_test_padded_rom(0x4567, 0x8000, 0xFF);
    rom[0x100..0x104].copy_from_slice(b"NCCH");
    rom[0x104..0x108].copy_from_slice(&0x22_u32.to_le_bytes());
    rom[0x18E] = 0;
    fs::write(source.path(), &rom).expect("fixture");

    let trimmed = temp.child("sample.trim.cci");
    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            trimmed.path().to_str().expect("path"),
            "--revert-marker",
            "--json",
        ],
        0,
    );
    assert_eq!(
        fs::read(trimmed.path()).expect("trimmed cci").len(),
        0x4567 + 12
    );

    let restored = temp.child("sample.restored.cci");
    command_stdout(
        &[
            "trim",
            "--input",
            trimmed.path().to_str().expect("path"),
            "--output",
            restored.path().to_str().expect("path"),
            "--revert",
            "--json",
        ],
        0,
    );
    assert_eq!(fs::read(restored.path()).expect("restored cci"), rom);
}

#[test]
fn trim_revert_restores_an_ncsd_cart_image_to_its_declared_card_size() {
    // The NCSD header declares a 48 KiB card, which is not the next power of two (32 KiB) above
    // the 0x4567 bytes of data, so only the header can rebuild the original without a marker.
    let temp = setup_temp_dir();
    let source = temp.child("cart.3ds");
    let mut rom = build_test_padded_rom(0x4567, 0xC000, 0xFF);
    rom[0x100..0x104].copy_from_slice(b"NCSD");
    rom[0x104..0x108].copy_from_slice(&0x60_u32.to_le_bytes());
    rom[0x108..0x200].fill(0);
    rom[0x400..0x600].fill(0);
    rom[0x120..0x124].copy_from_slice(&2_u32.to_le_bytes());
    rom[0x124..0x128].copy_from_slice(&0x20_u32.to_le_bytes());
    rom[0x500..0x504].copy_from_slice(b"NCCH");
    rom[0x504..0x508].copy_from_slice(&0x20_u32.to_le_bytes());
    fs::write(source.path(), &rom).expect("fixture");

    let trimmed = temp.child("cart.trim.3ds");
    let restored = temp.child("cart.restored.3ds");
    for (input, output, extra) in [
        (source.path(), trimmed.path(), None),
        (trimmed.path(), restored.path(), Some("--revert")),
    ] {
        let mut args = vec![
            "trim",
            "--input",
            input.to_str().expect("path"),
            "--output",
            output.to_str().expect("path"),
            "--json",
        ];
        args.extend(extra);
        command_stdout(&args, 0);
    }
    assert_eq!(fs::read(trimmed.path()).expect("trimmed").len(), 0x4567);
    assert_eq!(fs::read(restored.path()).expect("restored"), rom);
}

#[test]
fn trim_revert_restores_3ds_to_next_power_of_two() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.3ds");
    let mut rom = build_test_padded_rom(0x4567, 0x8000, 0xFF);
    rom[0x100..0x104].copy_from_slice(b"NCCH");
    rom[0x104..0x108].copy_from_slice(&0x22_u32.to_le_bytes());
    rom[0x18E] = 0;
    fs::write(source.path(), rom).expect("fixture");

    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let trimmed = source.path().with_extension("trim.3ds");
    assert_eq!(fs::read(&trimmed).expect("trimmed 3ds").len(), 0x4567);

    let revert_output = command_stdout(
        &[
            "trim",
            "--input",
            trimmed.to_str().expect("path"),
            "--untrim",
            "--json",
        ],
        0,
    );

    let revert_terminal = parse_single_json_line(&revert_output);
    assert_eq!(revert_terminal["command"], "trim");
    assert_eq!(revert_terminal["status"], "succeeded");
    assert!(
        revert_terminal["label"]
            .as_str()
            .expect("label")
            .contains("reverted_size=32768")
    );
    assert!(
        revert_terminal["label"]
            .as_str()
            .expect("label")
            .contains("mode=3ds")
    );

    let reverted = trimmed.with_extension("untrim.3ds");
    assert_eq!(fs::read(reverted).expect("reverted 3ds").len(), 0x8000);
}

#[test]
fn trim_revert_restores_nds_to_power_of_two() {
    let temp = setup_temp_dir();
    let source = temp.child("sample.nds");
    let rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x8000, false);
    fs::write(source.path(), &rom).expect("fixture");

    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--in-place",
            "--json",
        ],
        0,
    );

    assert_eq!(fs::read(source.path()).expect("trimmed nds").len(), 0x3000);

    let output = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--revert",
            "--in-place",
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("mode=ds")
    );
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("reverted_size=16384")
    );
    assert_eq!(fs::read(source.path()).expect("reverted nds").len(), 0x4000);
}

#[test]
fn trim_of_a_lone_unsupported_file_fails_with_a_coded_error() {
    let temp = setup_temp_dir();
    let source = temp.child("notes.txt");
    fs::write(source.path(), b"not an nds file").expect("fixture");
    let output = temp.child("out.txt");
    let source_arg = source.path().to_str().expect("path");

    for extra in [
        &[][..],
        &["--dry-run"][..],
        &["--output", output.path().to_str().expect("path")][..],
        &["--no-extract"][..],
    ] {
        let mut args = vec!["trim", "--input", source_arg, "--json"];
        args.extend_from_slice(extra);
        let terminal = parse_single_json_line(&command_stdout(&args, 1));
        assert_eq!(terminal["command"], "trim", "{extra:?}");
        assert_eq!(terminal["status"], "failed", "{extra:?}");
        assert_eq!(
            terminal["label"],
            format!(
                "validation failed: no trim-eligible inputs found in `{}`; run `rom-weaver trim --help` for the supported ROM formats [trim.unsupported_input]",
                source.path().display()
            ),
            "{extra:?}"
        );
    }
    assert!(!output.path().exists());
    assert_eq!(fs::read(source.path()).expect("source"), b"not an nds file");
}

#[cfg(unix)]
#[test]
fn trim_of_a_lone_non_regular_file_fails_with_a_coded_error() {
    let terminal = parse_single_json_line(&command_stdout(
        &["trim", "--input", "/dev/null", "--json"],
        1,
    ));
    assert_eq!(terminal["status"], "failed");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .ends_with("[trim.unsupported_input]"),
        "{terminal}"
    );
}

#[test]
fn trim_skips_non_nds_inputs_in_a_folder_and_in_a_batch() {
    let temp = setup_temp_dir();
    let folder = temp.child("roms");
    fs::create_dir_all(folder.path()).expect("folder");
    let notes = folder.path().join("notes.txt");
    fs::write(&notes, b"not an nds file").expect("fixture");
    let other = temp.child("other.txt");
    fs::write(other.path(), b"also not an nds file").expect("fixture");

    for (inputs, skipped) in [
        (vec![folder.path()], 1),
        (vec![notes.as_path(), other.path()], 2),
    ] {
        let mut args = vec!["trim", "--json"];
        for input in &inputs {
            args.push("--input");
            args.push(input.to_str().expect("path"));
        }
        let output = command_stdout(&args, 0);

        let terminal = parse_single_json_line(&output);
        assert_eq!(terminal["command"], "trim");
        assert_eq!(terminal["status"], "succeeded");
        assert_eq!(terminal["details"]["processed"], 0);
        assert_eq!(terminal["details"]["trimmed"], 0);
        assert_eq!(terminal["details"]["already_target"], 0);
        assert_eq!(terminal["details"]["skipped_unsupported"], skipped);
        assert!(
            terminal["label"]
                .as_str()
                .expect("label")
                .contains(&format!(
                    "no trim-eligible inputs found; skipped_unsupported={skipped}"
                ))
        );
    }
}

#[test]
fn trim_extracts_rom_from_zip_and_writes_side_by_side() {
    let temp = setup_temp_dir();
    let rom_path = temp.child("game.nds");
    let archive = temp.child("game.zip");
    let rom = build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false);
    fs::write(rom_path.path(), &rom).expect("fixture");

    command_stdout(
        &[
            "compress",
            "--input",
            rom_path.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
        ],
        0,
    );

    // Drop the loose ROM so the archive is the only trim input.
    fs::remove_file(rom_path.path()).expect("remove loose rom");

    let output = command_stdout(
        &[
            "trim",
            "--input",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["command"], "trim");
    assert_eq!(terminal["status"], "succeeded");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.contains("processed=1"));
    assert!(label.contains("skipped_unsupported=0"));
    assert!(label.contains("mode=ds"));

    // Side-by-side output lands next to the archive using the payload stem.
    let side_by_side = temp.child("game.trim.nds");
    let trimmed = fs::read(side_by_side.path()).expect("trimmed side-by-side output");
    assert_eq!(trimmed.len(), 0x2000);
    assert_eq!(&trimmed[..], &rom[..0x2000]);
    // The archive itself is left in place.
    assert!(archive.path().exists());
}

#[test]
fn trim_in_place_archive_with_sidecar_fails_without_tty() {
    let temp = setup_temp_dir();
    let rom_path = temp.child("game.nds");
    let note = temp.child("readme.txt");
    let archive = temp.child("game.zip");
    let rom = build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false);
    fs::write(rom_path.path(), &rom).expect("fixture");
    fs::write(note.path(), b"keep me").expect("fixture");

    command_stdout(
        &[
            "compress",
            "--input",
            rom_path.path().to_str().expect("path"),
            "--input",
            note.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
        ],
        0,
    );

    let before = fs::read(archive.path()).expect("archive bytes");

    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "trim",
            "--in-place",
            "--input",
            archive.path().to_str().expect("path"),
            "--json",
        ])
        .assert()
        .failure()
        .get_output()
        .stdout
        .clone();

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["status"], "failed");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("refusing to repack")
    );
    // Non-interactive repack must not touch the archive.
    assert_eq!(fs::read(archive.path()).expect("archive bytes"), before);
}

/// Every file inside `archive`, by path and bytes, including the ones extract skips by default.
fn archive_files(archive: &Path, scratch: &Path) -> std::collections::BTreeMap<PathBuf, Vec<u8>> {
    command_stdout(
        &[
            "extract",
            "--input",
            archive.to_str().expect("path"),
            "--output",
            scratch.to_str().expect("path"),
            "--no-nested-extract",
            "--no-ignore",
        ],
        0,
    );
    let mut files = std::collections::BTreeMap::new();
    let mut directories = vec![scratch.to_path_buf()];
    while let Some(directory) = directories.pop() {
        for entry in fs::read_dir(&directory).expect("extracted directory") {
            let path = entry.expect("extracted entry").path();
            if path.is_dir() {
                directories.push(path);
            } else {
                let name = path.strip_prefix(scratch).expect("relative path");
                files.insert(name.to_path_buf(), fs::read(&path).expect("extracted file"));
            }
        }
    }
    files
}

#[test]
fn trim_in_place_keeps_every_other_file_in_the_archive() {
    let temp = setup_temp_dir();
    let rom_path = temp.child("game.nds");
    let rom = build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false);
    fs::write(rom_path.path(), &rom).expect("rom");
    let docs = temp.child("docs");
    let notes = pseudo_random_bytes(5000, 0x7E57);
    fs::create_dir_all(docs.child("deep").path()).expect("nested directory");
    fs::write(docs.child("readme.txt").path(), b"keep me").expect("readme");
    fs::write(docs.child("deep/notes.bin").path(), &notes).expect("notes");
    fs::write(docs.child("empty.txt").path(), b"").expect("empty file");

    for format in ["zip", "7z"] {
        let archive = temp.child(format!("game.{format}"));
        command_stdout(
            &[
                "compress",
                "--input",
                rom_path.path().to_str().expect("path"),
                "--input",
                docs.path().to_str().expect("path"),
                "--output",
                archive.path().to_str().expect("path"),
            ],
            0,
        );
        let before = fs::read(archive.path()).expect("archive");
        for (flag, writes) in [("--dry-run", false), ("--yes", true)] {
            let report = run_single_json_event(
                &[
                    "trim",
                    "--in-place",
                    flag,
                    "--input",
                    archive.path().to_str().expect("path"),
                    "--json",
                ],
                0,
            );
            assert_eq!(report["status"], "succeeded", "{format} {flag}");
            assert_eq!(
                fs::read(archive.path()).expect("archive") != before,
                writes,
                "{format} {flag}"
            );
        }

        let files = archive_files(archive.path(), temp.child(format!("out-{format}")).path());
        let expected = std::collections::BTreeMap::from([
            (PathBuf::from("game.nds"), rom[..0x2000].to_vec()),
            (PathBuf::from("docs/readme.txt"), b"keep me".to_vec()),
            (PathBuf::from("docs/deep/notes.bin"), notes.clone()),
            (PathBuf::from("docs/empty.txt"), Vec::new()),
        ]);
        assert!(
            files == expected,
            "{format}: expected {:?}, got {:?}",
            expected.keys(),
            files.keys()
        );
        let leftovers = fs::read_dir(temp.path())
            .expect("temp directory")
            .map(|entry| {
                entry
                    .expect("entry")
                    .file_name()
                    .into_string()
                    .expect("name")
            })
            .filter(|name| name.contains("rwtrim"))
            .collect::<Vec<_>>();
        assert!(leftovers.is_empty(), "{format}: {leftovers:?}");
    }
}

#[test]
fn trim_in_place_rom_only_archive_repacks() {
    let temp = setup_temp_dir();
    let rom_path = temp.child("game.nds");
    let archive = temp.child("game.zip");
    let extract_dir = temp.child("out");
    let rom = build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false);
    fs::write(rom_path.path(), &rom).expect("fixture");

    command_stdout(
        &[
            "compress",
            "--input",
            rom_path.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
        ],
        0,
    );
    fs::remove_file(rom_path.path()).expect("remove loose rom");

    let output = command_stdout(
        &[
            "trim",
            "--in-place",
            "--input",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let terminal = parse_single_json_line(&output);
    assert_eq!(terminal["status"], "succeeded");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("processed=1")
    );

    // The repacked archive contains the trimmed ROM.
    command_stdout(
        &[
            "extract",
            "--input",
            archive.path().to_str().expect("path"),
            "--output",
            extract_dir.path().to_str().expect("path"),
            "--no-nested-extract",
        ],
        0,
    );
    let trimmed = fs::read(extract_dir.child("game.nds").path()).expect("repacked rom");
    assert_eq!(trimmed.len(), 0x2000);
    assert_eq!(&trimmed[..], &rom[..0x2000]);
}

#[test]
fn trim_revert_marker_round_trips_byte_identical() {
    let temp = setup_temp_dir();
    let source = temp.child("game.gba");
    // 0x00 padding cannot be reconstructed from convention alone; the revert marker must record it.
    let original = build_test_padded_rom(0x3456, 0x4000, 0x00);
    fs::write(source.path(), &original).expect("fixture");

    let trimmed = temp.child("game.trim.gba");
    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--revert-marker",
            "--output",
            trimmed.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    // Trimmed payload plus the 12-byte revert footer, which starts with the `RW` magic.
    let trimmed_bytes = fs::read(trimmed.path()).expect("trimmed gba");
    assert_eq!(trimmed_bytes.len(), 0x3456 + 12);
    assert_eq!(&trimmed_bytes[0x3456..0x3456 + 2], b"RW");

    let reverted = temp.child("game.revert.gba");
    for (input, revert_marker) in [(&trimmed, true), (&source, false)] {
        let plan = parse_single_json_line(&command_stdout(
            &[
                "trim",
                "--input",
                input.path().to_str().expect("path"),
                "--revert",
                "--dry-run",
                "--output",
                reverted.path().to_str().expect("path"),
                "--json",
            ],
            0,
        ));
        assert_eq!(plan["details"]["revert_marker"], revert_marker);
        assert_eq!(plan["details"]["would_change"], u64::from(revert_marker));
    }

    command_stdout(
        &[
            "trim",
            "--input",
            trimmed.path().to_str().expect("path"),
            "--revert",
            "--output",
            reverted.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    // Revert reconstructs the original byte-for-byte, including the 0x00 padding.
    assert_eq!(fs::read(reverted.path()).expect("reverted gba"), original);
}

#[test]
fn trim_revert_marker_round_trips_in_place_padding() {
    let temp = setup_temp_dir();
    let source = temp.child("game.gba");
    for pad_byte in [0x00, 0xFF] {
        let original = build_test_padded_rom(0x3456, 0x4000, pad_byte);
        fs::write(source.path(), &original).expect("fixture");
        command_stdout(
            &[
                "trim",
                "--input",
                source.path().to_str().expect("path"),
                "--revert-marker",
                "--in-place",
                "--json",
            ],
            0,
        );
        let trimmed = fs::read(source.path()).expect("trimmed ROM");
        assert_eq!(trimmed.len(), 0x3456 + 12);
        assert_eq!(trimmed[0x3456 + 2], pad_byte);
        command_stdout(
            &[
                "trim",
                "--input",
                source.path().to_str().expect("path"),
                "--revert",
                "--in-place",
                "--json",
            ],
            0,
        );
        assert_eq!(fs::read(source.path()).expect("restored ROM"), original);
    }
}

/// Hand-built legacy footer shipped since v0.10.0: `RWT\x01` + pad byte + 40-bit LE pad length +
/// CRC-32 of the preceding 10 bytes.
fn legacy_revert_footer(pad_byte: u8, pad_len: u64) -> Vec<u8> {
    let mut footer = b"RWT\x01".to_vec();
    footer.push(pad_byte);
    footer.extend_from_slice(&pad_len.to_le_bytes()[..5]);
    let crc = crc32fast::hash(&footer);
    footer.extend_from_slice(&crc.to_le_bytes());
    footer
}

#[test]
fn trim_revert_restores_a_legacy_rwt_footer_byte_identically() {
    let temp = setup_temp_dir();
    let original = build_test_padded_rom(0x3456, 0x4000, 0x00);
    let mut legacy = original[..0x3456].to_vec();
    legacy.extend_from_slice(&legacy_revert_footer(0x00, 0x4000 - 0x3456));
    assert_eq!(legacy.len(), 0x3456 + 14);
    let source = temp.child("legacy.gba");
    fs::write(source.path(), &legacy).expect("fixture");

    let plan = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--revert",
            "--dry-run",
            "--json",
        ],
        0,
    ));
    assert_eq!(plan["details"]["revert_marker"], true);

    let reverted = temp.child("legacy.revert.gba");
    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--revert",
            "--output",
            reverted.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    assert_eq!(fs::read(reverted.path()).expect("reverted gba"), original);
}

#[test]
fn retrimming_a_legacy_rwt_footer_writes_a_new_rw_footer_that_restores_the_original() {
    let temp = setup_temp_dir();
    // The 0x00 fill differs from the 0xFF fallback, so only the recorded footer can restore it.
    let mut original = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
    original[0x3000..].fill(0x00);
    let mut legacy = original[..0x3000].to_vec();
    legacy.extend_from_slice(&legacy_revert_footer(0x00, 0x5000 - 0x3000));
    let source = temp.child("legacy.nds");
    fs::write(source.path(), &legacy).expect("fixture");

    // Re-trimming keeps the legacy footer's recorded size and fill but writes the current footer.
    let retrimmed = temp.child("legacy.retrim.nds");
    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--revert-marker",
            "--output",
            retrimmed.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let retrimmed_bytes = fs::read(retrimmed.path()).expect("re-trimmed nds");
    assert_eq!(retrimmed_bytes.len(), 0x3000 + 12);
    assert_eq!(&retrimmed_bytes[..0x3000], &original[..0x3000]);
    assert_eq!(&retrimmed_bytes[0x3000..0x3002], b"RW");

    let reverted = temp.child("legacy.retrim.revert.nds");
    command_stdout(
        &[
            "trim",
            "--input",
            retrimmed.path().to_str().expect("path"),
            "--revert",
            "--output",
            reverted.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    assert_eq!(fs::read(reverted.path()).expect("reverted nds"), original);
}

#[test]
fn trim_revert_ignores_a_revert_footer_with_a_corrupt_crc() {
    let temp = setup_temp_dir();
    let source = temp.child("game.gba");
    fs::write(source.path(), build_test_padded_rom(0x3456, 0x4000, 0x00)).expect("fixture");
    let trimmed = temp.child("game.trim.gba");
    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--revert-marker",
            "--output",
            trimmed.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let mut corrupt = fs::read(trimmed.path()).expect("trimmed gba");
    *corrupt.last_mut().expect("footer byte") ^= 0xFF;
    let corrupt_path = temp.child("corrupt.gba");
    fs::write(corrupt_path.path(), &corrupt).expect("corrupt fixture");

    let plan = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            corrupt_path.path().to_str().expect("path"),
            "--revert",
            "--dry-run",
            "--json",
        ],
        0,
    ));
    assert_eq!(plan["details"]["revert_marker"], false);
}

#[test]
fn trim_without_revert_marker_writes_no_footer() {
    let temp = setup_temp_dir();
    let source = temp.child("game.gba");
    fs::write(source.path(), build_test_padded_rom(0x3456, 0x4000, 0xFF)).expect("fixture");

    let trimmed = temp.child("game.trim.gba");
    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("path"),
            "--output",
            trimmed.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    // Opt-in: without --revert-marker the trim is a clean truncation with no footer appended.
    assert_eq!(fs::read(trimmed.path()).expect("trimmed gba").len(), 0x3456);
}

fn trim_fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/trim")
        .join(name)
}

fn build_test_padded_rom(payload_size: usize, full_size: usize, pad_byte: u8) -> Vec<u8> {
    assert!(payload_size > 0, "payload size must be non-zero");
    assert!(
        full_size > payload_size,
        "full ROM size must exceed payload size"
    );

    let mut rom = vec![pad_byte; full_size];
    for (index, byte) in rom[..payload_size].iter_mut().enumerate() {
        let mut value = ((index * 17 + 3) % 253 + 1) as u8;
        if value == pad_byte {
            value = value.wrapping_sub(1);
            if value == pad_byte {
                value = value.wrapping_add(2);
            }
        }
        *byte = value;
    }
    rom
}

#[test]
fn trim_xiso_rejects_hard_link_output_without_touching_source() {
    let temp = setup_temp_dir();
    let source = temp.child("source.iso");
    let output = temp.child("alias.xiso");
    write_xiso_fixture_from_directory(temp.child("tree").path(), source.path());
    let original = fs::read(source.path()).expect("source bytes");
    fs::hard_link(source.path(), output.path()).expect("hard link");

    let stdout = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("source path"),
            "--output",
            output.path().to_str().expect("output path"),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(
        fs::read(source.path()).expect("source after trim"),
        original
    );
    assert_eq!(fs::read(output.path()).expect("alias after trim"), original);
    let terminal = parse_single_json_line(&stdout);
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("--in-place"),
        "{terminal}"
    );
}

#[cfg(unix)]
#[test]
fn trim_xiso_rejects_symlink_output_without_touching_source() {
    let temp = setup_temp_dir();
    let source = temp.child("source.iso");
    let output = temp.child("alias.xiso");
    write_xiso_fixture_from_directory(temp.child("tree").path(), source.path());
    let original = fs::read(source.path()).expect("source bytes");
    std::os::unix::fs::symlink(source.path(), output.path()).expect("symlink");

    let stdout = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("source path"),
            "--output",
            output.path().to_str().expect("output path"),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(
        fs::read(source.path()).expect("source after trim"),
        original
    );
    assert_eq!(fs::read(output.path()).expect("alias after trim"), original);
    let terminal = parse_single_json_line(&stdout);
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("--in-place"),
        "{terminal}"
    );
}

#[test]
fn trim_xiso_rejects_revert_marker_before_writing() {
    let temp = setup_temp_dir();
    let source = temp.child("source.iso");
    let output = temp.child("marked.xiso");
    write_xiso_fixture_from_directory(temp.child("tree").path(), source.path());
    let original = fs::read(source.path()).expect("source bytes");
    let stdout = command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("source path"),
            "--output",
            output.path().to_str().expect("output path"),
            "--revert-marker",
            "--json",
        ],
        1,
    );
    let terminal = parse_single_json_line(&stdout);
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("does not support --revert-marker"),
        "{terminal}"
    );
    assert!(!output.path().exists());
    assert_eq!(
        fs::read(source.path()).expect("source after trim"),
        original
    );
}

#[test]
fn trim_archive_preserves_dotted_member_names() {
    let temp = setup_temp_dir();
    let first = temp.child("game.v1.gba");
    let second = temp.child("game.v2.gba");
    let archive = temp.child("games.zip");
    for (source, byte) in [(&first, 1_u8), (&second, 2_u8)] {
        let mut data = vec![byte; 8192];
        data.extend(vec![0xff; 8192]);
        fs::write(source.path(), data).unwrap();
    }
    command_stdout(
        &[
            "compress",
            "-i",
            first.path().to_str().unwrap(),
            "-i",
            second.path().to_str().unwrap(),
            "-o",
            archive.path().to_str().unwrap(),
        ],
        0,
    );
    command_stdout(
        &["trim", "-i", archive.path().to_str().unwrap(), "--force"],
        0,
    );
    assert_eq!(
        fs::read(temp.child("game.v1.trim.gba").path()).unwrap(),
        vec![1_u8; 8192]
    );
    assert_eq!(
        fs::read(temp.child("game.v2.trim.gba").path()).unwrap(),
        vec![2_u8; 8192]
    );
}

#[test]
fn trim_rejects_archive_output_collisions_before_writing() {
    let temp = setup_temp_dir();
    let first = temp.child("one.gba");
    let second = temp.child("two.gba");
    let archive = temp.child("games.zip");
    for source in [&first, &second] {
        let mut data = vec![1_u8; 8192];
        data.extend(vec![0xff; 8192]);
        fs::write(source.path(), data).unwrap();
    }
    command_stdout(
        &[
            "compress",
            "-i",
            first.path().to_str().unwrap(),
            "--entry-name",
            "a/game.gba",
            "-i",
            second.path().to_str().unwrap(),
            "--entry-name",
            "b/game.gba",
            "-o",
            archive.path().to_str().unwrap(),
        ],
        0,
    );
    for flags in [&["--force"][..], &["--dry-run"][..]] {
        let mut args = vec!["trim", "-i", archive.path().to_str().unwrap()];
        args.extend_from_slice(flags);
        command_stdout(&args, 1);
        assert!(!temp.child("game.trim.gba").path().exists());
        args.push("--json");
        let terminal = parse_single_json_line(&command_stdout(&args, 1));
        let label = terminal["label"].as_str().expect("label");
        let source = format!("`{} (game.gba)`", archive.path().display());
        assert!(
            label.contains(&format!("{source} and {source} both write")),
            "{label}"
        );
    }
}

#[test]
fn trim_output_refuses_two_sources() {
    let temp = setup_temp_dir();
    let output = temp.child("out.gba");
    let mut args = vec!["trim".to_string()];
    for name in ["one.gba", "two.gba"] {
        let source = temp.child(name);
        fs::write(source.path(), build_test_padded_rom(8192, 16384, 0xff)).expect("fixture");
        args.push("--input".to_string());
        args.push(source.path().display().to_string());
    }
    args.push("--output".to_string());
    args.push(output.path().display().to_string());
    args.push("--json".to_string());
    for extra in [&[][..], &["--dry-run"][..]] {
        let mut args: Vec<&str> = args.iter().map(String::as_str).collect();
        args.extend_from_slice(extra);
        let terminal = parse_single_json_line(&command_stdout(&args, 1));
        assert_eq!(
            terminal["label"], "--output requires exactly one trim-eligible source file",
            "{extra:?}"
        );
    }
    assert!(!output.path().exists());
}

#[test]
fn trim_in_place_takes_a_file_named_like_an_output() {
    let temp = setup_temp_dir();
    let root = temp.child("roms");
    fs::create_dir_all(root.path()).expect("mkdir");
    let sources = ["game.gba", "game.trim.gba"].map(|name| root.path().join(name));
    for source in &sources {
        fs::write(source, build_test_padded_rom(8192, 16384, 0xff)).expect("fixture");
    }
    let terminal = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            root.path().to_str().expect("path"),
            "--in-place",
            "--force",
            "--json",
        ],
        0,
    ));
    assert_eq!(terminal["details"]["processed"], 2, "{terminal}");
    for source in &sources {
        assert_eq!(fs::metadata(source).expect("source").len(), 8192);
    }
}

#[test]
fn trim_rejects_patch_only_archive_filter() {
    let temp = setup_temp_dir();
    let source = temp.child("game.gba");
    let archive = temp.child("games.zip");
    let mut data = vec![1_u8; 8192];
    data.extend(vec![0xff; 8192]);
    fs::write(source.path(), &data).unwrap();
    command_stdout(
        &[
            "compress",
            "-i",
            source.path().to_str().unwrap(),
            "-o",
            archive.path().to_str().unwrap(),
        ],
        0,
    );
    command_stdout(
        &[
            "trim",
            "-i",
            archive.path().to_str().unwrap(),
            "--filter",
            "patch",
        ],
        2,
    );
    assert!(!temp.child("game.trim.gba").path().exists());
    assert_eq!(fs::read(source.path()).unwrap(), data);

    // Without the ROM filter, the kind no longer matters.
    command_stdout(
        &[
            "trim",
            "-i",
            archive.path().to_str().unwrap(),
            "--filter",
            "patch",
            "--no-filter",
        ],
        0,
    );
    assert_eq!(
        fs::read(temp.child("game.trim.gba").path()).unwrap(),
        vec![1_u8; 8192]
    );
}

#[test]
fn trim_revert_conflicts_with_revert_marker() {
    let temp = setup_temp_dir();
    let source = temp.child("source.gba");
    fs::write(source.path(), vec![0xFF_u8; 4096]).expect("fixture");
    command_stdout(
        &[
            "trim",
            "--input",
            source.path().to_str().expect("source path"),
            "--revert",
            "--revert-marker",
        ],
        2,
    );
}

#[test]
fn trim_extension_conflicts_with_output_and_in_place() {
    let temp = setup_temp_dir();
    let source = temp.child("source.gba");
    fs::write(source.path(), vec![0xFF_u8; 4096]).expect("fixture");
    let source = source.path().to_str().expect("source path");
    for conflicting in [["--output", "out.gba"], ["--in-place", "--force"]] {
        let mut args = vec!["trim", "--input", source, "--extension", "small.{ext}"];
        args.extend(conflicting);
        command_stdout(&args, 2);
    }
}

/// Runs `trim --input <source> --output <output>` and returns the terminal report.
fn trim_to_output(source: &Path, output: &Path, extra: &[&str], code: i32) -> Value {
    let mut args = vec![
        "trim",
        "--input",
        source.to_str().expect("path"),
        "--output",
        output.to_str().expect("path"),
    ];
    args.extend_from_slice(extra);
    args.push("--json");
    parse_single_json_line(&command_stdout(&args, code))
}

fn extracted_entries(archive: &Path, destination: &Path) -> Vec<String> {
    command_stdout(
        &[
            "extract",
            "--input",
            archive.to_str().expect("path"),
            "--output",
            destination.to_str().expect("path"),
            "--no-nested-extract",
        ],
        0,
    );
    let mut names = fs::read_dir(destination)
        .expect("extract dir")
        .map(|entry| {
            entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect::<Vec<_>>();
    names.sort();
    names
}

#[test]
fn trim_output_zip_or_7z_packs_the_trimmed_rom_inside() {
    let temp = setup_temp_dir();
    let source = temp.child("game.nds");
    let rom = build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false);
    fs::write(source.path(), &rom).expect("fixture");

    for (name, entry) in [
        ("out.zip", "out.nds"),
        ("out.7z", "out.nds"),
        ("named.nds.zip", "named.nds"),
        ("v1.2.zip", "v1.2.nds"),
    ] {
        let output = temp.child(name);
        let terminal = trim_to_output(source.path(), output.path(), &[], 0);
        assert_eq!(terminal["status"], "succeeded", "{name}");
        let destination = temp.child(format!("unpacked-{name}"));
        assert_eq!(
            extracted_entries(output.path(), destination.path()),
            vec![entry.to_string()],
            "{name}"
        );
        assert_eq!(
            fs::read(destination.child(entry).path()).expect("packed rom"),
            &rom[..0x2000],
            "{name}"
        );
    }
    assert!(!temp.child("game.trim.nds").path().exists());
}

#[test]
fn trim_output_archive_dry_run_reports_the_container_and_writes_nothing() {
    let temp = setup_temp_dir();
    let source = temp.child("game.nds");
    fs::write(
        source.path(),
        build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false),
    )
    .expect("fixture");
    let output = temp.child("out.zip");

    let terminal = trim_to_output(source.path(), output.path(), &["--dry-run"], 0);

    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(
        terminal["details"]["writes"],
        serde_json::json!([output.path().display().to_string()])
    );
    assert!(!output.path().exists());
}

#[test]
fn trim_output_archive_replaces_existing_file_only_with_force() {
    let temp = setup_temp_dir();
    let source = temp.child("game.nds");
    fs::write(
        source.path(),
        build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false),
    )
    .expect("fixture");
    let output = temp.child("out.zip");
    fs::write(output.path(), b"keep me").expect("existing output");

    let terminal = trim_to_output(source.path(), output.path(), &[], 1);
    assert_eq!(terminal["status"], "failed");
    assert_eq!(fs::read(output.path()).expect("output"), b"keep me");

    let terminal = trim_to_output(source.path(), output.path(), &["--force"], 0);
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(
        extracted_entries(output.path(), temp.child("unpacked").path()),
        vec!["out.nds".to_string()]
    );
}

#[test]
fn trim_output_container_must_be_valid_for_the_input_type() {
    let temp = setup_temp_dir();
    let source = temp.child("game.nds");
    fs::write(
        source.path(),
        build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false),
    )
    .expect("fixture");

    for (name, label) in [
        ("out.chd", "CHD"),
        ("out.z3ds", "Z3DS"),
        ("out.rvz", "RVZ"),
        ("out.tar.gz", "TAR.GZ"),
    ] {
        for dry_run in [false, true] {
            let output = temp.child(name);
            let extra: &[&str] = if dry_run { &["--dry-run"] } else { &[] };
            let terminal = trim_to_output(source.path(), output.path(), extra, 1);
            assert_eq!(terminal["status"], "failed", "{name} dry_run={dry_run}");
            let message = terminal["label"].as_str().expect("label");
            assert!(
                message.contains(&format!(
                    "{label} is not a valid trim output for NDS/DSi ROMs"
                )),
                "{name}: {message}"
            );
            assert!(message.contains(".zip, .7z"), "{name}: {message}");
            assert_eq!(
                message,
                rejected_trim_label(
                    source.path(),
                    &format!(
                        "{label} is not a valid trim output for NDS/DSi ROMs: `{}` must end in one of .zip, .7z, or be a plain name such as `.nds` that writes the trimmed file itself",
                        output.path().display()
                    )
                ),
                "{name}"
            );
            assert!(!output.path().exists(), "{name} must not be written");
        }
    }

    // A name that is not a container still writes the trimmed ROM itself.
    let plain = temp.child("out.bin");
    let terminal = trim_to_output(source.path(), plain.path(), &[], 0);
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(
        fs::metadata(plain.path()).expect("plain output").len(),
        0x2000
    );
}

#[test]
fn trim_output_z3ds_packs_a_3ds_rom_and_zip_packs_an_xiso() {
    let temp = setup_temp_dir();
    let rom_3ds = temp.child("sample.3ds");
    let mut rom = build_test_padded_rom(0x4567, 0x8000, 0xFF);
    rom[0x100..0x104].copy_from_slice(b"NCCH");
    rom[0x104..0x108].copy_from_slice(&0x22_u32.to_le_bytes());
    rom[0x18E] = 0;
    fs::write(rom_3ds.path(), &rom).expect("3ds fixture");
    let z3ds = temp.child("out.z3ds");
    let terminal = trim_to_output(rom_3ds.path(), z3ds.path(), &[], 0);
    assert_eq!(terminal["status"], "succeeded");
    let unpacked = temp.child("unpacked-3ds");
    command_stdout(
        &[
            "extract",
            "--input",
            z3ds.path().to_str().expect("path"),
            "--output",
            unpacked.path().to_str().expect("path"),
        ],
        0,
    );
    let extracted = fs::read_dir(unpacked.path())
        .expect("extract dir")
        .next()
        .expect("extracted file")
        .expect("entry")
        .path();
    assert_eq!(fs::read(extracted).expect("3ds payload"), &rom[..0x4567]);

    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    let xiso = temp.child("source.iso");
    write_xiso_fixture_from_directory(source_tree.path(), xiso.path());
    let zip = temp.child("out.zip");
    let terminal = trim_to_output(xiso.path(), zip.path(), &[], 0);
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(&fs::read(zip.path()).expect("zip")[..2], b"PK");

    // An XISO is not a 3DS ROM, and a 3DS ROM is not a disc.
    let terminal = trim_to_output(xiso.path(), temp.child("bad.z3ds").path(), &[], 1);
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("Z3DS is not a valid trim output for Xbox XISO discs")
    );
    let terminal = trim_to_output(rom_3ds.path(), temp.child("bad.chd").path(), &[], 1);
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("CHD is not a valid trim output for 3DS ROMs")
    );
}

#[test]
fn trim_repacks_a_z3ds_input_as_compress_would_pack_the_trimmed_rom() {
    let temp = setup_temp_dir();
    let rom_3ds = temp.child("sample.3ds");
    let mut rom = build_test_padded_rom(0x4567, 0x8000, 0xFF);
    rom[0x100..0x104].copy_from_slice(b"NCCH");
    rom[0x104..0x108].copy_from_slice(&0x22_u32.to_le_bytes());
    rom[0x18E] = 0;
    fs::write(rom_3ds.path(), &rom).expect("3ds fixture");
    let compress = |input: &Path, output: &Path| {
        command_stdout(
            &[
                "compress",
                "--input",
                input.to_str().expect("path"),
                "--output",
                output.to_str().expect("path"),
            ],
            0,
        );
    };
    let packed = temp.child("sample.z3ds");
    compress(rom_3ds.path(), packed.path());

    // Extract, trim, and repack in one step.
    let trimmed_z3ds = temp.child("trimmed.z3ds");
    let terminal = trim_to_output(packed.path(), trimmed_z3ds.path(), &[], 0);
    assert_eq!(terminal["status"], "succeeded");

    let trimmed_raw = temp.child("trimmed-raw.3ds");
    fs::write(trimmed_raw.path(), &rom[..0x4567]).expect("trimmed fixture");
    let expected = temp.child("expected.z3ds");
    compress(trimmed_raw.path(), expected.path());
    assert_eq!(
        fs::read(trimmed_z3ds.path()).expect("trimmed z3ds"),
        fs::read(expected.path()).expect("expected z3ds")
    );
}

#[test]
fn trim_3ds_output_accepts_only_the_z3ds_descriptor_extensions_that_match_the_payload() {
    let temp = setup_temp_dir();
    let build_3ds = |magic: &[u8; 4], name: &str| {
        let path = temp.child(name);
        let mut rom = build_test_padded_rom(0x4567, 0x8000, 0xFF);
        rom[0x100..0x104].copy_from_slice(magic);
        rom[0x104..0x108].copy_from_slice(&0x22_u32.to_le_bytes());
        rom[0x18E] = 0;
        if magic == b"NCSD" {
            rom[0x108..0x200].fill(0);
            rom[0x400..0x600].fill(0);
            rom[0x120..0x124].copy_from_slice(&2_u32.to_le_bytes());
            rom[0x124..0x128].copy_from_slice(&0x20_u32.to_le_bytes());
            rom[0x500..0x504].copy_from_slice(b"NCCH");
            rom[0x504..0x508].copy_from_slice(&0x20_u32.to_le_bytes());
        }
        fs::write(path.path(), &rom).expect("3ds fixture");
        path
    };

    // (payload magic, accepted descriptor extensions, rejected names)
    let cases: [(&[u8; 4], &[&str], &[&str]); 2] = [
        (
            b"NCSD",
            &["game.z3ds", "game.zcci", "GAME.ZCCI"],
            &["game.zcia", "game.zcxi", "game.z3dsx", "GAME.ZCIA"],
        ),
        (
            b"NCCH",
            &["game.z3ds", "game.zcxi"],
            &["game.zcia", "game.zcci", "game.z3dsx", "GAME.ZCIA"],
        ),
    ];
    for (magic, accepted, rejected) in cases {
        let payload = String::from_utf8_lossy(magic).into_owned();
        let rom_3ds = build_3ds(magic, &format!("{payload}.3ds"));
        let descriptor = if magic == b"NCSD" { ".zcci" } else { ".zcxi" };
        for name in rejected {
            for dry_run in [false, true] {
                let output = temp.child(format!("{payload}-{name}"));
                let extra: &[&str] = if dry_run { &["--dry-run"] } else { &[] };
                let terminal = trim_to_output(rom_3ds.path(), output.path(), extra, 1);
                let extension = name.rsplit('.').next().expect("ext").to_ascii_lowercase();
                assert_eq!(
                    terminal["status"], "failed",
                    "{payload} {name} dry_run={dry_run}"
                );
                assert_eq!(
                    terminal["label"].as_str().expect("label"),
                    rejected_trim_label(
                        rom_3ds.path(),
                        &format!(
                            "`{}` is not a valid trim output for 3DS ROMs: the Z3DS name `.{extension}` marks a different 3DS file type than this trimmed image, so a Z3DS output must end in .z3ds or {descriptor} for the {payload} image in this file",
                            output.path().display()
                        )
                    ),
                    "{payload} {name} dry_run={dry_run}"
                );
                assert!(
                    !output.path().exists(),
                    "{payload} {name} must not be written"
                );
            }
        }
        // Each accepted name gets its own directory: `game.zcci` and `GAME.ZCCI` are
        // one file on a case-insensitive filesystem (macOS, Windows), so sharing a
        // directory would make the later runs collide with the earlier output.
        for (index, name) in accepted.iter().enumerate() {
            let output_dir = temp.child(format!("{payload}-accepted-{index}"));
            fs::create_dir_all(output_dir.path()).expect("accepted output dir");
            for dry_run in [true, false] {
                let output = output_dir.child(name);
                let extra: &[&str] = if dry_run { &["--dry-run"] } else { &[] };
                let terminal = trim_to_output(rom_3ds.path(), output.path(), extra, 0);
                assert_eq!(
                    terminal["status"], "succeeded",
                    "{payload} {name} dry_run={dry_run}"
                );
                assert_eq!(
                    output.path().exists(),
                    !dry_run,
                    "{payload} {name} dry_run={dry_run}"
                );
            }
        }
        // A packed descriptor extracts back to the payload type it names.
        let packed = temp.child(format!("{payload}-roundtrip{descriptor}"));
        trim_to_output(rom_3ds.path(), packed.path(), &[], 0);
        let extracted = temp.child(format!("{payload}-extracted"));
        assert_eq!(
            extracted_entries(packed.path(), extracted.path()),
            vec![format!(
                "{}-roundtrip.{}",
                payload,
                if magic == b"NCSD" { "cci" } else { "cxi" }
            )]
        );
    }
}

#[test]
fn trim_3ds_output_rejects_a_descriptor_extension_when_the_payload_is_unrecognized() {
    let temp = setup_temp_dir();
    let rom_3ds = temp.child("game.3ds");
    let mut rom = build_test_padded_rom(0x4567, 0x8000, 0xFF);
    rom[0x18E] = 0;
    fs::write(rom_3ds.path(), &rom).expect("3ds fixture");
    let output = temp.child("game.zcci");
    let terminal = trim_to_output(rom_3ds.path(), output.path(), &["--dry-run"], 1);
    assert_eq!(terminal["status"], "failed");
    assert_eq!(
        terminal["label"].as_str().expect("label"),
        rejected_trim_label(
            rom_3ds.path(),
            &format!(
                "`{}` is not a valid trim output for 3DS ROMs: the Z3DS name `.zcci` marks a different 3DS file type than this trimmed image, so a Z3DS output must end in .z3ds",
                output.path().display()
            )
        )
    );
}

/// An Xbox XISO is not storable as CHD, so a trim whose output name resolves to CHD is refused
/// before anything is written, for `.iso` and `.xiso` sources, in a real run and a dry run.
#[test]
fn trim_xiso_into_chd_is_rejected_before_writing() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    fs::write(source_tree.child("default.xbe").path(), vec![7_u8; 4096]).expect("xbe");
    for name in ["source.iso", "source.xiso"] {
        let xiso = temp.child(name);
        write_xiso_fixture_from_directory(source_tree.path(), xiso.path());
        for dry_run in [false, true] {
            let chd = temp.child(format!("{name}.chd"));
            let extra: &[&str] = if dry_run { &["--dry-run"] } else { &[] };
            let terminal = trim_to_output(xiso.path(), chd.path(), extra, 1);
            assert_eq!(terminal["status"], "failed", "{name} dry_run={dry_run}");
            assert_eq!(
                terminal["label"].as_str().expect("label"),
                rejected_trim_label(
                    xiso.path(),
                    &format!(
                        "`{}` is an Xbox XISO image, which cannot be stored as CHD: `{}` must end in .xiso, .zip, or .7z",
                        xiso.path().display(),
                        chd.path().display()
                    )
                ),
                "{name} dry_run={dry_run}"
            );
            assert!(!chd.path().exists(), "{name} must not write a CHD");
        }
    }
}

/// `trim --in-place` on an XISO inside a CHD would rebuild the CHD, which the engine refuses for an
/// Xbox XISO. The run is rejected up front (before any trimming) and identically in a dry run, and
/// the CHD stays byte-identical.
#[test]
fn trim_in_place_xiso_inside_chd_is_rejected_before_trimming() {
    // XGD3 layout: the XDVDFS volume sits 0x2080000 bytes in. The leading gap keeps the CHD
    // creator's own Xbox check (which only looks at offset 0x10000) from refusing to build the
    // fixture, while the trim detector still finds the volume.
    const XGD3_VOLUME_OFFSET: usize = 0x0208_0000;
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    fs::write(source_tree.child("default.xbe").path(), vec![7_u8; 4096]).expect("xbe");
    let plain = temp.child("plain.xiso");
    write_xiso_fixture_from_directory(source_tree.path(), plain.path());
    let mut wrapped = vec![0_u8; XGD3_VOLUME_OFFSET];
    wrapped.extend(fs::read(plain.path()).expect("xiso bytes"));
    let image = temp.child("game.iso");
    fs::write(image.path(), &wrapped).expect("wrapped xiso");
    let chd = temp.child("game.chd");
    command_stdout(
        &[
            "compress",
            "--input",
            image.path().to_str().expect("path"),
            "--format",
            "chd-dvd",
            "--output",
            chd.path().to_str().expect("path"),
        ],
        0,
    );
    let before = fs::read(chd.path()).expect("chd bytes");

    for dry_run in [true, false] {
        let mut args = vec![
            "trim",
            "--in-place",
            "--input",
            chd.path().to_str().expect("path"),
            "--json",
        ];
        if dry_run {
            args.push("--dry-run");
        }
        let terminal = parse_single_json_line(&command_stdout(&args, 1));
        assert_eq!(terminal["status"], "failed", "dry_run={dry_run}");
        let label = terminal["label"].as_str().expect("label");
        assert!(
            label.contains(&format!(
                "`{}` holds an Xbox XISO image, which cannot be stored as CHD, so --in-place cannot repack it: use --output <name>.xiso, <name>.zip, or <name>.7z",
                chd.path().display()
            )),
            "dry_run={dry_run}: {label}"
        );
        assert_eq!(
            fs::read(chd.path()).expect("chd bytes"),
            before,
            "dry_run={dry_run}: the CHD must be left unchanged"
        );
    }
}

/// A CHD can carry an Xbox XISO, so a `.chd` inside an archive is still opened and its XISO trimmed.
#[test]
fn trim_finds_an_xiso_inside_a_chd_inside_an_archive() {
    const XGD3_VOLUME_OFFSET: usize = 0x0208_0000;
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let source_tree = staging.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    fs::write(source_tree.child("default.xbe").path(), vec![7_u8; 4096]).expect("xbe");
    let plain = staging.child("plain.xiso");
    write_xiso_fixture_from_directory(source_tree.path(), plain.path());
    let mut wrapped = vec![0_u8; XGD3_VOLUME_OFFSET];
    wrapped.extend(fs::read(plain.path()).expect("xiso bytes"));
    let image = staging.child("game.iso");
    fs::write(image.path(), &wrapped).expect("wrapped xiso");
    let chd = staging.child("game.chd");
    command_stdout(
        &[
            "compress",
            "--input",
            image.path().to_str().expect("path"),
            "--format",
            "chd-dvd",
            "--output",
            chd.path().to_str().expect("path"),
        ],
        0,
    );
    let archive = temp.child("pack.zip");
    pack_archive(archive.path(), &[chd.path()]);

    let terminal = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            archive.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        0,
    ));
    assert_eq!(terminal["status"], "succeeded", "{terminal}");
    assert_eq!(terminal["details"]["processed"], 1, "{terminal}");
}

/// A caller that writes the trim to an extensionless path (the webapp does) learns that the file is
/// an XISO from the same run, since the name no longer says so.
#[test]
fn trim_xiso_to_an_extensionless_path_reports_the_xiso_output_format() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    fs::write(source_tree.child("default.xbe").path(), vec![7_u8; 4096]).expect("xbe");
    let xiso = temp.child("game.iso");
    write_xiso_fixture_from_directory(source_tree.path(), xiso.path());
    let output = temp.child("trim-output");
    let terminal = trim_to_output(xiso.path(), output.path(), &[], 0);
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(terminal["details"]["output_format"], "xiso");
    assert!(
        terminal["details"].get("chd_create_mode").is_none(),
        "an XISO is never handed to a CHD step: {}",
        terminal["details"]
    );
    assert_eq!(terminal["details"]["mode_counts"]["xiso"], 1);
    assert!(output.path().exists());
}

/// A trimmed XISO is never handed to a CHD step, so a packed output (`.zip`) reports its container
/// and no `chd_create_mode`.
#[test]
fn trim_xiso_into_packed_outputs_reports_the_container_and_no_chd_create_mode() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    fs::write(source_tree.child("default.xbe").path(), vec![7_u8; 4096]).expect("xbe");
    let xiso = temp.child("game.iso");
    write_xiso_fixture_from_directory(source_tree.path(), xiso.path());
    for (name, format) in [("packed.zip", "zip"), ("packed.7z", "7z")] {
        let output = temp.child(name);
        let terminal = trim_to_output(xiso.path(), output.path(), &[], 0);
        assert_eq!(terminal["status"], "succeeded", "{name}");
        assert_eq!(terminal["details"]["output_format"], format, "{name}");
        assert!(
            terminal["details"].get("chd_create_mode").is_none(),
            "{name}: {}",
            terminal["details"]
        );
    }
}

/// A batch emits several files, so no single output format or CHD mode describes the run.
#[test]
fn trim_xiso_batch_reports_neither_output_format_nor_chd_create_mode() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    fs::write(source_tree.child("default.xbe").path(), vec![7_u8; 4096]).expect("xbe");
    let first = temp.child("first.iso");
    let second = temp.child("second.iso");
    write_xiso_fixture_from_directory(source_tree.path(), first.path());
    write_xiso_fixture_from_directory(source_tree.path(), second.path());
    let terminal = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            first.path().to_str().expect("path"),
            "--input",
            second.path().to_str().expect("path"),
            "--extension",
            "small.xiso",
            "--json",
        ],
        0,
    ));
    assert_eq!(terminal["status"], "succeeded");
    for field in ["output_format", "chd_create_mode"] {
        assert!(
            terminal["details"].get(field).is_none(),
            "{field}: {}",
            terminal["details"]
        );
    }
}

/// An in-place archive repack rewrites the archive, so the XISO inside it must not make the run
/// claim an `xiso` output that a CHD step could consume: the emitted file is the `.zip`.
#[test]
fn trim_in_place_archive_repack_of_an_xiso_reports_no_image_metadata() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    fs::create_dir_all(source_tree.path()).expect("source tree root");
    fs::write(source_tree.child("default.xbe").path(), vec![7_u8; 4096]).expect("xbe");
    for (name, source_name) in [("game.zip", "game.xiso"), ("game-iso.zip", "game.iso")] {
        let xiso = temp.child(source_name);
        write_xiso_fixture_from_directory(source_tree.path(), xiso.path());
        let archive = temp.child(name);
        command_stdout(
            &[
                "compress",
                "--input",
                xiso.path().to_str().expect("path"),
                "--format",
                "zip",
                "--output",
                archive.path().to_str().expect("path"),
            ],
            0,
        );
        fs::remove_file(xiso.path()).expect("remove loose xiso");
        let terminal = parse_single_json_line(&command_stdout(
            &[
                "trim",
                "--in-place",
                "--input",
                archive.path().to_str().expect("path"),
                "--json",
            ],
            0,
        ));
        assert_eq!(terminal["status"], "succeeded", "{name}");
        assert!(
            terminal["label"]
                .as_str()
                .expect("label")
                .contains("processed=1"),
            "{name}: {}",
            terminal["label"]
        );
        for field in ["output_format", "chd_create_mode"] {
            assert!(
                terminal["details"].get(field).is_none(),
                "{name} {field}: {}",
                terminal["details"]
            );
        }
        assert_eq!(&fs::read(archive.path()).expect("archive")[..2], b"PK");
    }
}

/// A name that is not valid UTF-8 still has an extension: `.zip` must pack rather than write a
/// raw ROM.
// quality-reason: APFS rejects file names that are not valid UTF-8 (EILSEQ), so macOS cannot hold this input.
#[cfg(all(unix, not(target_os = "macos")))]
#[test]
fn trim_reads_the_extension_of_a_non_utf8_file_name() {
    use std::{ffi::OsStr, os::unix::ffi::OsStrExt};

    let temp = setup_temp_dir();
    let run = |args: &[&OsStr], code: i32| {
        let output = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(args)
            .assert()
            .code(code)
            .get_output()
            .stdout
            .clone();
        parse_single_json_line(&output)
    };
    let name = |bytes: &[u8]| temp.path().join(OsStr::from_bytes(bytes));

    let rom = name(b"x\xe9.nds");
    fs::write(
        &rom,
        build_test_nds_rom(0x00, 0x2000, 0x2000, 0x4000, false),
    )
    .expect("nds fixture");
    let zip = name(b"x\xe9.zip");
    let terminal = run(
        &[
            OsStr::new("trim"),
            rom.as_os_str(),
            OsStr::new("--output"),
            zip.as_os_str(),
            OsStr::new("--json"),
        ],
        0,
    );
    assert_eq!(terminal["status"], "succeeded", "-o .zip");
    assert_eq!(&fs::read(&zip).expect("zip")[..2], b"PK");
}

#[test]
fn trim_reads_discs_inside_nested_archives_without_extracting_them() {
    let staging = setup_temp_dir();
    let iso = write_gamecube_iso(&staging, "disc.iso");
    let inner_zip = staging.child("inner.zip");
    pack_archive(inner_zip.path(), &[&iso]);
    let inner_tar_gz = staging.child("inner.tar.gz");
    write_tar_gz_fixture(&[(&iso, "disc.iso")], inner_tar_gz.path());
    for (outer_name, inner) in [
        ("zip-in-zip.zip", inner_zip.path()),
        ("zip-in-7z.7z", inner_zip.path()),
        ("tgz-in-zip.zip", inner_tar_gz.path()),
    ] {
        let temp = setup_temp_dir();
        let outer = temp.child(outer_name);
        pack_archive(outer.path(), &[inner]);
        let outer_path = outer.path().to_str().expect("path");
        let output = command_output_with_env(
            &[
                "--log-level",
                "trace",
                "trim",
                "--input",
                outer_path,
                "--json",
            ],
            &[],
            1,
        );
        let terminal = parse_single_json_line(&output.stdout);
        assert!(
            terminal["label"]
                .as_str()
                .is_some_and(|label| label.contains("holds a GameCube/Wii disc")),
            "{outer_name}: {terminal}"
        );
        let extractions = trim_extraction_lines(&output.stderr);
        assert!(extractions.is_empty(), "{outer_name}: {extractions:#?}");

        let probe = parse_single_json_line(&command_stdout(
            &["probe", "--input", outer_path, "--trim-members", "--json"],
            0,
        ));
        assert_eq!(
            probe["details"]["trim_members"],
            serde_json::json!({"extract": [], "gamecube_wii_discs": 1}),
            "{outer_name}"
        );
    }
}

#[test]
fn trim_extracts_a_nested_archive_that_holds_a_rom() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let rom = staging.child("game.nds");
    fs::write(
        rom.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let iso = write_gamecube_iso(&staging, "disc.iso");
    let inner = staging.child("inner.zip");
    pack_archive(inner.path(), &[rom.path(), &iso]);
    let outer = temp.child("outer.zip");
    pack_archive(outer.path(), &[inner.path()]);
    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            outer.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        &[],
        0,
    );
    let terminal = parse_single_json_line(&output.stdout);
    assert_eq!(terminal["details"]["processed"], 1, "{terminal}");
    // The outer archive yields the inner one, and the inner one only the ROM.
    let extractions = trim_extraction_lines(&output.stderr);
    assert_eq!(extractions.len(), 2, "{extractions:#?}");
    assert!(
        extractions
            .iter()
            .all(|line| line.contains("\"selections\":1")),
        "{extractions:#?}"
    );
}

#[test]
fn trim_extracts_a_nested_7z_to_read_the_disc_inside() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let iso = write_gamecube_iso(&staging, "disc.iso");
    let inner = staging.child("inner.7z");
    pack_archive(inner.path(), &[&iso]);
    let outer = temp.child("outer.zip");
    pack_archive(outer.path(), &[inner.path()]);
    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            outer.path().to_str().expect("path"),
            "--json",
        ],
        &[],
        1,
    );
    let terminal = parse_single_json_line(&output.stdout);
    assert!(
        terminal["label"]
            .as_str()
            .is_some_and(|label| label.contains("holds a GameCube/Wii disc")),
        "{terminal}"
    );
    // 7z cannot be streamed, so the inner archive is extracted, but never the disc in it.
    let extractions = trim_extraction_lines(&output.stderr);
    assert_eq!(extractions.len(), 1, "{extractions:#?}");
}

fn write_nested_zip_fixture(path: &Path, entries: &[(&str, &[u8])]) {
    use rom_weaver_containers::libarchive::{
        EntryFileType, EntrySpec, WriteArchive, WriteFilter, WriteFormat,
    };
    let mut archive = WriteArchive::new("fixture").expect("zip writer");
    archive
        .set_format(WriteFormat::Zip, "fixture")
        .expect("zip format");
    archive
        .add_filter(WriteFilter::None, "fixture")
        .expect("no filter");
    archive
        .open_filename(path, "fixture", "fixture")
        .expect("zip output");
    for (name, bytes) in entries {
        archive
            .start_entry(
                EntrySpec {
                    pathname: name,
                    file_type: EntryFileType::Regular,
                    perm: 0o644,
                    size: bytes.len() as u64,
                },
                "fixture",
            )
            .expect("zip entry");
        archive.write_data_all(bytes, "fixture").expect("zip data");
        archive.finish_entry("fixture").expect("zip finish entry");
    }
    archive.close("fixture", "fixture").expect("zip close");
}

fn assert_ambiguous_nested_zip_retains_rom(outer: &Path, rom: &[u8]) {
    let input = outer.to_str().expect("path");
    let probe = parse_single_json_line(&command_stdout(
        &["probe", "--input", input, "--trim-members", "--json"],
        0,
    ));
    assert_eq!(
        probe["details"]["trim_members"]["extract"],
        serde_json::json!(["inner.zip"]),
        "{probe}"
    );
    let trim = parse_single_json_line(&command_stdout(
        &["trim", "--input", input, "--dry-run", "--json"],
        0,
    ));
    assert_eq!(trim["details"]["processed"], 1, "{trim}");
    let output = outer.with_extension("nds");
    command_stdout(
        &[
            "trim",
            "--input",
            input,
            "--output",
            output.to_str().expect("path"),
            "--json",
        ],
        0,
    );
    assert_eq!(fs::read(output).expect("trimmed ROM"), &rom[..0x3000]);
}

fn duplicate_nested_zip_fixture(alias: &str) {
    let temp = setup_temp_dir();
    let first = temp.child("first.zip");
    write_nested_zip_fixture(first.path(), &[("readme.txt", b"fixture")]);
    let rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
    let second = temp.child("second.zip");
    write_nested_zip_fixture(second.path(), &[("game.nds", &rom)]);
    let outer = temp.child("outer.zip");
    write_nested_zip_fixture(
        outer.path(),
        &[
            ("inner.zip", &fs::read(first.path()).expect("first ZIP")),
            (alias, &fs::read(second.path()).expect("second ZIP")),
        ],
    );
    assert_ambiguous_nested_zip_retains_rom(outer.path(), &rom);
}

#[test]
fn trim_retains_duplicate_nested_zip_members() {
    duplicate_nested_zip_fixture("inner.zip");
}

#[test]
fn trim_retains_normalized_alias_nested_zip_members() {
    duplicate_nested_zip_fixture("./inner.zip");
}

#[test]
fn trim_retains_concatenated_nested_zip() {
    let temp = setup_temp_dir();
    let first = temp.child("first.zip");
    write_nested_zip_fixture(first.path(), &[("readme.txt", b"fixture")]);
    let rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
    let second = temp.child("second.zip");
    write_nested_zip_fixture(second.path(), &[("game.nds", &rom)]);
    let mut concatenated = fs::read(first.path()).expect("first ZIP");
    concatenated.extend(fs::read(second.path()).expect("second ZIP"));
    let outer = temp.child("outer.zip");
    write_nested_zip_fixture(outer.path(), &[("inner.zip", &concatenated)]);
    assert_ambiguous_nested_zip_retains_rom(outer.path(), &rom);
}

#[test]
fn trim_retains_a_nested_zip_with_a_zip64_locator() {
    let temp = setup_temp_dir();
    let first = temp.child("first.zip");
    write_nested_zip_fixture(first.path(), &[("readme.txt", b"fixture")]);
    let mut inner = fs::read(first.path()).expect("first ZIP");
    let footer = inner.split_off(inner.len() - 22);
    let central = inner
        .windows(4)
        .position(|bytes| bytes == b"PK\x01\x02")
        .expect("readme directory");
    let comment_start = inner.len();
    let rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
    let second = temp.child("second.zip");
    write_nested_zip_fixture(second.path(), &[("game.nds", &rom)]);
    let mut alternate = fs::read(second.path()).expect("ROM ZIP");
    let alternate_footer = alternate.len() - 22;
    let alternate_central = u32::from_le_bytes(
        alternate[alternate_footer + 16..alternate_footer + 20]
            .try_into()
            .expect("ROM directory offset"),
    ) as usize;
    alternate.truncate(alternate_footer);
    alternate[alternate_central + 42..alternate_central + 46]
        .copy_from_slice(&(comment_start as u32).to_le_bytes());
    let directory_offset = comment_start + alternate_central;
    let directory_size = alternate.len() - alternate_central;
    let zip64_offset = comment_start + alternate.len();
    let mut comment = alternate;
    comment.extend_from_slice(b"PK\x06\x06");
    comment.extend_from_slice(&44_u64.to_le_bytes());
    comment.extend_from_slice(&45_u16.to_le_bytes());
    comment.extend_from_slice(&45_u16.to_le_bytes());
    comment.extend_from_slice(&[0; 8]);
    comment.extend_from_slice(&1_u64.to_le_bytes());
    comment.extend_from_slice(&1_u64.to_le_bytes());
    comment.extend_from_slice(&(directory_size as u64).to_le_bytes());
    comment.extend_from_slice(&(directory_offset as u64).to_le_bytes());
    comment.extend_from_slice(b"PK\x06\x07");
    comment.extend_from_slice(&0_u32.to_le_bytes());
    comment.extend_from_slice(&(zip64_offset as u64).to_le_bytes());
    comment.extend_from_slice(&1_u32.to_le_bytes());
    inner[central + 32..central + 34].copy_from_slice(
        &u16::try_from(comment.len())
            .expect("small comment")
            .to_le_bytes(),
    );
    inner.extend_from_slice(&comment);
    let directory_size = inner.len() - central;
    inner.extend_from_slice(&footer);
    let footer = inner.len() - 22;
    inner[footer + 12..footer + 16].copy_from_slice(&(directory_size as u32).to_le_bytes());
    let outer = temp.child("outer.zip");
    write_nested_zip_fixture(outer.path(), &[("inner.zip", &inner)]);
    assert_ambiguous_nested_zip_retains_rom(outer.path(), &rom);
}

#[test]
fn trim_skips_nested_names_the_rom_filter_does_not_extract() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let tbz = staging.child("game.tbz");
    fs::write(tbz.path(), b"not a tar").expect("tbz fixture");
    let archive = temp.child("pack.zip");
    pack_archive(archive.path(), &[tbz.path()]);
    let terminal = parse_single_json_line(&command_stdout(
        &[
            "trim",
            "--input",
            archive.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        1,
    ));
    assert_eq!(
        terminal["error_code"], "trim.unsupported_input",
        "{terminal}"
    );
}

#[test]
fn trim_streams_every_nested_archive_in_one_pass() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let rom = staging.child("game.nds");
    fs::write(
        rom.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let iso = write_gamecube_iso(&staging, "z-disc.iso");
    let discs = staging.child("a-discs.zip");
    pack_archive(discs.path(), &[&iso]);
    let roms = staging.child("b-roms.zip");
    pack_archive(roms.path(), &[rom.path(), &iso]);
    let outer = temp.child("outer.7z");
    pack_archive(outer.path(), &[discs.path(), roms.path()]);
    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            outer.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        &[],
        0,
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    let passes = stderr
        .lines()
        .filter(|line| line.contains("\"nested archive prefix read start\""))
        .count();
    assert_eq!(
        passes, 1,
        "both nested archives MUST be read in one outer pass"
    );
    // The ROM settles that `b-roms.zip` is needed, so the disc after it is not listed.
    let roms_listing = stderr
        .lines()
        .find(|line| {
            line.contains("\"nested archive prefix read member\"") && line.contains("b-roms.zip")
        })
        .expect("b-roms.zip listing trace");
    assert!(roms_listing.contains("\"stopped\":true"), "{roms_listing}");
    let extractions = trim_extraction_lines(&output.stderr);
    assert!(
        extractions.iter().all(|line| !line.contains("a-discs.zip")),
        "{extractions:#?}"
    );
    let terminal = parse_single_json_line(&output.stdout);
    assert_eq!(terminal["details"]["processed"], 1, "{terminal}");
}

/// The "nested archive prefix read member" trace lines of a `--log-level trace` run.
fn nested_member_lines(stderr: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(stderr)
        .lines()
        .filter(|line| line.contains("\"nested archive prefix read member\""))
        .map(str::to_string)
        .collect()
}

#[test]
fn trim_stops_a_nested_listing_at_a_header_it_needs() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let plain = staging.child("a-plain.iso");
    fs::write(plain.path(), vec![0_u8; 0x4000]).expect("plain iso");
    let disc = write_gamecube_iso(&staging, "z-disc.iso");
    let inner = staging.child("inner.zip");
    pack_archive(inner.path(), &[plain.path(), &disc]);
    let outer = temp.child("outer.zip");
    pack_archive(outer.path(), &[inner.path()]);
    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            outer.path().to_str().expect("path"),
            "--dry-run",
            "--json",
        ],
        &[],
        // Trim extracts the inner archive and then rejects its disc.
        1,
    );
    // The `.iso` that is not a GameCube/Wii disc may be an XISO, so the disc after it is unread.
    let members = nested_member_lines(&output.stderr);
    assert_eq!(members.len(), 1, "{members:#?}");
    assert!(members[0].contains("\"stopped\":true"), "{members:#?}");
    assert!(members[0].contains("\"entries\":1"), "{members:#?}");
}

#[test]
fn probe_trim_members_ends_the_nested_pass_at_the_first_needed_archive() {
    let temp = setup_temp_dir();
    let staging = setup_temp_dir();
    let rom = staging.child("game.nds");
    fs::write(
        rom.path(),
        build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false),
    )
    .expect("nds fixture");
    let iso = write_gamecube_iso(&staging, "disc.iso");
    let roms = staging.child("a-roms.zip");
    pack_archive(roms.path(), &[rom.path()]);
    let discs = staging.child("b-discs.zip");
    pack_archive(discs.path(), &[&iso]);
    let outer = temp.child("outer.7z");
    pack_archive(outer.path(), &[roms.path(), discs.path()]);
    let outer_path = outer.path().to_str().expect("path");
    let output = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "probe",
            "--input",
            outer_path,
            "--trim-members",
            "--json",
        ],
        &[],
        0,
    );
    let members = nested_member_lines(&output.stderr);
    assert_eq!(members.len(), 1, "{members:#?}");
    assert!(members[0].contains("a-roms.zip"), "{members:#?}");
    assert_eq!(
        parse_single_json_line(&output.stdout)["details"]["trim_members"],
        serde_json::json!({"extract": ["a-roms.zip"], "gamecube_wii_discs": 0})
    );
    // Trim itself still reads both, so it can count the disc archive and skip it.
    let trim = command_output_with_env(
        &[
            "--log-level",
            "trace",
            "trim",
            "--input",
            outer_path,
            "--dry-run",
            "--json",
        ],
        &[],
        0,
    );
    assert_eq!(nested_member_lines(&trim.stderr).len(), 2);
}

/// A GBA ROM with `data` bytes of content, padded with 0xFF to `size`.
fn write_padded_gba(path: &Path, data: usize, size: usize) {
    let mut rom = vec![0x5A_u8; data];
    rom.resize(size, 0xFF);
    fs::write(path, rom).expect("GBA fixture");
}

fn path_str(path: &Path) -> &str {
    path.to_str().expect("UTF-8 path")
}

fn file_names(directory: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(directory)
        .expect("directory")
        .map(|entry| {
            let name = entry.expect("entry").file_name();
            name.into_string().expect("UTF-8 name")
        })
        .collect();
    names.sort();
    names
}

/// The human stderr of a run, without colour or progress lines.
fn human_stderr(args: &[&str], code: i32) -> String {
    let args = [args, &["--no-progress"]].concat();
    let output = command_output_with_env(&args, &[], code);
    assert!(output.stdout.is_empty(), "{output:?}");
    String::from_utf8(output.stderr).expect("UTF-8 stderr")
}

#[test]
fn trim_of_a_folder_runs_again_without_touching_its_own_outputs() {
    let temp = setup_temp_dir();
    let lib = temp.child("lib");
    fs::create_dir_all(lib.path()).expect("mkdir");
    write_padded_gba(lib.child("a.gba").path(), 5000, 0x4000);
    write_padded_gba(lib.child("b.gba").path(), 6000, 0x4000);
    let lib_s = path_str(lib.path());
    let output = |name: &str| lib.child(name).path().display().to_string();
    run_single_json_event(&["trim", lib_s, "--json"], 0);
    // An edit shows whether a later run writes the output again.
    fs::write(lib.child("a.trim.gba").path(), b"edited").expect("edit");

    let kept = json!([output("a.trim.gba"), output("b.trim.gba")]);
    for flags in [&["--json"][..], &["--dry-run", "--json"][..]] {
        let args = [&["trim", lib_s], flags].concat();
        let report = run_single_json_event(&args, 0);
        let details = &report["details"];
        assert_eq!(report["status"], "succeeded");
        assert_eq!(details["processed"], 2);
        assert_eq!(details["trimmed"], 0);
        assert_eq!(details["already_target"], 2);
        assert_eq!(details["kept_outputs"], kept);
        assert_eq!(details["skipped_outputs"], kept);
        assert_eq!(
            details["warnings"],
            json!([format!(
                "2 output(s) already exist and were left as they are; pass --force to write them again: `{}`, `{}`",
                output("a.trim.gba"),
                output("b.trim.gba")
            )])
        );
    }
    let stderr = human_stderr(&["trim", lib_s], 0);
    assert!(
        stderr.contains("warning: 2 output(s) already exist"),
        "{stderr}"
    );
    assert!(stderr.contains("trim: no files written"), "{stderr}");
    assert_eq!(
        fs::read(lib.child("a.trim.gba").path()).expect("kept output"),
        b"edited"
    );

    // A new ROM is trimmed on the next run.
    write_padded_gba(lib.child("c.gba").path(), 7000, 0x4000);
    let report = run_single_json_event(&["trim", lib_s, "--json"], 0);
    assert_eq!(report["details"]["processed"], 3);
    assert_eq!(report["details"]["trimmed"], 1);
    assert_eq!(report["details"]["already_target"], 2);

    let report = run_single_json_event(&["trim", lib_s, "--force", "--json"], 0);
    assert_eq!(report["details"]["trimmed"], 3);
    assert_eq!(report["details"].get("kept_outputs"), None);
    assert_eq!(
        report["details"]["skipped_outputs"],
        json!([
            output("a.trim.gba"),
            output("b.trim.gba"),
            output("c.trim.gba")
        ])
    );
    assert!(
        report["details"]["warnings"][0]
            .as_str()
            .expect("warning")
            .starts_with("3 file(s) were not used as input because they are the outputs"),
        "{report}"
    );
    assert_eq!(
        fs::read(lib.child("a.trim.gba").path()).expect("forced output"),
        vec![0x5A_u8; 5000]
    );
    assert_eq!(
        file_names(lib.path()),
        [
            "a.gba",
            "a.trim.gba",
            "b.gba",
            "b.trim.gba",
            "c.gba",
            "c.trim.gba"
        ]
    );
}

#[test]
fn trim_of_a_folder_runs_again_with_revert_and_custom_extensions() {
    for (flags, output) in [
        (&["--revert"][..], "game.untrim.gba"),
        (&["--extension", "small.{ext}"][..], "game.small.gba"),
        (&["--extension", "zip"][..], "game.zip"),
        (&["--extension", "bak"][..], "game.bak"),
    ] {
        let temp = setup_temp_dir();
        let lib = temp.child("lib");
        fs::create_dir_all(lib.path()).expect("mkdir");
        write_padded_gba(lib.child("game.gba").path(), 5000, 5100);
        let args = [&["trim", path_str(lib.path()), "--json"], flags].concat();
        assert_eq!(run_single_json_event(&args, 0)["details"]["trimmed"], 1);
        let first = fs::read(lib.child(output).path()).expect("output");
        let again = run_single_json_event(&args, 0);
        assert_eq!(again["details"]["processed"], 1, "{output}");
        assert_eq!(again["details"]["trimmed"], 0, "{output}");
        assert_eq!(
            again["details"]["kept_outputs"],
            json!([lib.child(output).path().display().to_string()])
        );
        assert_eq!(
            fs::read(lib.child(output).path()).expect("output"),
            first,
            "{output}"
        );
        let mut expected = ["game.gba", output];
        expected.sort_unstable();
        assert_eq!(file_names(lib.path()), expected);
    }
}

/// An `.iso` trimmed to `.xiso` writes a name that trims to itself.
#[test]
fn trim_of_an_xiso_folder_runs_again_without_replacing_a_same_named_original() {
    let temp = setup_temp_dir();
    let tree = temp.child("tree");
    let lib = temp.child("lib");
    fs::create_dir_all(tree.path()).expect("mkdir");
    fs::create_dir_all(lib.path()).expect("mkdir");
    fs::write(tree.child("default.xbe").path(), [7_u8; 4096]).expect("xbe");
    write_xiso_fixture_from_directory(tree.path(), lib.child("game.iso").path());
    let args = [
        "trim",
        path_str(lib.path()),
        "--extension",
        "xiso",
        "--json",
    ];
    run_single_json_event(&args, 0);
    let first = fs::read(lib.child("game.xiso").path()).expect("output");
    let again = run_single_json_event(&args, 0);
    assert_eq!(again["details"]["processed"], 1);
    assert_eq!(again["details"]["already_target"], 1);
    // `game.xiso` may be an original, so --force does not replace it.
    let forced = run_single_json_event(&[&args[..], &["--force"]].concat(), 1);
    assert!(
        forced["label"]
            .as_str()
            .expect("label")
            .contains("would overwrite input"),
        "{forced}"
    );
    assert_eq!(
        fs::read(lib.child("game.xiso").path()).expect("output"),
        first
    );
}

#[test]
fn trim_never_drops_a_file_that_only_looks_like_an_output() {
    let temp = setup_temp_dir();
    let lib = temp.child("lib");
    fs::create_dir_all(lib.path()).expect("mkdir");
    let rom = lib.child("a.gba");
    let output = lib.child("a.trim.gba");
    write_padded_gba(rom.path(), 5000, 0x4000);
    write_padded_gba(output.path(), 6000, 0x4000);

    // Named files keep the refusals, and nothing is written.
    let before = fs::read(output.path()).expect("output");
    let label = |args: &[&str]| {
        run_single_json_event(&[&["trim", "--json"], args].concat(), 1)["label"]
            .as_str()
            .expect("label")
            .to_string()
    };
    let both = label(&[path_str(rom.path()), path_str(output.path())]);
    assert!(both.contains("would overwrite input"), "{both}");
    let one = label(&[path_str(rom.path())]);
    assert!(one.contains("refusing to overwrite"), "{one}");
    assert_eq!(fs::read(output.path()).expect("output"), before);

    // Without its source, the same name is an ordinary ROM.
    fs::remove_file(rom.path()).expect("remove");
    let report = run_single_json_event(&["trim", path_str(lib.path()), "--json"], 0);
    assert_eq!(report["details"]["trimmed"], 1);
    assert_eq!(report["details"].get("skipped_outputs"), None);
    assert!(lib.child("a.trim.trim.gba").path().exists());

    // Two archives that name each other's output are both originals: neither is dropped.
    let swapped = temp.child("swapped");
    fs::create_dir_all(swapped.path()).expect("mkdir");
    for (archive, member) in [("a.zip", "b.gba"), ("b.zip", "a.gba")] {
        write_padded_gba(temp.child(member).path(), 5000, 0x4000);
        pack_archive(swapped.child(archive).path(), &[temp.child(member).path()]);
    }
    let swapped = label(&[path_str(swapped.path()), "--extension", "zip"]);
    assert!(swapped.contains("would overwrite input"), "{swapped}");
}

#[test]
fn trim_hides_filter_from_help_but_still_accepts_it() {
    let help = String::from_utf8(command_stdout(&["trim", "--help"], 0)).expect("UTF-8");
    assert!(!help.contains("--filter"), "{help}");
    assert!(help.contains("--no-filter"), "{help}");
    let temp = setup_temp_dir();
    let rom = temp.child("a.gba");
    write_padded_gba(rom.path(), 5000, 0x4000);
    let report = run_single_json_event(
        &["trim", path_str(rom.path()), "--filter", "rom", "--json"],
        0,
    );
    assert_eq!(report["details"]["trimmed"], 1);
    let refused = run_single_json_event(
        &["trim", path_str(rom.path()), "--filter", "patch", "--json"],
        2,
    );
    assert_eq!(
        refused["label"],
        "validation failed: trim does not support a patch-only archive filter; omit --filter, or use --no-filter to consider every file [cli.invalid_arguments]"
    );
}

#[test]
fn trim_reports_every_failed_file() {
    let temp = setup_temp_dir();
    let lib = temp.child("lib");
    fs::create_dir_all(lib.path()).expect("mkdir");
    let bad = [lib.child("a.nds"), lib.child("b.nds")];
    for rom in &bad {
        fs::write(rom.path(), [1_u8; 100]).expect("bad ROM");
    }
    write_padded_gba(lib.child("c.gba").path(), 5000, 0x4000);
    let reason = |rom: &assert_fs::fixture::ChildPath| {
        format!(
            "input is too small to contain a valid NDS/DSi header: `{}`",
            rom.path().display()
        )
    };
    let error_line = |rom: &assert_fs::fixture::ChildPath| {
        format!("error: {}: {}", rom.path().display(), reason(rom))
    };

    assert_eq!(
        human_stderr(&["trim", path_str(bad[0].path())], 1).trim_end(),
        error_line(&bad[0])
    );
    let lib_s = path_str(lib.path());
    assert_eq!(
        human_stderr(&["trim", lib_s, "--dry-run"], 1)
            .lines()
            .collect::<Vec<_>>(),
        [
            error_line(&bad[0]),
            error_line(&bad[1]),
            "2 of 3 files would fail to trim; 1 would be trimmed, 0 already trimmed".to_string(),
        ]
    );
    let report = run_single_json_event(&["trim", lib_s, "--json"], 1);
    assert_eq!(
        report["label"],
        format!(
            "2 of 3 files failed to trim; 1 trimmed, 0 already trimmed; first failure: {}: validation failed: {}",
            bad[0].path().display(),
            reason(&bad[0])
        )
    );
    let details = &report["details"];
    assert_eq!(details["failed"], 2);
    assert_eq!(details["trimmed"], 1);
    assert_eq!(details["changed"], 1);
    assert_eq!(
        details["failures"],
        json!(
            bad.iter()
                .map(|rom| json!({
                    "path": rom.path().display().to_string(),
                    "message": format!("validation failed: {}", reason(rom)),
                    "error_kind": "validation",
                }))
                .collect::<Vec<_>>()
        )
    );

    // A ROM inside an archive is named by the archive, not by its deleted temporary copy.
    let archive = temp.child("bad.zip");
    pack_archive(archive.path(), &[bad[0].path()]);
    let report = run_single_json_event(&["trim", path_str(archive.path()), "--json"], 1);
    assert_eq!(
        report["details"]["failures"],
        json!([{
            "path": archive.path().display().to_string(),
            "member": "a.nds",
            "message": "validation failed: input is too small to contain a valid NDS/DSi header: `a.nds`",
            "error_kind": "validation",
        }])
    );
    assert_eq!(
        human_stderr(&["trim", path_str(archive.path())], 1).trim_end(),
        format!(
            "error: {} (a.nds): input is too small to contain a valid NDS/DSi header: `a.nds`",
            archive.path().display()
        )
    );
}

#[test]
fn trim_reports_the_trimmed_count_under_one_name() {
    let temp = setup_temp_dir();
    let rom = temp.child("a.gba");
    write_padded_gba(rom.path(), 5000, 0x4000);
    let dry = run_single_json_event(&["trim", path_str(rom.path()), "--dry-run", "--json"], 0);
    assert_eq!(dry["details"]["trimmed"], 1);
    assert_eq!(dry["details"]["would_change"], 1);
    let real = run_single_json_event(&["trim", path_str(rom.path()), "--json"], 0);
    assert_eq!(real["details"]["trimmed"], 1);
    assert_eq!(real["details"]["changed"], 1);
}

#[test]
fn trim_in_place_leaves_an_archive_with_nothing_to_trim_alone() {
    let temp = setup_temp_dir();
    let rom = temp.child("game.gba");
    let note = temp.child("readme.txt");
    let archive = temp.child("game.zip");
    fs::write(rom.path(), [0x5A_u8; 5000]).expect("rom");
    fs::write(note.path(), b"keep me").expect("note");
    pack_archive(archive.path(), &[rom.path(), note.path()]);
    // A trailing byte survives only when the archive is not rebuilt.
    let mut bytes = fs::read(archive.path()).expect("archive");
    let comment_length = bytes.len() - 2;
    bytes[comment_length] = 1;
    bytes.push(b'!');
    fs::write(archive.path(), &bytes).expect("archive comment");

    // The other file would need --yes, but only for a rebuild.
    for flags in [&["--json"][..], &["--json", "--revert-marker"][..]] {
        let args = [&["trim", "--in-place", path_str(archive.path())], flags].concat();
        let report = run_single_json_event(&args, 0);
        assert_eq!(report["details"]["already_target"], 1);
        assert_eq!(report["details"]["trimmed"], 0);
        assert_eq!(fs::read(archive.path()).expect("archive"), bytes);
    }
}

#[cfg(unix)]
#[test]
fn trim_in_place_repack_keeps_the_archive_mode_and_symlink() {
    use std::os::unix::fs::PermissionsExt as _;

    let temp = setup_temp_dir();
    let rom = temp.child("game.gba");
    let archive = temp.child("game.zip");
    let link = temp.child("link.zip");
    write_padded_gba(rom.path(), 5000, 0x4000);
    pack_archive(archive.path(), &[rom.path()]);
    fs::set_permissions(archive.path(), fs::Permissions::from_mode(0o600)).expect("mode");
    std::os::unix::fs::symlink("game.zip", link.path()).expect("symlink");

    let report = run_single_json_event(&["trim", "--in-place", path_str(link.path()), "--json"], 0);
    assert_eq!(report["details"]["trimmed"], 1);
    let metadata = fs::symlink_metadata(link.path()).expect("link");
    assert!(metadata.file_type().is_symlink());
    let mode = fs::metadata(archive.path())
        .expect("archive")
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o600);
    assert_eq!(
        archive_files(archive.path(), temp.child("out").path()),
        std::collections::BTreeMap::from([(PathBuf::from("game.gba"), vec![0x5A_u8; 5000])])
    );
    assert_eq!(
        file_names(temp.path()),
        ["game.gba", "game.zip", "link.zip", "out"]
    );
}

/// `two.zip` holding `a.gba` and `b.gba`, both padded to trim.
fn two_rom_archive(temp: &TempDir) -> PathBuf {
    let inputs = temp.child("inputs");
    fs::create_dir(inputs.path()).expect("inputs folder");
    let archive = temp.child("two.zip").path().to_path_buf();
    for name in ["a.gba", "b.gba"] {
        fs::write(
            inputs.path().join(name),
            build_test_padded_rom(0x3456, 0x4000, 0x00),
        )
        .expect("ROM fixture");
    }
    command_stdout(
        &[
            "compress",
            path_str(&inputs.path().join("a.gba")),
            path_str(&inputs.path().join("b.gba")),
            "-o",
            path_str(&archive),
        ],
        0,
    );
    archive
}

#[test]
fn trim_select_picks_the_rom_inside_an_archive() {
    let temp = setup_temp_dir();
    let archive = two_rom_archive(&temp);

    let report = run_single_json_event(
        &["trim", path_str(&archive), "--select", "b.gba", "--json"],
        0,
    );

    assert_eq!(report["details"]["trimmed"], 1, "{report}");
    assert!(temp.child("b.trim.gba").path().exists());
    assert!(!temp.child("a.trim.gba").path().exists());
}

#[test]
fn trim_select_in_place_trims_one_rom_and_keeps_the_other() {
    let temp = setup_temp_dir();
    let archive = two_rom_archive(&temp);

    run_single_json_event(
        &[
            "trim",
            path_str(&archive),
            "-s",
            "b.gba",
            "--in-place",
            // The other ROM is rewritten too, which the repack asks about.
            "--yes",
            "--json",
        ],
        0,
    );

    let files = archive_files(&archive, temp.child("unpacked").path());
    let sizes = files
        .iter()
        .map(|(name, bytes)| (name.display().to_string(), bytes.len()))
        .collect::<Vec<_>>();
    assert_eq!(
        sizes,
        [("a.gba".to_string(), 0x4000), ("b.gba".to_string(), 0x3456)]
    );
}

#[test]
fn trim_select_that_picks_nothing_writes_nothing() {
    let temp = setup_temp_dir();
    let archive = two_rom_archive(&temp);
    let loose = temp.child("loose.gba");
    fs::write(loose.path(), build_test_padded_rom(0x3456, 0x4000, 0x00)).expect("ROM fixture");

    for (args, message, code) in [
        (
            vec![path_str(&archive), "--select", "c.gba"],
            "requested selections were not found: c.gba",
            1,
        ),
        (
            vec![path_str(loose.path()), "--select", "*.gba"],
            "is not one",
            1,
        ),
        // Two flags that cannot be combined are a usage mistake.
        (
            vec![path_str(&archive), "--select", "b.gba", "--no-extract"],
            "--no-extract opens none",
            2,
        ),
    ] {
        let args = [vec!["trim"], args, vec!["--json"]].concat();
        let report = run_single_json_event(&args, code);
        let label = report["label"].as_str().expect("label");
        assert!(label.contains(message), "{args:?}: {label}");
    }
    for output in ["a.trim.gba", "b.trim.gba", "loose.trim.gba"] {
        assert!(!temp.child(output).path().exists(), "{output}");
    }
}

/// A trim that runs out of disk leaves no output for a rerun to count as done, and `--force`
/// keeps the file it was going to replace.
#[cfg(unix)]
#[test]
fn a_full_disk_leaves_no_partial_trim_output() {
    const LIMIT: u64 = 4096;
    for name in ["game.nds", "game.xiso"] {
        let temp = setup_temp_dir();
        let folder = temp.child("roms");
        fs::create_dir_all(folder.path()).expect("folder");
        let source = folder.child(name).path().to_path_buf();
        if name == "game.nds" {
            let rom = build_test_nds_rom(0x00, 0x3000, 0x3000, 0x5000, false);
            fs::write(&source, rom).expect("fixture");
        } else {
            let tree = temp.child("tree");
            fs::create_dir_all(tree.path()).expect("tree");
            write_xiso_fixture_from_directory(tree.path(), &source);
        }
        let folder = folder.path().to_str().expect("path");
        let output = source.with_file_name(name.replace('.', ".trim."));

        let failed = output_with_file_size_limit(&["trim", "--input", folder], LIMIT);
        assert_eq!(failed.status.code(), Some(1), "{name}: {failed:?}");
        assert!(!output.exists(), "{name}: a partial output was left");
        command_stdout(&["trim", "--input", folder, "--json"], 0);
        let trimmed = fs::metadata(&output).expect("rerun output").len();
        assert!(trimmed > LIMIT, "{name}: {trimmed}");

        fs::write(&output, b"original").expect("existing output");
        let args = [
            "trim",
            "--input",
            source.to_str().expect("path"),
            "--output",
            output.to_str().expect("path"),
            "--force",
        ];
        let failed = output_with_file_size_limit(&args, LIMIT);
        assert_eq!(failed.status.code(), Some(1), "{name}: {failed:?}");
        assert_eq!(fs::read(&output).expect("kept"), b"original", "{name}");
    }
}
