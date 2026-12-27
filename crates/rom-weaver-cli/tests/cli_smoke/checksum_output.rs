use super::shared::*;

const HELLO_WORLD_SHA256: &str = "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9";

#[test]
fn checksum_digest_rejects_out_of_bounds_ranges_and_accepts_empty_boundaries() {
    let temp = setup_temp_dir();
    let source = temp.child("range-boundaries.bin");
    source.write_str("hello world").unwrap();
    let path = source.to_str().unwrap();
    for (start, length) in [
        ("12", "0"),
        ("11", "1"),
        ("0", "12"),
        ("1", "18446744073709551615"),
    ] {
        let output = command_output_with_env(
            &[
                "checksum",
                "--input",
                path,
                "--algo",
                "sha256",
                "--start",
                start,
                "--length",
                length,
                "--no-extract",
                "--digest",
            ],
            &[],
            1,
        );
        assert!(
            output.stdout.is_empty(),
            "failed digest must emit no result"
        );
        assert!(String::from_utf8_lossy(&output.stderr).contains("checksum range"));
        assert_eq!(fs::read(source.path()).unwrap(), b"hello world");
    }
    for start in ["0", "11"] {
        let output = digest(
            &[
                "checksum",
                "--input",
                path,
                "--algo",
                "sha256",
                "--start",
                start,
                "--length",
                "0",
                "--no-extract",
                "--digest",
            ],
            0,
        );
        assert_eq!(
            output,
            b"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\n"
        );
    }
    let output = digest(
        &["checksum", "--input", path, "--algo", "sha256", "--digest"],
        0,
    );
    assert_eq!(output, format!("{HELLO_WORLD_SHA256}\n").as_bytes());
    assert_eq!(fs::read(source.path()).unwrap(), b"hello world");
}

fn digest(args: &[&str], expected_code: i32) -> Vec<u8> {
    command_stdout(args, expected_code)
}

#[test]
fn checksum_digest_prints_only_the_requested_lowercase_digest() {
    let temp = setup_temp_dir();
    let source = temp.child("hello.bin");
    source.write_str("hello world").expect("fixture");

    let output = digest(
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--digest",
        ],
        0,
    );

    assert_eq!(output, format!("{HELLO_WORLD_SHA256}\n").as_bytes());
}

#[test]
fn checksum_digest_auto_extracts_unless_no_extract_is_set() {
    let temp = setup_temp_dir();
    let source = temp.child("hello.bin");
    source.write_str("hello world").expect("fixture");
    let archive = temp.child("hello.zip");
    command_stdout(
        &[
            "compress",
            "--input",
            source.path().to_str().expect("path"),
            "--format",
            "zip",
            "--output",
            archive.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );

    let extracted = digest(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--digest",
        ],
        0,
    );
    let raw = digest(
        &[
            "checksum",
            "--input",
            archive.path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--no-extract",
            "--digest",
        ],
        0,
    );

    assert_eq!(extracted, format!("{HELLO_WORLD_SHA256}\n").as_bytes());
    assert_ne!(raw, extracted);
}

#[test]
fn checksum_digest_reads_stdin_and_honors_ranges() {
    let stdin = command_stdout_with_stdin(
        &["checksum", "--input", "-", "--algo", "sha256", "--digest"],
        b"hello world",
        0,
    );
    assert_eq!(stdin, format!("{HELLO_WORLD_SHA256}\n").as_bytes());

    let temp = setup_temp_dir();
    let source = temp.child("range.bin");
    source.write_str("hello world").expect("fixture");
    let expected = command_stdout(
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--start",
            "6",
            "--length",
            "5",
            "--json",
        ],
        0,
    );
    let expected = parse_single_json_line(&expected)["details"]["checksums"]["sha256"]
        .as_str()
        .expect("range checksum")
        .to_string();
    let actual = digest(
        &[
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--start",
            "6",
            "--length",
            "5",
            "--digest",
        ],
        0,
    );
    assert_eq!(actual, format!("{expected}\n").as_bytes());
}

#[test]
fn checksum_digest_keeps_stdout_clean_when_quiet_or_failed() {
    let temp = setup_temp_dir();
    let source = temp.child("hello.bin");
    source.write_str("hello world").expect("fixture");
    let quiet = digest(
        &[
            "--quiet",
            "checksum",
            "--input",
            source.path().to_str().expect("path"),
            "--algo",
            "sha256",
            "--digest",
        ],
        0,
    );
    assert_eq!(quiet, format!("{HELLO_WORLD_SHA256}\n").as_bytes());

    let missing = temp.child("missing.bin");
    assert!(
        digest(
            &[
                "checksum",
                "--input",
                missing.path().to_str().expect("path"),
                "--algo",
                "sha256",
                "--digest",
            ],
            1,
        )
        .is_empty()
    );
}

#[test]
fn checksum_digest_rejects_invalid_output_combinations() {
    let temp = setup_temp_dir();
    let source = temp.child("hello.bin");
    source.write_str("hello world").expect("fixture");
    let source = source.path().to_string_lossy().into_owned();

    for args in [
        vec!["checksum", source.as_str(), "--digest"],
        vec![
            "--json",
            "checksum",
            source.as_str(),
            "--algo",
            "sha256",
            "--digest",
        ],
        vec![
            "checksum",
            source.as_str(),
            "--algo",
            "sha256",
            "--digest",
            "--dry-run",
        ],
        vec![
            "checksum",
            "--input",
            source.as_str(),
            "--algo",
            "sha1",
            "--algo",
            "sha256",
            "--digest",
        ],
        vec![
            "checksum",
            "--input",
            source.as_str(),
            "--algo",
            "sha256",
            "--digest",
            "--json",
        ],
        vec![
            "--dry-run",
            "checksum",
            "--input",
            source.as_str(),
            "--algo",
            "sha256",
            "--digest",
        ],
    ] {
        let output = digest(&args, 2);
        if args.contains(&"--json") {
            let report: Value = serde_json::from_slice(&output).expect("JSON argument error");
            assert_eq!(report["error"]["code"], "cli.invalid_arguments");
            assert_eq!(report["exit_code"], 2);
        } else {
            assert!(
                output.is_empty(),
                "invalid plain args must not write stdout"
            );
        }
    }
}

#[test]
fn checksum_digest_positional_input_ignores_color() {
    let output = command_stdout_with_stdin(
        &["checksum", "-", "--algo", "sha256", "--digest", "--color"],
        b"hello world",
        0,
    );
    assert_eq!(output, format!("{HELLO_WORLD_SHA256}\n").as_bytes());
}

#[test]
fn human_results_checksum_shows_probe_identity_and_variant_digests() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    let mut bytes = vec![0_u8; 16 + 16_384];
    bytes[..4].copy_from_slice(b"NES\x1a");
    bytes[4] = 1;
    fs::write(input.path(), bytes).expect("NES fixture");
    let path = input.path().to_str().expect("path");
    let report: Value = serde_json::from_slice(&command_stdout(
        &[
            "checksum", "-i", path, "--algo", "crc32", "--probe", "--json",
        ],
        0,
    ))
    .expect("JSON report");
    let output = String::from_utf8(command_stdout(
        &["checksum", "-i", path, "--algo", "crc32", "--probe"],
        0,
    ))
    .expect("UTF-8");
    assert!(
        output.contains("Platform")
            && output.contains(report["details"]["platform"].as_str().expect("platform")),
        "{output}"
    );
    let variants = report["details"]["checksum_variants"]
        .as_array()
        .expect("variants");
    assert!(variants.len() > 1);
    for variant in variants {
        assert!(
            output.contains(variant["checksums"]["crc32"].as_str().expect("digest")),
            "{output}"
        );
    }
}

#[test]
fn ambiguous_archive_checksum_preserves_specific_error_code_in_json_and_jsonl() {
    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/rom-weaver-webapp/tests/fixtures/archives/multi-rom.zip");
    let path = fixture.to_str().expect("fixture path");

    let json_report: Value =
        serde_json::from_slice(&command_stdout(&["checksum", path, "--json"], 1))
            .expect("JSON error report");
    assert_eq!(json_report["exit_code"], 1);
    assert_eq!(json_report["error"]["code"], "extract.ambiguous_entries");
    let json_message = json_report["error"]["message"].as_str().expect("message");
    assert!(
        json_message.contains("bonus.sfc") && json_message.contains("game.bin"),
        "{json_message}"
    );

    let jsonl_output =
        String::from_utf8(command_stdout(&["checksum", path, "--jsonl"], 1)).expect("UTF-8");
    let last_event: Value = serde_json::from_str(
        jsonl_output
            .lines()
            .rfind(|line| !line.trim().is_empty())
            .expect("final JSONL event"),
    )
    .expect("JSONL event");
    assert_eq!(
        last_event["details"]["error"]["code"],
        "extract.ambiguous_entries"
    );
    assert_eq!(last_event["details"]["error"]["exit_code"], 1);
    let jsonl_message = last_event["details"]["error"]["message"]
        .as_str()
        .expect("message");
    assert!(
        jsonl_message.contains("bonus.sfc") && jsonl_message.contains("game.bin"),
        "{jsonl_message}"
    );
}

fn repo_fixture(relative: &str) -> String {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(relative)
        .to_str()
        .expect("fixture path")
        .to_string()
}

fn human_stdout(args: &[&str], expected_code: i32) -> String {
    String::from_utf8(command_stdout(args, expected_code)).expect("UTF-8 output")
}

#[test]
fn human_checksum_names_the_archive_member_it_hashed() {
    let zip = repo_fixture("packages/rom-weaver-webapp/tests/fixtures/archives/one-rom.zip");
    assert_eq!(
        human_stdout(&["checksum", &zip, "-a", "crc32"], 0),
        "Source  one-rom.zip → game.bin\nCRC32   c6fb1252\n"
    );
    assert_eq!(
        human_stdout(&["checksum", &zip, "-a", "crc32", "--no-extract"], 0),
        "Source  one-rom.zip\nCRC32   40d01973\n"
    );
    // Digest and JSON output carry no source line.
    assert_eq!(
        command_stdout(&["checksum", &zip, "-a", "crc32", "--digest"], 0),
        b"c6fb1252\n"
    );
    let json = parse_single_json_line(&command_stdout(
        &["checksum", &zip, "-a", "crc32", "--json"],
        0,
    ));
    assert_eq!(json["details"]["file_name"], "game.bin");
    assert!(json["details"]["source"].is_null(), "{json}");
    // A plain file keeps its output unchanged.
    let plain = repo_fixture("tests/fixtures/vcdiff/secondary-source.bin");
    assert_eq!(
        human_stdout(&["checksum", &plain, "-a", "crc32"], 0),
        "CRC32  29142303\n"
    );
}

#[test]
fn checksum_start_accepts_hexadecimal_offsets() {
    let source = repo_fixture("tests/fixtures/vcdiff/secondary-source.bin");
    let decimal = human_stdout(
        &[
            "checksum", &source, "--start", "512", "--length", "16", "-a", "crc32",
        ],
        0,
    );
    assert_eq!(decimal, "CRC32  b8b411e5\nRange  512..528\n");
    for (start, length) in [("0x200", "16"), ("0X200", "0x10")] {
        assert_eq!(
            human_stdout(
                &[
                    "checksum", &source, "--start", start, "--length", length, "-a", "crc32",
                ],
                0,
            ),
            decimal,
            "--start {start} --length {length}"
        );
    }
    let output = command_output_with_env(
        &["checksum", &source, "--start", "0xZZ", "-a", "crc32"],
        &[],
        2,
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(stderr.contains("hexadecimal with a 0x prefix"), "{stderr}");
}

#[test]
fn checksum_expect_in_verifies_the_hashed_bytes() {
    let source = repo_fixture("tests/fixtures/vcdiff/secondary-source.bin");
    let verified = human_stdout(
        &[
            "checksum",
            &source,
            "-a",
            "crc32",
            "--expect-in",
            "crc32=29142303",
        ],
        0,
    );
    assert_eq!(verified, "CRC32  29142303\nVerified  CRC32 matches\n");
    assert_eq!(
        human_stdout(&["checksum", &source, "-a", "crc32"], 0),
        "CRC32  29142303\n",
        "no expectation keeps the ordinary output"
    );

    let mismatch = command_output_with_env(
        &["checksum", &source, "--expect-in", "crc32=00000000"],
        &[],
        1,
    );
    assert!(
        mismatch.stdout.is_empty(),
        "a failed check prints no digests"
    );
    let stderr = String::from_utf8_lossy(&mismatch.stderr);
    assert!(
        stderr.contains("expected 00000000, actual 29142303"),
        "{stderr}"
    );
    let json = parse_single_json_line(&command_stdout(
        &[
            "checksum",
            &source,
            "--expect-in",
            "crc32=00000000",
            "--json",
        ],
        1,
    ));
    assert_eq!(json["error_code"], "checksum.expect_in_mismatch");

    // An expected algorithm outside --algo is computed so it can be compared.
    let json = parse_single_json_line(&command_stdout(
        &[
            "checksum",
            &source,
            "-a",
            "crc32",
            "--expect-in",
            "sha1=C385E8900D89C2707831D19DCBD83C17CD7F545E",
            "--json",
        ],
        0,
    ));
    assert_eq!(
        json["details"]["verified_checksums"]["sha1"],
        "c385e8900d89c2707831d19dcbd83c17cd7f545e"
    );
    // A digest run fails without printing a digest when the check fails.
    let output = command_output_with_env(
        &[
            "checksum",
            &source,
            "-a",
            "crc32",
            "--expect-in",
            "crc32=00000000",
            "--digest",
        ],
        &[],
        1,
    );
    assert!(output.stdout.is_empty());
}

#[test]
fn checksum_hashes_several_files_in_input_order() {
    let source = repo_fixture("tests/fixtures/vcdiff/secondary-source.bin");
    let target = repo_fixture("tests/fixtures/vcdiff/secondary-target.bin");
    let single = |path: &str| human_stdout(&["checksum", path], 0);
    assert_eq!(
        human_stdout(&["checksum", &source, &target], 0),
        format!(
            "File   {source}\n{}\nFile   {target}\n{}",
            single(&source),
            single(&target)
        )
    );
    assert!(single(&source).starts_with("CRC32  29142303\n"));
    assert!(single(&target).starts_with("CRC32  221d2d6c\n"));

    let json = parse_single_json_line(&command_stdout(
        &["checksum", &target, &source, "-a", "crc32", "--json"],
        0,
    ));
    let files = json["details"]["files"].as_array().expect("files");
    assert_eq!(files.len(), 2);
    assert_eq!(files[0]["path"], target.as_str());
    assert_eq!(files[0]["checksums"]["crc32"], "221d2d6c");
    assert_eq!(files[1]["path"], source.as_str());
    assert_eq!(files[1]["checksums"]["crc32"], "29142303");

    // An unreadable file fails the run and is named, and the other file keeps its digests.
    let output = command_output_with_env(&["checksum", &source, "missing.bin"], &[], 1);
    assert_eq!(
        String::from_utf8_lossy(&output.stdout),
        format!("File   {source}\n{}", single(&source))
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(stderr.contains("missing.bin"), "{stderr}");
    // --digest prints one bare digest, so it takes one file.
    command_stdout(
        &["checksum", &source, &target, "-a", "crc32", "--digest"],
        2,
    );
    // -i still takes one file and does not mix with FILE.
    command_stdout(&["checksum", &source, "-i", &target], 2);
}

#[test]
fn checksum_rejects_stdin_listed_twice() {
    let source = repo_fixture("tests/fixtures/vcdiff/secondary-source.bin");
    let output = command_output_with_env(&["checksum", "-", &source, "-"], &[], 2);
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(stderr.contains("stdin can be used only once"), "{stderr}");
    // One `-` among several files is still fine.
    let stdin = command_stdout_with_stdin(&["checksum", &source, "-", "-a", "crc32"], b"abc", 0);
    assert!(String::from_utf8_lossy(&stdin).contains("352441c2"));
}

#[test]
fn checksum_expect_in_mismatch_names_the_variant_that_matches() {
    let temp = setup_temp_dir();
    let input = temp.child("game.nes");
    let mut bytes = vec![0_u8; 16 + 16_384];
    bytes[..4].copy_from_slice(b"NES\x1a");
    bytes[4] = 1;
    fs::write(input.path(), bytes).expect("NES fixture");
    let path = input.path().to_str().expect("path");
    let report = parse_single_json_line(&command_stdout(
        &["checksum", path, "-a", "crc32", "--json"],
        0,
    ));
    let raw = report["details"]["checksums"]["crc32"]
        .as_str()
        .expect("raw crc32");
    let headerless = report["details"]["checksum_variants"]
        .as_array()
        .expect("variants")
        .iter()
        .find(|variant| variant["id"] == "remove-header")
        .expect("header-removed variant");
    let label = headerless["label"].as_str().expect("variant label");
    let headerless_crc = headerless["checksums"]["crc32"]
        .as_str()
        .expect("headerless crc32");
    assert_ne!(raw, headerless_crc);

    let expectation = format!("crc32={headerless_crc}");
    let output = command_output_with_env(&["checksum", path, "--expect-in", &expectation], &[], 1);
    assert!(output.stdout.is_empty(), "a failed check prints no digests");
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains(&format!(
            "expected {headerless_crc}, actual {raw}; the {label} variant has the expected checksum"
        )),
        "{stderr}"
    );

    // A wrong digest that no variant has gets no variant hint.
    let output =
        command_output_with_env(&["checksum", path, "--expect-in", "crc32=00000000"], &[], 1);
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(stderr.contains("checksum mismatch for crc32"), "{stderr}");
    assert!(!stderr.contains("variant has the expected"), "{stderr}");
}

#[test]
fn checksum_expect_in_applies_to_every_file_in_a_multi_file_run() {
    let source = repo_fixture("tests/fixtures/vcdiff/secondary-source.bin");
    let target = repo_fixture("tests/fixtures/vcdiff/secondary-target.bin");
    assert_eq!(
        human_stdout(
            &[
                "checksum",
                &source,
                &source,
                "-a",
                "crc32",
                "--expect-in",
                "crc32=29142303",
            ],
            0,
        ),
        format!(
            "File   {source}\nCRC32  29142303\nVerified  CRC32 matches\n\n\
             File   {source}\nCRC32  29142303\nVerified  CRC32 matches\n"
        )
    );

    // A file that does not match fails the run and is named.
    let output = command_output_with_env(
        &[
            "checksum",
            &source,
            &target,
            "-a",
            "crc32",
            "--expect-in",
            "crc32=29142303",
            "-v",
        ],
        &[],
        1,
    );
    assert_eq!(
        String::from_utf8_lossy(&output.stdout),
        format!("File   {source}\nCRC32  29142303\nVerified  CRC32 matches\n"),
        "a failed check prints no digests for its file"
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(stderr.contains(&format!("{target}: ")), "{stderr}");
    assert!(
        stderr.contains("expected 29142303, actual 221d2d6c"),
        "{stderr}"
    );
    assert!(
        stderr.contains("code: checksum.expect_in_mismatch"),
        "{stderr}"
    );
}

#[test]
fn multi_file_checksum_names_the_archive_member_it_hashed() {
    let zip = repo_fixture("packages/rom-weaver-webapp/tests/fixtures/archives/one-rom.zip");
    let plain = repo_fixture("tests/fixtures/vcdiff/secondary-source.bin");
    assert_eq!(
        human_stdout(&["checksum", &zip, &plain, "-a", "crc32"], 0),
        format!("File   {zip} → game.bin\nCRC32  c6fb1252\n\nFile   {plain}\nCRC32  29142303\n")
    );
    // --no-extract hashes the archive itself, so no member is named.
    assert_eq!(
        human_stdout(
            &["checksum", &zip, &plain, "-a", "crc32", "--no-extract"],
            0
        ),
        format!("File   {zip}\nCRC32  40d01973\n\nFile   {plain}\nCRC32  29142303\n")
    );
}
