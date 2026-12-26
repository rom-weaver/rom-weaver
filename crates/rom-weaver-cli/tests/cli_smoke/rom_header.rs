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
