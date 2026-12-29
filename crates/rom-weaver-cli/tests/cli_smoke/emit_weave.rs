//! `patch apply --emit-weave`: the recipe it writes, and the runs it refuses.

use super::{msu1::write_zip, shared::*, weave::create_patch_file};

fn text(path: &Path) -> &str {
    path.to_str().expect("path")
}

/// `game.nes`, whose header names its system, and an IPS patch that leaves the header alone.
fn fixture() -> (TempDir, PathBuf, PathBuf) {
    let temp = setup_temp_dir();
    let rom = temp.child("game.nes").path().to_path_buf();
    let patch = temp.child("change.ips").path().to_path_buf();
    fs::write(&rom, with_nes_header(&vec![0; 0x8000])).expect("rom");
    fs::write(&patch, b"PATCH\x00\x01\x00\x00\x01ZEOF").expect("patch");
    (temp, rom, patch)
}

fn apply(rom: &Path, extra: &[&str], code: i32) -> Value {
    let mut args = vec![
        "patch",
        "apply",
        "--input",
        text(rom),
        "--no-compress",
        "--json",
    ];
    args.extend_from_slice(extra);
    serde_json::from_slice(&command_stdout(&args, code)).expect("JSON report")
}

fn weave_of(path: &Path) -> Value {
    serde_json::from_slice(&fs::read(path).expect("weave")).expect("weave JSON")
}

/// Assert that the run and its dry run fail with `needle` and write no ROM.
fn refused(code: i32, rom: &Path, output: &Path, extra: &[&str], needle: &str) {
    for dry_run in [false, true] {
        let mut args = vec!["--output", text(output)];
        args.extend_from_slice(extra);
        if dry_run {
            args.push("--dry-run");
        }
        let report = apply(rom, &args, code);
        let label = report["label"].as_str().expect("label");
        assert!(label.contains(needle), "dry_run={dry_run}: {label}");
        assert!(!output.exists(), "dry_run={dry_run}: patched anyway");
    }
}

/// Apply with `--emit-weave`, replay the weave, and compare the ROMs.
fn assert_replays(temp: &TempDir, rom: &Path, extra: &[&str]) -> Value {
    let output = temp.child("applied.out").path().to_path_buf();
    let weave = temp.child("emitted.json").path().to_path_buf();
    let replay = temp.child("replayed.out").path().to_path_buf();
    let mut args = vec![
        "--output",
        text(&output),
        "--emit-weave",
        text(&weave),
        "--force",
    ];
    args.extend_from_slice(extra);
    let report = apply(rom, &args, 0);
    assert_eq!(report["warnings"], serde_json::json!([]), "{report}");
    apply(
        rom,
        &[
            "--weave",
            text(&weave),
            "--output",
            text(&replay),
            "--force",
        ],
        0,
    );
    assert_eq!(
        fs::read(&replay).expect("replayed"),
        fs::read(&output).expect("applied")
    );
    weave_of(&weave)
}

#[test]
fn force_replaces_an_existing_weave() {
    let (temp, rom, patch) = fixture();
    let output = temp.child("out.nes");
    let weave = temp.child("weave.json");
    fs::write(output.path(), b"old rom").expect("old output");
    fs::write(weave.path(), b"old weave").expect("old weave");
    let args = [
        "--patch",
        text(&patch),
        "--output",
        text(output.path()),
        "--emit-weave",
        text(weave.path()),
        "--force",
    ];
    let mut dry_run = args.to_vec();
    dry_run.push("--dry-run");
    apply(&rom, &dry_run, 0);
    assert_eq!(fs::read(weave.path()).expect("kept"), b"old weave");

    let report = apply(&rom, &args, 0);
    assert_eq!(report["warnings"], serde_json::json!([]), "{report}");
    let weave = weave_of(weave.path());
    assert_eq!(weave["output"]["name"], "out.nes");
    assert_eq!(weave["patches"][0]["path"], "change.ips");
}

#[test]
fn an_unusable_weave_path_is_refused_before_patching() {
    let (temp, rom, patch) = fixture();
    let output = temp.child("out.nes");
    let weave = temp.child("weave.json");
    let folder = temp.child("folder");
    fs::write(weave.path(), b"old weave").expect("old weave");
    fs::create_dir(folder.path()).expect("folder");
    let run = |code: i32, emit: &Path, extra: &[&str], needle: &str| {
        let mut args = vec!["--patch", text(&patch), "--emit-weave", text(emit)];
        args.extend_from_slice(extra);
        refused(code, &rom, output.path(), &args, needle);
    };
    run(
        1,
        weave.path(),
        &[],
        "refusing to overwrite existing output",
    );
    assert_eq!(fs::read(weave.path()).expect("kept"), b"old weave");
    run(1, folder.path(), &["--force"], "is a directory");
    run(
        2,
        output.path(),
        &["--force"],
        "--output and --emit-weave must name different files",
    );
    let original = fs::read(&rom).expect("rom");
    run(
        1,
        &rom,
        &["--force"],
        "--emit-weave must not overwrite source",
    );
    assert_eq!(fs::read(&rom).expect("rom"), original);
}

#[test]
fn the_weave_never_replaces_its_own_source_weave_or_an_inferred_output() {
    let (temp, rom, patch) = fixture();
    let weave = temp.child("weave.json");
    let output = temp.child("out.nes");
    apply(
        &rom,
        &[
            "--patch",
            text(&patch),
            "--output",
            text(temp.child("first.nes").path()),
            "--emit-weave",
            text(weave.path()),
        ],
        0,
    );
    let original = fs::read(weave.path()).expect("weave");
    refused(
        1,
        &rom,
        output.path(),
        &[
            "--weave",
            text(weave.path()),
            "--emit-weave",
            text(weave.path()),
            "--force",
        ],
        "--emit-weave must not overwrite source",
    );
    assert_eq!(fs::read(weave.path()).expect("weave"), original);

    // The name of an inferred output is settled only by the run.
    let inferred = temp.child("game-patched.nes");
    let report = apply(
        &rom,
        &[
            "--patch",
            text(&patch),
            "--emit-weave",
            text(inferred.path()),
            "--force",
        ],
        0,
    );
    assert!(
        report["warnings"][0]
            .as_str()
            .expect("warning")
            .contains("the weave needs another path"),
        "{report}"
    );
    assert_eq!(
        fs::read(inferred.path()).expect("rom"),
        fs::read(temp.child("first.nes").path()).expect("rom")
    );
}

#[test]
fn the_output_header_choice_is_recorded_and_replayed() {
    let temp = setup_temp_dir();
    let base = vec![0xA5_u8; 32768];
    let mut modified = base.clone();
    modified[0] = b'Z';
    let original = temp.child("base.sfc");
    let target = temp.child("modified.sfc");
    let patch = temp.child("update.bps");
    let rom = temp.child("input.smc");
    fs::write(original.path(), &base).expect("base");
    fs::write(target.path(), &modified).expect("modified");
    fs::write(rom.path(), with_header(&base)).expect("rom");
    create_patch_file(original.path(), target.path(), "bps", patch.path());

    // Without the flag, the copier header is dropped.
    let weave = assert_replays(
        &temp,
        rom.path(),
        &["--patch", text(patch.path()), "--output-header", "keep"],
    );
    assert_eq!(weave["output"]["header"], "keep");
    assert_eq!(
        fs::read(temp.child("replayed.out").path()).expect("rom"),
        with_header(&modified)
    );
    let weave = assert_replays(&temp, rom.path(), &["--patch", text(patch.path())]);
    assert!(weave["output"].get("header").is_none());
}

#[test]
fn the_weave_never_replaces_an_msu1_source() {
    let (temp, rom, patch) = fixture();
    let output = temp.child("out.nes").path().to_path_buf();
    let loose = temp.child("game-1.pcm").path().to_path_buf();
    let folder = temp.child("pack");
    fs::create_dir_all(folder.path()).expect("pack folder");
    let inside = folder.child("game-2.pcm").path().to_path_buf();
    let track = b"MSU1\0\0\0\0one!";
    for (input, source) in [(loose.as_path(), &loose), (folder.path(), &inside)] {
        fs::write(source, track).expect("track");
        refused(
            1,
            &rom,
            &output,
            &[
                "--patch",
                text(&patch),
                "--msu1",
                text(input),
                "--emit-weave",
                text(source),
                "--force",
            ],
            "--emit-weave must not overwrite source",
        );
        assert_eq!(fs::read(source).expect("track"), track);
    }
}

#[test]
fn a_file_beside_the_pack_can_be_the_weave() {
    let (temp, rom, patch) = fixture();
    let output = temp.child("out.nes").path().to_path_buf();
    let folder = temp.child("pack");
    fs::create_dir_all(folder.path()).expect("pack folder");
    fs::write(folder.child("game-1.pcm").path(), b"MSU1\0\0\0\0one!").expect("track");
    let weave = folder.child("weave.json").path().to_path_buf();
    let args = [
        "--output",
        text(&output),
        "--patch",
        text(&patch),
        "--msu1",
        text(folder.path()),
        "--emit-weave",
        text(&weave),
        "--force",
    ];
    // The second run finds the first run's weave inside the pack folder.
    apply(&rom, &args, 0);
    apply(&rom, &args, 0);
    assert!(weave_of(&weave)["patches"].is_array());
}

#[test]
fn the_output_never_replaces_an_msu1_source() {
    let (temp, rom, patch) = fixture();
    let track: &[u8] = b"MSU1\0\0\0\0one!";
    let archive = temp.child("hack.zip").path().to_path_buf();
    write_zip(&archive, &[("game-1.pcm", track)]);
    let folder = temp.child("pack");
    fs::create_dir_all(folder.path()).expect("pack folder");
    let inside = folder.child("game-2.pcm").path().to_path_buf();
    fs::write(&inside, track).expect("track");
    let weave = temp.child("weave.json").path().to_path_buf();
    for (input, source) in [(archive.as_path(), &archive), (folder.path(), &inside)] {
        let original = fs::read(source).expect("source");
        // `--emit-weave` takes the other dry-run planner.
        for emit in [&[][..], &["--emit-weave", text(&weave)][..]] {
            for dry_run in [&[][..], &["--dry-run"][..]] {
                let mut args = vec!["--output", text(source), "--force"];
                args.extend(["--patch", text(&patch), "--msu1", text(input)]);
                args.extend_from_slice(emit);
                args.extend_from_slice(dry_run);
                let report = apply(&rom, &args, 1);
                let label = report["label"].as_str().expect("label");
                assert!(label.contains("resolve to the same file"), "{label}");
                assert_eq!(fs::read(source).expect("source"), original);
            }
        }
    }
}

#[test]
fn a_compressed_output_name_never_replaces_an_msu1_source() {
    let (temp, rom, patch) = fixture();
    let archive = temp.child("hack.zip").path().to_path_buf();
    write_zip(&archive, &[("game-1.pcm", b"MSU1\0\0\0\0one!")]);
    let original = fs::read(&archive).expect("source");
    // The format appends `.zip` to the name given here.
    let output = temp.child("hack").path().to_path_buf();
    for dry_run in [&[][..], &["--dry-run"][..]] {
        let mut args = vec!["patch", "apply", "--input", text(&rom), "--json", "--force"];
        args.extend(["--patch", text(&patch), "--msu1", text(&archive)]);
        args.extend(["--output", text(&output), "--compress-format", "zip"]);
        args.extend_from_slice(dry_run);
        let report: Value = serde_json::from_slice(&command_stdout(&args, 1)).expect("report");
        let label = report["label"].as_str().expect("label");
        assert!(label.contains("resolve to the same file"), "{label}");
        assert_eq!(fs::read(&archive).expect("source"), original);
    }
}

#[test]
fn the_output_can_go_into_the_msu1_pack_folder() {
    let (temp, rom, patch) = fixture();
    let folder = temp.child("pack");
    fs::create_dir_all(folder.path()).expect("pack folder");
    let track = folder.child("game-1.pcm").path().to_path_buf();
    fs::write(&track, b"MSU1\0\0\0\0one!").expect("track");
    let output = folder.child("game.nes").path().to_path_buf();
    let args = [
        "--output",
        text(&output),
        "--patch",
        text(&patch),
        "--msu1",
        text(folder.path()),
        "--force",
    ];
    let report = apply(&rom, &args, 0);
    assert_eq!(
        report["warnings"].as_array().map(Vec::len),
        Some(1),
        "{report}"
    );
    assert_eq!(fs::read(&track).expect("track"), b"MSU1\0\0\0\0one!");
}
