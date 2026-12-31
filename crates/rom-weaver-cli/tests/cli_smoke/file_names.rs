//! File names that Windows or an SD card would refuse.

use super::msu1::write_zip;
use super::shared::*;

fn run(args: &[&str], code: i32) -> Value {
    let mut args = args.to_vec();
    args.push("--json");
    run_json_events(&args, code).pop().expect("terminal event")
}

/// Every file under `dir`, relative to it and sorted.
fn files(dir: &Path) -> Vec<String> {
    let mut files = Vec::new();
    let mut folders = vec![dir.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).expect("list") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(dir).expect("under dir");
                files.push(name.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    files.sort();
    files
}

fn sheet(track: &str) -> String {
    format!("FILE \"{track}\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n")
}

fn read(path: PathBuf) -> String {
    fs::read_to_string(path).expect("read")
}

#[test]
fn extract_cleans_names_and_the_sheets_that_use_them() {
    let temp = setup_temp_dir();
    let zip = temp.path().join("in.zip");
    let cue = sheet("Zelda: A?.bin");
    write_zip(
        &zip,
        &[
            ("Disc: 1/Zelda: A?.cue", cue.as_bytes()),
            ("Disc: 1/Zelda: A?.bin", b"track"),
            ("Disc: 1/list.m3u", b"Zelda: A?.cue\n"),
            ("fix [crc32:1a2b3c4d].ips", b"PATCHEOF"),
            ("CON.bin", b"con"),
            ("fine.bin", b"fine"),
            ("X: Y.bin", b"one letter, like a Windows drive"),
        ],
    );
    let out = temp.path().join("out");
    let args = [
        "-i",
        zip.to_str().expect("utf-8"),
        "-o",
        out.to_str().expect("utf-8"),
    ];

    let report = run(
        &[&["extract"][..], &args, &["--checksum", "crc32"]].concat(),
        0,
    );

    assert_eq!(
        files(&out),
        [
            "CON_.bin",
            "Disc - 1/Zelda - A.bin",
            "Disc - 1/Zelda - A.cue",
            "Disc - 1/list.m3u",
            "X - Y.bin",
            "fine.bin",
            "fix [crc32=1a2b3c4d].ips",
        ]
    );
    let folder = out.join("Disc - 1");
    let written = read(folder.join("Zelda - A.cue"));
    assert_eq!(written, sheet("Zelda - A.bin"));
    assert_eq!(read(folder.join("list.m3u")), "Zelda - A.cue\n");
    let warnings = report["details"]["warnings"].to_string();
    assert!(
        warnings.contains("renamed 6 files whose names Windows or an SD card would refuse"),
        "{report}"
    );
    // The reported checksum is of the sheet as written.
    let reported = report["details"]["emitted_files"]
        .as_array()
        .expect("files")
        .iter()
        .find(|file| {
            file["path"]
                .as_str()
                .is_some_and(|path| path.ends_with(".cue"))
        })
        .expect("the sheet")["checksums"]["crc32"]
        .clone();
    let hashed = run(
        &[
            "checksum",
            folder.join("Zelda - A.cue").to_str().expect("utf-8"),
            "-a",
            "crc32",
        ],
        0,
    );
    assert!(
        hashed
            .to_string()
            .contains(reported.as_str().expect("crc32")),
        "{reported} is not in {hashed}"
    );
}

#[test]
fn extract_keeps_two_files_whose_clean_names_are_the_same() {
    let temp = setup_temp_dir();
    let zip = temp.path().join("in.zip");
    let cue = sheet("a*.bin");
    write_zip(
        &zip,
        &[
            ("a?.bin", b"one"),
            ("a*.bin", b"two"),
            ("A.bin", b"three"),
            ("a*.cue", cue.as_bytes()),
        ],
    );
    let out = temp.path().join("out");
    let args = [
        "extract",
        "-i",
        zip.to_str().expect("utf-8"),
        "-o",
        out.to_str().expect("utf-8"),
    ];

    run(&args, 0);

    assert_eq!(files(&out), ["A.bin", "a (2).bin", "a (3).bin", "a.cue"]);
    assert_eq!(read(out.join("a (2).bin")), "one");
    assert_eq!(read(out.join("a.cue")), sheet("a (3).bin"));
    // A second run finds the clean names taken, and a dry run says so too.
    for extra in [&[][..], &["--dry-run"]] {
        let report = run(&[&args[..], extra].concat(), 1);
        assert!(
            report.to_string().contains("already exists")
                || report.to_string().contains("overwrite"),
            "{report}"
        );
    }
}

#[test]
fn a_replacement_character_is_used_one_for_one() {
    let temp = setup_temp_dir();
    let zip = temp.path().join("in.zip");
    write_zip(&zip, &[("Zelda: What?.bin", b"track")]);
    let out = temp.path().join("out");
    let args = [
        "extract",
        "-i",
        zip.to_str().expect("utf-8"),
        "-o",
        out.to_str().expect("utf-8"),
        "--replace-char",
    ];

    for refused in [":", "/", "__", ""] {
        run(&[&args[..], &[refused]].concat(), 2);
        assert!(!out.exists());
    }
    run(&[&args[..], &["_"]].concat(), 0);

    assert_eq!(files(&out), ["Zelda_ What_.bin"]);
}

#[test]
fn names_inside_an_inner_archive_match_the_outer_sheet() {
    let temp = setup_temp_dir();
    let inner = temp.path().join("inner.zip");
    write_zip(&inner, &[("Game: A.bin", b"track")]);
    let zip = temp.path().join("in.zip");
    write_zip(
        &zip,
        &[
            ("Game: A.cue", sheet("Game: A.bin").as_bytes()),
            ("Game: A.zip", &fs::read(&inner).expect("inner")),
        ],
    );
    let out = temp.path().join("out");

    run(
        &[
            "extract",
            "-i",
            zip.to_str().expect("utf-8"),
            "-o",
            out.to_str().expect("utf-8"),
        ],
        0,
    );

    assert_eq!(read(out.join("Game - A.cue")), sheet("Game - A.bin"));
    assert!(
        files(&out).contains(&"Game - A/Game - A.bin".to_string()),
        "{:?}",
        files(&out)
    );
}

/// Only a Unix filesystem can hold an input with such a name.
#[cfg(unix)]
#[test]
fn an_output_named_after_its_input_is_cleaned() {
    let temp = setup_temp_dir();
    let dir = temp.path();
    fs::write(dir.join("Game: A.iso"), build_test_gamecube_iso(4096)).expect("iso");
    let disc = vec![0_u8; 2352 * 20];
    fs::write(dir.join("cd.bin"), &disc).expect("bin");
    let cue = "FILE \"cd.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n";
    fs::write(dir.join("Game: B.cue"), cue).expect("cue");
    let text = |name: &str| dir.join(name).to_str().expect("utf-8").to_string();
    for (input, packed, expected) in [
        ("Game: A.iso", "Game: A?.rvz", &["Game - A.iso"][..]),
        (
            "Game: B.cue",
            "Game: B?.chd",
            &["Game - B.bin", "Game - B.cue"],
        ),
        (
            "Game: B.cue",
            "Game: B.cue",
            &["Game - B.bin", "Game - B.cue"],
        ),
    ] {
        if input != packed {
            run(&["compress", "-i", &text(input), "-o", &text(packed)], 0);
        }
        let out = dir.join("out");
        run(
            &[
                "extract",
                "-i",
                &text(packed),
                "-o",
                out.to_str().expect("utf-8"),
            ],
            0,
        );
        assert_eq!(files(&out), expected, "{packed}");
        if expected.len() == 2 {
            assert!(read(out.join("Game - B.cue")).contains("\"Game - B.bin\""));
        }
        fs::remove_dir_all(&out).expect("remove output");
    }
}

#[test]
fn rename_and_playlist_clean_a_typed_name() {
    let temp = setup_temp_dir();
    let dir = temp.path().join("discs");
    fs::create_dir(&dir).expect("discs");
    let out = temp.path().join("out");
    fs::write(dir.join("d1.bin"), "track").expect("bin");
    fs::write(dir.join("d1.cue"), sheet("d1.bin")).expect("cue");
    let cue = dir.join("d1.cue").to_str().expect("utf-8").to_string();
    let out_text = format!("{}/", out.display());
    let name = ["--name", "Zelda: \"Two\"?"];

    for (command, flags, stem) in [
        ("rename", &["--playlist"][..], "Zelda - Two"),
        ("playlist", &["--rename"], "Zelda - Two"),
        (
            "rename",
            &["--playlist", "--replace-char", "_"],
            "Zelda_ _Two__",
        ),
    ] {
        run(
            &[&[command, "-i", &cue, "-o", &out_text], &name[..], flags].concat(),
            0,
        );

        let disc = format!("{stem} (Disc 1)");
        assert_eq!(
            files(&out),
            [
                format!("{disc}.bin"),
                format!("{disc}.cue"),
                format!("{stem}.m3u")
            ],
            "{command} {flags:?}"
        );
        assert_eq!(
            read(out.join(format!("{disc}.cue"))),
            sheet(&format!("{disc}.bin"))
        );
        assert_eq!(
            read(out.join(format!("{stem}.m3u"))).trim_end(),
            format!("{disc}.cue")
        );
        fs::remove_dir_all(&out).expect("remove output");
    }
}

#[test]
fn an_msu1_pack_gets_a_clean_typed_name() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    fs::create_dir(&pack).expect("pack");
    fs::write(pack.join("Old.msu"), "data").expect("msu");

    run(
        &[
            "rename",
            "-i",
            pack.to_str().expect("utf-8"),
            "--name",
            "Zelda: Two",
        ],
        0,
    );

    assert_eq!(files(&pack), ["Zelda - Two.msu"]);
}

/// Emulators look for the ROM's exact name, so the pack follows it even where Windows would refuse it.
#[cfg(unix)]
#[test]
fn an_msu1_pack_keeps_the_exact_name_of_its_rom() {
    let temp = setup_temp_dir();
    let rom = temp.path().join("Zelda: Two.sfc");
    fs::write(&rom, "rom").expect("rom");
    let msu = temp.path().join("Old.msu");
    fs::write(&msu, "data").expect("msu");

    run(
        &[
            "rename",
            "-i",
            msu.to_str().expect("utf-8"),
            "--rom",
            rom.to_str().expect("utf-8"),
        ],
        0,
    );

    assert_eq!(files(temp.path()), ["Zelda: Two.msu", "Zelda: Two.sfc"]);
}
