use std::sync::atomic::{AtomicU32, Ordering};

use rom_weaver_core::{NoninteractivePrompter, RecordingProgressSink};

use super::*;

/// Monotonic suffix so parallel tests in this file never share a scratch dir.
static SCRATCH_COUNTER: AtomicU32 = AtomicU32::new(0);

fn scratch_dir(label: &str) -> PathBuf {
    let unique = SCRATCH_COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "rw-patch-apply-dcp-{label}-{}-{unique}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("scratch dir");
    dir
}

fn app_with_sink() -> (CliApp, Arc<RecordingProgressSink>) {
    let sink = Arc::new(RecordingProgressSink::default());
    let app = CliApp::new(
        sink.clone(),
        Arc::new(NoninteractivePrompter),
        true,
        false,
        false,
    );
    (app, sink)
}

/// `PatchApplyCommand` has no `Default`; the wasm wire deserializes it, so the
/// tests build one the same way and override the fields under test.
fn apply_args(input: &Path, dcp: &Path) -> PatchApplyCommand {
    serde_json::from_value(json!({
        "input": input.to_string_lossy(),
        "patches": [dcp.to_string_lossy()],
        "compress_format": null,
        "emit_bundle": null,
        "tui": false,
    }))
    .expect("patch apply args")
}

fn write_fixture(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, bytes).expect("fixture write");
    path
}

/// Run `patch apply` for a `.dcp`, check its exit code, and return the terminal
/// event's label. Flags that cannot apply to a `.dcp` exit 2, bad files exit 1.
fn failure_label(
    app: &CliApp,
    sink: &RecordingProgressSink,
    args: PatchApplyCommand,
    exit_code: u8,
) -> String {
    let report = app.run_dcp_apply(args, None, &[]);
    let outcome = app.finish("patch-apply", report);
    assert_eq!(outcome.exit_code, exit_code);
    let terminal = sink
        .snapshot()
        .into_iter()
        .next_back()
        .expect("a terminal event");
    assert_eq!(terminal.status, OperationStatus::Failed);
    assert_eq!(terminal.command, "patch-apply");
    terminal.label
}

#[test]
fn a_dcp_cannot_be_chained_with_another_patch() {
    let dir = scratch_dir("chaining");
    let input = write_fixture(&dir, "disc.cue", b"");
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let other = write_fixture(&dir, "other.dcp", b"");
    let (app, sink) = app_with_sink();
    let mut args = apply_args(&input, &dcp);
    args.patches.push(other);

    let label = failure_label(&app, &sink, args, 2);
    assert!(
        label.contains("must be applied on its own (no patch chaining)"),
        "{label}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_rejects_every_byte_level_transform_flag() {
    let dir = scratch_dir("transform-flags");
    let input = write_fixture(&dir, "disc.cue", b"");
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let variants: [fn(&mut PatchApplyCommand); 4] = [
        |args| args.patch_header = vec![PatchApplyHeaderMode::Strip],
        |args| args.output_header = Some(PatchApplyOutputHeaderMode::Strip),
        |args| args.repair_checksum = true,
        |args| args.n64_byte_order = vec![PatchN64ByteOrderMode::BigEndian],
    ];
    for apply_variant in variants {
        let mut args = apply_args(&input, &dcp);
        apply_variant(&mut args);
        let label = failure_label(&app, &sink, args, 2);
        assert!(
            label.contains(
                "cannot be combined with --patch-header strip, --output-header, --repair-checksum, or --n64-byte-order"
            ),
            "{label}"
        );
    }
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_rejects_cheat_codes_and_an_explicit_target() {
    let dir = scratch_dir("codes-and-target");
    let input = write_fixture(&dir, "disc.cue", b"");
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let mut args = apply_args(&input, &dcp);
    args.codes = vec!["01234567 89AB".to_string()];
    let label = failure_label(&app, &sink, args, 2);
    assert!(label.contains("cannot be combined with --code"), "{label}");

    let mut args = apply_args(&input, &dcp);
    args.target = Some("track02".to_string());
    let label = failure_label(&app, &sink, args, 2);
    assert!(label.contains("a .dcp patch ignores --target"), "{label}");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_apply_reports_a_missing_input_or_patch_path() {
    let dir = scratch_dir("missing-paths");
    let input = write_fixture(&dir, "disc.cue", b"");
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let args = apply_args(&dir.join("absent.cue"), &dcp);
    let label = failure_label(&app, &sink, args, 1);
    assert!(
        label.contains("input path does not exist") && label.contains("absent.cue"),
        "{label}"
    );

    let args = apply_args(&input, &dir.join("absent.dcp"));
    let label = failure_label(&app, &sink, args, 1);
    assert!(
        label.contains("input path does not exist") && label.contains("absent.dcp"),
        "{label}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_apply_reports_contradictory_compression_flags() {
    let dir = scratch_dir("compression-flags");
    let input = write_fixture(&dir, "disc.cue", b"");
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let mut args = apply_args(&input, &dcp);
    args.no_compress = true;
    args.compress_format = Some("chd".to_string());
    let label = failure_label(&app, &sink, args, 2);
    assert!(
        label.contains("--no-compress cannot be combined with --compress-format"),
        "{label}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_apply_reports_an_unresolvable_compression_plan() {
    let dir = scratch_dir("compression-plan");
    let input = write_fixture(&dir, "disc.cue", b"");
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let mut args = apply_args(&input, &dcp);
    args.output = Some(dir.join("out.chd"));
    args.compress_format = Some("not-a-container-format".to_string());
    let label = failure_label(&app, &sink, args, 2);
    assert!(
        label.contains("requested output format is not registered"),
        "{label}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_apply_requires_a_disc_sheet_input() {
    let dir = scratch_dir("not-a-sheet");
    let input = write_fixture(&dir, "game.iso", &[0x00; 64]);
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let mut args = apply_args(&input, &dcp);
    args.output = Some(dir.join("out.chd"));
    let label = failure_label(&app, &sink, args, 1);
    assert!(
        label.contains("requires a disc-sheet (.cue/.gdi) input"),
        "{label}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_apply_reports_a_disc_sheet_that_cannot_be_resolved() {
    let dir = scratch_dir("broken-sheet");
    let input = write_fixture(
        &dir,
        "disc.cue",
        b"FILE \"track01.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let mut args = apply_args(&input, &dcp);
    args.output = Some(dir.join("out.chd"));
    let label = failure_label(&app, &sink, args, 1);
    assert!(
        label.contains("track01.bin"),
        "the missing track is named: {label}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_dcp_dry_run_refuses_what_the_run_refuses() {
    let dir = scratch_dir("dry-run");
    let input = write_fixture(&dir, "disc.cue", b"");
    let dcp = write_fixture(&dir, "mod.dcp", b"");
    let (app, sink) = app_with_sink();

    let variants: [fn(&mut PatchApplyCommand); 11] = [
        |args| args.patches.push(args.patches[0].clone()),
        |args| args.expect_in = vec!["crc32=00000000".to_string()],
        |args| args.expect_out = vec!["crc32=00000000".to_string()],
        |args| args.patch_input_check = vec!["crc32=00000000".to_string()],
        |args| args.patch_header = vec![PatchApplyHeaderMode::Strip],
        |args| args.output_header = Some(PatchApplyOutputHeaderMode::Strip),
        |args| args.repair_checksum = true,
        |args| args.n64_byte_order = vec![PatchN64ByteOrderMode::BigEndian],
        |args| args.codes = vec!["01234567 89AB".to_string()],
        |args| args.target = Some("track02".to_string()),
        |args| {
            args.no_compress = true;
            args.compress_format = Some("chd".to_string());
        },
    ];
    for apply_variant in variants {
        let mut args = apply_args(&input, &dcp);
        args.output = Some(dir.join("out.cue"));
        apply_variant(&mut args);
        let run = failure_label(&app, &sink, args.clone(), 2);

        let outcome = app.plan_patch_apply_dry_run(&args);
        let events = sink.snapshot();
        let planned = events.last().expect("a terminal event");
        assert_eq!(outcome.exit_code, 2, "{run}");
        assert_eq!(planned.status, OperationStatus::Failed);
        assert_eq!(planned.label, run);
    }
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_archive_applies_as_a_dcp_only_when_that_is_its_one_patch() {
    let dir = scratch_dir("archived");
    let input = write_fixture(&dir, "disc.cue", b"");
    let (app, _) = app_with_sink();
    for (name, entries, expected) in [
        ("dcp.zip", &["mod.dcp", "readme.txt"][..], true),
        ("no-patch.zip", &["readme.txt"][..], false),
        ("two.zip", &["a.dcp", "b.dcp"][..], false),
        ("mixed.zip", &["mod.dcp", "other.ips"][..], false),
    ] {
        let mut zip = b"".to_vec();
        let mut central = Vec::new();
        for entry in entries {
            let offset = zip.len() as u32;
            let name_len = (entry.len() as u16).to_le_bytes();
            zip.extend_from_slice(b"PK\x03\x04\x14\0\0\0\0\0\0\0\0\0");
            zip.extend_from_slice(&[0; 12]);
            zip.extend_from_slice(&name_len);
            zip.extend_from_slice(&[0; 2]);
            zip.extend_from_slice(entry.as_bytes());
            central.extend_from_slice(b"PK\x01\x02\x14\0\x14\0\0\0\0\0\0\0\0\0");
            central.extend_from_slice(&[0; 12]);
            central.extend_from_slice(&name_len);
            central.extend_from_slice(&[0; 12]);
            central.extend_from_slice(&offset.to_le_bytes());
            central.extend_from_slice(entry.as_bytes());
        }
        let central_offset = zip.len() as u32;
        zip.extend_from_slice(&central);
        zip.extend_from_slice(b"PK\x05\x06\0\0\0\0");
        for _ in 0..2 {
            zip.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        }
        zip.extend_from_slice(&(central.len() as u32).to_le_bytes());
        zip.extend_from_slice(&central_offset.to_le_bytes());
        zip.extend_from_slice(&[0; 2]);
        let archive = write_fixture(&dir, name, &zip);
        assert_eq!(
            app.applies_dcp(&apply_args(&input, &archive)),
            expected,
            "{name}"
        );
    }
    let _ = fs::remove_dir_all(&dir);
}
