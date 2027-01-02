use super::*;
use std::{
    fs,
    io::Cursor,
    path::{Path, PathBuf},
    process,
    sync::Arc,
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

use crate::test_support::{finishes_within_deadline, test_context_with_sink};
use oxidelta::compress::secondary::SecondaryCompression;
use rom_weaver_core::{NoopProgressSink, PatchChecksumValidation, ThreadBudget};

static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Clone)]
struct TestWindow {
    win_indicator: u8,
    source_segment_size: Option<u64>,
    source_segment_position: Option<u64>,
    target_window_size: u64,
    checksum: Option<u32>,
    data: Vec<u8>,
    inst: Vec<u8>,
    addr: Vec<u8>,
}

#[derive(Default)]
struct TestPatch {
    version: u8,
    header_flags: u8,
    secondary_id: Option<u8>,
    code_table_near: Option<u8>,
    code_table_same: Option<u8>,
    code_table_data: Vec<u8>,
    app_header: Vec<u8>,
    windows: Vec<TestWindow>,
}

#[test]
fn apply_memory_budget_covers_parsed_window_storage_and_application_header() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_APP_HEADER,
        app_header: vec![b'h'; 256 * 1024],
        windows: vec![
            TestWindow {
                win_indicator: 0,
                source_segment_size: None,
                source_segment_position: None,
                target_window_size: 1,
                checksum: None,
                data: vec![7],
                inst: vec![2],
                addr: vec![],
            };
            33
        ],
        ..Default::default()
    });
    let parsed = parse_patch(&mut Cursor::new(&patch_bytes)).expect("parse patch");
    assert_eq!(
        apply_patch_bytes(b"", &patch_bytes).expect("apply"),
        vec![7; 33]
    );
    let retained = std::mem::size_of_val(&parsed)
        + parsed.windows.capacity() * std::mem::size_of::<WindowIndex>()
        + parsed
            .app_header
            .as_ref()
            .expect("application header")
            .capacity();
    assert!(parsed.apply_memory_bytes() >= retained as u64);
}

#[test]
fn decode_memory_budget_covers_source_target_raw_sections_and_secondary_models() {
    let source = vec![0x33; 256 * 1024];
    let target: Vec<_> = (0..256 * 1024).map(|index| (index % 251) as u8).collect();
    let mut inst = vec![1];
    encode_varint(&mut inst, target.len() as u64);
    let fgk_model =
        511 * std::mem::size_of::<FgkNode>() + 1022 * std::mem::size_of::<FgkBlock>() + 256;
    let input_buffers = 2 * std::io::BufReader::new(Cursor::new(&[])).capacity();
    for secondary in [
        None,
        Some(XDELTA_DJW_SECONDARY_ID),
        Some(XDELTA_FGK_SECONDARY_ID),
        Some(XDELTA_LZMA_SECONDARY_ID),
    ] {
        let bytes = build_patch(TestPatch {
            header_flags: if secondary.is_some() {
                HDR_SECONDARY
            } else {
                0
            },
            secondary_id: secondary,
            windows: vec![TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(source.len() as u64),
                source_segment_position: Some(0),
                target_window_size: target.len() as u64,
                checksum: None,
                data: target.clone(),
                inst: inst.clone(),
                addr: vec![],
            }],
            ..Default::default()
        });
        let parsed = parse_patch(&mut Cursor::new(&bytes)).expect("parse uncompressed window");
        assert_eq!(
            apply_patch_bytes(&source, &bytes).expect("apply raw sections"),
            target
        );
        let allocated = source.len() + target.len() + target.len() + inst.len() + input_buffers;
        let estimate = parsed.windows[0].decode_memory_bytes(secondary);
        assert!(
            estimate >= allocated as u64,
            "source, target, raw sections and readers must remain charged"
        );
        assert!(
            estimate <= (allocated + 2 * fgk_model) as u64,
            "uncompressed sections have no unbounded secondary dictionary"
        );
    }
    for len in [32, 256 * 1024] {
        let target = vec![b'A'; len];
        let inst = vec![2; len];
        let mut packed = Vec::new();
        encode_varint_raw(&mut packed, target.len() as u64);
        packed.extend_from_slice(&xdelta_fgk_compress(&target).expect("compress FGK"));
        let bytes = build_secondary_data_add_windows_patch(
            XDELTA_FGK_SECONDARY_ID,
            vec![(target.len() as u64, packed.clone(), inst.clone())],
        );
        let parsed = parse_patch(&mut Cursor::new(&bytes)).expect("parse FGK window");
        assert_eq!(apply_patch_bytes(b"", &bytes).expect("apply FGK"), target);
        // FGK (Faller-Gallager-Knuth adaptive Huffman) owns 511 nodes, 1022 blocks and 256 coded bits for its byte alphabet.
        let allocated =
            target.len() * 2 + packed.len() + inst.len() * 2 + fgk_model + input_buffers;
        let estimate = parsed.windows[0].decode_memory_bytes(Some(XDELTA_FGK_SECONDARY_ID));
        assert!(estimate >= allocated as u64);
        // Compressed byte symbols cost at least one input bit; raw instructions stay raw.
        let expanded_sections = packed.len() * 8 + inst.len();
        let bounded = target.len()
            + packed.len()
            + inst.len()
            + 2 * expanded_sections
            + input_buffers
            + 2 * fgk_model;
        assert!(
            estimate <= bounded as u64,
            "only flagged sections need packed-bit expansion"
        );
    }
}

#[test]
fn parse_and_apply_basic_source_patch() {
    let input = b"hello old world";
    let expected = b"hello new world";
    let patch_bytes = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE,
            source_segment_size: Some(input.len() as u64),
            source_segment_position: Some(0),
            target_window_size: expected.len() as u64,
            checksum: None,
            data: b"new".to_vec(),
            inst: vec![22, 4, 22],
            addr: encode_all_varints(&[0, 9]),
        }],
        ..Default::default()
    });

    let mut reader = Cursor::new(&patch_bytes);
    let parsed = parse_patch(&mut reader).expect("parse patch");
    assert_eq!(parsed.windows.len(), 1);

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let capabilities = handler.capabilities();
    assert!(capabilities.threaded_diff);
    assert!(capabilities.threaded_output);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path.clone(),
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("apply patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn cancelled_apply_does_not_create_output_or_temp_windows() {
    let input = b"hello old world";
    let patch_bytes = build_patch(TestPatch {
        windows: vec![
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(input.len() as u64),
                source_segment_position: Some(0),
                target_window_size: 15,
                checksum: None,
                data: b"new".to_vec(),
                inst: vec![22, 4, 22],
                addr: encode_all_varints(&[0, 9]),
            };
            2
        ],
        ..Default::default()
    });
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");
    let context = test_context_with_threads(2);
    context.cancel().cancel();

    let error = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &context,
        )
        .expect_err("cancelled VCDIFF must not write output or temp windows");
    assert!(matches!(error, RomWeaverError::Cancelled));
    assert!(!output_path.exists());
    assert!(!context.temp_paths().root().exists());
}

fn two_window_patch(second_checksum: Option<u32>) -> Vec<u8> {
    let input_len = b"hello old world".len() as u64;
    let window =
        |target_window_size, checksum: Option<u32>, inst: Vec<u8>, addr: Vec<u64>| TestWindow {
            win_indicator: if checksum.is_some() {
                WIN_SOURCE | WIN_CHECKSUM
            } else {
                WIN_SOURCE
            },
            source_segment_size: Some(input_len),
            source_segment_position: Some(0),
            target_window_size,
            checksum,
            data: Vec::new(),
            inst,
            addr: encode_all_varints(&addr),
        };
    build_patch(TestPatch {
        windows: vec![
            window(6, None, vec![22], vec![0]),
            window(6, second_checksum, vec![22], vec![0]),
        ],
        ..Default::default()
    })
}

#[test]
fn parallel_apply_streams_windows_without_temp_files() {
    let input = b"hello old world";
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, two_window_patch(None)).expect("write patch");
    let context = test_context_with_threads(2);

    let report = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &context,
        )
        .expect("apply patch");
    assert!(report.thread_execution.expect("execution").used_parallelism);
    assert_eq!(fs::read(output_path).expect("read output"), b"hello hello ");
    assert!(!context.temp_paths().root().exists());
}

#[test]
fn failed_parallel_apply_leaves_no_output_or_temp_files() {
    let input = b"hello old world";
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, two_window_patch(Some(0xDEAD_BEEF))).expect("write patch");
    let context = test_context_with_threads(2);

    let error = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &context,
        )
        .expect_err("second window checksum must fail");
    assert!(format!("{error}").contains("checksum mismatch"));
    assert!(!output_path.exists());
    assert!(!context.temp_paths().root().exists());
}

#[test]
fn apply_names_truncated_patch_file() {
    let patch_bytes = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE,
            source_segment_size: Some(15),
            source_segment_position: Some(0),
            target_window_size: 15,
            checksum: None,
            data: b"new".to_vec(),
            inst: vec![22, 4, 22],
            addr: encode_all_varints(&[0, 9]),
        }],
        ..Default::default()
    });
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("cut.xdelta");
    fs::write(&input_path, b"hello old world").expect("write input");
    fs::write(&patch_path, &patch_bytes[..9]).expect("write patch");

    let error = VcdiffPatchHandler::new(&crate::xdelta::XDELTA)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: temp.join("output.bin"),
            },
            &test_context(),
        )
        .expect_err("truncated patch must fail");
    let message = error.to_string();
    assert!(
        message.contains("truncated or corrupt") && message.contains("cut.xdelta"),
        "unexpected error: {message}"
    );
}

#[cfg(unix)]
#[test]
fn apply_keeps_non_eof_read_errors_instead_of_reporting_truncation() {
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("dir.xdelta");
    fs::write(&input_path, b"hello old world").expect("write input");
    fs::create_dir(&patch_path).expect("create directory patch");

    let error = VcdiffPatchHandler::new(&crate::xdelta::XDELTA)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: temp.join("output.bin"),
            },
            &test_context(),
        )
        .expect_err("a directory is not a readable patch");
    assert!(
        matches!(&error, RomWeaverError::Io(io_error) if io_error.kind() != std::io::ErrorKind::UnexpectedEof),
        "unexpected error: {error}"
    );
}

#[test]
fn apply_supports_overlapping_target_copy() {
    let patch_bytes = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: 0,
            source_segment_size: None,
            source_segment_position: None,
            target_window_size: 9,
            checksum: None,
            data: b"abc".to_vec(),
            inst: vec![4, 22],
            addr: encode_all_varints(&[0]),
        }],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, b"unused").expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("apply patch");

    assert_eq!(fs::read(output_path).expect("read output"), b"abcabcabc");
}

#[test]
fn parse_supports_xdelta_app_header_and_checksum() {
    let input = b"abcabcabcabc";
    let expected = b"abcabcZZabcabc";
    let checksum = adler32(expected);
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_APP_HEADER,
        app_header: b"xdelta-test".to_vec(),
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE | WIN_CHECKSUM,
            source_segment_size: Some(input.len() as u64),
            source_segment_position: Some(0),
            target_window_size: expected.len() as u64,
            checksum: Some(checksum),
            data: b"ZZ".to_vec(),
            inst: vec![22, 3, 22],
            addr: encode_all_varints(&[0, 6]),
        }],
        ..Default::default()
    });

    let mut reader = Cursor::new(&patch_bytes);
    let parsed = parse_patch(&mut reader).expect("parse patch");
    assert_eq!(parsed.windows.len(), 1);
    assert_eq!(parsed.windows[0].checksum, Some(checksum));
    assert_eq!(
        parsed.app_header.as_deref(),
        Some(b"xdelta-test".as_slice())
    );

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let report = handler
        .parse(&patch_path, &test_context())
        .expect("probe patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);

    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("apply patch");
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn parse_reports_source_requirements_without_adler_values() {
    let patch_bytes = build_patch(TestPatch {
        windows: vec![
            TestWindow {
                win_indicator: WIN_SOURCE | WIN_CHECKSUM,
                source_segment_size: Some(4),
                source_segment_position: Some(2),
                target_window_size: 4,
                checksum: Some(0x1234_5678),
                data: b"data".to_vec(),
                inst: vec![7],
                addr: Vec::new(),
            },
            TestWindow {
                win_indicator: WIN_TARGET,
                source_segment_size: Some(1),
                source_segment_position: Some(0),
                target_window_size: 1,
                checksum: None,
                data: b"!".to_vec(),
                inst: vec![4],
                addr: Vec::new(),
            },
        ],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let patch_path = temp.join("probe.xdelta");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let report = handler
        .parse(&patch_path, &test_context())
        .expect("probe patch");
    let details = report.details.expect("details");
    let patch = &details["patch"];

    assert_eq!(patch["format"], "xdelta");
    assert_eq!(patch["minimum_source_size"], 6);
    assert_eq!(patch["target_size"], 5);
    assert_eq!(patch["record_count"], 2);
    assert_eq!(patch["source_window_count"], 1);
    assert_eq!(patch["target_window_count"], 1);
    assert_eq!(patch["window_checksum_count"], 1);
    assert!(patch.get("window_adler32").is_none());
    assert!(patch.get("window_adler32_checksums").is_none());
}

#[test]
fn apply_supports_vcd_target_windows_with_thread_fallback() {
    let input = b"unused";
    let expected = b"abcdef";
    let patch_bytes = build_patch(TestPatch {
        windows: vec![
            TestWindow {
                win_indicator: 0,
                source_segment_size: None,
                source_segment_position: None,
                target_window_size: 3,
                checksum: None,
                data: b"abc".to_vec(),
                inst: vec![4],
                addr: Vec::new(),
            },
            TestWindow {
                win_indicator: WIN_TARGET,
                source_segment_size: Some(3),
                source_segment_position: Some(0),
                target_window_size: 3,
                checksum: None,
                data: b"def".to_vec(),
                inst: vec![4],
                addr: Vec::new(),
            },
        ],
        ..Default::default()
    });

    let parsed = parse_patch(&mut Cursor::new(&patch_bytes)).expect("parse target windows");
    assert_eq!(parsed.windows.len(), 2);
    assert!(matches!(
        parsed.windows[1].source_kind,
        Some(WindowSourceKind::Target)
    ));

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(8),
        )
        .expect("apply target-window patch");
    let execution = report.thread_execution.expect("thread execution");
    assert!(!execution.used_parallelism);
    assert_eq!(execution.effective_threads, 1);
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn parse_supports_secondary_fixture() {
    let patch =
        fs::read(fixture_path("secondary-djw.xdelta")).expect("read secondary patch fixture");

    let parsed = parse_patch(&mut Cursor::new(patch)).expect("parse secondary patch");
    assert!(parsed.secondary_compressor_id.is_some());
    assert_eq!(parsed.windows.len(), 1);
    assert!(
        parsed
            .windows
            .iter()
            .any(|window| window.delta_indicator != 0)
    );
}

#[test]
fn parse_accepts_custom_code_table_headers() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_CODE_TABLE,
        code_table_near: Some(4),
        code_table_same: Some(3),
        code_table_data: vec![0x00],
        ..Default::default()
    });

    let parsed = parse_patch(&mut Cursor::new(&patch_bytes)).expect("parse custom code table");
    assert!(parsed.windows.is_empty());
    let code_table = parsed
        .custom_code_table
        .as_ref()
        .expect("custom code table metadata");
    assert_eq!(code_table.near_size, 4);
    assert_eq!(code_table.same_size, 3);
    assert_eq!(code_table.data_len, 1);

    let temp = create_temp_dir();
    let patch_path = temp.join("custom-table.vcdiff");
    fs::write(&patch_path, &patch_bytes).expect("write patch");
    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let report = handler
        .parse(&patch_path, &test_context())
        .expect("parse report");
    assert!(report.label.contains("custom code table declared"));
}

#[test]
fn parse_rejects_custom_code_table_header_without_table_data() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_CODE_TABLE,
        code_table_near: Some(4),
        code_table_same: Some(3),
        code_table_data: Vec::new(),
        ..Default::default()
    });

    let error = parse_patch(&mut Cursor::new(&patch_bytes))
        .expect_err("custom code table without payload should fail");
    assert!(format!("{error}").contains("invalid custom code table size"));
}

#[test]
fn apply_rejects_custom_code_table_headers() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_CODE_TABLE,
        code_table_near: Some(4),
        code_table_same: Some(3),
        code_table_data: vec![0x00],
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE,
            source_segment_size: Some(4),
            source_segment_position: Some(0),
            target_window_size: 4,
            checksum: None,
            data: Vec::new(),
            inst: vec![22],
            addr: encode_all_varints(&[0]),
        }],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, b"abcd").expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context(),
        )
        .expect_err("custom code table should be rejected");
    assert!(format!("{error}").contains("does not support custom code tables"));
}

#[test]
fn apply_fails_on_checksum_mismatch() {
    let input = b"abcabcabcabc";
    let patch_bytes = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE | WIN_CHECKSUM,
            source_segment_size: Some(input.len() as u64),
            source_segment_position: Some(0),
            target_window_size: 6,
            checksum: Some(0xDEADBEEF),
            data: Vec::new(),
            inst: vec![22],
            addr: encode_all_varints(&[0]),
        }],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context(),
        )
        .expect_err("checksum mismatch");
    assert!(format!("{error}").contains("checksum mismatch"));
}

#[test]
fn streamed_windows_preserve_prior_decode_error_and_remove_partial_output() {
    for threads in [1, 4, 16] {
        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let patch_path = temp.join("update.xdelta");
        let output_path = temp.join("output.bin");
        fs::write(&input_path, b"abcabcabcabc").expect("input");
        let mut windows = vec![
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(12),
                source_segment_position: Some(0),
                target_window_size: 6,
                checksum: None,
                data: Vec::new(),
                inst: vec![22],
                addr: encode_all_varints(&[0]),
            };
            20
        ];
        windows[1].win_indicator |= WIN_CHECKSUM;
        windows[1].checksum = Some(0xDEADBEEF);
        fs::write(
            &patch_path,
            build_patch(TestPatch {
                windows,
                ..Default::default()
            }),
        )
        .expect("patch");
        let error = VcdiffPatchHandler::new(&crate::xdelta::XDELTA)
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(threads),
            )
            .expect_err("checksum mismatch");
        assert!(error.to_string().contains("checksum mismatch"));
        assert!(
            !output_path.exists(),
            "{threads} threads left partial output"
        );
    }
}

#[test]
fn apply_can_ignore_checksum_mismatch() {
    let input = b"abcabcabcabc";
    let patch_bytes = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE | WIN_CHECKSUM,
            source_segment_size: Some(input.len() as u64),
            source_segment_position: Some(0),
            target_window_size: 6,
            checksum: Some(0xDEADBEEF),
            data: Vec::new(),
            inst: vec![22],
            addr: encode_all_varints(&[0]),
        }],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context().with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("checksum validation ignored");

    assert!(report.label.contains("checksum validation skipped"));
    assert_eq!(fs::read(output_path).expect("read output"), b"abcabc");
}

#[test]
fn apply_rejects_multiple_patch_files() {
    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: PathBuf::from("input.bin"),
                patches: vec![PathBuf::from("a.vcdiff"), PathBuf::from("b.vcdiff")],
                output: PathBuf::from("output.bin"),
            },
            &test_context(),
        )
        .expect_err("multiple patches");
    assert!(format!("{error}").contains("exactly one patch"));
}

#[test]
fn multi_window_patch_round_trips() {
    let input = b"hello old world";
    let expected = b"hello new world";
    let patch_bytes = build_patch(TestPatch {
        windows: vec![
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(input.len() as u64),
                source_segment_position: Some(0),
                target_window_size: 6,
                checksum: None,
                data: Vec::new(),
                inst: vec![22],
                addr: encode_all_varints(&[0]),
            },
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(input.len() as u64),
                source_segment_position: Some(0),
                target_window_size: 9,
                checksum: None,
                data: b"new".to_vec(),
                inst: vec![4, 22],
                addr: encode_all_varints(&[9]),
            },
        ],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let capabilities = handler.capabilities();
    assert!(capabilities.threaded_output);
    let probe = handler
        .parse(&patch_path, &test_context())
        .expect("probe patch");
    assert_eq!(probe.status, rom_weaver_core::OperationStatus::Succeeded);
    assert!(probe.label.contains("2 window"));

    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(4),
        )
        .expect("apply patch");
    let execution = report.thread_execution.expect("thread execution");
    assert!(execution.used_parallelism);
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn multi_window_xdelta_patch_round_trips_with_parallel_decoder() {
    let input = b"hello old world";
    let expected = b"hello new world";
    let patch_bytes = build_patch(TestPatch {
        app_header: b"xdelta-cli".to_vec(),
        windows: vec![
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(input.len() as u64),
                source_segment_position: Some(0),
                target_window_size: 6,
                checksum: None,
                data: Vec::new(),
                inst: vec![22],
                addr: encode_all_varints(&[0]),
            },
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(input.len() as u64),
                source_segment_position: Some(0),
                target_window_size: 9,
                checksum: None,
                data: b"new".to_vec(),
                inst: vec![4, 22],
                addr: encode_all_varints(&[9]),
            },
        ],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let capabilities = handler.capabilities();
    assert!(capabilities.threaded_diff);
    assert!(capabilities.threaded_output);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(4),
        )
        .expect("apply xdelta patch");
    let execution = report.thread_execution.expect("thread execution");
    assert!(execution.used_parallelism);
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn create_xdelta_app_header_names_files_and_tags_rom_weaver_version() {
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    fs::write(&input_path, b"hello old world").expect("write input");
    fs::write(&modified_path, b"hello new world").expect("write modified");

    let create = |descriptor: &'static FormatDescriptor, name: &str| {
        let patch_path = temp.join(name);
        VcdiffPatchHandler::new(descriptor)
            .create(
                &PatchCreateRequest {
                    original: input_path.clone(),
                    modified: modified_path.clone(),
                    output: patch_path.clone(),
                    format: descriptor.name.into(),
                },
                &test_context(),
            )
            .expect("create patch");
        let patch = fs::read(patch_path).expect("read patch");
        parse_patch(&mut Cursor::new(&patch)).expect("parse created patch")
    };

    // When decoding, xdelta3 treats the header as a C string: the NUL hides the tag from it, so
    // stock xdelta3 still sees `target//source/` and does not warn about an unknown compression ID.
    let expected = format!(
        "modified.bin//input.bin/\0rom-weaver {}",
        env!("CARGO_PKG_VERSION")
    );
    let xdelta = create(&crate::xdelta::XDELTA, "update.xdelta");
    assert_eq!(xdelta.app_header.as_deref(), Some(expected.as_bytes()));

    // Plain VCDIFF intentionally carries no application header, unlike xdelta.
    let vcdiff = create(&crate::xdelta::VCDIFF, "update.vcdiff");
    assert_eq!(vcdiff.app_header, None);
}

#[test]
fn create_vcdiff_patch_round_trips() {
    let input = b"hello old world";
    let expected = b"hello new world";

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&modified_path, expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path,
                output: patch_path.clone(),
                format: "VCDIFF".into(),
            },
            &test_context(),
        )
        .expect("create vcdiff patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);

    let patch = fs::read(&patch_path).expect("read patch");
    let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
    assert_eq!(parsed.secondary_compressor_id, None);
    assert_eq!(parsed.app_header, None);
    assert!(
        parsed
            .windows
            .iter()
            .any(|window| matches!(window.source_kind, Some(WindowSourceKind::Source))),
        "expected create to emit source-referenced windows when source is non-empty"
    );

    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("apply created vcdiff patch");
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn created_xdelta_patch_applies_when_source_and_target_copies_are_adjacent() {
    // The copy of the source's end and the copy of the target's start have adjacent addresses.
    let input: Vec<u8> = (0..64).collect();
    let repeated: Vec<u8> = (200..216).collect();
    let expected = [&repeated[..], &input[32..], &repeated].concat();

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    VcdiffPatchHandler::new(&crate::xdelta::XDELTA)
        .create(
            &PatchCreateRequest {
                original: input_path,
                modified: modified_path,
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &test_context(),
        )
        .expect("create xdelta patch");

    let patch = fs::read(patch_path).expect("read patch");
    let target = crate::xdelta::apply_patch_bytes(&input, &patch).expect("apply created patch");
    assert_eq!(target, expected);
}

#[test]
fn apply_patch_bytes_round_trips_in_memory() {
    finishes_within_deadline(|| {
        let input = b"hello old world, this is the source payload";
        let expected = b"hello new world, this is the modified payload!";

        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let modified_path = temp.join("modified.bin");
        let patch_path = temp.join("update.vcdiff");
        fs::write(&input_path, input).expect("write input");
        fs::write(&modified_path, expected).expect("write modified");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
        handler
            .create(
                &PatchCreateRequest {
                    original: input_path,
                    modified: modified_path,
                    output: patch_path.clone(),
                    format: "VCDIFF".into(),
                },
                &test_context(),
            )
            .expect("create vcdiff patch");

        let patch_bytes = fs::read(&patch_path).expect("read patch");
        let target =
            crate::xdelta::apply_patch_bytes(input, &patch_bytes).expect("apply in memory");
        assert_eq!(target, expected);

        // This fixture uses source bytes, so a wrong source cannot reproduce the target.
        let wrong = crate::xdelta::apply_patch_bytes(
            b"completely different source bytes here",
            &patch_bytes,
        );
        assert!(wrong.is_err() || wrong.unwrap() != expected);
    });
}

#[test]
fn create_xdelta_patch_defaults_to_lzma_secondary_when_it_is_smaller() {
    let (input, expected) = generated_secondary_source_and_target();

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &test_context_with_threads(8),
        )
        .expect("create xdelta patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    assert!(
        !report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );
    assert!(report.label.contains("secondary compression"));

    let baseline_probe = temp.join("baseline-probe.xdelta");
    let baseline_with_header_probe = temp.join("baseline-header-probe.xdelta");
    let secondary_probe = temp.join("secondary-probe.xdelta");
    let expected_app_header = build_default_xdelta_app_header(&input_path, &modified_path);
    let baseline = encode_patch_with_native_streaming(
        &input_path,
        &modified_path,
        &baseline_probe,
        create_native_compress_options(&crate::xdelta::XDELTA, true),
    )
    .expect("encode baseline xdelta patch");
    let baseline_with_header = recode_patch_with_xdelta_options(
        &baseline.path,
        &baseline_with_header_probe,
        None,
        Some(expected_app_header.as_slice()),
    )
    .expect("add xdelta app header");
    let secondary = recode_patch_with_xdelta_options(
        &baseline_with_header.path,
        &secondary_probe,
        Some(XDELTA_LZMA_SECONDARY_ID),
        Some(expected_app_header.as_slice()),
    )
    .expect("encode secondary xdelta patch");
    let should_choose_secondary = secondary.size < baseline_with_header.size;

    let patch = fs::read(&patch_path).expect("read patch");
    assert_eq!(
        patch.len() as u64,
        secondary.size.min(baseline_with_header.size),
        "created patch should match the smallest native candidate"
    );
    let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
    assert_eq!(
        parsed.app_header.as_deref(),
        Some(expected_app_header.as_slice())
    );
    if should_choose_secondary {
        assert_eq!(parsed.secondary_compressor_id, Some(2));
    } else {
        assert_eq!(parsed.secondary_compressor_id, None);
    }

    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("apply created xdelta patch");
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn create_xdelta_patch_mode_auto_compares_djw_and_lzma_candidates() {
    finishes_within_deadline(|| {
        let (input, expected) = generated_secondary_source_and_target();

        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let modified_path = temp.join("modified.bin");
        let patch_path = temp.join("update.xdelta");
        let output_path = temp.join("output.bin");
        fs::write(&input_path, &input).expect("write input");
        fs::write(&modified_path, &expected).expect("write modified");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        let report = handler
            .create(
                &PatchCreateRequest {
                    original: input_path.clone(),
                    modified: modified_path,
                    output: patch_path.clone(),
                    format: "xdelta".into(),
                },
                &test_context_with_threads(8)
                    .with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Auto),
            )
            .expect("create xdelta patch");
        assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
        assert!(
            report
                .thread_execution
                .expect("thread execution")
                .used_parallelism
        );

        let patch = fs::read(&patch_path).expect("read patch");
        let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
        assert!(matches!(
            parsed.secondary_compressor_id,
            None | Some(XDELTA_DJW_SECONDARY_ID) | Some(XDELTA_LZMA_SECONDARY_ID)
        ));

        handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context(),
            )
            .expect("apply auto-created xdelta patch");
        assert_eq!(fs::read(output_path).expect("read output"), expected);
    });
}

/// Deterministic targets whose candidate sizes are known (empty source, so the patch is a single
/// ADD/RUN/COPY stream of the target). Measured with the file names `input.bin` and
/// `modified.bin`; the app header is the same size in every candidate, so only the differences
/// below matter: `base` is the uncompressed patch, `djw` and `lzma` the secondary candidates.
fn secondary_selection_target(family: u8, len: usize) -> Vec<u8> {
    let mut state = 0x9E37_79B9_7F4A_7C15_u64 ^ ((u64::from(family) << 40) | len as u64);
    let mut next = move || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    match family {
        0 => {
            let words: [&[u8]; 5] = [b"alpha ", b"beta ", b"gamma ", b"\x00\x00\x00", b"fox "];
            let mut target = Vec::new();
            while target.len() < len {
                target.extend_from_slice(words[(next() % 5) as usize]);
            }
            target.truncate(len);
            target
        }
        1 => (0..len)
            .map(|index| {
                if next() % 64 == 0 {
                    (next() & 0xFF) as u8
                } else {
                    (index % 7) as u8
                }
            })
            .collect(),
        _ => (0..len)
            .map(|index| {
                if index % 50 == 49 {
                    (next() & 0xFF) as u8
                } else {
                    0x20 + ((index / 50) % 5) as u8
                }
            })
            .collect(),
    }
}

/// Creates an xdelta patch from an empty `input.bin` to `target` with `mode` and returns its bytes.
fn create_xdelta_patch_from_empty_source(
    target: &[u8],
    mode: rom_weaver_core::XdeltaSecondaryMode,
) -> Vec<u8> {
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    fs::write(&input_path, b"").expect("write empty input");
    fs::write(&modified_path, target).expect("write modified");
    VcdiffPatchHandler::new(&crate::xdelta::XDELTA)
        .create(
            &PatchCreateRequest {
                original: input_path,
                modified: modified_path,
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &test_context().with_xdelta_secondary_mode(mode),
        )
        .expect("create xdelta patch");
    fs::read(patch_path).expect("read patch")
}

/// The created patch is the smallest of the uncompressed baseline and the secondary candidates;
/// a candidate must be strictly smaller than the baseline to win, and between candidates the
/// first one tried (DJW, then LZMA) keeps a tie.
#[test]
fn create_xdelta_patch_picks_the_smallest_candidate_and_keeps_ties_with_the_earlier_one() {
    finishes_within_deadline(|| {
        use rom_weaver_core::XdeltaSecondaryMode as Mode;
        // (label, family, length, mode, expected secondary id)
        let cases: [(&str, u8, usize, Mode, Option<u8>); 5] = [
            // base 145, djw 143, lzma 230
            (
                "djw smaller than lzma",
                0,
                200,
                Mode::Auto,
                Some(XDELTA_DJW_SECONDARY_ID),
            ),
            // base 481, djw 308, lzma 302
            (
                "lzma smaller than djw",
                2,
                4172,
                Mode::Auto,
                Some(XDELTA_LZMA_SECONDARY_ID),
            ),
            // base 483, djw 315, lzma 315
            (
                "djw and lzma tie",
                2,
                4238,
                Mode::Auto,
                Some(XDELTA_DJW_SECONDARY_ID),
            ),
            // base 72, djw 73, lzma 73: both secondary candidates are larger than the baseline
            (
                "both candidates larger than baseline",
                1,
                200,
                Mode::Auto,
                None,
            ),
            // base 188, lzma 188: a candidate equal to the baseline does not win
            ("lzma ties the baseline", 2, 1275, Mode::Lzma, None),
        ];
        for (label, family, len, mode, expected_id) in cases {
            let target = secondary_selection_target(family, len);
            let patch = create_xdelta_patch_from_empty_source(&target, mode);
            let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
            // A forced mode keeps the baseline unless its candidate is smaller, so a codec whose output
            // size changed shows up here as sizes that differ from the ones measured above.
            let forced_sizes = [Mode::None, Mode::Djw, Mode::Lzma]
                .map(|forced| create_xdelta_patch_from_empty_source(&target, forced).len());
            assert_eq!(
                parsed.secondary_compressor_id, expected_id,
                "{label}: patch sizes with none, djw, lzma forced: {forced_sizes:?}"
            );
            assert_eq!(
                apply_patch_file(b"", &patch, &test_context()).expect("apply created patch"),
                target,
                "{label}"
            );
        }
    });
}

#[test]
fn create_xdelta_patch_mode_none_disables_secondary_candidates() {
    let (input, expected) = generated_secondary_source_and_target();

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let sink = Arc::new(rom_weaver_core::RecordingProgressSink::default());
    let context = test_context_with_sink(8, sink.clone())
        .with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::None);
    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &context,
        )
        .expect("create xdelta patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    // No secondary candidate runs, so the progress bar must not report the secondary recode band:
    // it climbs through the diff band and ends at the finalize percent without that detour.
    let percents: Vec<f32> = sink
        .snapshot()
        .iter()
        .filter(|event| event.command == "patch-create")
        .filter_map(|event| event.percent)
        .collect();
    assert!(
        percents.windows(2).all(|pair| pair[0] < pair[1]),
        "{percents:?}"
    );
    assert_eq!(percents.last(), Some(&(CREATE_FINALIZE_PERCENT as f32)));
    assert!(
        !percents.contains(&(CREATE_SECONDARY_RECODE_BAND_END as f32)),
        "{percents:?}"
    );
    assert!(
        !report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );
    assert!(!report.label.contains("secondary compression"));

    let patch = fs::read(&patch_path).expect("read patch");
    let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
    assert_eq!(parsed.secondary_compressor_id, None);
}

/// Adjacent runs of different bytes (here 0x5b x8 then 0x85 x8) must not be merged into one run.
#[test]
fn create_xdelta_patch_round_trips_adjacent_runs_of_different_bytes() {
    let mut expected = b"unique prefix bytes before the runs".to_vec();
    expected.extend([0x5b_u8; 8]);
    expected.extend([0x85_u8; 8]);
    expected.extend(b"unique suffix bytes after the runs");

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, b"unrelated source").expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path,
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &test_context().with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::None),
        )
        .expect("create xdelta patch");
    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("apply created xdelta patch");
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

/// Without a source, adjacent runs of different bytes stay separate RUNs and each ADD or uniform
/// RUN is one instruction: `0, n` is RUN n and `1, n` is ADD n in the RFC 3284 section 5.6 table.
#[test]
fn create_vcdiff_patch_without_a_source_keeps_one_instruction_per_add_and_run() {
    let prefix = b"unique prefix bytes before the runs";
    // Shares no 4-byte sequence with the rest of the target, so no COPY can encode it.
    let suffix = b"QX9!-closing~7531/ok";
    let mut leading_run = vec![0x11_u8; 16];
    leading_run.extend_from_slice(prefix);
    let mut with_leading_run = leading_run.clone();
    with_leading_run.extend([0x5b_u8; 8]);
    with_leading_run.extend([0x85_u8; 8]);
    with_leading_run.extend_from_slice(suffix);
    let mut without_leading_run = prefix.to_vec();
    without_leading_run.extend([0x5b_u8; 8]);
    without_leading_run.extend([0x85_u8; 8]);
    without_leading_run.extend_from_slice(suffix);

    let cases: [(&str, &[u8], &[u8]); 2] = [
        (
            "uniform run before the merged runs",
            &with_leading_run,
            &[0, 16, 1, 35, 0, 8, 0, 8, 1, 20],
        ),
        (
            "add before the merged runs",
            &without_leading_run,
            &[1, 35, 0, 8, 0, 8, 1, 20],
        ),
    ];
    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    for (label, target, expected_instructions) in cases {
        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let modified_path = temp.join("modified.bin");
        let patch_path = temp.join("update.vcdiff");
        let output_path = temp.join("output.bin");
        fs::write(&input_path, b"").expect("write empty input");
        fs::write(&modified_path, target).expect("write modified");
        handler
            .create(
                &PatchCreateRequest {
                    original: input_path.clone(),
                    modified: modified_path,
                    output: patch_path.clone(),
                    format: "VCDIFF".into(),
                },
                &test_context(),
            )
            .expect("create vcdiff patch");

        let patch = fs::read(&patch_path).expect("read patch");
        let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
        assert_eq!(parsed.windows.len(), 1, "{label}");
        let window = &parsed.windows[0];
        let instructions =
            &patch[window.inst_start as usize..(window.inst_start + window.inst_len) as usize];
        assert_eq!(instructions, expected_instructions, "{label}");

        handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context(),
            )
            .expect("apply created patch");
        assert_eq!(
            fs::read(output_path).expect("read output"),
            target,
            "{label}"
        );
    }
}

#[test]
fn create_xdelta_patch_mode_lzma_only_uses_lzma_secondary() {
    let (input, expected) = generated_secondary_source_and_target();

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &test_context_with_threads(8)
                .with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Lzma),
        )
        .expect("create xdelta patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    assert!(
        !report
            .thread_execution
            .expect("thread execution")
            .used_parallelism
    );

    let patch = fs::read(&patch_path).expect("read patch");
    let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
    assert_eq!(
        parsed.secondary_compressor_id,
        Some(XDELTA_LZMA_SECONDARY_ID)
    );
}

#[test]
fn create_xdelta_patch_supports_explicit_djw_and_fgk_secondary_modes() {
    finishes_within_deadline(|| {
        for (mode, expected_id) in [
            (
                rom_weaver_core::XdeltaSecondaryMode::Djw,
                XDELTA_DJW_SECONDARY_ID,
            ),
            (
                rom_weaver_core::XdeltaSecondaryMode::Fgk,
                XDELTA_FGK_SECONDARY_ID,
            ),
        ] {
            let (input, expected) = generated_secondary_source_and_target();

            let temp = create_temp_dir();
            let input_path = temp.join("input.bin");
            let modified_path = temp.join("modified.bin");
            let patch_path = temp.join(format!("update-{expected_id}.xdelta"));
            let output_path = temp.join(format!("output-{expected_id}.bin"));
            fs::write(&input_path, &input).expect("write input");
            fs::write(&modified_path, &expected).expect("write modified");

            let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
            let report = handler
                .create(
                    &PatchCreateRequest {
                        original: input_path.clone(),
                        modified: modified_path,
                        output: patch_path.clone(),
                        format: "xdelta".into(),
                    },
                    &test_context_with_threads(8).with_xdelta_secondary_mode(mode),
                )
                .expect("create xdelta patch");
            assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);

            let patch = fs::read(&patch_path).expect("read patch");
            let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
            assert_eq!(parsed.secondary_compressor_id, Some(expected_id));

            handler
                .apply(
                    &PatchApplyRequest {
                        input: input_path,
                        patches: vec![patch_path],
                        output: output_path.clone(),
                    },
                    &test_context(),
                )
                .expect("apply created xdelta patch");
            assert_eq!(fs::read(output_path).expect("read output"), expected);
        }
    });
}

#[test]
fn create_xdelta_patch_forced_fgk_handles_a_promoted_zero_weight_parent() {
    finishes_within_deadline(|| {
        // 0,1,0,2,2,1,1 is the shortest symbol sequence that sends the FGK model through the
        // promote branch for the parent of the remaining zeros; it must not fail a forced `fgk`.
        let expected = [0u8, 1, 0, 2, 2, 1, 1, 0, 1, 2, 0, 1];

        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let modified_path = temp.join("modified.bin");
        let patch_path = temp.join("update.xdelta");
        let output_path = temp.join("output.bin");
        fs::write(&input_path, b"").expect("write input");
        fs::write(&modified_path, expected).expect("write modified");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        handler
            .create(
                &PatchCreateRequest {
                    original: input_path.clone(),
                    modified: modified_path,
                    output: patch_path.clone(),
                    format: "xdelta".into(),
                },
                &test_context_with_threads(1)
                    .with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Fgk),
            )
            .expect("forced fgk create");

        let patch = fs::read(&patch_path).expect("read patch");
        let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
        assert_eq!(
            parsed.secondary_compressor_id,
            Some(XDELTA_FGK_SECONDARY_ID)
        );

        handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context(),
            )
            .expect("apply forced fgk patch");
        assert_eq!(fs::read(output_path).expect("read output"), expected);
    });
}

#[test]
fn create_vcdiff_patch_from_empty_source_round_trips() {
    let input = Vec::new();
    let expected = b"streamed-from-empty-source".repeat(1024);

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path,
                output: patch_path.clone(),
                format: "VCDIFF".into(),
            },
            &test_context(),
        )
        .expect("create vcdiff patch from empty source");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);

    let patch = fs::read(&patch_path).expect("read patch");
    let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
    assert_eq!(parsed.secondary_compressor_id, None);
    assert!(!parsed.windows.is_empty());
    assert!(
        parsed
            .windows
            .iter()
            .all(|window| window.source_kind.is_none())
    );

    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("apply created vcdiff patch");
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

/// xdelta3 rejects a delta file with no windows ("nothing to output"), and
/// its own encoder emits one empty window for an empty target, so the creator
/// must too.
fn create_empty_target_patch(
    descriptor: &'static FormatDescriptor,
    format: &str,
    extension: &str,
    original: &[u8],
    threads: usize,
) -> (Vec<u8>, PathBuf, PathBuf, TempGuard) {
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join(format!("empty.{extension}"));
    fs::write(&input_path, original).expect("write input");
    fs::write(&modified_path, b"").expect("write empty modified");

    let report = VcdiffPatchHandler::new(descriptor)
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path,
                output: patch_path.clone(),
                format: format.into(),
            },
            &test_context_with_threads(threads),
        )
        .expect("create empty-target patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    let patch = fs::read(&patch_path).expect("read patch");
    (patch, input_path, patch_path, temp)
}

#[test]
fn create_patch_for_an_empty_target_emits_one_empty_window() {
    finishes_within_deadline(|| {
        for (descriptor, format, extension, checksummed) in [
            (&crate::xdelta::VCDIFF, "VCDIFF", "vcdiff", false),
            (&crate::xdelta::XDELTA, "xdelta", "xdelta", true),
        ] {
            for original in [&b""[..], &[0x44; 5000][..]] {
                for threads in [1, 4] {
                    let label = format!("{format} original={} threads={threads}", original.len());
                    let (patch, input_path, patch_path, temp) =
                        create_empty_target_patch(descriptor, format, extension, original, threads);

                    let parsed =
                        parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
                    assert_eq!(parsed.windows.len(), 1, "{label}: one window expected");
                    let window = &parsed.windows[0];
                    assert_eq!(window.target_window_size, 0, "{label}");
                    assert_eq!(window.source_kind, None, "{label}");
                    assert_eq!(
                        window.checksum,
                        checksummed.then_some(1),
                        "{label}: adler32 of nothing is 1 and only xdelta writes it"
                    );

                    let output_path = temp.join("output.bin");
                    let report = VcdiffPatchHandler::new(descriptor)
                        .apply(
                            &PatchApplyRequest {
                                input: input_path,
                                patches: vec![patch_path],
                                output: output_path.clone(),
                            },
                            &test_context(),
                        )
                        .expect("apply created patch");
                    assert!(
                        !report.label.contains("no delta windows"),
                        "{label}: a windowed patch must not warn: {}",
                        report.label
                    );
                    assert_eq!(fs::read(output_path).expect("read output"), b"", "{label}");
                }
            }
        }
    });
}

#[test]
fn create_vcdiff_patch_for_an_empty_target_matches_the_reference_window_bytes() {
    // Header (no app header, no secondary), then xdelta3's empty window with
    // the checksum flag cleared: win_indicator, delta length, target length,
    // delta indicator and three empty section lengths.
    let (patch, ..) =
        create_empty_target_patch(&crate::xdelta::VCDIFF, "VCDIFF", "vcdiff", b"abc", 1);
    assert_eq!(
        patch,
        [
            0xD6, 0xC3, 0xC4, 0x00, 0x00, 0x00, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00
        ]
    );
}

#[test]
fn create_xdelta_large_streaming_patch_round_trips_with_stateful_lzma() {
    let (input, expected) = generated_large_streaming_source_and_target();

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &test_context(),
        )
        .expect("create xdelta patch");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);

    let patch = fs::read(&patch_path).expect("read patch");
    let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse created patch");
    let expected_app_header = build_default_xdelta_app_header(&input_path, &modified_path);
    assert_eq!(
        parsed.app_header.as_deref(),
        Some(expected_app_header.as_slice())
    );
    assert!(
        parsed.windows.len() >= 2,
        "expected streaming create to produce multiple windows for >8 MiB input"
    );
    assert_eq!(
        parsed.secondary_compressor_id,
        Some(XDELTA_LZMA_SECONDARY_ID)
    );

    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(8),
        )
        .expect("apply created xdelta patch");
    let execution = report.thread_execution.expect("thread execution");
    assert!(!execution.used_parallelism);
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn create_xdelta_parallel_window_encode_matches_sequential_bytes() {
    let (input, expected) = generated_large_streaming_source_and_target();

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let request = |output: &Path| PatchCreateRequest {
        original: input_path.clone(),
        modified: modified_path.clone(),
        output: output.to_path_buf(),
        format: "xdelta".into(),
    };

    let sequential_path = temp.join("sequential.xdelta");
    let sequential_report = handler
        .create(&request(&sequential_path), &test_context_with_threads(1))
        .expect("create sequential xdelta patch");
    assert!(
        !sequential_report
            .thread_execution
            .expect("sequential thread execution")
            .used_parallelism
    );

    let parallel_path = temp.join("parallel.xdelta");
    let parallel_report = handler
        .create(&request(&parallel_path), &test_context_with_threads(4))
        .expect("create parallel xdelta patch");
    let parallel_execution = parallel_report
        .thread_execution
        .expect("parallel thread execution");
    assert!(
        parallel_execution.used_parallelism,
        "multi-window create with a multi-thread budget should fan the window diff out"
    );
    assert!(parallel_execution.effective_threads >= 2);

    let sequential_bytes = fs::read(&sequential_path).expect("read sequential patch");
    let parallel_bytes = fs::read(&parallel_path).expect("read parallel patch");
    assert_eq!(
        sequential_bytes, parallel_bytes,
        "parallel window encode must produce byte-identical output to the sequential encode"
    );

    let parsed = parse_patch(&mut Cursor::new(&parallel_bytes)).expect("parse parallel patch");
    assert!(parsed.windows.len() >= 2);

    let output_path = temp.join("output.bin");
    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![parallel_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(4),
        )
        .expect("apply parallel xdelta patch");
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn create_xdelta_appheader_baseline_size_matches_materialized() {
    let (input, expected) = generated_large_streaming_source_and_target();

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    fs::write(&input_path, &input).expect("write input");
    fs::write(&modified_path, &expected).expect("write modified");

    let baseline_raw_path = temp.join("baseline-raw.xdelta");
    encode_patch_with_native_streaming(
        &input_path,
        &modified_path,
        &baseline_raw_path,
        create_native_compress_options(&crate::xdelta::XDELTA, true),
    )
    .expect("encode baseline raw");
    let loaded = load_patch_for_xdelta_recode(&baseline_raw_path).expect("load baseline raw");
    assert!(
        loaded.parsed.windows.len() >= 2,
        "expected a multi-window baseline for the size check"
    );
    let app_header = build_default_xdelta_app_header(&input_path, &modified_path);

    let materialized_path = temp.join("baseline-appheader.xdelta");
    let materialized = recode_loaded_patch_with_xdelta_options(
        &loaded,
        &materialized_path,
        None,
        Some(&app_header),
        None,
    )
    .expect("materialize app-header baseline");
    let measured =
        measure_appheader_baseline_size(&loaded, &app_header).expect("measure app-header baseline");
    assert_eq!(
        measured, materialized.size,
        "analytic app-header baseline size must match the materialized file size"
    );
}

#[test]
fn secondary_fixture_applies_with_parallel_fallback() {
    let temp = create_temp_dir();
    let input_path = temp.join("source.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
    fs::copy(fixture_path("secondary-djw.xdelta"), &patch_path).expect("copy patch fixture");
    let expected = fs::read(fixture_path("secondary-target.bin")).expect("read target fixture");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let probe = handler
        .parse(&patch_path, &test_context())
        .expect("probe secondary patch");
    assert_eq!(probe.status, rom_weaver_core::OperationStatus::Succeeded);

    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(8),
        )
        .expect("apply secondary patch");
    let execution = report.thread_execution.expect("thread execution");
    assert!(!execution.used_parallelism);
    assert_eq!(execution.effective_threads, 1);
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn create_xdelta_patch_can_skip_checksums_via_context_toggle() {
    let input = b"hello old world";
    let expected = b"hello new world";

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    let patch_path = temp.join("update.xdelta");
    fs::write(&input_path, input).expect("write input");
    fs::write(&modified_path, expected).expect("write modified");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    handler
        .create(
            &PatchCreateRequest {
                original: input_path.clone(),
                modified: modified_path.clone(),
                output: patch_path.clone(),
                format: "xdelta".into(),
            },
            &test_context().with_patch_checksum_validation(PatchChecksumValidation::Ignore),
        )
        .expect("create xdelta patch without checksums");

    let parsed = parse_patch(&mut Cursor::new(fs::read(&patch_path).expect("read patch")))
        .expect("parse created xdelta patch");
    assert!(!parsed.windows.is_empty());
    assert!(
        parsed
            .windows
            .iter()
            .all(|window| window.checksum.is_none())
    );
    let expected_app_header = build_default_xdelta_app_header(&input_path, &modified_path);
    assert_eq!(
        parsed.app_header.as_deref(),
        Some(expected_app_header.as_slice())
    );
}

#[test]
fn apply_supports_oxidelta_style_lzma_secondary_patch() {
    finishes_within_deadline(|| {
        let (input, expected) = generated_secondary_source_and_target();

        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let modified_path = temp.join("modified.bin");
        let patch_path = temp.join("oxidelta-style.xdelta");
        let output_path = temp.join("output.bin");
        fs::write(&input_path, &input).expect("write input");
        fs::write(&modified_path, &expected).expect("write modified");

        let patch = encode_patch_with_native_streaming(
            &input_path,
            &modified_path,
            &patch_path,
            CompressOptions {
                checksum: true,
                secondary: SecondaryCompression::Lzma,
                ..CompressOptions::default()
            },
        )
        .expect("encode oxidelta lzma patch");
        assert!(patch.size > 0);

        let parsed = parse_patch(&mut Cursor::new(fs::read(&patch_path).expect("read patch")))
            .expect("parse oxidelta patch");
        assert_eq!(
            parsed.secondary_compressor_id,
            Some(XDELTA_LZMA_SECONDARY_ID)
        );
        assert!(
            parsed
                .windows
                .iter()
                .any(|window| window.delta_indicator != 0)
        );

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(8),
            )
            .expect("apply oxidelta lzma patch");
        assert_eq!(fs::read(output_path).expect("read output"), expected);
    });
}

#[test]
fn apply_supports_stateful_xdelta_lzma_secondary_across_windows() {
    finishes_within_deadline(|| {
        let chunks = [b"abc".repeat(12), b"def".repeat(12)];
        let mut encoders = XdeltaLzmaSectionEncoders::new().expect("lzma encoders");
        let mut windows = Vec::new();
        let mut expected = Vec::new();

        for (index, chunk) in chunks.iter().enumerate() {
            let (compressed, compressed_flag) = encoders
                .encode_data(chunk)
                .expect("compress lzma data section");
            assert!(compressed_flag);
            if index == 0 {
                assert!(xdelta_lzma_section_has_stream_header(&compressed));
            } else {
                assert!(!xdelta_lzma_section_has_stream_header(&compressed));
            }
            windows.push((
                chunk.len() as u64,
                compressed.into_owned(),
                vec![4; chunk.len() / 3],
            ));
            expected.extend_from_slice(chunk);
        }

        let patch_bytes = build_secondary_data_add_windows_patch(XDELTA_LZMA_SECONDARY_ID, windows);
        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let patch_path = temp.join("stateful-lzma.xdelta");
        let output_path = temp.join("output.bin");
        fs::write(&input_path, b"").expect("write input");
        fs::write(&patch_path, patch_bytes).expect("write patch");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context(),
            )
            .expect("apply stateful lzma patch");
        assert_eq!(fs::read(output_path).expect("read output"), expected);
    });
}

#[test]
fn apply_patch_bytes_rejects_xdelta_lzma_sections() {
    finishes_within_deadline(|| {
        let mut encoders = XdeltaLzmaSectionEncoders::new().expect("lzma encoders");
        let data = b"abc".repeat(12);
        let (compressed, compressed_flag) = encoders.encode_data(&data).expect("compress data");
        assert!(compressed_flag);
        let patch = build_secondary_data_add_windows_patch(
            XDELTA_LZMA_SECONDARY_ID,
            vec![(data.len() as u64, compressed.into_owned(), vec![4; 12])],
        );

        let error = crate::xdelta::apply_patch_bytes(b"", &patch)
            .expect_err("in-memory apply must reject lzma");

        assert!(error.to_string().contains("file-based handler"));
    });
}

#[test]
fn recode_supports_all_xdelta_secondary_encoders() {
    finishes_within_deadline(|| {
        let (input, expected) = generated_secondary_source_and_target();
        let temp = create_temp_dir();
        let input_path = temp.join("input.bin");
        let modified_path = temp.join("modified.bin");
        fs::write(&input_path, &input).expect("write input");
        fs::write(&modified_path, &expected).expect("write modified");

        let baseline_path = temp.join("baseline.xdelta");
        let baseline = encode_patch_with_native_streaming(
            &input_path,
            &modified_path,
            &baseline_path,
            create_native_compress_options(&crate::xdelta::XDELTA, true),
        )
        .expect("encode baseline");
        assert!(baseline.size > 0);

        let app_header = build_default_xdelta_app_header(&input_path, &modified_path);
        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);

        for secondary_id in [
            XDELTA_DJW_SECONDARY_ID,
            XDELTA_LZMA_SECONDARY_ID,
            XDELTA_FGK_SECONDARY_ID,
        ] {
            let patch_path = temp.join(format!("secondary-{secondary_id}.xdelta"));
            let output_path = temp.join(format!("output-{secondary_id}.bin"));
            let recoded = recode_patch_with_xdelta_options(
                &baseline.path,
                &patch_path,
                Some(secondary_id),
                Some(app_header.as_slice()),
            )
            .expect("recode patch");
            assert!(recoded.size > 0);

            let parsed = parse_patch(&mut Cursor::new(fs::read(&patch_path).expect("read patch")))
                .expect("parse recoded patch");
            assert_eq!(parsed.secondary_compressor_id, Some(secondary_id));
            assert_eq!(parsed.app_header.as_deref(), Some(app_header.as_slice()));

            handler
                .apply(
                    &PatchApplyRequest {
                        input: input_path.clone(),
                        patches: vec![patch_path],
                        output: output_path.clone(),
                    },
                    &test_context(),
                )
                .expect("apply recoded patch");
            assert_eq!(fs::read(output_path).expect("read output"), expected);
        }
    });
}

#[test]
fn apply_fails_for_mismatched_djw_header_and_lzma_payload() {
    finishes_within_deadline(|| {
        let mut patch =
            fs::read(fixture_path("secondary-djw.xdelta")).expect("read secondary patch fixture");
        patch[5] = XDELTA_DJW_SECONDARY_ID;

        let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse djw patch");
        assert_eq!(
            parsed.secondary_compressor_id,
            Some(XDELTA_DJW_SECONDARY_ID)
        );
        assert!(
            parsed
                .windows
                .iter()
                .any(|window| window.delta_indicator != 0)
        );

        let temp = create_temp_dir();
        let input_path = temp.join("source.bin");
        let patch_path = temp.join("update.xdelta");
        let output_path = temp.join("output.bin");
        fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
        fs::write(&patch_path, patch).expect("write patch");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        let error = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path,
                },
                &test_context(),
            )
            .expect_err("mismatched DJW header should fail");
        assert!(
            format!("{error}").contains("xdelta djw")
                || format!("{error}").contains("secondary decompression")
        );
    });
}

#[test]
fn apply_supports_legacy_djw_fixture() {
    finishes_within_deadline(|| {
        let temp = create_temp_dir();
        let input_path = temp.join("source.bin");
        let patch_path = temp.join("update.xdelta");
        let output_path = temp.join("output.bin");
        fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
        fs::copy(fixture_path("secondary-djw-legacy.xdelta"), &patch_path)
            .expect("copy legacy djw fixture");
        let expected = fs::read(fixture_path("secondary-target.bin")).expect("read target fixture");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context(),
            )
            .expect("legacy djw fixture should apply");
        assert_eq!(fs::read(output_path).expect("read output"), expected);
    });
}

#[test]
fn apply_fails_for_mismatched_fgk_header_and_lzma_payload() {
    finishes_within_deadline(|| {
        let mut patch =
            fs::read(fixture_path("secondary-djw.xdelta")).expect("read secondary patch fixture");
        patch[5] = XDELTA_FGK_SECONDARY_ID;

        let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse fgk patch");
        assert_eq!(
            parsed.secondary_compressor_id,
            Some(XDELTA_FGK_SECONDARY_ID)
        );
        assert!(
            parsed
                .windows
                .iter()
                .any(|window| window.delta_indicator != 0)
        );

        let temp = create_temp_dir();
        let input_path = temp.join("source.bin");
        let patch_path = temp.join("update.xdelta");
        let output_path = temp.join("output.bin");
        fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
        fs::write(&patch_path, patch).expect("write patch");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        let error = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path,
                },
                &test_context(),
            )
            .expect_err("mismatched FGK header should fail");
        assert!(
            format!("{error}").contains("xdelta fgk")
                || format!("{error}").contains("secondary decompression")
        );
    });
}

#[test]
fn apply_supports_legacy_fgk_fixture() {
    finishes_within_deadline(|| {
        let temp = create_temp_dir();
        let input_path = temp.join("source.bin");
        let patch_path = temp.join("update.xdelta");
        let output_path = temp.join("output.bin");
        fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
        fs::copy(fixture_path("secondary-fgk-legacy.xdelta"), &patch_path)
            .expect("copy legacy fgk fixture");
        let expected = fs::read(fixture_path("secondary-target.bin")).expect("read target fixture");

        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context(),
            )
            .expect("legacy fgk fixture should apply");
        assert_eq!(fs::read(output_path).expect("read output"), expected);
    });
}

#[test]
fn apply_supports_legacy_lzma_fixture() {
    let temp = create_temp_dir();
    let input_path = temp.join("source.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
    fs::copy(fixture_path("secondary-lzma-legacy.xdelta"), &patch_path)
        .expect("copy legacy lzma fixture");
    let expected = fs::read(fixture_path("secondary-target.bin")).expect("read target fixture");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context(),
        )
        .expect("legacy lzma fixture should apply");
    assert_eq!(fs::read(output_path).expect("read output"), expected);
}

#[test]
fn apply_fails_for_unknown_secondary_compressor_id() {
    let mut patch =
        fs::read(fixture_path("secondary-djw.xdelta")).expect("read secondary patch fixture");
    patch[5] = 0x7F;

    let temp = create_temp_dir();
    let input_path = temp.join("source.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
    fs::write(&patch_path, patch).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context(),
        )
        .expect_err("unknown secondary compressor should fail");
    assert!(format!("{error}").contains("secondary compressor ID"));
}

#[test]
fn apply_fails_for_unknown_secondary_id_without_compressed_sections() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_SECONDARY,
        secondary_id: Some(0x7F),
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE,
            source_segment_size: Some(4),
            source_segment_position: Some(0),
            target_window_size: 4,
            checksum: None,
            data: Vec::new(),
            inst: vec![22],
            addr: encode_all_varints(&[0]),
        }],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, b"abcd").expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context(),
        )
        .expect_err("unknown secondary header id should fail");
    assert!(format!("{error}").contains("secondary compressor ID"));
}

#[test]
fn apply_fails_when_compressed_sections_lack_secondary_header() {
    let mut patch = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: 0,
            source_segment_size: None,
            source_segment_position: None,
            target_window_size: 4,
            checksum: None,
            data: Vec::new(),
            inst: vec![22],
            addr: encode_all_varints(&[0]),
        }],
        ..Default::default()
    });
    patch[8] = DELTA_DATA_COMP;

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, b"abcd").expect("write input");
    fs::write(&patch_path, patch).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context(),
        )
        .expect_err("compressed sections without secondary header should fail");
    assert!(format!("{error}").contains("compressed sections"));
}

#[test]
fn apply_fails_for_corrupted_secondary_stream() {
    let mut patch =
        fs::read(fixture_path("secondary-djw.xdelta")).expect("read secondary patch fixture");
    let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse secondary patch");
    let data_offset = parsed.windows[0].data_start as usize;
    patch[data_offset + 8] ^= 0x20;

    let temp = create_temp_dir();
    let input_path = temp.join("source.bin");
    let patch_path = temp.join("update.xdelta");
    let output_path = temp.join("output.bin");
    fs::copy(fixture_path("secondary-source.bin"), &input_path).expect("copy source fixture");
    fs::write(&patch_path, patch).expect("write patch");

    let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context(),
        )
        .expect_err("corrupted secondary stream should fail");
    let message = format!("{error}");
    assert!(
        message.contains("native VCDIFF secondary decompression failed")
            || message.contains("native VCDIFF decoder failed")
            || message.contains("xdelta lzma secondary decode failed")
            || message.contains("checksum mismatch")
    );
}

#[test]
fn apply_fails_for_trailing_secondary_payload_bytes() {
    finishes_within_deadline(|| {
        for secondary_id in [XDELTA_DJW_SECONDARY_ID, XDELTA_FGK_SECONDARY_ID] {
            let expected = b"ZZ";
            let compressed_payload = match secondary_id {
                XDELTA_DJW_SECONDARY_ID => {
                    xdelta_djw_compress(expected, DjwSectionKind::Data).expect("compress djw")
                }
                XDELTA_FGK_SECONDARY_ID => xdelta_fgk_compress(expected).expect("compress fgk"),
                _ => unreachable!("unknown test secondary id"),
            };
            let mut compressed_section = Vec::new();
            encode_varint(&mut compressed_section, expected.len() as u64);
            compressed_section.extend_from_slice(&compressed_payload);
            compressed_section.push(0);

            let patch = build_secondary_data_add_patch(
                secondary_id,
                expected.len() as u64,
                compressed_section,
            );

            let temp = create_temp_dir();
            let input_path = temp.join(format!("input-{secondary_id}.bin"));
            let patch_path = temp.join(format!("trailing-{secondary_id}.xdelta"));
            let output_path = temp.join(format!("output-{secondary_id}.bin"));
            fs::write(&input_path, b"").expect("write input");
            fs::write(&patch_path, patch).expect("write patch");

            let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
            let error = handler
                .apply(
                    &PatchApplyRequest {
                        input: input_path,
                        patches: vec![patch_path],
                        output: output_path,
                    },
                    &test_context(),
                )
                .expect_err("trailing secondary payload bytes should fail");
            let message = format!("{error}");
            assert!(
                message.contains("unused input")
                    || message.contains("invalid data after stream")
                    || message.contains("more output than expected"),
                "unexpected error for secondary {secondary_id}: {message}"
            );
        }
    });
}

/// A scratch directory removed when it drops, including while a failed assertion unwinds.
struct TempGuard(PathBuf);

impl std::ops::Deref for TempGuard {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn create_temp_dir() -> TempGuard {
    let unique = TEST_COUNTER.fetch_add(1, Ordering::SeqCst);
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("time")
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "rom-weaver-vcdiff-tests-{}-{timestamp}-{unique}",
        process::id()
    ));
    fs::create_dir_all(&path).expect("create temp dir");
    TempGuard(path)
}

fn test_context() -> OperationContext {
    test_context_with_threads(1)
}

fn test_context_with_threads(threads: usize) -> OperationContext {
    test_context_with_sink(threads, Arc::new(NoopProgressSink))
}

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/vcdiff")
        .join(name)
}

fn generated_secondary_source_and_target() -> (Vec<u8>, Vec<u8>) {
    let source: Vec<u8> = (0..65_536)
        .map(|index| ((index * 31) & 0xFF) as u8)
        .collect();
    let mut target = Vec::new();
    let chunk = b"PATCH-DATA-BLOCK-ALPHA-BETA-GAMMA-";
    while target.len() < 70_000 {
        target.extend_from_slice(chunk);
        target.extend_from_slice(format!("{:04}", target.len() % 10_000).as_bytes());
    }
    target.truncate(70_000);
    (source, target)
}

fn generated_large_streaming_source_and_target() -> (Vec<u8>, Vec<u8>) {
    let source_len = (9 * 1024 * 1024) + 32_768;
    let mut source: Vec<u8> = (0..source_len)
        .map(|index| ((index * 31 + (index / 97)) & 0xFF) as u8)
        .collect();
    let mut target = source.clone();

    for (offset, replacement) in [
        (64_000usize, b"FIRST-WINDOW-PATCH-BLOCK".as_slice()),
        (4_200_000usize, b"MIDDLE-WINDOW-MUTATION".as_slice()),
        (8_600_000usize, b"SECOND-WINDOW-PATCH-BLOCK".as_slice()),
        (source_len - 8_192, b"TAIL-BLOCK-FOR-STREAMING".as_slice()),
    ] {
        target[offset..offset + replacement.len()].copy_from_slice(replacement);
    }
    // New data that compresses, so that LZMA makes the patch smaller.
    let added = secondary_selection_target(2, 4172);
    target[2_000_000..2_000_000 + added.len()].copy_from_slice(&added);

    source[128_000..128_000 + b"SOURCE-ONLY-DATA".len()].copy_from_slice(b"SOURCE-ONLY-DATA");

    (source, target)
}

fn build_patch(patch: TestPatch) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&VCDIFF_MAGIC_BYTES);
    bytes.push(patch.version);
    bytes.push(patch.header_flags);

    if patch.header_flags & HDR_SECONDARY != 0 {
        bytes.push(patch.secondary_id.expect("secondary id"));
    }
    if patch.header_flags & HDR_CODE_TABLE != 0 {
        let code_table_len = patch.code_table_data.len() as u64 + 2;
        encode_varint(&mut bytes, code_table_len);
        bytes.push(patch.code_table_near.expect("near size"));
        bytes.push(patch.code_table_same.expect("same size"));
        bytes.extend_from_slice(&patch.code_table_data);
    }
    if patch.header_flags & HDR_APP_HEADER != 0 {
        encode_varint(&mut bytes, patch.app_header.len() as u64);
        bytes.extend_from_slice(&patch.app_header);
    }

    for window in patch.windows {
        bytes.push(window.win_indicator);
        if let (Some(size), Some(position)) =
            (window.source_segment_size, window.source_segment_position)
        {
            encode_varint(&mut bytes, size);
            encode_varint(&mut bytes, position);
        }

        let mut delta = Vec::new();
        encode_varint(&mut delta, window.target_window_size);
        delta.push(0);
        encode_varint(&mut delta, window.data.len() as u64);
        encode_varint(&mut delta, window.inst.len() as u64);
        encode_varint(&mut delta, window.addr.len() as u64);
        if let Some(checksum) = window.checksum {
            delta.extend_from_slice(&checksum.to_be_bytes());
        }
        delta.extend_from_slice(&window.data);
        delta.extend_from_slice(&window.inst);
        delta.extend_from_slice(&window.addr);

        encode_varint(&mut bytes, delta.len() as u64);
        bytes.extend_from_slice(&delta);
    }

    bytes
}

fn build_secondary_data_add_patch(
    secondary_id: u8,
    target_window_size: u64,
    compressed_data: Vec<u8>,
) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&VCDIFF_MAGIC_BYTES);
    bytes.push(VCDIFF_VERSION_STANDARD);
    bytes.push(HDR_SECONDARY);
    bytes.push(secondary_id);
    bytes.push(0);

    let mut delta = Vec::new();
    encode_varint(&mut delta, target_window_size);
    delta.push(DELTA_DATA_COMP);
    encode_varint(&mut delta, compressed_data.len() as u64);
    delta.push(1);
    delta.push(0);
    delta.extend_from_slice(&compressed_data);
    delta.push(3);

    encode_varint(&mut bytes, delta.len() as u64);
    bytes.extend_from_slice(&delta);
    bytes
}

fn build_secondary_data_add_windows_patch(
    secondary_id: u8,
    windows: Vec<(u64, Vec<u8>, Vec<u8>)>,
) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&VCDIFF_MAGIC_BYTES);
    bytes.push(VCDIFF_VERSION_STANDARD);
    bytes.push(HDR_SECONDARY);
    bytes.push(secondary_id);

    for (target_window_size, compressed_data, inst) in windows {
        bytes.push(0);

        let mut delta = Vec::new();
        encode_varint(&mut delta, target_window_size);
        delta.push(DELTA_DATA_COMP);
        encode_varint(&mut delta, compressed_data.len() as u64);
        encode_varint(&mut delta, inst.len() as u64);
        delta.push(0);
        delta.extend_from_slice(&compressed_data);
        delta.extend_from_slice(&inst);

        encode_varint(&mut bytes, delta.len() as u64);
        bytes.extend_from_slice(&delta);
    }

    bytes
}

fn encode_all_varints(values: &[u64]) -> Vec<u8> {
    let mut bytes = Vec::new();
    for &value in values {
        encode_varint(&mut bytes, value);
    }
    bytes
}

fn encode_varint(bytes: &mut Vec<u8>, mut value: u64) {
    if value == 0 {
        bytes.push(0);
        return;
    }

    let mut stack = Vec::new();
    while value > 0 {
        stack.push((value % 128) as u8);
        value /= 128;
    }

    for (index, digit) in stack.iter().rev().enumerate() {
        let is_last = index + 1 == stack.len();
        bytes.push(if is_last { *digit } else { *digit | 0x80 });
    }
}

#[test]
fn decode_secondary_djw_rejects_zero_output_size() {
    let error =
        decode_djw_secondary(&[0u8; 1], 0).expect_err("zero declared output size must be rejected");
    assert!(
        format!("{error}").contains("invalid output size"),
        "unexpected error: {error}"
    );
}

#[test]
fn decode_secondary_djw_round_trips_single_group() {
    let original = b"the quick brown fox jumps over the lazy dog 0123456789".to_vec();
    let payload = xdelta_djw_compress(&original, DjwSectionKind::Data).expect("compress djw");
    let decoded = decode_djw_secondary(&payload, original.len()).expect("decode djw");
    assert_eq!(decoded, original);
}

#[test]
fn decode_secondary_djw_round_trips_multi_group() {
    finishes_within_deadline(|| {
        // A ~1.5 KiB Data section drives the multi-group selector path: two
        // alternating byte populations make per-sector group selection worthwhile.
        let mut section = Vec::with_capacity(1_500);
        for index in 0..1_500usize {
            let value = if (index / 100) % 2 == 0 {
                (index % 7) as u8
            } else {
                200 + (index % 7) as u8
            };
            section.push(value);
        }
        let payload = xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress djw");
        let decoded = decode_djw_secondary(&payload, section.len()).expect("decode djw");
        assert_eq!(decoded, section);
    });
}

#[test]
fn djw_multi_group_encoder_output_decodes_for_every_group_count() {
    // Calls the multi-group encoder directly so the chosen group count and
    // sector size are known, and checks `decode_djw_secondary` reads its bitstream.
    for size in [1_500usize, 5_000, 8_000, 12_000, 30_000, 60_000] {
        let mut section = Vec::with_capacity(size);
        for index in 0..size {
            let value = if (index / 100) % 2 == 0 {
                (index % 7) as u8
            } else {
                200 + (index % 7) as u8
            };
            section.push(value);
        }
        let (groups, sector_size) =
            djw_select_groups_and_sector_size(section.len(), DjwSectionKind::Data)
                .expect("select groups");
        assert!(groups > 1, "{size} bytes must select more than one group");

        let payload = xdelta_djw_compress_multi_group(&section, groups, sector_size)
            .expect("multi-group compress")
            .expect("groups fit the input");
        let decoded = decode_djw_secondary(&payload, section.len()).unwrap_or_else(|error| {
            panic!("decode {groups}-group payload for {size} bytes: {error}")
        });
        assert_eq!(decoded, section, "round trip failed for {size} bytes");
    }
}

fn lcg_next(state: &mut u64) -> u64 {
    *state = state
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    *state >> 33
}

fn lcg_shuffle(bytes: &mut [u8], seed: u64) {
    let mut state = seed;
    for index in (1..bytes.len()).rev() {
        let pick = (lcg_next(&mut state) % (index as u64 + 1)) as usize;
        bytes.swap(index, pick);
    }
}

/// `first_symbol..` get counts that grow by `ratio` per symbol (weights
/// `ratio^(i % period)`), summing to about `total`, in shuffled order.
fn weighted_symbols(
    first_symbol: u8,
    symbols: usize,
    ratio: f64,
    period: usize,
    total: f64,
    seed: u64,
) -> Vec<u8> {
    let mut weight = 1.0f64;
    let weights: Vec<f64> = (0..symbols)
        .map(|index| {
            if index % period == 0 {
                weight = 1.0;
            }
            let current = weight;
            weight *= ratio;
            current
        })
        .collect();
    let sum: f64 = weights.iter().sum();
    let mut bytes = Vec::new();
    for (index, weight) in weights.iter().enumerate() {
        let count = ((total * weight / sum) as usize).max(1);
        bytes.resize(bytes.len() + count, first_symbol + index as u8);
    }
    lcg_shuffle(&mut bytes, seed);
    bytes
}

#[test]
fn djw_multi_group_falls_back_when_a_later_group_needs_halving_alone() {
    // A steep byte distribution in a few sectors forces code-length halving in
    // one group, which gives every unused byte a code there while the group
    // before it keeps zero-length codes. xdelta3 writes an undecodable stream
    // for this shape, so the encoder retries with fewer groups instead.
    let steep = weighted_symbols(32, 16, 1.7, 16, 160_000.0, 1);
    let flat = weighted_symbols(156, 19, 1.5, 7, 10_000.0, 2);
    let sector_size = 70;
    let mut section = Vec::with_capacity(steep.len() + flat.len());
    let mut steep_chunks = steep.chunks(sector_size);
    let mut flat_chunks = flat.chunks(sector_size);
    loop {
        let (a, b) = (steep_chunks.next(), flat_chunks.next());
        if a.is_none() && b.is_none() {
            break;
        }
        section.extend_from_slice(a.unwrap_or_default());
        section.extend_from_slice(b.unwrap_or_default());
    }
    let (groups, selected_sector_size) =
        djw_select_groups_and_sector_size(section.len(), DjwSectionKind::Data)
            .expect("select groups");
    assert_eq!((groups, selected_sector_size), (8, sector_size));
    assert!(
        xdelta_djw_compress_multi_group(&section, groups, selected_sector_size)
            .expect("encode")
            .is_none()
    );

    let payload = xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress djw");
    let decoded = decode_djw_secondary(&payload, section.len()).expect("decode djw");
    assert_eq!(decoded, section);
}

#[test]
fn djw_group_refinement_keeps_iterating_after_a_worse_pass() {
    // On this section the second refinement pass costs more bits than the
    // first. xdelta3 computes the saving with unsigned wrap-around, so that
    // pass still counts as an improvement and refinement continues.
    let mut state = 133u64;
    let pool_count = 2 + (lcg_next(&mut state) % 5) as usize;
    let pools: Vec<Vec<u8>> = (0..pool_count)
        .map(|_| {
            let len = 1 + (lcg_next(&mut state) % 12) as usize;
            (0..len)
                .map(|_| (lcg_next(&mut state) % 256) as u8)
                .collect()
        })
        .collect();
    let mut section = Vec::new();
    for _ in 0..100 {
        let pool = &pools[(lcg_next(&mut state) % pool_count as u64) as usize];
        for _ in 0..10 {
            section.push(pool[(lcg_next(&mut state) % pool.len() as u64) as usize]);
        }
    }
    let payload = xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress djw");
    assert_eq!(payload.len(), 484, "pinned compressed size");
    let decoded = decode_djw_secondary(&payload, section.len()).expect("decode djw");
    assert_eq!(decoded, section);
}

#[test]
fn decode_secondary_djw_rejects_trailing_input() {
    let original = b"repeat repeat repeat repeat".to_vec();
    let mut payload = xdelta_djw_compress(&original, DjwSectionKind::Data).expect("compress djw");
    payload.push(0);
    let error = decode_djw_secondary(&payload, original.len())
        .expect_err("trailing payload byte must be rejected");
    assert!(
        format!("{error}").contains("unused input"),
        "unexpected error: {error}"
    );
}

#[test]
fn decode_secondary_djw_bits_rejects_invalid_bit_count() {
    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    let zero = decode_djw_bits(&mut state, &[0u8; 1], &mut pos, 0)
        .expect_err("zero bit count must be rejected");
    assert!(format!("{zero}").contains("invalid bit count"));

    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    let too_wide = decode_djw_bits(&mut state, &[0u8; 1], &mut pos, usize::BITS as usize)
        .expect_err("oversized bit count must be rejected");
    assert!(format!("{too_wide}").contains("invalid bit count"));
}

#[test]
fn decode_secondary_djw_symbol_reaches_end_of_input() {
    let table = build_djw_decoder_table(&[1u8, 1u8], 2, DJW_MAX_CODELEN).expect("build table");
    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    let error = decode_djw_symbol(&mut state, &[], &mut pos, &table, DJW_ALPHABET_SIZE)
        .expect_err("empty input must reach end of input");
    assert!(format!("{error}").contains("end of input"));
}

#[test]
fn decode_secondary_djw_symbol_rejects_invalid_symbol() {
    // An incomplete two-length table leaves a hole at the all-ones 2-bit code,
    // so the decoder exhausts max_len without a match.
    let table = build_djw_decoder_table(&[2u8, 0u8], 2, DJW_MAX_CODELEN).expect("build table");
    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    let error = decode_djw_symbol(&mut state, &[0x01], &mut pos, &table, DJW_ALPHABET_SIZE)
        .expect_err("undecodable bit pattern must be rejected");
    assert!(format!("{error}").contains("invalid symbol"));
}

#[test]
fn decode_secondary_build_djw_decoder_table_validates_inputs() {
    let short = build_djw_decoder_table(&[1u8, 2u8], 5, DJW_MAX_CODELEN)
        .err()
        .expect("too few code lengths must be rejected");
    assert!(format!("{short}").contains("too short"));

    let over = build_djw_decoder_table(&[21u8; 4], 4, DJW_MAX_CODELEN)
        .err()
        .expect("over-long code lengths must be rejected");
    assert!(format!("{over}").contains("exceeds max"));

    let empty = build_djw_decoder_table(&[0u8; 4], 4, DJW_MAX_CODELEN)
        .err()
        .expect("all-zero code lengths must be rejected");
    assert!(format!("{empty}").contains("no symbols"));

    let table = build_djw_decoder_table(&[1u8, 1u8], 2, DJW_MAX_CODELEN).expect("valid table");
    assert_eq!(table.min_len, 1);
    assert_eq!(table.max_len, 1);
    assert_eq!(table.inorder, vec![0u8, 1u8]);
}

#[test]
fn decode_secondary_djw_update_mtf_moves_to_front_and_bounds_check() {
    let mut values = [10u8, 20, 30];
    let symbol = djw_update_mtf(&mut values, 2).expect("move-to-front");
    assert_eq!(symbol, 30);
    assert_eq!(values, [30u8, 10, 20]);

    let error =
        djw_update_mtf(&mut [1u8, 2, 3], 5).expect_err("out-of-range mtf index must be rejected");
    assert!(format!("{error}").contains("out of bounds"));
}

#[test]
fn decode_secondary_init_djw_clen_mtf_fills_and_guards_short_buffer() {
    let mut short = [0u8; 3];
    init_djw_clen_mtf(&mut short);
    assert_eq!(short, [0u8; 3], "short buffer must be left untouched");

    let mut full = [0u8; DJW_TOTAL_CODES];
    init_djw_clen_mtf(&mut full);
    assert_eq!(full[0], 0);
    assert_eq!(&full[1..6], &[4u8, 5, 6, 7, 8]);
}

#[test]
fn decode_secondary_djw_count_byte_frequencies_counts_bytes() {
    let freq = djw_count_byte_frequencies(b"aab");
    assert_eq!(freq[usize::from(b'a')], 2);
    assert_eq!(freq[usize::from(b'b')], 1);
    assert_eq!(freq[0], 0);
}

#[test]
fn decode_secondary_djw_build_prefix_lengths_handles_empty_and_single_symbol() {
    finishes_within_deadline(|| {
        let empty = djw_build_prefix_lengths(&[], DJW_MAX_CODELEN)
            .expect_err("empty frequencies must fail");
        assert!(format!("{empty}").contains("empty frequency"));

        // A single non-zero frequency exercises the heap_last == 1 rebalance path.
        let (lengths, total_bits) =
            djw_build_prefix_lengths(&[5u32, 0, 0], DJW_MAX_CODELEN).expect("single-symbol prefix");
        assert_eq!(lengths.len(), 3);
        assert!(lengths[0] > 0);
        assert!(lengths[1] == 0 || lengths[2] > 0);
        assert!(total_bits > 0);
    });
}

#[test]
fn decode_secondary_djw_build_codes_from_lengths_validates() {
    let none =
        djw_build_codes_from_lengths(&[0u8, 0], DJW_MAX_CODELEN).expect_err("no symbols must fail");
    assert!(format!("{none}").contains("no symbols"));

    let over = djw_build_codes_from_lengths(&[5u8, 3], 4).expect_err("over-long lengths must fail");
    assert!(format!("{over}").contains("configured maximum"));

    let codes = djw_build_codes_from_lengths(&[1u8, 2, 2], DJW_MAX_CODELEN).expect("valid codes");
    assert_eq!(codes.len(), 3);
}

#[test]
fn decode_secondary_fgk_state_new_rejects_zero_alphabet() {
    let error = FgkState::new(0)
        .err()
        .expect("zero alphabet must be rejected");
    assert!(format!("{error}").contains("total node count"));
}

#[test]
fn decode_secondary_fgk_round_trips() {
    // Repeats over a small alphabet drive many adaptive weight updates and
    // block promotions in the FGK tree, round-tripping end to end.
    let input = b"ABAB".repeat(40);
    let payload = xdelta_fgk_compress(&input).expect("compress fgk");
    let decoded = decode_fgk_secondary(&payload, input.len()).expect("decode fgk");
    assert_eq!(decoded, input);
}

#[test]
fn xdelta_fgk_compress_matches_the_reference_when_a_zero_weight_parent_is_promoted() {
    finishes_within_deadline(|| {
        // Each input drives the FGK tree through xdelta3-fgk.h's "parent of the remaining zeros"
        // promote branch (the branch is skipped or taken differently by a wrong condition, which
        // changes the code lengths). Expected bytes come from an independent transliteration of
        // xdelta3-fgk.h; they are not derived from this crate.
        let cases: [(&[u8], &[u8]); 4] = [
            (&[0, 1, 0, 2, 2, 1, 1], &[0x00, 0x00, 0x02, 0xc0, 0x16]),
            (&[0, 0, 1, 1, 1, 0], &[0x00, 0x01, 0xa8]),
            (&[0, 0, 0, 1, 1, 1, 0], &[0x00, 0x03, 0xd0]),
            (&[0, 0, 1, 2, 2], &[0x00, 0x01, 0x00, 0x40]),
        ];
        for (input, expected) in cases {
            let payload = xdelta_fgk_compress(input).expect("compress fgk");
            assert_eq!(payload, expected, "input {input:?}");
            assert_eq!(
                decode_fgk_secondary(expected, input.len()).expect("decode fgk"),
                input,
                "input {input:?}"
            );
        }
    });
}

#[test]
fn decode_secondary_fgk_reaches_end_of_input() {
    let payload = xdelta_fgk_compress(b"AB").expect("compress fgk");
    // payload.len() * 8 is the maximum symbol count the bitstream could yield;
    // since FGK symbols cost more than one bit, the decoder must run dry first.
    let error = decode_fgk_secondary(&payload, payload.len() * 8)
        .expect_err("over-long declared output must exhaust the input");
    assert!(format!("{error}").contains("end of input"));
}

#[test]
fn decode_secondary_try_decode_xdelta_djw_sections_handles_flags() {
    let original = b"abcabcabcabcabcabcabc".to_vec();
    let djw = xdelta_djw_compress(&original, DjwSectionKind::Data).expect("compress djw");
    let mut data_section = Vec::new();
    encode_varint_raw(&mut data_section, original.len() as u64);
    data_section.extend_from_slice(&djw);

    let inst = b"raw-inst".to_vec();
    let addr = b"raw-addr".to_vec();
    let (data, decoded_inst, decoded_addr) =
        try_decode_xdelta_djw_sections(&data_section, &inst, &addr, DELTA_DATA_COMP)
            .expect("decode djw sections");
    assert_eq!(data, original);
    assert_eq!(decoded_inst, inst);
    assert_eq!(decoded_addr, addr);
}

#[test]
fn decode_secondary_try_decode_xdelta_fgk_sections_handles_flags() {
    let original = b"ABABABABABABABABABAB".to_vec();
    let fgk = xdelta_fgk_compress(&original).expect("compress fgk");
    let mut data_section = Vec::new();
    encode_varint_raw(&mut data_section, original.len() as u64);
    data_section.extend_from_slice(&fgk);

    let inst = b"raw-inst".to_vec();
    let addr = b"raw-addr".to_vec();
    let (data, decoded_inst, decoded_addr) =
        try_decode_xdelta_fgk_sections(&data_section, &inst, &addr, DELTA_DATA_COMP)
            .expect("decode fgk sections");
    assert_eq!(data, original);
    assert_eq!(decoded_inst, inst);
    assert_eq!(decoded_addr, addr);
}

fn empty_window_index() -> WindowIndex {
    WindowIndex {
        source_kind: None,
        source_segment_size: 0,
        source_segment_position: 0,
        target_window_size: 0,
        delta_indicator: 0,
        checksum: None,
        data_start: 0,
        data_len: 0,
        inst_start: 0,
        inst_len: 0,
        addr_start: 0,
        addr_len: 0,
        output_offset: 0,
    }
}

#[test]
fn xdelta_djw_compress_rejects_an_empty_section() {
    let error = xdelta_djw_compress(&[], DjwSectionKind::Data)
        .expect_err("an empty section must be rejected");
    assert!(
        format!("{error}").contains("requires non-empty input"),
        "unexpected error: {error}"
    );
}

#[test]
fn djw_select_groups_and_sector_size_covers_every_size_bucket() {
    let cases: [(DjwSectionKind, usize, (usize, usize)); 18] = [
        (DjwSectionKind::Data, 999, (1, 0)),
        (DjwSectionKind::Data, 3_999, (2, 10)),
        (DjwSectionKind::Data, 6_999, (3, 10)),
        (DjwSectionKind::Data, 9_999, (4, 10)),
        (DjwSectionKind::Data, 24_999, (5, 10)),
        (DjwSectionKind::Data, 49_999, (7, 20)),
        (DjwSectionKind::Data, 99_999, (8, 30)),
        (DjwSectionKind::Data, 100_000, (8, 70)),
        (DjwSectionKind::Inst, 6_999, (1, 0)),
        (DjwSectionKind::Inst, 9_999, (2, 50)),
        (DjwSectionKind::Inst, 24_999, (3, 50)),
        (DjwSectionKind::Inst, 49_999, (6, 40)),
        (DjwSectionKind::Inst, 50_000, (8, 40)),
        (DjwSectionKind::Addr, 8_999, (1, 0)),
        (DjwSectionKind::Addr, 24_999, (2, 130)),
        (DjwSectionKind::Addr, 49_999, (3, 130)),
        (DjwSectionKind::Addr, 99_999, (5, 130)),
        (DjwSectionKind::Addr, 100_000, (7, 130)),
    ];

    for (kind, input_size, expected) in cases {
        let selected =
            djw_select_groups_and_sector_size(input_size, kind).expect("select group layout");
        assert_eq!(selected, expected, "input size {input_size}");
    }
}

#[test]
fn xdelta_djw_compress_multi_group_rejects_invalid_parameters() {
    let section = vec![7u8; 100];

    let single = xdelta_djw_compress_multi_group(&section, 1, 10)
        .expect_err("a single group must be rejected");
    assert!(format!("{single}").contains("invalid group count"));

    let too_many = xdelta_djw_compress_multi_group(&section, DJW_MAX_GROUPS + 1, 10)
        .expect_err("more than DJW_MAX_GROUPS must be rejected");
    assert!(format!("{too_many}").contains("invalid group count"));

    let unaligned = xdelta_djw_compress_multi_group(&section, 2, 7)
        .expect_err("a sector size off the multiple must be rejected");
    assert!(format!("{unaligned}").contains("invalid sector size"));

    let oversized = xdelta_djw_compress_multi_group(&section, 2, DJW_SECTORSZ_MAX + 5)
        .expect_err("a sector size over the maximum must be rejected");
    assert!(format!("{oversized}").contains("invalid sector size"));
}

#[test]
fn djw_bit_writer_rejects_invalid_bits_widths_and_values() {
    let mut writer = DjwBitWriter::new();

    let bit = writer
        .write_bit(2)
        .expect_err("a non-bit value must be rejected");
    assert!(format!("{bit}").contains("non-bit value"));

    let zero_width = writer
        .write_bits(0, 0)
        .expect_err("a zero bit width must be rejected");
    assert!(format!("{zero_width}").contains("invalid bit width"));

    let wide = writer
        .write_bits(usize::BITS as usize, 0)
        .expect_err("a bit width at the usize width must be rejected");
    assert!(format!("{wide}").contains("invalid bit width"));

    let out_of_range = writer
        .write_bits(2, 4)
        .expect_err("a value wider than its field must be rejected");
    assert!(format!("{out_of_range}").contains("out of range"));
}

#[test]
fn lzma_status_name_maps_every_known_status() {
    use liblzma_sys as lzma_sys;

    let cases = [
        (lzma_sys::LZMA_OK, "ok"),
        (lzma_sys::LZMA_STREAM_END, "stream end"),
        (lzma_sys::LZMA_MEM_ERROR, "memory allocation failed"),
        (lzma_sys::LZMA_MEMLIMIT_ERROR, "memory limit reached"),
        (lzma_sys::LZMA_FORMAT_ERROR, "format error"),
        (lzma_sys::LZMA_OPTIONS_ERROR, "unsupported options"),
        (lzma_sys::LZMA_DATA_ERROR, "input data error"),
        (lzma_sys::LZMA_BUF_ERROR, "output buffer too small"),
        (lzma_sys::LZMA_PROG_ERROR, "programming error"),
    ];
    for (status, name) in cases {
        assert_eq!(lzma_status_name(status), name);
    }
    assert_eq!(lzma_status_name(lzma_sys::LZMA_NO_CHECK), "unknown error");
}

#[test]
fn xdelta_lzma_section_has_stream_header_reads_the_payload_prefix() {
    // A truncated varint has no payload offset to look behind.
    assert!(!xdelta_lzma_section_has_stream_header(&[0x80]));

    let mut with_magic = Vec::new();
    encode_varint_raw(&mut with_magic, 16);
    with_magic.extend_from_slice(XZ_MAGIC_BYTES);
    assert!(xdelta_lzma_section_has_stream_header(&with_magic));

    let mut without_magic = Vec::new();
    encode_varint_raw(&mut without_magic, 16);
    without_magic.extend_from_slice(b"not-xz");
    assert!(!xdelta_lzma_section_has_stream_header(&without_magic));
}

#[test]
fn window_win_indicator_maps_every_source_kind() {
    let mut window = empty_window_index();

    window.source_kind = Some(WindowSourceKind::Source);
    assert_eq!(window_win_indicator(&window), WIN_SOURCE);

    window.source_kind = Some(WindowSourceKind::Target);
    assert_eq!(window_win_indicator(&window), WIN_TARGET);

    window.source_kind = None;
    assert_eq!(window_win_indicator(&window), 0);

    window.checksum = Some(0x1234_5678);
    assert_eq!(window_win_indicator(&window), WIN_CHECKSUM);
}

#[test]
fn decode_xdelta_lzma_section_rejects_a_size_over_the_window_ceiling() {
    let mut section = Vec::new();
    encode_varint_raw(&mut section, 4_096);
    section.extend_from_slice(XZ_MAGIC_BYTES);

    let mut decoder = XdeltaLzmaSectionDecoder::new();
    let error = decode_xdelta_lzma_section_with_state(&section, true, &mut decoder, 16)
        .expect_err("a declared size over the window ceiling must be rejected");
    assert!(
        format!("{error}").contains("bounds it to 16"),
        "unexpected error: {error}"
    );
}

#[test]
fn decode_xdelta_lzma_section_passes_uncompressed_sections_through() {
    let mut decoder = XdeltaLzmaSectionDecoder::new();
    let section = b"plain-section".to_vec();
    let decoded = decode_xdelta_lzma_section_with_state(&section, false, &mut decoder, 16)
        .expect("uncompressed passthrough");
    assert_eq!(decoded, section);
}

#[test]
fn decode_djw_bits_reaches_end_of_input() {
    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    let error = decode_djw_bits(&mut state, &[], &mut pos, DJW_GROUP_BITS)
        .expect_err("an empty input must reach end of input");
    assert!(format!("{error}").contains("end of input"));
}

#[test]
fn build_djw_decoder_table_rejects_a_symbol_index_beyond_u8() {
    let error = build_djw_decoder_table(&[1u8; 300], 300, DJW_MAX_CODELEN)
        .err()
        .expect("an alphabet larger than u8 must be rejected");
    assert!(format!("{error}").contains("symbol index exceeded u8"));
}

#[test]
fn decode_djw_symbol_rejects_an_offset_past_the_caller_maximum() {
    let table = build_djw_decoder_table(&[1u8, 1u8], 2, DJW_MAX_CODELEN).expect("build table");
    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    // Bit 1 decodes to symbol 1, which the caller's max_symbol of 0 excludes.
    let error = decode_djw_symbol(&mut state, &[0x01], &mut pos, &table, 0)
        .expect_err("a symbol past max_symbol must be rejected");
    assert!(format!("{error}").contains("invalid symbol"));
}

#[test]
fn decode_djw_symbol_rejects_a_code_below_the_table_base() {
    // A hand-built table whose base exceeds the codes its limit admits: the
    // decoder must bail instead of indexing below the inorder table.
    let table = DjwDecodeTable {
        inorder: vec![0u8, 1u8],
        base: vec![0, 5, 0, 0],
        limit: vec![0, 1, 0, 0],
        min_len: 1,
        max_len: 2,
    };
    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    let error = decode_djw_symbol(&mut state, &[0x00], &mut pos, &table, DJW_ALPHABET_SIZE)
        .expect_err("a code below the table base must be rejected");
    assert!(format!("{error}").contains("invalid symbol"));
}

#[test]
fn djw_build_prefix_lengths_rejects_all_zero_frequencies() {
    let error = djw_build_prefix_lengths(&[0u32; 4], DJW_MAX_CODELEN)
        .expect_err("all-zero frequencies must be rejected");
    assert!(format!("{error}").contains("at least one symbol"));
}

#[test]
fn djw_build_prefix_lengths_rejects_a_frequency_sum_overflow() {
    let error = djw_build_prefix_lengths(&[u32::MAX, u32::MAX, u32::MAX], DJW_MAX_CODELEN)
        .expect_err("a u32 frequency sum overflow must be rejected");
    assert!(format!("{error}").contains("frequency sum overflowed"));
}

#[test]
fn djw_build_prefix_lengths_rescales_until_codes_fit_the_limit() {
    finishes_within_deadline(|| {
        // The first tree puts the two rarest symbols at depth 3; the builder halves
        // the frequencies until every code fits the 2-bit limit.
        let (lengths, total_bits) =
            djw_build_prefix_lengths(&[1u32, 1, 1, 5], 2).expect("rescaled prefix lengths");
        assert_eq!(lengths, vec![2u8, 2, 2, 2]);
        assert!(total_bits > 0);
    });
}

#[test]
fn djw_update_1_2_rejects_an_overflowing_symbol_buffer() {
    let mut mtf_run = 5usize;
    let mut mtf_index = 0usize;
    let mut mtf_symbols = [0u8; 1];
    let mut frequencies = [0u32; 2];
    let error = djw_update_1_2(
        &mut mtf_run,
        &mut mtf_index,
        &mut mtf_symbols,
        &mut frequencies,
    )
    .expect_err("a run longer than the symbol buffer must be rejected");
    assert!(format!("{error}").contains("mtf symbol buffer overflowed"));
}

#[test]
fn djw_compute_mtf_1_2_rejects_a_symbol_outside_the_mtf_table() {
    let mut prefix = DjwPrefix::new(vec![9u8]);
    let mut mtf_values = [0u8, 1, 2];
    let mut frequencies = [0u32; 8];
    let error = djw_compute_mtf_1_2(&mut prefix, &mut mtf_values, &mut frequencies, 4)
        .expect_err("a symbol outside the MTF table must be rejected");
    assert!(format!("{error}").contains("missing from MTF table"));
}

#[test]
fn djw_compute_mtf_1_2_flushes_a_run_before_a_new_symbol() {
    let mut prefix = DjwPrefix::new(vec![0u8, 0, 1]);
    let mut mtf_values = [0u8, 1];
    let mut frequencies = [0u32; 8];
    djw_compute_mtf_1_2(&mut prefix, &mut mtf_values, &mut frequencies, 4).expect("compute mtf");
    assert_eq!(prefix.mcount, 2);
    assert_eq!(&prefix.mtfsym[..prefix.mcount], &[1u8, 2u8]);
}

#[test]
fn djw_compute_mtf_1_2_flushes_a_trailing_run() {
    let mut prefix = DjwPrefix::new(vec![0u8, 0]);
    let mut mtf_values = [0u8, 1];
    let mut frequencies = [0u32; 8];
    djw_compute_mtf_1_2(&mut prefix, &mut mtf_values, &mut frequencies, 4).expect("compute mtf");
    assert_eq!(prefix.mcount, 1);
    assert_eq!(prefix.mtfsym[0], DJW_RUN_1 as u8);
}

#[test]
fn djw_compute_mtf_1_2_rejects_a_symbol_past_the_declared_range() {
    let mut prefix = DjwPrefix::new(vec![3u8]);
    let mut mtf_values = [0u8, 1, 2, 3];
    let mut frequencies = [0u32; 8];
    let error = djw_compute_mtf_1_2(&mut prefix, &mut mtf_values, &mut frequencies, 1)
        .expect_err("an MTF offset past the declared symbol count must be rejected");
    assert!(format!("{error}").contains("exceeded expected range"));
}

#[test]
fn djw_compute_mtf_1_2_rejects_an_overflowing_output_buffer() {
    // `mtfsym` is deliberately one slot short of the two symbols this prefix
    // encodes, so the second write must be refused.
    let mut prefix = DjwPrefix {
        symbol: vec![1u8, 2u8],
        mtfsym: vec![0u8; 1],
        mcount: 0,
        skip_offset: 0,
    };
    let mut mtf_values = [0u8, 1, 2];
    let mut frequencies = [0u32; 8];
    let error = djw_compute_mtf_1_2(&mut prefix, &mut mtf_values, &mut frequencies, 4)
        .expect_err("an overflowing MTF output buffer must be rejected");
    assert!(format!("{error}").contains("mtf output overflowed"));
}

fn fgk_round_trip(alphabet_size: usize, symbols: &[usize]) -> Vec<usize> {
    let mut encoder = FgkState::new(alphabet_size).expect("fgk encoder");
    let mut bits = Vec::new();
    for &symbol in symbols {
        let mut remaining = encoder.fgk_encode_data(symbol).expect("fgk encode symbol");
        while remaining != 0 {
            remaining -= 1;
            bits.push(encoder.fgk_get_encoded_bit().expect("fgk encoded bit"));
        }
    }

    let mut decoder = FgkState::new(alphabet_size).expect("fgk decoder");
    let mut decoded = Vec::with_capacity(symbols.len());
    for bit in bits {
        if decoder.fgk_decode_bit(bit).expect("fgk decode bit") {
            decoded.push(usize::from(
                decoder.fgk_decode_data().expect("fgk decode data"),
            ));
        }
    }
    decoded
}

#[test]
fn fgk_state_round_trips_over_small_alphabets() {
    for alphabet_size in [2usize, 3, 4, 8] {
        let symbols: Vec<usize> = (0..40).map(|index| index % alphabet_size).collect();
        assert_eq!(
            fgk_round_trip(alphabet_size, &symbols),
            symbols,
            "alphabet size {alphabet_size}"
        );
    }
}

#[test]
fn fgk_state_new_rejects_a_block_count_overflow() {
    let error = FgkState::new(usize::MAX / 4 + 100)
        .err()
        .expect("an alphabet whose block count overflows must be rejected");
    assert!(format!("{error}").contains("block count overflowed"));
}

#[test]
fn fgk_decode_bit_rejects_a_non_bit_value() {
    let mut state = FgkState::new(4).expect("fgk state");
    let error = state
        .fgk_decode_bit(2)
        .expect_err("a non-bit value must be rejected");
    assert!(format!("{error}").contains("invalid bit"));
}

#[test]
fn fgk_decode_bit_rejects_an_overflowing_coded_bit_buffer() {
    // A three-symbol alphabet buffers at most three zero-frequency bits; the
    // fourth has nowhere to go.
    let mut state = FgkState::new(3).expect("fgk state");
    for _ in 0..3 {
        state.fgk_decode_bit(0).expect("buffered zero-weight bit");
    }
    let error = state
        .fgk_decode_bit(0)
        .expect_err("a fourth buffered bit must be rejected");
    assert!(format!("{error}").contains("coded bit buffer overflowed"));
}

#[test]
fn fgk_decode_bit_rejects_a_leaf_without_a_right_child() {
    let mut state = FgkState::new(2).expect("fgk state");
    assert!(state.fgk_decode_bit(0).expect("first symbol bit"));
    assert_eq!(state.fgk_decode_data().expect("first symbol"), 0);
    // The 1 bit walks to the weighted leaf; a second 1 bit has no child left.
    assert!(state.fgk_decode_bit(1).expect("walk to the weighted leaf"));
    let error = state
        .fgk_decode_bit(1)
        .expect_err("descending past a leaf must be rejected");
    assert!(format!("{error}").contains("missing right child"));
}

#[test]
fn fgk_get_encoded_bit_rejects_an_empty_buffer() {
    let mut state = FgkState::new(4).expect("fgk state");
    let error = state
        .fgk_get_encoded_bit()
        .expect_err("an empty encoded bit buffer must be rejected");
    assert!(format!("{error}").contains("encoded bit buffer was empty"));
}

#[test]
fn fgk_symbol_indexes_are_bounds_checked() {
    let state = FgkState::new(4).expect("fgk state");
    let lookup = state
        .fgk_find_nth_zero(9)
        .expect_err("an index past the alphabet must be rejected");
    assert!(format!("{lookup}").contains("exceeds alphabet size 4"));

    let mut state = state;
    let encode = state
        .fgk_encode_data(9)
        .expect_err("an index past the alphabet must be rejected");
    assert!(format!("{encode}").contains("exceeds alphabet size 4"));
}

#[test]
fn fgk_find_nth_zero_fails_once_a_symbol_left_the_zero_list() {
    let mut state = FgkState::new(4).expect("fgk state");
    state.fgk_encode_data(0).expect("encode symbol 0");
    let error = state
        .fgk_find_nth_zero(0)
        .expect_err("a symbol already off the zero list must be rejected");
    assert!(format!("{error}").contains("zero list traversal failed"));
}

#[test]
fn vcdiff_handler_probes_by_extension() {
    let handler = VcdiffPatchHandler::new(&VCDIFF);
    assert!(matches!(
        handler.probe(Path::new("update.vcdiff")),
        ProbeConfidence::Extension
    ));
    assert_eq!(handler.descriptor().name, "VCDIFF");
}

#[test]
fn vcdiff_handler_validate_reapplies_the_patch() {
    let input = b"hello old world";
    let patch_bytes = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: WIN_SOURCE,
            source_segment_size: Some(input.len() as u64),
            source_segment_position: Some(0),
            target_window_size: 15,
            checksum: None,
            data: b"new".to_vec(),
            inst: vec![22, 4, 22],
            addr: encode_all_varints(&[0, 9]),
        }],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, &patch_bytes).expect("write patch");

    let handler = VcdiffPatchHandler::new(&VCDIFF);
    let report = handler
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context(),
        )
        .expect("validate patch");
    assert_eq!(report.status, OperationStatus::Succeeded);
}

#[test]
fn parse_patch_rejects_malformed_headers() {
    let bad_magic = parse_patch(&mut Cursor::new(vec![0xD6, 0xC3, 0x00, 0x00]))
        .expect_err("a bad magic must be rejected");
    assert!(format!("{bad_magic}").contains("invalid VCDIFF header magic"));

    let bad_version = parse_patch(&mut Cursor::new(vec![0xD6, 0xC3, 0xC4, 0x01, 0x00]))
        .expect_err("an unsupported version byte must be rejected");
    assert!(format!("{bad_version}").contains("version byte 0x01"));

    let bad_flags = parse_patch(&mut Cursor::new(vec![0xD6, 0xC3, 0xC4, 0x00, 0x08]))
        .expect_err("unknown header flags must be rejected");
    assert!(format!("{bad_flags}").contains("header flags 0x08"));
}

#[test]
fn parse_patch_rejects_application_headers_past_eof() {
    for declared_len in [4, 1 << 30] {
        let mut bytes = vec![0xD6, 0xC3, 0xC4, 0, HDR_APP_HEADER];
        encode_varint(&mut bytes, declared_len);
        bytes.extend_from_slice(b"abc");
        let error = parse_patch(&mut Cursor::new(bytes)).expect_err("truncated application header");
        assert!(matches!(error, RomWeaverError::Validation(_)));
        assert!(error.to_string().contains("extends past"), "{error}");
    }
}

#[test]
fn parse_patch_reads_application_header_at_eof() {
    for header in [b"".as_slice(), b"abc".as_slice()] {
        let mut bytes = vec![0xD6, 0xC3, 0xC4, 0, HDR_APP_HEADER];
        encode_varint(&mut bytes, header.len() as u64);
        bytes.extend_from_slice(header);
        let parsed = parse_patch(&mut Cursor::new(bytes)).expect("complete application header");
        assert_eq!(parsed.app_header.as_deref(), Some(header));
        assert!(parsed.windows.is_empty());
    }
}

#[test]
fn parse_patch_rejects_malformed_window_headers() {
    let bad_win = parse_patch(&mut Cursor::new(vec![0xD6, 0xC3, 0xC4, 0x00, 0x00, 0x08]))
        .expect_err("unknown window flags must be rejected");
    assert!(format!("{bad_win}").contains("window flags 0x08"));

    let both_sources = parse_patch(&mut Cursor::new(vec![
        0xD6,
        0xC3,
        0xC4,
        0x00,
        0x00,
        WIN_SOURCE | WIN_TARGET,
    ]))
    .expect_err("a window naming both source kinds must be rejected");
    assert!(format!("{both_sources}").contains("both VCD_SOURCE and VCD_TARGET"));

    // win_indicator, delta_encoding_len, target_window_size, delta_indicator
    let bad_delta = parse_patch(&mut Cursor::new(vec![
        0xD6, 0xC3, 0xC4, 0x00, 0x00, 0x00, 0x05, 0x04, 0x08,
    ]))
    .expect_err("unknown delta section flags must be rejected");
    assert!(format!("{bad_delta}").contains("delta section flags 0x08"));

    // The same window with a deliberately wrong delta encoding length.
    let length_mismatch = parse_patch(&mut Cursor::new(vec![
        0xD6, 0xC3, 0xC4, 0x00, 0x00, 0x00, 0x63, 0x04, 0x00, 0x00, 0x00, 0x00,
    ]))
    .expect_err("a delta encoding length mismatch must be rejected");
    assert!(format!("{length_mismatch}").contains("delta encoding length mismatch"));
}

#[test]
fn apply_patch_bytes_rejects_custom_code_tables() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_CODE_TABLE,
        code_table_near: Some(4),
        code_table_same: Some(3),
        code_table_data: vec![0u8; 8],
        ..Default::default()
    });

    let error = apply_patch_bytes(b"", &patch_bytes)
        .expect_err("a custom code table must be rejected in memory");
    assert!(format!("{error}").contains("does not support custom code tables"));
}

#[test]
fn apply_patch_bytes_supports_source_free_and_target_windows() {
    let patch_bytes = build_patch(TestPatch {
        windows: vec![
            TestWindow {
                win_indicator: 0,
                source_segment_size: None,
                source_segment_position: None,
                target_window_size: 3,
                checksum: None,
                data: b"abc".to_vec(),
                inst: vec![4],
                addr: Vec::new(),
            },
            TestWindow {
                win_indicator: WIN_TARGET,
                source_segment_size: Some(3),
                source_segment_position: Some(0),
                target_window_size: 3,
                checksum: None,
                data: b"def".to_vec(),
                inst: vec![4],
                addr: Vec::new(),
            },
        ],
        ..Default::default()
    });

    let output = apply_patch_bytes(b"", &patch_bytes).expect("apply target-window patch");
    assert_eq!(output, b"abcdef");
}

#[test]
fn vcdiff_output_size_sums_the_window_targets() {
    let patch_bytes = build_patch(TestPatch {
        windows: vec![
            TestWindow {
                win_indicator: 0,
                source_segment_size: None,
                source_segment_position: None,
                target_window_size: 3,
                checksum: None,
                data: b"abc".to_vec(),
                inst: vec![4],
                addr: Vec::new(),
            },
            TestWindow {
                win_indicator: 0,
                source_segment_size: None,
                source_segment_position: None,
                target_window_size: 2,
                checksum: None,
                data: b"de".to_vec(),
                inst: vec![3],
                addr: Vec::new(),
            },
        ],
        ..Default::default()
    });

    assert_eq!(
        vcdiff_output_size(&patch_bytes).expect("read output size"),
        5
    );
}

#[test]
fn apply_patch_bytes_accepts_an_lzma_header_without_compressed_sections() {
    // The LZMA guard only rejects patches whose sections actually carry an xz
    // stream; a secondary header with `delta_indicator == 0` must still apply.
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_SECONDARY,
        secondary_id: Some(XDELTA_LZMA_SECONDARY_ID),
        windows: vec![TestWindow {
            win_indicator: 0,
            source_segment_size: None,
            source_segment_position: None,
            target_window_size: 3,
            checksum: None,
            data: b"abc".to_vec(),
            inst: vec![4],
            addr: Vec::new(),
        }],
        ..Default::default()
    });

    let output = apply_patch_bytes(b"", &patch_bytes).expect("apply uncompressed lzma patch");
    assert_eq!(output, b"abc");
}

#[test]
fn create_progress_emit_band_treats_zero_total_as_complete() {
    let (context, sink) = recording_context(1);
    let progress = CreateProgress::new(&context, "xdelta");
    progress.emit_band(0.0, CREATE_ENCODE_BAND_END, 0, 0);
    // A second emission at the same percent is deduplicated, so the band end is
    // the highest percent this progress can report.
    progress.emit_band(0.0, CREATE_ENCODE_BAND_END, 1, 1);

    let percents: Vec<_> = sink.snapshot().iter().map(|event| event.percent).collect();
    assert_eq!(percents, vec![Some(CREATE_ENCODE_BAND_END as f32)]);
}

#[test]
fn emit_native_instructions_encodes_runs() {
    let target = vec![0x5Au8; 16];
    let mut window = WindowEncoder::new(None, false);
    emit_native_instructions(&mut window, &target, &[Instruction::Run { len: 16 }]);
    let sections = window.finish_sections(Some(&target));
    // A run carries its repeated byte in the data section, not the full target.
    assert_eq!(sections.data_section, vec![0x5Au8]);
    assert_eq!(sections.target_len, 16);
}

#[test]
fn build_native_window_emits_a_single_add_at_level_zero() {
    let options = CompressOptions {
        level: 0,
        checksum: false,
        secondary: SecondaryCompression::None,
        ..CompressOptions::default()
    };

    let target = b"level zero target".to_vec();
    let window = build_native_window(&[], 0, &target, &options).expect("build level-0 window");
    assert!(
        window
            .windows(target.len())
            .any(|chunk| chunk == target.as_slice()),
        "the level-0 window must carry the target verbatim"
    );

    let empty = build_native_window(&[], 0, &[], &options).expect("build empty level-0 window");
    assert!(
        empty.len() < window.len(),
        "an empty target must produce a shorter window"
    );
}

#[test]
fn load_patch_for_xdelta_recode_rejects_custom_code_tables() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_CODE_TABLE,
        code_table_near: Some(4),
        code_table_same: Some(3),
        code_table_data: vec![0u8; 8],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let patch_path = temp.join("custom-table.xdelta");
    fs::write(&patch_path, &patch_bytes).expect("write patch");

    let error = load_patch_for_xdelta_recode(&patch_path)
        .expect_err("a custom code table must be rejected by the recoder");
    assert!(format!("{error}").contains("does not support custom code tables"));
}

#[test]
fn recode_rejects_a_baseline_that_already_declares_a_secondary_compressor() {
    let patch_bytes = build_patch(TestPatch {
        header_flags: HDR_SECONDARY,
        secondary_id: Some(XDELTA_DJW_SECONDARY_ID),
        windows: vec![TestWindow {
            win_indicator: 0,
            source_segment_size: None,
            source_segment_position: None,
            target_window_size: 3,
            checksum: None,
            data: b"abc".to_vec(),
            inst: vec![4],
            addr: Vec::new(),
        }],
        ..Default::default()
    });

    let temp = create_temp_dir();
    let patch_path = temp.join("already-secondary.xdelta");
    let output_path = temp.join("recoded.xdelta");
    fs::write(&patch_path, &patch_bytes).expect("write patch");

    let error = recode_patch_with_xdelta_options(
        &patch_path,
        &output_path,
        Some(XDELTA_LZMA_SECONDARY_ID),
        None,
    )
    .expect_err("recoding a compressed baseline must be rejected");
    assert!(format!("{error}").contains("expected an uncompressed baseline patch"));
}

#[test]
fn maybe_compress_xdelta_secondary_sections_declines_short_and_unprofitable_input() {
    let short = b"tiny".to_vec();
    let (djw_short, djw_short_flag) =
        maybe_compress_xdelta_djw_section(&short, DjwSectionKind::Data).expect("short djw section");
    assert!(!djw_short_flag);
    assert_eq!(djw_short.as_ref(), short.as_slice());

    let (fgk_short, fgk_short_flag) =
        maybe_compress_xdelta_fgk_section(&short).expect("short fgk section");
    assert!(!fgk_short_flag);
    assert_eq!(fgk_short.as_ref(), short.as_slice());

    // Twelve distinct bytes cost more in prefix tables than the symbols save, so
    // both encoders must hand the section back uncompressed.
    let incompressible: Vec<u8> = (0..12u8).collect();
    let (djw, djw_flag) = maybe_compress_xdelta_djw_section(&incompressible, DjwSectionKind::Data)
        .expect("djw section");
    assert!(!djw_flag);
    assert_eq!(djw.as_ref(), incompressible.as_slice());

    let (fgk, fgk_flag) = maybe_compress_xdelta_fgk_section(&incompressible).expect("fgk section");
    assert!(!fgk_flag);
    assert_eq!(fgk.as_ref(), incompressible.as_slice());
}

#[test]
fn move_or_copy_file_reports_a_destination_it_cannot_write() {
    let temp = create_temp_dir();
    let from = temp.join("source.bin");
    let to = temp.join("destination");
    fs::write(&from, b"payload").expect("write source");
    fs::create_dir(&to).expect("create destination directory");

    let error =
        move_or_copy_file(&from, &to).expect_err("moving onto a directory must fail on both paths");
    assert!(
        matches!(error, RomWeaverError::IoPath { .. }),
        "unexpected: {error}"
    );
    assert!(from.exists(), "the source must survive a failed move");
}

#[test]
fn apply_patch_bytes_copies_borrowed_source_and_prior_target_segments() {
    let patch = build_patch(TestPatch {
        windows: vec![
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(3),
                source_segment_position: Some(2),
                target_window_size: 3,
                checksum: None,
                data: Vec::new(),
                inst: vec![19, 3],
                addr: vec![0],
            },
            TestWindow {
                win_indicator: WIN_TARGET,
                source_segment_size: Some(2),
                source_segment_position: Some(1),
                target_window_size: 2,
                checksum: None,
                data: Vec::new(),
                inst: vec![19, 2],
                addr: vec![0],
            },
        ],
        ..Default::default()
    });
    assert_eq!(apply_patch_bytes(b"abcdef", &patch).unwrap(), b"cdede");
}

#[test]
fn apply_patch_bytes_rejects_invalid_borrowed_segment_ranges() {
    for kind in [WIN_SOURCE, WIN_TARGET] {
        for (position, size) in [(2, 2), (4, 0), (u64::MAX, 1)] {
            let patch = build_patch(TestPatch {
                windows: vec![TestWindow {
                    win_indicator: kind,
                    source_segment_size: Some(size),
                    source_segment_position: Some(position),
                    target_window_size: 1,
                    checksum: None,
                    data: b"x".to_vec(),
                    inst: vec![2],
                    addr: Vec::new(),
                }],
                ..Default::default()
            });
            let error = apply_patch_bytes(b"abc", &patch).unwrap_err();
            assert!(error.to_string().contains("segment"), "{error}");
        }
    }
}

// A declared size beyond the plausibility bound is a corrupt patch, not memory pressure.
#[test]
fn apply_patch_bytes_rejects_an_implausible_target_size() {
    let patch = build_patch(TestPatch {
        windows: vec![TestWindow {
            win_indicator: 0,
            source_segment_size: None,
            source_segment_position: None,
            target_window_size: u64::MAX,
            checksum: None,
            data: Vec::new(),
            inst: Vec::new(),
            addr: Vec::new(),
        }],
        ..Default::default()
    });
    let error = apply_patch_bytes(b"", &patch).unwrap_err();
    assert_eq!(
        error.code(),
        Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
        "{error}"
    );
}

fn plain_window(target_window_size: u64, data: &[u8], inst: &[u8], addr: &[u8]) -> TestWindow {
    TestWindow {
        win_indicator: 0,
        source_segment_size: None,
        source_segment_position: None,
        target_window_size,
        checksum: None,
        data: data.to_vec(),
        inst: inst.to_vec(),
        addr: addr.to_vec(),
    }
}

/// Window that rebuilds `hello new world` from `hello old world`: COPY 6 at 0, ADD "new", COPY 6 at 9.
fn hello_source_window(addr: Vec<u8>) -> TestWindow {
    TestWindow {
        win_indicator: WIN_SOURCE,
        source_segment_size: Some(15),
        source_segment_position: Some(0),
        target_window_size: 15,
        checksum: None,
        data: b"new".to_vec(),
        inst: vec![22, 4, 22],
        addr,
    }
}

fn apply_patch_file(
    input: &[u8],
    patch_bytes: &[u8],
    context: &OperationContext,
) -> Result<Vec<u8>> {
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let patch_path = temp.join("update.vcdiff");
    let output_path = temp.join("output.bin");
    fs::write(&input_path, input).expect("write input");
    fs::write(&patch_path, patch_bytes).expect("write patch");
    VcdiffPatchHandler::new(&crate::xdelta::VCDIFF).apply(
        &PatchApplyRequest {
            input: input_path,
            patches: vec![patch_path],
            output: output_path.clone(),
        },
        context,
    )?;
    Ok(fs::read(output_path).expect("read output"))
}

// RFC 3284 section 7 requires every section byte to be consumed; xdelta3 rejects leftovers with
// "extra data section" / "extra address section" (xdelta3-decode.h).
#[test]
fn apply_rejects_unconsumed_section_bytes_on_every_decode_path() {
    let hello = b"hello old world";
    let target_copy_window = TestWindow {
        win_indicator: WIN_TARGET,
        source_segment_size: Some(6),
        source_segment_position: Some(0),
        target_window_size: 6,
        checksum: None,
        data: b"Z".to_vec(),
        inst: vec![22],
        addr: encode_all_varints(&[0]),
    };
    let cases: Vec<(&str, &[u8], Vec<TestWindow>, &str)> = vec![
        (
            "extra data byte",
            b"",
            vec![plain_window(5, b"helloX", &[6], &[])],
            "extra data section",
        ),
        (
            "extra address byte",
            hello,
            vec![hello_source_window(encode_all_varints(&[0, 9, 0]))],
            "extra address section",
        ),
        (
            "extra data byte in a VCD_TARGET window",
            b"",
            vec![plain_window(6, b"abcdef", &[7], &[]), target_copy_window],
            "extra data section",
        ),
    ];
    for (name, input, windows, expected) in cases {
        let patch = build_patch(TestPatch {
            windows,
            ..Default::default()
        });
        let file_error = apply_patch_file(input, &patch, &test_context()).expect_err(name);
        assert!(
            file_error.to_string().contains(expected),
            "{name}: {file_error}"
        );
        let memory_error = apply_patch_bytes(input, &patch).expect_err(name);
        assert!(
            memory_error.to_string().contains(expected),
            "{name}: {memory_error}"
        );
    }
}

#[test]
fn apply_rejects_unconsumed_bytes_in_decompressed_secondary_sections() {
    finishes_within_deadline(|| {
        // A DJW-compressed data section that expands to 4 bytes while the ADD uses only 3.
        let (data_source, _) = generated_secondary_source_and_target();
        let unused_tail_data: Vec<u8> = data_source[..4].to_vec();
        let compressed = xdelta_djw_compress(&unused_tail_data, DjwSectionKind::Data)
            .expect("compress the data section");
        let mut section = Vec::new();
        encode_varint(&mut section, unused_tail_data.len() as u64);
        section.extend_from_slice(&compressed);
        let patch = build_secondary_data_add_patch(XDELTA_DJW_SECONDARY_ID, 3, section);
        let error = apply_patch_file(b"", &patch, &test_context()).expect_err("unused data byte");
        assert!(error.to_string().contains("extra data section"), "{error}");
    });
}

// xdelta3 caps a window at XD3_HARDMAXWINSIZE (64 MiB, xdelta3.h) and rejects it with
// "hard window size exceeded" before allocating anything.
#[test]
fn parse_rejects_target_window_sizes_above_the_window_limit() {
    let handler = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF);
    let cases: [(u64, bool); 4] = [
        (1 << 26, true),
        ((1 << 26) + 1, false),
        (1 << 40, false),
        (u64::MAX, false),
    ];
    for (target_window_size, accepted) in cases {
        let patch = build_patch(TestPatch {
            windows: vec![plain_window(target_window_size, b"hello", &[6], &[])],
            ..Default::default()
        });
        let temp = create_temp_dir();
        let patch_path = temp.join("window.vcdiff");
        fs::write(&patch_path, patch).expect("write patch");
        let result = handler.parse(&patch_path, &test_context());
        if accepted {
            result.expect("a window at the limit parses");
        } else {
            let error = result.expect_err("an oversized window is rejected");
            assert_eq!(
                error.code(),
                Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
                "{target_window_size}: {error}"
            );
        }
    }
}

#[test]
fn apply_rejects_oversized_window_without_allocating_it() {
    let patch = build_patch(TestPatch {
        windows: vec![plain_window(1 << 30, b"hello", &[6], &[])],
        ..Default::default()
    });
    let file_error = apply_patch_file(b"", &patch, &test_context()).expect_err("1 GiB window");
    assert_eq!(
        file_error.code(),
        Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
        "{file_error}"
    );
    apply_patch_bytes(b"", &patch).expect_err("1 GiB window in memory");
}

// xdelta3-decode.h rejects an instruction whose size runs past the target window ("size too
// large"). Without the check a RUN or COPY size read from the patch drives the allocation.
#[test]
fn apply_rejects_instruction_sizes_past_the_target_window() {
    let mut run_size = Vec::new();
    encode_varint(&mut run_size, 50_000_000);
    let mut copy_size = Vec::new();
    encode_varint(&mut copy_size, 40);
    let cases: Vec<(&str, Vec<u8>, TestWindow)> = vec![
        (
            "RUN larger than the window",
            Vec::new(),
            plain_window(10, b"x", &[&[0u8][..], &run_size].concat(), &[]),
        ),
        (
            "ADD larger than the window",
            Vec::new(),
            plain_window(2, b"hello", &[6], &[]),
        ),
        (
            "source COPY larger than the window",
            vec![7u8; 50],
            TestWindow {
                win_indicator: WIN_SOURCE,
                source_segment_size: Some(50),
                source_segment_position: Some(0),
                ..plain_window(10, b"", &[&[19u8][..], &copy_size].concat(), &[0])
            },
        ),
    ];
    for (name, input, window) in cases {
        let patch = build_patch(TestPatch {
            windows: vec![window],
            ..Default::default()
        });
        let file_error = apply_patch_file(&input, &patch, &test_context()).expect_err(name);
        assert!(
            file_error.to_string().contains("too large"),
            "{name}: {file_error}"
        );
        let memory_error = apply_patch_bytes(&input, &patch).expect_err(name);
        assert!(
            memory_error.to_string().contains("too large"),
            "{name}: {memory_error}"
        );
    }
}

#[test]
fn apply_rejects_windows_declaring_an_implausible_total_output() {
    // 17 windows of 64 MiB declare more than the 1 GiB floor of the plausible-output bound.
    let windows = (0..17)
        .map(|_| plain_window(1 << 26, b"", &[], &[]))
        .collect();
    let patch = build_patch(TestPatch {
        windows,
        ..Default::default()
    });
    let error = apply_patch_file(b"", &patch, &test_context()).expect_err("implausible total");
    assert_eq!(
        error.code(),
        Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
        "{error}"
    );
}

// `auto` must only choose a secondary compressor that default xdelta3 builds decode (djw + lzma;
// xdelta3 3.2 and later leave the FGK decoder out by default).
#[test]
fn create_xdelta_patch_mode_auto_never_selects_fgk() {
    finishes_within_deadline(|| {
        let words: [&[u8]; 6] = [
            b"alpha ",
            b"beta ",
            b"gamma ",
            b"\x00\x00\x00\x00",
            b"\xff\xff",
            b"fox ",
        ];
        let temp = create_temp_dir();
        let handler = VcdiffPatchHandler::new(&crate::xdelta::XDELTA);
        let mut state = 0x2545_F491_4F6C_DD1D_u64;
        let mut next = move || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state
        };
        let text = |next: &mut dyn FnMut() -> u64, length: usize| {
            let mut bytes = Vec::new();
            while bytes.len() < length {
                bytes.extend_from_slice(words[(next() % 6) as usize]);
                if next().is_multiple_of(10) {
                    bytes.push((next() & 0xFF) as u8);
                }
            }
            bytes.truncate(length);
            bytes
        };
        for case in 0..24 {
            let source = text(&mut next, [300usize, 1000, 3000][case % 3]);
            let mut modified = source.clone();
            for _ in 0..3 {
                let at = (next() as usize) % modified.len();
                let inserted_len = 100 + (next() % 300) as usize;
                let inserted = text(&mut next, inserted_len);
                modified.splice(at..at, inserted);
            }
            let original = temp.join(format!("source-{case}.bin"));
            let changed = temp.join(format!("modified-{case}.bin"));
            let patch_path = temp.join(format!("patch-{case}.xdelta"));
            fs::write(&original, &source).expect("write source");
            fs::write(&changed, &modified).expect("write modified");
            handler
                .create(
                    &PatchCreateRequest {
                        original,
                        modified: changed,
                        output: patch_path.clone(),
                        format: "xdelta".into(),
                    },
                    &test_context()
                        .with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Auto),
                )
                .expect("create auto xdelta patch");
            let parsed = parse_patch(&mut Cursor::new(fs::read(&patch_path).expect("read patch")))
                .expect("parse created patch");
            assert_ne!(
                parsed.secondary_compressor_id,
                Some(XDELTA_FGK_SECONDARY_ID),
                "case {case} chose FGK"
            );
        }
    });
}

/// Makes the temp file the create flow allocates for secondary compressor `secondary_id` a
/// directory, so writing that candidate fails. The allocator hands out sequential names, so the
/// first few sequence numbers are blocked.
fn block_secondary_candidate(context: &OperationContext, secondary_id: u8) {
    let probe = context.temp_paths().next_path("probe", None);
    let dir = probe.parent().expect("temp namespace dir");
    for sequence in 0..32 {
        fs::create_dir_all(dir.join(format!(
            "vcdiff-create-secondary-{secondary_id}-{sequence:08}.xdelta"
        )))
        .expect("block secondary candidate path");
    }
}

fn create_compressible_xdelta_patch(
    context: &OperationContext,
) -> (Result<rom_weaver_core::OperationReport>, PathBuf, TempGuard) {
    let temp = create_temp_dir();
    let original = temp.join("source.bin");
    let modified = temp.join("modified.bin");
    let output = temp.join("update.xdelta");
    let mut state = 0x2545_F491_4F6C_DD1D_u64;
    let target = (0..20_000)
        .map(|_| {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            b"aaabbcde"[(state >> 60) as usize % 8]
        })
        .collect::<Vec<u8>>();
    fs::write(&original, b"").expect("write source");
    fs::write(&modified, &target).expect("write modified");
    let report = VcdiffPatchHandler::new(&crate::xdelta::XDELTA).create(
        &PatchCreateRequest {
            original,
            modified,
            output: output.clone(),
            format: "xdelta".into(),
        },
        context,
    );
    (report, output, temp)
}

// A forced compressor whose candidate cannot be written must fail the create.
#[test]
fn create_xdelta_patch_forced_secondary_candidate_failure_fails_the_create() {
    let context =
        test_context().with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Lzma);
    block_secondary_candidate(&context, XDELTA_LZMA_SECONDARY_ID);
    let (result, _output, _temp) = create_compressible_xdelta_patch(&context);
    result.expect_err("a forced compressor error fails the create");
}

// Under `auto` the failing candidate is skipped with a warning and the remaining one wins.
#[test]
fn create_xdelta_patch_auto_warns_and_keeps_the_remaining_secondary_candidate() {
    finishes_within_deadline(|| {
        let context =
            test_context().with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Auto);
        block_secondary_candidate(&context, XDELTA_LZMA_SECONDARY_ID);
        let (result, output, _temp) = create_compressible_xdelta_patch(&context);
        let report = result.expect("auto survives one failing candidate");
        assert!(
            report
                .label
                .contains("warning=xdelta secondary compressor 2 failed and was skipped"),
            "{}",
            report.label
        );
        let parsed = parse_patch(&mut Cursor::new(fs::read(&output).expect("read patch")))
            .expect("parse created patch");
        assert_eq!(
            parsed.secondary_compressor_id,
            Some(XDELTA_DJW_SECONDARY_ID)
        );
    });
}

/// BLAKE3-256 of `hello old world` and `hello new world`, taken from the application header
/// xdelta3 3.2.2 wrote for those two files.
const HELLO_OLD_BLAKE3: &str = "0fe3c28afe9e26cc3381af5b3864860407fcb4ec23d309739933cd8cea3d15d2";
const HELLO_NEW_BLAKE3: &str = "b508d502d8248600868637665594ebfd179623a428d0bc09e1decc70b715241e";

fn armored_hello_patch(app_header: String) -> Vec<u8> {
    build_patch(TestPatch {
        header_flags: HDR_APP_HEADER,
        app_header: app_header.into_bytes(),
        windows: vec![hello_source_window(encode_all_varints(&[0, 9]))],
        ..Default::default()
    })
}

fn armored_header(source_digest: &str, target_digest: &str) -> String {
    format!("tgt.bin#{target_digest}//src.bin#{source_digest}/")
}

// xdelta3 armor (xdelta3-main.h): the app header carries BLAKE3 of source and target, checked
// before and after the apply.
#[test]
fn armored_patch_verifies_source_and_target_digests() {
    let ignore = test_context().with_patch_checksum_validation(PatchChecksumValidation::Ignore);
    let good = armored_hello_patch(armored_header(HELLO_OLD_BLAKE3, HELLO_NEW_BLAKE3));
    assert_eq!(
        apply_patch_file(b"hello old world", &good, &test_context()).expect("matching digests"),
        b"hello new world"
    );

    let wrong_source = apply_patch_file(b"hello old WORLD", &good, &test_context())
        .expect_err("a source that is not the patch's source");
    assert!(
        wrong_source
            .to_string()
            .contains("input checksum mismatch for blake3"),
        "{wrong_source}"
    );
    assert_eq!(
        apply_patch_file(b"hello old WORLD", &good, &ignore)
            .expect("ignore skips the source check"),
        b"hello new WORLD"
    );

    let wrong_target_digest = HELLO_NEW_BLAKE3.replacen('b', "c", 1);
    let tampered = armored_hello_patch(armored_header(HELLO_OLD_BLAKE3, &wrong_target_digest));
    let wrong_target = apply_patch_file(b"hello old world", &tampered, &test_context())
        .expect_err("a target digest the output does not match");
    assert!(
        wrong_target
            .to_string()
            .contains("output checksum mismatch for blake3"),
        "{wrong_target}"
    );
    assert_eq!(
        apply_patch_file(b"hello old world", &tampered, &ignore)
            .expect("ignore skips the target check"),
        b"hello new world"
    );
}

#[test]
fn parse_reports_the_armored_source_digest() {
    for (header, expected) in [
        (
            armored_header(HELLO_OLD_BLAKE3, HELLO_NEW_BLAKE3),
            serde_json::json!(HELLO_OLD_BLAKE3),
        ),
        ("tgt.bin//src.bin/".to_string(), serde_json::Value::Null),
    ] {
        let temp = create_temp_dir();
        let patch_path = temp.join("armored.xdelta");
        fs::write(&patch_path, armored_hello_patch(header)).expect("write patch");
        let report = VcdiffPatchHandler::new(&crate::xdelta::XDELTA)
            .parse(&patch_path, &test_context())
            .expect("parse patch");
        let details = report.details.expect("parse details");
        assert_eq!(details["patch"]["source_blake3"], expected);
    }
}

#[test]
fn app_headers_without_a_full_armor_digest_stay_opaque() {
    let uppercase = HELLO_OLD_BLAKE3.to_uppercase();
    let headers = [
        "tgt.bin//src.bin/".to_string(),
        format!("tgt.bin#{uppercase}//src.bin#{uppercase}/"),
        format!(
            "tgt.bin#{}//src.bin#{}/",
            &HELLO_NEW_BLAKE3[1..],
            &HELLO_OLD_BLAKE3[1..]
        ),
        "\0rom-weaver 0.24.0".to_string(),
    ];
    for header in headers {
        let patch = armored_hello_patch(header.clone());
        assert_eq!(
            apply_patch_file(b"hello old WORLD", &patch, &test_context())
                .unwrap_or_else(|error| panic!("{header:?}: {error}")),
            b"hello new WORLD"
        );
    }
}

#[test]
fn native_compress_options_follow_the_descriptor() {
    let xdelta = create_native_compress_options(&XDELTA, true);
    assert_eq!(xdelta.level, 3);
    assert!(xdelta.checksum);
    assert!(matches!(xdelta.secondary, SecondaryCompression::None));
    assert!(!create_native_compress_options(&XDELTA, false).checksum);

    let vcdiff = create_native_compress_options(&VCDIFF, true);
    assert_eq!(vcdiff.level, 6);
    assert!(!vcdiff.checksum);
}

#[test]
fn create_progress_events_describe_a_running_patch_create() {
    let sink = Arc::new(rom_weaver_core::RecordingProgressSink::default());
    let context = test_context_with_sink(1, sink.clone());

    CreateProgress::new(&context, "xdelta").emit_overall(50.0);

    let events = sink.snapshot();
    assert_eq!(events.len(), 1);
    let event = &events[0];
    assert_eq!(event.command, "patch-create");
    assert_eq!(event.family, rom_weaver_core::OperationFamily::Patch);
    assert_eq!(event.format.as_deref(), Some("xdelta"));
    assert_eq!(event.stage, "create");
    assert_eq!(event.label, "creating xdelta patch");
    assert_eq!(event.status, rom_weaver_core::OperationStatus::Running);
}

fn recording_context(
    threads: usize,
) -> (
    OperationContext,
    Arc<rom_weaver_core::RecordingProgressSink>,
) {
    let sink = Arc::new(rom_weaver_core::RecordingProgressSink::default());
    let context = test_context_with_sink(threads, sink.clone());
    (context, sink)
}

fn create_percents(
    descriptor: &'static FormatDescriptor,
    context: &OperationContext,
    sink: &rom_weaver_core::RecordingProgressSink,
    (source, target): (&[u8], &[u8]),
) -> Vec<f32> {
    let temp = create_temp_dir();
    let input_path = temp.join("input.bin");
    let modified_path = temp.join("modified.bin");
    fs::write(&input_path, source).expect("write input");
    fs::write(&modified_path, target).expect("write modified");
    VcdiffPatchHandler::new(descriptor)
        .create(
            &PatchCreateRequest {
                original: input_path,
                modified: modified_path,
                output: temp.join("update.patch"),
                format: descriptor.name.into(),
            },
            context,
        )
        .expect("create patch");
    sink.snapshot()
        .iter()
        .filter(|event| event.command == "patch-create")
        .filter_map(|event| event.percent)
        .collect()
}

#[test]
fn parse_label_lists_checksums_only_when_declared() {
    let input = b"abcabcabcabc";
    let expected = b"abcabcZZabcabc";
    let window = |checksum: Option<u32>| TestWindow {
        win_indicator: if checksum.is_some() {
            WIN_SOURCE | WIN_CHECKSUM
        } else {
            WIN_SOURCE
        },
        source_segment_size: Some(input.len() as u64),
        source_segment_position: Some(0),
        target_window_size: expected.len() as u64,
        checksum,
        data: b"ZZ".to_vec(),
        inst: vec![22, 3, 22],
        addr: encode_all_varints(&[0, 6]),
    };
    let temp = create_temp_dir();
    let plain_path = temp.join("plain.vcdiff");
    let checked_path = temp.join("checked.xdelta");
    fs::write(
        &plain_path,
        build_patch(TestPatch {
            windows: vec![window(None)],
            ..Default::default()
        }),
    )
    .expect("write plain patch");
    fs::write(
        &checked_path,
        build_patch(TestPatch {
            header_flags: HDR_APP_HEADER,
            app_header: b"xdelta-test".to_vec(),
            windows: vec![window(Some(adler32(expected)))],
            ..Default::default()
        }),
    )
    .expect("write checked patch");

    let plain = VcdiffPatchHandler::new(&crate::xdelta::VCDIFF)
        .parse(&plain_path, &test_context())
        .expect("parse plain");
    assert_eq!(plain.label, "parsed VCDIFF patch with 1 window(s)");
    let checked = VcdiffPatchHandler::new(&crate::xdelta::XDELTA)
        .parse(&checked_path, &test_context())
        .expect("parse checked");
    assert_eq!(
        checked.label,
        "parsed xdelta patch with 1 window(s); 1 window checksum(s) declared; application header declared"
    );
}

#[test]
fn vcdiff_create_reports_one_progress_band_up_to_the_finalize_percent() {
    // Plain VCDIFF runs no secondary recode, so the diff owns the whole bar.
    let (context, sink) = recording_context(1);
    let percents = create_percents(
        &crate::xdelta::VCDIFF,
        &context,
        &sink,
        (b"hello old world", b"hello new world"),
    );
    assert_eq!(percents, vec![CREATE_FINALIZE_PERCENT as f32]);
}

#[test]
fn xdelta_create_with_two_secondary_candidates_reports_the_diff_and_recode_bands() {
    let (source, target) = generated_secondary_source_and_target();
    let (context, sink) = recording_context(1);
    let context = context.with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Auto);
    let percents = create_percents(&crate::xdelta::XDELTA, &context, &sink, (&source, &target));
    assert_eq!(
        percents,
        vec![
            CREATE_ENCODE_BAND_END as f32,
            CREATE_SECONDARY_RECODE_BAND_END as f32,
            CREATE_FINALIZE_PERCENT as f32,
        ]
    );
}

#[test]
fn xdelta_create_with_one_secondary_candidate_reports_progress_for_each_window() {
    // Reading the original for moved data takes the first quarter of the 35-percent diff band.
    // Two windows (8 MiB, then the rest) share what is left: the first covers 8 / 9.03 of it.
    // The single LZMA candidate then reports each window in turn.
    let (source, target) = generated_large_streaming_source_and_target();
    let (context, sink) = recording_context(1);
    let context = context.with_xdelta_secondary_mode(rom_weaver_core::XdeltaSecondaryMode::Lzma);
    let percents = create_percents(&crate::xdelta::XDELTA, &context, &sink, (&source, &target));
    assert_eq!(
        percents,
        vec![
            0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 32.0, 35.0, 65.0, 95.0, 98.0
        ]
    );
}

/// A window whose three sections sit back to back, each filled from `sections`, plus the
/// patch bytes holding them.
fn window_over_sections(delta_indicator: u8, sections: [&[u8]; 3]) -> (WindowIndex, Vec<u8>) {
    let mut window = empty_window_index();
    window.delta_indicator = delta_indicator;
    let mut bytes = Vec::new();
    for (start, len, section) in [
        (&mut window.data_start, &mut window.data_len, sections[0]),
        (&mut window.inst_start, &mut window.inst_len, sections[1]),
        (&mut window.addr_start, &mut window.addr_len, sections[2]),
    ] {
        *start = bytes.len() as u64;
        *len = section.len() as u64;
        bytes.extend_from_slice(section);
    }
    (window, bytes)
}

#[test]
fn lzma_section_detection_follows_the_first_compressed_section() {
    let mut lzma = Vec::new();
    encode_varint_raw(&mut lzma, 16);
    lzma.extend_from_slice(XZ_MAGIC_BYTES);
    let plain: &[u8] = b"plain-section";
    let temp = create_temp_dir();
    let uses_lzma = |window, bytes: Vec<u8>| {
        let path = temp.join("sections.bin");
        fs::write(&path, bytes).expect("write sections");
        let parsed = ParsedPatch {
            secondary_compressor_id: Some(XDELTA_LZMA_SECONDARY_ID),
            custom_code_table: None,
            app_header: None,
            windows: vec![window],
        };
        patch_uses_xdelta_lzma_sections(&parsed, &path).expect("detect")
    };

    // Only the flagged section is compressed; the other two hold bytes that are not LZMA.
    for (indicator, sections) in [
        (DELTA_DATA_COMP, [lzma.as_slice(), plain, plain]),
        (DELTA_INST_COMP, [plain, lzma.as_slice(), plain]),
        (DELTA_ADDR_COMP, [plain, plain, lzma.as_slice()]),
    ] {
        let (window, bytes) = window_over_sections(indicator, sections);
        assert!(uses_lzma(window, bytes), "indicator {indicator:#04x}");
    }

    // The same bytes with no compression flag are never read as LZMA.
    let (window, bytes) = window_over_sections(0, [lzma.as_slice(), lzma.as_slice(), &lzma]);
    assert!(!uses_lzma(window, bytes));
}

#[test]
fn richer_thread_execution_keeps_the_first_on_a_tie() {
    let narrow_first = ThreadCapability::single_threaded().negotiate(ThreadBudget::Fixed(4));
    let narrow_second = ThreadCapability::single_threaded().negotiate(ThreadBudget::Fixed(1));
    let wide = ThreadCapability::parallel(None).negotiate(ThreadBudget::Fixed(4));
    assert_eq!(
        narrow_first.effective_threads,
        narrow_second.effective_threads
    );

    assert_eq!(
        richer_thread_execution(narrow_first.clone(), narrow_second.clone()),
        narrow_first
    );
    assert_eq!(
        richer_thread_execution(narrow_second.clone(), wide.clone()),
        wide
    );
    assert_eq!(richer_thread_execution(wide.clone(), narrow_second), wide);
}

#[test]
fn elapsed_ms_measures_the_time_since_the_start() {
    let start = SystemTime::now() - std::time::Duration::from_secs(5);
    let elapsed = elapsed_ms(start);
    assert!((5_000..60_000).contains(&elapsed), "{elapsed}");
}

#[test]
fn create_progress_reports_bands_and_the_negotiated_execution() {
    let (context, sink) = recording_context(1);
    let progress = CreateProgress::new(&context, "xdelta");
    let execution = ThreadCapability::parallel(None).negotiate(ThreadBudget::Fixed(3));
    progress.set_execution(&execution);

    // 1 of 4 through the 10..20 band, then an empty band that counts as complete.
    progress.emit_band(10.0, 20.0, 1, 4);
    progress.emit_band(30.0, 40.0, 7, 0);
    // Completed work beyond the total is clamped to the end of the band.
    progress.emit_band(50.0, 60.0, 9, 3);

    let events = sink.snapshot();
    let percents: Vec<_> = events.iter().map(|event| event.percent).collect();
    assert_eq!(percents, [Some(12.0), Some(40.0), Some(60.0)]);
    for event in &events {
        assert_eq!(event.requested_threads, Some(3));
        assert_eq!(event.effective_threads, Some(3));
        assert_eq!(event.used_parallelism, Some(true));
    }
}

#[test]
fn candidate_efficiency_requires_saving_more_than_the_minimum() {
    assert!(xdelta_secondary_candidate_is_efficient(10, 7));
    assert!(!xdelta_secondary_candidate_is_efficient(10, 8));
    assert!(!xdelta_secondary_candidate_is_efficient(10, 9));
    assert!(!xdelta_secondary_candidate_is_efficient(1, 0));
}

#[test]
fn fgk_secondary_skips_sections_below_the_minimum_input() {
    let (below, below_compressed) =
        maybe_compress_xdelta_fgk_section(&[7u8; XDELTA_SECONDARY_MIN_INPUT - 1]).expect("below");
    assert_eq!(below.as_ref(), &[7u8; XDELTA_SECONDARY_MIN_INPUT - 1]);
    assert!(!below_compressed);

    // Ten equal bytes shrink to a length varint plus three coded bytes.
    let (at_minimum, at_minimum_compressed) =
        maybe_compress_xdelta_fgk_section(&[7u8; XDELTA_SECONDARY_MIN_INPUT]).expect("minimum");
    assert!(at_minimum_compressed);
    assert_eq!(at_minimum.len(), 4);
    assert_eq!(at_minimum[0], XDELTA_SECONDARY_MIN_INPUT as u8);
}

#[test]
fn varint_len_counts_base128_groups() {
    let lengths =
        finishes_within_deadline(|| [0u64, 1, 127, 128, 16_383, 16_384, u64::MAX].map(varint_len));
    assert_eq!(lengths, [1, 1, 1, 2, 2, 3, 10]);
}

#[test]
fn read_source_window_clips_to_the_source_end() {
    let temp = create_temp_dir();
    let path = temp.join("source.bin");
    fs::write(&path, b"0123456789").expect("write source");
    let mut source = File::open(&path).expect("open source");

    assert_eq!(
        read_source_window(&mut source, 4, 100, 10).expect("tail"),
        b"456789"
    );
    assert_eq!(
        read_source_window(&mut source, 4, 3, 10).expect("inner"),
        b"456"
    );
    assert!(
        read_source_window(&mut source, 10, 5, 10)
            .expect("at end")
            .is_empty()
    );
    assert!(
        read_source_window(&mut source, 12, 5, 10)
            .expect("past end")
            .is_empty()
    );
    assert!(
        read_source_window(&mut source, 2, 0, 10)
            .expect("empty")
            .is_empty()
    );
}

#[test]
fn read_next_chunk_returns_the_bytes_read_until_end_of_file() {
    let temp = create_temp_dir();
    let path = temp.join("target.bin");
    fs::write(&path, b"0123456789").expect("write target");
    let mut reader = BufReader::new(File::open(&path).expect("open target"));
    let mut buffer = vec![0u8; 4];

    assert_eq!(
        read_next_chunk(&mut reader, &mut buffer).expect("first"),
        10
    );
    assert_eq!(buffer, b"0123456789");
    assert_eq!(
        read_next_chunk(&mut reader, &mut buffer).expect("second"),
        0
    );
    assert!(buffer.is_empty());
}

#[test]
fn native_window_copies_from_an_indexed_source() {
    let source: Vec<u8> = (0..64u8)
        .map(|byte| byte.wrapping_mul(37).wrapping_add(11))
        .collect();
    let options = create_native_compress_options(&crate::xdelta::VCDIFF, false);

    let window = build_native_window(&source, 0, &source, &options).expect("window");

    // win_indicator VCD_SOURCE, source size 64 at offset 0, delta length 8, target size 64,
    // delta indicator 0, data/inst/addr lengths 0/2/1, then COPY size 64 from address 0.
    assert_eq!(
        window,
        [
            0x01, 0x40, 0x00, 0x08, 0x40, 0x00, 0x00, 0x02, 0x01, 0x13, 0x40, 0x00
        ]
    );
}

#[test]
fn sequential_native_encoding_ends_at_the_end_of_the_target() {
    let output = finishes_within_deadline(|| {
        let temp = create_temp_dir();
        let source_path = temp.join("source.bin");
        let target_path = temp.join("target.bin");
        let output_path = temp.join("patch.vcdiff");
        fs::write(&source_path, b"").expect("write source");
        fs::write(&target_path, b"").expect("write target");
        encode_patch_with_native_streaming(
            &source_path,
            &target_path,
            &output_path,
            create_native_compress_options(&crate::xdelta::VCDIFF, false),
        )
        .expect("encode");
        fs::read(output_path).expect("read patch")
    });
    assert_eq!(
        output,
        [
            0xD6, 0xC3, 0xC4, 0x00, 0x00, 0x00, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00
        ]
    );
}

#[test]
fn native_window_header_sets_the_source_target_and_checksum_flags() {
    let mut window = empty_window_index();
    window.source_kind = Some(WindowSourceKind::Source);
    window.checksum = Some(7);
    assert_eq!(
        build_native_window_header(&window, 9).win_ind,
        VCD_SOURCE | VCD_ADLER32
    );

    window.source_kind = Some(WindowSourceKind::Target);
    window.checksum = None;
    assert_eq!(build_native_window_header(&window, 9).win_ind, VCD_TARGET);

    window.source_kind = None;
    assert_eq!(build_native_window_header(&window, 9).win_ind, 0);
}

#[test]
fn optional_byte_reads_report_end_of_input_but_not_other_errors() {
    struct Failing(std::io::ErrorKind);
    impl Read for Failing {
        fn read(&mut self, _buffer: &mut [u8]) -> std::io::Result<usize> {
            Err(std::io::Error::from(self.0))
        }
    }

    assert_eq!(
        read_optional_u8(&mut Cursor::new(vec![9u8])).expect("byte"),
        Some(9)
    );
    assert_eq!(
        read_optional_u8(&mut Cursor::new(Vec::new())).expect("eof"),
        None
    );
    let error = read_optional_u8(&mut Failing(std::io::ErrorKind::PermissionDenied))
        .expect_err("a non-EOF error is not an end of input");
    assert!(matches!(error, RomWeaverError::Io(_)), "{error}");
}

#[test]
fn read_varint_counts_the_bytes_it_consumed() {
    // 0x81 0x00 is (1 << 7) | 0, two bytes; the trailing byte is not consumed.
    let mut reader = Cursor::new(vec![0x81, 0x00, 0x05]);
    assert_eq!(read_varint(&mut reader).expect("varint"), (128, 2));
    assert_eq!(read_varint(&mut reader).expect("next varint"), (5, 1));
}

/// Reference total of a Huffman code: the sum of every merged weight, which is the same for
/// every tie-break.
fn optimal_huffman_bits(frequencies: &[u32]) -> usize {
    let mut weights: Vec<usize> = frequencies
        .iter()
        .filter(|frequency| **frequency != 0)
        .map(|frequency| *frequency as usize)
        .collect();
    let mut total = 0;
    while weights.len() > 1 {
        weights.sort_unstable();
        let merged = weights[0] + weights[1];
        total += merged;
        weights.drain(..2);
        weights.push(merged);
    }
    total
}

#[test]
fn djw_prefix_lengths_break_ties_toward_the_shallower_node() {
    // Weights 1,1,2,2: merging the two leaves of weight 2 before the depth-1 node of weight 2
    // keeps the tree balanced.
    assert_eq!(
        finishes_within_deadline(|| djw_build_prefix_lengths(&[1, 1, 2, 2], 15).expect("lengths")),
        (vec![2, 2, 2, 2], 12)
    );
    assert_eq!(
        finishes_within_deadline(|| djw_build_prefix_lengths(&[5, 1, 1, 2], 15).expect("lengths")),
        (vec![1, 3, 3, 2], 15)
    );
}

#[test]
fn djw_prefix_lengths_halve_frequencies_until_the_limit_holds() {
    // Unlimited lengths are 5,5,4,3,2,1; the third halving round (f / 2 + 1, applied to the
    // already halved weights) is the first to fit in three bits. The returned bit total weighs
    // the lengths by the caller's original frequencies, as xdelta3's `djw_build_prefix` does:
    // 3*1 + 3*1 + 3*2 + 3*4 + 2*8 + 2*16.
    assert_eq!(
        finishes_within_deadline(
            || djw_build_prefix_lengths(&[1, 1, 2, 4, 8, 16], 3).expect("lengths")
        ),
        (vec![3, 3, 3, 3, 2, 2], 72)
    );
}

#[test]
fn djw_prefix_lengths_give_a_lone_symbol_a_partner() {
    // The partner is the first symbol, or the last one when the first is the lone symbol. The
    // partner's invented weight is not charged to the bit total.
    assert_eq!(
        finishes_within_deadline(|| djw_build_prefix_lengths(&[0, 0, 7, 0], 15).expect("lone")),
        (vec![1, 0, 1, 0], 7)
    );
    assert_eq!(
        finishes_within_deadline(
            || djw_build_prefix_lengths(&[3, 0, 0, 0], 15).expect("lone first")
        ),
        (vec![1, 0, 0, 1], 3)
    );
    assert!(djw_build_prefix_lengths(&[0, 0], 15).is_err());
}

#[test]
fn djw_prefix_lengths_are_optimal_complete_prefix_codes() {
    let mut seed = 0x2468_ace1u32;
    let mut next = || {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        seed >> 8
    };
    for round in 0..40 {
        let size = 2 + (next() % 38) as usize;
        let frequencies: Vec<u32> = (0..size)
            .map(|_| {
                if next() % 4 == 0 {
                    0
                } else {
                    1 + next() % 1_000
                }
            })
            .collect();
        if frequencies
            .iter()
            .filter(|frequency| **frequency != 0)
            .count()
            < 2
        {
            continue;
        }
        let (lengths, total_bits) = finishes_within_deadline({
            let frequencies = frequencies.clone();
            move || djw_build_prefix_lengths(&frequencies, 20).expect("lengths")
        });

        assert_eq!(
            total_bits,
            optimal_huffman_bits(&frequencies),
            "round {round}"
        );
        let coded: usize = lengths
            .iter()
            .zip(&frequencies)
            .map(|(length, frequency)| usize::from(*length) * *frequency as usize)
            .sum();
        assert_eq!(coded, total_bits, "round {round}");
        let kraft: usize = lengths
            .iter()
            .filter(|length| **length != 0)
            .map(|length| 1usize << (20 - usize::from(*length)))
            .sum();
        assert_eq!(kraft, 1 << 20, "round {round}: code must be complete");
        for (length, frequency) in lengths.iter().zip(&frequencies) {
            assert_eq!(*length == 0, *frequency == 0, "round {round}");
        }
    }
}

#[test]
fn djw_codes_follow_canonical_order_within_the_length_limit() {
    // Length 1: symbol 1 gets 0; length 2: symbol 0 gets 0b10; length 3: symbols 2, 3 get 0b110, 0b111.
    assert_eq!(
        djw_build_codes_from_lengths(&[2, 1, 3, 3], 4).expect("codes"),
        [0b10, 0b0, 0b110, 0b111]
    );
    // A length equal to the limit is allowed; one above it is not.
    assert!(djw_build_codes_from_lengths(&[1, 3, 3, 2], 3).is_ok());
    assert!(
        djw_build_codes_from_lengths(&[1, 4, 4, 2], 3)
            .expect_err("over the limit")
            .to_string()
            .contains("exceeded configured maximum")
    );
    assert!(
        djw_build_codes_from_lengths(&[0, 0], 3)
            .expect_err("no symbols")
            .to_string()
            .contains("no symbols")
    );
}

#[test]
fn djw_mtf_encoding_accepts_the_last_symbol_of_the_declared_range() {
    // Symbol 1 sits at MTF position 1, so it encodes as 2; two symbols leave room up to 2.
    let mut prefix = DjwPrefix::new(vec![1]);
    let mut frequencies = [0u32; 4];
    djw_compute_mtf_1_2(&mut prefix, &mut [0, 1], &mut frequencies, 1).expect("in range");
    assert_eq!(prefix.mcount, 1);
    assert_eq!(prefix.mtfsym[0], 2);
    assert_eq!(frequencies, [0, 0, 1, 0]);

    let mut too_far = DjwPrefix::new(vec![1]);
    let error = djw_compute_mtf_1_2(&mut too_far, &mut [0, 5, 1], &mut frequencies, 1)
        .expect_err("position 2 encodes as 3, past the declared range");
    assert!(
        error.to_string().contains("exceeded expected range"),
        "{error}"
    );
}

#[test]
fn djw_group_boundaries_select_the_documented_group_counts() {
    for (kind, cases) in [
        (
            DjwSectionKind::Data,
            vec![
                (999, (1, 0)),
                (1_000, (2, 10)),
                (3_999, (2, 10)),
                (4_000, (3, 10)),
                (6_999, (3, 10)),
                (7_000, (4, 10)),
                (9_999, (4, 10)),
                (10_000, (5, 10)),
                (24_999, (5, 10)),
                (25_000, (7, 20)),
                (49_999, (7, 20)),
                (50_000, (8, 30)),
                (99_999, (8, 30)),
                (100_000, (8, 70)),
            ],
        ),
        (
            DjwSectionKind::Inst,
            vec![
                (6_999, (1, 0)),
                (7_000, (2, 50)),
                (9_999, (2, 50)),
                (10_000, (3, 50)),
                (24_999, (3, 50)),
                (25_000, (6, 40)),
                (49_999, (6, 40)),
                (50_000, (8, 40)),
            ],
        ),
        (
            DjwSectionKind::Addr,
            vec![
                (8_999, (1, 0)),
                (9_000, (2, 130)),
                (24_999, (2, 130)),
                (25_000, (3, 130)),
                (49_999, (3, 130)),
                (50_000, (5, 130)),
                (99_999, (5, 130)),
                (100_000, (7, 130)),
            ],
        ),
    ] {
        for (size, expected) in cases {
            assert_eq!(
                djw_select_groups_and_sector_size(size, kind).expect("selection"),
                expected,
                "size {size}"
            );
        }
    }
}

#[test]
fn djw_initial_group_lengths_split_the_input_by_byte_value_like_xdelta3() {
    // 4 bytes each of values 10, 20, 30 and 40 over two groups. Group 0's goal is 8, which the
    // running sum reaches after consuming symbol 20, so xdelta3 gives it symbols 0..=21 (the
    // loop's post-increment makes the range one symbol longer than the symbols consumed).
    // Group 1's goal is the remaining 8; it starts at symbol 22.
    let mut real = [0u32; DJW_ALPHABET_SIZE];
    for symbol in [10, 20, 30, 40] {
        real[symbol] = 4;
    }
    let tables = djw_initial_group_lengths(&real, 16, 2).expect("tables");
    let ones = |table: &Vec<u8>| -> Vec<usize> {
        (0..DJW_ALPHABET_SIZE)
            .filter(|&symbol| table[symbol] == 1)
            .collect()
    };
    assert_eq!(ones(&tables[0]), (0..=21).collect::<Vec<_>>());
    assert_eq!(ones(&tables[1]), (22..=41).collect::<Vec<_>>());
    assert!(
        tables
            .iter()
            .flatten()
            .all(|&length| length == 1 || length == 16)
    );

    // A group whose share of the input is empty cannot be built.
    assert!(djw_initial_group_lengths(&real, 16, 17).is_none());
}

#[test]
fn djw_compress_uses_several_groups_for_sections_over_the_threshold() {
    // 1,000 bytes is the first Data size that selects two groups; 999 stays at one.
    let section: Vec<u8> = (0..1_000u32)
        .map(|index| {
            if index < 500 {
                (index % 7) as u8
            } else {
                200 + (index % 5) as u8
            }
        })
        .collect();
    for (len, expected_groups) in [(1_000usize, 2usize), (999, 1)] {
        let (compressed, decoded) = finishes_within_deadline({
            let section = section[..len].to_vec();
            move || {
                let compressed =
                    xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress");
                let decoded = decode_djw_secondary(&compressed, section.len()).expect("decode");
                (compressed, decoded)
            }
        });
        let mut state = DjwBitState::decode_init();
        let mut position = 0;
        let groups = decode_djw_bits(&mut state, &compressed, &mut position, DJW_GROUP_BITS)
            .expect("group bits")
            + 1;
        assert_eq!(groups, expected_groups, "length {len}");
        assert_eq!(decoded, &section[..len]);
    }
}

#[test]
fn djw_round_trips_finish_for_every_frequency_shape() {
    let fibonacci_weights = {
        let (mut previous, mut current) = (1usize, 1usize);
        let mut section = Vec::new();
        for symbol in 0..22u8 {
            section.extend(std::iter::repeat_n(symbol, previous));
            (previous, current) = (current, previous + current);
        }
        section
    };
    let sections: Vec<Vec<u8>> = vec![
        vec![7u8; 40],
        b"abababababababab".to_vec(),
        b"abracadabra abracadabra".to_vec(),
        (0..=255u8).cycle().take(2_000).collect(),
        fibonacci_weights,
    ];
    for section in sections {
        let round_tripped = finishes_within_deadline({
            let section = section.clone();
            move || {
                let compressed =
                    xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress");
                decode_djw_secondary(&compressed, section.len()).expect("decode")
            }
        });
        assert_eq!(round_tripped, section);
    }
}

#[test]
fn djw_decoder_bounds_the_declared_output_by_the_packed_input() {
    // Two packed bytes can yield at most 16 symbols: 16 passes the bound check, 17 does not.
    let at_bound = decode_djw_secondary(&[0, 0], 16).expect_err("zero bits are not a stream");
    assert!(!at_bound.to_string().contains("packed byte"), "{at_bound}");
    let over = decode_djw_secondary(&[0, 0], 17).expect_err("over the bound");
    assert!(over.to_string().contains("at most 16"), "{over}");
}

#[test]
fn djw_code_length_table_accepts_the_largest_declared_count() {
    // 4 bits of 15 declare 22 code lengths, the whole table; each length is 4 bits.
    let mut writer = DjwBitWriter::new();
    writer.write_bits(DJW_EXTRA_CODE_BITS, 15).expect("count");
    for index in 0..DJW_TOTAL_CODES {
        writer
            .write_bits(DJW_CLCLEN_BITS, if index < 2 { 1 } else { 0 })
            .expect("length");
    }
    let bytes = writer.finish();

    let mut state = DjwBitState::decode_init();
    let mut position = 0;
    let mut mtf = [0u8; DJW_TOTAL_CODES];
    decode_djw_clclen_table(&mut state, &bytes, &mut position, &mut mtf)
        .expect("22 code lengths fit the table");
    assert_eq!(position, bytes.len());
}

#[test]
fn fgk_compress_reproduces_the_reference_fixture_sections() {
    // The fixture comes from xdelta3 itself, so these payloads are the reference encoding.
    let bytes = fs::read(fixture_path("secondary-fgk-legacy.xdelta")).expect("read fixture");
    let parsed = parse_patch(&mut Cursor::new(&bytes)).expect("parse fixture");
    assert_eq!(parsed.windows.len(), 1);
    let window = &parsed.windows[0];
    let mut compared = 0;
    for (flag, start, len) in [
        (DELTA_DATA_COMP, window.data_start, window.data_len),
        (DELTA_INST_COMP, window.inst_start, window.inst_len),
        (DELTA_ADDR_COMP, window.addr_start, window.addr_len),
    ] {
        assert_ne!(
            window.delta_indicator & flag,
            0,
            "fixture section is compressed"
        );
        let section = bytes[start as usize..(start + len) as usize].to_vec();
        let (plain_size, prefix_len) = decode_varint_raw(&section).expect("size prefix");
        let (recompressed, plain) = finishes_within_deadline({
            let section = section.clone();
            move || {
                let plain = decode_xdelta_fgk_section_if_flag(&section, true).expect("decode");
                (xdelta_fgk_compress(&plain).expect("compress"), plain)
            }
        });
        assert_eq!(plain.len() as u64, plain_size);
        assert_eq!(recompressed, section[prefix_len..]);
        compared += 1;
    }
    assert_eq!(compared, 3);
}

#[test]
fn fgk_section_decoding_only_touches_flagged_sections() {
    let bytes = fs::read(fixture_path("secondary-fgk-legacy.xdelta")).expect("read fixture");
    let parsed = parse_patch(&mut Cursor::new(&bytes)).expect("parse fixture");
    let window = &parsed.windows[0];
    let section = |start: u64, len: u64| bytes[start as usize..(start + len) as usize].to_vec();
    let data = section(window.data_start, window.data_len);
    let inst = section(window.inst_start, window.inst_len);
    let addr = section(window.addr_start, window.addr_len);
    let plain_data = decode_xdelta_fgk_section_if_flag(&data, true).expect("data");
    let plain_inst = decode_xdelta_fgk_section_if_flag(&inst, true).expect("inst");
    let plain_addr = decode_xdelta_fgk_section_if_flag(&addr, true).expect("addr");

    // Only the instruction section is flagged: the other two come back untouched.
    let (data_out, inst_out, addr_out) =
        try_decode_xdelta_fgk_sections(&data, &inst, &addr, DELTA_INST_COMP).expect("inst only");
    assert_eq!(
        (data_out, inst_out, addr_out),
        (data.clone(), plain_inst, addr.clone())
    );

    let (data_out, inst_out, addr_out) =
        try_decode_xdelta_fgk_sections(&data, &inst, &addr, DELTA_DATA_COMP | DELTA_ADDR_COMP)
            .expect("data and addr");
    assert_eq!(
        (data_out, inst_out, addr_out),
        (plain_data, inst, plain_addr)
    );
}

#[test]
fn lzma_encoder_compresses_from_the_minimum_input_length() {
    let mut encoders = XdeltaLzmaSectionEncoders::new().expect("encoders");
    let below = vec![b'x'; XDELTA_SECONDARY_MIN_INPUT - 1];
    let (kept, compressed) = encoders.encode_data(&below).expect("below minimum");
    assert_eq!((kept.as_ref(), compressed), (below.as_slice(), false));

    let at_minimum = vec![b'x'; XDELTA_SECONDARY_MIN_INPUT];
    let (candidate, compressed) = encoders.encode_data(&at_minimum).expect("at minimum");
    assert!(compressed);
    let (size, prefix_len) = decode_varint_raw(&candidate).expect("size prefix");
    assert_eq!(size, XDELTA_SECONDARY_MIN_INPUT as u64);
    assert!(candidate[prefix_len..].starts_with(XZ_MAGIC_BYTES));
}

#[test]
fn lzma_sections_round_trip_when_the_output_spans_several_buffers() {
    // Incompressible bytes make the encoder emit far more than one 16 KiB output buffer.
    let mut seed = 0x1357_9bdfu32;
    let section: Vec<u8> = (0..100_000)
        .map(|_| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 24) as u8
        })
        .collect();
    let mut encoders = XdeltaLzmaSectionEncoders::new().expect("encoders");
    let (candidate, compressed) = encoders.encode_data(&section).expect("encode");
    assert!(compressed);
    assert!(candidate.len() > 16 * 1024);

    let mut decoder = XdeltaLzmaSectionDecoder::new();
    let decoded = decode_xdelta_lzma_section_with_state(&candidate, true, &mut decoder, 200_000)
        .expect("decode");
    assert_eq!(decoded, section);
}

#[test]
fn lzma_decoder_allows_a_section_exactly_at_the_ceiling() {
    let section = b"abcabcabcabcabcabc".to_vec();
    let mut encoders = XdeltaLzmaSectionEncoders::new().expect("encoders");
    let (candidate, _) = encoders.encode_data(&section).expect("encode");
    let (_, prefix_len) = decode_varint_raw(&candidate).expect("size prefix");
    let payload = &candidate[prefix_len..];

    let decoded = XdeltaLzmaSectionDecoder::new()
        .decode(payload, section.len(), section.len())
        .expect("at the ceiling");
    assert_eq!(decoded, section);
    let error = XdeltaLzmaSectionDecoder::new()
        .decode(payload, section.len(), section.len() - 1)
        .expect_err("one past the ceiling");
    assert!(error.to_string().contains("bounds it to 17"), "{error}");
}

#[test]
fn lzma_window_sections_decode_only_the_flagged_ones() {
    let section = b"abcabcabcabcabcabc".to_vec();
    let mut encoders = XdeltaLzmaSectionEncoders::new().expect("encoders");
    let (candidate, _) = encoders.encode_data(&section).expect("encode");
    let raw: &[u8] = b"raw-section-bytes";

    let (data, inst, addr) = XdeltaLzmaSectionDecoders::new()
        .decode_sections(raw, &candidate, raw, DELTA_INST_COMP, 1_000)
        .expect("inst only");
    assert_eq!(
        (data.as_slice(), inst.as_slice(), addr.as_slice()),
        (raw, section.as_slice(), raw)
    );
}

#[test]
fn lzma_window_ceiling_is_sixteen_times_the_target_plus_sixty_four_kib() {
    // A 10-byte target window bounds each section to 16 * 10 + 64 KiB = 65,696 bytes.
    let decode = |decoded_len: usize| {
        let section = vec![b'a'; decoded_len];
        let mut encoders = XdeltaLzmaSectionEncoders::new().expect("encoders");
        let (candidate, _) = encoders.encode_data(&section).expect("encode");
        let patch =
            build_secondary_data_add_patch(XDELTA_LZMA_SECONDARY_ID, 10, candidate.into_owned());
        let parsed = parse_patch(&mut Cursor::new(&patch)).expect("parse");
        decode_window_with_xdelta_lzma_sections(
            &mut Cursor::new(&patch),
            &parsed.windows[0],
            &mut XdeltaLzmaSectionDecoders::new(),
            &[],
            false,
        )
        .expect_err("the data section never matches the window's instructions")
        .to_string()
    };

    let over = decode(65_697);
    assert!(
        over.contains("65697-byte section but the window bounds it to 65696"),
        "{over}"
    );
    let at_ceiling = decode(65_696);
    assert!(!at_ceiling.contains("window bounds it"), "{at_ceiling}");
}

#[test]
fn lzma_decoder_reports_corrupt_payloads() {
    let error = XdeltaLzmaSectionDecoder::new()
        .decode(&[0xFF; 32], 8, 100)
        .expect_err("not an xz stream");
    assert!(
        error
            .to_string()
            .contains("xdelta lzma secondary decode failed"),
        "{error}"
    );
}

#[test]
fn djw_selectors_skip_sectors_whose_earlier_twin_used_group_zero() {
    // The block repeats every 256 sectors of ten bytes, so the repeated selectors are the ones
    // the format omits when the selector 256 sectors earlier was group 0.
    let block: Vec<u8> = (0..2_560u32)
        .map(|index| match index / 854 {
            0 => (index % 3) as u8,
            1 => 100 + (index % 5) as u8,
            _ => 200 + (index % 7) as u8,
        })
        .collect();
    let section: Vec<u8> = block.iter().copied().cycle().take(7_680).collect();

    let round_tripped = finishes_within_deadline({
        let section = section.clone();
        move || {
            let compressed = xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress");
            decode_djw_secondary(&compressed, section.len()).expect("decode")
        }
    });
    assert_eq!(round_tripped, section);
}

#[test]
fn native_window_finds_a_distant_match_through_the_source_index() {
    let mut seed = 0x2468_ace1u32;
    let source: Vec<u8> = (0..100_000)
        .map(|_| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 24) as u8
        })
        .collect();
    let target = &source[50_000..60_000];
    let options = create_native_compress_options(&crate::xdelta::VCDIFF, false);

    let window = build_native_window(&source, 0, target, &options).expect("window");

    // One COPY instruction; literal bytes would make the window at least as long as the target.
    assert!(window.len() < 64, "window is {} bytes", window.len());
}

#[test]
fn djw_decoder_applies_an_xdelta3_patch_that_uses_every_byte_value() {
    // `xdelta3 -e -S djw` output for 6,256 skewed bytes that use all 256 values. The window's
    // Adler-32 is checked on apply, so a wrong decode fails instead of returning other bytes.
    let patch = fs::read(fixture_path("secondary-djw-256-symbols.xdelta")).expect("read fixture");

    let output = finishes_within_deadline(move || {
        crate::xdelta::apply_patch_bytes(b"", &patch).expect("apply xdelta3 djw patch")
    });

    assert_eq!(output.len(), 6_256);
    assert_eq!(&output[..256], (0..=255u8).collect::<Vec<u8>>().as_slice());
    let mut seen = [false; 256];
    for byte in &output {
        seen[usize::from(*byte)] = true;
    }
    assert!(seen.iter().all(|present| *present));
}

#[test]
fn djw_encoder_matches_xdelta3_multi_group_output_byte_for_byte() {
    // Each pair is a pure-ADD data section (`xdelta3 -S none`) and the payload `xdelta3 3.2.2
    // -S djw9` compresses it to, minus the leading size varint. Level 9 is what turns on
    // multi-group coding for the data section; plain `-S djw` is single-group.
    for name in ["djw-skewed-3000", "djw-skewed-6256"] {
        let section = fs::read(fixture_path(&format!("{name}.raw"))).expect("read raw section");
        let expected = fs::read(fixture_path(&format!("{name}.djw9"))).expect("read djw payload");

        let actual = finishes_within_deadline(move || {
            xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress djw")
        });

        assert!(
            actual == expected,
            "{name}: encoder output differs from xdelta3"
        );
    }
}

/// Returns the raw bytes and the secondary payload of each section the patch compressed.
fn djw_secondary_sections(patch: &[u8]) -> Vec<(DjwSectionKind, Vec<u8>, Vec<u8>)> {
    let parsed = parse_patch(&mut Cursor::new(patch)).expect("parse patch");
    let mut sections = Vec::new();
    for window in &parsed.windows {
        for (flag, kind, start, len) in [
            (
                DELTA_DATA_COMP,
                DjwSectionKind::Data,
                window.data_start,
                window.data_len,
            ),
            (
                DELTA_INST_COMP,
                DjwSectionKind::Inst,
                window.inst_start,
                window.inst_len,
            ),
            (
                DELTA_ADDR_COMP,
                DjwSectionKind::Addr,
                window.addr_start,
                window.addr_len,
            ),
        ] {
            if window.delta_indicator & flag == 0 {
                continue;
            }
            let section = &patch[start as usize..(start + len) as usize];
            let (size, prefix_len) = decode_varint_raw(section).expect("section size");
            let payload = section[prefix_len..].to_vec();
            let raw = decode_djw_secondary(&payload, size as usize).expect("decode section");
            sections.push((kind, raw, payload));
        }
    }
    sections
}

#[test]
fn djw_encoder_matches_xdelta3_djw9_patch_sections_byte_for_byte() {
    finishes_within_deadline(|| {
        // Patches from `xdelta3 3.2.2 -e -9 -N -S djw9` with an empty source. Each section's raw bytes
        // come from this crate's decoder, so the check is re-encoding them to the payload xdelta3 wrote.
        // The cases: 7 groups; the 6-pass cap with an instruction section; a 3-group request that
        // drops to a single group because a group's share of the input is empty.
        let cases = [
            ("djw9-seven-groups.xdelta", 7usize),
            ("djw9-six-passes.xdelta", 5),
            ("djw9-dropped-group.xdelta", 1),
        ];
        for (name, expected_groups) in cases {
            let patch = fs::read(fixture_path(name)).expect("read patch fixture");
            let sections = djw_secondary_sections(&patch);
            assert!(
                sections.len() >= 2,
                "{name}: expected data and instruction sections"
            );
            for (kind, raw, payload) in sections {
                // The 3-bit group count is written most significant bit first from bit 0 up.
                let first = payload[0];
                let written_groups =
                    usize::from(((first & 1) << 2) | (first & 2) | ((first >> 2) & 1)) + 1;
                let actual = finishes_within_deadline(move || {
                    xdelta_djw_compress(&raw, kind).expect("compress djw")
                });
                assert!(
                    actual == payload,
                    "{name}: section output differs from xdelta3"
                );
                if matches!(kind, DjwSectionKind::Data) {
                    assert_eq!(written_groups, expected_groups, "{name}: group count");
                }
            }
        }
    });
}

#[test]
fn djw_encoder_round_trips_a_group_that_needs_code_length_halving() {
    // Fibonacci-weighted byte counts force a code deeper than DJW_MAX_CODELEN, so the length
    // builder halves the counts of the busiest group. xdelta3 3.2.2 writes a stream it cannot decode
    // for this shape (it drops zero lengths per group where its decoder skips by the previous
    // group), so only the round trip is checked here.
    let mut section = Vec::new();
    let (mut a, mut b) = (1usize, 1usize);
    for symbol in 0..23u8 {
        section.extend(std::iter::repeat_n(40 + symbol, a));
        (a, b) = (b, a + b);
    }
    lcg_shuffle(&mut section, 0x2545_f491_4f6c_dd1d);

    let payload = finishes_within_deadline({
        let section = section.clone();
        move || xdelta_djw_compress(&section, DjwSectionKind::Data).expect("compress djw")
    });
    let decoded = decode_djw_secondary(&payload, section.len()).expect("decode djw");

    assert!(decoded == section, "round trip changed the section");
}

#[test]
fn djw_prefix_lengths_resolve_equal_weight_ties_like_xdelta3() {
    // Three weight-1 symbols tie. xdelta3's heap merges the first two inserted, leaving symbol 2
    // (the third) at depth 2 beside the weight-3 symbol at depth 1.
    assert_eq!(
        finishes_within_deadline(|| djw_build_prefix_lengths(&[1, 1, 1, 3], 15).expect("lengths")),
        (vec![3, 3, 2, 1], 11)
    );
    assert_eq!(
        finishes_within_deadline(|| djw_build_prefix_lengths(&[2, 2, 2], 15).expect("lengths")),
        (vec![2, 1, 2], 10)
    );
}

#[test]
fn lzma_status_error_codes_only_allocation_failures() {
    use liblzma_sys as lzma_sys;

    let memory = lzma_status_error("ctx", lzma_sys::LZMA_MEM_ERROR);
    assert_eq!(
        memory.code(),
        Some(rom_weaver_core::ERROR_CODE_RESOURCE_OUT_OF_MEMORY)
    );
    assert!(memory.to_string().contains("ctx: memory allocation failed"));

    let data = lzma_status_error("ctx", lzma_sys::LZMA_DATA_ERROR);
    assert_eq!(data.code(), None);
    assert!(data.to_string().contains("ctx: input data error"));
}

#[test]
fn decode_secondary_init_djw_clen_mtf_leaves_a_buffer_one_short_untouched() {
    let mut one_short = [0xAAu8; DJW_MAX_CODELEN];
    init_djw_clen_mtf(&mut one_short);
    assert_eq!(one_short, [0xAAu8; DJW_MAX_CODELEN]);
}

#[test]
fn decode_djw_symbol_rejects_an_offset_past_the_table_symbols() {
    // The one-bit code 1 maps to offset 1, one past the single symbol in the table.
    let table = DjwDecodeTable {
        inorder: vec![7],
        base: vec![0, 0],
        limit: vec![0, 1],
        min_len: 1,
        max_len: 1,
    };
    let mut state = DjwBitState::decode_init();
    let mut pos = 0usize;
    let error = decode_djw_symbol(&mut state, &[0x01], &mut pos, &table, DJW_ALPHABET_SIZE)
        .expect_err("an offset past the table must be rejected");
    assert!(format!("{error}").contains("invalid symbol"));
}

/// Bits the encoder spends on `next` after it has coded `prefix`.
fn fgk_code_length_after(alphabet_size: usize, prefix: &[usize], next: usize) -> usize {
    let mut encoder = FgkState::new(alphabet_size).expect("fgk encoder");
    for &symbol in prefix {
        encoder.fgk_encode_data(symbol).expect("fgk encode prefix");
    }
    encoder.fgk_encode_data(next).expect("fgk encode next")
}

/// Every symbol sequence over `alphabet_size` symbols of length 1 through `max_length`.
fn fgk_prefixes(alphabet_size: usize, max_length: u32) -> Vec<Vec<usize>> {
    (1..=max_length)
        .flat_map(|length| {
            (0..alphabet_size.pow(length)).map(move |index| {
                (0..length)
                    .map(|digit| (index / alphabet_size.pow(digit)) % alphabet_size)
                    .collect()
            })
        })
        .collect()
}

/// Adaptive Huffman keeps heavier symbols on codes no longer than lighter ones. The branch that
/// links the last zero-weight symbol decides whether it shares a weight block, so a wrong
/// choice breaks this order once the alphabet is nearly used up.
#[test]
fn fgk_codes_never_give_a_heavier_symbol_a_longer_code() {
    finishes_within_deadline(|| {
        let alphabet_size = 3usize;
        for prefix in fgk_prefixes(alphabet_size, 4) {
            let counts: Vec<usize> = (0..alphabet_size)
                .map(|symbol| prefix.iter().filter(|&&seen| seen == symbol).count())
                .collect();
            let seen_symbols: Vec<usize> = (0..alphabet_size)
                .filter(|&symbol| counts[symbol] > 0)
                .collect();
            let weighted_pairs = seen_symbols
                .iter()
                .flat_map(|&heavy| seen_symbols.iter().map(move |&light| (heavy, light)))
                .filter(|&(heavy, light)| counts[heavy] > counts[light]);
            for (heavy, light) in weighted_pairs {
                assert!(
                    fgk_code_length_after(alphabet_size, &prefix, heavy)
                        <= fgk_code_length_after(alphabet_size, &prefix, light),
                    "after {prefix:?} symbol {heavy} outweighs {light} but has a longer code"
                );
            }
        }
    });
}

/// Counts the bytes an lzma stream holds; `opaque` points at the counter.
mod counting_lzma_allocator {
    use std::alloc::{Layout, alloc_zeroed, dealloc};
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicIsize, Ordering};

    const HEADER: usize = 16;

    unsafe extern "C" fn alloc_counted(
        opaque: *mut c_void,
        count: usize,
        size: usize,
    ) -> *mut c_void {
        let total = count * size + HEADER;
        let layout = Layout::from_size_align(total, HEADER).expect("layout");
        let base = unsafe { alloc_zeroed(layout) };
        unsafe {
            base.cast::<usize>().write(total);
            (*opaque.cast::<AtomicIsize>()).fetch_add(total as isize, Ordering::SeqCst);
            base.add(HEADER).cast()
        }
    }

    unsafe extern "C" fn free_counted(opaque: *mut c_void, pointer: *mut c_void) {
        if pointer.is_null() {
            return;
        }
        let base = unsafe { pointer.cast::<u8>().sub(HEADER) };
        let total = unsafe { base.cast::<usize>().read() };
        unsafe {
            (*opaque.cast::<AtomicIsize>()).fetch_sub(total as isize, Ordering::SeqCst);
            dealloc(
                base,
                Layout::from_size_align(total, HEADER).expect("layout"),
            );
        }
    }

    pub(super) fn leak() -> (&'static liblzma_sys::lzma_allocator, &'static AtomicIsize) {
        let live: &'static AtomicIsize = Box::leak(Box::new(AtomicIsize::new(0)));
        let allocator = Box::leak(Box::new(liblzma_sys::lzma_allocator {
            alloc: Some(alloc_counted),
            free: Some(free_counted),
            opaque: std::ptr::from_ref(live).cast_mut().cast(),
        }));
        (allocator, live)
    }
}

#[test]
fn dropping_an_xdelta_lzma_encoder_releases_every_liblzma_allocation() {
    let (allocator, live_bytes) = counting_lzma_allocator::leak();
    let mut encoder = XdeltaLzmaSectionEncoder::with_allocator(Some(allocator)).expect("encoder");
    let (_, compressed) = encoder.encode(&b"abc".repeat(12)).expect("encode");
    assert!(compressed);
    assert!(
        live_bytes.load(std::sync::atomic::Ordering::SeqCst) > 0,
        "an open stream holds liblzma allocations"
    );
    drop(encoder);
    assert_eq!(live_bytes.load(std::sync::atomic::Ordering::SeqCst), 0);
}
