use super::shared::*;
use rom_weaver_app::gdrom::{
    GD_HIGH_DENSITY_START_LBA, GdRomFs, IsoFile, IsoTimestamp, USER_DATA_SIZE, build_iso,
    encode_mode1_sector,
};

// ====================================================================
// Disc patch apply: a multi-track CD/GD disc (many .bin + .cue/.gdi) is a
// single logical ROM. `--target <glob>` selects one referenced track to
// patch; the full disc is reassembled (patched track + untouched tracks +
// sheet) and usually compressed to CHD.
// ====================================================================

/// Apply a single IPS literal record to `data` at `offset`, returning the
/// patched copy. Mirrors what `build_ips_patch` with one `Literal` produces.
fn apply_ips_literal(mut data: Vec<u8>, offset: usize, patch: &[u8]) -> Vec<u8> {
    data[offset..offset + patch.len()].copy_from_slice(patch);
    data
}

/// Write a two-track CD disc (`track01.bin` MODE1 + `track02.bin` AUDIO) plus
/// `disc.cue` into `dir`, returning the two tracks' original bytes.
pub(super) fn write_two_track_cd(dir: &TempDir) -> (Vec<u8>, Vec<u8>) {
    let track01 = (0..(8 * 2352)).map(|i| (i % 211) as u8).collect::<Vec<_>>();
    let track02 = (0..(8 * 2352)).map(|i| (i % 173) as u8).collect::<Vec<_>>();
    fs::write(dir.child("track01.bin").path(), &track01).expect("track01");
    fs::write(dir.child("track02.bin").path(), &track02).expect("track02");
    dir.child("disc.cue")
        .write_str(
            "FILE \"track01.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE \"track02.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n",
        )
        .expect("cue fixture");
    (track01, track02)
}

const DISC_PATCH_OFFSET: usize = 100;
fn disc_patch_payload() -> Vec<u8> {
    vec![0xC3; 32]
}

#[test]
fn patch_apply_disc_cue_target_patches_one_track_and_matches_manual_chd() {
    let temp = setup_temp_dir();
    let (_track01, track02) = write_two_track_cd(&temp);
    let patch = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: DISC_PATCH_OFFSET as u32,
            data: disc_patch_payload(),
        }],
        None,
    );
    fs::write(temp.child("update.ips").path(), &patch).expect("patch fixture");

    let patched_chd = temp.child("disc.chd");
    let apply = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--target",
            "*track02*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--compress-format",
            "chd",
            "--compress-codec",
            "zstd",
            "--threads",
            "1",
            "--output",
            patched_chd.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let apply_json = parse_json_lines(&apply);
    let terminal = apply_json.last().expect("apply terminal event");
    assert_eq!(terminal["status"], "succeeded");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("compressed as chd"),
        "label was: {}",
        terminal["label"]
    );

    // Byte-parity: building the same disc by hand (track02 patched, track01
    // untouched) and compressing it with identical flags must produce a
    // byte-identical CHD. This proves the reassembled disc fed to the
    // compressor is exactly correct.
    let expected_dir = temp.child("expected");
    fs::create_dir_all(expected_dir.path()).expect("expected dir");
    fs::copy(
        temp.child("track01.bin").path(),
        expected_dir.child("track01.bin").path(),
    )
    .expect("copy track01");
    fs::write(
        expected_dir.child("track02.bin").path(),
        apply_ips_literal(track02, DISC_PATCH_OFFSET, &disc_patch_payload()),
    )
    .expect("patched track02");
    fs::copy(
        temp.child("disc.cue").path(),
        expected_dir.child("disc.cue").path(),
    )
    .expect("copy cue");
    let expected_chd = temp.child("expected.chd");
    command_stdout(
        &[
            "compress",
            "--input",
            expected_dir
                .child("disc.cue")
                .path()
                .to_str()
                .expect("path"),
            "--format",
            "chd",
            "--codec",
            "zstd",
            "--threads",
            "1",
            "--output",
            expected_chd.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    assert_eq!(
        fs::read(patched_chd.path()).expect("patched chd"),
        fs::read(expected_chd.path()).expect("expected chd"),
        "disc-patch CHD must equal a manual patch+compress CHD"
    );
}

#[test]
fn patch_apply_disc_chd_keeps_a_patched_track_that_grew() {
    let temp = setup_temp_dir();
    let (_track01, track02) = write_two_track_cd(&temp);
    // A record past the end of the track appends one sector.
    let sector = vec![0xA5; 2352];
    let patch = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: track02.len() as u32,
            data: sector.clone(),
        }],
        None,
    );
    fs::write(temp.child("grow.ips").path(), &patch).expect("patch fixture");
    let patched_chd = temp.child("disc.chd");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--target",
            "*track02*",
            "--patch",
            temp.child("grow.ips").path().to_str().expect("path"),
            "--output",
            patched_chd.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let expected_dir = temp.child("expected");
    fs::create_dir_all(expected_dir.path()).expect("expected dir");
    for name in ["track01.bin", "disc.cue"] {
        fs::copy(temp.child(name).path(), expected_dir.child(name).path()).expect("copy");
    }
    fs::write(
        expected_dir.child("track02.bin").path(),
        [track02, sector].concat(),
    )
    .expect("grown track02");
    let expected_chd = temp.child("expected.chd");
    command_stdout(
        &[
            "compress",
            "--input",
            expected_dir
                .child("disc.cue")
                .path()
                .to_str()
                .expect("path"),
            "--output",
            expected_chd.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    assert!(
        fs::read(patched_chd.path()).expect("patched chd")
            == fs::read(expected_chd.path()).expect("expected chd"),
        "a disc-patch CHD must hold the whole grown track"
    );
}

#[test]
fn patch_apply_disc_in_memory_and_on_disk_track_produce_identical_chd() {
    // The patched track is read in place for untouched tracks and sourced from
    // the freshly produced track: buffered in memory under the cap by default,
    // streamed from a temp file when forced over it
    // (ROM_WEAVER_DISC_TRACK_IN_MEMORY_LIMIT=0). Both must yield a
    // byte-identical CHD, proving the in-memory track source is byte-for-byte
    // equivalent to the on-disk one.
    let temp = setup_temp_dir();
    let (_track01, _track02) = write_two_track_cd(&temp);
    let patch = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: DISC_PATCH_OFFSET as u32,
            data: disc_patch_payload(),
        }],
        None,
    );
    fs::write(temp.child("update.ips").path(), &patch).expect("patch fixture");

    let run = |out_name: &str, force_on_disk: bool| -> Vec<u8> {
        let chd = temp.child(out_name);
        let mut command = Command::cargo_bin("rom-weaver").expect("binary");
        command.args([
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--target",
            "*track02*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--compress-format",
            "chd",
            "--compress-codec",
            "zstd",
            "--threads",
            "1",
            "--output",
            chd.path().to_str().expect("path"),
            "--json",
        ]);
        if force_on_disk {
            command.env("ROM_WEAVER_DISC_TRACK_IN_MEMORY_LIMIT", "0");
        }
        command.assert().code(0);
        fs::read(chd.path()).expect("chd output")
    };

    let in_memory = run("in_memory.chd", false);
    let on_disk = run("on_disk.chd", true);
    assert_eq!(
        in_memory, on_disk,
        "in-memory and on-disk patched-track sources must produce byte-identical CHD"
    );
}

#[test]
fn patch_apply_disc_target_matching_zero_tracks_fails() {
    let temp = setup_temp_dir();
    write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![1],
            }],
            None,
        ),
    )
    .expect("patch");
    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--target",
            "*track99*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            temp.child("out.cue").path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&out);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("matched none"),
        "label was: {}",
        json["label"]
    );
}

#[test]
fn patch_apply_disc_target_matching_multiple_tracks_fails() {
    let temp = setup_temp_dir();
    write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![1],
            }],
            None,
        ),
    )
    .expect("patch");
    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--target",
            "*track*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            temp.child("out.cue").path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&out);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("matched 2 tracks"),
        "label was: {}",
        json["label"]
    );
}

#[test]
fn patch_apply_disc_multi_track_requires_target() {
    let temp = setup_temp_dir();
    write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![1],
            }],
            None,
        ),
    )
    .expect("patch");
    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            temp.child("out.cue").path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&out);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"].as_str().expect("label").contains("--target"),
        "label was: {}",
        json["label"]
    );
}

#[test]
fn patch_apply_disc_auto_targets_track_by_patch_source_crc32() {
    let temp = setup_temp_dir();
    let (_track01, track02) = write_two_track_cd(&temp);
    fs::write(
        temp.child("update[crc32:590df36b].ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");

    let out_dir = temp.child("out");
    fs::create_dir_all(out_dir.path()).expect("out dir");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--patch",
            temp.child("update[crc32:590df36b].ips")
                .path()
                .to_str()
                .expect("path"),
            "--no-compress",
            "--output",
            out_dir.child("disc.cue").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    assert_eq!(
        fs::read(out_dir.child("track01.bin").path()).expect("track01"),
        (0..(8 * 2352)).map(|i| (i % 211) as u8).collect::<Vec<_>>()
    );
    assert_eq!(
        fs::read(out_dir.child("track02.bin").path()).expect("track02"),
        apply_ips_literal(track02, DISC_PATCH_OFFSET, &disc_patch_payload())
    );
}

#[test]
fn patch_apply_disc_auto_target_errors_when_checksum_matches_no_track() {
    let temp = setup_temp_dir();
    write_two_track_cd(&temp);
    fs::write(
        temp.child("update[crc32:00000000].ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");

    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--patch",
            temp.child("update[crc32:00000000].ips")
                .path()
                .to_str()
                .expect("path"),
            "--no-compress",
            "--output",
            temp.child("out.cue").path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    assert!(
        parse_single_json_line(&out)["label"]
            .as_str()
            .expect("label")
            .contains("matched none")
    );
}

#[test]
fn patch_apply_disc_auto_target_errors_when_checksum_matches_multiple_tracks() {
    let temp = setup_temp_dir();
    let (track01, _) = write_two_track_cd(&temp);
    fs::write(temp.child("track02.bin").path(), &track01).expect("duplicate track");
    fs::write(
        temp.child("update[crc32:87987248].ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");

    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--patch",
            temp.child("update[crc32:87987248].ips")
                .path()
                .to_str()
                .expect("path"),
            "--no-compress",
            "--output",
            temp.child("out.cue").path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    assert!(
        parse_single_json_line(&out)["label"]
            .as_str()
            .expect("label")
            .contains("matched 2 tracks")
    );
}

#[test]
fn patch_apply_disc_single_track_targets_implicitly() {
    let temp = setup_temp_dir();
    let track = (0..(8 * 2352)).map(|i| (i % 251) as u8).collect::<Vec<_>>();
    fs::write(temp.child("disc.bin").path(), &track).expect("track");
    temp.child("disc.cue")
        .write_str("FILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n")
        .expect("cue");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");

    let out_dir = temp.child("out");
    fs::create_dir_all(out_dir.path()).expect("out dir");
    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            out_dir.child("out.cue").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    assert_eq!(
        parse_json_lines(&out).last().expect("terminal")["status"],
        "succeeded"
    );
    // The track is written beside the output sheet under its cue-referenced
    // name (`disc.bin`), and the renamed sheet is written too.
    assert_eq!(
        fs::read(out_dir.child("disc.bin").path()).expect("out track"),
        apply_ips_literal(track, DISC_PATCH_OFFSET, &disc_patch_payload())
    );
    assert!(out_dir.child("out.cue").path().is_file());
}

#[test]
fn patch_apply_target_requires_disc_sheet_input() {
    let temp = setup_temp_dir();
    fs::write(temp.child("input.bin").path(), b"abcdefgh").expect("input");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 0,
                data: vec![1],
            }],
            None,
        ),
    )
    .expect("patch");
    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("input.bin").path().to_str().expect("path"),
            "--target",
            "*track02*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            temp.child("out.bin").path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&out);
    assert_eq!(json["status"], "failed");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("requires a disc-sheet"),
        "label was: {}",
        json["label"]
    );
}

#[test]
fn patch_apply_disc_no_compress_writes_full_disc() {
    let temp = setup_temp_dir();
    let (track01, track02) = write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    let out_dir = temp.child("out");
    fs::create_dir_all(out_dir.path()).expect("out dir");

    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--target",
            "*track02*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            out_dir.child("disc.cue").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    assert!(out_dir.child("disc.cue").path().is_file());
    assert_eq!(
        fs::read(out_dir.child("track01.bin").path()).expect("track01"),
        track01,
        "untouched track copied through unchanged"
    );
    assert_eq!(
        fs::read(out_dir.child("track02.bin").path()).expect("track02"),
        apply_ips_literal(track02, DISC_PATCH_OFFSET, &disc_patch_payload()),
        "target track patched"
    );
}

#[test]
fn patch_apply_disc_unreferenced_bin_warns_non_interactive() {
    let temp = setup_temp_dir();
    let (_t1, _t2) = write_two_track_cd(&temp);
    // A stray data file the cue does not reference.
    fs::write(temp.child("bonus.bin").path(), vec![0u8; 16]).expect("stray");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");

    let out = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().expect("path"),
            "--target",
            "*track02*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            temp.child("out/out.cue").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let terminal = parse_json_lines(&out).last().cloned().expect("terminal");
    assert_eq!(terminal["status"], "succeeded");
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("unreferenced data file"),
        "label was: {}",
        terminal["label"]
    );
}

#[test]
fn patch_apply_disc_gdi_target_patches_one_track() {
    let temp = setup_temp_dir();
    let track01 = (0..(4 * 2352)).map(|i| (i % 101) as u8).collect::<Vec<_>>();
    let track02 = (0..(8 * 2048)).map(|i| (i % 89) as u8).collect::<Vec<_>>();
    fs::write(temp.child("track01.bin").path(), &track01).expect("track01");
    fs::write(temp.child("track02.bin").path(), &track02).expect("track02");
    temp.child("disc.gdi")
        .write_str("2\n1 0 4 2352 track01.bin 0\n2 4 4 2048 track02.bin 0\n")
        .expect("gdi");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");

    let out_dir = temp.child("out");
    fs::create_dir_all(out_dir.path()).expect("out dir");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().expect("path"),
            "--target",
            "*track02*",
            "--patch",
            temp.child("update.ips").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            out_dir.child("disc.gdi").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    assert_eq!(
        fs::read(out_dir.child("track01.bin").path()).expect("track01"),
        track01
    );
    assert_eq!(
        fs::read(out_dir.child("track02.bin").path()).expect("track02"),
        apply_ips_literal(track02, DISC_PATCH_OFFSET, &disc_patch_payload())
    );
}

#[test]
fn patch_apply_dcp_rebuilds_gdrom_through_cli() {
    let temp = setup_temp_dir();
    let source_files = [IsoFile {
        path: "KEEP.DAT".to_string(),
        data: b"source file".to_vec(),
    }];
    let cooked = build_iso(
        &source_files,
        GD_HIGH_DENSITY_START_LBA,
        IsoTimestamp::default(),
    )
    .expect("source ISO");
    let raw = cooked
        .chunks_exact(USER_DATA_SIZE)
        .enumerate()
        .flat_map(|(index, sector)| {
            encode_mode1_sector(
                GD_HIGH_DENSITY_START_LBA + index as u32,
                sector.try_into().expect("cooked sector"),
            )
        })
        .collect::<Vec<_>>();
    fs::write(temp.child("track03.bin").path(), raw).expect("source track");
    temp.child("disc.gdi")
        .write_str("1\n3 45000 4 2352 track03.bin 0\n")
        .expect("source GDI");

    let added = b"added by the DCP";
    fs::write(temp.child("NEW.DAT").path(), added).expect("DCP payload");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("NEW.DAT").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            temp.child("update.dcp").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    temp.child("rom-weaver-weave.json")
        .write_str(
            r#"{
  "version": 1,
  "rom": { "name": "expected-track.bin" },
  "patches": [{ "path": "update.dcp" }]
}"#,
        )
        .expect("weave");

    let out_dir = temp.child("out");
    fs::create_dir_all(out_dir.path()).expect("output dir");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "--log-level",
            "warn",
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().expect("path"),
            "--weave",
            temp.child("rom-weaver-weave.json")
                .path()
                .to_str()
                .expect("path"),
            "--no-compress",
            "--output",
            out_dir.child("disc.gdi").path().to_str().expect("path"),
            "--json",
        ])
        .assert()
        .code(0)
        .get_output()
        .clone();
    let events = parse_json_lines(&output.stdout);
    let terminal = events.last().expect("terminal event");
    assert_patch_envelope(terminal, "patch-apply", "dcp", "succeeded");
    let stderr = String::from_utf8(output.stderr).expect("utf8 stderr");
    assert!(
        stderr.contains("weave ROM name mismatch")
            && stderr.contains("expected-track.bin")
            && stderr.contains("track03.bin"),
        "expected advisory name warning, got: {stderr}"
    );

    let mut rebuilt = GdRomFs::open(
        File::open(out_dir.child("track03.bin").path()).expect("rebuilt track"),
        GD_HIGH_DENSITY_START_LBA,
    )
    .expect("rebuilt filesystem");
    let added_entry = rebuilt.file("NEW.DAT").expect("added DCP file").clone();
    assert_eq!(rebuilt.read_file(&added_entry).expect("added bytes"), added);
    let kept_entry = rebuilt.file("KEEP.DAT").expect("kept source file").clone();
    assert_eq!(
        rebuilt.read_file(&kept_entry).expect("kept bytes"),
        b"source file"
    );
}

#[test]
fn patch_apply_disc_preserves_existing_companion_without_force() {
    let temp = setup_temp_dir();
    write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    let output = temp.child("out/disc.cue");
    fs::create_dir_all(temp.child("out").path()).expect("output directory");
    fs::write(temp.child("out/track02.bin").path(), b"existing companion").expect("sentinel");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().unwrap(),
            "--patch",
            temp.child("update.ips").path().to_str().unwrap(),
            "--target",
            "*track02*",
            "--no-compress",
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    assert_eq!(
        fs::read(temp.child("out/track02.bin").path()).unwrap(),
        b"existing companion"
    );
    assert!(
        !output.path().exists(),
        "a conflict must not publish the primary sheet"
    );
    assert!(
        !temp.child("out/track01.bin").path().exists(),
        "preflight must check every companion"
    );
}

#[test]
fn patch_apply_disc_force_preserves_source_tracks() {
    let temp = setup_temp_dir();
    let (track01, track02) = write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().unwrap(),
            "--patch",
            temp.child("update.ips").path().to_str().unwrap(),
            "--target",
            "*track02*",
            "--no-compress",
            "--force",
            "--output",
            temp.child("patched.cue").path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    assert_eq!(fs::read(temp.child("track01.bin").path()).unwrap(), track01);
    assert_eq!(fs::read(temp.child("track02.bin").path()).unwrap(), track02);
    assert!(!temp.child("patched.cue").path().exists());
}

#[test]
fn patch_apply_disc_force_replaces_unrelated_companions() {
    let temp = setup_temp_dir();
    let (track01, track02) = write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    fs::create_dir_all(temp.child("out").path()).expect("output directory");
    fs::write(
        temp.child("out/track02.bin").path(),
        b"replace this companion",
    )
    .expect("sentinel");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().unwrap(),
            "--patch",
            temp.child("update.ips").path().to_str().unwrap(),
            "--target",
            "*track02*",
            "--no-compress",
            "--force",
            "--output",
            temp.child("out/disc.cue").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(
        fs::read(temp.child("out/track01.bin").path()).unwrap(),
        track01
    );
    assert_eq!(
        fs::read(temp.child("out/track02.bin").path()).unwrap(),
        apply_ips_literal(track02.clone(), DISC_PATCH_OFFSET, &disc_patch_payload())
    );
    assert_eq!(fs::read(temp.child("track02.bin").path()).unwrap(), track02);
}

#[test]
fn patch_apply_disc_force_preserves_hard_linked_source_track() {
    let temp = setup_temp_dir();
    let (_, track02) = write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    fs::create_dir_all(temp.child("out").path()).expect("output directory");
    fs::hard_link(
        temp.child("track02.bin").path(),
        temp.child("out/track02.bin").path(),
    )
    .expect("source alias");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().unwrap(),
            "--patch",
            temp.child("update.ips").path().to_str().unwrap(),
            "--target",
            "*track02*",
            "--no-compress",
            "--force",
            "--output",
            temp.child("out/disc.cue").path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    assert_eq!(fs::read(temp.child("track02.bin").path()).unwrap(), track02);
    assert!(!temp.child("out/disc.cue").path().exists());
    assert!(!temp.child("out/track01.bin").path().exists());
}

#[test]
#[cfg(unix)]
fn patch_apply_disc_preserves_dangling_companion_link() {
    let temp = setup_temp_dir();
    write_two_track_cd(&temp);
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    fs::create_dir_all(temp.child("out").path()).expect("output directory");
    let missing = temp.child("missing.bin");
    std::os::unix::fs::symlink(missing.path(), temp.child("out/track02.bin").path())
        .expect("dangling link");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().unwrap(),
            "--patch",
            temp.child("update.ips").path().to_str().unwrap(),
            "--target",
            "*track02*",
            "--no-compress",
            "--output",
            temp.child("out/disc.cue").path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    assert!(!missing.path().exists());
    assert_eq!(
        fs::read_link(temp.child("out/track02.bin").path()).unwrap(),
        missing.path()
    );
    assert!(!temp.child("out/disc.cue").path().exists());
    assert!(!temp.child("out/track01.bin").path().exists());
}

#[test]
fn patch_apply_dcp_obeys_companion_overwrite_policy() {
    for (force, beside_source, expected_code) in
        [(false, false, 1), (true, false, 0), (true, true, 1)]
    {
        let temp = setup_temp_dir();
        let cooked = build_iso(
            &[IsoFile {
                path: "KEEP.DAT".to_string(),
                data: b"source file".to_vec(),
            }],
            GD_HIGH_DENSITY_START_LBA,
            IsoTimestamp::default(),
        )
        .expect("source ISO");
        let raw = cooked
            .chunks_exact(USER_DATA_SIZE)
            .enumerate()
            .flat_map(|(index, sector)| {
                encode_mode1_sector(
                    GD_HIGH_DENSITY_START_LBA + index as u32,
                    sector.try_into().expect("sector"),
                )
            })
            .collect::<Vec<_>>();
        fs::write(temp.child("track03.bin").path(), &raw).expect("source track");
        temp.child("disc.gdi")
            .write_str("1\n3 45000 4 2352 track03.bin 0\n")
            .expect("source GDI");
        temp.child("NEW.DAT")
            .write_str("added file")
            .expect("patch payload");
        command_stdout(
            &[
                "compress",
                "--input",
                temp.child("NEW.DAT").path().to_str().unwrap(),
                "--format",
                "zip",
                "--output",
                temp.child("update.dcp").path().to_str().unwrap(),
                "--json",
            ],
            0,
        );
        let output = temp.child(if beside_source {
            "patched.gdi"
        } else {
            "out/patched.gdi"
        });
        if !beside_source {
            fs::create_dir_all(temp.child("out").path()).expect("output directory");
            fs::write(temp.child("out/track03.bin").path(), b"existing companion")
                .expect("sentinel");
        }
        let input = temp.child("disc.gdi");
        let patch = temp.child("update.dcp");
        let mut args = vec![
            "patch",
            "apply",
            "--input",
            input.path().to_str().unwrap(),
            "--patch",
            patch.path().to_str().unwrap(),
            "--no-compress",
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ];
        if force {
            args.push("--force");
        }
        command_stdout(&args, expected_code);
        assert_eq!(
            fs::read(temp.child("track03.bin").path()).unwrap(),
            raw,
            "source track must never change"
        );
        if expected_code != 0 {
            assert!(
                !output.path().exists(),
                "a conflict must not publish a primary sheet"
            );
            if !beside_source {
                assert_eq!(
                    fs::read(temp.child("out/track03.bin").path()).unwrap(),
                    b"existing companion"
                );
            }
        } else {
            let mut rebuilt = GdRomFs::open(
                File::open(temp.child("out/track03.bin").path()).unwrap(),
                GD_HIGH_DENSITY_START_LBA,
            )
            .unwrap();
            let entry = rebuilt.file("NEW.DAT").unwrap().clone();
            assert_eq!(rebuilt.read_file(&entry).unwrap(), b"added file");
        }
    }
}

#[test]
fn patch_apply_disc_force_preserves_companion_aliasing_patch() {
    let temp = setup_temp_dir();
    write_two_track_cd(&temp);
    let patch = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: DISC_PATCH_OFFSET as u32,
            data: disc_patch_payload(),
        }],
        None,
    );
    fs::write(temp.child("update.ips").path(), &patch).expect("patch");
    fs::create_dir_all(temp.child("out").path()).expect("output directory");
    fs::hard_link(
        temp.child("update.ips").path(),
        temp.child("out/track02.bin").path(),
    )
    .expect("patch alias");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.cue").path().to_str().unwrap(),
            "--patch",
            temp.child("update.ips").path().to_str().unwrap(),
            "--target",
            "*track02*",
            "--no-compress",
            "--force",
            "--output",
            temp.child("out/disc.cue").path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    assert_eq!(fs::read(temp.child("update.ips").path()).unwrap(), patch);
    assert!(!temp.child("out/disc.cue").path().exists());
    assert!(!temp.child("out/track01.bin").path().exists());
}

#[test]
fn patch_apply_disc_force_rejects_primary_companion_name_collision() {
    for (sheet_name, sibling_name, output_name) in [
        ("disc.cue", "disc.gdi", "out/disc.gdi"),
        ("disc.cue", "disc.gdi", "out/DISC.GDI"),
        ("Ä.cue", "Ä.gdi", "out/ä.gdi"),
        ("Ä.cue", "Ä.gdi", "out/A\u{0308}.gdi"),
    ] {
        let temp = setup_temp_dir();
        write_two_track_cd(&temp);
        if sheet_name != "disc.cue" {
            fs::rename(temp.child("disc.cue").path(), temp.child(sheet_name).path())
                .expect("sheet name");
        }
        temp.child(sibling_name)
            .write_str("2\n1 0 4 2352 track01.bin 0\n2 8 0 2352 track02.bin 0\n")
            .expect("sibling GDI");
        fs::write(
            temp.child("update.ips").path(),
            build_ips_patch(
                vec![TestIpsRecord::Literal {
                    offset: DISC_PATCH_OFFSET as u32,
                    data: disc_patch_payload(),
                }],
                None,
            ),
        )
        .expect("patch");
        let result = command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                temp.child(sheet_name).path().to_str().unwrap(),
                "--patch",
                temp.child("update.ips").path().to_str().unwrap(),
                "--target",
                "*track02*",
                "--no-compress",
                "--force",
                "--output",
                temp.child(output_name).path().to_str().unwrap(),
                "--json",
            ],
            1,
        );
        assert!(
            parse_single_json_line(&result)["label"]
                .as_str()
                .unwrap()
                .contains("conflicts with another disc output")
        );
        assert!(
            !temp.child(output_name).path().exists(),
            "collision preflight must not publish {output_name}"
        );
        assert!(!temp.child("out/track01.bin").path().exists());
        assert!(!temp.child("out/track02.bin").path().exists());
    }
}

#[test]
fn patch_apply_disc_preserves_distinct_unicode_sheet_extensions() {
    let temp = setup_temp_dir();
    let (track01, track02) = write_two_track_cd(&temp);
    fs::rename(temp.child("disc.cue").path(), temp.child("Ä.cue").path()).expect("Unicode primary");
    temp.child("Ä.gdi")
        .write_str("2\n1 0 4 2352 track01.bin 0\n2 8 0 2352 track02.bin 0\n")
        .expect("Unicode sibling");
    fs::write(
        temp.child("update.ips").path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("Ä.cue").path().to_str().unwrap(),
            "--patch",
            temp.child("update.ips").path().to_str().unwrap(),
            "--target",
            "*track02*",
            "--no-compress",
            "--output",
            temp.child("out/Ä.cue").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(
        fs::read(temp.child("out/Ä.cue").path()).unwrap(),
        fs::read(temp.child("Ä.cue").path()).unwrap()
    );
    assert_eq!(
        fs::read(temp.child("out/Ä.gdi").path()).unwrap(),
        fs::read(temp.child("Ä.gdi").path()).unwrap()
    );
    assert_eq!(
        fs::read(temp.child("out/track01.bin").path()).unwrap(),
        track01
    );
    assert_eq!(
        fs::read(temp.child("out/track02.bin").path()).unwrap(),
        apply_ips_literal(track02, DISC_PATCH_OFFSET, &disc_patch_payload())
    );
}

#[test]
fn patch_apply_disc_rebases_absolute_cue_references() {
    assert_rebased_disc_reference("cue", true, "original.bin");
}

#[test]
fn patch_apply_disc_rebases_parent_cue_references_inside_output_directory() {
    assert_rebased_disc_reference("cue", false, "original.bin");
}

#[test]
fn patch_apply_disc_rebases_absolute_gdi_references() {
    assert_rebased_disc_reference("gdi", true, "original.bin");
}

#[test]
fn patch_apply_disc_rebases_parent_gdi_references_inside_output_directory() {
    assert_rebased_disc_reference("gdi", false, "original.bin");
}

#[test]
fn patch_apply_disc_rebases_unicode_source_names_portably() {
    for name in ["Ä.bin", "ä.bin", "é.bin", "e\u{301}.bin", "日本語.bin"] {
        assert_rebased_disc_reference("cue", false, name);
    }
}

fn assert_rebased_disc_reference(extension: &str, absolute: bool, name: &str) {
    let temp = setup_temp_dir();
    let source = temp.child(format!("input/{name}"));
    fs::create_dir_all(temp.child("input/sheets").path()).expect("input directory");
    let original = vec![0x41; 2352 * 2];
    fs::write(source.path(), &original).expect("source track");
    let sheet = temp.child(format!("input/sheets/disc.{extension}"));
    let reference = if absolute {
        source.path().to_string_lossy().into_owned()
    } else {
        format!("../{name}")
    };
    let text = if extension == "cue" {
        format!(
            "REM preserve this comment\r\nFILE \"{reference}\" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\n"
        )
    } else {
        format!("1\r\n1 0 4 2352 \"{reference}\" 0\r\n")
    };
    sheet.write_str(&text).expect("sheet");
    let patch = temp.child("change.ips");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 100,
                data: b"patched".to_vec(),
            }],
            None,
        ),
    )
    .expect("patch");
    let output = temp.child(format!("output/sheets/disc.{extension}"));
    let scratch = temp.child("scratch");
    fs::create_dir(scratch.path()).expect("scratch");
    let result = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .env("TMPDIR", scratch.path())
        .env("TMP", scratch.path())
        .env("TEMP", scratch.path())
        .args([
            "patch",
            "apply",
            "--input",
            sheet.path().to_str().unwrap(),
            "--patch",
            patch.path().to_str().unwrap(),
            "--no-compress",
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ])
        .output()
        .expect("run patch apply");
    assert_eq!(
        fs::read(source.path()).expect("source"),
        original,
        "source bytes must remain unchanged"
    );
    assert_eq!(
        fs::read_to_string(sheet.path()).expect("source sheet"),
        text
    );
    assert!(
        result.status.success(),
        "valid source references must remain supported: {}",
        String::from_utf8_lossy(&result.stdout)
    );
    assert!(
        !temp.child(format!("output/{name}")).path().exists(),
        "track output must not escape the requested sheet directory"
    );
    let refs = rom_weaver_core::enumerate_disc_sheet_refs(output.path())
        .expect("output refs")
        .referenced_files;
    assert_eq!(refs.len(), 1);
    let output_name = &refs[0];
    assert!(output_name.is_ascii());
    assert_eq!(Path::new(output_name).components().count(), 1);
    if name.is_ascii() {
        assert_eq!(output_name, name);
    }
    assert_eq!(
        fs::read(temp.child("output/sheets").path().join(output_name)).expect("patched track"),
        apply_ips_literal(original, 100, b"patched")
    );
    assert_eq!(
        fs::read_to_string(output.path()).expect("sheet"),
        text.replace(&reference, output_name)
    );
}

#[test]
fn patch_apply_disc_rebases_colliding_names_across_cue_and_gdi() {
    let temp = setup_temp_dir();
    for folder in ["left", "right", "input"] {
        fs::create_dir_all(temp.child(folder).path()).expect("track directory");
        fs::write(
            temp.child(format!("{folder}/track.bin")).path(),
            vec![folder.as_bytes()[0]; 2352 * 2],
        )
        .expect("track");
    }
    let cue = temp.child("input/disc.cue");
    cue.write_str("REM ../left/track.bin must remain in this comment\nFILE \"../left/track.bin\" BINARY\n TRACK 01 MODE1/2352\n INDEX 01 00:00:00\nFILE track.bin BINARY\n TRACK 02 AUDIO\n INDEX 01 00:00:00\n").expect("cue");
    temp.child("input/disc.gdi").write_str("3\n1 0 4 2352 \"../left/track.bin\" 0\n2 2 0 2352 track.bin 0\n3 45000 4 2352 \"../right/track.bin\" 0\n").expect("gdi");
    let patch = temp.child("change.ips");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: 100,
                data: b"patched".to_vec(),
            }],
            None,
        ),
    )
    .expect("patch");
    let output = temp.child("out/disc.cue");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            cue.path().to_str().unwrap(),
            "--patch",
            patch.path().to_str().unwrap(),
            "--target",
            "../left/track.bin",
            "--no-compress",
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let cue_refs = rom_weaver_core::enumerate_disc_sheet_refs(output.path())
        .expect("cue refs")
        .referenced_files;
    let gdi_refs = rom_weaver_core::enumerate_disc_sheet_refs(temp.child("out/disc.gdi").path())
        .expect("gdi refs")
        .referenced_files;
    assert_eq!(cue_refs, gdi_refs[..2]);
    assert_eq!(gdi_refs.len(), 3);
    assert_eq!(
        gdi_refs[1], "track.bin",
        "existing simple names retain priority"
    );
    let unique: std::collections::BTreeSet<_> = gdi_refs.iter().collect();
    assert_eq!(unique.len(), 3, "rebased names must not collide");
    for (index, folder) in ["left", "input", "right"].iter().enumerate() {
        let original = vec![folder.as_bytes()[0]; 2352 * 2];
        assert_eq!(
            fs::read(temp.child(format!("{folder}/track.bin")).path()).expect("source"),
            original
        );
        let expected = if index == 0 {
            apply_ips_literal(original, 100, b"patched")
        } else {
            original
        };
        assert_eq!(
            fs::read(temp.child("out").path().join(&gdi_refs[index])).expect("output track"),
            expected
        );
        assert_eq!(Path::new(&gdi_refs[index]).components().count(), 1);
    }
    assert!(
        fs::read_to_string(output.path())
            .expect("cue")
            .starts_with("REM ../left/track.bin must remain in this comment\n")
    );
}

#[test]
fn patch_apply_disc_rejects_references_that_differ_only_by_case_unless_same_file() {
    let temp = setup_temp_dir();
    fs::write(temp.child("a.bin").path(), vec![1u8; 2352 * 4]).expect("a.bin");
    let case_insensitive = temp.child("A.BIN").path().exists();
    if !case_insensitive {
        fs::write(temp.child("A.BIN").path(), vec![2u8; 2352 * 4]).expect("A.BIN");
    }
    temp.child("disc.cue")
        .write_str(
            "FILE a.bin BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE A.BIN BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n",
        )
        .expect("cue");
    let patch = temp.child("patch.ips");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    let output = temp.child("out/disc.cue");
    let json = run_single_json_event(
        &[
            "patch",
            "apply",
            "--no-compress",
            "--target",
            "a.bin",
            "-i",
            temp.child("disc.cue").path().to_str().expect("cue path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "-o",
            output.path().to_str().expect("output path"),
            "--jsonl",
        ],
        if case_insensitive { 0 } else { 1 },
    );
    assert_eq!(
        fs::read(temp.child("a.bin").path()).expect("original track"),
        vec![1u8; 2352 * 4]
    );
    if case_insensitive {
        assert_eq!(json["status"], "succeeded");
        assert_eq!(
            fs::read(temp.child("out/a.bin").path()).expect("patched track"),
            apply_ips_literal(
                vec![1u8; 2352 * 4],
                DISC_PATCH_OFFSET,
                &disc_patch_payload()
            )
        );
    } else {
        assert_eq!(json["status"], "failed");
        assert!(
            json["label"]
                .as_str()
                .expect("label")
                .contains("differ only by case")
        );
        assert!(!output.path().exists());
    }
}

fn case_alias_patch(temp: &assert_fs::TempDir) -> assert_fs::fixture::ChildPath {
    let patch = temp.child("patch.ips");
    fs::write(
        patch.path(),
        build_ips_patch(
            vec![TestIpsRecord::Literal {
                offset: DISC_PATCH_OFFSET as u32,
                data: disc_patch_payload(),
            }],
            None,
        ),
    )
    .expect("patch");
    patch
}

const CASE_ALIAS_TRACK_LEN: usize = 2352 * 4;
const CASE_ALIAS_CUE: &str = "FILE a.bin BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE A.BIN BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n";

fn case_alias_track(modulus: usize) -> Vec<u8> {
    (0..CASE_ALIAS_TRACK_LEN)
        .map(|i| (i % modulus) as u8)
        .collect()
}

/// Patch `a.bin` of the `CASE_ALIAS_CUE` disc in `temp` into `out.chd`.
fn apply_case_alias_patch_to_chd(temp: &assert_fs::TempDir) -> assert_fs::fixture::ChildPath {
    temp.child("disc.cue")
        .write_str(CASE_ALIAS_CUE)
        .expect("cue");
    let patch = case_alias_patch(temp);
    let output = temp.child("out.chd");
    let json = run_single_json_event(
        &[
            "patch",
            "apply",
            "--target",
            "a.bin",
            "-i",
            temp.child("disc.cue").path().to_str().expect("cue path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "-o",
            output.path().to_str().expect("output path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(json["status"], "succeeded", "{json}");
    output
}

/// Extract a two-track `CASE_ALIAS_CUE` CHD and split it into its tracks.
fn extract_case_alias_tracks(
    temp: &assert_fs::TempDir,
    chd: &assert_fs::fixture::ChildPath,
) -> (Vec<u8>, Vec<u8>) {
    let out_dir = temp.child("extract");
    command_stdout(
        &[
            "extract",
            "--input",
            chd.path().to_str().expect("chd path"),
            "--output",
            out_dir.path().to_str().expect("extract path"),
            "--jsonl",
        ],
        0,
    );
    let mut track01 = fs::read(out_dir.child("out.bin").path()).expect("extracted bin");
    assert_eq!(track01.len(), CASE_ALIAS_TRACK_LEN * 2);
    let track02 = track01.split_off(CASE_ALIAS_TRACK_LEN);
    (track01, track02)
}

#[test]
fn patch_apply_disc_compressed_output_keeps_distinct_case_variant_track() {
    let temp = setup_temp_dir();
    let original = case_alias_track(211);
    fs::write(temp.child("a.bin").path(), &original).expect("a.bin");
    let case_insensitive = temp.child("A.BIN").path().exists();
    let other = case_alias_track(173);
    if !case_insensitive {
        fs::write(temp.child("A.BIN").path(), &other).expect("A.BIN");
    }
    let output = apply_case_alias_patch_to_chd(&temp);
    let (track01, track02) = extract_case_alias_tracks(&temp, &output);
    let patched = apply_ips_literal(original, DISC_PATCH_OFFSET, &disc_patch_payload());
    assert_eq!(track01, patched);
    // A distinct `A.BIN` keeps its own bytes; on a case-insensitive
    // filesystem it is `a.bin`, so it is patched too.
    assert_eq!(track02, if case_insensitive { patched } else { other });
}

#[cfg(unix)]
#[test]
fn patch_apply_disc_compressed_output_patches_symlinked_alias_track() {
    let temp = setup_temp_dir();
    fs::write(temp.child("a.bin").path(), case_alias_track(211)).expect("a.bin");
    if temp.child("A.BIN").path().exists() {
        // Case-insensitive filesystem: the distinct-variant test covers it.
        return;
    }
    std::os::unix::fs::symlink("a.bin", temp.child("A.BIN").path()).expect("symlink");
    let output = apply_case_alias_patch_to_chd(&temp);
    let (track01, track02) = extract_case_alias_tracks(&temp, &output);

    let staged = temp.child("staged/disc.cue");
    let json = run_single_json_event(
        &[
            "patch",
            "apply",
            "--no-compress",
            "--target",
            "a.bin",
            "-i",
            temp.child("disc.cue").path().to_str().expect("cue path"),
            "--patch",
            temp.child("patch.ips").path().to_str().expect("patch path"),
            "-o",
            staged.path().to_str().expect("staged path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(json["status"], "succeeded", "{json}");
    let staged_track = fs::read(temp.child("staged/a.bin").path()).expect("staged track");
    assert_eq!(
        staged_track,
        apply_ips_literal(
            case_alias_track(211),
            DISC_PATCH_OFFSET,
            &disc_patch_payload()
        )
    );
    assert_eq!(track01, staged_track);
    assert_eq!(track02, staged_track);
}

#[cfg(unix)]
#[test]
fn patch_apply_disc_compressed_output_keeps_differently_named_hard_link_track() {
    let temp = setup_temp_dir();
    let original = case_alias_track(211);
    fs::write(temp.child("a.bin").path(), &original).expect("a.bin");
    fs::hard_link(temp.child("a.bin").path(), temp.child("b.bin").path()).expect("hard link");
    temp.child("disc.cue")
        .write_str(&CASE_ALIAS_CUE.replace("A.BIN", "b.bin"))
        .expect("cue");
    let patch = case_alias_patch(&temp);
    let output = temp.child("out.chd");
    let json = run_single_json_event(
        &[
            "patch",
            "apply",
            "--target",
            "a.bin",
            "-i",
            temp.child("disc.cue").path().to_str().expect("cue path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "-o",
            output.path().to_str().expect("output path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(json["status"], "succeeded", "{json}");
    let (track01, track02) = extract_case_alias_tracks(&temp, &output);
    // `b.bin` is its own sheet entry, so only the targeted `a.bin` track is
    // patched, matching the `--no-compress` copy of `b.bin`.
    assert_eq!(
        track01,
        apply_ips_literal(original.clone(), DISC_PATCH_OFFSET, &disc_patch_payload())
    );
    assert_eq!(track02, original);
}

#[test]
fn patch_apply_disc_bare_relative_sheet_matches_absolute_chd() {
    let temp = setup_temp_dir();
    fs::write(temp.child("a.bin").path(), case_alias_track(211)).expect("a.bin");
    temp.child("disc.cue")
        .write_str("FILE a.bin BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n")
        .expect("cue");
    let patch = case_alias_patch(&temp);
    let patch_path = patch.path().to_str().expect("patch path");
    let absolute = temp.child("absolute.chd");
    let absolute_json = run_single_json_event(
        &[
            "patch",
            "apply",
            "-i",
            temp.child("disc.cue").path().to_str().expect("cue path"),
            "--patch",
            patch_path,
            "--threads",
            "1",
            "-o",
            absolute.path().to_str().expect("output path"),
            "--jsonl",
        ],
        0,
    );
    assert_eq!(absolute_json["status"], "succeeded", "{absolute_json}");

    let relative = temp.child("relative.chd");
    let stdout = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .current_dir(temp.path())
        .args([
            "patch",
            "apply",
            "-i",
            "disc.cue",
            "--patch",
            patch_path,
            "--threads",
            "1",
            "-o",
            relative.path().to_str().expect("output path"),
            "--jsonl",
        ])
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();
    let relative_json = parse_single_json_line(&stdout);
    assert_eq!(relative_json["status"], "succeeded", "{relative_json}");
    assert_eq!(
        fs::read(relative.path()).expect("relative chd"),
        fs::read(absolute.path()).expect("absolute chd")
    );
}

#[test]
fn patch_apply_disc_reports_missing_case_alias_as_not_found() {
    let temp = setup_temp_dir();
    fs::write(temp.child("a.bin").path(), vec![1u8; 2352 * 4]).expect("a.bin");
    // On a case-insensitive filesystem `A.BIN` resolves to `a.bin`, so there is
    // no missing alias to report.
    if temp.child("A.BIN").path().exists() {
        return;
    }
    temp.child("disc.cue")
        .write_str(CASE_ALIAS_CUE)
        .expect("cue");
    let patch = case_alias_patch(&temp);
    let output = temp.child("out/disc.cue");
    let json = run_single_json_event(
        &[
            "patch",
            "apply",
            "--no-compress",
            "--target",
            "a.bin",
            "-i",
            temp.child("disc.cue").path().to_str().expect("cue path"),
            "--patch",
            patch.path().to_str().expect("patch path"),
            "-o",
            output.path().to_str().expect("output path"),
            "--jsonl",
        ],
        1,
    );
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("`A.BIN`, which was not found"), "{label}");
    assert!(
        label.contains("differs only by case from `a.bin`"),
        "{label}"
    );
    assert!(!output.path().exists());
}

fn write_dcp_source_gdi(temp: &assert_fs::TempDir) {
    let cooked = build_iso(
        &[IsoFile {
            path: "KEEP.DAT".to_string(),
            data: b"source file".to_vec(),
        }],
        GD_HIGH_DENSITY_START_LBA,
        IsoTimestamp::default(),
    )
    .expect("source ISO");
    let raw = cooked
        .chunks_exact(USER_DATA_SIZE)
        .enumerate()
        .flat_map(|(index, sector)| {
            encode_mode1_sector(
                GD_HIGH_DENSITY_START_LBA + index as u32,
                sector.try_into().expect("cooked sector"),
            )
        })
        .collect::<Vec<_>>();
    fs::write(temp.child("track03.bin").path(), raw).expect("source track");
    let low_density = (0..8)
        .flat_map(|index| encode_mode1_sector(index, &[0; USER_DATA_SIZE]))
        .collect::<Vec<_>>();
    fs::write(temp.child("track01.bin").path(), low_density).expect("low-density track");
    fs::write(temp.child("track02.bin").path(), vec![0; 8 * 2352]).expect("audio track");
    temp.child("disc.gdi")
        .write_str(
            "3\n1 0 4 2352 track01.bin 0\n2 8 0 2352 track02.bin 0\n3 45000 4 2352 track03.bin 0\n",
        )
        .expect("source GDI");
}

#[test]
fn patch_apply_dcp_nested_in_zip_in_zip_matches_bare_dcp_output() {
    let temp = setup_temp_dir();
    let home = temp.child("home");
    fs::create_dir_all(home.path()).unwrap();
    let home = home.path().to_str().unwrap();
    let run = |args: &[&str]| {
        command_stdout_with_env(
            args,
            &[
                ("HOME", home),
                ("XDG_CACHE_HOME", home),
                ("XDG_CONFIG_HOME", home),
                ("XDG_DATA_HOME", home),
                ("XDG_STATE_HOME", home),
                ("TMPDIR", home),
            ],
            0,
        )
    };
    write_dcp_source_gdi(&temp);
    fs::write(temp.child("NEW.DAT").path(), b"added by the DCP").expect("DCP payload");
    for (input, output) in [
        ("NEW.DAT", "game.dcp"),
        ("game.dcp", "inner.zip"),
        ("inner.zip", "outer.zip"),
    ] {
        run(&[
            "compress",
            "--input",
            temp.child(input).path().to_str().unwrap(),
            "--format",
            "zip",
            "--output",
            temp.child(output).path().to_str().unwrap(),
            "--json",
        ]);
    }
    for (patch, out) in [("game.dcp", "bare"), ("outer.zip", "nested")] {
        run(&[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--patch",
            temp.child(patch).path().to_str().unwrap(),
            "--no-compress",
            "--output",
            temp.child(format!("{out}/x.gdi")).path().to_str().unwrap(),
            "--json",
        ]);
    }
    for name in ["x.gdi", "track01.bin", "track02.bin", "track03.bin"] {
        assert_eq!(
            fs::read(temp.child(format!("bare/{name}")).path()).unwrap(),
            fs::read(temp.child(format!("nested/{name}")).path()).unwrap(),
            "{name} from the nested archive must match the bare DCP"
        );
    }
}

#[test]
fn patch_apply_dcp_track_output_matches_the_full_disc_track() {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    fs::write(temp.child("NEW.DAT").path(), b"added by the DCP").expect("DCP payload");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("NEW.DAT").path().to_str().unwrap(),
            "--format",
            "zip",
            "--output",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let apply = |output: &str| {
        let stdout = command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                temp.child("disc.gdi").path().to_str().unwrap(),
                "--patch",
                temp.child("game.dcp").path().to_str().unwrap(),
                "--no-compress",
                "--output",
                temp.child(output).path().to_str().unwrap(),
                "--json",
            ],
            0,
        );
        let events = parse_json_lines(&stdout);
        let terminal = events.last().expect("terminal event").clone();
        assert_patch_envelope(&terminal, "patch-apply", "dcp", "succeeded");
        terminal
    };
    apply("full/x.gdi");
    let terminal = apply("track/rebuilt.bin");

    assert_eq!(
        fs::read(temp.child("track/rebuilt.bin").path()).unwrap(),
        fs::read(temp.child("full/track03.bin").path()).unwrap(),
        "the track-only output must equal the full disc's rebuilt track"
    );
    let entries = fs::read_dir(temp.child("track").path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect::<Vec<_>>();
    assert_eq!(
        entries,
        ["rebuilt.bin"],
        "only the rebuilt track is written"
    );
    let details = terminal
        .pointer("/result/details")
        .or_else(|| terminal.pointer("/details"))
        .unwrap_or_else(|| panic!("terminal details: {terminal}"));
    assert_eq!(details["dcp_data_track"]["name"], "track03.bin");
    let emitted = details["emitted_files"].as_array().expect("emitted files");
    assert_eq!(emitted.len(), 1, "{emitted:?}");
    assert!(
        emitted[0]["path"]
            .as_str()
            .is_some_and(|path| path.ends_with("rebuilt.bin")),
        "{emitted:?}"
    );
}

#[test]
fn patch_apply_dcp_track_output_failure_keeps_a_forced_existing_output() {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    fs::write(temp.child("game.dcp").path(), b"not a zip archive").expect("broken DCP");
    fs::write(temp.child("rebuilt.bin").path(), b"previous output").expect("existing output");
    let assert = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--patch",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--no-compress",
            "--force",
            "--output",
            temp.child("rebuilt.bin").path().to_str().unwrap(),
            "--json",
        ])
        .assert()
        .failure();
    let stdout = String::from_utf8_lossy(&assert.get_output().stdout).into_owned();
    assert!(stdout.contains("\"failed\""), "{stdout}");
    assert_eq!(
        fs::read(temp.child("rebuilt.bin").path()).unwrap(),
        b"previous output",
        "a failed rebuild must leave the existing output untouched"
    );
    let leftovers = fs::read_dir(temp.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.contains("rebuilt"))
        .collect::<Vec<_>>();
    assert_eq!(leftovers, ["rebuilt.bin"], "the partial track is removed");
}

#[test]
fn patch_apply_dcp_chd_keeps_a_rebuilt_track_that_grew() {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    // A new file adds sectors, so the rebuilt track outgrows the original.
    fs::write(temp.child("NEW.DAT").path(), vec![0x5a; 4096]).expect("DCP payload");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("NEW.DAT").path().to_str().unwrap(),
            "--format",
            "zip",
            "--output",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let apply = |output: &str, format: &str, extra: &[&str]| {
        let (input, patch, output) = (
            temp.child("disc.gdi"),
            temp.child("game.dcp"),
            temp.child(output),
        );
        let mut args = vec![
            "patch",
            "apply",
            "--input",
            input.path().to_str().unwrap(),
            "--patch",
            patch.path().to_str().unwrap(),
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ];
        args.extend_from_slice(extra);
        let events = parse_json_lines(&command_stdout(&args, 0));
        assert_patch_envelope(events.last().unwrap(), "patch-apply", format, "succeeded");
    };
    apply("full/x.gdi", "dcp", &["--no-compress"]);
    apply("direct.chd", "chd", &[]);
    assert!(
        fs::metadata(temp.child("full/track03.bin").path())
            .unwrap()
            .len()
            > fs::metadata(temp.child("track03.bin").path())
                .unwrap()
                .len(),
        "the fixture must grow the data track"
    );
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("full/x.gdi").path().to_str().unwrap(),
            "--output",
            temp.child("staged.chd").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert!(
        fs::read(temp.child("direct.chd").path()).unwrap()
            == fs::read(temp.child("staged.chd").path()).unwrap(),
        "the DCP CHD must hold the whole rebuilt track, as compressing the rebuilt disc does"
    );
}

#[test]
fn patch_apply_dcp_absolute_sheet_references_are_not_unreferenced_files() {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    // The browser points a staged sheet at its tracks by absolute path.
    let track = |name: &str| temp.child(name).path().to_str().unwrap().to_string();
    temp.child("disc.gdi")
        .write_str(&format!(
            "3\n1 0 4 2352 {} 0\n2 8 0 2352 {} 0\n3 45000 4 2352 {} 0\n",
            track("track01.bin"),
            track("track02.bin"),
            track("track03.bin"),
        ))
        .unwrap();
    fs::write(temp.child("NEW.DAT").path(), b"added by the DCP").expect("DCP payload");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("NEW.DAT").path().to_str().unwrap(),
            "--format",
            "zip",
            "--output",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let stdout = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--patch",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--no-compress",
            "--output",
            temp.child("out/rebuilt.bin").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let events = parse_json_lines(&stdout);
    let terminal = events.last().expect("terminal event");
    assert_patch_envelope(terminal, "patch-apply", "dcp", "succeeded");
    assert!(
        !terminal.to_string().contains("unreferenced"),
        "the sheet's own tracks must not be reported as unreferenced: {terminal}"
    );
    assert_eq!(
        terminal
            .pointer("/result/details/dcp_data_track/name")
            .or_else(|| terminal.pointer("/details/dcp_data_track/name")),
        Some(&serde_json::json!(track("track03.bin")))
    );
}

#[test]
fn patch_apply_dcp_checksum_guards_rejected_before_output() {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    fs::write(temp.child("NEW.DAT").path(), b"added by the DCP").expect("DCP payload");
    for (inputs, format, output) in [
        ("NEW.DAT", "zip", "game.dcp"),
        ("game.dcp", "zip", "translation.zip"),
    ] {
        command_stdout(
            &[
                "compress",
                "--input",
                temp.child(inputs).path().to_str().unwrap(),
                "--format",
                format,
                "--output",
                temp.child(output).path().to_str().unwrap(),
                "--json",
            ],
            0,
        );
    }
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--patch",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--no-compress",
            "--output",
            temp.child("bare/disc.gdi").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );

    // An empty per-patch check means "none", so it must not count as a guard.
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--patch",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--no-compress",
            "--output",
            temp.child("empty-checks/disc.gdi").path().to_str().unwrap(),
            "--patch-input-check",
            "",
            "--patch-output-check",
            ",",
            "--json",
        ],
        0,
    );
    assert_eq!(
        fs::read(temp.child("bare/track03.bin").path()).expect("bare output"),
        fs::read(temp.child("empty-checks/track03.bin").path()).expect("empty-check output"),
        "blank per-patch checks must not change the DCP output"
    );

    for patch in ["game.dcp", "translation.zip"] {
        for mode in ["human", "--json", "--jsonl"] {
            for (flag, track) in [
                ("--expect-in", "track03.bin"),
                ("--expect-out", "bare/track03.bin"),
                ("--patch-input-check", "track03.bin"),
                ("--patch-output-check", "bare/track03.bin"),
            ] {
                let bytes = fs::read(temp.child(track).path()).expect("checksum control bytes");
                let matching = format!("crc32={:08x}", crc32fast::hash(&bytes));
                assert_ne!(matching, "crc32=00000000");
                for checksum in ["crc32=00000000", matching.as_str()] {
                    let output_dir = temp.child(format!("{patch}-{mode}-{flag}-{checksum}"));
                    let mut command = Command::cargo_bin("rom-weaver").expect("binary");
                    command
                        .env("HOME", temp.path())
                        .env("XDG_CONFIG_HOME", temp.child("config").path())
                        .env("XDG_CACHE_HOME", temp.child("cache").path())
                        .env("XDG_DATA_HOME", temp.child("data").path())
                        .env("XDG_STATE_HOME", temp.child("state").path())
                        .env("NO_COLOR", "1")
                        .args(["patch", "apply", "--input"])
                        .arg(temp.child("disc.gdi").path())
                        .arg("--patch")
                        .arg(temp.child(patch).path())
                        .args(["--no-compress", "--output"])
                        .arg(output_dir.child("disc.gdi").path())
                        .args([flag, checksum]);
                    if mode != "human" {
                        command.arg(mode);
                    }
                    let output = command.output().expect("guarded DCP apply");
                    assert_eq!(
                        output.status.code(),
                        Some(2),
                        "DCP checksum guards must fail before writing output: {patch} {mode} {flag} {checksum}"
                    );
                    let message = if mode == "human" {
                        format!(
                            "{}{}",
                            String::from_utf8_lossy(&output.stdout),
                            String::from_utf8_lossy(&output.stderr)
                        )
                    } else {
                        let terminal = parse_json_lines(&output.stdout)
                            .pop()
                            .expect("terminal failure");
                        assert_eq!(terminal["status"], "failed");
                        assert_eq!(terminal["stage"], "validate");
                        terminal["label"]
                            .as_str()
                            .expect("failure label")
                            .to_string()
                    };
                    assert!(message.contains(flag), "{message}");
                    assert!(
                        message.contains("checksum guards are unsupported"),
                        "{message}"
                    );
                    assert!(!output_dir.path().exists(), "rejected guard created output");
                }
            }
        }
    }
}

#[test]
fn patch_apply_zipped_dcp_matches_bare_dcp_output() {
    let temp = setup_temp_dir();
    let home = temp.child("home");
    fs::create_dir_all(home.path()).unwrap();
    let home = home.path().to_str().unwrap();
    let run = |args: &[&str], code| {
        let stdout = command_stdout_with_env(
            args,
            &[
                ("HOME", home),
                ("XDG_CACHE_HOME", home),
                ("XDG_CONFIG_HOME", home),
                ("XDG_DATA_HOME", home),
                ("XDG_STATE_HOME", home),
                ("TMPDIR", home),
            ],
            code,
        );
        parse_json_lines(&stdout).pop().expect("terminal event")
    };
    write_dcp_source_gdi(&temp);
    fs::write(temp.child("NEW.DAT").path(), b"added by the DCP").expect("DCP payload");
    for (inputs, format, output) in [
        ("NEW.DAT", "zip", "game.dcp"),
        ("game.dcp", "zip", "translation.zip"),
    ] {
        run(
            &[
                "compress",
                "--input",
                temp.child(inputs).path().to_str().unwrap(),
                "--format",
                format,
                "--output",
                temp.child(output).path().to_str().unwrap(),
                "--json",
            ],
            0,
        );
    }
    for (mode, compression, files) in [
        (
            "raw",
            &["--no-compress"][..],
            &["disc.gdi", "track01.bin", "track02.bin", "track03.bin"][..],
        ),
        (
            "chd",
            &[
                "--compress-format",
                "chd",
                "--compress-codec",
                "zstd",
                "--threads",
                "1",
            ][..],
            &["disc.chd"][..],
        ),
    ] {
        let format = if mode == "raw" { "dcp" } else { "chd" };
        for (patch, label, emit) in [
            ("game.dcp", "bare", false),
            ("translation.zip", "zipped", false),
            ("game.dcp", "bare-emit", true),
            ("translation.zip", "zipped-emit", true),
        ] {
            let out = format!("{mode}-{label}");
            let weave = temp.child(format!("{out}.json"));
            let emit_args = if emit {
                vec!["--emit-weave", weave.path().to_str().unwrap()]
            } else {
                Vec::new()
            };
            let terminal = run(
                &[
                    "patch",
                    "apply",
                    "--input",
                    temp.child("disc.gdi").path().to_str().unwrap(),
                    "--patch",
                    temp.child(patch).path().to_str().unwrap(),
                    "--output",
                    temp.child(format!("{out}/{}", files[0]))
                        .path()
                        .to_str()
                        .unwrap(),
                    "--json",
                ]
                .into_iter()
                .chain(compression.iter().copied())
                .chain(emit_args)
                .collect::<Vec<_>>(),
                0,
            );
            assert_patch_envelope(&terminal, "patch-apply", format, "succeeded");
            for name in files {
                assert_eq!(
                    fs::read(temp.child(format!("{mode}-bare/{name}")).path()).unwrap(),
                    fs::read(temp.child(format!("{out}/{name}")).path()).unwrap(),
                    "{name} from {out} must match the bare DCP"
                );
            }
            if emit {
                assert_eq!(terminal["warnings"], serde_json::json!([]));
                let recipe: Value =
                    serde_json::from_slice(&fs::read(weave.path()).expect("emitted weave"))
                        .expect("weave JSON");
                assert_eq!(recipe["patches"][0]["path"], patch);
                let replay = format!("{out}-replay");
                let terminal = run(
                    &[
                        "patch",
                        "apply",
                        "--input",
                        temp.child("disc.gdi").path().to_str().unwrap(),
                        "--weave",
                        weave.path().to_str().unwrap(),
                        "--output",
                        temp.child(format!("{replay}/{}", files[0]))
                            .path()
                            .to_str()
                            .unwrap(),
                        "--json",
                    ]
                    .into_iter()
                    .chain(compression.iter().copied())
                    .collect::<Vec<_>>(),
                    0,
                );
                assert_patch_envelope(&terminal, "patch-apply", format, "succeeded");
                for name in files {
                    assert_eq!(
                        fs::read(temp.child(format!("{mode}-bare/{name}")).path()).unwrap(),
                        fs::read(temp.child(format!("{replay}/{name}")).path()).unwrap(),
                        "{name} from an emitted weave must match the bare DCP"
                    );
                }
            }
        }
    }
    let archive = fs::read(temp.child("translation.zip").path()).unwrap();
    let protected = temp.child("patches/translation.zip");
    fs::create_dir_all(protected.path().parent().unwrap()).unwrap();
    fs::write(protected.path(), &archive).unwrap();
    let terminal = run(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--patch",
            protected.path().to_str().unwrap(),
            "--output",
            protected.path().to_str().unwrap(),
            "--no-compress",
            "--force",
            "--emit-weave",
            temp.child("protected.json").path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    assert!(terminal["label"].as_str().unwrap().contains("same file"));
    assert_eq!(fs::read(protected.path()).unwrap(), archive);
    assert!(!temp.child("protected.json").path().exists());
}

#[test]
fn patch_apply_zipped_multi_entry_dcp_resolves_to_dcp_not_inner_entries() {
    let temp = setup_temp_dir();
    fs::write(temp.child("track03.bin").path(), b"not read").expect("source track");
    temp.child("disc.gdi")
        .write_str("1\n3 45000 4 2352 track03.bin 0\n")
        .expect("source GDI");
    temp.child("NEW.DAT").write_str("first").expect("payload");
    temp.child("OTHER.DAT")
        .write_str("second")
        .expect("payload");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("NEW.DAT").path().to_str().unwrap(),
            "--input",
            temp.child("OTHER.DAT").path().to_str().unwrap(),
            "--format",
            "zip",
            "--output",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.dcp").path().to_str().unwrap(),
            "--format",
            "zip",
            "--output",
            temp.child("translation.zip").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let stdout = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--patch",
            temp.child("translation.zip").path().to_str().unwrap(),
            "--no-compress",
            "--output",
            temp.child("out/patched.gdi").path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    let stdout = String::from_utf8_lossy(&stdout);
    assert!(
        stdout.contains("for a .dcp patch"),
        "a zipped DCP must route to the DCP apply path: {stdout}"
    );
    assert!(
        !stdout.contains("payload resolution is ambiguous"),
        "the DCP's inner entries must not be treated as candidates: {stdout}"
    );
}

#[test]
fn patch_apply_zipped_non_dcp_patch_is_extracted_once_with_emit_weave() {
    let temp = setup_temp_dir();
    fs::write(temp.child("in.bin").path(), b"AAAAAAAAAAAAAAAA").expect("input");
    fs::write(temp.child("p.ips").path(), b"PATCH\x00\x00\x02\x00\x01ZEOF").expect("ips");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("p.ips").path().to_str().unwrap(),
            "--format",
            "zip",
            "--output",
            temp.child("t.zip").path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let stdout = command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("in.bin").path().to_str().unwrap(),
            "--patch",
            temp.child("t.zip").path().to_str().unwrap(),
            "--output",
            temp.child("out.bin").path().to_str().unwrap(),
            "--no-compress",
            "--emit-weave",
            temp.child("r.json").path().to_str().unwrap(),
            "--jsonl",
        ],
        0,
    );
    let extractions = parse_json_lines(&stdout)
        .iter()
        .filter(|event| {
            event["label"]
                .as_str()
                .is_some_and(|label| label.starts_with("extracting patch apply patch source"))
        })
        .count();
    assert_eq!(
        extractions, 1,
        "a zipped non-DCP patch must be extracted once, not probed then re-extracted"
    );
    assert_eq!(
        fs::read(temp.child("out.bin").path()).unwrap(),
        b"AAZAAAAAAAAAAAAA"
    );
}

fn dcp_disc_fixture() -> TempDir {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    fs::write(temp.child("NEW.DAT").path(), b"added by the DCP").expect("DCP payload");
    for (inputs, format, output) in [
        ("NEW.DAT", "zip", "game.dcp"),
        ("game.dcp", "zip", "translation.zip"),
    ] {
        command_stdout(
            &[
                "compress",
                "--input",
                temp.child(inputs).path().to_str().unwrap(),
                "--format",
                format,
                "--output",
                temp.child(output).path().to_str().unwrap(),
                "--json",
            ],
            0,
        );
    }
    temp
}

#[test]
fn patch_apply_dcp_unmarked_cue_matches_gdi_and_builds_gd_chd() {
    let temp = dcp_disc_fixture();
    let cue = temp.child("unmarked.cue");
    cue.write_str(concat!(
        "FILE \"track01.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
        "FILE \"track02.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n",
        "FILE \"track03.bin\" BINARY\n  TRACK 03 MODE1/2352\n    INDEX 01 00:00:00\n",
    ))
    .expect("unmarked cue");
    assert!(!cue.path().with_extension("gdi").exists());
    for (input, output, extra) in [
        ("disc.gdi", "gdi-track.bin", vec!["--no-compress"]),
        ("unmarked.cue", "cue-track.bin", vec!["--no-compress"]),
        ("unmarked.cue", "rebuilt.chd", vec![]),
    ] {
        let (input, output, patch) = (
            temp.child(input),
            temp.child(output),
            temp.child("game.dcp"),
        );
        let mut args = vec![
            "patch",
            "apply",
            "--input",
            input.path().to_str().unwrap(),
            "--patch",
            patch.path().to_str().unwrap(),
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ];
        args.extend(extra);
        command_stdout(&args, 0);
    }
    assert_eq!(
        fs::read(temp.child("gdi-track.bin").path()).unwrap(),
        fs::read(temp.child("cue-track.bin").path()).unwrap()
    );
    let probe = run_single_json_event(
        &[
            "probe",
            "--input",
            temp.child("rebuilt.chd").path().to_str().unwrap(),
            "--no-extract",
            "--json",
        ],
        0,
    );
    assert!(
        probe["label"].as_str().unwrap().contains("gd chd"),
        "unmarked GD cue must build a GD CHD after DCP apply: {probe}"
    );
}

#[test]
fn patch_apply_dcp_rejects_database_cheats_before_output() {
    let temp = dcp_disc_fixture();
    let database = temp.child("empty-cheats");
    fs::create_dir(database.path()).expect("empty cheat database");
    let weave = temp.child("rom-weaver-weave.json");
    weave
        .write_str(
            r#"{"version":1,"patches":[{"path":"game.dcp"}],"cheats":[{"id":"no-such-cheat"}]}"#,
        )
        .expect("weave with database cheat");
    for patch in ["game.dcp", "translation.zip"] {
        let baseline = temp.child(format!("{patch}-baseline/disc.gdi"));
        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                temp.child("disc.gdi").path().to_str().unwrap(),
                "--patch",
                temp.child(patch).path().to_str().unwrap(),
                "--no-compress",
                "--output",
                baseline.path().to_str().unwrap(),
                "--json",
            ],
            0,
        );
        assert!(baseline.path().is_file(), "baseline DCP apply must succeed");
        let selections: &[&str] = if patch == "game.dcp" {
            &["database", "weave", "code"]
        } else {
            &["database", "code"]
        };
        for mode in ["human", "json", "jsonl"] {
            for &selection in selections {
                let output_dir = temp.child(format!("{patch}-{mode}-{selection}"));
                let output = output_dir.child("disc.gdi");
                let mut command = Command::cargo_bin("rom-weaver").expect("binary");
                command.args([
                    "patch",
                    "apply",
                    "--input",
                    temp.child("disc.gdi").path().to_str().unwrap(),
                    "--patch",
                    temp.child(patch).path().to_str().unwrap(),
                    "--no-compress",
                    "--output",
                    output.path().to_str().unwrap(),
                    "--cheat-database",
                    database.path().to_str().unwrap(),
                ]);
                match selection {
                    "database" => {
                        command.args(["--cheat", "no-such-cheat"]);
                    }
                    "weave" => {
                        command.args(["--weave", weave.path().to_str().unwrap()]);
                    }
                    "code" => {
                        command.args(["--code", "SXIOPO", "--code-system", "nes"]);
                    }
                    _ => unreachable!(),
                }
                if mode != "human" {
                    command.arg(format!("--{mode}"));
                }
                for key in [
                    "HOME",
                    "XDG_CONFIG_HOME",
                    "XDG_CACHE_HOME",
                    "XDG_DATA_HOME",
                    "XDG_STATE_HOME",
                ] {
                    command.env(key, temp.child(key).path());
                }
                let result = command.env("NO_COLOR", "1").output().expect("DCP apply");
                assert_eq!(
                    result.status.code(),
                    Some(if selection == "weave" { 1 } else { 2 }),
                    "DCP must reject cheats before output ({patch}, {mode}, {selection}): {}{}",
                    String::from_utf8_lossy(&result.stdout),
                    String::from_utf8_lossy(&result.stderr),
                );
                let diagnostic = if mode == "human" {
                    String::from_utf8(result.stderr).expect("human diagnostic")
                } else {
                    let events = parse_json_lines(&result.stdout);
                    let terminal = events.last().expect("terminal failure");
                    assert_eq!(terminal["status"], "failed");
                    assert_eq!(terminal["stage"], "validate");
                    terminal["label"].as_str().expect("diagnostic").to_string()
                };
                let flag = match selection {
                    "code" => "--code",
                    "weave" => "--without-cheats",
                    _ => "--cheat",
                };
                assert!(
                    diagnostic.contains("a .dcp patch cannot be combined with")
                        && diagnostic.contains(flag),
                    "{diagnostic}"
                );
                if selection == "weave" {
                    assert!(diagnostic.contains("rom-weaver-weave.json"), "{diagnostic}");
                }
                assert!(
                    !output_dir.path().exists(),
                    "rejection must not create output files"
                );
            }
        }
    }
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--weave",
            weave.path().to_str().unwrap(),
            "--without-cheats",
            "--cheat-database",
            database.path().to_str().unwrap(),
            "--no-compress",
            "--output",
            temp.child("without-cheats/disc.gdi")
                .path()
                .to_str()
                .unwrap(),
            "--json",
        ],
        0,
    );
    assert!(temp.child("without-cheats/track03.bin").path().is_file());
}

#[test]
fn patch_apply_dcp_rejects_structured_cheat_records() {
    use std::sync::Arc;

    use rom_weaver_app::{AppRunOptions, Commands, PatchApplyCommand, PatchCommands, RomWeaverApp};
    use rom_weaver_core::{NoninteractivePrompter, OperationStatus, RecordingProgressSink};

    let temp = dcp_disc_fixture();
    let output = temp.child("structured/disc.gdi");
    let args: PatchApplyCommand = serde_json::from_value(serde_json::json!({
        "input": temp.child("disc.gdi").path(),
        "patches": [temp.child("game.dcp").path()],
        "output": output.path(),
        "no_compress": true,
        "cheat_records": [{
            "id": "fixture-cheat", "system": "nes", "gameId": "synthetic",
            "description": "Fixture cheat", "rawCode": "C00012FF",
            "codeKind": "pro-action-replay", "rawFields": {"code": "C00012FF"},
            "sourceFile": "fixture.cht", "sourceIndex": 0, "sourceRevision": "test"
        }]
    }))
    .expect("structured apply command");
    let sink = Arc::new(RecordingProgressSink::default());
    let outcome = RomWeaverApp::run(
        Commands::Patch(PatchCommands::Apply(Box::new(args))),
        AppRunOptions {
            emit_progress_events: false,
            interactive_selection_enabled: false,
            assume_yes: false,
            dry_run: false,
        },
        sink.clone(),
        Arc::new(NoninteractivePrompter),
    );
    assert_eq!(
        outcome.status,
        OperationStatus::Failed,
        "DCP must reject structured cheats before output"
    );
    let events = sink.snapshot();
    let terminal = events.last().expect("terminal event");
    assert_eq!(terminal.stage, "validate");
    assert!(terminal.label.contains("--cheat"), "{}", terminal.label);
    assert!(!temp.child("structured").path().exists());
}

#[test]
fn a_dcp_weave_refuses_an_unused_select_on_validate_as_on_apply() {
    let temp = dcp_disc_fixture();
    let weave = temp.child("rom-weaver-weave.json");
    weave
        .write_str(r#"{"version":1,"patches":[{"path":"game.dcp"}]}"#)
        .expect("weave");
    let disc = temp.child("disc.gdi");
    let output = temp.child("out.gdi");
    let shared = [
        "--input",
        disc.path().to_str().unwrap(),
        "--weave",
        weave.path().to_str().unwrap(),
        "--json",
    ];
    let select = ["--select", "*.bin"];
    let apply = ["--no-compress", "--output", output.path().to_str().unwrap()];
    command_stdout(&[&["patch", "validate"], &shared[..]].concat(), 0);
    let report = |args: &[&str]| {
        let args = [args, &shared, &select].concat();
        parse_single_json_line(&command_stdout(&args, 1))["label"].clone()
    };
    let applied = report(&[&["patch", "apply"], &apply[..]].concat());
    assert_eq!(report(&["patch", "validate"]), applied);
    assert!(applied.as_str().unwrap().contains("--select"), "{applied}");
}

#[test]
fn patch_apply_dcp_skips_optional_weave_cheats_like_other_patches() {
    let temp = dcp_disc_fixture();
    let weave = temp.child("rom-weaver-weave.json");
    weave
        .write_str(
            r#"{"version":1,"patches":[{"path":"game.dcp"}],"cheats":[{"id":"no-such-cheat","optional":true}]}"#,
        )
        .expect("weave with optional cheat");
    let output = temp.child("optional/disc.gdi");
    let stdout = command_stdout_with_env(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().unwrap(),
            "--weave",
            weave.path().to_str().unwrap(),
            "--no-compress",
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ],
        &[
            ("HOME", temp.child("home").path().to_str().unwrap()),
            (
                "XDG_CONFIG_HOME",
                temp.child("home").path().to_str().unwrap(),
            ),
            (
                "XDG_CACHE_HOME",
                temp.child("home").path().to_str().unwrap(),
            ),
            ("XDG_DATA_HOME", temp.child("home").path().to_str().unwrap()),
            (
                "XDG_STATE_HOME",
                temp.child("home").path().to_str().unwrap(),
            ),
        ],
        0,
    );
    let terminal = parse_json_lines(&stdout).pop().expect("terminal event");
    assert_eq!(
        terminal["status"],
        "succeeded",
        "{}",
        String::from_utf8_lossy(&stdout)
    );
    assert!(
        terminal["label"]
            .as_str()
            .expect("label")
            .contains("skipped 1 optional weave cheat(s): no-such-cheat"),
        "{}",
        String::from_utf8_lossy(&stdout)
    );
    assert!(output.path().is_file());
}

/// Writes a one-track GDI whose track holds `prefix` zero bytes, then a cooked ISO.
fn write_dcp_offset_gdi(temp: &assert_fs::TempDir, prefix: usize, sheet_offset: usize) -> Vec<u8> {
    let cooked = build_iso(
        &[IsoFile {
            path: "KEEP.DAT".to_string(),
            data: b"source file".to_vec(),
        }],
        GD_HIGH_DENSITY_START_LBA,
        IsoTimestamp::default(),
    )
    .expect("source ISO");
    let mut track = vec![0u8; prefix];
    track.extend_from_slice(&cooked);
    fs::write(temp.child("track03.bin").path(), track).expect("source track");
    temp.child("disc.gdi")
        .write_str(&format!("1\n3 45000 4 2048 track03.bin {sheet_offset}\n"))
        .expect("source GDI");
    cooked
}

fn write_dcp_added_file(temp: &assert_fs::TempDir) {
    write_dcp_patch_adding(temp, b"added by the DCP");
}

fn write_dcp_patch_adding(temp: &assert_fs::TempDir, payload: &[u8]) {
    fs::write(temp.child("NEW.DAT").path(), payload).expect("DCP payload");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("NEW.DAT").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            temp.child("game.dcp").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
}

fn apply_dcp_to_offset_gdi(temp: &assert_fs::TempDir) -> std::process::Output {
    Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().expect("path"),
            "--patch",
            temp.child("game.dcp").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            temp.child("out/x.gdi").path().to_str().expect("path"),
            "--json",
        ])
        .output()
        .expect("run patch apply")
}

#[test]
fn patch_apply_dcp_cooked_gdi_track_without_offset_rebuilds() {
    // Control for the offset case below: the same cooked track with offset 0 applies.
    let temp = setup_temp_dir();
    write_dcp_offset_gdi(&temp, 0, 0);
    write_dcp_added_file(&temp);
    let output = apply_dcp_to_offset_gdi(&temp);
    assert_eq!(output.status.code(), Some(0), "{output:?}");
    let mut rebuilt = GdRomFs::open(
        File::open(temp.child("out/track03.bin").path()).expect("rebuilt track"),
        GD_HIGH_DENSITY_START_LBA,
    )
    .expect("rebuilt filesystem");
    let added = rebuilt.file("NEW.DAT").expect("added DCP file").clone();
    assert_eq!(
        rebuilt.read_file(&added).expect("added bytes"),
        b"added by the DCP"
    );
}

fn dcp_apply_error_message(output: &std::process::Output) -> String {
    let stdout = String::from_utf8_lossy(&output.stdout);
    let terminal: serde_json::Value =
        serde_json::from_str(stdout.lines().last().expect("terminal event"))
            .expect("terminal JSON");
    terminal["error"]["message"]
        .as_str()
        .expect("error message")
        .to_string()
}

#[test]
fn patch_apply_dcp_rejects_a_gdi_data_track_file_offset_by_name() {
    // Issue #1864: the error must name the GDI offset, not report a missing track.
    for quoted in [false, true] {
        let temp = setup_temp_dir();
        write_dcp_offset_gdi(&temp, 2048, 2048);
        if quoted {
            temp.child("disc.gdi")
                .write_str("1\n3 45000 4 2048 \"track03.bin\" 2048\n")
                .expect("quoted GDI");
        }
        write_dcp_added_file(&temp);
        let output = apply_dcp_to_offset_gdi(&temp);
        assert_eq!(output.status.code(), Some(1), "{output:?}");
        let message = dcp_apply_error_message(&output);
        assert!(
            message.contains("GD-ROM data track `track03.bin` starts at file offset 2048")
                && message.contains("cannot honor a GDI data-track file offset"),
            "quoted={quoted}: {message}"
        );
        assert!(
            !message.contains("has no GD-ROM data track"),
            "quoted={quoted}: {message}"
        );
        assert!(
            !temp.child("out").path().exists(),
            "a rejected apply writes nothing"
        );
    }
}

#[test]
fn patch_apply_dcp_rejects_a_gdi_offset_the_track_file_does_not_hold() {
    // The ISO sits at byte 0, but the sheet says 2048.
    // The CHD path would read from byte 2048.
    let temp = setup_temp_dir();
    write_dcp_offset_gdi(&temp, 0, 2048);
    write_dcp_added_file(&temp);
    let output = apply_dcp_to_offset_gdi(&temp);
    assert_eq!(output.status.code(), Some(1), "{output:?}");
    let message = dcp_apply_error_message(&output);
    assert!(
        message.contains("GD-ROM data track `track03.bin` holds its ISO at byte 0")
            && message.contains("gives file offset 2048"),
        "{message}"
    );
    assert!(
        !temp.child("out").path().exists(),
        "a rejected apply writes nothing"
    );
}

/// Writes a three-track GDI with a cooked 2048-byte data track.
/// The data track is zero-padded to at least `min_len` bytes.
fn write_cooked_dcp_disc(temp: &assert_fs::TempDir, min_len: usize) {
    write_dcp_source_gdi(temp);
    write_dcp_offset_gdi(temp, 0, 0);
    let mut track = fs::read(temp.child("track03.bin").path()).expect("cooked track");
    track.resize(track.len().max(min_len), 0);
    fs::write(temp.child("track03.bin").path(), track).expect("padded track");
    temp.child("disc.gdi")
        .write_str(concat!(
            "3\n1 0 4 2352 track01.bin 0\n2 8 0 2352 track02.bin 0\n",
            "3 45000 4 2048 track03.bin 0\n"
        ))
        .expect("cooked GDI");
}

/// Applies the DCP straight to a CHD and through a staged disc.
/// Checks the two CHDs match and the staged sheet declares the raw track.
fn assert_dcp_chd_matches_the_staged_disc(temp: &assert_fs::TempDir) {
    let path = |name: &str| temp.child(name).path().to_str().expect("path").to_string();
    for (output, extra) in [
        ("full/x.gdi", &["--no-compress"][..]),
        ("direct.chd", &[][..]),
    ] {
        let mut args = vec![
            "patch".to_string(),
            "apply".to_string(),
            "--input".to_string(),
            path("disc.gdi"),
            "--patch".to_string(),
            path("game.dcp"),
            "--output".to_string(),
            path(output),
            "--json".to_string(),
        ];
        args.extend(extra.iter().map(ToString::to_string));
        let args = args.iter().map(String::as_str).collect::<Vec<_>>();
        command_stdout(&args, 0);
    }
    assert!(
        fs::read_to_string(temp.child("full/x.gdi").path())
            .expect("staged sheet")
            .contains("4 2352 track03.bin 0"),
        "the staged sheet must declare the raw track"
    );
    command_stdout(
        &[
            "compress",
            "--input",
            &path("full/x.gdi"),
            "--output",
            &path("staged.chd"),
            "--json",
        ],
        0,
    );
    assert!(
        fs::read(temp.child("direct.chd").path()).expect("direct CHD")
            == fs::read(temp.child("staged.chd").path()).expect("staged CHD"),
        "the DCP CHD must match compressing the rebuilt disc"
    );
}

#[test]
fn patch_apply_dcp_builds_a_gd_chd_from_a_cooked_gdi_track() {
    let temp = setup_temp_dir();
    write_cooked_dcp_disc(&temp, 0);
    write_dcp_added_file(&temp);
    assert_dcp_chd_matches_the_staged_disc(&temp);
}

#[test]
fn patch_apply_dcp_cooked_gdi_track_declares_raw_when_the_rebuilt_size_matches() {
    // 147 cooked sectors and 128 raw sectors are both 301056 bytes.
    // The rebuilt track keeps the source size, yet compression must still stage the sheet.
    let temp = setup_temp_dir();
    write_cooked_dcp_disc(&temp, 147 * 2048);
    write_dcp_patch_adding(&temp, &vec![0x5a; 106 * 2048]);
    let rebuilt = temp.child("size-check/x.gdi");
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            temp.child("disc.gdi").path().to_str().expect("path"),
            "--patch",
            temp.child("game.dcp").path().to_str().expect("path"),
            "--no-compress",
            "--output",
            rebuilt.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    assert_eq!(
        fs::metadata(temp.child("size-check/track03.bin").path())
            .expect("rebuilt track")
            .len(),
        147 * 2048,
        "the fixture must rebuild a track as long as the cooked one"
    );
    assert_dcp_chd_matches_the_staged_disc(&temp);
}

/// The source data track bytes for `layout`: `cooked`, `mode2-2336`, `mode2-raw`
/// (MODE2/2352 Form 1), or `mode1-raw`.
fn dcp_source_track(layout: &str) -> Vec<u8> {
    let cooked = build_iso(
        &[IsoFile {
            path: "KEEP.DAT".to_string(),
            data: b"source file".to_vec(),
        }],
        GD_HIGH_DENSITY_START_LBA,
        IsoTimestamp::default(),
    )
    .expect("source ISO");
    let sectors = cooked.len() / USER_DATA_SIZE;
    assert_ne!(
        sectors % 64,
        0,
        "a 2336-byte track must not look 2048-aligned"
    );
    if layout == "cooked" {
        return cooked;
    }
    let subheader = [0, 0, 8, 0, 0, 0, 8, 0];
    cooked
        .chunks_exact(USER_DATA_SIZE)
        .enumerate()
        .flat_map(|(index, user)| {
            let lba = GD_HIGH_DENSITY_START_LBA + index as u32;
            let mode1 = encode_mode1_sector(lba, user.try_into().expect("cooked sector"));
            let mut sector = Vec::new();
            match layout {
                "mode1-raw" => sector.extend_from_slice(&mode1),
                "mode2-2336" => {
                    sector.extend_from_slice(&subheader);
                    sector.extend_from_slice(user);
                    sector.resize(2336, 0);
                }
                "mode2-raw" => {
                    sector.extend_from_slice(&mode1[..15]);
                    sector.push(2);
                    sector.extend_from_slice(&subheader);
                    sector.extend_from_slice(user);
                    sector.resize(2352, 0);
                }
                other => panic!("unknown layout {other}"),
            }
            sector
        })
        .collect()
}

/// The three-track sheet for `disc.<extension>`; a GD-ROM CHD needs tracks 1 to 3.
/// Its data track declares `data_track`, a GDI sector size or a CUE mode.
fn dcp_sheet_text(extension: &str, data_track: &str) -> String {
    if extension == "gdi" {
        return format!(
            "3\n1 0 4 2352 track01.bin 0\n2 8 0 2352 track02.bin 0\n3 45000 4 {data_track} track03.bin 0\n"
        );
    }
    format!(
        concat!(
            "REM SINGLE-DENSITY AREA\nFILE \"track01.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
            "FILE \"track02.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n",
            "REM HIGH-DENSITY AREA\nFILE \"track03.bin\" BINARY\n  TRACK 03 {}\n    INDEX 01 00:00:00\n"
        ),
        data_track
    )
}

/// Applies the DCP twice: once staged beside a sheet, once straight to a CHD.
/// Returns the staged sheet, the staged track length, and the CHD bytes.
fn apply_dcp_to_sheet_case(
    extension: &str,
    layout: &str,
    declared: &str,
) -> (String, u64, Vec<u8>) {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    fs::write(temp.child("track03.bin").path(), dcp_source_track(layout)).expect("data track");
    fs::remove_file(temp.child("disc.gdi").path()).expect("fixture GDI");
    let sheet = format!("disc.{extension}");
    temp.child(&sheet)
        .write_str(&dcp_sheet_text(extension, declared))
        .expect("source sheet");
    write_dcp_added_file(&temp);
    let path = |name: &str| temp.child(name).path().to_str().expect("path").to_string();
    let (input, patch) = (path(&sheet), path("game.dcp"));
    let staged = format!("staged/x.{extension}");
    for (output, flags) in [
        (staged.as_str(), &["--no-compress"][..]),
        ("direct.chd", &[][..]),
    ] {
        let output = path(output);
        let mut args = vec![
            "patch", "apply", "--input", &input, "--patch", &patch, "--output", &output, "--json",
        ];
        args.extend_from_slice(flags);
        command_stdout(&args, 0);
    }
    (
        fs::read_to_string(temp.child(format!("staged/x.{extension}")).path()).expect("sheet"),
        fs::metadata(temp.child("staged/track03.bin").path())
            .expect("staged track")
            .len(),
        fs::read(temp.child("direct.chd").path()).expect("direct CHD"),
    )
}

#[test]
fn patch_apply_dcp_declares_the_raw_track_for_every_source_sector_layout() {
    // The rebuilt track is always raw MODE1/2352, so the sheet must declare it.
    // The CHD must match the raw source's CHD, and raw rows keep their sheet.
    let cases = [
        ("gdi cooked", "gdi", "cooked", "2048", "2352"),
        ("gdi raw", "gdi", "mode1-raw", "2352", "2352"),
        (
            "cue MODE1/2048",
            "cue",
            "cooked",
            "MODE1/2048",
            "MODE1/2352",
        ),
        (
            "cue MODE2/2048",
            "cue",
            "cooked",
            "MODE2/2048",
            "MODE1/2352",
        ),
        (
            "cue MODE2/2336",
            "cue",
            "mode2-2336",
            "MODE2/2336",
            "MODE1/2352",
        ),
        (
            "cue MODE2/2352",
            "cue",
            "mode2-raw",
            "MODE2/2352",
            "MODE1/2352",
        ),
        (
            "cue MODE1/2352",
            "cue",
            "mode1-raw",
            "MODE1/2352",
            "MODE1/2352",
        ),
    ];
    let references: Vec<(&str, Vec<u8>)> = ["gdi", "cue"]
        .into_iter()
        .map(|extension| {
            let (.., chd) = apply_dcp_to_sheet_case(
                extension,
                "mode1-raw",
                if extension == "gdi" {
                    "2352"
                } else {
                    "MODE1/2352"
                },
            );
            (extension, chd)
        })
        .collect();
    for (name, extension, layout, declared, expected) in cases {
        let (sheet, track_len, chd) = apply_dcp_to_sheet_case(extension, layout, declared);
        assert_eq!(
            sheet,
            dcp_sheet_text(extension, expected),
            "{name}: staged sheet"
        );
        assert_eq!(track_len % 2352, 0, "{name}: rebuilt track is raw sectors");
        let reference = &references
            .iter()
            .find(|(kind, _)| *kind == extension)
            .expect("reference")
            .1;
        assert!(
            chd == *reference,
            "{name}: CHD must match the raw MODE1/2352 source"
        );
    }
}

#[test]
fn patch_apply_dcp_dry_run_refuses_the_inputs_the_run_refuses() {
    let temp = setup_temp_dir();
    write_dcp_source_gdi(&temp);
    let path = |name: &str| temp.child(name).path().to_str().unwrap().to_string();
    command_stdout(
        &[
            "compress",
            "--input",
            &path("disc.gdi"),
            "--format",
            "zip",
            "--output",
            &path("disc.zip"),
        ],
        0,
    );
    fs::copy(temp.child("disc.zip").path(), temp.child("mod.dcp").path()).expect("ZIP DCP");
    temp.child("taken.chd")
        .write_str("old")
        .expect("existing output");
    let taken = path("taken");
    // A ZIP made on macOS holds a hidden twin of each file.
    let dcp = fs::read(temp.child("mod.dcp").path()).expect("DCP");
    super::msu1::write_zip(
        temp.child("mod.zip").path(),
        &[("mod.dcp", &dcp), ("__MACOSX/._mod.dcp", b"twin")],
    );
    let out = path("out.bin");
    let track = path("track03.bin");
    let sheet = path("new.gdi");
    let source_tracks = ["track01.bin", "track02.bin", "track03.bin"]
        .map(|name| fs::read(temp.child(name).path()).expect("source track"));
    let plain = ["--no-compress", "-o", &out];
    let cases: [(&str, &[&str], i32, &str); 10] = [
        ("disc.gdi", &["--no-compress"], 1, "requires --output"),
        ("track03.bin", &plain, 1, "requires a disc-sheet"),
        ("disc.zip", &plain, 1, "requires a disc-sheet"),
        ("track03.bin", &["-o", &out], 2, "output extension `.bin`"),
        (
            "disc.gdi",
            &["--no-compress", "-o", &out, "--select", "x"],
            1,
            "--select picks a file",
        ),
        (
            "disc.gdi",
            &["--no-compress", "-o", &out, "--target", "track03.bin"],
            2,
            "ignores --target",
        ),
        (
            "disc.gdi",
            &["--no-compress", "-o", &out, "--expect-in", "crc32=00000000"],
            2,
            "--expect-in",
        ),
        (
            "disc.gdi",
            &["--no-compress", "-o", &track, "--force"],
            1,
            "track03.bin",
        ),
        (
            "disc.gdi",
            &["--no-compress", "-o", &sheet, "--force"],
            1,
            "resolve to the same file",
        ),
        (
            "disc.gdi",
            &["--compress-format", "chd", "-o", &taken],
            1,
            "taken.chd",
        ),
    ];
    for (input, flags, code, message) in cases {
        for (patch, dry_run) in [
            ("mod.dcp", false),
            ("mod.dcp", true),
            ("mod.zip", false),
            ("mod.zip", true),
        ] {
            // `--select` is valid for the archive, and a dry run does not extract it.
            if patch == "mod.zip" && flags.contains(&"--select") {
                continue;
            }
            let mut args = ["patch", "apply"].map(String::from).to_vec();
            args.extend(["-i".to_string(), path(input), "--patch".to_string()]);
            args.push(path(patch));
            args.extend(flags.iter().map(ToString::to_string));
            if dry_run {
                args.push("--dry-run".to_string());
            }
            let result = Command::cargo_bin("rom-weaver")
                .expect("binary")
                .args(&args)
                .output()
                .expect("patch apply");
            let stderr = String::from_utf8_lossy(&result.stderr);
            assert_eq!(result.status.code(), Some(code), "{args:?}: {stderr}");
            assert!(stderr.contains(message), "{args:?}: {stderr}");
        }
    }
    assert!(!temp.child("out.bin").path().exists());
    for (name, source) in ["track01.bin", "track02.bin", "track03.bin"]
        .iter()
        .zip(source_tracks)
    {
        assert_eq!(
            fs::read(temp.child(name).path()).expect("track"),
            source,
            "{name}"
        );
    }
}
