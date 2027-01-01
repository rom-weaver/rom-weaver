use super::*;
use rom_weaver_core::FileNameRule;

// The `--replace-char` and `--keep-names` options of the commands that name files. Plain comment on purpose: a `///` doc
// would set clap about text on the flattening command.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct FileNameArgs {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            value_name = "CHAR",
            value_parser = parse_replace_char,
            help = REPLACE_CHAR_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub replace_char: Option<char>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, conflicts_with = "replace_char", help = KEEP_NAMES_HELP)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub keep_names: bool,
}

impl FileNameArgs {
    pub fn rule(self) -> FileNameRule {
        if self.keep_names {
            return FileNameRule::keeping_names();
        }
        self.replace_char
            .and_then(FileNameRule::with_replacement)
            .unwrap_or_default()
    }
}
