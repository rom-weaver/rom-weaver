use super::shared::*;
use serde_json::{Value, json};

const ROM: &[u8] = b"0123456789abcdef";

fn crc32(bytes: &[u8]) -> String {
    format!("{:08x}", crc32fast::hash(bytes))
}

fn checks(crc: &str) -> Value {
    json!({ "checksums": { "crc32": crc } })
}

fn patched(edits: &[(usize, u8)]) -> Vec<u8> {
    let mut rom = ROM.to_vec();
    for (offset, value) in edits {
        rom[*offset] = *value;
    }
    rom
}

/// A folder with `game.bin`, a `wrong.bin`, and the patches [`weave`] names.
fn fixture() -> TempDir {
    let temp = setup_temp_dir();
    let mut wrong = ROM.to_vec();
    wrong[8] = b'X';
    fs::write(temp.path().join("game.bin"), ROM).expect("rom");
    fs::write(temp.path().join("wrong.bin"), wrong).expect("wrong rom");
    for (name, offset, value) in [("main.ips", 0, 0xAA), ("extra.ips", 1, 0xBB)] {
        let record = TestIpsRecord::Literal {
            offset,
            data: vec![value],
        };
        fs::write(temp.path().join(name), build_ips_patch(vec![record], None)).expect("patch");
    }
    temp
}

/// A weave with a required and an optional patch, each with the checksum of its result.
fn weave() -> Value {
    json!({
        "version": 1,
        "rom": { "path": "game.bin", "checks": checks(&crc32(ROM)) },
        "patches": [
            { "path": "main.ips", "name": "Main", "outputChecks": checks(&crc32(&patched(&[(0, 0xAA)]))) },
            { "path": "extra.ips", "name": "Extra", "optional": true,
              "outputChecks": checks(&crc32(&patched(&[(0, 0xAA), (1, 0xBB)]))) },
        ],
        "output": {},
    })
}

fn write_weave(temp: &TempDir, name: &str, weave: &Value) {
    fs::write(temp.path().join(name), weave.to_string()).expect("weave");
}

/// Runs in `temp`, with its own empty temporary folder that must be empty again afterwards.
fn run_in(temp: &TempDir, args: &[&str], code: i32) -> Value {
    let scratch = setup_temp_dir();
    let before = files_in(temp.path());
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .current_dir(temp.path())
        .env("TMPDIR", scratch.path())
        .args(args)
        .arg("--json")
        .output()
        .expect("run");
    assert_eq!(output.status.code(), Some(code), "{args:?}: {output:?}");
    if args[1] == "validate" {
        assert_eq!(files_in(temp.path()), before, "{args:?} left a file");
        assert_eq!(files_in(scratch.path()), Vec::<PathBuf>::new(), "{args:?}");
    }
    parse_single_json_line(&output.stdout)
}

fn files_in(dir: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for entry in fs::read_dir(dir).expect("folder") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            files.extend(files_in(&path));
        } else {
            files.push(path);
        }
    }
    files.sort();
    files
}

#[test]
fn a_weave_is_validated_by_flag_or_as_the_input() {
    let temp = fixture();
    write_weave(&temp, "rom-weaver-weave.json", &weave());

    for args in [
        &["-i", "game.bin", "--weave", "rom-weaver-weave.json"][..],
        &["-i", "rom-weaver-weave.json"],
    ] {
        let report = run_in(&temp, &[&["patch", "validate"], args].concat(), 0);

        assert_eq!(report["command"], "patch-validate");
        let validation = &report["details"]["patch_validation"];
        assert_eq!(validation["status"], "passed", "{report}");
        assert_eq!(validation["patch_count"], 1, "{report}");
        assert!(report["details"]["emitted_files"].is_null(), "{report}");
        let label = report["label"].as_str().expect("label");
        assert!(
            label.starts_with("patch validation passed for 1 patch(es)"),
            "{label}"
        );
        assert!(label.contains("output checksum(s) verified"), "{label}");
    }
}

#[test]
fn weave_validation_chooses_the_same_patches_as_apply() {
    let temp = fixture();
    let mut spec = weave();
    // Without Main, Extra's recorded result cannot match.
    write_weave(&temp, "both.json", &spec);
    spec["patches"][1]["outputChecks"] = checks("00000000");
    write_weave(&temp, "bad-extra.json", &spec);

    let count = |args: &[&str]| {
        let args = [&["patch", "validate", "-i", "game.bin"], args].concat();
        run_in(&temp, &args, 0)["details"]["patch_validation"]["patch_count"].clone()
    };
    assert_eq!(count(&["--weave", "both.json"]), 1);
    assert_eq!(count(&["--weave", "both.json", "--with", "Extra"]), 2);
    // A bad optional patch fails only when it is chosen.
    assert_eq!(count(&["--weave", "bad-extra.json"]), 1);
    run_in(
        &temp,
        &[
            "patch",
            "validate",
            "-i",
            "game.bin",
            "--weave",
            "bad-extra.json",
            "--with",
            "Extra",
        ],
        1,
    );
    run_in(
        &temp,
        &[
            "patch",
            "validate",
            "-i",
            "game.bin",
            "--weave",
            "both.json",
            "--without",
            "Nothing",
        ],
        1,
    );
}

#[test]
fn weave_validation_fails_for_what_makes_apply_fail() {
    let temp = fixture();
    let good = weave();
    let mut bad_output = good.clone();
    bad_output["patches"][0]["outputChecks"] = checks("00000000");
    let mut missing_patch = good.clone();
    missing_patch["patches"][0]["path"] = json!("gone.ips");
    fs::write(temp.path().join("broken.ips"), b"PATCH\0\0").expect("broken patch");
    let mut broken_patch = good.clone();
    broken_patch["patches"][0]["path"] = json!("broken.ips");

    for (case, rom, spec, expected) in [
        ("wrong-rom", "wrong.bin", &good, "input checksum mismatch"),
        (
            "bad-output",
            "game.bin",
            &bad_output,
            "output checksum mismatch",
        ),
        ("missing-patch", "game.bin", &missing_patch, "gone.ips"),
        ("broken-patch", "game.bin", &broken_patch, "IPS"),
    ] {
        let name = format!("{case}.json");
        write_weave(&temp, &name, spec);
        let shared = ["-i", rom, "--weave", &name];
        let validated = run_in(&temp, &[&["patch", "validate"], &shared[..]].concat(), 1);
        let applied = run_in(
            &temp,
            &[&["patch", "apply", "-o", "out.bin", "--raw"], &shared[..]].concat(),
            1,
        );

        assert_eq!(validated["label"], applied["label"], "{case}");
        let label = validated["label"].as_str().expect("label");
        assert!(label.contains(expected), "{case}: {label}");
    }
}

#[test]
fn a_weave_archive_and_a_disc_weave_are_validated() {
    let temp = fixture();
    write_weave(&temp, "rom-weaver-weave.json", &weave());
    Command::cargo_bin("rom-weaver")
        .expect("binary")
        .current_dir(temp.path())
        .args(["compress", "-o", "release.zip", "rom-weaver-weave.json"])
        .args(["game.bin", "main.ips", "extra.ips"])
        .assert()
        .success();
    run_in(&temp, &["patch", "validate", "-i", "release.zip"], 0);

    let sheet = "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n";
    fs::write(temp.path().join("game.bin"), vec![0u8; 2048 * 4]).expect("track");
    fs::write(temp.path().join("game.cue"), sheet).expect("sheet");
    let spec = json!({ "version": 1, "patches": [{ "path": "main.ips" }], "output": { "name": "Game.chd" } });
    write_weave(&temp, "disc.json", &spec);
    let report = run_in(
        &temp,
        &[
            "patch",
            "validate",
            "-i",
            "game.cue",
            "--weave",
            "disc.json",
        ],
        0,
    );
    assert_eq!(report["details"]["patch_validation"]["status"], "passed");
    // The disc was written only to be checked, so the report names no file.
    let label = report["label"].as_str().expect("label");
    assert!(
        !label.contains("wrote") && !label.contains("checked."),
        "{label}"
    );
}

#[test]
fn weave_validation_reports_every_patch_format() {
    let temp = fixture();
    write_weave(&temp, "both.json", &weave());
    let args = ["-i", "game.bin", "--weave", "both.json", "--with", "Extra"];
    let report = run_in(&temp, &[&["patch", "validate"], &args[..]].concat(), 0);
    let validation = &report["details"]["patch_validation"];
    assert_eq!(validation["formats"], json!(["IPS", "IPS"]), "{report}");
}

#[test]
fn weave_validation_names_an_input_it_cannot_read() {
    let temp = fixture();
    fs::write(
        temp.path().join("corrupt.zip"),
        b"PK\x03\x04 not an archive",
    )
    .expect("zip");
    for input in ["gone.zip", "corrupt.zip"] {
        let report = run_in(&temp, &["patch", "validate", "-i", input], 1);
        let label = report["label"].as_str().expect("label");
        assert!(!label.contains("--patch"), "{input}: {label}");
    }
}

#[test]
fn weave_validation_asks_for_a_patch_when_the_input_is_a_disc_image() {
    let temp = fixture();
    fs::write(temp.path().join("game.chd"), b"MComprHD").expect("chd");
    let report = run_in(&temp, &["patch", "validate", "-i", "game.chd"], 2);
    let label = report["label"].as_str().expect("label");
    assert!(label.contains("--patch"), "{label}");
}

#[test]
fn weave_validation_reports_an_inferred_header_basis() {
    let temp = setup_temp_dir();
    let base = vec![0xA5_u8; 32768];
    let mut modified = base.clone();
    modified[0] = b'Z';
    fs::write(temp.path().join("base.sfc"), &base).expect("base");
    fs::write(temp.path().join("modified.sfc"), &modified).expect("modified");
    fs::write(temp.path().join("input.smc"), with_header(&base)).expect("input");
    let create = [
        "patch",
        "create",
        "--original",
        "base.sfc",
        "--format",
        "ips",
    ];
    Command::cargo_bin("rom-weaver")
        .expect("binary")
        .current_dir(temp.path())
        .args(create)
        .args(["--modified", "modified.sfc", "--output", "update.ips"])
        .assert()
        .success();
    let spec = json!({
        "version": 1,
        "rom": { "path": "input.smc" },
        "patches": [{ "path": "update.ips" }],
        "output": {},
    });
    write_weave(&temp, "rom-weaver-weave.json", &spec);
    let weave = "rom-weaver-weave.json";
    let args = ["patch", "validate", "-i", "input.smc", "--weave", weave];
    let report = run_in(&temp, &args, 0);
    let label = report["label"].as_str().expect("label");
    assert!(
        label.contains("patch header basis inferred as headerless"),
        "{label}"
    );
}

#[test]
fn weave_validation_names_the_rom_in_msu1_warnings() {
    let temp = fixture();
    fs::write(temp.path().join("song-1.pcm"), b"MSU1\0\0\0\0\0\0\0\0").expect("track");
    let mut spec = weave();
    spec["version"] = json!(2);
    spec["patchBasis"] = json!("previous");
    spec["msu1"] = json!(["song-1.pcm"]);
    write_weave(&temp, "rom-weaver-weave.json", &spec);
    // A weave brings its pack only from an archive.
    Command::cargo_bin("rom-weaver")
        .expect("binary")
        .current_dir(temp.path())
        .args(["compress", "-o", "release.zip", "rom-weaver-weave.json"])
        .args(["game.bin", "main.ips", "extra.ips", "song-1.pcm"])
        .assert()
        .success();
    let report = run_in(&temp, &["patch", "validate", "-i", "release.zip"], 0).to_string();
    assert!(report.contains("game.msu"), "{report}");
    assert!(!report.contains("checked.msu"), "{report}");
}

#[test]
fn weave_validation_refuses_options_for_patch_files_and_an_input_without_a_weave() {
    let temp = fixture();
    write_weave(&temp, "rom-weaver-weave.json", &weave());

    for flag in [
        &["--patch", "main.ips"][..],
        &["--plan"],
        &["--independent"],
        &["--patch-select", "*.ips"],
        &["--patch-basis", "base"],
        &["--patch-input-check", "crc32=00000000"],
        &["--patch-output-check", "crc32=00000000"],
    ] {
        let args = [&["patch", "validate", "-i", "rom-weaver-weave.json"], flag].concat();
        let report = run_in(&temp, &args, 2);
        assert!(
            report["label"].as_str().expect("label").contains(flag[0]),
            "{report}"
        );
    }
    for args in [
        &["patch", "validate", "-i", "game.bin"][..],
        &["patch", "validate", "-i", "game.bin", "--dry-run"],
    ] {
        let label = run_in(&temp, args, 2)["label"].to_string();
        assert!(
            label.contains("--patch") && label.contains("--weave"),
            "{label}"
        );
    }
    run_in(
        &temp,
        &[
            "patch", "validate", "-i", "game.bin", "--patch", "main.ips", "--with", "Main",
        ],
        2,
    );
}

#[test]
fn a_weave_validation_dry_run_only_reads_the_weave() {
    let temp = fixture();
    let mut spec = weave();
    spec["patches"][0]["outputChecks"] = checks("00000000");
    write_weave(&temp, "bad.json", &spec);

    let report = run_in(
        &temp,
        &[
            "patch", "validate", "-i", "game.bin", "--weave", "bad.json", "-n",
        ],
        0,
    );
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("no patches were validated")
    );
    run_in(
        &temp,
        &[
            "patch",
            "validate",
            "-i",
            "game.bin",
            "--weave",
            "gone.json",
            "-n",
        ],
        1,
    );
    let select = ["--no-extract", "--select", "*.bin", "-n"];
    let args = ["patch", "validate", "-i", "game.bin", "--weave", "bad.json"];
    let label = run_in(&temp, &[&args[..], &select].concat(), 2)["label"].to_string();
    assert!(label.contains("--select"), "{label}");
}
