use super::*;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveListGamesCommand {}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveCreateCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Game to generate or use with a template"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SAVE",
            help = "Existing save to copy before setting fields"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub template: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "FIELD=VALUE",
            help = "Save property to set in the new file"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub assignments: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(short, long, value_name = "PATH", help = "Where to write the new save")
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(short = 'n', long, help = "Check the new save without writing it")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dry_run: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help = "Replace an existing output file")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveIdentifyCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveInspectCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Report the game's own save bytes (hex) as raw_save, without any wrapper or other devices"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub raw_save: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveGetCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "FIELD", help = "Field id to read, such as trainer.money")
    )]
    pub field: String,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveSetCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SAVE", help = "Save file to read")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "FIELD=VALUE",
            required = true,
            num_args = 1..,
            help = "Field assignments to apply, such as trainer.money=999999"
        )
    )]
    pub assignments: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the edited save"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'n',
            long,
            help = "Validate and preview every change without writing a file"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dry_run: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help = "Overwrite an explicit output path if it already exists")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveExportSchemaCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SAVE",
            required = true,
            help = "Save file to validate and read the field schema from"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub input: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "GAME_ID",
            help = "Force a game id instead of detecting one; GAME_ID@DIRECTORY picks one PS2 card directory"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SHA1",
            help = "SHA-1 of the matching ROM, used to pick a game"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom_sha1: Option<String>,
}
