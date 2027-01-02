use std::{
    fs::{self, File, OpenOptions},
    path::Path,
};

use rom_weaver_core::{
    PatchApplyRequest, PatchChecksumValidation, PatchCreateRequest, PatchHandler,
    PatchValidateRequest, ProbeConfidence, ThreadCapability,
};

use super::{CREATE_SCAN_CHUNK_BYTES, PmsrPatchHandler};
use crate::{
    MOD,
    test_support::{
        RoundTripCase, TestDir, assert_round_trip, finishes_within_deadline, report_endpoints,
        test_context_with_threads, with_temp_file, with_temp_files,
    },
};

/// Parses `bytes` from a file, as the shipped parser reads a patch.
fn parse_pmsr_bytes(bytes: &[u8]) -> rom_weaver_core::Result<super::ParsedPmsrPatch> {
    with_temp_file(bytes, super::parse_pmsr_file)
}

/// Creates a patch from `source` and `target`, each read from a file.
fn create_pmsr_patch_bytes(
    source: &[u8],
    target: &[u8],
) -> rom_weaver_core::Result<super::CreatedPmsrPatch> {
    with_temp_files(source, target, |source, target| {
        super::create_pmsr_patch_streaming(source, target)
    })
}

fn streaming_create(
    original: &Path,
    modified: &Path,
) -> rom_weaver_core::Result<super::CreatedPmsrPatch> {
    let (original, modified) = (original.to_path_buf(), modified.to_path_buf());
    finishes_within_deadline(move || super::create_pmsr_patch_streaming(&original, &modified))
}

#[test]
fn parse_rejects_invalid_header() {
    let mut bytes = vec![0u8; super::PMSR_HEADER_SIZE];
    bytes[..4].copy_from_slice(b"BAD!");
    let error = parse_pmsr_bytes(&bytes).expect_err("invalid header");
    assert!(error.to_string().contains("Patch header invalid"));
}

#[test]
fn parse_report_includes_expected_crc32() {
    let temp = TestDir::new();
    let patch_path = temp.child("update.mod");
    let mut patch = Vec::new();
    patch.extend_from_slice(b"PMSR");
    patch.extend_from_slice(&0u32.to_be_bytes());
    fs::write(&patch_path, patch).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(report.label.contains("CRC32 0xA7F5CD7E"));
}

#[test]
fn parse_reports_normalized_source_endpoint() {
    let temp = TestDir::new();
    let patch_path = temp.child("update.mod");
    let mut patch = Vec::new();
    patch.extend_from_slice(b"PMSR");
    patch.extend_from_slice(&0u32.to_be_bytes());
    fs::write(&patch_path, patch).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");

    let endpoints = report_endpoints(&report);
    assert_eq!(endpoints.len(), 1);
    assert_eq!(
        endpoints[0]["input"]["checksums"]["crc32"].as_str(),
        Some("a7f5cd7e")
    );
    assert_eq!(endpoints[0]["input"]["size"].as_u64(), Some(41_943_040));
    // A record-less patch grows nothing: no output bound is reported.
    assert!(
        endpoints[0]["output"]
            .as_object()
            .expect("output")
            .is_empty()
    );
}

#[test]
fn parse_reports_the_output_size_bound_of_a_patch_with_records() {
    let temp = TestDir::new();
    let patch_path = temp.child("records.mod");
    fs::write(&patch_path, pmsr_patch_bytes(&[(4, b"AB"), (0, b"Z")])).expect("fixture");

    let report = PmsrPatchHandler::new(&MOD)
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");

    let endpoints = report_endpoints(&report);
    assert_eq!(endpoints[0]["output"]["min_size"].as_u64(), Some(6));
}

#[test]
fn apply_supports_minimal_mod_patch() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.mod");
    let output_path = temp.child("output.bin");

    fs::write(&source_path, b"ORIGINAL").expect("fixture");

    let mut patch = Vec::new();
    patch.extend_from_slice(b"PMSR");
    patch.extend_from_slice(&1u32.to_be_bytes());
    patch.extend_from_slice(&1u32.to_be_bytes());
    patch.extend_from_slice(&1u32.to_be_bytes());
    patch.push(b'X');
    fs::write(&patch_path, patch).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 2)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("apply");

    assert_eq!(fs::read(output_path).expect("output"), b"OXIGINAL");
}

#[test]
fn create_and_apply_round_trip_with_growth() {
    let handler = PmsrPatchHandler::new(&MOD);
    assert_round_trip(
        &handler,
        &RoundTripCase {
            patch_extension: "mod",
            create_threads: 4,
            apply_threads: 1,
            apply_checksum_validation: Some(PatchChecksumValidation::Ignore),
            ..RoundTripCase::new(b"\x01\x02", b"\x01\x02\x00\x00", "MOD")
        },
    );
}

#[test]
fn create_uses_parallel_threads_for_large_input() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("update.mod");
    let output_path = temp.child("output.bin");

    let len = CREATE_SCAN_CHUNK_BYTES + 64;
    let source = vec![0u8; len];
    let mut target = source.clone();
    target[CREATE_SCAN_CHUNK_BYTES - 16..CREATE_SCAN_CHUNK_BYTES + 16].fill(0x5A);
    fs::write(&source_path, &source).expect("fixture");
    fs::write(&target_path, &target).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: patch_path.clone(),
                format: "MOD".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");
    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 2);
    assert!(execution.used_parallelism);

    handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 2)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("apply");
    assert_eq!(fs::read(output_path).expect("output"), target);
}

#[test]
fn create_scans_in_four_mebibyte_chunks() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");

    // Written out, so a change of the chunk size changes how many threads this gets.
    let len = 4 * 1024 * 1024 + 64;
    fs::write(&source_path, vec![0u8; len]).expect("fixture");
    fs::write(&target_path, vec![0x5Au8; len]).expect("fixture");

    let report = PmsrPatchHandler::new(&MOD)
        .create(
            &PatchCreateRequest {
                original: source_path,
                modified: target_path,
                output: temp.child("update.mod"),
                format: "MOD".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");
    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.effective_threads, 2);
}

#[test]
fn apply_uses_parallel_threads_for_non_overlapping_records() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source_path = temp.child("source.bin");
        let target_path = temp.child("target.bin");
        let patch_path = temp.child("update.mod");
        let output_path = temp.child("output.bin");

        let len = 512 * 1024 + 13;
        let mut source = vec![0u8; len];
        for (index, byte) in source.iter_mut().enumerate() {
            *byte = ((index * 9 + (index >> 1)) & 0xff) as u8;
        }
        let mut target = source.clone();
        for index in (0..target.len()).step_by(701) {
            target[index] ^= 0x5A;
        }

        fs::write(&source_path, &source).expect("source");
        fs::write(&target_path, &target).expect("target");

        let handler = PmsrPatchHandler::new(&MOD);
        handler
            .create(
                &PatchCreateRequest {
                    original: source_path.clone(),
                    modified: target_path,
                    output: patch_path.clone(),
                    format: "MOD".into(),
                },
                &test_context_with_threads(&temp, 4),
            )
            .expect("create");

        let report = handler
            .apply(
                &PatchApplyRequest {
                    input: source_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 8)
                    .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
            )
            .expect("apply");
        let execution = report.thread_execution.expect("thread execution");
        assert_eq!(execution.requested_threads, 8);
        // The test context forces streaming apply; non-overlapping records parallelize (matches the name)
        assert!(execution.used_parallelism);
        assert!(execution.effective_threads > 1);
        assert!(!execution.thread_fallback);
        assert_eq!(fs::read(output_path).expect("output"), target);
    });
}

#[test]
fn apply_falls_back_to_single_thread_when_records_overlap() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("overlap.mod");
    let output_path = temp.child("output.bin");

    fs::write(&source_path, b"abcd").expect("source");
    let mut patch = Vec::new();
    patch.extend_from_slice(b"PMSR");
    patch.extend_from_slice(&2u32.to_be_bytes());
    patch.extend_from_slice(&1u32.to_be_bytes());
    patch.extend_from_slice(&2u32.to_be_bytes());
    patch.extend_from_slice(b"XY");
    patch.extend_from_slice(&2u32.to_be_bytes());
    patch.extend_from_slice(&2u32.to_be_bytes());
    patch.extend_from_slice(b"ZZ");
    fs::write(&patch_path, patch).expect("patch");

    let handler = PmsrPatchHandler::new(&MOD);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 8)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("apply");
    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert!(!execution.used_parallelism);
    assert_eq!(execution.effective_threads, 1);
    assert_eq!(fs::read(output_path).expect("output"), b"aXZZ");
}

#[test]
fn create_is_deterministic_across_thread_budgets() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let single_patch = temp.child("single.mod");
    let parallel_patch = temp.child("parallel.mod");

    let len = CREATE_SCAN_CHUNK_BYTES + 64;
    let source = vec![0u8; len];
    let mut target = source.clone();
    target[CREATE_SCAN_CHUNK_BYTES - 16..CREATE_SCAN_CHUNK_BYTES + 16].fill(0x5A);
    fs::write(&source_path, &source).expect("fixture");
    fs::write(&target_path, &target).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let single_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: single_patch.clone(),
                format: "MOD".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("single create");
    let parallel_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path,
                modified: target_path,
                output: parallel_patch.clone(),
                format: "MOD".into(),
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
fn create_rejects_shrinking_outputs() {
    let source = b"\x01\x02\x03\x04";
    let target = b"\x01\x02\x03";
    let error = create_pmsr_patch_bytes(source, target).expect_err("shrinking output");
    assert!(
        error
            .to_string()
            .contains("MOD create does not support shrinking outputs")
    );
}

#[test]
fn apply_strict_rejects_non_paper_mario_source() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.mod");
    let output_path = temp.child("output.bin");

    fs::write(&source_path, b"ORIGINAL").expect("fixture");
    let mut patch = Vec::new();
    patch.extend_from_slice(b"PMSR");
    patch.extend_from_slice(&0u32.to_be_bytes());
    fs::write(&patch_path, patch).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Strict),
        )
        .expect_err("strict validation should fail");
    assert!(
        error
            .to_string()
            .contains("input size mismatch; expected 41943040 byte(s), actual")
    );
}

#[test]
fn create_warns_when_original_is_not_paper_mario() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("update.mod");

    fs::write(&source_path, b"ORIGINAL").expect("fixture");
    fs::write(&target_path, b"MODIFIED").expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let request = PatchCreateRequest {
        original: source_path,
        modified: target_path,
        output: patch_path.clone(),
        format: "MOD".into(),
    };
    let report = handler
        .create(
            &request,
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Strict),
        )
        .expect("create still writes the patch");
    assert!(patch_path.exists());
    assert!(
        report
            .label
            .contains("; warning=MOD patches target Paper Mario (USA) v1.0"),
        "{}",
        report.label
    );

    let ignored = handler
        .create(
            &request,
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("create with checks ignored");
    assert!(!ignored.label.contains("warning="), "{}", ignored.label);
}

/// A well-formed MOD patch carrying `records` as `(offset, data)` pairs.
fn pmsr_patch_bytes(records: &[(u32, &[u8])]) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"PMSR");
    bytes.extend_from_slice(&(records.len() as u32).to_be_bytes());
    for (offset, data) in records {
        bytes.extend_from_slice(&offset.to_be_bytes());
        bytes.extend_from_slice(&(data.len() as u32).to_be_bytes());
        bytes.extend_from_slice(data);
    }
    bytes
}

#[test]
fn probe_reports_extension_confidence() {
    let handler = PmsrPatchHandler::new(&MOD);
    assert_eq!(
        handler.probe(Path::new("update.mod")),
        ProbeConfidence::Extension
    );
}

#[test]
fn validate_reports_record_count_when_checksums_are_ignored() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.mod");

    fs::write(&source_path, b"ORIGINAL").expect("fixture");
    fs::write(&patch_path, pmsr_patch_bytes(&[(1, b"X"), (4, b"YZ")])).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let report = handler
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("validate");
    assert_eq!(
        report.label,
        "validated MOD patch source with 2 record(s); checksum validation skipped"
    );
}

#[test]
fn validate_strict_rejects_non_paper_mario_source() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.mod");

    fs::write(&source_path, b"ORIGINAL").expect("fixture");
    fs::write(&patch_path, pmsr_patch_bytes(&[])).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let error = handler
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Strict),
        )
        .expect_err("strict validation should fail");
    assert!(
        error
            .to_string()
            .contains("input size mismatch; expected 41943040 byte(s), actual 8")
    );
}

#[test]
fn parse_file_rejects_patch_shorter_than_header() {
    let temp = TestDir::new();
    let patch_path = temp.child("tiny.mod");
    fs::write(&patch_path, b"PMS").expect("fixture");

    let error = super::parse_pmsr_file(&patch_path).expect_err("short patch");
    assert!(
        error
            .to_string()
            .contains("MOD patch is too small to contain a valid header")
    );
}

#[test]
fn parse_file_rejects_invalid_magic() {
    let temp = TestDir::new();
    let patch_path = temp.child("bad.mod");
    let mut bytes = pmsr_patch_bytes(&[]);
    bytes[..4].copy_from_slice(b"NOPE");
    fs::write(&patch_path, bytes).expect("fixture");

    let error = super::parse_pmsr_file(&patch_path).expect_err("bad magic");
    assert!(error.to_string().contains("Patch header invalid"));
}

#[test]
fn parse_file_rejects_trailing_data() {
    let temp = TestDir::new();
    let patch_path = temp.child("trailing.mod");
    let mut bytes = pmsr_patch_bytes(&[(0, b"AB")]);
    bytes.push(0xFF);
    fs::write(&patch_path, bytes).expect("fixture");

    let error = super::parse_pmsr_file(&patch_path).expect_err("trailing data");
    assert!(
        error
            .to_string()
            .contains("MOD patch contained unexpected trailing data")
    );
}

#[test]
fn parse_file_reads_records_and_min_target_size() {
    let temp = TestDir::new();
    let patch_path = temp.child("records.mod");
    fs::write(&patch_path, pmsr_patch_bytes(&[(4, b"AB"), (0, b"Z")])).expect("fixture");

    let parsed = super::parse_pmsr_file(&patch_path).expect("parse");
    assert_eq!(parsed.records.len(), 2);
    assert_eq!(parsed.min_target_size, 6);
    assert_eq!(parsed.records[0].offset, 4);
    assert_eq!(parsed.records[0].data, b"AB");
    assert_eq!(parsed.records[1].offset, 0);
}

#[test]
fn parse_bytes_reads_records_and_min_target_size() {
    let parsed =
        parse_pmsr_bytes(&pmsr_patch_bytes(&[(2, b"XYZ"), (16, b"")])).expect("parse bytes");
    assert_eq!(parsed.records.len(), 2);
    assert_eq!(parsed.min_target_size, 16);
    assert_eq!(parsed.records[0].data, b"XYZ");
    assert!(parsed.records[1].data.is_empty());
}

#[test]
fn parse_bytes_rejects_patch_shorter_than_header() {
    let error = parse_pmsr_bytes(b"PMSR").expect_err("short patch");
    assert!(
        error
            .to_string()
            .contains("MOD patch is too small to contain a valid header")
    );
}

#[test]
fn parse_bytes_rejects_truncated_record_data() {
    let mut bytes = pmsr_patch_bytes(&[(0, b"ABCD")]);
    bytes.truncate(bytes.len() - 2);
    let error = parse_pmsr_bytes(&bytes).expect_err("truncated record");
    assert!(
        error
            .to_string()
            .contains("MOD patch ended unexpectedly while reading MOD record data")
    );
}

#[test]
fn parse_bytes_rejects_trailing_data() {
    let mut bytes = pmsr_patch_bytes(&[(0, b"AB")]);
    bytes.push(0x00);
    let error = parse_pmsr_bytes(&bytes).expect_err("trailing data");
    assert!(
        error
            .to_string()
            .contains("MOD patch contained unexpected trailing data")
    );
}

#[test]
fn create_bytes_emits_one_record_per_difference_run() {
    let created =
        create_pmsr_patch_bytes(b"\x01\x02\x03\x04\x05", b"\x01\xAA\xBB\x04\x05").expect("create");
    let parsed = parse_pmsr_bytes(&created.bytes).expect("parse created");
    // One data record for the run, plus the zero-length record that carries the
    // target length past the last changed byte.
    assert_eq!(created.record_count, 2);
    assert_eq!(parsed.records[0].offset, 1);
    assert_eq!(parsed.records[0].data, b"\xAA\xBB");
    assert_eq!(parsed.records[1].offset, 5);
    assert!(parsed.records[1].data.is_empty());
}

#[test]
fn create_bytes_appends_zero_length_record_for_growth() {
    // The tail bytes are all zero, so no data record covers the growth: the
    // zero-length trailing record is the only thing that carries the new length.
    let created = create_pmsr_patch_bytes(b"\x01", b"\x01\x00\x00\x00").expect("create");
    let parsed = parse_pmsr_bytes(&created.bytes).expect("parse created");
    assert_eq!(created.record_count, 1);
    assert_eq!(parsed.min_target_size, 4);
    assert_eq!(parsed.records[0].offset, 4);
    assert!(parsed.records[0].data.is_empty());
}

#[test]
fn create_bytes_treats_missing_source_bytes_as_zero() {
    let created = create_pmsr_patch_bytes(b"\x01", b"\x01\x00\x07").expect("create");
    let parsed = parse_pmsr_bytes(&created.bytes).expect("parse created");
    assert_eq!(parsed.records.len(), 1);
    assert_eq!(parsed.records[0].offset, 2);
    assert_eq!(parsed.records[0].data, b"\x07");
}

#[test]
fn in_memory_apply_rejects_record_past_declared_output() {
    let records = vec![super::PmsrRecord {
        offset: 2,
        data: vec![0xAA, 0xBB],
    }];
    let mut output = vec![0u8; 3];
    let error = super::apply_pmsr_records_in_memory(3, &records, &mut output)
        .expect_err("record past output end");
    assert!(
        error
            .to_string()
            .contains("MOD record exceeded declared output size")
    );
}

#[test]
fn in_memory_apply_skips_zero_length_records() {
    let records = vec![
        super::PmsrRecord {
            offset: 4,
            data: Vec::new(),
        },
        super::PmsrRecord {
            offset: 1,
            data: vec![0x11],
        },
    ];
    let mut output = vec![0u8; 4];
    super::apply_pmsr_records_in_memory(4, &records, &mut output).expect("apply");
    assert_eq!(output, vec![0x00, 0x11, 0x00, 0x00]);
}

#[test]
fn in_place_apply_rejects_record_past_declared_output() {
    let temp = TestDir::new();
    let output_path = temp.child("output.bin");
    fs::write(&output_path, vec![0u8; 4]).expect("fixture");
    let mut output = OpenOptions::new()
        .read(true)
        .write(true)
        .open(&output_path)
        .expect("open output");

    let patch = super::ParsedPmsrPatch {
        min_target_size: 6,
        records: vec![super::PmsrRecord {
            offset: 3,
            data: vec![0x01, 0x02, 0x03],
        }],
    };
    let error = super::apply_pmsr_patch_in_place(&patch, 4, &mut output)
        .expect_err("record past output end");
    assert!(
        error
            .to_string()
            .contains("MOD record exceeded declared output size")
    );
}

#[test]
fn overlap_check_rejects_record_past_declared_output() {
    let patch = super::ParsedPmsrPatch {
        min_target_size: 8,
        records: vec![super::PmsrRecord {
            offset: 6,
            data: vec![0x01, 0x02],
        }],
    };
    let error =
        super::pmsr_records_are_non_overlapping(&patch, 4).expect_err("record past output end");
    assert!(
        error
            .to_string()
            .contains("MOD record exceeded declared output size")
    );
}

#[test]
fn overlap_check_ignores_zero_length_records() {
    let patch = super::ParsedPmsrPatch {
        min_target_size: 8,
        records: vec![
            super::PmsrRecord {
                offset: 8,
                data: Vec::new(),
            },
            super::PmsrRecord {
                offset: 0,
                data: vec![0x01, 0x02],
            },
            super::PmsrRecord {
                offset: 2,
                data: vec![0x03],
            },
        ],
    };
    assert!(
        super::pmsr_records_are_non_overlapping(&patch, 8).expect("overlap check"),
        "adjacent runs and zero-length records do not overlap"
    );
}

#[test]
fn overlap_check_detects_overlapping_records() {
    let patch = super::ParsedPmsrPatch {
        min_target_size: 8,
        records: vec![
            super::PmsrRecord {
                offset: 0,
                data: vec![0x01, 0x02, 0x03],
            },
            super::PmsrRecord {
                offset: 2,
                data: vec![0x04],
            },
        ],
    };
    assert!(
        !super::pmsr_records_are_non_overlapping(&patch, 8).expect("overlap check"),
        "the second record starts inside the first"
    );
}

#[test]
fn record_end_reports_overflow() {
    let record = super::PmsrRecord {
        offset: u64::MAX,
        data: vec![0x00],
    };
    let error = record.end().expect_err("offset plus length overflows u64");
    assert!(error.to_string().contains("MOD record end overflowed"));
}

#[test]
fn parallel_apply_is_a_no_op_for_a_record_less_patch() {
    let temp = TestDir::new();
    let output_path = temp.child("output.bin");
    fs::write(&output_path, b"UNCHANGED").expect("fixture");

    let context = test_context_with_threads(&temp, 2);
    let (_, pool) = context
        .build_pool(ThreadCapability::parallel(Some(2)))
        .expect("pool");
    let patch = super::ParsedPmsrPatch {
        min_target_size: 0,
        records: Vec::new(),
    };
    super::apply_pmsr_patch_parallel_in_place(
        &patch,
        &output_path,
        9,
        pool.size(),
        &pool,
        &context,
    )
    .expect("parallel apply");

    assert_eq!(fs::read(&output_path).expect("output"), b"UNCHANGED");
}

#[test]
fn parallel_apply_chunk_rejects_record_past_declared_output() {
    let temp = TestDir::new();
    let output_path = temp.child("output.bin");
    fs::write(&output_path, vec![0u8; 4]).expect("fixture");

    let records = vec![super::PmsrRecord {
        offset: 3,
        data: vec![0x01, 0x02],
    }];
    let error = super::apply_pmsr_record_chunk(
        &records,
        &output_path,
        4,
        &test_context_with_threads(&temp, 1),
    )
    .expect_err("record past output end");
    assert!(
        error
            .to_string()
            .contains("MOD record exceeded declared output size")
    );
}

#[test]
fn source_validation_rejects_expected_size_with_wrong_crc32() {
    let temp = TestDir::new();
    let source_path = temp.child("rom.z64");
    // Sparse zero file of the exact Paper Mario length, so only the CRC32 pass
    // can reject it.
    File::create(&source_path)
        .expect("create")
        .set_len(super::PAPER_MARIO_USA10_FILE_SIZE)
        .expect("set len");

    let error = super::validate_paper_mario_source(&source_path).expect_err("crc32 mismatch");
    assert!(
        error
            .to_string()
            .contains("input checksum mismatch for crc32; expected a7f5cd7e, actual")
    );
}

#[test]
fn streaming_create_rejects_shrinking_outputs() {
    let temp = TestDir::new();
    let original_path = temp.child("source.bin");
    let modified_path = temp.child("target.bin");
    fs::write(&original_path, b"\x01\x02\x03\x04").expect("fixture");
    fs::write(&modified_path, b"\x01\x02").expect("fixture");

    let error = streaming_create(&original_path, &modified_path).expect_err("shrinking output");
    assert!(
        error
            .to_string()
            .contains("MOD create does not support shrinking outputs")
    );
}

#[test]
fn streaming_create_flushes_a_run_that_reaches_the_end_of_input() {
    let temp = TestDir::new();
    let original_path = temp.child("source.bin");
    let modified_path = temp.child("target.bin");
    fs::write(&original_path, b"\x01\x02\x03").expect("fixture");
    fs::write(&modified_path, b"\x01\xAA\xBB").expect("fixture");

    let created = streaming_create(&original_path, &modified_path).expect("create");
    let parsed = parse_pmsr_bytes(&created.bytes).expect("parse created");
    assert_eq!(parsed.records.len(), 1);
    assert_eq!(parsed.records[0].offset, 1);
    assert_eq!(parsed.records[0].data, b"\xAA\xBB");
}

#[test]
fn streaming_create_treats_an_empty_original_as_zero_bytes() {
    let temp = TestDir::new();
    let original_path = temp.child("source.bin");
    let modified_path = temp.child("target.bin");
    fs::write(&original_path, b"").expect("fixture");
    fs::write(&modified_path, b"\x00\x05\x00").expect("fixture");

    let created = streaming_create(&original_path, &modified_path).expect("create");
    let parsed = parse_pmsr_bytes(&created.bytes).expect("parse created");
    assert_eq!(parsed.records.len(), 2);
    assert_eq!(parsed.records[0].offset, 1);
    assert_eq!(parsed.records[0].data, b"\x05");
    assert_eq!(parsed.records[1].offset, 3);
    assert!(parsed.records[1].data.is_empty());
}

#[test]
fn parallel_create_rejects_shrinking_outputs() {
    let temp = TestDir::new();
    let original_path = temp.child("source.bin");
    let modified_path = temp.child("target.bin");
    fs::write(&original_path, b"\x01\x02\x03\x04").expect("fixture");
    fs::write(&modified_path, b"\x01\x02").expect("fixture");

    let context = test_context_with_threads(&temp, 2);
    let (_, pool) = context
        .build_pool(ThreadCapability::parallel(Some(2)))
        .expect("pool");
    let error = super::create_pmsr_patch_parallel(&original_path, &modified_path, &pool, &context)
        .expect_err("shrinking output");
    assert!(
        error
            .to_string()
            .contains("MOD create does not support shrinking outputs")
    );
}

#[test]
fn chunk_scan_past_the_end_of_the_target_yields_no_records() {
    let temp = TestDir::new();
    let original_path = temp.child("source.bin");
    let modified_path = temp.child("target.bin");
    fs::write(&original_path, b"\x01\x02").expect("fixture");
    fs::write(&modified_path, b"\x01\x03").expect("fixture");

    let records = super::collect_pmsr_records_for_chunk(1, &original_path, 2, &modified_path, 2)
        .expect("chunk scan");
    assert!(records.is_empty());
}

#[test]
fn chunk_record_offsets_are_absolute() {
    let records = super::collect_pmsr_records_from_bytes(100, b"\x01\x02\x03", b"\x01\xAA\x03")
        .expect("chunk scan");
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].offset, 101);
    assert_eq!(records[0].data, b"\xAA");
}

#[test]
fn encode_rejects_record_offsets_above_the_32_bit_range() {
    let records = vec![super::PmsrRecord {
        offset: u64::from(u32::MAX) + 1,
        data: vec![0x01],
    }];
    let error = super::encode_pmsr_records(&records).expect_err("offset above u32 range");
    assert!(
        error
            .to_string()
            .contains("MOD record offset exceeded 32-bit range")
    );
}

#[test]
fn create_thread_capability_scales_with_the_target_length() {
    let single = super::pmsr_create_thread_capability(CREATE_SCAN_CHUNK_BYTES as u64)
        .expect("single chunk capability");
    let double = super::pmsr_create_thread_capability(CREATE_SCAN_CHUNK_BYTES as u64 + 1)
        .expect("two chunk capability");
    assert_eq!(super::pmsr_create_chunk_count(0).expect("empty"), 1);
    assert_eq!(
        single,
        ThreadCapability::Parallel {
            max_threads: Some(1)
        }
    );
    assert_eq!(
        double,
        ThreadCapability::Parallel {
            max_threads: Some(2)
        }
    );
}

#[test]
fn apply_rejects_a_corrupt_record_offset_that_would_write_gigabytes() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("corrupt.mod");
    let output_path = temp.child("output.bin");
    fs::write(&source_path, vec![0u8; 512]).expect("fixture");
    fs::write(&patch_path, pmsr_patch_bytes(&[(0xF000_0000, b"X")])).expect("fixture");

    let result = PmsrPatchHandler::new(&MOD).apply(
        &PatchApplyRequest {
            input: source_path,
            patches: vec![patch_path],
            output: output_path.clone(),
        },
        &test_context_with_threads(&temp, 2)
            .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
    );
    crate::test_support::assert_implausible_output_rejected(result, &output_path);
}

/// Yay0 stream (layout in `yay0.rs`) that decodes to the 22 byte PMSR package with one record,
/// offset 2, data "ABABAB". Assembled by hand: 16 header bytes (decoded length 0x16, link table
/// at 18, chunk table at 24), command bytes 0xFF 0x5C, links 0x1003 (distance 4, length 3,
/// twice) and 0x2001 (distance 2, length 4), then 12 literals.
const YAY0_PMSR_PACKAGE: [u8; 36] = [
    0x59, 0x61, 0x79, 0x30, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00, 0x12, 0x00, 0x00, 0x00, 0x18,
    0xFF, 0x5C, 0x10, 0x03, 0x10, 0x03, 0x20, 0x01, 0x50, 0x4D, 0x53, 0x52, 0x00, 0x00, 0x00, 0x01,
    0x02, 0x06, 0x41, 0x42,
];

#[test]
fn apply_decodes_a_yay0_wrapped_mod_package() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.mod");
    let output_path = temp.child("output.bin");
    fs::write(&source_path, b"ORIGINAL").expect("fixture");
    fs::write(&patch_path, YAY0_PMSR_PACKAGE).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    for threads in [1, 4] {
        handler
            .apply(
                &PatchApplyRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, threads)
                    .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
            )
            .expect("apply");
        assert_eq!(fs::read(&output_path).expect("output"), b"ORABABAB");
    }
}

#[test]
fn validate_and_parse_decode_a_yay0_wrapped_mod_package() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.mod");
    fs::write(&source_path, b"ORIGINAL").expect("fixture");
    fs::write(&patch_path, YAY0_PMSR_PACKAGE).expect("fixture");

    let handler = PmsrPatchHandler::new(&MOD);
    let context = test_context_with_threads(&temp, 1)
        .with_patch_checksum_validation(PatchChecksumValidation::Ignore);
    let parsed = handler.parse(&patch_path, &context).expect("parse");
    assert!(
        parsed.label.contains("with 1 record(s)"),
        "{}",
        parsed.label
    );
    let validated = handler
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &context,
        )
        .expect("validate");
    assert_eq!(
        validated.label,
        "validated MOD patch source with 1 record(s); checksum validation skipped"
    );
}

#[test]
fn a_corrupt_yay0_wrapped_mod_package_reports_a_yay0_error() {
    let temp = TestDir::new();
    let patch_path = temp.child("corrupt.mod");
    fs::write(&patch_path, &YAY0_PMSR_PACKAGE[..30]).expect("fixture");

    let error = PmsrPatchHandler::new(&MOD)
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect_err("truncated yay0")
        .to_string();
    assert!(error.contains("Yay0 stream ended"), "{error}");
}

#[test]
fn create_scan_chunks_are_four_mebibytes() {
    const CHUNK: u64 = 4 * 1024 * 1024;
    assert_eq!(super::pmsr_create_chunk_count(CHUNK).expect("one"), 1);
    assert_eq!(super::pmsr_create_chunk_count(CHUNK + 1).expect("two"), 2);
    assert_eq!(super::pmsr_create_chunk_count(3 * CHUNK).expect("three"), 3);
}

fn crc32_table() -> [u32; 256] {
    std::array::from_fn(|index| {
        (0..8).fold(index as u32, |value, _| {
            if value & 1 == 1 {
                (value >> 1) ^ 0xEDB8_8320
            } else {
                value >> 1
            }
        })
    })
}

/// Four bytes that, appended after `prefix_crc32`, leave the whole file at `target_crc32`.
fn crc32_forcing_suffix(prefix_crc32: u32, target_crc32: u32) -> [u8; 4] {
    let table = crc32_table();
    let mut wanted = !target_crc32;
    let mut indexes = [0_u8; 4];
    for slot in indexes.iter_mut().rev() {
        let index = table
            .iter()
            .position(|entry| entry >> 24 == wanted >> 24)
            .expect("table top bytes are unique");
        *slot = index as u8;
        wanted = (wanted ^ table[index]) << 8;
    }
    let mut register = !prefix_crc32;
    let mut suffix = [0_u8; 4];
    for (byte, index) in suffix.iter_mut().zip(indexes) {
        *byte = (register as u8) ^ index;
        register = (register >> 8) ^ table[usize::from(index)];
    }
    suffix
}

#[test]
fn source_validation_accepts_a_rom_with_the_expected_size_and_crc32() {
    let temp = TestDir::new();
    let source_path = temp.child("rom.z64");
    let prefix_len = super::PAPER_MARIO_USA10_FILE_SIZE as usize - 4;
    let mut rom = vec![0x5A_u8; prefix_len];
    let mut prefix_hasher = crc32fast::Hasher::new();
    prefix_hasher.update(&rom);
    rom.extend_from_slice(&crc32_forcing_suffix(
        prefix_hasher.finalize(),
        super::PAPER_MARIO_USA10_CRC32,
    ));
    let mut whole_hasher = crc32fast::Hasher::new();
    whole_hasher.update(&rom);
    assert_eq!(whole_hasher.finalize(), 0xA7F5_CD7E);
    fs::write(&source_path, &rom).expect("rom");

    super::validate_paper_mario_source(&source_path).expect("matching size and crc32");

    rom[prefix_len / 2] ^= 1;
    fs::write(&source_path, &rom).expect("changed rom");
    let error = super::validate_paper_mario_source(&source_path).expect_err("changed byte");
    assert!(
        error
            .to_string()
            .contains("input checksum mismatch for crc32; expected a7f5cd7e, actual")
    );
}

#[test]
fn streaming_create_ignores_stale_buffer_bytes_past_a_short_original() {
    let temp = TestDir::new();
    let original_path = temp.child("source.bin");
    let modified_path = temp.child("target.bin");
    let block = 64 * 1024;
    // The second chunk reads only two source bytes, leaving 0xAA from chunk one behind them.
    let mut original = vec![0xAA_u8; block];
    original.extend_from_slice(&[0xAA, 0xAA]);
    let mut modified = original.clone();
    modified.extend_from_slice(&[0xAA, 0xAA]);
    fs::write(&original_path, &original).expect("fixture");
    fs::write(&modified_path, &modified).expect("fixture");

    let created = streaming_create(&original_path, &modified_path).expect("create");
    let parsed = parse_pmsr_bytes(&created.bytes).expect("parse created");
    assert_eq!(parsed.records.len(), 1);
    assert_eq!(parsed.records[0].offset, block as u64 + 2);
    assert_eq!(parsed.records[0].data, b"\xAA\xAA");
}
