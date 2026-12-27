use super::*;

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
            value_name = "PATH",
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
            // `rom` is the default and `patch` always fails, so this only serves older scripts.
            hide = true,
            help = "Filter archive members by kind; patch-only filters are not supported"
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

const fn default_true() -> bool {
    true
}

/// `trim` filters to ROM-looking files by default; its siblings default to no
/// filter at all.
fn default_rom_filter_kinds() -> Vec<FilterKind> {
    vec![FilterKind::Rom]
}
