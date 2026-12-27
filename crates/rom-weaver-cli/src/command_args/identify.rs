use super::*;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(
    not(target_arch = "wasm32"),
    command(group(
        clap::ArgGroup::new("name_scope")
            .args(["database", "system", "title_index"])
            .multiple(true)
    ))
)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "ROM to identify. Use - to read from stdin"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub input: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "hash",
            value_name = "HEX",
            conflicts_with = "input",
            help = "Identify by a checksum instead of a file; accepts crc32/md5/sha1/sha256 hex (repeatable, one per algorithm)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub hash: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "size",
            value_name = "BYTES",
            help = "Exact byte size to pair with --hash, narrowing the lookup to records of that size"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub size: Option<u64>,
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
    /// ROM hack link data that the browser stages; the native CLI finds its installed copy.
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "hack-links", value_name = "JSON", hide = true)
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub hack_links: Option<PathBuf>,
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
            long = "name",
            value_name = "QUERY",
            requires = "name_scope",
            conflicts_with_all = ["input", "hash"],
            help = "Search the database for games whose name matches QUERY, instead of identifying a file or checksum"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub name: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "title-index",
            value_name = "JSON",
            conflicts_with_all = ["database", "system", "size"],
            help = "Search a cross-platform title index with --name instead of database packs"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub title_index: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "limit",
            value_name = "N",
            help = "Maximum number of matches --name returns [default: 50]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub limit: Option<u32>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Assert that identify performs no network access (it never does natively; this flag records the guarantee)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub offline: bool,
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
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "exhaustive-database-search",
            help = "Search every installed pack instead of only the packs the detected platform routes to"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub exhaustive_database_search: bool,
    #[cfg_attr(not(target_arch = "wasm32"), command(subcommand))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub subcommand: Option<IdentifySubcommands>,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub selection: ArchiveSelectionArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Skip extra checksums for trimmed and untrimmed ROM forms"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_trim_fix: bool,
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

/// `identify` subcommands. Today only `database`; a plain `identify --input`
/// run has no subcommand.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum IdentifySubcommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            subcommand,
            hide = true,
            about = "Manage the installed identify database packs"
        )
    )]
    Database(IdentifyDatabaseCommands),
}

/// `database` subcommands (native only; the browser build reports
/// them as unsupported).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case", tag = "type", content = "args")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "kebab-case", tag = "type", content = "args")
)]
pub enum IdentifyDatabaseCommands {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "List every catalog platform, its source, and whether its pack is installed"
        )
    )]
    List(Box<IdentifyDatabaseDirCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "List the installed pack files: slug, format, size, and sha256")
    )]
    Status(Box<IdentifyDatabaseDirCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Print the identify database directory")
    )]
    Path(Box<IdentifyDatabaseDirCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Remove one system's installed pack")
    )]
    Remove(Box<IdentifyDatabaseSystemCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            name = "import-redump",
            about = "Build identify packs from local Redump DAT ZIP files"
        )
    )]
    ImportRedump(Box<IdentifyDatabaseImportCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(
            about = "Install the full identify database for this rom-weaver version, as `setup` does"
        )
    )]
    InstallAll(Box<SetupCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Download and install one optional identify pack group")
    )]
    InstallGroup(Box<IdentifyDatabaseGroupCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Download and install one Redump system pack (or --all)")
    )]
    Install(Box<IdentifyDatabaseInstallCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Download and update installed Redump system packs")
    )]
    Update(Box<IdentifyDatabaseUpdateCommand>),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseDirCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseSystemCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "SYSTEM", help = "Canonical platform name or alias")
    )]
    pub system: String,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseImportCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "ZIP", help = "Local Redump DAT ZIP file to import")
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseInstallCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SYSTEM",
            required_unless_present = "all",
            help = "Canonical platform name or alias"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            conflicts_with = "system",
            help = "Install every platform in the dump"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub all: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "ZIP",
            help = "Local Redump DAT ZIP file; omit to download from Redump"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseGroupCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(value_name = "GROUP", help = "Optional identify pack group to install")
    )]
    pub group: String,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "ARCHIVE",
            help = "Local group archive; omit to download the archive for this version"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseUpdateCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SYSTEM",
            help = "Canonical platform name or alias; omit to update every installed pack"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub system: Option<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "ZIP",
            help = "Local Redump DAT ZIP file; omit to download from Redump"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory. Defaults to the per-user data directory"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database_dir: Option<PathBuf>,
}
