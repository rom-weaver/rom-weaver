use rom_weaver_app::RomWeaverRunRequest;

use super::wasm_entry::{self, WASM_PANIC_MARKER};

fn parse_wasm_run_request(input: &str) -> Result<RomWeaverRunRequest, String> {
    wasm_entry::parse_wasm_run_request(input)
}

#[test]
fn panic_marker_is_the_literal_the_js_host_pins() {
    // The webapp-side counterpart lives in
    // packages/rom-weaver-webapp/tests/unit/wasm-panic-marker.test.ts and
    // hard-codes this same string - there is no single source of truth
    // shared across the Rust/JS boundary, so this assertion is the guard
    // against the two silently drifting apart.
    assert_eq!(WASM_PANIC_MARKER, "[rom-weaver-panic]");
}

#[test]
fn parses_a_minimal_valid_run_request() {
    let request =
        parse_wasm_run_request(r#"{"command":{"type":"probe","args":{"input":"game.bin"}}}"#)
            .expect("minimal probe run request should parse");
    assert!(!request.output.json);
}

#[test]
fn parses_a_run_request_with_output_options() {
    let request = parse_wasm_run_request(
        r#"{"command":{"type":"probe","args":{"input":"game.bin"}},"output":{"json":true}}"#,
    )
    .expect("run request with output options should parse");
    assert!(request.output.json);
}

#[test]
fn parses_checksum_run_request_without_algorithms() {
    let request =
        parse_wasm_run_request(r#"{"command":{"type":"checksum","args":{"input":"game.bin"}}}"#)
            .expect("checksum request without algorithms should parse");
    let rom_weaver_app::Commands::Checksum(args) = request.command else {
        panic!("expected checksum command");
    };
    assert_eq!(args.algo, ["crc32", "md5", "sha1"]);
}

#[test]
fn parses_patch_apply_execution_target_fields() {
    let request = parse_wasm_run_request(
        r#"{"command":{"type":"patch","args":{"type":"apply","args":{"input":"game.bin","patches":["a.ips","b.ips"],"patch_id":["a","b"],"patch_target":[{"rom":true,"member":"track.bin"},{"patch":"a","member":"game.bin"}],"patch_input":[{"rom":true},{"patch":"a"}],"patch_input_check":["size=16","crc32=12345678"],"patch_output_check":["size=16","crc32=87654321"]}}}}"#,
    )
    .expect("patch apply execution target request should parse");
    let rom_weaver_app::Commands::Patch(rom_weaver_app::PatchCommands::Apply(args)) =
        request.command
    else {
        panic!("expected patch apply command");
    };
    assert_eq!(args.patch_id, ["a", "b"]);
    assert!(matches!(
        args.patch_input.as_slice(),
        [Some(rom_weaver_app::WeavePatchInput::Rom { rom: true, member: None }),
         Some(rom_weaver_app::WeavePatchInput::Patch { patch, member: None })] if patch == "a"
    ));
    assert!(matches!(
        args.patch_target.as_slice(),
        [Some(rom_weaver_app::WeavePatchInput::Rom { rom: true, member: Some(rom_member) }),
         Some(rom_weaver_app::WeavePatchInput::Patch { patch, member: Some(patch_member) })]
            if rom_member == "track.bin" && patch == "a" && patch_member == "game.bin"
    ));
    assert_eq!(args.patch_input_check, ["size=16", "crc32=12345678"]);
    assert_eq!(args.patch_output_check, ["size=16", "crc32=87654321"]);
}

#[test]
fn empty_stdin_reports_a_missing_request_error() {
    let error = parse_wasm_run_request("").expect_err("empty input should fail to parse");
    assert_eq!(error, "missing typed run request on stdin");
}

#[test]
fn whitespace_only_stdin_reports_a_missing_request_error() {
    let error = parse_wasm_run_request("   \n\t  ").expect_err("blank input should fail to parse");
    assert_eq!(error, "missing typed run request on stdin");
}

#[test]
fn malformed_json_reports_an_invalid_json_error() {
    let error =
        parse_wasm_run_request("{not valid json").expect_err("malformed JSON should fail to parse");
    assert!(
        error.starts_with("invalid typed run request JSON: "),
        "unexpected error message: {error}"
    );
}

#[test]
fn well_formed_json_with_an_unknown_command_type_reports_an_invalid_json_error() {
    let error = parse_wasm_run_request(r#"{"command":{"type":"not-a-real-command"}}"#)
        .expect_err("unknown command type should fail to parse");
    assert!(
        error.starts_with("invalid typed run request JSON: "),
        "unexpected error message: {error}"
    );
}

#[test]
fn probe_and_identify_requests_keep_flattened_selection_keys() {
    let request = parse_wasm_run_request(
        r#"{"command":{"type":"probe","args":{"input":"game.zip","select":["a.bin"],"filter":["rom"],"no_extract":true,"no_ignore":true}}}"#,
    )
    .expect("probe request with selection keys should parse");
    let rom_weaver_app::Commands::Probe(args) = request.command else {
        panic!("expected probe command");
    };
    assert_eq!(args.selection.select, ["a.bin"]);
    assert_eq!(args.selection.filter, [rom_weaver_app::FilterKind::Rom]);
    assert!(args.selection.no_extract);
    assert!(args.selection.no_ignore);

    let request = parse_wasm_run_request(
        r#"{"command":{"type":"identify","args":{"input":"game.zip","select":["a.bin"],"filter":["rom"],"no_extract":true,"no_ignore":true}}}"#,
    )
    .expect("identify request with selection keys should parse");
    let rom_weaver_app::Commands::Identify(args) = request.command else {
        panic!("expected identify command");
    };
    assert_eq!(args.selection.select, ["a.bin"]);
    assert_eq!(args.selection.filter, [rom_weaver_app::FilterKind::Rom]);
    assert!(args.selection.no_extract);
    assert!(args.selection.no_ignore);
}
