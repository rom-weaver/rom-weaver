use super::*;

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
            help = "List per-track BIN files for a CD-format CHD or a PBP"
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "disc-id",
            hide = true,
            help = "Report an ID for a CD or GameCube disc that is the same in every container"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub disc_id: bool,
    /// Read a cartridge ROM's internal header into `details.rom_info`. The command line always
    /// does. It is opt-in elsewhere, because checking the header's checksum reads the whole ROM.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip = true))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub rom_info: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "parent", value_name = "CHD", help = CHD_PARENT_READ_HELP)
    )]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub parent: Option<PathBuf>,
}
