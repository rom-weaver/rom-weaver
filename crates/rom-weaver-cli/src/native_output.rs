use std::{collections::HashMap, ffi::OsString, process::ExitCode, sync::Mutex};

use rom_weaver_core::{
    OperationFamily, OperationReport, OperationStatus, ProgressEvent, ProgressSink,
    RomWeaverErrorKind,
};
use serde_json::{Value, json};

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) enum OutputMode {
    #[default]
    Human,
    Json,
    JsonLines,
}

impl OutputMode {
    pub(crate) fn from_args(args: &[OsString]) -> Self {
        args.iter()
            .skip(1)
            .take_while(|arg| *arg != "--")
            .fold(Self::Human, |mode, arg| match arg.to_str() {
                // `--json=VALUE` is a clap usage error, which still has to
                // come out in the format the caller asked for.
                Some(arg) if arg == "--json" || arg.starts_with("--json=") => Self::Json,
                Some(arg) if arg == "--jsonl" || arg.starts_with("--jsonl=") => Self::JsonLines,
                _ => mode,
            })
    }

    pub(crate) fn is_json(self) -> bool {
        self != Self::Human
    }
}

type ProgressBuckets = HashMap<(String, String, Option<String>), Option<u8>>;

pub(crate) struct JsonReporter {
    mode: OutputMode,
    progress: bool,
    verbose: bool,
    reports: Mutex<Vec<ProgressEvent>>,
    progress_buckets: Mutex<ProgressBuckets>,
}

impl JsonReporter {
    pub(crate) fn new(mode: OutputMode, progress: bool, verbose: bool) -> Self {
        Self {
            mode,
            progress,
            verbose,
            reports: Mutex::new(Vec::new()),
            progress_buckets: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn finish(&self, status: ExitCode) -> ExitCode {
        let reports = std::mem::take(
            &mut *self
                .reports
                .lock()
                .unwrap_or_else(|error| error.into_inner()),
        );
        if self.mode == OutputMode::Json {
            write_json(&document(reports, exit_code(status)));
        } else if let Some(event) = stream_exit_event(reports.last(), exit_code(status)) {
            write_json(&event);
        }
        status
    }

    fn progress_changed(&self, event: &ProgressEvent) -> bool {
        let key = (
            event.command.clone(),
            event.stage.clone(),
            event.format.clone(),
        );
        let bucket = event
            .percent
            .filter(|percent| percent.is_finite())
            .map(|percent| (percent.clamp(0.0, 100.0) as u8) / 10);
        let mut buckets = self
            .progress_buckets
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if buckets
            .get(&key)
            .is_some_and(|previous| *previous >= bucket)
        {
            return false;
        }
        buckets.insert(key, bucket);
        true
    }
}

impl ProgressSink for JsonReporter {
    fn emit(&self, event: ProgressEvent) {
        let event = normalize_event(event);
        if matches!(
            event.status,
            OperationStatus::Pending | OperationStatus::Running
        ) {
            if self.progress {
                if self.mode == OutputMode::JsonLines {
                    write_json(&event);
                } else if self.progress_changed(&event) {
                    write_stderr_json(&event);
                }
            }
            return;
        }
        if let Some(warnings) = event
            .details
            .as_ref()
            .and_then(|details| details.get("warnings"))
            .and_then(Value::as_array)
        {
            for warning in warnings.iter().filter_map(Value::as_str) {
                diagnostic(true, "WARN", &event.command, warning);
            }
        }
        if self.verbose {
            write_stderr_json(&json!({
                "level": "INFO",
                "fields": {
                    "command": event.command,
                    "message": event.label,
                    "status": event.status,
                    "elapsed_ms": event.elapsed_ms,
                },
            }));
        }
        if self.mode == OutputMode::JsonLines {
            write_json(&event);
        }
        let mut reports = self
            .reports
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if self.mode == OutputMode::JsonLines {
            reports.clear();
        }
        reports.push(event);
    }
}

fn stream_exit_event(last: Option<&ProgressEvent>, exit_code: u8) -> Option<ProgressEvent> {
    if exit_code == 0
        || last.is_some_and(|event| {
            event
                .details
                .as_ref()
                .and_then(|details| details.get("error")?.get("exit_code")?.as_u64())
                .unwrap_or(u64::from(event.status.exit_code()))
                == u64::from(exit_code)
        })
    {
        return None;
    }
    let command = last.map_or("cli", |event| event.command.as_str());
    let (stage, code, message) = if exit_code == 130 {
        ("cancel", "operation.cancelled", "operation cancelled")
    } else {
        ("complete", "operation.failed", "command failed")
    };
    Some(error_event(command, stage, code, message, exit_code))
}

// Native streams MUST agree with the cancellation exit code even when a shared pipeline
// reports a cancelled error through its generic failed-report path.
fn normalize_event(mut event: ProgressEvent) -> ProgressEvent {
    if event.status == OperationStatus::Failed
        && event.error_kind == Some(RomWeaverErrorKind::Cancelled)
    {
        event.status = OperationStatus::Cancelled;
        if let Some(error) = event
            .details
            .as_mut()
            .and_then(|details| details.get_mut("error"))
            .and_then(Value::as_object_mut)
        {
            error.insert("code".to_string(), json!("operation.cancelled"));
            error.insert("exit_code".to_string(), json!(130));
        }
    }
    let exit_code = event.status.exit_code();
    if exit_code != 0 {
        let error = report_error(&event, exit_code);
        let details = event.details.get_or_insert_with(|| json!({}));
        if let Some(details) = details.as_object_mut() {
            details.insert("error".to_string(), error);
        }
    }
    event
}

fn document(reports: Vec<ProgressEvent>, exit_code: u8) -> Value {
    let command = reports.last().map_or("cli", |event| event.command.as_str());
    let fallback = match exit_code {
        0 => result_event(command, "complete", "command completed", None),
        130 => error_event(
            command,
            "cancel",
            "operation.cancelled",
            "operation cancelled",
            130,
        ),
        code => error_event(
            command,
            "complete",
            "operation.failed",
            "command failed",
            code,
        ),
    };
    let selected = reports.iter().rev().find(|event| {
        event.status.exit_code() == exit_code
            || event
                .details
                .as_ref()
                .and_then(|details| details.get("error")?.get("exit_code")?.as_u64())
                == Some(u64::from(exit_code))
    });
    let event = selected.unwrap_or(&fallback);
    let mut value = json!(event);
    value["schema_version"] = json!(1);
    value["exit_code"] = json!(exit_code);
    value["error"] = report_error(event, exit_code);
    let mut warnings = Vec::new();
    for event in &reports {
        if let Some(items) = event
            .details
            .as_ref()
            .and_then(|details| details.get("warnings"))
            .and_then(Value::as_array)
        {
            for warning in items {
                if !warnings.contains(warning) {
                    warnings.push(warning.clone());
                }
            }
        }
    }
    value["warnings"] = json!(warnings);
    if reports.len() > 1 || (selected.is_none() && !reports.is_empty()) {
        value["reports"] = json!(reports);
    }
    value
}

fn report_error(event: &ProgressEvent, exit_code: u8) -> Value {
    if exit_code == 0 {
        return Value::Null;
    }
    if let Some(error) = event
        .details
        .as_ref()
        .and_then(|details| details.get("error"))
    {
        return error.clone();
    }
    let code = event
        .error_code
        .as_deref()
        .filter(|code| !code.is_empty())
        .unwrap_or(match event.status {
            OperationStatus::Unsupported => "operation.unsupported",
            OperationStatus::Cancelled => "operation.cancelled",
            _ => "operation.failed",
        });
    json!({ "code": code, "message": event.label, "exit_code": exit_code })
}

pub(crate) fn result_event(
    command: &str,
    stage: &str,
    label: &str,
    details: Option<Value>,
) -> ProgressEvent {
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        None,
        stage,
        label,
        Some(100.0),
        None,
    );
    report.details = details;
    report.into_event(command)
}

pub(crate) fn error_event(
    command: &str,
    stage: &str,
    code: &str,
    message: &str,
    exit_code: u8,
) -> ProgressEvent {
    let mut report = OperationReport::failed(OperationFamily::Command, None, stage, message, None);
    if exit_code == 130 {
        report.status = OperationStatus::Cancelled;
    }
    report.details = Some(json!({
        "error": { "code": code, "message": message, "exit_code": exit_code },
    }));
    report.into_event(command)
}

pub(crate) fn print_event(mode: OutputMode, event: ProgressEvent, code: u8) -> ExitCode {
    if mode == OutputMode::Json {
        write_json(&document(vec![event], code));
    } else {
        write_json(&event);
    }
    ExitCode::from(code)
}

pub(crate) fn print_error(
    mode: OutputMode,
    command: &str,
    stage: &str,
    code: &str,
    message: &str,
    status: u8,
) -> ExitCode {
    if mode.is_json() {
        return print_event(
            mode,
            error_event(command, stage, code, message, status),
            status,
        );
    }
    crate::render::write_stderr(format_args!(
        "error: {}\n",
        crate::render::display_text(message)
    ));
    ExitCode::from(status)
}

/// Names that only ever appear as hidden subcommands. clap lists every
/// subcommand in a missing-subcommand error, hidden ones included.
fn hidden_only_subcommand_names() -> std::collections::HashSet<String> {
    fn walk(
        command: &clap::Command,
        hidden: &mut std::collections::HashSet<String>,
        visible: &mut std::collections::HashSet<String>,
    ) {
        for subcommand in command.get_subcommands() {
            let names = if subcommand.is_hide_set() {
                &mut *hidden
            } else {
                &mut *visible
            };
            names.insert(subcommand.get_name().to_string());
            walk(subcommand, hidden, visible);
        }
    }
    let (mut hidden, mut visible) = Default::default();
    walk(&crate::cli::cli_command(), &mut hidden, &mut visible);
    hidden.retain(|name| !visible.contains(name));
    hidden
}

fn without_hidden_subcommands(mut error: clap::Error) -> clap::Error {
    use clap::error::{ContextKind, ContextValue};
    if error.kind() != clap::error::ErrorKind::MissingSubcommand {
        return error;
    }
    let Some(ContextValue::Strings(names)) = error.get(ContextKind::ValidSubcommand).cloned()
    else {
        return error;
    };
    let hidden = hidden_only_subcommand_names();
    let visible = names
        .into_iter()
        .filter(|name| !hidden.contains(name))
        .collect();
    error.insert(ContextKind::ValidSubcommand, ContextValue::Strings(visible));
    error
}

pub(crate) fn print_argument_result(error: clap::Error, mode: OutputMode) -> ExitCode {
    let code = error.exit_code() as u8;
    let error = without_hidden_subcommands(error);
    if !mode.is_json() {
        // Help and version go to stdout; usage errors go to stderr.
        let printed = if code == 0 {
            crate::stdout_output::ensure_open().and_then(|()| error.print())
        } else {
            error.print()
        };
        if let Err(failure) = printed
            && code == 0
        {
            crate::stdout_output::record_error(failure);
        }
        return ExitCode::from(code);
    }
    let kind = error.kind();
    let message = error.render().to_string();
    if code != 0 {
        return print_error(
            mode,
            "cli",
            "arguments",
            "cli.invalid_arguments",
            &message,
            code,
        );
    }
    if kind == clap::error::ErrorKind::DisplayVersion {
        return print_event(
            mode,
            result_event(
                "version",
                "version",
                "version",
                Some(json!({
                    "name": "rom-weaver", "version": env!("CARGO_PKG_VERSION"),
                })),
            ),
            0,
        );
    }
    print_asset(mode, "help", "text", &message)
}

pub(crate) fn print_asset(
    mode: OutputMode,
    command: &str,
    format: &str,
    content: &str,
) -> ExitCode {
    if !mode.is_json() {
        crate::stdout_output::write(format_args!("{content}"));
        return ExitCode::SUCCESS;
    }
    print_event(
        mode,
        result_event(
            command,
            "generate",
            "generated content",
            Some(json!({
                "content": content, "content_format": format,
            })),
        ),
        0,
    )
}

pub(crate) fn diagnostic(json: bool, level: &str, command: &str, message: &str) {
    if json {
        write_stderr_json(
            &json!({ "level": level, "fields": { "command": command, "message": message } }),
        );
    } else {
        let prefix = match level {
            "WARN" => "warning",
            "ERROR" => "error",
            _ => command,
        };
        crate::render::write_stderr(format_args!(
            "{prefix}: {}\n",
            crate::render::display_text(message)
        ));
    }
}

pub(crate) fn write_json(value: &impl serde::Serialize) {
    match serde_json::to_string(value) {
        Ok(value) => crate::stdout_output::write(format_args!("{value}\n")),
        Err(error) => diagnostic(
            true,
            "ERROR",
            "cli",
            &format!("cannot serialize output: {error}"),
        ),
    }
}

fn write_stderr_json(value: &impl serde::Serialize) {
    match serde_json::to_string(value) {
        Ok(value) => crate::render::write_stderr(format_args!("{value}\n")),
        Err(_) => crate::render::write_stderr(format_args!(
            "{{\"level\":\"ERROR\",\"fields\":{{\"message\":\"cannot serialize diagnostic\"}}}}\n"
        )),
    }
}

pub(crate) fn exit_code(status: ExitCode) -> u8 {
    if status == ExitCode::SUCCESS {
        return 0;
    }
    if status == ExitCode::from(2) {
        return 2;
    }
    if status == ExitCode::from(130) {
        return 130;
    }
    1
}

#[cfg(test)]
#[path = "../tests/unit/native_output.rs"]
mod tests;
