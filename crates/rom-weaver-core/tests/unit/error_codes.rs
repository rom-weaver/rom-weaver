use std::collections::HashSet;

use crate::{RomWeaverError, RomWeaverErrorKind};

use super::{
    ERROR_CODE_IO_STORAGE_FULL, ERROR_CODE_RESOURCE_OUT_OF_MEMORY, ERROR_CODE_WORKFLOW_CODES,
    WorkflowErrorCode, failure_exit_code, workflow_error_code,
};

#[test]
fn error_codes_are_unique_and_resolve_to_their_workflow_code() {
    let mut seen = HashSet::new();
    for (code, workflow) in ERROR_CODE_WORKFLOW_CODES {
        assert!(seen.insert(*code), "duplicate error code `{code}`");
        assert_eq!(workflow_error_code(code), Some(*workflow));
    }
    assert_eq!(workflow_error_code("not.a.code"), None);
}

#[test]
fn storage_and_memory_codes_report_their_own_workflow_codes() {
    assert_eq!(
        workflow_error_code(ERROR_CODE_IO_STORAGE_FULL),
        Some(WorkflowErrorCode::StorageFull)
    );
    assert_eq!(
        workflow_error_code(ERROR_CODE_RESOURCE_OUT_OF_MEMORY),
        Some(WorkflowErrorCode::OutOfMemory)
    );
}

#[test]
fn workflow_error_code_list_matches_serialized_names() {
    let names: Vec<String> = WorkflowErrorCode::ALL
        .iter()
        .map(|code| {
            serde_json::to_value(code)
                .unwrap()
                .as_str()
                .unwrap()
                .to_owned()
        })
        .collect();
    let unique: HashSet<&String> = names.iter().collect();
    assert_eq!(unique.len(), names.len());
    assert!(names.contains(&"CHECKSUM_MISMATCH".to_owned()));
    assert!(names.contains(&"WORKFLOW_EVENT_BUFFER_OVERFLOW".to_owned()));
    assert!(names.contains(&"OUT_OF_MEMORY".to_owned()));
    assert!(names.contains(&"STORAGE_FULL".to_owned()));
}

#[test]
fn only_usage_mistakes_and_unsupported_operations_exit_2() {
    let validation = Some(RomWeaverErrorKind::Validation);
    for code in [
        "cli.invalid_arguments",
        "operation.unsupported",
        "save_field_invalid",
        "cheat_bad_code",
    ] {
        assert_eq!(failure_exit_code(validation, Some(code)), 2, "{code}");
    }
    for code in [
        "input.not_found",
        "output.exists",
        "patch.checksum_mismatch",
    ] {
        assert_eq!(failure_exit_code(validation, Some(code)), 1, "{code}");
    }
    assert_eq!(failure_exit_code(validation, None), 1);
    assert_eq!(failure_exit_code(None, None), 1);
    assert_eq!(
        failure_exit_code(Some(RomWeaverErrorKind::Unsupported), None),
        2
    );
    assert_eq!(RomWeaverError::usage("bad value").exit_code(), 2);
    assert_eq!(
        RomWeaverError::unsupported("cannot write rar").exit_code(),
        2
    );
    assert_eq!(RomWeaverError::Validation("bad file".into()).exit_code(), 1);
    assert_eq!(RomWeaverError::Cancelled.exit_code(), 130);
}
