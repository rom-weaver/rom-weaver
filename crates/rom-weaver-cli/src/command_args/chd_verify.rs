use super::*;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct ChdVerifyCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "CHD",
            help = "The CHD to check"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "parent", value_name = "CHD", help = CHD_PARENT_READ_HELP)
    )]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub parent: Option<PathBuf>,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub threading: ThreadArgs,
}
