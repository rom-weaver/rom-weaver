use rom_weaver_core::{
    OperationFamily, OperationReport, ProgressEvent, RomWeaverError, ValidationCodeError,
};

use super::{human_error_text, human_event_error, next_step};

fn event(command: &str, error: RomWeaverError) -> ProgressEvent {
    OperationReport::failed_with_error(OperationFamily::Command, None, "run", error, None)
        .into_event(command)
}

#[test]
fn kind_prefixes_are_dropped_wherever_an_error_starts() {
    for (label, expected) in [
        ("validation failed: bad header", "bad header"),
        (
            "unsupported operation: wia is read-only",
            "wia is read-only",
        ),
        ("i/o error: cannot open `a.nes`", "cannot open `a.nes`"),
        (
            "FAIL a.bps: validation failed: bad; FAIL b.ups: validation failed: worse",
            "FAIL a.bps: bad; FAIL b.ups: worse",
        ),
        (
            "unknown format for path `a.xyz`",
            "unknown format for path `a.xyz`",
        ),
        (
            "RUP header size validation failed",
            "RUP header size validation failed",
        ),
    ] {
        assert_eq!(human_error_text(label), expected);
    }
}

#[test]
fn the_code_tag_is_dropped_and_its_missing_values_join_the_sentence() {
    let coded = ValidationCodeError::new("save_value_kind")
        .with_message("`hp` has the wrong type")
        .with_field("field", "hp")
        .with_field("cheat_id", "abc");
    assert_eq!(
        human_event_error(&event("save-set", RomWeaverError::ValidationCode(coded))),
        "`hp` has the wrong type (cheat id: abc)"
    );
    let nested = ValidationCodeError::new("patch.chain.output_mismatch")
        .with_message("the step output is wrong")
        .with_field(
            "detail",
            "validation failed: expected 1, actual 2 [patch.checksum_mismatch]",
        );
    assert_eq!(
        human_event_error(&event(
            "patch-apply",
            RomWeaverError::ValidationCode(nested)
        )),
        "the step output is wrong: expected 1, actual 2"
    );
}

#[test]
fn a_tag_whose_fields_cannot_be_read_keeps_their_text() {
    assert_eq!(
        human_error_text("weave JSON is invalid [bundle.parse] (detail=a, b)"),
        "weave JSON is invalid (detail=a, b)"
    );
}

#[test]
fn text_in_brackets_that_is_no_code_stays() {
    let label = "no handler matched `Hack [v1.1] (USA).zip`";
    assert_eq!(human_error_text(label), label);
}

#[test]
fn only_commands_that_can_skip_the_check_name_the_flag() {
    let mismatch = || rom_weaver_core::patch_checksum_mismatch("input", "crc32", "0", "1");
    let apply = next_step(&event("patch-apply", mismatch())).expect("hint");
    assert!(apply.contains("--ignore-checksum-validation"), "{apply}");
    let convert = next_step(&event("convert", mismatch())).expect("hint");
    assert!(!convert.contains("--ignore"), "{convert}");
    let size = rom_weaver_core::patch_size_mismatch("input", 1, 2);
    let size = next_step(&event("patch-apply", size)).expect("hint");
    assert!(!size.contains("--ignore"), "{size}");
    assert_eq!(
        next_step(&event("patch-apply", RomWeaverError::usage("bad flag"))),
        None
    );
}

#[test]
fn an_unrecognized_save_names_the_save_commands_only_while_recognizing() {
    let unsupported = |stage: &str| {
        let mut event = event(
            "save-inspect",
            RomWeaverError::ValidationCode(ValidationCodeError::new(
                rom_weaver_core::ERROR_CODE_OPERATION_UNSUPPORTED,
            )),
        );
        event.stage = stage.to_string();
        event
    };
    let hint = next_step(&unsupported("recognize")).expect("hint");
    assert!(hint.contains("save identify"), "{hint}");
    assert_eq!(next_step(&unsupported("edit")), None);
}

#[test]
fn only_a_code_tag_that_ends_the_text_is_dropped() {
    let text = |label: &str| {
        let mut event = event("save-edit", RomWeaverError::usage("unused"));
        event.label = label.to_string();
        event.error_code = Some("save_locked".to_string());
        event.error_fields = None;
        human_event_error(&event)
    };
    assert_eq!(text("save is locked [save_locked]"), "save is locked");
    // Text after the fields or before the closing parenthesis means that this is no tag.
    for label in [
        "slot [save_locked] (first) is locked",
        "slot [save_locked] is locked (first)",
    ] {
        assert_eq!(text(label), label);
    }
}
