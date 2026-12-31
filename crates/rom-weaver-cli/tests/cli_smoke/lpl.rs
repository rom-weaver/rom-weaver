use super::identify::identify_pack_with_entries;
use super::shared::*;

fn path_str(path: &Path) -> &str {
    path.to_str().expect("utf-8 path")
}

/// Five-byte games.
/// The test pack's records are five bytes long, and the pack names `hello` and `world`.
struct Games {
    temp: TempDir,
    pack: PathBuf,
    /// An empty folder for `--database-dir`, so a run never reads the user's installed packs.
    no_installed_packs: PathBuf,
}

impl Games {
    fn new() -> Self {
        let temp = setup_temp_dir();
        let roms = temp.path().join("roms");
        fs::create_dir_all(&roms).expect("rom folder");
        fs::write(roms.join("hello.bin"), b"hello").expect("hello rom");
        fs::write(roms.join("world.bin"), b"world").expect("world rom");
        fs::write(roms.join("homebrew.bin"), b"homeb").expect("homebrew rom");
        let pack = temp.path().join("test.pack");
        fs::write(
            &pack,
            identify_pack_with_entries(&[
                (
                    crc32fast::hash(b"hello").to_be_bytes(),
                    "Hello World (Test) [!]",
                ),
                (
                    crc32fast::hash(b"world").to_be_bytes(),
                    "World Tour (Europe)",
                ),
            ]),
        )
        .expect("identify pack");
        let no_installed_packs = temp.path().join("no-installed-packs");
        fs::create_dir_all(&no_installed_packs).expect("empty database dir");
        Self {
            temp,
            pack,
            no_installed_packs,
        }
    }

    fn rom(&self, name: &str) -> PathBuf {
        self.temp.path().join("roms").join(name)
    }

    fn output(&self, name: &str) -> PathBuf {
        self.temp.path().join(name)
    }

    /// A ZIP of `hello.bin` and `world.bin`: Identify cannot pick one, so it names neither.
    fn two_game_zip(&self) -> PathBuf {
        let zip = self.rom("two games.zip");
        command_stdout(
            &[
                "compress",
                path_str(&self.rom("hello.bin")),
                path_str(&self.rom("world.bin")),
                "-o",
                path_str(&zip),
            ],
            0,
        );
        zip
    }

    /// `playlist` with `args`, searching only the test pack.
    fn args<'a>(&'a self, args: &[&'a str]) -> Vec<&'a str> {
        self.spelled(&["playlist"], args)
    }

    /// `command` with `args`, searching only the test pack.
    fn spelled<'a>(&'a self, command: &[&'a str], args: &[&'a str]) -> Vec<&'a str> {
        let mut all = command.to_vec();
        all.extend_from_slice(args);
        all.extend([
            "--database",
            path_str(&self.pack),
            "--database-dir",
            path_str(&self.no_installed_packs),
            "--json",
        ]);
        all
    }
}

#[test]
fn tools_lpl_lists_each_game_under_its_identified_name() {
    let games = Games::new();
    let output = games.output("Test System.lpl");
    let world = games.rom("world.bin");
    let hello = games.rom("hello.bin");

    // `world.bin` comes first as a positional file; `-i` and positional files keep their order.
    let json = run_single_json_event(
        &games.args(&[
            path_str(&world),
            "-i",
            path_str(&hello),
            "-o",
            path_str(&output),
            "--path-prefix",
            "/storage/roms/test",
        ]),
        0,
    );

    assert_eq!(json["command"], "playlist", "{json}");
    assert_eq!(json["status"], "succeeded", "{json}");
    assert_eq!(
        json["details"]["emitted_files"][0]["path"],
        expected_event_path(&output),
        "{json}"
    );
    assert_eq!(
        fs::read_to_string(&output).expect("playlist"),
        r#"{
  "version": "1.5",
  "default_core_path": "",
  "default_core_name": "",
  "label_display_mode": 0,
  "right_thumbnail_mode": 0,
  "left_thumbnail_mode": 0,
  "thumbnail_match_mode": 0,
  "sort_mode": 0,
  "items": [
    {
      "path": "/storage/roms/test/world.bin",
      "label": "World Tour (Europe)",
      "core_path": "DETECT",
      "core_name": "DETECT",
      "crc32": "3A771143|crc",
      "db_name": "Test System.lpl"
    },
    {
      "path": "/storage/roms/test/hello.bin",
      "label": "Hello World (Test) [!]",
      "core_path": "DETECT",
      "core_name": "DETECT",
      "crc32": "3610A686|crc",
      "db_name": "Test System.lpl"
    }
  ]
}
"#
    );
}

#[test]
fn tools_lpl_defaults_each_path_to_the_file_here_and_takes_a_database_name() {
    let games = Games::new();
    let output = games.output("snes.lpl");
    let hello = games.rom("hello.bin");

    run_single_json_event(
        &games.args(&[
            "-i",
            path_str(&hello),
            "-o",
            path_str(&output),
            "--db-name",
            "Nintendo - Super Nintendo Entertainment System",
        ]),
        0,
    );

    let playlist: Value =
        serde_json::from_str(&fs::read_to_string(&output).expect("playlist")).expect("json");
    let item = &playlist["items"][0];
    let expected_path = hello.canonicalize().expect("rom path");
    assert_eq!(
        Path::new(item["path"].as_str().expect("path"))
            .canonicalize()
            .expect("listed path"),
        expected_path
    );
    assert!(Path::new(item["path"].as_str().expect("path")).is_absolute());
    assert_eq!(
        item["db_name"],
        "Nintendo - Super Nintendo Entertainment System.lpl"
    );
}

#[test]
fn tools_lpl_stops_on_a_file_identify_cannot_name_unless_allowed() {
    let games = Games::new();
    let hello = games.rom("hello.bin");
    let homebrew = games.rom("homebrew.bin");
    let pack_zip = games.two_game_zip();
    let output = games.output("Test System.lpl");
    let inputs = [
        "-i",
        path_str(&hello),
        "-i",
        path_str(&homebrew),
        "-i",
        path_str(&pack_zip),
        "-o",
        path_str(&output),
        "--path-prefix",
        "/roms",
    ];

    let refused = run_single_json_event(&games.args(&inputs), 1);
    let label = refused["label"].as_str().expect("label");
    assert_eq!(refused["status"], "failed", "{refused}");
    assert!(label.contains("could not name 2 of 3 file(s)"), "{label}");
    assert!(
        label.contains(&format!("`{}`: no title matched", path_str(&homebrew))),
        "{label}"
    );
    assert!(
        label.contains(&format!(
            "`{}`: it holds more than one ROM",
            path_str(&pack_zip)
        )),
        "{label}"
    );
    assert!(
        !label.contains("--select"),
        "a .lpl run has no --select: {label}"
    );
    assert!(label.contains("--allow-unidentified"), "{label}");
    assert!(!output.exists(), "a refused run writes nothing");

    let mut plain_text = games.args(&inputs);
    plain_text.retain(|arg| *arg != "--json");
    let stderr = String::from_utf8(command_output_with_env(&plain_text, &[], 1).stderr)
        .expect("utf-8 stderr");
    let lines: Vec<&str> = stderr.trim_end().lines().collect();
    assert_eq!(lines.len(), 1, "{stderr}");
    assert!(
        lines[0].starts_with("error: ") && lines[0].contains("no title matched"),
        "{stderr}"
    );
    assert!(!stderr.contains("\\n"), "no escaped line breaks: {stderr}");

    let mut allowed = inputs.to_vec();
    allowed.push("--allow-unidentified");
    let json = run_single_json_event(&games.args(&allowed), 0);
    assert_eq!(json["status"], "succeeded", "{json}");
    let warnings = json["details"]["warnings"].to_string();
    assert!(warnings.contains("homebrew.bin"), "{warnings}");
    assert!(warnings.contains("two games.zip"), "{warnings}");
    let playlist: Value =
        serde_json::from_str(&fs::read_to_string(&output).expect("playlist")).expect("json");
    let entries: Vec<(&str, &str, &str)> = playlist["items"]
        .as_array()
        .expect("items")
        .iter()
        .map(|item| {
            (
                item["path"].as_str().expect("path"),
                item["label"].as_str().expect("label"),
                item["crc32"].as_str().expect("crc32"),
            )
        })
        .collect();
    assert_eq!(
        entries,
        [
            ("/roms/hello.bin", "Hello World (Test) [!]", "3610A686|crc"),
            ("/roms/homebrew.bin", "homebrew", "F71CEB21|crc"),
            ("/roms/two games.zip", "two games", "00000000|crc"),
        ]
    );
}

#[test]
fn tools_lpl_never_asks_which_rom_of_an_archive_to_use() {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    use rom_weaver_app::{
        AppRunOptions, Commands, LplCommand, PlaylistCommand, RomWeaverApp, ToolsCommands,
    };
    use rom_weaver_core::{
        OperationStatus, PromptCandidate, RecordingProgressSink, Selection, SelectionPrompter,
    };

    /// Picks the first candidate, as a user at a terminal could.
    #[derive(Default)]
    struct FirstChoice {
        asked: AtomicBool,
    }
    impl SelectionPrompter for FirstChoice {
        fn select(&self, _heading: &str, _candidates: &[PromptCandidate]) -> Selection {
            self.asked.store(true, Ordering::SeqCst);
            Selection::Selected(0)
        }
        fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
            self.asked.store(true, Ordering::SeqCst);
            true
        }
    }

    let games = Games::new();
    let pack_zip = games.two_game_zip();
    for (old_spelling, dry_run) in [(true, false), (true, true), (false, false), (false, true)] {
        let output = games.output(&format!("{old_spelling} {dry_run}.lpl"));
        let request = serde_json::json!({
            "input": [pack_zip],
            "output": output,
            "database": [games.pack],
            "database_dir": games.no_installed_packs,
        });
        let command = if old_spelling {
            let args: LplCommand = serde_json::from_value(request).expect("lpl command");
            Commands::Tools(ToolsCommands::Lpl(args))
        } else {
            let args: PlaylistCommand = serde_json::from_value(request).expect("playlist command");
            Commands::Playlist(args)
        };
        let sink = Arc::new(RecordingProgressSink::default());
        let prompter = Arc::new(FirstChoice::default());
        let outcome = RomWeaverApp::run(
            command,
            AppRunOptions {
                emit_progress_events: false,
                interactive_selection_enabled: true,
                assume_yes: false,
                dry_run,
            },
            sink.clone(),
            prompter.clone(),
        );

        assert!(
            !prompter.asked.load(Ordering::SeqCst),
            "{old_spelling} {dry_run}"
        );
        assert_eq!(
            outcome.status,
            OperationStatus::Failed,
            "{old_spelling} {dry_run}"
        );
        let events = sink.snapshot();
        let label = &events.last().expect("terminal event").label;
        assert!(label.contains("it holds more than one ROM"), "{label}");
        assert!(!output.exists());
    }
}

#[test]
fn tools_lpl_refuses_a_bad_request_before_identifying() {
    let games = Games::new();
    let hello = games.rom("hello.bin");
    let existing = games.output("existing.lpl");
    fs::write(&existing, b"keep me").expect("existing playlist");
    let other_folder = games.temp.path().join("other");
    fs::create_dir_all(&other_folder).expect("other folder");
    let other_hello = other_folder.join("hello.bin");
    fs::write(&other_hello, b"hello").expect("second hello");
    let fresh = games.output("fresh.lpl");
    let not_lpl = games.output("games.json");
    let broken_pack = games.temp.path().join("broken.pack");
    fs::write(&broken_pack, b"not a pack").expect("broken pack");

    let cases: [(&str, Vec<&str>, &str, i32); 6] = [
        (
            // A pack that cannot load fails the run, not each file. Nothing gets listed by file name.
            "a database pack that cannot load, even with --allow-unidentified",
            vec![
                "-i",
                path_str(&hello),
                "-o",
                path_str(&fresh),
                "--allow-unidentified",
                "-d",
                path_str(&broken_pack),
            ],
            "invalid ROM identify pack",
            1,
        ),
        (
            "an output without the .lpl extension",
            vec!["-i", path_str(&hello), "-o", path_str(&not_lpl)],
            "applies only to a .lpl --output",
            2,
        ),
        (
            "an existing output",
            vec!["-i", path_str(&hello), "-o", path_str(&existing)],
            "refusing to overwrite",
            1,
        ),
        (
            "two files that give one device path",
            vec![
                "-i",
                path_str(&hello),
                "-i",
                path_str(&other_hello),
                "-o",
                path_str(&fresh),
                "--path-prefix",
                "/roms",
            ],
            "`/roms/hello.bin`",
            1,
        ),
        (
            "a database name with a slash",
            vec![
                "-i",
                path_str(&hello),
                "-o",
                path_str(&fresh),
                "--db-name",
                "Nintendo/SNES",
            ],
            "cannot name a RetroArch database",
            2,
        ),
        (
            "an empty path prefix",
            vec![
                "-i",
                path_str(&hello),
                "-o",
                path_str(&fresh),
                "--path-prefix",
                " ",
            ],
            "--path-prefix is empty",
            2,
        ),
    ];
    for (case, args, message, code) in cases {
        let json = run_single_json_event(&games.args(&args), code);
        let label = json["label"].as_str().expect("label");
        assert!(label.contains(message), "{case}: {label}");
    }
    assert_eq!(fs::read(&existing).expect("existing playlist"), b"keep me");
    assert!(!fresh.exists());
    assert!(!not_lpl.exists());
}

#[cfg(unix)]
#[test]
fn tools_lpl_refuses_a_read_only_output_folder_before_identifying() {
    use std::os::unix::fs::PermissionsExt;

    let games = Games::new();
    let locked = games.temp.path().join("locked");
    fs::create_dir_all(&locked).expect("locked folder");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).expect("chmod");
    if fs::write(locked.join("probe"), b"").is_ok() {
        // Root writes anywhere, so the output cannot be refused here.
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("chmod");
        return;
    }
    let output = locked.join("Test System.lpl");
    // Identify cannot name this file, so a run that identified first would report that instead.
    let homebrew = games.rom("homebrew.bin");
    let json = run_single_json_event(
        &games.args(&["-i", path_str(&homebrew), "-o", path_str(&output)]),
        1,
    );
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("chmod");

    let label = json["label"].as_str().expect("label");
    assert!(label.contains(path_str(&locked)), "{label}");
    assert!(!label.contains("could not name"), "{label}");
    assert!(!output.exists());
}

#[test]
fn tools_lpl_dry_run_reports_the_playlist_and_writes_nothing() {
    let games = Games::new();
    let output = games.output("new folder/Test System.lpl");
    let hello = games.rom("hello.bin");

    let json = run_single_json_event(
        &games.args(&[
            "--dry-run",
            "-i",
            path_str(&hello),
            "-o",
            path_str(&output),
            "--path-prefix",
            "/roms",
        ]),
        0,
    );

    assert_eq!(json["status"], "succeeded", "{json}");
    assert_eq!(
        json["details"]["lpl"]["playlist"]["items"][0]["label"], "Hello World (Test) [!]",
        "{json}"
    );
    // Compare the parsed value: the serialized text escapes Windows backslashes.
    assert_eq!(
        json["details"]["lpl"]["output"],
        path_str(&output),
        "{json}"
    );
    assert!(
        !games.output("new folder").exists(),
        "a dry run writes nothing, not even the output folder"
    );
}

#[test]
fn playlist_identifies_the_inputs_of_an_lpl_output() {
    let games = Games::new();
    let homebrew = games.rom("homebrew.bin");
    let output = games.output("Game.lpl");

    let json = run_single_json_event(
        &games.spelled(
            &["playlist"],
            &["-i", path_str(&homebrew), "-o", path_str(&output)],
        ),
        1,
    );

    let label = json["label"].as_str().expect("label");
    assert!(label.contains("could not name 1 of 1 file(s)"), "{label}");
    assert!(!output.exists());
}

/// Runs the `tools` request the web app sends, and returns the command its result names.
fn run_tools_wire(tool: &str, args: serde_json::Value) -> String {
    use std::sync::Arc;

    use rom_weaver_app::{AppRunOptions, RomWeaverApp};
    use rom_weaver_core::{NoninteractivePrompter, OperationStatus, RecordingProgressSink};

    let command = serde_json::from_value(serde_json::json!({
        "type": "tools", "args": { "type": tool, "args": args }
    }))
    .expect("wire command");
    let sink = Arc::new(RecordingProgressSink::default());
    let outcome = RomWeaverApp::run(
        command,
        AppRunOptions {
            emit_progress_events: false,
            interactive_selection_enabled: false,
            assume_yes: false,
            dry_run: false,
        },
        sink.clone(),
        Arc::new(NoninteractivePrompter),
    );
    let events = sink.snapshot();
    let last = events.last().expect("terminal event");
    assert_eq!(outcome.status, OperationStatus::Succeeded, "{}", last.label);
    last.command.clone()
}

#[test]
fn playlist_writes_the_same_lpl_as_the_tools_wire_tag() {
    let games = Games::new();
    let hello = games.rom("hello.bin");
    let world = games.rom("world.bin");
    let homebrew = games.rom("homebrew.bin");
    let flag_sets: [&[&str]; 2] = [
        &[],
        &[
            "--db-name",
            "Test System",
            "--path-prefix",
            "/storage/roms",
            "--threads",
            "1",
        ],
    ];
    for (index, flags) in flag_sets.into_iter().enumerate() {
        let old_dir = games.output(&format!("old {index}"));
        let new_dir = games.output(&format!("new {index}"));
        fs::create_dir_all(&old_dir).expect("old folder");
        fs::create_dir_all(&new_dir).expect("new folder");
        let old = old_dir.join("Games.lpl");
        // The extension is matched in any case; the database name keeps the file's own.
        let new = new_dir.join("Games.LPL");
        let mut args = vec![
            path_str(&world),
            "-i",
            path_str(&hello),
            "-i",
            path_str(&homebrew),
            "--allow-unidentified",
        ];
        args.extend_from_slice(flags);

        // The web app sends the `tools` tag, which has no command-line spelling.
        let mut request = serde_json::json!({
            "input": [&world, &hello, &homebrew],
            "output": &old,
            "allow_unidentified": true,
            "database": [&games.pack],
            "database_dir": &games.no_installed_packs,
        });
        if !flags.is_empty() {
            request["db_name"] = "Test System".into();
            request["path_prefix"] = "/storage/roms".into();
        }
        assert_eq!(run_tools_wire("lpl", request), "playlist");
        let mut new_args = args.clone();
        new_args.extend(["-o", path_str(&new)]);
        let mut dry_run = games.spelled(&["playlist"], &new_args);
        dry_run.push("--dry-run");
        let planned = run_single_json_event(&dry_run, 0);
        assert_eq!(planned["command"], "playlist", "{planned}");
        assert!(!new.exists(), "a dry run writes nothing");
        let json = run_single_json_event(&games.spelled(&["playlist"], &new_args), 0);

        assert_eq!(json["command"], "playlist", "{json}");
        let old_text = fs::read_to_string(&old).expect("old playlist");
        let new_text = fs::read_to_string(&new).expect("new playlist");
        // Without --db-name, `db_name` is the output's own name.
        assert_eq!(new_text.replace("Games.LPL", "Games.lpl"), old_text);
        for rom in [&hello, &world, &homebrew] {
            assert!(rom.exists(), "{}", rom.display());
        }
    }
}

#[test]
fn playlist_refuses_flags_of_the_other_output() {
    let games = Games::new();
    let hello = games.rom("hello.bin");
    let lpl = games.output("Test System.lpl");
    let m3u = games.output("Game.m3u");
    let folder = games.output("folder.lpl");
    fs::create_dir_all(&folder).expect("folder named like a playlist");
    // A trailing `/` names a folder too, before it exists.
    let new_folder = PathBuf::from(format!("{}/", games.output("new.lpl").display()));

    // Each flag that has a default is given that default. Passing the flag at all is the error.
    let disc_flags: [&[&str]; 8] = [
        &["--name", "Game"],
        &["--layout", "flat"],
        &["--mode", "move"],
        &["--rename"],
        &["--compress"],
        &["--codec", "deflate"],
        &["--no-sort"],
        &["--flat"],
    ];
    let pack = path_str(&games.pack);
    let database_dir = path_str(&games.no_installed_packs);
    let lpl_flags: [&[&str]; 6] = [
        &["--db-name", "Test System"],
        &["--path-prefix", "/roms"],
        &["--allow-unidentified"],
        &["--database", pack],
        &["--system", "snes"],
        &["--database-dir", database_dir],
    ];
    let refused = |output: Option<&Path>, flag: &[&str], expected: &str| {
        for dry_run in [false, true] {
            let mut args = vec!["playlist", "-i", path_str(&hello), "--json"];
            if let Some(output) = output {
                args.extend(["-o", path_str(output)]);
            }
            args.extend_from_slice(flag);
            if dry_run {
                args.push("--dry-run");
            }
            let json = run_single_json_event(&args, 2);
            let label = json["label"].as_str().expect("label");
            let message = format!("{} applies {expected}", flag[0]);
            assert!(label.contains(&message), "{flag:?}: {label}");
        }
    };
    for flag in disc_flags {
        refused(Some(&lpl), flag, "only to a .m3u, .zip, or folder output");
    }
    for flag in lpl_flags {
        refused(Some(&m3u), flag, "only to a .lpl --output");
        refused(None, flag, "only to a .lpl --output");
        // A folder named `X.lpl` is a folder output.
        refused(Some(&folder), flag, "only to a .lpl --output");
        refused(Some(&new_folder), flag, "only to a .lpl --output");
    }
    assert!(!lpl.exists() && !m3u.exists() && hello.exists());
}

#[test]
fn playlist_takes_positional_files_only_for_lpl() {
    let games = Games::new();
    let hello = games.rom("hello.bin");
    let m3u = games.output("Game.m3u");

    command_stdout(&["playlist", path_str(&hello), "-o", path_str(&m3u)], 2);

    assert!(!m3u.exists() && hello.exists());
}

#[test]
fn the_msu1_wire_tag_still_copies_a_pack_beside_its_rom() {
    let temp = setup_temp_dir();
    let pack = temp.path().join("pack");
    fs::create_dir_all(&pack).expect("pack");
    fs::write(pack.join("Old.msu"), b"data").expect("data file");
    let rom = temp.path().join("New.sfc");
    fs::write(&rom, b"rom").expect("rom");

    let request = serde_json::json!({ "input": [&pack], "rom": &rom });
    assert_eq!(run_tools_wire("msu1", request), "rename");

    assert_eq!(
        fs::read(temp.path().join("New.msu")).expect("copy"),
        b"data"
    );
    assert!(pack.join("Old.msu").exists());
}

#[test]
fn help_and_completions_name_no_tools_command() {
    let help = String::from_utf8(command_stdout(&["--help"], 0)).expect("utf-8");
    assert!(!help.contains("tools"), "{help}");
    let script = String::from_utf8(command_stdout(&["completions", "bash"], 0)).expect("utf-8");
    assert!(!script.contains("ppf__undo"), "{script}");
}
