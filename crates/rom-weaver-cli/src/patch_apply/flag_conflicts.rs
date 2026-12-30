//! `patch apply` option conflicts that the flags alone decide, shared by the run and the dry run.

use super::*;

/// Whether `--n64-byte-order` asks for a rewrite.
pub(super) fn converts_n64_byte_order(args: &PatchApplyCommand) -> bool {
    args.n64_byte_order
        .iter()
        .any(|mode| mode.target().is_some())
}

/// Why `--code` cannot run with the other flags, if it cannot.
pub(crate) fn code_flag_conflict(args: &PatchApplyCommand) -> Option<&'static str> {
    let moves_bytes =
        args.patch_header.contains(&PatchApplyHeaderMode::Strip) || converts_n64_byte_order(args);
    (!args.codes.is_empty() && moves_bytes).then_some(
        "--code cannot be combined with --patch-header strip or --n64-byte-order; cheat offsets are computed against the original ROM bytes",
    )
}

/// The flags a `.dcp` apply refuses.
pub(crate) fn dcp_flag_conflict(args: &PatchApplyCommand) -> Option<&'static str> {
    // A `.dcp` rebuilds the whole data track, so the byte-level header /
    // checksum transforms and chaining do not apply.
    if args.patches.len() != 1 {
        return Some("a .dcp patch must be applied on its own (no patch chaining)");
    }
    // Per-patch checks are comma-separated and a blank value means "none".
    let has_declared_check = |checks: &[String]| {
        checks
            .iter()
            .any(|check| check.split(',').any(|token| !token.trim().is_empty()))
    };
    if !args.expect_in.is_empty()
        || !args.expect_out.is_empty()
        || has_declared_check(&args.patch_input_check)
        || has_declared_check(&args.patch_output_check)
    {
        return Some(
            "a .dcp patch cannot be combined with --expect-in, --expect-out, --patch-input-check, or --patch-output-check; checksum guards are unsupported for rebuilt GD-ROM filesystems",
        );
    }
    if args.patch_header.contains(&PatchApplyHeaderMode::Strip)
        || args.output_header.is_some()
        || args.repair_checksum
        || converts_n64_byte_order(args)
    {
        return Some(
            "a .dcp patch cannot be combined with --patch-header strip, --output-header, --repair-checksum, or --n64-byte-order",
        );
    }
    // A `.dcp` rebuilds the GD-ROM filesystem rather than patching ROM bytes,
    // and it auto-selects the high-density data track. Cheats (which patch
    // byte offsets) and an explicit `--target` track have no effect here, so
    // reject them instead of silently dropping them.
    if !args.codes.is_empty() {
        return Some(
            "a .dcp patch cannot be combined with --code; cheats patch ROM byte offsets, not a rebuilt GD-ROM filesystem",
        );
    }
    if !args.cheat_records.is_empty() || !args.cheat_selection.cheats.is_empty() {
        return Some(
            "a .dcp patch cannot be combined with --cheat or other database cheats; cheats patch ROM byte offsets, not a rebuilt GD-ROM filesystem",
        );
    }
    args.target.is_some().then_some("a .dcp patch ignores --target; the GD-ROM high-density data track is selected automatically")
}

/// The flags a disc (`.cue`/`.gdi`) input refuses.
pub(crate) struct DiscFlags {
    pub(crate) strips_header: bool,
    pub(crate) sets_output_header: bool,
    pub(crate) repairs_checksum: bool,
    pub(crate) converts_byte_order: bool,
    pub(crate) expects_output: bool,
}

impl DiscFlags {
    pub(crate) fn new(args: &PatchApplyCommand, expects_output: bool) -> Self {
        Self {
            strips_header: args.patch_header.contains(&PatchApplyHeaderMode::Strip),
            sets_output_header: args.output_header.is_some(),
            repairs_checksum: args.repair_checksum,
            converts_byte_order: converts_n64_byte_order(args),
            expects_output,
        }
    }

    pub(crate) fn conflict(&self) -> Option<&'static str> {
        if self.strips_header
            || self.sets_output_header
            || self.repairs_checksum
            || self.converts_byte_order
        {
            return Some(
                "disc patch apply (.cue/.gdi input) cannot be combined with --patch-header strip, --output-header, --repair-checksum, or --n64-byte-order",
            );
        }
        // A disc is written as several track files (or a CHD), so no single output to check.
        self.expects_output.then_some(
            "disc patch apply (.cue/.gdi input) cannot be combined with --expect-out; the reassembled disc is emitted as multiple track files (or a CHD), not a single checksummable output",
        )
    }
}

/// The failed report for a flag conflict, which exits 2.
pub(crate) fn flag_conflict_report(
    message: &str,
    thread_execution: Option<ThreadExecution>,
) -> OperationReport {
    OperationReport::failed(
        OperationFamily::Patch,
        None,
        "validate",
        message,
        thread_execution,
    )
    .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS)
}
