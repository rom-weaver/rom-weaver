use std::process::ExitCode;

#[cfg(not(target_arch = "wasm32"))]
use std::io::{self, IsTerminal};
#[cfg(not(target_arch = "wasm32"))]
use std::sync::Arc;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(not(target_arch = "wasm32"))]
use clap::{ArgAction, CommandFactory, FromArgMatches, Parser, Subcommand};
#[cfg(not(target_arch = "wasm32"))]
use rom_weaver_app::{
    Commands, LogLevel, PATCH_APPLY_AFTER_HELP, PATCH_APPLY_AFTER_LONG_HELP,
    PATCH_APPLY_HELP_TEMPLATE, PATCH_APPLY_LONG_ABOUT, PatchApplyCommand, PatchCommands,
    RecipeRomChecks, RomWeaverRunOutputOptions, RunCommandOptions, SaveCommands, WeaveCommands,
    run_command, run_command_outcome,
};
#[cfg(not(target_arch = "wasm32"))]
use rom_weaver_core::{
    NoninteractivePrompter, OperationFamily, OperationReport, OperationStatus, ProgressEvent,
    ProgressSink, RomWeaverErrorKind, SelectionPrompter, clear_in_progress_outputs,
    process_cancellation_token, remove_in_progress_outputs,
};

#[cfg(not(target_arch = "wasm32"))]
use crate::formats_command::print_formats;
#[cfg(not(target_arch = "wasm32"))]
use crate::native_output::{self, JsonReporter, OutputMode, print_argument_result, print_asset};
#[cfg(not(target_arch = "wasm32"))]
use crate::render::{HumanReporter, HumanStyle, StdinPrompter};

/// Turns a `patch validate --independent` result with failing verdicts into a
/// failed event for the native front-end only, so the process exit status,
/// human output, and `--json`/`--jsonl` `exit_code` all agree. The app layer
/// keeps reporting the run as succeeded with `details.patch_validation.status`
/// of `mixed`, because the browser reads `per_patch` from that report.
#[cfg(not(target_arch = "wasm32"))]
struct IndependentValidationExitSink {
    inner: Arc<dyn ProgressSink>,
    failed: AtomicBool,
}

#[cfg(not(target_arch = "wasm32"))]
impl ProgressSink for IndependentValidationExitSink {
    fn emit(&self, mut event: ProgressEvent) {
        let failed_count = (event.command == "patch-validate"
            && event.status == OperationStatus::Succeeded)
            .then_some(event.details.as_ref())
            .flatten()
            .and_then(|details| details.get("patch_validation"))
            .filter(|validation| validation.get("independent") == Some(&serde_json::json!(true)))
            .and_then(|validation| validation.get("failed_count")?.as_u64())
            .unwrap_or(0);
        if failed_count > 0 {
            event.status = OperationStatus::Failed;
            event.error_kind = Some(RomWeaverErrorKind::Validation);
            self.failed.store(true, Ordering::SeqCst);
        }
        self.inner.emit(event);
    }
}

/// Heading the global flags are listed under. Every subcommand inherits the
/// globals, so without a heading they interleave with that command's own
/// options and make the list hard to scan.
#[cfg(not(target_arch = "wasm32"))]
const GLOBAL_HELP_HEADING: &str = "Global options";

#[cfg(not(target_arch = "wasm32"))]
const CLI_LONG_ABOUT: &str = "\
Identify, extract, convert, compress, trim, checksum, and patch ROMs and disc
images, and manage their headers, playlists, and saves.

rom-weaver reads compressed input directly, so you rarely have to unpack a file
first. Point --input at an archive or single-payload compressed format; the ROM
inside it is found for you. Pass --no-extract to work on the raw bytes instead.

Everything runs on your machine. Nothing is uploaded.";

// One copy of the examples for both help forms; `concat!` only takes literals.
#[cfg(not(target_arch = "wasm32"))]
macro_rules! cli_after_help {
    () => {
        "\
Examples:
  # What is this file?
  rom-weaver probe --input game.iso

  # Apply a patch, writing a plain ROM
  rom-weaver patch apply --input game.sfc --patch hack.bps \\
    --output hacked.sfc --no-compress

  # Two patches in order; the .zip extension compresses the result
  rom-weaver patch apply --input game.sfc \\
    --patch base.ips --patch fixes.ups --output hacked.zip

  # Hash a ROM, including one inside an archive
  rom-weaver checksum --input game.zip --algo crc32,sha1

  # Shrink a disc image; the .cue brings its tracks along
  rom-weaver compress --input game.cue --output game.chd

Web app: https://rom-weaver.com
Full guide: https://rom-weaver.com/docs/cli"
    };
}

#[cfg(not(target_arch = "wasm32"))]
const CLI_AFTER_HELP: &str = cli_after_help!();

// `--help` only; `-h` stays the short form.
#[cfg(not(target_arch = "wasm32"))]
const CLI_AFTER_LONG_HELP: &str = concat!(
    cli_after_help!(),
    "\nSupport the project: https://rom-weaver.com/docs/support"
);

#[derive(Debug)]
#[cfg(not(target_arch = "wasm32"))]
#[cfg_attr(not(target_arch = "wasm32"), derive(Parser))]
#[cfg_attr(
    not(target_arch = "wasm32"),
    command(
        name = "rom-weaver",
        version,
        about = "Identify, extract, convert, compress, trim, checksum, and patch ROMs and disc images, and manage their headers, playlists, and saves",
        long_about = CLI_LONG_ABOUT,
        after_help = CLI_AFTER_HELP,
        after_long_help = CLI_AFTER_LONG_HELP,
        // A bare `rom-weaver` has nothing to do, so show the full help instead
        // of the one-line usage error.
        arg_required_else_help = true,
    )
)]
struct Cli {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'n',
            long = "dry-run",
            global = true,
            help_heading = GLOBAL_HELP_HEADING,
            help = "Plan the command without changing files or downloading data"
        )
    )]
    dry_run: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            global = true,
            help_heading = GLOBAL_HELP_HEADING,
            conflicts_with = "jsonl",
            help = "Print one complete JSON report; progress and diagnostics use stderr"
        )
    )]
    json: bool,
    #[arg(long, global = true, conflicts_with = "json", help_heading = GLOBAL_HELP_HEADING,
        help = "Stream JSON events, including progress, one object per line")]
    jsonl: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            global = true,
            conflicts_with = "no_progress",
            help_heading = GLOBAL_HELP_HEADING,
            help = "Show progress on stderr (automatic on terminals; JSONL includes progress)"
        )
    )]
    progress: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "no-progress",
            global = true,
            conflicts_with = "progress",
            help_heading = GLOBAL_HELP_HEADING,
            help = "Hide progress"
        )
    )]
    no_progress: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            global = true,
            value_enum,
            conflicts_with_all = ["verbose", "debug", "quiet"],
            help_heading = GLOBAL_HELP_HEADING,
            help = "How much rom-weaver logs to stderr. Separate from the normal output [default: warn]"
        )
    )]
    log_level: Option<LogLevel>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'v',
            long,
            global = true,
            action = ArgAction::Count,
            conflicts_with_all = ["log_level", "debug"],
            help_heading = GLOBAL_HELP_HEADING,
            help = "Show user diagnostics on stderr; repeat for developer detail (-vv debug, -vvv trace)"
        )
    )]
    verbose: u8,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            global = true,
            conflicts_with_all = ["log_level", "verbose", "quiet"],
            help_heading = GLOBAL_HELP_HEADING,
            help = "Show developer diagnostics and trace events on stderr (same as -vvv)"
        )
    )]
    debug: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'q',
            long,
            global = true,
            conflicts_with_all = ["log_level", "debug"],
            help_heading = GLOBAL_HELP_HEADING,
            help = "Hide optional diagnostics and progress; keep results, warnings, and errors"
        )
    )]
    quiet: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            global = true,
            help_heading = GLOBAL_HELP_HEADING,
            help = "Also log trace output from bundled libraries (for bug reports)"
        )
    )]
    dep_trace: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            global = true,
            conflicts_with = "no_color",
            help_heading = GLOBAL_HELP_HEADING,
            help = "Keep colors even when output is piped"
        )
    )]
    color: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "no-color",
            global = true,
            conflicts_with = "color",
            help_heading = GLOBAL_HELP_HEADING,
            help = "Turn colors off"
        )
    )]
    no_color: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'y',
            long = "yes",
            global = true,
            help_heading = GLOBAL_HELP_HEADING,
            help = "Answer yes to every confirmation instead of asking. Does not choose between candidates"
        )
    )]
    yes: bool,
    #[cfg_attr(not(target_arch = "wasm32"), command(subcommand))]
    command: CliCommand,
}

/// The top-level command set. `App` flattens the shared [`Commands`] enum (the
/// one exported to TypeScript) so every ROM subcommand stays at the top level,
/// while `Completions` is a native-only CLI concern that never enters the
/// shared enum or the generated TS types.
#[derive(Debug)]
#[cfg(not(target_arch = "wasm32"))]
#[cfg_attr(not(target_arch = "wasm32"), derive(Subcommand))]
enum CliCommand {
    #[command(flatten)]
    App(Commands),
    #[command(about = "Run a ROM headlessly with the optional native emulator runtime")]
    Test(crate::rom_test::TestCommand),
    #[command(about = "Install or inspect the optional native emulator runtime")]
    Emulator(crate::emulator_runtime::EmulatorCommand),
    /// Top-level spelling of `patch apply`. Normalized away in [`main_entry`]
    /// before dispatch, so it never reaches the shared `Commands` enum.
    #[command(
        name = "legacy-weave-apply",
        override_usage = "rom-weaver weave [OPTIONS] --input <PATH>",
        hide = true,
        about = "Apply one or more patches to a ROM, in order (same as `patch apply`)",
        long_about = PATCH_APPLY_LONG_ABOUT,
        after_help = PATCH_APPLY_AFTER_HELP,
        after_long_help = PATCH_APPLY_AFTER_LONG_HELP,
        help_template = PATCH_APPLY_HELP_TEMPLATE,
    )]
    Weave(Box<PatchApplyCommand>),
    #[command(
        about = "Print a tab-completion script for your shell",
        long_about = "\
Print a tab-completion script for your shell to stdout.

Save it where your shell looks for completions, then start a new shell. Make
the folder first if it does not exist:

  mkdir -p ~/.local/share/bash-completion/completions ~/.zfunc ~/.config/fish/completions
  rom-weaver completions bash > ~/.local/share/bash-completion/completions/rom-weaver
  rom-weaver completions zsh  > ~/.zfunc/_rom-weaver
  rom-weaver completions fish > ~/.config/fish/completions/rom-weaver.fish

zsh looks in ~/.zfunc only when `fpath=(~/.zfunc $fpath)` comes before
`compinit` in ~/.zshrc."
    )]
    Completions {
        #[arg(value_name = "SHELL", help = "Shell to print completions for")]
        shell: clap_complete::Shell,
    },
    #[command(
        about = "Print or install the generated CLI man pages",
        long_about = "\
Print one generated CLI man page, or install generated pages in a user manpath.

Pass a command path such as `patch apply` to print or install one page. Pass
--install without a command to write every page under the user manpath. Set
ROM_WEAVER_MAN_DIR or pass --man-dir to choose another directory.

On Windows, the default directory is `%LOCALAPPDATA%\\rom-weaver\\docs\\man`,
because Windows has no standard manpath."
    )]
    Man {
        #[arg(value_name = "COMMAND", num_args = 0.., help = "Command path to print")]
        command: Vec<String>,
        #[arg(long, help = "Install the generated pages instead of printing one")]
        install: bool,
        #[arg(
            long,
            value_name = "DIR",
            requires = "install",
            help = "Directory to install pages into"
        )]
        man_dir: Option<std::path::PathBuf>,
    },
    #[command(
        about = "List the formats, codecs, and checksum algorithms this build supports",
        long_about = "\
List what this build supports, read straight from its registries: container
formats (and whether each can be created, extracted, or both), patch formats,
the codecs each container format accepts, and the checksum algorithms.

Name a format, such as `formats zip`, to show only its operations, extensions,
codecs, and the levels each codec accepts.

Pass --json for the machine-readable form."
    )]
    Formats {
        #[arg(
            value_name = "FORMAT",
            value_parser = crate::formats_command::format_name_parser(),
            ignore_case = true,
            hide_possible_values = true,
            help = "Show only this format; accepts a container or patch format name"
        )]
        format: Option<String>,
    },
}

/// The width clap lays help out at when no terminal reports one.
#[cfg(not(target_arch = "wasm32"))]
const HELP_WIDTH: usize = 100;

/// Clap indents flag rows by 2 or 6 spaces. A line indented deeper continues a wrapped help text.
#[cfg(not(target_arch = "wasm32"))]
const WRAPPED_HELP_INDENT: &str = "       ";

/// Clap's tab (2 spaces) plus its next-line help indent (8 spaces).
#[cfg(not(target_arch = "wasm32"))]
const NEXT_LINE_HELP_INDENT: &str = "          ";

/// Root help sections in display order. A visible command in no group is listed after them.
#[cfg(not(target_arch = "wasm32"))]
const COMMAND_GROUPS: &[(&str, &[&str])] = &[
    (
        "Inspect",
        &[
            "probe", "identify", "checksum", "verify", "cheat", "formats", "test",
        ],
    ),
    (
        "Convert",
        &["convert", "extract", "compress", "trim", "header"],
    ),
    ("Patch", &["patch", "weave"]),
    ("Organize", &["rename", "playlist", "save"]),
    (
        "Setup",
        &[
            "setup",
            "database",
            "emulator",
            "completions",
            "man",
            "help",
        ],
    ),
];

/// Lists the root help's commands under [`COMMAND_GROUPS`]; clap has no subcommand headings.
/// Use it only to render help. It hides every root subcommand from clap's own list.
#[cfg(not(target_arch = "wasm32"))]
fn group_root_help(mut command: clap::Command) -> clap::Command {
    command.build();
    let usage = command.render_usage();
    let header = *command.get_styles().get_header();
    let rows = command.clone().help_template("{subcommands}").render_help();
    // One block per command: its row plus any wrapped lines. `Display` drops the styling.
    let mut blocks: Vec<(String, String)> = Vec::new();
    for (plain, styled) in rows
        .to_string()
        .lines()
        .zip(rows.ansi().to_string().lines())
    {
        let starts_command = plain.starts_with("  ") && !plain.starts_with("   ");
        if starts_command {
            let name = plain.split_whitespace().next().unwrap_or_default();
            blocks.push((name.to_owned(), format!("{styled}\n")));
        } else if let Some((_, block)) = blocks.last_mut() {
            block.push_str(&format!("{styled}\n"));
        }
    }
    let mut sections = String::new();
    for (title, names) in COMMAND_GROUPS {
        sections.push_str(&format!("{header}{title}:{header:#}\n"));
        for name in *names {
            if let Some(index) = blocks.iter().position(|(block_name, _)| block_name == name) {
                sections.push_str(&blocks.remove(index).1);
            }
        }
        sections.push('\n');
    }
    if !blocks.is_empty() {
        sections.extend(blocks.into_iter().map(|(_, block)| block));
        sections.push('\n');
    }
    let names: Vec<String> = command
        .get_subcommands()
        .map(|sub| sub.get_name().to_owned())
        .collect();
    for name in names {
        command = command.mut_subcommand(name, |sub| sub.hide(true));
    }
    command.help_template(format!(
        "{{before-help}}{{about-with-newline}}\n{}\n\n{sections}{{all-args}}{{after-help}}",
        usage.ansi()
    ))
}

/// clap prints a value parser's error as is. So `--threads` words its own error, without the kind
/// prefix that `RomWeaverError` displays.
#[cfg(not(target_arch = "wasm32"))]
fn with_plain_thread_errors(command: clap::Command) -> clap::Command {
    let names: Vec<String> = command
        .get_subcommands()
        .map(|sub| sub.get_name().to_owned())
        .collect();
    let command = command.mut_args(|arg| {
        if arg.get_id() != "threads" {
            return arg;
        }
        arg.value_parser(|value: &str| {
            value
                .parse::<rom_weaver_core::ThreadBudget>()
                .map_err(|error| crate::render::human_error_text(&error.to_string()))
        })
    });
    names.into_iter().fold(command, |command, name| {
        command.mut_subcommand(name, with_plain_thread_errors)
    })
}

#[cfg(not(target_arch = "wasm32"))]
pub fn cli_command() -> clap::Command {
    let mut command = Cli::command().max_term_width(HELP_WIDTH);
    // clap probes stdout, stderr, then stdin for a width. Piped stdout gets width 0, so JSON
    // `details.content` and captured help ignore other ttys.
    if !io::stdout().is_terminal() {
        command = command.term_width(0);
    }
    let command = command
        .mut_subcommand("patch", |patch| {
            patch.mut_subcommand("apply", crate::command_args::shorten_patch_apply_help)
        })
        .mut_subcommand("cheat", |cheat| {
            cheat.mut_subcommand("list", crate::command_args::decorate_cheat_list)
        })
        .mut_subcommand(
            "legacy-weave-apply",
            crate::command_args::shorten_patch_apply_help,
        );
    let command = with_plain_thread_errors(command);
    crate::streams::decorate(crate::cli_inputs::decorate(command.mut_subcommand(
        "checksum",
        |command| {
            command.arg(
                clap::Arg::new("digest")
                    .long("digest")
                    .action(ArgAction::SetTrue)
                    .conflicts_with_all(["json", "jsonl", "dry_run"])
                    .help("Print only the digest; requires one --algo (no labels or elapsed time)"),
            )
        },
    )))
}

// Shell generators advertise hidden subcommands and flags, and clap cannot drop an
// argument from a command. Rebuild each command from its visible parts, which also
// leaves out the internal parser shim, retaining the same public arguments.
#[cfg(not(target_arch = "wasm32"))]
fn visible_command(command: &clap::Command) -> clap::Command {
    let hidden: Vec<&clap::Id> = command
        .get_arguments()
        .filter(|arg| arg.is_hide_set())
        .map(clap::Arg::get_id)
        .collect();
    // Derive groups list every field of their struct, so a group MUST drop its
    // hidden members or clap rejects the rebuilt command.
    let groups = command.get_groups().map(|group| {
        clap::ArgGroup::new(group.get_id().clone())
            .args(group.get_args().filter(|id| !hidden.contains(id)).cloned())
            .required(group.is_required_set())
            .multiple(group.clone().is_multiple())
    });
    clap::Command::new(command.get_name().to_owned())
        .about(clap::builder::Resettable::from(
            command.get_about().cloned(),
        ))
        .long_about(clap::builder::Resettable::from(
            command.get_long_about().cloned(),
        ))
        .aliases(command.get_aliases().map(str::to_owned))
        .visible_aliases(command.get_visible_aliases().map(str::to_owned))
        .args(
            command
                .get_arguments()
                .filter(|arg| !arg.is_hide_set())
                .cloned(),
        )
        .groups(groups)
        .subcommands(
            command
                .get_subcommands()
                .filter(|sub| !sub.is_hide_set())
                .map(visible_command),
        )
}

#[cfg(not(target_arch = "wasm32"))]
fn completion_command() -> clap::Command {
    visible_command(&cli_command()).version(env!("CARGO_PKG_VERSION"))
}

// clap_complete builds the bash dispatch labels from the space-joined command path
// and swaps every `-` for `__subcmd__`, which also rewrites the hyphen in the
// binary name. The transition table keeps `rom__weaver`, so no label matches and
// bash completes only the first word. Rewrite the labels to the table's spelling.
#[cfg(not(target_arch = "wasm32"))]
fn completion_script(shell: clap_complete::Shell) -> String {
    let mut command = completion_command();
    let mut script = Vec::new();
    clap_complete::generate(shell, &mut command, "rom-weaver", &mut script);
    let script = String::from_utf8_lossy(&script).into_owned();
    if shell == clap_complete::Shell::Bash {
        return script.replace("rom__subcmd__weaver", "rom__weaver");
    }
    script
}

#[cfg(not(target_arch = "wasm32"))]
impl Cli {
    fn output_mode(&self) -> OutputMode {
        if self.json {
            return OutputMode::Json;
        }
        if self.jsonl {
            return OutputMode::JsonLines;
        }
        OutputMode::Human
    }

    fn output_options(&self, interactive: bool) -> RomWeaverRunOutputOptions {
        RomWeaverRunOutputOptions {
            json: self.output_mode().is_json(),
            progress: Some(
                !self.quiet
                    && progress_override(self.progress, self.no_progress).unwrap_or(
                        default_progress(
                            self.output_mode(),
                            crate::render::terminal_supports_progress(),
                        ),
                    ),
            ),
            log_level: log_level_override(self.log_level, self.verbose, self.debug, self.quiet)
                .or_else(|| {
                    crate::configured_trace_filter()
                        .is_none()
                        .then_some(LogLevel::Warn)
                }),
            dep_trace: self.dep_trace,
            interactive_selection_enabled: interactive,
            assume_yes: self.yes,
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn log_level_override(
    log_level: Option<LogLevel>,
    verbose: u8,
    debug: bool,
    quiet: bool,
) -> Option<LogLevel> {
    if log_level.is_some() {
        return log_level;
    }
    if quiet {
        return Some(LogLevel::Warn);
    }
    if debug {
        return Some(LogLevel::Trace);
    }
    match verbose {
        0 => None,
        1 => Some(LogLevel::Warn),
        2 => Some(LogLevel::Debug),
        _ => Some(LogLevel::Trace),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn default_progress(mode: OutputMode, stderr_supports_progress: bool) -> bool {
    match mode {
        OutputMode::Human => stderr_supports_progress,
        OutputMode::Json => false,
        OutputMode::JsonLines => true,
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn progress_override(progress: bool, no_progress: bool) -> Option<bool> {
    if no_progress {
        return Some(false);
    }
    if progress {
        return Some(true);
    }
    None
}

/// Resolve the `--color`/`--no-color` pair into an explicit override, or `None`
/// to fall back to the `NO_COLOR`-env / tty default in [`Surface`](crate::render::Surface). Flag beats
/// env: `--color` forces color even with `NO_COLOR` set.
#[cfg(not(target_arch = "wasm32"))]
fn color_override(color: bool, no_color: bool) -> Option<bool> {
    if no_color {
        return Some(false);
    }
    if color {
        return Some(true);
    }
    None
}

#[cfg(not(target_arch = "wasm32"))]
fn normalize_legacy_weave_args(args: Vec<std::ffi::OsString>) -> Vec<std::ffi::OsString> {
    let is_display = |error: &clap::Error| {
        matches!(
            error.kind(),
            clap::error::ErrorKind::DisplayHelp | clap::error::ErrorKind::DisplayVersion
        )
    };
    let command = cli_command();
    let canonical_error = match command.clone().try_get_matches_from(&args) {
        Ok(_) => return args,
        Err(error) if is_display(&error) => return args,
        Err(error) => error,
    };
    // Partial matches retain a selected recipe subcommand even when its flags
    // fail validation; those diagnostics must never become apply diagnostics.
    if command
        .clone()
        .ignore_errors(true)
        .try_get_matches_from(&args)
        .is_ok_and(|matches| {
            matches
                .subcommand_matches("weave")
                .is_some_and(|weave| weave.subcommand_name().is_some())
        })
    {
        return args;
    }
    // A rejected apply flag identifies legacy syntax even when another argument
    // is missing or invalid. Keep recipe subcommand errors on the canonical path.
    let legacy_flag_error = canonical_error
        .get(clap::error::ContextKind::InvalidArg)
        .and_then(|value| match value {
            clap::error::ContextValue::String(value) => Some(value.as_str()),
            _ => None,
        })
        .is_some_and(|invalid| {
            command
                .find_subcommand("legacy-weave-apply")
                .expect("legacy apply command")
                .get_arguments()
                .any(|arg| {
                    !arg.is_global_set()
                        && (arg
                            .get_long()
                            .into_iter()
                            .chain(arg.get_all_aliases().into_iter().flatten())
                            .any(|long| invalid == format!("--{long}"))
                            || arg
                                .get_short()
                                .into_iter()
                                .chain(arg.get_all_short_aliases().into_iter().flatten())
                                .any(|short| invalid == format!("-{short}")))
                })
        });
    for (index, arg) in args.iter().enumerate().skip(1) {
        if arg != "weave" {
            continue;
        }
        let mut legacy = args.clone();
        legacy[index] = "legacy-weave-apply".into();
        match cli_command().try_get_matches_from(&legacy) {
            Ok(matches) if matches.subcommand_name() == Some("legacy-weave-apply") => {
                return legacy;
            }
            Err(error) if is_display(&error) || legacy_flag_error => {
                let mut prefix = legacy[..=index].to_vec();
                prefix.extend(["--input".into(), "compatibility-probe.bin".into()]);
                if let Ok(matches) = cli_command().try_get_matches_from(prefix)
                    && matches.subcommand_name() == Some("legacy-weave-apply")
                {
                    return legacy;
                }
            }
            _ => {}
        }
    }
    args
}

/// `help --help` and `help patch --help` ask for help about help; print the
/// target's help instead of failing the `help` subcommand's own parse.
#[cfg(not(target_arch = "wasm32"))]
fn normalize_help_args(args: Vec<std::ffi::OsString>) -> Vec<std::ffi::OsString> {
    let asks_help = |arg: &std::ffi::OsString| arg == "--help" || arg == "-h";
    // The subcommand token is the first argument after the global flags;
    // `--log-level` is the only global flag that takes a separate value.
    let mut command_index = 1;
    while let Some(arg) = args.get(command_index) {
        if arg == "--log-level" {
            command_index += 2;
        } else if arg != "--" && arg.to_str().is_some_and(|arg| arg.starts_with('-')) {
            command_index += 1;
        } else {
            break;
        }
    }
    let Some(after_help) = args
        .get(command_index)
        .filter(|arg| *arg == "help")
        .map(|_| &args[command_index + 1..])
    else {
        return args;
    };
    if !after_help.iter().any(asks_help) {
        return args;
    }
    // `help [help...] [SUBCOMMAND...]` plus a help flag anywhere means
    // `[SUBCOMMAND...] --help`; clap would read the flag as a request for the
    // `help` subcommand's own help, or the help flag as the command path.
    let mut normalized = args[..command_index].to_vec();
    normalized.extend(
        after_help
            .iter()
            .skip_while(|arg| *arg == "help")
            .filter(|arg| !asks_help(arg))
            .cloned(),
    );
    normalized.push("--help".into());
    normalized
}

#[cfg(not(target_arch = "wasm32"))]
pub fn main_entry() -> ExitCode {
    let args = normalize_legacy_weave_args(normalize_help_args(std::env::args_os().collect()));
    let mode = OutputMode::from_args(&args);
    crate::stdout_output::finish(run_cli(args, mode), mode.is_json())
}

#[cfg(target_arch = "wasm32")]
pub fn main_entry() -> ExitCode {
    eprintln!("rom-weaver-cli is native-only; build rom-weaver-app for wasm");
    ExitCode::from(2)
}

#[cfg(not(target_arch = "wasm32"))]
fn argument_color(args: &[std::ffi::OsString]) -> clap::ColorChoice {
    // Help and parse errors exit before output options are available.
    // Their colors MUST obey the same explicit flags as command results.
    if let Some(color) = args
        .iter()
        .skip(1)
        .take_while(|arg| *arg != "--")
        .filter_map(|arg| match arg.to_str() {
            Some("--color") => Some(clap::ColorChoice::Always),
            Some("--no-color") => Some(clap::ColorChoice::Never),
            _ => None,
        })
        .last()
    {
        return color;
    }
    if std::env::var_os("TERM").is_some_and(|term| term == "dumb") {
        return clap::ColorChoice::Never;
    }
    clap::ColorChoice::Auto
}

#[cfg(not(target_arch = "wasm32"))]
fn print_native_command_result(
    details: serde_json::Value,
    mode: OutputMode,
    command: &str,
    dry_run: bool,
) -> ExitCode {
    let label = details["message"].as_str().unwrap_or("command completed");
    if mode.is_json() {
        let event = native_output::result_event(
            command,
            if dry_run { "plan" } else { "complete" },
            label,
            Some(details.clone()),
        );
        native_output::print_event(mode, event, 0)
    } else {
        crate::stdout_output::write(format_args!("{}\n", crate::render::display_text(label)));
        if dry_run && let Some(path) = details["input"].as_str() {
            crate::stdout_output::write(format_args!(
                "ROM: {}\n",
                crate::render::display_text(path)
            ));
        }
        if let Some(path) = details["screenshot"].as_str() {
            crate::stdout_output::write(format_args!(
                "Screenshot: {}\n",
                crate::render::display_text(path)
            ));
        }
        ExitCode::SUCCESS
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn print_native_command_outcome(
    result: rom_weaver_core::Result<serde_json::Value>,
    mode: OutputMode,
    command: &str,
    cli: &Cli,
) -> ExitCode {
    match result {
        Ok(details) => print_native_command_result(details, mode, command, cli.dry_run),
        Err(error) => native_output::print_typed_error(
            native_output::TypedErrorContext {
                mode,
                command,
                stage: "execute",
                fallback_code: "cli.emulator",
                verbose: cli.verbose > 0 && !cli.quiet,
            },
            &error,
        ),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn print_bundle_schema(mode: OutputMode) -> ExitCode {
    if mode.is_json() {
        let schema =
            match serde_json::from_str::<serde_json::Value>(rom_weaver_app::WEAVE_JSON_SCHEMA) {
                Ok(schema) => schema,
                Err(error) => {
                    return native_output::print_error(
                        mode,
                        "weave-schema",
                        "schema",
                        "cli.schema",
                        &error.to_string(),
                        1,
                    );
                }
            };
        return native_output::print_event(
            mode,
            native_output::result_event(
                "weave-schema",
                "schema",
                "weave schema",
                Some(serde_json::json!({ "schema": schema })),
            ),
            0,
        );
    }
    crate::stdout_output::write(format_args!("{}", rom_weaver_app::WEAVE_JSON_SCHEMA));
    ExitCode::SUCCESS
}

#[cfg(not(target_arch = "wasm32"))]
fn print_native_formats(cli: &Cli, format: Option<&str>, mode: OutputMode) -> ExitCode {
    if mode == OutputMode::JsonLines {
        native_output::print_event(
            mode,
            native_output::result_event(
                "formats",
                "formats",
                "listed supported formats",
                Some(crate::formats_command::report(format)),
            ),
            0,
        );
    } else {
        print_formats(format, mode.is_json());
    }
    if cli.verbose > 0 && !cli.quiet {
        native_output::diagnostic(
            mode.is_json(),
            "INFO",
            "formats",
            "listed supported formats",
        );
    }
    ExitCode::SUCCESS
}

#[cfg(not(target_arch = "wasm32"))]
fn run_native_command(cli: &Cli, mode: OutputMode, command: &str) -> ExitCode {
    let output = cli.output_options(false);
    crate::init_logging(output.log_level, output.dep_trace, output.json);
    tracing::info!(
        command,
        version = env!("CARGO_PKG_VERSION"),
        dry_run = cli.dry_run,
        "running command"
    );
    tracing::debug!(options = ?cli, "native command options");
    if matches!(cli.command, CliCommand::Test(_) | CliCommand::Emulator(_)) {
        install_cancel_handler(mode);
        let result = match &cli.command {
            CliCommand::Test(args) => crate::rom_test::run(args, cli.dry_run),
            CliCommand::Emulator(args) => crate::emulator_runtime::run(args, cli.dry_run),
            _ => unreachable!(),
        };
        return print_native_command_outcome(result, mode, command, cli);
    }
    // `completions` is a native-only concern: emit the script and exit before
    // any command runs. The completion tree excludes internal parser shims.
    if let CliCommand::Completions { shell } = &cli.command {
        if cli.dry_run {
            return print_native_dry_run_plan("completions", Vec::new(), mode);
        }
        return print_asset(mode, "completions", "shell", &completion_script(*shell));
    }
    if let CliCommand::Man {
        command,
        install,
        man_dir,
    } = &cli.command
    {
        return run_man_command(
            command,
            *install,
            man_dir.as_deref(),
            cli.dry_run,
            mode,
            ManOutputLevel {
                verbose: cli.verbose > 0 && !cli.quiet,
                quiet: cli.quiet,
            },
        );
    }
    if let CliCommand::Formats { format } = &cli.command {
        if cli.dry_run {
            return print_native_dry_run_plan("formats", Vec::new(), mode);
        }
        return print_native_formats(cli, format.as_deref(), mode);
    }
    // `weave schema` prints the raw JSON Schema to stdout (redirect it to a
    // file / point an editor at it), before any command runs.
    if let CliCommand::App(Commands::Bundle(WeaveCommands::Schema)) = &cli.command {
        if cli.dry_run {
            return print_native_dry_run_plan("weave-schema", Vec::new(), mode);
        }
        return print_bundle_schema(mode);
    }
    unreachable!("only native commands reach this dispatcher")
}

/// The deepest subcommand the user invoked, so argument errors print that
/// command's usage rather than the root footer.
#[cfg(not(target_arch = "wasm32"))]
fn matched_subcommand_mut<'a>(
    parser: &'a mut clap::Command,
    matches: &clap::ArgMatches,
) -> &'a mut clap::Command {
    let mut command = parser;
    let mut current = matches;
    while let Some((name, sub_matches)) = current.subcommand() {
        // `find_subcommand_mut` cannot be re-borrowed in a loop condition, so
        // stop descending as soon as a name is not a registered subcommand.
        if command.find_subcommand(name).is_none() {
            break;
        }
        command = command
            .find_subcommand_mut(name)
            .expect("subcommand presence was just checked");
        current = sub_matches;
    }
    command
}

/// The command named by rejected arguments, as reports spell it (`patch-apply`). `None` when
/// they name none.
#[cfg(not(target_arch = "wasm32"))]
fn named_command(args: &[std::ffi::OsString]) -> Option<String> {
    let matches = cli_command()
        .ignore_errors(true)
        .try_get_matches_from(args)
        .ok()?;
    let mut path = Vec::new();
    let mut current = &matches;
    while let Some((name, sub_matches)) = current.subcommand() {
        path.push(name);
        current = sub_matches;
    }
    let name = match path.as_slice() {
        [] => return None,
        ["legacy-weave-apply", ..] => "patch-apply".to_owned(),
        ["identify", _, ..] => "database".to_owned(),
        ["tools", "ppf-undo", ..] => "patch-undo".to_owned(),
        ["tools", "chd-verify", ..] => "verify".to_owned(),
        ["tools", "msu1", ..] => "rename".to_owned(),
        ["tools", "lpl", ..] => "playlist".to_owned(),
        ["patch" | "weave" | "save" | "header", command, ..] => format!("{}-{command}", path[0]),
        [command, ..] => (*command).to_owned(),
    };
    Some(name)
}

/// Returns section headings where clap puts flag help on the next line at width 100.
#[cfg(not(target_arch = "wasm32"))]
fn next_line_headings(probe: &mut clap::Command) -> Vec<String> {
    let help = probe.render_help().to_string();
    let mut headings = Vec::new();
    let mut heading = "";
    let mut lines = help.lines().peekable();
    while let Some(line) = lines.next() {
        if !line.starts_with(' ') && line.ends_with(':') {
            heading = line.trim_end_matches(':');
            continue;
        }
        let is_flag_row = line.starts_with("  ")
            && !line.starts_with(WRAPPED_HELP_INDENT)
            && !line.trim().contains("  ");
        let help_on_next_line = lines
            .peek()
            .is_some_and(|next| next.starts_with(NEXT_LINE_HELP_INDENT));
        if is_flag_row && help_on_next_line && !headings.iter().any(|known| known == heading) {
            headings.push(heading.to_owned());
        }
    }
    headings
}

/// Gives piped help the next-line sections clap picks at width 100. Width 0 wraps nothing but picks none.
#[cfg(not(target_arch = "wasm32"))]
fn pin_piped_help_layout(command: clap::Command, probe: &mut clap::Command) -> clap::Command {
    let headings = next_line_headings(probe);
    let names: Vec<String> = command
        .get_subcommands()
        .map(|sub| sub.get_name().to_owned())
        .collect();
    let mut command = command.mut_args(|arg| {
        let heading = arg.get_help_heading().unwrap_or(if arg.is_positional() {
            "Arguments"
        } else {
            "Options"
        });
        // clap shows a next-line arg in `-h` even when it hides it from short
        // help, so leave the short-help-hidden ones alone; `--help` lays every
        // arg out on the next line anyway.
        if headings.iter().any(|known| known == heading) && !arg.is_hide_short_help_set() {
            arg.next_line_help(true)
        } else {
            arg
        }
    });
    for name in names {
        if let Some(sub_probe) = probe.find_subcommand_mut(&name) {
            command = command.mut_subcommand(&name, |sub| pin_piped_help_layout(sub, sub_probe));
        }
    }
    command
}

/// Parses `args`. Help parses again to group the root commands and pin the piped layout.
#[cfg(not(target_arch = "wasm32"))]
fn parse_with_help_layout(
    args: &[std::ffi::OsString],
) -> (clap::Command, Result<clap::ArgMatches, clap::Error>) {
    let build = || cli_command().color(argument_color(args));
    let mut parser = build();
    let parsed = parser.try_get_matches_from_mut(args);
    let asks_for_help = matches!(
        &parsed,
        Err(error) if matches!(
            error.kind(),
            clap::error::ErrorKind::DisplayHelp
                | clap::error::ErrorKind::DisplayHelpOnMissingArgumentOrSubcommand
        )
    );
    if !asks_for_help {
        return (parser, parsed);
    }
    let mut help = build();
    if !io::stdout().is_terminal() {
        let mut probe = build().term_width(HELP_WIDTH);
        probe.build();
        help = pin_piped_help_layout(help, &mut probe);
    }
    let mut help = group_root_help(help);
    let parsed = help.try_get_matches_from_mut(args);
    (help, parsed)
}

/// Returns why `checksum --digest` cannot run with these arguments, if it cannot.
///
/// `--digest` prints one bare digest, so it needs human output, one input file
/// and exactly one algorithm.
#[cfg(not(target_arch = "wasm32"))]
fn digest_argument_conflict(cli: &Cli, mode: OutputMode) -> Option<&'static str> {
    if mode.is_json() || cli.dry_run {
        return Some("--digest cannot be used with --json, --jsonl, or --dry-run");
    }
    let CliCommand::App(Commands::Checksum(command)) = &cli.command else {
        return None;
    };
    if !command.more_inputs.is_empty() {
        return Some("--digest takes one input file; drop --digest to hash several files");
    }
    if command.algo.len() != 1 {
        return Some("--digest requires exactly one algorithm; use --algo ALGO");
    }
    None
}

/// Returns why `checksum` cannot read stdin for these inputs: stdin can be read only once.
#[cfg(not(target_arch = "wasm32"))]
fn checksum_stdin_conflict(cli: &Cli) -> Option<&'static str> {
    let CliCommand::App(Commands::Checksum(command)) = &cli.command else {
        return None;
    };
    let stdin_inputs = std::iter::once(&command.input)
        .chain(&command.more_inputs)
        .filter(|path| *path == std::path::Path::new("-"))
        .count();
    (stdin_inputs > 1).then_some("stdin can be used only once; give one input -")
}

/// Returns the argument a command cannot run without, where clap cannot express the rule: the
/// global `--dry-run` is invisible to a subcommand, and `identify` also has subcommands.
#[cfg(not(target_arch = "wasm32"))]
fn missing_argument(cli: &Cli) -> Option<&'static str> {
    match &cli.command {
        CliCommand::App(Commands::Save(SaveCommands::Create(command)))
            if command.output.is_none() && !command.dry_run && !cli.dry_run =>
        {
            Some("save create requires --output unless --dry-run is set")
        }
        CliCommand::App(Commands::Identify(command))
            if command.subcommand.is_none()
                && command.input.is_none()
                && command.hash.is_empty()
                && command.name.is_none() =>
        {
            Some("identify needs a ROM, --hash, or --name")
        }
        _ => None,
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn run_cli(args: Vec<std::ffi::OsString>, mode: OutputMode) -> ExitCode {
    // Patch header options bind by argument index, so parsing MUST preserve
    // the raw matches as well as the derived command.
    let (mut parser, parsed) = parse_with_help_layout(&args);
    let matches = match parsed {
        Ok(matches) => matches,
        Err(error) => return print_argument_result(error, mode, named_command(&args).as_deref()),
    };
    let mut cli = match Cli::from_arg_matches(&matches) {
        Ok(cli) => cli,
        Err(error) => return print_argument_result(error, mode, named_command(&args).as_deref()),
    };
    if let CliCommand::App(command) = &mut cli.command
        && let Err(error) = crate::cli_inputs::resolve(command, &matches)
    {
        return print_argument_result(
            error.format(matched_subcommand_mut(&mut parser, &matches)),
            mode,
            named_command(&args).as_deref(),
        );
    }
    let digest = matches
        .subcommand_matches("checksum")
        .is_some_and(|matches| matches.get_flag("digest"));
    let conflict = if digest {
        digest_argument_conflict(&cli, mode)
    } else {
        None
    };
    if let Some(message) = conflict.or_else(|| checksum_stdin_conflict(&cli)) {
        return print_argument_result(
            matched_subcommand_mut(&mut parser, &matches)
                .error(clap::error::ErrorKind::ArgumentConflict, message),
            mode,
            named_command(&args).as_deref(),
        );
    }
    if let Some(message) = missing_argument(&cli).or_else(|| match &cli.command {
        CliCommand::Weave(command)
        | CliCommand::App(Commands::Patch(PatchCommands::Apply(command))) => {
            command.unused_cheat_flag(command.bundle.is_some() && !command.without_cheats)
        }
        _ => None,
    }) {
        return print_argument_result(
            matched_subcommand_mut(&mut parser, &matches)
                .error(clap::error::ErrorKind::MissingRequiredArgument, message),
            mode,
            named_command(&args).as_deref(),
        );
    }
    let native_command = match &cli.command {
        CliCommand::Test(_) => Some("test"),
        CliCommand::Emulator(_) => Some("emulator"),
        CliCommand::Completions { .. } => Some("completions"),
        CliCommand::Man { .. } => Some("man"),
        CliCommand::Formats { .. } => Some("formats"),
        CliCommand::App(Commands::Bundle(WeaveCommands::Schema)) => Some("weave-schema"),
        _ => None,
    };
    if let Some(command) = native_command {
        return run_native_command(&cli, mode, command);
    }
    // `weave` is a top-level spelling of `patch apply`; fold it into the shared
    // enum so everything downstream sees exactly one command shape.
    cli.command = match cli.command {
        CliCommand::Weave(command) => {
            CliCommand::App(Commands::Patch(PatchCommands::Apply(command)))
        }
        CliCommand::App(command) => CliCommand::App(command.with_current_name()),
        other => other,
    };
    if let CliCommand::App(Commands::Patch(PatchCommands::Apply(command))) = &mut cli.command
        && let Some(apply_matches) = match matches.subcommand() {
            // Top-level `weave` puts the apply args one level shallower than `patch apply`.
            Some(("legacy-weave-apply", apply_matches)) => Some(apply_matches),
            Some((_, patch_matches)) => patch_matches.subcommand().map(|(_, args)| args),
            None => None,
        }
    {
        command.align_patch_header_modes(apply_matches);
        command.align_patch_basis(apply_matches);
    }
    if let CliCommand::App(Commands::Bundle(WeaveCommands::Create(command))) = &mut cli.command
        && let Some((_, weave_matches)) = matches.subcommand()
        && let Some((_, create_matches)) = weave_matches.subcommand()
    {
        command.align_weave_patch_metadata(create_matches);
    }
    if let CliCommand::App(Commands::Patch(PatchCommands::Validate(command))) = &mut cli.command
        && let Some((_, patch_matches)) = matches.subcommand()
        && let Some((_, validate_matches)) = patch_matches.subcommand()
    {
        command.align_plan_flags(validate_matches);
    }
    let stdout_is_tty = io::stdout().is_terminal();
    // Interactive prompting needs a terminal on both stdin (to read) and stderr (to draw), and is
    // meaningless when emitting JSON.
    let interactive = !mode.is_json() && io::stdin().is_terminal() && io::stderr().is_terminal();
    let options = RunCommandOptions::from_output(
        cli.output_options(interactive),
        crate::render::terminal_supports_progress(),
    );
    let options = RunCommandOptions {
        dry_run: cli.dry_run,
        ..options
    };

    let color = color_override(cli.color, cli.no_color);
    let json_reporter = mode.is_json().then(|| {
        Arc::new(JsonReporter::new(
            mode,
            options.emit_progress_events,
            cli.verbose > 0 && !cli.quiet,
        ))
    });
    let CliCommand::App(ref command) = cli.command else {
        unreachable!("native commands handled above");
    };
    let reporter: Arc<dyn ProgressSink> = if let Some(reporter) = &json_reporter {
        Arc::clone(reporter) as Arc<dyn ProgressSink>
    } else {
        let style = if stdout_is_tty {
            HumanStyle::Rich
        } else {
            HumanStyle::Simple
        };
        Arc::new(HumanReporter::for_command(
            style,
            color,
            cli.quiet,
            cli.verbose > 0,
            command,
        ))
    };
    let validation_exit = Arc::new(IndependentValidationExitSink {
        inner: reporter,
        failed: AtomicBool::new(false),
    });
    let reporter: Arc<dyn ProgressSink> = Arc::clone(&validation_exit) as Arc<dyn ProgressSink>;
    let prompter: Arc<dyn SelectionPrompter> = if interactive {
        Arc::new(StdinPrompter::new())
    } else {
        Arc::new(NoninteractivePrompter)
    };

    let CliCommand::App(command) = cli.command else {
        unreachable!("completions handled and returned above");
    };
    // `apply --tui` runs an interactive metadata wizard, then applies AND writes
    // the weave. It needs a terminal; scripted runs use `weave create` /
    // `apply --emit-weave`.
    let is_apply_tui =
        matches!(&command, Commands::Patch(PatchCommands::Apply(apply)) if apply.tui);
    let stdin_name = matches.subcommand().and_then(|(name, args)| {
        if matches!(name, "extract" | "compress" | "convert") {
            args.get_one::<String>("stdin_name").map(String::as_str)
        } else {
            None
        }
    });
    install_cancel_handler(mode);
    let status = if is_apply_tui && !options.dry_run && !crate::streams::handles(&command, None) {
        if !interactive {
            let message = "--tui needs an interactive terminal; use `weave create` or `patch apply --emit-weave` for scripted runs";
            reporter.emit(native_output::error_event(
                "patch-apply",
                "validate",
                "cli.interactive_required",
                message,
                2,
            ));
            ExitCode::from(2)
        } else {
            run_apply_tui(command, options, reporter, prompter)
        }
    } else if crate::streams::handles(&command, stdin_name) {
        crate::streams::run(command, options, reporter, prompter, stdin_name)
    } else if digest && let Commands::Checksum(command) = command {
        crate::checksum_output::run(command, options, reporter, prompter)
    } else {
        run_command(command, options, reporter, prompter)
    };
    let status = if status == ExitCode::SUCCESS && validation_exit.failed.load(Ordering::SeqCst) {
        ExitCode::FAILURE
    } else {
        status
    };
    let status = finish_run(status);
    match json_reporter {
        Some(reporter) => reporter.finish(status),
        None => status,
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy)]
struct ManOutputLevel {
    verbose: bool,
    quiet: bool,
}

#[cfg(not(target_arch = "wasm32"))]
fn run_man_command(
    topics: &[String],
    install: bool,
    man_dir: Option<&std::path::Path>,
    dry_run: bool,
    mode: OutputMode,
    level: ManOutputLevel,
) -> ExitCode {
    let pages = rom_weaver_app::generated_man_pages();
    let mut selected = rom_weaver_app::manpages::page_name(topics);
    if !pages.contains_key(&selected) {
        selected = rom_weaver_app::manpages::page_name_with_aliases(topics);
    }
    let Some(page) = pages.get(&selected) else {
        return native_output::print_error(
            mode,
            "man",
            "arguments",
            "cli.unknown_man_page",
            &format!(
                "unknown man page `{}`; pass a command path such as `patch apply`",
                topics.join(" ")
            ),
            2,
        );
    };
    if !install {
        if dry_run {
            return print_native_dry_run_plan("man", Vec::new(), mode);
        }
        return print_asset(mode, "man", "roff", &String::from_utf8_lossy(page));
    }
    let Some(output_dir) = man_dir
        .map(std::path::Path::to_path_buf)
        .or_else(rom_weaver_app::manpages::default_man_dir)
    else {
        return native_output::print_error(
            mode,
            "man",
            "install",
            "cli.man_install",
            "cannot resolve the man page directory: no home directory; pass --man-dir",
            1,
        );
    };
    if dry_run {
        return print_native_dry_run_plan("man", vec![output_dir.display().to_string()], mode);
    }
    let selected_page = if topics.is_empty() {
        None
    } else {
        Some(selected.as_str())
    };
    match rom_weaver_app::manpages::write_man_pages(&pages, &output_dir, selected_page) {
        Ok(count) => {
            let label = format!(
                "installed {count} man page{} to {}",
                if count == 1 { "" } else { "s" },
                output_dir.display()
            );
            if mode.is_json() {
                if level.verbose {
                    native_output::diagnostic(true, "INFO", "man", &label);
                }
                return native_output::print_event(
                    mode,
                    native_output::result_event(
                        "man",
                        "install",
                        &label,
                        Some(serde_json::json!({
                            "installed_pages": count, "output_dir": output_dir,
                        })),
                    ),
                    0,
                );
            }
            if !level.quiet {
                crate::stdout_output::write(format_args!("{label}\n"));
            }
            ExitCode::SUCCESS
        }
        Err(error) => native_output::print_error(
            mode,
            "man",
            "install",
            "cli.man_install",
            &format!(
                "failed to install man pages in {}: {error}",
                output_dir.display()
            ),
            1,
        ),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn print_native_dry_run_plan(command: &str, writes: Vec<String>, mode: OutputMode) -> ExitCode {
    let read_only = writes.is_empty();
    let writes_label = writes.join(", ");
    let label = if read_only {
        format!("dry run: {command} only reads; no changes planned")
    } else {
        format!("dry run: would run {command}; nothing written")
    };
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        None,
        "plan",
        label.clone(),
        Some(100.0),
        None,
    );
    report.details = Some(serde_json::json!({
        "dry_run": true,
        "command": command,
        "writes": writes,
        "downloads": [],
        "read_only": read_only,
        "outputs_unknown": false,
        "notes": [],
    }));
    if mode.is_json() {
        return native_output::print_event(mode, report.into_event(command), 0);
    } else {
        crate::stdout_output::write(format_args!("{label}\n"));
        if !read_only {
            crate::stdout_output::write(format_args!(
                "writes: {}\n",
                crate::render::display_text(&writes_label)
            ));
        }
    }
    ExitCode::SUCCESS
}

/// How long the signal handler waits for its message to be written. A reader that stopped reading
/// blocks every write, and the run may hold the output lock while it is blocked itself.
#[cfg(not(target_arch = "wasm32"))]
const SIGNAL_OUTPUT_WAIT: std::time::Duration = std::time::Duration::from_secs(1);

/// Write a signal's message without keeping the handler from the next signal when that blocks.
#[cfg(not(target_arch = "wasm32"))]
fn report_signal(write: impl FnOnce() + Send + 'static) {
    let (done, written) = std::sync::mpsc::channel();
    let writer = std::thread::Builder::new().spawn(move || {
        write();
        let _ = done.send(());
    });
    if writer.is_ok() {
        let _ = written.recv_timeout(SIGNAL_OUTPUT_WAIT);
    }
}

/// End the process soon even when the last message before its exit cannot be written.
#[cfg(not(target_arch = "wasm32"))]
fn exit_when_output_stalls(code: i32) {
    // Without the thread the exit waits for the reader.
    let _ = std::thread::Builder::new().spawn(move || {
        std::thread::sleep(SIGNAL_OUTPUT_WAIT);
        std::process::exit(code);
    });
}

/// Trip the process cancellation token on Ctrl-C (and SIGTERM/SIGHUP on unix, via ctrlc's
/// `termination` feature) so running work unwinds and
/// the partial output is cleaned up. A second Ctrl-C means the operation is not
/// unwinding, so leave immediately after removing what was written.
#[cfg(not(target_arch = "wasm32"))]
fn install_cancel_handler(mode: OutputMode) {
    use std::sync::atomic::{AtomicU32, Ordering};

    static SIGNALS: AtomicU32 = AtomicU32::new(0);
    let token = process_cancellation_token();
    #[cfg(unix)]
    let ignored_signals = ignored_cancel_signals();
    let result = ctrlc::set_handler(move || {
        let earlier_signals = SIGNALS.fetch_add(1, Ordering::SeqCst);
        // Once the changes are made, the second signal waits for their report; a third stops.
        if rom_weaver_core::changes_committed() && earlier_signals < 2 {
            token.cancel();
            report_signal(move || {
                native_output::diagnostic(
                    mode.is_json(),
                    "INFO",
                    "cli",
                    "the files are already changed; finishing to list them",
                );
            });
            return;
        }
        if earlier_signals > 0 {
            // process::exit skips Drop, so the temp allocators cannot clean up on their own.
            // Logging the cleanup could block it when the reader of stderr stopped reading.
            tracing::subscriber::with_default(tracing::subscriber::NoSubscriber::default(), || {
                rom_weaver_core::remove_live_temp_dirs();
                remove_in_progress_outputs();
            });
            exit_when_output_stalls(130);
            crate::render::clear_progress();
            let message = cancelled_message(&rom_weaver_core::kept_originals_dirs());
            if mode.is_json() {
                native_output::print_error(
                    mode,
                    "cli",
                    "cancel",
                    "operation.cancelled",
                    &message,
                    130,
                );
            } else {
                crate::render::write_stderr(format_args!(
                    "{}\n",
                    crate::render::display_text(&message)
                ));
            }
            std::process::exit(130);
        }
        token.cancel();
        report_signal(move || {
            crate::render::clear_progress();
            native_output::diagnostic(
                mode.is_json(),
                "INFO",
                "cli",
                "cancelling; press Ctrl-C again to stop immediately",
            );
        });
    });
    // ctrlc overwrites an inherited SIG_IGN (`nohup`, or a shell's background job ignoring
    // SIGINT); put it back so a run started that way keeps ignoring that signal.
    #[cfg(unix)]
    for signal in ignored_signals {
        // SAFETY: restoring SIG_IGN for a valid signal number.
        unsafe {
            libc::signal(signal, libc::SIG_IGN);
        }
    }
    if let Err(error) = result {
        // Not fatal: without a handler Ctrl-C keeps its default behaviour.
        native_output::diagnostic(
            mode.is_json(),
            "WARN",
            "cli",
            &format!("could not install the Ctrl-C handler ({error})"),
        );
    }
}

/// The message of a forced exit. It names the folders with originals that a run was replacing and
/// did not put back in time.
#[cfg(not(target_arch = "wasm32"))]
fn cancelled_message(kept_originals: &[std::path::PathBuf]) -> String {
    if kept_originals.is_empty() {
        return "cancelled".to_string();
    }
    let folders = kept_originals
        .iter()
        .map(|path| format!("`{}`", path.display()))
        .collect::<Vec<_>>()
        .join(", ");
    format!("cancelled while replacing files; the original files are in {folders}")
}

/// SIGINT/SIGHUP/SIGTERM dispositions that were SIG_IGN when the process started.
#[cfg(unix)]
fn ignored_cancel_signals() -> Vec<libc::c_int> {
    [libc::SIGINT, libc::SIGHUP, libc::SIGTERM]
        .into_iter()
        .filter(|&signal| {
            // SAFETY: a null new action only queries the current disposition.
            let mut current: libc::sigaction = unsafe { std::mem::zeroed() };
            let rc = unsafe { libc::sigaction(signal, std::ptr::null(), &mut current) };
            rc == 0 && current.sa_sigaction == libc::SIG_IGN
        })
        .collect()
}

/// Map the run's exit code, cleaning up partial output when it was cancelled.
#[cfg(not(target_arch = "wasm32"))]
fn finish_run(exit_code: ExitCode) -> ExitCode {
    if process_cancellation_token().is_cancelled() {
        remove_in_progress_outputs();
        return ExitCode::from(130);
    }
    clear_in_progress_outputs();
    exit_code
}

/// Drive `apply --tui`: collect weave metadata interactively, run the apply,
/// then (on success) write the authored weave.
#[cfg(not(target_arch = "wasm32"))]
fn run_apply_tui(
    command: Commands,
    options: RunCommandOptions,
    reporter: Arc<dyn ProgressSink>,
    prompter: Arc<dyn SelectionPrompter>,
) -> ExitCode {
    let Commands::Patch(PatchCommands::Apply(mut apply)) = command else {
        unreachable!("run_apply_tui is only called for apply commands");
    };
    let mut weave_command = match crate::interactive::run_weave_tui(&apply) {
        Ok(command) => command,
        Err(message) => {
            crate::render::write_stderr(format_args!(
                "{}\n",
                crate::render::display_text(&message)
            ));
            return ExitCode::from(2);
        }
    };
    // The weave records the ROM inside an archive or disc input, which only the apply resolves.
    let rom_checks = RecipeRomChecks::default();
    apply.recipe_rom_checks = Some(Arc::clone(&rom_checks));
    // Keep the native TUI flag so apply can guard its resolved output paths.
    let apply_outcome = run_command_outcome(
        Commands::Patch(PatchCommands::Apply(apply)),
        options,
        Arc::clone(&reporter),
        Arc::clone(&prompter),
    );
    if apply_outcome.exit_code != 0 {
        return ExitCode::from(apply_outcome.exit_code);
    }
    match rom_checks.get() {
        Some(Ok(rom)) => {
            weave_command.assume_in = rom.checks.clone();
            weave_command.rom_member = rom.member.clone();
        }
        Some(Err(message)) => {
            crate::render::write_stderr(format_args!(
                "patch apply succeeded, but TUI recipe creation failed; the patched output was kept: {}\n",
                crate::render::display_text(message)
            ));
            return ExitCode::from(1);
        }
        // A successful apply always fills this; a `.dcp` apply fills it with no checks.
        None => {}
    }
    let create_outcome = run_command_outcome(
        Commands::Bundle(WeaveCommands::Create(Box::new(weave_command))),
        options,
        reporter,
        prompter,
    );
    if create_outcome.exit_code != 0 && !process_cancellation_token().is_cancelled() {
        crate::render::write_stderr(format_args!(
            "patch apply succeeded, but TUI recipe creation failed; the patched output was kept\n"
        ));
    }
    ExitCode::from(create_outcome.exit_code)
}

#[cfg(test)]
mod tests {
    use super::{
        COMMAND_GROUPS, Cli, cancelled_message, cli_command, color_override, default_progress,
        normalize_legacy_weave_args, progress_override,
    };
    use crate::native_output::OutputMode;
    use clap::{FromArgMatches, Parser};
    use rom_weaver_app::{LogLevel, RomWeaverRunOutputOptions, RunCommandOptions};

    #[test]
    fn every_visible_command_has_one_help_group() {
        let mut command = cli_command();
        command.build();
        for name in command
            .get_subcommands()
            .filter(|sub| !sub.is_hide_set())
            .map(clap::Command::get_name)
        {
            let groups = COMMAND_GROUPS
                .iter()
                .flat_map(|(_, names)| names.iter())
                .filter(|grouped| **grouped == name)
                .count();
            assert_eq!(
                groups, 1,
                "add `{name}` to exactly one COMMAND_GROUPS entry"
            );
        }
    }

    #[test]
    fn command_tree_has_no_flag_collisions() {
        cli_command().debug_assert();
    }

    #[test]
    fn color_flags_map_to_override() {
        assert_eq!(color_override(false, false), None);
        assert_eq!(color_override(true, false), Some(true));
        assert_eq!(color_override(false, true), Some(false));
    }

    #[test]
    fn inspect_is_accepted_as_probe_alias() {
        assert!(
            cli_command()
                .try_get_matches_from(["rom-weaver", "inspect", "--input", "a.nes"])
                .is_ok()
        );
    }

    /// `weave` is accepted as a spelling of `patch apply` on the CLI (both
    /// top-level and under `patch`) and on the JSON wire the wasm layer uses.
    #[test]
    fn weave_is_accepted_everywhere() {
        for argv in [
            ["rom-weaver", "weave", "--input", "a.nes"].as_slice(),
            ["rom-weaver", "patch", "weave", "--input", "a.nes"].as_slice(),
        ] {
            assert!(
                cli_command()
                    .try_get_matches_from(normalize_legacy_weave_args(
                        argv.iter().map(std::ffi::OsString::from).collect()
                    ))
                    .is_ok(),
                "{argv:?} parses"
            );
        }

        let weave: rom_weaver_app::PatchCommands =
            serde_json::from_str(r#"{"type":"weave","args":{"input":"a.nes"}}"#)
                .expect("weave tag deserializes");
        assert!(matches!(weave, rom_weaver_app::PatchCommands::Apply(_)));
        // Serialization stays canonical, so the generated TS union is unaffected.
        assert!(
            serde_json::to_string(&weave)
                .expect("serialize")
                .contains(r#""type":"apply""#)
        );
    }

    #[test]
    fn weave_compatibility_preserves_canonical_commands_and_argument_values() {
        for argv in [
            vec![
                "rom-weaver",
                "weave",
                "--json",
                "create",
                "--output",
                "recipe.json",
            ],
            vec![
                "rom-weaver",
                "--json",
                "weave",
                "parse",
                "--input",
                "recipe.json",
            ],
            vec!["rom-weaver", "checksum", "--input", "weave", "--json"],
            vec!["rom-weaver", "checksum", "--input", "weave", "--unknown"],
            vec!["rom-weaver", "patch", "weave", "--input", "game.bin"],
        ] {
            let args: Vec<std::ffi::OsString> = argv.iter().map(std::ffi::OsString::from).collect();
            assert_eq!(normalize_legacy_weave_args(args.clone()), args, "{argv:?}");
        }
        for argv in [
            vec!["rom-weaver", "weave", "--input", "game.bin"],
            vec!["rom-weaver", "--json", "weave", "--input", "game.bin"],
        ] {
            let normalized =
                normalize_legacy_weave_args(argv.iter().map(std::ffi::OsString::from).collect());
            let matches = cli_command()
                .try_get_matches_from(normalized)
                .expect("legacy apply");
            assert_eq!(matches.subcommand_name(), Some("legacy-weave-apply"));
        }
    }

    #[test]
    fn legacy_weave_help_preserves_canonical_help_and_argument_values() {
        for argv in [
            vec!["rom-weaver", "weave", "--help"],
            vec!["rom-weaver", "weave", "--help", "create"],
            vec!["rom-weaver", "checksum", "--input", "weave", "--help"],
            vec![
                "rom-weaver",
                "patch",
                "weave",
                "--input",
                "game.bin",
                "--help",
            ],
        ] {
            let args: Vec<std::ffi::OsString> = argv.iter().map(std::ffi::OsString::from).collect();
            assert_eq!(normalize_legacy_weave_args(args.clone()), args);
        }
        for argv in [
            vec!["rom-weaver", "weave", "--input", "game.bin", "--help"],
            vec![
                "rom-weaver",
                "--json",
                "weave",
                "--input",
                "game.bin",
                "--help",
            ],
        ] {
            let normalized =
                normalize_legacy_weave_args(argv.iter().map(std::ffi::OsString::from).collect());
            assert!(normalized.iter().any(|arg| arg == "legacy-weave-apply"));
            let error = cli_command()
                .try_get_matches_from(normalized)
                .expect_err("help exits");
            assert_eq!(error.kind(), clap::error::ErrorKind::DisplayHelp);
            assert_eq!(error.exit_code(), 0);
            assert!(error.to_string().contains("Apply one or more patches"));
            assert!(!error.to_string().contains("legacy-weave-apply"));
        }
    }

    #[test]
    fn legacy_weave_invalid_arguments_keep_apply_diagnostics() {
        for (argv, expected) in [
            (
                vec!["rom-weaver", "weave", "--bundle", "recipe.json"],
                "--input <PATH>",
            ),
            (
                vec!["rom-weaver", "weave", "--input=a.bin", "--bogus"],
                "'--bogus'",
            ),
            (
                vec!["rom-weaver", "weave", "--patch", "x.ips"],
                "--input <PATH>",
            ),
            (
                vec!["rom-weaver", "weave", "--input", "a.bin", "--bogus"],
                "'--bogus'",
            ),
            (
                vec!["rom-weaver", "weave", "-i", "a.bin", "-p", "x.ips"],
                "'-p'",
            ),
            (
                vec!["rom-weaver", "--json", "weave", "--patch", "x.ips"],
                "--input <PATH>",
            ),
        ] {
            let normalized =
                normalize_legacy_weave_args(argv.iter().map(std::ffi::OsString::from).collect());
            let error = cli_command()
                .try_get_matches_from(normalized)
                .expect_err("invalid apply");
            assert!(error.to_string().contains(expected), "{argv:?}: {error}");
            assert!(!error.to_string().contains("legacy-weave-apply"), "{error}");
        }
        for argv in [
            vec![
                "rom-weaver",
                "weave",
                "parse",
                "--input",
                "r.json",
                "--cheat",
                "x",
            ],
            vec![
                "rom-weaver",
                "weave",
                "create",
                "--output",
                "r.json",
                "--codec",
                "zstd",
            ],
            vec![
                "rom-weaver",
                "weave",
                "create",
                "--output",
                "r.json",
                "--emit-bundle",
                "e.json",
            ],
            vec![
                "rom-weaver",
                "--json",
                "weave",
                "parse",
                "--input",
                "r.json",
                "--cheat",
                "x",
            ],
            vec!["rom-weaver", "weave", "create", "--bogus"],
            vec!["rom-weaver", "weave", "--json", "parse", "--bogus"],
            vec![
                "rom-weaver",
                "checksum",
                "--input",
                "weave",
                "--patch",
                "x.ips",
            ],
        ] {
            let args: Vec<std::ffi::OsString> = argv.iter().map(std::ffi::OsString::from).collect();
            assert_eq!(normalize_legacy_weave_args(args.clone()), args, "{argv:?}");
        }
    }

    #[test]
    fn completions_exclude_internal_legacy_command() {
        for shell in [
            clap_complete::Shell::Bash,
            clap_complete::Shell::Fish,
            clap_complete::Shell::Zsh,
            clap_complete::Shell::Elvish,
            clap_complete::Shell::PowerShell,
        ] {
            let script = super::completion_script(shell);
            assert!(!script.contains("legacy-weave-apply"), "{shell}");
            assert!(!script.contains("entry-name"), "{shell}");
            assert!(script.contains("weave"), "{shell}");
            assert!(script.contains("checksum"), "{shell}");
        }
    }

    #[test]
    fn legacy_recipe_command_and_flags_are_accepted() {
        // `--weave-rom` and `--no-weave-rom` conflict, so each spelling is parsed apart.
        for command in ["weave", "bundle"] {
            for flags in [
                ["--weave", "--weave-rom", "--no-weave-rom"],
                ["--bundle", "--bundle-rom", "--no-bundle-rom"],
            ] {
                for (rom_flag, rom_value) in [(flags[1], Some("game.bin")), (flags[2], None)] {
                    let mut argv = vec![
                        "rom-weaver",
                        command,
                        "create",
                        "--output",
                        "recipe.json",
                        flags[0],
                        "release.zip",
                        rom_flag,
                    ];
                    argv.extend(rom_value);
                    assert!(
                        cli_command().try_get_matches_from(&argv).is_ok(),
                        "{argv:?}"
                    );
                }
            }
        }
        for flag in ["--weave", "--bundle", "--emit-weave", "--emit-bundle"] {
            assert!(
                cli_command()
                    .try_get_matches_from([
                        "rom-weaver",
                        "patch",
                        "apply",
                        "--input",
                        "game.bin",
                        flag,
                        "recipe.json"
                    ])
                    .is_ok()
            );
        }
    }

    #[test]
    fn patch_apply_compression_aliases_are_accepted() {
        for flag in ["--raw", "--format", "--codec", "--level"] {
            let mut argv = vec![
                "rom-weaver",
                "patch",
                "apply",
                "--input",
                "game.sfc",
                "--patch",
                "update.bps",
                "--output",
                "patched.sfc",
            ];
            argv.push(flag);
            if flag != "--raw" {
                argv.push(if flag == "--format" {
                    "zip"
                } else if flag == "--codec" {
                    "deflate"
                } else {
                    "high"
                });
            }
            assert!(
                cli_command()
                    .try_get_matches_from(normalize_legacy_weave_args(
                        argv.iter().map(std::ffi::OsString::from).collect()
                    ))
                    .is_ok(),
                "{flag} parses for patch apply"
            );
        }
    }

    #[test]
    fn patch_apply_help_is_task_grouped() {
        let mut command = cli_command();
        let patch = command.find_subcommand_mut("patch").expect("patch command");
        let apply = patch
            .find_subcommand_mut("apply")
            .expect("patch apply command");
        let help = apply.render_long_help().to_string();
        assert!(
            help.contains("A patch without it keeps the shared --default-patch-basis rule."),
            "patch basis help must direct shared rules to the shared flag"
        );
        const EXPECTED_SECTIONS: &[(&str, &[&str])] = &[
            ("Options:", &["-h, --help"]),
            (
                "Basic:",
                &[
                    "-i, --input",
                    "--patch",
                    "-o, --output",
                    "--no-compress",
                    "--raw",
                    "--compress-format",
                    "--format",
                    "--compress-codec",
                    "--codec",
                    "--compress-level",
                    "--level",
                    "--force",
                ],
            ),
            (
                "Archives and weaves:",
                &[
                    "-s, --select",
                    "--target",
                    "--filter",
                    "--no-extract",
                    "--no-ignore",
                    "--weave",
                    "--with",
                    "--without",
                    "--emit-weave",
                    "--tui",
                ],
            ),
            (
                "Checksums:",
                &[
                    "--assume-in",
                    "--expect-in",
                    "--expect-out",
                    "--patch-input-check",
                    "--patch-output-check",
                    "--ignore-checksum-validation",
                ],
            ),
            (
                "Compatibility:",
                &[
                    "--patch-header",
                    "--patch-basis",
                    "--output-header",
                    "--repair-checksum",
                    "--n64-byte-order",
                ],
            ),
            ("Cheats:", &["--code", "--code-system", "--code-kind"]),
            ("Performance:", &["-j, --threads"]),
        ];
        let mut previous = 0;
        for (index, (heading, flags)) in EXPECTED_SECTIONS.iter().enumerate() {
            let position = help
                .find(heading)
                .unwrap_or_else(|| panic!("help heading {heading:?} missing from:\n{help}"));
            assert!(position > previous, "help headings are out of order");
            previous = position;

            let end = EXPECTED_SECTIONS
                .get(index + 1)
                .and_then(|(next_heading, _)| help.find(next_heading))
                .or_else(|| help.find("Global options:"))
                .unwrap_or(help.len());
            let section = &help[position..end];
            for flag in *flags {
                assert!(
                    section.contains(flag),
                    "{flag} is missing from the {heading} help section"
                );
            }
        }

        let basic_start = help.find("Basic:").expect("basic heading");
        let basic_end = help.find("Archives and weaves:").expect("archive heading");
        let basic = &help[basic_start..basic_end];
        let input = basic.find("-i, --input").expect("input in basic help");
        let patch = basic.find("--patch").expect("patch in basic help");
        let output = basic.find("-o, --output").expect("output in basic help");
        assert!(input < patch && patch < output, "basic task order");
        assert_eq!(help.matches("Example:").count(), 1);
        assert!(help.contains("rom-weaver patch apply -i game.sfc --patch hack.bps"));
        assert!(
            help.find("Example:").expect("example") < help.find("Options:").expect("options"),
            "the example must come before the options"
        );
    }

    #[test]
    fn completions_is_a_native_subcommand() {
        let matches = cli_command().try_get_matches_from(["rom-weaver", "completions", "fish"]);
        assert!(matches.is_ok(), "completions <shell> parses");
    }

    #[test]
    fn man_pages_accept_print_and_install_forms() {
        assert!(
            cli_command()
                .try_get_matches_from(["rom-weaver", "man", "patch", "apply"])
                .is_ok()
        );
        assert!(
            cli_command()
                .try_get_matches_from(["rom-weaver", "man", "--install", "--man-dir", "/tmp/man",])
                .is_ok()
        );
    }

    fn output(json: bool, progress: Option<bool>) -> RomWeaverRunOutputOptions {
        RomWeaverRunOutputOptions {
            json,
            progress,
            log_level: None,
            dep_trace: false,
            interactive_selection_enabled: false,
            assume_yes: false,
        }
    }

    #[test]
    fn progress_defaults_follow_tty_and_json_mode() {
        assert!(RunCommandOptions::from_output(output(false, None), true).emit_progress_events);
        assert!(!RunCommandOptions::from_output(output(false, None), false).emit_progress_events);
        assert!(RunCommandOptions::from_output(output(true, None), false).emit_progress_events);
    }

    #[test]
    fn native_progress_defaults_use_stderr_without_enabling_json_diagnostics() {
        assert!(default_progress(OutputMode::Human, true));
        assert!(!default_progress(OutputMode::Human, false));
        assert!(!default_progress(OutputMode::Json, true));
        assert!(!default_progress(OutputMode::Json, false));
        assert!(default_progress(OutputMode::JsonLines, false));
        for flag in ["--quiet", "--no-progress"] {
            let cli =
                Cli::try_parse_from(["rom-weaver", "--jsonl", flag, "formats"]).expect("valid CLI");
            assert_eq!(cli.output_options(false).progress, Some(false));
        }
        let cli = Cli::try_parse_from(["rom-weaver", "--progress", "--quiet", "formats"])
            .expect("valid CLI");
        assert_eq!(cli.output_options(false).progress, Some(false));
    }

    #[test]
    fn progress_flags_override_defaults() {
        assert!(
            RunCommandOptions::from_output(output(false, Some(true)), false).emit_progress_events
        );
        assert!(
            !RunCommandOptions::from_output(output(true, Some(false)), true).emit_progress_events
        );
    }

    #[test]
    fn progress_flags_map_to_request_progress_override() {
        assert_eq!(progress_override(false, false), None);
        assert_eq!(progress_override(true, false), Some(true));
        assert_eq!(progress_override(false, true), Some(false));
    }

    #[test]
    fn dependency_trace_is_a_global_flag() {
        let matches = cli_command().try_get_matches_from([
            "rom-weaver",
            "--dep-trace",
            "checksum",
            "--input",
            "input.bin",
            "--algo",
            "crc32",
        ]);
        assert!(matches.is_ok());
    }

    #[test]
    fn a_forced_exit_names_the_folders_that_still_hold_originals() {
        assert_eq!(cancelled_message(&[]), "cancelled");
        assert_eq!(
            cancelled_message(&["out/old".into()]),
            "cancelled while replacing files; the original files are in `out/old`"
        );
    }

    #[test]
    fn log_level_flags_are_global() {
        let matches = cli_command().try_get_matches_from([
            "rom-weaver",
            "--log-level",
            "debug",
            "checksum",
            "--input",
            "input.bin",
            "--algo",
            "crc32",
        ]);
        let cli = Cli::from_arg_matches(&matches.expect("valid args")).expect("parsed args");
        assert_eq!(cli.output_options(false).log_level, Some(LogLevel::Debug));
    }

    #[test]
    fn verbosity_short_flags_map_to_log_levels() {
        for (args, expected) in [
            (vec!["-v"], Some(LogLevel::Warn)),
            (vec!["--verbose"], Some(LogLevel::Warn)),
            (vec!["--debug"], Some(LogLevel::Trace)),
            (vec!["-vv"], Some(LogLevel::Debug)),
            (vec!["-vvv"], Some(LogLevel::Trace)),
            (vec!["--quiet"], Some(LogLevel::Warn)),
            (vec![], Some(LogLevel::Warn)),
        ] {
            let mut argv = vec!["rom-weaver"];
            argv.extend(args);
            argv.extend(["checksum", "--input", "input.bin", "--algo", "crc32"]);
            let matches = cli_command()
                .try_get_matches_from(argv)
                .expect("valid args");
            let cli = Cli::from_arg_matches(&matches).expect("parsed args");
            assert_eq!(cli.output_options(false).log_level, expected);
        }
    }
}
