use super::*;

#[derive(Clone, Debug, Serialize, Deserialize, Args)]
pub struct AuditCommand {
    #[arg(
        short = 'i',
        long = "input",
        value_name = "DIR",
        help = "The folder of ROMs to check"
    )]
    pub input: PathBuf,
    #[arg(
        long,
        help = "Rename each matched file to its dump name, in its own folder. Files keep their extension, and nothing is ever overwritten. Add --dry-run to preview"
    )]
    #[serde(default)]
    pub rename: bool,
    #[arg(
        long = "no-recursive",
        action = ArgAction::SetFalse,
        default_value_t = true,
        help = "Look only at the folder's top level"
    )]
    #[serde(default = "super::trim::default_true")]
    pub recursive: bool,
    #[arg(
        short = 'd',
        long = "database",
        value_name = "PACK",
        help = IDENTIFY_DATABASE_HELP
    )]
    #[serde(default)]
    pub database: Vec<PathBuf>,
    #[arg(long = "system", value_name = "SYSTEM", help = IDENTIFY_SYSTEM_HELP)]
    #[serde(default)]
    pub system: Option<String>,
    #[arg(
        long = "database-dir",
        value_name = "DIR",
        help = IDENTIFY_DATABASE_DIR_HELP
    )]
    #[serde(default)]
    pub database_dir: Option<PathBuf>,
    #[arg(
        short = 'j',
        long,
        default_value = "auto",
        value_name = "auto|N",
        help = THREADS_HELP
    )]
    #[serde(default)]
    pub threads: ThreadBudget,
}
