use super::*;

/// How `rename` and `playlist` put a file at its new name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(clap::ValueEnum))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "lowercase"))]
pub enum TransferMode {
    /// Rename the original.
    Move,
    /// Leave the original and write a copy.
    Copy,
    /// Leave the original and give it a second name.
    Hardlink,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
pub struct RenameCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "PATH",
            required = true,
            help = "A disc file of the game, or an MSU-1 folder, ZIP, .msu1 archive, .msu or .pcm file. Repeat for each"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "ROM",
            help = "Name the files after this ROM, without its extension"
        )
    )]
    #[serde(default)]
    pub rom: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "NAME",
            help = "The new name. Discs become `<NAME> (Disc N)`, keeping the disc number in each file name [default: the --rom name]"
        )
    )]
    #[serde(default)]
    pub name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "DIR",
            help = "The folder the renamed files go in [default: each file's own folder]"
        )
    )]
    #[serde(default)]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_enum,
            help = "Move the originals, copy them, or hard link them. A ZIP or .msu1 input needs copy [default: move]"
        )
    )]
    #[serde(default)]
    pub mode: Option<TransferMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help = "Also write `<NAME>.m3u` listing the renamed discs")
    )]
    #[serde(default)]
    pub playlist: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Replace files that already have the new names (without this, the command stops instead). A file with the disc's current name that its sheet does not list is never replaced by a track"
        )
    )]
    #[serde(default)]
    pub force: bool,
}
