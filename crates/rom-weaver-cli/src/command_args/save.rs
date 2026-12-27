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
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the new save. Required unless --dry-run is used"
        )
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
            help = "Where to write the edited save. Defaults to a new file beside the input, such as game-edited.sav"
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct SaveConvertCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SAVE",
            required = true,
            help = "Save file to convert. For a Nintendo 64 format, list every separate save of the game"
        )
    )]
    pub input: Vec<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'f',
            long,
            value_name = "FORMAT",
            value_parser = save_layout_parser(),
            help = "Layout to write"
        )
    )]
    pub format: SaveLayout,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SYSTEM",
            value_parser = save_system_parser(),
            required_if_eq("format", "retroarch"),
            help = "System whose RetroArch core reads the save; the retroarch format needs it"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub system: Option<SaveSystem>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short,
            long,
            value_name = "PATH",
            help = "Where to write the converted save; a folder for n64-files, or when a memory card holds several saves. Defaults to a new file beside the input"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub output: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "SIZE",
            value_parser = parse_save_size,
            help = "Pad or trim the raw save to this size, in bytes or as 32K or 1M"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub size: Option<u32>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "HEX",
            value_parser = parse_fill_byte,
            requires = "size",
            help = "Byte to pad with [default: ff]"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub fill: Option<u8>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            requires = "size",
            help = "Let --size cut bytes that hold data, such as a real-time clock footer"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub truncate: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Reverse each 32-bit word of Nintendo 64 SRAM and FlashRAM, to move between Mupen64Plus or Project64 and a flashcart"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub swap_words: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Write one 32 KiB file per Controller Pak instead of the 128 KiB Mupen64Plus file"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub split_paks: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "FILE",
            help = "Existing file in the target layout; its header, its other Nintendo 64 devices, or its other PlayStation 2 saves are kept"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub template: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "ROM",
            conflicts_with = "template",
            help = "ROM the save belongs to; a new .sps needs the Game Boy Advance ROM, and a Genesis ROM settles the byte layout"
        )
    )]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub rom: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help = "Replace existing output files")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
}
