use super::*;

/// Systems `--cheat-system` names. `sg1000` and `psx` decode code snapshots but
/// have no cheat database shard; a command that needs the database reports that
/// at run time, so a weave with code snapshots still applies.
#[cfg(not(target_arch = "wasm32"))]
const CHEAT_SYSTEMS: &str =
    "nes, snes, genesis, 32x, sms, gamegear, sg1000, gameboy, gameboy-color, gba, psx";

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn cheat_system_parser(value: &str) -> std::result::Result<String, String> {
    match crate::cheats::CheatSystem::parse(value) {
        Some(_) => Ok(value.to_string()),
        None => Err(format!("unknown system; expected one of: {CHEAT_SYSTEMS}")),
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "camelCase"))]
pub struct CheatCommand {
    /// The native CLI fills this from its subcommand.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    pub input: PathBuf,
    /// Direct records for the JSON/WASM boundary. The native argv parser does
    /// not expose this internal command.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    pub records: Vec<crate::cheats::CheatRecord>,
    /// Include one serialized patch per supplied record in the JSON/WASM result.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(as = "Option<bool>", optional))]
    pub export_patches: bool,
    // Native-only argv surface. `serde(skip)` keeps the JSON/WASM wire and the
    // generated TypeScript exactly as the webapp already sees them.
    #[cfg_attr(not(target_arch = "wasm32"), command(subcommand))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub subcommand: Option<CheatSubcommand>,
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub action: CheatAction,
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub selection: CheatSelectionArgs,
}

/// The `rom-weaver cheat` subcommands.
#[derive(Clone, Debug)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
pub enum CheatSubcommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Print the cheats the database holds for the input ROM")
    )]
    List(CheatListArgs),
}

#[derive(Clone, Debug)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
pub struct CheatListArgs {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "ROM",
            help = "The ROM the cheats are for. Its header picks the system, and its bytes decide which cheats can be baked in"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    pub selection: CheatSelectionArgs,
}

/// Words the shared cheat flags for `cheat list`: `--cheat` narrows the list, and
/// `--allow-cheat-conflicts` stays accepted for old scripts but does nothing, so it is hidden.
#[cfg(not(target_arch = "wasm32"))]
pub fn decorate_cheat_list(command: clap::Command) -> clap::Command {
    command
        .mut_arg("cheats", |arg| {
            arg.help("List only this cheat, by record ID or exact description. Repeat for each cheat [default: every cheat of the game]")
        })
        .mut_arg("allow_cheat_conflicts", |arg| {
            arg.hide(true)
                .help("Accepted for compatibility; listing writes nothing, so nothing can conflict")
        })
}

/// What `rom-weaver cheat` does. The JSON/WASM boundary never sets this and
/// keeps the classify behaviour the webapp calls.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CheatAction {
    /// Classify `records` supplied over the JSON boundary.
    #[default]
    Classify,
    /// Print the cheats the database holds for the input ROM.
    List,
}

/// Cheat-database lookup and selection flags, shared by `cheat`, `patch apply`,
/// and `patch create`.
#[derive(Clone, Debug, Default)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
pub struct CheatSelectionArgs {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "cheat",
            value_name = "ID_OR_DESCRIPTION",
            action = ArgAction::Append,
            help_heading = "Cheats",
            help = "Database cheat to use, by record ID or exact description. Repeat for each cheat"
        )
    )]
    pub cheats: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "cheat-database",
            value_name = "DIR",
            help_heading = "Cheats",
            help = "Directory holding the cheat shards and optional manifest.json. Defaults to $ROM_WEAVER_CHEAT_DATABASE, then the cheat data that `setup` or the rom-weaver package installed"
        )
    )]
    pub cheat_database: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "cheat-system",
            value_name = "SYSTEM",
            value_parser = cheat_system_parser,
            help_heading = "Cheats",
            help = "Console the cheats are for (nes, snes, genesis, 32x, sms, gamegear, sg1000, gameboy, gameboy-color, gba, psx), when the ROM header does not say. sg1000 and psx have codes but no cheat database"
        )
    )]
    pub cheat_system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "game",
            value_name = "ID",
            help_heading = "Cheats",
            help = "Use this database game ID instead of matching the ROM by checksum or title"
        )
    )]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "allow-cheat-conflicts",
            help_heading = "Cheats",
            help = "Let a later cheat overwrite an earlier one at the same offset instead of failing"
        )
    )]
    pub allow_cheat_conflicts: bool,
}

pub(super) fn default_code_kind() -> String {
    // Infer the code scheme (Game Genie vs Pro Action Replay/GameShark) from the
    // code's shape unless the caller pins it explicitly.
    "auto".to_string()
}
