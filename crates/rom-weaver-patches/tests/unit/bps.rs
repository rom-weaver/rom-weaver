use std::{
    cmp::Ordering,
    fs,
    io::{BufWriter, Seek, SeekFrom, Write},
    sync::Arc,
};

use rom_weaver_core::{
    CancellationToken, OperationContext, OperationFamily, OperationStatus, PatchApplyRequest,
    PatchCheckScopes, PatchChecksumValidation, PatchCreateRequest, PatchHandler,
    PatchValidateRequest, RecordingProgressSink, SharedBlockCacheReader, ThreadBudget,
    ThreadCapability,
};

use super::{
    BPS_CREATE_MAX_COMBINED_INPUT_BYTES, BPS_MAGIC, BPS_PARALLEL_WRITE_CHUNK_SIZE, BpsAction,
    BpsApplyProgress, BpsCombinedSuffixMatcher, BpsCreateData, BpsCreateMatch, BpsCreateMode,
    BpsCreateProgress, BpsPatchHandler, BpsSuffixIndexMode, BpsWritePlan, BpsWritePlanKind,
    ParsedBpsPatch, PreparedBpsWrite, PreparedBpsWrites, adjust_relative_offset,
    apply_parallel_bps_writes, apply_patch_actions, apply_patch_actions_in_memory,
    apply_prepared_bps_writes, bps_create_copy_match_is_worth, bps_create_inputs_fit,
    bps_create_match_is_worth, bps_create_suffix_index_mode, bps_create_usize_len,
    bps_parallel_batch_end, bps_varint_len, collect_parallel_bps_write_plans, common_prefix_len,
    common_prefix_len_limited, compare_bps_suffixes, copy_target_range, crc32_bytes,
    encode_action_header, encode_signed_offset, initial_bps_sorted_target_len,
    next_bps_sorted_target_len, push_varint, read_bps_create_data, repeated_byte_run_len,
    sort_bps_suffixes, try_reserve_exact, validate_output_file,
};
use crate::{
    BPS,
    test_support::{
        RoundTripCase, TestDir, assert_round_trip, finishes_within_deadline, report_endpoints,
        test_context_with_threads, with_temp_file,
    },
};

/// Parses `bytes` from a file, as the shipped parser reads a patch.
fn parse_bps_bytes_with_checksum_validation(
    bytes: &[u8],
    validate_patch_checksum: bool,
) -> rom_weaver_core::Result<super::ParsedBpsPatch> {
    with_temp_file(bytes, |path| {
        super::parse_bps_file_with_checksum_validation(path, validate_patch_checksum)
    })
}

fn parse_bps_bytes(bytes: &[u8]) -> rom_weaver_core::Result<ParsedBpsPatch> {
    parse_bps_bytes_with_checksum_validation(bytes, true)
}

#[derive(Debug)]
enum TestAction {
    SourceRead(u64),
    TargetRead(Vec<u8>),
    SourceCopy { length: u64, relative_offset: i128 },
    TargetCopy { length: u64, relative_offset: i128 },
}

#[test]
fn parse_reports_source_target_and_patch_crc32() {
    let temp = TestDir::new();
    let patch_path = temp.child("probe.bps");
    let patch = build_bps_patch(
        b"source-data",
        b"target-data",
        vec![TestAction::TargetRead(b"target-data".to_vec())],
    );
    let parsed = parse_bps_bytes(&patch).expect("parse");
    fs::write(&patch_path, patch).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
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
fn parse_and_describe_report_normalized_endpoints() {
    let temp = TestDir::new();
    let patch_path = temp.child("probe.bps");
    let patch = build_bps_patch(
        b"source-data",
        b"target-data",
        vec![TestAction::TargetRead(b"target-data".to_vec())],
    );
    let parsed = parse_bps_bytes(&patch).expect("parse");
    fs::write(&patch_path, patch).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let context = test_context_with_threads(&temp, 1);
    for report in [
        handler.parse(&patch_path, &context).expect("parse report"),
        handler
            .describe_metadata(&patch_path, &context)
            .expect("describe report"),
    ] {
        let endpoints = report_endpoints(&report);
        assert_eq!(endpoints.len(), 1);
        assert_eq!(endpoints[0]["input"]["size"].as_u64(), Some(11));
        assert_eq!(endpoints[0]["output"]["size"].as_u64(), Some(11));
        assert_eq!(
            endpoints[0]["input"]["checksums"]["crc32"].as_str(),
            Some(format!("{:08x}", parsed.source_checksum).as_str())
        );
        assert_eq!(
            endpoints[0]["output"]["checksums"]["crc32"].as_str(),
            Some(format!("{:08x}", parsed.target_checksum).as_str())
        );
    }
}

#[test]
fn parse_and_apply_round_trip_for_bps() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    let source = b"abcabcabcabc";
    let target = b"abcabcZZabcabc";
    fs::write(&input_path, source).expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            source,
            target,
            vec![
                TestAction::SourceRead(6),
                TestAction::TargetRead(b"ZZ".to_vec()),
                TestAction::SourceCopy {
                    length: 6,
                    relative_offset: 6,
                },
            ],
        ),
    )
    .expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("report");

    assert!(handler.capabilities().threaded_output);
    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 4);
    // The test context forces streaming apply; this multi-action patch (no TargetCopy) parallelizes
    assert!(execution.used_parallelism);
    assert!(execution.effective_threads > 1);
    assert!(!execution.thread_fallback);
    assert_eq!(fs::read(output_path).expect("output"), target);
}

#[test]
fn parallel_apply_preserves_offsets_across_chunk_batches() {
    const MIB: usize = 1024 * 1024;
    let temp = TestDir::new();
    let input_path = temp.child("large-input.bin");
    let patch_path = temp.child("large-update.bps");
    let output_path = temp.child("large-output.bin");
    let source_read_len = 8 * MIB + 13;
    let literal = vec![0xA5; 4 * MIB + 17];
    let source_copy_start = MIB;
    let source_copy_len = 8 * MIB + 29;
    let source_len = source_copy_start + source_copy_len;
    let source: Vec<u8> = (0..source_len).map(|index| index as u8).collect();
    let mut target = Vec::with_capacity(source_read_len + literal.len() + source_copy_len);
    target.extend_from_slice(&source[..source_read_len]);
    target.extend_from_slice(&literal);
    target.extend_from_slice(&source[source_copy_start..source_copy_start + source_copy_len]);
    fs::write(&input_path, &source).expect("source fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            &source,
            &target,
            vec![
                TestAction::SourceRead(source_read_len as u64),
                TestAction::TargetRead(literal),
                TestAction::SourceCopy {
                    length: source_copy_len as u64,
                    relative_offset: source_copy_start as i128,
                },
            ],
        ),
    )
    .expect("patch fixture");

    let report = BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("parallel apply");

    assert!(
        report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );
    assert_eq!(fs::read(output_path).expect("output"), target);
}

#[test]
fn apply_supports_overlapping_target_copy() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, []).expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            b"",
            b"AAAAAA",
            vec![
                TestAction::TargetRead(vec![b'A']),
                TestAction::TargetCopy {
                    length: 5,
                    relative_offset: 0,
                },
            ],
        ),
    )
    .expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("apply");

    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 1);
    assert!(!execution.used_parallelism);
    assert!(!execution.thread_fallback);
    assert!(execution.thread_fallback_reason.is_none());
    assert_eq!(fs::read(output_path).expect("output"), b"AAAAAA");
}

#[test]
fn apply_rejects_multiple_patch_files() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_a = temp.child("a.bps");
    let patch_b = temp.child("b.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, b"input").expect("fixture");
    fs::write(&patch_a, []).expect("fixture");
    fs::write(&patch_b, []).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_a, patch_b],
                output: output_path,
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect_err("multiple patch files should fail");

    assert!(error.to_string().contains("expects exactly one patch file"));
}

#[test]
fn apply_fails_when_input_checksum_does_not_match() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, b"wrong input").expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            b"expected input",
            b"expected output",
            vec![TestAction::TargetRead(b"expected output".to_vec())],
        ),
    )
    .expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("checksum mismatch should fail");

    assert!(
        error.to_string().contains("input size mismatch; expected")
            || error
                .to_string()
                .contains("input checksum mismatch for crc32; expected")
    );
}

#[test]
fn apply_can_ignore_patch_checksum_mismatch() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let input_path = temp.child("input.bin");
        let patch_path = temp.child("update.bps");
        let output_path = temp.child("output.bin");
        let source = b"hello old world";
        let target = b"hello new world";
        fs::write(&input_path, source).expect("fixture");

        let mut patch = build_bps_patch(
            source,
            target,
            vec![TestAction::TargetRead(target.to_vec())],
        );
        let footer_index = patch.len().checked_sub(1).expect("patch footer");
        patch[footer_index] ^= 0x01;
        fs::write(&patch_path, patch).expect("fixture");

        let handler = BpsPatchHandler::new(&BPS);

        let strict_error = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path.clone(),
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
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 1)
                    .with_patch_checksum_validation(PatchChecksumValidation::Ignore),
            )
            .expect("ignore checksum validation should apply patch");

        assert_eq!(fs::read(output_path).expect("output"), target);
    });
}

#[test]
fn apply_label_reports_skipped_validation_unless_source_and_target_are_checked() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let source = b"hello old world";
    let target = b"hello new world";
    fs::write(&input_path, source).expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            source,
            target,
            vec![TestAction::TargetRead(target.to_vec())],
        ),
    )
    .expect("fixture");
    let handler = BpsPatchHandler::new(&BPS);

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
fn create_round_trips_for_small_patch() {
    let handler = BpsPatchHandler::new(&BPS);
    let report = assert_round_trip(
        &handler,
        &RoundTripCase {
            patch_extension: "bps",
            patch_assert: Some(|patch| {
                let parsed = parse_bps_bytes(patch).expect("parse");
                assert!(!parsed.actions.is_empty());
            }),
            ..RoundTripCase::new(b"hello old world", b"hello new world", "BPS")
        },
    );

    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 1);
    assert!(!execution.used_parallelism);
}

#[test]
fn create_reports_single_threaded_when_threads_are_requested() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");

    let mut original = vec![0u8; 4096];
    for (index, byte) in original.iter_mut().enumerate() {
        *byte = (index as u8).wrapping_mul(11);
    }
    let mut modified = original.clone();
    modified[0] = modified[0].wrapping_add(1);
    modified[2048] = modified[2048].wrapping_add(2);

    fs::write(&original_path, &original).expect("fixture");
    fs::write(&modified_path, &modified).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: original_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("create");
    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 1);
    assert!(!execution.used_parallelism);

    handler
        .apply(
            &PatchApplyRequest {
                input: original_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("apply");
    assert_eq!(fs::read(output_path).expect("output"), modified);
}

#[test]
fn create_uses_target_copy_for_repeated_target_data() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    let mut original = b"prefix-".to_vec();
    original.extend_from_slice(b"source-only");
    let mut modified = b"prefix-".to_vec();
    modified.extend(vec![b'Z'; 8192]);
    fs::write(&original_path, &original).expect("fixture");
    fs::write(&modified_path, &modified).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    handler
        .create(
            &PatchCreateRequest {
                original: original_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("create");

    let patch_bytes = fs::read(&patch_path).expect("patch");
    let patch = parse_bps_bytes(&patch_bytes).expect("parse");
    assert!(
        patch
            .actions
            .iter()
            .any(|action| matches!(action, BpsAction::TargetCopy { .. }))
    );
    assert!(
        patch_bytes.len() < modified.len() / 4,
        "target-copy patch should be much smaller than literal target data"
    );

    handler
        .apply(
            &PatchApplyRequest {
                input: original_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("apply");

    assert_eq!(fs::read(output_path).expect("output"), modified);
}

#[test]
fn create_encodes_a_zero_target_copy_offset_without_a_sign_bit() {
    let temp = TestDir::new();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("update.bps");
    fs::write(&original, []).expect("fixture");
    fs::write(&modified, [b'Z'; 16]).expect("fixture");

    BpsPatchHandler::new(&BPS)
        .create(
            &PatchCreateRequest {
                original,
                modified,
                output: patch.clone(),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    assert_eq!(
        fs::read(patch).expect("patch"),
        [
            0x42, 0x50, 0x53, 0x31, 0x80, 0x90, 0x80, 0x81, 0x5a, 0xbb, 0x80, 0x00, 0x00, 0x00,
            0x00, 0x54, 0xe6, 0xbd, 0x68, 0x45, 0xa1, 0x79, 0xb0,
        ]
    );
}

#[test]
fn create_rejects_inputs_that_exceed_suffix_memory_budget_before_reading() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bps");
    let sparse_len = 128 * 1024 * 1024;
    fs::File::create(&original_path)
        .expect("original")
        .set_len(sparse_len)
        .expect("original len");
    fs::File::create(&modified_path)
        .expect("modified")
        .set_len(sparse_len)
        .expect("modified len");
    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: patch_path,
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("an over-cap pair should fail before reading sparse files");

    assert!(error.to_string().contains("use xdelta"), "{error}");
}

#[test]
fn create_size_cap_is_exact_for_every_split_of_the_pair() {
    let cap = BPS_CREATE_MAX_COMBINED_INPUT_BYTES;
    assert_eq!(cap, 167_772_160);

    for (source_len, target_len) in [(cap, 0), (cap / 2, cap - cap / 2), (0, cap)] {
        assert!(bps_create_inputs_fit(source_len, target_len));
        assert_eq!(
            bps_create_suffix_index_mode(source_len, target_len).expect("cap-sized pair fits"),
            BpsSuffixIndexMode::LowMemory
        );
    }
    for (source_len, target_len) in [(cap + 1, 0), (cap / 2 + 1, cap - cap / 2), (0, cap + 1)] {
        assert!(!bps_create_inputs_fit(source_len, target_len));
        let error = bps_create_suffix_index_mode(source_len, target_len)
            .expect_err("one byte past the cap is rejected");
        assert!(
            error
                .to_string()
                .contains(&format!("at most {cap} bytes; use xdelta")),
            "{error}"
        );
    }
    assert!(!bps_create_inputs_fit(u64::MAX, 1));
}

#[test]
fn create_rejects_a_pair_one_byte_over_the_size_cap_before_reading() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let half = BPS_CREATE_MAX_COMBINED_INPUT_BYTES / 2;
    fs::File::create(&original_path)
        .expect("original")
        .set_len(half)
        .expect("original len");
    fs::File::create(&modified_path)
        .expect("modified")
        .set_len(BPS_CREATE_MAX_COMBINED_INPUT_BYTES - half + 1)
        .expect("modified len");

    let error = BpsPatchHandler::new(&BPS)
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: temp.child("update.bps"),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("one byte over the cap should fail before reading");

    assert!(error.to_string().contains("use xdelta"), "{error}");
}

#[test]
fn create_uses_lower_memory_suffix_lookup_when_reverse_index_exceeds_budget() {
    // The reverse index takes 9 bytes per input byte, so 113 MiB would fit 1 GiB only with
    // nothing else resident.
    for (total_mib, mode) in [
        (110, BpsSuffixIndexMode::FastReverse),
        (113, BpsSuffixIndexMode::LowMemory),
        (128, BpsSuffixIndexMode::LowMemory),
    ] {
        let half = total_mib * 1024 * 1024 / 2;
        assert_eq!(
            bps_create_suffix_index_mode(half, half).expect("mode"),
            mode,
            "{total_mib} MiB"
        );
    }
}

#[test]
fn lower_memory_suffix_lookup_matches_reverse_index_candidates() {
    let temp = TestDir::new();
    let target = b"abcabcZZabcabcYYYYabcabc".to_vec();
    let source = b"----abcabc----YYYYabcabc".to_vec();
    let mut bytes = target.clone();
    bytes.extend_from_slice(&source);
    let data = BpsCreateData {
        bytes,
        target_len: target.len(),
        source_len: source.len(),
    };
    let context = test_context_with_threads(&temp, 1);
    let mut fast_progress = BpsCreateProgress::new(&context, "BPS", target.len() as u64);
    let mut low_progress = BpsCreateProgress::new(&context, "BPS", target.len() as u64);
    let mut fast = BpsCombinedSuffixMatcher::new(
        &data,
        BpsSuffixIndexMode::FastReverse,
        &context,
        &mut fast_progress,
    )
    .expect("fast matcher");
    let mut low = BpsCombinedSuffixMatcher::new(
        &data,
        BpsSuffixIndexMode::LowMemory,
        &context,
        &mut low_progress,
    )
    .expect("low-memory matcher");

    for output_offset in 0..target.len() {
        fast.ensure_indexed(output_offset, &context, &mut fast_progress)
            .expect("fast reindex");
        low.ensure_indexed(output_offset, &context, &mut low_progress)
            .expect("low reindex");
        assert_eq!(
            low.find(output_offset).expect("low candidate"),
            fast.find(output_offset).expect("fast candidate"),
            "candidate mismatch at output offset {output_offset}"
        );
    }
}

#[test]
fn reindex_releases_the_previous_index_before_sorting() {
    // The first indexing event of a reindex is emitted just before the sort.
    struct CancelOnProgress(CancellationToken);
    impl rom_weaver_core::ProgressSink for CancelOnProgress {
        fn emit(&self, _event: rom_weaver_core::ProgressEvent) {
            self.0.cancel();
        }
    }

    let temp = TestDir::new();
    let data = BpsCreateData {
        bytes: patterned_tail(8192),
        target_len: 4096,
        source_len: 4096,
    };
    let context = test_context_with_threads(&temp, 1);
    let mut progress = BpsCreateProgress::new(&context, "BPS", 4096);
    let mut matcher = BpsCombinedSuffixMatcher::new(
        &data,
        BpsSuffixIndexMode::FastReverse,
        &context,
        &mut progress,
    )
    .expect("matcher");

    let cancel = CancellationToken::new();
    let cancelling = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.child("cancel-temp"),
        Arc::new(CancelOnProgress(cancel.clone())),
        cancel,
    );
    let mut progress = BpsCreateProgress::new(&cancelling, "BPS", 4096);
    matcher
        .reindex(4096, &cancelling, &mut progress)
        .expect_err("cancelled before the sort");

    assert_eq!(matcher.sorted.capacity(), 0);
    assert_eq!(matcher.reverse.capacity(), 0);
}

#[test]
fn create_reports_progress_during_suffix_indexing_and_output() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bps");
    fs::write(&original_path, patterned_tail(4096)).expect("fixture");
    let mut modified = patterned_tail(4096);
    modified.splice(128..128, b"inserted-data".iter().copied());
    fs::write(&modified_path, &modified).expect("fixture");

    let progress = Arc::new(RecordingProgressSink::default());
    let context = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.child("progress-temp"),
        progress.clone(),
        CancellationToken::new(),
    );
    BpsPatchHandler::new(&BPS)
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: patch_path,
                format: "BPS".into(),
            },
            &context,
        )
        .expect("create");

    let events = progress.snapshot();
    assert!(events.iter().any(|event| event.command == "patch-create"));
    for event in &events {
        assert_eq!(event.family, OperationFamily::Patch);
        assert_eq!(event.format.as_deref(), Some("BPS"));
        assert_eq!(event.stage, "create");
        assert_eq!(event.status, OperationStatus::Running);
    }
    assert!(
        events
            .iter()
            .any(|event| event.label == "indexing BPS copy candidates")
    );
    assert!(
        events
            .iter()
            .any(|event| event.label == "creating BPS patch")
    );
    assert!(
        events
            .windows(2)
            .all(|pair| pair[0].percent.unwrap_or(0.0) <= pair[1].percent.unwrap_or(0.0))
    );
}

#[test]
fn sorted_target_window_grows_like_flips() {
    assert_eq!(initial_bps_sorted_target_len(64, 8192), 512);
    assert_eq!(next_bps_sorted_target_len(128, 512, 8192), None);
    assert_eq!(next_bps_sorted_target_len(256, 512, 8192), Some(2051));
    assert_eq!(next_bps_sorted_target_len(2048, 2051, 8192), Some(8192));
    // An offset far past the prefix takes several growth steps at once.
    assert_eq!(next_bps_sorted_target_len(4000, 16, 8192), Some(4351));
}

#[test]
fn copy_match_threshold_matches_flips_use_match_shape() {
    assert!(!bps_create_copy_match_is_worth(2, 0, false).expect("threshold"));
    assert!(bps_create_copy_match_is_worth(3, 0, false).expect("threshold"));
    assert!(!bps_create_copy_match_is_worth(3, 0, true).expect("threshold"));
    assert!(bps_create_copy_match_is_worth(4, 0, true).expect("threshold"));
}

#[test]
fn create_round_trips_when_target_growth_forces_suffix_reindex() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    let original = patterned_tail(64);
    let mut modified = patterned_tail(8192);
    modified[1536..1600].copy_from_slice(&original);
    fs::write(&original_path, &original).expect("fixture");
    fs::write(&modified_path, &modified).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    handler
        .create(
            &PatchCreateRequest {
                original: original_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");
    handler
        .apply(
            &PatchApplyRequest {
                input: original_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("apply");

    assert_eq!(fs::read(output_path).expect("output"), modified);
}

#[test]
fn create_uses_source_copy_to_resync_after_insertion() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    let tail = patterned_tail(8192);
    let mut modified = b"prefix-".to_vec();
    modified.extend_from_slice(b"INSERT-");
    modified.extend_from_slice(&tail);
    let mut original = b"prefix-".to_vec();
    original.extend_from_slice(&tail);
    fs::write(&original_path, &original).expect("fixture");
    fs::write(&modified_path, &modified).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    handler
        .create(
            &PatchCreateRequest {
                original: original_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("create");

    let patch = parse_bps_bytes(&fs::read(&patch_path).expect("patch")).expect("parse");
    assert!(
        patch
            .actions
            .iter()
            .any(|action| matches!(action, BpsAction::SourceCopy { .. }))
    );

    handler
        .apply(
            &PatchApplyRequest {
                input: original_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("apply");

    assert_eq!(fs::read(output_path).expect("output"), modified);
}

#[test]
fn create_uses_source_copy_to_resync_after_deletion() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    let head = vec![b'B'; 4096];
    let tail = patterned_tail(4096);
    let mut original = head.clone();
    original.extend_from_slice(b"REMOVE-ME");
    original.extend_from_slice(&tail);
    let mut modified = head;
    modified.extend_from_slice(&tail);
    fs::write(&original_path, &original).expect("fixture");
    fs::write(&modified_path, &modified).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    handler
        .create(
            &PatchCreateRequest {
                original: original_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("create");

    let patch = parse_bps_bytes(&fs::read(&patch_path).expect("patch")).expect("parse");
    assert!(
        patch
            .actions
            .iter()
            .any(|action| matches!(action, BpsAction::SourceCopy { .. }))
    );

    handler
        .apply(
            &PatchApplyRequest {
                input: original_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("apply");

    assert_eq!(fs::read(output_path).expect("output"), modified);
}

fn patterned_tail(len: usize) -> Vec<u8> {
    (0..len)
        .map(|index| ((index.wrapping_mul(37) + (index / 251)) & 0xff) as u8)
        .collect()
}

fn build_bps_patch(source: &[u8], target: &[u8], actions: Vec<TestAction>) -> Vec<u8> {
    build_bps_patch_with_metadata(source, target, &[], actions)
}

fn build_bps_patch_with_metadata(
    source: &[u8],
    target: &[u8],
    metadata: &[u8],
    actions: Vec<TestAction>,
) -> Vec<u8> {
    let mut bytes = BPS_MAGIC.to_vec();
    push_varint(&mut bytes, source.len() as u64);
    push_varint(&mut bytes, target.len() as u64);
    push_varint(&mut bytes, metadata.len() as u64);
    bytes.extend_from_slice(metadata);

    for action in actions {
        match action {
            TestAction::SourceRead(length) => {
                push_varint(&mut bytes, ((length - 1) << 2) & !0x03);
            }
            TestAction::TargetRead(data) => {
                push_varint(&mut bytes, (((data.len() as u64) - 1) << 2) | 1);
                bytes.extend_from_slice(&data);
            }
            TestAction::SourceCopy {
                length,
                relative_offset,
            } => {
                push_varint(&mut bytes, ((length - 1) << 2) | 2);
                push_varint(
                    &mut bytes,
                    encode_signed_offset(relative_offset).expect("offset"),
                );
            }
            TestAction::TargetCopy {
                length,
                relative_offset,
            } => {
                push_varint(&mut bytes, ((length - 1) << 2) | 3);
                push_varint(
                    &mut bytes,
                    encode_signed_offset(relative_offset).expect("offset"),
                );
            }
        }
    }

    bytes.extend_from_slice(&crc32_bytes(source).to_le_bytes());
    bytes.extend_from_slice(&crc32_bytes(target).to_le_bytes());
    let patch_checksum = crc32_bytes(&bytes);
    bytes.extend_from_slice(&patch_checksum.to_le_bytes());
    bytes
}

/// Builds a structurally-truncated patch: a `TargetRead` action header promising
/// `claimed` literal bytes while only `present` are written before the 12-byte footer,
/// so the action decoder runs off the end of the stream.
fn truncated_target_read_patch(claimed: u64, present: &[u8]) -> Vec<u8> {
    let mut bytes = BPS_MAGIC.to_vec();
    push_varint(&mut bytes, 0); // source size
    push_varint(&mut bytes, claimed); // target size
    push_varint(&mut bytes, 0); // metadata size
    push_varint(&mut bytes, ((claimed - 1) << 2) | 1); // TargetRead header
    bytes.extend_from_slice(present);
    bytes.extend_from_slice(&[0u8; 12]); // footer placeholder (never reached)
    bytes
}

#[test]
fn apply_fails_when_input_checksum_mismatches_at_matching_size() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    // Same length as the patch's declared source but different bytes: the size check
    // passes so the source-checksum footer comparison is what rejects the apply.
    fs::write(&input_path, b"BBBB").expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(b"AAAA", b"AAAA", vec![TestAction::SourceRead(4)]),
    )
    .expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("input checksum mismatch should fail");
    assert!(
        error
            .to_string()
            .contains("input checksum mismatch for crc32; expected")
    );
}

#[test]
fn apply_fails_when_output_checksum_mismatches() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, []).expect("fixture");
    // The target-checksum footer is crc32("AAAA") but the action stream writes "BBBB"
    // of the same length: parse + size checks pass, so the target-checksum footer
    // comparison is what rejects the produced output.
    fs::write(
        &patch_path,
        build_bps_patch(b"", b"AAAA", vec![TestAction::TargetRead(b"BBBB".to_vec())]),
    )
    .expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let validation = handler
        .validate(
            &PatchValidateRequest {
                input: input_path.clone(),
                patches: vec![patch_path.clone()],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("preflight should defer target checksum validation");
    assert!(
        validation
            .label
            .contains("target checksum deferred to apply")
    );

    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("output checksum mismatch should fail");
    assert!(
        error
            .to_string()
            .contains("output checksum mismatch for crc32; expected")
    );
}

#[test]
fn validate_rejects_invalid_action_ranges_without_rendering_output() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    fs::write(&input_path, []).expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            b"",
            b"A",
            vec![TestAction::TargetCopy {
                length: 1,
                relative_offset: 0,
            }],
        ),
    )
    .expect("fixture");

    let error = BpsPatchHandler::new(&BPS)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("invalid TargetCopy should fail preflight");
    assert!(
        error
            .to_string()
            .contains("target relative offset exceeded available data")
    );
}

#[test]
fn validate_accepts_a_matching_source_and_defers_the_target_checksum() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let source = b"source bytes";
    let target = b"target bytes";
    fs::write(&input_path, source).expect("input");
    fs::write(
        &patch_path,
        build_bps_patch(
            source,
            target,
            vec![TestAction::TargetRead(target.to_vec())],
        ),
    )
    .expect("patch");

    let report = BpsPatchHandler::new(&BPS)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");

    assert_eq!(report.status, OperationStatus::Succeeded);
    assert!(report.label.contains("target checksum deferred to apply"));
}

#[test]
fn parse_rejects_truncated_action_stream() {
    let bytes = truncated_target_read_patch(8, b"XY");
    let error = parse_bps_bytes(&bytes).expect_err("truncated action stream should fail");
    assert!(error.to_string().contains("ended unexpectedly"));
}

#[test]
fn apply_rejects_truncated_action_stream_in_file() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, []).expect("fixture");
    fs::write(&patch_path, truncated_target_read_patch(8, b"XY")).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("truncated action stream should fail");
    assert!(error.to_string().contains("ended unexpectedly"));
}

#[test]
fn apply_names_truncated_patch_file() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("cut.bps");
    fs::write(&input_path, []).expect("fixture");
    fs::write(&patch_path, truncated_target_read_patch(8, b"XY")).expect("fixture");

    let error = BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: temp.child("output.bin"),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("truncated action stream should fail");
    let message = error.to_string();
    assert!(
        message.contains("truncated or corrupt") && message.contains("cut.bps"),
        "unexpected error: {message}"
    );
}

#[test]
fn apply_reports_patch_cut_at_a_record_boundary_as_truncated() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("cut.bps");
    fs::write(&input_path, b"abc").expect("fixture");
    let full = build_bps_patch(
        b"abc",
        b"abcdef",
        vec![
            TestAction::SourceRead(3),
            TestAction::TargetRead(b"def".to_vec()),
        ],
    );
    // Drop the TargetRead record (one command byte plus three data bytes) but keep the footer.
    let footer_start = full.len() - 12;
    let mut cut = full[..footer_start - 4].to_vec();
    cut.extend_from_slice(&full[footer_start..]);
    fs::write(&patch_path, cut).expect("fixture");

    let error = BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: temp.child("output.bin"),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("short action stream should fail");
    let message = error.to_string();
    assert!(
        message.contains("truncated or corrupt") && message.contains("cut.bps"),
        "unexpected error: {message}"
    );
}

#[test]
fn parse_reads_non_zero_metadata_block() {
    // A patch carrying a non-empty metadata block still decodes its sizes and action.
    let patch = build_bps_patch_with_metadata(
        b"abc",
        b"abc",
        b"<metadata>x</metadata>",
        vec![TestAction::SourceRead(3)],
    );
    let parsed = parse_bps_bytes(&patch).expect("parse with metadata");
    assert_eq!(parsed.source_size, 3);
    assert_eq!(parsed.target_size, 3);
    assert_eq!(parsed.actions.len(), 1);
}

#[test]
fn describe_metadata_reports_sizes_and_checksums_without_decoding_actions() {
    let temp = TestDir::new();
    let patch_path = temp.child("probe.bps");
    let patch = build_bps_patch_with_metadata(
        b"abc",
        b"abc",
        b"author=test",
        vec![TestAction::SourceRead(3)],
    );
    let parsed = parse_bps_bytes(&patch).expect("parse");
    fs::write(&patch_path, patch).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let report = handler
        .describe_metadata(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("describe metadata");

    assert!(report.label.contains("patch metadata"));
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
fn describe_metadata_rejects_patch_checksum_mismatch() {
    let temp = TestDir::new();
    let patch_path = temp.child("probe.bps");
    let mut patch = build_bps_patch(b"abc", b"abc", vec![TestAction::SourceRead(3)]);
    let last = patch.len().checked_sub(1).expect("patch footer");
    patch[last] ^= 0x01; // corrupt the trailing patch-checksum footer
    fs::write(&patch_path, patch).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .describe_metadata(&patch_path, &test_context_with_threads(&temp, 1))
        .expect_err("corrupt patch checksum should fail");
    assert!(error.to_string().contains("Patch checksum invalid"));
}

#[test]
fn describe_metadata_rejects_patch_smaller_than_header_and_footer() {
    let temp = TestDir::new();
    let patch_path = temp.child("tiny.bps");
    fs::write(&patch_path, b"BPS1").expect("fixture"); // 4 bytes < magic + 12-byte footer
    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .describe_metadata(&patch_path, &test_context_with_threads(&temp, 1))
        .expect_err("undersized patch should fail");
    assert!(
        error
            .to_string()
            .contains("too small to contain a valid header and footer")
    );
}

#[test]
fn describe_metadata_rejects_invalid_header_magic() {
    let temp = TestDir::new();
    let patch_path = temp.child("bad.bps");
    // At least magic + footer bytes, but the leading magic is wrong.
    fs::write(&patch_path, vec![0u8; 16]).expect("fixture");
    let handler = BpsPatchHandler::new(&BPS);
    let error = handler
        .describe_metadata(&patch_path, &test_context_with_threads(&temp, 1))
        .expect_err("bad magic should fail");
    assert!(error.to_string().contains("Patch header invalid"));
}

/// A hand-built parsed patch, used to reach the apply-time and plan-time range
/// checks that the file parser rejects before an apply can ever see them. The
/// checksums are not exercised by these paths.
fn parsed_patch(source_size: u64, target_size: u64, actions: Vec<BpsAction>) -> ParsedBpsPatch {
    ParsedBpsPatch {
        source_size,
        target_size,
        source_checksum: 0,
        target_checksum: 0,
        patch_checksum: 0,
        actions,
    }
}

/// Source `abcdefgh` rewritten as `abcdZZefghabcd`: one action of every kind,
/// in an order that leaves each relative offset non-zero.
fn every_action_patch() -> Vec<u8> {
    build_bps_patch(
        b"abcdefgh",
        b"abcdZZefghabcd",
        vec![
            TestAction::SourceRead(4),
            TestAction::TargetRead(b"ZZ".to_vec()),
            TestAction::SourceCopy {
                length: 4,
                relative_offset: 4,
            },
            TestAction::TargetCopy {
                length: 4,
                relative_offset: 0,
            },
        ],
    )
}

fn open_output(path: &std::path::Path) -> fs::File {
    fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .expect("open output")
}

#[test]
fn header_magic_and_probe_describe_the_bps_container() {
    let temp = TestDir::new();
    let patch = temp.child("probe.bps");
    fs::write(&patch, BPS_MAGIC).expect("fixture");

    let handler = BpsPatchHandler::new(&BPS);
    assert_eq!(handler.header_magic(), Some(&BPS_MAGIC[..]));
    assert_eq!(
        handler.probe(&patch),
        rom_weaver_core::ProbeConfidence::Extension
    );
}

#[test]
fn apply_runs_every_action_kind_on_the_serial_streaming_path() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, b"abcdefgh").expect("fixture");
    fs::write(&patch_path, every_action_patch()).expect("fixture");

    let report = BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("apply");

    // The TargetCopy action forces the sequential writer, so no pool is built.
    let execution = report.thread_execution.expect("thread execution");
    assert!(!execution.used_parallelism);
    assert_eq!(fs::read(&output_path).expect("output"), b"abcdZZefghabcd");
}

#[test]
fn apply_runs_every_action_kind_on_the_in_memory_path() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, b"abcdefgh").expect("fixture");
    fs::write(&patch_path, every_action_patch()).expect("fixture");

    let report = BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 4).with_patch_apply_in_memory_limit(1 << 20),
        )
        .expect("apply");

    // The in-memory path always reports serial execution, whatever was planned.
    let execution = report.thread_execution.expect("thread execution");
    assert!(!execution.used_parallelism);
    assert_eq!(fs::read(&output_path).expect("output"), b"abcdZZefghabcd");
}

#[test]
fn in_memory_apply_expands_an_overlapping_target_copy_run() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.bps");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, []).expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            b"",
            b"AAAAAA",
            vec![
                TestAction::TargetRead(vec![b'A']),
                TestAction::TargetCopy {
                    length: 5,
                    relative_offset: 0,
                },
            ],
        ),
    )
    .expect("fixture");

    BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1).with_patch_apply_in_memory_limit(1 << 20),
        )
        .expect("apply");
    assert_eq!(fs::read(&output_path).expect("output"), b"AAAAAA");
}

#[test]
fn in_memory_apply_reports_actions_that_read_past_the_source() {
    let temp = TestDir::new();
    let context = test_context_with_threads(&temp, 1);
    let source = b"abcd";

    let read_patch = parsed_patch(8, 8, vec![BpsAction::SourceRead { length: 8 }]);
    let mut output = vec![0u8; 8];
    let read_error =
        apply_patch_actions_in_memory(&read_patch, source, &mut output, &context, "BPS")
            .expect_err("a SourceRead past the source should fail");
    assert!(
        read_error
            .to_string()
            .contains("SourceRead exceeded input size"),
        "unexpected error: {read_error}"
    );

    let copy_patch = parsed_patch(
        8,
        4,
        vec![BpsAction::SourceCopy {
            length: 4,
            relative_offset: 2,
        }],
    );
    let mut output = vec![0u8; 4];
    let copy_error =
        apply_patch_actions_in_memory(&copy_patch, source, &mut output, &context, "BPS")
            .expect_err("a SourceCopy past the source should fail");
    assert!(
        copy_error
            .to_string()
            .contains("SourceCopy exceeded input size"),
        "unexpected error: {copy_error}"
    );
}

#[test]
fn in_memory_apply_reports_a_short_action_stream() {
    let temp = TestDir::new();
    let context = test_context_with_threads(&temp, 1);
    let patch = parsed_patch(
        0,
        4,
        vec![BpsAction::TargetRead {
            data: b"AB".to_vec(),
        }],
    );
    let mut output = vec![0u8; 4];

    let error = apply_patch_actions_in_memory(&patch, b"", &mut output, &context, "BPS")
        .expect_err("actions that stop short of the target size should fail");
    assert!(
        error.to_string().contains("Output size invalid"),
        "unexpected error: {error}"
    );
}

#[test]
fn streaming_apply_reports_actions_that_read_past_the_source() {
    let temp = TestDir::new();
    let output_path = temp.child("streamed.bin");
    fs::write(&output_path, [0u8; 8]).expect("fixture");
    let context = test_context_with_threads(&temp, 1);

    let read_patch = parsed_patch(4, 8, vec![BpsAction::SourceRead { length: 8 }]);
    let mut source = std::io::Cursor::new(b"abcd".to_vec());
    let mut output = open_output(&output_path);
    let read_error = apply_patch_actions(&read_patch, &mut source, &mut output, &context, "BPS")
        .expect_err("a SourceRead past the source should fail");
    assert!(
        read_error
            .to_string()
            .contains("SourceRead exceeded input size"),
        "unexpected error: {read_error}"
    );

    let copy_patch = parsed_patch(
        4,
        4,
        vec![BpsAction::SourceCopy {
            length: 4,
            relative_offset: 2,
        }],
    );
    let mut source = std::io::Cursor::new(b"abcd".to_vec());
    let copy_error = apply_patch_actions(&copy_patch, &mut source, &mut output, &context, "BPS")
        .expect_err("a SourceCopy past the source should fail");
    assert!(
        copy_error
            .to_string()
            .contains("SourceCopy exceeded input size"),
        "unexpected error: {copy_error}"
    );
}

#[test]
fn streaming_apply_reports_an_action_stream_that_does_not_fill_the_target() {
    let temp = TestDir::new();
    let output_path = temp.child("short.bin");
    fs::write(&output_path, [0u8; 8]).expect("fixture");
    let context = test_context_with_threads(&temp, 1);

    let long_patch = parsed_patch(
        8,
        2,
        vec![BpsAction::TargetRead {
            data: b"ABCD".to_vec(),
        }],
    );
    let mut source = std::io::Cursor::new(b"abcdefgh".to_vec());
    let mut output = open_output(&output_path);
    let long_error = apply_patch_actions(&long_patch, &mut source, &mut output, &context, "BPS")
        .expect_err("writing past the target size should fail");
    assert!(
        long_error.to_string().contains("Output size invalid"),
        "unexpected error: {long_error}"
    );

    let short_patch = parsed_patch(
        8,
        8,
        vec![BpsAction::TargetRead {
            data: b"ABCD".to_vec(),
        }],
    );
    let mut source = std::io::Cursor::new(b"abcdefgh".to_vec());
    let short_error = apply_patch_actions(&short_patch, &mut source, &mut output, &context, "BPS")
        .expect_err("stopping short of the target size should fail");
    assert!(
        short_error.to_string().contains("Output size invalid"),
        "unexpected error: {short_error}"
    );
}

#[test]
fn apply_copies_a_target_run_whose_period_exceeds_the_copy_buffer() {
    let temp = TestDir::new();
    let input_path = temp.child("large-input.bin");
    let patch_path = temp.child("large.bps");
    let output_path = temp.child("large-output.bin");
    // The period is the whole 40000-byte prefix, which is larger than the
    // 32 KiB copy buffer, so `copy_target_range` takes its chunked branch.
    let source = patterned_tail(40000);
    let mut target = source.clone();
    target.extend_from_slice(&source[..100]);
    fs::write(&input_path, &source).expect("fixture");
    fs::write(
        &patch_path,
        build_bps_patch(
            &source,
            &target,
            vec![
                TestAction::SourceRead(40000),
                TestAction::TargetCopy {
                    length: 100,
                    relative_offset: 0,
                },
            ],
        ),
    )
    .expect("fixture");

    BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("apply");
    assert_eq!(fs::read(&output_path).expect("output"), target);
}

#[test]
fn apply_repeats_target_periods_across_streaming_buffer_boundaries() {
    for (period_len, copy_len) in [
        (1, 1),
        (3, 1),
        (3, 32_766),
        (3, 32_767),
        (3, 65_539),
        (7, 65_539),
        (1_025, 65_539),
        (32_767, 65_539),
        (32_768, 65_539),
        (32_769, 65_539),
    ] {
        let temp = TestDir::new();
        let input = temp.child("input.bin");
        let patch = temp.child("update.bps");
        let output = temp.child("output.bin");
        let period = patterned_tail(period_len);
        let target: Vec<u8> = period
            .iter()
            .copied()
            .cycle()
            .take(period_len + copy_len)
            .collect();
        fs::write(&input, &period).expect("fixture");
        fs::write(
            &patch,
            build_bps_patch(
                &period,
                &target,
                vec![
                    TestAction::SourceRead(period_len as u64),
                    TestAction::TargetCopy {
                        length: copy_len as u64,
                        relative_offset: 0,
                    },
                ],
            ),
        )
        .expect("fixture");

        BpsPatchHandler::new(&BPS)
            .apply(
                &PatchApplyRequest {
                    input,
                    patches: vec![patch],
                    output: output.clone(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("apply");
        assert_eq!(
            fs::read(output).expect("output"),
            target,
            "period {period_len}, copy length {copy_len}"
        );
    }
}

#[test]
fn target_range_copies_are_range_checked() {
    let temp = TestDir::new();
    let output_path = temp.child("range.bin");
    fs::write(&output_path, b"abcd").expect("fixture");
    let context = test_context_with_threads(&temp, 1);
    let mut progress = BpsApplyProgress::new(&context, "BPS", 8);
    let mut output = open_output(&output_path);

    let mut output_offset = 4u64;
    copy_target_range(&mut output, &mut output_offset, 0, 0, &mut progress)
        .expect("a zero-length copy is a no-op");
    assert_eq!(output_offset, 4);

    let error = copy_target_range(&mut output, &mut output_offset, 4, 2, &mut progress)
        .expect_err("a copy from unwritten output should fail");
    assert!(
        error
            .to_string()
            .contains("TargetCopy referenced unavailable output"),
        "unexpected error: {error}"
    );
}

#[test]
fn ordered_writes_skip_empty_records_and_seek_over_gaps() {
    let temp = TestDir::new();
    let output_path = temp.child("ordered.bin");
    fs::write(&output_path, [0u8; 8]).expect("fixture");
    let context = test_context_with_threads(&temp, 1);
    let mut progress = BpsApplyProgress::new(&context, "BPS", 8);
    let mut output = open_output(&output_path);

    let mut writer = BufWriter::new(&mut output);
    let mut current_pos = 0;
    apply_prepared_bps_writes(
        &mut writer,
        &[
            PreparedBpsWrite {
                output_offset: 0,
                data: Vec::new().into(),
            },
            PreparedBpsWrite {
                output_offset: 4,
                data: std::borrow::Cow::Borrowed(b"WXYZ"),
            },
        ],
        &mut current_pos,
        &mut progress,
    )
    .expect("ordered writes");
    writer.flush().expect("flush ordered writes");
    drop(writer);
    drop(output);

    assert_eq!(fs::read(&output_path).expect("output"), b"\0\0\0\0WXYZ");
}

#[test]
fn apply_progress_sink_preserves_the_public_event_contract() {
    let temp = TestDir::new();
    let input = temp.child("progress-source.bin");
    let patch = temp.child("progress-update.bps");
    fs::write(&input, b"ABCDEFGH").expect("source fixture");
    fs::write(
        &patch,
        build_bps_patch(
            b"ABCDEFGH",
            b"ABxxEFxx",
            vec![
                TestAction::SourceRead(2),
                TestAction::TargetRead(b"xx".to_vec()),
                TestAction::SourceCopy {
                    length: 2,
                    relative_offset: 4,
                },
                TestAction::TargetCopy {
                    length: 2,
                    relative_offset: 2,
                },
            ],
        ),
    )
    .expect("patch fixture");

    for memory_limit in [0, u64::MAX] {
        let sink = Arc::new(RecordingProgressSink::default());
        let context = OperationContext::new(
            ThreadBudget::Fixed(1),
            temp.child("progress-temp"),
            sink.clone(),
            CancellationToken::new(),
        )
        .with_patch_apply_in_memory_limit(memory_limit);
        let output = temp.child(&format!("progress-output-{memory_limit}.bin"));
        BpsPatchHandler::new(&BPS)
            .apply(
                &PatchApplyRequest {
                    input: input.clone(),
                    patches: vec![patch.clone()],
                    output: output.clone(),
                },
                &context,
            )
            .expect("apply");
        assert_eq!(fs::read(output).expect("output"), b"ABxxEFxx");

        let events = sink.snapshot();
        assert_eq!(events.len(), 4, "memory_limit={memory_limit}: {events:?}");
        for (event, percent) in events.iter().zip([25.0, 50.0, 75.0, 100.0]) {
            assert_eq!(event.command, "patch-apply");
            assert_eq!(event.family, OperationFamily::Patch);
            assert_eq!(event.format.as_deref(), Some("BPS"));
            assert_eq!(event.stage, "apply");
            assert_eq!(event.label, "applying patch using BPS");
            assert_eq!(event.percent, Some(percent));
            assert_eq!(event.status, OperationStatus::Running);
            assert_eq!(event.details, None);
        }
    }
}

#[test]
fn apply_progress_stays_silent_for_a_zero_length_target() {
    let temp = TestDir::new();
    let progress_sink = Arc::new(RecordingProgressSink::default());
    let context = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.child("progress-temp"),
        progress_sink.clone(),
        CancellationToken::new(),
    );

    BpsApplyProgress::new(&context, "BPS", 0).report(16);
    assert!(progress_sink.snapshot().is_empty());
}

#[test]
fn create_progress_reports_fixed_percentages_for_a_zero_length_target() {
    let temp = TestDir::new();
    let progress_sink = Arc::new(RecordingProgressSink::default());
    let context = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.child("progress-temp"),
        progress_sink.clone(),
        CancellationToken::new(),
    );

    let mut progress = BpsCreateProgress::new(&context, "BPS", 0);
    progress.report_indexed(0);
    progress.report_output(0);

    let events = progress_sink.snapshot();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0].percent, Some(40.0));
    assert_eq!(events[0].label, "indexing BPS copy candidates");
    // `report` clamps to 99, so the 100% output report lands at 99.
    assert_eq!(events[1].percent, Some(99.0));
    assert_eq!(events[1].label, "creating BPS patch");
}

#[test]
fn create_progress_scales_indexing_and_output_into_their_bands() {
    let temp = TestDir::new();
    let progress_sink = Arc::new(RecordingProgressSink::default());
    let context = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.child("progress-temp"),
        progress_sink.clone(),
        CancellationToken::new(),
    );

    // Indexing fills 5% to 40%; output writing fills 40% to 100%.
    let mut progress = BpsCreateProgress::new(&context, "BPS", 100);
    progress.report_indexed(50);
    progress.report_output(50);

    let percents: Vec<_> = progress_sink
        .snapshot()
        .iter()
        .map(|event| event.percent)
        .collect();
    assert_eq!(percents, [Some(22.5), Some(70.0)]);
}

#[test]
fn parallel_write_plans_reject_actions_that_leave_the_declared_ranges() {
    let source_read = parsed_patch(4, 8, vec![BpsAction::SourceRead { length: 8 }]);
    let Err(error) = collect_parallel_bps_write_plans(&source_read) else {
        panic!("a SourceRead past the source should fail");
    };
    assert!(
        error.to_string().contains("SourceRead exceeded input size"),
        "unexpected error: {error}"
    );

    let source_copy = parsed_patch(
        4,
        4,
        vec![BpsAction::SourceCopy {
            length: 4,
            relative_offset: 2,
        }],
    );
    let Err(error) = collect_parallel_bps_write_plans(&source_copy) else {
        panic!("a SourceCopy past the source should fail");
    };
    assert!(
        error.to_string().contains("SourceCopy exceeded input size"),
        "unexpected error: {error}"
    );

    let target_copy = parsed_patch(
        4,
        4,
        vec![BpsAction::TargetCopy {
            length: 4,
            relative_offset: 0,
        }],
    );
    let Err(error) = collect_parallel_bps_write_plans(&target_copy) else {
        panic!("TargetCopy cannot be planned in parallel");
    };
    assert!(
        error
            .to_string()
            .contains("TargetCopy actions require sequential apply"),
        "unexpected error: {error}"
    );
}

#[test]
fn parallel_write_plans_reject_a_stream_that_misses_the_target_size() {
    let too_long = parsed_patch(
        8,
        2,
        vec![BpsAction::TargetRead {
            data: b"ABCD".to_vec(),
        }],
    );
    let Err(error) = collect_parallel_bps_write_plans(&too_long) else {
        panic!("writing past the target size should fail");
    };
    assert!(
        error.to_string().contains("Output size invalid"),
        "unexpected error: {error}"
    );

    let too_short = parsed_patch(
        8,
        8,
        vec![BpsAction::TargetRead {
            data: b"ABCD".to_vec(),
        }],
    );
    let Err(error) = collect_parallel_bps_write_plans(&too_short) else {
        panic!("stopping short of the target size should fail");
    };
    assert!(
        error.to_string().contains("Output size invalid"),
        "unexpected error: {error}"
    );

    let exact = parsed_patch(
        8,
        4,
        vec![BpsAction::TargetRead {
            data: b"ABCD".to_vec(),
        }],
    );
    assert_eq!(
        collect_parallel_bps_write_plans(&exact)
            .map(|plans| plans.len())
            .expect("an exact stream plans one write"),
        1
    );
}

#[test]
fn parallel_write_plans_bound_prepared_data_independent_of_target_size() {
    let target_size = BPS_PARALLEL_WRITE_CHUNK_SIZE * 80;
    let patch = parsed_patch(
        target_size,
        target_size,
        vec![BpsAction::SourceRead {
            length: target_size,
        }],
    );
    let plans = collect_parallel_bps_write_plans(&patch).expect("large source-read plan");

    assert_eq!(plans.len(), 80);
    assert!(plans.iter().all(|plan| match &plan.kind {
        super::BpsWritePlanKind::SourceRange { len, .. } => {
            *len <= BPS_PARALLEL_WRITE_CHUNK_SIZE
        }
        super::BpsWritePlanKind::Literal(data) => {
            data.len() as u64 <= BPS_PARALLEL_WRITE_CHUNK_SIZE
        }
    }));
    let inflight = rom_weaver_core::bounded_items_for_threads(4);
    assert_eq!(inflight, 8);
    assert!(inflight < plans.len());
    assert_eq!(
        inflight as u64 * BPS_PARALLEL_WRITE_CHUNK_SIZE,
        32 * 1024 * 1024
    );
}

#[test]
fn parallel_apply_batches_are_bounded_by_bytes_not_plan_count() {
    let batch_byte_limit = 8 * BPS_PARALLEL_WRITE_CHUNK_SIZE;
    let large_size = BPS_PARALLEL_WRITE_CHUNK_SIZE * 20;
    let large = parsed_patch(
        large_size,
        large_size,
        vec![BpsAction::SourceRead { length: large_size }],
    );
    let large_plans = collect_parallel_bps_write_plans(&large).expect("large plans");
    assert_eq!(bps_parallel_batch_end(&large_plans, 0, batch_byte_limit), 8);
    assert_eq!(
        bps_parallel_batch_end(&large_plans, 16, batch_byte_limit),
        20
    );

    let small_actions = (0..10_000)
        .flat_map(|index| {
            [
                BpsAction::TargetRead {
                    data: vec![index as u8],
                },
                BpsAction::SourceRead { length: 63 },
            ]
        })
        .collect();
    let small = parsed_patch(640_000, 640_000, small_actions);
    let small_plans = collect_parallel_bps_write_plans(&small).expect("small plans");
    assert_eq!(small_plans.len(), 20_000);
    assert_eq!(
        bps_parallel_batch_end(&small_plans, 0, batch_byte_limit),
        small_plans.len()
    );
}

#[test]
fn parse_rejects_action_ranges_that_leave_the_declared_sizes() {
    let temp = TestDir::new();
    let handler = BpsPatchHandler::new(&BPS);
    let context = test_context_with_threads(&temp, 1);

    let source_read = temp.child("source-read.bps");
    fs::write(
        &source_read,
        build_bps_patch(b"ab", b"abcd", vec![TestAction::SourceRead(4)]),
    )
    .expect("fixture");
    let error = handler
        .parse(&source_read, &context)
        .expect_err("a SourceRead past the source should fail");
    assert!(
        error.to_string().contains("SourceRead exceeded input size"),
        "unexpected error: {error}"
    );

    let source_copy = temp.child("source-copy.bps");
    fs::write(
        &source_copy,
        build_bps_patch(
            b"abcd",
            b"cdef",
            vec![TestAction::SourceCopy {
                length: 4,
                relative_offset: 2,
            }],
        ),
    )
    .expect("fixture");
    let error = handler
        .parse(&source_copy, &context)
        .expect_err("a SourceCopy past the source should fail");
    assert!(
        error.to_string().contains("SourceCopy exceeded input size"),
        "unexpected error: {error}"
    );

    let short_stream = temp.child("short-stream.bps");
    fs::write(
        &short_stream,
        build_bps_patch(b"abcd", b"abcdefgh", vec![TestAction::SourceRead(4)]),
    )
    .expect("fixture");
    let error = handler
        .parse(&short_stream, &context)
        .expect_err("an action stream shorter than the target should fail");
    assert!(
        error.to_string().contains("Output size invalid"),
        "unexpected error: {error}"
    );
}

#[test]
fn parse_rejects_an_undersized_file_and_a_bad_magic() {
    let temp = TestDir::new();
    let handler = BpsPatchHandler::new(&BPS);
    let context = test_context_with_threads(&temp, 1);

    let tiny = temp.child("tiny.bps");
    fs::write(&tiny, b"BPS1").expect("fixture");
    let tiny_error = handler
        .parse(&tiny, &context)
        .expect_err("a file shorter than magic plus footer should fail");
    assert!(
        tiny_error
            .to_string()
            .contains("too small to contain a valid header and footer"),
        "unexpected error: {tiny_error}"
    );

    let bad_magic = temp.child("bad-magic.bps");
    fs::write(&bad_magic, vec![0u8; 16]).expect("fixture");
    let magic_error = handler
        .parse(&bad_magic, &context)
        .expect_err("a wrong magic should fail");
    assert!(
        magic_error.to_string().contains("Patch header invalid"),
        "unexpected error: {magic_error}"
    );
}

#[test]
fn parser_rejects_undersized_input_bad_magic_and_a_short_stream() {
    let tiny = parse_bps_bytes(&[0u8; 8]).expect_err("an undersized patch should fail");
    assert!(
        tiny.to_string()
            .contains("too small to contain a valid header and footer"),
        "unexpected error: {tiny}"
    );

    let magic = parse_bps_bytes(&[0u8; 32]).expect_err("a wrong magic should fail");
    assert!(
        magic.to_string().contains("Patch header invalid"),
        "unexpected error: {magic}"
    );

    let short = parse_bps_bytes(&build_bps_patch(
        b"abcd",
        b"abcdefgh",
        vec![TestAction::SourceRead(4)],
    ))
    .expect_err("an action stream shorter than the target should fail");
    assert!(
        short.to_string().contains("Output size invalid"),
        "unexpected error: {short}"
    );
}

#[test]
fn parser_checks_the_patch_checksum_unless_it_is_told_not_to() {
    let mut bytes = build_bps_patch(b"abc", b"abc", vec![TestAction::SourceRead(3)]);
    let last = bytes.len() - 1;
    bytes[last] ^= 0x01;

    let error = parse_bps_bytes(&bytes).expect_err("a corrupt patch checksum should fail");
    assert!(
        error.to_string().contains("Patch checksum invalid"),
        "unexpected error: {error}"
    );

    let parsed = parse_bps_bytes_with_checksum_validation(&bytes, false)
        .expect("the checksum check is skipped");
    assert_eq!(parsed.actions.len(), 1);
}

#[test]
fn output_validation_reports_a_size_that_does_not_match_the_patch() {
    let temp = TestDir::new();
    let output_path = temp.child("validated.bin");
    fs::write(&output_path, b"abcd").expect("fixture");
    let context = test_context_with_threads(&temp, 1);
    let mut output = open_output(&output_path);

    let error = validate_output_file(&output_path, &mut output, 8, 0, false, &context)
        .expect_err("a short output should fail");
    assert!(
        error.to_string().contains("Output size invalid"),
        "unexpected error: {error}"
    );

    validate_output_file(&output_path, &mut output, 4, 0, false, &context)
        .expect("the size matches and the checksum check is skipped");
}

#[test]
fn relative_offsets_stay_inside_the_file() {
    let error =
        adjust_relative_offset(0, -1, 10, "source").expect_err("a negative offset should fail");
    assert!(
        error
            .to_string()
            .contains("source relative offset moved before the start of the file"),
        "unexpected error: {error}"
    );

    let beyond = adjust_relative_offset(8, 4, 10, "target")
        .expect_err("an offset at or past the limit should fail");
    assert!(
        beyond
            .to_string()
            .contains("target relative offset exceeded available data"),
        "unexpected error: {beyond}"
    );

    let past_u64 = adjust_relative_offset(i128::from(u64::MAX), 1, 10, "source")
        .expect_err("an offset past u64 should fail");
    assert!(
        past_u64
            .to_string()
            .contains("source relative offset exceeded u64"),
        "unexpected error: {past_u64}"
    );

    assert_eq!(
        adjust_relative_offset(4, -2, 10, "source").expect("an in-range offset"),
        2
    );
}

#[test]
fn signed_offsets_and_action_headers_reject_unencodable_values() {
    let magnitude =
        encode_signed_offset(i128::MIN).expect_err("the most negative delta has no magnitude");
    assert!(
        magnitude
            .to_string()
            .contains("relative offset magnitude overflowed"),
        "unexpected error: {magnitude}"
    );

    let zero_length =
        encode_action_header(0, 1).expect_err("a zero-length action is not encodable");
    assert!(
        zero_length
            .to_string()
            .contains("cannot encode a zero-length action"),
        "unexpected error: {zero_length}"
    );

    assert_eq!(
        encode_action_header(4, 3).expect("a four-byte TargetCopy header"),
        (3 << 2) | 3
    );
}

#[test]
fn create_input_lengths_are_rejected_before_any_file_is_read() {
    let too_large = bps_create_usize_len(u64::from(u32::MAX), "source")
        .expect_err("a 4 GiB source cannot be indexed");
    assert!(
        too_large
            .to_string()
            .contains("BPS create source file is too large for copy-aware indexing"),
        "unexpected error: {too_large}"
    );
    assert_eq!(
        bps_create_usize_len(16, "target").expect("a small length"),
        16
    );

    let temp = TestDir::new();
    let missing = temp.child("never-opened.bin");
    // `BpsCreateData` is not `Debug`, so the success arm cannot use `expect_err`.
    let Err(combined) = read_bps_create_data(&missing, 0x8000_0000, &missing, 0x8000_0000) else {
        panic!("a combined size past the 32-bit index should fail");
    };
    assert!(
        combined
            .to_string()
            .contains("BPS create files are too large for copy-aware indexing"),
        "unexpected error: {combined}"
    );
}

#[test]
fn create_input_reads_report_a_file_that_changed_size() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    fs::write(&original_path, b"abcd").expect("fixture");
    fs::write(&modified_path, b"abcdef").expect("fixture");

    let Err(target_error) = read_bps_create_data(&original_path, 4, &modified_path, 8) else {
        panic!("a modified file shorter than its declared length should fail");
    };
    assert!(
        target_error
            .to_string()
            .contains("BPS create target size changed during processing"),
        "unexpected error: {target_error}"
    );

    let Err(source_error) = read_bps_create_data(&original_path, 8, &modified_path, 6) else {
        panic!("an original file shorter than its declared length should fail");
    };
    assert!(
        source_error
            .to_string()
            .contains("BPS create source size changed during processing"),
        "unexpected error: {source_error}"
    );

    let Ok(data) = read_bps_create_data(&original_path, 4, &modified_path, 6) else {
        panic!("matching sizes should read both files");
    };
    assert_eq!(data.target(), b"abcdef");
    assert_eq!(data.source(), b"abcd");
}

#[test]
fn match_scoring_declines_target_reads_and_displaced_source_reads() {
    assert!(
        !bps_create_match_is_worth(BpsCreateMode::TargetRead, 8, 0, 0, 0, 0, 0)
            .expect("a target read is never a match")
    );
    assert!(
        !bps_create_match_is_worth(BpsCreateMode::SourceCopy, 0, 0, 0, 0, 0, 0)
            .expect("a zero-length match is never worth it")
    );
    // A SourceRead only pays off at the offset it already sits at.
    assert!(
        !bps_create_match_is_worth(BpsCreateMode::SourceRead, 64, 4, 0, 0, 0, 0)
            .expect("a displaced source read is not encodable")
    );
    assert!(
        bps_create_match_is_worth(BpsCreateMode::SourceRead, 4, 0, 0, 0, 0, 0)
            .expect("an aligned source read is worth it")
    );
}

#[test]
fn match_scoring_thresholds_count_header_offset_and_pending_target_read() {
    // (mode, len, offset, output_offset, pending target-read bytes, expected)
    let cases = [
        // An aligned SourceRead costs one header byte. It is worth it from two bytes, or three
        // after a pending target read.
        (BpsCreateMode::SourceRead, 1, 0, 0, 0, false),
        (BpsCreateMode::SourceRead, 2, 0, 0, 0, true),
        (BpsCreateMode::SourceRead, 2, 0, 0, 1, false),
        (BpsCreateMode::SourceRead, 3, 0, 0, 1, true),
        // A zero-delta copy costs a header and a one-byte offset. It is worth it from three
        // bytes, or four after a pending target read.
        (BpsCreateMode::SourceCopy, 2, 5, 0, 0, false),
        (BpsCreateMode::SourceCopy, 3, 5, 0, 0, true),
        (BpsCreateMode::SourceCopy, 3, 5, 0, 1, false),
        (BpsCreateMode::SourceCopy, 4, 5, 0, 1, true),
        (BpsCreateMode::TargetCopy, 2, 5, 0, 0, false),
        (BpsCreateMode::TargetCopy, 3, 5, 0, 0, true),
        (BpsCreateMode::TargetCopy, 3, 5, 0, 1, false),
        (BpsCreateMode::TargetCopy, 4, 5, 0, 1, true),
        // A delta of 64 encodes as 128, which needs a two-byte offset.
        (BpsCreateMode::SourceCopy, 3, 69, 0, 0, false),
        (BpsCreateMode::SourceCopy, 4, 69, 0, 0, true),
    ];
    for (mode, len, offset, output_offset, pending, expected) in cases {
        // Both relative offsets are 5. Offset 5 is a zero delta, and 69 is a delta of 64.
        let worth = bps_create_match_is_worth(mode, len, offset, output_offset, 5, 5, pending)
            .expect("score");
        assert_eq!(
            worth, expected,
            "{mode:?} len {len} offset {offset} pending {pending}"
        );
    }
}

#[test]
fn varint_lengths_follow_the_bps_encoding_boundaries() {
    // Each extra byte covers 128 times as many values.
    let cases = [
        (0u64, 1usize),
        (127, 1),
        (128, 2),
        (16_511, 2),
        (16_512, 3),
        (2_113_663, 3),
        (2_113_664, 4),
        (u64::MAX, 10),
    ];
    for (value, expected) in cases {
        assert_eq!(bps_varint_len(value), expected, "varint length of {value}");
    }
}

fn matcher_fixture(target: &[u8], source: &[u8]) -> BpsCreateData {
    let mut bytes = target.to_vec();
    bytes.extend_from_slice(source);
    BpsCreateData {
        bytes,
        target_len: target.len(),
        source_len: source.len(),
    }
}

#[test]
fn matcher_accepts_only_written_target_or_source_positions() {
    let temp = TestDir::new();
    let data = matcher_fixture(b"abcdefgh", b"wxyz");
    let context = test_context_with_threads(&temp, 1);
    let mut progress = BpsCreateProgress::new(&context, "BPS", 8);
    let matcher = BpsCombinedSuffixMatcher::new(
        &data,
        BpsSuffixIndexMode::FastReverse,
        &context,
        &mut progress,
    )
    .expect("matcher");

    // Target positions are legal only before the write offset. Joined positions 8 through 11
    // are the source.
    let legal = |position| matcher.is_legal_match_position(position, 3);
    assert!(legal(2), "written target");
    assert!(!legal(3), "the write offset is not written yet");
    assert!(!legal(7), "unwritten target");
    assert!(legal(8), "first source byte");
    assert!(legal(11), "last source byte");
    assert!(!legal(12), "past the source");
}

#[test]
fn matcher_bounds_each_match_by_the_bytes_that_remain() {
    let temp = TestDir::new();
    let data = matcher_fixture(&[b'a'; 8], &[b'a'; 8]);
    let context = test_context_with_threads(&temp, 1);
    let mut progress = BpsCreateProgress::new(&context, "BPS", 8);
    let matcher = BpsCombinedSuffixMatcher::new(
        &data,
        BpsSuffixIndexMode::FastReverse,
        &context,
        &mut progress,
    )
    .expect("matcher");

    // Only two target bytes remain at write offset 6, though the run continues past them.
    assert_eq!(
        matcher.match_at(2, 6),
        BpsCreateMatch {
            mode: BpsCreateMode::TargetCopy,
            offset: 2,
            len: 2
        }
    );
    // The first joined position past the target is source offset 0.
    assert_eq!(
        matcher.match_at(8, 2),
        BpsCreateMatch {
            mode: BpsCreateMode::SourceCopy,
            offset: 0,
            len: 6
        }
    );
    // A source match at the write offset needs no relative offset.
    assert_eq!(
        matcher.match_at(8, 0),
        BpsCreateMatch {
            mode: BpsCreateMode::SourceRead,
            offset: 0,
            len: 8
        }
    );
}

#[test]
fn prefix_scans_stop_at_out_of_range_offsets() {
    assert_eq!(common_prefix_len_limited(b"abcabc", 9, 0, 3), 0);
    assert_eq!(common_prefix_len_limited(b"abcabc", 0, 9, 3), 0);
    assert_eq!(common_prefix_len_limited(b"abcabc", 0, 3, 0), 0);
    assert_eq!(common_prefix_len_limited(b"abcabc", 0, 3, 3), 3);

    assert_eq!(repeated_byte_run_len(b"abc", 9), 0);
    assert_eq!(repeated_byte_run_len(b"aaab", 0), 3);
}

#[test]
fn streaming_apply_seeks_when_the_source_and_output_positions_diverge() {
    let temp = TestDir::new();
    let input_path = temp.child("seek-input.bin");
    let patch_path = temp.child("seek.bps");
    let output_path = temp.child("seek-output.bin");
    fs::write(&input_path, b"abcdefgh").expect("fixture");
    // The SourceCopy jumps the read head forward to offset 4, so the following
    // SourceRead has to seek back to the output offset it reads from.
    fs::write(
        &patch_path,
        build_bps_patch(
            b"abcdefgh",
            b"Zefdef",
            vec![
                TestAction::TargetRead(vec![b'Z']),
                TestAction::SourceCopy {
                    length: 2,
                    relative_offset: 4,
                },
                TestAction::SourceRead(3),
            ],
        ),
    )
    .expect("fixture");

    let report = BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("apply");

    assert!(
        !report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );
    assert_eq!(fs::read(&output_path).expect("output"), b"Zefdef");
}

#[test]
fn create_rejects_inputs_larger_than_the_in_memory_encoder_limit() {
    let temp = TestDir::new();
    let original_path = temp.child("huge-original.bin");
    let modified_path = temp.child("huge-modified.bin");
    let patch_path = temp.child("huge.bps");
    // Sparse files one byte over the in-memory cap: create refuses them on the
    // declared lengths alone, so nothing is ever read.
    let sparse_len = crate::IN_MEMORY_APPLY_LIMIT_BYTES + 1;
    for path in [&original_path, &modified_path] {
        fs::File::create(path)
            .expect("sparse file")
            .set_len(sparse_len)
            .expect("sparse len");
    }

    let error = BpsPatchHandler::new(&BPS)
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: patch_path,
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("inputs over the in-memory cap should fail");
    assert!(
        error
            .to_string()
            .contains("BPS create requires copy-aware in-memory encoding"),
        "unexpected error: {error}"
    );
}

#[test]
fn streaming_apply_uses_four_mebibyte_reads_for_source_reads_and_copies() {
    use std::io::{self, Cursor, Read, Seek, SeekFrom};

    struct ObservedSource {
        bytes: Cursor<Vec<u8>>,
        reads: Vec<usize>,
    }

    impl Read for ObservedSource {
        fn read(&mut self, output: &mut [u8]) -> io::Result<usize> {
            self.reads.push(output.len());
            self.bytes.read(output)
        }
    }

    impl Seek for ObservedSource {
        fn seek(&mut self, position: SeekFrom) -> io::Result<u64> {
            self.bytes.seek(position)
        }
    }

    const EXPECTED_BUFFER_BYTES: usize = 4_194_304;
    assert_eq!(super::APPLY_STREAM_BUFFER_SIZE, EXPECTED_BUFFER_BYTES);
    let temp = TestDir::new();
    let source_bytes: Vec<u8> = (0..EXPECTED_BUFFER_BYTES + 1)
        .map(|index| (index % 251) as u8)
        .collect();
    let mut expected = source_bytes.clone();
    expected.extend_from_slice(&source_bytes[..8]);
    let patch = parse_bps_bytes(&build_bps_patch(
        &source_bytes,
        &expected,
        vec![
            TestAction::SourceRead(source_bytes.len() as u64),
            TestAction::SourceCopy {
                length: 8,
                relative_offset: 0,
            },
        ],
    ))
    .expect("patch");
    let mut source = ObservedSource {
        bytes: Cursor::new(source_bytes),
        reads: Vec::new(),
    };
    let output_path = temp.child("streamed.bin");
    let mut output = fs::File::create(&output_path).expect("output");
    apply_patch_actions(
        &patch,
        &mut source,
        &mut output,
        &test_context_with_threads(&temp, 1),
        "BPS",
    )
    .expect("streaming apply");
    assert_eq!(source.reads, [EXPECTED_BUFFER_BYTES, 1, 8]);
    assert_eq!(fs::read(output_path).expect("output"), expected);
}

#[test]
fn parse_honors_patch_integrity_policy_without_skipping_structure() {
    let temp = TestDir::new();
    let patch_path = temp.child("policy.bps");
    let handler = BpsPatchHandler::new(&BPS);
    let strict = test_context_with_threads(&temp, 1);
    let ignore = test_context_with_threads(&temp, 1)
        .with_patch_checksum_validation(PatchChecksumValidation::Ignore);
    let mut patch = build_bps_patch(
        b"source",
        b"target",
        vec![TestAction::TargetRead(b"target".to_vec())],
    );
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
    fs::write(&patch_path, b"BPS1").expect("truncated fixture");
    let error = handler
        .parse(&patch_path, &ignore)
        .expect_err("Ignore must still reject malformed structure");
    assert!(error.to_string().contains("too small"), "{error}");
}

#[test]
fn a_refused_reservation_is_coded_as_out_of_memory() {
    let error = try_reserve_exact(&mut Vec::<u8>::new(), usize::MAX, "BPS test buffer")
        .expect_err("an impossible reservation must fail");
    assert_eq!(
        error.code(),
        Some(rom_weaver_core::ERROR_CODE_RESOURCE_OUT_OF_MEMORY),
        "{error}"
    );
    assert!(
        error
            .to_string()
            .contains("BPS test buffer allocation failed"),
        "{error}"
    );
}

#[test]
fn common_prefix_scans_stop_at_the_first_differing_byte_in_words_and_tails() {
    let left: Vec<u8> = (1..=21).collect();
    let mut right = left.clone();
    finishes_within_deadline(move || {
        assert_eq!(common_prefix_len(&left, 0, &left, 0), 21);
        right[11] = 0xff;
        assert_eq!(common_prefix_len(&left, 0, &right, 0), 11);
        right[11] = 12;
        right[2] = 0xff;
        assert_eq!(common_prefix_len(&left, 0, &right, 0), 2);
        right[2] = 3;
        right[20] = 0xff;
        assert_eq!(common_prefix_len(&left, 0, &right, 0), 20);
        assert_eq!(common_prefix_len(&[9, 1, 2, 3], 1, &[7, 7, 1, 2, 3], 2), 3);
        assert_eq!(common_prefix_len(&[1, 2], 2, &[1, 2], 0), 0);
        assert_eq!(common_prefix_len(&[1, 2], 0, &[1, 2], 2), 0);

        let periodic: Vec<u8> = (0..24).map(|index| (index % 4) as u8 + 1).collect();
        assert_eq!(common_prefix_len_limited(&periodic, 4, 0, 100), 20);
        assert_eq!(common_prefix_len_limited(&periodic, 0, 4, 18), 18);
        assert_eq!(common_prefix_len_limited(&periodic, 0, 1, 18), 0);
        let mut broken = periodic.clone();
        broken[13] = 0xff;
        assert_eq!(common_prefix_len_limited(&broken, 0, 4, 20), 9);
        assert_eq!(common_prefix_len_limited(&broken, 0, 8, 16), 5);

        let mut run = vec![7u8; 19];
        run.push(8);
        assert_eq!(repeated_byte_run_len(&run, 0), 19);
        assert_eq!(repeated_byte_run_len(&run, 5), 14);
        assert_eq!(repeated_byte_run_len(&run, 19), 1);
        assert_eq!(repeated_byte_run_len(&[3, 3, 3], 0), 3);
    });
}

#[test]
fn suffix_comparison_orders_a_prefix_suffix_before_its_extension() {
    assert_eq!(compare_bps_suffixes(b"abab", 0, 2), Ordering::Greater);
    assert_eq!(compare_bps_suffixes(b"abab", 2, 0), Ordering::Less);
    assert_eq!(compare_bps_suffixes(b"abab", 1, 1), Ordering::Equal);
    assert_eq!(compare_bps_suffixes(b"abcabd", 0, 3), Ordering::Less);
    assert_eq!(compare_bps_suffixes(b"abcabd", 3, 0), Ordering::Greater);
    let long: Vec<u8> = (0..20).map(|index| (index % 5) as u8).collect();
    assert_eq!(compare_bps_suffixes(&long, 0, 5), Ordering::Greater);
    assert_eq!(compare_bps_suffixes(&long, 5, 0), Ordering::Less);
}

#[test]
fn sorted_target_window_stops_shrinking_at_exact_boundaries() {
    // A quarter of the target equal to the source does not shrink the window.
    assert_eq!(initial_bps_sorted_target_len(512, 2048), 2048);
    assert_eq!(initial_bps_sorted_target_len(511, 2048), 512);
    // A window of exactly 1024 bytes is never shrunk.
    assert_eq!(initial_bps_sorted_target_len(0, 1024), 1024);
    assert_eq!(initial_bps_sorted_target_len(0, 1025), 256);
    // A window that already covers the target stays put.
    finishes_within_deadline(|| {
        assert_eq!(next_bps_sorted_target_len(8000, 8192, 8192), None);
        assert_eq!(next_bps_sorted_target_len(7936, 7936, 8192), Some(8192));
    });
}

#[test]
fn parallel_batches_split_on_the_byte_limit_and_always_take_one_plan() {
    finishes_within_deadline(|| {
        let plans: Vec<_> = (0..3)
            .map(|index| BpsWritePlan {
                output_offset: index * 4,
                kind: BpsWritePlanKind::Literal(&[0u8; 4]),
            })
            .collect();
        assert_eq!(bps_parallel_batch_end(&plans, 0, 8), 2);
        assert_eq!(bps_parallel_batch_end(&plans, 2, 8), 3);
        assert_eq!(bps_parallel_batch_end(&plans, 0, 7), 1);
        assert_eq!(bps_parallel_batch_end(&plans, 0, 2), 1);
        assert_eq!(bps_parallel_batch_end(&plans, 1, 2), 2);
        assert_eq!(bps_parallel_batch_end(&plans, 3, 8), 3);
    });
}

#[test]
fn ordered_writes_track_the_cumulative_output_position() {
    let temp = TestDir::new();
    let output_path = temp.child("ordered.bin");
    fs::write(&output_path, [0u8; 16]).expect("fixture");
    let context = test_context_with_threads(&temp, 1);
    let mut progress = BpsApplyProgress::new(&context, "BPS", 16);
    let mut output = open_output(&output_path);
    output.seek(SeekFrom::Start(5)).expect("seek");

    let mut writer = BufWriter::new(&mut output);
    let mut current_pos = 5;
    apply_prepared_bps_writes(
        &mut writer,
        &[
            PreparedBpsWrite {
                output_offset: 5,
                data: std::borrow::Cow::Borrowed(b"abc"),
            },
            PreparedBpsWrite {
                output_offset: 8,
                data: std::borrow::Cow::Borrowed(b"de"),
            },
        ],
        &mut current_pos,
        &mut progress,
    )
    .expect("ordered writes");
    writer.flush().expect("flush");
    drop(writer);
    drop(output);

    assert_eq!(current_pos, 10);
    assert_eq!(
        fs::read(&output_path).expect("output"),
        b"\0\0\0\0\0abcde\0\0\0\0\0\0"
    );
}

#[test]
fn streaming_source_copies_seek_when_the_next_copy_is_not_contiguous() {
    let temp = TestDir::new();
    let source = b"abcdefghij".to_vec();
    let target = b"abdegh".to_vec();
    let patch = parse_bps_bytes(&build_bps_patch(
        &source,
        &target,
        vec![
            TestAction::SourceRead(2),
            TestAction::SourceCopy {
                length: 2,
                relative_offset: 3,
            },
            TestAction::SourceCopy {
                length: 2,
                relative_offset: 1,
            },
        ],
    ))
    .expect("parse");
    let output_path = temp.child("streaming.bin");
    let mut output = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(true)
        .open(&output_path)
        .expect("output");
    let context = test_context_with_threads(&temp, 1);
    finishes_within_deadline(move || {
        apply_patch_actions(
            &patch,
            &mut std::io::Cursor::new(source),
            &mut output,
            &context,
            "BPS",
        )
        .expect("apply");
    });
    assert_eq!(fs::read(output_path).expect("output"), target);
}

#[test]
fn in_memory_apply_tracks_source_and_target_copy_offsets() {
    let temp = TestDir::new();
    let source = b"abcdefghij".to_vec();
    let target = b"degh".to_vec();
    let patch = parse_bps_bytes(&build_bps_patch(
        &source,
        &target,
        vec![
            TestAction::SourceCopy {
                length: 2,
                relative_offset: 3,
            },
            TestAction::SourceCopy {
                length: 2,
                relative_offset: 1,
            },
        ],
    ))
    .expect("parse");
    let context = test_context_with_threads(&temp, 1);
    let output = finishes_within_deadline(move || {
        let mut output = vec![0u8; target.len()];
        apply_patch_actions_in_memory(&patch, &source, &mut output, &context, "BPS")
            .expect("apply");
        output
    });
    assert_eq!(output, b"degh");

    let target = b"abcbcbcbc".to_vec();
    let patch = parse_bps_bytes(&build_bps_patch(
        b"",
        &target,
        vec![
            TestAction::TargetRead(b"abc".to_vec()),
            TestAction::TargetCopy {
                length: 6,
                relative_offset: 1,
            },
        ],
    ))
    .expect("parse");
    let context = test_context_with_threads(&temp, 1);
    let output = finishes_within_deadline(move || {
        let mut output = vec![0u8; target.len()];
        apply_patch_actions_in_memory(&patch, b"", &mut output, &context, "BPS").expect("apply");
        output
    });
    assert_eq!(output, b"abcbcbcbc");
}

#[test]
fn parallel_writes_zero_fill_the_source_range_past_the_declared_source_length() {
    let temp = TestDir::new();
    let input = temp.child("input.bin");
    fs::write(&input, b"ABCDEFGH").expect("fixture");
    let output_path = temp.child("output.bin");
    fs::write(&output_path, [0u8; 8]).expect("fixture");
    let context = test_context_with_threads(&temp, 2);
    let (_, pool) = context
        .build_pool(ThreadCapability::parallel(None))
        .expect("pool");
    let source = std::sync::Arc::new(
        SharedBlockCacheReader::open(&input, 1024, 4).expect("shared source reader"),
    );
    let data = b"xy";
    let prepared = PreparedBpsWrites {
        plans: vec![
            BpsWritePlan {
                output_offset: 0,
                kind: BpsWritePlanKind::SourceRange {
                    source_offset: 2,
                    len: 6,
                },
            },
            BpsWritePlan {
                output_offset: 6,
                kind: BpsWritePlanKind::Literal(data),
            },
        ],
        source,
        source_len: 4,
        pool,
    };
    let mut output = open_output(&output_path);
    finishes_within_deadline(move || {
        let mut progress = BpsApplyProgress::new(&context, "BPS", 8);
        apply_parallel_bps_writes(&mut output, prepared, &context, &mut progress)
            .expect("parallel writes");
    });
    assert_eq!(fs::read(output_path).expect("output"), b"CD\0\0\0\0xy");
}

#[test]
fn parallel_apply_reports_progress_for_every_literal_chunk() {
    const MIB: usize = 1024 * 1024;
    let temp = TestDir::new();
    let input = temp.child("input.bin");
    let patch = temp.child("update.bps");
    let output = temp.child("output.bin");
    let literal = vec![0x5a; 8 * MIB + 1];
    fs::write(&input, b"A").expect("fixture");
    fs::write(
        &patch,
        build_bps_patch(
            b"A",
            &literal,
            vec![TestAction::TargetRead(literal.clone())],
        ),
    )
    .expect("fixture");
    let sink = Arc::new(RecordingProgressSink::default());
    let context = OperationContext::new(
        ThreadBudget::Fixed(2),
        temp.child("progress-temp"),
        sink.clone(),
        CancellationToken::new(),
    )
    .with_patch_apply_in_memory_limit(0);

    BpsPatchHandler::new(&BPS)
        .apply(
            &PatchApplyRequest {
                input,
                patches: vec![patch],
                output: output.clone(),
            },
            &context,
        )
        .expect("apply");

    assert_eq!(fs::read(output).expect("output"), literal);
    // Only the chunked parallel writer reports each 4 MiB literal chunk separately.
    let percents: Vec<_> = sink.snapshot().iter().map(|event| event.percent).collect();
    assert_eq!(percents, [Some(49.0), Some(99.0), Some(100.0)]);
}

fn created_bps_bytes(source: &[u8], target: &[u8]) -> Vec<u8> {
    let temp = TestDir::new();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    let patch = temp.child("update.bps");
    fs::write(&original, source).expect("fixture");
    fs::write(&modified, target).expect("fixture");
    BpsPatchHandler::new(&BPS)
        .create(
            &PatchCreateRequest {
                original,
                modified,
                output: patch.clone(),
                format: "BPS".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");
    fs::read(patch).expect("patch")
}

#[test]
fn create_prefers_a_source_read_over_an_equally_long_source_copy() {
    // Both "abcd" copies tie at four bytes; the in-place source read is the cheaper action.
    assert_eq!(
        created_bps_bytes(b"abcdZabcdY", b"abcdX"),
        build_bps_patch(
            b"abcdZabcdY",
            b"abcdX",
            vec![
                TestAction::SourceRead(4),
                TestAction::TargetRead(b"X".to_vec()),
            ],
        )
    );
}

#[test]
fn create_run_length_copy_beats_a_shorter_source_read() {
    let source = [&[b'Z'; 8][..], b"q"].concat();
    assert_eq!(
        created_bps_bytes(&source, &[b'Z'; 16]),
        build_bps_patch(
            &source,
            &[b'Z'; 16],
            vec![
                TestAction::TargetRead(b"Z".to_vec()),
                TestAction::TargetCopy {
                    length: 15,
                    relative_offset: 0,
                },
            ],
        )
    );
}

#[test]
fn create_keeps_a_source_read_that_ties_the_run_length_copy() {
    let source = [&[b'Z'; 7][..], b"q"].concat();
    assert_eq!(
        created_bps_bytes(&source, &[b'Z'; 8]),
        build_bps_patch(
            &source,
            &[b'Z'; 8],
            vec![
                TestAction::SourceRead(7),
                TestAction::TargetRead(b"Z".to_vec()),
            ],
        )
    );
}

#[test]
fn create_uses_run_length_copies_only_for_runs_longer_than_four_bytes() {
    assert_eq!(
        created_bps_bytes(b"", b"ZZZZ"),
        build_bps_patch(b"", b"ZZZZ", vec![TestAction::TargetRead(b"ZZZZ".to_vec())])
    );
    assert_eq!(
        created_bps_bytes(b"", b"xyZZpq"),
        build_bps_patch(
            b"",
            b"xyZZpq",
            vec![TestAction::TargetRead(b"xyZZpq".to_vec())]
        )
    );
    assert_eq!(
        created_bps_bytes(b"", b"ZZZZZ"),
        build_bps_patch(
            b"",
            b"ZZZZZ",
            vec![
                TestAction::TargetRead(b"Z".to_vec()),
                TestAction::TargetCopy {
                    length: 4,
                    relative_offset: 0,
                },
            ],
        )
    );
}

#[test]
fn create_drops_a_copy_that_costs_more_than_the_pending_literal_it_splits() {
    assert_eq!(
        created_bps_bytes(b"", b"abcXabc"),
        build_bps_patch(
            b"",
            b"abcXabc",
            vec![TestAction::TargetRead(b"abcXabc".to_vec())]
        )
    );
}

fn matcher_progress<'a>(context: &'a OperationContext, target_len: usize) -> BpsCreateProgress<'a> {
    BpsCreateProgress::new(context, "BPS", target_len as u64)
}

#[test]
fn matcher_reindexes_only_when_the_write_offset_nears_the_window_end() {
    let temp = TestDir::new();
    let data = matcher_fixture(&patterned_tail(8192), &patterned_tail(64));
    let context = test_context_with_threads(&temp, 1);
    let mut progress = matcher_progress(&context, 8192);
    let mut matcher = BpsCombinedSuffixMatcher::new(
        &data,
        BpsSuffixIndexMode::FastReverse,
        &context,
        &mut progress,
    )
    .expect("matcher");
    assert_eq!(matcher.sorted_target_len, 512);

    matcher
        .ensure_indexed(255, &context, &mut progress)
        .expect("ensure");
    assert_eq!(matcher.sorted_target_len, 512);
    matcher
        .ensure_indexed(256, &context, &mut progress)
        .expect("ensure");
    assert_eq!(matcher.sorted_target_len, 2051);
    matcher
        .ensure_indexed(1794, &context, &mut progress)
        .expect("ensure");
    assert_eq!(matcher.sorted_target_len, 2051);
    matcher
        .ensure_indexed(1795, &context, &mut progress)
        .expect("ensure");
    assert_eq!(matcher.sorted_target_len, 8192);
    matcher
        .ensure_indexed(8000, &context, &mut progress)
        .expect("ensure");
    assert_eq!(matcher.sorted_target_len, 8192);
}

// Joined "banana": sorted suffix positions are [6, 5, 3, 1, 0, 4, 2], with the empty
// suffix first, so the ranks of positions 0 to 5 are [4, 3, 6, 2, 5, 1].
#[test]
fn matcher_ranks_each_suffix_in_both_index_modes() {
    let temp = TestDir::new();
    let data = matcher_fixture(b"ban", b"ana");
    let context = test_context_with_threads(&temp, 1);
    let mut progress = matcher_progress(&context, 3);
    for mode in [
        BpsSuffixIndexMode::FastReverse,
        BpsSuffixIndexMode::LowMemory,
    ] {
        let matcher =
            BpsCombinedSuffixMatcher::new(&data, mode, &context, &mut progress).expect("matcher");
        let ranks: Vec<usize> = (0..6)
            .map(|offset| matcher.rank_for_output_offset(offset).expect("rank"))
            .collect();
        assert_eq!(ranks, [4, 3, 6, 2, 5, 1], "{mode:?}");
    }
}

#[test]
fn low_memory_rank_lookup_fails_when_the_suffix_is_missing() {
    let temp = TestDir::new();
    let data = matcher_fixture(b"ban", b"ana");
    let context = test_context_with_threads(&temp, 1);
    let message = finishes_within_deadline(move || {
        let mut progress = matcher_progress(&context, 3);
        let mut matcher = BpsCombinedSuffixMatcher::new(
            &data,
            BpsSuffixIndexMode::LowMemory,
            &context,
            &mut progress,
        )
        .expect("matcher");
        matcher.sorted.retain(|&position| position != 2);
        matcher
            .find_suffix_rank(2)
            .expect_err("a missing suffix should fail")
            .to_string()
    });
    assert!(
        message.contains("lower-memory suffix lookup lost the current target suffix"),
        "{message}"
    );
}

#[test]
fn matcher_neighbour_search_skips_positions_that_are_not_written_yet() {
    let temp = TestDir::new();
    let context = test_context_with_threads(&temp, 1);
    finishes_within_deadline(move || {
        let data = matcher_fixture(b"ban", b"ana");
        let mut progress = matcher_progress(&context, 3);
        let matcher = BpsCombinedSuffixMatcher::new(
            &data,
            BpsSuffixIndexMode::FastReverse,
            &context,
            &mut progress,
        )
        .expect("matcher");
        // Sorted positions are [6, 5, 3, 1, 0, 4, 2]; at offset 0 only 3 to 5 are legal.
        assert_eq!(matcher.nearest_legal(4, -1, 0), Some(3));
        assert_eq!(matcher.nearest_legal(3, 1, 0), Some(4));
        assert_eq!(matcher.nearest_legal(3, -1, 0), Some(3));
        assert_eq!(matcher.nearest_legal(5, -1, 0), Some(3));
        assert_eq!(matcher.nearest_legal(6, 1, 0), None);
        assert_eq!(matcher.nearest_legal(1, -1, 0), None);
        assert_eq!(matcher.nearest_legal(2, 1, 1), Some(0));
        // The search starts beside the rank, even when the rank itself is legal.
        assert_eq!(matcher.nearest_legal(4, 1, 1), Some(4));
        assert_eq!(matcher.nearest_legal(4, -1, 2), Some(1));
        assert_eq!(matcher.nearest_legal(5, -1, 2), Some(0));
    });
}

#[test]
fn matcher_prefers_the_previous_neighbour_when_both_tie() {
    let temp = TestDir::new();
    let data = matcher_fixture(b"abcdM", b"abcdAabcdZ");
    let context = test_context_with_threads(&temp, 1);
    let mut progress = matcher_progress(&context, 5);
    let matcher = BpsCombinedSuffixMatcher::new(
        &data,
        BpsSuffixIndexMode::FastReverse,
        &context,
        &mut progress,
    )
    .expect("matcher");
    assert_eq!(
        matcher.find(0).expect("candidate"),
        BpsCreateMatch {
            mode: BpsCreateMode::SourceRead,
            offset: 0,
            len: 4
        }
    );
}

#[test]
fn low_memory_rank_lookup_matches_the_reverse_index_for_every_suffix() {
    let temp = TestDir::new();
    let target = b"abcabcZZabcabcYYYYabcabc".to_vec();
    let source = b"----abcabc----YYYYabcabc".to_vec();
    let data = matcher_fixture(&target, &source);
    let context = test_context_with_threads(&temp, 1);
    finishes_within_deadline(move || {
        let mut progress = matcher_progress(&context, target.len());
        let fast = BpsCombinedSuffixMatcher::new(
            &data,
            BpsSuffixIndexMode::FastReverse,
            &context,
            &mut progress,
        )
        .expect("fast matcher");
        let low = BpsCombinedSuffixMatcher::new(
            &data,
            BpsSuffixIndexMode::LowMemory,
            &context,
            &mut progress,
        )
        .expect("low-memory matcher");
        for offset in 0..target.len() + source.len() {
            assert_eq!(
                low.find_suffix_rank(offset).expect("low rank"),
                fast.rank_for_output_offset(offset).expect("fast rank"),
                "rank mismatch at {offset}"
            );
        }
    });
}

#[test]
fn target_copies_report_progress_once_per_copy_chunk() {
    // 100 000 repeated bytes tile in 32 KiB chunks; a 40 000-byte period copies in 32 KiB chunks.
    let cases: [(Vec<u8>, Vec<TestAction>, Vec<f32>); 2] = [
        (
            vec![b'Z'; 100_000],
            vec![
                TestAction::TargetRead(b"Z".to_vec()),
                TestAction::TargetCopy {
                    length: 99_999,
                    relative_offset: 0,
                },
            ],
            vec![32.0, 65.0, 98.0, 100.0],
        ),
        (
            [patterned_tail(40_000), patterned_tail(40_000)].concat(),
            vec![
                TestAction::TargetRead(patterned_tail(40_000)),
                TestAction::TargetCopy {
                    length: 40_000,
                    relative_offset: 0,
                },
            ],
            vec![50.0, 90.0, 100.0],
        ),
    ];
    for (index, (target, actions, expected)) in cases.into_iter().enumerate() {
        let temp = TestDir::new();
        let input = temp.child("input.bin");
        let patch = temp.child("update.bps");
        let output = temp.child("output.bin");
        fs::write(&input, b"").expect("fixture");
        fs::write(&patch, build_bps_patch(b"", &target, actions)).expect("fixture");
        let sink = Arc::new(RecordingProgressSink::default());
        let context = OperationContext::new(
            ThreadBudget::Fixed(1),
            temp.child("progress-temp"),
            sink.clone(),
            CancellationToken::new(),
        )
        .with_patch_apply_in_memory_limit(0);

        BpsPatchHandler::new(&BPS)
            .apply(
                &PatchApplyRequest {
                    input,
                    patches: vec![patch],
                    output: output.clone(),
                },
                &context,
            )
            .expect("apply");

        assert_eq!(fs::read(output).expect("output"), target);
        let percents: Vec<_> = sink
            .snapshot()
            .iter()
            .filter_map(|event| event.percent)
            .collect();
        assert_eq!(percents, expected, "case {index}");
    }
}

#[test]
fn streaming_source_copy_longer_than_the_buffer_copies_only_the_remainder_last() {
    let temp = TestDir::new();
    let output_path = temp.child("long-copy.bin");
    let context = test_context_with_threads(&temp, 1);
    let length = super::APPLY_STREAM_BUFFER_SIZE + 10;
    let source_bytes: Vec<u8> = (0..length).map(|index| (index % 251) as u8).collect();
    let patch = parsed_patch(
        length as u64,
        length as u64,
        vec![BpsAction::SourceCopy {
            length: length as u64,
            relative_offset: 0,
        }],
    );
    let mut source = std::io::Cursor::new(source_bytes.clone());
    fs::write(&output_path, []).expect("fixture");
    let mut output = open_output(&output_path);

    apply_patch_actions(&patch, &mut source, &mut output, &context, "BPS")
        .expect("a copy across two buffers applies");

    assert_eq!(fs::read(output_path).expect("output"), source_bytes);
}

#[test]
fn suffixes_sort_in_byte_order_with_the_empty_one_first() {
    let pseudo_random: Vec<u8> = (0..5000_u32)
        .map(|index| (index.wrapping_mul(2_654_435_761) >> 27) as u8)
        .collect();
    for bytes in [
        &b""[..],
        b"a",
        b"banana",
        &[0xFF; 300],
        &[0, 0xFF, 0, 0xFF, 0x80, 0x7F, 0],
        &pseudo_random,
    ] {
        let mut expected: Vec<u32> = (0..=bytes.len() as u32).collect();
        expected.sort_by_key(|start| &bytes[*start as usize..]);
        assert_eq!(sort_bps_suffixes(bytes).expect("sort"), expected);
    }
}
