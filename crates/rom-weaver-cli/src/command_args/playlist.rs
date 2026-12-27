use super::*;

/// The flags that only a `.lpl` playlist takes.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(
    not(target_arch = "wasm32"),
    command(next_help_heading = "RetroArch .lpl options")
)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct LplOptions {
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
            help = "Overwrite the output file if it already exists (without this, the command stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub lpl: LplOptions,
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

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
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
            help = "A disc file of the game (.cue, .gdi, .chd, .iso, .pbp, ...), or with a .lpl --output, a game file such as a ROM or an archive that holds one ROM. Repeat for each"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write: a .m3u playlist, a .zip holding the playlist and its discs, a folder to put them in (see --mode), or a .lpl RetroArch playlist of games. Defaults to `<game>.m3u` beside the first disc"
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
            help = "How a .zip or folder output arranges the playlist and discs. Defaults to flat"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub layout: Option<PlaylistLayout>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_enum,
            help = "Copy, move, or hard link the discs. A folder --output copies by default; renaming in place moves. A .zip --output and --compress only copy, so --mode move or hardlink is an error with them. A .m3u output takes it only with --rename"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub mode: Option<TransferMode>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Name the discs `<game> (Disc N)`, with track files, sheets, and a LibCrypt .sbi to match. Each keeps the disc number in its name; others take the lowest free numbers. The playlist follows the numbers unless --no-sort is given. Without a .zip or folder output, renames the discs where they are"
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Overwrite files that already exist (without this, the command stops instead). An original disc file is never overwritten by a copy"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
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
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub lpl: LplOptions,
    /// The command was spelled `tools lpl`, so it writes a `.lpl` playlist and nothing else.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub from_tools_lpl: bool,
}

impl From<LplCommand> for PlaylistCommand {
    fn from(command: LplCommand) -> Self {
        Self {
            input: command.input,
            output: Some(command.output),
            force: command.force,
            lpl: command.lpl,
            threads: command.threads,
            from_tools_lpl: true,
            ..Self::default()
        }
    }
}
