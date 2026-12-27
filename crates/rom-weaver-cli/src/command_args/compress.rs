use super::*;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct CompressCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            required = true,
            value_name = "INPUT",
            help = "File or folder to put in the archive; repeat for each one. For a disc image, pass the .cue or .gdi alone and its tracks come along"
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
            help = "Where to write the result; its extension sets the format"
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
        arg(long = "parent", value_name = "CHD", help = CHD_PARENT_CREATE_HELP)
    )]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub parent: Option<PathBuf>,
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

const fn default_max_compression_level() -> CompressionLevelProfile {
    CompressionLevelProfile::Max
}
