//! Common patch-handler validation and report labels.

use std::{fmt, path::PathBuf};

use crate::{
    ERROR_CODE_PATCH_CHECKSUM_MISMATCH, ERROR_CODE_PATCH_SIZE_MISMATCH, Result, RomWeaverError,
};

/// Require that a patch apply was handed exactly one patch file, returning it.
pub fn require_single_patch_file<'a>(
    patches: &'a [PathBuf],
    format_name: &str,
) -> Result<&'a PathBuf> {
    if patches.len() != 1 {
        return Err(RomWeaverError::Validation(format!(
            "{format_name} apply expects exactly one patch file"
        )));
    }
    Ok(&patches[0])
}

/// The trailing note appended to an operation label when checksum validation was
/// disabled.
pub fn checksum_validation_suffix(validate_checksums: bool) -> &'static str {
    if validate_checksums {
        ""
    } else {
        "; checksum validation skipped"
    }
}

/// A file that fails a checksum its patch declares, in the words every patch format uses.
///
/// `side` is `input` or `output`. `algorithm` can also say which bytes were hashed, such as
/// `crc16 at offset 74`. Callers MUST pass digests with their leading zeros.
pub fn patch_checksum_mismatch(
    side: &str,
    algorithm: impl fmt::Display,
    expected: impl fmt::Display,
    actual: impl fmt::Display,
) -> RomWeaverError {
    RomWeaverError::coded(
        ERROR_CODE_PATCH_CHECKSUM_MISMATCH,
        format!("{side} checksum mismatch for {algorithm}; expected {expected}, actual {actual}"),
    )
}

/// A file whose size is not the one its patch declares. `side` is `input` or `output`.
pub fn patch_size_mismatch(side: &str, expected: u64, actual: u64) -> RomWeaverError {
    RomWeaverError::coded(
        ERROR_CODE_PATCH_SIZE_MISMATCH,
        format!("{side} size mismatch; expected {expected} byte(s), actual {actual}"),
    )
}
