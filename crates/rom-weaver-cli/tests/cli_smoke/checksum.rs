use super::shared::*;

fn checksum_variant_rows(json: &Value) -> &Vec<Value> {
    json["details"]["checksum_variants"]
        .as_array()
        .unwrap_or_else(|| panic!("checksum variant rows in {json}"))
}

fn checksum_variant_row<'a>(json: &'a Value, id: &str) -> &'a Value {
    checksum_variant_rows(json)
        .iter()
        .find(|row| row["id"] == id)
        .unwrap_or_else(|| panic!("missing checksum variant row {id}"))
}

fn checksum_variant_ids(json: &Value) -> Vec<&str> {
    checksum_variant_rows(json)
        .iter()
        .map(|row| row["id"].as_str().expect("variant id"))
        .collect()
}

fn assert_no_checksum_variants(json: &Value) {
    assert!(
        json["details"]["checksum_variants"].is_null(),
        "legacy checksum path should not include variants: {json}"
    );
}

fn checksum_value_no_trim_fix(path: &std::path::Path, algorithm: &str) -> String {
    let output = command_stdout(
        &[
            "checksum",
            "--input",
            path.to_str().expect("path"),
            "--algo",
            algorithm,
            "--no-trim-fix",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    label_digest_value(label, algorithm)
        .expect("checksum value in label")
        .to_string()
}

fn assert_streamed_multi_checksum(output: &[u8], source: &Path, source_label: &str) {
    let events = parse_json_lines(output);
    let terminal = events.last().expect("terminal checksum event");
    assert_eq!(terminal["command"], "checksum");
    assert_eq!(terminal["status"], "succeeded");
    assert_eq!(
        terminal["details"]["size"],
        fs::metadata(source).expect("payload size").len()
    );
    assert_eq!(
        terminal["details"]["file_name"],
        source
            .file_name()
            .expect("payload name")
            .to_string_lossy()
            .as_ref()
    );

    let expected_sha1 = checksum_value(source, "sha1");
    let expected_crc32 = checksum_value(source, "crc32");
    let label = terminal["label"].as_str().expect("label");
    assert!(label.starts_with(&format!("sha1={expected_sha1} crc32={expected_crc32};")));
    assert_eq!(label.matches("sha1=").count(), 1);
    assert!(label.contains(source_label));
    assert!(!label.contains("checksum source resolved via"));
    assert_eq!(terminal["details"]["checksums"]["sha1"], expected_sha1);
    assert_eq!(terminal["details"]["checksums"]["crc32"], expected_crc32);
    assert!(events.iter().any(|event| {
        event["status"] == "running"
            && event["stage"] == "checksum"
            && event["label"] == "computing 3 checksum algorithm(s)"
            && event["percent"].as_f64() == Some(100.0)
    }));
}

fn checksum_test_n64_byte_swapped(bytes: &[u8]) -> Vec<u8> {
    let mut swapped = bytes.to_vec();
    for word in swapped.chunks_exact_mut(4) {
        word.swap(0, 1);
        word.swap(2, 3);
    }
    swapped
}

fn checksum_test_n64_little_endian(bytes: &[u8]) -> Vec<u8> {
    let mut little_endian = bytes.to_vec();
    for word in little_endian.chunks_exact_mut(4) {
        word.reverse();
    }
    little_endian
}

fn checksum_test_n64_header_crc(bytes: &[u8]) -> (u32, u32) {
    let seed = 0xF8CA4DDCu32;
    let mut t1 = seed;
    let mut t2 = seed;
    let mut t3 = seed;
    let mut t4 = seed;
    let mut t5 = seed;
    let mut t6 = seed;

    for offset in (0x1000usize..0x101000usize).step_by(4) {
        let d = u32::from_be_bytes([
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        ]);
        if t6.wrapping_add(d) < t6 {
            t4 = t4.wrapping_add(1);
        }
        t6 = t6.wrapping_add(d);
        t3 ^= d;

        let shift = d & 0x1F;
        let rotated = if shift == 0 { d } else { d.rotate_left(shift) };

        t5 = t5.wrapping_add(rotated);
        if t2 > d {
            t2 ^= rotated;
        } else {
            t2 ^= t6 ^ d;
        }
        t1 = t1.wrapping_add(t5 ^ d);
    }

    (t6 ^ t4 ^ t3, t5 ^ t2 ^ t1)
}

#[test]
fn checksum_reports_auto_thread_mode() {
    let temp = setup_temp_dir();
    temp.child("sample.bin")
        .write_str("placeholder")
        .expect("fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--threads",
            "auto",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["family"], "checksum");
    assert_eq!(json["format"], "native");
    assert_eq!(json["thread_mode"], "auto");
    assert!(
        json["requested_threads"]
            .as_u64()
            .expect("requested threads")
            >= 1
    );
    assert!(
        json["effective_threads"]
            .as_u64()
            .expect("effective threads")
            <= 2
    );
    assert_eq!(
        json["used_parallelism"]
            .as_bool()
            .expect("parallelism flag"),
        json["effective_threads"]
            .as_u64()
            .expect("effective threads")
            > 1
    );
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("crc32="));
    assert!(label.contains("sha1="));
}

#[test]
fn checksum_reports_thread_fallback_when_thread_pool_build_fails() {
    let temp = setup_temp_dir();
    let input = temp.child("large.bin");
    fs::write(input.path(), vec![0x5au8; 8 * 1024 * 1024]).expect("fixture");

    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .env("ROM_WEAVER_TEST_THREAD_POOL_FAIL", "multi")
        .args([
            "checksum",
            "--input",
            input.path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "md5",
            "--algo",
            "sha1",
            "--threads",
            "8",
            "--start",
            "0",
            "--json",
        ])
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["effective_threads"], 1);
    assert_eq!(json["used_parallelism"], false);
    assert_eq!(json["thread_fallback"], true);
    let reason = json["thread_fallback_reason"]
        .as_str()
        .expect("thread fallback reason");
    assert!(
        reason.contains("forced thread pool build failure"),
        "{reason}"
    );
}

#[test]
fn checksum_reports_small_files_as_single_threaded_in_every_event() {
    let temp = setup_temp_dir();
    temp.child("sample.bin")
        .write_str("small enough to hash inline")
        .expect("fixture");

    let events = run_json_events(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--threads",
            "4",
            "--jsonl",
        ],
        0,
    );

    let running = events
        .iter()
        .filter(|event| event["stage"] == "checksum" && event["status"] == "running")
        .collect::<Vec<_>>();
    assert!(!running.is_empty(), "expected checksum progress events");
    let terminal = events.last().expect("terminal event");
    assert_eq!(terminal["status"], "succeeded");
    for event in running.into_iter().chain([terminal]) {
        assert_eq!(event["effective_threads"], 1, "event: {event}");
        assert_eq!(event["used_parallelism"], false, "event: {event}");
    }
}

/// Asserts that the running `prepare` and `checksum` events and the terminal report all show the
/// single inline thread the hash ran with.
fn assert_checksum_events_single_threaded(events: &[Value]) {
    let terminal = events.last().expect("terminal event");
    assert_eq!(terminal["status"], "succeeded", "terminal: {terminal}");
    let running = events
        .iter()
        .filter(|event| {
            event["status"] == "running"
                && (event["stage"] == "prepare" || event["stage"] == "checksum")
        })
        .collect::<Vec<_>>();
    assert!(
        running.iter().any(|event| event["stage"] == "checksum"),
        "expected checksum progress events"
    );
    for event in running.into_iter().chain([terminal]) {
        assert_eq!(event["effective_threads"], 1, "event: {event}");
        assert_eq!(event["used_parallelism"], false, "event: {event}");
    }
}

#[test]
fn checksum_reports_streamed_containers_as_single_threaded_in_every_event() {
    let temp = setup_temp_dir();
    fs::write(temp.child("game.bin").path(), vec![0x5a; 8 * 1024]).expect("payload fixture");
    let compressed = temp.child("game.bin.gz");
    write_gzip_fixture(temp.child("game.bin").path(), compressed.path());

    let events = run_json_events(
        &[
            "checksum",
            "--input",
            compressed.path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--threads",
            "4",
            "--jsonl",
        ],
        0,
    );

    let label = events.last().expect("terminal event")["label"]
        .as_str()
        .expect("label")
        .to_string();
    assert!(
        label.contains("checksum source streamed from gz container"),
        "{label}"
    );
    assert_checksum_events_single_threaded(&events);
}

#[test]
fn checksum_reports_a_failed_streamed_container_as_single_threaded() {
    let temp = setup_temp_dir();
    fs::write(temp.child("game.bin").path(), vec![0x5a; 256 * 1024]).expect("payload fixture");
    let compressed = temp.child("game.bin.gz");
    write_gzip_fixture(temp.child("game.bin").path(), compressed.path());
    let gzip = fs::read(compressed.path()).expect("read gzip fixture");
    fs::write(compressed.path(), &gzip[..gzip.len() / 2]).expect("truncate gzip fixture");

    let events = run_json_events(
        &[
            "checksum",
            "--input",
            compressed.path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--threads",
            "4",
            "--jsonl",
        ],
        1,
    );

    let terminal = events.last().expect("terminal event");
    assert_eq!(terminal["status"], "failed", "terminal: {terminal}");
    let prepare = events
        .iter()
        .find(|event| event["status"] == "running" && event["stage"] == "prepare")
        .expect("prepare event");
    for event in [prepare, terminal] {
        assert_eq!(event["effective_threads"], 1, "event: {event}");
        assert_eq!(event["used_parallelism"], false, "event: {event}");
    }
}

#[test]
fn checksum_range_reports_the_plan_it_runs_in_every_event() {
    let temp = setup_temp_dir();
    fs::write(temp.child("sample.bin").path(), vec![0xa5; 64 * 1024]).expect("fixture");

    let events = run_json_events(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--start",
            "0",
            "--length",
            "32768",
            "--threads",
            "4",
            "--jsonl",
        ],
        0,
    );

    assert_checksum_events_single_threaded(&events);
}

#[test]
fn checksum_supports_sha256_blake3_and_crc32c() {
    let temp = setup_temp_dir();
    temp.child("sample.bin")
        .write_str("hello world")
        .expect("fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--algo",
            "blake3",
            "--algo",
            "crc32c",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["family"], "checksum");
    assert_eq!(json["format"], "native");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    assert!(
        label.contains("sha256=b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9")
    );
    assert!(
        label.contains("blake3=d74981efa70a0c880b8d8c1985d075dbcbf679b99a5f9914e5aaf96b831a9e24")
    );
    assert!(label.contains("crc32c=c99465aa"));
}

#[test]
fn checksum_auto_extract_resolves_nested_container_payload() {
    let temp = setup_temp_dir();
    let payload = (0..32_768)
        .map(|index| (index % 211) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");

    let inner = temp.child("inner.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            inner.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let outer = temp.child("outer.7z");
    command_stdout(
        &[
            "compress",
            "--input",
            inner.path().to_str().expect("path"),
            "--format",
            "7z",
            "--output",
            outer.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let expected = checksum_value(temp.child("game.bin").path(), "sha1");
    let output = command_stdout(
        &[
            "checksum",
            "--input",
            outer.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    let actual = label_digest_value(label, "sha1").expect("sha1 digest");
    assert_eq!(actual, expected);
    assert!(label.contains("checksum source resolved via 2 container extract step(s)"));
}

#[test]
fn checksum_no_extract_hashes_container_bytes() {
    let temp = setup_temp_dir();
    let payload = (0..24_576)
        .map(|index| (index % 199) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");

    let inner = temp.child("inner.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            inner.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let outer = temp.child("outer.7z");
    command_stdout(
        &[
            "compress",
            "--input",
            inner.path().to_str().expect("path"),
            "--format",
            "7z",
            "--output",
            outer.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let expected_payload = checksum_value(temp.child("game.bin").path(), "sha1");

    let auto_output = command_stdout(
        &[
            "checksum",
            "--input",
            outer.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );
    let auto_label = parse_single_json_line(&auto_output)["label"]
        .as_str()
        .expect("label")
        .to_string();
    let auto_digest = label_digest_value(&auto_label, "sha1")
        .expect("auto digest")
        .to_string();

    let raw_output = command_stdout(
        &[
            "checksum",
            "--input",
            outer.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--no-extract",
            "--json",
        ],
        0,
    );
    let raw_label = parse_single_json_line(&raw_output)["label"]
        .as_str()
        .expect("label")
        .to_string();
    let raw_digest = label_digest_value(&raw_label, "sha1")
        .expect("raw digest")
        .to_string();

    assert_eq!(auto_digest, expected_payload);
    assert_ne!(raw_digest, auto_digest);
}

#[test]
fn checksum_auto_extract_stream_container_uses_streamed_hashing() {
    let temp = setup_temp_dir();
    let payload = (0..28_672)
        .map(|index| (index % 181) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");

    let compressed = temp.child("game.bin.gz");
    write_gzip_fixture(temp.child("game.bin").path(), compressed.path());

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            compressed.path().to_str().expect("path"),
            "--algo",
            "SHA1",
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--jsonl",
        ],
        0,
    );

    assert_streamed_multi_checksum(
        &output,
        temp.child("game.bin").path(),
        "checksum source streamed from gz container",
    );
}

#[test]
fn checksum_stream_container_falls_back_when_nested_extract_is_required() {
    let temp = setup_temp_dir();
    let payload = (0..19_456)
        .map(|index| (index % 173) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");

    let inner = temp.child("inner.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            inner.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let outer = temp.child("inner.zip.gz");
    write_gzip_fixture(inner.path(), outer.path());

    let expected = checksum_value(temp.child("game.bin").path(), "sha1");
    let output = command_stdout(
        &[
            "checksum",
            "--input",
            outer.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    let actual = label_digest_value(label, "sha1").expect("sha1 digest");
    assert_eq!(actual, expected);
    assert!(label.contains("checksum source resolved via 2 container extract step(s)"));
    assert!(!label.contains("checksum source streamed from gz container"));
}

#[test]
fn checksum_auto_extract_tar_stream_uses_streamed_hashing() {
    let temp = setup_temp_dir();
    let payload = (0..31_744)
        .map(|index| (index % 167) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");

    let archive = temp.child("game.tar.gz");
    write_tar_gz_fixture(
        &[(temp.child("game.bin").path(), "game.bin")],
        archive.path(),
    );

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "SHA1",
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--jsonl",
        ],
        0,
    );

    assert_streamed_multi_checksum(
        &output,
        temp.child("game.bin").path(),
        "checksum source streamed from tar.gz container entry",
    );
}

#[test]
fn checksum_tar_stream_rom_filter_selects_rom_payload() {
    let temp = setup_temp_dir();
    let payload = (0..19_456)
        .map(|index| (index % 151) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");
    fs::write(temp.child("update.bps").path(), SIMPLE_BPS_PATCH).expect("patch fixture");

    let archive = temp.child("mixed.tar.gz");
    write_tar_gz_fixture(
        &[
            (temp.child("game.bin").path(), "game.bin"),
            (temp.child("update.bps").path(), "update.bps"),
        ],
        archive.path(),
    );

    let expected_payload = checksum_value(temp.child("game.bin").path(), "sha1");
    let output = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--filter",
            "rom",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    let actual = label_digest_value(label, "sha1").expect("sha1 digest");
    assert_eq!(actual, expected_payload);
    assert!(label.contains("checksum source streamed from tar.gz container entry `game.bin`"));
}

#[test]
fn checksum_tar_stream_falls_back_when_nested_extract_is_required() {
    let temp = setup_temp_dir();
    let payload = (0..22_912)
        .map(|index| (index % 149) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");

    let inner = temp.child("inner.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            inner.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let archive = temp.child("inner.tar.gz");
    write_tar_gz_fixture(&[(inner.path(), "inner.zip")], archive.path());

    let expected = checksum_value(temp.child("game.bin").path(), "sha1");
    let output = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["status"], "succeeded");
    let label = json["label"].as_str().expect("label");
    let actual = label_digest_value(label, "sha1").expect("sha1 digest");
    assert_eq!(actual, expected);
    assert!(label.contains("checksum source resolved via 2 container extract step(s)"));
    assert!(!label.contains("checksum source streamed from tar.gz container entry"));
}

#[test]
fn checksum_auto_extract_ambiguity_requires_select() {
    let temp = setup_temp_dir();
    fs::write(temp.child("alpha.bin").path(), b"alpha").expect("alpha fixture");
    fs::write(temp.child("beta.bin").path(), b"beta").expect("beta fixture");

    let archive = temp.child("dupe.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("alpha.bin").path().to_str().expect("path"),
            "--input",
            temp.child("beta.bin").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        1,
    );
    let json = parse_single_json_line(&output);
    let label = json["label"].as_str().expect("label");
    assert_eq!(json["status"], "failed");
    assert!(label.contains("ambiguous"));
    assert!(label.contains("alpha.bin"));
    assert!(label.contains("beta.bin"));
    assert!(label.contains("--select"));

    let selected = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--select",
            "beta.bin",
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );
    let selected_json = parse_single_json_line(&selected);
    assert_eq!(selected_json["details"]["file_name"], "beta.bin");
    assert_eq!(selected_json["details"]["size"], 4);
    assert_eq!(
        selected_json["details"]["checksums"]["sha1"],
        checksum_value(temp.child("beta.bin").path(), "sha1")
    );
}

#[test]
fn checksum_auto_extract_pbp_multi_disc_requires_select() {
    let temp = setup_temp_dir();
    let disc1 = build_test_pbp_iso(72, 31);
    let disc2 = build_test_pbp_iso(80, 47);
    let pbp = build_test_pbp_fixture(vec![("SLUS00001", disc1), ("SLUS00002", disc2)]);
    let source = temp.child("multi.pbp");
    fs::write(source.path(), pbp).expect("pbp fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        1,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("ambiguous"));
    assert!(label.contains("multi.disc01.bin"));
    assert!(label.contains("--select"));
}

#[test]
fn checksum_auto_extract_ignores_sidecars_unless_no_ignore() {
    let temp = setup_temp_dir();
    fs::create_dir_all(temp.child("__MACOSX").path()).expect("__MACOSX dir");

    let payload = (0..16_384)
        .map(|index| (index % 173) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");
    fs::write(temp.child("notes.txt").path(), b"notes").expect("txt sidecar");
    fs::write(temp.child("meta.json").path(), b"{}").expect("json sidecar");
    fs::write(temp.child("maxcso-report.bin").path(), b"skip me").expect("maxcso sidecar");
    fs::write(temp.child("__MACOSX/ghost.bin").path(), b"ghost").expect("macosx sidecar");

    let archive = temp.child("weave.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.bin").path().to_str().expect("path"),
            "--input",
            temp.child("notes.txt").path().to_str().expect("path"),
            "--input",
            temp.child("meta.json").path().to_str().expect("path"),
            "--input",
            temp.child("maxcso-report.bin")
                .path()
                .to_str()
                .expect("path"),
            "--input",
            temp.child("__MACOSX").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let expected = checksum_value(temp.child("game.bin").path(), "sha1");
    let output = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );
    let label = parse_single_json_line(&output)["label"]
        .as_str()
        .expect("label")
        .to_string();
    let digest = label_digest_value(&label, "sha1")
        .expect("digest")
        .to_string();
    assert_eq!(digest, expected);

    let no_ignore_output = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--no-ignore",
            "--json",
        ],
        1,
    );
    let no_ignore_json = parse_single_json_line(&no_ignore_output);
    let no_ignore_label = no_ignore_json["label"].as_str().expect("label");
    assert_eq!(no_ignore_json["status"], "failed");
    assert!(no_ignore_label.contains("ambiguous"));
    assert!(no_ignore_label.contains("--select"));
}

#[test]
fn checksum_select_patterns_apply_at_each_recursion_depth() {
    let temp = setup_temp_dir();
    fs::write(temp.child("game.bin").path(), b"final payload").expect("payload fixture");
    fs::write(temp.child("decoy.rom").path(), b"decoy payload").expect("decoy fixture");

    let inner = temp.child("inner.bin");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.bin").path().to_str().expect("path"),
            "--input",
            temp.child("decoy.rom").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            inner.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    fs::write(temp.child("note.txt").path(), b"ignore me").expect("note fixture");

    let outer = temp.child("outer.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            inner.path().to_str().expect("path"),
            "--input",
            temp.child("note.txt").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            outer.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let failed_output = command_stdout(
        &[
            "checksum",
            "--input",
            outer.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        1,
    );
    let failed_json = parse_single_json_line(&failed_output);
    assert!(
        failed_json["label"]
            .as_str()
            .expect("label")
            .contains("ambiguous")
    );

    let selected_output = command_stdout(
        &[
            "checksum",
            "--input",
            outer.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--select",
            "*.bin",
            "--json",
        ],
        0,
    );
    let selected_json = parse_single_json_line(&selected_output);
    let selected_label = selected_json["label"].as_str().expect("label");
    let selected_digest = label_digest_value(selected_label, "sha1")
        .expect("selected digest")
        .to_string();
    let expected = checksum_value(temp.child("game.bin").path(), "sha1");
    assert_eq!(selected_digest, expected);
}

#[test]
fn checksum_xiso_does_not_auto_extract_payload() {
    let temp = setup_temp_dir();
    let source_tree = temp.child("xiso-source");
    let xiso = temp.child("disc.xiso");
    write_xiso_fixture_from_directory(source_tree.path(), xiso.path());

    let auto_output = command_stdout(
        &[
            "checksum",
            "--input",
            xiso.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );
    let auto_label = parse_single_json_line(&auto_output)["label"]
        .as_str()
        .expect("label")
        .to_string();
    let auto_digest = label_digest_value(&auto_label, "sha1")
        .expect("auto digest")
        .to_string();

    let raw_output = command_stdout(
        &[
            "checksum",
            "--input",
            xiso.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--no-extract",
            "--json",
        ],
        0,
    );
    let raw_label = parse_single_json_line(&raw_output)["label"]
        .as_str()
        .expect("label")
        .to_string();
    let raw_digest = label_digest_value(&raw_label, "sha1")
        .expect("raw digest")
        .to_string();

    let payload_digest = checksum_value(source_tree.child("default.xbe").path(), "sha1");
    assert_eq!(auto_digest, raw_digest);
    assert_ne!(auto_digest, payload_digest);
}

#[test]
fn checksum_defaults_to_crc32_md5_and_sha1() {
    let temp = setup_temp_dir();
    fs::write(temp.child("sample.bin").path(), b"plain checksum payload").expect("fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let checksums = json["details"]["checksums"]
        .as_object()
        .expect("checksum details");
    assert_eq!(
        checksums.keys().collect::<Vec<_>>(),
        vec!["crc32", "md5", "sha1"]
    );
    let label = json["label"].as_str().expect("label");
    assert_eq!(
        label,
        "crc32=bbc7effb md5=e801614938ede85ec53cc34bdca57810 sha1=636fab58d4bd943722007423e0426c70a9f02398"
    );
    assert_eq!(checksums["crc32"], "bbc7effb");
    assert_eq!(checksums["md5"], "e801614938ede85ec53cc34bdca57810");
    assert_eq!(
        checksums["sha1"],
        "636fab58d4bd943722007423e0426c70a9f02398"
    );
}

#[test]
fn checksum_comma_separated_algorithms_replace_defaults() {
    let temp = setup_temp_dir();
    fs::write(temp.child("sample.bin").path(), b"plain checksum payload").expect("fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "sha256,blake3",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let checksums = json["details"]["checksums"]
        .as_object()
        .expect("checksum details");
    assert_eq!(
        checksums.keys().collect::<Vec<_>>(),
        vec!["blake3", "sha256"]
    );
    let label = json["label"].as_str().expect("label");
    assert_eq!(
        label,
        "sha256=513a0f2917518ad35ec9daeec3f329b7b302ab30c863060285b76012b3bf41ab blake3=3a0b6ba8ddce8714862dc139ba5372586ad412f97a155a493ba359334c1a8678"
    );
    assert!(!label.contains("crc32="));
    assert!(!label.contains("md5="));
    assert!(!label.contains("sha1="));
}

#[test]
fn checksum_repeated_algorithms_replace_defaults() {
    let temp = setup_temp_dir();
    fs::write(temp.child("sample.bin").path(), b"plain checksum payload").expect("fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--algo",
            "blake3",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let checksums = json["details"]["checksums"]
        .as_object()
        .expect("checksum details");
    assert_eq!(
        checksums.keys().collect::<Vec<_>>(),
        vec!["blake3", "sha256"]
    );
    assert_eq!(
        json["label"],
        "sha256=513a0f2917518ad35ec9daeec3f329b7b302ab30c863060285b76012b3bf41ab blake3=3a0b6ba8ddce8714862dc139ba5372586ad412f97a155a493ba359334c1a8678"
    );
    assert!(!json["label"].as_str().expect("label").contains("crc32="));
    assert!(!json["label"].as_str().expect("label").contains("md5="));
    assert!(!json["label"].as_str().expect("label").contains("sha1="));
}

#[test]
fn checksum_json_includes_primary_checksums_and_raw_variant_by_default() {
    let temp = setup_temp_dir();
    fs::write(temp.child("sample.bin").path(), b"plain checksum payload").expect("fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "md5",
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["file_name"], "sample.bin");
    let label = json["label"].as_str().expect("label");
    assert!(label.contains("crc32="));
    assert!(label.contains("md5="));
    assert!(label.contains("sha1="));
    assert!(!label.contains("Raw"));
    assert_eq!(
        json["details"]["checksums"]["crc32"].as_str(),
        label_digest_value(label, "crc32")
    );
    assert_eq!(
        json["details"]["checksums"]["md5"].as_str(),
        label_digest_value(label, "md5")
    );
    assert_eq!(
        json["details"]["checksums"]["sha1"].as_str(),
        label_digest_value(label, "sha1")
    );
    assert_eq!(checksum_variant_rows(&json).len(), 1);
    let raw = checksum_variant_row(&json, "raw");
    assert_eq!(raw["label"], "Raw");
    assert_eq!(raw["checksums"], json["details"]["checksums"]);
    assert_eq!(
        raw["applyCompatibility"]
            .as_object()
            .expect("raw compatibility")
            .len(),
        0
    );
}

#[test]
fn checksum_headered_roms_include_remove_header_variant() {
    let temp = setup_temp_dir();
    let payload = (0..1536)
        .map(|index| ((index * 17) % 251) as u8)
        .collect::<Vec<_>>();
    let cases = [
        ("headered.nes", with_nes_header(&payload), 16_u64),
        ("headered.smc", with_header(&payload), 512_u64),
        ("headered.pce", with_header(&payload), 512_u64),
        ("headered.a78", with_a78_header(&payload), 128_u64),
        ("headered.lnx", with_lnx_header(&payload), 64_u64),
        ("headered.fds", with_fds_header(&payload), 16_u64),
    ];
    fs::write(temp.child("plain.bin").path(), &payload).expect("plain fixture");
    let expected_sha1 = checksum_value(temp.child("plain.bin").path(), "sha1");

    for (name, bytes, stripped_bytes) in cases {
        fs::write(temp.child(name).path(), bytes).expect("headered fixture");
        let output = command_stdout(
            &[
                "checksum",
                "--input",
                temp.child(name).path().to_str().expect("path"),
                "--algo",
                "sha1",
                "--no-trim-fix",
                "--json",
            ],
            0,
        );

        let json = parse_single_json_line(&output);
        assert_eq!(json["status"], "succeeded");
        assert!(checksum_variant_ids(&json).contains(&"raw"));
        assert!(checksum_variant_ids(&json).contains(&"remove-header"));
        let label = json["label"].as_str().expect("label");
        assert_eq!(
            json["details"]["checksums"]["sha1"].as_str(),
            label_digest_value(label, "sha1")
        );
        assert!(!label.contains("Header removed"));
        let remove_header = checksum_variant_row(&json, "remove-header");
        assert_eq!(remove_header["checksums"]["sha1"], expected_sha1);
        assert_eq!(remove_header["applyCompatibility"]["removeHeader"], true);
        assert_eq!(remove_header["applyCompatibility"]["strip_header"], true);
        assert_eq!(
            remove_header["transforms"]["removeHeader"]["strippedBytes"],
            stripped_bytes
        );
    }
}

#[test]
fn checksum_misnamed_smd_dump_does_not_offer_remove_header_variant() {
    let temp = setup_temp_dir();
    let mut plain = pseudo_random_bytes(64 * 1024, 22);
    plain[0x100..0x104].copy_from_slice(b"SEGA");
    let dump = super_magic_drive_dump(&plain);
    assert_eq!(dump.len() % 1024, 512);

    for name in ["input.smc", "input.sfc"] {
        fs::write(temp.child(name).path(), &dump).expect("fixture");
        let output = command_stdout(
            &[
                "checksum",
                "--input",
                temp.child(name).path().to_str().expect("path"),
                "--algo",
                "crc32",
                "--no-extract",
                "--threads",
                "1",
                "--jsonl",
            ],
            0,
        );
        let events = parse_json_lines(&output);
        let terminal = events.last().expect("terminal checksum event");
        assert_eq!(terminal["status"], "succeeded");
        assert_eq!(checksum_variant_ids(terminal), vec!["raw"], "{name}");
    }
}

#[test]
fn checksum_legacy_range_skips_variants() {
    let temp = setup_temp_dir();
    let payload = (0..2048)
        .map(|index| ((index * 19) % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("headered.nes").path(), with_nes_header(&payload)).expect("fixture");

    for extra_args in [vec!["--start", "1"], vec!["--length", "128"]] {
        let headered_path = temp.child("headered.nes");
        let headered_path = headered_path.path().to_str().expect("path");
        let mut args = vec!["checksum", "--input", headered_path, "--algo", "sha1"];
        args.extend(extra_args);
        args.push("--json");
        let output = command_stdout(&args, 0);

        let json = parse_single_json_line(&output);
        assert_eq!(json["status"], "succeeded");
        assert!(json["details"]["checksums"]["sha1"].as_str().is_some());
        assert_no_checksum_variants(&json);
    }
}

#[test]
fn checksum_auto_extract_payload_gets_variants_after_resolution() {
    let temp = setup_temp_dir();
    let payload = (0..1024)
        .map(|index| ((index * 23) % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.nes").path(), with_nes_header(&payload)).expect("fixture");
    fs::write(temp.child("plain.bin").path(), &payload).expect("plain fixture");
    let expected_sha1 = checksum_value(temp.child("plain.bin").path(), "sha1");

    let archive = temp.child("game.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("game.nes").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("checksum source resolved via")
    );
    assert_eq!(
        checksum_variant_row(&json, "remove-header")["checksums"]["sha1"],
        expected_sha1
    );
}

#[test]
fn checksum_broken_header_checksums_include_fix_header_variant() {
    let temp = setup_temp_dir();

    let mut broken_gba = build_test_gba_rom(0x4000);
    broken_gba[0xBD] ^= 0x7F;
    let mut repaired_gba = broken_gba.clone();
    repaired_gba[0xBD] = gba_header_checksum(&repaired_gba);
    fs::write(temp.child("broken.gba").path(), &broken_gba).expect("gba fixture");
    fs::write(temp.child("repaired.gba").path(), &repaired_gba).expect("gba repaired fixture");

    let mut broken_genesis = vec![0_u8; 0x260];
    broken_genesis[0x100..0x104].copy_from_slice(b"SEGA");
    broken_genesis[0x200..0x203].copy_from_slice(&[0x12, 0x34, 0x56]);
    let mut repaired_genesis = broken_genesis.clone();
    let repaired_genesis_checksum = sega_genesis_checksum(&repaired_genesis);
    repaired_genesis[0x18E..0x190].copy_from_slice(&repaired_genesis_checksum.to_be_bytes());
    fs::write(temp.child("broken.md").path(), &broken_genesis).expect("genesis fixture");
    fs::write(temp.child("repaired.md").path(), &repaired_genesis)
        .expect("genesis repaired fixture");

    let mut broken_n64 = vec![0_u8; 0x101000];
    broken_n64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    for (index, value) in broken_n64[0x1000..].iter_mut().enumerate() {
        *value = (index as u8).wrapping_mul(9).wrapping_add(0x11);
    }
    let mut repaired_n64 = broken_n64.clone();
    let (n64_crc1, n64_crc2) = checksum_test_n64_header_crc(&repaired_n64);
    repaired_n64[0x10..0x14].copy_from_slice(&n64_crc1.to_be_bytes());
    repaired_n64[0x14..0x18].copy_from_slice(&n64_crc2.to_be_bytes());
    fs::write(temp.child("broken.z64").path(), &broken_n64).expect("n64 fixture");
    fs::write(temp.child("repaired.z64").path(), &repaired_n64).expect("n64 repaired fixture");

    for (name, repaired_name, profile) in [
        ("broken.gba", "repaired.gba", "gba"),
        ("broken.md", "repaired.md", "sega-genesis"),
        ("broken.z64", "repaired.z64", "n64"),
    ] {
        let expected_sha1 = checksum_value_no_trim_fix(temp.child(repaired_name).path(), "sha1");
        let output = command_stdout(
            &[
                "checksum",
                "--input",
                temp.child(name).path().to_str().expect("path"),
                "--algo",
                "sha1",
                "--no-trim-fix",
                "--json",
            ],
            0,
        );

        let json = parse_single_json_line(&output);
        assert_eq!(json["status"], "succeeded");
        let fix_header = checksum_variant_row(&json, "fix-header");
        assert_eq!(fix_header["checksums"]["sha1"], expected_sha1);
        assert_ne!(json["details"]["checksums"]["sha1"], expected_sha1);
        assert_eq!(fix_header["applyCompatibility"]["fixChecksum"], true);
        assert_eq!(fix_header["applyCompatibility"]["repair_checksum"], true);
        assert!(
            fix_header["transforms"]["fixChecksum"]["repairedProfiles"]
                .as_array()
                .expect("repaired profiles")
                .iter()
                .any(|entry| entry == profile),
            "missing repaired profile {profile}: {fix_header}"
        );
    }
}

#[test]
fn extract_checksum_variants_match_checksum_command() {
    let temp = setup_temp_dir();

    // remove-header (NES signature) + two fix-header families (GBA tiny prefix,
    // Genesis whole-file buffer) cover the variant transforms exercised inline
    // during extract.
    let nes_payload = (0..4096)
        .map(|index| ((index * 17) % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(
        temp.child("headered.nes").path(),
        with_nes_header(&nes_payload),
    )
    .expect("nes fixture");

    let mut broken_gba = build_test_gba_rom(0x4000);
    broken_gba[0xBD] ^= 0x7F;
    fs::write(temp.child("broken.gba").path(), &broken_gba).expect("gba fixture");

    let mut broken_genesis = vec![0_u8; 0x260];
    broken_genesis[0x100..0x104].copy_from_slice(b"SEGA");
    broken_genesis[0x200..0x203].copy_from_slice(&[0x12, 0x34, 0x56]);
    fs::write(temp.child("broken.md").path(), &broken_genesis).expect("genesis fixture");

    for (name, expected_variant) in [
        ("headered.nes", "remove-header"),
        ("broken.gba", "fix-header"),
        ("broken.md", "fix-header"),
    ] {
        // Variants from the standalone checksum command on the plain file.
        // `--no-trim-fix` keeps it hashing the full file like extract does
        // (extract has no trim step), so the variant sets are comparable.
        let checksum_output = command_stdout(
            &[
                "checksum",
                "--input",
                temp.child(name).path().to_str().expect("path"),
                "--algo",
                "crc32",
                "--algo",
                "sha1",
                "--no-trim-fix",
                "--json",
            ],
            0,
        );
        let checksum_json = parse_single_json_line(&checksum_output);
        let expected_variants = checksum_json["details"]["checksum_variants"]
            .as_array()
            .unwrap_or_else(|| panic!("checksum command variants for {name}: {checksum_json}"))
            .clone();
        assert!(
            expected_variants
                .iter()
                .any(|row| row["id"] == expected_variant),
            "checksum command missing `{expected_variant}` variant for {name}: {checksum_json}"
        );

        // Same file zipped, then extracted with inline checksums.
        let archive = temp.child(format!("{name}.zip"));
        command_stdout(
            &[
                "compress",
                "--input",
                temp.child(name).path().to_str().expect("path"),
                "--format",
                "zip",
                "--output",
                archive.path().to_str().expect("path"),
                "--json",
            ],
            0,
        );

        let out_dir = temp.child(format!("out-{name}"));
        let events = run_json_events(
            &[
                "extract",
                "--input",
                archive.path().to_str().expect("path"),
                "--output",
                out_dir.path().to_str().expect("path"),
                "--checksum",
                "crc32",
                "--checksum",
                "sha1",
                "--jsonl",
            ],
            0,
        );
        let extract_json = events.last().expect("extract terminal event");
        let emitted = emitted_file_entry(extract_json, name);
        let emitted_variants = emitted["checksum_variants"]
            .as_array()
            .unwrap_or_else(|| panic!("extract emitted variants for {name}: {extract_json}"));

        assert_eq!(
            emitted_variants, &expected_variants,
            "extract variant parity mismatch for {name}"
        );
    }
}

#[test]
fn checksum_n64_byte_order_variants_cover_all_target_orders() {
    let temp = setup_temp_dir();
    let z64 = [
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0A,
        0x0B,
    ];
    let n64 = checksum_test_n64_little_endian(&z64);
    let v64 = checksum_test_n64_byte_swapped(&z64);
    fs::write(temp.child("game.z64").path(), z64).expect("z64 fixture");
    fs::write(temp.child("game.n64").path(), &n64).expect("n64 fixture");
    fs::write(temp.child("game.v64").path(), &v64).expect("v64 fixture");
    let expected_big_endian_sha1 = checksum_value(temp.child("game.z64").path(), "sha1");

    for (name, source_order) in [
        ("game.z64", "big-endian"),
        ("game.n64", "little-endian"),
        ("game.v64", "byte-swapped"),
    ] {
        let output = command_stdout(
            &[
                "checksum",
                "--input",
                temp.child(name).path().to_str().expect("path"),
                "--algo",
                "sha1",
                "--json",
            ],
            0,
        );

        let json = parse_single_json_line(&output);
        assert_eq!(json["status"], "succeeded");
        let ids = checksum_variant_ids(&json);
        assert!(ids.contains(&"raw"));
        for target_order in ["big-endian", "little-endian", "byte-swapped"] {
            let row = checksum_variant_row(&json, &format!("n64-byte-order:{target_order}"));
            assert_eq!(row["applyCompatibility"]["n64ByteOrder"], target_order);
            assert_eq!(row["applyCompatibility"]["n64_byte_order"], target_order);
            assert_eq!(
                row["transforms"]["n64ByteOrder"]["sourceOrder"],
                source_order
            );
            assert_eq!(
                row["transforms"]["n64ByteOrder"]["targetOrder"],
                target_order
            );
        }
        assert_eq!(
            checksum_variant_row(&json, "n64-byte-order:big-endian")["checksums"]["sha1"],
            expected_big_endian_sha1
        );
    }
}

#[test]
fn checksum_nds_hashes_full_file_and_includes_variants() {
    // The checksum command hashes the full file (no auto-trim) so its output matches the inline
    // checksum extract computes; a trim-eligible NDS therefore differs from its explicitly-trimmed
    // counterpart and still gets the streaming variant set (at least `raw`).
    let temp = setup_temp_dir();
    let source = temp.child("downloadplay.nds");
    let trimmed = temp.child("downloadplay-trimmed.nds");
    let rom = build_test_nds_rom(0x00, 0x3200, 0x3200, 0x6000, true);
    fs::write(source.path(), &rom).expect("fixture");
    fs::write(trimmed.path(), &rom[..0x3200 + 0x88]).expect("trimmed fixture");

    let full_output = command_stdout(
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let explicit_output = command_stdout(
        &[
            "checksum",
            "--input",
            trimmed.path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let full_json = parse_single_json_line(&full_output);
    let explicit_json = parse_single_json_line(&explicit_output);
    assert_eq!(full_json["status"], "succeeded");
    assert_eq!(explicit_json["status"], "succeeded");

    let full_label = full_json["label"].as_str().expect("full label");
    let explicit_label = explicit_json["label"].as_str().expect("explicit label");
    // Full-file hashing: no trim boundary applied, and the value differs from the trimmed file.
    assert!(!full_label.contains("trimmed_input_bytes="));
    assert!(!full_label.contains("range="));
    assert_ne!(
        label_digest_value(full_label, "crc32"),
        label_digest_value(explicit_label, "crc32")
    );
    // The streaming variant engine runs for trim-eligible inputs too (previously suppressed):
    // the `raw` variant is always present and mirrors the primary checksum.
    assert!(checksum_variant_ids(&full_json).contains(&"raw"));
    assert_eq!(
        checksum_variant_row(&full_json, "raw")["checksums"]["crc32"],
        full_json["details"]["checksums"]["crc32"]
    );
}

#[test]
fn checksum_nds_default_matches_no_trim_fix() {
    // `--no-trim-fix` is a no-op for the primary value now that the command never auto-trims, so the
    // default and `--no-trim-fix` outputs are byte-identical.
    let temp = setup_temp_dir();
    let source = temp.child("downloadplay.nds");
    let rom = build_test_nds_rom(0x00, 0x3200, 0x3200, 0x6000, true);
    fs::write(source.path(), &rom).expect("fixture");

    let auto_output = command_stdout(
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--json",
        ],
        0,
    );

    let no_fix_output = command_stdout(
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--no-trim-fix",
            "--json",
        ],
        0,
    );

    let auto_json = parse_single_json_line(&auto_output);
    let no_fix_json = parse_single_json_line(&no_fix_output);
    assert_eq!(auto_json["status"], "succeeded");
    assert_eq!(no_fix_json["status"], "succeeded");

    let auto_label = auto_json["label"].as_str().expect("auto label");
    let no_fix_label = no_fix_json["label"].as_str().expect("no-fix label");
    assert!(!auto_label.contains("trimmed_input_bytes="));
    assert!(!no_fix_label.contains("trimmed_input_bytes="));
    assert_eq!(
        label_digest_value(auto_label, "crc32"),
        label_digest_value(no_fix_label, "crc32")
    );
}

#[test]
fn checksum_auto_trim_fix_ignores_non_trim_eligible_extensions() {
    let temp = setup_temp_dir();
    fs::write(temp.child("sample.bin").path(), b"hello").expect("fixture");

    let auto_output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--json",
        ],
        0,
    );

    let no_fix_output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--no-trim-fix",
            "--json",
        ],
        0,
    );

    let auto_json = parse_single_json_line(&auto_output);
    let no_fix_json = parse_single_json_line(&no_fix_output);
    assert_eq!(auto_json["command"], "checksum");
    assert_eq!(auto_json["family"], "checksum");
    assert_eq!(auto_json["status"], "succeeded");
    assert_eq!(no_fix_json["status"], "succeeded");
    let auto_label = auto_json["label"].as_str().expect("auto label");
    let no_fix_label = no_fix_json["label"].as_str().expect("no-fix label");
    assert!(!auto_label.contains("trimmed_input_bytes="));
    assert_eq!(
        label_digest_value(auto_label, "crc32"),
        label_digest_value(no_fix_label, "crc32")
    );
}

#[test]
fn checksum_game_boy_rom_has_only_raw_variant() {
    // Game Boy has no copier header (no remove-header variant) and its header
    // checksum repair is not wired into the streaming variant engine (no
    // fix-header variant), so only `raw` is emitted.
    let temp = setup_temp_dir();
    let rom = build_test_game_boy_rom(0x4000);
    fs::write(temp.child("game.gb").path(), &rom).expect("gb fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("game.gb").path().to_str().expect("path"),
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    assert_eq!(json["status"], "succeeded");
    let ids = checksum_variant_ids(&json);
    assert_eq!(ids, vec!["raw"], "Game Boy should only have raw variant");
}

#[test]
fn checksum_probe_emits_platform_for_known_rom() {
    let temp = setup_temp_dir();
    fs::write(
        temp.child("game.nes").path(),
        with_nes_header(b"checksum probe payload"),
    )
    .expect("fixture");

    let json = run_single_json_event(
        &[
            "checksum",
            "--input",
            temp.child("game.nes").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--probe",
            "--json",
        ],
        0,
    );
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["status"], "succeeded");
    assert_eq!(json["details"]["platform"], "Nintendo Entertainment System");
}

#[test]
fn checksum_probe_fails_unidentified_source() {
    let temp = setup_temp_dir();
    fs::write(temp.child("blob.bin").path(), vec![0x5A_u8; 4096]).expect("fixture");

    let json = run_single_json_event(
        &[
            "checksum",
            "--input",
            temp.child("blob.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--probe",
            "--json",
        ],
        1,
    );
    assert_eq!(json["command"], "checksum");
    assert_eq!(json["status"], "failed");
    assert_eq!(json["stage"], "probe");
    assert!(
        json["label"]
            .as_str()
            .expect("label")
            .contains("did not resolve to a known platform")
    );
}

#[test]
fn checksum_without_probe_succeeds_on_unidentified_source() {
    let temp = setup_temp_dir();
    fs::write(temp.child("blob.bin").path(), vec![0x5A_u8; 4096]).expect("fixture");

    let json = run_single_json_event(
        &[
            "checksum",
            "--input",
            temp.child("blob.bin").path().to_str().expect("path"),
            "--algo",
            "crc32",
            "--json",
        ],
        0,
    );
    assert_eq!(json["status"], "succeeded");
    assert!(json["details"]["platform"].is_null());
}

#[test]
fn checksum_reads_stdin_for_dash_input() {
    let temp = setup_temp_dir();
    let payload = (0..8_192)
        .map(|index| (index % 251) as u8)
        .collect::<Vec<_>>();
    fs::write(temp.child("game.bin").path(), &payload).expect("payload fixture");

    let file_label = {
        let output = command_stdout(
            &[
                "checksum",
                "--input",
                temp.child("game.bin").path().to_str().expect("path"),
                "--algo",
                "crc32",
                "--algo",
                "sha1",
                "--json",
            ],
            0,
        );
        parse_single_json_line(&output)["label"]
            .as_str()
            .expect("label")
            .to_string()
    };

    let stdin_output = command_stdout_with_stdin(
        &[
            "checksum", "--input", "-", "--algo", "crc32", "--algo", "sha1", "--json",
        ],
        &payload,
        0,
    );
    let stdin_json = parse_single_json_line(&stdin_output);
    assert_eq!(stdin_json["status"], "succeeded");
    let stdin_label = stdin_json["label"].as_str().expect("label");
    assert_eq!(
        label_digest_value(stdin_label, "crc32"),
        label_digest_value(&file_label, "crc32"),
        "stdin crc32 must match file input"
    );
    assert_eq!(
        label_digest_value(stdin_label, "sha1"),
        label_digest_value(&file_label, "sha1"),
        "stdin sha1 must match file input"
    );
}

#[test]
fn checksum_stdin_respects_start_and_length() {
    let payload = (0..4_096)
        .map(|index| (index % 193) as u8)
        .collect::<Vec<_>>();
    let temp = setup_temp_dir();
    fs::write(temp.child("full.bin").path(), &payload).expect("payload fixture");
    // The expected digest is the same window read from a real file, proving the
    // stdin spool preserves seek-dependent flags.
    fs::write(temp.child("window.bin").path(), &payload[512..512 + 1024]).expect("window fixture");
    let expected = checksum_value(temp.child("window.bin").path(), "sha1");

    let stdin_output = command_stdout_with_stdin(
        &[
            "checksum", "--input", "-", "--algo", "sha1", "--start", "512", "--length", "1024",
            "--json",
        ],
        &payload,
        0,
    );
    let stdin_json = parse_single_json_line(&stdin_output);
    assert_eq!(stdin_json["status"], "succeeded");
    let stdin_label = stdin_json["label"].as_str().expect("label");
    assert_eq!(
        label_digest_value(stdin_label, "sha1"),
        Some(expected.as_str())
    );
}

fn write_gzip_fixture(source_path: &Path, gzip_path: &Path) {
    let source = fs::read(source_path).expect("read gzip source");
    let output = File::create(gzip_path).expect("create gzip fixture");
    let mut encoder = GzEncoder::new(output, DeflateCompression::default());
    encoder.write_all(&source).expect("write gzip fixture");
    encoder.finish().expect("finish gzip fixture");
}

#[test]
fn checksum_jsonl_reports_each_progress_percent_once() {
    let temp = setup_temp_dir();
    // One read chunk covers the whole file, so a naive per-percent loop would
    // replay the same 100% event a hundred times.
    let payload = vec![0x5a_u8; 1024 * 1024];
    fs::write(temp.child("big.bin").path(), &payload).expect("payload fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("big.bin").path().to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    let output = String::from_utf8(output).expect("utf8 jsonl");

    let percents: Vec<f64> = output
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).expect("jsonl event"))
        .filter(|event| event["stage"] == "checksum" && event["status"] == "running")
        .filter_map(|event| event["percent"].as_f64())
        .collect();
    assert!(!percents.is_empty(), "progress events in {output}");
    assert!(
        percents.iter().filter(|percent| **percent >= 100.0).count() <= 2,
        "repeated 100% progress events: {percents:?}"
    );
}

#[test]
fn checksum_rejects_a_directory_input_with_a_clear_error() {
    let temp = setup_temp_dir();
    let json = run_single_json_event(
        &[
            "checksum",
            "--input",
            temp.path().to_str().expect("path"),
            "--json",
        ],
        1,
    );
    let message = json["error"]["message"].as_str().expect("error message");
    assert!(
        message.contains("input is a directory"),
        "unexpected directory error: {message}"
    );
}

#[test]
fn checksum_argument_errors_show_the_subcommand_usage() {
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["checksum", "--digest", "missing.bin"])
        .assert()
        .code(2)
        .get_output()
        .clone();
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("--digest requires exactly one algorithm"),
        "{stderr}"
    );
    // Windows prints the binary as `rom-weaver.exe`.
    assert!(
        stderr.contains("Usage: rom-weaver checksum")
            || stderr.contains("Usage: rom-weaver.exe checksum"),
        "{stderr}"
    );
    assert!(!stderr.contains("<COMMAND>"), "{stderr}");
}

#[test]
fn checksum_select_reaches_inside_a_dcp() {
    let temp = setup_temp_dir();
    fs::write(temp.child("IP.BIN").path(), b"ip bytes").expect("ip fixture");
    fs::write(temp.child("OTHER.DAT").path(), b"other").expect("other fixture");
    command_stdout(
        &[
            "compress",
            "--input",
            temp.child("IP.BIN").path().to_str().expect("path"),
            "--input",
            temp.child("OTHER.DAT").path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            temp.child("game.dcp").path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let selected = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("game.dcp").path().to_str().expect("path"),
            "--select",
            "IP.BIN",
            "--algo",
            "sha1",
            "--json",
        ],
        0,
    );
    let json = parse_single_json_line(&selected);
    assert_eq!(json["details"]["file_name"], "IP.BIN");
    assert_eq!(
        json["details"]["checksums"]["sha1"],
        checksum_value(temp.child("IP.BIN").path(), "sha1")
    );
}

#[test]
fn checksum_reports_retroachievements_hash_without_the_ines_header() {
    let temp = setup_temp_dir();
    let mut rom = b"NES\x1a\x01\x00".to_vec();
    rom.extend([0_u8; 10]);
    rom.extend((0..=255_u8).cycle().take(16 * 1024));
    fs::write(temp.child("sample.nes").path(), &rom).expect("fixture");

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            temp.child("sample.nes").path().to_str().expect("path"),
            "--algo",
            "ra,crc32",
            "--json",
        ],
        0,
    );

    let json = parse_single_json_line(&output);
    // MD5 of the 16 KiB payload after the 16-byte iNES header, computed with Python hashlib.
    let expected = "3df67097cee5e4cea36e0f941c134ffc";
    assert_eq!(json["details"]["checksums"]["ra"], expected, "{json}");
    assert_eq!(json["details"]["ra_hash"], expected, "{json}");
}

#[test]
fn checksum_streamed_gzip_reports_ra_hash_for_ines_payload() {
    let temp = setup_temp_dir();
    let mut rom = b"NES\x1a\x01\x00".to_vec();
    rom.resize(16, 0);
    rom.extend((0..16_384).map(|index| (index % 251) as u8));
    fs::write(temp.child("game.nes").path(), &rom).expect("rom fixture");
    let compressed = temp.child("game.nes.gz");
    write_gzip_fixture(temp.child("game.nes").path(), compressed.path());

    let output = command_stdout(
        &[
            "checksum",
            "--input",
            compressed.path().to_str().expect("path"),
            "--algo",
            "ra,crc32",
            "--jsonl",
        ],
        0,
    );
    let events = parse_json_lines(&output);
    let json = events.last().expect("terminal event");

    // md5 of the payload after the 16-byte iNES header, from python3 hashlib.
    let expected = "e7b11e9c017496ec667c7bf8909d0e2d";
    assert_eq!(json["details"]["checksums"]["ra"], expected, "{json}");
    assert_eq!(json["details"]["ra_hash"], expected, "{json}");
    assert!(json["details"]["checksums"]["crc32"].is_string(), "{json}");
}

#[test]
fn checksum_warns_with_the_cause_when_ra_is_requested_but_not_produced() {
    let temp = setup_temp_dir();
    let mut rom = b"NES\x1a\x01\x00".to_vec();
    rom.resize(16, 0);
    rom.extend((0..16_384).map(|index| (index % 251) as u8));
    fs::write(temp.child("sample.nes").path(), &rom).expect("rom fixture");
    fs::write(temp.child("notes.txt").path(), b"plain text, no platform").expect("text fixture");
    let rom_path = temp.child("sample.nes");
    let text_path = temp.child("notes.txt");
    let cases = [
        (
            rom_path.path().to_str().expect("path"),
            vec!["--start", "16"],
            "not a --start/--length range",
        ),
        (
            text_path.path().to_str().expect("path"),
            vec![],
            "no RetroAchievements platform was detected",
        ),
    ];
    for (input, extra, cause) in cases {
        let mut args = vec!["checksum", "--input", input, "--algo", "ra,crc32", "--json"];
        args.extend(extra);
        let json = parse_single_json_line(&command_stdout(&args, 0));
        assert!(json["details"]["checksums"]["ra"].is_null(), "{json}");
        let warnings = json["details"]["warnings"].to_string();
        assert!(warnings.contains("ra was not computed"), "{warnings}");
        assert!(warnings.contains(cause), "{warnings}");
    }
}

/// A minimal Xbox XISO image: the volume descriptor magic at both ends of sector 32.
fn xbox_disc_image_bytes() -> Vec<u8> {
    let magic = b"MICROSOFT*XBOX*MEDIA";
    let mut image = vec![0_u8; 0x10800 + 2048];
    image[0x10000..0x10014].copy_from_slice(magic);
    image[0x107EC..0x10800].copy_from_slice(magic);
    image
}

#[test]
fn checksum_ra_warning_names_the_real_cause_for_disc_images() {
    let temp = setup_temp_dir();
    let iso = temp.child("game.iso");
    fs::write(iso.path(), xbox_disc_image_bytes()).expect("disc fixture");
    let gzip = temp.child("game.bin.gz");
    write_gzip_fixture(iso.path(), gzip.path());
    let cases = [
        (gzip.path(), "a streamed disc image cannot be hashed"),
        (iso.path(), "no disc hash rule"),
    ];
    for (input, cause) in cases {
        let json = parse_single_json_line(&command_stdout(
            &[
                "checksum",
                "--input",
                input.to_str().expect("path"),
                "--algo",
                "ra,crc32",
                "--json",
            ],
            0,
        ));
        assert_eq!(json["details"]["disc_format"], "DVD", "{json}");
        let warnings = json["details"]["warnings"].to_string();
        assert!(warnings.contains(cause), "{warnings}");
        assert!(
            !warnings.contains("no RetroAchievements hash rule"),
            "{warnings}"
        );
        assert_eq!(
            json["details"]["warnings"].as_array().map(Vec::len),
            Some(1),
            "{warnings}"
        );
    }
}

#[test]
fn checksum_ra_warning_names_the_hash_rule_for_a_supported_disc_that_fails() {
    let temp = setup_temp_dir();
    let iso = temp.child("game.iso");
    fs::write(iso.path(), build_test_gamecube_iso(0x4000)).expect("disc fixture");
    let json = parse_single_json_line(&command_stdout(
        &[
            "checksum",
            "--input",
            iso.path().to_str().expect("path"),
            "--algo",
            "ra,crc32",
            "--json",
        ],
        0,
    ));
    let warnings = json["details"]["warnings"].to_string();
    assert!(
        warnings.contains("did not match its RetroAchievements hash rule"),
        "{json}"
    );
    assert!(!warnings.contains("no disc hash rule"), "{warnings}");
}

/// `ra` is computed only by `checksum --algo`. Every other command must reject it with
/// the standard unsupported-algorithm error.
#[test]
fn commands_other_than_checksum_reject_the_ra_algorithm() {
    let temp = setup_temp_dir();
    let rom = temp.child("sample.nes");
    fs::write(rom.path(), b"NES\x1a\x01\x00\x00\x00").expect("fixture");
    let rom = rom.path().to_str().expect("path");
    let ra_hex = "0123456789abcdef0123456789abcdef";
    let expect = format!("ra={ra_hex}");
    let cases: [&[&str]; 7] = [
        &[
            "patch",
            "apply",
            "--input",
            rom,
            "--patch",
            rom,
            "--expect-in",
            &expect,
        ],
        &[
            "patch",
            "apply",
            "--input",
            rom,
            "--patch",
            rom,
            "--expect-out",
            &expect,
        ],
        &["extract", "--input", rom, "--checksum", "ra"],
        &["extract", "--input", rom, "--checksum-rom", "ra"],
        &["ingest", "--input", rom, "--checksum", "ra"],
        &["weave", "create", "--input", rom, "--checksum", "ra"],
        &["checksum", "--input", rom, "--algo", "not-an-algo"],
    ];
    for args in cases {
        let output = command_output_with_env(args, &[], 2);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(
            stderr.contains("unsupported checksum algorithm") || stderr.contains("invalid value"),
            "{args:?}: {stderr}"
        );
        assert!(!stderr.contains(" or ra"), "{args:?}: {stderr}");
    }
}

#[test]
fn checksum_fails_when_no_requested_hash_is_computed() {
    let temp = setup_temp_dir();
    let plain = temp.child("plain.bin");
    fs::write(plain.path(), b"plain non-rom bytes").expect("fixture");
    let plain = plain.path().to_str().expect("path");
    let expected_cause = "no RetroAchievements platform was detected for this input";

    // Human mode exits nonzero and reports why `ra` was not computed.
    let human = command_output_with_env(&["checksum", "--input", plain, "--algo", "ra"], &[], 1);
    assert!(human.stdout.is_empty(), "expected no stdout on failure");
    let human_stderr = String::from_utf8_lossy(&human.stderr);
    assert!(
        human_stderr.contains(expected_cause),
        "human stderr missing cause: {human_stderr}"
    );
    assert_eq!(
        human_stderr.matches(expected_cause).count(),
        1,
        "human stderr duplicated cause: {human_stderr}"
    );

    // JSON mode exits nonzero with status=failed and the cause in the label.
    let json_out = command_output_with_env(
        &["checksum", "--input", plain, "--algo", "ra", "--json"],
        &[],
        1,
    );
    let json = parse_single_json_line(&json_out.stdout);
    assert_eq!(json["status"], "failed", "{json}");
    assert!(
        json["label"]
            .as_str()
            .is_some_and(|label| label.contains(expected_cause)),
        "{json}"
    );

    // `--digest` mode exits nonzero and reports the real cause rather than a generic message.
    let digest = command_output_with_env(
        &["checksum", "--input", plain, "--algo", "ra", "--digest"],
        &[],
        1,
    );
    assert!(digest.stdout.is_empty(), "expected no stdout on failure");
    let digest_stderr = String::from_utf8_lossy(&digest.stderr);
    assert!(
        digest_stderr.contains(expected_cause),
        "digest stderr missing cause: {digest_stderr}"
    );
    assert!(
        !digest_stderr.contains("checksum succeeded"),
        "digest stderr should not claim success: {digest_stderr}"
    );

    // Requesting `ra` alongside another algorithm still succeeds with CRC32 and a warning.
    let mixed = parse_single_json_line(&command_stdout(
        &["checksum", "--input", plain, "--algo", "ra,crc32", "--json"],
        0,
    ));
    assert_eq!(mixed["status"], "succeeded", "{mixed}");
    assert!(
        mixed["details"]["checksums"]["crc32"].is_string(),
        "{mixed}"
    );
    assert!(mixed["details"]["checksums"]["ra"].is_null(), "{mixed}");
    assert!(
        mixed["details"]["warnings"]
            .to_string()
            .contains(expected_cause),
        "{mixed}"
    );
}
