use super::shared::*;

use rom_weaver_checksum::StreamingChecksum;
use rom_weaver_checksum::identify_catalog::IdentifySource;
use rom_weaver_checksum::identify_pack_types::{
    PackComponent, PackComponentRole, PackGame, UpstreamSource,
};

/// One database record: the dump's name, its tags, and the files it lists.
struct Dump<'a> {
    name: &'a str,
    tags: &'a [&'a str],
    files: &'a [(&'a str, &'a [u8])],
}

fn cartridge<'a>(name: &'a str, files: &'a [(&'a str, &'a [u8])]) -> Dump<'a> {
    Dump {
        name,
        tags: &[],
        files,
    }
}

fn write_pack(path: &Path, hash_scope: &str, dumps: &[Dump]) {
    let games = dumps
        .iter()
        .map(|dump| PackGame {
            name: dump.name.to_string(),
            platform: "Test System".to_string(),
            source: IdentifySource::Libretro,
            upstream_source: UpstreamSource::Libretro,
            provenance: Vec::new(),
            legacy_variant: false,
            dump_tags: dump.tags.iter().map(|tag| (*tag).to_string()).collect(),
            alternate_names: Vec::new(),
            game_id: None,
            region: None,
            language: None,
            disc_number: None,
            revision: None,
            parent: None,
            components: dump
                .files
                .iter()
                .enumerate()
                .map(|(index, (file_name, bytes))| {
                    let algorithms = ["crc32", "md5", "sha1"].map(str::to_string);
                    let mut hashes = StreamingChecksum::new(&algorithms)
                        .expect("algorithms")
                        .expect("streaming");
                    hashes.update(bytes).expect("update");
                    let mut hashes = hashes.finalize().expect("finalize");
                    PackComponent {
                        role: PackComponentRole::PrimaryPayload,
                        ordinal: index as u32,
                        hash_scope: hash_scope.to_string(),
                        filename: Some((*file_name).to_string()),
                        size: bytes.len() as u64,
                        crc32: hashes.remove("crc32"),
                        md5: hashes.remove("md5"),
                        sha1: hashes.remove("sha1"),
                        sha256: None,
                        required: true,
                        discriminating: true,
                        track: None,
                        session: None,
                    }
                })
                .collect(),
        })
        .collect();
    let pack = rom_weaver_checksum::identify_pack_v1::encode(
        "Test System",
        IdentifySource::Libretro,
        hash_scope,
        &serde_json::json!([]),
        games,
    )
    .expect("pack");
    fs::write(path, pack).expect("write pack");
}

/// Every file under `dir`, relative to it, with its bytes.
fn tree(dir: &Path) -> Vec<(String, Vec<u8>)> {
    let mut files = Vec::new();
    let mut folders = vec![dir.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).expect("list") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(dir).expect("under dir");
                files.push((
                    name.to_string_lossy().replace('\\', "/"),
                    fs::read(&path).expect("read"),
                ));
            }
        }
    }
    files.sort();
    files
}

fn names(dir: &Path) -> Vec<String> {
    tree(dir).into_iter().map(|(name, _)| name).collect()
}

fn write(dir: &Path, name: &str, bytes: &[u8]) {
    let path = dir.join(name);
    fs::create_dir_all(path.parent().expect("parent")).expect("folder");
    fs::write(path, bytes).expect("write");
}

struct Fixture {
    _temp: assert_fs::TempDir,
    roms: PathBuf,
    pack: PathBuf,
}

/// A folder and a pack that knows two good dumps and a bad one.
fn fixture() -> Fixture {
    let temp = setup_temp_dir();
    let roms = temp.path().join("roms");
    fs::create_dir(&roms).expect("roms");
    let pack = temp.path().join("test.pack");
    write_pack(
        &pack,
        "full_file",
        &[
            cartridge("Alpha (USA)", &[("Alpha (USA).nes", b"alpha rom")]),
            cartridge("Beta (Europe)", &[("Beta (Europe).nes", b"beta rom")]),
            Dump {
                name: "Gamma (U) [b1]",
                tags: &["b1"],
                files: &[("Gamma (U) [b1].nes", b"gamma bad rom")],
            },
        ],
    );
    Fixture {
        _temp: temp,
        roms,
        pack,
    }
}

impl Fixture {
    fn audit(&self, extra: &[&str], code: i32) -> Value {
        let mut args = vec![
            "audit",
            self.roms.to_str().expect("utf-8"),
            "--database",
            self.pack.to_str().expect("utf-8"),
        ];
        args.extend(extra);
        args.push("--json");
        run_single_json_event(&args, code)
    }
}

/// `(file name, status, names)` of each audited file.
fn verdicts(json: &Value) -> Vec<(String, String, Vec<String>)> {
    json["details"]["audit"]["files"]
        .as_array()
        .expect("files")
        .iter()
        .map(|file| {
            let path = Path::new(file["path"].as_str().expect("path"));
            (
                path.file_name()
                    .expect("name")
                    .to_string_lossy()
                    .into_owned(),
                file["status"].as_str().expect("status").to_string(),
                file["names"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|name| name.as_str().expect("name").to_string())
                    .collect(),
            )
        })
        .collect()
}

fn verdict(name: &str, status: &str, names: &[&str]) -> (String, String, Vec<String>) {
    (
        name.to_string(),
        status.to_string(),
        names.iter().map(|name| (*name).to_string()).collect(),
    )
}

#[test]
fn audit_reports_and_renames_a_folder() {
    let fixture = fixture();
    let roms = &fixture.roms;
    write(roms, "Alpha (USA).nes", b"alpha rom");
    write(roms, "sub/wrong name.NES", b"beta rom");
    write(roms, "gamma.nes", b"gamma bad rom");
    write(roms, "homebrew.nes", b"nobody knows this");
    write(roms, "readme.txt", b"text");
    let before = tree(roms);

    let json = fixture.audit(&[], 0);

    assert_eq!(json["command"], "audit", "{json}");
    assert_eq!(
        verdicts(&json),
        [
            verdict("Alpha (USA).nes", "matched", &["Alpha (USA)"]),
            verdict("gamma.nes", "bad_dump", &["Gamma (U) [b1]"]),
            verdict("homebrew.nes", "unknown", &[]),
            verdict("wrong name.NES", "matched", &["Beta (Europe)"]),
        ]
    );
    let audit = &json["details"]["audit"];
    for (field, count) in [
        ("matched", 2),
        ("bad_dumps", 1),
        ("ambiguous", 0),
        ("unknown", 1),
    ] {
        assert_eq!(audit[field], count, "{field}: {audit}");
    }
    assert_eq!(audit["skipped"].as_array().expect("skipped").len(), 1);
    assert!(audit.get("renames").is_none(), "{audit}");
    assert_eq!(tree(roms), before);

    let plan = fixture.audit(&["--rename", "--dry-run"], 0);
    let renames = &plan["details"]["audit"]["renames"];
    let expected = serde_json::json!([{
        "from": roms.join("sub").join("wrong name.NES"),
        "to": roms.join("sub").join("Beta (Europe).NES"),
    }]);
    assert_eq!(renames, &expected, "{plan}");
    assert_eq!(plan["details"]["dry_run"], true);
    assert_eq!(tree(roms), before);

    let done = fixture.audit(&["--rename"], 0);

    assert_eq!(done["details"]["audit"]["renames"], expected);
    let mut after = before;
    for (name, _) in &mut after {
        if name == "sub/wrong name.NES" {
            *name = "sub/Beta (Europe).NES".to_string();
        }
    }
    assert_eq!(tree(roms), after);

    let again = fixture.audit(&["--rename"], 0);
    assert_eq!(
        again["details"]["audit"]["renames"],
        serde_json::json!([]),
        "{again}"
    );
}

#[test]
fn audit_rename_stops_and_lists_every_taken_name() {
    let fixture = fixture();
    let roms = &fixture.roms;
    write(roms, "copy 1.nes", b"alpha rom");
    write(roms, "copy 2.nes", b"alpha rom");
    write(roms, "beta.nes", b"beta rom");
    write(roms, "Beta (Europe).nes", b"my own notes");
    write(roms, "other/fine.nes", b"beta rom");
    let before = tree(roms);

    for extra in [vec!["--rename"], vec!["--rename", "--dry-run"]] {
        let json = fixture.audit(&extra, 1);
        let message = json["error"]["message"].as_str().expect("message");
        for part in [
            "nothing was renamed",
            "copy 1.nes",
            "copy 2.nes",
            "Beta (Europe).nes` already exists",
        ] {
            assert!(message.contains(part), "{part}: {message}");
        }
        assert_eq!(json["details"]["audit"]["matched"], 4, "{json}");
        assert_eq!(tree(roms), before);
    }
}

#[test]
fn audit_rename_swaps_names_and_changes_only_letter_case() {
    let fixture = fixture();
    let roms = &fixture.roms;
    write(roms, "Alpha (USA).nes", b"beta rom");
    write(roms, "Beta (Europe).nes", b"alpha rom");
    write(roms, "case/alpha (usa).nes", b"alpha rom");

    fixture.audit(&["--rename"], 0);

    assert_eq!(
        tree(roms),
        [
            ("Alpha (USA).nes", b"alpha rom".to_vec()),
            ("Beta (Europe).nes", b"beta rom".to_vec()),
            ("case/Alpha (USA).nes", b"alpha rom".to_vec()),
        ]
        .map(|(name, bytes)| (name.to_string(), bytes))
    );
}

#[test]
fn audit_names_an_archive_after_the_one_rom_it_holds() {
    let fixture = fixture();
    let roms = &fixture.roms;
    let source = fixture.pack.with_file_name("source");
    write(&source, "a.nes", b"alpha rom");
    write(&source, "b.nes", b"beta rom");
    let zip = |name: &str, files: &[&str]| {
        let output = roms.join(name);
        let mut args = vec!["compress".to_string()];
        for file in files {
            args.extend(["-i".to_string(), source.join(file).display().to_string()]);
        }
        args.extend(["-o".to_string(), output.display().to_string()]);
        args.push("--json".to_string());
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        run_single_json_event(&args, 0);
    };
    zip("one.zip", &["a.nes"]);
    zip("two.zip", &["a.nes", "b.nes"]);

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(
        verdicts(&json),
        [
            verdict("one.zip", "matched", &["Alpha (USA)"]),
            verdict("two.zip", "unknown", &[]),
        ]
    );
    let note = &json["details"]["audit"]["files"][1]["note"];
    assert_eq!(note, "it holds more than one ROM", "{json}");
    assert_eq!(names(roms), ["Alpha (USA).zip", "two.zip"]);
}

const DATA: &[u8] = b"data track";
const AUDIO: &[u8] = b"audio track";

fn cue(first: &str, second: &str) -> String {
    format!(
        "FILE \"{first}\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE \"{second}\" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n"
    )
}

fn write_disc(dir: &Path, stem: &str, audio: &[u8]) {
    write(dir, &format!("{stem}.1.bin"), DATA);
    write(dir, &format!("{stem}.2.bin"), audio);
    let sheet = cue(&format!("{stem}.1.bin"), &format!("{stem}.2.bin"));
    write(dir, &format!("{stem}.cue"), sheet.as_bytes());
}

fn disc_fixture(tracks: &[(&str, &[u8])]) -> Fixture {
    let fixture = fixture();
    write_pack(
        &fixture.pack,
        "track_file",
        &[cartridge("Disc (USA)", tracks)],
    );
    fixture
}

const BOTH_TRACKS: &[(&str, &[u8])] = &[
    ("Disc (USA) (Track 1).bin", DATA),
    ("Disc (USA) (Track 2).bin", AUDIO),
];

#[test]
fn audit_renames_a_disc_with_its_tracks_and_sheet() {
    // The built-in data lists only a disc's data track; an imported Redump pack lists them all.
    for listed in [&BOTH_TRACKS[..1], BOTH_TRACKS] {
        let fixture = disc_fixture(listed);
        let roms = &fixture.roms;
        write_disc(roms, "game", AUDIO);
        write(roms, "game.sbi", b"sbi");

        let json = fixture.audit(&["--rename"], 0);

        let audit = &json["details"]["audit"];
        assert_eq!(audit["matched"], 1, "{json}");
        // The `.sbi` goes with its disc; it is not a ROM of its own.
        assert_eq!(audit["unknown"], 0, "{json}");
        let disc = &audit["files"].as_array().expect("files")[0];
        assert_eq!(disc["tracks"].as_array().expect("tracks").len(), 2);
        assert_eq!(
            names(roms),
            [
                "Disc (USA) (Track 1).bin",
                "Disc (USA) (Track 2).bin",
                "Disc (USA).cue",
                "Disc (USA).sbi",
            ]
        );
        assert_eq!(
            fs::read_to_string(roms.join("Disc (USA).cue")).expect("cue"),
            cue("Disc (USA) (Track 1).bin", "Disc (USA) (Track 2).bin")
        );
    }
}

#[test]
fn audit_does_not_match_a_disc_with_a_wrong_or_missing_track() {
    let fixture = disc_fixture(BOTH_TRACKS);
    let roms = &fixture.roms;
    write_disc(&roms.join("damaged"), "game", b"audio tracK");
    write_disc(&roms.join("lost"), "game", AUDIO);
    fs::remove_file(roms.join("lost/game.2.bin")).expect("remove");
    let before = tree(roms);

    let json = fixture.audit(&["--rename"], 0);

    let files = json["details"]["audit"]["files"].as_array().expect("files");
    assert_eq!(files.len(), 2, "{json}");
    for (file, note) in files
        .iter()
        .zip(["some tracks match `Disc (USA)`", "game.2.bin"])
    {
        assert_eq!(file["status"], "unknown", "{file}");
        assert!(
            file["note"].as_str().expect("note").contains(note),
            "{file}"
        );
    }
    assert_eq!(tree(roms), before);
}

#[test]
fn audit_gives_a_lone_track_its_track_name() {
    let fixture = disc_fixture(BOTH_TRACKS);
    write(&fixture.roms, "a.bin", DATA);
    write(&fixture.roms, "b.bin", AUDIO);

    fixture.audit(&["--rename"], 0);

    assert_eq!(
        names(&fixture.roms),
        ["Disc (USA) (Track 1).bin", "Disc (USA) (Track 2).bin"]
    );
}

#[test]
fn audit_keeps_the_name_when_the_dump_name_is_not_a_safe_file_name() {
    let fixture = fixture();
    let roms = &fixture.roms;
    write_pack(
        &fixture.pack,
        "full_file",
        &[cartridge(
            "Delta: Redux (USA)",
            &[("Delta: Redux (USA).nes", b"delta rom")],
        )],
    );
    write(roms, "d.nes", b"delta rom");

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(names(roms), ["d.nes"], "{json}");
    let warnings = json["warnings"].to_string();
    assert!(warnings.contains("cannot name a file"), "{warnings}");
}

#[test]
fn audit_keeps_names_that_other_files_depend_on() {
    let fixture = disc_fixture(BOTH_TRACKS);
    let roms = &fixture.roms;
    write_disc(&roms.join("shared"), "game", AUDIO);
    let sheet = cue("game.1.bin", "game.2.bin");
    write(roms, "shared/other.cue", sheet.as_bytes());
    // A sheet that is not UTF-8 cannot be read, so its tracks look like loose files.
    write_disc(&roms.join("unread"), "game", AUDIO);
    write(roms, "unread/game.cue", b"FILE \"\x82\xa0.bin\" BINARY\n");
    write(roms, "clone/game.img", DATA);
    write(roms, "clone/game.ccd", b"[CloneCD]");
    let before = tree(roms);

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(tree(roms), before, "{json}");
    let unread = json["details"]["audit"]["files"]
        .as_array()
        .expect("files")
        .iter()
        .find(|file| Path::new(file["path"].as_str().expect("path")).ends_with("unread/game.cue"))
        .expect("the unread sheet");
    let note = unread["note"].as_str().expect("note");
    assert!(note.contains("could not read the disc sheet"), "{note}");
    let warnings = json["warnings"].to_string();
    for reason in [
        "two disc sheets name the same track file",
        "a disc sheet in its folder that cannot be read may name it",
        "it is one file of a set",
    ] {
        assert!(warnings.contains(reason), "{reason}: {warnings}");
    }
}

#[cfg(unix)]
#[test]
fn audit_keeps_the_names_of_links_and_their_targets() {
    let fixture = fixture();
    let roms = &fixture.roms;
    write(roms, "real.nes", b"alpha rom");
    write(roms, "free.nes", b"beta rom");
    std::os::unix::fs::symlink("real.nes", roms.join("link.nes")).expect("link");
    // A link back to the folder MUST NOT be followed.
    std::os::unix::fs::symlink(roms, roms.join("loop")).expect("loop");

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(json["details"]["audit"]["matched"], 3, "{json}");
    assert!(roms.join("real.nes").is_file());
    assert!(roms.join("link.nes").is_symlink());
    assert!(roms.join("Beta (Europe).nes").is_file());
}

#[test]
fn audit_no_recursive_checks_only_the_top_level() {
    let fixture = fixture();
    write(&fixture.roms, "a.nes", b"alpha rom");
    write(&fixture.roms, "sub/b.nes", b"beta rom");

    let json = fixture.audit(&["--no-recursive"], 0);

    assert_eq!(verdicts(&json).len(), 1, "{json}");
}

#[test]
fn audit_needs_a_folder_and_installed_packs() {
    let fixture = fixture();
    write(&fixture.roms, "a.nes", b"alpha rom");
    let folder = fixture.roms.to_str().expect("utf-8");
    let file = fixture.roms.join("a.nes");
    let file = file.to_str().expect("utf-8");
    let missing = fixture.roms.join("missing");
    let missing = missing.to_str().expect("utf-8");
    let empty = fixture.pack.with_file_name("empty");
    fs::create_dir(&empty).expect("empty");
    let empty = empty.to_str().expect("utf-8");

    for (args, message) in [
        (vec!["audit", file], "is not a folder"),
        (vec!["audit", file, "--dry-run"], "is not a folder"),
        (vec!["audit", missing], "does not exist"),
        (vec!["audit", missing, "--dry-run"], "does not exist"),
        (
            vec!["audit", folder, "--system", "nes", "--database-dir", empty],
            "no identify pack is installed for",
        ),
    ] {
        let mut args = args;
        args.push("--json");
        let json = run_single_json_event(&args, 1);
        let text = json["error"]["message"].as_str().expect("message");
        assert!(text.contains(message), "{message}: {text}");
    }
}

#[test]
fn audit_dry_run_without_rename_only_reads() {
    let fixture = fixture();
    let json = fixture.audit(&["--dry-run"], 0);
    assert_eq!(json["details"]["read_only"], true, "{json}");
}

#[test]
fn audit_prints_a_row_for_each_file_and_each_new_name() {
    let fixture = fixture();
    write(&fixture.roms, "a.nes", b"alpha rom");
    write(&fixture.roms, "g.nes", b"gamma bad rom");
    let roms = fixture.roms.to_str().expect("utf-8");
    let pack = fixture.pack.to_str().expect("utf-8");

    let output = command_stdout(
        &["audit", "-i", roms, "-d", pack, "--rename", "--dry-run"],
        0,
    );

    let lines: Vec<String> = String::from_utf8(output)
        .expect("utf-8")
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();
    let path = |name: &str| fixture.roms.join(name).display().to_string();
    assert_eq!(
        lines,
        [
            format!("matched {} Alpha (USA)", path("a.nes")),
            format!("bad dump {} Gamma (U) [b1]", path("g.nes")),
            format!("{} -> {}", path("a.nes"), path("Alpha (USA).nes")),
            "dry run: would rename 1 file(s); nothing written; audited 2: 1 matched, 1 bad dump(s), 0 ambiguous, 0 unknown".to_string(),
        ]
    );
}

#[test]
fn audit_prefers_the_dump_with_the_exact_bytes_to_another_form_of_it() {
    let plain = pseudo_random_bytes(32 * 1024, 7);
    let headered = with_header(&plain);
    for (dumps, expected) in [
        (
            vec![("Plain", plain.as_slice()), ("Headered", &headered)],
            verdict("game.smc", "matched", &["Headered"]),
        ),
        (
            vec![("Plain", plain.as_slice())],
            verdict("game.smc", "matched", &["Plain"]),
        ),
        (
            vec![("One", headered.as_slice()), ("Two", &headered)],
            verdict("game.smc", "ambiguous", &["One", "Two"]),
        ),
    ] {
        let fixture = fixture();
        let files: Vec<[(&str, &[u8]); 1]> = dumps
            .iter()
            .map(|(name, bytes)| [(*name, *bytes)])
            .collect();
        let records: Vec<Dump> = dumps
            .iter()
            .zip(&files)
            .map(|((name, _), files)| cartridge(name, files))
            .collect();
        write_pack(&fixture.pack, "full_file", &records);
        write(&fixture.roms, "game.smc", &headered);

        let json = fixture.audit(&["--rename"], 0);

        assert_eq!(verdicts(&json).first(), Some(&expected), "{json}");
        let is_renamed = expected.1 == "matched";
        assert_eq!(!fixture.roms.join("game.smc").exists(), is_renamed);
    }
}

#[test]
fn audit_names_a_cartridge_with_two_forms_after_its_dump() {
    let fixture = fixture();
    write_pack(
        &fixture.pack,
        "full_file",
        &[cartridge(
            "Alpha (U) [!]",
            &[
                ("Alpha (USA).sfc", b"alpha rom"),
                ("Alpha (U) [!].smc", b"headered alpha rom"),
            ],
        )],
    );
    write(&fixture.roms, "game.sfc", b"alpha rom");

    let json = fixture.audit(&["--rename", "--dry-run"], 0);

    assert_eq!(
        json["details"]["audit"]["renames"],
        serde_json::json!([{
            "from": fixture.roms.join("game.sfc"),
            "to": fixture.roms.join("Alpha (U) [!].sfc"),
        }]),
        "{json}"
    );
}

#[test]
fn audit_checks_every_track_of_a_packed_disc() {
    let data = pseudo_random_bytes(2352 * 16, 3);
    let audio = pseudo_random_bytes(2352 * 8, 4);
    let other = pseudo_random_bytes(2352 * 8, 6);
    let fixture = disc_fixture(&[
        ("Disc (USA) (Track 1).bin", &data),
        ("Disc (USA) (Track 2).bin", &audio),
    ]);
    let compress = |inputs: &[PathBuf], output: &str| {
        let mut args = vec!["compress".to_string()];
        for input in inputs {
            args.extend(["-i".to_string(), input.display().to_string()]);
        }
        let output = fixture.roms.join(output);
        args.extend(["-o".to_string(), output.display().to_string()]);
        args.push("--json".to_string());
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        run_single_json_event(&args, 0);
    };
    for (stem, audio) in [("good", &audio), ("wrong", &other)] {
        let source = fixture.pack.with_file_name(stem);
        write(&source, "1.bin", &data);
        write(&source, "2.bin", audio);
        write(&source, "d.cue", cue("1.bin", "2.bin").as_bytes());
        write(&source, "d.sbi", b"sbi");
        let sheet = source.join("d.cue");
        compress(std::slice::from_ref(&sheet), &format!("{stem}.chd"));
        let files = [
            sheet,
            source.join("1.bin"),
            source.join("2.bin"),
            source.join("d.sbi"),
        ];
        compress(&files, &format!("{stem}.zip"));
    }

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(
        verdicts(&json),
        [
            verdict("good.chd", "matched", &["Disc (USA)"]),
            verdict("good.zip", "matched", &["Disc (USA)"]),
            verdict("wrong.chd", "unknown", &[]),
            verdict("wrong.zip", "unknown", &[]),
        ],
        "{json}"
    );
    assert_eq!(
        names(&fixture.roms),
        ["Disc (USA).chd", "Disc (USA).zip", "wrong.chd", "wrong.zip"]
    );
}

/// A Redump DAT ZIP, which lists a disc's `.cue` beside its tracks.
fn write_redump_zip(path: &Path, game: &str, files: &[(&str, &[u8])]) {
    let roms: String = files
        .iter()
        .map(|(name, bytes)| {
            let algorithms = ["crc32", "md5", "sha1"].map(str::to_string);
            let mut hashes = StreamingChecksum::new(&algorithms)
                .expect("algorithms")
                .expect("streaming");
            hashes.update(bytes).expect("update");
            let hashes = hashes.finalize().expect("finalize");
            format!(
                "<rom name=\"{name}\" size=\"{}\" crc=\"{}\" md5=\"{}\" sha1=\"{}\"/>",
                bytes.len(),
                hashes["crc32"],
                hashes["md5"],
                hashes["sha1"]
            )
        })
        .collect();
    let dat = format!(
        "<?xml version=\"1.0\"?><datafile><header><name>Sony - PlayStation</name></header><game name=\"{game}\">{roms}</game></datafile>"
    );
    super::msu1::write_zip(path, &[("psx.dat", dat.as_bytes())]);
}

#[test]
fn audit_matches_discs_and_lone_tracks_from_a_redump_dat() {
    let fixture = fixture();
    let sheet = cue("Disc (USA) (Track 1).bin", "Disc (USA) (Track 2).bin");
    let archive = fixture.pack.with_file_name("redump.zip");
    write_redump_zip(
        &archive,
        "Disc (USA)",
        &[
            ("Disc (USA).cue", sheet.as_bytes()),
            BOTH_TRACKS[0],
            BOTH_TRACKS[1],
        ],
    );
    let database = fixture.pack.with_file_name("database");
    let database = database.to_str().expect("utf-8");
    run_single_json_event(
        &[
            "database",
            "install",
            "--from",
            archive.to_str().expect("utf-8"),
            "--database-dir",
            database,
            "--json",
        ],
        0,
    );
    let roms = &fixture.roms;
    write_disc(&roms.join("disc"), "game", AUDIO);
    write(roms, "loose/a.bin", DATA);
    write(roms, "loose/b.bin", AUDIO);

    let json = run_single_json_event(
        &[
            "audit",
            roms.to_str().expect("utf-8"),
            "--database-dir",
            database,
            "--system",
            "psx",
            "--rename",
            "--json",
        ],
        0,
    );

    assert_eq!(json["details"]["audit"]["matched"], 3, "{json}");
    assert_eq!(
        names(roms),
        [
            "disc/Disc (USA) (Track 1).bin",
            "disc/Disc (USA) (Track 2).bin",
            "disc/Disc (USA).cue",
            "loose/Disc (USA) (Track 1).bin",
            "loose/Disc (USA) (Track 2).bin",
        ]
    );
}

#[test]
fn audit_reports_the_bad_dump_tags_only() {
    let bad = [
        "b",
        "b1",
        "b10",
        "ba",
        "b1C",
        "b1+C",
        "b1+2C",
        "b corrupt file",
    ];
    let good = [
        "!",
        "a1",
        "o1",
        "h1",
        "BF",
        "basic",
        "budget",
        "bootleg",
        "background blue",
    ];
    let fixture = fixture();
    let tags: Vec<&str> = bad.iter().chain(&good).copied().collect();
    let dumps: Vec<(String, String)> = tags
        .iter()
        .enumerate()
        .map(|(index, tag)| (format!("Game {index:02} [{tag}]"), format!("rom {index}")))
        .collect();
    let files: Vec<[(&str, &[u8]); 1]> = dumps
        .iter()
        .map(|(name, bytes)| [(name.as_str(), bytes.as_bytes())])
        .collect();
    let records: Vec<Dump> = dumps
        .iter()
        .zip(&files)
        .map(|((name, _), files)| cartridge(name, files))
        .collect();
    write_pack(&fixture.pack, "full_file", &records);
    for (index, (_, bytes)) in dumps.iter().enumerate() {
        write(&fixture.roms, &format!("{index:02}.nes"), bytes.as_bytes());
    }

    let json = fixture.audit(&[], 0);

    let statuses: Vec<String> = verdicts(&json)
        .into_iter()
        .map(|(_, status, _)| status)
        .collect();
    let expected: Vec<&str> = std::iter::repeat_n("bad_dump", bad.len())
        .chain(std::iter::repeat_n("matched", good.len()))
        .collect();
    assert_eq!(statuses, expected, "{json}");
}

#[test]
fn audit_rename_keeps_each_files_extension() {
    let fixture = fixture();
    let roms = &fixture.roms;
    // Each is in its own folder, as all of them take one name.
    let cases = [
        ("game.nes", "Alpha (USA).nes"),
        ("game.sfc.zip", "Alpha (USA).zip"),
        ("Game (v1.0).SFC", "Alpha (USA).SFC"),
        ("game.XISO.iso", "Alpha (USA).XISO.iso"),
        ("game", "Alpha (USA)"),
        ("Dr. Mario", "Alpha (USA)"),
        ("Game (v1.1).nes", "Alpha (USA).nes"),
        ("Game part 1.nes", "Alpha (USA).nes"),
        ("Game.32x", "Alpha (USA).32x"),
    ];
    for (index, (name, _)) in cases.iter().enumerate() {
        let path = format!("{index}/{name}");
        write(roms, &path, b"alpha rom");
        if name.ends_with(".zip") {
            super::msu1::write_zip(&roms.join(path), &[("a.nes", b"alpha rom")]);
        }
    }

    let json = fixture.audit(&["--rename"], 0);

    let expected: Vec<String> = cases
        .iter()
        .enumerate()
        .map(|(index, (_, renamed))| format!("{index}/{renamed}"))
        .collect();
    assert_eq!(names(roms), expected, "{json}");
}

#[cfg(unix)]
#[test]
fn audit_warns_about_a_file_it_cannot_inspect() {
    let fixture = fixture();
    std::os::unix::fs::symlink("gone.nes", fixture.roms.join("dangling.nes")).expect("link");

    let json = fixture.audit(&[], 0);

    let warnings = json["warnings"].to_string();
    assert!(warnings.contains("dangling.nes"), "{warnings}");
}

#[cfg(unix)]
#[test]
fn audit_of_a_read_only_folder_does_not_suggest_a_mode() {
    use std::os::unix::fs::PermissionsExt;
    let fixture = fixture();
    let folder = fixture.roms.join("locked");
    write(&folder, "a.nes", b"alpha rom");
    let set_mode = |mode| {
        fs::set_permissions(&folder, fs::Permissions::from_mode(mode)).expect("permissions");
    };
    set_mode(0o555);
    // Root writes to a read-only folder, so there is no refusal to check.
    if fs::write(folder.join("probe"), b"").is_ok() {
        set_mode(0o755);
        return;
    }

    let json = fixture.audit(&["--rename", "--dry-run"], 1);
    set_mode(0o755);

    let text = json.to_string();
    assert!(text.contains("is not writable"), "{text}");
    assert!(!text.contains("--mode"), "{text}");
}

#[test]
fn audit_keeps_the_extension_of_a_compressed_tar() {
    let fixture = fixture();
    let encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    let mut builder = tar::Builder::new(encoder);
    let mut header = tar::Header::new_gnu();
    header.set_size(9);
    header.set_mode(0o644);
    builder
        .append_data(&mut header, "a.nes", &b"alpha rom"[..])
        .expect("entry");
    let archive = builder.into_inner().expect("tar").finish().expect("gzip");
    write(&fixture.roms, "game.tar.gz", &archive);

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(names(&fixture.roms), ["Alpha (USA).tar.gz"], "{json}");
}

#[test]
fn audit_keeps_the_name_of_each_part_of_a_set() {
    let fixture = fixture();
    let roms = &fixture.roms;
    // Each case is one part of a set. A given partner file is what shows the set.
    let cases = [
        ("Game.nes.001", None),
        ("Game.part1.nes", None),
        ("Game.bin", Some("game.mds")),
        ("Game.IMG", Some("game.ccd")),
        ("Game.zip", Some("game.z01")),
    ];
    for (index, (name, partner)) in cases.iter().enumerate() {
        write(roms, &format!("{index}/{name}"), b"alpha rom");
        if name.ends_with(".zip") {
            super::msu1::write_zip(
                &roms.join(format!("{index}/{name}")),
                &[("a.nes", b"alpha rom")],
            );
        }
        if let Some(partner) = partner {
            write(roms, &format!("{index}/{partner}"), b"partner");
        }
    }
    let before = tree(roms);

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(tree(roms), before, "{json}");
    let warnings = json["warnings"].to_string();
    for (name, _) in cases {
        assert!(
            warnings.contains(&format!("{name}` was not renamed: it is one file of a set")),
            "{name}: {json}"
        );
    }
}

#[test]
fn audit_keeps_the_name_of_a_split_wbfs_but_not_of_its_neighbor() {
    let fixture = fixture();
    let roms = &fixture.roms;
    let iso = build_test_gamecube_iso(2048);
    write_pack(
        &fixture.pack,
        "full_file",
        &[cartridge("Alpha (USA)", &[("Alpha (USA).iso", &iso)])],
    );
    let temp = setup_temp_dir();
    let source = temp.child("disc.iso");
    fs::write(source.path(), &iso).expect("iso");
    let wbfs = temp.child("disc.wbfs");
    write_wbfs_fixture_from_iso(source.path(), wbfs.path());
    let wbfs = fs::read(wbfs.path()).expect("wbfs");
    for (name, partner) in [("0", "game.wbf1"), ("1", "other.wbf1")] {
        write(roms, &format!("{name}/Game.wbfs"), &wbfs);
        write(roms, &format!("{name}/{partner}"), b"partner");
    }

    let json = fixture.audit(&["--rename"], 0);

    assert_eq!(
        names(roms),
        [
            "0/Game.wbfs",
            "0/game.wbf1",
            "1/Alpha (USA).wbfs",
            "1/other.wbf1"
        ],
        "{json}"
    );
}

#[test]
fn audit_says_why_a_packed_disc_sheet_cannot_be_read() {
    let fixture = fixture();
    super::msu1::write_zip(
        &fixture.roms.join("disc.zip"),
        &[
            ("d.bin", DATA),
            ("d.cue", b"FILE \"\x82\xa0.bin\" BINARY\n"),
        ],
    );

    let json = fixture.audit(&[], 0);

    let note = json["details"]["audit"]["files"][0]["note"]
        .as_str()
        .expect("note");
    assert!(note.contains("could not read the disc sheet"), "{note}");
}
