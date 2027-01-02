use super::shared::*;

fn write_cue_disc(dir: &Path, stem: &str) {
    fs::write(dir.join(format!("{stem}.bin")), stem.as_bytes()).expect("write bin");
    fs::write(
        dir.join(format!("{stem}.cue")),
        format!("FILE \"{stem}.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n"),
    )
    .expect("write cue");
}

fn playlist_args<'a>(inputs: &'a [&'a str], output: &'a str, extra: &[&'a str]) -> Vec<&'a str> {
    let mut args = vec!["playlist"];
    for input in inputs {
        args.push("--input");
        args.push(input);
    }
    args.extend(["--output", output, "--json"]);
    args.extend(extra);
    args
}

#[test]
fn playlist_orders_discs_given_out_of_order_with_relative_paths() {
    let temp = setup_temp_dir();
    let discs = temp.child("discs");
    fs::create_dir_all(discs.path()).expect("discs dir");
    for stem in ["Game.disc02", "Game.disc10", "Game.disc01"] {
        write_cue_disc(discs.path(), stem);
    }
    let cue = |stem: &str| discs.path().join(format!("{stem}.cue"));
    let (c2, c10, c1) = (cue("Game.disc02"), cue("Game.disc10"), cue("Game.disc01"));
    let out = temp.child("lists/Game.m3u");
    let json = run_single_json_event(
        &playlist_args(
            &[
                c2.to_str().expect("p"),
                c10.to_str().expect("p"),
                // The track file of a given sheet is not a disc of its own.
                discs.path().join("Game.disc01.bin").to_str().expect("p"),
                c1.to_str().expect("p"),
            ],
            out.path().to_str().expect("p"),
            &[],
        ),
        0,
    );
    assert_eq!(json["command"], "playlist");
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read_to_string(out.path()).expect("m3u"),
        "../discs/Game.disc01.cue\n../discs/Game.disc02.cue\n../discs/Game.disc10.cue\n"
    );
}

#[test]
fn playlist_keeps_an_unrelated_disc_with_a_companion_basename() {
    let temp = setup_temp_dir();
    let a = temp.child("a");
    let b = temp.child("b");
    fs::create_dir_all(a.path()).expect("a folder");
    fs::create_dir_all(b.path()).expect("b folder");
    let cue = a.child("Disc1.cue");
    let track = a.child("Track.bin");
    let independent = b.child("Track.bin");
    fs::write(
        cue.path(),
        b"FILE \"Track.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");
    fs::write(track.path(), b"companion").expect("track");
    fs::write(independent.path(), b"independent disc").expect("disc");
    let out = temp.child("Game.m3u");
    run_single_json_event(
        &playlist_args(
            &[
                cue.path().to_str().expect("p"),
                track.path().to_str().expect("p"),
                independent.path().to_str().expect("p"),
            ],
            out.path().to_str().expect("p"),
            &["--no-sort"],
        ),
        0,
    );
    assert_eq!(
        fs::read_to_string(out.path()).expect("m3u"),
        "a/Disc1.cue\nb/Track.bin\n"
    );
}

#[test]
fn playlist_no_sort_keeps_the_given_order() {
    let temp = setup_temp_dir();
    for stem in ["Game (Disc 2)", "Game (Disc 1)"] {
        write_cue_disc(temp.path(), stem);
    }
    let two = temp.path().join("Game (Disc 2).cue");
    let one = temp.path().join("Game (Disc 1).cue");
    let out = temp.child("Game.m3u");
    run_single_json_event(
        &playlist_args(
            &[two.to_str().expect("p"), one.to_str().expect("p")],
            out.path().to_str().expect("p"),
            &["--no-sort"],
        ),
        0,
    );
    assert_eq!(
        fs::read_to_string(out.path()).expect("m3u"),
        "Game (Disc 2).cue\nGame (Disc 1).cue\n"
    );
}

#[test]
fn playlist_zip_holds_playlist_discs_and_their_track_files() {
    let temp = setup_temp_dir();
    for stem in ["Game (Disc 2)", "Game (Disc 1)"] {
        write_cue_disc(temp.path(), stem);
    }
    let two = temp.path().join("Game (Disc 2).cue");
    let one = temp.path().join("Game (Disc 1).cue");
    let out = temp.child("Game.zip");
    run_single_json_event(
        &playlist_args(
            &[two.to_str().expect("p"), one.to_str().expect("p")],
            out.path().to_str().expect("p"),
            &[],
        ),
        0,
    );
    let extracted = temp.child("unzipped");
    command_stdout(
        &[
            "extract",
            "--input",
            out.path().to_str().expect("p"),
            "--output",
            extracted.path().to_str().expect("p"),
            "--json",
        ],
        0,
    );
    assert_eq!(
        fs::read_to_string(extracted.child("Game.m3u").path()).expect("m3u"),
        "Game (Disc 1).cue\nGame (Disc 2).cue\n"
    );
    for name in [
        "Game (Disc 1).cue",
        "Game (Disc 1).bin",
        "Game (Disc 2).cue",
        "Game (Disc 2).bin",
    ] {
        assert!(extracted.child(name).path().is_file(), "{name} in zip");
    }
}

/// The compression method (0 stored, 8 deflated) in a ZIP's first local file header.
fn first_zip_method(zip: &Path) -> u16 {
    let bytes = fs::read(zip).expect("read zip");
    assert_eq!(&bytes[..4], b"PK\x03\x04", "local file header");
    u16::from_le_bytes([bytes[8], bytes[9]])
}

#[test]
fn playlist_zip_codec_picks_how_the_zip_is_compressed() {
    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let cue = cue.to_str().expect("p");
    for (name, extra, method) in [
        ("Default.zip", &[][..], 8),
        ("Stored.zip", &["--codec", "store"][..], 0),
    ] {
        let out = temp.child(name);
        run_single_json_event(
            &playlist_args(&[cue], out.path().to_str().expect("p"), extra),
            0,
        );
        assert_eq!(first_zip_method(out.path()), method, "{name}");
    }
    let unknown = temp.child("Unknown.zip");
    let json = run_single_json_event(
        &playlist_args(
            &[cue],
            unknown.path().to_str().expect("p"),
            &["--codec", "nope"],
        ),
        2,
    );
    assert_eq!(json["status"], "failed", "{json}");
    assert!(!unknown.path().exists());
    let json = run_single_json_event(
        &playlist_args(
            &[cue],
            unknown.path().to_str().expect("p"),
            &["--codec", "nope", "--dry-run"],
        ),
        2,
    );
    assert_eq!(
        json["status"], "failed",
        "a dry run refuses the codec too: {json}"
    );
    let json = run_single_json_event(
        &playlist_args(
            &[cue],
            unknown.path().to_str().expect("p"),
            &["--codec", "store", "--dry-run"],
        ),
        0,
    );
    assert_eq!(json["status"], "succeeded", "{json}");
}

#[test]
fn playlist_refuses_existing_output_and_unknown_extensions() {
    let temp = setup_temp_dir();
    let disc = temp.child("a.chd");
    fs::write(disc.path(), b"chd").expect("disc");
    let existing = temp.child("a.m3u");
    fs::write(existing.path(), b"keep").expect("existing");
    let disc_path = disc.path().to_str().expect("p");
    let json = run_single_json_event(
        &playlist_args(&[disc_path], existing.path().to_str().expect("p"), &[]),
        1,
    );
    assert_eq!(json["status"], "failed");
    assert_eq!(fs::read(existing.path()).expect("kept"), b"keep");
    let bad = temp.child("a.txt");
    let json = run_single_json_event(
        &playlist_args(&[disc_path], bad.path().to_str().expect("p"), &[]),
        2,
    );
    assert_eq!(json["status"], "failed");
    assert!(!bad.path().exists());
}

#[test]
fn playlist_flat_writes_bare_file_names() {
    let temp = setup_temp_dir();
    let discs = temp.child("discs");
    fs::create_dir_all(discs.path()).expect("discs dir");
    for name in ["Game (Disc 2).chd", "Game (Disc 1).chd"] {
        fs::write(discs.path().join(name), b"chd").expect("disc");
    }
    let two = discs.path().join("Game (Disc 2).chd");
    let one = discs.path().join("Game (Disc 1).chd");
    let out = temp.child("elsewhere/Game.m3u");
    run_single_json_event(
        &playlist_args(
            &[two.to_str().expect("p"), one.to_str().expect("p")],
            out.path().to_str().expect("p"),
            &["--flat"],
        ),
        0,
    );
    assert_eq!(
        fs::read_to_string(out.path()).expect("m3u"),
        "Game (Disc 1).chd\nGame (Disc 2).chd\n"
    );
}

#[test]
fn playlist_dry_run_reports_the_playlist_it_would_write() {
    let temp = setup_temp_dir();
    let disc = temp.child("Game (Disc 1).chd");
    fs::write(disc.path(), b"chd").expect("disc");
    let out = temp.child("Game.m3u");
    let json = run_single_json_event(
        &playlist_args(
            &[disc.path().to_str().expect("p")],
            out.path().to_str().expect("p"),
            &["--dry-run"],
        ),
        0,
    );
    assert_eq!(json["details"]["dry_run"], true);
    assert_eq!(json["details"]["read_only"], false);
    assert_eq!(
        json["details"]["writes"],
        serde_json::json!([out.path().to_str().expect("p")])
    );
    assert_eq!(
        json["details"]["playlist"],
        serde_json::json!({
            "entries": ["Game (Disc 1).chd"],
            "discs": [{ "path": disc.path().to_str().expect("p"), "game": "Game" }],
            "file_name": "Game.m3u",
            "text": "Game (Disc 1).chd\n",
            "renames": [],
            "bundle": [],
        })
    );
    assert!(!out.path().exists(), "dry run must not write the playlist");
}

#[test]
fn playlist_m3u_accepts_track_files_outside_the_sheet_folder() {
    let temp = setup_temp_dir();
    let discs = temp.child("discs");
    let bins = temp.child("bins");
    fs::create_dir_all(discs.path()).expect("discs dir");
    fs::create_dir_all(bins.path()).expect("bins dir");
    fs::write(bins.path().join("Game (Disc 1).bin"), b"bin").expect("bin");
    fs::write(
        discs.path().join("Game (Disc 1).cue"),
        "FILE \"../bins/Game (Disc 1).bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");
    let cue = discs.path().join("Game (Disc 1).cue");
    let out = temp.child("up/Game.m3u");
    run_single_json_event(
        &playlist_args(
            &[cue.to_str().expect("p")],
            out.path().to_str().expect("p"),
            &[],
        ),
        0,
    );
    assert_eq!(
        fs::read_to_string(out.path()).expect("m3u"),
        "../discs/Game (Disc 1).cue\n"
    );
    // A ZIP has to hold the track file, so it still refuses one it cannot store.
    let zip = temp.child("up/Game.zip");
    let json = run_single_json_event(
        &playlist_args(
            &[cue.to_str().expect("p")],
            zip.path().to_str().expect("p"),
            &[],
        ),
        1,
    );
    assert_eq!(json["status"], "failed");
}

#[test]
fn playlist_lists_a_ccd_image_once_without_its_data_files() {
    let temp = setup_temp_dir();
    for disc in [1, 2] {
        for extension in ["ccd", "img", "sub"] {
            fs::write(
                temp.path().join(format!("Game (Disc {disc}).{extension}")),
                b"x",
            )
            .expect("image file");
        }
    }
    let inputs: Vec<_> = ["ccd", "img", "sub"]
        .iter()
        .flat_map(|extension| (1..=2).map(move |disc| format!("Game (Disc {disc}).{extension}")))
        .map(|name| temp.path().join(name).to_str().expect("p").to_string())
        .collect();
    let input_refs: Vec<&str> = inputs.iter().map(String::as_str).collect();
    let out = temp.child("Game.m3u");
    run_single_json_event(
        &playlist_args(&input_refs, out.path().to_str().expect("p"), &["--flat"]),
        0,
    );
    assert_eq!(
        fs::read_to_string(out.path()).expect("m3u"),
        "Game (Disc 1).ccd\nGame (Disc 2).ccd\n"
    );
}

#[test]
fn playlist_zip_requires_the_exact_track_name() {
    let temp = setup_temp_dir();
    for (sheet, track) in [("Disc1.cue", "_Track.bin"), ("Disc2.cue", "Track.bin")] {
        fs::write(
            temp.path().join(sheet),
            format!("FILE \"{track}\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n"),
        )
        .expect("cue");
    }
    fs::write(temp.child("Track.bin").path(), b"B").expect("unrelated track");
    let inputs: Vec<String> = ["Disc1.cue", "Disc2.cue", "Track.bin"]
        .iter()
        .map(|name| temp.path().join(name).to_str().unwrap().to_string())
        .collect();
    let refs: Vec<&str> = inputs.iter().map(String::as_str).collect();
    let out = temp.child("Game.zip");
    let event = run_single_json_event(&playlist_args(&refs, out.path().to_str().unwrap(), &[]), 1);
    assert!(event.to_string().contains("_Track.bin"), "{event}");
    assert!(event.to_string().contains("missing"), "{event}");
    assert!(!out.path().exists());
}

#[test]
fn playlist_zip_keeps_exact_underscore_and_unicode_track_bytes() {
    let temp = setup_temp_dir();
    for stem in ["_Track", "Pokémon", "日本語"] {
        write_cue_disc(temp.path(), stem);
    }
    let inputs: Vec<String> = ["_Track", "Pokémon", "日本語"]
        .iter()
        .flat_map(|stem| [format!("{stem}.cue"), format!("{stem}.bin")])
        .map(|name| temp.path().join(name).to_str().unwrap().to_string())
        .collect();
    let refs: Vec<&str> = inputs.iter().map(String::as_str).collect();
    let out = temp.child("Game.zip");
    run_single_json_event(&playlist_args(&refs, out.path().to_str().unwrap(), &[]), 0);
    let extracted = temp.child("unzipped");
    command_stdout(
        &[
            "extract",
            "--input",
            out.path().to_str().unwrap(),
            "--output",
            extracted.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    for stem in ["_Track", "Pokémon", "日本語"] {
        assert_eq!(
            fs::read(extracted.child(format!("{stem}.bin")).path()).unwrap(),
            stem.as_bytes()
        );
    }
    let playlist = fs::read_to_string(extracted.child("Game.m3u").path()).unwrap();
    assert_eq!(playlist.lines().count(), 3);
    for stem in ["_Track", "Pokémon", "日本語"] {
        assert!(playlist.lines().any(|line| line == format!("{stem}.cue")));
    }
}

/// A TOSEC-style GD-ROM disc: every disc's tracks share the names `track01.bin`...
fn write_gdi_disc(dir: &Path, stem: &str) {
    fs::create_dir_all(dir).expect("disc dir");
    fs::write(
        dir.join(format!("{stem}.gdi")),
        "3\n1 0 4 2352 track01.bin 0\n2 450 0 2352 track02.raw 0\n3 45000 4 2352 track03.bin 0\n",
    )
    .expect("gdi");
    for track in ["track01.bin", "track02.raw", "track03.bin"] {
        fs::write(dir.join(track), format!("{stem}/{track}")).expect("track");
    }
}

fn extract_zip(zip: &Path, into: &Path) {
    command_stdout(
        &[
            "extract",
            "--input",
            zip.to_str().expect("p"),
            "--output",
            into.to_str().expect("p"),
            "--no-nested-extract",
            "--json",
        ],
        0,
    );
}

#[test]
fn playlist_zip_disc_folders_keep_same_named_tracks_apart() {
    let temp = setup_temp_dir();
    let stems = ["Game (Disc 1 of 2)[!]", "Game (Disc 2 of 2)[!]"];
    for stem in stems {
        write_gdi_disc(&temp.path().join(stem), stem);
    }
    let gdi = |stem: &str| temp.path().join(stem).join(format!("{stem}.gdi"));
    let (one, two) = (gdi(stems[0]), gdi(stems[1]));
    let flat = temp.child("Flat.zip");
    let event = run_single_json_event(
        &playlist_args(
            &[two.to_str().expect("p"), one.to_str().expect("p")],
            flat.path().to_str().expect("p"),
            &[],
        ),
        1,
    );
    assert!(event.to_string().contains("track01.bin"), "{event}");
    let out = temp.child("Game.zip");
    run_single_json_event(
        &playlist_args(
            &[two.to_str().expect("p"), one.to_str().expect("p")],
            out.path().to_str().expect("p"),
            &["--layout", "disc-folders"],
        ),
        0,
    );
    let unzipped = temp.child("unzipped");
    extract_zip(out.path(), unzipped.path());
    assert_eq!(
        fs::read_to_string(unzipped.child("Game.m3u").path()).expect("m3u"),
        format!("{0}/{0}.gdi\n{1}/{1}.gdi\n", stems[0], stems[1])
    );
    for stem in stems {
        for track in ["track01.bin", "track02.raw", "track03.bin"] {
            assert_eq!(
                fs::read_to_string(unzipped.path().join(stem).join(track)).expect("track"),
                format!("{stem}/{track}")
            );
        }
    }
}

#[test]
fn playlist_folder_output_copies_each_layout_and_never_overwrites() {
    let temp = setup_temp_dir();
    let discs = temp.child("discs");
    fs::create_dir_all(discs.path()).expect("discs dir");
    for stem in ["FF (USA) (Disc 2)", "FF (USA) (Disc 1)"] {
        write_cue_disc(discs.path(), stem);
    }
    let cue = |stem: &str| discs.path().join(format!("{stem}.cue"));
    let (two, one) = (cue("FF (USA) (Disc 2)"), cue("FF (USA) (Disc 1)"));
    let inputs = [two.to_str().expect("p"), one.to_str().expect("p")];
    let lines = "FF (USA) (Disc 1).cue\nFF (USA) (Disc 2).cue\n";
    for (layout, folder) in [("folder", "FF (USA)"), ("m3u-folder", "FF (USA).m3u")] {
        let roms = temp.child(format!("roms-{layout}"));
        let json = run_single_json_event(
            &playlist_args(
                &inputs,
                roms.path().to_str().expect("p"),
                &["--layout", layout, "--mode", "copy"],
            ),
            0,
        );
        assert_eq!(json["status"], "succeeded");
        let game = roms.path().join(folder);
        assert_eq!(
            fs::read_to_string(game.join("FF (USA).m3u")).expect("m3u"),
            lines,
            "{layout}"
        );
        for name in ["FF (USA) (Disc 1).bin", "FF (USA) (Disc 2).cue"] {
            assert_eq!(
                fs::read(game.join(name)).expect("copied"),
                fs::read(discs.path().join(name)).expect("source"),
                "{layout} {name}"
            );
        }
        let again = run_single_json_event(
            &playlist_args(
                &inputs,
                roms.path().to_str().expect("p"),
                &["--layout", layout, "--mode", "copy"],
            ),
            1,
        );
        assert!(
            again.to_string().contains("refusing to overwrite"),
            "{again}"
        );
    }
}

#[test]
fn playlist_rename_names_discs_and_rewrites_their_sheets() {
    let temp = setup_temp_dir();
    fs::write(temp.path().join("b1.bin"), b"track one").expect("bin");
    fs::write(temp.path().join("b2.wav"), b"track two").expect("wav");
    fs::write(
        temp.path().join("first.cue"),
        "FILE b1.bin BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE \"b2.wav\" WAVE\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");
    write_cue_disc(temp.path(), "second");
    let out = temp.child("roms");
    let first = temp.path().join("first.cue");
    let second = temp.path().join("second.cue");
    run_single_json_event(
        &playlist_args(
            &[first.to_str().expect("p"), second.to_str().expect("p")],
            &format!("{}/", out.path().to_str().expect("p")),
            &["--no-sort", "--rename", "--name", "Game", "--mode", "copy"],
        ),
        0,
    );
    assert_eq!(
        fs::read_to_string(out.child("Game.m3u").path()).expect("m3u"),
        "Game (Disc 1).cue\nGame (Disc 2).cue\n"
    );
    assert_eq!(
        fs::read_to_string(out.child("Game (Disc 1).cue").path()).expect("cue"),
        "FILE \"Game (Disc 1) (Track 1).bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE \"Game (Disc 1) (Track 2).wav\" WAVE\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n"
    );
    assert_eq!(
        fs::read(out.child("Game (Disc 1) (Track 2).wav").path()).expect("wav"),
        b"track two"
    );
    assert_eq!(
        fs::read_to_string(out.child("Game (Disc 2).cue").path()).expect("cue"),
        "FILE \"Game (Disc 2).bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n"
    );
    assert_eq!(
        fs::read(out.child("Game (Disc 2).bin").path()).expect("bin"),
        b"second"
    );
    assert_eq!(
        fs::read_to_string(&first).expect("source cue"),
        "FILE b1.bin BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE \"b2.wav\" WAVE\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n",
        "the source sheet is never edited"
    );
}

fn write_sbi(dir: &Path, stem: &str, extension: &str) {
    fs::write(
        dir.join(format!("{stem}.{extension}")),
        format!("libcrypt {stem}"),
    )
    .expect("write sbi");
}

fn sorted_file_names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .expect("read dir")
        .map(|item| {
            item.expect("entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    names.sort();
    names
}

#[test]
fn playlist_zip_takes_an_sbi_input_as_a_companion_not_a_disc() {
    let temp = setup_temp_dir();
    for stem in ["Game (Disc 1)", "Game (Disc 2)"] {
        write_cue_disc(temp.path(), stem);
        write_sbi(temp.path(), stem, "sbi");
    }
    let inputs: Vec<String> = [
        "Game (Disc 1).cue",
        "Game (Disc 1).sbi",
        "Game (Disc 2).sbi",
        "Game (Disc 2).cue",
    ]
    .iter()
    .map(|name| temp.path().join(name).to_str().expect("p").to_string())
    .collect();
    let input_refs: Vec<&str> = inputs.iter().map(String::as_str).collect();
    let out = temp.child("Game.zip");
    run_single_json_event(
        &playlist_args(&input_refs, out.path().to_str().expect("p"), &[]),
        0,
    );
    let extracted = temp.child("unzipped");
    extract_zip(out.path(), extracted.path());
    assert_eq!(
        fs::read_to_string(extracted.child("Game.m3u").path()).expect("m3u"),
        "Game (Disc 1).cue\nGame (Disc 2).cue\n"
    );
    assert_eq!(
        sorted_file_names(extracted.path()),
        [
            "Game (Disc 1).bin",
            "Game (Disc 1).cue",
            "Game (Disc 1).sbi",
            "Game (Disc 2).bin",
            "Game (Disc 2).cue",
            "Game (Disc 2).sbi",
            "Game.m3u",
        ]
    );
}

#[test]
fn playlist_copies_an_sbi_by_its_exact_name_and_skips_discs_without_one() {
    let temp = setup_temp_dir();
    // Dotted version, spaces and Unicode in the stem; an uppercase extension; a disc with no sbi.
    let stems = [
        ("Game v1.2", Some("sbi")),
        ("Pokémon ünï [Disc 2]", Some("sbi")),
        ("Loud (Disc 3)", Some("SBI")),
        ("Bare (Disc 4)", None),
    ];
    let mut inputs = Vec::new();
    for (stem, sbi) in stems {
        write_cue_disc(temp.path(), stem);
        if let Some(extension) = sbi {
            write_sbi(temp.path(), stem, extension);
        }
        inputs.push(temp.path().join(format!("{stem}.cue")));
    }
    let input_refs: Vec<&str> = inputs
        .iter()
        .map(|input| input.to_str().expect("p"))
        .collect();
    let plain = temp.child("plain/");
    run_single_json_event(
        &playlist_args(
            &input_refs,
            plain.path().to_str().expect("p"),
            &["--name", "G", "--mode", "copy"],
        ),
        0,
    );
    let renamed = temp.child("renamed/");
    run_single_json_event(
        &playlist_args(
            &input_refs,
            renamed.path().to_str().expect("p"),
            &["--rename", "--name", "G", "--mode", "copy"],
        ),
        0,
    );
    // A case-insensitive file system (macOS APFS, Windows NTFS) finds `Loud (Disc 3).SBI` by its
    // lowercase probe too, so the copy keeps a lowercase extension there: skip only the
    // uppercase-name expectations.
    let case_insensitive = temp.child("LOUD (DISC 3).CUE").path().exists();
    let upper = if case_insensitive { "sbi" } else { "SBI" };
    let sbi_names = |dir: &Path| -> Vec<String> {
        sorted_file_names(dir)
            .into_iter()
            .filter(|name| name.to_ascii_lowercase().ends_with(".sbi"))
            .map(|name| {
                if case_insensitive {
                    format!("{}.sbi", &name[..name.len() - ".sbi".len()])
                } else {
                    name
                }
            })
            .collect()
    };
    assert_eq!(
        sbi_names(plain.path()),
        [
            "Game v1.2.sbi".to_string(),
            format!("Loud (Disc 3).{upper}"),
            "Pokémon ünï [Disc 2].sbi".to_string(),
        ]
    );
    assert_eq!(
        fs::read(plain.child("Pokémon ünï [Disc 2].sbi").path()).expect("sbi"),
        "libcrypt Pokémon ünï [Disc 2]".as_bytes()
    );
    let renamed_files = sorted_file_names(renamed.path());
    assert_eq!(
        sbi_names(renamed.path()),
        [
            "G (Disc 1).sbi".to_string(),
            "G (Disc 2).sbi".to_string(),
            format!("G (Disc 3).{upper}"),
        ]
    );
    assert_eq!(
        fs::read(renamed.child(format!("G (Disc 3).{upper}")).path()).expect("sbi"),
        b"libcrypt Loud (Disc 3)"
    );
    assert_eq!(
        fs::read_to_string(renamed.child("G.m3u").path()).expect("m3u"),
        "G (Disc 1).cue\nG (Disc 2).cue\nG (Disc 3).cue\nG (Disc 4).cue\n"
    );
    // Numbered discs keep their numbers, so `Game v1.2` takes the free disc 1.
    assert!(
        renamed_files.contains(&"G (Disc 4).cue".to_string())
            && !renamed_files.contains(&"G (Disc 4).sbi".to_string()),
        "a disc without an sbi gets none: {renamed_files:?}"
    );
}

#[test]
fn playlist_m3u_only_output_copies_no_sbi_and_lists_no_sbi_line() {
    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    write_sbi(temp.path(), "Game (Disc 1)", "sbi");
    let cue = temp.path().join("Game (Disc 1).cue");
    let sbi = temp.path().join("Game (Disc 1).sbi");
    let out = temp.child("out/Game.m3u");
    fs::create_dir_all(out.path().parent().expect("parent")).expect("out dir");
    run_single_json_event(
        &playlist_args(
            &[cue.to_str().expect("p"), sbi.to_str().expect("p")],
            out.path().to_str().expect("p"),
            &[],
        ),
        0,
    );
    assert_eq!(
        sorted_file_names(out.path().parent().expect("parent")),
        ["Game.m3u"]
    );
    assert!(
        fs::read_to_string(out.path())
            .expect("m3u")
            .contains("Game (Disc 1).cue\n"),
    );
    assert!(!fs::read_to_string(out.path()).expect("m3u").contains("sbi"));
}

#[test]
fn playlist_without_output_writes_the_game_playlist_beside_the_first_disc() {
    let temp = setup_temp_dir();
    for name in ["Game (USA) (Disc 2).chd", "Game (USA) (Disc 1).chd"] {
        fs::write(temp.path().join(name), b"chd").expect("disc");
    }
    let two = temp.path().join("Game (USA) (Disc 2).chd");
    let one = temp.path().join("Game (USA) (Disc 1).chd");
    let json = run_single_json_event(
        &[
            "playlist",
            "-i",
            two.to_str().expect("p"),
            "-i",
            one.to_str().expect("p"),
            "--json",
        ],
        0,
    );
    assert_eq!(json["status"], "succeeded");
    assert_eq!(
        fs::read_to_string(temp.path().join("Game (USA).m3u")).expect("m3u"),
        "Game (USA) (Disc 1).chd\nGame (USA) (Disc 2).chd\n"
    );
}

#[test]
fn playlist_refuses_copy_options_for_a_lone_m3u() {
    let temp = setup_temp_dir();
    let disc = temp.child("Game (Disc 1).chd");
    fs::write(disc.path(), b"chd").expect("disc");
    let disc_path = disc.path().to_str().expect("p");
    let out = temp.child("Game.m3u");
    for extra in [
        &["--layout", "folder"][..],
        &["--name", "Other"],
        &["--codec", "store"],
        &["--compress"],
    ] {
        let json = run_single_json_event(
            &playlist_args(&[disc_path], out.path().to_str().expect("p"), extra),
            2,
        );
        assert_eq!(json["status"], "failed", "{extra:?}");
    }
    assert!(!out.path().exists());
    let json = run_single_json_event(
        &playlist_args(
            &[disc_path],
            temp.child("roms/").path().to_str().expect("p"),
            &["--name", "a/b"],
        ),
        2,
    );
    assert!(json.to_string().contains("--name"), "{json}");
}

#[test]
fn playlist_dry_run_lists_every_file_a_folder_output_writes() {
    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let roms = temp.child("roms");
    let json = run_single_json_event(
        &playlist_args(
            &[cue.to_str().expect("p")],
            roms.path().to_str().expect("p"),
            &["--layout", "folder", "--dry-run"],
        ),
        0,
    );
    let game = roms.path().join("Game");
    assert_eq!(
        json["details"]["writes"],
        serde_json::json!([
            game.join("Game.m3u").to_str().expect("p"),
            game.join("Game (Disc 1).cue").to_str().expect("p"),
            game.join("Game (Disc 1).bin").to_str().expect("p"),
        ])
    );
    assert!(!roms.path().exists(), "dry run must not write");
}

#[test]
fn playlist_dry_run_refuses_a_folder_output_that_already_holds_a_file() {
    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let roms = temp.child("roms");
    fs::create_dir_all(roms.path().join("Game")).expect("game dir");
    fs::write(roms.path().join("Game/Game.m3u"), "kept\n").expect("m3u");
    let json = run_single_json_event(
        &playlist_args(
            &[cue.to_str().expect("p")],
            roms.path().to_str().expect("p"),
            &["--layout", "folder", "--dry-run"],
        ),
        1,
    );
    assert!(json.to_string().contains("refusing to overwrite"), "{json}");
    assert_eq!(
        fs::read_to_string(roms.path().join("Game/Game.m3u")).expect("m3u"),
        "kept\n"
    );
}

#[test]
fn playlist_copy_refuses_track_names_that_differ_only_by_case() {
    let temp = setup_temp_dir();
    fs::write(temp.path().join("Q.BIN"), b"upper").expect("bin");
    fs::write(temp.path().join("q.bin"), b"lower").expect("bin");
    fs::write(
        temp.path().join("Game.cue"),
        "FILE \"Q.BIN\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE \"q.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");
    let cue = temp.path().join("Game.cue");
    let zip = temp.path().join("Game.zip");
    let json = run_single_json_event(
        &playlist_args(&[cue.to_str().expect("p")], zip.to_str().expect("p"), &[]),
        1,
    );
    assert!(
        json.to_string().contains("names both `Q.BIN` and `q.bin`"),
        "{json}"
    );
    assert!(!zip.exists(), "a refused bundle writes nothing");
    let m3u = temp.path().join("Game.m3u");
    run_single_json_event(
        &playlist_args(&[cue.to_str().expect("p")], m3u.to_str().expect("p"), &[]),
        0,
    );
}

#[test]
fn playlist_refuses_a_file_as_the_output_folder() {
    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let file = temp.path().join("afile");
    fs::write(&file, "not a folder").expect("file");
    let json = run_single_json_event(
        &playlist_args(
            &[cue.to_str().expect("p")],
            &format!("{}/", file.display()),
            &["--dry-run"],
        ),
        1,
    );
    assert!(
        json.to_string()
            .contains("is a file, so it cannot hold the --output folder"),
        "{json}"
    );
}

#[cfg(unix)]
#[test]
fn playlist_failed_copies_name_the_path_and_leave_no_partial_output() {
    use std::os::unix::fs::PermissionsExt;

    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let inputs = [cue.to_str().expect("p")];

    let track = temp.path().join("Game (Disc 1).bin");
    fs::set_permissions(&track, fs::Permissions::from_mode(0o000)).expect("chmod");
    if fs::File::open(&track).is_ok() {
        // Root reads any file, so the copy cannot fail here.
        fs::set_permissions(&track, fs::Permissions::from_mode(0o644)).expect("chmod");
        return;
    }
    let zip = temp.path().join("Game.zip");
    let roms = temp.path().join("roms");
    let zip_result =
        run_single_json_event(&playlist_args(&inputs, zip.to_str().expect("p"), &[]), 1);
    let folder_result =
        run_single_json_event(&playlist_args(&inputs, roms.to_str().expect("p"), &[]), 1);
    fs::set_permissions(&track, fs::Permissions::from_mode(0o644)).expect("chmod");
    assert!(!zip.exists(), "partial ZIP left behind: {zip_result}");
    assert!(
        !roms.exists(),
        "partial folder left behind: {folder_result}"
    );
    for result in [zip_result, folder_result] {
        assert!(result.to_string().contains("Game (Disc 1).bin"), "{result}");
    }
}

#[cfg(unix)]
#[test]
fn playlist_names_a_read_only_output_folder() {
    use std::os::unix::fs::PermissionsExt;

    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let locked = temp.path().join("locked");
    fs::create_dir_all(&locked).expect("dir");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).expect("chmod");
    if fs::write(locked.join("probe"), b"").is_ok() {
        // Root writes anywhere, so the output cannot be refused here.
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("chmod");
        return;
    }
    let results = ["Game.m3u", "Game.zip"].map(|name| {
        run_single_json_event(
            &playlist_args(
                &[cue.to_str().expect("p")],
                locked.join(name).to_str().expect("p"),
                &[],
            ),
            1,
        )
    });
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("chmod");
    for result in results {
        assert!(
            result.to_string().contains(locked.to_str().expect("p")),
            "{result}"
        );
    }
}

#[test]
fn playlist_dry_run_refuses_a_file_where_the_game_folder_goes() {
    let temp = setup_temp_dir();
    let discs = temp.child("discs");
    fs::create_dir_all(discs.path()).expect("discs dir");
    for stem in ["FF (USA) (Disc 1)", "FF (USA) (Disc 2)"] {
        write_cue_disc(discs.path(), stem);
    }
    let cue = |stem: &str| discs.path().join(format!("{stem}.cue"));
    let (one, two) = (cue("FF (USA) (Disc 1)"), cue("FF (USA) (Disc 2)"));
    let inputs = [one.to_str().expect("p"), two.to_str().expect("p")];
    for (layout, blocker) in [("folder", "FF (USA)"), ("m3u-folder", "FF (USA).m3u")] {
        let roms = temp.child(format!("roms-{layout}"));
        fs::create_dir_all(roms.path()).expect("roms dir");
        fs::write(roms.path().join(blocker), "a flat playlist\n").expect("blocker");
        let json = run_single_json_event(
            &playlist_args(
                &inputs,
                roms.path().to_str().expect("p"),
                &["--layout", layout, "--dry-run"],
            ),
            1,
        );
        assert!(
            json.to_string()
                .contains(&format!("{blocker}` is a file, so it cannot hold")),
            "{layout}: {json}"
        );
    }
}

#[test]
fn playlist_refuses_stdout_output() {
    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["playlist", "--input"])
        .arg(&cue)
        .args(["--output", "-", "--json"])
        .current_dir(temp.path())
        .output()
        .expect("run playlist");
    assert_eq!(output.status.code(), Some(2), "{output:?}");
    assert!(
        String::from_utf8_lossy(&output.stdout).contains("playlist cannot write to stdout"),
        "{output:?}"
    );
    assert!(
        !temp.path().join("-").exists(),
        "`-` must not become a folder"
    );
}

/// A one-track CD that `compress` accepts: [`write_cue_disc`] with eight sectors of pseudo-random
/// words. `seed` makes two discs differ. Unlike a short repeating pattern, the words compress to
/// different bytes at each compression level.
fn write_cd_disc(dir: &Path, stem: &str, seed: u32) {
    write_cue_disc(dir, stem);
    const WORDS: [&[u8]; 8] = [
        b"disc ", b"track ", b"sector ", b"weave ", b"rom ", b"patch ", b"game ", b"data ",
    ];
    let mut state = seed;
    let mut track = Vec::with_capacity(8 * 2352);
    while track.len() < 8 * 2352 {
        state = state.wrapping_mul(1_103_515_245).wrapping_add(12_345) & 0x7fff_ffff;
        track.extend_from_slice(WORDS[(state % 8) as usize]);
    }
    track.truncate(8 * 2352);
    fs::write(dir.join(format!("{stem}.bin")), track).expect("write bin");
}

#[test]
fn playlist_compress_writes_the_chd_compress_writes_for_each_disc() {
    let temp = setup_temp_dir();
    let discs = temp.child("discs");
    fs::create_dir_all(discs.path()).expect("discs dir");
    write_cd_disc(discs.path(), "Game (Disc 1)", 1);
    write_cd_disc(discs.path(), "Game (Disc 2)", 2);
    let cue = |number: u8| discs.path().join(format!("Game (Disc {number}).cue"));
    let expected = [1, 2].map(|number| {
        let chd = temp.path().join(format!("compressed {number}.chd"));
        command_stdout(
            &[
                "compress",
                "--input",
                cue(number).to_str().expect("p"),
                "--output",
                chd.to_str().expect("p"),
                "--json",
            ],
            0,
        );
        fs::read(&chd).expect("read chd")
    });
    // A disc that is already a CHD is copied as it is.
    let third = discs.path().join("Game (Disc 3).chd");
    fs::write(&third, &expected[0]).expect("write chd");
    // A LibCrypt `.sbi` stays beside its disc's CHD.
    fs::write(discs.path().join("Game (Disc 1).sbi"), b"libcrypt").expect("write sbi");
    let inputs = [cue(2), third, cue(1)];
    let inputs: Vec<&str> = inputs
        .iter()
        .map(|path| path.to_str().expect("p"))
        .collect();
    for output in ["Game.zip", "roms"] {
        let out = temp.path().join(output);
        run_single_json_event(
            &playlist_args(
                &inputs,
                out.to_str().expect("p"),
                &["--compress", "--threads", "2"],
            ),
            0,
        );
        let folder = if output.ends_with(".zip") {
            let unzipped = temp.path().join("unzipped");
            extract_zip(&out, &unzipped);
            unzipped
        } else {
            out
        };
        assert_eq!(
            sorted_file_names(&folder),
            [
                "Game (Disc 1).chd",
                "Game (Disc 1).sbi",
                "Game (Disc 2).chd",
                "Game (Disc 3).chd",
                "Game.m3u"
            ],
            "{output}"
        );
        assert_eq!(
            fs::read_to_string(folder.join("Game.m3u")).expect("m3u"),
            "Game (Disc 1).chd\nGame (Disc 2).chd\nGame (Disc 3).chd\n",
            "{output}"
        );
        assert_eq!(
            fs::read(folder.join("Game (Disc 1).sbi")).expect("sbi"),
            b"libcrypt",
            "{output}"
        );
        for (name, bytes) in [
            ("Game (Disc 1).chd", &expected[0]),
            ("Game (Disc 2).chd", &expected[1]),
            ("Game (Disc 3).chd", &expected[0]),
        ] {
            assert!(
                fs::read(folder.join(name)).expect(name) == *bytes,
                "{output}: `{name}` differs from the compress output"
            );
        }
        assert!(
            inputs.iter().all(|input| Path::new(input).exists()),
            "{output}: --compress leaves the originals"
        );
    }
}

#[test]
fn playlist_compress_writes_the_rvz_compress_writes_for_each_gamecube_disc() {
    let temp = setup_temp_dir();
    let discs = temp.child("discs");
    fs::create_dir_all(discs.path()).expect("discs dir");
    // Whole 2048-byte sectors, so `compress` could also store each disc as a DVD CHD.
    let mut iso = build_test_gamecube_iso(0x8000 - 0x440);
    let iso_path = |number: u8| discs.path().join(format!("Game (Disc {number}).iso"));
    for number in [1, 2] {
        iso[0x440] = number;
        fs::write(iso_path(number), &iso).expect("write iso");
    }
    let expected = [1, 2].map(|number| {
        let rvz = temp.path().join(format!("compressed {number}.rvz"));
        command_stdout(
            &[
                "compress",
                "--input",
                iso_path(number).to_str().expect("p"),
                "--output",
                rvz.to_str().expect("p"),
                "--json",
            ],
            0,
        );
        fs::read(&rvz).expect("read rvz")
    });
    // A disc already in RVZ is copied as it is, not compressed again.
    let third = discs.path().join("Game (Disc 3).rvz");
    command_stdout(
        &[
            "compress",
            "--input",
            iso_path(1).to_str().expect("p"),
            "--output",
            third.to_str().expect("p"),
            "--level",
            "min",
            "--json",
        ],
        0,
    );
    let third_bytes = fs::read(&third).expect("read rvz");
    assert!(
        third_bytes != expected[0],
        "a min-level RVZ must differ from the default one"
    );
    let inputs = [iso_path(2), third, iso_path(1)];
    let inputs: Vec<&str> = inputs
        .iter()
        .map(|path| path.to_str().expect("p"))
        .collect();
    for output in ["Game.zip", "roms"] {
        let out = temp.path().join(output);
        run_single_json_event(
            &playlist_args(&inputs, out.to_str().expect("p"), &["--compress"]),
            0,
        );
        let folder = if output.ends_with(".zip") {
            let unzipped = temp.path().join("unzipped");
            extract_zip(&out, &unzipped);
            unzipped
        } else {
            out
        };
        assert_eq!(
            fs::read_to_string(folder.join("Game.m3u")).expect("m3u"),
            "Game (Disc 1).rvz\nGame (Disc 2).rvz\nGame (Disc 3).rvz\n",
            "{output}"
        );
        for (name, bytes) in [
            ("Game (Disc 1).rvz", &expected[0]),
            ("Game (Disc 2).rvz", &expected[1]),
            ("Game (Disc 3).rvz", &third_bytes),
        ] {
            assert!(
                fs::read(folder.join(name)).expect(name) == *bytes,
                "{output}: `{name}` differs from the compress output"
            );
        }
    }
}

#[test]
fn playlist_compress_refuses_a_disc_compress_stores_as_raw_data_before_writing() {
    let temp = setup_temp_dir();
    write_cd_disc(temp.path(), "Game (Disc 1)", 1);
    let cue = temp.path().join("Game (Disc 1).cue");
    let pbp = temp.path().join("Game (Disc 2).pbp");
    fs::write(&pbp, b"PBP").expect("write pbp");
    let inputs = [&cue, &pbp].map(|path| path.to_str().expect("p"));
    let zip = temp.path().join("Game.zip");
    for extra in [&["--compress", "--dry-run"][..], &["--compress"]] {
        let json =
            run_single_json_event(&playlist_args(&inputs, zip.to_str().expect("p"), extra), 1);
        assert!(
            json.to_string()
                .contains("--compress cannot compress `Game (Disc 2).pbp` to CHD"),
            "{extra:?}: {json}"
        );
    }
    assert!(!zip.exists(), "a refused run wrote the ZIP");
}

#[cfg(unix)]
#[test]
fn playlist_compress_names_an_unreadable_track_before_writing() {
    use std::os::unix::fs::PermissionsExt;

    let temp = setup_temp_dir();
    write_cd_disc(temp.path(), "Game (Disc 1)", 1);
    write_cd_disc(temp.path(), "Game (Disc 2)", 2);
    let cues =
        ["Game (Disc 1)", "Game (Disc 2)"].map(|stem| temp.path().join(format!("{stem}.cue")));
    let inputs = cues.each_ref().map(|cue| cue.to_str().expect("p"));
    let track = temp.path().join("Game (Disc 2).bin");
    fs::set_permissions(&track, fs::Permissions::from_mode(0o000)).expect("chmod");
    if fs::File::open(&track).is_ok() {
        // Root reads any file, so the compression cannot fail here.
        fs::set_permissions(&track, fs::Permissions::from_mode(0o644)).expect("chmod");
        return;
    }
    let zip = temp.path().join("Game.zip");
    let roms = temp.path().join("roms");
    let results = [&zip, &roms].map(|out| {
        run_single_json_event(
            &playlist_args(&inputs, out.to_str().expect("p"), &["--compress"]),
            1,
        )
    });
    fs::set_permissions(&track, fs::Permissions::from_mode(0o644)).expect("chmod");
    assert!(
        !zip.exists() && !roms.exists(),
        "partial output left behind"
    );
    for result in results {
        assert!(result.to_string().contains("Game (Disc 2).bin"), "{result}");
    }
}

#[cfg(unix)]
#[test]
fn a_playlist_folder_needs_no_write_access_beside_it() {
    use std::os::unix::fs::PermissionsExt;

    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let locked = temp.path().join("locked");
    let output = locked.join("roms");
    fs::create_dir_all(&output).expect("dir");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).expect("chmod");
    let result = run_single_json_event(
        &playlist_args(
            &[cue.to_str().expect("p")],
            output.to_str().expect("p"),
            &[],
        ),
        0,
    );
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("chmod");
    assert_eq!(result["status"], "succeeded", "{result}");
    assert!(fs::read_dir(&output).expect("output").count() > 0);
}

#[cfg(unix)]
#[test]
fn a_playlist_or_zip_is_refused_for_its_folder_before_any_write() {
    use std::os::unix::fs::PermissionsExt;

    let temp = setup_temp_dir();
    write_cue_disc(temp.path(), "Game (Disc 1)");
    let cue = temp.path().join("Game (Disc 1).cue");
    let locked = temp.path().join("locked");
    fs::create_dir_all(&locked).expect("dir");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).expect("chmod");
    // Root writes anywhere, so the output cannot be refused then.
    let writable = fs::write(locked.join("probe"), b"").is_ok();
    let labels = ["Game.m3u", "Game.zip"].map(|name| {
        if writable {
            return String::new();
        }
        let output = locked.join(name);
        let cue = cue.to_str().expect("p");
        let report =
            run_single_json_event(&playlist_args(&[cue], output.to_str().expect("p"), &[]), 1);
        report["label"].to_string()
    });
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("chmod");
    if !writable {
        let refused = format!("cannot write to `{}`", locked.display());
        for label in labels {
            assert!(label.contains(&refused), "{label}");
        }
    }
}
