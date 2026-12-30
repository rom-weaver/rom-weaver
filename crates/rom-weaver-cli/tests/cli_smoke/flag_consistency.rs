//! Flag consistency: no flag is silently ignored, and sibling commands spell flags alike. A dry
//! run refuses what the real run refuses.

use super::msu1::write_zip;
use super::shared::*;

/// Replaces `payload[2]` with `0x55`.
const IPS: &[u8] = b"PATCH\x00\x00\x02\x00\x01\x55EOF";
const NOT_AN_ARCHIVE: &str = "--select picks a file inside an archive";

struct Files {
    temp: TempDir,
}

impl Files {
    fn new() -> Self {
        let files = Self {
            temp: setup_temp_dir(),
        };
        files.write("game.bin", b"0123456789abcdef");
        files.write("change.ips", IPS);
        write_zip(
            &files.path("roms.zip"),
            &[
                ("a.bin", b"0123456789abcdef"),
                ("b.bin", b"fedcba9876543210"),
            ],
        );
        write_zip(
            &files.path("patches.zip"),
            &[
                ("one.ips", IPS),
                ("two.ips", b"PATCH\x00\x00\x02\x00\x01\x66EOF"),
            ],
        );
        files
    }

    fn path(&self, name: &str) -> PathBuf {
        self.temp.path().join(name)
    }

    fn write(&self, name: &str, bytes: &[u8]) {
        fs::write(self.path(name), bytes).expect("fixture");
    }

    /// Runs in the fixture folder, so arguments are bare file names.
    fn run(&self, args: &[&str], code: i32) -> std::process::Output {
        Command::cargo_bin("rom-weaver")
            .expect("binary")
            .current_dir(self.temp.path())
            .env("XDG_DATA_HOME", self.path("no-data"))
            .args(args)
            .assert()
            .code(code)
            .get_output()
            .clone()
    }

    fn fails(&self, args: &[&str], code: i32, message: &str) {
        let output = self.run(args, code);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(stderr.contains(message), "{args:?}: {stderr}");
    }
}

fn dry(args: &[&str]) -> Vec<String> {
    args.iter()
        .copied()
        .chain(["--dry-run"])
        .map(str::to_owned)
        .collect()
}

#[test]
fn select_without_an_archive_is_refused_in_the_real_run_and_the_dry_run() {
    let files = Files::new();
    let commands: &[&[&str]] = &[
        &["checksum", "game.bin", "-s", "other.bin"],
        &["probe", "game.bin", "-s", "other.bin"],
        &["identify", "game.bin", "-s", "other.bin"],
        &[
            "header",
            "repair",
            "game.bin",
            "-s",
            "other.bin",
            "-o",
            "out.bin",
        ],
        &[
            "patch",
            "undo",
            "game.bin",
            "--patch",
            "change.ips",
            "-s",
            "x",
            "-o",
            "out.bin",
        ],
        &[
            "patch",
            "validate",
            "game.bin",
            "--patch",
            "change.ips",
            "-s",
            "x",
        ],
        &[
            "patch",
            "apply",
            "game.bin",
            "--no-compress",
            "--patch",
            "change.ips",
            "-s",
            "x",
            "-o",
            "out.bin",
        ],
        // The patch archive has its own selector, so nothing is left for `--select`.
        &[
            "patch",
            "apply",
            "game.bin",
            "--no-compress",
            "--patch",
            "patches.zip",
            "--patch-select",
            "one.ips",
            "-s",
            "x",
            "-o",
            "out.bin",
        ],
    ];
    for args in commands {
        files.fails(args, 1, NOT_AN_ARCHIVE);
        let planned = dry(args);
        let planned = planned.iter().map(String::as_str).collect::<Vec<_>>();
        files.fails(&planned, 1, NOT_AN_ARCHIVE);
        assert!(!files.path("out.bin").exists(), "{args:?}");
    }
    files.fails(
        &["checksum", "roms.zip", "-s", "a.bin", "--no-extract"],
        2,
        "--no-extract opens none",
    );
    files.fails(
        &[
            "patch",
            "undo",
            "game.bin",
            "--patch",
            "change.ips",
            "--patch-select",
            "x",
            "-o",
            "o",
        ],
        1,
        "--patch-select picks a file inside an archive",
    );
}

#[test]
fn select_on_stdin_names_standard_input_not_its_private_copy() {
    for command in ["checksum", "probe", "identify"] {
        let output = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args([command, "-", "--select", "x"])
            .write_stdin(b"0123456789abcdef".to_vec())
            .assert()
            .code(1)
            .get_output()
            .clone();
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(stderr.contains(NOT_AN_ARCHIVE), "{command}: {stderr}");
        assert!(
            stderr.contains("standard input") || stderr.contains("<stdin>"),
            "{command}: {stderr}"
        );
    }
}

#[test]
fn select_is_accepted_when_the_rom_or_one_patch_is_an_archive() {
    let files = Files::new();
    let output = files.run(&["checksum", "roms.zip", "-s", "b.bin", "-a", "crc32"], 0);
    let expected = format!("{:08x}", crc32fast::hash(b"fedcba9876543210"));
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(stdout.contains(&expected), "{stdout}");

    for (input, patch, select, byte) in [
        ("game.bin", "patches.zip", "two.ips", 0x66),
        ("roms.zip", "change.ips", "a.bin", 0x55),
    ] {
        let args = [
            "patch", "apply", input, "--patch", patch, "-s", select, "-o", "out.bin",
        ];
        let run = |extra: &[&str]| {
            let args = [&args[..], &["--no-compress"], extra].concat();
            files.run(&args, 0);
        };
        run(&["--dry-run"]);
        assert!(!files.path("out.bin").exists());
        run(&[]);
        assert_eq!(fs::read(files.path("out.bin")).expect("output")[2], byte);
        fs::remove_file(files.path("out.bin")).expect("remove output");
        files.run(
            &["patch", "validate", input, "--patch", patch, "-s", select],
            0,
        );
    }
}

#[test]
fn convert_uses_the_stdin_name() {
    let files = Files::new();
    let convert = |name: &str, code: i32| {
        Command::cargo_bin("rom-weaver")
            .expect("binary")
            .current_dir(files.temp.path())
            .args(["convert", "-", "--stdin-name", name, "-o", "out.zip"])
            .write_stdin(b"0123456789abcdef".to_vec())
            .assert()
            .code(code)
            .get_output()
            .clone()
    };
    let refused = convert("folder/game.sfc", 2);
    let stderr = String::from_utf8_lossy(&refused.stderr);
    assert!(
        stderr.contains("--stdin-name must be one filename"),
        "{stderr}"
    );
    assert!(!files.path("out.zip").exists());

    convert("My Game.sfc", 0);
    files.run(&["extract", "out.zip", "-o", "unpacked"], 0);
    assert_eq!(
        fs::read(files.path("unpacked/My Game.sfc")).expect("named entry"),
        b"0123456789abcdef"
    );
    // The name belongs to input `-` only.
    files.fails(
        &[
            "convert",
            "game.bin",
            "--stdin-name",
            "x.sfc",
            "-o",
            "other.zip",
        ],
        2,
        "--stdin-name requires input -",
    );
}

#[test]
fn cheat_flags_without_a_cheat_are_usage_errors() {
    let files = Files::new();
    let apply = [
        "patch",
        "apply",
        "game.bin",
        "--patch",
        "change.ips",
        "-o",
        "out.bin",
    ];
    for (flag, value, needed) in [
        ("--code-system", "snes", "--code;"),
        ("--code-kind", "game-genie", "--code;"),
        ("--game", "game_test", "--cheat"),
        ("--cheat-system", "nes", "--cheat;"),
    ] {
        for extra in [&[flag, value][..], &[flag, value, "--dry-run"]] {
            let args = [&apply[..], extra].concat();
            files.fails(&args, 2, flag);
            files.fails(&args, 2, needed);
        }
        assert!(!files.path("out.bin").exists(), "{flag}");
    }
    // `weave` is another name for the same command.
    files.fails(
        &[
            "weave",
            "-i",
            "game.bin",
            "--patch",
            "change.ips",
            "-o",
            "out.bin",
            "--game",
            "x",
        ],
        2,
        "--game",
    );
    files.run(
        &[&apply[..], &["--code-kind", "auto", "--no-compress"]].concat(),
        0,
    );
}

#[test]
fn a_weave_without_cheats_leaves_the_game_flag_unused() {
    let files = Files::new();
    files.run(
        &[
            "weave",
            "create",
            "-i",
            "game.bin",
            "--patch",
            "change.ips",
            "-o",
            "rom-weaver-weave.json",
        ],
        0,
    );
    let apply = [
        "patch",
        "apply",
        "-i",
        "game.bin",
        "--weave",
        "rom-weaver-weave.json",
        "-o",
        "out.bin",
        "--no-compress",
    ];
    let args = [&apply[..], &["--game", "x"]].concat();
    files.fails(&args, 2, "--game picks the game");
    let output = files.run(&[&args[..], &["--json"]].concat(), 2);
    let report = parse_single_json_line(&output.stdout);
    assert_eq!(report["exit_code"], 2);
    assert_eq!(report["error"]["code"], "cli.invalid_arguments");
    assert_eq!(report["error"]["exit_code"], 2);
    assert!(!files.path("out.bin").exists());
    files.run(&apply, 0);
}

#[test]
fn a_weave_given_as_the_input_is_read_before_judging_its_flags() {
    let files = Files::new();
    files.write(
        "rom-weaver-weave.json",
        br#"{"version":1,"rom":{"path":"roms.zip"},"patches":[{"path":"change.ips"}],
        "cheats":[{"id":"snapshot","code":"SXIOPO","codeKind":"game-genie"}]}"#,
    );
    let apply = [
        "patch",
        "apply",
        "rom-weaver-weave.json",
        "--select",
        "a.bin",
        "--cheat-system",
        "nes",
        "--dry-run",
    ];
    files.run(&apply, 0);

    // Without extraction no archive opens, so both runs refuse the pick.
    files.write("plain.sfc", b"rom");
    files.write("change.ips", b"PATCH\x00\x00\x00\x00\x01\xaaEOF");
    files.write(
        "plain.json",
        br#"{"version":1,"rom":{"path":"plain.sfc"},"patches":[{"path":"change.ips"}]}"#,
    );
    let select = ["patch", "apply", "--weave", "plain.json", "plain.sfc"];
    let flags = ["--no-extract", "--select", "*.sfc", "-o", "out.sfc"];
    for extra in [&[][..], &["--dry-run"]] {
        files.fails(&[&select[..], &flags, extra].concat(), 2, "--select");
    }

    // With no weave to read, both runs still refuse the flag.
    let plain = ["patch", "apply", "game.bin", "--cheat-system", "nes"];
    for extra in [&[][..], &["--dry-run"]] {
        files.fails(&[&plain[..], extra].concat(), 2, "--cheat-system names");
    }
}

#[test]
fn a_dry_run_refuses_the_flags_a_run_without_a_weave_refuses() {
    let files = Files::new();
    files.write("game.nes", b"rom");
    files.write("change.ips", b"PATCHEOF");
    let code = ["--code", "SXIOPO"];
    let patch = ["--patch", "change.ips"];
    for (flags, message) in [
        (
            [&code[..], &["--cheat-system", "nes"]].concat(),
            "--cheat-system names",
        ),
        ([&code[..], &["--game", "x"]].concat(), "--game picks"),
        (vec!["--without-cheats"], "only applies to a weave"),
        (vec!["--with", "x"], "only applies to a weave"),
        (
            [&patch[..], &["--without", "x"]].concat(),
            "only applies to a weave",
        ),
        (
            [&patch[..], &["--without-cheats"]].concat(),
            "only applies to a weave",
        ),
    ] {
        let apply = [&["patch", "apply", "game.nes", "-o", "out.nes"][..], &flags].concat();
        for extra in [&[][..], &["--dry-run"]] {
            files.fails(&[&apply[..], extra].concat(), 2, message);
        }
    }
}

#[test]
fn a_dry_run_refuses_the_flags_a_disc_input_refuses() {
    let files = Files::new();
    files.write("track.bin", &[0; 2352]);
    files.write(
        "game.cue",
        b"FILE \"track.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );
    files.write("change.ips", b"PATCHEOF");
    files.write(
        "w.json",
        br#"{"version":1,"patches":[{"path":"change.ips"}]}"#,
    );
    for source in [["--patch", "change.ips"], ["--weave", "w.json"]] {
        let apply = [
            &["patch", "apply", "game.cue", "-o", "out.cue"][..],
            &source,
        ]
        .concat();
        for extra in [&[][..], &["--dry-run"]] {
            files.fails(
                &[&apply[..], &["--repair-checksum"], extra].concat(),
                2,
                "disc patch apply",
            );
            files.fails(
                &[&apply[..], &["--expect-out", "crc32=00000000"], extra].concat(),
                2,
                "cannot be combined with --expect-out",
            );
        }
    }
    assert!(!files.path("out.cue").exists());
}

#[test]
fn a_dry_run_with_a_weave_refuses_code_with_flags_that_move_bytes() {
    let files = Files::new();
    files.write("game.nes", b"rom");
    files.write("change.ips", b"PATCHEOF");
    files.write(
        "w.json",
        br#"{"version":1,"patches":[{"path":"change.ips"}]}"#,
    );
    let apply = [
        "patch", "apply", "game.nes", "--weave", "w.json", "--code", "SXIOPO", "-o", "out.nes",
    ];
    for flags in [
        ["--patch-header", "strip"],
        ["--n64-byte-order", "byte-swapped"],
    ] {
        for extra in [&[][..], &["--dry-run"]] {
            files.fails(
                &[&apply[..], &flags, extra].concat(),
                2,
                "--code cannot be combined with",
            );
        }
    }
    assert!(!files.path("out.nes").exists());
}

#[test]
fn a_dry_run_refuses_a_patch_selection_that_explicit_patches_replace() {
    let files = Files::new();
    files.write("game.nes", b"rom");
    files.write("change.ips", b"PATCHEOF");
    files.write(
        "w.json",
        br#"{"version":1,"patches":[{"path":"change.ips"}]}"#,
    );
    let apply = [
        "patch",
        "apply",
        "game.nes",
        "--weave",
        "w.json",
        "--patch",
        "change.ips",
        "-o",
        "out.nes",
    ];
    for flag in ["--with", "--without"] {
        for extra in [&[][..], &["--dry-run"]] {
            files.fails(
                &[&apply[..], &[flag, "x"], extra].concat(),
                2,
                "selects patches from the weave",
            );
        }
    }
    files.run(&[&apply[..], &["--dry-run"]].concat(), 0);
}

#[test]
fn a_dry_run_reads_a_weave_given_as_the_input_beside_a_code() {
    let files = Files::new();
    let mut rom = b"NES\x1a\x02".to_vec();
    rom.resize(16 + 32 * 1024, 0);
    files.write("game.nes", &rom);
    files.run(&["compress", "game.nes", "-o", "nes.zip"], 0);
    files.write("change.ips", b"PATCH\x00\x00\x20\x00\x01\xaaEOF");
    files.write(
        "rom-weaver-weave.json",
        br#"{"version":1,"rom":{"path":"nes.zip"},"patches":[{"path":"change.ips"}]}"#,
    );
    let apply = [
        "patch",
        "apply",
        "rom-weaver-weave.json",
        "--code",
        "SXIOPO",
        "--select",
        "*.nes",
        "--no-compress",
        "-o",
        "out.nes",
    ];
    files.run(&[&apply[..], &["--dry-run"]].concat(), 0);
    files.run(&apply, 0);
}

#[test]
fn playlist_force_replaces_every_kind_of_output() {
    let files = Files::new();
    files.write("Game (Disc 1).iso", b"disc one");
    files.write("Game (Disc 2).iso", b"disc two");
    let run = |output: &str, extra: &[&str], code: i32| {
        let args = [
            &[
                "playlist",
                "-i",
                "Game (Disc 1).iso",
                "-i",
                "Game (Disc 2).iso",
                "-o",
                output,
            ],
            extra,
        ]
        .concat();
        let result = files.run(&args, code);
        String::from_utf8_lossy(&result.stderr).into_owned()
    };
    let lines = "Game (Disc 1).iso\nGame (Disc 2).iso\n";

    files.write("Game.m3u", b"old playlist");
    for extra in [&[][..], &["--dry-run"]] {
        let refusal = run("Game.m3u", extra, 1);
        assert!(
            refusal.contains("pass --force to overwrite it"),
            "{refusal}"
        );
    }
    run("Game.m3u", &["--force", "--dry-run"], 0);
    assert_eq!(fs::read(files.path("Game.m3u")).unwrap(), b"old playlist");
    run("Game.m3u", &["--force"], 0);
    assert_eq!(fs::read_to_string(files.path("Game.m3u")).unwrap(), lines);

    files.write("Game.zip", b"old archive");
    run("Game.zip", &[], 1);
    assert_eq!(fs::read(files.path("Game.zip")).unwrap(), b"old archive");
    // A run that fails after it accepted the output keeps the old one.
    run("Game.zip", &["--force", "--codec", "bogus"], 2);
    assert_eq!(fs::read(files.path("Game.zip")).unwrap(), b"old archive");
    run("Game.zip", &["--force"], 0);
    files.run(&["extract", "Game.zip", "-o", "unpacked"], 0);
    assert_eq!(
        fs::read(files.path("unpacked/Game (Disc 2).iso")).unwrap(),
        b"disc two"
    );

    fs::create_dir(files.path("roms")).unwrap();
    files.write("roms/Game (Disc 1).iso", b"stale");
    files.write("roms/keep.txt", b"mine");
    run("roms", &[], 1);
    run("roms", &["--force"], 0);
    assert_eq!(
        fs::read(files.path("roms/Game (Disc 1).iso")).unwrap(),
        b"disc one"
    );
    assert_eq!(fs::read(files.path("roms/keep.txt")).unwrap(), b"mine");
    assert_eq!(
        fs::read(files.path("Game (Disc 1).iso")).unwrap(),
        b"disc one"
    );
    let leftovers = fs::read_dir(files.temp.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with(".rw-"))
        .collect::<Vec<_>>();
    assert_eq!(leftovers, Vec::<String>::new());
}

#[test]
fn playlist_force_never_replaces_an_input() {
    let files = Files::new();
    files.write("Game.iso", b"disc");
    files.fails(
        &[
            "playlist", "-i", "Game.iso", "-i", "roms.zip", "-o", "roms.zip", "--force",
        ],
        1,
        "are the same file",
    );
}

#[test]
fn retroarch_playlist_force_replaces_the_playlist() {
    let files = Files::new();
    fs::create_dir(files.path("empty")).unwrap();
    files.write("Games.lpl", b"old");
    let args = [
        "playlist",
        "game.bin",
        "-o",
        "Games.lpl",
        "--allow-unidentified",
        "--database-dir",
        "empty",
    ];
    files.fails(&args, 1, "pass --force to overwrite it");
    assert_eq!(fs::read(files.path("Games.lpl")).unwrap(), b"old");
    files.run(&[&args[..], &["--force"]].concat(), 0);
    let playlist: Value =
        serde_json::from_slice(&fs::read(files.path("Games.lpl")).unwrap()).expect("playlist");
    assert_eq!(playlist["items"][0]["label"], "game");
}

#[test]
fn weave_parse_force_replaces_extracted_files() {
    let files = Files::new();
    let weave = br#"{"version":1,"rom":{"path":"a.bin"},"patches":[{"path":"one.ips"}]}"#;
    write_zip(
        &files.path("pack.zip"),
        &[
            ("rom-weaver-weave.json", weave),
            ("a.bin", b"0123456789abcdef"),
            ("one.ips", IPS),
        ],
    );
    fs::create_dir(files.path("out")).unwrap();
    files.write("out/one.ips", b"old patch");
    let parse = ["weave", "parse", "pack.zip", "-o", "out"];
    files.fails(&parse, 1, "pass --force to overwrite it");
    assert_eq!(fs::read(files.path("out/one.ips")).unwrap(), b"old patch");
    assert!(!files.path("out/a.bin").exists());
    files.run(&[&parse[..], &["--force"]].concat(), 0);
    assert_eq!(fs::read(files.path("out/one.ips")).unwrap(), IPS);
    assert_eq!(
        fs::read(files.path("out/a.bin")).unwrap(),
        b"0123456789abcdef"
    );

    // A folder in the way is not a file to replace.
    fs::remove_file(files.path("out/one.ips")).unwrap();
    fs::create_dir(files.path("out/one.ips")).unwrap();
    files.fails(&[&parse[..], &["--force"]].concat(), 1, "is a directory");
}

#[test]
fn weave_parse_force_never_replaces_the_weave_archive() {
    let files = Files::new();
    let weave = br#"{"version":1,"rom":{"path":"pack.zip"},"patches":[{"path":"one.ips"}]}"#;
    write_zip(
        &files.path("pack.zip"),
        &[
            ("rom-weaver-weave.json", weave),
            ("pack.zip", b"0123456789abcdef"),
            ("one.ips", IPS),
        ],
    );
    let before = fs::read(files.path("pack.zip")).unwrap();
    files.fails(
        &["weave", "parse", "pack.zip", "-o", ".", "--force"],
        1,
        "is the weave archive itself",
    );
    assert_eq!(fs::read(files.path("pack.zip")).unwrap(), before);
}

#[test]
fn patch_commands_accept_the_short_format_flag() {
    let files = Files::new();
    files.run(
        &[
            "patch",
            "apply",
            "game.bin",
            "--patch",
            "change.ips",
            "-f",
            "zip",
            "-o",
            "out.zip",
        ],
        0,
    );
    files.run(&["extract", "out.zip", "-o", "unpacked"], 0);
    let entry = fs::read_dir(files.path("unpacked"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    assert_eq!(fs::read(entry).unwrap(), b"01\x553456789abcdef");
    // `patch undo` checks the format before it reads the patch.
    files.fails(
        &[
            "patch",
            "undo",
            "game.bin",
            "--patch",
            "change.ips",
            "-f",
            "bogus",
            "-o",
            "o",
        ],
        2,
        "requested output format is not registered",
    );
    for command in ["apply", "undo"] {
        let help = files.run(&["patch", command, "--help"], 0);
        let help = String::from_utf8_lossy(&help.stdout);
        assert!(help.contains("-f, --compress-format"), "{command}: {help}");
    }
}

#[test]
fn test_select_has_a_short_flag_and_the_shared_help() {
    let files = Files::new();
    let help = files.run(&["test", "--help"], 0);
    let help = String::from_utf8_lossy(&help.stdout);
    assert!(help.contains("-s, --select"), "{help}");
    assert!(
        help.contains("Pick which file inside the archive to use, by exact name, folder, or glob"),
        "{help}"
    );
    files.run(&["test", "roms.zip", "-s", "a.bin", "--dry-run"], 0);
    files.fails(
        &["test", "game.bin", "-s", "a.bin", "--dry-run"],
        1,
        NOT_AN_ARCHIVE,
    );
}

#[test]
fn checksum_reports_every_file_and_then_fails() {
    let files = Files::new();
    files.write("last.bin", b"fedcba9876543210");
    let args = [
        "checksum",
        "game.bin",
        "missing.bin",
        "last.bin",
        "-a",
        "crc32",
    ];
    let first = crc32fast::hash(b"0123456789abcdef");
    let last = crc32fast::hash(b"fedcba9876543210");
    let output = files.run(&args, 1);
    assert_eq!(
        String::from_utf8_lossy(&output.stdout),
        format!("File   game.bin\nCRC32  {first:08x}\n\nFile   last.bin\nCRC32  {last:08x}\n")
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert_eq!(stderr.matches("error: ").count(), 1, "{stderr}");
    assert!(stderr.contains("error: missing.bin: "), "{stderr}");

    let output = files.run(&[&args[..], &["--json"]].concat(), 1);
    let report = parse_single_json_line(&output.stdout);
    assert_eq!(report["status"], "failed");
    assert_eq!(report["exit_code"], 1);
    let entries = report["details"]["files"].as_array().expect("files");
    assert_eq!(entries.len(), 3);
    assert_eq!(entries[0]["checksums"]["crc32"], format!("{first:08x}"));
    assert_eq!(entries[1]["path"], "missing.bin");
    assert!(entries[1].get("checksums").is_none(), "{report}");
    assert!(
        entries[1]["error"]["message"]
            .as_str()
            .is_some_and(|message| message.contains("missing.bin")),
        "{report}"
    );
    assert_eq!(entries[2]["checksums"]["crc32"], format!("{last:08x}"));
    assert!(
        report["label"]
            .as_str()
            .is_some_and(|label| label.starts_with("1 of 3 files failed: missing.bin: ")),
        "{report}"
    );

    // An option that suits no file is reported once.
    let output = files.run(
        &["checksum", "game.bin", "last.bin", "--expect-in", "size=16"],
        2,
    );
    assert!(output.stdout.is_empty());
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert_eq!(stderr.matches("error: ").count(), 1, "{stderr}");
    assert!(!stderr.contains("game.bin"), "{stderr}");
}

#[test]
fn dry_runs_refuse_what_the_real_run_refuses() {
    let files = Files::new();
    files.write("taken.srm", b"taken");
    let save = ["save", "create", "--game", "super-mario-world"];
    files.run(&[&save[..], &["-o", "game.srm"]].concat(), 0);
    let edit = "slot_1.progress.exits_completed=1";
    let set = [
        "save",
        "set",
        "game.srm",
        edit,
        "--game",
        "super-mario-world",
        "-o",
    ];
    let create_taken = [&save[..], &["-o", "taken.srm"]].concat();
    let set_taken = [&set[..], &["taken.srm"]].concat();
    let set_source = [&set[..], &["game.srm", "--force"]].concat();
    let refused: &[(&[&str], &str)] = &[
        (&["verify", "missing.chd"], "missing.chd"),
        (&["verify", "game.bin"], "is not a CHD file"),
        (
            &["extract", "roms.zip", "--parent", "game.bin", "-o", "out"],
            "--parent applies only to a CHD input",
        ),
        (
            &[
                "extract",
                "roms.zip",
                "--parent",
                "missing.chd",
                "-o",
                "out",
            ],
            "missing.chd",
        ),
        (&create_taken, "refusing to overwrite existing output"),
        (&set_taken, "refusing to overwrite existing output"),
        (&set_source, "must differ from the source"),
    ];
    for (args, message) in refused {
        files.fails(args, 1, message);
        let planned = dry(args);
        let planned = planned.iter().map(String::as_str).collect::<Vec<_>>();
        files.fails(&planned, 1, message);
    }
    files.fails(&["test", "missing.nes", "--dry-run"], 1, "missing.nes");
    for (args, extra) in [(&create_taken, "--force"), (&set_taken, "--force")] {
        files.run(&[&args[..], &[extra, "--dry-run"]].concat(), 0);
    }
    assert_eq!(fs::read(files.path("taken.srm")).unwrap(), b"taken");
}
