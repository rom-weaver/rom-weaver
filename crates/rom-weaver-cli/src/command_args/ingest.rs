use super::*;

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
            help = "RWFP1 identify pack, raw or Brotli, for ROM titles (repeatable; built-in data by default)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub database: Vec<PathBuf>,
    /// ROM hack link data that the browser stages; the native CLI finds its installed copy.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "hack-links", value_name = "JSON", hide = true)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub hack_links: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            value_name = "GLOB",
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
            short = 'a',
            long = "checksum",
            visible_alias = "algo",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            value_parser = ingest_checksum_algorithm_parser(),
            help = "Which checksums to compute for each ROM found (repeatable, comma-separable) [default: crc32,md5,sha1]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum: Vec<String>,
    /// Native-only: the browser stages every ingest in a directory it owns.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Unpack into an output directory that already holds files, replacing any with the same names (without this, the command stops instead)"
        )
    )]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub force: bool,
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
