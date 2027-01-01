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

impl TransferMode {
    /// Without `--mode`, copy when `has_output_folder` is true; otherwise move.
    pub(crate) fn default_for(has_output_folder: bool) -> Self {
        if has_output_folder {
            Self::Copy
        } else {
            Self::Move
        }
    }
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
            help = "The folder to copy the renamed files into; --mode move moves them [default: each file's own folder, where they are renamed]"
        )
    )]
    #[serde(default)]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_enum,
            help = "Move the originals, copy them, or hard link them. A ZIP or .msu1 input can only be copied [default: copy with --output, else move]"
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
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    pub file_names: FileNameArgs,
}
