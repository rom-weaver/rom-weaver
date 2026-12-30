use super::*;

/// `patch apply` and its top-level `weave` spelling are the same command, so
/// they share one set of help strings. Without this the alias would show a
/// shorter help than the command it aliases.
pub const PATCH_APPLY_ABOUT: &str = "Apply one or more patches to a ROM, in order";

pub const PATCH_APPLY_LONG_ABOUT: &str = "\
Apply one or more patches to a ROM, in order.

The old spelling `rom-weaver weave --input ...` runs this same command.

Repeat --patch once per patch. They run left to right, each one on the result
of the last. --input takes a plain ROM, an archive, or a single-payload
compressed format (the ROM inside is found for you), or a
rom-weaver-weave.json that already names the ROM, the patches, and the
output.

When --output has the ROM's own extension, rom-weaver writes a plain ROM,
except for ambiguous disc-image extensions such as .bin.
For explicit raw .bin output, pass --no-compress (or --raw).
Alternatively, pass --compress-format <name> to choose a container.
The extension of a compressed format, such as .zip or .chd, compresses the result.
Pass --no-compress (or --raw) to force a plain ROM, or use --compress-format,
--compress-codec, and --compress-level (also accepted as --format, --codec,
and --level) to force compression. Without --output, an ordinary file apply
writes a collision-safe sibling named <stem>-patched.<ext>.

Patch formats: IPS, IPS32, SOLID, BPS, UPS, VCDIFF, xdelta, GDIFF,
HDiffPatch/HPatchZ, APS (N64), APSGBA, RUP, PPF, PAT/FFP, EBP, BDF/BSDIFF40,
BSP, MOD/PMSR, DLDI, DPS, and DCP (Dreamcast).

Not supported: PDS; NINJA1 (recognized, but cannot be applied); HDiffPatch
directory patches, HDIFF19 (single-file .hdiff and .hpatchz are fine).

DCP needs a Dreamcast .cue or .gdi input. It rebuilds the whole disc, so it
cannot be combined with other patches, cheats (--code or --cheat), or with
the header and checksum options.";

// One copy of the example for both help forms; `concat!` only takes literals.
macro_rules! patch_apply_example {
    () => {
        "\
Example:
  rom-weaver patch apply -i game.sfc --patch hack.bps -o hacked.sfc"
    };
}

pub const PATCH_APPLY_AFTER_HELP: &str = concat!(
    patch_apply_example!(),
    "\n\nThese are the common options. Run with --help for every option."
);

pub const PATCH_APPLY_AFTER_LONG_HELP: &str = patch_apply_example!();

/// Puts the example (the after-help text) right under the usage line, ahead of
/// the option groups, so a first-time reader sees a working command first.
pub const PATCH_APPLY_HELP_TEMPLATE: &str = "\
{before-help}{about-with-newline}
{usage-heading} {usage}{after-help}

{all-args}";

/// The `patch apply` options `-h` keeps; `--help` lists the rest. These cover
/// the ROM, the patches, the output, and the archive picks most runs need.
#[cfg(not(target_arch = "wasm32"))]
pub const PATCH_APPLY_SHORT_HELP_ARGS: &[&str] = &[
    "input",
    "file",
    "patches",
    "output",
    "no_compress",
    "compress_format",
    "select",
    "patch_select",
    "bundle",
    "expect_in",
    "force",
];

/// Hide every `patch apply` option outside [`PATCH_APPLY_SHORT_HELP_ARGS`]
/// from `-h`. They all stay in `--help`, man pages, and completions.
#[cfg(not(target_arch = "wasm32"))]
pub fn shorten_patch_apply_help(command: clap::Command) -> clap::Command {
    command.mut_args(|arg| {
        if PATCH_APPLY_SHORT_HELP_ARGS.contains(&arg.get_id().as_str()) {
            arg
        } else {
            arg.hide_short_help(true)
        }
    })
}

/// What a weave records about the ROM inside an archive or disc input.
#[derive(Clone, Debug, Default)]
pub struct RecipeRom {
    /// `--assume-in` tokens; empty for a plain ROM.
    pub checks: Vec<String>,
    /// The archive member picked at a selection prompt.
    pub member: Option<String>,
}

/// Filled by the apply for the weave that `--tui` writes afterward.
pub type RecipeRomChecks =
    std::sync::Arc<std::sync::OnceLock<std::result::Result<RecipeRom, String>>>;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PatchApplyCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long,
            value_name = "PATH",
            help_heading = "Basic",
            help = "ROM to patch. May be an archive, a disc sheet (.cue/.gdi), or a weave"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            value_name = "GLOB",
            help_heading = "Archives and weaves",
            help = "Pick which file to use when the ROM or a patch is inside an archive, by exact name, folder, or glob (repeatable). --patch-select overrides it for the patch it follows"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "target",
            value_name = "GLOB",
            help_heading = "Archives and weaves",
            help = "For a .cue or .gdi input, which track gets the patch. Matched like --select and must hit exactly one track"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub target: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "filter",
            value_enum,
            value_delimiter = ',',
            help_heading = "Archives and weaves",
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
            help_heading = "Archives and weaves",
            help = "Do not look inside archives; treat the input and every patch as raw files"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_extract: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help_heading = "Archives and weaves", help = NO_IGNORE_HELP)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch",
            value_name = "PATCH",
            help_heading = "Basic",
            help = "Patch to apply. Repeat once per patch; they run in the order given",
            long_help = "\
Patch to apply. Repeat once per patch; they run in the order given, each on the
result of the last.

Leave it out and rom-weaver looks for RetroArch-style patches sitting next to
the ROM inside the input archive."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patches: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-select",
            value_name = "GLOB",
            action = clap::ArgAction::Append,
            help_heading = "Archives and weaves",
            help = "Pick which file to use inside the --patch archive before it. Repeatable, one per --patch; falls back to --select"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long,
            value_name = "PATH",
            help_heading = "Basic",
            help = "Where to write the patched ROM. Required for a DCP patch, or a weave that gives no name. A weave that gives one uses it. Any other run defaults to `<name>-patched.<ext>` beside the ROM, with a number added if that is taken"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "weave",
            value_name = "WEAVE",
            visible_alias = "bundle",
            help_heading = "Archives and weaves",
            help = "Follow a rom-weaver-weave.json recipe: a file path, or an http(s) URL",
            long_help = "\
Follow a rom-weaver-weave.json recipe, which lists the patches, their order,
and the expected checksums. Takes a file path or an http(s) URL.

You can usually skip this flag. A weave is picked up automatically when
--input is a rom-weaver-weave.json (optionally .gz, .bz2, .xz, or .zst), or an
archive with one at its root, and you passed no --patch of your own."
        )
    )]
    #[serde(default, alias = "weave")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "weave"))]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub bundle: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "with",
            value_name = "GLOB",
            help_heading = "Archives and weaves",
            help = "Turn on a weave patch the weave leaves off by default, matched by name or file name (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub with_patches: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "without",
            value_name = "GLOB",
            help_heading = "Archives and weaves",
            help = "Turn off a weave patch, matched by name or file name (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub without_patches: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "without-cheats",
            help_heading = "Archives and weaves",
            help = "Ignore every cheat the weave records and run only its patch chain"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub without_cheats: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            visible_alias = "raw",
            help_heading = "Basic",
            help = "Write a plain ROM instead of compressing the result"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_compress: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'f',
            long = "compress-format",
            ignore_case = true,
            value_parser = CreateFormatValueParser,
            visible_alias = "format",
            help_heading = "Basic",
            help = "Format to compress the patched ROM into [default: from the --output extension]",
            long_help = "\
Format to compress the patched ROM into, such as zip, 7z, chd, rvz, wbfs, z3ds,
cso, or zso.

Normally you do not need this: the format comes from the --output extension.
Pass it when the output name has no usable extension. If it disagrees with the
extension, this flag wins and a warning is printed. Use --no-compress to write
a plain ROM instead."
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub compress_format: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "compress-codec",
            value_name = "CODEC",
            visible_alias = "codec",
            action = ArgAction::Append,
            value_delimiter = ',',
            ignore_case = true,
            value_parser = CodecValueParser,
            help_heading = "Basic",
            help = CODEC_HELP,
            long_help = "\
Compression method for the patched ROM, written as codec or codec:level.

Each format has its own codecs, and each picks a sensible one on its own, so
this is only for overriding that choice. CHD takes a list, tried in order:

  --compress-codec cdzs:19,cdzl,cdfl

Without :level, a codec follows the --compress-level profile."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub compress_codec: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "compress-level",
            value_name = "LEVEL",
            visible_alias = "level",
            value_enum,
            help_heading = "Basic",
            help = "How hard to compress: min, very-low, low, medium, high, very-high, or max [default: max]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub compress_level: Option<CompressionLevelProfile>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "assume-in",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_checksum_token,
            help_heading = "Checksums",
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
            value_parser = crate::expect_tokens::validate_checksum_token,
            help_heading = "Checksums",
            help = "Stop unless the ROM about to be patched has this checksum, as in crc32=1234abcd (repeatable, comma-separable)",
            long_help = "\
Stop unless the ROM about to be patched has this checksum, as in
crc32=1234abcd. Repeatable and comma-separable.

Use it when a patch's readme publishes a source checksum, to be sure you are
starting from the ROM the author used. The size gates size=N and min-size=N
work on `patch validate` only."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub expect_in: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-header",
            value_enum,
            action = ArgAction::Append,
            help_heading = "Compatibility",
            help = "Whether a patch applies to the ROM with or without its copier header: auto, keep, or strip [default: auto]",
            long_help = "\
Whether a patch applies to the ROM with or without its copier header.

Some ROMs carry a small header added by old copier hardware, and a patch may
have been made either with it or without it. Getting this wrong makes the patch
fail or produce a broken ROM.

  auto    Work it out per patch (the default). A patch carrying its own source
          checksum (BPS, UPS, RUP) settles it outright. A patch without one
          (IPS) is judged on where its records land, and if that is still
          unclear by applying it both ways and keeping the result the console
          still recognises as its own ROM. Any remaining doubt leaves the
          bytes alone.
  keep    Apply to the bytes as they are.
  strip   Remove the header first.

Repeatable, and each occurrence binds to the --patch before it and carries
forward until the next one:

  --patch a.bps --patch-header strip --patch b.ups   strips for both
  --patch a.bps --patch b.ups --patch-header strip   strips for b.ups only

An occurrence before any --patch applies to every patch.

Headers detected: A78, LNX, NES, FDS, and SMC signatures, plus the SNES and PCE
copier size rules."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_header: Vec<PatchApplyHeaderMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-basis",
            value_enum,
            action = ArgAction::Append,
            help_heading = "Compatibility",
            help = "Which ROM the preceding --patch was made from: auto, base, or previous. Overrides --default-patch-basis for that patch only",
            long_help = "\
Which ROM the preceding --patch was built against, and so which one its
checksums describe.

  auto      Ignore the shared rule and infer the basis from checksums. (In
            `weave create`, auto keeps the shared rule instead.)
  base      The original ROM. It is verified once up front, and the patch's own
            checks are skipped when it runs later in the chain.
  previous  The output of the patch before it.

Reach for this when several patches in a chain were each written against the
unmodified ROM rather than against each other.

This flag must follow the --patch it describes and applies only to that patch.
A patch without it keeps the shared --default-patch-basis rule."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_basis: Vec<PatchBasisMode>,
    /// Positions in the aligned `patch_basis` that no `--patch-basis` named. They
    /// follow the shared rule once a weave, if any, has supplied it.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub unbound_patch_basis: Vec<usize>,
    /// Stable patch output IDs for direct JSON/WASM apply runs.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_id: Vec<String>,
    /// Concrete execution inputs for direct JSON/WASM apply runs.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_input: Vec<Option<WeavePatchInput>>,
    /// Cumulative execution targets for direct JSON/WASM apply runs.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_target: Vec<Option<WeavePatchInput>>,
    /// Index-aligned authored pre-apply checks for the patch apply JSON wire.
    /// They verify the selected execution input without changing it.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-input-check",
            value_name = "ALGO=HEX",
            help_heading = "Checksums",
            help = "Expected input checks for the preceding patch (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_input_check: Vec<String>,
    /// Index-aligned authored post-apply checks for the patch apply JSON wire.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-output-check",
            value_name = "ALGO=HEX",
            help_heading = "Checksums",
            help = "Expected output checks for the preceding patch (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_output_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "default-patch-basis",
            value_enum,
            help_heading = "Compatibility",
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
            long = "output-header",
            value_enum,
            overrides_with = "output_header",
            help_heading = "Compatibility",
            help = "Whether the finished ROM keeps its copier header: auto, keep, or strip [default: auto]",
            long_help = "\
Whether the finished ROM keeps its copier header.

  auto   Keep headers emulators need (iNES, FDS, LNX, A78) and drop the ones
         they do not (SNES, PCE, Game Doctor). The default.
  keep   Put back a header that was stripped in order to patch.
  strip  Write a headerless ROM, removing the header if it is still there.

The chain produces one file, so this is a single setting; if repeated, the last
value wins.

When the header decision changes which extension is conventional, the output
extension follows (SNES .smc becomes headerless .sfc, for instance) and the
report says so. Extensions unrelated to headers are never touched."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output_header: Option<PatchApplyOutputHeaderMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help_heading = "Compatibility",
            help = "Recompute the ROM's internal header checksum afterwards, so the console does not reject it (SNES, NES, GB, GBA, Mega Drive, SMS, N64, NDS)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub repair_checksum: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "n64-byte-order",
            value_enum,
            action = ArgAction::Append,
            help_heading = "Compatibility",
            help = "Byte order to put an N64 ROM in for each patch: auto, keep, big-endian, little-endian, or byte-swapped [default: auto]",
            long_help = "\
Byte order to put an N64 ROM in before each patch runs.

N64 dumps circulate in three interleavings (.z64 big-endian, .v64 byte-swapped,
.n64 little-endian) and a patch only matches one of them.

  auto           Match whichever order the patch's source CRC32 names. The
                 default, and almost always right. For the first patch, one
                 that carries no checksum (IPS) falls back to the shape of its
                 changes; an order settled that way is named in the report.
  keep           Leave the ROM as it is.
  big-endian     Rewrite to .z64 order.
  little-endian  Rewrite to .n64 order.
  byte-swapped   Rewrite to .v64 order.

Repeatable, one per patch; a short list carries its last value forward. The
output is written back in the order the input arrived in."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub n64_byte_order: Vec<PatchN64ByteOrderMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help_heading = "Checksums",
            help = "Apply the patch even when its own checksums do not match. Can produce a broken ROM"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub ignore_checksum_validation: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "expect-out",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_checksum_token,
            help_heading = "Checksums",
            help = "Fail unless the patched ROM has this checksum, as in sha1=abc... (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub expect_out: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "code",
            value_name = "CODE",
            action = ArgAction::Append,
            help_heading = "Cheats",
            help = "Game Genie or GameShark/Pro Action Replay code to bake into the ROM. Repeat for each code"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub codes: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "code-system",
            value_name = "SYSTEM",
            value_parser = cheat_system_parser,
            help_heading = "Cheats",
            help = "Console the --code values are for (nes, snes, genesis, 32x, sms, gamegear, sg1000, gameboy, gameboy-color, gba, psx), when the ROM header does not say"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub code_system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "code-kind",
            value_name = "KIND",
            default_value = "auto",
            help_heading = "Cheats",
            help = "Cheat scheme: auto, game-genie, gameshark/par, xploder, pro-action-rocky, gold-finger, game-shark-v1[-raw], or action-replay-v3[-raw]"
        )
    )]
    #[serde(default = "default_code_kind")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub code_kind: String,
    /// Structured database records selected for ROM baking. This field exists
    /// on the JSON/WASM boundary; the public CLI keeps `--code` unchanged.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub cheat_records: Vec<crate::cheats::CheatRecord>,
    /// Stage position for each structured cheat record. Each value is the
    /// number of ordinary patches that run before the corresponding cheat.
    /// An empty list keeps the compatibility behavior: all cheats run last.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub cheat_positions: Vec<usize>,
    /// Native cheat-database selection. `serde(skip)` keeps the wasm wire and
    /// the generated TypeScript unchanged; the webapp sends `cheat_records`.
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub cheat_selection: CheatSelectionArgs,
    // Native-only authoring conveniences (serde/ts skip keeps them off the
    // wasm wire + generated TS; the webapp has its own weave export).
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "emit-weave",
            visible_alias = "emit-bundle",
            value_name = "PATH",
            help_heading = "Archives and weaves",
            help = "Also write a rom-weaver-weave.json recording this run, so someone else can repeat it",
            long_help = "\
Also write a rom-weaver-weave.json recording this run, so someone else can
repeat it. It records the ROM, the patches in order, database cheats, the output
name and header choice, and the checksums of the patched ROM before compression.

A weave has no place for --repair-checksum, --n64-byte-order, --code,
--allow-cheat-conflicts, --ignore-checksum-validation, --msu1, --no-extract,
--no-ignore, or the choices made with --filter, --select, --patch-select, and
--target. When one of them was used, a warning names it, and the replay needs
the same option."
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub emit_bundle: Option<PathBuf>,
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub recipe_rom_checks: Option<RecipeRomChecks>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "msu1",
            value_name = "PACK",
            help_heading = "Basic",
            help = "Also copy this MSU-1 audio pack (folder, ZIP, .msu1 archive or .msu and .pcm files) beside the output, renamed to match it. Repeat for each file"
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub msu1: Vec<PathBuf>,
    /// Set for `--output -`, which takes one file and so no MSU-1 pack.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub writes_stdout: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "tui",
            help_heading = "Archives and weaves",
            help = "Ask for each patch's name, version, and author, then apply and write rom-weaver-weave.json in the current folder. Needs a terminal"
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub tui: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'j',
            long,
            default_value = "auto",
            value_name = "auto|N",
            help_heading = "Performance",
            help = THREADS_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub threads: ThreadBudget,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help_heading = "Basic",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dry_run: bool,
}

filter_accessors!(PatchApplyCommand);

impl PatchApplyCommand {
    /// Give every patch without its own `--patch-basis` the shared rule.
    pub(crate) fn inherit_shared_patch_basis(&mut self, shared: PatchBasisMode) {
        for index in std::mem::take(&mut self.unbound_patch_basis) {
            if let Some(basis) = self.patch_basis.get_mut(index) {
                *basis = shared;
            }
        }
    }

    /// This run's flags that change the result but cannot go in a weave.
    /// A replay needs them again.
    pub(crate) fn unrecorded_weave_options(&self) -> Vec<&'static str> {
        [
            ("--repair-checksum", self.repair_checksum),
            (
                "--n64-byte-order",
                self.n64_byte_order
                    .iter()
                    .any(|mode| *mode != PatchN64ByteOrderMode::Auto),
            ),
            ("--code", !self.codes.is_empty()),
            (
                "--allow-cheat-conflicts",
                self.cheat_selection.allow_cheat_conflicts,
            ),
            (
                "--ignore-checksum-validation",
                self.ignore_checksum_validation,
            ),
            ("--target", self.target.is_some()),
            ("--select", !self.select.is_empty()),
            (
                "--patch-select",
                self.patch_select.iter().any(|pattern| !pattern.is_empty()),
            ),
            ("--msu1", !self.msu1.is_empty()),
            ("--filter", !self.filter.is_empty()),
            ("--no-extract", self.no_extract),
            ("--no-ignore", self.no_ignore),
        ]
        .into_iter()
        .filter_map(|(flag, used)| used.then_some(flag))
        .collect()
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl PatchApplyCommand {
    /// Whether a weave may bring cheats, judged without reading one. With no patches, the input
    /// itself may be or hold the weave, and the run judges it after reading.
    pub fn may_bring_weave_cheats(&self) -> bool {
        !self.without_cheats
            && (self.bundle.is_some()
                || self.patches.is_empty()
                || crate::weave_apply::is_canonical_weave_input(&self.input))
    }

    /// Why a cheat flag of this run has no cheat to work on, if one does. `weave_cheats` says
    /// whether a weave brings cheats of its own, which `--cheat-system` and `--game` also serve.
    pub fn unused_cheat_flag(&self, weave_cheats: bool) -> Option<&'static str> {
        if self.codes.is_empty() {
            if self.code_system.is_some() {
                return Some("--code-system names the console of a --code; add one, or drop it");
            }
            if self.code_kind != default_code_kind() {
                return Some("--code-kind names the scheme of a --code; add one, or drop it");
            }
        }
        if self.cheat_selection.cheats.is_empty() && !weave_cheats {
            if self.cheat_selection.game.is_some() {
                return Some("--game picks the game to look a --cheat up in; add one, or drop it");
            }
            if self.cheat_selection.cheat_system.is_some() {
                return Some("--cheat-system names the console of a --cheat; add one, or drop it");
            }
        }
        None
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl PatchApplyCommand {
    /// A plain `patch apply` of `patches` to `input`, with every other option at its default.
    pub(crate) fn with_defaults(input: PathBuf, patches: Vec<PathBuf>) -> Self {
        Self {
            input,
            select: Vec::new(),
            target: None,
            filter: Vec::new(),
            no_extract: false,
            no_ignore: false,
            patches,
            patch_select: Vec::new(),
            output: None,
            bundle: None,
            with_patches: Vec::new(),
            without_patches: Vec::new(),
            without_cheats: false,
            no_compress: false,
            compress_format: None,
            compress_codec: Vec::new(),
            compress_level: None,
            assume_in: Vec::new(),
            expect_in: Vec::new(),
            patch_header: Vec::new(),
            patch_basis: Vec::new(),
            unbound_patch_basis: Vec::new(),
            patch_id: Vec::new(),
            patch_input: Vec::new(),
            patch_target: Vec::new(),
            patch_input_check: Vec::new(),
            patch_output_check: Vec::new(),
            default_patch_basis: None,
            output_header: None,
            repair_checksum: false,
            n64_byte_order: Vec::new(),
            ignore_checksum_validation: false,
            expect_out: Vec::new(),
            codes: Vec::new(),
            code_system: None,
            code_kind: default_code_kind(),
            cheat_records: Vec::new(),
            cheat_positions: Vec::new(),
            cheat_selection: CheatSelectionArgs::default(),
            emit_bundle: None,
            recipe_rom_checks: None,
            msu1: Vec::new(),
            writes_stdout: false,
            tui: false,
            threads: ThreadBudget::default(),
            force: false,
            dry_run: false,
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl PatchApplyCommand {
    /// Expand positional `--patch-header` occurrences into one mode per `--patch`.
    /// Each occurrence applies to the most recent preceding `--patch` and carries
    /// forward until the next occurrence; an occurrence before any `--patch` (or a
    /// run with only discovered sidecar patches) applies to every patch. Clap's
    /// parsed `Vec` loses the interleave order, so this re-derives it from the
    /// argv indices of the raw matches.
    pub fn align_patch_header_modes(&mut self, matches: &clap::ArgMatches) {
        if self.patch_header.is_empty() {
            return;
        }
        let modes = std::mem::take(&mut self.patch_header);
        let mode_indices: Vec<usize> = matches
            .indices_of("patch_header")
            .map(Iterator::collect)
            .unwrap_or_default();
        let patch_indices: Vec<usize> = matches
            .indices_of("patches")
            .map(Iterator::collect)
            .unwrap_or_default();
        if patch_indices.is_empty() || mode_indices.len() != modes.len() {
            // No explicit --patch flags (sidecar discovery): the last given mode
            // applies to every discovered patch via the carry-forward lookup.
            self.patch_header = modes
                .last()
                .copied()
                .map(|mode| vec![mode])
                .unwrap_or_default();
            return;
        }
        let mut resolved = Vec::with_capacity(patch_indices.len());
        for position in 0..patch_indices.len() {
            let next_patch_index = patch_indices
                .get(position + 1)
                .copied()
                .unwrap_or(usize::MAX);
            let mode = mode_indices
                .iter()
                .zip(&modes)
                .filter(|(index, _)| **index < next_patch_index)
                .map(|(_, mode)| *mode)
                .next_back()
                .unwrap_or_default();
            resolved.push(mode);
        }
        trace!(modes = ?resolved, "aligned positional --patch-header occurrences per patch");
        self.patch_header = resolved;
    }

    /// Bind each `--patch-basis`, `--patch-select`, `--patch-input-check`, and
    /// `--patch-output-check` occurrence to the most
    /// recent preceding `--patch` and rewrite the vectors index-aligned with
    /// `patches` (the wasm path sends them index-aligned already).
    pub fn align_patch_basis(&mut self, matches: &clap::ArgMatches) {
        if self.patch_basis.is_empty()
            && self.patch_select.is_empty()
            && self.patch_input_check.is_empty()
            && self.patch_output_check.is_empty()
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
            let aligned = bind_per_patch(
                values.into_iter().map(Some).collect(),
                indices,
                patch_indices.len(),
                None,
                &patch_position,
            );
            self.unbound_patch_basis = aligned
                .iter()
                .enumerate()
                .filter_map(|(index, basis)| basis.is_none().then_some(index))
                .collect();
            self.patch_basis = aligned
                .into_iter()
                .map(|basis| basis.unwrap_or(PatchBasisMode::Auto))
                .collect();
        }
        if !self.patch_select.is_empty() {
            let values = std::mem::take(&mut self.patch_select);
            let indices: Vec<usize> = matches
                .indices_of("patch_select")
                .map(Iterator::collect)
                .unwrap_or_default();
            self.patch_select = bind_per_patch(
                values,
                indices,
                patch_indices.len(),
                String::new(),
                &patch_position,
            );
        }
        for (id, checks) in [
            ("patch_input_check", &mut self.patch_input_check),
            ("patch_output_check", &mut self.patch_output_check),
        ] {
            if checks.is_empty() {
                continue;
            }
            let values = std::mem::take(checks);
            let indices: Vec<usize> = matches
                .indices_of(id)
                .map(Iterator::collect)
                .unwrap_or_default();
            *checks = bind_per_patch_checks(values, indices, patch_indices.len(), &patch_position);
        }
        trace!(
            basis = ?self.patch_basis,
            unbound_basis = ?self.unbound_patch_basis,
            select = ?self.patch_select,
            "aligned positional per-patch occurrences"
        );
    }
}
