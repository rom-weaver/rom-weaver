use std::fs;

use rom_weaver_core::{
    PatchApplyRequest, PatchCheckScopes, PatchChecksumValidation, PatchCreateRequest, PatchHandler,
    PatchValidateRequest, ProbeConfidence,
};

use super::{UpsPatchHandler, bytes_available};
use crate::{
    UPS,
    test_support::{
        RoundTripCase, TestDir, assert_round_trip, assert_scan_threads_follow_four_mebibyte_chunks,
        assert_streaming_and_parallel_round_trips, finishes_within_deadline,
        test_context_with_threads, with_temp_file, with_temp_files,
    },
};

/// Parses `bytes` from a file, as the shipped parser reads a patch.
fn parse_ups_bytes(bytes: &[u8]) -> rom_weaver_core::Result<super::ParsedUpsPatch> {
    with_temp_file(bytes, |path| {
        super::parse_ups_file_with_checksum_validation(path, true)
    })
}

/// Creates a patch from `source` and `target`, each read from a file.
fn create_ups_patch_bytes(
    source: &[u8],
    target: &[u8],
) -> rom_weaver_core::Result<super::CreatedUpsPatch> {
    with_temp_files(source, target, |source, target| {
        super::create_ups_patch_streaming(source, target)
    })
}

#[test]
fn parse_reports_source_target_and_patch_crc32() {
    let temp = TestDir::new();
    let patch_path = temp.child("probe.ups");
    let patch = create_ups_patch_bytes(b"source-data", b"target-data")
        .expect("patch")
        .bytes;
    let parsed = parse_ups_bytes(&patch).expect("parse");
    fs::write(&patch_path, patch).expect("fixture");

    let handler = UpsPatchHandler::new(&UPS);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse report");

    assert!(
        report
            .label
            .contains(&format!("source crc32 {:08x}", parsed.source_checksum))
    );
    assert!(
        report
            .label
            .contains(&format!("target crc32 {:08x}", parsed.target_checksum))
    );
    assert!(
        report
            .label
            .contains(&format!("patch crc32 {:08x}", parsed.patch_checksum))
    );
}

#[test]
fn parse_rejects_invalid_patch_checksum() {
    let mut patch = create_ups_patch_bytes(b"source", b"target")
        .expect("patch")
        .bytes;
    patch[5] ^= 0x01;

    let error = parse_ups_bytes(&patch).expect_err("checksum mismatch should fail");
    assert!(error.to_string().contains("Patch checksum invalid"));
}

#[test]
fn create_and_apply_round_trip_in_both_directions() {
    let handler = UpsPatchHandler::new(&UPS);
    let create_report = assert_round_trip(
        &handler,
        &RoundTripCase {
            patch_extension: "ups",
            reverse: true,
            ..RoundTripCase::new(b"abcabcabcabc", b"abcabcZZabcabc", "UPS")
        },
    );

    let execution = create_report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 1);
    assert!(!execution.used_parallelism);
}

#[test]
fn apply_rejects_inputs_that_match_neither_side() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("update.ups");
    let bad_input_path = temp.child("wrong.bin");
    let output_path = temp.child("output.bin");

    fs::write(&source_path, b"expected source").expect("fixture");
    fs::write(&target_path, b"expected target").expect("fixture");
    fs::write(&bad_input_path, b"something else").expect("fixture");

    let handler = UpsPatchHandler::new(&UPS);
    handler
        .create(
            &PatchCreateRequest {
                original: source_path,
                modified: target_path,
                output: patch_path.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let error = handler
        .apply(
            &PatchApplyRequest {
                input: bad_input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("apply should fail");

    assert!(
        error
            .to_string()
            .contains("input checksum mismatch for crc32; expected")
    );
}

#[test]
fn apply_can_ignore_patch_checksum_mismatch() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source_path = temp.child("source.bin");
        let target_path = temp.child("target.bin");
        let patch_path = temp.child("update.ups");
        let output_path = temp.child("output.bin");
        fs::write(&source_path, b"hello old world").expect("fixture");
        fs::write(&target_path, b"hello new world").expect("fixture");

        let handler = UpsPatchHandler::new(&UPS);
        handler
            .create(
                &PatchCreateRequest {
                    original: source_path.clone(),
                    modified: target_path.clone(),
                    output: patch_path.clone(),
                    format: "UPS".into(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("create");

        let mut patch_bytes = fs::read(&patch_path).expect("patch bytes");
        let footer_index = patch_bytes.len().checked_sub(1).expect("patch footer");
        patch_bytes[footer_index] ^= 0x01;
        fs::write(&patch_path, patch_bytes).expect("patch bytes");

        let strict_error = handler
            .apply(
                &PatchApplyRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect_err("strict patch checksum validation should fail");
        assert!(strict_error.to_string().contains("Patch checksum invalid"));

        handler
            .apply(
                &PatchApplyRequest {
                    input: source_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 1)
                    .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
            )
            .expect("ignore checksum validation should apply patch");

        assert_eq!(
            fs::read(output_path).expect("output"),
            fs::read(target_path).expect("target")
        );
    });
}

#[test]
fn create_omits_zero_filled_truncation_records() {
    let source = b"\xff\xee\xdd\xcc\xbb\xaa\x99\0\0\0\0";
    let target = b"\xff\xee\xdd\xcc\xbb\xaa\x99";

    let created = create_ups_patch_bytes(source, target).expect("patch");
    let parsed = parse_ups_bytes(&created.bytes).expect("parse");

    assert_eq!(created.record_count, 0);
    assert!(parsed.changes.is_empty());
}

#[test]
fn create_preserves_nonzero_truncation_suffix_for_reverse_apply() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("truncate.ups");
    let output_path = temp.child("output.bin");
    let reverse_output_path = temp.child("reverse.bin");

    let source = b"ABCDEFGH\x91\x92\x93\x94";
    let target = b"ABCDEFGH";
    fs::write(&source_path, source).expect("source fixture");
    fs::write(&target_path, target).expect("target fixture");

    let handler = UpsPatchHandler::new(&UPS);
    handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: patch_path.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let parsed = parse_ups_bytes(&fs::read(&patch_path).expect("patch bytes")).expect("parse");
    assert_eq!(parsed.changes.len(), 1);
    assert_eq!(parsed.changes[0].offset, target.len() as u64);
    assert_eq!(parsed.changes[0].xor_bytes, source[target.len()..]);

    handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path.clone()],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("forward apply");
    assert_eq!(fs::read(&output_path).expect("output"), target);

    handler
        .apply(
            &PatchApplyRequest {
                input: target_path,
                patches: vec![patch_path],
                output: reverse_output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("reverse apply");
    assert_eq!(
        fs::read(reverse_output_path).expect("reverse output"),
        source
    );
}

#[test]
fn apply_accepts_flips_style_truncation_record_past_target_size() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("flips-truncate.ups");
    let output_path = temp.child("output.bin");
    let reverse_output_path = temp.child("reverse.bin");

    let source = b"ABCDEFGH\x91\x92\x93\x94";
    let target = b"ABCDEFGH";
    let mut patch = super::UPS_MAGIC.to_vec();
    super::push_varint(&mut patch, source.len() as u64);
    super::push_varint(&mut patch, target.len() as u64);
    super::push_varint(&mut patch, target.len() as u64);
    patch.extend_from_slice(&source[target.len()..]);
    patch.push(0);
    patch.extend_from_slice(&super::crc32_bytes(source).to_le_bytes());
    patch.extend_from_slice(&super::crc32_bytes(target).to_le_bytes());
    let patch_checksum = super::crc32_bytes(&patch);
    patch.extend_from_slice(&patch_checksum.to_le_bytes());

    fs::write(&source_path, source).expect("source fixture");
    fs::write(&target_path, target).expect("target fixture");
    fs::write(&patch_path, patch).expect("patch fixture");

    let handler = UpsPatchHandler::new(&UPS);
    handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path.clone()],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("forward apply");
    assert_eq!(fs::read(&output_path).expect("output"), target);

    handler
        .apply(
            &PatchApplyRequest {
                input: target_path,
                patches: vec![patch_path],
                output: reverse_output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("reverse apply");
    assert_eq!(
        fs::read(reverse_output_path).expect("reverse output"),
        source
    );
}

#[test]
fn create_parallel_preserves_nonzero_truncation_suffix_across_chunk_boundary() {
    let temp = TestDir::new();
    let source_path = temp.child("source-boundary-truncate.bin");
    let target_path = temp.child("target-boundary-truncate.bin");
    let patch_path = temp.child("boundary-truncate.ups");
    let reverse_output_path = temp.child("reverse-boundary-truncate.bin");

    let target_len = super::CREATE_THREAD_SCAN_CHUNK_BYTES - 8;
    let source_len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 16;
    let mut source = vec![0u8; source_len];
    source[target_len..].fill(0x3c);
    let target = source[..target_len].to_vec();

    fs::write(&source_path, &source).expect("source fixture");
    fs::write(&target_path, &target).expect("target fixture");

    let handler = UpsPatchHandler::new(&UPS);
    let create_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: patch_path.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");
    assert!(
        create_report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );

    let parsed = parse_ups_bytes(&fs::read(&patch_path).expect("patch bytes")).expect("parse");
    assert_eq!(parsed.changes.len(), 1);
    assert_eq!(parsed.changes[0].offset, target_len as u64);
    assert_eq!(parsed.changes[0].xor_bytes.len(), source_len - target_len);
    assert!(parsed.changes[0].xor_bytes.iter().all(|byte| *byte == 0x3c));

    handler
        .apply(
            &PatchApplyRequest {
                input: target_path,
                patches: vec![patch_path],
                output: reverse_output_path.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("reverse apply");
    assert_eq!(
        fs::read(reverse_output_path).expect("reverse output"),
        source
    );
}

#[test]
fn create_merges_change_that_crosses_thread_chunk_boundary() {
    let temp = TestDir::new();
    let source_path = temp.child("source-boundary.bin");
    let target_path = temp.child("target-boundary.bin");
    let patch_path = temp.child("boundary.ups");

    let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 32;
    let source = vec![0u8; len];
    let mut target = source.clone();
    let run_start = super::CREATE_THREAD_SCAN_CHUNK_BYTES - 6;
    let run_len = 18usize;
    target[run_start..run_start + run_len].fill(0x7f);

    fs::write(&source_path, &source).expect("source fixture");
    fs::write(&target_path, &target).expect("target fixture");

    let handler = UpsPatchHandler::new(&UPS);
    let create_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path,
                modified: target_path,
                output: patch_path.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");

    assert!(
        create_report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );

    let parsed = parse_ups_bytes(&fs::read(patch_path).expect("patch bytes")).expect("parse");
    assert_eq!(parsed.changes.len(), 1);
    assert_eq!(parsed.changes[0].offset, run_start as u64);
    assert_eq!(parsed.changes[0].xor_bytes.len(), run_len);
    assert!(parsed.changes[0].xor_bytes.iter().all(|byte| *byte == 0x7f));
}

#[test]
fn create_is_deterministic_across_thread_budgets() {
    let temp = TestDir::new();
    let source_path = temp.child("source-large.bin");
    let target_path = temp.child("target-large.bin");
    let single_patch = temp.child("single.ups");
    let parallel_patch = temp.child("parallel.ups");

    let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 64 * 1024;
    let mut source = vec![0u8; len];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 19 + (index >> 3)) & 0xff) as u8;
    }
    let mut target = source.clone();
    for index in (0..target.len()).step_by(8191) {
        target[index] ^= 0x5a;
    }

    fs::write(&source_path, &source).expect("source fixture");
    fs::write(&target_path, &target).expect("target fixture");

    let handler = UpsPatchHandler::new(&UPS);
    let single_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: single_patch.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("single-thread create");
    let parallel_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path,
                modified: target_path,
                output: parallel_patch.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("parallel-thread create");

    assert!(
        parallel_report
            .thread_execution
            .expect("parallel execution")
            .used_parallelism
    );
    assert!(
        !single_report
            .thread_execution
            .expect("single execution")
            .used_parallelism
    );

    assert_eq!(
        fs::read(single_patch).expect("single patch"),
        fs::read(parallel_patch).expect("parallel patch")
    );
}

#[test]
fn apply_runtime_threads_match_capabilities_for_multi_record_patch() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("update.ups");
    let output_path = temp.child("output.bin");

    let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 128 * 1024;
    let mut source = vec![0u8; len];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 11 + (index >> 1)) & 0xff) as u8;
    }
    let mut target = source.clone();
    for index in (0..target.len()).step_by(4093) {
        target[index] ^= 0x5a;
    }

    fs::write(&source_path, &source).expect("source fixture");
    fs::write(&target_path, &target).expect("target fixture");

    let handler = UpsPatchHandler::new(&UPS);
    let capabilities = handler.capabilities();
    assert!(capabilities.threaded_output);

    handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: patch_path.clone(),
                format: "ups".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");

    let apply_report = handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("apply");

    let execution = apply_report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 8);
    assert!(execution.used_parallelism);
    assert_eq!(fs::read(output_path).expect("output"), target);
}

/// Builds a UPS patch from raw record bytes, stamping both endpoint checksums
/// and the trailing patch checksum so only the field under test is wrong.
fn build_ups_patch(source: &[u8], target: &[u8], records: &[u8]) -> Vec<u8> {
    let mut patch = super::UPS_MAGIC.to_vec();
    super::push_varint(&mut patch, source.len() as u64);
    super::push_varint(&mut patch, target.len() as u64);
    patch.extend_from_slice(records);
    patch.extend_from_slice(&super::crc32_bytes(source).to_le_bytes());
    patch.extend_from_slice(&super::crc32_bytes(target).to_le_bytes());
    let patch_checksum = super::crc32_bytes(&patch);
    patch.extend_from_slice(&patch_checksum.to_le_bytes());
    patch
}

#[test]
fn probe_reports_extension_confidence_and_header_magic() {
    let handler = UpsPatchHandler::new(&UPS);
    assert!(matches!(
        handler.probe(std::path::Path::new("update.ups")),
        ProbeConfidence::Extension
    ));
    assert_eq!(handler.header_magic(), Some(super::UPS_MAGIC.as_slice()));
}

#[test]
fn validate_reports_the_planned_output_size() {
    let temp = TestDir::new();
    let source_path = temp.child("validate-source.bin");
    let patch_path = temp.child("validate.ups");

    let source = b"source-data";
    let target = b"target-data";
    fs::write(&source_path, source).expect("source fixture");
    let patch = create_ups_patch_bytes(source, target).expect("patch").bytes;
    fs::write(&patch_path, &patch).expect("patch fixture");

    let report = UpsPatchHandler::new(&UPS)
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");

    assert_eq!(report.stage, "validate");
    assert!(
        report
            .label
            .contains(&format!("output would be {} byte(s)", target.len())),
        "unexpected label: {}",
        report.label
    );
}

#[test]
fn validate_rejects_an_input_that_matches_neither_side() {
    let temp = TestDir::new();
    let source_path = temp.child("wrong-source.bin");
    let patch_path = temp.child("wrong.ups");

    fs::write(&source_path, b"not-the-source-at-all").expect("source fixture");
    let patch = create_ups_patch_bytes(b"source-data", b"target-data")
        .expect("patch")
        .bytes;
    fs::write(&patch_path, &patch).expect("patch fixture");

    let error = UpsPatchHandler::new(&UPS)
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("an unrelated input must be rejected");
    assert!(
        error
            .to_string()
            .contains("input checksum mismatch for crc32; expected")
    );
}

/// Records (as raw patch bytes) whose xor bytes run past or start beyond the
/// 8-byte output, with the output byte-for-byte as byuu/Flips produce it: the
/// bytes past the end are dropped and the rest are applied.
fn out_of_range_record_cases() -> Vec<(&'static str, Vec<u8>, &'static [u8])> {
    let mut straddle = Vec::new();
    super::push_varint(&mut straddle, 6);
    straddle.extend_from_slice(&[1, 2, 3, 4]);
    straddle.push(0);

    let mut beyond = Vec::new();
    super::push_varint(&mut beyond, 1 << 40);
    beyond.extend_from_slice(&[9, 9]);
    beyond.push(0);

    // Longer than one 4 MiB write chunk, so later chunks start past the end.
    let mut oversized = Vec::new();
    super::push_varint(&mut oversized, 0);
    oversized.extend(std::iter::repeat_n(1u8, 5 * 1024 * 1024));
    oversized.push(0);

    vec![
        ("straddle", straddle, b"ABCDEFFJ"),
        ("beyond", beyond, b"ABCDEFGH"),
        ("oversized", oversized, b"@CBEDGFI"),
    ]
}

#[test]
fn validate_accepts_a_change_past_the_declared_sizes() {
    let source = b"ABCDEFGH";
    for (name, records, target) in out_of_range_record_cases() {
        let temp = TestDir::new();
        let source_path = temp.child("range-source.bin");
        let patch_path = temp.child("range.ups");
        fs::write(&source_path, source).expect("source fixture");
        fs::write(&patch_path, build_ups_patch(source, target, &records)).expect("patch fixture");

        UpsPatchHandler::new(&UPS)
            .validate(
                &PatchValidateRequest {
                    input: source_path,
                    patches: vec![patch_path],
                },
                &test_context_with_threads(&temp, 1),
            )
            .unwrap_or_else(|error| panic!("{name}: validate must accept it: {error}"));
    }
}

#[test]
fn parse_rejects_truncated_patches_and_bad_magic() {
    let temp = TestDir::new();
    let handler = UpsPatchHandler::new(&UPS);
    let context = test_context_with_threads(&temp, 1);

    let too_small = temp.child("tiny.ups");
    fs::write(&too_small, [0u8; 8]).expect("fixture");
    let error = handler
        .parse(&too_small, &context)
        .expect_err("a patch below the header/footer size must be rejected");
    assert!(
        error
            .to_string()
            .contains("too small to contain a valid header and footer")
    );

    let bad_magic = temp.child("bad-magic.ups");
    let mut bytes = create_ups_patch_bytes(b"source-data", b"target-data")
        .expect("patch")
        .bytes;
    bytes[..4].copy_from_slice(b"BAD1");
    fs::write(&bad_magic, bytes).expect("fixture");
    let error = handler
        .parse(&bad_magic, &context)
        .expect_err("a bad magic must be rejected");
    assert!(error.to_string().contains("Patch header invalid"));
}

#[test]
fn parse_ups_bytes_rejects_truncated_patches_and_bad_magic() {
    let too_small = parse_ups_bytes(&[0u8; 8]).expect_err("a short patch must be rejected");
    assert!(
        too_small
            .to_string()
            .contains("too small to contain a valid header and footer")
    );

    let mut bytes = create_ups_patch_bytes(b"source-data", b"target-data")
        .expect("patch")
        .bytes;
    bytes[..4].copy_from_slice(b"BAD1");
    let error = parse_ups_bytes(&bytes).expect_err("a bad magic must be rejected");
    assert!(error.to_string().contains("Patch header invalid"));
}

#[test]
fn parse_rejects_a_record_that_runs_past_the_footer() {
    let temp = TestDir::new();
    let source = b"ABCDEFGH";
    let target = b"ABCDEFGH";
    // A record whose xor run has no terminator before the 12-byte footer.
    let mut records = Vec::new();
    super::push_varint(&mut records, 0);
    records.extend_from_slice(&[1, 2, 3, 4]);
    let patch = build_ups_patch(source, target, &records);

    let error = parse_ups_bytes(&patch).expect_err("an unterminated record must be rejected");
    assert!(
        error
            .to_string()
            .contains("UPS patch ended unexpectedly while reading record data")
    );

    let patch_path = temp.child("unterminated.ups");
    fs::write(&patch_path, &patch).expect("fixture");
    let error = UpsPatchHandler::new(&UPS)
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect_err("an unterminated record must be rejected");
    assert!(
        error
            .to_string()
            .contains("UPS patch ended unexpectedly while reading record data")
    );
}

#[test]
fn apply_without_source_checks_falls_back_to_the_matching_size() {
    let temp = TestDir::new();
    let source_path = temp.child("relaxed-source.bin");
    let patch_path = temp.child("relaxed.ups");
    let output_path = temp.child("relaxed-output.bin");

    let source = b"source-data";
    let target = b"target-data";
    let patch = create_ups_patch_bytes(source, target).expect("patch").bytes;
    fs::write(&patch_path, &patch).expect("patch fixture");
    // Same length as the declared source, but a different checksum.
    fs::write(&source_path, b"SOURCE-DATA").expect("source fixture");

    let error = UpsPatchHandler::new(&UPS)
        .apply(
            &PatchApplyRequest {
                input: source_path.clone(),
                patches: vec![patch_path.clone()],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("a checksum mismatch must be rejected by default");
    assert!(
        error
            .to_string()
            .contains("input checksum mismatch for crc32; expected")
    );

    // With checksum validation off, the size match alone selects the forward
    // direction and the patch's xor records apply to the mismatched input.
    UpsPatchHandler::new(&UPS)
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("apply with checksum validation off");

    let expected: Vec<u8> = b"SOURCE-DATA"
        .iter()
        .zip(source.iter().zip(target.iter()))
        .map(|(input, (source_byte, target_byte))| input ^ source_byte ^ target_byte)
        .collect();
    assert_eq!(fs::read(output_path).expect("output"), expected);
}

#[test]
fn apply_rejects_an_output_that_misses_the_declared_target_checksum() {
    let temp = TestDir::new();
    let source_path = temp.child("checksum-source.bin");
    let patch_path = temp.child("checksum.ups");
    let output_path = temp.child("checksum-output.bin");

    let source = b"ABCDEFGH";
    let target = b"ABCDEFGH";
    fs::write(&source_path, source).expect("source fixture");

    // Correct source checksum, deliberately wrong target checksum, then a valid
    // patch checksum over the result so only the target check can fail.
    let mut patch = super::UPS_MAGIC.to_vec();
    super::push_varint(&mut patch, source.len() as u64);
    super::push_varint(&mut patch, target.len() as u64);
    patch.extend_from_slice(&super::crc32_bytes(source).to_le_bytes());
    patch.extend_from_slice(&super::crc32_bytes(target).wrapping_add(1).to_le_bytes());
    let patch_checksum = super::crc32_bytes(&patch);
    patch.extend_from_slice(&patch_checksum.to_le_bytes());
    fs::write(&patch_path, &patch).expect("patch fixture");

    let error = UpsPatchHandler::new(&UPS)
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("a wrong target checksum must be rejected");
    assert!(
        error
            .to_string()
            .contains("output checksum mismatch for crc32; expected"),
        "unexpected error: {error}"
    );
}

#[test]
fn create_handles_two_empty_files() {
    let temp = TestDir::new();
    let source_path = temp.child("empty-source.bin");
    let target_path = temp.child("empty-target.bin");
    let patch_path = temp.child("empty.ups");

    fs::write(&source_path, b"").expect("source fixture");
    fs::write(&target_path, b"").expect("target fixture");

    UpsPatchHandler::new(&UPS)
        .create(
            &PatchCreateRequest {
                original: source_path,
                modified: target_path,
                output: patch_path.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("create");

    let parsed = parse_ups_bytes(&fs::read(&patch_path).expect("patch")).expect("parse");
    assert_eq!(parsed.source_size, 0);
    assert_eq!(parsed.target_size, 0);
    assert!(parsed.changes.is_empty());
}

#[test]
fn apply_zero_fills_target_bytes_past_the_end_of_a_shorter_source() {
    let temp = TestDir::new();
    let source_path = temp.child("grow-source.bin");
    let target_path = temp.child("grow-target.bin");
    let patch_path = temp.child("grow.ups");
    let output_path = temp.child("grow-output.bin");

    let source = b"ABCD".to_vec();
    let mut target = source.clone();
    target.extend_from_slice(b"EFGHIJ");

    fs::write(&source_path, &source).expect("source fixture");
    fs::write(&target_path, &target).expect("target fixture");

    let handler = UpsPatchHandler::new(&UPS);
    handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path,
                output: patch_path.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("apply");
    assert_eq!(fs::read(output_path).expect("output"), target);
}

#[test]
fn apply_without_source_checks_falls_back_to_the_target_size_and_to_equal_sizes() {
    let temp = TestDir::new();
    let relaxed = |threads: usize| {
        test_context_with_threads(&temp, threads)
            .with_patch_checksum_validation(PatchChecksumValidation::Ignore)
    };

    // Input length matches the declared target, so the reverse direction wins.
    let reverse_patch = temp.child("reverse.ups");
    let reverse_input = temp.child("reverse-input.bin");
    let reverse_output = temp.child("reverse-output.bin");
    let patch = create_ups_patch_bytes(b"ABCD", b"ABCDEFGHIJ")
        .expect("patch")
        .bytes;
    fs::write(&reverse_patch, &patch).expect("patch fixture");
    fs::write(&reverse_input, b"0123456789").expect("input fixture");
    UpsPatchHandler::new(&UPS)
        .apply(
            &PatchApplyRequest {
                input: reverse_input,
                patches: vec![reverse_patch],
                output: reverse_output.clone(),
            },
            &relaxed(1),
        )
        .expect("reverse apply with checksum validation off");
    assert_eq!(fs::read(reverse_output).expect("output").len(), 4);

    // Neither length matches, but the patch declares equal source and target
    // sizes, so the forward direction is assumed.
    let equal_patch = temp.child("equal.ups");
    let equal_input = temp.child("equal-input.bin");
    let equal_output = temp.child("equal-output.bin");
    let patch = create_ups_patch_bytes(b"ABCDEFGH", b"IJKLMNOP")
        .expect("patch")
        .bytes;
    fs::write(&equal_patch, &patch).expect("patch fixture");
    fs::write(&equal_input, b"12345").expect("input fixture");
    UpsPatchHandler::new(&UPS)
        .apply(
            &PatchApplyRequest {
                input: equal_input,
                patches: vec![equal_patch],
                output: equal_output.clone(),
            },
            &relaxed(1),
        )
        .expect("equal-size apply with checksum validation off");
    assert_eq!(fs::read(equal_output).expect("output").len(), 8);
}

#[test]
fn apply_drops_xor_bytes_past_the_output_length() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source = b"ABCDEFGH";

        // Both the single-threaded and the pooled apply path must drop the excess
        // bytes and let the target checksum judge the result.
        for (name, records, target) in out_of_range_record_cases() {
            for threads in [1usize, 4] {
                let source_path = temp.child(&format!("oob-source-{name}-{threads}.bin"));
                let patch_path = temp.child(&format!("oob-{name}-{threads}.ups"));
                let output_path = temp.child(&format!("oob-output-{name}-{threads}.bin"));
                fs::write(&source_path, source).expect("source fixture");
                fs::write(&patch_path, build_ups_patch(source, target, &records))
                    .expect("patch fixture");

                UpsPatchHandler::new(&UPS)
                    .apply(
                        &PatchApplyRequest {
                            input: source_path,
                            patches: vec![patch_path],
                            output: output_path.clone(),
                        },
                        &test_context_with_threads(&temp, threads),
                    )
                    .unwrap_or_else(|error| panic!("{name} at {threads} thread(s): {error}"));
                assert_eq!(
                    fs::read(output_path).expect("output"),
                    target,
                    "{name} at {threads} thread(s)"
                );
            }
        }
    });
}

#[test]
fn apply_rejects_an_implausibly_large_declared_target_size_before_writing() {
    let temp = TestDir::new();
    let source = b"ABCDEFGH";
    let source_path = temp.child("huge-source.bin");
    let patch_path = temp.child("huge.ups");
    let output_path = temp.child("huge-output.bin");

    // Valid source CRC, 8 GiB target size, bogus target CRC: flips refuses it
    // as "too big" without ever creating the output.
    let mut patch = super::UPS_MAGIC.to_vec();
    super::push_varint(&mut patch, source.len() as u64);
    super::push_varint(&mut patch, 1 << 33);
    patch.extend_from_slice(&super::crc32_bytes(source).to_le_bytes());
    patch.extend_from_slice(&0xdead_beef_u32.to_le_bytes());
    let patch_checksum = super::crc32_bytes(&patch);
    patch.extend_from_slice(&patch_checksum.to_le_bytes());
    fs::write(&source_path, source).expect("source fixture");
    fs::write(&patch_path, patch).expect("patch fixture");

    let error = UpsPatchHandler::new(&UPS)
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("an implausible target size must be rejected");
    assert_eq!(
        error.code(),
        Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
        "{error}"
    );
    assert!(!output_path.exists(), "no output may be created");
}

#[test]
fn create_in_parallel_zero_fills_past_the_end_of_a_shorter_source() {
    let temp = TestDir::new();
    let source_path = temp.child("parallel-grow-source.bin");
    let target_path = temp.child("parallel-grow-target.bin");
    let patch_path = temp.child("parallel-grow.ups");
    let output_path = temp.child("parallel-grow-output.bin");

    // The create scan splits at 4 MiB, so the target must clear two chunk
    // boundaries for a whole chunk to sit past the end of the source.
    let source: Vec<u8> = (0..4 * 1024 * 1024 + 1)
        .map(|index| (index % 251) as u8)
        .collect();
    let mut target = source.clone();
    target.extend((0..4 * 1024 * 1024).map(|index| (index % 97) as u8 | 1));

    fs::write(&source_path, &source).expect("source fixture");
    fs::write(&target_path, &target).expect("target fixture");

    let handler = UpsPatchHandler::new(&UPS);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path,
                output: patch_path.clone(),
                format: "UPS".into(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("create");
    assert!(
        report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );

    handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("apply");
    assert_eq!(fs::read(output_path).expect("output"), target);
}

#[test]
fn apply_label_reports_skipped_validation_unless_source_and_target_are_checked() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.ups");
    let (source, target) = (b"source-data", b"target-data");
    fs::write(&input_path, source).expect("fixture");
    fs::write(
        &patch_path,
        create_ups_patch_bytes(source, target).expect("patch").bytes,
    )
    .expect("fixture");
    let handler = UpsPatchHandler::new(&UPS);

    for (source_scope, target_scope) in [(true, true), (true, false), (false, true)] {
        let output_path = temp.child("output.bin");
        let report = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 1).with_patch_check_scopes(PatchCheckScopes {
                    patch_integrity: true,
                    source: source_scope,
                    target: target_scope,
                }),
            )
            .expect("apply");
        assert_eq!(
            report.label.contains("; checksum validation skipped"),
            !(source_scope && target_scope),
            "scopes ({source_scope}, {target_scope}): {}",
            report.label
        );
        assert_eq!(fs::read(output_path).expect("output"), target);
    }
}

#[test]
fn split_parallel_change_zero_fills_past_the_source() {
    let temp = TestDir::new();
    let source = vec![1; 64];
    let target = vec![2; crate::shared::threading::PARALLEL_WRITE_CHUNK_BYTES + 71];
    let patch = create_ups_patch_bytes(&source, &target).expect("patch");
    let parsed = parse_ups_bytes(&patch.bytes).expect("parse");
    let source_path = temp.child("split-source.bin");
    let output_path = temp.child("split-output.bin");
    fs::write(&source_path, &source).expect("source");
    let context = test_context_with_threads(&temp, 4);
    let (_, pool) = context
        .build_pool(rom_weaver_core::ThreadCapability::parallel(Some(4)))
        .expect("pool");
    let mut output = fs::File::create(&output_path).expect("output");
    super::apply_ups_writes_parallel(
        &parsed,
        &source_path,
        source.len() as u64,
        target.len() as u64,
        &pool,
        &context,
        &mut output,
    )
    .expect("split change");
    assert_eq!(fs::read(output_path).expect("output"), target);
}

#[test]
fn prepared_ranges_at_source_eof_and_empty_ranges_need_no_source_bytes() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    fs::write(&source_path, b"abc").expect("source");
    let source = std::sync::Arc::new(
        rom_weaver_core::SharedBlockCacheReader::open(&source_path, 16, 1).expect("source reader"),
    );
    let change = super::UpsChange {
        offset: 1,
        xor_bytes: vec![1, 2, 3, 4],
    };
    let at_eof = super::prepare_ups_write(&change, 3, 5, &source, 2..4).expect("at source eof");
    assert_eq!(at_eof.offset, 3);
    assert_eq!(at_eof.data, [3, 4]);
    let empty = super::prepare_ups_write(&change, 3, 5, &source, 1..1).expect("empty piece");
    assert_eq!(empty.offset, 2);
    assert!(empty.data.is_empty());
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0444() {
    let source = b"abcdefghij";
    let target = b"aXcdYfghZj-tail";
    let patch = create_ups_patch_bytes(source, target).expect("patch").bytes;
    crate::test_support::assert_read_only_input_apply(
        &UpsPatchHandler::new(&UPS),
        source,
        &patch,
        target,
        0o444,
    );
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0464() {
    let source = b"abcdefghij";
    let target = b"aXcdYfghZj-tail";
    let patch = create_ups_patch_bytes(source, target).expect("patch").bytes;
    crate::test_support::assert_read_only_input_apply(
        &UpsPatchHandler::new(&UPS),
        source,
        &patch,
        target,
        0o464,
    );
}

#[test]
fn parse_honors_patch_integrity_policy_without_skipping_structure() {
    let temp = TestDir::new();
    let patch_path = temp.child("policy.ups");
    let handler = UpsPatchHandler::new(&UPS);
    let strict = test_context_with_threads(&temp, 1);
    let ignore = test_context_with_threads(&temp, 1)
        .with_patch_checksum_validation(PatchChecksumValidation::Ignore);
    let mut patch = create_ups_patch_bytes(b"source", b"target")
        .expect("patch")
        .bytes;
    fs::write(&patch_path, &patch).expect("valid fixture");
    handler
        .parse(&patch_path, &strict)
        .expect("strict valid parse");
    *patch.last_mut().expect("patch CRC byte") ^= 1;
    fs::write(&patch_path, &patch).expect("corrupt CRC fixture");
    let error = handler
        .parse(&patch_path, &strict)
        .expect_err("strict CRC check");
    assert!(
        error.to_string().contains("Patch checksum invalid"),
        "{error}"
    );
    handler
        .parse(&patch_path, &ignore)
        .expect("explicit Ignore must accept only a corrupted patch CRC");
    fs::write(&patch_path, b"UPS1").expect("truncated fixture");
    let error = handler
        .parse(&patch_path, &ignore)
        .expect_err("Ignore must still reject malformed structure");
    assert!(error.to_string().contains("too small"), "{error}");
}

#[test]
fn a_patch_of_exactly_magic_plus_footer_is_parsed_not_rejected_as_too_small() {
    let temp = TestDir::new();
    let path = temp.child("sixteen.ups");
    let mut bytes = b"UPS1".to_vec();
    bytes.extend_from_slice(&[0; 12]);
    fs::write(&path, bytes).expect("fixture");
    let error = super::parse_ups_file_with_checksum_validation(&path, false)
        .expect_err("no sizes before the footer");
    assert!(
        !error.to_string().contains("too small"),
        "unexpected error: {error}"
    );
}

#[test]
fn prepared_ranges_read_only_the_source_bytes_that_exist() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    fs::write(&source_path, b"abc").expect("source");
    let source = std::sync::Arc::new(
        rom_weaver_core::SharedBlockCacheReader::open(&source_path, 16, 1).expect("source reader"),
    );
    let change = super::UpsChange {
        offset: 1,
        xor_bytes: vec![1, 2, 3, 4],
    };
    let prepared = super::prepare_ups_write(&change, 3, 5, &source, 0..4).expect("short source");
    assert_eq!(prepared.offset, 1);
    assert_eq!(prepared.data, [b'b' ^ 1, b'c' ^ 2, 3, 4]);
}

fn collect_changes(source: &[u8], target: &[u8], start: u64, end: u64) -> Vec<(u64, Vec<u8>)> {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    fs::write(&source_path, source).expect("source");
    fs::write(&target_path, target).expect("target");
    let (source_len, target_len) = (source.len() as u64, target.len() as u64);
    finishes_within_deadline(move || {
        super::collect_ups_chunk_changes(
            &source_path,
            source_len,
            &target_path,
            target_len,
            start,
            end,
        )
    })
    .expect("changes")
    .into_iter()
    .map(|change| (change.offset, change.xor_bytes))
    .collect()
}

#[test]
fn a_chunk_scan_stops_at_its_end_offset() {
    let block = 64 * 1024;
    let source = vec![0u8; block + 20];
    let mut target = source.clone();
    target[5] = 1;
    target[block + 15] = 2;
    assert_eq!(
        collect_changes(&source, &target, 0, block as u64 + 10),
        [(5, vec![1])]
    );
}

#[test]
fn a_chunk_scan_zero_fills_stale_bytes_past_a_short_target() {
    let block = 64 * 1024;
    let source = vec![0xAA_u8; block + 4];
    let target = vec![0xAA_u8; block + 2];
    assert_eq!(
        collect_changes(&source, &target, 0, block as u64 + 4),
        [(block as u64 + 2, vec![0xAA, 0xAA])]
    );
}

fn streaming_changes(source: &[u8], target: &[u8]) -> Vec<(u64, Vec<u8>)> {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("patch.ups");
    fs::write(&source_path, source).expect("source");
    fs::write(&target_path, target).expect("target");
    let created = {
        let (source_path, target_path) = (source_path.clone(), target_path.clone());
        finishes_within_deadline(move || {
            super::create_ups_patch_streaming(&source_path, &target_path)
        })
    }
    .expect("create");
    fs::write(&patch_path, created.bytes).expect("patch");
    super::parse_ups_file_with_checksum_validation(&patch_path, true)
        .expect("parse")
        .changes
        .into_iter()
        .map(|change| (change.offset, change.xor_bytes))
        .collect()
}

#[test]
fn streaming_create_zero_fills_stale_bytes_past_the_shorter_input() {
    let block = 64 * 1024;
    let longer = vec![0xAA_u8; block + 4];
    let shorter = vec![0xAA_u8; block + 2];
    let expected = [(block as u64 + 2, vec![0xAA, 0xAA])];
    assert_eq!(streaming_changes(&shorter, &longer), expected);
    assert_eq!(streaming_changes(&longer, &shorter), expected);
}

#[test]
fn create_plans_one_scan_thread_per_four_mebibytes_of_input() {
    assert_scan_threads_follow_four_mebibyte_chunks(&UpsPatchHandler::new(&UPS), "UPS", "ups");
}

#[test]
fn create_round_trips_on_the_streaming_and_the_parallel_scan_paths() {
    finishes_within_deadline(|| {
        assert_streaming_and_parallel_round_trips(&UpsPatchHandler::new(&UPS), "UPS", "ups");
    });
}

#[test]
fn streaming_create_of_two_empty_files_has_no_changes() {
    assert_eq!(streaming_changes(b"", b""), []);
}

#[test]
fn bytes_available_caps_at_remaining_and_wanted_bytes() {
    assert_eq!(bytes_available(10, 4, 100), 6);
    assert_eq!(bytes_available(10, 4, 3), 3);
    assert_eq!(bytes_available(10, 10, 5), 0);
    assert_eq!(bytes_available(10, 11, 5), 0);
    assert_eq!(bytes_available(u64::MAX, 0, 7), 7);
}
