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
            help = "Search for games whose name matches QUERY, instead of identifying a file or checksum. Needs --system, --database, or --title-index"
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
            hide = true,
            help = "Accepted for compatibility; identify never uses the network"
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
            help = "Search every installed pack, not only the ones for the system the ROM looks like"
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
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub threading: ThreadArgs,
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
            about = "List every known system, where its data comes from, and whether its pack is installed"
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
            about = "Install a Redump system pack or an optional pack group",
            long_about = "\
Install a Redump system pack or an optional pack group.

A system pack is downloaded from Redump:

  rom-weaver database install psx

--from reads a local Redump DAT ZIP instead. Without a system it installs every
system in the ZIP:

  rom-weaver database install --from redump.zip

An optional pack group comes from this version's GitHub release, or from a local
group archive with --from:

  rom-weaver database install optional-computers

`setup` installs the default database, which these packs add to."
        )
    )]
    Install(Box<IdentifyDatabaseInstallCommand>),
    #[cfg_attr(
        not(target_arch = "wasm32"),
        command(about = "Download and update installed Redump system packs")
    )]
    Update(Box<IdentifyDatabaseUpdateCommand>),
}

// Used whole by the subcommands that take only `--database-dir`, and flattened
// into the others. Plain comment on purpose: a `///` doc would set clap about
// text on the flattening command.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseDirCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "database-dir",
            value_name = "DIR",
            help = "Identify database directory [default: the per-user data directory]"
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
        arg(
            value_name = "SYSTEM",
            help = "System name, or a common short name such as psx"
        )
    )]
    pub system: String,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub directory: IdentifyDatabaseDirCommand,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseInstallCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SYSTEM|GROUP",
            required_unless_present_any = ["all", "from"],
            help = crate::identify_builtin::INSTALL_NAME_HELP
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
            help = "Install every system Redump has, or every one in the --from ZIP"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub all: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "from",
            value_name = "FILE",
            help = "Local Redump DAT ZIP, or the archive of a group; omit to download"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub from: Option<PathBuf>,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub directory: IdentifyDatabaseDirCommand,
}

impl IdentifyDatabaseInstallCommand {
    /// The optional pack group to install, when the name is one.
    pub(crate) fn group(&self) -> Option<&str> {
        self.system
            .as_deref()
            .filter(|name| crate::identify_builtin::is_group_name(name))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseUpdateCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            value_name = "SYSTEM",
            help = "System name, or a common short name such as psx; omit to update every installed pack"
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
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub directory: IdentifyDatabaseDirCommand,
}
