use super::*;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PatchValidateCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long,
            value_name = "PATH",
            help = "ROM to check the patches against. May be an archive"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            help = "Pick which file to use when the ROM or a patch is inside an archive, by exact name, folder, or glob (repeatable). --patch-select overrides it for the patch it follows"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "filter",
            value_enum,
            value_delimiter = ',',
            help = FILTER_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub filter: Vec<FilterKind>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Do not look inside archives; treat the input and every patch as raw files"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_extract: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(long, help = NO_IGNORE_HELP))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch",
            required = true,
            help = "Patch to check. Repeat once per patch; they are checked in the order given"
        )
    )]
    pub patches: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-select",
            value_name = "GLOB",
            action = clap::ArgAction::Append,
            help_heading = "Archive/weave",
            help = "Pick which file to use inside the --patch archive before it. Repeatable, one per --patch; falls back to --select"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "assume-in",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_expect_token,
            help = ASSUME_IN_HELP,
            long_help = ASSUME_IN_LONG_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub assume_in: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "expect-in",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_expect_token,
            help = "Fail unless the ROM matches: a checksum (crc32=1234abcd), an exact size (size=N), or a floor (min-size=N). Repeatable, comma-separable"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub expect_in: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Remove the ROM's copier header before checking (A78, LNX, NES, FDS, SMC signatures, plus the SNES and PCE size rules)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub strip_header: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "n64-byte-order",
            value_enum,
            help = "Byte order to put an N64 ROM in before checking: auto, keep, big-endian, little-endian, or byte-swapped [default: auto]"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub n64_byte_order: Option<PatchN64ByteOrderMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Report a patch as usable even when its own checksums do not match"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub ignore_checksum_validation: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Check every patch against the original ROM rather than as a chain, and report a verdict for each instead of stopping at the first failure"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub independent: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Report the order the patches would run in and what each would be checked against, without reading the ROM more than needed. Exits 0 when planning succeeds, even if a patch fails",
            long_help = "\
Report the order the patches would run in, what each would be checked against,
and a passed, failed, or deferred verdict for each, without reading the ROM
more than needed.

The exit status reports whether planning succeeded, not whether the patches
passed: a failed verdict still exits 0. Read the verdicts from the summary, or
from details.patch_validation under --json. To make the exit status depend on
the patches, run without --plan."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub plan: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-basis",
            value_enum,
            help = "Override the preceding --patch input rule: auto, base, or previous"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_basis: Vec<PatchBasisMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "default-patch-basis",
            value_enum,
            help = "Shared input ROM rule for every patch: auto, base, or previous [default: auto]",
            long_help = "\
Set one input ROM rule for every patch. An individual --patch-basis can override it.

  base      Every patch was made from the original ROM.
  previous  Each later patch was made from the previous result.
  auto      Infer the input ROM from checksums (the default)."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub default_patch_basis: Option<PatchBasisMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-input-check",
            value_name = "ALGO=HEX",
            help = "Checksum the preceding --patch expects to see going in, when the patch does not carry one (repeatable, comma-separable; empty means none)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_input_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-output-check",
            value_name = "ALGO=HEX",
            help = "Checksum the preceding --patch should produce, when the patch does not carry one (repeatable, comma-separable; empty means none)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_output_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'j',
            long,
            default_value = "auto",
            value_name = "auto|N",
            help = THREADS_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub threads: ThreadBudget,
}

/// Bind positional flag occurrences to their patch positions, producing an
/// index-aligned vector (`default` fills unbound positions). Shared by the
/// per-patch flag aligners.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn bind_per_patch<T: Clone>(
    values: Vec<T>,
    indices: Vec<usize>,
    count: usize,
    default: T,
    patch_position: &impl Fn(usize) -> usize,
) -> Vec<T> {
    let mut aligned = vec![default; count];
    if indices.len() == values.len() {
        for (occurrence, value_index) in indices.into_iter().enumerate() {
            aligned[patch_position(value_index)] = values[occurrence].clone();
        }
    }
    aligned
}

/// Bind positional comma-separable check flag occurrences to their patch
/// positions, accumulating repeated occurrences for the same `--patch` in
/// order.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn bind_per_patch_checks(
    values: Vec<String>,
    indices: Vec<usize>,
    count: usize,
    patch_position: &impl Fn(usize) -> usize,
) -> Vec<String> {
    let mut aligned = vec![String::new(); count];
    if indices.len() == values.len() {
        for (value, value_index) in values.into_iter().zip(indices) {
            let trimmed = value.trim();
            if trimmed.is_empty() {
                continue;
            }
            let slot = &mut aligned[patch_position(value_index)];
            if !slot.is_empty() {
                slot.push(',');
            }
            slot.push_str(trimmed);
        }
    }
    aligned
}

#[cfg(not(target_arch = "wasm32"))]
impl PatchValidateCommand {
    /// Bind each per-patch plan flag occurrence to the most recent preceding
    /// `--patch` and rewrite the vectors index-aligned with `patches` (the
    /// wasm path sends them index-aligned already). Clap's parsed `Vec`s lose
    /// the interleave order, so this re-derives it from raw argv indices.
    pub fn align_plan_flags(&mut self, matches: &clap::ArgMatches) {
        if self.patch_basis.is_empty()
            && self.patch_input_check.is_empty()
            && self.patch_output_check.is_empty()
            && self.patch_select.is_empty()
        {
            return;
        }
        let patch_indices: Vec<usize> = matches
            .indices_of("patches")
            .map(Iterator::collect)
            .unwrap_or_default();
        if patch_indices.is_empty() {
            return;
        }
        let count = patch_indices.len();
        let patch_position = |value_index: usize| -> usize {
            patch_indices
                .partition_point(|patch_index| *patch_index < value_index)
                .saturating_sub(1)
        };
        if !self.patch_basis.is_empty() {
            let values = std::mem::take(&mut self.patch_basis);
            let indices: Vec<usize> = matches
                .indices_of("patch_basis")
                .map(Iterator::collect)
                .unwrap_or_default();
            self.patch_basis = bind_per_patch(
                values,
                indices,
                count,
                PatchBasisMode::Auto,
                &patch_position,
            );
        }
        if !self.patch_input_check.is_empty() {
            let values = std::mem::take(&mut self.patch_input_check);
            let indices: Vec<usize> = matches
                .indices_of("patch_input_check")
                .map(Iterator::collect)
                .unwrap_or_default();
            self.patch_input_check = bind_per_patch_checks(values, indices, count, &patch_position);
        }
        if !self.patch_output_check.is_empty() {
            let values = std::mem::take(&mut self.patch_output_check);
            let indices: Vec<usize> = matches
                .indices_of("patch_output_check")
                .map(Iterator::collect)
                .unwrap_or_default();
            self.patch_output_check =
                bind_per_patch_checks(values, indices, count, &patch_position);
        }
        if !self.patch_select.is_empty() {
            let values = std::mem::take(&mut self.patch_select);
            let indices: Vec<usize> = matches
                .indices_of("patch_select")
                .map(Iterator::collect)
                .unwrap_or_default();
            self.patch_select =
                bind_per_patch(values, indices, count, String::new(), &patch_position);
        }
        trace!(
            basis = ?self.patch_basis,
            input_checks = ?self.patch_input_check,
            output_checks = ?self.patch_output_check,
            select = ?self.patch_select,
            "aligned positional plan flags per patch"
        );
    }
}

filter_accessors!(PatchValidateCommand);
