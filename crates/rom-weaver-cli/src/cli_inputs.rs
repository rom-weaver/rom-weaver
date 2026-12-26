//! Native-only positional `FILE` aliases for commands with `-i, --input`.

use std::path::PathBuf;

use clap::{
    Arg, ArgAction, ArgGroup, ArgMatches, Command,
    builder::ArgPredicate,
    error::{Error, ErrorKind},
    parser::ValueSource,
};

use crate::{Commands, HeaderCommands, PatchCommands, ToolsCommands};

const FILE: &str = "file";
const INPUT_FORMS: &str = "input_forms";
const PLACEHOLDER_INPUT: &str = ".";

pub(crate) fn decorate(command: Command) -> Command {
    command
        .mut_subcommand("probe", decorate_scalar)
        .mut_subcommand("extract", decorate_scalar)
        .mut_subcommand("checksum", decorate_checksum)
        .mut_subcommand("ingest", decorate_scalar)
        .mut_subcommand("identify", decorate_identify)
        .mut_subcommand("compress", decorate_many)
        .mut_subcommand("convert", decorate_scalar)
        .mut_subcommand("trim", decorate_many)
        .mut_subcommand("tools", |tools| tools.mut_subcommand("lpl", decorate_many))
        .mut_subcommand("header", |header| {
            header
                .mut_subcommand("remove", decorate_scalar)
                .mut_subcommand("add", decorate_scalar)
                .mut_subcommand("repair", decorate_scalar)
        })
        .mut_subcommand("playlist", |playlist| {
            decorate_many(playlist).mut_arg(FILE, |file| {
                file.help("A game file; an alternative to -i, --input for a .lpl --output")
            })
        })
        // Patches stay behind --patch so their order reads clearly; only the ROM
        // gets the positional form.
        .mut_subcommand("patch", |patch| {
            patch
                .mut_subcommand("apply", |apply| keep_arg_order(apply, decorate_scalar))
                .mut_subcommand("validate", |validate| {
                    keep_arg_order(validate, decorate_scalar)
                })
        })
        // `cheat list FILE`: the ACTION positional already holds index 1.
        // clap lists the required input group before ACTION in the usage line,
        // but the positional FILE follows it, so the usage is spelled out.
        .mut_subcommand("cheat", |cheat| {
            keep_arg_order(cheat, |cheat| decorate_scalar_at(cheat, 2))
                .override_usage("rom-weaver cheat [OPTIONS] <ACTION> <FILE|--input <ROM>>")
        })
}

/// `mut_arg` moves the edited arg to the end, and clap orders help sections by
/// their first arg, so `-i` would drop its section below the others. Re-add the
/// original args in their original order after decorating.
fn keep_arg_order(command: Command, decorate: impl FnOnce(Command) -> Command) -> Command {
    let ids: Vec<clap::Id> = command
        .get_arguments()
        .map(|arg| arg.get_id().clone())
        .collect();
    ids.into_iter().fold(decorate(command), |command, id| {
        command.mut_arg(id, |arg| arg)
    })
}

pub(crate) fn resolve(command: &mut Commands, matches: &ArgMatches) -> Result<(), Error> {
    let Some((_, command_matches)) = matches.subcommand() else {
        return Ok(());
    };

    match command {
        Commands::Probe(args) => resolve_scalar(&mut args.input, command_matches),
        Commands::Extract(args) => resolve_scalar(&mut args.input, command_matches),
        Commands::Checksum(args) => {
            resolve_checksum(&mut args.input, &mut args.more_inputs, command_matches)
        }
        Commands::Ingest(args) => resolve_scalar(&mut args.input, command_matches),
        Commands::Identify(args) => resolve_optional(&mut args.input, command_matches),
        Commands::Compress(args) => resolve_many(&mut args.input, command_matches),
        Commands::Convert(args) => resolve_scalar(&mut args.input, command_matches),
        Commands::Trim(args) => resolve_many(&mut args.input, command_matches),
        Commands::Tools(ToolsCommands::Lpl(args)) => match command_matches.subcommand() {
            Some((_, lpl_matches)) => resolve_many(&mut args.input, lpl_matches),
            None => Ok(()),
        },
        Commands::Header(HeaderCommands::Remove(args)) => {
            resolve_nested_scalar(&mut args.input, command_matches)
        }
        Commands::Header(HeaderCommands::Add(args)) => {
            resolve_nested_scalar(&mut args.input, command_matches)
        }
        Commands::Header(HeaderCommands::Repair(args)) => {
            resolve_nested_scalar(&mut args.input, command_matches)
        }
        Commands::Playlist(args) => {
            if command_matches.contains_id(FILE) && !args.writes_lpl() {
                return Err(Error::raw(
                    ErrorKind::ArgumentConflict,
                    "FILE is only for a .lpl --output; give discs with -i, --input",
                ));
            }
            resolve_many(&mut args.input, command_matches)
        }
        Commands::Patch(PatchCommands::Apply(args)) => match command_matches.subcommand() {
            Some((_, apply_matches)) => resolve_scalar(&mut args.input, apply_matches),
            None => Ok(()),
        },
        Commands::Patch(PatchCommands::Validate(args)) => match command_matches.subcommand() {
            Some((_, validate_matches)) => resolve_scalar(&mut args.input, validate_matches),
            None => Ok(()),
        },
        Commands::Cheat(args) => resolve_scalar(&mut args.input, command_matches),
        _ => Ok(()),
    }
}

fn decorate_scalar(command: Command) -> Command {
    decorate_scalar_at(command, 1)
}

/// `index` is the positional slot FILE takes; a command with its own leading
/// positional (such as `cheat ACTION`) puts FILE after it.
fn decorate_scalar_at(command: Command, index: usize) -> Command {
    // Shared PathBuf fields need a value during clap derivation. Callers MUST
    // resolve the positional alias before dispatch so this placeholder is never used.
    command
        .mut_arg("input", |arg| {
            arg.required(false)
                .default_value_if(FILE, ArgPredicate::IsPresent, PLACEHOLDER_INPUT)
                .hide_default_value(true)
        })
        .arg(file_arg().index(index))
        .group(input_forms())
}

/// `checksum` takes one `-i, --input`, or one or more `FILE`s (as a shell glob expands them).
fn decorate_checksum(command: Command) -> Command {
    decorate_scalar(command).mut_arg(FILE, |arg| {
        arg.action(ArgAction::Append)
            .num_args(1..)
            .help("File input; an alternative to -i, --input. Repeat to hash several files")
    })
}

fn decorate_identify(command: Command) -> Command {
    command.arg(file_arg())
}

fn decorate_many(command: Command) -> Command {
    command
        .mut_arg("input", |arg| arg.required(false))
        .arg(file_arg().action(ArgAction::Append).num_args(1..))
        .group(input_forms())
}

/// A required group, so a missing input names both forms in the error and Usage line.
/// It allows both together: `resolve` reports that conflict with its own message.
fn input_forms() -> ArgGroup {
    ArgGroup::new(INPUT_FORMS)
        .args(["input", FILE])
        .required(true)
        .multiple(true)
}

fn file_arg() -> Arg {
    Arg::new(FILE)
        .value_name("FILE")
        .index(1)
        .value_parser(clap::value_parser!(PathBuf))
        .help("File input; an alternative to -i, --input")
}

fn resolve_scalar(input: &mut PathBuf, matches: &ArgMatches) -> Result<(), Error> {
    let Some(file) = matches.get_one::<PathBuf>(FILE) else {
        return Ok(());
    };
    if matches.value_source("input") == Some(ValueSource::CommandLine) {
        return Err(conflicting_input_forms());
    }
    *input = file.clone();
    Ok(())
}

/// The first `FILE` becomes `input`; the rest, in order, become `more_inputs`.
fn resolve_checksum(
    input: &mut PathBuf,
    more_inputs: &mut Vec<PathBuf>,
    matches: &ArgMatches,
) -> Result<(), Error> {
    let Some(mut files) = matches.get_many::<PathBuf>(FILE) else {
        return Ok(());
    };
    if matches.value_source("input") == Some(ValueSource::CommandLine) {
        return Err(conflicting_input_forms());
    }
    if let Some(first) = files.next() {
        *input = first.clone();
    }
    *more_inputs = files.cloned().collect();
    Ok(())
}

/// Resolves the positional alias of a subcommand nested one level down, such as `header remove`.
fn resolve_nested_scalar(input: &mut PathBuf, matches: &ArgMatches) -> Result<(), Error> {
    match matches.subcommand() {
        Some((_, nested)) => resolve_scalar(input, nested),
        None => Ok(()),
    }
}

fn resolve_optional(input: &mut Option<PathBuf>, matches: &ArgMatches) -> Result<(), Error> {
    let Some(file) = matches.get_one::<PathBuf>(FILE) else {
        return Ok(());
    };
    if input.is_some() {
        return Err(conflicting_input_forms());
    }
    *input = Some(file.clone());
    Ok(())
}

fn resolve_many(input: &mut Vec<PathBuf>, matches: &ArgMatches) -> Result<(), Error> {
    let Some(files) = matches.get_many::<PathBuf>(FILE) else {
        return Ok(());
    };
    let file_indices = matches.indices_of(FILE).expect("FILE values have indices");
    let input_indices = matches.indices_of("input").into_iter().flatten();
    let mut ordered: Vec<(usize, PathBuf)> = input_indices
        .zip(std::mem::take(input))
        .chain(file_indices.zip(files.cloned()))
        .collect();
    ordered.sort_unstable_by_key(|(index, _)| *index);
    *input = ordered.into_iter().map(|(_, path)| path).collect();
    Ok(())
}

fn conflicting_input_forms() -> Error {
    Error::raw(
        ErrorKind::ArgumentConflict,
        "use either FILE or -i, --input, not both",
    )
}
