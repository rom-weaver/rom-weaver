//! The `header` commands and the ROM header fields of `probe`, end to end through the CLI.
//!
//! Each header command must give the same bytes as the matching `patch apply`
//! option run with an empty IPS patch, so the fixtures here are applied both
//! ways and compared byte for byte.

use super::shared::*;

const EMPTY_IPS: &[u8] = b"PATCHEOF";

/// The boot logo a Game Boy header must carry to be recognised.
const NINTENDO_LOGO: [u8; 48] = [
    0xCE, 0xED, 0x66, 0x66, 0xCC, 0x0D, 0x00, 0x0B, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0C, 0x00, 0x0D,
    0x00, 0x08, 0x11, 0x1F, 0x88, 0x89, 0x00, 0x0E, 0xDC, 0xCC, 0x6E, 0xE6, 0xDD, 0xDD, 0xD9, 0x99,
    0xBB, 0xBB, 0x67, 0x63, 0x6E, 0x0E, 0xEC, 0xCC, 0xDD, 0xDC, 0x99, 0x9F, 0xBB, 0xB9, 0x33, 0x3E,
];

/// A 512 KiB SNES LoROM with a USA header and a wrong checksum.
fn snes_lorom() -> Vec<u8> {
    let mut rom = vec![0xA5_u8; 0x8_0000];
    let header = 0x7FC0;
    rom[header..header + 21].copy_from_slice(b"SMOKE TEST CART      ");
    rom[header + 0x15] = 0x20;
    rom[header + 0x16] = 0x02;
    rom[header + 0x17] = 0x09;
    rom[header + 0x18] = 0x03;
    rom[header + 0x19] = 0x01;
    rom[header + 0x1A] = 0x33;
    rom[header + 0x1C..header + 0x20].copy_from_slice(&[0xFF, 0xFF, 0x00, 0x00]);
    rom
}

/// A 32 KiB Game Boy Color ROM with a wrong header checksum.
fn game_boy_color() -> Vec<u8> {
    let mut rom = vec![0_u8; 0x8000];
    rom[0x104..0x134].copy_from_slice(&NINTENDO_LOGO);
    rom[0x134..0x13D].copy_from_slice(b"SMOKETEST");
    rom[0x143] = 0x80;
    rom[0x147] = 0x03;
    rom[0x149] = 0x02;
    rom[0x14A] = 0x01;
    rom[0x14B] = 0x33;
    rom[0x14D] = 0x00;
    rom
}

/// A 1 MiB big-endian (z64) N64 ROM.
fn n64_z64() -> Vec<u8> {
    let mut rom = vec![0_u8; 0x10_0000];
    rom[0..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    rom[0x20..0x34].copy_from_slice(b"SMOKE TEST N64      ");
    rom[0x3B..0x3F].copy_from_slice(b"NSME");
    for (index, byte) in rom.iter_mut().enumerate().skip(0x1000) {
        *byte = (index % 251) as u8;
    }
    rom
}

fn swap_16(bytes: &[u8]) -> Vec<u8> {
    bytes
        .chunks_exact(2)
        .flat_map(|pair| [pair[1], pair[0]])
        .collect()
}

fn swap_32(bytes: &[u8]) -> Vec<u8> {
    bytes
        .chunks_exact(4)
        .flat_map(|word| [word[3], word[2], word[1], word[0]])
        .collect()
}

fn path_str(path: &Path) -> &str {
    path.to_str().expect("utf8 path")
}

fn write_fixture(temp: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let path = temp.child(name).path().to_path_buf();
    fs::write(&path, bytes).expect("write fixture");
    path
}

fn apply_empty_patch(temp: &TempDir, input: &Path, output: &Path, options: &[&str]) {
    let patch = write_fixture(temp, "empty.ips", EMPTY_IPS);
    let mut args = vec![
        "patch",
        "apply",
        "--input",
        path_str(input),
        "--patch",
        path_str(&patch),
        "--output",
        path_str(output),
        "--no-compress",
        "--json",
    ];
    args.extend_from_slice(options);
    command_stdout(&args, 0);
}

fn run_tool(args: &[&str]) -> Value {
    let mut full = vec!["--json"];
    full.extend_from_slice(args);
    run_single_json_event(&full, 0)
}

#[test]
fn header_remove_matches_patch_apply_strip() {
    let temp = setup_temp_dir();
    let rom = snes_lorom();
    let mut headered = vec![0_u8; 512];
    headered.extend_from_slice(&rom);
    let input = write_fixture(&temp, "game.smc", &headered);
    let tool_output = temp.child("tool.sfc").path().to_path_buf();
    let patch_output = temp.child("patch.sfc").path().to_path_buf();

    let json = run_tool(&[
        "header",
        "remove",
        "--input",
        path_str(&input),
        "--output",
        path_str(&tool_output),
    ]);
    assert_eq!(json["command"], "header-remove");
    assert_eq!(json["details"]["header"]["kind"], "snes-copier");
    assert_eq!(json["details"]["header"]["bytes"], 512);

    apply_empty_patch(&temp, &input, &patch_output, &["--output-header", "strip"]);
    let tool_bytes = fs::read(&tool_output).expect("tool output");
    assert_eq!(tool_bytes, rom);
    assert_eq!(tool_bytes, fs::read(&patch_output).expect("patch output"));
}

#[test]
fn header_remove_rejects_rom_without_header() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "game.gbc", &game_boy_color());
    let output = temp.child("out.gbc");
    command_stdout(
        &[
            "--json",
            "header",
            "remove",
            "--input",
            path_str(&input),
            "--output",
            path_str(output.path()),
        ],
        1,
    );
    assert!(!output.path().exists());
}

#[test]
fn header_add_restores_copied_and_blank_headers() {
    let temp = setup_temp_dir();
    let rom = snes_lorom();
    let mut header = vec![0_u8; 512];
    header[0] = 0x40;
    header[8] = 0xAA;
    header[9] = 0xBB;
    header[10] = 0x04;
    let mut headered = header.clone();
    headered.extend_from_slice(&rom);
    let donor = write_fixture(&temp, "donor.smc", &headered);
    let input = write_fixture(&temp, "game.sfc", &rom);

    let from_output = temp.child("from.smc").path().to_path_buf();
    run_tool(&[
        "header",
        "add",
        "--input",
        path_str(&input),
        "--from",
        path_str(&donor),
        "--output",
        path_str(&from_output),
    ]);
    assert_eq!(fs::read(&from_output).expect("from output"), headered);

    let blank_output = temp.child("blank.smc").path().to_path_buf();
    run_tool(&[
        "header",
        "add",
        "--input",
        path_str(&input),
        "--blank",
        "snes",
        "--output",
        path_str(&blank_output),
    ]);
    let mut expected = vec![0_u8; 512];
    expected.extend_from_slice(&rom);
    assert_eq!(fs::read(&blank_output).expect("blank output"), expected);

    // A ROM that already has a header is refused.
    command_stdout(
        &[
            "--json",
            "header",
            "add",
            "--input",
            path_str(&donor),
            "--blank",
            "snes",
            "--output",
            path_str(temp.child("twice.smc").path()),
        ],
        1,
    );
}

#[test]
fn convert_changes_n64_byte_order_between_all_orders() {
    let temp = setup_temp_dir();
    let z64 = n64_z64();
    let input = write_fixture(&temp, "game.z64", &z64);
    let mut from = input;
    for (name, expected) in [
        ("game.v64", swap_16(&z64)),
        ("game.n64", swap_32(&z64)),
        ("back.z64", z64.clone()),
    ] {
        let output = temp.child(name).path().to_path_buf();
        run_tool(&[
            "convert",
            "--input",
            path_str(&from),
            "--output",
            path_str(&output),
        ]);
        assert!(
            fs::read(&output).expect("converted ROM") == expected,
            "{name}: wrong byte order"
        );
        from = output;
    }
}

#[test]
fn repair_checksum_matches_patch_apply_repair() {
    let temp = setup_temp_dir();
    for (name, rom, extra) in [
        ("game.gbc", game_boy_color(), &[][..]),
        ("game.sfc", snes_lorom(), &[][..]),
        (
            "game.smc",
            [vec![0_u8; 512], snes_lorom()].concat(),
            &["--output-header", "keep"][..],
        ),
    ] {
        let input = write_fixture(&temp, name, &rom);
        let tool_output = temp.child(format!("tool-{name}")).path().to_path_buf();
        let patch_output = temp.child(format!("patch-{name}")).path().to_path_buf();
        run_tool(&[
            "header",
            "repair",
            "--input",
            path_str(&input),
            "--output",
            path_str(&tool_output),
        ]);
        let mut options = vec!["--repair-checksum"];
        options.extend_from_slice(extra);
        apply_empty_patch(&temp, &input, &patch_output, &options);
        let tool_bytes = fs::read(&tool_output).expect("tool output");
        assert!(tool_bytes != rom, "{name}: checksum should change");
        assert!(
            tool_bytes == fs::read(&patch_output).expect("patch output"),
            "{name}: tool and patch apply differ"
        );

        let info = run_tool(&["probe", "--input", path_str(&tool_output)]);
        assert_eq!(
            info["details"]["rom_info"]["checksum"]["valid"], true,
            "{name}: repaired checksum should be valid"
        );
    }
}

#[test]
fn probe_shows_snes_header_fields() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "game.smc", &[vec![0_u8; 512], snes_lorom()].concat());
    let json = run_tool(&["probe", "--input", path_str(&input)]);
    assert_eq!(json["command"], "probe");
    assert_eq!(json["format"], "rom-header");
    let info = &json["details"]["rom_info"];
    assert_eq!(info["system"], "snes");
    assert_eq!(info["title"], "SMOKE TEST CART");
    assert_eq!(info["region"], "USA");
    assert_eq!(info["rom_size_bytes"], 0x8_0000);
    assert_eq!(info["save_size_bytes"], 8192);
    assert_eq!(info["removable_header"]["kind"], "snes-copier");
    assert_eq!(info["checksum"]["valid"], false);
    assert!(info["checksum"]["expected"].is_string());
}

#[test]
fn probe_reads_the_extended_snes_header_of_an_exhirom_image() {
    let temp = setup_temp_dir();
    let mut rom = vec![0xA5_u8; 0x60_0000];
    let header = 0x40_FFC0;
    let lorom = snes_lorom();
    rom[header..header + 0x20].copy_from_slice(&lorom[0x7FC0..0x7FE0]);
    rom[header + 0x15] = 0x25;
    rom[header + 0x16] = 0xF3;
    rom[header - 0x10..header - 0x0A].copy_from_slice(b"01ABCD");
    rom[header - 1] = 0x10;
    let input = write_fixture(&temp, "game.sfc", &rom);
    let json = run_tool(&["probe", "--input", path_str(&input)]);
    let info = &json["details"]["rom_info"];
    assert_eq!(info["maker"], "01", "{info}");
    assert_eq!(info["game_code"], "ABCD", "{info}");
    assert_eq!(info["cartridge_type"], "ROM+CX4", "{info}");
}

#[test]
fn probe_reads_byte_swapped_n64() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "game.v64", &swap_16(&n64_z64()));
    let json = run_tool(&["probe", "--input", path_str(&input)]);
    let info = &json["details"]["rom_info"];
    assert_eq!(info["system"], "n64");
    assert_eq!(info["title"], "SMOKE TEST N64");
    assert_eq!(info["game_code"], "NSME");
    assert_eq!(info["byte_order"], "byte-swapped");
}

#[test]
fn probe_rejects_unknown_files() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "notes.bin", &[0x11_u8; 4096]);
    command_stdout(&["--json", "probe", "--input", path_str(&input)], 1);
}

#[test]
fn probe_prints_header_fields_without_the_raw_details() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "game.sfc", &snes_lorom());
    let shown = String::from_utf8(command_stdout(&["probe", path_str(&input)], 0)).expect("utf8");
    for line in [
        "SMOKE TEST CART",
        "USA",
        "512 KiB (524288 bytes)",
        "invalid, expected",
    ] {
        assert!(shown.contains(line), "missing `{line}` in:\n{shown}");
    }
    assert!(!shown.contains("Rom info"), "{shown}");
}

#[test]
fn probe_reads_no_cartridge_header_from_a_disc_image() {
    let temp = setup_temp_dir();
    // A Mega CD disc also carries the Mega Drive system name at 0x100.
    let mut disc = vec![0_u8; 0x1_0000];
    disc[..16].copy_from_slice(b"SEGADISCSYSTEM  ");
    disc[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
    let input = write_fixture(&temp, "disc.iso", &disc);
    let json = run_tool(&["probe", "--input", path_str(&input)]);
    assert!(json["details"]["rom_info"].is_null(), "{json}");
}

/// Each `header` command with a ROM it accepts.
fn edit_commands(temp: &TempDir) -> Vec<(Vec<String>, PathBuf)> {
    let rom = write_fixture(temp, "game.sfc", &snes_lorom());
    let headered = write_fixture(temp, "game.smc", &[vec![0; 512], snes_lorom()].concat());
    [
        (&["remove"][..], headered),
        (&["add", "--blank", "snes"][..], rom.clone()),
        (&["repair"][..], rom),
    ]
    .into_iter()
    .map(|(command, input)| {
        let mut args = vec!["header".to_string()];
        args.extend(command.iter().map(|arg| (*arg).to_string()));
        args.extend(["--input".to_string(), path_str(&input).to_string()]);
        (args, input)
    })
    .collect()
}

fn with_output<'a>(command: &'a [String], output: &'a Path, extra: &[&'a str]) -> Vec<&'a str> {
    let mut args: Vec<&str> = command.iter().map(String::as_str).collect();
    args.extend(["--output", path_str(output)]);
    args.extend_from_slice(extra);
    args
}

/// Runs `args` expecting a failure, and returns the reported message.
fn failure_label(args: &[&str]) -> String {
    let mut full = vec!["--json"];
    full.extend_from_slice(args);
    let failed = run_single_json_event(&full, 1);
    failed["label"].as_str().expect("label").to_string()
}

#[test]
fn header_commands_guard_their_output() {
    let temp = setup_temp_dir();
    let existing = write_fixture(&temp, "existing.bin", b"keep me");
    let directory = temp.child("directory").path().to_path_buf();
    fs::create_dir(&directory).expect("directory");

    for (command, input) in edit_commands(&temp) {
        let original = fs::read(&input).expect("input");
        for dry_run in [&[][..], &["--dry-run"][..]] {
            for output in [&input, &existing, &directory] {
                let mut extra = vec!["--json"];
                extra.extend_from_slice(dry_run);
                command_stdout(&with_output(&command, output, &extra), 1);
            }
            let mut extra = vec!["--json", "--force"];
            extra.extend_from_slice(dry_run);
            command_stdout(&with_output(&command, &input, &extra), 1);
            command_stdout(&with_output(&command, &directory, &extra), 1);
        }
        assert_eq!(fs::read(&input).expect("input"), original, "{command:?}");
        assert_eq!(fs::read(&existing).expect("existing"), b"keep me");

        let forced = write_fixture(&temp, "forced.bin", b"replace me");
        command_stdout(
            &with_output(&command, &forced, &["--json", "--force", "--dry-run"]),
            0,
        );
        assert_eq!(fs::read(&forced).expect("forced"), b"replace me");
        command_stdout(&with_output(&command, &forced, &["--json", "--force"]), 0);
        assert_ne!(fs::read(&forced).expect("forced"), b"replace me");
    }
}

#[test]
fn header_commands_do_not_repeat_the_output_they_were_given() {
    let temp = setup_temp_dir();
    for (index, (command, _)) in edit_commands(&temp).into_iter().enumerate() {
        let output = temp.child(format!("out-{index}.bin")).path().to_path_buf();
        let stdout = command_stdout(&with_output(&command, &output, &[]), 0);
        assert_eq!(String::from_utf8_lossy(&stdout), "", "{command:?}");
        assert!(output.is_file(), "{command:?}");
    }
}

#[test]
fn header_add_never_writes_over_its_header_source() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "game.sfc", &snes_lorom());
    let donor_bytes = [vec![0; 512], snes_lorom()].concat();
    let donor = write_fixture(&temp, "donor.smc", &donor_bytes);
    for extra in [&[][..], &["--force"][..], &["--force", "--dry-run"][..]] {
        let mut args = vec![
            "--json",
            "header",
            "add",
            "--input",
            path_str(&input),
            "--from",
            path_str(&donor),
            "--output",
            path_str(&donor),
        ];
        args.extend_from_slice(extra);
        command_stdout(&args, 1);
        assert!(fs::read(&donor).expect("donor") == donor_bytes);
    }
}

#[test]
fn header_commands_stream_to_stdout() {
    let temp = setup_temp_dir();
    for (command, _) in edit_commands(&temp) {
        let file = temp.child("to-file.bin").path().to_path_buf();
        command_stdout(&with_output(&command, &file, &["--force", "--json"]), 0);
        let streamed = command_stdout(&with_output(&command, Path::new("-"), &[]), 0);
        assert!(
            streamed == fs::read(&file).expect("file output"),
            "{command:?}"
        );
        for refused in ["--json", "--dry-run"] {
            command_stdout(&with_output(&command, Path::new("-"), &[refused]), 2);
        }
    }
}

#[test]
fn header_add_refuses_an_unrecognised_copier_header() {
    let temp = setup_temp_dir();
    for name in ["game.fig", "game.swc", "game.gd3"] {
        let input = write_fixture(&temp, name, &[vec![0x5A; 512], snes_lorom()].concat());
        let output = temp.child(format!("added-{name}")).path().to_path_buf();
        let label = failure_label(&[
            "header",
            "add",
            "--input",
            path_str(&input),
            "--blank",
            "snes",
            "--output",
            path_str(&output),
        ]);
        assert!(label.contains("copier header already"), "{label}");
        assert!(!output.exists());
    }
}

#[test]
fn header_add_refuses_an_empty_file() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "empty.sfc", &[]);
    let output = temp.child("added.smc").path().to_path_buf();
    let label = failure_label(&[
        "header",
        "add",
        "--input",
        path_str(&input),
        "--blank",
        "snes",
        "--output",
        path_str(&output),
    ]);
    assert!(label.contains("is empty"), "{label}");
    assert!(!output.exists());
}

#[test]
fn header_remove_refuses_a_file_that_only_starts_with_zeros() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "disc.iso", &vec![0_u8; 0x10_000]);
    let output = temp.child("stripped.iso").path().to_path_buf();
    for extra in [&[][..], &["--dry-run"][..]] {
        let mut args = vec![
            "header",
            "remove",
            "--input",
            path_str(&input),
            "--output",
            path_str(&output),
        ];
        args.extend_from_slice(extra);
        let label = failure_label(&args);
        assert!(label.contains("no removable header"), "{label}");
        assert!(!output.exists());
    }

    // Nor does `probe` offer to remove one.
    let shown = command_stdout(&["--json", "probe", "--input", path_str(&input)], 0);
    assert!(!String::from_utf8_lossy(&shown).contains("removable_header"));
}

#[test]
fn header_remove_dry_run_reports_a_missing_header() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "game.sfc", &snes_lorom());
    let output = temp.child("stripped.sfc").path().to_path_buf();
    let label = failure_label(&[
        "header",
        "remove",
        "--input",
        path_str(&input),
        "--output",
        path_str(&output),
        "--dry-run",
    ]);
    assert!(label.contains("removable ROM header"), "{label}");
}

#[test]
fn header_add_without_a_source_names_both_flags() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "game.sfc", &snes_lorom());
    let output = temp.child("added.smc").path().to_path_buf();
    let refused = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["header", "add", "--input", path_str(&input)])
        .args(["--output", path_str(&output)])
        .output()
        .expect("run");
    assert_eq!(refused.status.code(), Some(2));
    let message = String::from_utf8_lossy(&refused.stderr);
    assert!(message.contains("--blank <SYSTEM>"), "{message}");
}

/// Zips `files` with the CLI itself.
fn zip_fixture(temp: &TempDir, name: &str, files: &[(&str, &[u8])]) -> PathBuf {
    let archive = temp.child(name).path().to_path_buf();
    let inputs: Vec<PathBuf> = files
        .iter()
        .map(|(file, bytes)| write_fixture(temp, file, bytes))
        .collect();
    let mut args = vec!["compress", "--output", path_str(&archive)];
    for input in &inputs {
        args.extend(["--input", path_str(input)]);
    }
    command_stdout(&args, 0);
    archive
}

#[test]
fn archive_errors_name_the_archive_and_the_rom_inside_it() {
    let temp = setup_temp_dir();
    let archive = zip_fixture(&temp, "roms.zip", &[("snes-bad.sfc", &snes_lorom())]);
    let output = temp.child("out.sfc").path().to_path_buf();
    let message = failure_label(&[
        "header",
        "remove",
        "--input",
        path_str(&archive),
        "--output",
        path_str(&output),
    ]);
    assert!(
        message.contains(&format!("`snes-bad.sfc` in `{}`", archive.display())),
        "{message}"
    );
}

#[test]
fn probe_reports_the_archive_path_and_size_of_the_rom_it_read() {
    let temp = setup_temp_dir();
    let headered = [vec![0x5A; 512], snes_lorom()].concat();
    let archive = zip_fixture(&temp, "one.zip", &[("game [!].smc", &headered)]);
    for select in [&[][..], &["--select", "game [!].smc"][..]] {
        let mut args = vec!["probe", "--input", path_str(&archive)];
        args.extend_from_slice(select);
        let info = run_tool(&args);
        let info = &info["details"]["rom_info"];
        assert_eq!(info["extracted_name"], "game [!].smc");
        assert_eq!(info["extracted_path"], "game [!].smc");
        assert_eq!(info["has_copier_header_size"], true);
    }

    let plain = write_fixture(&temp, "plain.sfc", &snes_lorom());
    let info = run_tool(&["probe", "--input", path_str(&plain)]);
    let info = &info["details"]["rom_info"];
    assert!(info["extracted_name"].is_null());
    assert!(info["extracted_path"].is_null());
    assert!(info["has_copier_header_size"].is_null());
}

#[test]
fn header_commands_count_an_archives_roms_before_extracting_them() {
    let temp = setup_temp_dir();
    let rom = snes_lorom();
    let archive = zip_fixture(&temp, "two.zip", &[("a.sfc", &rom), ("b.sfc", &rom)]);
    let output = temp.child("out.sfc").path().to_path_buf();
    let events = command_stdout(
        &[
            "--json",
            "header",
            "repair",
            "--input",
            path_str(&archive),
            "--output",
            path_str(&output),
        ],
        1,
    );
    let events = String::from_utf8_lossy(&events);
    assert!(events.contains("extract.ambiguous_entries"), "{events}");
    assert!(events.contains("`a.sfc`, `b.sfc`"), "{events}");
    assert!(!events.contains("extracting ROM payload"), "{events}");
    assert!(!output.exists());
}

#[test]
fn probe_reads_no_cartridge_header_from_a_raw_sega_cd_track() {
    let temp = setup_temp_dir();
    // A raw 2352-byte sector keeps the disc identifier behind its 16-byte sync header.
    let mut track = vec![0_u8; 0x4000];
    track[16..32].copy_from_slice(b"SEGADISCSYSTEM  ");
    track[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
    let input = write_fixture(&temp, "track01.bin", &track);
    let shown = command_stdout(&["--json", "probe", "--input", path_str(&input)], 0);
    assert!(!String::from_utf8_lossy(&shown).contains("rom_info"));
}

#[test]
fn probe_lists_a_mega_drive_console_name_once() {
    let temp = setup_temp_dir();
    let mut rom = vec![0_u8; 0x1000];
    rom[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
    let input = write_fixture(&temp, "game.md", &rom);
    let info = run_tool(&["probe", "--input", path_str(&input)]);
    let fields = info["details"]["rom_info"]["fields"]
        .as_array()
        .expect("fields");
    assert!(
        fields.iter().any(|field| field["name"] == "Console name"),
        "{fields:?}"
    );
    assert!(
        fields.iter().all(|field| field["name"] != "System"),
        "{fields:?}"
    );
}

#[test]
fn probe_reads_a_compressed_rom_and_offers_no_member_to_select() {
    let temp = setup_temp_dir();
    let mut encoder = GzEncoder::new(Vec::new(), DeflateCompression::default());
    encoder.write_all(&snes_lorom()).expect("gzip rom");
    let input = write_fixture(
        &temp,
        "game.sfc.gz",
        &encoder.finish().expect("gzip finish"),
    );
    let info = run_tool(&["probe", "--input", path_str(&input)]);
    let info = &info["details"]["rom_info"];
    assert_eq!(info["system"], "snes");
    assert!(info["extracted_path"].is_null(), "{info}");
}

#[test]
fn probe_leaves_a_disc_image_inside_an_archive_packed() {
    let temp = setup_temp_dir();
    // Not a readable CHD, so unpacking it would fail loudly.
    let archive = zip_fixture(&temp, "disc.zip", &[("disc.chd", b"not a chd")]);
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["--json", "probe", "--input", path_str(&archive)])
        .output()
        .expect("run");
    let events = String::from_utf8_lossy(&output.stdout);
    // Probed where it lies in the extraction, not unpacked.
    assert!(events.contains("failed to open chd"), "{events}");
}

#[test]
fn streamed_header_repair_warns_on_stderr_when_nothing_matched() {
    let temp = setup_temp_dir();
    let plain = vec![0x11_u8; 0x4000];
    let input = write_fixture(&temp, "plain.bin", &plain);
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "header",
            "repair",
            "--input",
            path_str(&input),
            "--output",
            "-",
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
fn header_repair_says_it_removed_a_pc_engine_copier_header() {
    let temp = setup_temp_dir();
    let input = write_fixture(
        &temp,
        "game.pce",
        &[vec![0_u8; 512], vec![0x11; 0x2000]].concat(),
    );
    let output = temp.child("fixed.pce").path().to_path_buf();
    let json = run_tool(&[
        "header",
        "repair",
        "--input",
        path_str(&input),
        "--output",
        path_str(&output),
    ]);
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("removed 512-byte copier header"), "{label}");
    assert_eq!(fs::metadata(&output).expect("output").len(), 0x2000);
}

#[test]
fn header_repair_fails_for_an_unsupported_n64_boot_chip() {
    let temp = setup_temp_dir();
    let mut rom = n64_z64();
    // The checksum covers 1 MiB from 0x1000.
    rom.resize(0x10_1000, 0);
    // Trailer bytes that give the boot code the CRC32 of CIC-6105.
    rom[0x0FFC..0x1000].copy_from_slice(&[0x8F, 0xE6, 0x5E, 0x21]);
    let input = write_fixture(&temp, "game.z64", &rom);
    let output = temp.child("fixed.z64").path().to_path_buf();
    let label = failure_label(&[
        "header",
        "repair",
        "--input",
        path_str(&input),
        "--output",
        path_str(&output),
    ]);
    assert!(label.contains("CIC-6105"), "{label}");
    assert!(!output.exists());
}

/// [`snes_lorom`] whose game data at the HiROM header offset reads as printable text.
fn snes_lorom_with_text_at_hirom_offset() -> Vec<u8> {
    let mut rom = snes_lorom();
    rom[0xFFC0..0xFFF0].fill(b'A');
    rom
}

#[test]
fn snes_lorom_with_printable_game_data_is_not_read_as_hirom() {
    let temp = setup_temp_dir();
    let rom = snes_lorom_with_text_at_hirom_offset();
    // Without an SNES extension the header also has to look plausible.
    for name in ["game.sfc", "game.bin"] {
        let input = write_fixture(&temp, name, &rom);
        let event = run_tool(&["probe", "--input", path_str(&input)]);
        let info = &event["details"]["rom_info"];
        assert_eq!(info["title"], "SMOKE TEST CART", "{name}: {info}");
        assert_eq!(info["header_offset"], 0x7FC0, "{name}");
    }

    let input = write_fixture(&temp, "game.sfc", &rom);
    let output = temp.child("fixed.sfc").path().to_path_buf();
    run_tool(&[
        "header",
        "repair",
        "--input",
        path_str(&input),
        "--output",
        path_str(&output),
    ]);
    let repaired = fs::read(&output).expect("repaired");
    assert_eq!(&repaired[0xFFDC..0xFFE0], b"AAAA");
    assert_ne!(&repaired[0x7FDC..0x7FE0], &rom[0x7FDC..0x7FE0]);
}

#[test]
fn snes_header_offset_stays_at_hirom_unless_lorom_has_better_evidence() {
    // Map mode, ROM size byte, and checksum complement and checksum.
    type Header = (u8, u8, [u8; 4]);
    const BLANK: Header = (0, 0, [0; 4]);
    const PAIR: [u8; 4] = [0x34, 0x12, 0xCB, 0xED];
    let cases: [(&str, Header, Header, usize); 5] = [
        ("homebrew with nothing to go on", BLANK, BLANK, 0xFFC0),
        ("spaces at LoROM", (0x20, 0x20, [0x20; 4]), BLANK, 0xFFC0),
        (
            "equal evidence",
            (0x20, 0x09, PAIR),
            (0x21, 0x09, PAIR),
            0xFFC0,
        ),
        (
            "HiROM with a wrong checksum",
            BLANK,
            (0x21, 0x0A, [0; 4]),
            0xFFC0,
        ),
        (
            "LoROM with a wrong checksum",
            (0x20, 0x09, [0; 4]),
            BLANK,
            0x7FC0,
        ),
    ];
    let temp = setup_temp_dir();
    for (name, lorom, hirom, expected) in cases {
        let mut rom = vec![0xA5_u8; 0x2_0000];
        for (offset, (map_mode, rom_size, checksum)) in [(0x7FC0, lorom), (0xFFC0, hirom)] {
            rom[offset..offset + 0x30].fill(0);
            rom[offset..offset + 21].copy_from_slice(b"SELECTOR CASE        ");
            rom[offset + 0x15] = map_mode;
            rom[offset + 0x17] = rom_size;
            rom[offset + 0x1C..offset + 0x20].copy_from_slice(&checksum);
        }
        let input = write_fixture(&temp, "game.sfc", &rom);
        let output = temp.child("fixed.sfc").path().to_path_buf();
        run_tool(&[
            "header",
            "repair",
            "--force",
            "--input",
            path_str(&input),
            "--output",
            path_str(&output),
        ]);
        let repaired = fs::read(&output).expect("repaired");
        let written: Vec<usize> = [0x7FC0, 0xFFC0]
            .into_iter()
            .filter(|at| repaired[at + 0x1C..at + 0x20] != rom[at + 0x1C..at + 0x20])
            .collect();
        assert_eq!(written, [expected], "{name}");
    }
}

/// A two-byte-record IPS patch.
const ONE_RECORD_IPS: &[u8] = b"PATCH\x00\x00\x10\x00\x01\xAAEOF";

#[test]
fn probe_reads_the_only_rom_beside_a_save_or_a_patch() {
    let temp = setup_temp_dir();
    let rom = snes_lorom();
    for extra in ["game.srm", "hack.ips", "hack"] {
        let bytes: &[u8] = if extra == "game.srm" {
            &[0; 2048]
        } else {
            ONE_RECORD_IPS
        };
        let archive = zip_fixture(
            &temp,
            &format!("with-{extra}.zip"),
            &[("game.sfc", &rom), (extra, bytes)],
        );
        let event = run_tool(&["probe", "--input", path_str(&archive)]);
        let info = &event["details"]["rom_info"];
        assert_eq!(info["extracted_path"], "game.sfc", "{extra}: {event}");
    }

    // With `--no-ignore` every file counts, so a text file beside the ROM is a second candidate.
    let archive = zip_fixture(
        &temp,
        "with-notes.zip",
        &[("game.sfc", &rom), ("notes.txt", b"hello")],
    );
    let label = failure_label(&["probe", "--no-ignore", "--input", path_str(&archive)]);
    assert!(label.contains("ambiguous"), "{label}");
}

/// A one-track cue sheet and its track, zipped.
fn zipped_disc(temp: &TempDir) -> PathBuf {
    zip_fixture(
        temp,
        "disc.zip",
        &[
            (
                "game.cue",
                b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
            ),
            ("game.bin", &[0; 2352 * 16]),
        ],
    )
}

#[test]
fn probe_reports_no_cartridge_header_for_a_zipped_disc() {
    let temp = setup_temp_dir();
    let archive = zipped_disc(&temp);
    let event = run_single_json_event(&["--json", "probe", "--input", path_str(&archive)], 1);
    assert_eq!(event["error_code"], "probe.no_rom_header", "{event}");
}

#[test]
fn header_edits_refuse_a_disc_sheet() {
    let temp = setup_temp_dir();
    let archive = zipped_disc(&temp);
    let output = temp.child("out.bin").path().to_path_buf();
    let sheet = write_fixture(
        &temp,
        "loose.cue",
        b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );
    for input in [&archive, &sheet] {
        for edit in [&["repair"][..], &["add", "--blank", "snes"], &["remove"]] {
            let mut args = vec!["header"];
            args.extend_from_slice(edit);
            args.extend(["--input", path_str(input), "--output", path_str(&output)]);
            let label = failure_label(&args);
            assert!(label.contains("disc sheet"), "{edit:?}: {label}");
            assert!(!output.exists(), "{edit:?}");
        }
    }
}

#[test]
fn probe_leaves_a_dcp_patch_as_a_patch() {
    let temp = setup_temp_dir();
    let archive = zip_fixture(
        &temp,
        "update.zip",
        &[("IP.BIN", &[0; 64]), ("1ST_READ.BIN", &[0; 64])],
    );
    let patch = temp.child("update.dcp").path().to_path_buf();
    fs::rename(archive, &patch).expect("rename");
    let event = run_tool(&["probe", "--input", path_str(&patch)]);
    assert_eq!(event["status"], "succeeded", "{event}");
}

#[test]
fn probe_filters_choose_among_an_archives_roms_and_patches() {
    let temp = setup_temp_dir();
    let rom = snes_lorom();
    let two_roms = zip_fixture(
        &temp,
        "two.zip",
        &[
            ("a.sfc", &rom),
            ("b.sfc", &rom),
            ("hack.ips", ONE_RECORD_IPS),
        ],
    );
    let event = run_tool(&["probe", "--filter", "patch", "--input", path_str(&two_roms)]);
    assert_eq!(event["format"], "IPS", "{event}");

    let bare_patch = zip_fixture(
        &temp,
        "bare.zip",
        &[("game.sfc", &rom), ("hack", ONE_RECORD_IPS)],
    );
    let event = run_tool(&["probe", "--filter", "rom", "--input", path_str(&bare_patch)]);
    assert_eq!(event["details"]["rom_info"]["extracted_path"], "game.sfc");
}

#[test]
fn counting_an_archives_roms_ignores_local_files_named_after_its_entries() {
    let temp = setup_temp_dir();
    let rom = snes_lorom();
    let archive = zip_fixture(&temp, "two.zip", &[("a.sfc", &rom), ("b.sfc", &rom)]);
    // A local zip that shares an entry's name must not make that entry look like a nested archive.
    fs::copy(&archive, temp.child("a.sfc").path()).expect("copy");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .current_dir(temp.path())
        .args(["--json", "probe", "--input", "two.zip"])
        .output()
        .expect("run");
    let events = String::from_utf8_lossy(&output.stdout);
    // The refusal from the listing names ROMs; the one after extraction says "probe payload".
    assert!(
        events.contains("ROM payload resolution is ambiguous"),
        "{events}"
    );
}

#[test]
fn probe_ignores_the_mapper_high_nibble_of_a_diskdude_nes_header() {
    let temp = setup_temp_dir();
    let mut rom = vec![0_u8; 16 + 0x4000];
    rom[..5].copy_from_slice(b"NES\x1A\x01");
    rom[6] = 0x10;
    rom[7..16].copy_from_slice(b"DiskDude!");
    let input = write_fixture(&temp, "old.nes", &rom);
    let event = run_tool(&["probe", "--input", path_str(&input)]);
    let cartridge = event["details"]["rom_info"]["cartridge_type"]
        .as_str()
        .expect("cartridge type");
    assert!(cartridge.starts_with("Mapper 1 "), "{cartridge}");
}

#[test]
fn header_repair_says_a_neo_geo_pocket_rom_has_no_checksum() {
    let temp = setup_temp_dir();
    let mut rom = vec![0_u8; 0x8000];
    rom[..16].copy_from_slice(b"COPYRIGHT BY SNK");
    let input = write_fixture(&temp, "game.ngp", &rom);
    let output = temp.child("out.ngp").path().to_path_buf();
    let event = run_tool(&[
        "header",
        "repair",
        "--input",
        path_str(&input),
        "--output",
        path_str(&output),
    ]);
    let label = event["label"].as_str().expect("label");
    assert!(label.contains("no checksum to repair"), "{label}");
    assert!(!label.contains("already valid"), "{label}");
    assert_eq!(
        event["details"]["checksum_repair"]["already_valid"],
        serde_json::json!([])
    );
    assert_eq!(fs::read(&output).expect("output"), rom);
}

#[test]
fn header_repair_refuses_an_empty_file() {
    let temp = setup_temp_dir();
    let input = write_fixture(&temp, "empty.sfc", b"");
    let output = temp.child("out.sfc").path().to_path_buf();
    let label = failure_label(&[
        "header",
        "repair",
        "--input",
        path_str(&input),
        "--output",
        path_str(&output),
    ]);
    assert!(label.contains("is empty"), "{label}");
    assert!(!output.exists());
}

/// Writes a header at `offset` with a half-width katakana title and a consistent checksum pair.
fn write_katakana_header(rom: &mut [u8], offset: usize, map_mode: u8, rom_size: u8) {
    rom[offset..offset + 0x30].fill(0);
    rom[offset..offset + 21].fill(0xB1);
    rom[offset + 0x15] = map_mode;
    rom[offset + 0x17] = rom_size;
    rom[offset + 0x1C..offset + 0x20].copy_from_slice(&[0xFF, 0xFF, 0x00, 0x00]);
}

/// Runs `header repair` on `rom` as `name` and returns the bytes written.
fn repaired_bytes(temp: &TempDir, name: &str, rom: &[u8]) -> Vec<u8> {
    let input = write_fixture(temp, name, rom);
    let output = temp.child(format!("fixed-{name}")).path().to_path_buf();
    run_tool(&[
        "header",
        "repair",
        "--input",
        path_str(&input),
        "--output",
        path_str(&output),
    ]);
    fs::read(&output).expect("repaired")
}

#[test]
fn snes_lorom_with_a_katakana_title_is_not_read_as_hirom() {
    let temp = setup_temp_dir();
    let mut rom = snes_lorom_with_text_at_hirom_offset();
    write_katakana_header(&mut rom, 0x7FC0, 0x20, 0x09);
    let input = write_fixture(&temp, "kana.sfc", &rom);
    let event = run_tool(&["probe", "--input", path_str(&input)]);
    assert_eq!(event["details"]["rom_info"]["header_offset"], 0x7FC0);

    let repaired = repaired_bytes(&temp, "kana.sfc", &rom);
    assert_eq!(&repaired[0xFFC0..0xFFF0], &rom[0xFFC0..0xFFF0]);
    assert_ne!(&repaired[0x7FDC..0x7FE0], &rom[0x7FDC..0x7FE0]);
}

#[test]
fn snes_lorom_with_only_a_checksum_pair_beats_a_hirom_offset_with_no_evidence() {
    let temp = setup_temp_dir();
    let mut rom = snes_lorom_with_text_at_hirom_offset();
    rom[0x7FD5] = 0;
    rom[0x7FD7] = 0;
    rom[0x7FDC..0x7FE0].copy_from_slice(&[0xCB, 0xED, 0x34, 0x12]);

    let repaired = repaired_bytes(&temp, "pair.sfc", &rom);
    assert_eq!(&repaired[0xFFC0..0xFFF0], &rom[0xFFC0..0xFFF0]);
    assert_ne!(&repaired[0x7FDC..0x7FE0], &rom[0x7FDC..0x7FE0]);
}

const MIB: usize = 0x10_0000;

/// The checksum of an image whose part past 4 MiB repeats until it fills another 4 MiB, with the
/// stored pair counted as `FF FF 00 00`.
fn mirrored_snes_checksum(rom: &[u8], header: usize) -> u16 {
    let mut rom = rom.to_vec();
    rom[header + 0x1C..header + 0x20].copy_from_slice(&[0xFF, 0xFF, 0x00, 0x00]);
    let sum = |bytes: &[u8]| {
        bytes
            .iter()
            .fold(0_u32, |sum, byte| sum.wrapping_add(u32::from(*byte)))
    };
    let (base, rest) = rom.split_at(4 * MIB);
    let copies = (4 * MIB / rest.len()) as u32;
    sum(base).wrapping_add(sum(rest).wrapping_mul(copies)) as u16
}

fn stored_checksum(rom: &[u8], header: usize) -> u16 {
    u16::from_le_bytes([rom[header + 0x1E], rom[header + 0x1F]])
}

/// An ExHiROM image whose header is at `0x40FFC0`, with printable data where a HiROM and a LoROM
/// header would be.
fn snes_exhirom(len: usize, katakana: bool) -> Vec<u8> {
    let mut rom = (0..len).map(|index| (index % 7) as u8).collect::<Vec<_>>();
    rom[0x7FC0..0x7FF0].fill(b'A');
    rom[0xFFC0..0xFFF0].fill(b'A');
    write_katakana_header(&mut rom, 0x40_FFC0, 0x35, 0x0D);
    if !katakana {
        rom[0x40_FFC0..0x40_FFD5].copy_from_slice(b"EXHIROM TEST CART    ");
    }
    rom
}

#[test]
fn snes_exhirom_header_is_read_and_repaired_past_4_mib() {
    let temp = setup_temp_dir();
    for (len, copier, katakana) in [
        (5 * MIB, 0, false),
        (6 * MIB, 512, false),
        (6 * MIB, 0, true),
    ] {
        let rom = snes_exhirom(len, katakana);
        let headered = [vec![0_u8; copier], rom.clone()].concat();
        let name = format!("ex-{len}-{copier}-{katakana}.sfc");
        let input = write_fixture(&temp, &name, &headered);
        let event = run_tool(&["probe", "--input", path_str(&input)]);
        let info = &event["details"]["rom_info"];
        assert_eq!(info["header_offset"], copier + 0x40_FFC0, "{name}: {info}");

        let repaired = repaired_bytes(&temp, &name, &headered);
        let repaired = &repaired[copier..];
        assert_eq!(repaired[..0x40_FFDC], rom[..0x40_FFDC], "{name}");
        assert_eq!(repaired[0x40_FFE0..], rom[0x40_FFE0..], "{name}");
        assert_eq!(
            stored_checksum(repaired, 0x40_FFC0),
            mirrored_snes_checksum(&rom, 0x40_FFC0),
            "{name}"
        );
    }
}

#[test]
fn snes_exhirom_header_wins_a_tie_with_a_copy_at_the_hirom_offset() {
    let temp = setup_temp_dir();
    let mut rom = snes_exhirom(6 * MIB, false);
    rom.copy_within(0x40_FFC0..0x40_FFF0, 0xFFC0);
    let repaired = repaired_bytes(&temp, "copy.sfc", &rom);
    assert_eq!(&repaired[0xFFC0..0xFFF0], &rom[0xFFC0..0xFFF0]);
    assert_eq!(
        stored_checksum(&repaired, 0x40_FFC0),
        mirrored_snes_checksum(&rom, 0x40_FFC0)
    );
}

#[test]
fn snes_lorom_past_4_mib_keeps_its_low_header() {
    let temp = setup_temp_dir();
    let mut rom = vec![0xA5_u8; 6 * MIB];
    rom[..0x8_0000].copy_from_slice(&snes_lorom());
    rom[0x40_FFC0..0x40_FFF0].fill(b'A');
    let repaired = repaired_bytes(&temp, "big.sfc", &rom);
    assert_eq!(&repaired[0x40_FFC0..0x40_FFF0], &rom[0x40_FFC0..0x40_FFF0]);
    assert_eq!(
        stored_checksum(&repaired, 0x7FC0),
        mirrored_snes_checksum(&rom, 0x7FC0)
    );
}

/// The 5 MiB SPC7110 board sums its ROM once, without mirroring.
#[test]
fn snes_spc7110_5_mib_checksum_is_a_plain_sum() {
    let temp = setup_temp_dir();
    let mut rom = vec![0x01_u8; 5 * MIB];
    rom[4 * MIB] = 0x05;
    write_katakana_header(&mut rom, 0xFFC0, 0x3A, 0x0D);
    rom[0xFFD6] = 0xF9;
    rom[0xFFC0..0xFFD5].copy_from_slice(b"SPC7110 TEST CART    ");
    let repaired = repaired_bytes(&temp, "spc.sfc", &rom);
    let expected = rom
        .iter()
        .fold(0_u32, |sum, byte| sum.wrapping_add(u32::from(*byte))) as u16;
    assert_eq!(stored_checksum(&repaired, 0xFFC0), expected);
}

/// The 3 MiB SPC7110 board sums its ROM twice, without mirroring.
#[test]
fn snes_spc7110_3_mib_checksum_is_twice_the_plain_sum() {
    let temp = setup_temp_dir();
    let mut rom = vec![0x01_u8; 3 * MIB];
    rom[0] = 0x05;
    write_katakana_header(&mut rom, 0xFFC0, 0x3A, 0x0C);
    rom[0xFFD6] = 0xF5;
    rom[0xFFC0..0xFFD5].copy_from_slice(b"SPC7110 TEST CART    ");
    let repaired = repaired_bytes(&temp, "spc3.sfc", &rom);
    let sum = rom
        .iter()
        .fold(0_u32, |sum, byte| sum.wrapping_add(u32::from(*byte)));
    assert_eq!(stored_checksum(&repaired, 0xFFC0), (sum * 2) as u16);
}

#[test]
fn snes_lorom_with_a_katakana_title_and_a_stale_pair_beats_text_with_no_evidence() {
    let temp = setup_temp_dir();
    let mut rom = snes_lorom_with_text_at_hirom_offset();
    write_katakana_header(&mut rom, 0x7FC0, 0x20, 0x09);
    rom[0x7FDC..0x7FE0].copy_from_slice(&[0x11, 0x22, 0x33, 0x44]);
    let repaired = repaired_bytes(&temp, "stale.sfc", &rom);
    assert_eq!(&repaired[0xFFC0..0xFFF0], &rom[0xFFC0..0xFFF0]);
    assert_ne!(&repaired[0x7FDC..0x7FE0], &rom[0x7FDC..0x7FE0]);
}

#[test]
fn snes_homebrew_with_a_blank_header_is_not_outranked_by_stray_bytes() {
    let temp = setup_temp_dir();
    let mut rom = vec![0_u8; 0x2_0000];
    rom[0x7FC0..0x7FD5].copy_from_slice(b"HOMEBREW DEMO        ");
    rom[0xFFD5] = 0x21;
    rom[0xFFD7] = 0x08;
    let repaired = repaired_bytes(&temp, "homebrew.sfc", &rom);
    assert_eq!(&repaired[0xFFC0..0xFFF0], &rom[0xFFC0..0xFFF0]);
    assert_ne!(&repaired[0x7FDC..0x7FE0], &rom[0x7FDC..0x7FE0]);
}

#[test]
fn satellaview_dump_checksum_is_not_checked_or_written() {
    let temp = setup_temp_dir();
    let mut rom = vec![0x01_u8; MIB];
    write_katakana_header(&mut rom, 0x7FC0, 0x20, 0x0A);
    rom[0x7FC0..0x7FD5].copy_from_slice(b"BS TEST DUMP         ");
    assert_eq!(repaired_bytes(&temp, "dump.bs", &rom), rom);
    assert_ne!(repaired_bytes(&temp, "dump.sfc", &rom), rom);
    let input = write_fixture(&temp, "probe.bs", &rom);
    let event = run_tool(&["probe", "--input", path_str(&input)]);
    assert!(event["details"]["rom_info"]["checksum"].is_null());
}

/// A stamp over bytes 10 to 15 leaves the upper mapper number in byte 7.
#[test]
fn nes_repair_of_a_short_text_stamp_keeps_the_upper_mapper_nibble() {
    let temp = setup_temp_dir();
    let mut rom = vec![0x5A_u8; 16 + 0x4000];
    rom[..16].copy_from_slice(b"NES\x1a\x01\x00\x20\x40\x00\x00Ni0330");
    let input = write_fixture(&temp, "stamp.nes", &rom);
    let event = run_tool(&["probe", "--input", path_str(&input)]);
    let cartridge = event["details"]["rom_info"]["cartridge_type"].to_string();
    assert!(cartridge.contains("Mapper 66"), "{cartridge}");
    let repaired = repaired_bytes(&temp, "stamp.nes", &rom);
    assert_eq!(&repaired[..11], &rom[..11]);
    assert_eq!(&repaired[11..16], &[0; 5]);
}

#[test]
fn nes_repair_of_a_diskdude_header_keeps_the_mapper() {
    let temp = setup_temp_dir();
    let mut rom = vec![0x5A_u8; 16 + 0x4000];
    rom[..7].copy_from_slice(b"NES\x1a\x01\x00\x10");
    rom[7..16].copy_from_slice(b"DiskDude!");
    let repaired = repaired_bytes(&temp, "diskdude.nes", &rom);
    assert_eq!(&repaired[..7], &rom[..7]);
    assert_eq!(&repaired[7..16], &[0; 9]);
    assert_eq!(&repaired[16..], &rom[16..]);

    // With bytes 12 to 15 clear, byte 7 is the header's own upper mapper nibble.
    rom[7..16].copy_from_slice(&[0x40, 0, 0, 0, 0x21, 0, 0, 0, 0]);
    let repaired = repaired_bytes(&temp, "clean.nes", &rom);
    assert_eq!(&repaired[7..16], &[0x40, 0, 0, 0, 0, 0, 0, 0, 0]);
}

#[test]
fn header_repair_claims_no_checksum_for_systems_without_one() {
    let temp = setup_temp_dir();
    let zeros = |len: usize| vec![0_u8; len];
    let with_prefix = |len: usize, prefix: &[u8]| {
        let mut rom = zeros(len);
        rom[..prefix.len()].copy_from_slice(prefix);
        rom
    };
    let mut dirty_a78 = with_prefix(0x4000, b"\x01ATARI7800");
    dirty_a78[0x70] = 1;
    let mut dirty_vb = zeros(0x1000);
    dirty_vb[0x1000 - 0x220 + 0x14] = 1;
    let mut dirty_nes = with_prefix(0x4010, b"NES\x1a\x01");
    dirty_nes[11] = 1;
    let cases = [
        ("game.a78", with_prefix(0x4000, b"\x01ATARI7800")),
        ("dirty.a78", dirty_a78),
        ("game.lnx", with_prefix(0x4000, b"LYNX\x00\x01")),
        ("dirty.lnx", with_prefix(0x4000, b"LYNX")),
        ("game.vb", zeros(0x1000)),
        ("dirty.vb", dirty_vb),
        ("game.j64", zeros(0x2000)),
        ("game.col", with_prefix(0x2000, &[0xAA, 0x55])),
        ("game.sv", zeros(0x4000)),
        ("game.int", zeros(0x2000)),
        ("game.pce", zeros(0x4000)),
        ("dirty.nes", dirty_nes),
    ];
    for (name, rom) in cases {
        let input = write_fixture(&temp, name, &rom);
        let output = temp.child(format!("fixed-{name}")).path().to_path_buf();
        let event = run_tool(&[
            "header",
            "repair",
            "--input",
            path_str(&input),
            "--output",
            path_str(&output),
        ]);
        let label = event["label"].as_str().expect("label");
        assert!(!label.contains("internal checksum"), "{name}: {label}");
    }
}

#[test]
fn header_dry_runs_refuse_what_the_real_run_refuses() {
    let temp = setup_temp_dir();
    let empty = write_fixture(&temp, "empty.sfc", b"");
    let sheet = write_fixture(
        &temp,
        "game.cue",
        b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );
    write_fixture(&temp, "game.bin", &[0; 2352 * 16]);
    let output = temp.child("out.sfc").path().to_path_buf();
    let cases: [(&[&str], &Path); 4] = [
        (&["repair"], &empty),
        (&["add", "--blank", "snes"], &empty),
        (&["repair"], &sheet),
        (&["add", "--blank", "snes"], &sheet),
    ];
    for (command, input) in cases {
        let mut args = vec!["header"];
        args.extend_from_slice(command);
        args.extend_from_slice(&["--input", path_str(input), "--output", path_str(&output)]);
        let real = failure_label(&args);
        args.push("--dry-run");
        assert_eq!(failure_label(&args), real, "{command:?}");
    }
    assert!(!output.exists());
}

#[test]
fn probe_counts_every_cartridge_extension_in_an_archive() {
    let temp = setup_temp_dir();
    let rom = snes_lorom();
    for extension in ["bs", "fig", "swc", "gd3", "gd7", "smd", "32x"] {
        let member = format!("other.{extension}");
        let pair = zip_fixture(
            &temp,
            &format!("two-{extension}.zip"),
            &[("game.sfc", &rom), (&member, &rom)],
        );
        let label = failure_label(&["probe", "--input", path_str(&pair)]);
        assert!(label.contains("ambiguous"), "{extension}: {label}");

        let saved = zip_fixture(
            &temp,
            &format!("saved-{extension}.zip"),
            &[(&member, &rom), ("game.srm", &[0; 2048])],
        );
        let event = run_tool(&["probe", "--input", path_str(&saved)]);
        let info = &event["details"]["rom_info"];
        assert_eq!(info["extracted_path"], member, "{extension}: {event}");
    }
}

#[test]
fn a_mac_metadata_sheet_is_not_a_second_disc() {
    let temp = setup_temp_dir();
    let track = "FILE \"track01.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE \"track02.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n";
    let sheet = write_fixture(&temp, "game.cue", track.as_bytes());
    let first = write_fixture(&temp, "track01.bin", &[0; 2352 * 16]);
    let second = write_fixture(&temp, "track02.bin", &[0; 2352 * 16]);
    // `compress` leaves macOS metadata out, so store it under a stand-in name and rename it.
    let (stored, renamed) = (b"aaMACOSX/aagame.cue", b"__MACOSX/o_game.cue");
    let metadata = temp.child("aaMACOSX").path().to_path_buf();
    fs::create_dir(&metadata).expect("metadata dir");
    write_fixture(&temp, "aaMACOSX/aagame.cue", &[0; 16]);
    let archive = temp.child("mac-disc.zip").path().to_path_buf();
    command_stdout(
        &[
            "compress",
            "--output",
            path_str(&archive),
            "--input",
            path_str(&sheet),
            "--input",
            path_str(&first),
            "--input",
            path_str(&second),
            "--input",
            path_str(&metadata),
        ],
        0,
    );
    let mut bytes = fs::read(&archive).expect("archive");
    let names = (0..bytes.len() - stored.len())
        .filter(|&at| bytes[at..].starts_with(stored))
        .collect::<Vec<_>>();
    assert_eq!(names.len(), 2, "a local and a central header name");
    for at in names {
        bytes[at..at + renamed.len()].copy_from_slice(renamed);
    }
    fs::write(&archive, bytes).expect("renamed archive");

    let output = temp.child("out.bin").path().to_path_buf();
    let repair = [
        "header",
        "repair",
        "--input",
        path_str(&archive),
        "--output",
        path_str(&output),
    ];
    let label = failure_label(&repair);
    assert!(label.contains("disc sheet"), "{label}");
    let label = failure_label(&[&repair[..], &["--no-ignore"]].concat());
    assert!(label.contains("ambiguous"), "{label}");
}

#[test]
fn header_repair_reads_an_archives_only_file_of_an_unlisted_extension() {
    let temp = setup_temp_dir();
    let rom = game_boy_color();
    let archive = zip_fixture(
        &temp,
        "one.zip",
        &[("game.sgb", &rom), ("readme.txt", b"hello")],
    );
    let output = temp.child("out.gb").path().to_path_buf();
    run_tool(&[
        "header",
        "repair",
        "--input",
        path_str(&archive),
        "--output",
        path_str(&output),
    ]);
    assert!(output.exists());
}

#[test]
fn an_archive_of_several_files_that_are_not_roms_has_no_entry_to_read() {
    let temp = setup_temp_dir();
    let archive = zip_fixture(
        &temp,
        "patches.zip",
        &[("a.ips", ONE_RECORD_IPS), ("b.ips", ONE_RECORD_IPS)],
    );
    let label = failure_label(&["probe", "--input", path_str(&archive)]);
    assert!(label.contains("matched --filter rom"), "{label}");
    assert!(label.contains("a.ips, b.ips"), "{label}");
}
