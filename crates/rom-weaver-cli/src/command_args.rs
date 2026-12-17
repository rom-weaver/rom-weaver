use super::*;

/// Generate `rom_filter()` and `patch_filter()` accessors for commands that
/// hold `filter: Vec<FilterKind>`.
macro_rules! filter_accessors {
    ($command:ty) => {
        impl $command {
            pub fn rom_filter(&self) -> bool {
                self.filter
                    .iter()
                    .any(|kind| matches!(kind, FilterKind::Rom))
            }

            pub fn patch_filter(&self) -> bool {
                self.filter
                    .iter()
                    .any(|kind| matches!(kind, FilterKind::Patch))
            }
        }
    };
}

filter_accessors!(ArchiveSelectionArgs);
filter_accessors!(ExtractCommand);
filter_accessors!(ChecksumCommand);
filter_accessors!(PatchApplyCommand);
filter_accessors!(PatchValidateCommand);
filter_accessors!(WeaveParseCommand);

impl TrimCommand {
    /// Builds the `trim` run that `compress` offers to rebuild `source` as an XISO.
    /// Takes the output, dry-run, force, and threads from `compress`; other options are fixed.
    pub fn rebuild_xiso(compress: &CompressCommand, source: &Path) -> Self {
        Self {
            input: vec![source.to_path_buf()],
            output: Some(compress.output.clone()),
            extension: None,
            in_place: false,
            dry_run: compress.dry_run,
            revert: false,
            recursive: true,
            filter: default_rom_filter_kinds(),
            rom_filter: true,
            no_extract: false,
            revert_marker: false,
            force: compress.force,
            threads: compress.threads,
        }
    }

    /// `--filter rom` (the default) and the older no-value `--no-filter` both
    /// feed one answer: whether archive entries are narrowed to ROM-looking
    /// names.
    pub fn rom_filter_enabled(&self) -> bool {
        self.rom_filter
            && self
                .filter
                .iter()
                .any(|kind| matches!(kind, FilterKind::Rom))
    }
}

/// `patch apply` and its top-level `weave` spelling are the same command, so
/// they share one set of help strings. Without this the alias would show a
/// shorter help than the command it aliases.
pub const PATCH_APPLY_ABOUT: &str = "Apply one or more patches to a ROM, in order";

pub const PATCH_APPLY_LONG_ABOUT: &str = "\
Apply one or more patches to a ROM, in order.

Use `rom-weaver patch apply` for the canonical command. The compatibility
spelling `rom-weaver weave` runs the same command.

Repeat --patch once per patch. They run left to right, each one on the result
of the last. --input takes a plain ROM, an archive, or a single-payload
compressed format (the ROM inside is found for you), or a
rom-weaver-weave.json that already names the ROM, the patches, and the
output.

When --output names the selected ROM leaf's extension, rom-weaver writes a
plain ROM, except for ambiguous disc-image extensions such as .bin.
For explicit raw .bin output, pass --no-compress (or --raw).
Alternatively, pass --compress-format <name> to choose a container.
A registered container extension such as .zip compresses the result.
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

/// Shared wording for the archive-lookup flags. Every command that can reach
/// inside a container takes the same four, so they read the same everywhere.
#[cfg(not(target_arch = "wasm32"))]
pub const SELECT_HELP: &str =
    "Pick which file inside the archive to use, by exact name, folder, or glob (repeatable)";

#[cfg(not(target_arch = "wasm32"))]
pub const FILTER_HELP: &str = "Consider only files that look like a rom or a patch, judged by extension (repeatable, comma-separable)";

#[cfg(not(target_arch = "wasm32"))]
pub const NO_IGNORE_HELP: &str = "Also consider files normally skipped inside archives: readmes, images, checksum sidecars, and OS clutter such as .DS_Store";

#[cfg(not(target_arch = "wasm32"))]
pub const THREADS_HELP: &str =
    "How many threads to use at most. auto uses every core; a format may still use fewer";

/// `compress` and `patch apply` both choose an output container, so the format
/// and codec flags say the same thing in both places.
#[cfg(not(target_arch = "wasm32"))]
pub const FORMAT_HELP: &str =
    "Output format, such as zip, 7z, chd, rvz, or z3ds [default: from the --output extension]";

#[cfg(not(target_arch = "wasm32"))]
pub const FORMAT_LONG_HELP: &str = "\
Output format, such as zip, 7z, chd, rvz, or z3ds.

Normally you do not need this: the format comes from the --output extension.
Pass it when the output name has no usable extension. If it disagrees with the
extension, this flag wins and a warning is printed.

Common alternate spellings are accepted, so `7zip` works as well as `7z` and
`3ds` as well as `z3ds`. The CLI guide lists every alias.";

#[cfg(not(target_arch = "wasm32"))]
pub const CODEC_HELP: &str =
    "Compression method to use, as codec or codec:level (repeatable, comma-separable)";

#[cfg(not(target_arch = "wasm32"))]
pub const CODEC_LONG_HELP: &str = "\
Compression method to use, written as codec or codec:level.

Each format has its own codecs, and each picks a sensible one on its own, so
this is only for overriding that choice. CHD takes a list, tried in order:

  --codec cdzs:19,cdzl,cdfl

Without :level, a codec follows the --level profile.

Only the codec names a format actually supports are accepted; there are no
cross-format synonyms. The CLI guide lists them per format.";

/// `--assume-in` means the same thing on apply, validate, and create: trust
/// this checksum rather than reading the file to compute it.
#[cfg(not(target_arch = "wasm32"))]
pub const ASSUME_IN_HELP: &str = "Take this checksum on trust instead of reading the ROM to compute it, as in crc32=1234abcd (repeatable, comma-separable)";

#[cfg(not(target_arch = "wasm32"))]
pub const ASSUME_IN_LONG_HELP: &str = "\
Take this checksum on trust instead of reading the ROM to compute it, as in
crc32=1234abcd. Repeatable and comma-separable.

This is a speed option for scripts that already know the checksum: it skips a
full read of a large ROM. It does not verify anything. To check a ROM against a
checksum, use --expect-in.";

/// Advertises the create-capable container formats to help and shell
/// completions without taking over validation: an extract-only or unknown name
/// still reaches the handler, which explains *why* it cannot be written
/// (extract-only vs not registered). A hard possible-value check here would
/// replace those with a bare "invalid value".
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone)]
pub struct CreateFormatValueParser;

#[cfg(not(target_arch = "wasm32"))]
impl clap::builder::TypedValueParser for CreateFormatValueParser {
    type Value = String;

    fn parse_ref(
        &self,
        cmd: &clap::Command,
        _arg: Option<&clap::Arg>,
        value: &std::ffi::OsStr,
    ) -> std::result::Result<Self::Value, clap::Error> {
        value.to_str().map(str::to_string).ok_or_else(|| {
            clap::Error::raw(
                clap::error::ErrorKind::InvalidUtf8,
                "format names must be valid UTF-8\n",
            )
            .with_cmd(cmd)
        })
    }

    fn possible_values(
        &self,
    ) -> Option<Box<dyn Iterator<Item = clap::builder::PossibleValue> + '_>> {
        Some(Box::new(
            rom_weaver_containers::container_format_metadata()
                .into_iter()
                .filter(|format| format.capabilities.create)
                .map(|format| {
                    format.aliases.iter().fold(
                        clap::builder::PossibleValue::new(format.name),
                        |value, alias| value.alias(*alias),
                    )
                })
                .collect::<Vec<_>>()
                .into_iter(),
        ))
    }
}

/// A `--codec` value is `codec` or `codec:level`. The registry values are
/// exposed for help and shell completion, while the format handler retains
/// validation so JSON operation errors use the normal command envelope.
/// Wrapping [`clap::builder::PossibleValuesParser`] keeps completion names
/// discoverable without turning invalid values into clap parse failures.
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone)]
pub struct CodecValueParser;

#[cfg(not(target_arch = "wasm32"))]
impl clap::builder::TypedValueParser for CodecValueParser {
    type Value = String;

    fn parse_ref(
        &self,
        cmd: &clap::Command,
        _arg: Option<&clap::Arg>,
        value: &std::ffi::OsStr,
    ) -> std::result::Result<Self::Value, clap::Error> {
        let raw = value.to_str().ok_or_else(|| {
            clap::Error::raw(
                clap::error::ErrorKind::InvalidUtf8,
                "codec values must be valid UTF-8\n",
            )
            .with_cmd(cmd)
        })?;
        Ok(raw.to_string())
    }

    fn possible_values(
        &self,
    ) -> Option<Box<dyn Iterator<Item = clap::builder::PossibleValue> + '_>> {
        Some(Box::new(
            compression_metadata()
                .codecs
                .iter()
                .map(|codec| {
                    codec.aliases.iter().fold(
                        clap::builder::PossibleValue::new(codec.name),
                        |value, alias| value.alias(*alias),
                    )
                })
                .collect::<Vec<_>>()
                .into_iter(),
        ))
    }
}

/// clap's possible-value set for a plain checksum-algorithm argument, taken
/// straight from the checksum registry so help, completions, and did-you-mean
/// track the real list.
#[cfg(not(target_arch = "wasm32"))]
fn checksum_algorithm_parser() -> clap::builder::PossibleValuesParser {
    clap::builder::PossibleValuesParser::new(supported_algorithms())
}

/// Like [`checksum_algorithm_parser`], plus `ra`: only `checksum --algo` computes it.
#[cfg(not(target_arch = "wasm32"))]
fn checksum_command_algorithm_parser() -> clap::builder::PossibleValuesParser {
    clap::builder::PossibleValuesParser::new(
        supported_algorithms()
            .iter()
            .copied()
            .chain([rom_weaver_checksum::RA_ALGORITHM]),
    )
}

/// Systems `--cheat-system` names. `sg1000` and `psx` decode code snapshots but
/// have no cheat database shard; a command that needs the database reports that
/// at run time, so a weave with code snapshots still applies.
#[cfg(not(target_arch = "wasm32"))]
const CHEAT_SYSTEMS: &str =
    "nes, snes, genesis, 32x, sms, gamegear, sg1000, gameboy, gameboy-color, gba, psx";

#[cfg(not(target_arch = "wasm32"))]
fn cheat_system_parser(value: &str) -> std::result::Result<String, String> {
    match crate::cheats::CheatSystem::parse(value) {
        Some(_) => Ok(value.to_string()),
        None => Err(format!("unknown system; expected one of: {CHEAT_SYSTEMS}")),
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub const CHECKSUM_ALGO_HELP: &str = "Which checksum to compute (repeatable, comma-separable)";

/// `checksum --start`/`--length` byte counts: decimal, or hexadecimal with a
/// `0x` prefix, since ROM documentation usually gives offsets in hex.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn parse_byte_count(value: &str) -> std::result::Result<u64, String> {
    let trimmed = value.trim();
    let parsed = match trimmed
        .strip_prefix("0x")
        .or_else(|| trimmed.strip_prefix("0X"))
    {
        Some(hex) => u64::from_str_radix(hex, 16),
        None => trimmed.parse::<u64>(),
    };
    parsed.map_err(|error| {
        format!("{error}; expected a byte count in decimal or in hexadecimal with a 0x prefix")
    })
}

/// The `--patch-*` metadata flags on `weave create` all bind positionally to
/// the `--patch` before them, so every one of them repeats the same rule. This
/// appends it to the flag's own long help.
#[cfg(not(target_arch = "wasm32"))]
macro_rules! patch_adjacency_long_help {
    ($help:literal) => {
        concat!(
            $help,
            "\n\nThis flag describes the most recent preceding --patch. ",
            "Before the first --patch, it describes that first patch. ",
            "You may leave metadata out for any patch.\n\n  ",
            "--patch a.bps --patch-name \"First\" --patch b.ups --patch-name \"Second\""
        )
    };
}

const fn default_true() -> bool {
    true
}

/// `trim` filters to ROM-looking files by default; its siblings default to no
/// filter at all.
fn default_rom_filter_kinds() -> Vec<FilterKind> {
    vec![FilterKind::Rom]
}

fn default_checksum_algorithms() -> Vec<String> {
    ["crc32", "md5", "sha1"]
        .into_iter()
        .map(String::from)
        .collect()
}

const fn default_max_compression_level() -> CompressionLevelProfile {
    CompressionLevelProfile::Max
}

fn default_xdelta_secondary() -> String {
    // No in-patch secondary compression by default (this also matches xdelta3, which only compresses
    // when you pass `-S`). The patch's literal sections are frequently already-compressed disc assets
    // where LZMA burns tens of seconds for a few percent, and the patch is typically re-compressed
    // downstream anyway. Callers wanting a self-contained compressed patch can pass `lzma`.
    XdeltaSecondaryMode::None.to_string()
}

fn default_code_kind() -> String {
    // Infer the code scheme (Game Genie vs Pro Action Replay/GameShark) from the
    // code's shape unless the caller pins it explicitly.
    "auto".to_string()
}

// Archive-selection flags shared by `probe` and `identify`: which archive
// member to use and how to filter members. Flattened into both commands so
// the CLI flags and the wasm JSON shape stay identical. Plain comment on
// purpose: a `///` doc would set clap about text on the flattening command.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct ArchiveSelectionArgs {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            help = SELECT_HELP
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
        arg(long, help = "Do not look inside archives; identify the file itself")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_extract: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(long, help = NO_IGNORE_HELP))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct ProbeCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "File to identify. Use - to read from stdin"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub selection: ArchiveSelectionArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "split-bin",
            help = "List per-track BIN files for a CD-format CHD"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub split_bin: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "trim-members",
            help = "Report which archive members trim would extract, without extracting them"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub trim_members: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct ExtractCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "Archive or single-payload compressed format to unpack"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            help = "Extract only these files, by exact name, folder, or glob (repeatable). For example: --select 'game.disc0?.bin'"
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
            help = "Extract only files that look like a rom or a patch, judged by extension (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub filter: Vec<FilterKind>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long = "output",
            value_name = "DIR",
            help = "Directory to write the extracted files into"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Write a CD-format CHD as a CUE plus one Redump-style `<name> (Track N).bin` per track, rather than one merged BIN"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub split_bin: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(long, help = NO_IGNORE_HELP))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "no-nested-extract",
            help = "Stop after one layer; leave any archive found inside the input packed"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_nested_extract: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite files already in the output directory (without this, extraction stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "checksum",
            visible_alias = "algo",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            value_parser = checksum_algorithm_parser(),
            help = "Also hash every file extracted from the input (repeatable, comma-separable). A .cue or .gdi sheet generated for a disc is not hashed"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "checksum-rom",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            conflicts_with = "checksum",
            value_parser = checksum_algorithm_parser(),
            help = "Like --checksum, but hash only the ROMs and skip sidecar files. Cannot be combined with --checksum"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum_rom: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Also report the format and platform of what was extracted, and fail if a lone payload matches no known platform"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub probe: bool,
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct ChecksumCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "File to hash. Use - to read from stdin"
        )
    )]
    pub input: PathBuf,
    /// Further files from a native `checksum FILE FILE...` run, hashed after `input` in order.
    /// Native-only: the positional alias fills it, and it never crosses the wasm boundary.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub more_inputs: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'a',
            long = "algo",
            visible_alias = "checksum",
            default_values_t = default_checksum_algorithms(),
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            value_parser = checksum_command_algorithm_parser(),
            help = CHECKSUM_ALGO_HELP
        )
    )]
    #[serde(default = "default_checksum_algorithms")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub algo: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            help = SELECT_HELP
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
        arg(long, help = "Do not look inside archives; hash the file itself")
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
            long,
            help = "Skip the extra checksums computed for how a trimmable ROM would hash trimmed or untrimmed"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_trim_fix: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "BYTE",
            value_parser = parse_byte_count,
            help = "Start hashing at this byte offset, counting from 0; decimal, or hexadecimal with 0x (0x200)"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub start: Option<u64>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "BYTES",
            value_parser = parse_byte_count,
            help = "How many bytes to hash from --start, in decimal or 0x hexadecimal. Defaults to the rest of the file"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub length: Option<u64>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "expect-in",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_expect_token,
            help = "Fail unless the hashed bytes have this checksum, as in crc32=1234abcd (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub expect_in: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Also report the platform of the hashed bytes, and fail if it matches no known platform"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub probe: bool,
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

#[cfg(not(target_arch = "wasm32"))]
const IDENTIFY_DATABASE_HELP: &str =
    "RWFP1 identify pack, raw or Brotli, to search instead of the built-in data (repeatable)";
#[cfg(not(target_arch = "wasm32"))]
const IDENTIFY_SYSTEM_HELP: &str = "Search only this system's pack. Takes a canonical platform name or a common alias (e.g. `snes`, `psx`)";
#[cfg(not(target_arch = "wasm32"))]
const IDENTIFY_DATABASE_DIR_HELP: &str = "Directory of installed identify packs (*.pack plus optional catalog.json). Defaults to the per-user data directory";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "ROM to identify. Use - to read from stdin"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub input: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "hash",
            value_name = "HEX",
            help = "Identify by a checksum instead of a file; accepts crc32/md5/sha1/sha256 hex (repeatable, one per algorithm)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub hash: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "size",
            value_name = "BYTES",
            help = "Exact byte size to pair with --hash, narrowing the lookup to records of that size"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub size: Option<u64>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'd',
            long = "database",
            value_name = "PACK",
            help = IDENTIFY_DATABASE_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub database: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "system", value_name = "SYSTEM", help = IDENTIFY_SYSTEM_HELP)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "name",
            value_name = "QUERY",
            help = "Search the database for games whose name matches QUERY, instead of identifying a file or checksum"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "title-index",
            value_name = "JSON",
            help = "Search a cross-platform title index with --name instead of database packs"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub title_index: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "limit",
            value_name = "N",
            help = "Maximum number of matches --name returns [default: 50]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub limit: Option<u32>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Assert that identify performs no network access (it never does natively; this flag records the guarantee)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub offline: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = IDENTIFY_DATABASE_DIR_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "exhaustive-database-search",
            help = "Search every installed pack instead of only the packs the detected platform routes to"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub exhaustive_database_search: bool,
    #[cfg_attr(not(target_arch = "wasm32"), command(subcommand))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub subcommand: Option<IdentifySubcommands>,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub selection: ArchiveSelectionArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Skip extra checksums for trimmed and untrimmed ROM forms"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_trim_fix: bool,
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IngestCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "File to sort into ROMs and patches"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long = "output",
            value_name = "DIR",
            help = "Directory to write anything unpacked along the way into"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'd',
            long = "database",
            value_name = "PACK",
            action = ArgAction::Append,
            help = "RWFP1 identify pack, raw or Brotli, for ROM titles (repeatable; native defaults to built-in data)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub database: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            help = "Pick which ROM to use when the archive holds more than one, by exact name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    /// Optional loose patch names to match against `source` without ingesting it. This keeps the
    /// browser's sibling-sidecar lookup on the ingest command surface while reusing Rust's matcher.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "sidecar-name", action = ArgAction::Append, hide = true)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub sidecar_names: Vec<String>,
    #[cfg_attr(not(target_arch = "wasm32"), arg(long = "sidecar-only", hide = true))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub sidecar_only: bool,
    /// Original file name of a bare `input` that the host staged under another name. Checks a
    /// patch declares in its name (`[crc32:..]`) are read from it, because staging rewrites
    /// characters such as `:`.
    #[cfg_attr(not(target_arch = "wasm32"), arg(long = "input-name", hide = true))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub input_name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = NO_IGNORE_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "no-nested-extract",
            help = "Stop after one layer; leave any archive found inside the input packed"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_nested_extract: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub preserve_nested_formats: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "split-bin",
            num_args = 0..=1,
            default_missing_value = "true",
            help = "For a multi-track CD-format CHD, write one BIN per track (--split-bin) or one merged BIN (--split-bin false). Omit to be asked"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub split_bin: Option<bool>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "checksum",
            visible_alias = "algo",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            value_parser = checksum_algorithm_parser(),
            help = "Which checksums to compute for each ROM found (repeatable, comma-separable) [default: crc32,md5,sha1]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum: Vec<String>,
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct CompressCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "rvz-block-size",
            value_name = "BYTES",
            help = "RVZ block size in bytes (power of two, 32768 to 1073741824 (1 GiB); default: 131072)"
        )
    )]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rvz_block_size: Option<u32>,

    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            required = true,
            value_name = "INPUT",
            help = "File to put in the archive; repeat for each one. For a disc image, pass the .cue or .gdi alone and its tracks come along"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(not(target_arch = "wasm32"), arg(long = "entry-name", hide = true))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub entry_names: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'f',
            long,
            ignore_case = true,
            value_parser = CreateFormatValueParser,
            help = FORMAT_HELP,
            long_help = FORMAT_LONG_HELP
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub format: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long,
            value_name = "PATH",
            help = "Where to write the archive"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            action = ArgAction::Append,
            value_delimiter = ',',
            ignore_case = true,
            value_parser = CodecValueParser,
            help = CODEC_HELP,
            long_help = CODEC_LONG_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub codec: Vec<String>,
    #[cfg_attr(not(target_arch = "wasm32"), arg(
        long,
        value_enum,
        default_value_t = CompressionLevelProfile::Max,
        help = "How hard to compress: min, very-low, low, medium, high, very-high, or max"
    ))]
    #[serde(default = "default_max_compression_level")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub level: CompressionLevelProfile,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct TrimCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            required = true,
            value_name = "INPUT",
            help = "File or folder to trim. Repeat for each one"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long,
            conflicts_with = "in_place",
            help = "Where to write the trimmed file. Only valid with a single trimmable input"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'e',
            long,
            conflicts_with_all = ["output", "in_place"],
            help = "Save next to each original under this extension. {ext} stands for the original one, as in trim.{ext}"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub extension: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "in-place",
            help = "Overwrite the original instead of writing a new file"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub in_place: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dry_run: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            visible_alias = "untrim",
            visible_alias = "restore",
            help = "Pad a trimmed file back to full size (NDS, GBA, and 3DS only)",
            long_help = "\
Pad a trimmed file back to full size. `--untrim` and `--restore` do the same
thing.

A revert footer from an earlier --revert-marker run supplies the size and
padding byte. Without a footer, a 3DS cart image (NCSD) grows to the card size
its header declares; other files round up to the next power of two, and NDS
also keeps the used-data boundary from its header. Restoration without a
footer does not guarantee the original bytes.

XISO trimming does not support this operation."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub revert: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(
        long = "no-recursive",
        action = ArgAction::SetFalse,
        default_value_t = true,
        help = "When an input is a folder, look only at its top level"
    ))]
    #[serde(default = "default_true")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub recursive: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "filter",
            value_enum,
            value_delimiter = ',',
            default_value = "rom",
            help = "Filter archive members by kind (default: rom); patch-only filters are not supported"
        )
    )]
    #[serde(default = "default_rom_filter_kinds")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub filter: Vec<FilterKind>,
    /// `--filter` has no "off" value, so this stays the visible way to disable
    /// the ROM filter entirely (and keeps older scripts working).
    #[cfg_attr(not(target_arch = "wasm32"), arg(
        long = "no-filter",
        action = ArgAction::SetFalse,
        default_value_t = true,
        help = "Consider every file inside an archive, not just the ones that look like ROMs"
    ))]
    #[serde(default = "default_true")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub rom_filter: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Do not look inside archives; trim only the files named directly"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_extract: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "revert-marker",
            visible_alias = "reversible",
            conflicts_with = "revert",
            help = "Add a footer with the original size and a fill byte for --revert (NDS-family, GBA, and 3DS only)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub revert_marker: bool,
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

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
            help_heading = "Archive/weave",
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
            help_heading = "Archive/weave",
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
            help_heading = "Archive/weave",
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
            help_heading = "Archive/weave",
            help = "Do not look inside archives; treat the input and every patch as raw files"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_extract: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help_heading = "Archive/weave", help = NO_IGNORE_HELP)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch",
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
            short = 'o',
            long,
            help_heading = "Basic",
            help = "Where to write the patched ROM. Optional when a weave already names the output"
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
            help_heading = "Archive/weave",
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
            help_heading = "Archive/weave",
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
            help_heading = "Archive/weave",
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
            help_heading = "Archive/weave",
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
            long = "compress-format",
            ignore_case = true,
            value_parser = CreateFormatValueParser,
            visible_alias = "format",
            help_heading = "Basic",
            help = "Format to compress the patched ROM into [default: from the --output extension]",
            long_help = "\
Format to compress the patched ROM into, such as zip, 7z, chd, rvz, or z3ds.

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
            value_parser = crate::expect_tokens::validate_expect_token,
            help_heading = "Compatibility",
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
            help_heading = "Compatibility",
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
            help = "Override the preceding --patch input rule: auto, base, or previous",
            long_help = "\
Which ROM the preceding --patch was built against, and so which one its
checksums describe.

  auto      Ignore the shared rule and infer the basis from checksums.
  base      The original ROM. It is verified once up front, and the patch's own
            checks are skipped when it runs later in the chain.
  previous  The output of the patch before it.

Reach for this when several patches in a chain were each written against the
unmodified ROM rather than against each other.

This flag must follow the --patch it describes and applies only to that patch.
Use --default-patch-basis to set one rule for every patch."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_basis: Vec<PatchBasisMode>,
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
            help_heading = "Diagnostics/authoring",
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
            help_heading = "Diagnostics/authoring",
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
            help_heading = "Compatibility",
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
            value_parser = crate::expect_tokens::validate_expect_token,
            help_heading = "Diagnostics/authoring",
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
            action = ArgAction::Append,
            help_heading = "Diagnostics/authoring",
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
            value_name = "SYS",
            value_parser = cheat_system_parser,
            help_heading = "Diagnostics/authoring",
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
            default_value = "auto",
            help_heading = "Diagnostics/authoring",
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
            help_heading = "Diagnostics/authoring",
            help = "Also write a rom-weaver-weave.json recording this run, so someone else can repeat it"
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub emit_bundle: Option<PathBuf>,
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "tui",
            help_heading = "Diagnostics/authoring",
            help = "Ask for each patch's name, version, and author, then apply and write a weave. Needs a terminal"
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
            self.patch_basis = bind_per_patch(
                values,
                indices,
                patch_indices.len(),
                PatchBasisMode::Auto,
                &patch_position,
            );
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
            select = ?self.patch_select,
            "aligned positional per-patch occurrences"
        );
    }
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
fn bind_per_patch<T: Clone>(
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
fn bind_per_patch_checks(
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PatchCreateCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, value_name = "PATH", help = "The unmodified ROM")
    )]
    pub original: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "The changed ROM. Leave out when using --code, which produces the changed ROM for you"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub modified: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'f',
            long,
            help = "Patch format, such as bps, ips, or xdelta [default: from the --output extension]",
            long_help = "\
Patch format, such as bps, ips, or xdelta.

Normally you do not need this: the format comes from the --output extension, so
`--output hack.bps` writes a BPS patch. Pass it when the output name has no
recognizable patch extension.

Common alternate spellings are accepted, so `xdelta3` works as well as `xdelta`
and `bsdiff` as well as `bdf`. The CLI guide lists every alias."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub format: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long,
            value_name = "PATH",
            help = "Where to write the patch. Required unless --plan is used"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Only report which formats suit these two ROMs; write nothing"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub plan: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Write the patch even when the format's own consistency checks fail, and leave its checksums out"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub ignore_checksum_validation: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "checksum-name",
            help = "Put the original ROM's crc32 in the patch file name, as [crc32:HEX]",
            long_help = "\
Put the original ROM's crc32 in the patch file name, as [crc32:HEX].

Formats like IPS carry no checksum of their own, so there is nothing to catch
the patch being applied to the wrong ROM. rom-weaver reads this token back on
apply and verifies the input, as long as the file name survives."
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum_name: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "assume-in",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_expect_token,
            help = "Take the original ROM's checksum on trust rather than reading the file, as in crc32=1234abcd (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub assume_in: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "code",
            action = ArgAction::Append,
            help = "Build the patch from a Game Genie or GameShark/Pro Action Replay code instead of a second ROM. Repeat for each code; cannot be used with --modified"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub codes: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "code-system",
            value_name = "SYS",
            value_parser = cheat_system_parser,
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
            default_value = "auto",
            help = "Cheat scheme: auto, game-genie, gameshark/par, xploder, pro-action-rocky, gold-finger, game-shark-v1[-raw], or action-replay-v3[-raw]"
        )
    )]
    #[serde(default = "default_code_kind")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub code_kind: String,
    /// Native cheat-database selection; see `PatchApplyCommand::cheat_selection`.
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub cheat_selection: CheatSelectionArgs,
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-system",
            help = "SOLID patches only: console the ROM is for"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "solid-game", help = "SOLID patches only: name of the game")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "solid-hack", help = "SOLID patches only: name of the hack")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_hack: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-version",
            help = "SOLID patches only: version of the hack. Switches the patch to its extended header"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_version: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-author",
            help = "SOLID patches only: who made the hack. Switches the patch to its extended header"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_author: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-contact",
            help = "SOLID patches only: how to reach the author. Switches the patch to its extended header"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_contact: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-comment",
            help = "SOLID patches only: free-form note. Switches the patch to its extended header"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_comment: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-extended",
            help = "SOLID patches only: use the extended header even with none of the extended fields filled in"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub solid_extended: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "ppf-undo",
            help = "PPF patches only: store the original bytes in each record so `tools ppf-undo` can revert the patch"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub ppf_undo: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "xdelta-secondary",
            default_value = "none",
            value_parser = ["auto", "lzma", "djw", "fgk", "none"],
            help = "xdelta patches only: compress the patch's own contents",
            long_help = "\
xdelta patches only: compress the patch's own contents.

  none  Leave it uncompressed. The default, and what xdelta3 does without -S.
  lzma  Add LZMA, like xdelta3 -S lzma.
  djw   xdelta3's Huffman coder.
  fgk   xdelta3's adaptive Huffman coder. xdelta3 3.2 and later leave its decoder out by default.
  auto  Try djw and lzma, and keep whichever comes out smallest.

Leaving it at none is usually right: patch payloads are often already-compressed
game assets, and the patch tends to get compressed again downstream anyway."
        )
    )]
    #[serde(default = "default_xdelta_secondary")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub xdelta_secondary: String,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

/// Compute a memory-/thread-aware concurrent extraction schedule from per-job source sizes, without
/// touching any files. The result (an `extract_batch_plan` in the report details) groups the jobs
/// into concurrent waves with a per-job thread allotment, so the host can run a batch of extractions
/// at a safe concurrency for the device. Pure planning - no I/O - so it runs the same on native and
/// in the browser: one Rust policy schedules both.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PlanExtractBatchCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "job-size",
            value_name = "BYTES",
            help = "Source size in bytes for one job; repeat once per job, in input order"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub job_sizes: Vec<u64>,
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "max-concurrency",
            help = "Hard cap on jobs running at once; defaults to the thread budget"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub max_concurrency: Option<usize>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "total-memory-bytes",
            help = "Total memory budget concurrent jobs may reserve (e.g. browser device memory); defaults to the platform's physical memory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub total_memory_bytes: Option<u64>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "memory-ceiling-bytes",
            help = "Combined working-set ceiling to plan against, used verbatim (no fraction/clamp). The browser passes its own resolved, mobile-capped ceiling here; when set it overrides --total-memory-bytes"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub memory_ceiling_bytes: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct WeaveParseCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "Weave file, or an archive with a weave at its root"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            help = "Handle only the weave entries whose file name matches this exact name, folder, or glob (repeatable)"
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
            help = "Handle only the weave's rom entry or only its patch entries (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub filter: Vec<FilterKind>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Report what the weave contains without unpacking any of it"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_extract: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long = "output",
            value_name = "DIR",
            help = "Directory to unpack the weave's files into. Without it, files packed in an archive are listed but not written out"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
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

/// One normalized `weave create` patch entry, bound from the per-patch
/// metadata flags (native argv alignment) or from index-aligned vectors on
/// the wasm JSON path.
#[derive(Clone, Debug, Default)]
pub struct WeaveCreatePatchSpec {
    pub path: PathBuf,
    pub id: Option<String>,
    pub version: Option<String>,
    pub author: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
    pub label: Option<String>,
    pub optional: Option<bool>,
    /// Emitted `url` source override for the entry.
    pub source_url: Option<String>,
    pub header: Option<PatchApplyHeaderMode>,
    /// Emitted `basis` for the entry (`None` omits the field).
    pub basis: Option<PatchInputBasis>,
    /// Concrete execution target for this patch. This stays separate from the
    /// authored `basis` declaration.
    pub input: Option<WeavePatchInput>,
    /// Cumulative execution lane for this patch.
    pub target: Option<WeavePatchInput>,
    /// Expected pre-apply ROM checksums for this entry (`algo=hex` tokens).
    pub input_checks: Vec<String>,
    /// Original named state from `--from`; it proves intentional sharing.
    pub input_checks_ref: Option<String>,
    /// Expected post-apply ROM checksums for this entry.
    pub output_checks: Vec<String>,
    /// Original named state from `--from`; it proves intentional sharing.
    pub output_checks_ref: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct WeaveCreateCommand {
    // Field/wire name stays `rom` (the weave's rom entry); only the CLI flag
    // mirrors apply's `-i/--input` so the webapp wasm wire is untouched.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "ROM the patches apply to. Its checksums and size are read from the file and recorded in the weave"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom: Option<PathBuf>,
    /// Trusted ROM checksum/size values from a prior staging pass, so weave
    /// export skips re-hashing the same prepared leaf. `algo=hex` tokens supply
    /// the emitted rom checks; a `size=N` token supplies the prepared size.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "assume-in",
            value_name = "ALGO=HEX",
            value_delimiter = ',',
            value_parser = crate::expect_tokens::validate_expect_token,
            help = "Take the ROM's checksum and size on trust rather than reading it, as in crc32=1234abcd,size=1048576 (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub assume_in: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "rom-url",
            help = "Where the ROM can be downloaded from. With --input, the local file still supplies the checksums; on its own, the weave records only this url"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_url: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "rom-name",
            help = "Expected source ROM file name to show and use for output naming; a mismatch is advisory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_name: Option<String>,
    /// Exact member/track selected from the ROM source before patching. The
    /// wasm JSON surface uses the same field.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "rom-member",
            help = "Use this exact archive member or disc track as the weave ROM target"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_member: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch",
            help = "Patch to list in the weave. Repeat once per patch, in the order they should be applied",
            long_help = "\
Patch to list in the weave. Repeat once per patch, in the order they should be
applied.

Every --patch-* flag describes the --patch before it, so metadata for several
patches reads left to right:

  --patch tl.bps  --patch-name 'Translation' --patch-author 'Team A' \\
  --patch fix.ips --patch-name 'Bugfixes'    --patch-optional true"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-id",
            help = "Identifier for the preceding --patch that stays the same across releases, so a replacement keeps its settings",
            long_help = patch_adjacency_long_help!("Identifier for the preceding --patch that stays the same across releases, so a replacement keeps its settings")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_id: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-version",
            help = "Version of the preceding --patch, in whatever form its author uses",
            long_help = patch_adjacency_long_help!("Version of the preceding --patch, in whatever form its author uses")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_version: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-name",
            help = "Name to show for the preceding --patch",
            long_help = patch_adjacency_long_help!("Name to show for the preceding --patch")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_name: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-description",
            help = "What the preceding --patch does",
            long_help = patch_adjacency_long_help!("What the preceding --patch does")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_description: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-author",
            help = "Who made the preceding --patch",
            long_help = patch_adjacency_long_help!("Who made the preceding --patch")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_author: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-label",
            help = "Short status note for the preceding --patch, such as beta or recommended",
            long_help = patch_adjacency_long_help!("Short status note for the preceding --patch, such as beta or recommended")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_label: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-optional",
            help = "Mark the preceding --patch optional, so it starts switched off and needs --with to run",
            long_help = patch_adjacency_long_help!("Mark the preceding --patch optional, so it starts switched off and needs --with to run")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_optional: Vec<bool>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-source-url",
            help = "Where the preceding --patch can be downloaded from. The local file is still read to build the weave",
            long_help = patch_adjacency_long_help!("Where the preceding --patch can be downloaded from. The local file is still read to build the weave")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_source_url: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-header",
            value_enum,
            help = "Whether the preceding --patch applies to the ROM with or without its copier header: auto, keep, or strip",
            long_help = patch_adjacency_long_help!("Whether the preceding --patch applies to the ROM with or without its copier header: auto, keep, or strip")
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
            help = "Override the preceding --patch input rule: base or previous. Use auto to inherit the weave rule",
            long_help = patch_adjacency_long_help!("Override the preceding --patch input rule: base (the weave's ROM) or previous (the patch before it). Use auto to inherit the weave rule")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_basis: Vec<PatchBasisMode>,
    /// Index-aligned concrete execution inputs from the JSON/WASM surface.
    /// Native flags currently author the legacy ordered chain.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_input: Vec<Option<WeavePatchInput>>,
    /// Index-aligned cumulative execution targets from the JSON/WASM surface.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_target: Vec<Option<WeavePatchInput>>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "default-patch-basis",
            value_enum,
            help = "Shared input ROM rule recorded in the v2 weave: auto, base, or previous [default: auto]",
            long_help = "\
Record one input ROM rule for every patch. An individual --patch-basis overrides it.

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
            alias = "patch-expect-in",
            value_name = "ALGO=HEX",
            help = "Checksum the ROM should have before the preceding --patch runs. Recorded only when it differs from the weave's ROM checksums (repeatable, comma-separable)",
            long_help = patch_adjacency_long_help!("Checksum the ROM should have before the preceding --patch runs. Recorded only when it differs from the weave's ROM checksums (repeatable, comma-separable)")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_input_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch-output-check",
            alias = "patch-expect-out",
            value_name = "ALGO=HEX",
            help = "Checksum the ROM should have after the preceding --patch runs. Recorded only when it differs from the final output checksums (repeatable, comma-separable)",
            long_help = patch_adjacency_long_help!("Checksum the ROM should have after the preceding --patch runs. Recorded only when it differs from the final output checksums (repeatable, comma-separable)")
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_output_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "expect-out",
            value_name = "ALGO=HEX",
            help = "Checksum the ROM should have once every patch has run, so users can confirm they got the right result (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub output_check: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "output-name",
            help = "File name the weave suggests for the patched ROM"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output_name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "output-header",
            value_enum,
            help = "Whether the patched ROM should keep its copier header: auto, keep, or strip"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output_header: Option<PatchApplyOutputHeaderMode>,
    /// Cheat selections to record in the weave. The wasm/JSON boundary sets
    /// this directly; the native CLI fills it from `--cheat`/`--cht`.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub cheats: Vec<crate::WeaveCheatEntry>,
    /// Native cheat-database selection; see `PatchApplyCommand::cheat_selection`.
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub cheat_selection: CheatSelectionArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long,
            help = "Where to write the weave. Name it rom-weaver-weave.json, or add .gz or .zst to compress it"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "weave",
            value_name = "ARCHIVE",
            visible_alias = "bundle",
            help = "Also pack the weave and its ROM and patches into one shareable archive, such as release.zip"
        )
    )]
    #[serde(default, alias = "weave")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "weave"))]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub bundle: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "PATH",
            requires = "bundle",
            help = "Pack MSU-1 files into --weave. Pass a folder, .zip or .msu1 archive, or repeat for individual .msu and .pcm files"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub msu1: Vec<PathBuf>,
    /// Optional packaged ROM payload. Checks are still calculated from `rom`.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "weave-rom",
            value_name = "ROM",
            visible_alias = "bundle-rom",
            conflicts_with = "no_bundle_rom",
            help = "Pack this file into --weave as the ROM, while --input supplies the checksums and metadata"
        )
    )]
    #[serde(default, alias = "weave_rom")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "weave_rom"))]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub bundle_rom: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "no-weave-rom",
            visible_alias = "no-bundle-rom",
            help = "Keep the ROM out of --weave and record only its checksums, so whoever applies the weave brings their own copy"
        )
    )]
    #[serde(default, alias = "no_weave_rom")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "no_weave_rom"))]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_bundle_rom: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "checksum",
            visible_alias = "algo",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            value_parser = checksum_algorithm_parser(),
            help = "Which checksums to record for the ROM (repeatable, comma-separable) [default: crc32,md5,sha1]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum: Vec<String>,
    // Native-only authoring front door: read a hand-authored weave spec (a
    // RomWeaverWeave with local `path`s and optional/omitted checks) and bake
    // it into the canonical checksummed weave. `serde(skip)`/`ts(skip)` keep
    // it off the wasm wire and out of the generated TS types (the webapp builds
    // the command directly). `-` reads the spec from stdin.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "FILE",
            help = "Build the weave from a hand-written rom-weaver-weave.json instead of flags. Use - to read it from stdin",
            long_help = "\
Build the weave from a hand-written rom-weaver-weave.json instead of flags.
Use - to read it from stdin.

Write the file with local paths and leave the checksums out; they are filled in
from the real files. Get the schema with `rom-weaver weave schema` so your
editor can check the file as you write it.

Any flag you also pass overrides what the file says."
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub from: Option<PathBuf>,
    // Native-only: stamp a `$schema` reference into the emitted weave so
    // editors bind validation. Never auto-set (would change output bytes).
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "schema-ref",
            value_name = "URL",
            help = "Record this $schema URL in the weave so editors can validate it. Left out unless asked for"
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub schema_ref: Option<String>,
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
    /// Normalized per-patch specs; filled natively by argv alignment, and on
    /// the wasm path from the index-aligned metadata vectors.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub patch_specs: Vec<WeaveCreatePatchSpec>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
    /// Set by `patch apply --emit-weave`, where `output` is the emit path, so
    /// source-protection errors name `--emit-weave` instead of `--output`.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub output_is_emit_weave: bool,
}

#[cfg(not(target_arch = "wasm32"))]
impl WeaveCreateCommand {
    /// Bind each per-patch metadata occurrence to the most recent preceding
    /// `--patch` (clap's parsed `Vec`s lose the interleave order, so this
    /// re-derives it from the raw argv indices). The last occurrence bound to
    /// a patch wins; an occurrence before any `--patch` binds to the first.
    pub fn align_bundle_patch_metadata(&mut self, matches: &clap::ArgMatches) {
        self.align_weave_patch_metadata(matches);
    }

    pub fn align_weave_patch_metadata(&mut self, matches: &clap::ArgMatches) {
        let patch_indices: Vec<usize> = matches
            .indices_of("patch")
            .map(Iterator::collect)
            .unwrap_or_default();
        if patch_indices.is_empty() {
            return;
        }
        let mut specs: Vec<WeaveCreatePatchSpec> = self
            .patch
            .iter()
            .map(|path| WeaveCreatePatchSpec {
                path: path.clone(),
                ..WeaveCreatePatchSpec::default()
            })
            .collect();
        let patch_position = |value_index: usize| -> usize {
            patch_indices
                .partition_point(|patch_index| *patch_index < value_index)
                .saturating_sub(1)
        };
        let bind = |specs: &mut Vec<WeaveCreatePatchSpec>,
                    id: &str,
                    count: usize,
                    assign: &mut dyn FnMut(&mut WeaveCreatePatchSpec, usize)| {
            let indices: Vec<usize> = matches
                .indices_of(id)
                .map(Iterator::collect)
                .unwrap_or_default();
            if indices.len() != count {
                return;
            }
            for (occurrence, value_index) in indices.into_iter().enumerate() {
                let position = patch_position(value_index);
                assign(&mut specs[position], occurrence);
            }
        };
        let ids = self.patch_id.clone();
        bind(&mut specs, "patch_id", ids.len(), &mut |spec, index| {
            spec.id = Some(ids[index].clone());
        });
        let versions = self.patch_version.clone();
        bind(
            &mut specs,
            "patch_version",
            versions.len(),
            &mut |spec, index| {
                spec.version = Some(versions[index].clone());
            },
        );
        let names = self.patch_name.clone();
        bind(&mut specs, "patch_name", names.len(), &mut |spec, index| {
            spec.name = Some(names[index].clone());
        });
        let descriptions = self.patch_description.clone();
        bind(
            &mut specs,
            "patch_description",
            descriptions.len(),
            &mut |spec, index| {
                spec.description = Some(descriptions[index].clone());
            },
        );
        let authors = self.patch_author.clone();
        bind(
            &mut specs,
            "patch_author",
            authors.len(),
            &mut |spec, index| {
                spec.author = Some(authors[index].clone());
            },
        );
        let labels = self.patch_label.clone();
        bind(
            &mut specs,
            "patch_label",
            labels.len(),
            &mut |spec, index| {
                spec.label = Some(labels[index].clone());
            },
        );
        let optionals = self.patch_optional.clone();
        bind(
            &mut specs,
            "patch_optional",
            optionals.len(),
            &mut |spec, index| {
                spec.optional = Some(optionals[index]);
            },
        );
        let source_urls = self.patch_source_url.clone();
        bind(
            &mut specs,
            "patch_source_url",
            source_urls.len(),
            &mut |spec, index| {
                spec.source_url = Some(source_urls[index].clone());
            },
        );
        let headers = self.patch_header.clone();
        bind(
            &mut specs,
            "patch_header",
            headers.len(),
            &mut |spec, index| {
                spec.header = Some(headers[index]);
            },
        );
        let bases = self.patch_basis.clone();
        bind(
            &mut specs,
            "patch_basis",
            bases.len(),
            &mut |spec, index| {
                spec.basis = bases[index].declared();
            },
        );
        // Checks accumulate (a patch may pin several algorithms) instead of
        // last-occurrence-wins like the scalar metadata above.
        let input_checks = self.patch_input_check.clone();
        bind(
            &mut specs,
            "patch_input_check",
            input_checks.len(),
            &mut |spec, index| {
                spec.input_checks.push(input_checks[index].clone());
            },
        );
        let output_checks = self.patch_output_check.clone();
        bind(
            &mut specs,
            "patch_output_check",
            output_checks.len(),
            &mut |spec, index| {
                spec.output_checks.push(output_checks[index].clone());
            },
        );
        self.patch_specs = specs;
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "camelCase"))]
pub struct CheatCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The ROM the cheats are for. Its header picks the cheat shard and its bytes decide each cheat's delivery"
        )
    )]
    pub input: PathBuf,
    /// Direct records for the JSON/WASM boundary. The native argv parser does
    /// not expose this internal command.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    pub records: Vec<crate::cheats::CheatRecord>,
    /// Include one serialized patch per supplied record in the JSON/WASM result.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(as = "Option<bool>", optional))]
    pub export_patches: bool,
    // Native-only argv surface. `serde(skip)` keeps the JSON/WASM wire and the
    // generated TypeScript exactly as the webapp already sees them.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "ACTION", help = "list: print the matched game's cheats")
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub action: CheatAction,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub selection: CheatSelectionArgs,
}

/// What `rom-weaver cheat` does. The JSON/WASM boundary never sets this and
/// keeps the classify behaviour the webapp calls.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(not(target_arch = "wasm32"), derive(ValueEnum))]
pub enum CheatAction {
    /// Classify `records` supplied over the JSON boundary.
    #[cfg_attr(not(target_arch = "wasm32"), value(skip))]
    #[default]
    Classify,
    /// Print the cheats the database holds for the input ROM.
    List,
}

/// Cheat-database lookup and selection flags, shared by `cheat`, `patch apply`,
/// and `patch create`.
#[derive(Clone, Debug, Default)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
pub struct CheatSelectionArgs {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "cheat",
            value_name = "ID_OR_DESCRIPTION",
            action = ArgAction::Append,
            help_heading = "Cheats",
            help = "Database cheat to use, by record ID or exact description. Repeat for each cheat"
        )
    )]
    pub cheats: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "cheat-database",
            value_name = "DIR",
            help_heading = "Cheats",
            help = "Directory holding the cheat shards and optional manifest.json. Defaults to $ROM_WEAVER_CHEAT_DATABASE, then matching shards in per-user and packaged data trees"
        )
    )]
    pub cheat_database: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "cheat-system",
            value_name = "SYS",
            value_parser = cheat_system_parser,
            help_heading = "Cheats",
            help = "Console the cheats are for (nes, snes, genesis, 32x, sms, gamegear, sg1000, gameboy, gameboy-color, gba, psx), when the ROM header does not say"
        )
    )]
    pub cheat_system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "game",
            value_name = "ID",
            help_heading = "Cheats",
            help = "Use this database game ID instead of matching the ROM by checksum or title"
        )
    )]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "allow-cheat-conflicts",
            help_heading = "Cheats",
            help = "Let a later cheat overwrite an earlier one at the same offset instead of failing"
        )
    )]
    pub allow_cheat_conflicts: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PpfUndoCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The already-patched ROM to undo. May be an archive"
        )
    )]
    pub rom: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch",
            value_name = "PPF",
            help = "The PPF3 patch that was applied. Must carry undo data; may be an archive"
        )
    )]
    pub patch: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the restored ROM"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GLOB",
            help = "Disc track to restore, by exact name or glob. Required for a disc with multiple tracks"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub target: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long,
            help = "Pick the ROM archive payload by name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Pick the PPF archive payload by name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub patch_select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Treat the ROM and patch as raw files instead of extracting archives"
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
            long = "compress-format",
            ignore_case = true,
            value_parser = CreateFormatValueParser,
            visible_alias = "format",
            help_heading = "Basic",
            help = "Format to compress the restored ROM into [default: from the --output extension]",
            long_help = "\
Format to compress the restored ROM into, such as zip, 7z, chd, rvz, or z3ds.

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
            visible_alias = "codec",
            action = ArgAction::Append,
            value_delimiter = ',',
            ignore_case = true,
            value_parser = CodecValueParser,
            help_heading = "Basic",
            help = CODEC_HELP,
            long_help = "\
Compression method for the restored ROM, written as codec or codec:level.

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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct Msu1Command {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "PATH",
            required = true,
            help = "Pass an MSU-1 folder, ZIP, .msu1 archive or .msu and .pcm files. Repeat for each file"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "ROM",
            help = "The ROM the pack follows. The pack takes its name without the extension and goes in its folder"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "NAME",
            help = "The name the pack takes, such as `Game (Hack)` for `Game (Hack).sfc`. Defaults to the --rom name"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "DIR",
            help = "The folder to copy the renamed pack into. Defaults to the --rom folder, else the pack's"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Replace files that already have the new names (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct LplCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "FILE",
            required = true,
            help = "A game file to list: a ROM such as a .sfc, or an archive that holds one ROM. Repeat for each game"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "FILE",
            help = "The .lpl playlist to write. RetroArch names the playlist after the file, such as `Nintendo - Super Nintendo Entertainment System.lpl`"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "NAME",
            help = "The RetroArch database the games belong to, such as `Nintendo - Super Nintendo Entertainment System`. Defaults to the --output file name"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub db_name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "DIR",
            help = "The folder that holds the games on the device that runs RetroArch, such as `/storage/roms/snes`. Each entry is DIR and the file name. Defaults to each file's full path on this computer"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub path_prefix: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "List files Identify cannot name under their file names, without the extension (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub allow_unidentified: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'd',
            long = "database",
            value_name = "PACK",
            help = IDENTIFY_DATABASE_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub database: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "system", value_name = "SYSTEM", help = IDENTIFY_SYSTEM_HELP)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = IDENTIFY_DATABASE_DIR_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PlaylistCommand {
    /// Browser inputs MUST map original logical paths to their staged paths explicitly.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub staged_paths: BTreeMap<PathBuf, PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "DISC",
            required = true,
            help = "A disc file of the game (.cue, .gdi, .chd, .iso, .pbp, ...). Repeat for each disc"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write: a .m3u playlist, a .zip holding the playlist and its discs, or a folder to copy them into. Defaults to `<game>.m3u` beside the first disc"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME",
            help = "The game's name, for the playlist, its folder, and renamed discs. Defaults to the .zip name, else the first disc's name without its disc number"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_enum,
            default_value = "flat",
            help = "How a .zip or folder output arranges the playlist and discs"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub layout: PlaylistLayout,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Name the discs `<game> (Disc N)` in playlist order, with track files, sheets, and a LibCrypt .sbi to match. Needs a .zip or folder output"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub rename: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Compress each GameCube or Wii disc to RVZ and each other disc to CHD, as `compress` writes them with its defaults. A .chd or .rvz disc is copied as it is. Needs a .zip or folder output"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub compress: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "CODEC",
            help = "Compression of a .zip output: store, deflate, or zstd. Defaults to deflate"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub codec: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "List the discs in the order given instead of ordering them by disc number"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_sort: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Write each disc as its bare file name, for a playlist saved in the same folder as the discs"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub flat: bool,
    /// Plan renaming the discs `<game> (Disc N)` where they are, for the browser to carry out.
    /// Only a dry run accepts it.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub rename_in_place: bool,
    /// `--compress` compresses each disc with this many threads, default `auto`.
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveListGamesCommand {}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveCreateCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Game to generate or use with a template"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SAVE",
            help = "Existing save to copy before setting fields"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub template: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "FIELD=VALUE",
            help = "Save property to set in the new file"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub assignments: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(short, long, value_name = "PATH", help = "Where to write the new save")
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(short = 'n', long, help = "Check the new save without writing it")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dry_run: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help = "Replace an existing output file")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

/// `identify` subcommands. Today only `database`; a plain `identify --input`
/// run has no subcommand.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum IdentifySubcommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(subcommand, about = "Manage the installed identify database packs")
    )]
    Database(IdentifyDatabaseCommands),
}

/// `identify database` subcommands (native only; the browser build reports
/// them as unsupported).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum IdentifyDatabaseCommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "List every catalog platform, its source, and whether its pack is installed"
        )
    )]
    List(Box<IdentifyDatabaseDirCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "List the installed pack files: slug, format, size, and sha256")
    )]
    Status(Box<IdentifyDatabaseDirCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Print the identify database directory")
    )]
    Path(Box<IdentifyDatabaseDirCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Remove one system's installed pack")
    )]
    Remove(Box<IdentifyDatabaseSystemCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            name = "import-redump",
            about = "Build identify packs from local Redump DAT ZIP files"
        )
    )]
    ImportRedump(Box<IdentifyDatabaseImportCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Install the full identify database for this rom-weaver version")
    )]
    InstallAll(Box<IdentifyDatabaseDirCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Download and install one optional identify pack group")
    )]
    InstallGroup(Box<IdentifyDatabaseGroupCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Download and install one Redump system pack (or --all)")
    )]
    Install(Box<IdentifyDatabaseInstallCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Download and update installed Redump system packs")
    )]
    Update(Box<IdentifyDatabaseUpdateCommand>),
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SetupCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Install into this directory instead of the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "ARCHIVE",
            help = "Local rom-weaver-identify-data.tar.br; omit to download the archive for this version"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Download the database again even when it is already installed"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseDirCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseSystemCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SYSTEM", help = "Canonical platform name or alias")
    )]
    pub system: String,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseImportCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "ZIP", help = "Local Redump DAT ZIP file to import")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseInstallCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SYSTEM", help = "Canonical platform name or alias")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            conflicts_with = "system",
            help = "Install every platform in the dump"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub all: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "ZIP",
            help = "Local Redump DAT ZIP file; omit to download from Redump"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseGroupCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "GROUP", help = "Optional identify pack group to install")
    )]
    pub group: String,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "ARCHIVE",
            help = "Local group archive; omit to download the archive for this version"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseUpdateCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SYSTEM",
            help = "Canonical platform name or alias; omit to update every installed pack"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "ZIP",
            help = "Local Redump DAT ZIP file; omit to download from Redump"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveIdentifyCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveInspectCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Report the game's own save bytes (hex) as raw_save, without any wrapper or other devices"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub raw_save: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveGetCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "FIELD", help = "Field id to read, such as trainer.money")
    )]
    pub field: String,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveSetCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "FIELD=VALUE",
            required = true,
            num_args = 1..,
            help = "Field assignments to apply, such as trainer.money=999999"
        )
    )]
    pub assignments: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the edited save"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'n',
            long,
            help = "Validate and preview every change without writing a file"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dry_run: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help = "Overwrite an explicit output path if it already exists")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveExportSchemaCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SAVE",
            required = true,
            help = "Save file to validate and read the field schema from"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub input: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
}

/// Reads the internal header of a ROM without changing it.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RomInfoCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The ROM to read. May be an archive"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long,
            help = "Pick the ROM archive payload by name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Treat the input as a raw file instead of extracting an archive"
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

/// Removes a copier or format header, giving the same bytes as `patch apply --output-header strip`.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct HeaderRemoveCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The headered ROM. May be an archive"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the headerless ROM"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long,
            help = "Pick the ROM archive payload by name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Treat the input as a raw file instead of extracting an archive"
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

/// Puts a header back on a headerless ROM.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct HeaderAddCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The headerless ROM. May be an archive"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the headered ROM"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "ROM",
            conflicts_with = "blank",
            required_unless_present = "blank",
            help = "Copy the header from this headered ROM, as `patch apply --output-header keep` puts it back"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_enum,
            value_name = "SYSTEM",
            help = "Write a blank 512-byte copier header instead: snes or pce"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub blank: Option<BlankCopierHeader>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long,
            help = "Pick the ROM archive payload by name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Treat the input as a raw file instead of extracting an archive"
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

/// Rewrites an N64 ROM in another byte order.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct N64ByteOrderCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The N64 ROM (.z64, .v64 or .n64). May be an archive"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the converted ROM"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_enum,
            value_name = "ORDER",
            help = "Byte order to write: z64 (big-endian), v64 (byte-swapped) or n64 (little-endian)"
        )
    )]
    pub to: N64ByteOrderTarget,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long,
            help = "Pick the ROM archive payload by name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Treat the input as a raw file instead of extracting an archive"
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

/// Recomputes a ROM's internal checksum, giving the same bytes as `patch apply --repair-checksum`.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RepairChecksumCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The ROM to repair. May be an archive"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the repaired ROM"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long,
            help = "Pick the ROM archive payload by name, folder, or glob (repeatable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Treat the input as a raw file instead of extracting an archive"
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite the output if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}
