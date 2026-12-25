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
