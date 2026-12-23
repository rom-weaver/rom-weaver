use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use rom_weaver_core::{
    PatchApplyRequest, PatchCreateRequest, PatchHandler, RomWeaverError, RomWeaverErrorKind,
};
use serde_json::Value;

use super::{BSP_THREAD_WORK_CHUNK_BYTES, BSP_VM_SOURCE, BspPatchHandler, apply_bsp_patch_bytes};
use crate::{
    BSP,
    test_support::{TestDir, finishes_within_deadline, test_context_with_threads},
};

struct ReferenceVector {
    name: &'static str,
    patch_hex: &'static str,
    input_hex: &'static str,
}

enum ReferenceOutcome {
    Success(Vec<u8>),
    Failure(i64),
    Error(String),
}

const REFERENCE_VECTORS: &[ReferenceVector] = &[
    ReferenceVector {
        name: "noop_exit",
        patch_hex: "0600000000",
        input_hex: "010203",
    },
    ReferenceVector {
        name: "writebyte_seek",
        patch_hex: "600100000018ff0600000000",
        input_hex: "010203",
    },
    ReferenceVector {
        name: "fillbyte_seekend",
        patch_hex: "66000000007002000000aa0600000000",
        input_hex: "010203",
    },
    ReferenceVector {
        name: "writedata_label",
        patch_hex: "60000000007c1300000004000000060000000010203040",
        input_hex: "00000000",
    },
    ReferenceVector {
        name: "xordata_mask",
        patch_hex: "60000000006c13000000030000000600000000ff0ff0",
        input_hex: "102030",
    },
    ReferenceVector {
        name: "lock_unlock_truncatepos",
        patch_hex: "60010000008018aa620100000018bb8118cc820600000000",
        input_hex: "0102030405",
    },
    ReferenceVector {
        name: "conditional_ifeq",
        patch_hex: "840005000000500005000000150000000602000000600000000018770600000000",
        input_hex: "010203",
    },
    ReferenceVector {
        name: "call_return",
        patch_hex: "040a00000006000000006000000000185501",
        input_hex: "010203",
    },
    ReferenceVector {
        name: "stack_push_pop",
        patch_hex: "081200000008340000000a000a015000340000001d00000006030000005001120000002c0000000604000000600000000018990600000000",
        input_hex: "010203",
    },
    ReferenceVector {
        name: "nonzero_exit",
        patch_hex: "0601000000",
        input_hex: "010203",
    },
    // Nested bsppatch (0x94): the outer patch writes 0xAA at position 0, then
    // runs an embedded sub-patch that seeks to position 2 and writes 0xBB into
    // the shared file buffer before exiting; the outer patch resumes and exits.
    // A correct frame suspend/resume yields `aa00bb00`.
    ReferenceVector {
        name: "bsppatch_nested",
        patch_hex: "600000000018aa9400160000000c0000000600000000600200000018bb0600000000",
        input_hex: "00000000",
    },
];

fn decode_hex(hex: &str) -> Vec<u8> {
    assert_eq!(hex.len() % 2, 0, "hex fixtures must have even length");
    (0..hex.len())
        .step_by(2)
        .map(|offset| u8::from_str_radix(&hex[offset..offset + 2], 16).expect("valid hex"))
        .collect()
}

fn encode_hex(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        encoded.push_str(&format!("{byte:02x}"));
    }
    encoded
}

fn run_reference_patcher(
    runtime_path: &Path,
    patch_bytes: &[u8],
    input_bytes: &[u8],
) -> ReferenceOutcome {
    let reference_script = r#"
const fs = require("node:fs");
const vm = require("node:vm");
const runtimePath = process.env.BSP_RUNTIME;
const patchHex = process.env.PATCH_HEX;
const inputHex = process.env.INPUT_HEX;
const js = fs.readFileSync(runtimePath, "utf8");
const ctx = { setTimeout };
vm.createContext(ctx);
vm.runInContext(js, ctx);
const patch = Buffer.from(patchHex, "hex");
const input = Buffer.from(inputHex, "hex");
const patchBuffer = patch.buffer.slice(patch.byteOffset, patch.byteOffset + patch.byteLength);
const inputBuffer = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
const patcher = new ctx.BSPPatcher(patchBuffer, inputBuffer);
patcher.print = function (_message) { patcher.run(); };
patcher.menu = function (_options) { patcher.run(0); };
patcher.success = function (out) {
  const output = Buffer.from(new Uint8Array(out)).toString("hex");
  process.stdout.write(JSON.stringify({ state: 4, out: output }));
};
patcher.failure = function (code) {
  process.stdout.write(JSON.stringify({ state: 3, code: Number(code) }));
};
patcher.error = function (error) {
  process.stdout.write(JSON.stringify({ state: 2, error: String(error) }));
};
patcher.run();
"#;

    let output = Command::new("node")
        .arg("-e")
        .arg(reference_script)
        .env("BSP_RUNTIME", runtime_path.as_os_str())
        .env("PATCH_HEX", encode_hex(patch_bytes))
        .env("INPUT_HEX", encode_hex(input_bytes))
        .output()
        .expect("failed to execute Node.js reference runtime");

    assert!(
        output.status.success(),
        "reference runtime failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let parsed: Value = serde_json::from_slice(&output.stdout).expect("reference json output");
    let state = parsed["state"].as_i64().expect("state should be a number");
    match state {
        4 => {
            let out_hex = parsed["out"].as_str().expect("output hex string");
            ReferenceOutcome::Success(decode_hex(out_hex))
        }
        3 => ReferenceOutcome::Failure(parsed["code"].as_i64().expect("failure code")),
        2 => ReferenceOutcome::Error(
            parsed["error"]
                .as_str()
                .expect("reference error")
                .to_string(),
        ),
        other => panic!("unexpected reference state {other}"),
    }
}

fn apply_fixture_with_threads(
    handler: &BspPatchHandler,
    temp: &TestDir,
    input_bytes: &[u8],
    patch_bytes: &[u8],
    threads: usize,
) -> (rom_weaver_core::OperationReport, Vec<u8>) {
    let input_path = temp.child("source.bin");
    let patch_path = temp.child("update.bsp");
    let output_path = temp.child("output.bin");
    fs::write(&input_path, input_bytes).expect("fixture");
    fs::write(&patch_path, patch_bytes).expect("fixture");

    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(temp, threads),
        )
        .expect("apply");

    let output = fs::read(output_path).expect("output");
    (report, output)
}

fn prepare_reference_runtime(temp: &TestDir) -> Option<PathBuf> {
    if Command::new("node").arg("--version").output().is_err() {
        eprintln!("skipping BSP reference parity test because Node.js is unavailable");
        return None;
    }

    let runtime_path = temp.child("reference_bsppatch.js");
    fs::write(&runtime_path, BSP_VM_SOURCE).expect("reference runtime fixture");
    Some(runtime_path)
}

#[test]
fn parse_reports_patch_size() {
    let temp = TestDir::new();
    let patch_path = temp.child("update.bsp");
    fs::write(&patch_path, [0x06, 0x00, 0x00, 0x00, 0x00]).expect("fixture");

    let handler = BspPatchHandler::new(&BSP);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse report");

    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    assert_eq!(report.stage, "parse");
    assert_eq!(report.format.as_deref(), Some("BSP"));
    assert!(report.label.contains("5 byte(s)"));
}

#[test]
fn apply_executes_patch_script() {
    let temp = TestDir::new();
    let handler = BspPatchHandler::new(&BSP);
    let (report, output) = apply_fixture_with_threads(
        &handler,
        &temp,
        &[0x01, 0x02, 0x03],
        &[0x18, 0xFF, 0x06, 0x00, 0x00, 0x00, 0x00],
        8,
    );

    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert_eq!(execution.effective_threads, 1);
    assert!(!execution.used_parallelism);
    assert_eq!(output, vec![0xFF, 0x02, 0x03]);
}

#[test]
fn apply_runs_nested_bsppatch_against_shared_buffer() {
    // Pins the frame suspend/resume path: the outer patch writes 0xAA at
    // position 0, a nested bsppatch (0x94) sub-patch writes 0xBB at position 2
    // of the shared file buffer, then the outer patch resumes and exits. The
    // child's exit code is delivered to the parent's waiting variable.
    let patch_bytes =
        decode_hex("600000000018aa9400160000000c0000000600000000600200000018bb0600000000");
    let output = apply_bsp_patch_bytes(patch_bytes.as_slice(), vec![0x00; 4], None)
        .expect("nested BSP patch should apply");
    assert_eq!(output, vec![0xAA, 0x00, 0xBB, 0x00]);
}

#[test]
fn apply_rejects_unbounded_bsppatch_nesting() {
    // A bsppatch (0x94) whose selected region is the opcode itself recurses without bound; each level
    // allocates a fresh frame, so without the depth cap it OOMs before the instruction budget trips.
    // The cap must turn it into a validation error instead. Encoding: 0x94, var=0, start=0, len=10
    // (the whole 10-byte opcode, so the child patch space is a copy of the opcode that recurses).
    let patch_bytes = [0x94, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0A, 0x00, 0x00, 0x00];
    let error = apply_bsp_patch_bytes(&patch_bytes, vec![0x00; 4], None)
        .expect_err("self-referential bsppatch must be rejected, not run to OOM");
    assert!(
        error
            .to_string()
            .contains("nesting exceeded the maximum depth"),
        "unexpected error: {error}"
    );
}

#[test]
fn apply_reports_parallel_execution_for_large_write_data_opcode() {
    let temp = TestDir::new();
    let payload_len = (BSP_THREAD_WORK_CHUNK_BYTES * 2) + 17;
    let payload: Vec<u8> = (0..payload_len).map(|index| (index % 251) as u8).collect();
    let payload_offset = 14u32;

    let mut patch_bytes = Vec::with_capacity(payload_offset as usize + payload_len);
    patch_bytes.push(0x7C);
    patch_bytes.extend_from_slice(&payload_offset.to_le_bytes());
    patch_bytes.extend_from_slice(&(payload_len as u32).to_le_bytes());
    patch_bytes.push(0x06);
    patch_bytes.extend_from_slice(&0u32.to_le_bytes());
    assert_eq!(patch_bytes.len(), payload_offset as usize);
    patch_bytes.extend_from_slice(&payload);

    let handler = BspPatchHandler::new(&BSP);
    let (report, output) = apply_fixture_with_threads(&handler, &temp, &[], &patch_bytes, 8);

    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.requested_threads, 8);
    assert!(execution.effective_threads > 1);
    assert!(execution.used_parallelism);
    assert_eq!(output, payload);
}

#[test]
fn apply_reports_threads_at_the_one_mebibyte_work_boundary() {
    for (input_len, expected_threads) in [(0, 1), (1_048_576, 1), (1_048_577, 2)] {
        let temp = TestDir::new();
        let input = vec![0x5a; input_len];
        let (report, output) = apply_fixture_with_threads(
            &BspPatchHandler::new(&BSP),
            &temp,
            &input,
            &[0x06, 0x00, 0x00, 0x00, 0x00],
            8,
        );

        let execution = report.thread_execution.expect("thread execution");
        assert_eq!(execution.effective_threads, expected_threads);
        assert_eq!(execution.used_parallelism, expected_threads > 1);
        assert_eq!(output, input);
    }
}

#[cfg(unix)]
#[test]
fn apply_preserves_output_metadata_errors_before_seeding() {
    let temp = TestDir::new();
    let input = temp.child("source.bin");
    let patch = temp.child("update.bsp");
    let output = temp.child(&"x".repeat(256));
    fs::write(&input, b"source").expect("fixture");
    fs::write(&patch, [0x06, 0x00, 0x00, 0x00, 0x00]).expect("fixture");
    let metadata_error = fs::symlink_metadata(&output).expect_err("filename exceeds NAME_MAX");
    assert_ne!(metadata_error.kind(), std::io::ErrorKind::NotFound);
    let expected_error = RomWeaverError::Io(metadata_error).to_string();

    let error = BspPatchHandler::new(&BSP)
        .apply(
            &PatchApplyRequest {
                input: input.clone(),
                patches: vec![patch],
                output,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("output inspection fails");

    assert_eq!(error.to_string(), expected_error);
    assert_eq!(fs::read(input).expect("input"), b"source");
}

#[test]
fn apply_surfaces_non_zero_exit_status() {
    let temp = TestDir::new();
    let input_path = temp.child("source.bin");
    let patch_path = temp.child("exit1.bsp");
    let output_path = temp.child("output.bin");

    fs::write(&input_path, [0x01, 0x02, 0x03]).expect("fixture");
    fs::write(&patch_path, [0x06, 0x01, 0x00, 0x00, 0x00]).expect("fixture");

    let handler = BspPatchHandler::new(&BSP);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect_err("non-zero exit should fail");

    assert!(
        error
            .to_string()
            .contains("BSP patch script exited with failure status 1")
    );
}

#[test]
fn apply_failure_error_carries_the_printed_messages() {
    let temp = TestDir::new();
    let input_path = temp.child("source.bin");
    let patch_path = temp.child("refuse.bsp");
    fs::write(&input_path, [0x01, 0x02, 0x03]).expect("fixture");

    // `print "Use the USA v1.0 ROM"; print "bell\x07 here"; exit 1`, strings after 15 bytes of code.
    let mut script = Vec::new();
    script.push(0x68);
    script.extend_from_slice(&15u32.to_le_bytes());
    script.push(0x68);
    script.extend_from_slice(&36u32.to_le_bytes());
    script.push(0x06);
    script.extend_from_slice(&1u32.to_le_bytes());
    assert_eq!(script.len(), 15);
    script.extend_from_slice(b"Use the USA v1.0 ROM\0");
    assert_eq!(script.len(), 36);
    script.extend_from_slice(b"bell\x07 here\0");
    fs::write(&patch_path, script).expect("fixture");

    let handler = BspPatchHandler::new(&BSP);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: temp.child("output.bin"),
            },
            &test_context_with_threads(&temp, 2),
        )
        .expect_err("non-zero exit should fail");

    assert_eq!(error.kind(), RomWeaverErrorKind::Validation);
    assert_eq!(
        error.to_string(),
        "validation failed: BSP patch script exited with failure status 1; BSP message 1: Use the USA v1.0 ROM; BSP message 2: bell here"
    );
}

#[test]
fn apply_preserves_existing_output_on_script_failure() {
    let temp = TestDir::new();
    let input = temp.child("source.bin");
    let patch = temp.child("bad.bsp");
    let output = temp.child("output.bin");
    fs::write(&input, b"abc").unwrap();
    let mut lost = Vec::new();
    for bytes in [
        vec![],
        vec![0x06],
        vec![0xc0],
        vec![0x18, 0x5a, 0xc0],
        vec![0x06, 1, 0, 0, 0],
    ] {
        fs::write(&patch, &bytes).unwrap();
        fs::write(&output, b"SENTINEL").unwrap();
        let error = BspPatchHandler::new(&BSP)
            .apply(
                &PatchApplyRequest {
                    input: input.clone(),
                    patches: vec![patch.clone()],
                    output: output.clone(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect_err("malformed BSP must fail");
        assert!(error.to_string().contains("BSP"), "{error}");
        if fs::read(&output).ok().as_deref() != Some(b"SENTINEL") {
            lost.push(bytes);
        }
        assert_eq!(fs::read(&input).unwrap(), b"abc");
    }
    assert!(lost.is_empty(), "existing BSP output lost: {lost:?}");
}

#[test]
fn apply_preserves_in_place_and_hardlinked_outputs_on_failure() {
    let temp = TestDir::new();
    let input = temp.child("source.bin");
    let patch = temp.child("change.bsp");
    let output = temp.child("output.bin");
    let alias = temp.child("alias.bin");
    for in_place in [false, true] {
        fs::write(&input, b"abc").unwrap();
        fs::write(&output, b"SENTINEL").unwrap();
        fs::hard_link(&output, &alias).unwrap();
        let source = if in_place { &output } else { &input };
        for (program, succeeds) in [
            (vec![0x18, 0x5a, 0xc0], false),
            (vec![0x18, 0x5a, 0x06, 0, 0, 0, 0], true),
        ] {
            fs::write(&patch, program).unwrap();
            let result = BspPatchHandler::new(&BSP).apply(
                &PatchApplyRequest {
                    input: source.clone(),
                    patches: vec![patch.clone()],
                    output: output.clone(),
                },
                &test_context_with_threads(&temp, 1),
            );
            assert_eq!(result.is_ok(), succeeds, "{result:?}");
            let expected: &[u8] = if !succeeds {
                b"SENTINEL"
            } else if in_place {
                b"ZENTINEL"
            } else {
                b"Zbc"
            };
            assert_eq!(fs::read(&output).unwrap(), expected);
            assert_eq!(fs::read(&alias).unwrap(), expected);
            assert_eq!(fs::read(&input).unwrap(), b"abc");
        }
        fs::remove_file(&alias).unwrap();
    }
}

#[test]
fn apply_removes_new_output_on_script_failure() {
    let temp = TestDir::new();
    let input = temp.child("source.bin");
    let patch = temp.child("bad.bsp");
    let output = temp.child("output.bin");
    fs::write(&input, b"abc").unwrap();
    fs::write(&patch, [0x18, 0x5a, 0xc0]).unwrap();
    BspPatchHandler::new(&BSP)
        .apply(
            &PatchApplyRequest {
                input,
                patches: vec![patch],
                output: output.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("malformed BSP must fail");
    assert!(!output.exists());
    assert!(fs::read_dir(temp.path()).unwrap().all(|entry| {
        !entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with(".rw-partial-")
    }));
}

#[test]
fn apply_matches_reference_runtime_vectors() {
    let temp = TestDir::new();
    let Some(runtime_path) = prepare_reference_runtime(&temp) else {
        return;
    };

    for vector in REFERENCE_VECTORS {
        let patch_bytes = decode_hex(vector.patch_hex);
        let input_bytes = decode_hex(vector.input_hex);
        let reference = run_reference_patcher(&runtime_path, &patch_bytes, &input_bytes);
        let ours = apply_bsp_patch_bytes(patch_bytes.as_slice(), input_bytes.clone(), None);

        match reference {
            ReferenceOutcome::Success(expected_output) => {
                let actual_output = ours.expect("BSP apply should succeed");
                assert_eq!(
                    actual_output, expected_output,
                    "BSP parity mismatch for case `{}`",
                    vector.name
                );
            }
            ReferenceOutcome::Failure(code) => {
                let error = ours.expect_err("BSP apply should fail");
                assert!(
                    error.to_string().contains(&format!(
                        "BSP patch script exited with failure status {code}"
                    )),
                    "BSP parity mismatch for case `{}`: expected failure code {}, got {}",
                    vector.name,
                    code,
                    error
                );
            }
            ReferenceOutcome::Error(reference_error) => {
                let error = ours.expect_err("BSP apply should error");
                assert!(
                    error.to_string().contains(&reference_error),
                    "BSP parity mismatch for case `{}`: expected runtime error containing `{}`, got `{}`",
                    vector.name,
                    reference_error,
                    error
                );
            }
        }
    }
}

#[test]
fn apply_rejects_menus_requiring_reference_interaction() {
    let temp = TestDir::new();
    let Some(runtime_path) = prepare_reference_runtime(&temp) else {
        return;
    };

    fn push_word(buffer: &mut Vec<u8>, value: u32) {
        buffer.extend_from_slice(&value.to_le_bytes());
    }

    let mut patch = Vec::new();
    patch.push(0x60); // seek 0
    push_word(&mut patch, 0);
    patch.push(0x6a); // menu v0, table
    patch.push(0x00);
    push_word(&mut patch, 64);
    patch.push(0x54); // ifne v0, 0, alt
    patch.push(0x00);
    push_word(&mut patch, 0);
    push_word(&mut patch, 31);
    patch.push(0x18); // writebyte 'A'
    patch.push(0x41);
    patch.push(0x06); // exit 0
    push_word(&mut patch, 0);
    patch.push(0x18); // alt: writebyte 'B'
    patch.push(0x42);
    patch.push(0x06); // exit 0
    push_word(&mut patch, 0);

    while patch.len() < 64 {
        patch.push(0);
    }
    push_word(&mut patch, 80);
    push_word(&mut patch, 82);
    push_word(&mut patch, 0xFFFF_FFFF);
    while patch.len() < 80 {
        patch.push(0);
    }
    patch.extend_from_slice(b"A\0B\0");

    let input = vec![0x00];
    let reference = run_reference_patcher(&runtime_path, &patch, &input);
    let error = apply_bsp_patch_bytes(&patch, input, None)
        .expect_err("interactive BSP menus must not silently select a branch");
    let expected = match reference {
        ReferenceOutcome::Success(bytes) => bytes,
        ReferenceOutcome::Failure(code) => panic!("reference failed with status {code}"),
        ReferenceOutcome::Error(error) => panic!("reference errored: {error}"),
    };

    assert_eq!(expected, vec![0x41]);
    assert!(
        error
            .to_string()
            .contains("interactive BSP menus are not supported"),
        "unexpected error: {error}"
    );
}

#[test]
fn create_is_reported_as_unsupported() {
    let temp = TestDir::new();
    let original_path = temp.child("original.bin");
    let modified_path = temp.child("modified.bin");
    let patch_path = temp.child("update.bsp");
    fs::write(&original_path, [0x01, 0x02]).expect("fixture");
    fs::write(&modified_path, [0x03, 0x04]).expect("fixture");

    let handler = BspPatchHandler::new(&BSP);
    let error = handler
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: patch_path,
                format: "BSP".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("create should be unsupported");

    assert!(
        error
            .to_string()
            .contains("BSP patch creation is not implemented")
    );
}

// --------------------------------------------------------------------------------------------
// BSP VM opcode error paths. The existing tests cover the happy-path opcodes (differentially
// against the JS reference runtime) but not the interpreter's guard branches, which only surface
// through the end-to-end suite. Each test hands the VM a hand-built byte program that lands on a
// single guard and asserts the wrapped `RomWeaverError::Validation` carries that guard's message.
// `apply_bsp_patch_bytes` wraps every VM failure as `Validation("BSP patch execution failed: …")`.
// --------------------------------------------------------------------------------------------

/// Push a 32-bit little-endian value onto a BSP program being assembled byte-by-byte.
fn push_word(buffer: &mut Vec<u8>, value: u32) {
    buffer.extend_from_slice(&value.to_le_bytes());
}

fn assert_bsp_program_error(patch: &[u8], input: Vec<u8>, fragment: &str) {
    let error =
        apply_bsp_patch_bytes(patch, input, None).expect_err("malformed BSP program should fail");
    assert!(
        matches!(error, RomWeaverError::Validation(ref message) if message.contains(fragment)),
        "expected `{fragment}`, got: {error:?}"
    );
}

#[test]
fn apply_rejects_undefined_opcode() {
    // 0xC0 is outside the opcode_parameters match -> "undefined opcode".
    assert_bsp_program_error(&[0xC0], vec![0x00], "undefined opcode");
}

#[test]
fn apply_rejects_division_by_zero() {
    // 0x2C: var[arg0] = arg1 / arg2, with the divisor word set to 0.
    let mut patch = vec![0x2C, 0x00];
    push_word(&mut patch, 10); // dividend
    push_word(&mut patch, 0); // divisor -> division by zero
    assert_bsp_program_error(&patch, vec![0x00], "division by zero");
}

#[test]
fn apply_rejects_modulo_by_zero() {
    // 0x30: var[arg0] = arg1 % arg2, divisor 0 -> same guard.
    let mut patch = vec![0x30, 0x00];
    push_word(&mut patch, 10);
    push_word(&mut patch, 0);
    assert_bsp_program_error(&patch, vec![0x00], "division by zero");
}

#[test]
fn apply_rejects_read_past_end_of_patch_space() {
    // 0x10: var[arg0] = patch_byte[arg1]; address points well past the patch length.
    let mut patch = vec![0x10, 0x00];
    push_word(&mut patch, 0xFFFF_FFF0);
    assert_bsp_program_error(&patch, vec![0x00], "past the end of the patch space");
}

#[test]
fn apply_rejects_invalid_ips_header() {
    // 0x86: ipspatch var[arg0] from address arg1. The bytes at that address are not the IPS
    // "PATCH" magic, so ipspatch_opcode returns "invalid IPS header".
    let mut patch = vec![0x86, 0x00];
    push_word(&mut patch, 7); // address of the (non-PATCH) embedded IPS stream
    patch.extend_from_slice(b"NOTIPS!"); // 7 bytes at offset 7
    assert_bsp_program_error(&patch, vec![0x00], "invalid IPS header");
}

#[test]
fn apply_rejects_invalid_unicode_codepoint() {
    // 0xA2: append Unicode char arg0 to the message buffer; above U+10FFFF is invalid.
    let mut patch = vec![0xA2];
    push_word(&mut patch, 0x11_0000); // > U+10FFFF
    assert_bsp_program_error(&patch, vec![0x00], "invalid Unicode character");
}

#[test]
fn message_buffer_overflow_is_discarded_without_failing_the_patch() {
    finishes_within_deadline(|| {
        // Programs from the BSP audit (bsp/gaps). Each fills the message buffer past rom-weaver's
        // 1 MiB cap, then clears or prints it and writes one byte; the reference engine has no cap
        // and succeeds, and the spec ("String handling") says the excess is silently discarded.
        let input: Vec<u8> = (0..16).collect();
        let with_first_byte = |byte: u8| {
            let mut expected = input.clone();
            expected[0] = byte;
            expected
        };
        let cases = [
            (
                "bufstring 70000 x 16 bytes, clearbuf",
                "8401000000 00a01f0000009b0140017011010006000000a71841060000000030313233343536373839616263646566 00",
                0x41,
            ),
            (
                "bufchar U+10000 x 300000, clearbuf",
                "840100000000a200000100 9b014001e0930400060000 00a7184206000000 00",
                0x42,
            ),
            (
                "bufstring 70000 x 16 bytes, printbuf",
                "8401000000 00a01f0000009b0140017011010006000000a61841060000000030313233343536373839616263646566 00",
                0x41,
            ),
        ];
        for (name, patch_hex, expected_byte) in cases {
            let patch = decode_hex(&patch_hex.replace(' ', ""));
            let output = apply_bsp_patch_bytes(&patch, input.clone(), None)
                .unwrap_or_else(|error| panic!("{name}: {error}"));
            assert_eq!(output, with_first_byte(expected_byte), "{name}");
        }
    });
}

#[test]
fn print_of_a_string_over_the_message_cap_is_truncated_without_failing_the_patch() {
    // `print .m; writebyte 0x43; exit 0` with a 1 MiB + 1 byte string at .m (audit
    // print_string_1MiB_plus1.bsp; the reference engine prints it whole and succeeds).
    let mut patch = decode_hex("680c0000001843 0600000000".replace(' ', "").as_str());
    patch.extend(std::iter::repeat_n(b'a', (1 << 20) + 1));
    patch.push(0);
    let output = apply_bsp_patch_bytes(&patch, (0..16).collect(), None).expect("apply");
    let mut expected: Vec<u8> = (0..16).collect();
    expected[0] = 0x43;
    assert_eq!(output, expected);
}

#[test]
fn apply_rejects_pop_from_empty_stack() {
    // 0x0A pops the stack into a variable; with an empty stack this hits the pop guard.
    assert_bsp_program_error(&[0x0A, 0x00], vec![0x00], "popped empty stack");
}

#[test]
fn apply_rejects_zero_length_nested_bsppatch() {
    // 0x94: bsppatch var[arg0] over patch[arg1..arg1+arg2]; a zero length is rejected.
    let mut patch = vec![0x94, 0x00];
    push_word(&mut patch, 0); // start
    push_word(&mut patch, 0); // len = 0 -> "invalid zero length"
    assert_bsp_program_error(&patch, vec![0x00], "invalid zero length");
}

// --------------------------------------------------------------------------------------------
// BSP VM data-movement / file-buffer success paths. These drive the interpreter's `VmFileBuffer`
// (open/write_at/read_exact_at/ensure_size/truncate/xor_range/sha1_digest) and the `write_data` /
// `utf8_decode` / `resize_stack` helpers directly, without the Node reference runtime. Each test
// runs a single hand-built program through `apply_bsp_patch_bytes`, which stages the input into a
// real temp file before executing, so the file-backed buffer is genuinely exercised.
// --------------------------------------------------------------------------------------------

/// Run a BSP program over `input` and assert the resulting file bytes equal `expected`.
fn assert_bsp_program_output(patch: &[u8], input: Vec<u8>, expected: Vec<u8>) {
    let output =
        apply_bsp_patch_bytes(patch, input, None).expect("well-formed BSP program should apply");
    assert_eq!(output, expected);
}

#[test]
fn apply_write_data_copies_patch_payload_and_grows_buffer() {
    // 0x7C: write_data(current_pointer, address, len). Seek 0, then copy two bytes embedded in the
    // patch into an empty file -> exercises write_data's ensure_size growth + VmFileBuffer::write_range.
    let mut patch = vec![0x60];
    push_word(&mut patch, 0); // seek 0
    patch.push(0x7C);
    push_word(&mut patch, 19); // patch-space address of the payload
    push_word(&mut patch, 2); // length
    patch.push(0x06);
    push_word(&mut patch, 0); // exit 0
    patch.extend_from_slice(&[0xAB, 0xCD]); // payload at offset 19
    assert_eq!(patch.len(), 21);

    assert_bsp_program_output(&patch, vec![], vec![0xAB, 0xCD]);
}

#[test]
fn apply_xor_data_masks_existing_file_bytes() {
    // 0x6C: when the pointer is inside the file, copy-or-xor folds onto xor_data -> VmFileBuffer::xor_range.
    let mut patch = vec![0x60];
    push_word(&mut patch, 0); // seek 0
    patch.push(0x6C);
    push_word(&mut patch, 19); // patch-space address of the mask
    push_word(&mut patch, 3); // length
    patch.push(0x06);
    push_word(&mut patch, 0); // exit 0
    patch.extend_from_slice(&[0xFF, 0x0F, 0xF0]); // mask at offset 19

    assert_bsp_program_output(&patch, vec![0x10, 0x20, 0x30], vec![0xEF, 0x2F, 0xC0]);
}

#[test]
fn apply_grows_file_via_ensure_size_when_writing_past_end() {
    // Seek past the end of a 1-byte file, then write a byte -> set_file_byte -> ensure_size growth
    // (zero-fills the gap) followed by VmFileBuffer::write_at at the new tail.
    let mut patch = vec![0x60];
    push_word(&mut patch, 3); // seek to offset 3 (beyond len 1)
    patch.push(0x18);
    patch.push(0xEE); // write byte 0xEE at the pointer
    patch.push(0x06);
    push_word(&mut patch, 0); // exit 0

    assert_bsp_program_output(&patch, vec![0x01], vec![0x01, 0x00, 0x00, 0xEE]);
}

#[test]
fn apply_truncates_file_buffer() {
    // 0x1E: truncate to the given size -> VmFileBuffer::truncate (shrink).
    let mut patch = vec![0x1E];
    push_word(&mut patch, 1); // truncate to 1 byte
    patch.push(0x06);
    push_word(&mut patch, 0); // exit 0

    assert_bsp_program_output(&patch, vec![0x01, 0x02, 0x03], vec![0x01]);
}

#[test]
fn apply_reads_file_byte_into_variable_then_writes_it_back() {
    // 0x0C reads a file byte into a variable (read_exact_at), 0x19 writes that variable back out.
    let mut patch = vec![0x0C, 0x00]; // var0 = read byte at pointer; pointer += 1
    patch.extend_from_slice(&[0x19, 0x00]); // write var0 at pointer; pointer += 1
    patch.push(0x06);
    push_word(&mut patch, 0); // exit 0

    assert_bsp_program_output(&patch, vec![0xAB, 0x00], vec![0xAB, 0xAB]);
}

#[test]
fn apply_decodes_utf8_string_opcode() {
    // 0x68 decodes a NUL-terminated UTF-8 string from the patch space (and discards it). Drives
    // utf8_decode's happy path without touching the file buffer. One string per sequence length:
    // a valid string of any length must be accepted, not reported as invalid UTF-8.
    for (label, text) in [
        ("one-byte", "Hi"),
        ("two-byte", "caf\u{e9}"),
        ("three-byte", "\u{20ac} \u{3042}"),
        ("four-byte", "\u{1f600}"),
        ("every length", "a\u{e9}\u{20ac}\u{1f600}z"),
    ] {
        let mut patch = vec![0x68];
        push_word(&mut patch, 10); // patch-space address of the string
        patch.push(0x06);
        push_word(&mut patch, 0); // exit 0
        patch.extend_from_slice(text.as_bytes()); // string at offset 10
        patch.push(0);

        let output = apply_bsp_patch_bytes(&patch, vec![0x01], None)
            .unwrap_or_else(|error| panic!("{label} string {text:?} must decode: {error:?}"));
        assert_eq!(output, vec![0x01], "{label}");
    }
}

#[test]
fn apply_rejects_invalid_utf8_string() {
    // utf8_decode collects bytes until NUL; a lone 0xFF is not valid UTF-8 -> "invalid UTF-8 string".
    let mut patch = vec![0x68];
    push_word(&mut patch, 10); // address of the invalid string
    patch.push(0x06);
    push_word(&mut patch, 0);
    patch.extend_from_slice(&[0xFF, 0x00]); // 0xFF, then NUL terminator
    assert_bsp_program_error(&patch, vec![0x01], "invalid UTF-8 string");
}

#[test]
fn apply_computes_file_sha1_digest_opcode() {
    // 0x16 hashes the file (VmFileBuffer::sha1_digest via update_hashes) and compares the result
    // to a 20-byte SHA-1 embedded in the patch. The mismatch bitmask lands in a variable and does
    // not affect output, so the file passes through unchanged while sha1_digest is exercised.
    let mut patch = vec![0x16, 0x00]; // sha1 -> var0
    push_word(&mut patch, 11); // patch-space address of the expected digest
    patch.push(0x06);
    push_word(&mut patch, 0); // exit 0
    patch.extend_from_slice(&[0u8; 20]); // 20-byte comparison digest at offset 11
    assert_eq!(patch.len(), 31);

    assert_bsp_program_output(&patch, vec![0x01, 0x02], vec![0x01, 0x02]);
}

#[test]
fn apply_resizes_stack_grow_then_shrink() {
    // 0xA8 resizeStack: grow to 4 entries (try_reserve + push) then shrink to 2 (pop) -> both
    // branches of resize_stack. The file is untouched.
    let mut patch = vec![0xA8];
    push_word(&mut patch, 4); // grow
    patch.push(0xA8);
    push_word(&mut patch, 2); // shrink
    patch.push(0x06);
    push_word(&mut patch, 0); // exit 0

    assert_bsp_program_output(&patch, vec![0x00], vec![0x00]);
}

#[test]
fn apply_rejects_oversized_stack_resize() {
    // 0xA8 with a size above BSP_MAX_STACK_LEN (1 << 24) is rejected before allocating.
    let mut patch = vec![0xA8];
    push_word(&mut patch, 0x0200_0000); // 33_554_432 > 16_777_216
    assert_bsp_program_error(&patch, vec![0x00], "exceeding the maximum of");
}

#[test]
fn apply_rejects_read_byte_past_file_end() {
    // 0x0C reads a file byte at the pointer; on an empty file get_file_byte's bounds guard fires.
    assert_bsp_program_error(&[0x0C, 0x00], vec![], "past the end of the file buffer");
}

#[test]
fn apply_rejects_read_halfword_past_file_end() {
    // 0x0D reads a halfword; on an empty file get_file_halfword's bounds guard fires.
    assert_bsp_program_error(&[0x0D, 0x00], vec![], "past the end of the file buffer");
}

#[test]
fn apply_rejects_read_word_past_file_end() {
    // 0x0E reads a word; on an empty file get_file_word's bounds guard fires.
    assert_bsp_program_error(&[0x0E, 0x00], vec![], "past the end of the file buffer");
}

#[test]
fn apply_in_place_patches_the_input_file_without_truncation() {
    let temp = TestDir::new();
    let path = temp.child("in-place.bin");
    let patch_path = temp.child("in-place.bsp");
    fs::write(&path, [0x01, 0x02, 0x03]).expect("fixture");
    fs::write(&patch_path, [0x18, 0xFF, 0x06, 0x00, 0x00, 0x00, 0x00]).expect("fixture");

    let report = BspPatchHandler::new(&BSP)
        .apply(
            &PatchApplyRequest {
                input: path.clone(),
                patches: vec![patch_path],
                output: path.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("in-place apply");

    assert!(report.label.contains("wrote 3 byte(s)"), "{}", report.label);
    assert_eq!(fs::read(&path).expect("output"), vec![0xFF, 0x02, 0x03]);
}

#[test]
fn validate_dry_runs_the_patch_script_and_leaves_no_output() {
    let temp = TestDir::new();
    let input_path = temp.child("validate-source.bin");
    let patch_path = temp.child("validate.bsp");
    fs::write(&input_path, [0x01, 0x02, 0x03]).expect("fixture");
    fs::write(&patch_path, [0x18, 0xFF, 0x06, 0x00, 0x00, 0x00, 0x00]).expect("fixture");

    let report = BspPatchHandler::new(&BSP)
        .validate(
            &rom_weaver_core::PatchValidateRequest {
                input: input_path.clone(),
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");

    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    // The dry run must not disturb the input it read.
    assert_eq!(
        fs::read(&input_path).expect("input"),
        vec![0x01, 0x02, 0x03]
    );
}

#[test]
fn validate_surfaces_a_script_that_exits_non_zero() {
    let temp = TestDir::new();
    let input_path = temp.child("validate-fail.bin");
    let patch_path = temp.child("validate-fail.bsp");
    fs::write(&input_path, [0x00]).expect("fixture");
    // `exit 1`: opcode 0x06 with a non-zero status word.
    fs::write(&patch_path, [0x06, 0x01, 0x00, 0x00, 0x00]).expect("fixture");

    let error = BspPatchHandler::new(&BSP)
        .validate(
            &rom_weaver_core::PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("a non-zero exit should fail validation");
    assert!(
        error.to_string().contains("exit"),
        "unexpected error: {error}"
    );
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0444() {
    let source = [1, 2, 3];
    let patch = decode_hex("600100000018ff0600000000");
    crate::test_support::assert_read_only_input_apply(
        &BspPatchHandler::new(&BSP),
        &source,
        &patch,
        &[1, 0xff, 3],
        0o444,
    );
}

// quality-reason: Unix owner permissions MUST be checked independently of group write bits.
#[cfg(unix)]
#[test]
fn apply_read_only_input_0464() {
    let source = [1, 2, 3];
    let patch = decode_hex("600100000018ff0600000000");
    crate::test_support::assert_read_only_input_apply(
        &BspPatchHandler::new(&BSP),
        &source,
        &patch,
        &[1, 0xff, 3],
        0o464,
    );
}
