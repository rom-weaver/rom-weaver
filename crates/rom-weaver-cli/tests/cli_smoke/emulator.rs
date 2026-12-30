//! Native emulator smoke-test command coverage.

use std::os::unix::fs::PermissionsExt;

use assert_fs::fixture::PathCreateDir;
use sha2::{Digest, Sha256};

use super::shared::*;

fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn runtime(temp: &TempDir, body: &str) -> PathBuf {
    let root = temp.child("runtime");
    let bin = root.child("bin");
    let cores = root.child("cores");
    bin.create_dir_all().expect("runtime bin");
    cores.create_dir_all().expect("runtime cores");
    let script = format!("#!/bin/sh\nset -eu\n{body}\n");
    let retroarch = bin.child("retroarch");
    fs::write(retroarch.path(), script.as_bytes()).expect("fake RetroArch");
    fs::set_permissions(retroarch.path(), fs::Permissions::from_mode(0o755))
        .expect("executable fake RetroArch");
    let core_extension = if cfg!(target_os = "macos") {
        "dylib"
    } else {
        "so"
    };
    let core_name = format!("fceumm_libretro.{core_extension}");
    let core = cores.child(&core_name);
    fs::write(core.path(), b"fake core").expect("fake core");
    let manifest = serde_json::json!({
        "schemaVersion": 1, "platform": if cfg!(target_arch = "aarch64") { "darwin-arm64" } else if cfg!(target_os = "macos") { "darwin-x64" } else { "linux-x64-gnu" },
        "retroarch": {"path": "bin/retroarch", "revision": "1".repeat(40),
            "sha256": sha256(script.as_bytes())},
        "cores": [{"id": "fceumm", "platform": "nes",
            "path": format!("cores/{core_name}"), "revision": "2".repeat(40),
            "sha256": sha256(b"fake core")}],
    });
    fs::write(
        root.child("manifest.json").path(),
        serde_json::to_vec(&manifest).expect("manifest JSON"),
    )
    .expect("manifest");
    root.path().to_path_buf()
}

fn nes(temp: &TempDir) -> PathBuf {
    let path = temp.child("game with spaces.nes");
    let mut bytes = b"NES\x1a".to_vec();
    bytes.extend([0_u8; 12]);
    fs::write(path.path(), bytes).expect("NES fixture");
    path.path().to_path_buf()
}

fn run(runtime: &Path, rom: &Path, extra: &[&str], code: i32) -> Value {
    let cache = runtime
        .parent()
        .expect("runtime fixture parent")
        .join("cache");
    fs::create_dir_all(&cache).expect("cache");
    let mut args = vec![
        "--json",
        "test",
        rom.to_str().expect("ROM path"),
        "--runtime-dir",
        runtime.to_str().expect("runtime path"),
    ];
    args.extend_from_slice(extra);
    run_json_events_with_env(
        &args,
        &[("XDG_CACHE_HOME", cache.to_str().expect("cache path"))],
        code,
    )
    .pop()
    .expect("terminal event")
}

#[test]
fn test_runs_fake_runtime_and_publishes_screenshot() {
    let temp = TempDir::new().expect("temp");
    let runtime = runtime(
        &temp,
        r#"shot=''
for arg in "$@"; do
  case "$arg" in --max-frames-ss-path=*) shot=${arg#*=};; esac
done
printf '\211PNG\015\012\032\0120000IHDR00000000000000000000IEND' > "$shot"
printf 'ran fake runtime\n'"#,
    );
    let rom = nes(&temp);
    let screenshot = temp.child("published frame.png");
    let event = run(
        &runtime,
        &rom,
        &[
            "--frames",
            "7",
            "--screenshot",
            screenshot.path().to_str().unwrap(),
        ],
        0,
    );
    assert_eq!(event["status"], "succeeded");
    assert_eq!(event["details"]["requested_frames"], 7);
    assert_eq!(event["details"]["status"], "smoke-tested");
    assert_eq!(event["details"]["core"], "fceumm");
    assert_eq!(
        event["details"]["screenshot"],
        screenshot.path().to_str().unwrap()
    );
    assert_eq!(
        event["details"]["screenshot_sha256"]
            .as_str()
            .unwrap()
            .len(),
        64
    );
    assert!(screenshot.path().is_file());
}

#[test]
fn test_keeps_retroarch_directories_in_the_workspace() {
    let temp = TempDir::new().unwrap();
    let seen = temp.path().join("seen.cfg");
    let root = runtime(&temp, &format!("cp \"$3\" '{}'\nexit 1", seen.display()));
    run(&root, &nes(&temp), &[], 1);
    let config = fs::read_to_string(&seen).unwrap();
    for key in [
        "assets_directory",
        "audio_filter_dir",
        "cheat_database_path",
        "content_database_path",
        "core_assets_directory",
        "dynamic_wallpapers_directory",
        "input_remapping_directory",
        "joypad_autoconfig_dir",
        "libretro_directory",
        "libretro_info_path",
        "log_dir",
        "osk_overlay_directory",
        "overlay_directory",
        "playlist_directory",
        "recording_config_directory",
        "recording_output_directory",
        "rgui_config_directory",
        "savefile_directory",
        "savestate_directory",
        "screenshot_directory",
        "system_directory",
        "thumbnails_directory",
        "video_filter_dir",
        "video_shader_dir",
    ] {
        // Relative paths resolve in the workspace, which is RetroArch's current directory.
        let inside = format!("{key} = \"./");
        assert!(
            config.lines().any(|line| line.starts_with(&inside)),
            "{key}: {config}"
        );
    }
}

#[test]
fn test_rejects_non_nes_content_before_spawn() {
    let temp = TempDir::new().expect("temp");
    let marker = temp.child("spawned");
    let runtime = runtime(&temp, &format!("touch '{}'", marker.path().display()));
    let rom = temp.child("not-nes.nes");
    fs::write(rom.path(), b"not an NES ROM!!!").expect("invalid ROM");
    let event = run(&runtime, rom.path(), &[], 1);
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("not an iNES")
    );
    assert!(!marker.path().exists());
}

#[test]
fn test_reports_nonzero_exit_and_missing_png() {
    let temp = TempDir::new().expect("temp");
    let rom = nes(&temp);
    let failed = runtime(&temp, "printf 'runtime failed' >&2\nexit 9");
    let event = run(&failed, &rom, &[], 1);
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("runtime failed")
    );

    fs::remove_dir_all(&failed).expect("replace runtime");
    let missing = runtime(&temp, "exit 0");
    let event = run(&missing, &rom, &[], 1);
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("captured.png")
    );
}

#[test]
fn test_times_out_and_never_clobbers_output() {
    let temp = TempDir::new().expect("temp");
    let runtime = runtime(&temp, "sleep 5");
    let rom = nes(&temp);
    let started = std::time::Instant::now();
    let event = run(&runtime, &rom, &["--timeout", "1"], 1);
    assert!(started.elapsed() < std::time::Duration::from_secs(3));
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("timed out after 1 seconds")
    );

    let output = temp.child("existing.png");
    fs::write(output.path(), b"keep me").expect("existing output");
    let event = run(
        &runtime,
        &rom,
        &["--screenshot", output.path().to_str().expect("output path")],
        1,
    );
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("refusing to overwrite")
    );
    assert_eq!(fs::read(output.path()).unwrap(), b"keep me");
}

#[test]
fn test_dry_run_does_not_require_runtime_or_write() {
    let temp = TempDir::new().expect("temp");
    let output = temp.child("frame.png");
    let missing_rom = temp.child("missing.nes");
    let missing_runtime = temp.child("missing runtime");
    let rom = nes(&temp);
    let event = run(
        missing_runtime.path(),
        &rom,
        &["--dry-run", "--screenshot", output.path().to_str().unwrap()],
        0,
    );
    assert_eq!(event["details"]["dry_run"], true);
    assert_eq!(event["details"]["status"], "planned");
    assert!(!output.path().exists());
    // The real run refuses these, so the plan does too.
    let event = run(
        missing_runtime.path(),
        missing_rom.path(),
        &["--dry-run"],
        1,
    );
    assert!(
        event["error"]["message"]
            .to_string()
            .contains("missing.nes")
    );
    fs::write(output.path(), b"taken").expect("existing output");
    let event = run(
        missing_runtime.path(),
        &rom,
        &["--dry-run", "--screenshot", output.path().to_str().unwrap()],
        1,
    );
    assert!(
        event["error"]["message"]
            .to_string()
            .contains("refusing to overwrite")
    );
}

#[test]
fn test_select_needs_an_archive() {
    let temp = TempDir::new().unwrap();
    let runtime = runtime(&temp, CAPTURE);
    let rom = nes(&temp);
    for extra in [&["-s", "other.nes"][..], &["-s", "other.nes", "--dry-run"]] {
        let event = run(&runtime, &rom, extra, 1);
        assert!(
            event["error"]["message"]
                .to_string()
                .contains("--select picks a file inside an archive"),
            "{event}"
        );
    }
}

/// Packs a runtime as a release archive and returns its path and SHA-256.
fn runtime_archive(temp: &TempDir, runtime: &Path) -> (String, String) {
    let encoder = GzEncoder::new(Vec::new(), DeflateCompression::default());
    let mut builder = tar::Builder::new(encoder);
    builder.append_dir_all(".", runtime).expect("pack runtime");
    let bytes = builder.into_inner().unwrap().finish().unwrap();
    let path = temp.child("runtime.tar.gz");
    fs::write(path.path(), &bytes).expect("runtime archive");
    (path.path().to_str().unwrap().to_owned(), sha256(&bytes))
}

#[test]
fn emulator_install_archive_replaces_a_damaged_runtime() {
    let temp = TempDir::new().unwrap();
    let source = runtime(&temp, "exit 0");
    let (archive, digest) = runtime_archive(&temp, &source);
    let installed = temp.path().join("installed");
    let install = |extra: &[&str], code: i32| {
        let args = [
            &[
                "--json",
                "emulator",
                "install",
                "--runtime-dir",
                installed.to_str().unwrap(),
            ],
            extra,
        ]
        .concat();
        parse_single_json_line(&command_stdout(&args, code))
    };
    let from_archive = ["--archive", &archive, "--sha256", &digest];
    install(&from_archive, 0);
    let retroarch = installed.join("bin/retroarch");
    let good = fs::read(&retroarch).unwrap();

    // An intact runtime is kept when nothing asks for another one.
    let kept = install(&[], 0);
    assert!(
        kept["label"].to_string().contains("already installed"),
        "{kept}"
    );
    let planned = install(&["--dry-run"], 0);
    assert!(
        planned["label"].to_string().contains("already installed"),
        "{planned}"
    );

    fs::write(&retroarch, b"damaged").unwrap();
    let planned_hint = install(&["--dry-run"], 1);
    assert!(
        planned_hint["error"]["message"]
            .to_string()
            .contains("emulator install --force"),
        "{planned_hint}"
    );
    assert_eq!(fs::read(&retroarch).unwrap(), b"damaged");
    let hint = install(&[], 1);
    assert!(
        hint["error"]["message"]
            .to_string()
            .contains("emulator install --force"),
        "{hint}"
    );
    // An archive that fails its check leaves the runtime alone.
    let wrong = "0".repeat(64);
    install(&["--archive", &archive, "--sha256", &wrong], 1);
    assert_eq!(fs::read(&retroarch).unwrap(), b"damaged");

    for extra in [&[][..], &["--force"]] {
        fs::write(&retroarch, b"damaged").unwrap();
        let repaired = install(&[&from_archive[..], extra].concat(), 0);
        assert!(
            repaired["label"]
                .to_string()
                .contains("Installed the emulator runtime"),
            "{repaired}"
        );
        assert_eq!(fs::read(&retroarch).unwrap(), good);
    }
    // Nothing is left beside the runtime.
    let mut names = fs::read_dir(temp.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect::<Vec<_>>();
    names.sort();
    assert_eq!(names, ["installed", "runtime", "runtime.tar.gz"]);

    // Other files in the folder are never replaced, even when it also holds a runtime.
    fs::write(installed.join("notes.txt"), b"mine").unwrap();
    let refused = install(&[&from_archive[..], &["--force"]].concat(), 1);
    assert!(
        refused["error"]["message"]
            .to_string()
            .contains("notes.txt"),
        "{refused}"
    );
    assert_eq!(fs::read(installed.join("notes.txt")).unwrap(), b"mine");
}

#[test]
fn emulator_install_keeps_a_directory_without_a_runtime_manifest() {
    let temp = TempDir::new().unwrap();
    let source = runtime(&temp, "exit 0");
    let (archive, digest) = runtime_archive(&temp, &source);
    let mine = temp.path().join("mine");
    for (file, bytes) in [("cores/mine.so", "core"), ("system/bios.bin", "bios")] {
        fs::create_dir_all(mine.join(file).parent().unwrap()).unwrap();
        fs::write(mine.join(file), bytes).unwrap();
    }
    let args = [
        "--json",
        "emulator",
        "install",
        "--runtime-dir",
        mine.to_str().unwrap(),
        "--archive",
        &archive,
        "--sha256",
        &digest,
    ];
    for extra in [&[][..], &["--dry-run"]] {
        let refused = parse_single_json_line(&command_stdout(&[&args[..], extra].concat(), 1));
        assert!(
            refused["error"]["message"]
                .to_string()
                .contains("no emulator runtime manifest"),
            "{refused}"
        );
    }
    assert_eq!(fs::read(mine.join("cores/mine.so")).unwrap(), b"core");
    assert_eq!(fs::read(mine.join("system/bios.bin")).unwrap(), b"bios");
}

#[test]
fn emulator_install_archive_uses_an_empty_directory() {
    let temp = TempDir::new().unwrap();
    let source = runtime(&temp, "exit 0");
    let (archive, digest) = runtime_archive(&temp, &source);
    let empty = temp.path().join("empty");
    fs::create_dir(&empty).unwrap();
    let args = [
        "--json",
        "emulator",
        "install",
        "--runtime-dir",
        empty.to_str().unwrap(),
        "--archive",
        &archive,
        "--sha256",
        &digest,
    ];
    command_stdout(&[&args[..], &["--dry-run"]].concat(), 0);
    assert_eq!(fs::read_dir(&empty).unwrap().count(), 0);
    command_stdout(&args, 0);
    assert!(empty.join("manifest.json").is_file());
}

#[test]
fn emulator_install_keeps_files_that_are_not_part_of_the_runtime() {
    let temp = TempDir::new().unwrap();
    // Shaped like a release pack: a system file the manifest lists, and licenses it does not.
    let source = runtime(&temp, "exit 0");
    add_core(&source, "gambatte", &["gb"], &[]);
    for file in [
        "licenses/RetroArch-COPYING",
        "licenses/gambatte/COPYING",
        "system/asset.bin",
    ] {
        fs::create_dir_all(source.join(file).parent().unwrap()).unwrap();
        fs::write(source.join(file), b"packed").unwrap();
    }
    let manifest_path = source.join("manifest.json");
    let mut manifest: Value = serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();
    manifest["systemFiles"] =
        serde_json::json!([{"path": "system/asset.bin", "sha256": sha256(b"packed")}]);
    fs::write(&manifest_path, serde_json::to_vec(&manifest).unwrap()).unwrap();
    let (archive, digest) = runtime_archive(&temp, &source);
    let installed = temp.path().join("installed");
    let install = |extra: &[&str], code: i32| {
        let args = [
            &[
                "--json",
                "emulator",
                "install",
                "--runtime-dir",
                installed.to_str().unwrap(),
            ],
            extra,
        ]
        .concat();
        parse_single_json_line(&command_stdout(&args, code))
    };
    let from_archive = ["--archive", &archive, "--sha256", &digest];
    let forced = [&from_archive[..], &["--force"]].concat();
    install(&from_archive, 0);
    fs::write(installed.join(".DS_Store"), b"Finder").unwrap();
    fs::write(installed.join("bin/.DS_Store"), b"Finder").unwrap();
    install(&forced, 0);

    // RetroArch's own core options files, which earlier `test` runs left on Windows.
    let options = installed.join("bin/config/FCEUmm/FCEUmm.opt");
    fs::create_dir_all(options.parent().unwrap()).unwrap();
    fs::write(&options, b"fceumm_region = \"Auto\"").unwrap();
    install(&forced, 0);
    assert!(!options.exists());

    // A real run of `--force` alone downloads, so only its dry run is used here.
    let refused_runs = [
        &from_archive[..],
        &forced,
        &["--force", "--dry-run"],
        &[&from_archive[..], &["--dry-run"]].concat(),
    ];
    let assert_refused = |named: &str| {
        for extra in refused_runs {
            let refused = install(extra, 1);
            let message = refused["error"]["message"].to_string();
            assert!(message.contains(named), "{extra:?}: {refused}");
        }
    };
    for foreign in [
        "bin/.DS_Store.bak",
        ".ds_store",
        "cores/mine.so",
        "system/bios/own.bin",
        "licenses/notes.txt",
        "bin/mine.dll",
        "bin/config/notes.txt",
        "bin/config/FCEUmm.opt",
        "bin/config/FCEUmm/notes.txt",
        "bin/config/FCEUmm/mine.opt",
        "bin/config/FCEUmm/saved/saved.opt",
    ] {
        let path = installed.join(foreign);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, b"mine").unwrap();
        assert_refused(foreign);
        assert_eq!(fs::read(&path).unwrap(), b"mine");
        fs::remove_file(path).unwrap();
    }
    let link = installed.join("system/link");
    std::os::unix::fs::symlink(temp.path(), &link).unwrap();
    assert_refused("system/link");
    assert!(link.is_symlink());
    fs::remove_file(&link).unwrap();

    // A damaged runtime with a readable manifest is repaired.
    let retroarch = installed.join("bin/retroarch");
    let good = fs::read(&retroarch).unwrap();
    fs::write(&retroarch, b"damaged").unwrap();
    fs::remove_file(installed.join(if cfg!(target_os = "macos") {
        "cores/fceumm_libretro.dylib"
    } else {
        "cores/fceumm_libretro.so"
    }))
    .unwrap();
    install(&forced, 0);
    assert_eq!(fs::read(&retroarch).unwrap(), good);

    // A refusal for a damaged runtime states its reason once.
    fs::write(&retroarch, b"damaged").unwrap();
    fs::write(installed.join("bin/mine.dll"), b"mine").unwrap();
    let message = install(&[], 1)["error"]["message"].to_string();
    assert_eq!(
        message.matches("validation failed:").count(),
        1,
        "{message}"
    );
    assert!(message.contains("checksum mismatch"), "{message}");
    assert!(message.contains("bin/mine.dll"), "{message}");
    let human = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["emulator", "install", "--runtime-dir"])
        .arg(&installed)
        .assert()
        .code(1)
        .get_output()
        .stderr
        .clone();
    let human = String::from_utf8(human).unwrap();
    assert!(human.contains("bin/mine.dll"), "{human}");
    assert!(!human.contains("validation failed"), "{human}");
    fs::remove_file(installed.join("bin/mine.dll")).unwrap();
    fs::write(&retroarch, &good).unwrap();

    // Without the manifest nothing shows that a file came from a runtime.
    fs::remove_file(installed.join("manifest.json")).unwrap();
    assert_refused("delete or move the directory");
    let hint = install(&[], 1)["error"]["message"].to_string();
    assert!(!hint.contains("--force"), "{hint}");
    assert_eq!(fs::read(&retroarch).unwrap(), good);
}

fn add_core(runtime: &Path, id: &str, extensions: &[&str], firmware: &[&str]) {
    let extension = if cfg!(target_os = "macos") {
        "dylib"
    } else {
        "so"
    };
    let file = format!("cores/{id}_libretro.{extension}");
    fs::write(runtime.join(&file), b"another core").unwrap();
    let path = runtime.join("manifest.json");
    let mut manifest: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    manifest["schemaVersion"] = serde_json::json!(2);
    manifest["cores"][0]["extensions"] = serde_json::json!(["nes"]);
    manifest["cores"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::json!({
            "id": id, "platform": id, "path": file, "revision": "3".repeat(40),
            "sha256": sha256(b"another core"), "extensions": extensions, "firmware": firmware,
            "options": {"software_renderer": "enabled"}
        }));
    fs::write(path, serde_json::to_vec(&manifest).unwrap()).unwrap();
}

const CAPTURE: &str = r#"
for arg in "$@"; do
  case "$arg" in --max-frames-ss-path=*) shot=${arg#*=};; esac
done
printf '\211PNG\015\012\032\0120000IHDR00000000000000000000IEND' > "$shot"
"#;

#[test]
fn test_stages_only_the_matching_snes_pack_and_accepts_an_explicit_replacement() {
    let temp = TempDir::new().unwrap();
    let runtime = runtime(
        &temp,
        &format!(
            r#"{CAPTURE}
for rom in "$@"; do :; done
base=$(dirname "$rom")
test -f "$base/My Game-1.pcm"
test ! -e "$base/My Game-2.pcm"
test ! -e "$base/Other-2.pcm"
cat "$base/My Game.msu"
"#
        ),
    );
    add_core(&runtime, "snes9x", &["sfc"], &[]);
    let rom = temp.path().join("My Game.sfc");
    let pack = temp.path().join("replacement");
    fs::create_dir(&pack).unwrap();
    fs::write(&rom, [0u8; 32768]).unwrap();
    let track = b"MSU1\0\0\0\0\x01\0\x02\0";
    fs::write(rom.with_extension("msu"), "original").unwrap();
    fs::write(temp.path().join("My Game-01.pcm"), track).unwrap();
    fs::write(temp.path().join("Other-2.pcm"), track).unwrap();
    fs::write(pack.join("New.msu"), "replacement").unwrap();
    fs::write(pack.join("New-1.pcm"), track).unwrap();
    assert_eq!(run(&runtime, &rom, &[], 0)["details"]["stdout"], "original");
    let args = ["--msu1", pack.to_str().unwrap()];
    assert_eq!(
        run(&runtime, &rom, &args, 0)["details"]["stdout"],
        "replacement"
    );
    assert!(
        run(&runtime, &nes(&temp), &args, 1)["error"]["message"]
            .as_str()
            .unwrap()
            .contains("SNES")
    );
}

#[test]
fn multiple_cores_select_by_extension_or_explicit_id() {
    let temp = TempDir::new().unwrap();
    let runtime = runtime(&temp, CAPTURE);
    add_core(&runtime, "gambatte", &["gb"], &[]);
    let rom = temp.child("game.gb");
    fs::write(rom.path(), b"a fake game boy ROM").unwrap();
    assert_eq!(
        run(&runtime, rom.path(), &[], 0)["details"]["core"],
        "gambatte"
    );
    add_core(&runtime, "mgba", &["gb", "gba"], &[]);
    let event = run(&runtime, rom.path(), &[], 1);
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("pass --core")
    );
    assert_eq!(
        run(&runtime, rom.path(), &["--core", "mgba"], 0)["details"]["core"],
        "mgba"
    );
    let event = run(&runtime, rom.path(), &["--core", "missing"], 1);
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("not installed")
    );
}

#[test]
fn firmware_is_required_and_isolated_from_user_files() {
    let temp = TempDir::new().unwrap();
    let runtime = runtime(
        &temp,
        &format!("test -f system/boot.bin\nprintf modified > system/boot.bin\n{CAPTURE}"),
    );
    add_core(&runtime, "handy", &["lnx"], &["boot.bin"]);
    let rom = temp.child("game.lnx");
    fs::write(rom.path(), b"a fake lynx ROM").unwrap();
    let event = run(&runtime, rom.path(), &[], 1);
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("requires firmware")
    );
    let system = temp.child("bios");
    system.create_dir_all().unwrap();
    fs::write(system.child("boot.bin").path(), b"original").unwrap();
    run(
        &runtime,
        rom.path(),
        &["--system-dir", system.path().to_str().unwrap()],
        0,
    );
    assert_eq!(
        fs::read(system.child("boot.bin").path()).unwrap(),
        b"original"
    );
}

#[test]
fn disc_sheets_keep_their_tracks_and_reject_escaping_references() {
    let temp = TempDir::new().unwrap();
    let runtime = runtime(
        &temp,
        &format!("test -f 'content/tracks/track 1.bin'\n{CAPTURE}"),
    );
    add_core(&runtime, "pcsx_rearmed", &["cue", "chd", "iso"], &[]);
    let tracks = temp.child("tracks");
    tracks.create_dir_all().unwrap();
    fs::write(tracks.child("track 1.bin").path(), b"track data").unwrap();
    let cue = temp.child("game.cue");
    fs::write(
        cue.path(),
        "FILE \"tracks/track 1.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    )
    .unwrap();
    run(&runtime, cue.path(), &[], 0);
    fs::write(
        cue.path(),
        "FILE \"../outside.bin\" BINARY\n  TRACK 01 MODE1/2352\n",
    )
    .unwrap();
    let event = run(&runtime, cue.path(), &[], 1);
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("unsafe disc reference")
    );
}

#[test]
fn archive_disc_selection_keeps_tracks_and_does_not_extract_the_disc() {
    let temp = TempDir::new().unwrap();
    let runtime = runtime(
        &temp,
        &format!("test -f content/game.cue\ntest -f content/track.bin\n{CAPTURE}"),
    );
    add_core(&runtime, "pcsx_rearmed", &["cue", "chd", "iso", "m3u"], &[]);
    let archive = temp.child("disc.tar");
    let mut builder = tar::Builder::new(File::create(archive.path()).unwrap());
    for (name, contents) in [
        (
            "game.cue",
            b"FILE \"track.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n".as_slice(),
        ),
        ("track.bin", b"disc track content".as_slice()),
        ("playlist.m3u", b"# playlist\ngame.cue\n".as_slice()),
    ] {
        let mut header = tar::Header::new_gnu();
        header.set_mode(0o644);
        header.set_size(contents.len() as u64);
        header.set_cksum();
        builder.append_data(&mut header, name, contents).unwrap();
    }
    builder.finish().unwrap();
    run(&runtime, archive.path(), &["--select", "game.cue"], 0);
    run(&runtime, archive.path(), &["--select", "playlist.m3u"], 0);
}

#[test]
fn system_directory_symlinks_are_rejected() {
    let temp = TempDir::new().unwrap();
    let runtime = runtime(&temp, CAPTURE);
    let system = temp.child("bios");
    system.create_dir_all().unwrap();
    std::os::unix::fs::symlink(temp.path(), system.child("link").path()).unwrap();
    let rom = nes(&temp);
    let event = run(
        &runtime,
        &rom,
        &["--system-dir", system.path().to_str().unwrap()],
        1,
    );
    assert!(
        event["error"]["message"]
            .as_str()
            .unwrap()
            .contains("symlink")
    );
}
