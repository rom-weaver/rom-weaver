use super::{
    MAX_COMPONENTS, MAX_SAVE_SIZE, Storage,
    rules::{Check, Condition, ReadValue, Scalar, Store},
    runtime::{PakSlots, Runtime},
    slot_mask::SlotMask,
};

const LOGICAL_SIZE_LIMIT: &str = "logical_size exceeds the schema limit";
const LAYOUT_REQUIRED: &str = "logical_size requires a layout";
const PAK_SLOTS: &str = "multi-note Controller Pak saves need a serial and equal slots";
const WRITE_EFFECTS: &str = "game write effects exceed 4096 entries";
const SLOT_MASK: &str = "a slot mask must fit equal slots of the save";

/// The validation message of `runtime` for a save of `save_size` bytes, or `None` if it is valid.
fn refusal(runtime: &Runtime, save_size: usize) -> Option<String> {
    let message = runtime.validate(save_size).err()?.to_string();
    Some(
        message
            .strip_prefix("validation failed: ")
            .unwrap_or(&message)
            .to_owned(),
    )
}

#[test]
fn callbacks_name_their_type_in_debug_output() {
    assert_eq!(format!("{:?}", ReadValue::new(|_| Ok(0))), "ReadValue(..)");
    assert_eq!(
        format!("{:?}", Condition::new(|_| Ok(true))),
        "Condition(..)"
    );
}

#[test]
fn a_check_needs_a_code_and_a_message() {
    let check = |code, message| Check::new(code, message, |_| true);
    check("code", "message").validate(16).expect("complete");
    for (check, missing) in [
        (check("", "message"), "check code"),
        (check("code", ""), "check message"),
    ] {
        let error = check.validate(16).expect_err(missing).to_string();
        assert!(
            error.contains(&format!("{missing} must not be empty")),
            "{error}"
        );
    }
}

#[test]
fn the_logical_size_is_neither_empty_nor_past_the_limit() {
    let runtime = Runtime::default();
    assert_eq!(refusal(&runtime, 0).as_deref(), Some(LOGICAL_SIZE_LIMIT));
    assert_eq!(refusal(&runtime, 1), None);
    assert_eq!(refusal(&runtime, MAX_SAVE_SIZE), None);
    assert_eq!(
        refusal(&runtime, MAX_SAVE_SIZE + 1).as_deref(),
        Some(LOGICAL_SIZE_LIMIT)
    );
}

#[test]
fn a_logical_size_that_differs_from_the_save_needs_a_layout() {
    let runtime = Runtime {
        logical_size: Some(32),
        ..Runtime::default()
    };
    assert_eq!(refusal(&runtime, 32), None);
    assert_eq!(refusal(&runtime, 64).as_deref(), Some(LAYOUT_REQUIRED));
}

#[test]
fn controller_pak_slots_need_a_serial_and_equal_slots() {
    let runtime = |serial: Option<&str>, note_size| Runtime {
        controller_pak: serial.map(str::to_owned),
        controller_pak_slots: Some(PakSlots {
            note_size,
            skip_other_sizes: false,
        }),
        ..Runtime::default()
    };
    assert_eq!(refusal(&runtime(Some("NTST"), 16), 64), None);
    for (serial, note_size) in [(None, 16), (Some("NTST"), 0), (Some("NTST"), 24)] {
        assert_eq!(
            refusal(&runtime(serial, note_size), 64).as_deref(),
            Some(PAK_SLOTS),
            "{serial:?} {note_size}"
        );
    }
}

#[test]
fn a_slot_mask_fits_equal_slots_of_the_save() {
    let runtime = |slot_size, range| Runtime {
        slot_mask: Some(SlotMask {
            slot_size,
            range,
            key: vec![1],
        }),
        ..Runtime::default()
    };
    assert_eq!(refusal(&runtime(16, 0..16), 64), None);
    // The range runs past its slot, or the save holds no whole number of slots.
    for (slot_size, range) in [(16, 0..17), (24, 0..16)] {
        assert_eq!(
            refusal(&runtime(slot_size, range.clone()), 64).as_deref(),
            Some(SLOT_MASK),
            "{slot_size} {range:?}"
        );
    }
}

#[test]
fn write_effects_may_number_up_to_the_component_limit() {
    let stores = |count| {
        let destination = Scalar {
            offset: 0,
            storage: Storage::U8,
            mask: None,
        };
        vec![Store::new(destination, |_| Ok(0)); count]
    };
    let runtime = |before, after| Runtime {
        before_edit: stores(before),
        after_edit: stores(after),
        ..Runtime::default()
    };
    assert_eq!(refusal(&runtime(MAX_COMPONENTS, MAX_COMPONENTS), 16), None);
    for (before, after) in [(MAX_COMPONENTS + 1, 0), (0, MAX_COMPONENTS + 1)] {
        assert_eq!(
            refusal(&runtime(before, after), 16).as_deref(),
            Some(WRITE_EFFECTS),
            "{before} {after}"
        );
    }
}
