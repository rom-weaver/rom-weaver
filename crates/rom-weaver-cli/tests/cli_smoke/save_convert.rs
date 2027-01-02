use super::shared::*;

const KIB: usize = 1024;

fn path_str(path: &Path) -> &str {
    path.to_str().expect("UTF-8 path")
}

fn write(temp: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let path = temp.child(name).path().to_path_buf();
    fs::write(&path, bytes).expect("fixture");
    path
}

fn convert(args: &[&str], expected_code: i32) -> Value {
    let mut full = vec!["save", "convert"];
    full.extend_from_slice(args);
    full.push("--json");
    run_single_json_event(&full, expected_code)
}

fn error_code(report: &Value) -> &str {
    report["error"]["code"].as_str().expect("error code")
}

#[test]
fn save_convert_moves_a_ds_save_to_desmume_and_back() {
    let temp = setup_temp_dir();
    let save = pseudo_random_bytes(512 * KIB, 11);
    let input = write(&temp, "game.sav", &save);
    let report = convert(&[path_str(&input), "-f", "dsv"], 0);
    let dsv = temp.child("game.dsv").path().to_path_buf();
    assert_eq!(
        report["details"]["save_convert"],
        serde_json::json!({
            "source": "raw save",
            "target": "dsv",
            "outputs": [{ "path": path_str(&dsv), "suffix": ".dsv", "size": 512 * KIB + 122 }],
        })
    );
    assert_emitted_file(&report, &dsv, Some("game-save"));

    let raw = temp.child("back.sav").path().to_path_buf();
    convert(&[path_str(&dsv), "-f", "raw", "-o", path_str(&raw)], 0);
    assert!(fs::read(raw).unwrap() == save);
    assert!(fs::read(input).unwrap() == save, "the source is untouched");
}

#[test]
fn save_convert_joins_and_splits_n64_files() {
    let temp = setup_temp_dir();
    let eeprom = pseudo_random_bytes(2 * KIB, 1);
    let sram = pseudo_random_bytes(32 * KIB, 2);
    let eep = write(&temp, "mario.eep", &eeprom);
    let sra = write(&temp, "mario.sra", &sram);
    convert(&[path_str(&eep), path_str(&sra), "-f", "n64-srm"], 0);
    let combined = temp.child("mario.srm").path().to_path_buf();
    assert_eq!(fs::metadata(&combined).unwrap().len(), 296_960);

    let folder = temp.child("split").path().to_path_buf();
    let split = [path_str(&combined), "-f", "n64-files", "-o"];
    let report = convert(&[&split[..], &[path_str(&folder)]].concat(), 0);
    let outputs = report["details"]["save_convert"]["outputs"]
        .as_array()
        .unwrap();
    assert_eq!(outputs.len(), 2, "blank devices write no file");
    assert!(fs::read(folder.join("mario.eep")).unwrap() == eeprom);
    assert!(fs::read(folder.join("mario.sra")).unwrap() == sram);

    let blocked = convert(&[&split[..], &[path_str(&folder)]].concat(), 1);
    assert_eq!(blocked["status"], "failed");
    convert(&[&split[..], &[path_str(&folder), "--force"]].concat(), 0);
}

#[test]
fn save_convert_builds_a_gameshark_save_from_the_rom_header() {
    let temp = setup_temp_dir();
    let save = pseudo_random_bytes(64 * KIB, 3);
    let input = write(&temp, "game.sav", &save);
    let without_rom = convert(&[path_str(&input), "-f", "sps"], 1);
    assert_eq!(error_code(&without_rom), "save_convert_rom_required");

    let rom = write(&temp, "game.gba", &build_test_gba_rom(4 * KIB));
    convert(&[path_str(&input), "-f", "sps", "--rom", path_str(&rom)], 0);
    let sps = temp.child("game.sps").path().to_path_buf();
    convert(&[path_str(&sps), "-f", "raw"], 0);
    let free_name = temp.child("game-converted.sav").path().to_path_buf();
    assert!(fs::read(free_name).unwrap() == save);
}

#[test]
fn save_convert_pads_trims_and_protects_data() {
    let temp = setup_temp_dir();
    let save = pseudo_random_bytes(8 * KIB, 4);
    let input = write(&temp, "game.srm", &save);
    let padded = temp.child("padded.srm").path().to_path_buf();
    let base = [path_str(&input), "-f", "raw", "-o", path_str(&padded)];
    convert(
        &[&base[..], &["--size", "32K", "--fill", "0x00"]].concat(),
        0,
    );
    let mut expected = save.clone();
    expected.resize(32 * KIB, 0);
    assert!(fs::read(&padded).unwrap() == expected);

    let trimmed = temp.child("trimmed.srm").path().to_path_buf();
    let trim = [path_str(&padded), "-f", "raw", "-o", path_str(&trimmed)];
    convert(&[&trim[..], &["--size", "8K"]].concat(), 0);
    assert!(fs::read(&trimmed).unwrap() == save);

    let cut = temp.child("cut.srm").path().to_path_buf();
    let cut_args = [
        path_str(&input),
        "-f",
        "raw",
        "--size",
        "4096",
        "-o",
        path_str(&cut),
    ];
    let refused = convert(&cut_args, 1);
    assert_eq!(error_code(&refused), "save_convert_data_loss");
    assert!(!cut.exists());
    let report = convert(&[&cut_args[..], &["--truncate"]].concat(), 0);
    assert_eq!(report["details"]["warnings"].as_array().unwrap().len(), 1);
    assert!(fs::read(&cut).unwrap() == save[..4 * KIB]);
}

#[test]
fn save_convert_dry_run_plans_every_file_and_writes_none() {
    let temp = setup_temp_dir();
    let mut combined = vec![0xff; 296_960];
    combined[..4].copy_from_slice(b"save");
    let input = write(&temp, "game.srm", &combined);
    let report = convert(
        &[path_str(&input), "-f", "n64-files", "--split-paks", "-n"],
        0,
    );
    let outputs = report["details"]["save_convert"]["outputs"]
        .as_array()
        .unwrap();
    let suffixes: Vec<_> = outputs.iter().map(|output| &output["suffix"]).collect();
    assert_eq!(suffixes, [".eep", "-1.mpk", "-2.mpk", "-3.mpk", "-4.mpk"]);
    assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 1);
}

#[test]
fn save_convert_streams_one_file_to_stdout() {
    let temp = setup_temp_dir();
    let save = pseudo_random_bytes(8 * KIB, 5);
    let input = write(&temp, "game.sav", &save);
    let args = ["save", "convert", path_str(&input), "-o", "-", "-f"];
    assert!(command_stdout(&[&args[..], &["raw"]].concat(), 0) == save);
    let refused = command_output_with_env(&[&args[..], &["n64-files"]].concat(), &[], 2);
    assert!(refused.stdout.is_empty());
}

#[test]
fn save_convert_rejects_bad_sizes_and_fill_bytes() {
    let temp = setup_temp_dir();
    let input = write(&temp, "game.sav", &[1; 16]);
    for (option, value) in [
        ("--size", "0"),
        ("--size", "12Q"),
        ("--size", "99999999999G"),
        ("--fill", "0x100"),
        ("--fill", "zz"),
    ] {
        let args = [
            "save",
            "convert",
            path_str(&input),
            "-f",
            "raw",
            option,
            value,
        ];
        let output = command_output_with_env(&args, &[], 2);
        let stderr = String::from_utf8(output.stderr).unwrap();
        assert!(stderr.contains(value), "{option} {value}: {stderr}");
    }
}

/// A PlayStation card with a one-block save in each of `products`.
fn playstation_card(products: &[&str]) -> Vec<u8> {
    let mut card = vec![0u8; 128 * KIB];
    card[..2].copy_from_slice(b"MC");
    for (index, product) in products.iter().enumerate() {
        let block = index + 1;
        let frame = &mut card[block * 0x80..][..0x80];
        frame[0] = 0x51;
        frame[5] = 0x20;
        frame[8..10].fill(0xff);
        frame[10..10 + product.len()].copy_from_slice(product.as_bytes());
        frame[0x7f] = frame[..0x7f].iter().fold(0, |sum, byte| sum ^ byte);
        card[block * 0x2000..][..2].copy_from_slice(b"SC");
        card[block * 0x2000 + 2] = block as u8;
    }
    card
}

#[test]
fn save_convert_splits_a_card_into_a_folder_and_one_save_into_a_file() {
    let temp = setup_temp_dir();
    let two = write(
        &temp,
        "two.mcr",
        &playstation_card(&["BASLUS-1", "BASLUS-2"]),
    );
    let folder = temp.child("saves").path().to_path_buf();
    let split = [path_str(&two), "-f", "mcs", "-o", path_str(&folder)];
    let report = convert(&split, 0);
    let outputs = report["details"]["save_convert"]["outputs"]
        .as_array()
        .unwrap();
    assert_eq!(outputs.len(), 2);
    let single = folder.join("two-BASLUS-2.mcs");
    let bytes = fs::read(&single).unwrap();
    assert_eq!(bytes.len(), 0x80 + 0x2000);
    assert_eq!(&bytes[0x80..0x83], b"SC\x02");

    let one = write(&temp, "one.mcr", &playstation_card(&["BASLUS-1"]));
    let file = temp.child("one.mcs").path().to_path_buf();
    convert(&[path_str(&one), "-f", "mcs", "-o", path_str(&file)], 0);
    assert_eq!(fs::metadata(&file).unwrap().len(), 0x80 + 0x2000);
    // A path that ends in a separator is a folder, made when it is missing.
    let new_folder = format!("{}/", path_str(temp.child("new").path()));
    let into_new = [path_str(&one), "-f", "mcs", "-o", &new_folder];
    convert(&into_new, 0);
    assert!(temp.child("new/one.mcs").path().is_file());
    // With an existing folder as the output, the file goes into it.
    convert(&[path_str(&one), "-f", "mcs", "-o", path_str(&folder)], 0);
    assert!(folder.join("one.mcs").is_file());
}

#[cfg(unix)]
#[test]
fn save_convert_refuses_two_outputs_that_are_links_to_one_file() {
    let temp = setup_temp_dir();
    let card = write(
        &temp,
        "two.mcr",
        &playstation_card(&["BASLUS-1", "BASLUS-2"]),
    );
    let folder = temp.child("saves").path().to_path_buf();
    fs::create_dir(&folder).unwrap();
    let first = folder.join("two-BASLUS-1.mcs");
    fs::write(&first, b"old").unwrap();
    fs::hard_link(&first, folder.join("two-BASLUS-2.mcs")).unwrap();

    let split = [path_str(&card), "-f", "mcs", "-o", path_str(&folder)];
    let report = convert(&[&split[..], &["--force"]].concat(), 1);

    assert_eq!(error_code(&report), "save_outputs_share_a_file");
    assert_eq!(fs::read(&first).unwrap(), b"old");
}

#[cfg(unix)]
#[test]
fn save_convert_picks_another_name_when_a_broken_link_has_the_first() {
    let temp = setup_temp_dir();
    let input = write(&temp, "game.sav", &pseudo_random_bytes(512 * KIB, 11));
    let missing = temp.child("missing.dsv").path().to_path_buf();
    std::os::unix::fs::symlink(&missing, temp.child("game.dsv").path()).unwrap();

    convert(&[path_str(&input), "-f", "dsv", "--force"], 0);

    assert!(!missing.exists());
    assert!(temp.child("game-converted.dsv").path().is_file());
}

#[test]
fn save_convert_writes_the_save_of_a_named_retroarch_core() {
    let temp = setup_temp_dir();
    let save = pseudo_random_bytes(32 * KIB, 21);
    let input = write(&temp, "zelda.sra", &save);
    let base = ["save", "convert", path_str(&input), "-f", "retroarch"];
    let without_system = command_output_with_env(&base, &[], 2);
    assert!(String::from_utf8_lossy(&without_system.stderr).contains("--system"));

    let report = convert(&[&base[2..], &["--system", "n64"]].concat(), 0);
    let srm = temp.child("zelda.srm").path().to_path_buf();
    assert_eq!(fs::metadata(&srm).unwrap().len(), 296_960);
    assert!(
        report["warnings"][0]
            .as_str()
            .unwrap()
            .contains("byte order")
    );

    let wrong = convert(&[&base[2..], &["--system", "psx"]].concat(), 1);
    assert_eq!(error_code(&wrong), "save_convert_not_ps1_card");
}

#[test]
fn save_convert_streams_no_format_that_can_write_several_files() {
    let temp = setup_temp_dir();
    let input = write(&temp, "card.mcr", &playstation_card(&["BASLUS-1"]));
    for format in ["mcs", "psv", "psu", "gci", "n64-files"] {
        let args = ["save", "convert", path_str(&input), "-f", format, "-o", "-"];
        assert!(
            command_output_with_env(&args, &[], 2).stdout.is_empty(),
            "{format}"
        );
    }
}

#[test]
fn save_convert_puts_a_cheat_device_export_onto_a_memory_card() {
    let export = fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../rom-weaver-save/tests/fixtures/saves/ps2-export.max"),
    )
    .unwrap();
    let temp = setup_temp_dir();
    let input = write(&temp, "game.max", &export);
    convert(&[path_str(&input), "-f", "psu"], 0);
    let psu = temp.child("game.psu").path().to_path_buf();
    convert(&[path_str(&psu), "-f", "ps2"], 0);
    let card = temp.child("game.ps2").path().to_path_buf();
    assert_eq!(fs::metadata(&card).unwrap().len(), 8_650_752);

    // The save replaces its older copy on the card, which is then the same card again.
    let again = temp.child("again.ps2").path().to_path_buf();
    let onto_card = ["-f", "ps2", "--template", path_str(&card), "-o"];
    convert(
        &[&[path_str(&input)], &onto_card[..], &[path_str(&again)]].concat(),
        0,
    );
    assert!(fs::read(card).unwrap() == fs::read(&again).unwrap());
    // The template is the card to keep, so it is never the output.
    let blocked = [path_str(&input), "-f", "ps2", "--template"];
    let over_template = [path_str(&again), "-o", path_str(&again), "--force"];
    convert(&[&blocked[..], &over_template[..]].concat(), 1);
}

#[test]
fn save_convert_dry_run_reports_the_warnings_of_the_run() {
    let temp = setup_temp_dir();
    let input = write(&temp, "game.sav", &pseudo_random_bytes(8 * KIB, 9));
    let output = temp.path().join("cut.sav");
    let args = [
        path_str(&input),
        "-o",
        path_str(&output),
        "-f",
        "raw",
        "--size",
        "4096",
        "--truncate",
    ];
    let planned = convert(&[&args[..], &["-n"]].concat(), 0);
    assert!(!output.exists());
    assert_eq!(
        planned["details"]["writes"],
        serde_json::json!([path_str(&output)])
    );
    let run = convert(&args, 0);
    let warnings = &planned["details"]["warnings"];
    assert_eq!(warnings.as_array().map(Vec::len), Some(1), "{planned}");
    assert_eq!(*warnings, run["details"]["warnings"]);
}
