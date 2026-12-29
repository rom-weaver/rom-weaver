//! Stable error codes shared with the webapp.
//!
//! A [`crate::ValidationCodeError`] code names one failure the UI tells apart.
//! Failed progress events carry it as `error_code` (with `error_fields`), and
//! typegen emits [`ERROR_CODE_WORKFLOW_CODES`] so the webapp maps a code to its
//! [`WorkflowErrorCode`] without reading message text. Add a code here when the
//! webapp needs to tell a failure apart, or every command shares it. The CLI
//! reference lists those. Other codes may stay local string literals.

use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript-types")]
use ts_rs::TS;

use crate::RomWeaverErrorKind;

/// Workflow-level error classification the webapp localizes and branches on.
/// It also lists the browser-only codes (worker, storage, and workflow state)
/// so the generated union is the single list of webapp error codes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum WorkflowErrorCode {
    AmbiguousSelection,
    ArchiveDepthExceeded,
    ArchiveReadFailed,
    Cancelled,
    ChecksumMismatch,
    CompressionFailed,
    InvalidInput,
    InvalidSettings,
    NoCompatiblePatch,
    NoSelectableCandidate,
    OutOfMemory,
    OutputWriteFailed,
    PatchApplyFailed,
    PatchCreateFailed,
    PatchParseFailed,
    PatchTargetMismatch,
    SelectionNotFound,
    SourceNotFound,
    SourceUnsupported,
    StorageFull,
    StorageUnavailable,
    UnsupportedFormat,
    WorkflowBusy,
    WorkflowDisposed,
    WorkflowEventBufferOverflow,
    WorkflowInvalidState,
    WorkflowNotReady,
    WorkerFailed,
    WorkerUnavailable,
}

impl WorkflowErrorCode {
    /// Every variant, in declaration order, for the generated runtime list.
    pub const ALL: &'static [Self] = &[
        Self::AmbiguousSelection,
        Self::ArchiveDepthExceeded,
        Self::ArchiveReadFailed,
        Self::Cancelled,
        Self::ChecksumMismatch,
        Self::CompressionFailed,
        Self::InvalidInput,
        Self::InvalidSettings,
        Self::NoCompatiblePatch,
        Self::NoSelectableCandidate,
        Self::OutOfMemory,
        Self::OutputWriteFailed,
        Self::PatchApplyFailed,
        Self::PatchCreateFailed,
        Self::PatchParseFailed,
        Self::PatchTargetMismatch,
        Self::SelectionNotFound,
        Self::SourceNotFound,
        Self::SourceUnsupported,
        Self::StorageFull,
        Self::StorageUnavailable,
        Self::UnsupportedFormat,
        Self::WorkflowBusy,
        Self::WorkflowDisposed,
        Self::WorkflowEventBufferOverflow,
        Self::WorkflowInvalidState,
        Self::WorkflowNotReady,
        Self::WorkerFailed,
        Self::WorkerUnavailable,
    ];
}

/// An extract source no registered container recognizes.
pub const VALIDATION_CODE_EXTRACT_NO_CONTAINER: &str = "extract.no_container";

/// A WBFS file or split set whose total size differs from its header's.
/// Carries `actual` and `expected` byte fields.
pub const VALIDATION_CODE_WBFS_SIZE_MISMATCH: &str = "wbfs.size_mismatch";

/// `probe` was asked for a ROM header, and the file has none it can read.
pub const ERROR_CODE_NO_ROM_HEADER: &str = "probe.no_rom_header";

/// No extract entry matched the entry filter. Carries `path` and `filter`.
pub const ERROR_CODE_EXTRACT_NO_MATCHING_ENTRIES: &str = "extract.no_matching_entries";

/// Every extract candidate was dropped by the default ignore filters. Carries `path`.
pub const ERROR_CODE_EXTRACT_ALL_ENTRIES_IGNORED: &str = "extract.all_entries_ignored";

/// An archive holds several payload candidates and nothing chose one. Carries `path`.
pub const ERROR_CODE_EXTRACT_AMBIGUOUS_ENTRIES: &str = "extract.ambiguous_entries";

/// Nested archive extraction went deeper than the limit. Carries `max_depth` and `path`.
pub const ERROR_CODE_EXTRACT_MAX_DEPTH_EXCEEDED: &str = "extract.max_depth_exceeded";

/// libarchive could not read or decode an archive's headers or data.
pub const ERROR_CODE_ARCHIVE_READ_FAILED: &str = "archive.read_failed";

/// libarchive could not open or read the archive file itself (a storage
/// problem, not archive damage).
pub const ERROR_CODE_ARCHIVE_STORAGE_FAILED: &str = "archive.storage_failed";

/// The user dismissed an interactive selection prompt.
pub const ERROR_CODE_SELECTION_CANCELLED: &str = "selection.cancelled";

/// Trim was given a disc format it does not support (GameCube/Wii discs).
pub const ERROR_CODE_TRIM_UNSUPPORTED_DISC: &str = "trim.unsupported_disc";

/// Trim was given a single file or archive with nothing trim-eligible in it.
pub const ERROR_CODE_TRIM_UNSUPPORTED_INPUT: &str = "trim.unsupported_input";

/// A GameCube/Wii (nod) create input is not a GameCube or Wii disc image.
pub const ERROR_CODE_DISC_NOT_GAMECUBE_WII: &str = "disc.not_gamecube_wii";

/// A PBP create input is not a PlayStation 1 CD disc image.
pub const ERROR_CODE_DISC_NOT_PS1: &str = "disc.not_ps1";

/// A z3ds create input is not 3DS content (NCSD, NCCH, CIA, or 3DSX).
pub const ERROR_CODE_CONTAINER_NOT_3DS: &str = "container.not_3ds";

/// A CIA or a partition in it is encrypted, and no console keys are available.
pub const ERROR_CODE_CIA_ENCRYPTED: &str = "cia.encrypted";

/// A CIA holds an update, downloadable content, or another title with no cartridge form.
/// Carries `title_id`.
pub const ERROR_CODE_CIA_UNSUPPORTED_TITLE: &str = "cia.unsupported_title";

/// A patch file failed its own checksum, so the patch itself is damaged.
pub const ERROR_CODE_PATCH_FILE_CHECKSUM_INVALID: &str = "patch.file_checksum_invalid";

/// A source, target, or output checksum differs from the one a patch expects.
pub const ERROR_CODE_PATCH_CHECKSUM_MISMATCH: &str = "patch.checksum_mismatch";

/// A write failed because the storage is full.
pub const ERROR_CODE_IO_STORAGE_FULL: &str = "io.storage_full";

/// An allocation failed: the operation needs more memory than is available.
pub const ERROR_CODE_RESOURCE_OUT_OF_MEMORY: &str = "resource.out_of_memory";

/// A patch expects a source or target of another size.
pub const ERROR_CODE_PATCH_SIZE_MISMATCH: &str = "patch.size_mismatch";

/// The command line is wrong whatever the files hold, such as a bad option value. Options that
/// exclude each other and a missing option count too.
pub const ERROR_CODE_INVALID_ARGUMENTS: &str = "cli.invalid_arguments";

/// rom-weaver cannot do what was asked, such as writing a format it can only read.
pub const ERROR_CODE_OPERATION_UNSUPPORTED: &str = "operation.unsupported";

/// An input path does not exist.
pub const ERROR_CODE_INPUT_NOT_FOUND: &str = "input.not_found";

/// The output already exists and `--force` was not given.
pub const ERROR_CODE_OUTPUT_EXISTS: &str = "output.exists";

/// The system refused access to a file or directory.
pub const ERROR_CODE_IO_PERMISSION_DENIED: &str = "io.permission_denied";

/// Codes of failures that the command line causes on its own, so the process exits 2 for
/// them (see [`failure_exit_code`]). Values only a save's rules reject depend on the file, so
/// they are left out, such as hit points (HP) above the maximum.
const USAGE_ERROR_CODES: &[&str] = &[
    ERROR_CODE_INVALID_ARGUMENTS,
    "cheat_bad_code",
    "cheat_bad_system",
    "save_assignment_invalid",
    "save_convert_option_unused",
    "save_edit_conflict",
    "save_enum_invalid",
    "save_field_invalid",
    "save_field_read_only",
    "save_field_unknown",
    "save_game_unsupported",
    "save_generation_unsupported",
    "save_name_length",
    "save_rom_sha1_invalid",
    "save_value_choice",
    "save_value_kind",
    "save_value_range",
    "save_value_type_invalid",
];

/// A failure's process exit code is 2 for a usage mistake or an unsupported operation, and 1
/// otherwise. Every command takes its exit code from here.
pub fn failure_exit_code(kind: Option<RomWeaverErrorKind>, code: Option<&str>) -> u8 {
    let usage_or_unsupported = kind == Some(RomWeaverErrorKind::Unsupported)
        || code.is_some_and(|code| {
            code == ERROR_CODE_OPERATION_UNSUPPORTED || USAGE_ERROR_CODES.contains(&code)
        });
    if usage_or_unsupported { 2 } else { 1 }
}

/// Each code the webapp distinguishes, with the workflow code it reports as.
/// Typegen emits this table; a code missing here reaches the webapp uncoded.
pub const ERROR_CODE_WORKFLOW_CODES: &[(&str, WorkflowErrorCode)] = &[
    (
        VALIDATION_CODE_EXTRACT_NO_CONTAINER,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        VALIDATION_CODE_WBFS_SIZE_MISMATCH,
        WorkflowErrorCode::InvalidInput,
    ),
    (
        ERROR_CODE_EXTRACT_NO_MATCHING_ENTRIES,
        WorkflowErrorCode::CompressionFailed,
    ),
    (
        ERROR_CODE_EXTRACT_ALL_ENTRIES_IGNORED,
        WorkflowErrorCode::CompressionFailed,
    ),
    (
        ERROR_CODE_EXTRACT_MAX_DEPTH_EXCEEDED,
        WorkflowErrorCode::ArchiveDepthExceeded,
    ),
    (
        ERROR_CODE_ARCHIVE_READ_FAILED,
        WorkflowErrorCode::ArchiveReadFailed,
    ),
    (
        ERROR_CODE_ARCHIVE_STORAGE_FAILED,
        WorkflowErrorCode::CompressionFailed,
    ),
    (ERROR_CODE_SELECTION_CANCELLED, WorkflowErrorCode::Cancelled),
    (
        ERROR_CODE_TRIM_UNSUPPORTED_DISC,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        ERROR_CODE_TRIM_UNSUPPORTED_INPUT,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        ERROR_CODE_DISC_NOT_GAMECUBE_WII,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        ERROR_CODE_DISC_NOT_PS1,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        ERROR_CODE_CONTAINER_NOT_3DS,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        ERROR_CODE_CIA_ENCRYPTED,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        ERROR_CODE_CIA_UNSUPPORTED_TITLE,
        WorkflowErrorCode::UnsupportedFormat,
    ),
    (
        ERROR_CODE_PATCH_FILE_CHECKSUM_INVALID,
        WorkflowErrorCode::ChecksumMismatch,
    ),
    (
        ERROR_CODE_PATCH_CHECKSUM_MISMATCH,
        WorkflowErrorCode::ChecksumMismatch,
    ),
    (ERROR_CODE_IO_STORAGE_FULL, WorkflowErrorCode::StorageFull),
    (
        ERROR_CODE_RESOURCE_OUT_OF_MEMORY,
        WorkflowErrorCode::OutOfMemory,
    ),
];

/// The workflow code a stable error code reports as, if the webapp distinguishes it.
pub fn workflow_error_code(code: &str) -> Option<WorkflowErrorCode> {
    ERROR_CODE_WORKFLOW_CODES
        .iter()
        .find(|(candidate, _)| *candidate == code)
        .map(|(_, workflow)| *workflow)
}

#[cfg(test)]
#[path = "../tests/unit/error_codes.rs"]
mod tests;
