//! Refusals for CSO and ZSO outputs that cannot hold the input, and for trim repacks of them.

use super::convert::SECTOR_SYNC;
use super::shared::*;

fn text(path: &Path) -> &str {
    path.to_str().expect("path")
}

/// Run `args` with `--json`, expect exit `code`, and return the label of the final record.
fn final_label(args: &[&str], code: i32) -> String {
    let mut args = args.to_vec();
    args.push("--json");
    let records = parse_json_lines(&command_stdout(&args, code));
    let label = records.last().expect("a record")["label"].as_str();
    label.expect("label").to_string()
}

/// Run `args` as a dry run and for real; both must fail alike and leave no `output`.
fn refused(args: &[&str], output: &Path, needle: &str) {
    let mut dry = args.to_vec();
    dry.push("--dry-run");
    let dry_label = final_label(&dry, 1);
    let label = final_label(args, 1);
    assert!(label.contains(needle), "{label}");
    assert_eq!(dry_label, label);
    assert!(!output.exists(), "output left behind");
}

/// An IPS patch that writes one byte at `offset`.
fn ips_patch(offset: u8) -> Vec<u8> {
    let mut patch = b"PATCH".to_vec();
    patch.extend_from_slice(&[0, 0, offset, 0, 1, 0x5A]);
    patch.extend_from_slice(b"EOF");
    patch
}

#[test]
fn compress_and_patch_apply_refuse_a_gamecube_or_wii_disc_as_cso() {
    let temp = setup_temp_dir();
    let patch = temp.child("hack.ips");
    fs::write(patch.path(), ips_patch(0x80)).expect("patch");
    let gamecube = temp.child("melee.iso");
    fs::write(gamecube.path(), build_test_gamecube_iso(8192 - 0x440)).expect("gamecube");
    let wii = temp.child("wii.iso");
    fs::write(wii.path(), build_test_wii_iso(1)).expect("wii");

    for (input, name) in [
        (gamecube.path(), "out.ciso"),
        (gamecube.path(), "out.cso"),
        (gamecube.path(), "out.zso"),
        (wii.path(), "out.ciso"),
    ] {
        let output = temp.child(name);
        refused(
            &["compress", text(input), "--output", text(output.path())],
            output.path(),
            "is not a PlayStation CD or DVD image, so it has no useful",
        );
        refused(
            &[
                "patch",
                "apply",
                "--input",
                text(input),
                "--patch",
                text(patch.path()),
                "--output",
                text(output.path()),
            ],
            output.path(),
            "is not a PlayStation CD or DVD image, so it has no useful",
        );
    }
}

#[test]
fn patch_apply_refuses_a_cso_output_for_a_disc_sheet_or_raw_track_before_patching() {
    let temp = setup_temp_dir();
    let patch = temp.child("hack.ips");
    fs::write(patch.path(), ips_patch(0x80)).expect("patch");
    let mut track = SECTOR_SYNC.to_vec();
    track.resize(2352 * 16, 0);
    let bin = temp.child("game.bin");
    fs::write(bin.path(), &track).expect("bin");
    let cue = temp.child("game.cue");
    fs::write(
        cue.path(),
        "FILE \"game.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");

    // A `.dcp` is refused before it is read, so its bytes do not matter.
    let dcp = temp.child("hack.dcp");
    fs::write(dcp.path(), b"not a zip").expect("dcp");
    let gdi = temp.child("game.gdi");
    fs::write(gdi.path(), "1\n3 45000 4 2352 game.bin 0\n").expect("gdi");

    for (input, patch) in [
        (cue.path(), patch.path()),
        (bin.path(), patch.path()),
        (gdi.path(), dcp.path()),
    ] {
        for name in ["hack.cso", "hack.zso"] {
            let output = temp.child(name);
            refused(
                &[
                    "patch",
                    "apply",
                    "--input",
                    text(input),
                    "--patch",
                    text(patch),
                    "--output",
                    text(output.path()),
                ],
                output.path(),
                "holds one disc image with 2048-byte sectors",
            );
        }
    }
}

#[test]
fn trim_in_place_leaves_an_xbox_cso_alone() {
    let temp = setup_temp_dir();
    let xiso = temp.child("game.xiso");
    write_xiso_fixture_from_directory(temp.child("tree").path(), xiso.path());
    let whole = temp.child("game.cso");
    command_stdout(
        &[
            "compress",
            text(xiso.path()),
            "--output",
            text(whole.path()),
        ],
        0,
    );
    let image = fs::read(whole.path()).expect("cso");
    // Split parts change over at 4 GiB, so a small set keeps all its data in the first part.
    let first_part = temp.child("split.1.cso");
    let second_part = temp.child("split.2.cso");
    fs::write(first_part.path(), &image).expect("first part");
    fs::write(second_part.path(), b"later part").expect("second part");

    for source in [whole.path(), first_part.path()] {
        for extra in [&["--dry-run"][..], &["--yes"][..]] {
            let mut args = vec!["trim", "--input", text(source), "--in-place"];
            args.extend_from_slice(extra);
            args.push("--json");
            let stdout = String::from_utf8(command_stdout(&args, 1)).expect("utf8");
            assert!(
                stdout.contains(
                    "a `cso` repack would not keep the file's version, codec or split parts"
                ),
                "{stdout}"
            );
        }
    }
    assert_eq!(fs::read(whole.path()).expect("whole"), image);
    assert_eq!(fs::read(first_part.path()).expect("first"), image);
    assert_eq!(fs::read(second_part.path()).expect("second"), b"later part");
}
