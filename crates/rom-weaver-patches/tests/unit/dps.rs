use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::Path,
};

use rom_weaver_core::{
    CancellationToken, PatchApplyRequest, PatchChecksumValidation, PatchCreateRequest,
    PatchHandler, PatchValidateRequest, ProbeConfidence, ThreadCapability,
};

use super::{
    DPS_PATCH_VERSION, DPS_RECORD_EMBEDDED_DATA, DpsHeaderMetadata, DpsParseMode, DpsPatchHandler,
    DpsRecord, ParsedDpsRecord, encode_dps_patch,
};
use crate::{
    DPS,
    test_support::{
        RoundTripCase, TestDir, assert_round_trip, assert_scan_threads_follow_four_mebibyte_chunks,
        finishes_within_deadline, report_endpoints, test_context_with_threads, with_temp_file,
    },
};

/// Parses `bytes` from a file, as the shipped parser reads a patch.
fn parse_dps_bytes(
    bytes: &[u8],
    mode: DpsParseMode,
) -> rom_weaver_core::Result<super::ParsedDpsPatch> {
    with_temp_file(bytes, |path| super::parse_dps_file(path, mode))
}

fn streaming_records(source: &Path, target: &Path) -> rom_weaver_core::Result<Vec<DpsRecord>> {
    let (source, target) = (source.to_path_buf(), target.to_path_buf());
    finishes_within_deadline(move || {
        super::create_dps_records_streaming(&source, &target, &CancellationToken::new())
    })
}

fn chunk_records(
    source: &Path,
    source_len: u64,
    target: &Path,
    start: u64,
    end: u64,
) -> rom_weaver_core::Result<Vec<DpsRecord>> {
    let (source, target) = (source.to_path_buf(), target.to_path_buf());
    finishes_within_deadline(move || {
        super::collect_dps_chunk_records(&source, source_len, &target, start, end)
    })
}

#[test]
fn parse_reports_normalized_size_endpoints() {
    let temp = TestDir::new();
    let patch_path = temp.child("probe.dps");
    let records = vec![DpsRecord::EmbeddedData {
        output_offset: 0,
        data: b"AB".to_vec(),
    }];
    let bytes = encode_dps_patch(
        &records,
        DpsHeaderMetadata {
            patch_name: "probe.dps",
            patch_author: "test",
            patch_version_text: "1",
            patch_flag: 0,
        },
        16,
    )
    .expect("patch");
    fs::write(&patch_path, bytes).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");

    let endpoints = report_endpoints(&report);
    assert_eq!(endpoints.len(), 1);
    assert_eq!(endpoints[0]["input"]["size"].as_u64(), Some(16));
    assert_eq!(endpoints[0]["output"]["size"].as_u64(), Some(2));
    assert!(endpoints[0]["input"].get("checksums").is_none());
}

#[test]
fn parse_rejects_unsupported_patch_version() {
    let records = vec![DpsRecord::EmbeddedData {
        output_offset: 0,
        data: b"A".to_vec(),
    }];
    let mut bytes = encode_dps_patch(
        &records,
        DpsHeaderMetadata {
            patch_name: "unsupported-version.dps",
            patch_author: "test",
            patch_version_text: "0",
            patch_flag: 0,
        },
        0,
    )
    .expect("patch");
    bytes[193] = DPS_PATCH_VERSION + 1;

    let error = parse_dps_bytes(&bytes, DpsParseMode::Strict).expect_err("unsupported version");
    assert!(error.to_string().contains("is not supported"));
}

#[test]
fn apply_supports_copy_and_embedded_data_records() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.dps");
    let output_path = temp.child("output.bin");

    fs::write(&source_path, b"abcdefgh").expect("fixture");
    let records = vec![
        DpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 0,
            length: 2,
        },
        DpsRecord::EmbeddedData {
            output_offset: 2,
            data: b"XY".to_vec(),
        },
        DpsRecord::CopyFromSource {
            output_offset: 4,
            source_offset: 4,
            length: 4,
        },
    ];
    let patch = encode_dps_patch(
        &records,
        DpsHeaderMetadata {
            patch_name: "copy-and-data.dps",
            patch_author: "test",
            patch_version_text: "1",
            patch_flag: 0,
        },
        8,
    )
    .expect("patch bytes");
    fs::write(&patch_path, patch).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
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

    assert_eq!(fs::read(output_path).expect("output"), b"abXYefgh");
}

#[test]
fn create_and_apply_round_trip_supports_shrinking_outputs() {
    let handler = DpsPatchHandler::new(&DPS);
    assert_round_trip(
        &handler,
        &RoundTripCase {
            patch_extension: "dps",
            create_threads: 2,
            apply_threads: 1,
            ..RoundTripCase::new(b"abcdefgh", b"abXY", "dps")
        },
    );
}

#[test]
fn apply_ignores_source_size_validation_when_requested() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let mismatched_source_path = temp.child("source-mismatch.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child("update.dps");
    let output_path = temp.child("output.bin");

    fs::write(&source_path, b"abcdefgh").expect("fixture");
    fs::write(&mismatched_source_path, b"abcdefghZZ").expect("fixture");
    fs::write(&target_path, b"abXYefgh").expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: patch_path.clone(),
                format: "dps".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let strict_error = handler
        .apply(
            &PatchApplyRequest {
                input: mismatched_source_path.clone(),
                patches: vec![patch_path.clone()],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("strict mismatch");
    assert!(
        strict_error
            .to_string()
            .contains("input size mismatch; expected")
    );

    let ignored_report = handler
        .apply(
            &PatchApplyRequest {
                input: mismatched_source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("ignore mismatch");
    assert!(ignored_report.label.contains("checksum validation skipped"));
    assert_eq!(fs::read(output_path).expect("output"), b"abXYefgh");
}

#[cfg(all(target_pointer_width = "64", unix))]
#[test]
fn entrypoints_reject_sources_larger_than_u32_max() {
    let temp = TestDir::new();
    let source_path = temp.child("oversized-source.bin");
    let modified_path = temp.child("modified.bin");
    let create_output = temp.child("created.dps");
    let patch_path = temp.child("update.dps");
    let apply_output = temp.child("output.bin");

    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&source_path)
        .expect("source")
        .set_len(u64::from(u32::MAX) + 1)
        .expect("sparse source");
    fs::write(&modified_path, []).expect("modified");

    let handler = DpsPatchHandler::new(&DPS);
    let create_error = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: modified_path,
                output: create_output.clone(),
                format: "dps".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("create must reject an oversized source");
    assert!(
        create_error
            .to_string()
            .contains("DPS_CREATE_SOURCE_EXCEEDED_U32_MAX")
    );
    assert!(
        !create_output.exists(),
        "rejected create must not write a patch"
    );

    fs::write(
        &patch_path,
        encode_dps_patch(&[], dps_metadata("empty.dps"), 0).expect("patch"),
    )
    .expect("patch");

    let validate_error = handler
        .validate(
            &PatchValidateRequest {
                input: source_path.clone(),
                patches: vec![patch_path.clone()],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("validate must reject an oversized source");
    assert!(
        validate_error
            .to_string()
            .contains("DPS_SOURCE_INPUT_EXCEEDED_U32_MAX")
    );

    let apply_error = handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: apply_output.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("apply must reject an oversized source");
    assert!(
        apply_error
            .to_string()
            .contains("DPS_SOURCE_INPUT_EXCEEDED_U32_MAX")
    );
    assert!(
        !apply_output.exists(),
        "rejected apply must not write output"
    );
}

#[test]
fn apply_warns_and_stops_on_malformed_records_when_ignore_requested() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.dps");
    let output_path = temp.child("output.bin");

    fs::write(&source_path, b"abcdefgh").expect("fixture");
    let mut patch = encode_dps_patch(
        &[
            DpsRecord::CopyFromSource {
                output_offset: 0,
                source_offset: 0,
                length: 4,
            },
            DpsRecord::EmbeddedData {
                output_offset: 4,
                data: b"XY".to_vec(),
            },
        ],
        DpsHeaderMetadata {
            patch_name: "malformed-tail.dps",
            patch_author: "test",
            patch_version_text: "1",
            patch_flag: 0,
        },
        8,
    )
    .expect("patch");
    patch.push(DPS_RECORD_EMBEDDED_DATA);
    patch.extend_from_slice(&6u32.to_le_bytes());
    patch.extend_from_slice(&3u32.to_le_bytes());
    patch.extend_from_slice(b"Z");
    fs::write(&patch_path, patch).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    let strict_error = handler
        .apply(
            &PatchApplyRequest {
                input: source_path.clone(),
                patches: vec![patch_path.clone()],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("strict malformed");
    assert!(strict_error.to_string().contains("ended unexpectedly"));

    let ignored_report = handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("ignore malformed");
    assert!(
        ignored_report
            .label
            .contains("warning=ignored malformed DPS record")
    );
    assert_eq!(fs::read(output_path).expect("output"), b"abcdXY");
}

#[test]
fn parse_follows_the_lenient_mode_when_ignore_requested() {
    let temp = TestDir::new();
    let patch_path = temp.child("truncated.dps");
    let mut patch = encode_dps_patch(
        &[DpsRecord::EmbeddedData {
            output_offset: 0,
            data: b"XY".to_vec(),
        }],
        DpsHeaderMetadata {
            patch_name: "truncated.dps",
            patch_author: "test",
            patch_version_text: "1",
            patch_flag: 0,
        },
        2,
    )
    .expect("patch");
    patch.push(DPS_RECORD_EMBEDDED_DATA);
    patch.extend_from_slice(&6u32.to_le_bytes());
    fs::write(&patch_path, patch).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect_err("strict parse rejects a truncated record");
    handler
        .parse(
            &patch_path,
            &test_context_with_threads(&temp, 1)
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("ignore parse accepts a truncated record");
}

#[test]
fn create_merges_embedded_data_that_crosses_thread_chunk_boundary() {
    let temp = TestDir::new();
    let source_path = temp.child("source-boundary.bin");
    let target_path = temp.child("target-boundary.bin");
    let single_patch = temp.child("single/boundary.dps");
    let parallel_patch = temp.child("parallel/boundary.dps");

    let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 64;
    let source = vec![0x22u8; len];
    let mut target = source.clone();
    let run_start = super::CREATE_THREAD_SCAN_CHUNK_BYTES - 11;
    let run_len = 29usize;
    for (index, byte) in target[run_start..run_start + run_len]
        .iter_mut()
        .enumerate()
    {
        *byte = 0x80u8.wrapping_add(index as u8);
    }

    fs::write(&source_path, &source).expect("source");
    fs::write(&target_path, &target).expect("target");

    let handler = DpsPatchHandler::new(&DPS);
    let single_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: single_patch.clone(),
                format: "dps".into(),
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
                format: "dps".into(),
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

    let patch_bytes = fs::read(parallel_patch).expect("patch bytes");
    let parsed = parse_dps_bytes(&patch_bytes, DpsParseMode::Strict).expect("parse");
    assert_eq!(parsed.data_record_count, 1);

    let embedded = parsed
        .records
        .iter()
        .find_map(|record| match record {
            ParsedDpsRecord::EmbeddedData {
                output_offset,
                data,
            } => Some((*output_offset, data)),
            _ => None,
        })
        .expect("embedded record");

    assert_eq!(embedded.0, run_start as u32);
    assert_eq!(embedded.1.len(), run_len);
    assert_eq!(
        embedded.1.as_slice(),
        &target[run_start..run_start + run_len]
    );
}

#[test]
fn create_is_deterministic_across_thread_budgets() {
    let temp = TestDir::new();
    let source_path = temp.child("source-large.bin");
    let target_path = temp.child("target-large.bin");
    let single_patch = temp.child("single/update.dps");
    let parallel_patch = temp.child("parallel/update.dps");

    let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 96 * 1024;
    let mut source = vec![0u8; len];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = ((index * 7 + (index >> 2)) & 0xff) as u8;
    }
    let mut target = source.clone();
    for index in (0..target.len()).step_by(4097) {
        target[index] ^= 0x33;
    }

    fs::write(&source_path, &source).expect("source");
    fs::write(&target_path, &target).expect("target");

    let handler = DpsPatchHandler::new(&DPS);
    let single_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: single_patch.clone(),
                format: "dps".into(),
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
                format: "dps".into(),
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
fn apply_runtime_threads_match_capabilities_for_multi_record_patch() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source_path = temp.child("source.bin");
        let target_path = temp.child("target.bin");
        let patch_path = temp.child("update.dps");
        let output_path = temp.child("output.bin");

        let len = super::CREATE_THREAD_SCAN_CHUNK_BYTES + 96 * 1024;
        let mut source = vec![0u8; len];
        for (index, byte) in source.iter_mut().enumerate() {
            *byte = ((index * 13 + (index >> 2)) & 0xff) as u8;
        }
        let mut target = source.clone();
        for index in (0..target.len()).step_by(3071) {
            target[index] ^= 0x33;
        }

        fs::write(&source_path, &source).expect("source fixture");
        fs::write(&target_path, &target).expect("target fixture");

        let handler = DpsPatchHandler::new(&DPS);
        let capabilities = handler.capabilities();
        assert!(capabilities.threaded_output);

        handler
            .create(
                &PatchCreateRequest {
                    original: source_path.clone(),
                    modified: target_path.clone(),
                    output: patch_path.clone(),
                    format: "dps".into(),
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
    });
}

#[test]
fn checked_range_accepts_in_bounds_and_rejects_past_the_limit() {
    assert_eq!(
        super::checked_range(2, 3, 10, "ok").expect("within limit"),
        (2, 5)
    );

    let error = super::checked_range(8, 5, 10, "past limit").expect_err("exceeds limit");
    let message = error.to_string();
    assert!(message.contains("DPS_RANGE_EXCEEDED_LIMIT"), "{message}");
    assert!(message.contains("limit=10"), "{message}");
}

#[test]
fn validate_dps_record_ranges_accepts_in_bounds_records() {
    let records = vec![
        ParsedDpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 0,
            length: 4,
        },
        ParsedDpsRecord::EmbeddedData {
            output_offset: 4,
            data: b"XY".to_vec(),
        },
    ];
    super::validate_dps_record_ranges(&records, 8, 6).expect("in bounds");
}

#[test]
fn validate_dps_record_ranges_rejects_oversized_output_range() {
    let records = vec![ParsedDpsRecord::EmbeddedData {
        output_offset: 4,
        data: b"XYZ".to_vec(),
    }];

    let error = super::validate_dps_record_ranges(&records, 8, 6).expect_err("oversized output");
    let message = error.to_string();
    assert!(message.contains("DPS_RANGE_EXCEEDED_LIMIT"), "{message}");
    assert!(message.contains("DPS output write"), "{message}");
}

#[test]
fn validate_dps_record_ranges_rejects_oversized_source_range() {
    let records = vec![ParsedDpsRecord::CopyFromSource {
        output_offset: 0,
        source_offset: 6,
        length: 4,
    }];

    let error = super::validate_dps_record_ranges(&records, 8, 16).expect_err("oversized source");
    let message = error.to_string();
    assert!(message.contains("DPS_RANGE_EXCEEDED_LIMIT"), "{message}");
    assert!(message.contains("DPS source copy"), "{message}");
}

#[test]
fn merge_dps_record_collapses_adjacent_copy_records() {
    let mut merged = Vec::new();
    super::merge_dps_record(
        &mut merged,
        DpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 0,
            length: 4,
        },
    )
    .expect("first copy");
    super::merge_dps_record(
        &mut merged,
        DpsRecord::CopyFromSource {
            output_offset: 4,
            source_offset: 4,
            length: 3,
        },
    )
    .expect("second copy");

    assert_eq!(merged.len(), 1);
    match &merged[0] {
        DpsRecord::CopyFromSource {
            output_offset,
            source_offset,
            length,
        } => assert_eq!((*output_offset, *source_offset, *length), (0, 0, 7)),
        other => panic!("expected merged copy record, got {other:?}"),
    }
}

#[test]
fn merge_dps_record_collapses_adjacent_embedded_data() {
    let mut merged = Vec::new();
    super::merge_dps_record(
        &mut merged,
        DpsRecord::EmbeddedData {
            output_offset: 0,
            data: b"AB".to_vec(),
        },
    )
    .expect("first embedded");
    super::merge_dps_record(
        &mut merged,
        DpsRecord::EmbeddedData {
            output_offset: 2,
            data: b"CD".to_vec(),
        },
    )
    .expect("second embedded");

    assert_eq!(merged.len(), 1);
    match &merged[0] {
        DpsRecord::EmbeddedData {
            output_offset,
            data,
        } => {
            assert_eq!(*output_offset, 0);
            assert_eq!(data.as_slice(), b"ABCD");
        }
        other => panic!("expected merged embedded record, got {other:?}"),
    }
}

#[test]
fn merge_dps_record_keeps_non_adjacent_and_mixed_records_separate() {
    let mut merged = Vec::new();
    super::merge_dps_record(
        &mut merged,
        DpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 0,
            length: 4,
        },
    )
    .expect("first copy");
    // output offsets abut but source offsets do not, so the copies cannot merge.
    super::merge_dps_record(
        &mut merged,
        DpsRecord::CopyFromSource {
            output_offset: 4,
            source_offset: 16,
            length: 2,
        },
    )
    .expect("second copy");
    // Different variant than the tail, exercising the no-merge fallthrough arm.
    super::merge_dps_record(
        &mut merged,
        DpsRecord::EmbeddedData {
            output_offset: 6,
            data: b"ZZ".to_vec(),
        },
    )
    .expect("trailing embedded");

    assert_eq!(merged.len(), 3);
}

#[test]
fn create_dps_records_streaming_emits_copy_and_embedded_records() {
    let temp = TestDir::new();
    let source_path = temp.child("stream-source.bin");
    let target_path = temp.child("stream-target.bin");
    fs::write(&source_path, b"abcdefgh").expect("source");
    fs::write(&target_path, b"abXYefgh").expect("target");

    let records = streaming_records(&source_path, &target_path).expect("streaming records");

    assert_eq!(records.len(), 3);
    match &records[0] {
        DpsRecord::CopyFromSource {
            output_offset,
            source_offset,
            length,
        } => assert_eq!((*output_offset, *source_offset, *length), (0, 0, 2)),
        other => panic!("expected leading copy record, got {other:?}"),
    }
    match &records[1] {
        DpsRecord::EmbeddedData {
            output_offset,
            data,
        } => {
            assert_eq!(*output_offset, 2);
            assert_eq!(data.as_slice(), b"XY");
        }
        other => panic!("expected embedded record, got {other:?}"),
    }
    match &records[2] {
        DpsRecord::CopyFromSource {
            output_offset,
            source_offset,
            length,
        } => assert_eq!((*output_offset, *source_offset, *length), (4, 4, 4)),
        other => panic!("expected trailing copy record, got {other:?}"),
    }
}

#[test]
fn collect_dps_chunk_records_treats_bytes_past_source_as_embedded() {
    let temp = TestDir::new();
    let source_path = temp.child("chunk-source.bin");
    let target_path = temp.child("chunk-target.bin");
    fs::write(&source_path, b"abcd").expect("source");
    fs::write(&target_path, b"abcdEFGH").expect("target");

    let records = chunk_records(&source_path, 4, &target_path, 0, 8).expect("chunk records");

    assert_eq!(records.len(), 2);
    match &records[0] {
        DpsRecord::CopyFromSource {
            output_offset,
            source_offset,
            length,
        } => assert_eq!((*output_offset, *source_offset, *length), (0, 0, 4)),
        other => panic!("expected leading copy record, got {other:?}"),
    }
    match &records[1] {
        DpsRecord::EmbeddedData {
            output_offset,
            data,
        } => {
            assert_eq!(*output_offset, 4);
            assert_eq!(data.as_slice(), b"EFGH");
        }
        other => panic!("expected trailing embedded record, got {other:?}"),
    }
}

#[test]
fn apply_dps_records_in_place_supports_shrinking_output() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source_path = temp.child("in-place-source.bin");
        let output_path = temp.child("in-place-output.bin");
        fs::write(&source_path, b"abcdefgh").expect("source");

        let records = vec![
            ParsedDpsRecord::CopyFromSource {
                output_offset: 0,
                source_offset: 0,
                length: 2,
            },
            ParsedDpsRecord::EmbeddedData {
                output_offset: 2,
                data: b"XY".to_vec(),
            },
        ];

        let mut source = File::open(&source_path).expect("open source");
        let mut output = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(true)
            .open(&output_path)
            .expect("open output");
        output.set_len(4).expect("size output");

        super::apply_dps_records_in_place(&records, 8, 4, &mut source, &mut output)
            .expect("apply in place");
        output.flush().expect("flush");
        drop(output);

        assert_eq!(fs::read(&output_path).expect("output"), b"abXY");
    });
}

/// A DPS header (198 bytes) with no records. Record-shaped suffixes are
/// appended to it to build the malformed-record fixtures.
fn dps_header_only_bytes() -> Vec<u8> {
    encode_dps_patch(
        &[],
        DpsHeaderMetadata {
            patch_name: "truncated.dps",
            patch_author: "test",
            patch_version_text: "1",
            patch_flag: 0,
        },
        8,
    )
    .expect("header")
}

/// `(label of the field whose read runs off the end, record bytes that stop
/// just before it)`. Every fixture is a record that starts inside the file, so
/// the record loop always enters and then fails on the named field.
fn truncated_record_fixtures() -> Vec<(&'static str, Vec<u8>)> {
    let copy_mode = vec![super::DPS_RECORD_COPY_FROM_SOURCE];
    let mut copy_output_offset = copy_mode.clone();
    copy_output_offset.extend_from_slice(&0u32.to_le_bytes());
    let mut copy_source_offset = copy_output_offset.clone();
    copy_source_offset.extend_from_slice(&0u32.to_le_bytes());

    let mut embedded_output_offset = vec![DPS_RECORD_EMBEDDED_DATA];
    embedded_output_offset.extend_from_slice(&0u32.to_le_bytes());
    let mut embedded_payload = embedded_output_offset.clone();
    embedded_payload.extend_from_slice(&8u32.to_le_bytes());
    embedded_payload.extend_from_slice(b"AB");

    vec![
        ("DPS output offset", copy_mode),
        ("DPS source offset", copy_output_offset),
        ("DPS source length", copy_source_offset),
        ("DPS embedded data length", embedded_output_offset),
        ("DPS embedded record payload", embedded_payload),
    ]
}

fn dps_metadata(name: &str) -> DpsHeaderMetadata<'_> {
    DpsHeaderMetadata {
        patch_name: name,
        patch_author: "test",
        patch_version_text: "1",
        patch_flag: 0,
    }
}

#[test]
fn probe_reports_extension_confidence() {
    let handler = DpsPatchHandler::new(&DPS);
    assert_eq!(
        handler.probe(Path::new("update.dps")),
        ProbeConfidence::Extension
    );
}

#[test]
fn validate_accepts_records_that_fit_the_source_and_output() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.dps");
    fs::write(&source_path, b"ABCDEFGH").expect("fixture");

    let records = vec![
        DpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 0,
            length: 4,
        },
        DpsRecord::EmbeddedData {
            output_offset: 4,
            data: b"WXYZ".to_vec(),
        },
    ];
    let bytes = encode_dps_patch(&records, dps_metadata("update.dps"), 8).expect("patch");
    fs::write(&patch_path, bytes).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    let report = handler
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");
    assert_eq!(report.label, "validated DPS patch source with 2 record(s)");
}

#[test]
fn validate_rejects_a_source_whose_size_does_not_match_the_header() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.dps");
    fs::write(&source_path, b"ABCD").expect("fixture");

    let records = vec![DpsRecord::EmbeddedData {
        output_offset: 0,
        data: b"Z".to_vec(),
    }];
    let bytes = encode_dps_patch(&records, dps_metadata("update.dps"), 16).expect("patch");
    fs::write(&patch_path, bytes).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    let error = handler
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("source size mismatch");
    let message = error.to_string();
    assert!(message.contains("DPS_SOURCE_SIZE_MISMATCH"), "{message}");
    assert!(message.contains("expected=16"), "{message}");
    assert!(message.contains("actual=4"), "{message}");
}

#[test]
fn validate_skips_the_source_size_check_when_checksums_are_ignored() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.dps");
    fs::write(&source_path, b"ABCD").expect("fixture");

    let records = vec![DpsRecord::EmbeddedData {
        output_offset: 0,
        data: b"Z".to_vec(),
    }];
    let bytes = encode_dps_patch(&records, dps_metadata("update.dps"), 16).expect("patch");
    fs::write(&patch_path, bytes).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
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
        "validated DPS patch source with 1 record(s); source size validation skipped"
    );
}

#[test]
fn validate_rejects_a_copy_record_that_reads_past_the_source() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("update.dps");
    fs::write(&source_path, b"ABCD").expect("fixture");

    let records = vec![DpsRecord::CopyFromSource {
        output_offset: 0,
        source_offset: 0,
        length: 8,
    }];
    let bytes = encode_dps_patch(&records, dps_metadata("update.dps"), 4).expect("patch");
    fs::write(&patch_path, bytes).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    let error = handler
        .validate(
            &PatchValidateRequest {
                input: source_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("copy past source end");
    let message = error.to_string();
    assert!(message.contains("DPS_RANGE_EXCEEDED_LIMIT"), "{message}");
    assert!(message.contains("label=DPS source copy"), "{message}");
}

#[test]
fn parse_file_rejects_a_patch_shorter_than_the_header() {
    let temp = TestDir::new();
    let patch_path = temp.child("tiny.dps");
    fs::write(&patch_path, vec![0u8; super::DPS_HEADER_BYTES - 1]).expect("fixture");

    let error = super::parse_dps_file(&patch_path, DpsParseMode::Strict).expect_err("short patch");
    let message = error.to_string();
    assert!(message.contains("DPS_PATCH_HEADER_TOO_SMALL"), "{message}");
    assert!(message.contains("expected_min_bytes=198"), "{message}");
}

#[test]
fn parse_bytes_rejects_a_patch_shorter_than_the_header() {
    let error = parse_dps_bytes(&[0u8; 4], DpsParseMode::Strict).expect_err("short patch");
    assert!(
        error.to_string().contains("DPS_PATCH_HEADER_TOO_SMALL"),
        "{error}"
    );
}

#[test]
fn parse_file_rejects_unsupported_patch_version() {
    let temp = TestDir::new();
    let patch_path = temp.child("version.dps");
    let mut bytes = dps_header_only_bytes();
    bytes[193] = DPS_PATCH_VERSION + 1;
    fs::write(&patch_path, bytes).expect("fixture");

    let error =
        super::parse_dps_file(&patch_path, DpsParseMode::Strict).expect_err("unsupported version");
    let message = error.to_string();
    assert!(
        message.contains("DPS patch version is not supported"),
        "{message}"
    );
    assert!(message.contains("found_version=2"), "{message}");
}

#[test]
fn parse_file_strict_rejects_records_truncated_mid_field() {
    let temp = TestDir::new();
    for (label, suffix) in truncated_record_fixtures() {
        let mut bytes = dps_header_only_bytes();
        bytes.extend_from_slice(&suffix);
        let patch_path = temp.child(&format!("strict-{}.dps", label.replace(' ', "-")));
        fs::write(&patch_path, bytes).expect("fixture");

        let error =
            super::parse_dps_file(&patch_path, DpsParseMode::Strict).expect_err("truncated record");
        assert!(
            error.to_string().contains(label),
            "expected `{label}` in `{error}`"
        );
    }
}

#[test]
fn parse_file_warns_and_stops_on_records_truncated_mid_field() {
    let temp = TestDir::new();
    for (label, suffix) in truncated_record_fixtures() {
        let mut bytes = dps_header_only_bytes();
        bytes.extend_from_slice(&suffix);
        let patch_path = temp.child(&format!("warn-{}.dps", label.replace(' ', "-")));
        fs::write(&patch_path, bytes).expect("fixture");

        let parsed = super::parse_dps_file(&patch_path, DpsParseMode::WarnAndStopOnMalformedRecord)
            .expect("warn parse");
        assert!(parsed.records.is_empty(), "{label}");
        let warning = parsed.malformed_record_warning.expect("warning");
        assert!(
            warning.contains("ignored malformed DPS record at byte offset 198"),
            "{warning}"
        );
        assert!(warning.contains(label), "expected `{label}` in `{warning}`");
    }
}

#[test]
fn parse_bytes_strict_rejects_records_truncated_mid_field() {
    for (label, suffix) in truncated_record_fixtures() {
        let mut bytes = dps_header_only_bytes();
        bytes.extend_from_slice(&suffix);
        let error = parse_dps_bytes(&bytes, DpsParseMode::Strict).expect_err("truncated record");
        assert!(
            error.to_string().contains(label),
            "expected `{label}` in `{error}`"
        );
    }
}

#[test]
fn parse_bytes_warns_and_stops_on_records_truncated_mid_field() {
    for (label, suffix) in truncated_record_fixtures() {
        let mut bytes = dps_header_only_bytes();
        bytes.extend_from_slice(&suffix);
        let parsed = parse_dps_bytes(&bytes, DpsParseMode::WarnAndStopOnMalformedRecord)
            .expect("warn parse");
        assert!(parsed.records.is_empty(), "{label}");
        let warning = parsed.malformed_record_warning.expect("warning");
        assert!(
            warning.contains("ignored malformed DPS record at byte offset 198"),
            "{warning}"
        );
        assert!(warning.contains(label), "expected `{label}` in `{warning}`");
    }
}

#[test]
fn parse_file_rejects_an_unsupported_record_mode() {
    let temp = TestDir::new();
    let patch_path = temp.child("mode.dps");
    let mut bytes = dps_header_only_bytes();
    bytes.push(9);
    bytes.extend_from_slice(&0u32.to_le_bytes());
    fs::write(&patch_path, bytes).expect("fixture");

    let error =
        super::parse_dps_file(&patch_path, DpsParseMode::Strict).expect_err("unsupported mode");
    let message = error.to_string();
    assert!(
        message.contains("DPS record mode is not supported"),
        "{message}"
    );
    assert!(message.contains("record_offset=198"), "{message}");
    assert!(message.contains("mode=9"), "{message}");
}

#[test]
fn parse_file_warns_and_stops_on_an_unsupported_record_mode() {
    let temp = TestDir::new();
    let patch_path = temp.child("mode-warn.dps");
    let mut bytes = dps_header_only_bytes();
    bytes.push(9);
    bytes.extend_from_slice(&0u32.to_le_bytes());
    fs::write(&patch_path, bytes).expect("fixture");

    let parsed = super::parse_dps_file(&patch_path, DpsParseMode::WarnAndStopOnMalformedRecord)
        .expect("warn parse");
    assert!(parsed.records.is_empty());
    assert_eq!(
        parsed.malformed_record_warning.expect("warning"),
        "ignored malformed DPS record at byte offset 198: DPS record mode 9 is not supported"
    );
}

#[test]
fn parse_bytes_rejects_an_unsupported_record_mode() {
    let mut bytes = dps_header_only_bytes();
    bytes.push(9);
    bytes.extend_from_slice(&0u32.to_le_bytes());
    let error = parse_dps_bytes(&bytes, DpsParseMode::Strict).expect_err("unsupported mode");
    assert!(
        error
            .to_string()
            .contains("DPS record mode is not supported"),
        "{error}"
    );
}

#[test]
fn parse_bytes_warns_and_stops_on_an_unsupported_record_mode() {
    let mut bytes = dps_header_only_bytes();
    bytes.push(9);
    bytes.extend_from_slice(&0u32.to_le_bytes());
    let parsed =
        parse_dps_bytes(&bytes, DpsParseMode::WarnAndStopOnMalformedRecord).expect("warn parse");
    assert!(parsed.records.is_empty());
    assert_eq!(
        parsed.malformed_record_warning.expect("warning"),
        "ignored malformed DPS record at byte offset 198: DPS record mode 9 is not supported"
    );
}

#[test]
fn parse_bytes_reports_header_metadata_and_record_counts() {
    let records = vec![
        DpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 2,
            length: 3,
        },
        DpsRecord::EmbeddedData {
            output_offset: 3,
            data: b"XY".to_vec(),
        },
    ];
    let bytes = encode_dps_patch(
        &records,
        DpsHeaderMetadata {
            patch_name: "metadata.dps",
            patch_author: "someone",
            patch_version_text: "7",
            patch_flag: 0x2A,
        },
        64,
    )
    .expect("patch");

    let parsed = parse_dps_bytes(&bytes, DpsParseMode::Strict).expect("parse");
    assert_eq!(parsed.patch_name, "metadata.dps");
    assert_eq!(parsed.patch_author, "someone");
    assert_eq!(parsed.patch_version_text, "7");
    assert_eq!(parsed.patch_flag, 0x2A);
    assert_eq!(parsed.source_size, 64);
    assert_eq!(parsed.output_size, 5);
    assert_eq!(parsed.copy_record_count, 1);
    assert_eq!(parsed.data_record_count, 1);
    assert!(parsed.malformed_record_warning.is_none());
}

#[test]
fn parallel_record_collection_returns_nothing_for_an_empty_target() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    fs::write(&source_path, b"ABCD").expect("fixture");
    fs::write(&target_path, b"").expect("fixture");

    let context = test_context_with_threads(&temp, 2);
    let (_, pool) = context
        .build_pool(ThreadCapability::parallel(Some(2)))
        .expect("pool");
    let records = super::collect_dps_records_parallel(
        super::DpsScanFile {
            path: &source_path,
            len: 4,
        },
        super::DpsScanFile {
            path: &target_path,
            len: 0,
        },
        &pool,
        &CancellationToken::new(),
    )
    .expect("collect");
    assert!(records.is_empty());
}

/// A source that passes `fs::metadata` with a non-zero length but fails every read, so a create
/// that gets past its size guard stops at once instead of scanning a multi-GiB sparse target.
#[cfg(unix)]
fn unreadable_source(temp: &TestDir) -> std::path::PathBuf {
    let source_dir = temp.child("unreadable-source");
    fs::create_dir(&source_dir).expect("source dir");
    fs::write(source_dir.join("entry"), b"x").expect("entry");
    assert!(fs::metadata(&source_dir).expect("metadata").len() > 0);
    source_dir
}

fn sparse_target(temp: &TestDir, len: u64) -> std::path::PathBuf {
    let target_path = temp.child("target.bin");
    File::create(&target_path)
        .expect("create")
        .set_len(len)
        .expect("set len");
    target_path
}

const OVERSIZED_TARGET_MESSAGE: &str = "DPS create does not support oversized targets";

#[test]
fn parallel_create_rejects_an_oversized_target_declaration() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    fs::write(&source_path, b"test").expect("source");
    // Sparse file just past u32::MAX: only its length matters to the guard.
    let target_path = sparse_target(&temp, u64::from(u32::MAX) + 1);

    let context = test_context_with_threads(&temp, 2);
    let (_, pool) = context
        .build_pool(ThreadCapability::parallel(Some(2)))
        .expect("pool");
    let error = super::create_dps_records_parallel(
        &source_path,
        &target_path,
        &pool,
        &CancellationToken::new(),
    )
    .expect_err("oversized target");
    assert!(
        error.to_string().contains(OVERSIZED_TARGET_MESSAGE),
        "{error}"
    );
}

#[test]
fn streaming_create_rejects_an_oversized_target_declaration() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    fs::write(&source_path, b"test").expect("source");
    let target_path = sparse_target(&temp, u64::from(u32::MAX) + 1);

    let error = streaming_records(&source_path, &target_path).expect_err("oversized target");
    assert!(
        error.to_string().contains(OVERSIZED_TARGET_MESSAGE),
        "{error}"
    );
}

// quality-reason: only Unix reports a non-zero length for the unreadable directory source.
#[cfg(unix)]
#[test]
fn streaming_create_accepts_a_target_of_exactly_u32_max_bytes() {
    let temp = TestDir::new();
    let source_path = unreadable_source(&temp);
    let target_path = sparse_target(&temp, u64::from(u32::MAX));

    // The guard lets the target through; the unreadable source then ends the scan.
    let error = streaming_records(&source_path, &target_path).expect_err("unreadable source");
    assert!(
        !error.to_string().contains(OVERSIZED_TARGET_MESSAGE),
        "{error}"
    );
}

#[test]
fn target_length_limit_is_inclusive() {
    super::ensure_dps_target_len_supported(10, 10).expect("at the limit");
    let error = super::ensure_dps_target_len_supported(11, 10).expect_err("past the limit");
    assert!(
        error.to_string().contains(OVERSIZED_TARGET_MESSAGE),
        "{error}"
    );
}

#[test]
fn apply_accepts_a_zero_length_copy_record_on_both_thread_paths() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("empty-copy.dps");
    fs::write(&source_path, b"ABCD").expect("fixture");

    let records = vec![
        DpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 0,
            length: 0,
        },
        DpsRecord::EmbeddedData {
            output_offset: 0,
            data: b"XY".to_vec(),
        },
    ];
    let bytes = encode_dps_patch(&records, dps_metadata("empty-copy.dps"), 4).expect("patch");
    fs::write(&patch_path, bytes).expect("fixture");

    let handler = DpsPatchHandler::new(&DPS);
    for (threads, name) in [(1usize, "serial.bin"), (4usize, "parallel.bin")] {
        let output_path = temp.child(name);
        handler
            .apply(
                &PatchApplyRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, threads),
            )
            .expect("apply");
        assert_eq!(fs::read(&output_path).expect("output"), b"XY", "{threads}");
    }
}

#[test]
fn split_parallel_writes_preserve_source_ranges_and_overlapping_literals() {
    let temp = TestDir::new();
    let len = crate::shared::threading::PARALLEL_WRITE_CHUNK_BYTES + 19;
    let source: Vec<u8> = (0..len + 11).map(|i| (i % 251) as u8).collect();
    let source_path = temp.child("split-source.bin");
    let output_path = temp.child("split-output.bin");
    fs::write(&source_path, &source).expect("source");
    let records = [
        ParsedDpsRecord::CopyFromSource {
            output_offset: 0,
            source_offset: 11,
            length: len as u32,
        },
        ParsedDpsRecord::EmbeddedData {
            output_offset: 1,
            data: vec![0x5a; len - 1],
        },
    ];
    let context = test_context_with_threads(&temp, 4);
    let (_, pool) = context
        .build_pool(ThreadCapability::parallel(Some(4)))
        .expect("pool");
    let mut output = File::create(&output_path).expect("output");
    super::apply_dps_writes_parallel(
        &records,
        &source_path,
        source.len(),
        len,
        &pool,
        &context,
        &mut output,
    )
    .expect("split writes");
    let mut expected = vec![0x5a; len];
    expected[0] = source[11];
    assert_eq!(fs::read(output_path).expect("output"), expected);
}

#[test]
fn apply_rejects_a_corrupt_output_offset_that_would_write_gigabytes() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let patch_path = temp.child("corrupt.dps");
    let output_path = temp.child("output.bin");
    fs::write(&source_path, vec![0u8; 512]).expect("fixture");
    let patch = encode_dps_patch(
        &[DpsRecord::CopyFromSource {
            output_offset: 0xF000_0000,
            source_offset: 0,
            length: 1,
        }],
        dps_metadata("corrupt.dps"),
        512,
    )
    .expect("patch bytes");
    fs::write(&patch_path, patch).expect("fixture");

    let result = DpsPatchHandler::new(&DPS).apply(
        &PatchApplyRequest {
            input: source_path,
            patches: vec![patch_path],
            output: output_path.clone(),
        },
        &test_context_with_threads(&temp, 2),
    );
    crate::test_support::assert_implausible_output_rejected(result, &output_path);
}

/// dpspatcher seeks to a record's offset and then writes `length` bytes, so a zero-length record
/// writes nothing and never grows the output (dpspatcher.c: `fseek` then a `length` loop).
#[test]
fn zero_length_records_do_not_extend_the_output() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    fs::write(&source_path, vec![0x11u8; 4096]).expect("fixture");

    let xy = || DpsRecord::EmbeddedData {
        output_offset: 0,
        data: b"XY".to_vec(),
    };
    let cases: [(&str, Vec<DpsRecord>, &[u8]); 4] = [
        (
            "empty data record only",
            vec![DpsRecord::EmbeddedData {
                output_offset: 500,
                data: Vec::new(),
            }],
            b"",
        ),
        (
            "empty data record after a write",
            vec![
                xy(),
                DpsRecord::EmbeddedData {
                    output_offset: 1000,
                    data: Vec::new(),
                },
            ],
            b"XY",
        ),
        (
            "empty copy record after a write",
            vec![
                xy(),
                DpsRecord::CopyFromSource {
                    output_offset: 1000,
                    source_offset: 0,
                    length: 0,
                },
            ],
            b"XY",
        ),
        (
            "empty copy record reading past the source",
            vec![
                xy(),
                DpsRecord::CopyFromSource {
                    output_offset: 1000,
                    source_offset: 9000,
                    length: 0,
                },
            ],
            b"XY",
        ),
    ];

    let handler = DpsPatchHandler::new(&DPS);
    for (name, records, expected) in cases {
        let patch_path = temp.child("zero-length.dps");
        let bytes = encode_dps_patch(&records, dps_metadata("zero-length.dps"), 4096).expect(name);
        fs::write(&patch_path, bytes).expect("fixture");
        handler
            .validate(
                &PatchValidateRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path.clone()],
                },
                &test_context_with_threads(&temp, 1),
            )
            .unwrap_or_else(|error| panic!("{name}: validate: {error}"));
        for threads in [1usize, 4] {
            let output_path = temp.child("zero-length.out");
            handler
                .apply(
                    &PatchApplyRequest {
                        input: source_path.clone(),
                        patches: vec![patch_path.clone()],
                        output: output_path.clone(),
                    },
                    &test_context_with_threads(&temp, threads),
                )
                .unwrap_or_else(|error| panic!("{name}: apply: {error}"));
            assert_eq!(
                fs::read(&output_path).expect("output"),
                expected,
                "{name} ({threads} threads)"
            );
        }
    }
}

/// dpspatcher prints "WARNING : this is an UNSTABLE patch" when flag bit 0 is set.
#[test]
fn apply_and_validate_warn_when_the_unstable_flag_is_set() {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    fs::write(&source_path, b"ABCD").expect("fixture");
    let records = [DpsRecord::EmbeddedData {
        output_offset: 0,
        data: b"X".to_vec(),
    }];

    let handler = DpsPatchHandler::new(&DPS);
    for (patch_flag, expect_warning) in [(0u8, false), (1, true), (3, true), (2, false)] {
        let patch_path = temp.child("flag.dps");
        let metadata = DpsHeaderMetadata {
            patch_flag,
            ..dps_metadata("flag.dps")
        };
        fs::write(
            &patch_path,
            encode_dps_patch(&records, metadata, 4).expect("patch"),
        )
        .expect("fixture");

        let context = test_context_with_threads(&temp, 1);
        let applied = handler
            .apply(
                &PatchApplyRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: temp.child("flag.out"),
                },
                &context,
            )
            .expect("apply");
        let validated = handler
            .validate(
                &PatchValidateRequest {
                    input: source_path.clone(),
                    patches: vec![patch_path],
                },
                &context,
            )
            .expect("validate");
        for (operation, label) in [("apply", &applied.label), ("validate", &validated.label)] {
            assert_eq!(
                label.contains("warning=this is an UNSTABLE DPS patch"),
                expect_warning,
                "flag {patch_flag} {operation}: {label}"
            );
        }
        assert_eq!(fs::read(temp.child("flag.out")).expect("output"), b"X");
    }
}

fn describe_records(records: &[DpsRecord]) -> Vec<String> {
    records
        .iter()
        .map(|record| match record {
            DpsRecord::CopyFromSource {
                output_offset,
                source_offset,
                length,
            } => format!("copy out={output_offset} src={source_offset} len={length}"),
            DpsRecord::EmbeddedData {
                output_offset,
                data,
            } => format!("data out={output_offset} {data:?}"),
        })
        .collect()
}

#[test]
fn parse_file_reads_each_header_field_from_its_own_offset() {
    let temp = TestDir::new();
    let patch_path = temp.child("header.dps");
    let records = vec![DpsRecord::EmbeddedData {
        output_offset: 0,
        data: b"Z".to_vec(),
    }];
    let bytes = encode_dps_patch(
        &records,
        DpsHeaderMetadata {
            patch_name: "NAME-FIELD",
            patch_author: "AUTHOR-FIELD",
            patch_version_text: "VERSION-3.1.4",
            patch_flag: 1,
        },
        0x0A0B_0C0D,
    )
    .expect("patch");
    fs::write(&patch_path, bytes).expect("fixture");

    let parsed = super::parse_dps_file(&patch_path, DpsParseMode::Strict).expect("parse");
    assert_eq!(parsed.patch_name, "NAME-FIELD");
    assert_eq!(parsed.patch_author, "AUTHOR-FIELD");
    assert_eq!(parsed.patch_version_text, "VERSION-3.1.4");
    assert_eq!(parsed.patch_flag, 1);
    assert_eq!(parsed.source_size, 0x0A0B_0C0D);
}

#[test]
fn streaming_create_treats_a_target_byte_past_the_source_as_embedded_data() {
    let temp = TestDir::new();
    let source_path = temp.child("past-source.bin");
    let target_path = temp.child("past-target.bin");
    fs::write(&source_path, b"AB").expect("source");
    fs::write(&target_path, [b'A', b'B', 0, b'X']).expect("target");

    let records = streaming_records(&source_path, &target_path).expect("records");
    assert_eq!(
        describe_records(&records),
        ["copy out=0 src=0 len=2", "data out=2 [0, 88]"]
    );
}

#[test]
fn chunk_scan_treats_a_target_byte_past_the_source_as_embedded_data() {
    let temp = TestDir::new();
    let source_path = temp.child("past-chunk-source.bin");
    let target_path = temp.child("past-chunk-target.bin");
    fs::write(&source_path, b"AB").expect("source");
    fs::write(&target_path, [b'A', b'B', 0, b'X']).expect("target");

    let records = chunk_records(&source_path, 2, &target_path, 0, 4).expect("records");
    assert_eq!(
        describe_records(&records),
        ["copy out=0 src=0 len=2", "data out=2 [0, 88]"]
    );
}

#[test]
fn chunk_scan_starting_inside_the_source_reads_the_source_from_that_offset() {
    let temp = TestDir::new();
    let source_path = temp.child("mid-source.bin");
    let target_path = temp.child("mid-target.bin");
    fs::write(&source_path, b"ABCDEF").expect("source");
    fs::write(&target_path, b"ABCDEF").expect("target");

    let records = chunk_records(&source_path, 6, &target_path, 2, 6).expect("records");
    assert_eq!(describe_records(&records), ["copy out=2 src=2 len=4"]);
}

#[test]
fn chunk_scan_limits_the_source_read_to_the_bytes_left_after_its_start() {
    let temp = TestDir::new();
    let source_path = temp.child("short-source.bin");
    let target_path = temp.child("short-target.bin");
    fs::write(&source_path, b"ABC").expect("source");
    fs::write(&target_path, b"ABCDEF").expect("target");

    let records = chunk_records(&source_path, 3, &target_path, 1, 6).expect("records");
    assert_eq!(
        describe_records(&records),
        ["copy out=1 src=1 len=2", "data out=3 [68, 69, 70]"]
    );
}

#[test]
fn create_plans_one_scan_thread_per_four_mebibytes_of_target() {
    assert_scan_threads_follow_four_mebibyte_chunks(&DpsPatchHandler::new(&DPS), "dps", "dps");
}

#[test]
fn streaming_apply_copies_source_ranges_and_embedded_data() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let source_path = temp.child("copy-source.bin");
        let patch_path = temp.child("copy.dps");
        fs::write(&source_path, b"ABCD").expect("source");
        let records = vec![
            DpsRecord::CopyFromSource {
                output_offset: 0,
                source_offset: 0,
                length: 4,
            },
            DpsRecord::EmbeddedData {
                output_offset: 4,
                data: b"XY".to_vec(),
            },
        ];
        let bytes = encode_dps_patch(
            &records,
            DpsHeaderMetadata {
                patch_name: "copy.dps",
                patch_author: "test",
                patch_version_text: "1",
                patch_flag: 0,
            },
            4,
        )
        .expect("patch");
        fs::write(&patch_path, bytes).expect("fixture");
        let handler = DpsPatchHandler::new(&DPS);
        for threads in [1, 4] {
            let output_path = temp.child(&format!("copy-output-{threads}.bin"));
            handler
                .apply(
                    &PatchApplyRequest {
                        input: source_path.clone(),
                        patches: vec![patch_path.clone()],
                        output: output_path.clone(),
                    },
                    &test_context_with_threads(&temp, threads).with_patch_apply_in_memory_limit(0),
                )
                .expect("apply");
            assert_eq!(fs::read(&output_path).expect("output"), b"ABCDXY");
        }
    });
}

#[test]
fn a_cancelled_create_writes_no_patch() {
    let temp = TestDir::new();
    // Above the size that a single worker scans, so four threads scan in parallel.
    let original = vec![1_u8; 9 << 20];
    let mut modified = original.clone();
    modified[5] = 2;
    let request = PatchCreateRequest {
        original: temp.child("original.bin"),
        modified: temp.child("modified.bin"),
        output: temp.child("out.dps"),
        format: "DPS".into(),
    };
    fs::write(&request.original, &original).expect("write original");
    fs::write(&request.modified, &modified).expect("write modified");
    for threads in [1, 4] {
        let context = test_context_with_threads(&temp, threads);
        context.cancel().cancel();

        let error = DpsPatchHandler::new(&DPS)
            .create(&request, &context)
            .expect_err("a cancelled create stops");

        assert!(matches!(error, rom_weaver_core::RomWeaverError::Cancelled));
        assert!(!request.output.exists(), "{threads} threads");
    }
}
