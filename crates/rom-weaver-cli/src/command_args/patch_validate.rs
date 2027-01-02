use super::*;

/// The weave `patch validate` checks, and which of its parts to run.
#[derive(Clone, Debug, Default)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
pub struct ValidateWeaveArgs {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "weave",
            value_name = "WEAVE",
            conflicts_with = "patches",
            help = "Check a rom-weaver-weave.json recipe instead of --patch files: a file path, or an http(s) URL",
            long_help = "\
Check a rom-weaver-weave.json recipe instead of --patch files. Takes a file
path or an http(s) URL.

This runs the weave as `patch apply` would, then discards the result. It checks
the ROM, each patch in order, the cheats, and the checksums the weave records.
You can skip this flag when --input is itself a weave, or an archive with one
at its root."
        )
    )]
    pub weave: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "with",
            value_name = "GLOB",
            conflicts_with = "patches",
            help = "Turn on a weave patch the weave leaves off by default, matched by name or file name (repeatable)"
        )
    )]
    pub with_patches: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "without",
            value_name = "GLOB",
            conflicts_with = "patches",
            help = "Turn off a weave patch, matched by name or file name (repeatable)"
        )
    )]
    pub without_patches: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "without-cheats",
            conflicts_with = "patches",
            help = "Ignore every cheat the weave records and check only its patch chain"
        )
    )]
    pub without_cheats: bool,
}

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
            help = "ROM to check the patches against. May be an archive, or a weave that holds or names its ROM"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            value_name = "GLOB",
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
            value_name = "PATCH",
            help = "Patch to check. Repeat once per patch; they are checked in the order given. Required unless a weave names the patches"
        )
    )]
    pub patches: Vec<PathBuf>,
    /// Native-only: the webapp checks a weave's patches itself, so the wire has no weave here.
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub weave: ValidateWeaveArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-select",
            value_name = "GLOB",
            action = clap::ArgAction::Append,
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
            value_parser = crate::expect_tokens::validate_checksum_token,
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
    /// The browser's form of `--patch-header strip`.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub strip_header: bool,
    /// Native-only, as `patch apply --patch-header`. Absent leaves `strip_header` in charge.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-header",
            value_enum,
            default_value = "auto",
            help = "Check the ROM with or without its copier header: auto (work it out as `patch apply` does), keep, or strip"
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub patch_header: Option<PatchApplyHeaderMode>,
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
            help = "Which ROM the preceding --patch was made from: auto, base, or previous. Overrides --default-patch-basis for that patch only"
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
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub threading: ThreadArgs,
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
                // A patch without its own flag follows the shared rule.
                self.default_patch_basis.unwrap_or(PatchBasisMode::Auto),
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
