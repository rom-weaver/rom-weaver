use super::*;

// Archive-selection flags shared by `probe` and `identify`: which archive
// member to use and how to filter members. Flattened into both commands so
// the CLI flags and the wasm JSON shape stay identical. Plain comment on
// purpose: a `///` doc would set clap about text on the flattening command.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct ArchiveSelectionArgs {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            value_name = "GLOB",
            help = SELECT_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "filter",
            value_enum,
            value_delimiter = ',',
            help = FILTER_HELP
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub filter: Vec<FilterKind>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long, help = "Do not look inside archives; identify the file itself")
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_extract: bool,
    #[cfg_attr(not(target_arch = "wasm32"), arg(long, help = NO_IGNORE_HELP))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
}

filter_accessors!(ArchiveSelectionArgs);
