use std::fs;

use rom_weaver_core::{
    PatchApplyRequest, PatchChecksumValidation, PatchCreateFormatOptions, PatchCreateRequest,
    PatchHandler, PatchValidateRequest, SolidPatchMetadata,
};

use super::*;
use crate::{
    SOLID,
    test_support::{
        RoundTripCase, TestDir, assert_round_trip, finishes_within_deadline, report_endpoints,
        test_context_with_threads_in_root as test_context_with_threads,
    },
};

#[test]
fn parse_rejects_invalid_magic() {
    let temp = TestDir::new();
    let patch = temp.child("broken.solid");
    fs::write(&patch, b"XX\x04\x00bad").expect("fixture");

    let handler = SolidPatchHandler::new(&SOLID);
    let error = handler
        .parse(&patch, &test_context_with_threads(&temp, 1))
        .expect_err("parse should fail");
    assert!(error.to_string().contains("SOLID patch"));
}

#[test]
fn parse_reports_normalized_source_md5_endpoint() {
    let temp = TestDir::new();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("patch.solid");
    fs::write(&original, b"ABCDEF").expect("source");
    fs::write(&modified, b"ABCDzz").expect("target");

    let handler = SolidPatchHandler::new(&SOLID);
    handler
        .create(
            &PatchCreateRequest {
                original: original.clone(),
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let report = handler
        .parse(&patch, &test_context_with_threads(&temp, 1))
        .expect("parse");
    let parsed = parse_solid_patch_file(&patch).expect("parsed");

    let endpoints = report_endpoints(&report);
    assert_eq!(endpoints.len(), 1);
    assert_eq!(
        endpoints[0]["input"]["checksums"]["md5"].as_str(),
        Some(format_md5_hex(parsed.source_md5).as_str())
    );
    assert!(endpoints[0]["input"].get("size").is_none());
    assert!(
        endpoints[0]["output"]
            .as_object()
            .expect("output")
            .is_empty()
    );
}

#[test]
fn create_and_apply_round_trip_for_truncate_case() {
    let handler = SolidPatchHandler::new(&SOLID);
    assert_round_trip(
        &handler,
        &RoundTripCase {
            patch_extension: "solid",
            create_threads: 2,
            apply_threads: 1,
            in_root: true,
            ..RoundTripCase::new(b"ABCDEFGHIJ", b"ABCDzzG", "solid")
        },
    );
}

#[test]
fn create_and_apply_round_trip_for_expand_case() {
    finishes_within_deadline(|| {
        let handler = SolidPatchHandler::new(&SOLID);
        assert_round_trip(
            &handler,
            &RoundTripCase {
                patch_extension: "solid",
                create_threads: 2,
                apply_threads: 1,
                in_root: true,
                patch_assert: Some(|patch_bytes| {
                    assert_eq!(&patch_bytes[..SOLID_MAGIC.len()], SOLID_MAGIC);
                    let addr_param = patch_bytes[SOLID_MAGIC.len() + 1];
                    assert_eq!((addr_param & MOD_ACTION_MASK) >> 4, MOD_ACTION_EXPAND);
                }),
                ..RoundTripCase::new(b"ABCDEF", b"ABXCDEFZ", "solid")
            },
        );
    });
}

#[test]
fn create_is_deterministic_across_thread_budgets() {
    let temp = TestDir::new();
    let original = temp.child("old-large.bin");
    let modified = temp.child("new-large.bin");
    let single_patch = temp.child("single/update.solid");
    let parallel_patch = temp.child("parallel/update.solid");

    let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 48 * 1024;
    let mut source = vec![0u8; len];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 5 + (index >> 1)) & 0xff) as u8;
    }
    let mut target = source.clone();
    for index in (0..target.len()).step_by(4099) {
        target[index] ^= 0x66;
    }

    fs::write(&original, &source).expect("source");
    fs::write(&modified, &target).expect("target");

    let handler = SolidPatchHandler::new(&SOLID);
    let single_report = handler
        .create(
            &PatchCreateRequest {
                original: original.clone(),
                modified: modified.clone(),
                output: single_patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("single create");
    let parallel_report = handler
        .create(
            &PatchCreateRequest {
                original,
                modified,
                output: parallel_patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("parallel create");

    assert!(
        !single_report
            .thread_execution
            .expect("single execution")
            .used_parallelism
    );
    assert!(
        parallel_report
            .thread_execution
            .expect("parallel execution")
            .used_parallelism
    );

    assert_eq!(
        fs::read(single_patch).expect("single patch"),
        fs::read(parallel_patch).expect("parallel patch")
    );
}

#[test]
fn create_is_deterministic_when_diff_crosses_chunk_boundary_and_expands_suffix() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let original = temp.child("old-boundary.bin");
        let modified = temp.child("new-boundary.bin");
        let single_patch = temp.child("single/boundary.solid");
        let parallel_patch = temp.child("parallel/boundary.solid");
        let output = temp.child("output-boundary.bin");

        let original_len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 8;
        let mut source = vec![0u8; original_len];
        for (index, byte) in source.iter_mut().enumerate() {
            *byte = ((index * 3) & 0xff) as u8;
        }
        let mut target = source.clone();
        target.resize(original_len + 32, 0);
        let run_start = super::CREATE_THREAD_SCAN_CHUNK_BYTES - 4;
        for (index, byte) in target.iter_mut().enumerate().skip(run_start) {
            *byte = ((index * 13 + 5) & 0xff) as u8;
        }

        fs::write(&original, &source).expect("source");
        fs::write(&modified, &target).expect("target");

        let handler = SolidPatchHandler::new(&SOLID);
        let single_report = handler
            .create(
                &PatchCreateRequest {
                    original: original.clone(),
                    modified: modified.clone(),
                    output: single_patch.clone(),
                    format: "solid".into(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("single create");
        let parallel_report = handler
            .create(
                &PatchCreateRequest {
                    original: original.clone(),
                    modified: modified.clone(),
                    output: parallel_patch.clone(),
                    format: "solid".into(),
                },
                &test_context_with_threads(&temp, 8),
            )
            .expect("parallel create");

        assert!(
            !single_report
                .thread_execution
                .expect("single execution")
                .used_parallelism
        );
        assert!(
            parallel_report
                .thread_execution
                .expect("parallel execution")
                .used_parallelism
        );
        assert_eq!(
            fs::read(&single_patch).expect("single patch"),
            fs::read(&parallel_patch).expect("parallel patch")
        );

        let patch_bytes = fs::read(&parallel_patch).expect("patch bytes");
        let parsed = parse_solid_patch_bytes(&patch_bytes).expect("parse");
        match parsed.resize {
            ResizeAction::Expand { size, .. } => assert_eq!(size, 32),
            _ => panic!("expected expand resize action"),
        }
        assert_eq!(parsed.expansion_data.len(), 32);

        handler
            .apply(
                &PatchApplyRequest {
                    input: original,
                    patches: vec![parallel_patch],
                    output: output.clone(),
                },
                &test_context_with_threads(&temp, 2),
            )
            .expect("apply");
        assert_eq!(fs::read(output).expect("output"), target);
    });
}

#[test]
fn create_can_emit_patch_info_flag_with_seven_strings() {
    let temp = TestDir::new();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.solid");
    fs::write(&original, b"abcdefgh").expect("fixture");
    fs::write(&modified, b"abcXefgh").expect("fixture");

    let options = PatchCreateFormatOptions::Solid(SolidPatchMetadata {
        system: Some("NDS".into()),
        game: Some("Example Game".into()),
        hack: Some("Example Hack".into()),
        version: Some("v1.0".into()),
        author: Some("rom-weaver".into()),
        contact: Some("example@example.com".into()),
        comment: Some("generated in tests".into()),
        extended: true,
    });
    let handler = SolidPatchHandler::new(&SOLID);
    handler
        .create_with_options(
            &PatchCreateRequest {
                original,
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            Some(&options),
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let patch_bytes = fs::read(&patch).expect("patch bytes");
    let addr_param = patch_bytes[SOLID_MAGIC.len() + 1];
    assert_ne!(addr_param & PATCH_INFO_FLAG, 0);

    let mut cursor = SOLID_MAGIC.len() + 2;
    let width = if addr_param & BIG_FILE_FLAG != 0 {
        8
    } else {
        4
    };
    let _primitive_count = read_u64_le(&patch_bytes, &mut cursor, width, "SOLID primitive count")
        .expect("primitive count");
    let _source_md5 = read_md5(&patch_bytes, &mut cursor).expect("md5");
    let _creation_date = read_exact(&patch_bytes, &mut cursor, SOLID_DATE_LEN).expect("date");

    let mut description_strings = Vec::new();
    for _ in 0..SOLID_MAX_DESCRIPTION_COUNT {
        description_strings.push(
            read_null_terminated_string(&patch_bytes, &mut cursor).expect("description string"),
        );
    }

    assert_eq!(description_strings[0], "NDS");
    assert_eq!(description_strings[1], "Example Game");
    assert_eq!(description_strings[2], "Example Hack");
    assert_eq!(description_strings[3], "v1.0");
    assert_eq!(description_strings[4], "rom-weaver");
    assert_eq!(description_strings[5], "example@example.com");
    assert_eq!(description_strings[6], "generated in tests");
}

#[test]
fn parse_reports_description_strings_in_label_and_details() {
    let temp = TestDir::new();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.solid");
    fs::write(&original, b"abcdefgh").expect("fixture");
    fs::write(&modified, b"abcXefgh").expect("fixture");
    let options = PatchCreateFormatOptions::Solid(SolidPatchMetadata {
        system: Some("NDS".into()),
        game: Some("Example Game".into()),
        hack: Some("Example Hack".into()),
        version: Some("v1.0".into()),
        author: Some("rom-weaver".into()),
        contact: None,
        comment: None,
        extended: true,
    });
    let handler = SolidPatchHandler::new(&SOLID);
    handler
        .create_with_options(
            &PatchCreateRequest {
                original,
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            Some(&options),
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let report = handler
        .parse(&patch, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(
        report
            .label
            .contains("; info NDS | Example Game | Example Hack | v1.0 | rom-weaver;"),
        "label: {}",
        report.label
    );
    let descriptions = &report.details.as_ref().expect("details")["patch"]["descriptions"];
    assert_eq!(
        descriptions,
        &serde_json::json!([
            "NDS",
            "Example Game",
            "Example Hack",
            "v1.0",
            "rom-weaver",
            "",
            ""
        ])
    );
}

#[test]
fn create_can_override_basic_metadata_without_extended_header() {
    let temp = TestDir::new();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.solid");
    fs::write(&original, b"abcdefgh").expect("fixture");
    fs::write(&modified, b"abcXefgh").expect("fixture");

    let options = PatchCreateFormatOptions::Solid(SolidPatchMetadata {
        system: Some("NDS".into()),
        game: Some("Example Game".into()),
        hack: Some("Example Hack".into()),
        ..SolidPatchMetadata::default()
    });
    SolidPatchHandler::new(&SOLID)
        .create_with_options(
            &PatchCreateRequest {
                original,
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            Some(&options),
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let bytes = fs::read(patch).expect("patch bytes");
    assert_eq!(bytes[SOLID_MAGIC.len() + 1] & PATCH_INFO_FLAG, 0);
    assert!(
        bytes
            .windows(b"NDS\0Example Game\0Example Hack\0".len())
            .any(|window| window == b"NDS\0Example Game\0Example Hack\0")
    );
}

#[test]
fn apply_rejects_md5_mismatch() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let original = temp.child("old.bin");
        let modified = temp.child("new.bin");
        let patch = temp.child("update.solid");
        let wrong_input = temp.child("wrong.bin");
        let output = temp.child("output.bin");

        fs::write(&original, b"ABCDEFGH").expect("fixture");
        fs::write(&modified, b"ABCXEFGH").expect("fixture");
        fs::write(&wrong_input, b"XXXXXXXX").expect("fixture");

        let handler = SolidPatchHandler::new(&SOLID);
        handler
            .create(
                &PatchCreateRequest {
                    original,
                    modified,
                    output: patch.clone(),
                    format: "solid".into(),
                },
                &test_context_with_threads(&temp, 2),
            )
            .expect("create");

        let error = handler
            .apply(
                &PatchApplyRequest {
                    input: wrong_input,
                    patches: vec![patch],
                    output,
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect_err("apply should fail");
        assert!(error.to_string().contains("MD5 mismatch"));
    });
}

#[test]
fn apply_runtime_threads_match_capabilities_for_multi_primitive_patch() {
    let temp = TestDir::new();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.solid");
    let output = temp.child("output.bin");

    let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 96 * 1024;
    let mut source = vec![0u8; len];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 9 + (index >> 3)) & 0xff) as u8;
    }
    let mut target = source.clone();
    for index in (0..target.len()).step_by(2053) {
        target[index] ^= 0x3c;
    }

    fs::write(&original, &source).expect("source");
    fs::write(&modified, &target).expect("target");

    let handler = SolidPatchHandler::new(&SOLID);
    let capabilities = handler.capabilities();
    assert!(capabilities.threaded_output);

    handler
        .create(
            &PatchCreateRequest {
                original: original.clone(),
                modified: modified.clone(),
                output: patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");

    let apply_report = handler
        .apply(
            &PatchApplyRequest {
                input: original,
                patches: vec![patch],
                output: output.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("apply");

    let execution = apply_report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 8);
    assert!(execution.used_parallelism);
    assert_eq!(fs::read(output).expect("output"), target);
}

/// Assemble a hand-crafted SOLID patch with the default version, a 4-byte
/// `primitiveCount` (no big-file flag), three empty description strings (no
/// patch-info flag), and a zeroed source MD5. `body` carries everything after
/// the description block: resize fields (per the `mod_action` encoded in
/// `addr_param`), primitive records, then any expansion payload.
fn assemble_solid(addr_param: u8, primitive_count: u32, body: &[u8]) -> Vec<u8> {
    assemble_solid_versioned(SOLID_FORMAT_VERSION, addr_param, primitive_count, body)
}

fn assemble_solid_versioned(
    version: u8,
    addr_param: u8,
    primitive_count: u32,
    body: &[u8],
) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(SOLID_MAGIC);
    out.push(version);
    out.push(addr_param);
    out.extend_from_slice(&primitive_count.to_le_bytes());
    out.extend_from_slice(&[0u8; SOLID_MD5_LEN]);
    out.extend_from_slice(&[0u8, 0, 0]); // date -> decodes to None
    out.push(0); // description 1 (empty)
    out.push(0); // description 2 (empty)
    out.push(0); // description 3 (empty)
    out.extend_from_slice(body);
    out
}

/// Run both SOLID decoders over the same bytes: the streaming file parser
/// (`parse_solid_patch_file`, written to disk) and the in-memory byte parser
/// (`parse_solid_patch_bytes`). Both share the on-disk format so each error and
/// decode arm should agree.
fn parse_solid_both(
    temp: &TestDir,
    name: &str,
    bytes: &[u8],
) -> (Result<ParsedSolidPatch>, Result<ParsedSolidPatch>) {
    let path = temp.child(name);
    fs::write(&path, bytes).expect("write crafted patch");
    (
        parse_solid_patch_file(&path),
        parse_solid_patch_bytes(bytes),
    )
}

fn assert_both_err_contains(
    results: (Result<ParsedSolidPatch>, Result<ParsedSolidPatch>),
    needle: &str,
) {
    let (file_result, bytes_result) = results;
    let file_err = file_result.expect_err("file parser should reject");
    let bytes_err = bytes_result.expect_err("bytes parser should reject");
    assert!(
        file_err.to_string().contains(needle),
        "file parser error did not contain {needle:?}: {file_err}"
    );
    assert!(
        bytes_err.to_string().contains(needle),
        "bytes parser error did not contain {needle:?}: {bytes_err}"
    );
}

/// One base-addressed literal ("AB" at delta 0), one relative literal ("C" one
/// byte further on), and one 0xFF-addressed RLE run (two bytes of 0x5A). Drives
/// every primitive-address arm plus both payload variants.
fn mixed_primitive_patch() -> Vec<u8> {
    let body = [
        0x00, 0x02, 0x00, 0x00, b'A', b'B', // base-addr literal "AB", base delta 0 (2-byte)
        0x01, 0x01, b'C', // relative (+1) literal "C"
        0xFF, 0x00, 0x02, 0x5A, // 0xFF addr, RLE length 2 value 0x5A
    ];
    // addr_param 0x01: baseAddrSize encoded 1 -> 2-byte base addresses, modFileAction none.
    assemble_solid(0x01, 3, &body)
}

#[test]
fn parse_rejects_header_below_minimum_length() {
    let temp = TestDir::new();
    assert_both_err_contains(
        parse_solid_both(&temp, "tiny.solid", b"SP\x04\x01"),
        "too small to contain a valid header",
    );
}

#[test]
fn parse_rejects_unsupported_version() {
    let temp = TestDir::new();
    let bytes = assemble_solid_versioned(SOLID_FORMAT_VERSION + 1, 0x01, 0, &[]);
    assert_both_err_contains(
        parse_solid_both(&temp, "version.solid", &bytes),
        "unsupported version",
    );
}

#[test]
fn parse_rejects_unsupported_mod_file_action() {
    let temp = TestDir::new();
    // modFileAction bits = 3 (> MOD_ACTION_TRUNCATE).
    let bytes = assemble_solid(0x30, 0, &[]);
    assert_both_err_contains(
        parse_solid_both(&temp, "mod-action.solid", &bytes),
        "unsupported modFileAction",
    );
}

#[test]
fn parse_rejects_extension_flag() {
    let temp = TestDir::new();
    let bytes = assemble_solid(EXTENSION_FLAG, 0, &[]);
    assert_both_err_contains(
        parse_solid_both(&temp, "extension.solid", &bytes),
        "extensionFlag",
    );
}

#[test]
fn parse_rejects_base_addr_when_base_size_disabled() {
    let temp = TestDir::new();
    // addr_param 0x00 disables baseAddrSize, but the lone primitive uses addr_byte 0
    // (base addressing) which requires it.
    let body = [0x00, 0x02];
    let bytes = assemble_solid(0x00, 1, &body);
    assert_both_err_contains(
        parse_solid_both(&temp, "base-disabled.solid", &bytes),
        "baseAddrSize is disabled",
    );
}

#[test]
fn parse_rejects_truncated_literal_payload() {
    let temp = TestDir::new();
    // One relative literal claiming 4 payload bytes but only 2 are present.
    let body = [0x01, 0x04, 0xAA, 0xBB];
    let bytes = assemble_solid(0x00, 1, &body);
    assert_both_err_contains(
        parse_solid_both(&temp, "truncated.solid", &bytes),
        "ended unexpectedly",
    );
}

#[test]
fn parse_rejects_unexpected_trailing_data() {
    let temp = TestDir::new();
    // Zero primitives, no resize: the extra 0x99 byte is unexpected trailing data.
    let bytes = assemble_solid(0x00, 0, &[0x99]);
    assert_both_err_contains(
        parse_solid_both(&temp, "trailing.solid", &bytes),
        "unexpected trailing data",
    );
}

#[test]
fn parse_decodes_all_primitive_address_and_payload_arms() {
    let temp = TestDir::new();
    let bytes = mixed_primitive_patch();
    let (file_result, bytes_result) = parse_solid_both(&temp, "mixed.solid", &bytes);
    file_result.expect("file parser should accept mixed patch");
    let parsed = bytes_result.expect("bytes parser should accept mixed patch");

    assert!(matches!(parsed.resize, ResizeAction::None));
    assert_eq!(parsed.primitives.len(), 3);

    assert_eq!(parsed.primitives[0].addr_byte, 0);
    assert_eq!(parsed.primitives[0].base_delta, Some(0));
    assert!(matches!(
        parsed.primitives[0].payload,
        PrimitivePayload::Literal(ref data) if data.as_slice() == b"AB"
    ));

    assert_eq!(parsed.primitives[1].addr_byte, 1);
    assert_eq!(parsed.primitives[1].base_delta, None);
    assert!(matches!(
        parsed.primitives[1].payload,
        PrimitivePayload::Literal(ref data) if data.as_slice() == b"C"
    ));

    assert_eq!(parsed.primitives[2].addr_byte, 0xFF);
    assert!(matches!(
        parsed.primitives[2].payload,
        PrimitivePayload::Rle {
            len: 2,
            value: 0x5A
        }
    ));
}

#[test]
fn apply_writes_relative_and_rle_primitives() {
    let temp = TestDir::new();
    let source = temp.child("src.bin");
    let patch = temp.child("mixed.solid");
    let output = temp.child("out.bin");
    fs::write(&source, [0u8; 8]).expect("source");
    fs::write(&patch, mixed_primitive_patch()).expect("patch");

    let handler = SolidPatchHandler::new(&SOLID);
    handler
        .apply(
            &PatchApplyRequest {
                input: source,
                patches: vec![patch],
                output: output.clone(),
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("apply");

    assert_eq!(
        fs::read(&output).expect("output"),
        vec![0x41, 0x42, 0x00, 0x43, 0x5A, 0x5A, 0x00, 0x00]
    );
}

/// Resize body for `modFileAction` expand: `resizeFileAddr`, `resizeFileDataSize`, then the
/// payload (which sits after the primitives, so these tests carry none).
fn expand_body(address: u32, data: &[u8]) -> Vec<u8> {
    let mut body = Vec::new();
    body.extend_from_slice(&address.to_le_bytes());
    body.extend_from_slice(&(data.len() as u32).to_le_bytes());
    body.extend_from_slice(data);
    body
}

fn truncate_patch(size: u32) -> Vec<u8> {
    // modFileAction truncate (2 << 4), zero primitives.
    assemble_solid(0x20, 0, &size.to_le_bytes())
}

fn expand_patch(address: u32, data: &[u8]) -> Vec<u8> {
    // modFileAction expand (1 << 4), zero primitives.
    assemble_solid(0x10, 0, &expand_body(address, data))
}

/// One literal primitive at base address 16 (two-byte base width, no resize).
fn literal_primitive_at_16_patch() -> Vec<u8> {
    assemble_solid(0x01, 1, &[0x00, 0x01, 0x10, 0x00, b'Z'])
}

/// Applies `patch` to `source` at one and four threads and validates it, returning the
/// output bytes after checking every apply path agrees.
fn apply_and_validate_solid(source: &[u8], patch: &[u8]) -> Vec<u8> {
    let temp = TestDir::new();
    let source_path = temp.child("src.bin");
    let patch_path = temp.child("patch.solid");
    fs::write(&source_path, source).expect("source");
    fs::write(&patch_path, patch).expect("patch");
    let handler = SolidPatchHandler::new(&SOLID);
    let context = |threads| {
        test_context_with_threads(&temp, threads)
            .with_patch_checksum_validation(PatchChecksumValidation::Ignore)
    };

    handler
        .validate(
            &PatchValidateRequest {
                input: source_path.clone(),
                patches: vec![patch_path.clone()],
            },
            &context(1),
        )
        .expect("validate must agree with apply");
    let mut outputs = Vec::new();
    for threads in [1usize, 4] {
        let output = temp.child(&format!("out-{threads}.bin"));
        handler
            .apply(
                &PatchApplyRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: output.clone(),
                },
                &context(threads),
            )
            .expect("apply");
        outputs.push(fs::read(output).expect("output"));
    }
    assert_eq!(outputs[0], outputs[1], "thread paths must agree");
    outputs.remove(0)
}

#[test]
fn expand_overwrites_at_the_resize_address_like_the_reference() {
    // Reference (demo.lf.c): seek to resizeFileAddr and write; the file grows only when the
    // data runs past EOF. Expected bytes are worked by hand.
    let source = b"0123456789";
    assert_eq!(
        apply_and_validate_solid(source, &expand_patch(4, b"XY")),
        b"0123XY6789"
    );
    assert_eq!(
        apply_and_validate_solid(source, &expand_patch(0, b"XY")),
        b"XY23456789"
    );
    assert_eq!(
        apply_and_validate_solid(source, &expand_patch(8, b"WXYZ")),
        b"01234567WXYZ"
    );
    // Created patches expand at the original length, where overwrite and insert coincide.
    assert_eq!(
        apply_and_validate_solid(source, &expand_patch(10, b"XY")),
        b"0123456789XY"
    );
}

#[test]
fn gaps_are_zero_filled_like_the_reference() {
    // Expand address past the end: zero gap, then the data.
    assert_eq!(
        apply_and_validate_solid(b"ABCD", &expand_patch(6, b"XY")),
        b"ABCD\0\0XY"
    );
    // A primitive starting past the end: zero hole, then the byte.
    let mut expected = b"AB".to_vec();
    expected.extend_from_slice(&[0u8; 14]);
    expected.push(b'Z');
    assert_eq!(
        apply_and_validate_solid(b"AB", &literal_primitive_at_16_patch()),
        expected
    );
    // Truncate to a larger size: ftruncate zero-extends.
    let mut expected = b"ABCD".to_vec();
    expected.extend_from_slice(&[0u8; 96]);
    assert_eq!(
        apply_and_validate_solid(b"ABCD", &truncate_patch(100)),
        expected
    );
}

#[test]
fn apply_and_validate_reject_an_implausibly_large_zero_filled_output() {
    let temp = TestDir::new();
    let source_path = temp.child("src.bin");
    fs::write(&source_path, b"ABCD").expect("source");
    let handler = SolidPatchHandler::new(&SOLID);
    let context = || {
        test_context_with_threads(&temp, 1)
            .with_patch_checksum_validation(PatchChecksumValidation::Ignore)
    };

    for (name, patch) in [
        ("truncate", truncate_patch(u32::MAX)),
        ("expand", expand_patch(u32::MAX - 1, b"XY")),
    ] {
        let patch_path = temp.child(&format!("{name}.solid"));
        let output = temp.child(&format!("{name}.bin"));
        fs::write(&patch_path, patch).expect("patch");
        let apply_error = handler
            .apply(
                &PatchApplyRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: output.clone(),
                },
                &context(),
            )
            .expect_err("an implausible output must be rejected");
        let validate_error = handler
            .validate(
                &PatchValidateRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path],
                },
                &context(),
            )
            .expect_err("validate must agree with apply");
        for error in [apply_error, validate_error] {
            assert_eq!(
                error.code(),
                Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
                "{name}: {error}"
            );
        }
        assert!(!output.exists(), "{name}: no output may be created");
    }
}

#[test]
fn parse_reports_label_for_expand_patch() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let original = temp.child("old.bin");
        let modified = temp.child("new.bin");
        let patch = temp.child("expand.solid");
        fs::write(&original, b"ABCDEF").expect("source");
        fs::write(&modified, b"ABCDEFGH").expect("target"); // pure append -> expand by 2

        let handler = SolidPatchHandler::new(&SOLID);
        handler
            .create(
                &PatchCreateRequest {
                    original: original.clone(),
                    modified,
                    output: patch.clone(),
                    format: "solid".into(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("create");

        let report = handler
            .parse(&patch, &test_context_with_threads(&temp, 1))
            .expect("parse");
        assert!(
            report.label.contains("expand at 6 for 2 byte(s)"),
            "{}",
            report.label
        );
        assert!(report.label.contains("created "), "{}", report.label);
        assert!(report.label.contains("source md5"), "{}", report.label);
    });
}

#[test]
fn parse_reports_label_for_truncate_patch() {
    let temp = TestDir::new();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("truncate.solid");
    fs::write(&original, b"ABCDEFGH").expect("source");
    fs::write(&modified, b"ABCD").expect("target"); // shared prefix -> truncate to 4

    let handler = SolidPatchHandler::new(&SOLID);
    handler
        .create(
            &PatchCreateRequest {
                original: original.clone(),
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let report = handler
        .parse(&patch, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(
        report.label.contains("truncate output to 4 byte(s)"),
        "{}",
        report.label
    );
}

#[test]
fn validate_succeeds_for_created_patch() {
    let temp = TestDir::new();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.solid");
    fs::write(&original, b"ABCDEFGH").expect("source");
    fs::write(&modified, b"ABCXEFGH").expect("target");

    let handler = SolidPatchHandler::new(&SOLID);
    handler
        .create(
            &PatchCreateRequest {
                original: original.clone(),
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let report = handler
        .validate(
            &PatchValidateRequest {
                input: original,
                patches: vec![patch],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");
    assert!(report.label.contains("validated"), "{}", report.label);
}

#[test]
fn validate_rejects_md5_mismatch() {
    let temp = TestDir::new();
    let original = temp.child("old.bin");
    let modified = temp.child("new.bin");
    let patch = temp.child("update.solid");
    let wrong_input = temp.child("wrong.bin");
    fs::write(&original, b"ABCDEFGH").expect("source");
    fs::write(&modified, b"ABCXEFGH").expect("target");
    fs::write(&wrong_input, b"ZZZZZZZZ").expect("wrong");

    let handler = SolidPatchHandler::new(&SOLID);
    handler
        .create(
            &PatchCreateRequest {
                original,
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let error = handler
        .validate(
            &PatchValidateRequest {
                input: wrong_input,
                patches: vec![patch],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("validate should reject mismatched source");
    assert!(error.to_string().contains("MD5 mismatch"), "{error}");
}

/// Header bytes up to (but not including) the description block: magic,
/// version, `addr_param`, a 4-byte `primitiveCount`, a zeroed source MD5, and a
/// date that decodes to `None`. Tests that need a malformed description block
/// append their own bytes.
fn solid_header_prefix(addr_param: u8, primitive_count: u32) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(SOLID_MAGIC);
    out.push(SOLID_FORMAT_VERSION);
    out.push(addr_param);
    out.extend_from_slice(&primitive_count.to_le_bytes());
    out.extend_from_slice(&[0u8; SOLID_MD5_LEN]);
    out.extend_from_slice(&[0u8, 0, 0]);
    out
}

fn empty_parsed_patch(resize: ResizeAction, expansion_data: Vec<u8>) -> ParsedSolidPatch {
    ParsedSolidPatch {
        version: SOLID_FORMAT_VERSION,
        source_md5: [0u8; SOLID_MD5_LEN],
        creation_date: None,
        descriptions: Vec::new(),
        resize,
        primitives: Vec::new(),
        expansion_data,
    }
}

#[test]
fn probe_reports_extension_confidence() {
    let temp = TestDir::new();
    let patch = temp.child("probe.solid");
    fs::write(&patch, b"SP").expect("fixture");

    assert_eq!(
        SolidPatchHandler::new(&SOLID).probe(&patch),
        ProbeConfidence::Extension
    );
}

#[test]
fn parse_rejects_invalid_magic_in_a_full_length_header() {
    let temp = TestDir::new();
    let mut bytes = assemble_solid(0x01, 0, &[]);
    bytes[0] = b'X';

    assert_both_err_contains(
        parse_solid_both(&temp, "bad-magic.solid", &bytes),
        "invalid magic header",
    );
}

#[test]
fn parse_reads_seven_description_strings_when_patch_info_flag_is_set() {
    let temp = TestDir::new();
    let mut bytes = solid_header_prefix(PATCH_INFO_FLAG | 0x01, 1);
    for index in 0..SOLID_MAX_DESCRIPTION_COUNT {
        bytes.extend_from_slice(format!("d{index}").as_bytes());
        bytes.push(0);
    }
    bytes.extend_from_slice(&[0x00, 0x01, 0x00, 0x00, b'Z']);

    let (file_result, bytes_result) = parse_solid_both(&temp, "patch-info.solid", &bytes);
    let from_file = file_result.expect("file parser should accept seven descriptions");
    let from_bytes = bytes_result.expect("bytes parser should accept seven descriptions");
    assert_eq!(from_file.primitives.len(), 1);
    assert_eq!(from_bytes.primitives.len(), 1);
    assert_eq!(from_bytes.primitives[0].base_delta, Some(0));
}

#[test]
fn parse_rejects_a_patch_that_ends_before_its_description_block() {
    let temp = TestDir::new();
    let bytes = solid_header_prefix(0x01, 0);

    assert_both_err_contains(
        parse_solid_both(&temp, "no-descriptions.solid", &bytes),
        "ended unexpectedly while reading description strings",
    );
}

#[test]
fn parse_rejects_a_description_string_without_a_terminator() {
    let temp = TestDir::new();
    let mut bytes = solid_header_prefix(0x01, 0);
    bytes.extend_from_slice(b"a\0b\0ccc");
    let path = temp.child("unterminated.solid");
    fs::write(&path, &bytes).expect("fixture");

    let bytes_error =
        parse_solid_patch_bytes(&bytes).expect_err("bytes parser should reject the run-on string");
    assert!(
        bytes_error
            .to_string()
            .contains("missing a terminating NUL byte"),
        "unexpected error: {bytes_error}"
    );
    // The streaming parser has no lookahead, so it runs off the end of the file
    // instead of recognising the missing terminator.
    let file_error =
        parse_solid_patch_file(&path).expect_err("file parser should reject the run-on string");
    assert!(
        file_error.to_string().contains("ended unexpectedly"),
        "unexpected error: {file_error}"
    );
}

#[test]
fn parse_rejects_a_description_string_longer_than_the_maximum() {
    let temp = TestDir::new();
    let mut bytes = solid_header_prefix(0x01, 0);
    bytes.extend_from_slice(b"a\0b\0");
    bytes.extend(std::iter::repeat_n(b'x', SOLID_MAX_DESCRIPTION_LEN + 1));
    bytes.push(0);

    assert_both_err_contains(
        parse_solid_both(&temp, "long-description.solid", &bytes),
        "SOLID_DESCRIPTION_STRING_EXCEEDED_MAX_LEN",
    );
}

#[test]
fn parse_rejects_a_description_string_that_is_not_utf8() {
    let temp = TestDir::new();
    let mut bytes = solid_header_prefix(0x01, 0);
    bytes.extend_from_slice(b"a\0b\0\xff\0");

    assert_both_err_contains(
        parse_solid_both(&temp, "non-utf8-description.solid", &bytes),
        "not valid UTF-8",
    );
}

#[test]
fn apply_grows_the_output_when_a_primitive_writes_past_the_source() {
    let temp = TestDir::new();
    let source = temp.child("short.bin");
    let patch = temp.child("grow.solid");
    let output = temp.child("grown.bin");
    fs::write(&source, b"AB").expect("source");
    fs::write(
        &patch,
        assemble_solid(0x01, 1, &[0x00, 0x04, 0x00, 0x00, b'W', b'X', b'Y', b'Z']),
    )
    .expect("patch");

    SolidPatchHandler::new(&SOLID)
        .apply(
            &PatchApplyRequest {
                input: source,
                patches: vec![patch],
                output: output.clone(),
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("apply");

    assert_eq!(fs::read(&output).expect("output"), b"WXYZ");
}

#[test]
fn apply_resize_rejects_expansion_data_that_does_not_match_the_declared_size() {
    let temp = TestDir::new();
    let output = temp.child("expand-mismatch.bin");
    fs::write(&output, b"0123").expect("fixture");
    let parsed = empty_parsed_patch(
        ResizeAction::Expand {
            address: 0,
            size: 4,
        },
        vec![1, 2],
    );

    let error = apply_resize_action_to_file(&parsed, &output)
        .expect_err("payload length mismatch should fail");
    assert!(
        error
            .to_string()
            .contains("does not match resizeFileDataSize"),
        "unexpected error: {error}"
    );
}

#[test]
fn apply_resize_leaves_the_output_alone_for_a_zero_length_expansion() {
    let temp = TestDir::new();
    let output = temp.child("expand-empty.bin");
    fs::write(&output, b"0123").expect("fixture");
    let parsed = empty_parsed_patch(
        ResizeAction::Expand {
            address: 2,
            size: 0,
        },
        Vec::new(),
    );

    apply_resize_action_to_file(&parsed, &output).expect("zero-length expansion succeeds");
    assert_eq!(fs::read(&output).expect("output"), b"0123");
}

#[test]
fn apply_resize_overwrites_with_expansion_data_at_the_resize_address() {
    let temp = TestDir::new();
    let output = temp.child("expand-splice.bin");
    fs::write(&output, b"0123").expect("fixture");
    let parsed = empty_parsed_patch(
        ResizeAction::Expand {
            address: 2,
            size: 3,
        },
        b"XYZ".to_vec(),
    );

    apply_resize_action_to_file(&parsed, &output).expect("expansion succeeds");
    assert_eq!(fs::read(&output).expect("output"), b"01XYZ");
}

#[test]
fn write_plans_reject_base_addressing_without_a_base_address() {
    let mut parsed = empty_parsed_patch(ResizeAction::None, Vec::new());
    parsed.primitives.push(ParsedPrimitive {
        addr_byte: 0,
        base_delta: None,
        payload: PrimitivePayload::Literal(b"A".to_vec()),
    });

    // `PrimitiveWritePlan` is not `Debug`, so the success arm cannot use `expect_err`.
    let Err(error) = build_primitive_write_plans(&parsed, 4) else {
        panic!("base addressing without a delta should fail");
    };
    assert!(
        error
            .to_string()
            .contains("base addressing without base address bytes"),
        "unexpected error: {error}"
    );
}

#[test]
fn created_primitives_reject_non_monotonic_chunk_addresses() {
    let error = build_created_primitives_from_chunks(vec![(4, vec![1, 2, 3]), (2, vec![9])])
        .expect_err("a backwards chunk should fail");
    assert!(
        error
            .to_string()
            .contains("non-monotonic primitive addresses"),
        "unexpected error: {error}"
    );
}

#[test]
fn created_primitives_split_chunks_longer_than_one_size_byte() {
    let primitives = build_created_primitives_from_chunks(vec![(10, vec![7u8; 300])])
        .expect("long chunk splits");

    assert_eq!(primitives.len(), 2);
    assert_eq!(primitives[0].base_delta, 10);
    assert_eq!(primitives[0].data.len(), usize::from(u8::MAX));
    assert_eq!(primitives[1].base_delta, 0);
    assert_eq!(primitives[1].data.len(), 300 - usize::from(u8::MAX));
}

#[test]
fn read_solid_suffix_returns_nothing_when_the_range_is_empty() {
    let temp = TestDir::new();
    let path = temp.child("suffix.bin");
    fs::write(&path, b"abcdef").expect("fixture");

    assert!(
        read_solid_suffix(&path, 4, 4)
            .expect("empty range")
            .is_empty()
    );
    assert_eq!(read_solid_suffix(&path, 4, 6).expect("tail"), b"ef");
}

#[test]
fn description_strings_reject_nul_bytes_and_over_long_values() {
    let mut output = Vec::new();
    let nul_error =
        write_description_string(&mut output, "a\0b").expect_err("embedded NUL should fail");
    assert!(
        nul_error.to_string().contains("embedded NUL bytes"),
        "unexpected error: {nul_error}"
    );

    let long = "x".repeat(SOLID_MAX_DESCRIPTION_LEN + 1);
    let long_error =
        write_description_string(&mut output, &long).expect_err("over-long value should fail");
    assert!(
        long_error
            .to_string()
            .contains("SOLID_DESCRIPTION_STRING_EXCEEDED_MAX_LEN"),
        "unexpected error: {long_error}"
    );
    assert!(output.is_empty());
}

#[test]
fn read_u8_reports_the_cursor_and_length_at_end_of_input() {
    let mut cursor = 2usize;
    let error =
        read_u8(&[1, 2], &mut cursor, "probe").expect_err("reading past the end should fail");
    assert!(
        error.to_string().contains("SOLID_READ_U8_UNEXPECTED_EOF"),
        "unexpected error: {error}"
    );
    assert!(error.to_string().contains("cursor=2"), "{error}");
}

#[test]
fn integer_readers_and_writers_reject_unsupported_widths() {
    let bytes = [0u8; 8];
    for width in [0usize, 9] {
        let mut cursor = 0usize;
        let read_error = read_u64_le(&bytes, &mut cursor, width, "probe")
            .expect_err("unsupported read width should fail");
        assert!(
            read_error
                .to_string()
                .contains("SOLID_INTEGER_WIDTH_UNSUPPORTED"),
            "unexpected error: {read_error}"
        );

        let mut output = Vec::new();
        let write_error = write_u64_le(&mut output, 1, width, "probe")
            .expect_err("unsupported write width should fail");
        assert!(
            write_error
                .to_string()
                .contains("SOLID_INTEGER_WIDTH_UNSUPPORTED"),
            "unexpected error: {write_error}"
        );
        assert!(output.is_empty());

        let mut parser = SolidFileParser::new(std::io::Cursor::new(bytes.to_vec()), 8);
        let parser_error = parser
            .read_u64_le(width, "probe")
            .expect_err("unsupported streaming width should fail");
        assert!(
            parser_error
                .to_string()
                .contains("SOLID_INTEGER_WIDTH_UNSUPPORTED"),
            "unexpected error: {parser_error}"
        );
    }
}

#[test]
fn file_parser_rejects_a_read_past_the_declared_file_length() {
    let mut parser = SolidFileParser::new(std::io::Cursor::new(vec![0u8; 8]), 4);
    let error = parser
        .read_exact(5, "probe")
        .expect_err("reading past the declared length should fail");

    assert!(
        error
            .to_string()
            .contains("ended unexpectedly while reading binary data"),
        "unexpected error: {error}"
    );
}

#[test]
fn md5_hex_formats_every_nibble() {
    let mut value = [0u8; SOLID_MD5_LEN];
    value[0] = 0x0a;
    value[SOLID_MD5_LEN - 1] = 0xf9;

    let hex = format_md5_hex(value);
    assert!(hex.starts_with("0a"));
    assert!(hex.ends_with("f9"));
    assert_eq!(hex.len(), SOLID_MD5_LEN * 2);
    assert_eq!(
        format_md5_hex([0xff; SOLID_MD5_LEN]),
        "ff".repeat(SOLID_MD5_LEN)
    );
}

#[test]
fn checked_helpers_report_overflow_with_their_operands() {
    let usize_error = checked_add_usize(usize::MAX, 1, "probe").expect_err("usize overflow");
    assert!(
        usize_error.to_string().contains("SOLID_USIZE_ADD_OVERFLOW"),
        "unexpected error: {usize_error}"
    );

    let u64_error = checked_add_u64(u64::MAX, 1, "probe").expect_err("u64 overflow");
    assert!(
        u64_error.to_string().contains("SOLID_U64_ADD_OVERFLOW"),
        "unexpected error: {u64_error}"
    );
    assert!(u64_error.to_string().contains("rhs=1"), "{u64_error}");
}

#[test]
fn patch_dates_round_trip_and_reject_unusable_encodings() {
    let date = PatchDate {
        year: 2024,
        month: 7,
        day: 19,
    };
    let decoded = decode_patch_date(&encode_patch_date(date)).expect("round trip");
    assert_eq!((decoded.year, decoded.month, decoded.day), (2024, 7, 19));

    assert!(decode_patch_date(&[0, 0]).is_none());
    // Day 0 never encodes a real date, so the decoder reports no date at all.
    assert!(decode_patch_date(&[0, 0, 0]).is_none());
}

#[test]
fn encode_patch_date_merges_fields_that_share_a_bit() {
    // The year field is 15 bits wide, so year 1900 + 0x8000 sets the first day bit too.
    let year_overlaps_day = PatchDate {
        year: 1900 + 0x8000,
        month: 1,
        day: 1,
    };
    assert_eq!(encode_patch_date(year_overlaps_day), [0x00, 0x80, 0x00]);

    // Day 32 spills into bit 20, the first month bit.
    let day_overlaps_month = PatchDate {
        year: 1900,
        month: 2,
        day: 32,
    };
    assert_eq!(encode_patch_date(day_overlaps_month), [0x00, 0x00, 0x10]);
}

#[test]
fn file_parser_reports_the_bytes_left_after_each_read() {
    let mut parser = SolidFileParser::new(std::io::Cursor::new(vec![0u8; 10]), 10);
    assert_eq!(parser.remaining(), 10);
    parser.read_exact(4, "probe").expect("read");
    assert_eq!(parser.remaining(), 6);
}

#[test]
fn created_addr_param_encodes_flags_and_mod_action() {
    let full = build_created_addr_param(MOD_ACTION_EXPAND, true, true);
    assert_eq!(full & BASE_ADDR_SIZE_MASK, CREATED_BASE_ADDR_FIELD);
    assert_eq!((full & MOD_ACTION_MASK) >> 4, MOD_ACTION_EXPAND);
    assert_ne!(full & BIG_FILE_FLAG, 0);
    assert_ne!(full & PATCH_INFO_FLAG, 0);

    let plain = build_created_addr_param(MOD_ACTION_NONE, false, false);
    assert_eq!(plain & MOD_ACTION_MASK, 0);
    assert_eq!(plain & BIG_FILE_FLAG, 0);
    assert_eq!(plain & PATCH_INFO_FLAG, 0);
}

#[test]
fn sequential_chunk_scan_emits_suffixes_only_when_asked() {
    let temp = TestDir::new();
    let original = temp.child("seq-original.bin");
    let modified = temp.child("seq-modified.bin");
    let context = test_context_with_threads(&temp, 1);
    fs::write(&original, b"").expect("empty original");
    fs::write(&modified, b"ABC").expect("modified");

    let with_suffix =
        collect_created_chunks_sequential_from_paths(&original, 0, &modified, 3, true, &context)
            .expect("suffix only");
    assert_eq!(with_suffix, vec![(0u64, b"ABC".to_vec())]);

    let without_suffix =
        collect_created_chunks_sequential_from_paths(&original, 0, &modified, 3, false, &context)
            .expect("no suffix");
    assert!(without_suffix.is_empty());

    fs::write(&original, b"AB").expect("original");
    let growth =
        collect_created_chunks_sequential_from_paths(&original, 2, &modified, 3, true, &context)
            .expect("growth suffix");
    assert_eq!(growth, vec![(2u64, b"C".to_vec())]);
}

#[test]
fn parallel_chunk_scan_merges_a_suffix_that_continues_the_last_run() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let original = temp.child("par-original.bin");
        let modified = temp.child("par-modified.bin");
        let context = test_context_with_threads(&temp, 4);
        let (_, pool) = context
            .build_pool(parallel_chunked_capability(
                3,
                CREATE_THREAD_SCAN_CHUNK_BYTES as u64,
            ))
            .expect("pool");

        fs::write(&original, b"").expect("empty original");
        fs::write(&modified, b"ABC").expect("modified");
        let empty_source = collect_created_chunks_parallel_from_paths(
            &original, 0, &modified, 3, true, &pool, &context,
        )
        .expect("suffix only");
        assert_eq!(empty_source, vec![(0u64, b"ABC".to_vec())]);

        fs::write(&original, b"AB").expect("original");
        fs::write(&modified, b"AXC").expect("adjacent diff");
        let merged = collect_created_chunks_parallel_from_paths(
            &original, 2, &modified, 3, true, &pool, &context,
        )
        .expect("merged suffix");
        assert_eq!(merged, vec![(1u64, b"XC".to_vec())]);

        fs::write(&modified, b"XBC").expect("detached diff");
        let detached = collect_created_chunks_parallel_from_paths(
            &original, 2, &modified, 3, true, &pool, &context,
        )
        .expect("detached suffix");
        assert_eq!(detached, vec![(0u64, b"X".to_vec()), (2u64, b"C".to_vec())]);
    });
}

#[test]
fn parallel_chunk_range_scan_is_empty_past_the_shared_length() {
    let temp = TestDir::new();
    let original = temp.child("range-original.bin");
    let modified = temp.child("range-modified.bin");
    fs::write(&original, b"AB").expect("original");
    fs::write(&modified, b"XY").expect("modified");

    let beyond = collect_created_chunk_ranges_from_file_chunk(&original, 2, &modified, 2, 1)
        .expect("chunk past the shared length");
    assert!(beyond.is_empty());

    let first = collect_created_chunk_ranges_from_file_chunk(&original, 2, &modified, 2, 0)
        .expect("first chunk");
    assert_eq!(first, vec![(0u64, b"XY".to_vec())]);
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0444() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source = b"abcdefghij";
        let target = b"aXcdYfghZj";
        let original = temp.child("source.bin");
        let modified = temp.child("target.bin");
        let patch = temp.child("update.solid");
        fs::write(&original, source).expect("source");
        fs::write(&modified, target).expect("target");
        let handler = SolidPatchHandler::new(&SOLID);
        handler
            .create(
                &PatchCreateRequest {
                    original,
                    modified,
                    output: patch.clone(),
                    format: "solid".into(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("create patch");
        crate::test_support::assert_read_only_input_apply(
            &handler,
            source,
            &fs::read(patch).expect("patch"),
            target,
            0o444,
        );
    });
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0464() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source = b"abcdefghij";
        let target = b"aXcdYfghZj";
        let original = temp.child("source.bin");
        let modified = temp.child("target.bin");
        let patch = temp.child("update.solid");
        fs::write(&original, source).expect("source");
        fs::write(&modified, target).expect("target");
        let handler = SolidPatchHandler::new(&SOLID);
        handler
            .create(
                &PatchCreateRequest {
                    original,
                    modified,
                    output: patch.clone(),
                    format: "solid".into(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("create patch");
        crate::test_support::assert_read_only_input_apply(
            &handler,
            source,
            &fs::read(patch).expect("patch"),
            target,
            0o464,
        );
    });
}

#[test]
fn parse_rejects_every_length_below_the_minimum_header() {
    let temp = TestDir::new();
    let full = assemble_solid(0x01, 0, &[]);
    for len in 0..23 {
        assert_both_err_contains(
            parse_solid_both(&temp, &format!("short-{len}.solid"), &full[..len]),
            "too small to contain a valid header",
        );
    }
    // 23 bytes clears the size check and fails later, while reading the MD5.
    assert_both_err_contains(
        parse_solid_both(&temp, "short-23.solid", &full[..23]),
        "ended unexpectedly while reading binary data",
    );
}

#[test]
fn parse_accepts_a_description_string_of_exactly_the_maximum_length() {
    let temp = TestDir::new();
    let mut bytes = solid_header_prefix(0x01, 0);
    bytes.extend(std::iter::repeat_n(b'x', SOLID_MAX_DESCRIPTION_LEN));
    bytes.extend_from_slice(b"\0b\0c\0");

    let (file_result, bytes_result) = parse_solid_both(&temp, "max-description.solid", &bytes);
    for parsed in [
        file_result.expect("file parser"),
        bytes_result.expect("bytes parser"),
    ] {
        assert_eq!(
            parsed.descriptions[0],
            "x".repeat(SOLID_MAX_DESCRIPTION_LEN)
        );
        assert_eq!(parsed.descriptions[1], "b");
    }

    let mut output = Vec::new();
    write_description_string(&mut output, &"x".repeat(SOLID_MAX_DESCRIPTION_LEN))
        .expect("maximum length is allowed");
    assert_eq!(output.len(), SOLID_MAX_DESCRIPTION_LEN + 1);
}

#[test]
fn description_strings_default_to_the_file_names_and_extension() {
    let defaults = build_description_strings(
        Path::new("dir/Zelda.gba"),
        Path::new("out/hack.solid"),
        None,
    );
    assert_eq!(defaults.values, ["gba", "Zelda", "hack"]);
    assert!(!defaults.patch_info_flag);

    let bare = build_description_strings(Path::new("/"), Path::new("/"), None);
    assert_eq!(bare.values, ["bin", "input", "patch"]);
}

#[test]
fn decode_patch_date_rejects_months_past_december() {
    // Day 1, month nibble 12 (month 13).
    assert!(decode_patch_date(&[0x00, 0x80, 0xC0]).is_none());
    // Day 1, month nibble 11 (month 12).
    let december = decode_patch_date(&[0x00, 0x80, 0xB0]).expect("december");
    assert_eq!((december.month, december.day), (12, 1));
}

#[test]
fn create_keeps_small_equal_length_patches_plain() {
    let temp = TestDir::new();
    let original = temp.child("same-len-original.bin");
    let modified = temp.child("same-len-modified.bin");
    let patch = temp.child("same-len.solid");
    fs::write(&original, b"ABCD").expect("original");
    fs::write(&modified, b"ABXD").expect("modified");

    let report = SolidPatchHandler::new(&SOLID)
        .create(
            &PatchCreateRequest {
                original,
                modified,
                output: patch.clone(),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    assert!(
        report.label.ends_with("with 1 primitive"),
        "{}",
        report.label
    );
    let bytes = fs::read(&patch).expect("patch");
    assert_eq!(bytes[3] & (BIG_FILE_FLAG | MOD_ACTION_MASK), 0);
    let parsed = parse_solid_patch_bytes(&bytes).expect("parse");
    assert!(matches!(parsed.resize, ResizeAction::None));
}

#[test]
fn create_labels_zero_and_several_primitives_in_the_plural() {
    let temp = TestDir::new();
    let original = temp.child("plural-original.bin");
    let modified = temp.child("plural-modified.bin");
    fs::write(&original, b"ABCD").expect("original");
    let handler = SolidPatchHandler::new(&SOLID);
    for (target, suffix) in [
        (&b"ABCD"[..], "with 0 primitives"),
        (b"XBXD", "with 2 primitives"),
    ] {
        fs::write(&modified, target).expect("modified");
        let report = handler
            .create(
                &PatchCreateRequest {
                    original: original.clone(),
                    modified: modified.clone(),
                    output: temp.child("plural.solid"),
                    format: "solid".into(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("create");
        assert!(report.label.ends_with(suffix), "{}", report.label);
    }
}

#[test]
fn create_uses_one_scan_chunk_for_inputs_below_the_chunk_size() {
    let temp = TestDir::new();
    let original = temp.child("two-mib-original.bin");
    let modified = temp.child("two-mib-modified.bin");
    let source = vec![0x11u8; 2 * 1024 * 1024];
    let mut target = source.clone();
    target[1_500_000] = 0x22;
    fs::write(&original, &source).expect("original");
    fs::write(&modified, &target).expect("modified");

    let report = SolidPatchHandler::new(&SOLID)
        .create(
            &PatchCreateRequest {
                original,
                modified,
                output: temp.child("two-mib.solid"),
                format: "solid".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");

    assert!(!report.thread_execution.expect("execution").used_parallelism);
}

#[test]
fn apply_extends_the_output_to_an_empty_write_past_the_source() {
    // One RLE primitive of length 0 at base address 16: the output still reaches that address.
    let patch = assemble_solid(0x01, 1, &[0x00, 0x00, 0x10, 0x00, 0x00, 0x07]);
    let mut expected = b"AB".to_vec();
    expected.extend_from_slice(&[0u8; 14]);
    assert_eq!(apply_and_validate_solid(b"AB", &patch), expected);
}

#[test]
fn chunk_scans_skip_the_suffix_when_nothing_is_appended() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let original = temp.child("none-original.bin");
        let modified = temp.child("none-modified.bin");
        let context = test_context_with_threads(&temp, 4);
        let (_, pool) = context
            .build_pool(parallel_chunked_capability(
                2,
                CREATE_THREAD_SCAN_CHUNK_BYTES as u64,
            ))
            .expect("pool");

        // Empty modified file: nothing to emit even when a suffix is requested.
        fs::write(&original, b"AB").expect("original");
        fs::write(&modified, b"").expect("modified");
        assert!(
            collect_created_chunks_sequential_from_paths(
                &original, 2, &modified, 0, true, &context
            )
            .expect("sequential")
            .is_empty()
        );
        assert!(
            collect_created_chunks_parallel_from_paths(
                &original, 2, &modified, 0, true, &pool, &context
            )
            .expect("parallel")
            .is_empty()
        );

        // Empty original with a suffix switched off: nothing is emitted either.
        fs::write(&original, b"").expect("original");
        fs::write(&modified, b"ABC").expect("modified");
        assert!(
            collect_created_chunks_parallel_from_paths(
                &original, 0, &modified, 3, false, &pool, &context
            )
            .expect("parallel")
            .is_empty()
        );

        // Equal lengths have no suffix: only the differing byte is reported.
        fs::write(&original, b"AB").expect("original");
        fs::write(&modified, b"XB").expect("modified");
        let expected = vec![(0u64, b"X".to_vec())];
        assert_eq!(
            collect_created_chunks_sequential_from_paths(
                &original, 2, &modified, 2, true, &context
            )
            .expect("sequential"),
            expected
        );
        assert_eq!(
            collect_created_chunks_parallel_from_paths(
                &original, 2, &modified, 2, true, &pool, &context
            )
            .expect("parallel"),
            expected
        );
    });
}

#[test]
fn chunk_scans_stop_after_the_last_byte() {
    let temp = TestDir::new();
    let original = temp.child("end-original.bin");
    let modified = temp.child("end-modified.bin");
    fs::write(&original, b"AB").expect("original");
    fs::write(&modified, b"XY").expect("modified");
    let expected = vec![(0u64, b"XY".to_vec())];

    let (sequential_original, sequential_modified) = (original.clone(), modified.clone());
    let sequential_context = test_context_with_threads(&temp, 1);
    assert_eq!(
        finishes_within_deadline(move || {
            collect_created_chunks_sequential_from_paths(
                &sequential_original,
                2,
                &sequential_modified,
                2,
                true,
                &sequential_context,
            )
            .expect("sequential")
        }),
        expected
    );
    assert_eq!(
        finishes_within_deadline(move || {
            collect_created_chunk_ranges_from_file_chunk(&original, 2, &modified, 2, 0)
                .expect("range")
        }),
        expected
    );
}

#[test]
fn read_solid_suffix_stops_after_the_last_byte() {
    let temp = TestDir::new();
    let path = temp.child("suffix-end.bin");
    fs::write(&path, b"abcdef").expect("fixture");

    let suffix = finishes_within_deadline(move || read_solid_suffix(&path, 2, 5).expect("read"));
    assert_eq!(suffix, b"cde");
}

#[test]
fn read_solid_suffix_sizes_its_buffer_from_the_range_length_not_the_offsets() {
    let temp = TestDir::new();
    let path = temp.child("suffix-far.bin");
    fs::write(&path, b"abcdef").expect("fixture");

    // A far offset with a tiny range must reserve only the range length. Summing the offsets
    // instead would request a multi-terabyte buffer and abort the process.
    assert_eq!(read_solid_suffix(&path, 0, 3).expect("from zero"), b"abc");
    let start = 1u64 << 40;
    let error = read_solid_suffix(&path, start, start + 4).expect_err("range is past the end");
    assert!(
        matches!(error, RomWeaverError::Io(_)),
        "unexpected error: {error}"
    );
}

#[test]
fn read_solid_suffix_reports_a_file_shorter_than_the_range() {
    let temp = TestDir::new();
    let path = temp.child("suffix-short.bin");
    fs::write(&path, b"abcdef").expect("fixture");

    assert_eq!(
        read_solid_suffix(&path, 2, 6).expect("range inside the file"),
        b"cdef"
    );
    let error = read_solid_suffix(&path, 2, 10).expect_err("range is past the end");
    assert!(
        matches!(error, RomWeaverError::Io(_)),
        "unexpected error: {error}"
    );
}

#[test]
fn created_addr_param_has_exact_bytes_for_every_flag_combination() {
    assert_eq!(
        build_created_addr_param(MOD_ACTION_NONE, false, false),
        0x07
    );
    assert_eq!(
        build_created_addr_param(MOD_ACTION_NONE, true, false),
        0x07 | BIG_FILE_FLAG
    );
    assert_eq!(
        build_created_addr_param(MOD_ACTION_NONE, false, true),
        0x07 | PATCH_INFO_FLAG
    );
    assert_eq!(
        build_created_addr_param(MOD_ACTION_TRUNCATE, true, true),
        0x07 | 0x20 | BIG_FILE_FLAG | PATCH_INFO_FLAG
    );
    assert_eq!(
        build_created_addr_param(MOD_ACTION_EXPAND, false, false),
        0x17
    );
}

#[test]
fn any_exceeds_is_strictly_greater_for_each_value() {
    assert!(!any_exceeds([5, 5, 5], 5));
    assert!(any_exceeds([6, 0, 0], 5));
    assert!(any_exceeds([0, 6, 0], 5));
    assert!(any_exceeds([0, 0, 6], 5));
    assert!(!any_exceeds([0, 0, 0], 0));
}

#[test]
fn primitive_capacity_is_capped_by_what_the_remaining_bytes_can_hold() {
    assert_eq!(primitive_capacity(100, 20), 10);
    assert_eq!(primitive_capacity(100, 21), 10);
    assert_eq!(primitive_capacity(4, 20), 4);
    assert_eq!(primitive_capacity(7, 0), 0);
}

#[test]
fn patch_date_bytes_are_little_endian_fields() {
    let date = PatchDate {
        year: 1901,
        month: 2,
        day: 3,
    };
    let packed = 1 | (3 << 15) | (1 << 20);
    assert_eq!(
        encode_patch_date(date),
        [packed as u8, (packed >> 8) as u8, (packed >> 16) as u8]
    );
    assert_eq!(
        decode_patch_date(&[packed as u8, (packed >> 8) as u8, (packed >> 16) as u8]),
        Some(date)
    );
}
