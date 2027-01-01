use std::fs;

use assert_cmd::Command;
use assert_fs::{TempDir, fixture::PathChild};
use serde_json::Value;

fn command() -> Command {
    let mut command = Command::cargo_bin("rom-weaver").expect("binary");
    command
        .env_remove("ROM_WEAVER_LOG")
        .env_remove("RUST_LOG")
        .env_remove("CLICOLOR_FORCE")
        .env("TERM", "dumb");
    command
}

#[test]
fn man_install_logs_a_json_diagnostic_only_when_verbose() {
    let temp = TempDir::new().expect("temp directory");
    for (flags, logs) in [
        (&[][..], false),
        (&["-v"][..], true),
        (&["-vv"][..], true),
        (&["--quiet"][..], false),
    ] {
        let output = command()
            .args(["man", "checksum", "--install", "--json", "--man-dir"])
            .arg(temp.path())
            .args(flags)
            .assert()
            .success()
            .get_output()
            .clone();
        let stderr = String::from_utf8(output.stderr).expect("utf8");
        assert_eq!(
            stderr.contains("installed 1 man page to"),
            logs,
            "{flags:?}: {stderr}"
        );
    }
}

#[test]
fn json_is_one_complete_document_with_optional_stderr_progress() {
    let temp = TempDir::new().expect("temp directory");
    let input = temp.child("game.bin");
    fs::write(input.path(), b"hello world").expect("fixture");
    for flags in [vec![], vec!["--progress"], vec!["--progress", "--quiet"]] {
        let output = command()
            .arg("checksum")
            .arg(input.path())
            .args(["-a", "crc32", "--json"])
            .args(&flags)
            .assert()
            .success()
            .get_output()
            .clone();
        let report: Value = serde_json::from_slice(&output.stdout).expect("one JSON document");
        assert_eq!(report["details"]["checksums"]["crc32"], "0d4a1185");
        assert_eq!(report["details"]["size"], 11);
        assert!(report["details"]["checksum_variants"].is_array());
        assert_eq!(report["status"], "succeeded");
        assert_eq!(report["exit_code"], 0);
        assert_eq!(report["schema_version"], 1);
        if flags == ["--progress"] {
            let events: Vec<Value> = String::from_utf8_lossy(&output.stderr)
                .lines()
                .map(|line| serde_json::from_str(line).expect("JSON progress"))
                .collect();
            assert!(!events.is_empty());
            assert!(events.iter().all(|event| event["status"] == "running"));
            assert!(!output.stderr.contains(&0x1b));
            assert!(!output.stderr.contains(&b'\r'));
        } else {
            assert!(output.stderr.is_empty(), "{output:?}");
        }
    }
}

#[test]
fn jsonl_keeps_the_explicit_event_stream() {
    let temp = TempDir::new().expect("temp directory");
    let input = temp.child("game.bin");
    fs::write(input.path(), b"hello world").expect("fixture");
    let output = command()
        .arg("checksum")
        .arg(input.path())
        .args(["-a", "crc32", "--jsonl"])
        .assert()
        .success()
        .get_output()
        .clone();
    let events: Vec<Value> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|line| serde_json::from_str(line).expect("JSON event"))
        .collect();
    assert!(events.iter().any(|event| event["status"] == "running"));
    assert_eq!(events.last().expect("result")["status"], "succeeded");
    assert!(output.stderr.is_empty());
}

#[test]
fn every_native_error_path_honors_json() {
    for args in [
        vec!["--json", "checksum", "--bad-option"],
        vec!["checksum", "--bad-option", "--json"],
        vec!["man", "missing", "--json"],
        vec!["compress", "missing.bin", "-o", "-", "--json"],
        vec![
            "compress",
            "-",
            "-o",
            "out.zip",
            "--stdin-name",
            "../bad",
            "--json",
        ],
        vec!["checksum", "-", "--digest", "--jsonl"],
        vec!["--json", "--jsonl", "formats"],
    ] {
        let output = command().args(&args).assert().code(2).get_output().clone();
        let report: Value = serde_json::from_slice(&output.stdout).expect("JSON usage error");
        assert_eq!(report["status"], "failed", "{args:?}: {report}");
        let error = report
            .get("error")
            .or_else(|| report["details"].get("error"))
            .expect("error");
        assert!(error["code"].is_string());
        assert_eq!(error["exit_code"], 2);
        assert!(output.stderr.is_empty(), "{args:?}: {output:?}");
    }
}

#[test]
fn missing_file_has_a_structured_failure_without_progress() {
    let temp = TempDir::new().expect("temp directory");
    let output = command()
        .arg("checksum")
        .arg(temp.child("missing.bin").path())
        .arg("--json")
        .assert()
        .code(1)
        .get_output()
        .clone();
    let report: Value = serde_json::from_slice(&output.stdout).expect("JSON failure");
    assert_eq!(report["status"], "failed");
    assert_eq!(report["exit_code"], 1);
    assert!(
        report["error"]["message"]
            .as_str()
            .expect("message")
            .contains("missing.bin")
    );
    assert!(output.stderr.is_empty());
}

#[test]
fn generated_assets_and_early_exits_honor_json() {
    for (args, field) in [
        (vec!["completions", "bash", "--json"], "content"),
        (vec!["man", "checksum", "--json"], "content"),
        (vec!["weave", "schema", "--json"], "schema"),
        (vec!["--json", "--help"], "content"),
        (vec!["checksum", "--help", "--json"], "content"),
        (vec!["--json", "--version"], "version"),
    ] {
        let output = command()
            .args(&args)
            .assert()
            .success()
            .get_output()
            .clone();
        let report: Value = serde_json::from_slice(&output.stdout).expect("JSON asset");
        assert!(!report["details"][field].is_null(), "{args:?}: {report}");
        assert_eq!(report["exit_code"], 0);
        assert!(output.stderr.is_empty());
    }
}

/// A pipe with no room left, so the first write to it blocks. Returns the read and write ends.
#[cfg(target_os = "linux")]
fn full_pipe() -> (std::os::fd::OwnedFd, std::fs::File) {
    use std::fs::File;
    use std::io::Write;
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};

    let mut ends = [0; 2];
    // SAFETY: `ends` holds the two descriptors pipe() writes.
    assert_eq!(unsafe { libc::pipe(ends.as_mut_ptr()) }, 0);
    // SAFETY: both descriptors are open and owned by nothing else.
    let (reader, write_end) =
        unsafe { (OwnedFd::from_raw_fd(ends[0]), OwnedFd::from_raw_fd(ends[1])) };
    let mut writer = File::from(write_end);
    let set_flags = |file: &File, flags: libc::c_int| {
        // SAFETY: the descriptor is open for as long as `file` lives.
        assert!(unsafe { libc::fcntl(file.as_raw_fd(), libc::F_SETFL, flags) } >= 0);
    };
    set_flags(&writer, libc::O_NONBLOCK);
    for size in [4096, 1] {
        while writer.write(&vec![b' '; size]).is_ok() {}
    }
    set_flags(&writer, 0);
    (reader, writer)
}

/// Wait until the process handles SIGINT. Without its handler the first signal would end it.
#[cfg(target_os = "linux")]
fn wait_for_ctrl_c_handler(pid: u32) {
    use std::time::{Duration, Instant};

    // `SigCgt` is the mask of handled signals, and bit 1 is SIGINT.
    let handles_ctrl_c = || {
        let status = fs::read_to_string(format!("/proc/{pid}/status")).expect("proc");
        let mask = status
            .lines()
            .find_map(|line| line.strip_prefix("SigCgt:"))
            .expect("signal mask");
        u64::from_str_radix(mask.trim(), 16).expect("hex mask") & 0b10 != 0
    };
    let deadline = Instant::now() + Duration::from_secs(60);
    while !handles_ctrl_c() {
        assert!(Instant::now() < deadline, "the run never got its handler");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// The exit status of `child`, or `None` after killing it because it outlived `timeout`.
#[cfg(target_os = "linux")]
fn wait_or_kill(
    child: &mut std::process::Child,
    timeout: std::time::Duration,
) -> Option<std::process::ExitStatus> {
    let deadline = std::time::Instant::now() + timeout;
    loop {
        if let Some(status) = child.try_wait().expect("status") {
            return Some(status);
        }
        if std::time::Instant::now() > deadline {
            child.kill().expect("stop the stuck run");
            child.wait().expect("wait");
            return None;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

/// A second Ctrl-C ends a run whose reader stopped reading. This holds when stderr goes there too.
#[cfg(target_os = "linux")]
#[test]
fn a_second_ctrl_c_ends_a_run_whose_reader_stopped_reading() {
    use std::os::unix::process::CommandExt;
    use std::process::Stdio;
    use std::time::Duration;

    let temp = TempDir::new().expect("temp directory");
    let input = temp.child("game.bin");
    fs::write(input.path(), b"hello world").expect("fixture");
    for (mode, stderr_stalls) in [
        ("--jsonl", false),
        ("--json", false),
        ("--jsonl", true),
        ("-vvv", true),
    ] {
        let (_reader, writer) = full_pipe();
        let mut command = std::process::Command::new(assert_cmd::cargo::cargo_bin!("rom-weaver"));
        command
            .arg("checksum")
            .arg(input.path())
            .args(["-a", "crc32", mode])
            .stderr(if stderr_stalls {
                Stdio::from(writer.try_clone().expect("pipe"))
            } else {
                Stdio::null()
            })
            .stdout(Stdio::from(writer));
        // The runner can start tests with SIGINT ignored.
        // SAFETY: only async-signal-safe signal() runs between fork and exec.
        unsafe {
            command.pre_exec(|| {
                libc::signal(libc::SIGINT, libc::SIG_DFL);
                Ok(())
            });
        }
        let mut child = command.spawn().expect("spawn checksum");
        wait_for_ctrl_c_handler(child.id());
        for _ in 0..2 {
            // SAFETY: the child is not reaped yet and SIGINT is a valid signal.
            unsafe { libc::kill(child.id() as i32, libc::SIGINT) };
            std::thread::sleep(Duration::from_millis(100));
        }

        let status = wait_or_kill(&mut child, Duration::from_secs(20));
        let status = status.unwrap_or_else(|| {
            panic!("two Ctrl-C did not end {mode}, stderr stalled: {stderr_stalls}")
        });
        assert_eq!(status.code(), Some(130), "{mode} {stderr_stalls}");
    }
}
