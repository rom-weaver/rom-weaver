use super::shared::*;

/// A 2-PRG-bank (32 KiB) iNES ROM whose payload bytes are all zero.
fn nes_rom() -> Vec<u8> {
    with_nes_header(&vec![0u8; 0x8000])
}

fn gba_rom() -> Vec<u8> {
    let mut rom = vec![0u8; 0x200];
    rom[4..8].copy_from_slice(&[0x24, 0xFF, 0xAE, 0x51]);
    rom
}

fn psx_exe() -> Vec<u8> {
    let mut exe = vec![0u8; 0x800 + 16];
    exe[..8].copy_from_slice(b"PS-X EXE");
    exe[0x18..0x1C].copy_from_slice(&0x8001_0000u32.to_le_bytes());
    exe[0x1C..0x20].copy_from_slice(&16u32.to_le_bytes());
    exe
}

#[test]
fn nes_game_genie_apply_bakes_byte() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    let output = temp.child("patched.nes");
    fs::write(input.path(), nes_rom()).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--code",
            "AKE-LVS",
            "--output",
            &output_s,
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(apply["command"], "patch-apply");
    assert_eq!(apply["status"], "succeeded");
    assert!(
        apply["label"].as_str().unwrap().contains("cheat code"),
        "label should mention cheat codes: {}",
        apply["label"]
    );

    // AKE-LVS decodes to $BD86:48; for a header (16) + bank-0 mapping the file
    // offset is 16 + (0xBD86 - 0x8000) = 0x3D96.
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x3D96], 0x48);
}

#[test]
fn cheat_create_ips_round_trips_to_apply() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    let patch = temp.child("cheat.ips");
    let direct = temp.child("direct.nes");
    let via_patch = temp.child("via-patch.nes");
    fs::write(input.path(), nes_rom()).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();
    let patch_s = patch.path().to_str().expect("path").to_owned();

    // patch create --code -> IPS patch file.
    let create = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "create",
            "--original",
            &input_s,
            "--code",
            "AKE-LVS",
            "--output",
            &patch_s,
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(create["command"], "patch-create");
    assert_eq!(create["status"], "succeeded");
    assert_eq!(create["format"], "IPS");

    // Direct cheat apply.
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--code",
            "AKE-LVS",
            "--output",
            direct.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    // Apply the generated IPS.
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--patch",
            &patch_s,
            "--output",
            via_patch.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );

    let direct_bytes = fs::read(direct.path()).expect("direct");
    let via_patch_bytes = fs::read(via_patch.path()).expect("via patch");
    assert_eq!(
        direct_bytes, via_patch_bytes,
        "created IPS must reproduce the direct cheat apply byte-for-byte"
    );
}

#[test]
fn nes_action_replay_ram_code_is_rejected() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    let output = temp.child("patched.nes");
    fs::write(input.path(), nes_rom()).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    // $0010 is work RAM, not addressable in the ROM file.
    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--code",
            "0010AB",
            "--code-kind",
            "par",
            "--output",
            &output_s,
            "--no-compress",
            "--jsonl",
        ],
        1,
    ));
    assert_eq!(apply["status"], "failed");
    assert!(
        apply["label"]
            .as_str()
            .unwrap()
            .contains("cheat_ram_address"),
        "label should report the RAM-address code: {}",
        apply["label"]
    );
}

#[test]
fn snes_game_genie_apply_bakes_byte() {
    let temp = setup_temp_dir();
    let input = temp.child("game.sfc");
    let output = temp.child("patched.sfc");
    // 4 MiB headerless LoROM image (no internal header -> LoROM fallback). The
    // system is forced via --code-system since a zeroed ROM has no header.
    fs::write(input.path(), vec![0u8; 0x40_0000]).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--code",
            "ABCD-EFFF",
            "--code-system",
            "snes",
            "--output",
            &output_s,
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(apply["status"], "succeeded");
    // ABCD-EFFF decodes to $C4A704:C9; LoROM offset =
    // ((0xC4 & 0x7F) << 15) | (0xA704 & 0x7FFF) = 0x222704.
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x22_2704], 0xC9);
}

#[test]
fn game_boy_game_genie_apply_bakes_byte() {
    let temp = setup_temp_dir();
    let input = temp.child("game.gb");
    let output = temp.child("patched.gb");
    fs::write(input.path(), build_test_game_boy_rom(0x8000)).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    // AB100F decodes to value 0xAB at address $0100 (bank 0, file offset 0x100).
    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--code",
            "AB100F",
            "--output",
            &output_s,
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(apply["status"], "succeeded");
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x0100], 0xAB);
}

#[test]
fn gba_xploder_rom_patch_bakes_halfword() {
    let temp = setup_temp_dir();
    let input = temp.child("game.gba");
    let output = temp.child("patched.gba");
    fs::write(input.path(), gba_rom()).expect("fixture");

    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--code",
            "00000000 18000004 0000ABCD 00000000",
            "--code-kind",
            "xploder",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(apply["status"], "succeeded");
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(&patched[8..10], &[0xCD, 0xAB]);
}

#[test]
fn playstation_xploder_write_bakes_into_psx_exe() {
    let temp = setup_temp_dir();
    let input = temp.child("game.exe");
    let output = temp.child("patched.exe");
    fs::write(input.path(), psx_exe()).expect("fixture");

    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--code",
            "30010000 00FF",
            "--code-kind",
            "xploder",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(apply["status"], "succeeded");
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x800], 0xFF);
}

/// A 32 KiB Master System image whose `TMR SEGA` header lets the CLI detect the
/// system without `--code-system`.
fn master_system_rom() -> Vec<u8> {
    let mut rom = vec![0u8; 0x8000];
    rom[0x7FF0..0x7FF8].copy_from_slice(b"TMR SEGA");
    rom
}

#[test]
fn master_system_game_genie_apply_bakes_byte() {
    let temp = setup_temp_dir();
    let input = temp.child("game.sms");
    let output = temp.child("patched.sms");
    fs::write(input.path(), master_system_rom()).expect("fixture");

    // 11A-C3B decodes to value 0x11 at address $4AC3, which is a headerless
    // file offset.
    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--code",
            "11A-C3B",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(apply["status"], "succeeded");
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x4AC3], 0x11);
}

#[test]
fn master_system_action_replay_ram_code_is_rejected() {
    let temp = setup_temp_dir();
    let input = temp.child("game.sms");
    let output = temp.child("patched.sms");
    fs::write(input.path(), master_system_rom()).expect("fixture");

    // $C012 is work RAM, not addressable in the ROM file.
    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--code",
            "00C0-12AB",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    ));
    assert_eq!(apply["status"], "failed");
    assert!(
        apply["label"]
            .as_str()
            .unwrap()
            .contains("cheat_ram_address"),
        "label should report the RAM-address code: {}",
        apply["label"]
    );
}

/// The IDs the loader derives for the synthetic shard's four records: the
/// first 24 hex digits of SHA-256 over
/// `nes NUL game_test NUL NUL {"code":<code>,"desc":<description>}`, as
/// `cheatIdSource` in the webapp's `shard-format.mjs` computes them.
const CHEAT_ROM: &str = "cheat_5dab2c1d036a60f251b61b60";
const CHEAT_RAM: &str = "cheat_41671ecff0dd0821b913536d";
const CHEAT_C1: &str = "cheat_e96f1cb6d8e0208c8abcca11";
const CHEAT_C2: &str = "cheat_06d5d82fb0b3c7efe0e1cfb5";

/// A cheat-database directory holding one synthetic NES shard in the stored
/// form the data build writes. `crc32` is the checksum of [`nes_rom`], so the
/// checksum path can be exercised without a real dump.
fn write_cheat_database(temp: &TempDir, rom: &[u8]) -> String {
    let directory = temp.child("cheatdb");
    fs::create_dir_all(directory.path()).expect("cheat database directory");
    let mut crc = flate2::Crc::new();
    crc.update(rom);
    let shard = serde_json::json!({
        "schemaVersion": 2,
        "system": "nes",
        "sourceRevision": "testrevision",
        "games": [{
            "id": "game_test",
            "title": "Test Game",
            "normalizedTitle": "test game",
            "checksums": [{ "crc32": format!("{:08x}", crc.sum()) }],
            "cheats": [
                cheat_entry("Team runs faster", "AKE-LVS", 0),
                cheat_entry("High score", "0025:63", 1),
                cheat_entry("Conflict one", "BD86:49", 2),
                cheat_entry("Conflict two", "BD86:4A", 3),
            ],
        }],
    });
    fs::write(
        directory
            .child("nintendo-nintendo-entertainment-system.json")
            .path(),
        serde_json::to_vec(&shard).expect("shard json"),
    )
    .expect("shard");
    let manifest = serde_json::json!({
        "schemaVersion": 1,
        "source": "libretro/libretro-database",
        "sourceRevision": "testrevision",
        "sourceUrl": "https://github.com/libretro/libretro-database",
        "license": "CC-BY-SA-4.0",
        "systems": {},
    });
    fs::write(
        directory.child("manifest.json").path(),
        serde_json::to_vec(&manifest).expect("manifest json"),
    )
    .expect("manifest");
    directory.path().to_str().expect("path").to_owned()
}

fn cheat_entry(description: &str, code: &str, index: usize) -> Value {
    serde_json::json!({
        "description": description,
        "rawCode": code,
        "sourceIndex": index,
    })
}

fn copy_cheat_cli(temp: &TempDir) {
    let executable = temp.child(format!(
        "install/bin/rom-weaver{}",
        std::env::consts::EXE_SUFFIX
    ));
    fs::create_dir_all(executable.path().parent().expect("binary directory"))
        .expect("binary directory");
    fs::copy(env!("CARGO_BIN_EXE_rom-weaver"), executable.path()).expect("installed binary");

    // Concurrent process spawns can inherit the copy's writable descriptor until their exec completes.
    // Probe only executable readiness; workflow commands and assertions MUST run without retries.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    loop {
        match cheat_data_command(temp).arg("--version").output() {
            Err(error)
                if error.kind() == std::io::ErrorKind::ExecutableFileBusy
                    && std::time::Instant::now() < deadline =>
            {
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            result => {
                let output = result.expect("installed binary is executable");
                assert!(
                    output.status.success(),
                    "installed binary version failed: {}",
                    String::from_utf8_lossy(&output.stderr)
                );
                break;
            }
        }
    }
}

fn cheat_data_command(temp: &TempDir) -> Command {
    let mut command = Command::new(
        temp.child(format!(
            "install/bin/rom-weaver{}",
            std::env::consts::EXE_SUFFIX
        ))
        .path(),
    );
    command
        .env("ROM_WEAVER_DATA_DIR", temp.child("data").path())
        .env_remove("ROM_WEAVER_CHEAT_DATABASE")
        .env("HOME", temp.child("home").path())
        .env("XDG_CONFIG_HOME", temp.child("config").path())
        .env("XDG_DATA_HOME", temp.child("data").path())
        .env("XDG_CACHE_HOME", temp.child("cache").path())
        .env("XDG_STATE_HOME", temp.child("state").path());
    command
}

fn install_cheat_shard(temp: &TempDir, directory: &str) {
    let database = write_cheat_database(temp, &nes_rom());
    let shard = fs::read(Path::new(&database).join("nintendo-nintendo-entertainment-system.json"))
        .expect("cheat shard");
    let destination = temp.child(directory);
    fs::create_dir_all(destination.path()).expect("installed cheat directory");
    let output = File::create(
        destination
            .child("nintendo-nintendo-entertainment-system.json.br")
            .path(),
    )
    .expect("compressed shard");
    let mut encoder = brotli::CompressorWriter::new(output, 4096, 5, 22);
    encoder.write_all(&shard).expect("compress cheat shard");
}

fn assert_default_cheat_workflows(temp: &TempDir) {
    let input = temp.child("game.nes");
    fs::write(input.path(), nes_rom()).expect("ROM fixture");
    let list = cheat_data_command(temp)
        .args(["cheat", "list", "--input"])
        .arg(input.path())
        .arg("--json")
        .assert()
        .success()
        .get_output()
        .stdout
        .clone();
    let report = parse_single_json_line(&list);
    assert_eq!(report["details"]["cheat_list"]["game_id"], "game_test");
    assert_eq!(
        report["details"]["cheat_list"]["entries"][0]["id"],
        CHEAT_ROM
    );

    let applied = temp.child("applied.nes");
    cheat_data_command(temp)
        .args(["patch", "apply", "--input"])
        .arg(input.path())
        .args(["--cheat", CHEAT_ROM, "--output"])
        .arg(applied.path())
        .arg("--no-compress")
        .assert()
        .success();
    let mut expected = nes_rom();
    expected[0x3D96] = 0x48;
    assert_eq!(fs::read(applied.path()).expect("applied ROM"), expected);

    let patch = temp.child("cheat.ips");
    cheat_data_command(temp)
        .args(["patch", "create", "--original"])
        .arg(input.path())
        .args(["--cheat", CHEAT_ROM, "--output"])
        .arg(patch.path())
        .assert()
        .success();
    let roundtrip = temp.child("roundtrip.nes");
    cheat_data_command(temp)
        .args(["patch", "apply", "--input"])
        .arg(input.path())
        .arg("--patch")
        .arg(patch.path())
        .arg("--output")
        .arg(roundtrip.path())
        .arg("--no-compress")
        .assert()
        .success();
    assert_eq!(fs::read(roundtrip.path()).expect("roundtrip ROM"), expected);
}

#[test]
fn cheat_data_default_reads_setup_shards() {
    let temp = setup_temp_dir();
    copy_cheat_cli(&temp);
    install_cheat_shard(&temp, "data/identify/full-v1/cheats");
    assert_default_cheat_workflows(&temp);
}

#[cfg(feature = "bundled-identify-data")]
#[test]
fn cheat_data_default_reads_packaged_shards() {
    for directory in [
        "install/bin/share/rom-weaver/identify/v1/cheats",
        "install/share/rom-weaver/identify/v1/cheats",
    ] {
        let temp = setup_temp_dir();
        copy_cheat_cli(&temp);
        install_cheat_shard(&temp, directory);
        assert_default_cheat_workflows(&temp);
    }
}

#[test]
fn cheat_data_default_skips_user_directories_without_the_system_shard() {
    let temp = setup_temp_dir();
    copy_cheat_cli(&temp);
    install_cheat_shard(&temp, "data/identify/full-v1/cheats");
    let legacy = temp.child("data/identify/cheats");
    fs::create_dir_all(legacy.path()).expect("legacy cheat directory");
    fs::write(legacy.child("nintendo-game-boy.json").path(), b"{}").expect("other system shard");
    assert_default_cheat_workflows(&temp);
}

#[test]
fn cheat_data_default_prefers_legacy_user_shards() {
    let temp = setup_temp_dir();
    copy_cheat_cli(&temp);
    install_cheat_shard(&temp, "data/identify/cheats");
    let setup = temp.child("data/identify/full-v1/cheats");
    fs::create_dir_all(setup.path()).expect("setup cheat directory");
    fs::write(
        setup
            .child("nintendo-nintendo-entertainment-system.json")
            .path(),
        b"{}",
    )
    .expect("invalid lower-priority shard");
    assert_default_cheat_workflows(&temp);
}

#[cfg(feature = "bundled-identify-data")]
#[test]
fn cheat_data_default_prefers_setup_shards_over_packaged_data() {
    let temp = setup_temp_dir();
    copy_cheat_cli(&temp);
    install_cheat_shard(&temp, "data/identify/full-v1/cheats");
    let packaged = temp.child("install/bin/share/rom-weaver/identify/v1/cheats");
    fs::create_dir_all(packaged.path()).expect("packaged cheat directory");
    fs::write(
        packaged
            .child("nintendo-nintendo-entertainment-system.json")
            .path(),
        b"{}",
    )
    .expect("invalid lower-priority shard");
    assert_default_cheat_workflows(&temp);
}

#[test]
fn cheat_data_explicit_and_environment_overrides_remain_authoritative() {
    let temp = setup_temp_dir();
    copy_cheat_cli(&temp);
    install_cheat_shard(&temp, "data/identify/full-v1/cheats");
    let input = temp.child("game.nes");
    fs::write(input.path(), nes_rom()).expect("ROM fixture");
    let missing = temp.child("missing-cheats");
    let installed = temp.child("data/identify/full-v1/cheats");
    for explicit in [false, true] {
        let mut command = cheat_data_command(&temp);
        command
            .args(["cheat", "list", "--input"])
            .arg(input.path())
            .arg("--json");
        if explicit {
            command.arg("--cheat-database").arg(missing.path());
        } else {
            command.env("ROM_WEAVER_CHEAT_DATABASE", missing.path());
        }
        let output = command.assert().code(1).get_output().stdout.clone();
        let report = parse_single_json_line(&output);
        assert!(
            report["error"]["message"]
                .as_str()
                .expect("error")
                .contains("missing-cheats")
        );
    }
    cheat_data_command(&temp)
        .env("ROM_WEAVER_CHEAT_DATABASE", missing.path())
        .args(["cheat", "list", "--input"])
        .arg(input.path())
        .arg("--cheat-database")
        .arg(installed.path())
        .assert()
        .success();
    cheat_data_command(&temp)
        .env("ROM_WEAVER_CHEAT_DATABASE", installed.path())
        .args(["cheat", "list", "--input"])
        .arg(input.path())
        .assert()
        .success();
}

#[test]
fn cheat_list_matches_by_checksum_and_reports_delivery() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    // A file name that matches no title, so only the checksum can match.
    let input = temp.child("unrelated-dump.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();

    let report = parse_single_json_line(&command_stdout(
        &[
            "cheat",
            "list",
            "--input",
            &input_s,
            "--cheat-database",
            &database,
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(report["status"], "succeeded");
    let list = &report["details"]["cheat_list"];
    assert_eq!(list["match_kind"], "exact");
    assert_eq!(list["game_id"], "game_test");
    assert_eq!(list["system"], "nes");
    assert!(
        list["attribution"]
            .as_str()
            .unwrap()
            .contains("CC-BY-SA-4.0"),
        "attribution should name the license: {}",
        list["attribution"]
    );
    let entries = list["entries"].as_array().expect("entries");
    assert_eq!(entries.len(), 4);
    assert_eq!(entries[0]["id"], CHEAT_ROM);
    assert_eq!(entries[0]["delivery"], "rom");
    assert_eq!(entries[0]["code"], "AKE-LVS");
    assert_eq!(entries[1]["delivery"], "unsupported");
}

#[test]
fn cheat_list_falls_back_to_the_title() {
    let temp = setup_temp_dir();
    let database = write_cheat_database(&temp, &nes_rom());
    // Different bytes, so no checksum matches; the file name carries the title.
    let mut rom = nes_rom();
    rom[0x20] = 0x55;
    let input = temp.child("Test Game (USA).nes");
    fs::write(input.path(), &rom).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();

    let report = parse_single_json_line(&command_stdout(
        &[
            "cheat",
            "list",
            "--input",
            &input_s,
            "--cheat-database",
            &database,
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(report["details"]["cheat_list"]["match_kind"], "title");
}

#[test]
fn emit_weave_warns_that_a_replay_needs_the_cheat_conflict_flag() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let weave = temp.child("emitted.json");
    let path = |child: &str| temp.child(child).path().to_str().expect("path").to_owned();
    let (input, weave) = (path("game.nes"), weave.path().to_str().expect("path"));
    let apply = |extra: &[&str], output: &str, code: i32| {
        let output = path(output);
        let args = [
            &[
                "patch",
                "apply",
                "--output",
                &output,
                "--no-compress",
                "--cheat-database",
                &database,
                "--json",
            ],
            extra,
        ]
        .concat();
        serde_json::from_slice::<Value>(&command_stdout(&args, code)).expect("JSON report")
    };

    let report = apply(
        &[
            "--input",
            &input,
            "--cheat",
            "Conflict one",
            "--cheat",
            "Conflict two",
            "--allow-cheat-conflicts",
            "--emit-weave",
            weave,
        ],
        "applied.nes",
        0,
    );
    assert!(
        report["warnings"]
            .to_string()
            .contains("does not record --allow-cheat-conflicts"),
        "{report}"
    );
    // The warning is accurate: the weave alone is refused, and the flag replays it.
    let refused = apply(&["--input", weave], "refused.nes", 1);
    assert!(refused.to_string().contains("conflict"), "{refused}");
    apply(
        &["--input", weave, "--allow-cheat-conflicts"],
        "replayed.nes",
        0,
    );
    assert_eq!(
        fs::read(path("applied.nes")).expect("applied"),
        fs::read(path("replayed.nes")).expect("replayed")
    );
}

#[test]
fn weave_create_warns_that_a_replay_needs_the_cheat_conflict_flag() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let path = |child: &str| temp.child(child).path().to_str().expect("path").to_owned();
    let input = path("game.nes");
    fs::write(&input, &rom).expect("fixture");
    let create = |cheats: &[&str], weave: &str| {
        let weave = path(weave);
        let mut args = vec![
            "weave",
            "create",
            "--input",
            &input,
            "--output",
            &weave,
            "--cheat-database",
            &database,
            "--json",
        ];
        for cheat in cheats {
            args.extend(["--cheat", cheat]);
        }
        let report: Value = serde_json::from_slice(&command_stdout(&args, 0)).expect("JSON report");
        report["warnings"]
            .to_string()
            .contains("does not record --allow-cheat-conflicts")
    };

    assert!(create(&["Conflict one", "Conflict two"], "conflict.json"));
    assert!(!create(&["Conflict one"], "single.json"));
}

#[test]
fn cheat_list_shows_only_the_selected_cheats() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let input_s = input.path().to_str().expect("path");
    let list = |extra: &[&str], code: i32| {
        let args = [
            &[
                "cheat",
                "list",
                input_s,
                "--cheat-database",
                &database,
                "--jsonl",
            ],
            extra,
        ]
        .concat();
        parse_single_json_line(&command_stdout(&args, code))
    };
    let names = |report: &Value| {
        report["details"]["cheat_list"]["entries"]
            .as_array()
            .expect("entries")
            .iter()
            .map(|entry| {
                entry["description"]
                    .as_str()
                    .expect("description")
                    .to_owned()
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(names(&list(&[], 0)).len(), 4);
    let selected = list(&["--cheat", "High score"], 0);
    assert_eq!(names(&selected), ["High score"]);
    assert!(
        selected["label"]
            .as_str()
            .is_some_and(|label| label.starts_with("1 cheat(s)")),
        "{selected}"
    );
    let unknown = list(&["--cheat", "No such cheat"], 1);
    assert!(
        unknown["label"].to_string().contains("No such cheat"),
        "{unknown}"
    );

    // Old scripts can still pass the conflict flag, though help omits it.
    assert_eq!(names(&list(&["--allow-cheat-conflicts"], 0)).len(), 4);
    let help = |args: &[&str]| String::from_utf8(command_stdout(args, 0)).expect("UTF-8 help");
    let list_help = help(&["cheat", "list", "--help"]);
    assert!(
        !list_help.contains("--allow-cheat-conflicts"),
        "{list_help}"
    );
    assert!(list_help.contains("List only this cheat"), "{list_help}");
    assert!(help(&["patch", "create", "--help"]).contains("--allow-cheat-conflicts"));
}

#[test]
fn cheat_list_names_the_missing_shard() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    fs::write(input.path(), nes_rom()).expect("fixture");
    let empty = temp.child("empty-db");
    fs::create_dir_all(empty.path()).expect("directory");
    let input_s = input.path().to_str().expect("path").to_owned();
    let empty_s = empty.path().to_str().expect("path").to_owned();

    let report = parse_single_json_line(&command_stdout(
        &[
            "cheat",
            "list",
            "--input",
            &input_s,
            "--cheat-database",
            &empty_s,
            "--jsonl",
        ],
        1,
    ));
    let label = report["label"].as_str().expect("label");
    assert!(
        label.contains("nintendo-nintendo-entertainment-system.json.br"),
        "{label}"
    );
    assert!(label.contains("rom-weaver setup"), "{label}");
}

#[test]
fn patch_apply_bakes_database_cheats_and_refuses_unbakeable_ones() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let output = temp.child("patched.nes");
    let input_s = input.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    let report = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_ROM,
            "--output",
            &output_s,
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(report["status"], "succeeded");
    // AKE-LVS -> $BD86:48; header (16) + (0xBD86 - 0x8000) = 0x3D96.
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x3D96], 0x48);

    let refused = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_RAM,
            "--output",
            &output_s,
            "--no-compress",
            "--force",
            "--jsonl",
        ],
        1,
    ));
    let label = refused["label"].as_str().expect("label");
    assert!(label.contains("High score"), "{label}");
}

#[test]
fn patch_create_lists_the_cheats_it_skipped() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let output = temp.child("cheat.ips");
    let input_s = input.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    let report = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "create",
            "--original",
            &input_s,
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_ROM,
            "--cheat",
            CHEAT_RAM,
            "--output",
            &output_s,
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(report["status"], "succeeded");
    let skipped = &report["details"]["skipped_cheats"];
    assert_eq!(skipped["descriptions"][0], "High score");
}

#[test]
fn conflicting_rom_cheats_fail_until_allowed() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let output = temp.child("patched.nes");
    let input_s = input.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();
    let args = |extra: &'static [&'static str]| {
        let mut args = vec![
            "patch",
            "apply",
            "--input",
            &input_s,
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_C1,
            "--cheat",
            CHEAT_C2,
            "--output",
            &output_s,
            "--no-compress",
            "--jsonl",
        ];
        args.extend_from_slice(extra);
        args
    };

    let failed = parse_single_json_line(&command_stdout(&args(&[]), 1));
    let label = failed["label"].as_str().expect("label");
    assert!(label.contains("cheat_write_conflict"), "{label}");
    assert!(
        label.contains(CHEAT_C1) && label.contains(CHEAT_C2),
        "{label}"
    );

    let allowed = parse_single_json_line(&command_stdout(&args(&["--allow-cheat-conflicts"]), 0));
    assert_eq!(allowed["status"], "succeeded");
    // Last selector wins: BD86:4A.
    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x3D96], 0x4A);
}

/// `--cheat-system` is validated by clap against every system the decoders know,
/// so an unknown name fails as a usage error (exit 2) before any work.
#[test]
fn cheat_system_rejects_unknown_systems_as_usage_errors() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    fs::write(input.path(), nes_rom()).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();

    let output = command_output_with_env(
        &[
            "cheat",
            "list",
            "--input",
            &input_s,
            "--cheat-system",
            "bogus",
        ],
        &[],
        2,
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(stderr.contains("--cheat-system"), "{stderr}");
    assert!(stderr.contains("gameboy-color"), "{stderr}");
    assert!(
        stderr.contains("sg1000") && stderr.contains("psx"),
        "{stderr}"
    );
    assert!(output.stdout.is_empty(), "{:?}", output.stdout);
}

/// `psx` and `sg1000` decode codes but have no database shard, so a command that
/// needs the database fails at run time with exit 1 and a clear message.
#[test]
fn cheat_list_for_a_system_without_a_database_fails_at_run_time() {
    let temp = setup_temp_dir();
    let input = temp.child("game.bin");
    fs::write(input.path(), vec![0u8; 0x8000]).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();

    for (value, name) in [("psx", "PlayStation"), ("sg1000", "SG-1000")] {
        let report = parse_single_json_line(&command_stdout(
            &[
                "cheat",
                "list",
                "--input",
                &input_s,
                "--cheat-system",
                value,
                "--jsonl",
            ],
            1,
        ));
        let label = report["label"].as_str().expect("label");
        assert!(
            label.contains(&format!("no cheat database exists for {name} ({value})")),
            "{label}"
        );
        assert!(label.contains("weave with code snapshots"), "{label}");
    }
}

/// A weave whose cheats carry code snapshots applies on an SG-1000 ROM with
/// `--cheat-system sg1000` and no database.
#[test]
fn weave_apply_with_code_snapshots_accepts_a_system_without_a_database() {
    let temp = setup_temp_dir();
    let input = temp.child("game.sg");
    fs::write(input.path(), vec![0u8; 0x8000]).expect("fixture");
    let weave = write_cheats_only_weave(
        &temp,
        "sg.json",
        serde_json::json!([{"id": "genie", "code": "11A-C3B", "codeKind": "game-genie"}]),
    );
    let database = temp.child("no-database");
    fs::create_dir_all(database.path()).expect("directory");
    let output = temp.child("patched.sg");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--weave",
            &weave,
            "--cheat-system",
            "sg1000",
            "--cheat-database",
            database.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_ne!(fs::read(output.path()).expect("output")[0x4AC3], 0);
}

/// `weave create --cheat` for [`nes_rom`], recording one bakeable cheat and
/// one the ROM's bytes cannot bake. Returns `(weave path, database path)`.
fn write_cheat_weave(temp: &TempDir, rom: &[u8]) -> (String, String) {
    let database = write_cheat_database(temp, rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), rom).expect("fixture");
    let weave = temp.child("rom-weaver-weave.json");
    let weave_s = weave.path().to_str().expect("path").to_owned();

    let report = parse_single_json_line(&command_stdout(
        &[
            "weave",
            "create",
            "--input",
            input.path().to_str().expect("path"),
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_ROM,
            "--output",
            &weave_s,
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(report["status"], "succeeded");
    let cheats = &report["details"]["weave_create"]["weave"]["cheats"];
    assert_eq!(cheats[0]["id"], CHEAT_ROM);
    assert_eq!(cheats[0]["code"], "AKE-LVS");
    assert_eq!(cheats[0]["revision"], "testrevision");

    // A cheat the ROM cannot bake is refused, not recorded.
    let refused = parse_single_json_line(&command_stdout(
        &[
            "weave",
            "create",
            "--input",
            input.path().to_str().expect("path"),
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_RAM,
            "--output",
            temp.child("refused.json").path().to_str().expect("path"),
            "--jsonl",
        ],
        1,
    ));
    let label = refused["label"].as_str().expect("label");
    assert!(label.contains("High score"), "{label}");
    (weave_s, database)
}

#[test]
fn weave_apply_reproduces_a_cheat_apply_byte_for_byte() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let (weave, database) = write_cheat_weave(&temp, &rom);
    let input = temp.child("game.nes");
    let input_s = input.path().to_str().expect("path").to_owned();
    let via_weave = temp.child("via-weave.nes");
    let via_weave_s = via_weave.path().to_str().expect("path").to_owned();
    let direct = temp.child("direct.nes");
    let direct_s = direct.path().to_str().expect("path").to_owned();

    let report = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--weave",
            &weave,
            "--cheat-database",
            &database,
            "--output",
            &via_weave_s,
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(report["status"], "succeeded");
    // AKE-LVS -> $BD86:48; header (16) + (0xBD86 - 0x8000) = 0x3D96.
    assert_eq!(fs::read(via_weave.path()).expect("output")[0x3D96], 0x48);

    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &input_s,
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_ROM,
            "--output",
            &direct_s,
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    assert_eq!(
        fs::read(via_weave.path()).expect("weave output"),
        fs::read(direct.path()).expect("direct output"),
        "a weave apply must reproduce the direct cheat apply byte-for-byte"
    );
}

#[test]
fn weave_apply_without_the_database_bakes_from_the_snapshot() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let (weave, _) = write_cheat_weave(&temp, &rom);
    let empty = temp.child("no-database");
    fs::create_dir_all(empty.path()).expect("directory");
    let empty_s = empty.path().to_str().expect("path").to_owned();
    let input_s = temp
        .child("game.nes")
        .path()
        .to_str()
        .expect("path")
        .to_owned();
    let output = temp.child("patched.nes");
    let output_s = output.path().to_str().expect("path").to_owned();
    let args = |weave: &str| {
        vec![
            "patch".to_owned(),
            "apply".to_owned(),
            "--input".to_owned(),
            input_s.clone(),
            "--weave".to_owned(),
            weave.to_owned(),
            "--cheat-database".to_owned(),
            empty_s.clone(),
            "--output".to_owned(),
            output_s.clone(),
            "--no-compress".to_owned(),
            "--force".to_owned(),
            "--jsonl".to_owned(),
        ]
    };
    fn borrowed(args: &[String]) -> Vec<&str> {
        args.iter().map(String::as_str).collect()
    }

    // The recorded entry bakes from its own code snapshot with no database.
    let report = parse_single_json_line(&command_stdout(&borrowed(&args(&weave)), 0));
    assert_eq!(report["status"], "succeeded");
    assert_eq!(fs::read(output.path()).expect("output")[0x3D96], 0x48);

    // An entry with no snapshot and no database fails, unless it is optional.
    let stripped = temp.child("stripped-weave.json");
    let mut parsed: Value =
        serde_json::from_str(&fs::read_to_string(&weave).expect("weave")).expect("weave json");
    parsed["cheats"][0]["code"] = Value::Null;
    parsed["cheats"][0]["id"] = Value::String("cheat_missing".to_owned());
    fs::write(
        stripped.path(),
        serde_json::to_vec(&parsed).expect("weave json"),
    )
    .expect("weave");
    let failed = parse_single_json_line(&command_stdout(
        &borrowed(&args(stripped.path().to_str().expect("path"))),
        1,
    ));
    let label = failed["label"].as_str().expect("label");
    assert!(label.contains("cheat_missing"), "{label}");
    assert!(label.contains("rom-weaver setup"), "{label}");
}

#[test]
fn weave_parse_lists_the_cheats_a_weave_carries() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let (weave, _) = write_cheat_weave(&temp, &rom);

    let report = parse_single_json_line(&command_stdout(
        &["weave", "parse", "--input", &weave, "--jsonl"],
        0,
    ));
    assert_eq!(report["status"], "succeeded");
    let label = report["label"].as_str().expect("label");
    assert!(label.contains("1 cheat entry"), "{label}");
    assert!(label.contains("Team runs faster"), "{label}");
    let cheats = report["details"]["weave"]["weave"]["cheats"]
        .as_array()
        .expect("cheats");
    assert_eq!(cheats.len(), 1);
    assert_eq!(cheats[0]["description"], "Team runs faster");
}

#[test]
fn patch_apply_emit_weave_records_the_cheat_selection() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let output = temp.child("patched.nes");
    let emitted = temp.child("emitted-weave.json");

    // The weave is written after the terminal apply event, so the last JSON
    // line is not the one that reports the apply.
    let events = parse_json_lines(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_ROM,
            "--output",
            output.path().to_str().expect("path"),
            "--emit-weave",
            emitted.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert!(
        events
            .iter()
            .any(|event| event["command"] == "patch-apply" && event["status"] == "succeeded"),
        "{events:?}"
    );
    let parsed: Value =
        serde_json::from_str(&fs::read_to_string(emitted.path()).expect("emitted weave"))
            .expect("weave json");
    assert_eq!(parsed["cheats"][0]["id"], CHEAT_ROM);
    assert_eq!(parsed["cheats"][0]["code"], "AKE-LVS");
    assert!(parsed["patches"].as_array().expect("patches").is_empty());
}

/// Write a hand-authored cheats-only weave beside [`nes_rom`], so the shapes
/// `weave create` never emits can be applied too.
fn write_cheats_only_weave(temp: &TempDir, name: &str, cheats: Value) -> String {
    let weave = temp.child(name);
    let document = serde_json::json!({
        "version": 1,
        "rom": { "path": "game.nes" },
        "patches": [],
        "cheats": cheats,
    });
    fs::write(
        weave.path(),
        serde_json::to_vec(&document).expect("weave json"),
    )
    .expect("weave");
    weave.path().to_str().expect("path").to_owned()
}

#[test]
fn an_all_skipped_optional_weave_names_what_it_dropped() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let empty = temp.child("no-database");
    fs::create_dir_all(empty.path()).expect("directory");
    let weave = write_cheats_only_weave(
        &temp,
        "optional-only-weave.json",
        serde_json::json!([{ "id": CHEAT_RAM, "optional": true }]),
    );
    let output = temp.child("patched.nes");

    let report = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--weave",
            &weave,
            "--cheat-database",
            empty.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    ));
    let label = report["label"].as_str().expect("label");
    assert!(
        label.contains("every cheat this weave records was skipped"),
        "{label}"
    );
    assert!(label.contains(CHEAT_RAM), "{label}");
    assert!(!label.contains("was not executed"), "{label}");
    assert!(!output.path().exists());
}

#[test]
fn emit_weave_keeps_an_applied_cheat_that_shares_an_id_with_a_skipped_one() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let empty = temp.child("no-database");
    fs::create_dir_all(empty.path()).expect("directory");
    let database = empty.path().to_str().expect("path").to_owned();
    // Both entries name `cheat_rom`. With no database the second has no code
    // to fall back on, so it is skipped while the first applies from its
    // snapshot - the skip is tracked by index, not by id.
    let weave = write_cheats_only_weave(
        &temp,
        "twin-weave.json",
        serde_json::json!([
            { "id": CHEAT_ROM, "code": "AKE-LVS" },
            { "id": CHEAT_ROM, "optional": true },
        ]),
    );
    let output = temp.child("patched.nes");
    let emitted = temp.child("emitted-weave.json");

    let events = parse_json_lines(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--weave",
            &weave,
            "--cheat-database",
            &database,
            "--output",
            output.path().to_str().expect("path"),
            "--emit-weave",
            emitted.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert!(
        events
            .iter()
            .any(|event| event["command"] == "patch-apply" && event["status"] == "succeeded"),
        "{events:?}"
    );
    let parsed: Value =
        serde_json::from_str(&fs::read_to_string(emitted.path()).expect("emitted weave"))
            .expect("weave json");
    let cheats = parsed["cheats"].as_array().expect("cheats");
    assert_eq!(cheats.len(), 1, "{cheats:?}");
    assert_eq!(cheats[0]["id"], CHEAT_ROM);
}

#[test]
fn weave_create_from_a_spec_lets_an_explicit_cheat_replace_its_cheats() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let spec = temp.child("spec.json");
    fs::write(
        spec.path(),
        serde_json::to_vec(&serde_json::json!({
            "version": 1,
            "rom": { "path": "game.nes" },
            "patches": [],
            "cheats": [{ "id": CHEAT_ROM }],
        }))
        .expect("spec json"),
    )
    .expect("spec");
    let output = temp.child("rom-weaver-weave.json");
    let spec_s = spec.path().to_str().expect("path").to_owned();
    let output_s = output.path().to_str().expect("path").to_owned();

    // Without --cheat the spec's own entries carry through.
    let kept = parse_single_json_line(&command_stdout(
        &[
            "weave", "create", "--from", &spec_s, "--output", &output_s, "--jsonl",
        ],
        0,
    ));
    let cheats = kept["details"]["weave_create"]["weave"]["cheats"]
        .as_array()
        .expect("cheats");
    assert_eq!(cheats.len(), 1);
    assert_eq!(cheats[0]["id"], CHEAT_ROM);

    // With --cheat the selection replaces them rather than appending.
    let replaced = parse_single_json_line(&command_stdout(
        &[
            "weave",
            "create",
            "--from",
            &spec_s,
            "--cheat-database",
            &database,
            "--cheat",
            CHEAT_ROM,
            "--output",
            &output_s,
            "--force",
            "--jsonl",
        ],
        0,
    ));
    let cheats = replaced["details"]["weave_create"]["weave"]["cheats"]
        .as_array()
        .expect("cheats");
    assert_eq!(cheats.len(), 1, "{cheats:?}");
    assert_eq!(cheats[0]["id"], CHEAT_ROM);
    assert_eq!(cheats[0]["code"], "AKE-LVS");
}

#[test]
fn without_cheats_runs_the_weave_patch_chain_alone() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let (weave, database) = write_cheat_weave(&temp, &rom);
    let input = temp.child("game.nes");
    let output = temp.child("patched.nes");

    // A cheats-only weave has nothing left once the cheats are dropped.
    let refused = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().expect("path"),
            "--weave",
            &weave,
            "--cheat-database",
            &database,
            "--without-cheats",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        1,
    ));
    assert_eq!(refused["status"], "failed");
    assert!(!output.path().exists());
}

/// A cheat lands after the explicit patch chain: the patch's own source
/// checksum still matches, and the cheat wins over a patch that changes the
/// same byte.
#[test]
fn cheat_codes_apply_after_explicit_patches() {
    let temp = setup_temp_dir();
    let original = temp.child("game.nes");
    let modified = temp.child("modified.nes");
    let patch = temp.child("hack.bps");
    let output = temp.child("final.nes");
    let mut hacked = nes_rom();
    hacked[0x100] = 0x22;
    hacked[0x3D96] = 0x11; // the byte AKE-LVS writes
    fs::write(original.path(), nes_rom()).expect("fixture");
    fs::write(modified.path(), hacked).expect("fixture");
    let original_s = original.path().to_str().expect("path").to_owned();
    let patch_s = patch.path().to_str().expect("path").to_owned();

    let create = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "create",
            "--original",
            &original_s,
            "--modified",
            modified.path().to_str().expect("path"),
            "--output",
            &patch_s,
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(create["status"], "succeeded");
    assert_eq!(create["format"], "BPS");

    let apply = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            &original_s,
            "--patch",
            &patch_s,
            "--code",
            "AKE-LVS",
            "--output",
            output.path().to_str().expect("path"),
            "--no-compress",
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(apply["status"], "succeeded");

    let patched = fs::read(output.path()).expect("output");
    assert_eq!(patched[0x100], 0x22, "the patch's own change survives");
    assert_eq!(patched[0x3D96], 0x48, "the cheat wins over the patch");
}

/// `--code` with an extended SOLID header records the codes in the comment
/// unless the caller wrote one.
#[test]
fn cheat_create_solid_comment_records_codes() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    let patch = temp.child("cheat.solid");
    fs::write(input.path(), nes_rom()).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();
    let patch_s = patch.path().to_str().expect("path").to_owned();

    let create = parse_single_json_line(&command_stdout(
        &[
            "patch",
            "create",
            "--original",
            &input_s,
            "--code",
            "AKE-LVS",
            "--solid-extended",
            "--output",
            &patch_s,
            "--jsonl",
        ],
        0,
    ));
    assert_eq!(create["status"], "succeeded");
    assert_eq!(create["format"], "SOLID");
    let bytes = fs::read(patch.path()).expect("patch");
    let text = String::from_utf8_lossy(&bytes);
    assert!(
        text.contains("cheat codes (nes): AKE-LVS"),
        "SOLID comment should record the codes"
    );
}

#[test]
fn new_cheat_formats_bake_exact_bytes_and_export_patches() {
    let mut rocky_rom = nes_rom();
    rocky_rom[16 + 0x1123] = 0xDE;
    let cases = [
        (
            "nes",
            "pro-action-rocky",
            "15C93C0A",
            rocky_rom,
            16 + 0x1123,
            vec![0xBD],
        ),
        (
            "snes",
            "gold-finger",
            "00000ABCDEF070",
            vec![0u8; 0x8000],
            0,
            vec![0xAB, 0xCD, 0xEF],
        ),
        (
            "gba",
            "game-shark-v1",
            "CDE69477 3E02C83D",
            gba_rom(),
            0x20,
            vec![0x34, 0x12],
        ),
        (
            "gba",
            "action-replay-v3",
            "57B5956C 0C9B860D\n463A0AF6 5A9BF7D9",
            gba_rom(),
            0x40,
            vec![0xCD, 0xAB],
        ),
    ];
    for (system, kind, code, original, offset, bytes) in cases {
        let temp = setup_temp_dir();
        let input = temp.child("input.bin");
        let output = temp.child("output.bin");
        let patch = temp.child("cheat.ips");
        let roundtrip = temp.child("roundtrip.bin");
        fs::write(input.path(), &original).unwrap();
        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                input.path().to_str().unwrap(),
                "--code-system",
                system,
                "--code-kind",
                kind,
                "--code",
                code,
                "--output",
                output.path().to_str().unwrap(),
                "--no-compress",
                "--jsonl",
            ],
            0,
        );
        let mut expected = original;
        expected[offset..offset + bytes.len()].copy_from_slice(&bytes);
        assert_eq!(fs::read(output.path()).unwrap(), expected, "{kind}");
        command_stdout(
            &[
                "patch",
                "create",
                "--original",
                input.path().to_str().unwrap(),
                "--code-system",
                system,
                "--code-kind",
                kind,
                "--code",
                code,
                "--output",
                patch.path().to_str().unwrap(),
                "--jsonl",
            ],
            0,
        );
        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                input.path().to_str().unwrap(),
                "--patch",
                patch.path().to_str().unwrap(),
                "--patch-header",
                "keep",
                "--output-header",
                "keep",
                "--output",
                roundtrip.path().to_str().unwrap(),
                "--no-compress",
                "--jsonl",
            ],
            0,
        );
        assert_eq!(fs::read(roundtrip.path()).unwrap(), expected, "{kind} IPS");
    }
}

#[test]
fn explicit_code_kind_survives_weave_snapshot_replay() {
    let temp = setup_temp_dir();
    let mut rom = nes_rom();
    rom[16 + 0x1123] = 0xDE;
    let input = temp.child("game.nes");
    fs::write(input.path(), &rom).unwrap();
    let database = temp.child("no-database");
    fs::create_dir_all(database.path()).unwrap();
    let weave = write_cheats_only_weave(
        &temp,
        "rocky.json",
        serde_json::json!([
            {"id": "rocky", "code": "15C93C0A", "codeKind": "pro-action-rocky"}
        ]),
    );
    let emitted = temp.child("emitted.json");
    let first = temp.child("first.nes");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().unwrap(),
            "--weave",
            &weave,
            "--cheat-database",
            database.path().to_str().unwrap(),
            "--emit-weave",
            emitted.path().to_str().unwrap(),
            "--output",
            first.path().to_str().unwrap(),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    let document: serde_json::Value =
        serde_json::from_slice(&fs::read(emitted.path()).unwrap()).unwrap();
    assert_eq!(document["cheats"][0]["codeKind"], "pro-action-rocky");
    let replay = temp.child("replay.nes");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().unwrap(),
            "--weave",
            emitted.path().to_str().unwrap(),
            "--cheat-database",
            database.path().to_str().unwrap(),
            "--output",
            replay.path().to_str().unwrap(),
            "--no-compress",
            "--jsonl",
        ],
        0,
    );
    rom[16 + 0x1123] = 0xBD;
    assert_eq!(fs::read(replay.path()).unwrap(), rom);
}

#[test]
fn human_results_cheat_list_keeps_title_count_and_attribution_when_empty() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("unrelated-dump.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let shard = Path::new(&database).join("nintendo-nintendo-entertainment-system.json");
    let mut data: Value = serde_json::from_slice(&fs::read(&shard).expect("shard")).expect("JSON");
    data["games"][0]["cheats"] = serde_json::json!([]);
    fs::write(&shard, serde_json::to_vec(&data).expect("JSON")).expect("empty shard");
    let output = String::from_utf8(command_stdout(
        &[
            "cheat",
            "list",
            "-i",
            input.path().to_str().expect("path"),
            "--cheat-database",
            &database,
        ],
        0,
    ))
    .expect("UTF-8");
    assert!(output.contains("0 cheat(s) for Test Game"), "{output}");
    assert!(output.contains("CC-BY-SA-4.0"), "{output}");
}

#[test]
fn cheat_list_reports_the_missing_rom_like_every_other_command() {
    let temp = setup_temp_dir();
    let input = temp.child("missing.nes");
    let input_s = input.path().to_str().expect("path");
    for system_args in [vec![], vec!["--cheat-system", "nes"]] {
        let mut args = vec!["cheat", "list", "--input", input_s, "--jsonl"];
        args.extend(system_args);
        let report = parse_single_json_line(&command_stdout(&args, 1));
        let label = report["label"].as_str().expect("label");
        assert_eq!(label, format!("input path does not exist: `{input_s}`"));
        assert_eq!(report["error_kind"], "validation");
    }
}

#[test]
fn cheat_list_names_its_own_system_flag_when_the_rom_system_is_unknown() {
    let temp = setup_temp_dir();
    let rom = temp.child("unknown.bin");
    fs::write(rom.path(), vec![0x22_u8; 48]).expect("rom fixture");
    let json = run_single_json_event(
        &[
            "cheat",
            "list",
            "--input",
            rom.path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let message = json["error"]["message"].as_str().expect("error message");
    assert!(message.contains("--cheat-system"), "{message}");
    assert!(!message.contains("--code-system"), "{message}");
}

#[test]
fn patch_apply_dry_run_counts_device_codes() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    fs::write(input.path(), nes_rom()).expect("fixture");
    let report = parse_json_lines(&command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            input.path().to_str().unwrap(),
            "--code",
            "AKE-LVS",
            "--output",
            temp.child("out.nes").path().to_str().unwrap(),
            "--no-compress",
            "--dry-run",
            "--jsonl",
        ],
        0,
    ));
    let label = report.last().expect("event")["label"].as_str().unwrap();
    assert!(label.contains("would apply 1 patch(es)"), "{label}");
}

#[test]
fn cheat_list_accepts_a_positional_rom() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("unrelated-dump.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let input_s = input.path().to_str().expect("path").to_owned();

    let list = |args: &[&str]| {
        let mut full = vec!["cheat", "list"];
        full.extend_from_slice(args);
        full.extend(["--cheat-database", &database, "--jsonl"]);
        let report = parse_single_json_line(&command_stdout(&full, 0));
        report["details"]["cheat_list"].clone()
    };
    let positional = list(&[&input_s]);
    assert_eq!(positional["game_id"], "game_test");
    assert_eq!(positional, list(&["--input", &input_s]));

    command_stdout(
        &[
            "cheat",
            "list",
            &input_s,
            "--input",
            &input_s,
            "--cheat-database",
            &database,
        ],
        2,
    );
}

#[test]
fn cheat_list_prints_one_row_for_each_cheat() {
    let temp = setup_temp_dir();
    let rom = nes_rom();
    let database = write_cheat_database(&temp, &rom);
    let input = temp.child("unrelated-dump.nes");
    fs::write(input.path(), &rom).expect("fixture");
    let output = command_stdout(
        &[
            "cheat",
            "list",
            "--input",
            input.path().to_str().expect("path"),
            "--cheat-database",
            &database,
        ],
        0,
    );
    let text = String::from_utf8(output).expect("text");
    assert!(
        text.contains("system nes, matched by exact (game game_test)"),
        "{text}"
    );
    let row = text
        .lines()
        .find(|line| line.contains(CHEAT_ROM))
        .unwrap_or_else(|| panic!("no row for {CHEAT_ROM}: {text}"));
    assert!(row.contains("rom") && row.contains("AKE-LVS"), "{row}");
}
