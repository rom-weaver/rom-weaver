use super::*;

#[derive(Clone, Debug, Serialize, Deserialize, Args)]
pub struct ConvertCommand {
    #[arg(
        short = 'i',
        long = "input",
        value_name = "INPUT",
        help = "File to convert. For a disc image, pass the .cue or .gdi alone and its tracks come along"
    )]
    pub input: PathBuf,
    #[arg(
        short = 'o',
        long,
        value_name = "PATH",
        help = "Where to write the result; its extension sets the format"
    )]
    pub output: PathBuf,
    #[arg(
        long,
        value_name = "ROM",
        help = "The ROM a patch was made for. Needed to convert a patch to another patch format",
        long_help = "\
The ROM a patch was made for. Needed to convert a patch to another patch format:

  rom-weaver convert hack.ips --original game.sfc --output hack.bps

The new patch fits this file as you supplied it, header and N64 byte order
included. To merge several patches into one, use `patch create --patch`."
    )]
    #[serde(default)]
    pub original: Option<PathBuf>,
    #[arg(
        short = 'f',
        long,
        value_name = "FORMAT",
        help = "Output format, such as chd, zip, iso, or cci [default: from the --output extension]",
        long_help = CONVERT_FORMAT_LONG_HELP
    )]
    #[serde(default)]
    pub format: Option<String>,
    #[arg(
        short = 's',
        long = "select",
        value_name = "GLOB",
        help = "Convert only this file from an archive, by exact name, folder, or glob (repeatable)"
    )]
    #[serde(default)]
    pub select: Vec<String>,
    #[arg(long, help = NO_IGNORE_HELP)]
    #[serde(default)]
    pub no_ignore: bool,
    #[arg(
        long,
        help = "Write a CD as a CUE plus one Redump-style `<name> (Track N).bin` per track, rather than one merged BIN. Applies to CHD input"
    )]
    #[serde(default)]
    pub split_bin: bool,
    #[arg(long = "parent", value_name = "CHD", help = CHD_PARENT_READ_HELP)]
    #[serde(default)]
    pub parent: Option<PathBuf>,
    #[arg(
        long,
        action = ArgAction::Append,
        value_delimiter = ',',
        ignore_case = true,
        value_parser = CodecValueParser,
        help = CODEC_HELP,
        long_help = CODEC_LONG_HELP
    )]
    #[serde(default)]
    pub codec: Vec<String>,
    #[arg(
        long,
        value_enum,
        help = "How hard to compress: min, very-low, low, medium, high, very-high, or max [default: max]"
    )]
    #[serde(default)]
    pub level: Option<CompressionLevelProfile>,
    #[arg(
        long = "rvz-block-size",
        value_name = "BYTES",
        help = "RVZ block size in bytes (power of two, 32768 to 1073741824 (1 GiB)) [default: 131072]"
    )]
    #[serde(default)]
    pub rvz_block_size: Option<u32>,
    #[arg(
        long = "force",
        help = "Overwrite the output if it already exists (without this, the command stops instead)"
    )]
    #[serde(default)]
    pub force: bool,
    #[arg(
        short = 'j',
        long,
        default_value = "auto",
        value_name = "auto|N",
        help = THREADS_HELP
    )]
    #[serde(default)]
    pub threads: ThreadBudget,
}
