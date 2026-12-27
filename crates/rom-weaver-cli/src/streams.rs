use std::{
    fs::{self, File},
    io::{self, IsTerminal, Write},
    path::{Path, PathBuf},
    process::ExitCode,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

use rom_weaver_core::{
    OperationStatus, ProgressEvent, ProgressSink, SaveLayout, SaveSystem, SelectionPrompter,
    copy_cancelable, process_cancellation_token,
};
use tracing::trace;

use crate::{
    Commands, HeaderCommands, PatchCommands, Result, RomWeaverError, RunCommandOptions,
    SaveCommands, SaveConvertCommand, WeaveCommands, run_command_outcome,
};

pub(crate) fn decorate(command: clap::Command) -> clap::Command {
    let command = [
        ("extract", "Output directory; - writes the one extracted file to stdout"),
        ("compress", "Output path; - writes the result to stdout (requires --format)"),
        ("convert", "Output path; its extension sets the format. - writes the result to stdout (requires --format)"),
    ]
    .into_iter()
    .fold(command, |command, (name, output_help)| {
        command.mut_subcommand(name, |command| {
            command
                .arg(clap::Arg::new("stdin_name").long("stdin-name").value_name("NAME")
                    .help("Filename for input - (default: stdin.bin); one filename, no directories"))
                .mut_arg("input", |arg| arg.help("Input path; - reads stdin using a temporary file"))
                .mut_arg("output", |arg| arg.help(output_help))
        })
    });
    command
        .mut_subcommand("trim", |command| {
            command.mut_arg("output", |arg| {
                arg.help("Output path; - writes one completed binary file to stdout. Only valid with a single trimmable input")
            })
        })
        .mut_subcommand("legacy-weave-apply", decorate_output)
        .mut_subcommand("patch", |command| {
            command
                .mut_subcommand("apply", decorate_output)
                .mut_subcommand("create", decorate_output)
                .mut_subcommand("undo", decorate_output)
        })
        .mut_subcommand("header", |command| {
            command
                .mut_subcommand("remove", decorate_output)
                .mut_subcommand("add", decorate_output)
                .mut_subcommand("repair", decorate_output)
        })
        .mut_subcommand("weave", |command| {
            command.mut_subcommand("create", |command| {
                command.mut_arg("output", |arg| {
                    arg.help("Where to write the weave, or - for stdout. Name it rom-weaver-weave.json, or add .gz or .zst to compress it")
                })
            })
        })
        .mut_subcommand("save", |command| {
            command
                .mut_subcommand("create", |command| {
                    command.mut_arg("output", |arg| {
                        arg.help("Where to write the new save, or - for stdout. Required unless --dry-run is used")
                    })
                })
                .mut_subcommand("set", decorate_output)
                .mut_subcommand("convert", |command| {
                    command.mut_arg("output", |arg| {
                        arg.help("Where to write the converted save, or - for stdout; a folder for n64-files, or when a memory card holds several saves [default: beside the input]")
                    })
                })
        })
        .mut_subcommand("tools", |command| {
            command.mut_subcommand("ppf-undo", decorate_output)
        })
}

fn decorate_output(command: clap::Command) -> clap::Command {
    command.mut_arg("output", |arg| {
        arg.help("Output path; - writes one completed binary file to stdout")
    })
}

/// A memory card can hold several saves, so standard output might not take them all.
fn writes_one_file_per_save(args: &SaveConvertCommand) -> bool {
    match args.format {
        SaveLayout::Retroarch => args.system == Some(SaveSystem::Gamecube),
        format => format.writes_several_files(),
    }
}

fn stdin_count(command: &Commands) -> usize {
    match command {
        Commands::Extract(args) => usize::from(args.input == Path::new("-")),
        Commands::Compress(args) => args
            .input
            .iter()
            .filter(|path| *path == Path::new("-"))
            .count(),
        Commands::Convert(args) => usize::from(args.input == Path::new("-")),
        _ => 0,
    }
}

fn stdout_requested(command: &Commands) -> bool {
    match command {
        Commands::Extract(args) => args.output == Path::new("-"),
        Commands::Compress(args) => args.output == Path::new("-"),
        Commands::Convert(args) => args.output == Path::new("-"),
        Commands::Patch(PatchCommands::Apply(args)) => {
            args.output.as_deref() == Some(Path::new("-"))
        }
        Commands::Patch(PatchCommands::Create(args)) => {
            args.output.as_deref() == Some(Path::new("-"))
        }
        Commands::Trim(args) => args.output.as_deref() == Some(Path::new("-")),
        Commands::Save(SaveCommands::Set(args)) => args.output.as_deref() == Some(Path::new("-")),
        Commands::Save(SaveCommands::Create(args)) => {
            args.output.as_deref() == Some(Path::new("-"))
        }
        Commands::Bundle(WeaveCommands::Create(args)) => args.output == Path::new("-"),
        Commands::Save(SaveCommands::Convert(args)) => {
            args.output.as_deref() == Some(Path::new("-"))
        }
        Commands::Patch(PatchCommands::Undo(args)) => args.output == Path::new("-"),
        Commands::Header(HeaderCommands::Remove(args)) => args.output == Path::new("-"),
        Commands::Header(HeaderCommands::Add(args)) => args.output == Path::new("-"),
        Commands::Header(HeaderCommands::Repair(args)) => args.output == Path::new("-"),
        _ => false,
    }
}

pub(crate) fn handles(command: &Commands, stdin_name: Option<&str>) -> bool {
    stdin_count(command) != 0 || stdout_requested(command) || stdin_name.is_some()
}

pub(crate) fn run(
    command: Commands,
    options: RunCommandOptions,
    reporter: Arc<dyn ProgressSink>,
    prompter: Arc<dyn SelectionPrompter>,
    stdin_name: Option<&str>,
) -> ExitCode {
    let command_name = crate::CliApp::command_name(&command);
    if let Err(error) = validate(&command, &options, stdin_name) {
        report_error(
            &reporter,
            options.json,
            command_name,
            "cli.invalid_stream",
            &error,
            2,
        );
        return ExitCode::from(2);
    }
    crate::init_logging(options.log_level, options.dep_trace, options.json);
    match run_staged(
        command,
        options,
        Arc::clone(&reporter),
        prompter,
        stdin_name.unwrap_or("stdin.bin"),
    ) {
        Ok(status) => status,
        Err(error) => {
            report_error(
                &reporter,
                options.json,
                command_name,
                "cli.stream",
                &error,
                1,
            );
            ExitCode::FAILURE
        }
    }
}

fn report_error(
    reporter: &Arc<dyn ProgressSink>,
    json: bool,
    command: &str,
    code: &str,
    error: &RomWeaverError,
    status: u8,
) {
    if json {
        let mut event =
            crate::native_output::error_event(command, "stream", code, &error.to_string(), status);
        if event.status == OperationStatus::Failed {
            event.error_kind = Some(error.kind());
            event.error_code = error.code().map(str::to_owned);
            event.error_fields = error.fields_json();
        }
        reporter.emit(event);
    } else {
        let message = error.to_string();
        crate::render::write_stderr(format_args!(
            "error: {}\n",
            crate::render::display_text(crate::render::human_error_text(&message))
        ));
    }
}

#[cfg(test)]
#[path = "../tests/unit/streams.rs"]
mod tests;

fn invalid(message: &str) -> RomWeaverError {
    RomWeaverError::Validation(message.to_string())
}

fn is_missing_format(format: Option<&str>) -> bool {
    format.is_none_or(|format| format.trim().is_empty())
}

fn validate(command: &Commands, options: &RunCommandOptions, name: Option<&str>) -> Result<()> {
    let inputs = stdin_count(command);
    if inputs > 1 {
        return Err(invalid("stdin can be used only once; give one input -"));
    }
    if let Some(name) = name {
        if inputs == 0 {
            return Err(invalid("--stdin-name requires input -"));
        }
        if name.is_empty() || matches!(name, "." | "..") || name.contains(['/', '\\', ':']) {
            return Err(invalid(
                "--stdin-name must be one filename, without directory components",
            ));
        }
    }
    if inputs != 0 && options.dry_run {
        return Err(invalid("--dry-run cannot read stdin; use an input file"));
    }
    if !stdout_requested(command) {
        return Ok(());
    }
    if options.json || options.dry_run {
        return Err(invalid(
            "output - cannot be combined with --json, --jsonl, or --dry-run",
        ));
    }
    // A weave is JSON text, which a terminal can show.
    let writes_text = matches!(command, Commands::Bundle(WeaveCommands::Create(_)));
    if !writes_text && io::stdout().is_terminal() {
        return Err(invalid(
            "refusing to write binary data to a terminal; redirect stdout or use an output path",
        ));
    }
    if let Commands::Compress(args) = command
        && is_missing_format(args.format.as_deref())
    {
        return Err(invalid("compress output - requires --format FORMAT"));
    }
    match command {
        Commands::Convert(args) if is_missing_format(args.format.as_deref()) => {
            return Err(invalid("convert output - requires --format FORMAT"));
        }
        Commands::Patch(PatchCommands::Create(args)) => {
            if args.plan || args.checksum_name {
                return Err(invalid(
                    "patch create output - cannot use --plan or --checksum-name",
                ));
            }
            if is_missing_format(args.format.as_deref()) {
                return Err(invalid("patch create output - requires --format FORMAT"));
            }
        }
        Commands::Patch(PatchCommands::Apply(args)) => {
            if args.tui || args.emit_bundle.is_some() || !args.msu1.is_empty() {
                return Err(invalid(
                    "patch apply output - cannot use --tui, --emit-weave, or --msu1",
                ));
            }
            if !args.no_compress && args.compress_format.is_none() {
                return Err(invalid(
                    "patch apply output - requires --no-compress or --compress-format FORMAT",
                ));
            }
        }
        Commands::Patch(PatchCommands::Undo(args)) => {
            if !args.no_compress && args.compress_format.is_none() {
                return Err(invalid(
                    "PPF undo output - requires --no-compress or --compress-format FORMAT",
                ));
            }
        }
        Commands::Trim(args) if args.in_place || args.extension.is_some() => {
            return Err(invalid(
                "trim output - cannot use --in-place or --extension",
            ));
        }
        Commands::Save(SaveCommands::Set(args)) if args.dry_run => {
            return Err(invalid("output - cannot be combined with --dry-run"));
        }
        Commands::Save(SaveCommands::Create(args)) if args.dry_run => {
            return Err(invalid("output - cannot be combined with --dry-run"));
        }
        Commands::Bundle(WeaveCommands::Create(args)) if args.bundle.is_some() => {
            return Err(invalid(
                "weave create output - cannot use --weave, which writes a second file",
            ));
        }
        Commands::Save(SaveCommands::Convert(args)) if args.format == SaveLayout::N64Files => {
            return Err(invalid(
                "n64-files writes several files; output - takes one",
            ));
        }
        Commands::Save(SaveCommands::Convert(args)) if writes_one_file_per_save(args) => {
            return Err(invalid(
                "this format writes one file per save; output - takes one",
            ));
        }
        _ => {}
    }
    Ok(())
}

fn run_staged(
    mut command: Commands,
    mut options: RunCommandOptions,
    reporter: Arc<dyn ProgressSink>,
    prompter: Arc<dyn SelectionPrompter>,
    stdin_name: &str,
) -> Result<ExitCode> {
    let binary_stdout = stdout_requested(&command);
    let stdin = stdin_count(&command) != 0;
    let staging = StagingDir::new()?;
    let mut reporter = reporter;
    let mut staged_input = None;
    if stdin {
        let input_dir = staging.0.join("input");
        fs::create_dir(&input_dir)?;
        let path = input_dir.join(stdin_name);
        trace!(path = %path.display(), "spooling stream input");
        let mut output = File::create_new(&path)?;
        crate::stdin_input::copy_stdin(&mut output)?;
        drop(output);
        // The staged copy is an internal detail; reports name it `stdin`.
        staged_input = Some(path.display().to_string());
        reporter = Arc::new(StdinPathSink {
            inner: reporter,
            staged: path.display().to_string(),
        });
        match &mut command {
            Commands::Extract(args) => args.input = path,
            Commands::Convert(args) => args.input = path,
            Commands::Compress(args) => {
                for input in &mut args.input {
                    if input == Path::new("-") {
                        *input = path.clone();
                    }
                }
            }
            _ => unreachable!("only extract, compress, and convert accept stream inputs"),
        }
    }
    if !binary_stdout {
        return Ok(ExitCode::from(
            run_command_outcome(command, options, reporter, prompter).exit_code,
        ));
    }

    options.interactive_selection_enabled = false;
    let out_dir = staging.0.join("output");
    fs::create_dir(&out_dir)?;
    let payload = out_dir.join("payload");
    let mut fallback = None;
    match &mut command {
        Commands::Extract(args) => args.output = out_dir.clone(),
        Commands::Compress(args) => args.output = payload.clone(),
        Commands::Convert(args) => args.output = payload.clone(),
        Commands::Patch(PatchCommands::Apply(args)) => args.output = Some(payload.clone()),
        Commands::Patch(PatchCommands::Create(args)) => {
            args.output = Some(payload.clone());
            fallback = Some(payload.clone());
        }
        Commands::Trim(args) => {
            args.output = Some(payload.clone());
            fallback = Some(payload.clone());
        }
        Commands::Header(HeaderCommands::Remove(args)) => args.output = payload.clone(),
        Commands::Header(HeaderCommands::Add(args)) => args.output = payload.clone(),
        Commands::Header(HeaderCommands::Repair(args)) => args.output = payload.clone(),
        Commands::Save(SaveCommands::Set(args)) => {
            args.output = Some(payload.clone());
        }
        Commands::Save(SaveCommands::Create(args)) => args.output = Some(payload.clone()),
        // This name writes plain JSON and draws no warning about the file name.
        Commands::Bundle(WeaveCommands::Create(args)) => {
            args.output = out_dir.join("rom-weaver-weave.json");
        }
        Commands::Save(SaveCommands::Convert(args)) => {
            args.output = Some(payload.clone());
            fallback = Some(payload.clone());
        }
        Commands::Patch(PatchCommands::Undo(args)) => {
            args.output = payload.clone();
            fallback = Some(payload.clone());
        }
        _ => unreachable!("stream outputs are checked before staging"),
    }
    let terminal = Arc::new(Mutex::new(None));
    let sink = Arc::new(BinaryProgressSink {
        reporter,
        terminal: Arc::clone(&terminal),
    });
    let outcome = run_command_outcome(command, options, sink, prompter);
    if outcome.exit_code != 0 {
        return Ok(ExitCode::from(outcome.exit_code));
    }
    let terminal = terminal.lock().unwrap_or_else(|error| error.into_inner());
    // The success report is withheld to keep stdout for the output, so its warnings go to stderr.
    if let Some(event) = terminal.as_ref() {
        crate::render::write_report_warnings(event, |warning| match &staged_input {
            Some(staged) => warning.replace(staged, "stdin"),
            None => warning.to_owned(),
        });
    }
    let fallback_files = fallback.map(|path| vec![serde_json::json!({ "path": path })]);
    let files = terminal
        .as_ref()
        .and_then(|event: &ProgressEvent| event.details.as_ref())
        .and_then(|details| details.get("emitted_files"))
        .and_then(serde_json::Value::as_array)
        .or(fallback_files.as_ref())
        .ok_or_else(|| invalid("output - needs a reported output file"))?;
    if files.len() != 1 {
        return Err(invalid(
            "output - requires exactly one final file; use --select for one archive member or an output directory",
        ));
    }
    let path = files[0]
        .get("path")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| invalid("output - needs a reported output path"))?;
    if !Path::new(path).try_exists()? {
        let label = terminal
            .as_ref()
            .map_or("operation reported no output", |event| event.label.as_str());
        return Err(invalid(&format!("output - produced no file: {label}")));
    }
    let path = fs::canonicalize(path)?;
    if !path.starts_with(fs::canonicalize(&out_dir)?) || !path.is_file() {
        return Err(invalid(
            "output - requires a regular file inside the output directory",
        ));
    }
    if path.extension().is_some_and(|extension| {
        extension.eq_ignore_ascii_case("cue") || extension.eq_ignore_ascii_case("gdi")
    }) {
        return Err(invalid(
            "disc sheets need companion files; use an output directory",
        ));
    }
    trace!(path = %path.display(), "copying completed binary output to stdout");
    let mut source = File::open(path)?;
    match copy_cancelable(
        &mut source,
        &mut stdout_writer(),
        &process_cancellation_token(),
    ) {
        Ok(_) => Ok(ExitCode::SUCCESS),
        Err(RomWeaverError::Io(error)) if error.kind() == io::ErrorKind::BrokenPipe => {
            Ok(ExitCode::SUCCESS)
        }
        Err(error) => Err(error),
    }
}

#[cfg(not(unix))]
fn stdout_writer() -> impl Write {
    io::stdout().lock()
}

#[cfg(unix)]
fn stdout_writer() -> impl Write {
    // SAFETY: fpathconf only queries the borrowed stdout descriptor.
    let atomic_limit = unsafe { libc::fpathconf(libc::STDOUT_FILENO, libc::_PC_PIPE_BUF) };
    PollStdout {
        _lock: io::stdout().lock(),
        write_limit: usize::try_from(atomic_limit)
            .ok()
            .filter(|limit| *limit > 0)
            .unwrap_or(512),
    }
}

#[cfg(unix)]
struct PollStdout {
    _lock: io::StdoutLock<'static>,
    write_limit: usize,
}

#[cfg(unix)]
impl Write for PollStdout {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        if buffer.is_empty() {
            return Ok(0);
        }
        crate::stdout_output::ensure_open()?;
        let token = process_cancellation_token();
        loop {
            if token.is_cancelled() {
                // Interrupted would make write_all retry; the copier restores Cancelled instead.
                return Err(io::Error::other(RomWeaverError::Cancelled));
            }
            let mut descriptor = libc::pollfd {
                fd: libc::STDOUT_FILENO,
                events: libc::POLLOUT,
                revents: 0,
            };
            // SAFETY: descriptor points to one initialized pollfd for the duration of poll.
            let ready = unsafe { libc::poll(&mut descriptor, 1, 100) };
            if ready < 0 {
                let error = io::Error::last_os_error();
                if error.kind() == io::ErrorKind::Interrupted {
                    continue;
                }
                return Err(error);
            }
            if ready == 0 {
                continue;
            }
            // FIFO output MUST stay within its atomic write limit: a larger write can block
            // after poll reports room. The stdout lock serializes this process's binary writer.
            let count = buffer.len().min(self.write_limit);
            // SAFETY: buffer is readable for count bytes and stdout is a borrowed descriptor.
            let written =
                unsafe { libc::write(libc::STDOUT_FILENO, buffer.as_ptr().cast(), count) };
            if written < 0 {
                let error = io::Error::last_os_error();
                if error.kind() == io::ErrorKind::Interrupted {
                    continue;
                }
                return Err(error);
            }
            return Ok(written as usize);
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        // Raw descriptor writes leave no Rust stdout buffer to flush.
        Ok(())
    }
}

/// Replaces the private staged stdin path in report labels with `stdin`.
struct StdinPathSink {
    inner: Arc<dyn ProgressSink>,
    staged: String,
}

impl ProgressSink for StdinPathSink {
    fn emit(&self, mut event: ProgressEvent) {
        if event.label.contains(&self.staged) {
            event.label = event.label.replace(&self.staged, "stdin");
        }
        self.inner.emit(event);
    }
}

struct BinaryProgressSink {
    reporter: Arc<dyn ProgressSink>,
    terminal: Arc<Mutex<Option<ProgressEvent>>>,
}

impl ProgressSink for BinaryProgressSink {
    fn emit(&self, event: ProgressEvent) {
        if event.status == OperationStatus::Succeeded {
            if matches!(
                event.command.as_str(),
                "extract"
                    | "compress"
                    | "convert"
                    | "patch-apply"
                    | "patch-create"
                    | "trim"
                    | "save-set"
                    | "save-create"
                    | "save-convert"
                    | "weave-create"
                    | "patch-undo"
                    | "header-remove"
                    | "header-add"
                    | "header-repair"
            ) {
                *self
                    .terminal
                    .lock()
                    .unwrap_or_else(|error| error.into_inner()) = Some(event);
            }
            return;
        }
        self.reporter.emit(event);
    }
}

struct StagingDir(PathBuf);

impl StagingDir {
    fn new() -> Result<Self> {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let builder = fs::DirBuilder::new();
        #[cfg(unix)]
        let builder = {
            use std::os::unix::fs::DirBuilderExt;
            let mut builder = builder;
            builder.mode(0o700);
            builder
        };
        loop {
            let sequence = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "rom-weaver-stream-{}-{sequence}",
                std::process::id()
            ));
            let created =
                rom_weaver_core::with_output_creation(&process_cancellation_token(), || {
                    let created = builder.create(&path);
                    if created.is_ok() {
                        // Drop is skipped by the forced second-interrupt exit; register for removal there.
                        rom_weaver_core::register_live_temp_dir(&path);
                    }
                    Ok(created)
                })?;
            match created {
                Ok(()) => {
                    trace!(path = %path.display(), "created private stream staging directory");
                    return Ok(Self(path));
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error.into()),
            }
        }
    }
}

impl Drop for StagingDir {
    fn drop(&mut self) {
        // Unregister only after removal so a forced exit mid-remove still finds the path.
        if let Err(error) = fs::remove_dir_all(&self.0) {
            tracing::warn!(path = %self.0.display(), %error, "failed to remove stream staging directory");
        }
        rom_weaver_core::unregister_live_temp_dir(&self.0);
    }
}
