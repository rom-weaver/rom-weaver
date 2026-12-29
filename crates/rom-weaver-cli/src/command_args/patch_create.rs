use super::*;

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
            value_name = "PATH",
            help = "The changed ROM. Leave out when using --patch, --code, or --cheat, which produce the changed ROM for you"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub modified: Option<PathBuf>,
    /// Native-only: `serde(skip)` keeps the wasm wire and the generated
    /// TypeScript unchanged; the webapp applies and creates in two steps.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "patch",
            value_name = "PATCH",
            action = ArgAction::Append,
            help = "Convert this patch to the output format instead of comparing a second ROM. Repeat to merge several, in order; cannot be used with --modified, --code, or --cheat",
            long_help = "\
Convert this patch to the output format instead of comparing a second ROM:

  --original game.sfc --patch hack.ips --output hack.bps

--original must be the ROM the patch was made for. rom-weaver applies the patch
to a temporary copy, then compares the copy with --original. The new patch fits
the --original file as you supplied it, header and N64 byte order included.

Repeat it to merge several patches into one. They run in the order given, each
on the result of the last. Cannot be used with --modified, --code, or --cheat."
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub patches: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'f',
            long,
            value_name = "FORMAT",
            help = "Patch format, such as bps, ips, or xdelta [default: from the --output extension]",
            long_help = "\
Patch format, such as bps, ips, or xdelta.

Normally you do not need this: the format comes from the --output extension, so
`--output hack.bps` writes a BPS patch. Pass it when the output name has no
recognizable patch extension.

Common alternate spellings are accepted, so `xdelta3` works as well as `xdelta`
and `bsdiff` as well as `bdf`. Run `rom-weaver formats` for every format, and
`rom-weaver formats NAME` for its other spellings."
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
            required_unless_present = "plan",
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
            help = "Write the patch even when the format's own consistency checks fail, and leave its checksums out. Also applies a --patch whose checksums do not match"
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
            value_parser = crate::expect_tokens::validate_checksum_token,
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
            value_name = "CODE",
            help_heading = "Cheats",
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
            value_name = "SYSTEM",
            help_heading = "Cheats",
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
            value_name = "KIND",
            help_heading = "Cheats",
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
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub threading: ThreadArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-system",
            value_name = "SYSTEM",
            help_heading = "Format-specific options",
            help = "SOLID patches only: console the ROM is for"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-game",
            value_name = "NAME",
            help_heading = "Format-specific options",
            help = "SOLID patches only: name of the game"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-hack",
            value_name = "NAME",
            help_heading = "Format-specific options",
            help = "SOLID patches only: name of the hack"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub solid_hack: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "solid-version",
            value_name = "VERSION",
            help_heading = "Format-specific options",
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
            value_name = "NAME",
            help_heading = "Format-specific options",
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
            value_name = "CONTACT",
            help_heading = "Format-specific options",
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
            value_name = "TEXT",
            help_heading = "Format-specific options",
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
            help_heading = "Format-specific options",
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
            help_heading = "Format-specific options",
            help = "PPF patches only: store the original bytes in each record so `patch undo` can revert the patch"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub ppf_undo: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "xdelta-secondary",
            help_heading = "Format-specific options",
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

#[cfg(not(target_arch = "wasm32"))]
impl PatchCreateCommand {
    /// A `patch create` command that rewrites `patch` in the format of `output`.
    /// Every other option keeps its default.
    pub(crate) fn from_patch(original: PathBuf, patch: PathBuf, output: PathBuf) -> Self {
        Self {
            original,
            modified: None,
            patches: vec![patch],
            format: None,
            output: Some(output),
            plan: false,
            ignore_checksum_validation: false,
            checksum_name: false,
            assume_in: Vec::new(),
            codes: Vec::new(),
            code_system: None,
            code_kind: default_code_kind(),
            cheat_selection: CheatSelectionArgs::default(),
            threading: ThreadArgs::default(),
            solid_system: None,
            solid_game: None,
            solid_hack: None,
            solid_version: None,
            solid_author: None,
            solid_contact: None,
            solid_comment: None,
            solid_extended: false,
            ppf_undo: false,
            xdelta_secondary: default_xdelta_secondary(),
            force: false,
        }
    }
}

fn default_xdelta_secondary() -> String {
    // No in-patch secondary compression by default (this also matches xdelta3, which only compresses
    // when you pass `-S`). The patch's literal sections are frequently already-compressed disc assets
    // where LZMA burns tens of seconds for a few percent, and the patch is typically re-compressed
    // downstream anyway. Callers wanting a self-contained compressed patch can pass `lzma`.
    XdeltaSecondaryMode::None.to_string()
}
