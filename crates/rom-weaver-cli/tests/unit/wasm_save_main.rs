use rom_weaver_app::{RomWeaverRunRequest, SaveRunCommand, SaveRunRequest};

use super::wasm_entry::{WASM_PANIC_MARKER, parse_wasm_run_request};

const INSPECT: &str = r#"{"command":{"type":"save","args":{"type":"inspect","args":{"input":"game.sav","raw_save":true}}},"dry_run":true,"output":{"json":true,"log_level":"info"}}"#;

#[test]
fn reads_the_same_json_as_the_app_module() {
    let save: SaveRunRequest = parse_wasm_run_request(INSPECT).expect("save request parses");
    let app: RomWeaverRunRequest = parse_wasm_run_request(INSPECT).expect("app request parses");
    let SaveRunCommand::Save(command) = save.command;
    let rom_weaver_app::Commands::Save(app_command) = app.command else {
        panic!("expected a save command");
    };
    assert_eq!(format!("{command:?}"), format!("{app_command:?}"));
    assert_eq!((save.dry_run, save.output), (app.dry_run, app.output));
}

#[test]
fn refuses_a_command_from_the_app_module() {
    let error = parse_wasm_run_request::<SaveRunRequest>(
        r#"{"command":{"type":"probe","args":{"input":"game.bin"}}}"#,
    )
    .expect_err("only save commands parse");
    assert!(error.contains("unknown variant `probe`"), "{error}");
}

#[test]
fn panic_marker_matches_the_app_module() {
    assert_eq!(WASM_PANIC_MARKER, "[rom-weaver-panic]");
}
