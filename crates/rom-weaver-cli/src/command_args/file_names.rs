use super::*;
use rom_weaver_core::FileNameRule;

// The `--replace-char` option of the commands that name files. The browser cleans names itself, so
// it is not part of the TypeScript types. Plain comment on purpose: a `///` doc would set clap about
// text on the flattening command.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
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
    pub replace_char: Option<char>,
}

impl FileNameArgs {
    pub fn rule(self) -> FileNameRule {
        self.replace_char
            .and_then(FileNameRule::with_replacement)
            .unwrap_or_default()
    }
}
