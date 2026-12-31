use std::sync::atomic::{AtomicU32, Ordering};

use rom_weaver_core::{NoninteractivePrompter, NoopProgressSink, RecordingProgressSink};

use super::*;

/// Monotonic suffix so parallel tests in this file never share a scratch dir.
static SCRATCH_COUNTER: AtomicU32 = AtomicU32::new(0);

fn scratch_dir(label: &str) -> PathBuf {
    let unique = SCRATCH_COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "rw-weave-create-{label}-{}-{unique}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("scratch dir");
    dir
}

fn test_app() -> CliApp {
    CliApp::new(
        Arc::new(NoopProgressSink),
        Arc::new(NoninteractivePrompter),
        false,
        false,
        false,
    )
}

fn reporting_app(sink: Arc<RecordingProgressSink>) -> CliApp {
    CliApp::new(sink, Arc::new(NoninteractivePrompter), true, false, false)
}

fn ips_patch_bytes() -> Vec<u8> {
    let mut bytes = b"PATCH".to_vec();
    bytes.extend_from_slice(&[0x00, 0x00, 0x00]);
    bytes.extend_from_slice(&[0x00, 0x01]);
    bytes.push(0x42);
    bytes.extend_from_slice(b"EOF");
    bytes
}

fn write_fixture(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, bytes).expect("fixture write");
    path
}

/// A minimal command whose only output is `dir/rom-weaver-weave.json`.
fn base_args(dir: &Path) -> WeaveCreateCommand {
    WeaveCreateCommand {
        output: dir.join("rom-weaver-weave.json"),
        ..Default::default()
    }
}

fn checks(pairs: &[(&str, &str)], size: Option<u64>) -> WeaveChecks {
    WeaveChecks {
        checksums: pairs
            .iter()
            .map(|(algorithm, value)| ((*algorithm).to_string(), (*value).to_string()))
            .collect(),
        size,
    }
}

#[test]
fn aligned_metadata_fills_missing_values_with_none() {
    let values: Vec<String> = Vec::new();
    assert_eq!(
        aligned_metadata(&values, 3, "--patch-name").expect("empty is always aligned"),
        vec![None, None, None]
    );
}

#[test]
fn aligned_metadata_wraps_a_matching_length_run() {
    let values = vec!["a".to_string(), "b".to_string()];
    assert_eq!(
        aligned_metadata(&values, 2, "--patch-name").expect("aligned"),
        vec![Some("a".to_string()), Some("b".to_string())]
    );
}

#[test]
fn aligned_metadata_names_the_patches_left_without_a_value() {
    let values = vec!["only".to_string()];
    let error = aligned_metadata(&values, 3, "--patch-name").expect_err("too few values");
    let message = error.to_string();
    assert!(message.contains("no value for --patch #2, #3"), "{message}");
    assert!(
        message.contains("got 1 value(s) for 3 patch(es)"),
        "{message}"
    );
}

#[test]
fn aligned_metadata_names_the_values_without_a_patch() {
    let values = vec!["a".to_string(), "b".to_string(), "c".to_string()];
    let error = aligned_metadata(&values, 1, "--patch-id").expect_err("too many values");
    let message = error.to_string();
    assert!(
        message.contains("value(s) #2, #3 have no matching --patch"),
        "{message}"
    );
}

#[test]
fn required_base_name_reports_a_path_without_a_file_name() {
    assert_eq!(
        required_base_name(Path::new("/games/rom.nes"), "rom").expect("base name"),
        "rom.nes"
    );
    let error = required_base_name(Path::new(".."), "rom").expect_err("no file name");
    assert!(
        error
            .to_string()
            .contains("rom path has no usable file name"),
        "{error}"
    );
}

fn canonicalized_input(
    entry: WeaveChecks,
    baseline: Option<WeaveChecks>,
) -> (WeavePatchEntry, Vec<WeaveCheckState>) {
    let mut rom =
        baseline.map(|checks| serde_json::from_value(json!({ "checks": checks })).expect("ROM"));
    let mut patches =
        vec![serde_json::from_value(json!({ "id": "test", "inputChecks": entry })).expect("patch")];
    let states = canonicalize_weave_check_states(&mut rom, &mut patches, &mut None, None);
    (patches.remove(0), states)
}

fn referenced_checks<'a>(weave: &'a RomWeaverWeave, reference: Option<&str>) -> &'a WeaveChecks {
    let reference = reference.expect("check reference");
    &weave
        .check_states
        .iter()
        .find(|state| state.id == reference)
        .expect("referenced state")
        .checks
}

#[test]
fn authored_checks_without_a_baseline_keep_their_values() {
    let expected = checks(&[("crc32", "deadbeef")], None);
    let (entry, states) = canonicalized_input(expected.clone(), None);
    assert!(entry.input_checks.is_none());
    assert_eq!(states.len(), 1);
    assert_eq!(
        entry.input_checks_ref.as_deref(),
        Some(states[0].id.as_str())
    );
    assert_eq!(states[0].checks, expected);
}

#[test]
fn explicit_rom_dependency_can_share_its_authored_state() {
    let expected = checks(&[("crc32", "deadbeef")], Some(16));
    let mut rom = Some(serde_json::from_value(json!({ "checks": expected })).expect("ROM"));
    let mut patches = vec![
        serde_json::from_value(json!({
            "id": "patch", "input": { "rom": true }, "basis": "base", "inputChecks": expected
        }))
        .expect("patch"),
    ];
    let states = canonicalize_weave_check_states(&mut rom, &mut patches, &mut None, None);
    assert_eq!(states.len(), 1);
    assert_eq!(states[0].checks, expected);
    assert_eq!(patches[0].input_checks_ref, rom.expect("ROM").checks_ref);
}

#[test]
fn equal_checks_without_a_shared_source_keep_distinct_states() {
    let expected = checks(&[("crc32", "deadbeef")], Some(16));
    let (entry, states) = canonicalized_input(expected.clone(), Some(expected.clone()));
    assert_eq!(states.len(), 2);
    assert_ne!(entry.input_checks_ref.as_deref(), Some("rom"));
    assert!(states.iter().all(|state| state.checks == expected));
}

#[test]
fn differing_and_additional_digests_keep_their_authored_values() {
    let baseline = checks(&[("crc32", "deadbeef")], None);
    for expected in [
        checks(&[("crc32", "0badf00d")], None),
        checks(&[("sha1", "deadbeef")], None),
    ] {
        let (entry, states) = canonicalized_input(expected.clone(), Some(baseline.clone()));
        assert_eq!(states.len(), 2);
        assert_eq!(
            states
                .iter()
                .find(|state| Some(&state.id) == entry.input_checks_ref.as_ref())
                .expect("input state")
                .checks,
            expected
        );
    }
}

#[test]
fn different_sizes_keep_distinct_authored_states() {
    let baseline = checks(&[("crc32", "deadbeef")], Some(16));
    let expected = checks(&[("crc32", "deadbeef")], Some(32));
    let (entry, states) = canonicalized_input(expected.clone(), Some(baseline));
    assert_eq!(states.len(), 2);
    assert_eq!(
        states
            .iter()
            .find(|state| Some(&state.id) == entry.input_checks_ref.as_ref())
            .expect("input state")
            .checks,
        expected
    );
}

#[test]
fn final_output_shares_the_last_patch_output_state_without_a_patch_id() {
    let expected = checks(&[("crc32", "deadbeef")], Some(16));
    let mut patches =
        vec![serde_json::from_value(json!({ "outputChecks": expected })).expect("patch")];
    let mut output: Option<WeaveOutput> =
        Some(serde_json::from_value(json!({ "checks": expected })).expect("output"));
    let states = canonicalize_weave_check_states(&mut None, &mut patches, &mut output, None);
    assert_eq!(states.len(), 1);
    assert_eq!(
        output.expect("output").checks_ref,
        patches[0].output_checks_ref
    );
}

#[test]
fn an_authored_output_state_named_output_is_not_duplicated() {
    let expected = checks(&[("crc32", "deadbeef")], Some(16));
    let mut patches = vec![
        serde_json::from_value(json!({ "outputChecks": expected, "outputChecksRef": "output" }))
            .expect("patch"),
    ];
    let mut output: Option<WeaveOutput> =
        Some(serde_json::from_value(json!({ "checks": expected })).expect("output"));
    let states = canonicalize_weave_check_states(&mut None, &mut patches, &mut output, None);
    assert_eq!(states.len(), 1);
    assert_eq!(states[0].id, "output");
    assert_eq!(
        output.expect("output").checks_ref.as_deref(),
        Some("output")
    );
}

#[test]
fn a_differing_output_state_named_output_gets_a_unique_id() {
    let mut patches = vec![
        serde_json::from_value(json!({
            "outputChecks": checks(&[("crc32", "deadbeef")], None),
            "outputChecksRef": "output"
        }))
        .expect("patch"),
    ];
    let mut output: Option<WeaveOutput> = Some(
        serde_json::from_value(json!({ "checks": checks(&[("crc32", "0badf00d")], None) }))
            .expect("output"),
    );
    let states = canonicalize_weave_check_states(&mut None, &mut patches, &mut output, None);
    assert_eq!(states.len(), 2);
    assert_eq!(
        output.expect("output").checks_ref.as_deref(),
        Some("output-2")
    );
}

#[test]
fn checks_tokens_preserve_digests_and_size() {
    let tokens = checks_tokens(&checks(&[("crc32", "deadbeef"), ("md5", "abcd")], Some(16)));
    assert_eq!(tokens, vec!["crc32=deadbeef", "md5=abcd", "size=16"]);
}

#[test]
fn weave_entry_checks_splits_commas_and_trims_blank_tokens() {
    let values = vec![
        " crc32=DEADBEEF , ".to_string(),
        "md5=d41d8cd98f00b204e9800998ecf8427e".to_string(),
    ];
    let parsed = weave_entry_checks(&values, "--expect-out")
        .expect("valid tokens")
        .expect("some checks");
    assert_eq!(
        parsed.checksums.get("crc32").map(String::as_str),
        Some("deadbeef")
    );
    assert_eq!(
        parsed.checksums.get("md5").map(String::as_str),
        Some("d41d8cd98f00b204e9800998ecf8427e")
    );
    assert_eq!(parsed.size, None);
}

#[test]
fn weave_entry_checks_is_none_without_tokens() {
    assert!(
        weave_entry_checks(&[" ".to_string(), ",".to_string()], "--expect-out")
            .expect("blank tokens parse")
            .is_none()
    );
}

#[test]
fn weave_entry_checks_rejects_a_token_without_an_algorithm() {
    let error = weave_entry_checks(&["deadbeef".to_string()], "--patch-input-check")
        .expect_err("missing ALGO=");
    assert!(error.to_string().contains("expected ALGO=HEX"), "{error}");
}

#[test]
fn patch_specs_pass_through_untouched_when_already_built() {
    let args = WeaveCreateCommand {
        patch_specs: vec![WeaveCreatePatchSpec {
            path: PathBuf::from("a.ips"),
            name: Some("Spec".to_string()),
            ..Default::default()
        }],
        patch: vec![PathBuf::from("ignored.ips")],
        ..Default::default()
    };
    let specs = weave_create_patch_specs(&args).expect("specs");
    assert_eq!(specs.len(), 1);
    assert_eq!(specs[0].path, PathBuf::from("a.ips"));
    assert_eq!(specs[0].name.as_deref(), Some("Spec"));
}

#[test]
fn patch_specs_zip_flag_vectors_index_by_index() {
    let args = WeaveCreateCommand {
        patch: vec![PathBuf::from("a.ips"), PathBuf::from("b.ips")],
        patch_id: vec!["one".to_string(), "two".to_string()],
        patch_optional: vec![false, true],
        patch_basis: vec![PatchBasisMode::Auto, PatchBasisMode::Base],
        patch_input_check: vec!["crc32=deadbeef".to_string(), "crc32=0badf00d".to_string()],
        ..Default::default()
    };
    let specs = weave_create_patch_specs(&args).expect("specs");
    assert_eq!(specs.len(), 2);
    assert_eq!(specs[0].id.as_deref(), Some("one"));
    assert_eq!(specs[0].optional, Some(false));
    assert_eq!(specs[0].basis, None, "auto declares no basis");
    assert_eq!(specs[1].basis, Some(PatchInputBasis::Base));
    assert_eq!(specs[1].optional, Some(true));
    assert_eq!(specs[1].input_checks, vec!["crc32=0badf00d".to_string()]);
    assert!(specs[0].output_checks.is_empty());
}

#[test]
fn patch_specs_reject_a_metadata_vector_that_does_not_line_up() {
    let args = WeaveCreateCommand {
        patch: vec![PathBuf::from("a.ips"), PathBuf::from("b.ips")],
        patch_name: vec!["only one".to_string()],
        ..Default::default()
    };
    let error = weave_create_patch_specs(&args).expect_err("misaligned metadata");
    assert!(error.to_string().contains("--patch-name"), "{error}");
}

#[test]
fn write_weave_bytes_creates_the_parent_directory() {
    let dir = scratch_dir("write-parent");
    let output = dir.join("nested/deeper/rom-weaver-weave.json");
    write_weave_bytes(&output, b"{}\n").expect("write");
    assert_eq!(fs::read(&output).expect("read back"), b"{}\n");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn write_weave_bytes_gzips_a_gz_name() {
    let dir = scratch_dir("write-gz");
    let output = dir.join("rom-weaver-weave.json.gz");
    write_weave_bytes(&output, b"{\"version\":1}\n").expect("write");
    let raw = fs::read(&output).expect("read back");
    assert_eq!(&raw[..2], &[0x1F, 0x8B], "gzip magic");
    let mut decoded = Vec::new();
    flate2::read::GzDecoder::new(raw.as_slice())
        .read_to_end(&mut decoded)
        .expect("gunzip");
    assert_eq!(decoded, b"{\"version\":1}\n");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn write_weave_bytes_zstd_encodes_a_zst_name() {
    let dir = scratch_dir("write-zst");
    let output = dir.join("rom-weaver-weave.json.zst");
    write_weave_bytes(&output, b"{\"version\":1}\n").expect("write");
    let raw = fs::read(&output).expect("read back");
    assert_eq!(&raw[..4], &[0x28, 0xB5, 0x2F, 0xFD], "zstd magic");
    let decoded = zstd::stream::decode_all(raw.as_slice()).expect("zstd decode");
    assert_eq!(decoded, b"{\"version\":1}\n");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn write_weave_bytes_refuses_read_only_codecs() {
    let dir = scratch_dir("write-readonly");
    for extension in ["bz2", "xz", "lz4"] {
        let output = dir.join(format!("rom-weaver-weave.json.{extension}"));
        let error = write_weave_bytes(&output, b"{}\n").expect_err("read-only codec");
        assert!(
            error
                .to_string()
                .contains(&format!("`.{extension}` is read-only")),
            "{error}"
        );
        assert!(!output.exists(), "nothing is written for a rejected codec");
    }
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_requires_at_least_one_patch() {
    let dir = scratch_dir("no-patch");
    let app = test_app();
    let args = base_args(&dir);
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("no patches");
    assert!(
        error
            .to_string()
            .contains("weave create requires at least one --patch"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_rejects_an_unknown_checksum_algorithm() {
    let dir = scratch_dir("bad-algo");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        checksum: vec!["sha3".to_string()],
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("unknown algorithm");
    assert!(
        error.to_string().contains("unsupported checksum algorithm"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_rom_without_an_input_rom_is_rejected() {
    let dir = scratch_dir("weave-rom-no-input");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle_rom: Some(dir.join("rom.nes")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("--weave-rom needs --input");
    assert!(
        error.to_string().contains("--weave-rom requires --input"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_rom_with_no_weave_rom_is_rejected() {
    let dir = scratch_dir("weave-rom-conflict");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let rom = write_fixture(&dir, "rom.nes", b"NES\x1a rom bytes");
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom.clone()),
        bundle_rom: Some(rom),
        no_bundle_rom: true,
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("--weave-rom conflicts with --no-weave-rom");
    assert!(
        error
            .to_string()
            .contains("--weave-rom cannot be combined with --no-weave-rom"),
        "{error}"
    );
    assert!(!args.output.exists());
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_warns_when_rom_only_flags_have_no_rom() {
    let dir = scratch_dir("rom-flag-warnings");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        no_bundle_rom: true,
        rom_name: Some("Game.nes".to_string()),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");
    assert_eq!(
        result.warnings,
        vec![
            "--no-weave-rom ignored: no local ROM given with --input".to_string(),
            "--rom-name ignored: no ROM given with --input or --rom-url".to_string(),
        ]
    );
    assert!(result.bundle.rom.is_none());
    assert_eq!(result.bundle.version, WEAVE_VERSION);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_rejects_a_missing_rom_or_patch_path() {
    let dir = scratch_dir("missing-paths");
    let app = test_app();
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());

    let args = WeaveCreateCommand {
        patch: vec![patch.clone()],
        rom: Some(dir.join("absent.nes")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("absent rom");
    assert!(
        error.to_string().contains("rom path does not exist"),
        "{error}"
    );

    let args = WeaveCreateCommand {
        patch: vec![dir.join("absent.ips")],
        ..base_args(&dir)
    };
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("absent patch");
    assert!(
        error.to_string().contains("patch path does not exist"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_hashes_the_rom_and_records_a_path_entry() {
    let dir = scratch_dir("rom-entry");
    let rom = write_fixture(&dir, "game.nes", &[0x00; 32]);
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    let bundle_rom = result.bundle.rom.as_ref().expect("rom entry");
    assert_eq!(bundle_rom.path.as_deref(), Some("game.nes"));
    assert_eq!(bundle_rom.name, None, "a distributed rom needs no name");
    let rom_checks = referenced_checks(&result.bundle, bundle_rom.checks_ref.as_deref());
    assert_eq!(rom_checks.size, Some(32));
    let algorithms: Vec<&str> = rom_checks.checksums.keys().map(String::as_str).collect();
    assert_eq!(algorithms, vec!["crc32", "md5", "sha1"]);
    assert!(result.warnings.is_empty());
    assert!(result.archive_path.is_none());
    assert!(
        result.bundle_path.ends_with("rom-weaver-weave.json"),
        "{}",
        result.bundle_path
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn no_weave_rom_keeps_checks_and_names_the_rom_the_user_must_supply() {
    let dir = scratch_dir("sourceless-rom");
    let rom = write_fixture(&dir, "game.nes", &[0x11; 8]);
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        no_bundle_rom: true,
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    let bundle_rom = result.bundle.rom.as_ref().expect("rom entry");
    assert_eq!(bundle_rom.path, None);
    assert_eq!(bundle_rom.url, None);
    assert_eq!(bundle_rom.name.as_deref(), Some("game.nes"));
    assert!(bundle_rom.checks_ref.is_some());
    assert!(
        !referenced_checks(&result.bundle, bundle_rom.checks_ref.as_deref())
            .checksums
            .is_empty()
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn assume_in_tokens_replace_the_rom_hash_and_size() {
    let dir = scratch_dir("assume-in");
    let rom = write_fixture(&dir, "game.nes", &[0x22; 64]);
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        assume_in: vec!["crc32=deadbeef".to_string(), "size=999".to_string()],
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    let rom_checks = referenced_checks(
        &result.bundle,
        result
            .bundle
            .rom
            .as_ref()
            .and_then(|rom| rom.checks_ref.as_deref()),
    );
    assert_eq!(
        rom_checks.checksums.get("crc32").map(String::as_str),
        Some("deadbeef"),
        "the trusted token wins over hashing the file"
    );
    assert_eq!(rom_checks.size, Some(999));
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_url_only_rom_records_the_url_and_no_checks() {
    let dir = scratch_dir("rom-url");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom_url: Some("https://example.invalid/game.nes".to_string()),
        rom_name: Some("  Game.nes  ".to_string()),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    let bundle_rom = result.bundle.rom.as_ref().expect("rom entry");
    assert_eq!(
        bundle_rom.url.as_deref(),
        Some("https://example.invalid/game.nes")
    );
    assert_eq!(
        bundle_rom.name.as_deref(),
        Some("Game.nes"),
        "name is trimmed"
    );
    assert!(bundle_rom.checks.is_none());
    assert!(bundle_rom.path.is_none());
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_empty_rom_name_suppresses_the_sourceless_default() {
    let dir = scratch_dir("empty-rom-name");
    let rom = write_fixture(&dir, "game.nes", &[0x33; 8]);
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        no_bundle_rom: true,
        rom_name: Some("   ".to_string()),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");
    assert_eq!(
        result.bundle.rom.as_ref().and_then(|rom| rom.name.clone()),
        None
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_weave_rom_override_must_exist() {
    let dir = scratch_dir("weave-rom-missing");
    let rom = write_fixture(&dir, "game.nes", &[0x44; 8]);
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        bundle_rom: Some(dir.join("other.nes")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("absent weave rom");
    assert!(
        error.to_string().contains("weave rom path does not exist"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn duplicate_source_base_names_are_rejected() {
    let dir = scratch_dir("duplicate-names");
    let first = dir.join("one");
    let second = dir.join("two");
    fs::create_dir_all(&first).expect("dir");
    fs::create_dir_all(&second).expect("dir");
    let patch_a = write_fixture(&first, "a.ips", &ips_patch_bytes());
    let patch_b = write_fixture(&second, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch_a, patch_b],
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("aliasing base names");
    assert!(
        error
            .to_string()
            .contains("duplicate source file name `a.ips`"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn entry_checks_are_preserved_as_named_states() {
    let dir = scratch_dir("implied-checks");
    let rom = write_fixture(&dir, "game.nes", &[0x55; 4]);
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let rom_crc = format!(
        "crc32={:08x}",
        rom_weaver_checksum::crc32_bytes(&[0x55_u8; 4])
    );
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        checksum: vec!["crc32".to_string()],
        patch_input_check: vec![rom_crc],
        patch_output_check: vec!["crc32=0badf00d".to_string()],
        output_check: vec!["crc32=0badf00d".to_string()],
        output_name: Some("patched.nes".to_string()),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    let entry = &result.bundle.patches[0];
    assert!(
        entry.input_checks.is_none(),
        "input values live in a named state"
    );
    assert!(
        entry.output_checks.is_none(),
        "output values live in a named state"
    );
    let output = result.bundle.output.as_ref().expect("output block");
    assert_eq!(output.name.as_deref(), Some("patched.nes"));
    assert_eq!(
        referenced_checks(&result.bundle, output.checks_ref.as_deref())
            .checksums
            .get("crc32")
            .map(String::as_str),
        Some("0badf00d")
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn distinct_entry_checks_keep_distinct_named_states() {
    let dir = scratch_dir("kept-checks");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        patch_input_check: vec!["crc32=11111111".to_string()],
        patch_output_check: vec!["crc32=22222222".to_string()],
        output_check: vec!["crc32=33333333".to_string()],
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    let entry = &result.bundle.patches[0];
    assert_eq!(
        referenced_checks(&result.bundle, entry.input_checks_ref.as_deref())
            .checksums
            .get("crc32")
            .map(String::as_str),
        Some("11111111")
    );
    assert_eq!(
        referenced_checks(&result.bundle, entry.output_checks_ref.as_deref())
            .checksums
            .get("crc32")
            .map(String::as_str),
        Some("22222222")
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_patch_with_a_source_url_carries_no_path_entry() {
    let dir = scratch_dir("patch-url");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        patch_source_url: vec!["https://example.invalid/a.ips".to_string()],
        patch_optional: vec![true],
        patch_label: vec!["beta".to_string()],
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    let entry = &result.bundle.patches[0];
    assert_eq!(entry.path, None);
    assert_eq!(entry.url.as_deref(), Some("https://example.invalid/a.ips"));
    assert!(entry.optional);
    assert_eq!(entry.label.as_deref(), Some("beta"));
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_plain_json_weave_file_name_needs_no_auto_detection_warning() {
    let dir = scratch_dir("odd-name");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        output: dir.join("my-weave.json"),
        ..Default::default()
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_alternate_compressed_weave_name_explains_explicit_selection() {
    let dir = scratch_dir("odd-compressed-name");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        output: dir.join("my-weave.json.gz"),
        ..Default::default()
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");
    assert!(
        result
            .warnings
            .iter()
            .any(|warning| warning.contains("pass this file with --weave")),
        "{:?}",
        result.warnings
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_refuses_to_overwrite_an_existing_output() {
    let dir = scratch_dir("overwrite");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let mut args = WeaveCreateCommand {
        patch: vec![patch],
        ..base_args(&dir)
    };
    fs::write(&args.output, b"existing").expect("pre-existing output");
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("existing output");
    assert!(
        error.to_string().contains("refusing to overwrite"),
        "{error}"
    );

    args.force = true;
    app.weave_create_inner(&args, &context)
        .expect("--force overwrites");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_refuses_an_existing_archive_before_writing_the_definition() {
    let dir = scratch_dir("archive-overwrite");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let archive = dir.join("release.zip");
    let existing = b"existing archive";
    fs::write(&archive, existing).expect("pre-existing archive");
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(archive.clone()),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);

    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("existing archive");

    assert!(
        error.to_string().contains("refusing to overwrite"),
        "{error}"
    );
    assert_eq!(fs::read(&archive).expect("archive remains"), existing);
    assert!(!args.output.exists(), "definition was not written");
    fs::remove_dir_all(&dir).ok();
}

// `:` is not a legal Windows file name character, so the fixture only exists on Unix hosts.
#[cfg(not(windows))]
#[test]
fn weave_create_archive_member_names_replace_colons() {
    let dir = scratch_dir("archive-colon-member");
    let patch = write_fixture(&dir, "hack [crc32:1a2b3c4d].ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(dir.join("release.zip")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);

    let result = app.weave_create_inner(&args, &context).expect("create");

    assert_eq!(
        result.bundle.patches[0].path.as_deref(),
        Some("hack [crc32_1a2b3c4d].ips")
    );
    fs::remove_dir_all(&dir).ok();
}

// A member `extract` would rename leaves the definition naming a file that is not there.
#[cfg(not(windows))]
#[test]
fn weave_create_archive_member_names_follow_the_file_name_rule() {
    let dir = scratch_dir("archive-refused-member");
    let patch = write_fixture(&dir, "What?.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(dir.join("release.zip")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);

    let result = app.weave_create_inner(&args, &context).expect("create");

    assert_eq!(result.bundle.patches[0].path.as_deref(), Some("What.ips"));
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_validates_the_archive_format_before_writing_the_definition() {
    let dir = scratch_dir("invalid-archive-format");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(dir.join("release.unknown")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);

    app.weave_create_inner(&args, &context)
        .expect_err("invalid archive format");

    assert!(!args.output.exists(), "definition was not written");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_force_allows_replacing_both_outputs() {
    let dir = scratch_dir("force-archive-overwrite");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let archive = dir.join("release.zip");
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(archive.clone()),
        force: true,
        ..base_args(&dir)
    };
    fs::write(&args.output, b"existing definition").expect("pre-existing definition");
    fs::write(&archive, b"existing archive").expect("pre-existing archive");
    let context = app.context(args.threading.threads);

    app.weave_create_inner(&args, &context)
        .expect("--force replaces both outputs");

    assert_ne!(
        fs::read(&args.output).expect("definition"),
        b"existing definition"
    );
    assert!(fs::read(&archive).expect("archive").starts_with(b"PK"));
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_rejects_aliasing_definition_and_archive_outputs() {
    let dir = scratch_dir("aliasing-outputs");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(dir.join("rom-weaver-weave.json")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);

    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("aliasing outputs");

    assert!(
        error
            .to_string()
            .contains("--output and --weave must name different files"),
        "{error}"
    );
    assert!(!args.output.exists(), "definition was not written");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_rejects_nonexistent_outputs_with_equivalent_paths() {
    let dir = scratch_dir("equivalent-output-paths");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    fs::create_dir_all(dir.join("sub")).expect("subdirectory");
    let output = dir.join("release.zip");
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        output: output.clone(),
        bundle: Some(dir.join("sub").join("..").join("release.zip")),
        ..Default::default()
    };
    let context = app.context(args.threading.threads);

    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("equivalent output paths");

    assert!(
        error
            .to_string()
            .contains("--output and --weave must name different files"),
        "{error}"
    );
    assert!(!output.exists(), "definition was not written");
    fs::remove_dir_all(&dir).ok();
}

#[cfg(unix)]
#[test]
fn weave_create_resolves_symlink_parent_before_comparing_outputs() {
    let dir = scratch_dir("symlink-output-paths");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let real = dir.join("real");
    fs::create_dir_all(real.join("sub")).expect("real subdirectory");
    let link = dir.join("link");
    std::os::unix::fs::symlink(real.join("sub"), &link).expect("symlink");
    let output = real.join("release.zip");
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        output: output.clone(),
        bundle: Some(link.join("..").join("release.zip")),
        ..Default::default()
    };
    let context = app.context(args.threading.threads);

    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("symlink-equivalent output paths");

    assert!(
        error
            .to_string()
            .contains("--output and --weave must name different files"),
        "{error}"
    );
    assert!(!output.exists(), "definition was not written");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn weave_create_checks_the_archive_parent_before_writing_the_definition() {
    let dir = scratch_dir("archive-parent");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let blocked_parent = write_fixture(&dir, "not-a-directory", b"file");
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(blocked_parent.join("release.zip")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);

    app.weave_create_inner(&args, &context)
        .expect_err("archive parent is not writable");

    assert!(!args.output.exists(), "definition was not written");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_schema_ref_is_stamped_at_the_top_of_the_written_weave() {
    let dir = scratch_dir("schema-ref");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        schema_ref: Some(WEAVE_JSON_SCHEMA_URL.to_string()),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");
    assert_eq!(result.bundle.schema.as_deref(), Some(WEAVE_JSON_SCHEMA_URL));
    let written = fs::read_to_string(&args.output).expect("read weave");
    assert!(written.contains("\"$schema\""), "{written}");
    assert!(written.ends_with("}\n"), "weaves end with one newline");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn hash_progress_is_emitted_for_a_rom_larger_than_the_progress_interval() {
    let dir = scratch_dir("hash-progress");
    let rom = write_fixture(
        &dir,
        "game.nes",
        &vec![0x66_u8; (WEAVE_CREATE_PROGRESS_INTERVAL + 4096) as usize],
    );
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let sink = Arc::new(RecordingProgressSink::default());
    let app = reporting_app(sink.clone());
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        checksum: vec!["crc32".to_string()],
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    app.weave_create_inner(&args, &context).expect("create");

    let checksum_events: Vec<_> = sink
        .snapshot()
        .into_iter()
        .filter(|event| event.stage == "checksum")
        .collect();
    assert!(
        checksum_events.len() >= 2,
        "the opening event plus at least one interval update: {checksum_events:?}"
    );
    assert!(
        checksum_events
            .iter()
            .all(|event| event.label == "computing checksums for `game.nes`"),
        "{checksum_events:?}"
    );
    assert_eq!(
        checksum_events
            .last()
            .and_then(|event| event.percent)
            .map(|percent| percent as u32),
        Some(100)
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn bundling_packs_the_weave_rom_and_patches_into_one_archive() {
    let dir = scratch_dir("weave-archive");
    let rom = write_fixture(&dir, "game.nes", &[0x77; 16]);
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let archive = dir.join("weave.zip");
    let args = WeaveCreateCommand {
        patch: vec![patch],
        rom: Some(rom),
        bundle: Some(archive.clone()),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let result = app.weave_create_inner(&args, &context).expect("create");

    assert!(archive.is_file(), "the archive is written");
    assert!(
        result
            .archive_path
            .as_deref()
            .is_some_and(|path| path.ends_with("weave.zip")),
        "{:?}",
        result.archive_path
    );
    let entries = app
        .containers
        .probe(&archive)
        .expect("zip handler")
        .list_entries(
            &ContainerProbeRequest {
                source: archive.clone(),
                split_bin: false,
                parent: None,
            },
            &context,
        )
        .expect("list archive")
        .into_iter()
        .collect::<BTreeSet<_>>();
    assert!(entries.contains("rom-weaver-weave.json"), "{entries:?}");
    assert!(entries.contains("rom-weaver-bundle.json"), "{entries:?}");
    assert!(entries.contains("game.nes"), "{entries:?}");
    assert!(entries.contains("a.ips"), "{entries:?}");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn archive_payload_names_cannot_replace_recipe_members() {
    for name in [
        "rom-weaver-bundle.json",
        "rom-weaver-weave.json",
        "ROM-WEAVER-BUNDLE.JSON",
        "rom-weaver-bundle.json.gz",
        "rom-weaver-weave.json.gz",
    ] {
        let dir = scratch_dir("reserved-recipe-name");
        let rom = write_fixture(&dir, name, &[0x77; 64]);
        let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
        let archive = dir.join("pack.zip");
        let app = test_app();
        let args = WeaveCreateCommand {
            patch: vec![patch],
            rom: Some(rom),
            bundle: Some(archive.clone()),
            output: dir.join("recipe.json"),
            ..Default::default()
        };
        let context = app.context(args.threading.threads);
        let result = app.weave_create_inner(&args, &context).expect("create");
        let payload = result.bundle.rom.as_ref().unwrap().path.as_ref().unwrap();
        assert_ne!(payload, name, "reserved payload name {name}");
        let loaded = app.load_weave_source(&archive).expect("parse archive");
        for member in ["rom-weaver-weave.json", "rom-weaver-bundle.json", payload] {
            let entries: Vec<_> = loaded
                .archive_entries
                .iter()
                .filter(|entry| entry.name == member)
                .collect();
            assert_eq!(entries.len(), 1, "duplicate member {member}");
            let entry = entries[0];
            let bytes = with_regular_archive_file_entry_reader(
                &archive,
                loaded.archive_format.unwrap(),
                entry.index,
                &entry.name,
                |reader| {
                    let mut bytes = Vec::new();
                    reader.read_to_end(&mut bytes)?;
                    Ok(bytes)
                },
            )
            .expect("read archive member");
            if member == payload {
                assert_eq!(bytes, vec![0x77; 64]);
            } else {
                assert_eq!(bytes, loaded.bytes);
            }
        }
        fs::remove_dir_all(&dir).ok();
    }
}

#[test]
fn a_weave_path_without_an_extension_is_rejected() {
    let dir = scratch_dir("weave-no-extension");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let app = test_app();
    let args = WeaveCreateCommand {
        patch: vec![patch],
        bundle: Some(dir.join("weave")),
        ..base_args(&dir)
    };
    let context = app.context(args.threading.threads);
    let error = app
        .weave_create_inner(&args, &context)
        .expect_err("no archive extension");
    assert!(
        error.to_string().contains("creatable archive extension"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_from_spec_fills_every_field_the_flags_left_unset() {
    let dir = scratch_dir("from-spec");
    write_fixture(&dir, "game.nes", &[0x88; 8]);
    write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let spec = write_fixture(
        &dir,
        "spec.json",
        br#"{
            "$schema": "https://example.invalid/schema.json",
            "version": 1,
            "rom": { "path": "game.nes", "name": "Game", "checks": { "checksums": { "crc32": "11111111" } } },
            "patches": [
                {
                    "path": "a.ips",
                    "id": "one",
                    "name": "First",
                    "optional": true,
                    "inputChecks": { "checksums": { "crc32": "11111111" } },
                    "outputChecks": { "checksums": { "crc32": "22222222" } }
                }
            ],
            "output": { "name": "patched.nes", "checks": { "checksums": { "crc32": "33333333" } } }
        }"#,
    );
    let app = test_app();
    let mut args = WeaveCreateCommand {
        from: Some(spec),
        ..base_args(&dir)
    };
    app.apply_weave_create_spec(&mut args).expect("hydrate");

    assert_eq!(
        args.schema_ref.as_deref(),
        Some("https://example.invalid/schema.json")
    );
    assert_eq!(args.rom, Some(dir.join("game.nes")));
    assert_eq!(args.rom_name.as_deref(), Some("Game"));
    assert_eq!(args.output_name.as_deref(), Some("patched.nes"));
    assert_eq!(args.output_check, vec!["crc32=33333333".to_string()]);
    assert_eq!(args.patch_specs.len(), 1);
    let spec_entry = &args.patch_specs[0];
    assert_eq!(spec_entry.path, dir.join("a.ips"));
    assert_eq!(spec_entry.id.as_deref(), Some("one"));
    assert_eq!(spec_entry.optional, Some(true));
    assert_eq!(spec_entry.input_checks, vec!["crc32=11111111".to_string()]);
    assert_eq!(spec_entry.output_checks, vec!["crc32=22222222".to_string()]);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn explicit_flags_win_over_a_from_spec() {
    let dir = scratch_dir("from-spec-override");
    let spec = write_fixture(
        &dir,
        "spec.json",
        br#"{
            "$schema": "https://example.invalid/spec.json",
            "version": 1,
            "rom": { "url": "https://example.invalid/spec.nes", "name": "Spec" },
            "patches": [ { "path": "spec.ips" } ],
            "output": { "name": "spec.nes" }
        }"#,
    );
    let app = test_app();
    let mut args = WeaveCreateCommand {
        from: Some(spec),
        schema_ref: Some("https://example.invalid/flag.json".to_string()),
        rom_url: Some("https://example.invalid/flag.nes".to_string()),
        rom_name: Some("Flag".to_string()),
        output_name: Some("flag.nes".to_string()),
        patch: vec![PathBuf::from("flag.ips")],
        ..base_args(&dir)
    };
    app.apply_weave_create_spec(&mut args).expect("hydrate");

    assert_eq!(
        args.schema_ref.as_deref(),
        Some("https://example.invalid/flag.json")
    );
    assert_eq!(
        args.rom_url.as_deref(),
        Some("https://example.invalid/flag.nes")
    );
    assert_eq!(args.rom_name.as_deref(), Some("Flag"));
    assert_eq!(args.output_name.as_deref(), Some("flag.nes"));
    assert!(
        args.patch_specs.is_empty(),
        "an explicit --patch chain replaces the spec's"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_from_spec_with_an_absolute_patch_path_is_rejected_by_the_schema() {
    let dir = scratch_dir("from-spec-absolute");
    let absolute = dir.join("elsewhere.ips");
    let spec = write_fixture(
        &dir,
        "spec.json",
        format!(
            r#"{{ "version": 1, "patches": [ {{ "path": {} }} ] }}"#,
            serde_json::to_string(&absolute.to_string_lossy()).expect("json string")
        )
        .as_bytes(),
    );
    let app = test_app();
    let mut args = WeaveCreateCommand {
        from: Some(spec),
        ..base_args(&dir)
    };
    let error = app
        .apply_weave_create_spec(&mut args)
        .expect_err("absolute weave paths are refused on parse");
    assert!(
        error
            .to_string()
            .contains("weave path entries must be relative"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_from_spec_rejects_sources_weave_create_cannot_bake() {
    let dir = scratch_dir("from-spec-rejects");
    let app = test_app();

    let checks_only_rom = write_fixture(
        &dir,
        "checks-only.json",
        br#"{ "version": 1, "rom": { "checks": { "checksums": { "crc32": "11111111" } } }, "patches": [ { "path": "a.ips" } ] }"#,
    );
    let mut args = WeaveCreateCommand {
        from: Some(checks_only_rom),
        ..base_args(&dir)
    };
    let error = app
        .apply_weave_create_spec(&mut args)
        .expect_err("checks-only rom");
    assert!(error.to_string().contains("checks-only rom"), "{error}");

    let url_patch = write_fixture(
        &dir,
        "url-patch.json",
        br#"{ "version": 1, "patches": [ { "url": "https://example.invalid/a.ips" } ] }"#,
    );
    let mut args = WeaveCreateCommand {
        from: Some(url_patch),
        ..base_args(&dir)
    };
    let error = app
        .apply_weave_create_spec(&mut args)
        .expect_err("url-only patch");
    assert!(error.to_string().contains("is a url-only entry"), "{error}");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_missing_from_spec_reports_the_path_it_could_not_read() {
    let dir = scratch_dir("from-spec-missing");
    let app = test_app();
    let mut args = WeaveCreateCommand {
        from: Some(dir.join("absent.json")),
        ..base_args(&dir)
    };
    let error = app
        .apply_weave_create_spec(&mut args)
        .expect_err("missing spec");
    assert!(
        error.to_string().contains("failed to read weave spec"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn run_weave_create_reports_the_written_weave_in_its_details() {
    let dir = scratch_dir("run-success");
    let patch = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let sink = Arc::new(RecordingProgressSink::default());
    let app = reporting_app(sink.clone());
    let args = WeaveCreateCommand {
        patch: vec![patch],
        ..base_args(&dir)
    };

    let outcome = app.run_weave_create(args);
    assert_eq!(outcome.exit_code, 0);

    let terminal = sink
        .snapshot()
        .into_iter()
        .next_back()
        .expect("a terminal event");
    assert_eq!(terminal.status, OperationStatus::Succeeded);
    assert!(
        terminal.label.contains("1 patch entry"),
        "singular entry count: {}",
        terminal.label
    );
    let created = terminal
        .details
        .as_ref()
        .and_then(|details| details.get("weave_create"))
        .expect("weave_create details");
    assert_eq!(created["weave"]["version"], json!(WEAVE_VERSION));
    let legacy = &terminal.details.as_ref().expect("details")["bundle_create"];
    assert_eq!(legacy["bundle"], created["weave"]);
    assert_eq!(legacy["bundle_path"], created["weave_path"]);
    let restored: BundleCreateResult =
        serde_json::from_value(legacy.clone()).expect("old typed create reader");
    assert_eq!(restored.bundle.version, WEAVE_VERSION);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn run_weave_create_reports_a_spec_failure_before_anything_is_written() {
    let dir = scratch_dir("run-spec-failure");
    let sink = Arc::new(RecordingProgressSink::default());
    let app = reporting_app(sink.clone());
    let args = WeaveCreateCommand {
        from: Some(dir.join("absent.json")),
        ..base_args(&dir)
    };
    let output = args.output.clone();

    let outcome = app.run_weave_create(args);
    assert_eq!(outcome.exit_code, 1);
    assert!(!output.exists());

    let terminal = sink
        .snapshot()
        .into_iter()
        .next_back()
        .expect("a terminal event");
    assert_eq!(terminal.status, OperationStatus::Failed);
    assert!(
        terminal.label.contains("failed to read weave spec"),
        "{}",
        terminal.label
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn run_weave_create_reports_a_create_failure() {
    let dir = scratch_dir("run-failure");
    let sink = Arc::new(RecordingProgressSink::default());
    let app = reporting_app(sink.clone());
    let args = base_args(&dir);

    let outcome = app.run_weave_create(args);
    assert_eq!(outcome.exit_code, 2);

    let terminal = sink
        .snapshot()
        .into_iter()
        .next_back()
        .expect("a terminal event");
    assert_eq!(terminal.status, OperationStatus::Failed);
    assert!(
        terminal.label.contains("requires at least one --patch"),
        "{}",
        terminal.label
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn plural_patch_entries_are_counted_in_the_success_label() {
    let dir = scratch_dir("run-plural");
    let first = write_fixture(&dir, "a.ips", &ips_patch_bytes());
    let second = write_fixture(&dir, "b.ips", &ips_patch_bytes());
    let sink = Arc::new(RecordingProgressSink::default());
    let app = reporting_app(sink.clone());
    let args = WeaveCreateCommand {
        patch: vec![first, second],
        bundle: Some(dir.join("weave.zip")),
        ..base_args(&dir)
    };

    assert_eq!(app.run_weave_create(args).exit_code, 0);
    let terminal = sink
        .snapshot()
        .into_iter()
        .next_back()
        .expect("a terminal event");
    assert!(
        terminal.label.contains("2 patch entries"),
        "{}",
        terminal.label
    );
    assert!(
        terminal.label.contains("bundled into"),
        "{}",
        terminal.label
    );
    fs::remove_dir_all(&dir).ok();
}
