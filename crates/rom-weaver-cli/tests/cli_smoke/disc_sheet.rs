//! `extract` on `.cue` and `.gdi` disc sheets: one merged BIN, or one file per track.

use super::shared::*;

const SECTOR: usize = 2352;

/// Distinct bytes per sector and track, so a moved or byte-swapped frame shows.
fn track_bytes(seed: usize, sectors: usize) -> Vec<u8> {
    (0..sectors * SECTOR)
        .map(|index| ((index / 7 + seed * 31) % 251) as u8)
        .collect()
}

fn path_of(temp: &TempDir, name: &str) -> String {
    temp.child(name).path().to_str().expect("path").to_owned()
}

fn write(temp: &TempDir, name: &str, bytes: &[u8]) {
    fs::write(temp.child(name).path(), bytes).expect("fixture");
}

fn read(temp: &TempDir, name: &str) -> Vec<u8> {
    fs::read(temp.child(name).path()).expect(name)
}

/// Stdout and stderr: warnings and errors print to stderr.
fn run(args: &[&str], expected_code: i32) -> String {
    let output = command_output_with_env(args, &[], expected_code);
    String::from_utf8_lossy(&[output.stdout, output.stderr].concat()).into_owned()
}

fn extract(temp: &TempDir, input: &str, output: &str, extra: &[&str]) -> String {
    let input = path_of(temp, input);
    let output = path_of(temp, output);
    let mut args = vec!["extract", "--input", &input, "--output", &output];
    args.extend_from_slice(extra);
    run(&args, 0)
}

#[test]
fn merged_cue_output_matches_the_bin_and_cue_extracted_from_a_chd_of_the_same_disc() {
    let temp = setup_temp_dir();
    write(&temp, "data.bin", &track_bytes(1, 20));
    write(&temp, "audio.bin", &track_bytes(2, 17));
    write(&temp, "motorola.bin", &track_bytes(3, 9));
    write(
        &temp,
        "disc.cue",
        b"FILE \"data.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n\
          FILE \"audio.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:00:05\n\
          FILE \"motorola.bin\" MOTOROLA\n  TRACK 03 AUDIO\n    PREGAP 00:02:00\n    INDEX 01 00:00:00\n",
    );
    command_stdout(
        &[
            "compress",
            "--input",
            &path_of(&temp, "disc.cue"),
            "--format",
            "chd",
            "--output",
            &path_of(&temp, "disc.chd"),
        ],
        0,
    );

    extract(&temp, "disc.chd", "from-chd", &[]);
    extract(&temp, "disc.cue", "merged", &[]);

    assert_eq!(
        read(&temp, "merged/disc.bin"),
        read(&temp, "from-chd/disc.bin")
    );
    assert_eq!(
        read(&temp, "merged/disc.cue"),
        read(&temp, "from-chd/disc.cue")
    );
}

#[test]
fn split_bin_writes_one_file_per_track_and_warns_only_without_index_00() {
    let temp = setup_temp_dir();
    let mut disc = track_bytes(1, 20);
    disc.extend(track_bytes(2, 16));
    write(&temp, "disc.bin", &disc);
    let cue = "FILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n";
    write(
        &temp,
        "disc.cue",
        format!("{cue}    INDEX 00 00:00:20\n    INDEX 01 00:00:22\n").as_bytes(),
    );

    let marked = extract(&temp, "disc.cue", "split", &["--split-bin"]);
    assert!(!marked.contains("warning"), "{marked}");
    assert_eq!(read(&temp, "split/disc (Track 1).bin"), disc[..20 * SECTOR]);
    assert_eq!(read(&temp, "split/disc (Track 2).bin"), disc[20 * SECTOR..]);

    // Merging the split set restores the original BIN.
    extract(&temp, "split/disc.cue", "again", &[]);
    assert_eq!(read(&temp, "again/disc.bin"), disc);

    write(
        &temp,
        "disc.cue",
        format!("{cue}    INDEX 01 00:00:22\n").as_bytes(),
    );
    let unmarked = extract(&temp, "disc.cue", "unmarked", &["--split-bin"]);
    assert!(unmarked.contains("no INDEX 00"), "{unmarked}");
}

/// A GD-ROM with a 442-frame gap after track 1 and the gap before the high-density area.
fn write_gapped_gdi(temp: &TempDir) -> [Vec<u8>; 3] {
    let tracks = [track_bytes(1, 8), track_bytes(2, 12), track_bytes(3, 16)];
    for (index, bytes) in tracks.iter().enumerate() {
        write(temp, &format!("t{}.bin", index + 1), bytes);
    }
    write(
        temp,
        "disc.gdi",
        b"3\n1 0 4 2352 t1.bin 0\n2 450 0 2352 t2.bin 0\n3 45000 4 2352 t3.bin 0\n",
    );
    tracks
}

#[test]
fn merged_gdi_track_checksums_leave_out_the_gaps() {
    let temp = setup_temp_dir();
    write_gapped_gdi(&temp);
    let checksummed = |output: &str, extra: &[&str]| {
        let input = path_of(&temp, "disc.gdi");
        let output = path_of(&temp, output);
        let mut args = vec!["extract", "--input", &input, "--output", &output];
        args.extend_from_slice(&["--checksum", "crc32", "--json"]);
        args.extend_from_slice(extra);
        run_single_json_event(&args, 0)
    };

    let merged = checksummed("merged", &[]);
    let split = checksummed("split", &["--split-bin"]);
    let merged_tracks = &emitted_file_entry(&merged, "disc.bin")["track_checksums"];
    for number in 1..=3 {
        let own = emitted_file_entry(&split, &format!("disc (Track {number}).bin"));
        let row = &merged_tracks[number - 1];
        assert_eq!(row["track_number"], number);
        assert_eq!(row["size_bytes"], own["size_bytes"], "track {number}");
        assert_eq!(row["checksums"], own["checksums"], "track {number}");
    }
}

#[test]
fn split_gd_cue_adds_the_single_density_header_to_legacy_input() {
    let temp = setup_temp_dir();
    write(&temp, "disc.bin", &track_bytes(1, 16));
    write(
        &temp,
        "disc.cue",
        b"FILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n\
          REM HIGH-DENSITY AREA\n  TRACK 02 MODE1/2352\n    INDEX 01 00:00:08\n",
    );
    extract(&temp, "disc.cue", "split", &["--split-bin"]);
    let cue = String::from_utf8(read(&temp, "split/disc.cue")).expect("cue");
    assert!(cue.starts_with("REM SINGLE-DENSITY AREA\n"), "{cue}");
    assert!(cue.contains("REM HIGH-DENSITY AREA\nFILE"), "{cue}");
}

#[test]
fn gd_cue_with_a_byte_order_mark_compresses_and_extracts_as_gd() {
    let temp = setup_temp_dir();
    write(&temp, "disc.bin", &track_bytes(1, 16));
    write(
        &temp,
        "disc.cue",
        "\u{feff}REM HIGH-DENSITY AREA\nFILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    \
         INDEX 01 00:00:00\n"
            .as_bytes(),
    );
    extract(&temp, "disc.cue", "merged", &[]);
    command_stdout(
        &[
            "compress",
            "--input",
            &path_of(&temp, "disc.cue"),
            "--format",
            "chd",
            "--output",
            &path_of(&temp, "disc.chd"),
        ],
        0,
    );
    extract(&temp, "disc.chd", "from-chd", &[]);
    let cue = String::from_utf8(read(&temp, "merged/disc.cue")).expect("cue");
    assert!(cue.starts_with("REM SINGLE-DENSITY AREA\n"), "{cue}");
    // Only a GD-ROM CHD extracts to a GDI.
    let gdi = read(&temp, "from-chd/disc.gdi");
    write(
        &temp,
        "from-chd/disc.gdi",
        &["\u{feff}".as_bytes(), &gdi].concat(),
    );
    command_stdout(
        &[
            "compress",
            "--input",
            &path_of(&temp, "from-chd/disc.gdi"),
            "--format",
            "chd",
            "--output",
            &path_of(&temp, "again.chd"),
        ],
        0,
    );
}

#[test]
fn gdi_merges_to_a_warned_cue_and_splits_to_a_gdi() {
    let temp = setup_temp_dir();
    let tracks = write_gapped_gdi(&temp);

    let merged = extract(&temp, "disc.gdi", "merged", &[]);
    assert!(merged.contains("Dreamcast"), "{merged}");
    // The 442-frame gap after track 1 keeps track 2 at its address. The gap before the
    // high-density area is left to the `REM` line.
    let mut expected = tracks[0].clone();
    expected.resize(450 * SECTOR, 0);
    expected.extend([tracks[1].as_slice(), &tracks[2]].concat());
    assert_eq!(read(&temp, "merged/disc.bin"), expected);
    let cue = String::from_utf8(read(&temp, "merged/disc.cue")).expect("cue");
    assert!(cue.starts_with("REM SINGLE-DENSITY AREA\n"), "{cue}");
    assert!(cue.contains("REM HIGH-DENSITY AREA\n  TRACK 03"), "{cue}");
    assert!(
        cue.contains("TRACK 02 AUDIO\n    INDEX 01 00:06:00"),
        "{cue}"
    );
    assert!(
        cue.contains("TRACK 03 MODE1/2352\n    INDEX 01 00:06:12"),
        "{cue}"
    );

    let split = extract(&temp, "disc.gdi", "split", &["--split-bin"]);
    assert!(!split.contains("warning"), "{split}");
    assert_eq!(
        String::from_utf8(read(&temp, "split/disc.gdi")).expect("gdi"),
        "3\n1 0 4 2352 \"disc (Track 1).bin\" 0\n2 450 0 2352 \"disc (Track 2).bin\" 0\n\
         3 45000 4 2352 \"disc (Track 3).bin\" 0\n"
    );
    assert_eq!(read(&temp, "split/disc (Track 3).bin"), tracks[2]);
}

#[test]
fn disc_sheet_extract_keeps_its_source_tracks_and_names_missing_ones() {
    let temp = setup_temp_dir();
    let disc = track_bytes(1, 8);
    write(&temp, "disc.bin", &disc);
    let cue = "FILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n";
    write(&temp, "disc.cue", cue.as_bytes());
    let source = path_of(&temp, "disc.cue");
    let folder = path_of(&temp, ".");

    let refused = run(
        &[
            "extract", "--input", &source, "--output", &folder, "--select", "disc.bin", "--force",
        ],
        1,
    );
    assert!(refused.contains("over a track"), "{refused}");
    assert_eq!(read(&temp, "disc.bin"), disc);

    fs::remove_file(temp.child("disc.bin").path()).expect("remove track");
    let missing = run(
        &[
            "extract",
            "--input",
            &source,
            "--output",
            &path_of(&temp, "out"),
        ],
        1,
    );
    assert!(
        missing.contains("missing track files") && missing.contains("disc.bin"),
        "{missing}"
    );
    assert!(!temp.child("out").path().exists());
}

#[test]
fn disc_sheet_dry_run_reports_existing_output() {
    let temp = setup_temp_dir();
    write(&temp, "disc.bin", &track_bytes(1, 8));
    let cue = "FILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n";
    write(&temp, "disc.cue", cue.as_bytes());
    let source = path_of(&temp, "disc.cue");
    let out = path_of(&temp, "out");
    extract(&temp, "disc.cue", "out", &[]);

    let refused = run(
        &["extract", "--input", &source, "--output", &out, "--dry-run"],
        1,
    );
    assert!(
        refused.contains("disc.bin") || refused.contains("disc.cue"),
        "{refused}"
    );
}

#[test]
fn disc_sheet_extract_protects_case_variant_track_names() {
    let temp = setup_temp_dir();
    let track = track_bytes(1, 8);
    write(&temp, "track.bin", &track);
    // A second file on a case-sensitive filesystem, the same one elsewhere.
    write(&temp, "TRACK.bin", &track);
    let cue = "FILE \"track.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n\
               FILE \"TRACK.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n";
    write(&temp, "TRACK.cue", cue.as_bytes());

    let refused = run(
        &[
            "extract",
            "--input",
            &path_of(&temp, "TRACK.cue"),
            "--output",
            &path_of(&temp, "."),
            "--select",
            "TRACK.bin",
            "--force",
        ],
        1,
    );
    assert!(refused.contains("over a track"), "{refused}");
    assert_eq!(read(&temp, "TRACK.bin"), track);
}

#[test]
fn merged_gdi_refuses_gaps_larger_than_a_gd_rom() {
    let temp = setup_temp_dir();
    for name in ["t1.bin", "t2.bin", "t3.bin"] {
        write(&temp, name, &track_bytes(1, 4));
    }
    write(
        &temp,
        "disc.gdi",
        b"3\n1 0 4 2352 t1.bin 0\n2 45000 4 2352 t2.bin 0\n3 4000000 4 2352 t3.bin 0\n",
    );

    let refused = run(
        &[
            "extract",
            "--input",
            &path_of(&temp, "disc.gdi"),
            "--output",
            &path_of(&temp, "out"),
        ],
        1,
    );
    assert!(refused.contains("more than a GD-ROM"), "{refused}");
    assert!(!temp.child("out/disc.bin").path().exists());
    assert!(!temp.child("out/disc.cue").path().exists());
}
