//! `patch apply --emit-weave`: the recipe it writes, and the runs it refuses.

use super::{shared::*, weave::create_patch_file};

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
fn flags_a_weave_cannot_record_are_refused() {
    let (temp, rom, patch) = fixture();
    let output = temp.child("out.nes");
    let weave = temp.child("weave.json");
    for (flags, name) in [
        (vec!["--repair-checksum"], "--repair-checksum"),
        (vec!["--n64-byte-order", "keep"], "--n64-byte-order"),
        (vec!["--n64-byte-order", "big-endian"], "--n64-byte-order"),
    ] {
        let mut args = vec!["--patch", text(&patch), "--emit-weave", text(weave.path())];
        args.extend(flags);
        refused(
            2,
            &rom,
            output.path(),
            &args,
            &format!("--emit-weave cannot record {name}"),
        );
        assert!(!weave.path().exists());
    }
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
fn device_codes_are_recorded_and_replayed() {
    let (temp, rom, patch) = fixture();
    let weave = assert_replays(&temp, &rom, &["--code", "AKE-LVS"]);
    assert_eq!(
        weave["cheats"],
        serde_json::json!([{ "id": "code:AKE-LVS", "code": "AKE-LVS" }])
    );
    assert_eq!(weave["patches"], serde_json::json!([]));

    let weave = assert_replays(
        &temp,
        &rom,
        &[
            "--patch",
            text(&patch),
            "--code",
            "800011",
            "--code",
            "800122+800233",
            "--code-kind",
            "gameshark",
            "--code-system",
            "nes",
        ],
    );
    assert_eq!(weave["patches"][0]["header"], "keep");
    assert_eq!(
        weave["cheats"],
        serde_json::json!([
            { "id": "code:800011", "code": "800011", "codeKind": "pro-action-replay" },
            {
                "id": "code:800122+800233",
                "code": "800122+800233",
                "codeKind": "pro-action-replay"
            },
        ])
    );
    let rom = fs::read(temp.child("replayed.out").path()).expect("rom");
    assert_eq!(rom[16..19], [0x11, 0x22, 0x33]);
    assert_eq!(rom[0x100], b'Z');
}

#[test]
fn device_codes_a_weave_would_replay_differently_are_refused() {
    let (temp, rom, _) = fixture();
    let output = temp.child("out.nes");
    let weave = temp.child("weave.json");
    let plain = temp.child("plain.bin");
    fs::write(plain.path(), vec![0; 0x4000]).expect("rom");
    // A code runs against the input ROM, a weave's cheat against the patched one. This patch
    // fills the byte that the code compares.
    let compared = temp.child("compared.ips");
    fs::write(
        compared.path(),
        [
            b"PATCH\x00\x00\x10".as_slice(),
            &[0, 0, 0x7F, 0xF0, 0x55],
            b"EOF",
        ]
        .concat(),
    )
    .expect("patch");
    let compared = text(compared.path()).to_owned();
    for (input, flags, reason) in [
        (
            rom.as_path(),
            vec![
                "--code",
                "800011",
                "--code",
                "800022",
                "--code-kind",
                "gameshark",
            ],
            "write different values at the same offset",
        ),
        (
            plain.path(),
            vec![
                "--code",
                "800011",
                "--code-kind",
                "gameshark",
                "--code-system",
                "nes",
            ],
            "the ROM header does not show nes",
        ),
        (
            rom.as_path(),
            vec!["--patch", &compared, "--code", "AAAAAAAA"],
            "cannot be baked into the ROM",
        ),
    ] {
        // The same codes apply when no weave is asked for.
        let mut args = vec!["--output", text(output.path())];
        args.extend(&flags);
        apply(input, &args, 0);
        fs::remove_file(output.path()).expect("output");

        args.extend(["--emit-weave", text(weave.path())]);
        let report = apply(input, &args, 1);
        let label = report["label"].as_str().expect("label");
        assert!(
            label.contains("--emit-weave cannot record these --code values"),
            "{label}"
        );
        assert!(label.contains(reason), "{label}");
        assert!(!output.path().exists());
        assert!(!weave.path().exists());
    }
}
