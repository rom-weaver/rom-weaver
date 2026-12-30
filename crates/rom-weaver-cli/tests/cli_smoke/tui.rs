use super::msu1::write_zip;
use super::shared::*;
use std::{
    io::Read,
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::process::CommandExt,
    },
    process::{Child, Command as ProcessCommand, ExitStatus, Stdio},
    time::{Duration, Instant},
};

fn isolated_command(temp: &TempDir) -> ProcessCommand {
    let mut command = ProcessCommand::new(assert_cmd::cargo::cargo_bin!("rom-weaver"));
    command.current_dir(temp.path()).env("HOME", temp.path());
    for key in [
        "XDG_CACHE_HOME",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_STATE_HOME",
    ] {
        command.env(key, temp.child(key).path());
    }
    command.env("NO_COLOR", "1");
    command.env(
        "ROM_WEAVER_CHEAT_DATABASE",
        temp.child("no-database").path(),
    );
    command
}

fn fixture() -> TempDir {
    let temp = setup_temp_dir();
    let mut rom = vec![0; 16 + 32_768];
    rom[..6].copy_from_slice(b"NES\x1a\x02\x00");
    fs::write(temp.child("game.nes").path(), rom).expect("ROM fixture");
    fs::write(
        temp.child("main.ips").path(),
        b"PATCH\x00\x00\x14\x00\x01\xaaEOF",
    )
    .expect("patch fixture");
    temp
}

fn run_tui(temp: &TempDir, extra: &[&str]) -> (ExitStatus, String) {
    run_tui_to(temp, "out.nes", extra)
}

fn run_tui_to(temp: &TempDir, output: &str, extra: &[&str]) -> (ExitStatus, String) {
    run_tui_paths(temp, "game.nes", "main.ips", Some(output), true, extra)
}

fn run_tui_paths(
    temp: &TempDir,
    input: &str,
    patch: &str,
    output: Option<&str>,
    no_compress: bool,
    extra: &[&str],
) -> (ExitStatus, String) {
    let mut command = isolated_command(temp);
    command
        .args([
            "patch", "apply", "--input", input, "--patch", patch, "--tui",
        ])
        .args(extra);
    if let Some(output) = output {
        command.args(["--output", output]);
    }
    if no_compress {
        command.arg("--no-compress");
    }
    let patch_count = 1 + extra
        .iter()
        .filter(|argument| **argument == "--patch")
        .count();
    let replies = (0..patch_count)
        .flat_map(|_| {
            [
                "  name",
                "  version",
                "  author",
                "optional (starts deselected)?",
            ]
        })
        .chain(std::iter::once("Output file name"))
        .map(|prompt| (prompt, &b"\n"[..]))
        .collect::<Vec<_>>();
    run_on_terminal(command, &replies)
}

/// Runs `command` with a pseudo-terminal as stdin, stdout, and stderr. Sends each reply
/// once its prompt text appears after the previous prompt, then returns the exit status and
/// everything the command printed.
fn run_on_terminal(command: ProcessCommand, replies: &[(&str, &[u8])]) -> (ExitStatus, String) {
    let (mut terminal, mut child) = spawn_on_terminal(command);
    let deadline = Instant::now() + Duration::from_secs(20);
    let mut transcript = String::new();
    let mut replied = 0;
    let mut searched = 0;
    loop {
        if Instant::now() >= deadline {
            child.kill().expect("stop timed-out terminal child");
            child.wait().expect("reap timed-out terminal child");
            panic!("terminal child timed out: {transcript}");
        }
        if !read_terminal(&mut terminal, &mut transcript) {
            break;
        }
        if let Some((prompt, reply)) = replies.get(replied)
            && let Some(found) = transcript[searched..].find(prompt)
        {
            terminal.write_all(reply).expect("answer prompt");
            searched += found + prompt.len();
            replied += 1;
        }
    }
    (child.wait().expect("terminal child exit"), transcript)
}

fn spawn_on_terminal(mut command: ProcessCommand) -> (File, Child) {
    let mut master = -1;
    let mut slave = -1;
    // SAFETY: openpty initializes both descriptors; optional terminal settings are null.
    let result = unsafe {
        libc::openpty(
            &mut master,
            &mut slave,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    assert_eq!(result, 0, "openpty: {}", std::io::Error::last_os_error());
    // SAFETY: successful openpty returned two distinct, owned descriptors.
    let (terminal, slave) = unsafe { (File::from_raw_fd(master), File::from_raw_fd(slave)) };
    command
        .stdin(slave.try_clone().expect("terminal stdin"))
        .stdout(slave.try_clone().expect("terminal stdout"))
        .stderr(slave);
    // SAFETY: setsid and ioctl are async-signal-safe; fd 0 is the child terminal.
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() < 0 || libc::ioctl(0, libc::TIOCSCTTY as _, 0) < 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let child = command.spawn().expect("terminal child");
    (terminal, child)
}

/// Appends whatever the terminal printed within 100 ms to `transcript`. Returns false once the
/// child has closed the terminal.
fn read_terminal(terminal: &mut File, transcript: &mut String) -> bool {
    let mut poll = libc::pollfd {
        fd: terminal.as_raw_fd(),
        events: libc::POLLIN,
        revents: 0,
    };
    // SAFETY: poll receives one valid pollfd and a bounded timeout.
    let ready = unsafe { libc::poll(&mut poll, 1, 100) };
    if ready < 0 {
        // assert_cmd's `timeout` installs a process-wide SIGCHLD handler, so another test's
        // child exiting can interrupt this poll; poll is never restarted after a handler.
        let error = std::io::Error::last_os_error();
        assert_eq!(
            error.kind(),
            std::io::ErrorKind::Interrupted,
            "poll: {error}"
        );
        return true;
    }
    if ready == 0 {
        return true;
    }
    let mut buffer = [0; 4096];
    match terminal.read(&mut buffer) {
        Ok(0) => false,
        Ok(count) => {
            transcript.push_str(&String::from_utf8_lossy(&buffer[..count]));
            true
        }
        Err(error) if error.kind() == std::io::ErrorKind::Interrupted => true,
        Err(error) if error.raw_os_error() == Some(libc::EIO) => false,
        Err(error) => panic!("read terminal: {error}: {transcript}"),
    }
}

/// Replays the weave to `output`, then compares the `tui` file with the `replayed` file.
fn assert_replay(temp: &TempDir, output: &str, tui: &str, replayed: &str) -> Vec<u8> {
    let replay = isolated_command(temp)
        .args([
            "patch",
            "apply",
            "--input",
            "rom-weaver-weave.json",
            "--output",
            output,
            "--no-compress",
            "--json",
        ])
        .stdin(Stdio::null())
        .output()
        .expect("replay CLI");
    assert!(replay.status.success(), "{replay:?}");
    let original = fs::read(temp.child(tui).path()).expect("TUI output");
    let replay = fs::read(temp.child(replayed).path()).expect("replay output");
    assert_eq!(original.len(), replay.len(), "TUI replay length differs");
    assert!(original == replay, "TUI replay bytes differ");
    original
}

#[test]
fn tui_recipe_replays_an_archive_input() {
    let temp = fixture();
    let zip = isolated_command(&temp)
        .args([
            "compress", "--input", "game.nes", "--format", "zip", "--output", "game.zip",
        ])
        .output()
        .expect("create ZIP");
    assert!(zip.status.success(), "{zip:?}");
    let (status, transcript) =
        run_tui_paths(&temp, "game.zip", "main.ips", Some("out.nes"), true, &[]);
    assert!(status.success(), "{transcript}");
    let weave = fs::read_to_string(temp.child("rom-weaver-weave.json").path()).expect("weave");
    // A ZIP with one ROM offers no choice to record.
    assert!(!weave.contains("\"member\""), "{weave}");
    assert_replay(&temp, "replay.nes", "out.nes", "replay.nes");
}

#[test]
fn tui_recipe_replays_the_rom_picked_from_an_archive() {
    let temp = fixture();
    let rom = fs::read(temp.child("game.nes").path()).expect("ROM");
    let mut other = rom.clone();
    *other.last_mut().expect("ROM byte") ^= 0xff;
    write_zip(
        &temp.child("games.zip"),
        &[("first.nes", &rom), ("second.nes", &other)],
    );
    let mut command = isolated_command(&temp);
    command.args([
        "patch",
        "apply",
        "--input",
        "games.zip",
        "--patch",
        "main.ips",
        "--tui",
        "--output",
        "out.nes",
        "--no-compress",
    ]);
    let (status, transcript) = run_on_terminal(
        command,
        &[
            ("  name", b"\n"),
            ("  version", b"\n"),
            ("  author", b"\n"),
            ("optional (starts deselected)?", b"\n"),
            ("Output file name", b"\n"),
            ("selection> ", b"2\n"),
        ],
    );
    assert!(status.success(), "{transcript}");
    let replayed = assert_replay(&temp, "replay.nes", "out.nes", "replay.nes");
    assert_eq!(replayed.last(), other.last(), "{transcript}");
}

#[test]
fn tui_recipe_replays_a_disc_sheet_input() {
    let temp = fixture();
    let track = (0..(8 * 2352)).map(|i| (i % 211) as u8).collect::<Vec<_>>();
    fs::write(temp.child("track01.bin").path(), track).expect("track");
    fs::write(
        temp.child("disc.cue").path(),
        "FILE \"track01.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("sheet");
    let (status, transcript) = run_tui_paths(
        &temp,
        "disc.cue",
        "main.ips",
        Some("out/disc.cue"),
        true,
        &[],
    );
    assert!(status.success(), "{transcript}");
    assert_replay(
        &temp,
        "replay/disc.cue",
        "out/track01.bin",
        "replay/track01.bin",
    );
}

#[test]
fn tui_recipe_replays_output_header_strip() {
    for patch_mode in [None, Some("keep"), Some("strip")] {
        for (mode, length) in [("strip", 32_768), ("keep", 32_784), ("auto", 32_784)] {
            let temp = fixture();
            let mut flags = vec!["--output-header", mode];
            if let Some(patch_mode) = patch_mode {
                flags.extend(["--patch-header", patch_mode]);
            }
            let (status, transcript) = run_tui(&temp, &flags);
            assert!(status.success(), "{transcript}");
            assert_eq!(
                assert_replay(&temp, "replay.nes", "out.nes", "replay.nes").len(),
                length
            );
        }
    }
}

#[test]
fn tui_recipe_keeps_the_answers_for_each_patch() {
    let temp = fixture();
    let mut command = isolated_command(&temp);
    command.args([
        "patch",
        "apply",
        "--input",
        "game.nes",
        "--patch",
        "main.ips",
        "--tui",
        "--output",
        "out.nes",
        "--no-compress",
    ]);
    let (status, transcript) = run_on_terminal(
        command,
        &[
            ("  name", b"Better Colors\n"),
            ("  version", b"1.2\n"),
            ("  author", b"Ann\n"),
            ("optional (starts deselected)?", b"y"),
            ("Output file name", b"\n"),
        ],
    );
    assert!(status.success(), "{transcript}");
    let recipe = fs::read(temp.child("rom-weaver-weave.json").path()).expect("recipe");
    let recipe: Value = serde_json::from_slice(&recipe).expect("recipe JSON");
    let patch = &recipe["patches"][0];
    assert_eq!(patch["name"], "Better Colors", "{recipe}");
    assert_eq!(patch["version"], "1.2", "{recipe}");
    assert_eq!(patch["author"], "Ann", "{recipe}");
    assert_eq!(patch["optional"], true, "{recipe}");
}

#[test]
fn tui_rejects_cheats_before_writing_outputs() {
    for extra in [
        vec!["--code", "AKE-LVS", "--code-kind", "game-genie"],
        vec!["--cheat", "some-cheat"],
    ] {
        for occupied in [false, true] {
            let temp = fixture();
            let output = temp.child("out.nes");
            let recipe = temp.child("rom-weaver-weave.json");
            if occupied {
                fs::write(output.path(), b"existing output").expect("output sentinel");
                fs::write(recipe.path(), b"existing recipe").expect("recipe sentinel");
            }
            let mut flags = extra.clone();
            flags.push("--force");
            let (status, transcript) = run_tui(&temp, &flags);
            assert_eq!(status.code(), Some(2), "{transcript}");
            assert!(
                transcript.contains("--tui cannot record cheat settings"),
                "{transcript}"
            );
            assert!(transcript.contains("rerun without --tui"), "{transcript}");
            assert!(
                !transcript.contains("Authoring rom-weaver-weave.json"),
                "{transcript}"
            );
            if occupied {
                assert_eq!(fs::read(output.path()).expect("output"), b"existing output");
                assert_eq!(fs::read(recipe.path()).expect("recipe"), b"existing recipe");
            } else {
                assert!(!output.path().exists());
                assert!(!recipe.path().exists());
            }
        }
    }
}
#[test]
fn tui_rejects_unrecordable_apply_flags_before_writing_outputs() {
    for (flag, extra) in [
        ("--repair-checksum", vec!["--repair-checksum"]),
        ("--n64-byte-order", vec!["--n64-byte-order", "keep"]),
        (
            "--patch-basis auto",
            vec!["--patch-basis", "auto", "--default-patch-basis", "base"],
        ),
    ] {
        let temp = fixture();
        let (status, transcript) = run_tui(&temp, &extra);
        assert_eq!(status.code(), Some(2), "{flag}: {transcript}");
        assert!(
            transcript.contains(&format!("--tui cannot record {flag}")),
            "{flag}: {transcript}"
        );
        assert!(transcript.contains("rerun without --tui"), "{transcript}");
        assert!(
            !transcript.contains("Authoring rom-weaver-weave.json"),
            "{transcript}"
        );
        assert!(!temp.child("out.nes").path().exists());
        assert!(!temp.child("rom-weaver-weave.json").path().exists());
    }
}

#[test]
fn tui_rejects_emit_weave_before_writing_outputs() {
    let temp = fixture();
    let (status, transcript) = run_tui(&temp, &["--emit-weave", "recipe.json"]);
    assert_eq!(status.code(), Some(2), "{transcript}");
    assert!(transcript.contains("drop --emit-weave"), "{transcript}");
    for name in ["out.nes", "recipe.json", "rom-weaver-weave.json"] {
        assert!(!temp.child(name).path().exists(), "{name}");
    }
}

#[test]
fn tui_recipe_suggests_the_output_name_and_never_the_input_name() {
    for (output, expected) in [
        (Some("nested/hacked.nes"), "hacked.nes"),
        (None, "game-patched.nes"),
    ] {
        let temp = fixture();
        let (status, transcript) = run_tui_paths(&temp, "game.nes", "main.ips", output, true, &[]);
        assert!(status.success(), "{transcript}");
        let recipe: Value = serde_json::from_slice(
            &fs::read(temp.child("rom-weaver-weave.json").path()).expect("recipe"),
        )
        .expect("recipe JSON");
        assert_eq!(recipe["output"]["name"], expected, "{recipe}");
    }
}

#[test]
fn tui_recipe_records_basis_and_checks() {
    let temp = fixture();
    let rom = fs::read(temp.child("game.nes").path()).expect("ROM");
    let mut patched = rom.clone();
    patched[20] = 0xaa;
    let input_check = format!("crc32={:08x}", crc32fast::hash(&rom));
    let output_check = format!("crc32={:08x}", crc32fast::hash(&patched));
    let (status, transcript) = run_tui(
        &temp,
        &[
            "--patch-basis",
            "previous",
            "--patch-input-check",
            &input_check,
            "--expect-out",
            &output_check,
            "--default-patch-basis",
            "base",
        ],
    );
    assert!(status.success(), "{transcript}");
    let recipe = fs::read_to_string(temp.child("rom-weaver-weave.json").path()).expect("recipe");
    let parsed: Value = serde_json::from_str(&recipe).expect("recipe JSON");
    assert_eq!(parsed["patchBasis"], "base", "{recipe}");
    assert_eq!(parsed["patches"][0]["basis"], "previous", "{recipe}");
    assert!(
        recipe.contains(output_check.trim_start_matches("crc32=")),
        "{recipe}"
    );
    assert_replay(&temp, "replay.nes", "out.nes", "replay.nes");
}

#[test]
fn tui_bounds_exponential_dangling_symlink_chain() {
    use std::os::unix::fs::symlink;
    let temp = fixture();
    let dir = temp.path();
    symlink("L1/../L1/../m0", dir.join("rom-weaver-weave.json")).expect("recipe link");
    for i in 1..30 {
        symlink(
            format!("L{n}/../L{n}/../m{i}", n = i + 1),
            dir.join(format!("L{i}")),
        )
        .expect("chain link");
    }
    symlink("missing", dir.join("L30")).expect("tail link");
    let started = Instant::now();
    let (status, transcript) = run_tui(&temp, &[]);
    assert!(started.elapsed() < Duration::from_secs(10), "{transcript}");
    assert_eq!(status.code(), Some(2), "{transcript}");
    assert!(
        transcript.contains("cannot be resolved safely"),
        "{transcript}"
    );
    assert!(!temp.child("out.nes").path().exists());
}

#[test]
fn tui_force_replaces_rom_and_recipe_on_repeat() {
    let temp = fixture();
    for run in 0..2 {
        let (status, transcript) = run_tui(&temp, &["--force"]);
        assert!(status.success(), "repeated forced TUI failed: {transcript}");
        let recipe = temp.child("rom-weaver-weave.json");
        let document: Value =
            serde_json::from_slice(&fs::read(recipe.path()).expect("recipe")).expect("recipe JSON");
        assert_eq!(document["patches"][0]["name"], "main");
        if run == 0 {
            fs::write(recipe.path(), b"stale recipe").expect("stale recipe");
            fs::write(temp.child("out.nes").path(), b"stale ROM").expect("stale ROM");
        }
    }
    assert_replay(&temp, "replay.nes", "out.nes", "replay.nes");
}

#[test]
fn tui_recipe_failure_discloses_kept_output_without_force() {
    let temp = fixture();
    let recipe = temp.child("rom-weaver-weave.json");
    fs::write(recipe.path(), b"existing recipe").expect("recipe sentinel");
    let (status, transcript) = run_tui(&temp, &[]);
    assert_eq!(status.code(), Some(1), "{transcript}");
    assert!(
        transcript.contains(
            "patch apply succeeded, but TUI recipe creation failed; the patched output was kept"
        ),
        "{transcript}"
    );
    assert!(
        transcript.contains("pass --force to overwrite it"),
        "{transcript}"
    );
    assert_eq!(fs::read(recipe.path()).expect("recipe"), b"existing recipe");
    let output = fs::read(temp.child("out.nes").path()).expect("kept output");
    assert_eq!(output.len(), 32_784);
    assert_eq!(output[20], 0xaa);
    let (status, transcript) = run_tui(&temp, &[]);
    assert_eq!(status.code(), Some(1), "{transcript}");
    assert!(
        !transcript.contains("the patched output was kept"),
        "{transcript}"
    );
    assert_eq!(fs::read(recipe.path()).expect("recipe"), b"existing recipe");
    assert_eq!(
        fs::read(temp.child("out.nes").path()).expect("output"),
        output
    );
}

#[test]
fn tui_rejects_recipe_aliases_before_writing() {
    use std::os::unix::fs::symlink;

    for case in [
        "output",
        "relative",
        "absolute",
        "missing-parent",
        "symlink-parent",
        "dangling-recipe",
        "symlink-input",
        "hardlink-input",
        "symlink-patch",
        "hardlink-patch",
        "symlink-output",
        "hardlink-output",
    ] {
        let temp = fixture();
        let recipe = temp.child("rom-weaver-weave.json");
        let input = temp.child("game.nes");
        let patch = temp.child("main.ips");
        let input_before = fs::read(input.path()).expect("input");
        let patch_before = fs::read(patch.path()).expect("patch");
        let output = match case {
            "output" => "rom-weaver-weave.json".to_owned(),
            "relative" => "./rom-weaver-weave.json".to_owned(),
            "absolute" => recipe.path().to_str().expect("absolute output").to_owned(),
            "missing-parent" => "missing/../rom-weaver-weave.json".to_owned(),
            "symlink-parent" => {
                symlink(".", temp.child("alias").path()).expect("parent symlink");
                "alias/rom-weaver-weave.json".to_owned()
            }
            "dangling-recipe" => {
                symlink("out.nes", recipe.path()).expect("dangling recipe");
                "out.nes".to_owned()
            }
            "symlink-input" | "symlink-patch" => {
                let source = if case == "symlink-input" {
                    "game.nes"
                } else {
                    "main.ips"
                };
                symlink(source, recipe.path()).expect("source symlink");
                "out.nes".to_owned()
            }
            "hardlink-input" | "hardlink-patch" => {
                let source = if case == "hardlink-input" {
                    input.path()
                } else {
                    patch.path()
                };
                fs::hard_link(source, recipe.path()).expect("source hardlink");
                "out.nes".to_owned()
            }
            "symlink-output" | "hardlink-output" => {
                let output = temp.child("out.nes");
                fs::write(output.path(), b"existing output").expect("output sentinel");
                if case == "symlink-output" {
                    symlink("out.nes", recipe.path()).expect("output symlink");
                } else {
                    fs::hard_link(output.path(), recipe.path()).expect("output hardlink");
                }
                "out.nes".to_owned()
            }
            _ => unreachable!(),
        };
        let output_path = temp.child(&output);
        let output_before = fs::read(output_path.path()).ok();
        let recipe_before = fs::read(recipe.path()).ok();
        let (status, transcript) = run_tui_to(&temp, &output, &["--force"]);
        assert_eq!(status.code(), Some(2), "{case}: {transcript}");
        assert!(transcript.contains("--tui recipe"), "{case}: {transcript}");
        assert!(
            !transcript.contains("Authoring rom-weaver-weave.json"),
            "{case}: {transcript}"
        );
        assert_eq!(
            fs::read(input.path()).expect("preserved input"),
            input_before,
            "{case}"
        );
        assert_eq!(
            fs::read(patch.path()).expect("preserved patch"),
            patch_before,
            "{case}"
        );
        assert_eq!(fs::read(output_path.path()).ok(), output_before, "{case}");
        assert_eq!(fs::read(recipe.path()).ok(), recipe_before, "{case}");
    }
}

#[test]
fn tui_allows_distinct_recipe_basename_in_another_directory() {
    let temp = fixture();
    let (status, transcript) = run_tui_to(&temp, "nested/rom-weaver-weave.json", &["--force"]);
    assert!(status.success(), "{transcript}");
    let rom = fs::read(temp.child("nested/rom-weaver-weave.json").path()).expect("output ROM");
    assert_eq!(rom.len(), 32_784);
    assert_eq!(rom[20], 0xaa);
    let recipe: Value = serde_json::from_slice(
        &fs::read(temp.child("rom-weaver-weave.json").path()).expect("recipe"),
    )
    .expect("recipe JSON");
    assert_eq!(recipe["patches"][0]["name"], "main");
}

#[test]
fn tui_rejects_inherited_weave_settings_before_writing() {
    let temp = fixture();
    let weave = serde_json::json!({
        "version": 1,
        "rom": {"path": "game.nes"},
        "patches": [],
        "cheats": [{"id": "snapshot", "code": "AKE-LVS", "codeKind": "game-genie"}],
        "output": {"header": "strip"}
    });
    fs::write(
        temp.child("source.json").path(),
        serde_json::to_vec(&weave).expect("weave JSON"),
    )
    .expect("weave fixture");
    let input_before = fs::read(temp.child("game.nes").path()).expect("input");
    let (status, transcript) = run_tui(&temp, &["--weave", "source.json", "--force"]);
    assert_eq!(status.code(), Some(2), "{transcript}");
    assert!(
        transcript.contains("--tui cannot re-open a weave"),
        "{transcript}"
    );
    assert_eq!(
        fs::read(temp.child("game.nes").path()).expect("input"),
        input_before
    );
    assert!(!temp.child("out.nes").path().exists());
    assert!(!temp.child("rom-weaver-weave.json").path().exists());
}

#[test]
fn tui_rejects_unresolvable_recipe_before_writing() {
    use std::os::unix::fs::symlink;

    for case in ["self", "pair", "chain41"] {
        let temp = fixture();
        let recipe = temp.child("rom-weaver-weave.json");
        let output = temp.child("out.nes");
        fs::write(output.path(), b"existing output").expect("output sentinel");
        match case {
            "self" => symlink("rom-weaver-weave.json", recipe.path()).expect("self link"),
            "pair" => {
                symlink("other-link", recipe.path()).expect("first link");
                symlink("rom-weaver-weave.json", temp.child("other-link").path())
                    .expect("second link");
            }
            "chain41" => {
                for index in 0..41 {
                    let link = if index == 0 {
                        recipe.path().to_path_buf()
                    } else {
                        temp.child(format!("link-{index}")).path().to_path_buf()
                    };
                    let target = if index == 40 {
                        "out.nes".to_owned()
                    } else {
                        format!("link-{}", index + 1)
                    };
                    symlink(target, link).expect("chain link");
                }
            }
            _ => unreachable!(),
        }
        let input = temp.child("game.nes");
        let input_before = fs::read(input.path()).expect("input");
        let (status, transcript) = run_tui(&temp, &["--force"]);
        assert_eq!(status.code(), Some(2), "{case}: {transcript}");
        assert!(
            transcript.contains("cannot be resolved safely"),
            "{case}: {transcript}"
        );
        assert!(
            !transcript.contains("Authoring rom-weaver-weave.json"),
            "{case}: {transcript}"
        );
        assert_eq!(
            fs::read(output.path()).expect("output"),
            b"existing output",
            "{case}"
        );
        assert_eq!(
            fs::read(input.path()).expect("input"),
            input_before,
            "{case}"
        );
    }
}

#[test]
fn tui_rejects_resolved_recipe_output_aliases() {
    use std::os::unix::fs::symlink;

    for compressed in [false, true] {
        let temp = fixture();
        let target = if compressed {
            "out.zip"
        } else {
            "game-patched.nes"
        };
        symlink(target, temp.child("rom-weaver-weave.json").path()).expect("recipe symlink");
        let input = fs::read(temp.child("game.nes").path()).expect("input");
        let (output, flags): (Option<&str>, &[&str]) = if compressed {
            (Some("out"), &["--force", "--compress-format", "zip"])
        } else {
            (None, &["--force"])
        };
        let (status, transcript) =
            run_tui_paths(&temp, "game.nes", "main.ips", output, !compressed, flags);
        assert_eq!(status.code(), Some(1), "{transcript}");
        assert!(
            transcript.contains("the TUI recipe would overwrite"),
            "{transcript}"
        );
        assert!(
            transcript.contains("the patched output was kept"),
            "{transcript}"
        );
        let actual = fs::read(temp.child(target).path()).expect("kept output");
        if compressed {
            assert!(actual.starts_with(b"PK\x03\x04"), "ZIP output preserved");
        } else {
            let mut expected = input.clone();
            expected[20] = 0xaa;
            assert_eq!(actual, expected);
        }
        assert_eq!(
            fs::read(temp.child("game.nes").path()).expect("input"),
            input
        );
    }
}

#[test]
fn tui_guards_native_output_paths_with_literal_backslashes() {
    use std::os::unix::fs::symlink;

    let temp = fixture();
    fs::create_dir(temp.child("odd\\name").path()).expect("output directory");
    symlink(
        "odd\\name/out.zip",
        temp.child("rom-weaver-weave.json").path(),
    )
    .expect("recipe symlink");
    let (status, transcript) = run_tui_paths(
        &temp,
        "game.nes",
        "main.ips",
        Some("odd\\name/out"),
        false,
        &["--force", "--compress-format", "zip"],
    );
    assert_eq!(status.code(), Some(1), "{transcript}");
    assert!(
        transcript.contains("the TUI recipe would overwrite"),
        "{transcript}"
    );
    let bytes = fs::read(temp.child("odd\\name/out.zip").path()).expect("kept ZIP");
    assert!(bytes.starts_with(b"PK\x03\x04"));
}

#[test]
fn tui_rejects_canonical_weave_inputs_before_writing() {
    for name in [
        "rom-weaver-weave.json",
        "ROM-WEAVER-WEAVE.JSON",
        "rom-weaver-bundle.json",
        "rom-weaver-weave.json.gz",
    ] {
        let temp = fixture();
        fs::create_dir(temp.child("recipes").path()).expect("recipe directory");
        let rom = fs::read(temp.child("game.nes").path()).expect("ROM");
        fs::write(temp.child("recipes/game.nes").path(), &rom).expect("nested ROM");
        let document = serde_json::to_vec(&serde_json::json!({
            "version": 1,
            "rom": {"path": "game.nes"},
            "patches": [],
            "cheats": [{"id": "snapshot", "code": "AKE-LVS", "codeKind": "game-genie"}],
            "output": {"header": "strip"}
        }))
        .expect("weave JSON");
        let bytes = if name.ends_with(".gz") {
            let mut encoder = GzEncoder::new(Vec::new(), DeflateCompression::default());
            encoder.write_all(&document).expect("gzip weave");
            encoder.finish().expect("compressed weave")
        } else {
            document
        };
        let input = format!("recipes/{name}");
        fs::write(temp.child(&input).path(), &bytes).expect("nested weave");
        let (status, transcript) = run_tui_paths(
            &temp,
            &input,
            "main.ips",
            Some("out.nes"),
            true,
            &["--force"],
        );
        assert_eq!(status.code(), Some(2), "{name}: {transcript}");
        assert!(
            transcript.contains("--tui cannot re-open a weave"),
            "{name}: {transcript}"
        );
        assert!(
            !transcript.contains("Authoring rom-weaver-weave.json"),
            "{transcript}"
        );
        assert!(!temp.child("out.nes").path().exists());
        assert!(!temp.child("rom-weaver-weave.json").path().exists());
        assert_eq!(fs::read(temp.child(&input).path()).expect("weave"), bytes);
        assert_eq!(
            fs::read(temp.child("recipes/game.nes").path()).expect("ROM"),
            rom
        );
    }
}

#[test]
fn tui_preserves_disc_sources_and_companion_outputs() {
    use rom_weaver_app::gdrom::{
        GD_HIGH_DENSITY_START_LBA, IsoFile, IsoTimestamp, USER_DATA_SIZE, build_iso,
        encode_mode1_sector,
    };
    use std::os::unix::fs::symlink;

    for (recipe_target, compressed) in [
        ("track03.bin", true),
        ("out/track03.bin", false),
        ("out/disc.zip", true),
    ] {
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
        fs::write(
            temp.child("disc.gdi").path(),
            b"1\n3 45000 4 2352 track03.bin 0\n",
        )
        .expect("source sheet");
        fs::write(temp.child("NEW.DAT").path(), b"added by DCP").expect("DCP payload");
        let create = isolated_command(&temp)
            .args([
                "compress",
                "--input",
                "NEW.DAT",
                "--format",
                "zip",
                "--output",
                "update.dcp",
                "--json",
            ])
            .output()
            .expect("create DCP");
        assert!(create.status.success(), "{create:?}");
        fs::create_dir(temp.child("out").path()).expect("output directory");
        symlink(recipe_target, temp.child("rom-weaver-weave.json").path()).expect("recipe symlink");
        let flags: &[&str] = if compressed {
            &["--force", "--compress-format", "zip"]
        } else {
            &["--force"]
        };
        let output = if compressed {
            "out/disc"
        } else {
            "out/disc.gdi"
        };
        let (status, transcript) = run_tui_paths(
            &temp,
            "disc.gdi",
            "update.dcp",
            Some(output),
            !compressed,
            flags,
        );
        assert_eq!(status.code(), Some(1), "{recipe_target}: {transcript}");
        assert!(
            transcript.contains("the TUI recipe would overwrite"),
            "{transcript}"
        );
        assert!(
            transcript.contains("the patched output was kept"),
            "{transcript}"
        );
        assert_eq!(
            fs::read(temp.child("track03.bin").path()).expect("source track"),
            raw
        );
        let kept = fs::read(
            temp.child(if compressed {
                "out/disc.zip"
            } else {
                "out/track03.bin"
            })
            .path(),
        )
        .expect("kept output");
        if compressed {
            assert!(kept.starts_with(b"PK\x03\x04"));
        } else {
            assert!(kept.len() >= 2352);
            assert!(!kept.starts_with(b"{"));
        }
    }
}

#[test]
fn tui_recipe_replays_aligned_per_patch_header_modes() {
    for second_mode in [None, Some("keep"), Some("strip")] {
        let temp = fixture();
        fs::write(
            temp.child("second.ips").path(),
            b"PATCH\x00\x00\x15\x00\x01\xbbEOF",
        )
        .expect("second patch");
        let mut flags = vec!["--patch-header", "strip", "--patch", "second.ips"];
        if let Some(mode) = second_mode {
            flags.extend(["--patch-header", mode]);
        }
        flags.extend(["--output-header", "strip"]);
        let (status, transcript) = run_tui(&temp, &flags);
        assert!(status.success(), "{transcript}");
        assert_replay(&temp, "replay.nes", "out.nes", "replay.nes");
        let recipe: Value = serde_json::from_slice(
            &fs::read(temp.child("rom-weaver-weave.json").path()).expect("recipe"),
        )
        .expect("recipe JSON");
        assert_eq!(recipe["patches"][0]["header"], "strip");
        assert_eq!(
            recipe["patches"][1]["header"],
            second_mode.unwrap_or("strip")
        );
    }
}

#[test]
fn selection_prompt_hints_at_arrow_keys_and_echoes_other_bad_input() {
    const ARROW_HINT: &str = "arrow and function keys do not work here. Enter 1..3 or `q`.";
    const ECHO: &str = "invalid selection `abc`. Enter 1..3 or `q`.";
    for (typed, message) in [(&b"2\x1b[D\n"[..], ARROW_HINT), (&b"abc\n"[..], ECHO)] {
        let temp = setup_temp_dir();
        for name in ["alpha.gba", "beta.gba"] {
            fs::write(temp.child(name).path(), name).expect("ROM fixture");
        }
        let archive = isolated_command(&temp)
            .args(["compress", "alpha.gba", "beta.gba", "-o", "multi.zip"])
            .output()
            .expect("compress CLI");
        assert!(archive.status.success(), "{archive:?}");

        let mut command = isolated_command(&temp);
        command.args(["extract", "multi.zip", "-o", "out"]);
        let replies = [("selection> ", typed), ("selection> ", &b"1\n"[..])];
        let (status, transcript) = run_on_terminal(command, &replies);
        assert!(status.success(), "{transcript}");
        assert!(transcript.contains(message), "{transcript}");
    }
}

#[test]
fn selection_list_prompt_suggests_and_accepts_in_range_example() {
    for (entry_count, expected_example) in [(2, "1-2"), (3, "1,2-3"), (4, "1,3-4")] {
        let temp = setup_temp_dir();
        let mut compress_args = vec!["compress".to_string()];
        for index in 1..=entry_count {
            let name = format!("rom{index}.gba");
            fs::write(temp.child(&name).path(), &name).expect("ROM fixture");
            compress_args.push(name);
        }
        compress_args.extend(["-o".to_string(), "multi.zip".to_string()]);
        let archive = isolated_command(&temp)
            .args(&compress_args)
            .output()
            .expect("compress CLI");
        assert!(archive.status.success(), "{archive:?}");

        let mut command = isolated_command(&temp);
        command.args([
            "extract",
            "multi.zip",
            "--select",
            "missing.bin",
            "-o",
            "out",
            "--no-progress",
        ]);
        let reply = format!("{expected_example}\n");
        let replies = [("selection> ", reply.as_bytes())];
        let (status, transcript) = run_on_terminal(command, &replies);
        assert!(
            status.success(),
            "count={entry_count} example={expected_example}: {transcript}"
        );
        let expected_prompt = format!(
            "Enter numbers or ranges between 1 and {entry_count} (for example `{expected_example}`), or `q` to cancel."
        );
        assert!(
            transcript.contains(&expected_prompt),
            "count={entry_count}: {transcript}"
        );
        assert!(
            !transcript.contains("invalid selection"),
            "count={entry_count}: {transcript}"
        );
    }
}

#[test]
fn explicit_output_write_is_confirmed_once_on_a_terminal() {
    for flags in [&[][..], &["-v"][..]] {
        let temp = fixture();
        let mut command = isolated_command(&temp);
        command
            .env("TERM", "xterm")
            .args(["compress", "game.nes", "-o", "out.zip"])
            .args(flags);
        let (status, transcript) = run_on_terminal(command, &[]);
        assert!(status.success(), "{flags:?}: {transcript}");
        assert_eq!(
            transcript.matches("compress: wrote ").count(),
            1,
            "{flags:?}: {transcript}"
        );
        assert!(
            !transcript.contains("compress: complete"),
            "{flags:?}: {transcript}"
        );
    }
}

#[test]
fn terminal_success_line_spells_the_command_as_typed() {
    let temp = fixture();
    let mut command = isolated_command(&temp);
    command.env("TERM", "xterm").args([
        "patch",
        "apply",
        "game.nes",
        "--patch",
        "main.ips",
        "-o",
        "out.nes",
        "--no-compress",
        "-v",
    ]);
    let (status, transcript) = run_on_terminal(command, &[]);
    assert!(status.success(), "{transcript}");
    assert!(transcript.contains("patch apply: wrote "), "{transcript}");
    assert!(
        transcript.contains("patch apply: finished in "),
        "{transcript}"
    );
    assert!(!transcript.contains("patch-apply"), "{transcript}");
}

#[test]
fn extract_prompt_ends_with_an_all_files_choice_that_matches_a_pipe() {
    const IGNORED_NOTE: &str =
        "3. all files, except notes and other ignored files (--no-ignore keeps them)";
    // The archive's second file, the last choice as shown, then extra flags.
    for (second, choice, flags) in [
        ("beta.gba", "3. all files\r\n", &[][..]),
        ("notes.txt", IGNORED_NOTE, &[][..]),
        ("notes.txt", "3. all files\r\n", &["--no-ignore"][..]),
        ("beta.gba", "3. all files\r\n", &["--filter", "rom"][..]),
    ] {
        let temp = setup_temp_dir();
        for name in ["alpha.gba", second] {
            fs::write(temp.child(name).path(), name).expect("ROM fixture");
        }
        let archive = isolated_command(&temp)
            .args(["compress", "alpha.gba", second, "-o", "multi.zip"])
            .output()
            .expect("compress CLI");
        assert!(archive.status.success(), "{archive:?}");
        let listing = |folder: &str| {
            let mut names = fs::read_dir(temp.child(folder).path())
                .expect("output folder")
                .map(|entry| entry.expect("entry").file_name())
                .collect::<Vec<_>>();
            names.sort();
            names
        };

        let mut command = isolated_command(&temp);
        command
            .args(["extract", "multi.zip", "-o", "picked"])
            .args(flags);
        let (status, transcript) = run_on_terminal(command, &[("selection> ", &b"3\n"[..])]);
        assert!(status.success(), "{flags:?}: {transcript}");
        assert!(transcript.contains(choice), "{flags:?}: {transcript}");
        assert!(
            transcript.contains("Enter a number between 1 and 3, or `q` to cancel."),
            "{flags:?}: {transcript}"
        );

        let piped = isolated_command(&temp)
            .args(["extract", "multi.zip", "-o", "piped"])
            .args(flags)
            .output()
            .expect("piped extract");
        assert!(piped.status.success(), "{piped:?}");
        assert_eq!(listing("picked"), listing("piped"), "{second} {flags:?}");

        let mut command = isolated_command(&temp);
        command
            .args(["extract", "multi.zip", "-o", "one"])
            .args(flags);
        let (status, transcript) = run_on_terminal(command, &[("selection> ", &b"1\n"[..])]);
        assert!(status.success(), "{flags:?}: {transcript}");
        assert_eq!(listing("one"), ["alpha.gba"], "{flags:?}");
    }
}

#[test]
fn ingest_prompt_has_no_all_files_choice() {
    let temp = setup_temp_dir();
    for name in ["alpha.gba", "beta.gba"] {
        fs::write(temp.child(name).path(), name).expect("ROM fixture");
    }
    let archive = isolated_command(&temp)
        .args(["compress", "alpha.gba", "beta.gba", "-o", "multi.zip"])
        .output()
        .expect("compress CLI");
    assert!(archive.status.success(), "{archive:?}");
    let mut command = isolated_command(&temp);
    command.args(["ingest", "multi.zip", "-o", "out"]);
    let (status, transcript) = run_on_terminal(command, &[("selection> ", &b"1\n"[..])]);
    assert!(status.success(), "{transcript}");
    assert!(
        transcript.contains("Enter a number between 1 and 2, or `q` to cancel."),
        "{transcript}"
    );
    assert!(!transcript.contains("all files"), "{transcript}");
}
