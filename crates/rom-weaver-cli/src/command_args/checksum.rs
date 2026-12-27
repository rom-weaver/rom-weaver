use super::*;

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
            value_name = "GLOB",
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
            help = "How many bytes to hash from --start, in decimal or 0x hexadecimal [default: the rest of the file]"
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
            value_parser = crate::expect_tokens::validate_checksum_token,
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

filter_accessors!(ChecksumCommand);

fn default_checksum_algorithms() -> Vec<String> {
    ["crc32", "md5", "sha1"]
        .into_iter()
        .map(String::from)
        .collect()
}
