use std::fs;

use rom_weaver_core::{
    BlockCacheReader, DEFAULT_BLOCK_CACHE_MAX_BLOCKS, DEFAULT_BLOCK_CACHE_SIZE_BYTES,
    OperationStatus, PatchApplyRequest, PatchCreateRequest, PatchHandler, PatchValidateRequest,
    ProbeConfidence, ThreadCapability,
};

use super::{
    DLDI_MAGIC, DLDI_VERSION, DO_ALLOCATED_SPACE, DO_BSS_END, DO_BSS_START, DO_CODE, DO_DATA_END,
    DO_DRIVER_SIZE, DO_FIX_SECTIONS, DO_FRIENDLY_NAME, DO_GLUE_END, DO_GLUE_START, DO_GOT_END,
    DO_GOT_START, DO_MAGIC_STRING, DO_READ_SECTORS, DO_SHUTDOWN, DO_STARTUP, DO_TEXT_START,
    DO_VERSION, DO_WRITE_SECTORS, DldiPatchHandler, FIX_ALL, FIX_BSS, FIX_GLUE, FIX_GOT,
    PointerRelocation, THREAD_WORK_CHUNK_BYTES, dldi_apply_thread_capability,
    dldi_create_thread_capability, find_dldi_slot_in_reader, parse_dldi_bytes,
    read_dldi_header_for_apply_from_path, relocate_pointer_range, slot_range,
};
use crate::{
    DLDI,
    test_support::{TestDir, test_context_with_threads_in_root as test_context_with_threads},
};

#[test]
fn parse_rejects_invalid_magic() {
    let temp = TestDir::new();
    let patch_path = temp.child("broken.dldi");
    fs::write(&patch_path, vec![0xAA; 1 << 8]).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    let error = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect_err("parse should fail");

    assert!(error.to_string().contains("invalid DLDI magic"));
}

#[test]
fn apply_patches_slot_and_relocates_driver() {
    let temp = TestDir::new();
    let input_path = temp.child("input.nds");
    let patch_path = temp.child("driver.dldi");
    let output_path = temp.child("output.nds");

    let slot_offset = 0x200;
    let mem_offset = 0x0200_0000i32;
    let input = build_test_app_with_slot(slot_offset, 12, mem_offset, "Default driver");
    let patch = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Test Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );

    fs::write(&input_path, &input).expect("fixture");
    fs::write(&patch_path, &patch).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("apply");

    let output = fs::read(output_path).expect("output");
    let slot = &output[slot_offset..slot_offset + (1 << 8)];

    assert_eq!(
        &slot[DO_MAGIC_STRING..DO_MAGIC_STRING + DLDI_MAGIC.len()],
        DLDI_MAGIC
    );
    assert_eq!(slot[DO_VERSION], DLDI_VERSION);
    assert_eq!(slot[DO_DRIVER_SIZE], 8);
    assert_eq!(slot[DO_ALLOCATED_SPACE], 12);

    let startup = i32::from_le_bytes(slot[DO_STARTUP..DO_STARTUP + 4].try_into().expect("len"));
    assert_eq!(startup, mem_offset + i32::try_from(DO_CODE).expect("fits"));

    let bss_start = usize::try_from(
        i32::from_le_bytes(
            slot[DO_BSS_START..DO_BSS_START + 4]
                .try_into()
                .expect("len"),
        ) - mem_offset,
    )
    .expect("bss start");
    let bss_end = usize::try_from(
        i32::from_le_bytes(slot[DO_BSS_END..DO_BSS_END + 4].try_into().expect("len")) - mem_offset,
    )
    .expect("bss end");
    assert!(slot[bss_start..bss_end].iter().all(|byte| *byte == 0));
}

#[test]
fn apply_warns_and_extends_when_patch_exceeds_allocated_space() {
    let temp = TestDir::new();
    let input_path = temp.child("input.nds");
    let patch_path = temp.child("driver.dldi");
    let output_path = temp.child("output.nds");

    let slot_offset = 0x500;
    let mem_offset = 0x0220_0000i32;
    let input = build_test_app_with_slot(slot_offset, 8, mem_offset, "Default driver");
    let patch = build_test_dldi_driver(
        12,
        0xBF82_0000u32 as i32,
        "Oversized Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );

    fs::write(&input_path, &input).expect("fixture");
    fs::write(&patch_path, &patch).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("apply");

    assert!(report.label.contains(
        "warning=not enough space for DLDI patch (available 256 byte(s), need 4096 byte(s))"
    ));
    assert!(
        report
            .label
            .contains("warning=input file ended before the DLDI patch slot; extending output from 1664 to 5376 byte(s)")
    );

    let output = fs::read(output_path).expect("output");
    assert_eq!(output.len(), slot_offset + (1 << 12));
    assert_eq!(output[slot_offset + DO_ALLOCATED_SPACE], 8);
    assert_eq!(output[slot_offset + DO_DRIVER_SIZE], 12);

    let slot = &output[slot_offset..slot_offset + (1 << 12)];
    let startup = i32::from_le_bytes(slot[DO_STARTUP..DO_STARTUP + 4].try_into().expect("len"));
    assert_eq!(startup, mem_offset + i32::try_from(DO_CODE).expect("fits"));
}

#[test]
fn apply_ignores_misaligned_dldi_slot() {
    let temp = TestDir::new();
    let input_path = temp.child("misaligned.nds");
    let patch_path = temp.child("driver.dldi");
    let output_path = temp.child("output.nds");

    let aligned = build_test_app_with_slot(0x300, 12, 0x0200_0000, "Default driver");
    let mut misaligned = Vec::with_capacity(aligned.len() + 1);
    misaligned.push(0);
    misaligned.extend_from_slice(&aligned);
    let patch = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Test Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );

    fs::write(&input_path, &misaligned).expect("fixture");
    fs::write(&patch_path, &patch).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("misaligned slot should report unsupported");
    assert!(
        report
            .label
            .contains("input does not contain a patchable DLDI section")
    );
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Unsupported);
}

#[test]
fn apply_accepts_truncated_patch_payload() {
    let temp = TestDir::new();
    let input_path = temp.child("input.nds");
    let patch_path = temp.child("driver-truncated.dldi");
    let output_path = temp.child("output.nds");

    let slot_offset = 0x300;
    let mem_offset = 0x0200_0000i32;
    let input = build_test_app_with_slot(slot_offset, 12, mem_offset, "Default driver");
    let patch_full = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Truncated Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    let patch_truncated = &patch_full[..DO_CODE];

    fs::write(&input_path, &input).expect("fixture");
    fs::write(&patch_path, patch_truncated).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    handler
        .apply(
            &PatchApplyRequest {
                input: input_path.clone(),
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("apply");

    let output = fs::read(output_path).expect("output");
    let original_slot = &input[slot_offset..slot_offset + (1 << 8)];
    let output_slot = &output[slot_offset..slot_offset + (1 << 8)];
    assert_eq!(output_slot[DO_DRIVER_SIZE], 8);
    assert_eq!(output_slot[DO_ALLOCATED_SPACE], 12);
    let bss_start = usize::try_from(
        i32::from_le_bytes(
            output_slot[DO_BSS_START..DO_BSS_START + 4]
                .try_into()
                .expect("len"),
        ) - mem_offset,
    )
    .expect("bss start");
    let bss_end = usize::try_from(
        i32::from_le_bytes(
            output_slot[DO_BSS_END..DO_BSS_END + 4]
                .try_into()
                .expect("len"),
        ) - mem_offset,
    )
    .expect("bss end");
    assert_eq!(
        &output_slot[DO_CODE..bss_start],
        &original_slot[DO_CODE..bss_start],
        "missing patch payload should preserve existing bytes before BSS"
    );
    assert!(
        output_slot[bss_start..bss_end]
            .iter()
            .all(|value| *value == 0),
        "BSS should still be zeroed by fix flags even with truncated payload"
    );
    assert_eq!(
        &output_slot[bss_end..(1 << 8)],
        &original_slot[bss_end..(1 << 8)],
        "missing patch payload should preserve existing bytes after BSS"
    );
}

#[test]
fn create_extracts_driver_and_round_trips() {
    let temp = TestDir::new();
    let original_path = temp.child("original.nds");
    let driver_path = temp.child("driver.dldi");
    let modified_path = temp.child("modified.nds");
    let created_patch_path = temp.child("created.dldi");
    let replay_path = temp.child("replay.nds");

    let original = build_test_app_with_slot(0x300, 12, 0x0200_0000, "Default driver");
    let driver = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Roundtrip Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    fs::write(&original_path, &original).expect("fixture");
    fs::write(&driver_path, &driver).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    handler
        .apply(
            &PatchApplyRequest {
                input: original_path.clone(),
                patches: vec![driver_path],
                output: modified_path.clone(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("apply");

    handler
        .create(
            &PatchCreateRequest {
                original: original_path.clone(),
                modified: modified_path.clone(),
                output: created_patch_path.clone(),
                format: "dldi".into(),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect("create");

    handler
        .apply(
            &PatchApplyRequest {
                input: original_path,
                patches: vec![created_patch_path],
                output: replay_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("replay apply");

    assert_eq!(
        fs::read(replay_path).expect("replay"),
        fs::read(modified_path).expect("modified")
    );
}

#[test]
fn apply_is_deterministic_across_thread_budgets() {
    let temp = TestDir::new();
    let input_path = temp.child("input-large.nds");
    let patch_path = temp.child("driver.dldi");
    let output_single = temp.child("output-single.nds");
    let output_parallel = temp.child("output-parallel.nds");

    let slot_offset = 0x300;
    let mem_offset = 0x0200_0000i32;
    let mut input = build_test_app_with_slot(slot_offset, 12, mem_offset, "Default driver");
    input.resize(THREAD_WORK_CHUNK_BYTES + 128 * 1024, 0xCD);
    let patch = build_test_dldi_driver(
        10,
        0xBF81_0000u32 as i32,
        "Threaded Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );

    fs::write(&input_path, &input).expect("fixture");
    fs::write(&patch_path, &patch).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    let capabilities = handler.capabilities();
    assert!(capabilities.threaded_diff);
    assert!(capabilities.threaded_output);
    let single_report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path.clone(),
                patches: vec![patch_path.clone()],
                output: output_single.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("single apply");
    let parallel_report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_parallel.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("parallel apply");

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
        fs::read(output_single).expect("single"),
        fs::read(output_parallel).expect("parallel")
    );
}

#[test]
fn create_is_deterministic_across_thread_budgets() {
    let temp = TestDir::new();
    let original_path = temp.child("original-large.nds");
    let driver_path = temp.child("driver.dldi");
    let modified_path = temp.child("modified-large.nds");
    let patch_single = temp.child("single.dldi");
    let patch_parallel = temp.child("parallel.dldi");

    let slot_offset = 0x300;
    let mem_offset = 0x0200_0000i32;
    let mut original = build_test_app_with_slot(slot_offset, 12, mem_offset, "Default driver");
    original.resize(THREAD_WORK_CHUNK_BYTES + 256 * 1024, 0xCD);
    let driver = build_test_dldi_driver(
        10,
        0xBF81_0000u32 as i32,
        "Threaded Create Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );

    fs::write(&original_path, &original).expect("fixture");
    fs::write(&driver_path, &driver).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    handler
        .apply(
            &PatchApplyRequest {
                input: original_path.clone(),
                patches: vec![driver_path],
                output: modified_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("apply");

    let single_report = handler
        .create(
            &PatchCreateRequest {
                original: original_path.clone(),
                modified: modified_path.clone(),
                output: patch_single.clone(),
                format: "dldi".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("single create");
    let parallel_report = handler
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: patch_parallel.clone(),
                format: "dldi".into(),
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
        fs::read(patch_single).expect("single patch"),
        fs::read(patch_parallel).expect("parallel patch")
    );
}

fn build_test_app_with_slot(
    slot_offset: usize,
    allocated_log2: u8,
    mem_offset: i32,
    friendly_name: &str,
) -> Vec<u8> {
    let slot_size = 1usize << allocated_log2;
    let mut file = vec![0xCDu8; slot_offset + slot_size + 0x80];
    let mut slot = build_test_dldi_driver(
        allocated_log2,
        mem_offset,
        friendly_name,
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );

    // Placeholder drivers usually advertise their reserved capacity.
    slot[DO_ALLOCATED_SPACE] = allocated_log2;
    file[slot_offset..slot_offset + slot_size].copy_from_slice(&slot);
    file
}

fn build_test_dldi_driver(
    driver_log2: u8,
    base_address: i32,
    friendly_name: &str,
    fix_flags: u8,
) -> Vec<u8> {
    let size = 1usize << driver_log2;
    let mut bytes = vec![0u8; size];

    bytes[DO_MAGIC_STRING..DO_MAGIC_STRING + DLDI_MAGIC.len()].copy_from_slice(&DLDI_MAGIC);
    bytes[DO_VERSION] = DLDI_VERSION;
    bytes[DO_DRIVER_SIZE] = driver_log2;
    bytes[DO_FIX_SECTIONS] = fix_flags;
    bytes[DO_ALLOCATED_SPACE] = driver_log2;

    let name_bytes = friendly_name.as_bytes();
    let max_name_len = DO_TEXT_START - DO_FRIENDLY_NAME;
    let copy_len = name_bytes.len().min(max_name_len.saturating_sub(1));
    bytes[DO_FRIENDLY_NAME..DO_FRIENDLY_NAME + copy_len].copy_from_slice(&name_bytes[..copy_len]);

    let size_i32 = i32::try_from(size).expect("size fits");
    write_i32(&mut bytes, DO_TEXT_START, base_address);
    write_i32(&mut bytes, DO_DATA_END, base_address + size_i32);
    write_i32(&mut bytes, DO_GLUE_START, base_address + 0xA0);
    write_i32(&mut bytes, DO_GLUE_END, base_address + 0xA8);
    write_i32(&mut bytes, DO_GOT_START, base_address + 0xA8);
    write_i32(&mut bytes, DO_GOT_END, base_address + 0xB0);
    write_i32(&mut bytes, DO_BSS_START, base_address + 0xB0);
    write_i32(&mut bytes, DO_BSS_END, base_address + 0xC0);
    write_i32(
        &mut bytes,
        DO_STARTUP,
        base_address + i32::try_from(DO_CODE).expect("fits"),
    );
    write_i32(
        &mut bytes,
        DO_READ_SECTORS,
        base_address + i32::try_from(DO_CODE + 8).expect("fits"),
    );
    write_i32(
        &mut bytes,
        DO_WRITE_SECTORS,
        base_address + i32::try_from(DO_CODE + 12).expect("fits"),
    );
    write_i32(
        &mut bytes,
        DO_SHUTDOWN,
        base_address + i32::try_from(DO_CODE + 16).expect("fits"),
    );

    write_i32(&mut bytes, DO_CODE + 4, base_address + 0xD0);
    write_i32(&mut bytes, DO_CODE + 12, base_address + 0xD8);
    write_i32(&mut bytes, 0xA0, base_address + 0x80);
    write_i32(&mut bytes, 0xA8, base_address + 0x84);

    for byte in &mut bytes[0xB0..0xC0] {
        *byte = 0x7F;
    }

    bytes
}

fn write_i32(bytes: &mut [u8], offset: usize, value: i32) {
    bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
}

/// A minimal DLDI header block: valid magic and version, with the caller free to
/// corrupt one field.
fn build_dldi_header_block() -> Vec<u8> {
    let mut bytes = vec![0u8; 0x80];
    bytes[DO_MAGIC_STRING..DO_MAGIC_STRING + DLDI_MAGIC.len()].copy_from_slice(&DLDI_MAGIC);
    bytes[DO_VERSION] = DLDI_VERSION;
    bytes[DO_DRIVER_SIZE] = 7;
    bytes[DO_ALLOCATED_SPACE] = 7;
    bytes
}

fn parse_dldi_error(temp: &TestDir, name: &str, bytes: &[u8]) -> String {
    let patch_path = temp.child(name);
    fs::write(&patch_path, bytes).expect("fixture");
    DldiPatchHandler::new(&DLDI)
        .parse(&patch_path, &test_context_with_threads(temp, 1))
        .expect_err("parse should fail")
        .to_string()
}

#[test]
fn probe_reports_extension_confidence() {
    let handler = DldiPatchHandler::new(&DLDI);
    assert!(matches!(
        handler.probe(std::path::Path::new("driver.dldi")),
        ProbeConfidence::Extension
    ));
}

#[test]
fn parse_reports_the_driver_name_and_size() {
    let temp = TestDir::new();
    let patch_path = temp.child("driver.dldi");
    let patch = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Test Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    fs::write(&patch_path, &patch).expect("fixture");

    let handler = DldiPatchHandler::new(&DLDI);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(
        report
            .label
            .contains("parsed DLDI patch for driver `Test Driver` (256 byte(s))"),
        "unexpected label: {}",
        report.label
    );
}

#[test]
fn parse_rejects_malformed_dldi_headers() {
    let temp = TestDir::new();

    let too_small = parse_dldi_error(&temp, "tiny.dldi", &[0u8; 16]);
    assert!(too_small.contains("too small to contain a valid DLDI header"));

    let mut bad_version = build_dldi_header_block();
    bad_version[DO_VERSION] = DLDI_VERSION + 1;
    let error = parse_dldi_error(&temp, "version.dldi", &bad_version);
    assert!(error.contains("unsupported DLDI version"));

    // A 64-byte driver cannot hold the 128-byte DLDI header.
    let mut small_driver = build_dldi_header_block();
    small_driver[DO_DRIVER_SIZE] = 6;
    let error = parse_dldi_error(&temp, "small-driver.dldi", &small_driver);
    assert!(error.contains("is smaller than header size"));

    let mut huge_exponent = build_dldi_header_block();
    huge_exponent[DO_DRIVER_SIZE] = 200;
    let error = parse_dldi_error(&temp, "huge-exponent.dldi", &huge_exponent);
    assert!(error.contains("exceeds platform limits"));
}

#[test]
fn validate_reports_the_driver_it_would_patch() {
    let temp = TestDir::new();
    let input_path = temp.child("validate-input.nds");
    let patch_path = temp.child("validate-driver.dldi");

    let slot_offset = 0x200;
    let input = build_test_app_with_slot(slot_offset, 12, 0x0200_0000i32, "Default driver");
    let patch = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Test Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    fs::write(&input_path, &input).expect("fixture");
    fs::write(&patch_path, &patch).expect("fixture");

    let report = DldiPatchHandler::new(&DLDI)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");

    assert_eq!(report.stage, "validate");
    assert!(
        report
            .label
            .contains("validated DLDI driver `Test Driver` for `Default driver` at 0x00000200"),
        "unexpected label: {}",
        report.label
    );
}

#[test]
fn validate_reports_unsupported_when_the_input_has_no_dldi_slot() {
    let temp = TestDir::new();
    let input_path = temp.child("no-slot.nds");
    let patch_path = temp.child("no-slot-driver.dldi");

    fs::write(&input_path, vec![0xCDu8; 0x800]).expect("fixture");
    let patch = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Test Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    fs::write(&patch_path, &patch).expect("fixture");

    let report = DldiPatchHandler::new(&DLDI)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");

    assert_eq!(report.status, OperationStatus::Unsupported);
    assert_eq!(report.stage, "validate");
}

#[test]
fn validate_warns_when_the_patch_exceeds_the_allocated_space() {
    let temp = TestDir::new();
    let input_path = temp.child("small-slot.nds");
    let patch_path = temp.child("big-driver.dldi");

    let input = build_test_app_with_slot(0x500, 8, 0x0220_0000i32, "Default driver");
    let patch = build_test_dldi_driver(
        12,
        0xBF82_0000u32 as i32,
        "Oversized Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    fs::write(&input_path, &input).expect("fixture");
    fs::write(&patch_path, &patch).expect("fixture");

    let report = DldiPatchHandler::new(&DLDI)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");

    assert!(
        report
            .label
            .contains("warning=not enough space for DLDI patch"),
        "unexpected label: {}",
        report.label
    );
}

fn dldi_create_error(temp: &TestDir, name: &str, original: &[u8], modified: &[u8]) -> String {
    let original_path = temp.child(&format!("{name}-original.nds"));
    let modified_path = temp.child(&format!("{name}-modified.nds"));
    let output_path = temp.child(&format!("{name}.dldi"));
    fs::write(&original_path, original).expect("original fixture");
    fs::write(&modified_path, modified).expect("modified fixture");

    DldiPatchHandler::new(&DLDI)
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: output_path,
                format: "DLDI".into(),
            },
            &test_context_with_threads(temp, 1),
        )
        .expect_err("create should fail")
        .to_string()
}

#[test]
fn apply_rejects_an_input_slot_that_declares_more_than_the_file_holds() {
    let temp = TestDir::new();
    let input_path = temp.child("short-slot.nds");
    let patch_path = temp.child("short-slot-driver.dldi");
    let output_path = temp.child("short-slot-output.nds");

    // Keep the slot header but cut the file short of the 4 KiB it advertises.
    let slot_offset = 0x200;
    let mut input = build_test_app_with_slot(slot_offset, 12, 0x0200_0000i32, "Default driver");
    input.truncate(slot_offset + 0x90);
    fs::write(&input_path, &input).expect("input fixture");

    let patch = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Test Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    fs::write(&patch_path, &patch).expect("patch fixture");

    let error = DldiPatchHandler::new(&DLDI)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("a slot larger than the remaining file must be rejected");
    assert!(
        error.to_string().contains(
            "input DLDI section declares 4096 byte(s), but only 144 byte(s) are available"
        ),
        "unexpected error: {error}"
    );
}

#[test]
fn apply_rejects_an_implausible_driver_size_as_a_corrupt_patch() {
    let temp = TestDir::new();
    let input_path = temp.child("huge-driver.nds");
    let patch_path = temp.child("huge-driver.dldi");
    let output_path = temp.child("huge-driver-output.nds");

    let slot_offset = 0x200;
    let input = build_test_app_with_slot(slot_offset, 12, 0x0200_0000i32, "Default driver");
    fs::write(&input_path, &input).expect("input fixture");

    // A truncated driver whose header advertises 2^40 bytes, far beyond any plausible output.
    let mut patch = build_test_dldi_driver(
        8,
        0xBF80_0000u32 as i32,
        "Test Driver",
        FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS,
    );
    patch[DO_DRIVER_SIZE] = 40;
    fs::write(&patch_path, &patch).expect("patch fixture");

    let error = DldiPatchHandler::new(&DLDI)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("an implausible driver size must be rejected");
    assert_eq!(
        error.code(),
        Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
        "{error}"
    );
    assert!(!output_path.exists(), "no output may be created");
}

#[test]
fn create_rejects_inputs_whose_dldi_section_moved() {
    let temp = TestDir::new();
    let original = build_test_app_with_slot(0x200, 8, 0x0200_0000i32, "Default driver");
    let modified = build_test_app_with_slot(0x400, 8, 0x0200_0000i32, "Test Driver");

    let error = dldi_create_error(&temp, "moved", &original, &modified);
    assert!(
        error.contains("DLDI section moved between inputs"),
        "unexpected error: {error}"
    );
}

#[test]
fn create_rejects_a_modified_input_that_differs_outside_the_dldi_section() {
    let temp = TestDir::new();
    let original = build_test_app_with_slot(0x200, 8, 0x0200_0000i32, "Default driver");
    let mut modified = build_test_app_with_slot(0x200, 8, 0x0200_0000i32, "Test Driver");
    // A byte well before the slot cannot be reproduced by a DLDI patch.
    modified[0x10] ^= 0xFF;

    let error = dldi_create_error(&temp, "outside", &original, &modified);
    assert!(
        error.contains("not representable as a pure DLDI patch over original"),
        "unexpected error: {error}"
    );
}

#[test]
fn create_rejects_inputs_without_a_patchable_slot() {
    let temp = TestDir::new();
    let with_slot = build_test_app_with_slot(0x200, 8, 0x0200_0000i32, "Default driver");
    let without_slot = vec![0xCDu8; 0x800];

    let missing_original = dldi_create_error(&temp, "no-original", &without_slot, &with_slot);
    assert!(
        missing_original.contains("original input does not contain a patchable DLDI section"),
        "unexpected error: {missing_original}"
    );

    let missing_modified = dldi_create_error(&temp, "no-modified", &with_slot, &without_slot);
    assert!(
        missing_modified.contains("modified input does not contain a patchable DLDI section"),
        "unexpected error: {missing_modified}"
    );
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0444() {
    let source = build_test_app_with_slot(0x200, 12, 0x0200_0000, "Default driver");
    let patch = build_test_dldi_driver(8, 0x0200_0000, "Test driver", 0);
    let mut target = source.clone();
    target[0x200..0x200 + patch.len()].copy_from_slice(&patch);
    target[0x200 + DO_ALLOCATED_SPACE] = 12;
    crate::test_support::assert_read_only_input_apply(
        &DldiPatchHandler::new(&DLDI),
        &source,
        &patch,
        &target,
        0o444,
    );
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0464() {
    let source = build_test_app_with_slot(0x200, 12, 0x0200_0000, "Default driver");
    let patch = build_test_dldi_driver(8, 0x0200_0000, "Test driver", 0);
    let mut target = source.clone();
    target[0x200..0x200 + patch.len()].copy_from_slice(&patch);
    target[0x200 + DO_ALLOCATED_SPACE] = 12;
    crate::test_support::assert_read_only_input_apply(
        &DldiPatchHandler::new(&DLDI),
        &source,
        &patch,
        &target,
        0o464,
    );
}

/// dlditool copies exactly the bytes in the driver file and never requires the file to span the
/// `1 << driverSize` slot, so real drivers that stop before their BSS are valid.
#[test]
fn parse_accepts_a_driver_file_shorter_than_its_declared_size() {
    let temp = TestDir::new();
    let patch_path = temp.child("short.dldi");
    let mut header_only = build_dldi_header_block();
    header_only[DO_DRIVER_SIZE] = 9;
    fs::write(&patch_path, &header_only).expect("fixture");

    let report = DldiPatchHandler::new(&DLDI)
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(
        report.label.contains("(512 byte(s))"),
        "unexpected label: {}",
        report.label
    );
}

fn read_slot_i32(output: &[u8], slot_offset: usize, field: usize) -> i32 {
    let start = slot_offset + field;
    i32::from_le_bytes(output[start..start + 4].try_into().expect("len"))
}

fn apply_dldi(temp: &TestDir, input: &[u8], patch: &[u8]) -> Vec<u8> {
    let input_path = temp.child("input.nds");
    let patch_path = temp.child("driver.dldi");
    let output_path = temp.child("output.nds");
    fs::write(&input_path, input).expect("fixture");
    fs::write(&patch_path, patch).expect("fixture");
    DldiPatchHandler::new(&DLDI)
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(temp, 1),
        )
        .expect("apply");
    fs::read(output_path).expect("output")
}

/// A stub with text_start 0 locates itself from its own startup pointer (dlditool.c reads
/// `startup - DO_code` before copying the driver over the stub).
#[test]
fn apply_derives_the_memory_offset_from_the_stub_startup_when_text_start_is_zero() {
    let slot_offset = 0x200;
    let base = 0xBF80_0000u32 as i32;
    let patch = build_test_dldi_driver(8, base, "Driver", FIX_ALL | FIX_GLUE | FIX_GOT | FIX_BSS);

    // (stub startup, memory offset it implies); the patch's own startup is base + 0x80.
    for (stub_startup, mem_offset) in [(0x0200_0080, 0x0200_0000), (0, -0x80)] {
        let temp = TestDir::new();
        let mut input = build_test_app_with_slot(slot_offset, 12, 0x0200_0000, "Stub");
        write_i32(&mut input, slot_offset + DO_TEXT_START, 0);
        write_i32(&mut input, slot_offset + DO_STARTUP, stub_startup);

        let output = apply_dldi(&temp, &input, &patch);

        let field = |name| read_slot_i32(&output, slot_offset, name);
        assert_eq!(field(DO_TEXT_START), mem_offset, "{stub_startup}");
        assert_eq!(field(DO_DATA_END), mem_offset + 0x100, "{stub_startup}");
        assert_eq!(field(DO_STARTUP), mem_offset + 0x80, "{stub_startup}");
        assert_eq!(field(DO_READ_SECTORS), mem_offset + 0x88, "{stub_startup}");
        // A pointer into the driver's own text/data is relocated too.
        assert_eq!(field(DO_CODE + 4), mem_offset + 0xD0, "{stub_startup}");
    }
}

/// dlditool's fix-up loops run zero times for an empty or inverted range and its BSS clear only
/// touches the slot, so none of these driver shapes make it fail.
#[test]
fn apply_tolerates_empty_inverted_and_oversized_section_ranges() {
    let slot_offset = 0x200;
    let mem_offset = 0x0200_0000;
    let input = build_test_app_with_slot(slot_offset, 12, mem_offset, "Stub");

    // Inverted glue range with FIX_GLUE only: the pointer at 0xA0 is left unrelocated.
    let base = 0xBF80_0000u32 as i32;
    let mut inverted_glue = build_test_dldi_driver(8, base, "Glue", FIX_GLUE);
    write_i32(&mut inverted_glue, DO_GLUE_START, base + 0xB0);
    write_i32(&mut inverted_glue, DO_GLUE_END, base + 0xA0);
    let output = apply_dldi(&TestDir::new(), &input, &inverted_glue);
    assert_eq!(read_slot_i32(&output, slot_offset, 0xA0), base + 0x80);

    // Empty glue range at address 0 with a positive base: the slot-relative index is negative.
    let positive_base = 0x0C00_0000;
    let mut empty_glue = build_test_dldi_driver(8, positive_base, "Glue", FIX_GLUE);
    write_i32(&mut empty_glue, DO_GLUE_START, 0);
    write_i32(&mut empty_glue, DO_GLUE_END, 0);
    let output = apply_dldi(&TestDir::new(), &input, &empty_glue);
    assert_eq!(
        read_slot_i32(&output, slot_offset, DO_STARTUP),
        mem_offset + 0x80
    );

    // BSS running past the 256-byte driver: only the part inside the slot is cleared.
    let mut long_bss = build_test_dldi_driver(8, base, "Bss", FIX_BSS);
    write_i32(&mut long_bss, DO_BSS_START, base + 0xF0);
    write_i32(&mut long_bss, DO_BSS_END, base + 0x200);
    long_bss[0xE0..0x100].fill(0x7F);
    let output = apply_dldi(&TestDir::new(), &input, &long_bss);
    let slot = &output[slot_offset..slot_offset + 0x100];
    assert!(slot[0xE0..0xF0].iter().all(|byte| *byte == 0x7F));
    assert!(slot[0xF0..0x100].iter().all(|byte| *byte == 0));
}

fn validate_label(temp: &TestDir, input: &[u8], patch: &[u8]) -> String {
    let input_path = temp.child("validate-input.nds");
    let patch_path = temp.child("validate-driver.dldi");
    fs::write(&input_path, input).expect("fixture");
    fs::write(&patch_path, patch).expect("fixture");
    DldiPatchHandler::new(&DLDI)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(temp, 1),
        )
        .expect("validate")
        .label
}

#[test]
fn a_slot_that_exactly_fits_the_driver_and_the_file_needs_no_warning() {
    let temp = TestDir::new();
    let slot_offset = 0x200;
    let mut input = build_test_app_with_slot(slot_offset, 8, 0x0200_0000, "Default driver");
    input.truncate(slot_offset + 0x100);
    let patch = build_test_dldi_driver(8, 0xBF80_0000u32 as i32, "Test Driver", FIX_ALL);

    let label = validate_label(&temp, &input, &patch);
    assert_eq!(
        label,
        "validated DLDI driver `Test Driver` for `Default driver` at 0x00000200"
    );
    let output = apply_dldi(&temp, &input, &patch);
    assert_eq!(output.len(), input.len());
    assert_eq!(output[slot_offset + DO_DRIVER_SIZE], 8);
}

#[test]
fn validate_propagates_coded_errors_other_than_a_missing_slot() {
    let temp = TestDir::new();
    let input_path = temp.child("huge-input.nds");
    let patch_path = temp.child("huge-driver.dldi");
    fs::write(
        &input_path,
        build_test_app_with_slot(0x200, 12, 0x0200_0000, "Default driver"),
    )
    .expect("fixture");
    let mut patch = build_test_dldi_driver(8, 0xBF80_0000u32 as i32, "Test Driver", FIX_ALL);
    patch[DO_DRIVER_SIZE] = 40;
    fs::write(&patch_path, &patch).expect("fixture");

    let error = DldiPatchHandler::new(&DLDI)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("an implausible driver size is not a missing slot");
    assert_eq!(
        error.code(),
        Some(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE),
        "{error}"
    );
}

#[test]
fn create_accepts_a_modified_section_that_ends_exactly_at_the_end_of_the_file() {
    let temp = TestDir::new();
    let slot_offset = 0x200;
    let mut original = build_test_app_with_slot(slot_offset, 8, 0x0200_0000, "Original");
    original.truncate(slot_offset + 0x100);
    let mut modified = original.clone();
    let driver = build_test_dldi_driver(8, 0x0200_0000, "Modified", FIX_ALL);
    modified[slot_offset..].copy_from_slice(&driver);
    let original_path = temp.child("exact-original.nds");
    let modified_path = temp.child("exact-modified.nds");
    let output_path = temp.child("exact.dldi");
    fs::write(&original_path, &original).expect("original");
    fs::write(&modified_path, &modified).expect("modified");

    DldiPatchHandler::new(&DLDI)
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: output_path.clone(),
                format: "DLDI".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("a section ending at the file end is in bounds");
    assert_eq!(fs::read(output_path).expect("patch").len(), 0x100);
}

#[test]
fn create_rejects_a_modified_section_that_runs_past_the_end_of_the_file() {
    let temp = TestDir::new();
    let slot_offset = 0x200;
    let original = build_test_app_with_slot(slot_offset, 8, 0x0200_0000, "Original");
    let mut modified = original.clone();
    modified.truncate(slot_offset + 0xFF);
    let message = dldi_create_error(&temp, "short-modified", &original, &modified);
    assert!(
        message.contains("modified DLDI section exceeded input length"),
        "{message}"
    );
}

#[test]
fn each_fix_flag_relocates_only_its_own_section() {
    let slot_offset = 0x200;
    let base = 0xBF80_0000u32 as i32;
    let mem_offset = 0x0200_0000;
    let input = build_test_app_with_slot(slot_offset, 12, mem_offset, "Stub");
    // FIX_ALL walks only text..data_end, so shrink it below the glue and GOT tables.
    let patch_with = |flags| {
        let mut patch = build_test_dldi_driver(8, base, "Flags", flags);
        write_i32(&mut patch, DO_DATA_END, base + 0x90);
        patch
    };
    // (flags, glue pointer at 0xA0 relocated, GOT pointer at 0xA8 relocated)
    for (flags, glue, got) in [
        (FIX_ALL, false, false),
        (FIX_GLUE, true, false),
        (FIX_GOT, false, true),
    ] {
        let output = apply_dldi(&TestDir::new(), &input, &patch_with(flags));
        let expected = |relocated: bool, original: i32| {
            if relocated {
                mem_offset + (original - base)
            } else {
                original
            }
        };
        assert_eq!(
            read_slot_i32(&output, slot_offset, 0xA0),
            expected(glue, base + 0x80),
            "glue pointer with flags {flags:#x}"
        );
        assert_eq!(
            read_slot_i32(&output, slot_offset, 0xA8),
            expected(got, base + 0x84),
            "GOT pointer with flags {flags:#x}"
        );
    }
}

#[test]
fn a_header_only_driver_of_exactly_128_bytes_parses() {
    let temp = TestDir::new();
    let patch_path = temp.child("header-only.dldi");
    fs::write(&patch_path, build_dldi_header_block()).expect("fixture");
    let report = DldiPatchHandler::new(&DLDI)
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(report.label.contains("(128 byte(s))"), "{}", report.label);
}

#[test]
fn strict_parsing_accepts_a_driver_buffer_exactly_as_long_as_it_declares() {
    let driver = build_test_dldi_driver(8, 0xBF80_0000u32 as i32, "Exact", FIX_ALL);
    assert_eq!(
        parse_dldi_bytes(&driver, "patch")
            .expect("exact")
            .driver_size_bytes,
        256
    );
    let mut longer = driver.clone();
    longer.extend_from_slice(&[0; 44]);
    assert_eq!(
        parse_dldi_bytes(&longer, "patch")
            .expect("longer")
            .driver_size_bytes,
        256
    );
    let error = parse_dldi_bytes(&driver[..255], "patch").expect_err("one byte short");
    assert_eq!(
        error.to_string(),
        "validation failed: patch declares 256 byte(s), but only 255 byte(s) are available"
    );
}

#[test]
fn pointer_relocation_covers_the_last_word_and_excludes_the_end_address() {
    let ddmem_start = 0x1000_i32;
    let word = |value: i32| value.to_le_bytes();
    let mut patch = Vec::new();
    patch.extend_from_slice(&word(ddmem_start + 4));
    patch.extend_from_slice(&word(ddmem_start + 16));
    let mut slot = Vec::new();
    slot.extend_from_slice(&[0; 4]);
    slot.extend_from_slice(&word(0x1100));
    slot.extend_from_slice(&word(0x10FC));
    slot.extend_from_slice(&word(0x1000));

    relocate_pointer_range(
        &mut slot,
        &patch,
        PointerRelocation {
            start_offset: 0,
            end_offset: 4,
            ddmem_start: i64::from(ddmem_start),
            ddmem_end: 0x1100,
            relocation: 0x20,
            section_label: "test range",
        },
    )
    .expect("relocate");

    let words: Vec<i32> = slot
        .chunks_exact(4)
        .map(|chunk| i32::from_le_bytes(chunk.try_into().expect("word")))
        .collect();
    assert_eq!(words, [0, 0x1100, 0x111C, 0x1020]);
}

#[test]
fn slot_ranges_accept_zero_and_equal_bounds_and_reject_negative_or_inverted_ones() {
    assert_eq!(slot_range(0, 4, "test").expect("zero start"), (0, 4));
    assert_eq!(slot_range(0, 0, "test").expect("empty"), (0, 0));
    assert_eq!(slot_range(3, 3, "test").expect("equal"), (3, 3));
    for (start, end) in [(-1, 4), (4, -1), (-2, -1)] {
        assert_eq!(
            slot_range(start, end, "test")
                .expect_err("negative")
                .to_string(),
            "validation failed: test range resolved to a negative offset",
            "{start}..{end}"
        );
    }
    for (start, end) in [(4, 0), (5, 3)] {
        assert_eq!(
            slot_range(start, end, "test")
                .expect_err("inverted")
                .to_string(),
            "validation failed: test range is inverted",
            "{start}..{end}"
        );
    }
}

#[test]
fn a_header_near_the_end_of_the_file_reads_only_the_bytes_that_exist() {
    let temp = TestDir::new();
    let path = temp.child("near-end.nds");
    fs::write(&path, vec![0u8; 0x200]).expect("fixture");
    let error = read_dldi_header_for_apply_from_path(&path, 0x1C0, 0x200).expect_err("short");
    assert_eq!(
        error.to_string(),
        "validation failed: modified DLDI section is too small to contain a valid DLDI header"
    );
}

#[test]
fn slot_search_covers_a_file_that_is_exactly_the_magic() {
    let temp = TestDir::new();
    let path = temp.child("magic-only.bin");
    let open = |path: &std::path::Path| {
        BlockCacheReader::open(
            path,
            DEFAULT_BLOCK_CACHE_SIZE_BYTES,
            DEFAULT_BLOCK_CACHE_MAX_BLOCKS,
        )
        .expect("reader")
    };
    fs::write(&path, DLDI_MAGIC).expect("fixture");
    assert_eq!(
        find_dldi_slot_in_reader(&mut open(&path), DLDI_MAGIC.len() as u64).expect("search"),
        Some(0)
    );
    fs::write(&path, &DLDI_MAGIC[..DLDI_MAGIC.len() - 1]).expect("fixture");
    assert_eq!(
        find_dldi_slot_in_reader(&mut open(&path), DLDI_MAGIC.len() as u64 - 1).expect("search"),
        None
    );
}

#[test]
fn work_chunks_are_four_mebibytes_for_apply_and_create_planning() {
    const CHUNK: usize = 4 * 1024 * 1024;
    let capability = |threads| ThreadCapability::Parallel {
        max_threads: Some(threads),
    };
    assert_eq!(dldi_apply_thread_capability(CHUNK), capability(1));
    assert_eq!(dldi_apply_thread_capability(CHUNK + 1), capability(2));
    assert_eq!(dldi_create_thread_capability(CHUNK, 10), capability(1));
    assert_eq!(dldi_create_thread_capability(10, CHUNK + 1), capability(2));
}
