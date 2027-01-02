//! Per-command terminal renderers. Each reads the succeeded event's `details`/`label` by field name
//! (the same convention the webapp uses) and falls back to the label when its expected shape is absent.

use rom_weaver_core::ProgressEvent;
use serde_json::{Map, Value};

use super::{Surface, human_error_text, humanize_bytes};
use crate::compress_trim_batch::{trim_failure_parts, trim_failure_summary};

#[derive(Default)]
pub(super) struct OutputSelection {
    explicit_output: Option<std::path::PathBuf>,
    suppress_files: bool,
    probe: bool,
    /// The `checksum` input as given, to name the archive a hashed member came from.
    checksum_input: Option<std::path::PathBuf>,
    checksum_no_extract: bool,
}

impl OutputSelection {
    pub(super) fn for_command(command: &crate::Commands) -> Self {
        use crate::{Commands, HeaderCommands, PatchCommands, SaveCommands, WeaveCommands};
        let mut selection = Self::default();
        selection.explicit_output = match command {
            Commands::Compress(args) => Some(args.output.clone()),
            Commands::Convert(args) => Some(args.output.clone()),
            Commands::Playlist(args) => args.output.clone(),
            Commands::Patch(PatchCommands::Apply(args)) => args.output.clone(),
            Commands::Patch(PatchCommands::Create(args)) => args.output.clone(),
            Commands::Bundle(WeaveCommands::Create(args)) => Some(args.output.clone()),
            Commands::Save(SaveCommands::Create(args)) => args.output.clone(),
            Commands::Save(SaveCommands::Set(args)) => args.output.clone(),
            // For `n64-files` or several card saves, `-o` is a folder, so every file is listed.
            Commands::Save(SaveCommands::Convert(args)) => args.output.clone(),
            Commands::Patch(PatchCommands::Undo(args)) => Some(args.output.clone()),
            Commands::Header(HeaderCommands::Remove(args)) => Some(args.output.clone()),
            Commands::Header(HeaderCommands::Add(args)) => Some(args.output.clone()),
            Commands::Header(HeaderCommands::Repair(args)) => Some(args.output.clone()),
            Commands::Trim(args) => {
                selection.suppress_files = args.in_place;
                args.output.clone()
            }
            Commands::Checksum(args) => {
                selection.probe = args.probe;
                selection.checksum_input = Some(args.input.clone());
                selection.checksum_no_extract = args.no_extract;
                None
            }
            Commands::Extract(args) => {
                selection.probe = args.probe;
                None
            }
            _ => None,
        };
        selection
    }

    #[cfg(test)]
    pub(super) fn with_explicit_output(output: &str) -> Self {
        Self {
            explicit_output: Some(output.into()),
            ..Self::default()
        }
    }

    /// True when `-o/--output` names a file (not stdout or an in-place rewrite).
    fn names_output_file(&self) -> bool {
        !self.suppress_files
            && self
                .explicit_output
                .as_deref()
                .is_some_and(|output| output != std::path::Path::new("-"))
    }

    fn shows_file(&self, file: &Value) -> bool {
        if self.suppress_files {
            return false;
        }
        let Some(output) = &self.explicit_output else {
            return true;
        };
        if output == std::path::Path::new("-") {
            return false;
        }
        let Some(path) = file.get("path").and_then(Value::as_str) else {
            return false;
        };
        let output = std::fs::canonicalize(output).unwrap_or_else(|_| output.clone());
        let path = std::fs::canonicalize(path).unwrap_or_else(|_| path.into());
        // Emitted paths are lossy UTF-8, so a non-UTF-8 `-o` name only matches when compared lossily.
        output.to_string_lossy() != path.to_string_lossy()
    }
}

pub(super) fn render_success(
    surface: &Surface,
    event: &ProgressEvent,
    selection: &OutputSelection,
) {
    if let Some(audit) = event
        .details
        .as_ref()
        .and_then(|details| details.get("audit"))
    {
        return render_audit(surface, event, audit);
    }
    if is_dry_run(event) && save_editor_details(event).is_none() {
        return render_dry_run(surface, event);
    }
    match event.command.as_str() {
        "probe" => render_container_or_patch(surface, event),
        "trim" if !has_emitted_files(event) => render_no_write(surface, event),
        "trim" | "extract" | "compress" | "convert" | "playlist" | "patch-apply"
        | "weave-create" | "save-convert" | "patch-undo" | "rename" | "header-remove"
        | "header-add" | "header-repair" => {
            render_emitted_files(surface, event, selection);
        }
        "patch-create" => render_patch_create(surface, event, selection),
        "patch-validate" => label_line(surface, event),
        "weave-parse" => render_weave_parse(surface, event),
        "checksum" => render_checksum(surface, event, selection),
        "database" if changes_database(event) => {
            surface.diagnostics().line(&database_change_line(event));
        }
        "database" => render_database(surface, event),
        "identify" => render_identify(surface, event),
        "setup" => label_line(&surface.diagnostics(), event),
        "verify" => render_verify(surface, event),
        "cheat" => render_cheat_list(surface, event),
        "save-identify" => render_save_identify(surface, event),
        "save-inspect" => render_save_inspect(surface, event),
        "save-list-games" => render_save_games(surface, event),
        "save-get" => label_line(surface, event),
        "save-set" | "save-create" if is_save_preview(event) => render_save_result(surface, event),
        "save-set" | "save-create" if !has_emitted_files(event) => render_no_write(surface, event),
        "save-set" | "save-create" => {
            if is_unchanged_save_copy(event) {
                render_no_write(surface, event);
            }
            render_emitted_files(surface, event, selection);
        }
        "save-export-schema" => render_save_schema(surface, event),
        _ => render_details_or_label(surface, event),
    }
}

/// The formats to choose from, or the patch that was written.
fn render_patch_create(surface: &Surface, event: &ProgressEvent, selection: &OutputSelection) {
    let has_candidates = event
        .details
        .as_ref()
        .and_then(|details| details.get("patch_create_format_candidates"))
        .is_some();
    if has_candidates {
        render_candidates(surface, event);
    } else {
        render_emitted_files(surface, event, selection);
    }
}

/// The canonical command, with a space between a command group and its subcommand, as in
/// `patch apply`. Events join a group and its subcommand with `-`.
pub(super) fn command_spelling(command: &str) -> String {
    for group in ["patch", "weave", "save", "header"] {
        if let Some(subcommand) = command
            .strip_prefix(group)
            .and_then(|rest| rest.strip_prefix('-'))
        {
            return format!("{group} {subcommand}");
        }
    }
    command.to_string()
}

/// `setup` and the `database` subcommands that install or remove packs. What they did is a
/// diagnostic, not a requested result.
pub(super) fn changes_database(event: &ProgressEvent) -> bool {
    event.command == "setup"
        || (event.command == "database"
            && matches!(event.stage.as_str(), "install-group" | "import" | "remove"))
}

/// Whether `render_success` puts this event's result on stderr.
pub(super) fn states_result_on_stderr(event: &ProgressEvent) -> bool {
    let reports_change_without_files =
        matches!(event.command.as_str(), "trim" | "save-set" | "save-create")
            && !has_emitted_files(event);
    let is_preview = is_dry_run(event) || is_save_preview(event);
    changes_database(event) || (reports_change_without_files && !is_preview)
}

/// One `wrote PATH (size, codec)` diagnostic per emitted file accepted by `include`.
fn wrote_lines(event: &ProgressEvent, include: impl Fn(&Value) -> bool) -> Vec<String> {
    let Some(files) = event
        .details
        .as_ref()
        .and_then(|details| details.get("emitted_files"))
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };
    // Only `compress`, `convert`, and `patch-create` set `format` to the written format. Elsewhere it names an
    // input or the command. Trim reports `output_format` only when the input is an Xbox ISO (XISO).
    let output_format = match event.command.as_str() {
        "compress" | "convert" | "patch-create" => event.format.as_deref(),
        "trim" => event
            .details
            .as_ref()
            .and_then(|details| details.get("output_format"))
            .and_then(Value::as_str),
        _ => None,
    };
    let codec = event
        .details
        .as_ref()
        .and_then(|details| details.get("compression"))
        .and_then(|compression| compression.get("codec"))
        .and_then(Value::as_str)
        .or(output_format);
    let kind = codec.map(|codec| format!(", {codec}")).unwrap_or_default();
    let command = command_spelling(&event.command);
    files
        .iter()
        .filter(|file| include(file))
        .map(|file| {
            let path = emitted_file_path(file);
            let size = size_field(file, "size_bytes");
            format!("{command}: wrote {path} ({size}{kind})")
        })
        .collect()
}

/// Commands that confirm an explicit `-o/--output` write on stderr.
const CONFIRMED_OUTPUT_COMMANDS: &[&str] = &[
    "trim",
    "patch-apply",
    "patch-create",
    "compress",
    "convert",
    "playlist",
    "weave-create",
    "save-convert",
    "save-create",
    "save-set",
    "patch-undo",
    "header-remove",
    "header-add",
    "header-repair",
];

/// `wrote PATH (size, codec)` lines for `-o/--output` files that `shows_file` hides from stdout.
pub(super) fn output_confirmation_lines(
    event: &ProgressEvent,
    selection: &OutputSelection,
) -> Vec<String> {
    let confirms_write = !is_dry_run(event)
        && CONFIRMED_OUTPUT_COMMANDS.contains(&event.command.as_str())
        && selection.names_output_file();
    if !confirms_write {
        return Vec::new();
    }
    wrote_lines(event, |file| !selection.shows_file(file))
}

pub(super) fn render_verbose(surface: &Surface, event: &ProgressEvent) {
    let diagnostics = surface.diagnostics();
    if is_dry_run(event) || is_save_preview(event) {
        return;
    }
    render_verbose_summary(&diagnostics, event);
    render_verbose_details(&diagnostics, event);
    if let Some(elapsed) = event.elapsed_ms {
        diagnostics.line(&format!(
            "{}: finished in {}",
            command_spelling(&event.command),
            format_elapsed_ms(elapsed)
        ));
    }
}

/// The verbose line(s) that say what the command did: each file it wrote, the
/// game count for a save listing, or else its label.
fn render_verbose_summary(diagnostics: &Surface, event: &ProgressEvent) {
    if has_emitted_files(event) {
        render_verbose_emitted_files(diagnostics, event);
    } else if event.command == "save-list-games" {
        // The label is the whole listing, which `render_save_games` already prints to stdout.
        if let Some(games) = save_editor_details(event)
            .and_then(|save| save.get("games"))
            .and_then(Value::as_array)
        {
            diagnostics.line(&format!("save list-games: {} game(s)", games.len()));
        }
    } else if !event.label.is_empty()
        && !matches!(
            event.command.as_str(),
            "trim" | "save-set" | "save-create" | "verify"
        )
        && !changes_database(event)
    {
        let command = command_spelling(&event.command);
        diagnostics.line(&format!("{command}: {}", event.label));
    }
}

fn render_verbose_emitted_files(diagnostics: &Surface, event: &ProgressEvent) {
    for line in wrote_lines(event, |_| true) {
        diagnostics.line(&line);
    }
}

/// The command-specific detail lines `--verbose` adds after the summary.
fn render_verbose_details(diagnostics: &Surface, event: &ProgressEvent) {
    let Some(details) = event.details.as_ref() else {
        return;
    };
    match event.command.as_str() {
        "probe" => {
            let container = details.get("container").unwrap_or(details);
            for field in ["recommended_compress_format", "reason"] {
                if let Some(value) = container.get(field).and_then(Value::as_str) {
                    diagnostics.line(&format!("probe: {}: {value}", humanize_key(field)));
                }
            }
        }
        "patch-validate" => {
            render_object(diagnostics, details);
        }
        _ => {}
    }
}

/// What an install, import, update, or removal did. An import names its platform, or counts them.
fn database_change_line(event: &ProgressEvent) -> String {
    let details = event.details.as_ref();
    let list = |key: &str| details.and_then(|details| details.get(key)?.as_array());
    let Some(imported) = list("imported") else {
        return event.label.clone();
    };
    let games: u64 = imported
        .iter()
        .filter_map(|system| system.get("games")?.as_u64())
        .sum();
    let mut line = match imported.as_slice() {
        [system] => format!(
            "installed the {} pack ({games} game(s))",
            string_field(system, "platform")
        ),
        systems => format!("installed {} packs ({games} game(s))", systems.len()),
    };
    let built_in = list("skipped_opengood").map_or(0, Vec::len);
    if built_in > 0 {
        line.push_str(&format!(
            "; left {built_in} platform(s) that rom-weaver already covers"
        ));
    }
    line
}

/// The verdict, then the size and each SHA-1 once. The label repeats the hashes and the warning.
fn render_verify(surface: &Surface, event: &ProgressEvent) {
    let Some(chd) = event
        .details
        .as_ref()
        .and_then(|details| details.get("chd"))
    else {
        return label_line(surface, event);
    };
    let verified = chd.get("sha1_verified").and_then(Value::as_bool) == Some(true);
    surface.line(&verify_verdict(event, verified));
    let mut pairs = vec![("Data size".to_string(), size_field(chd, "logical_bytes"))];
    let hashes: &[(&str, &str)] = if verified {
        &[("Data SHA-1", "raw_sha1"), ("Overall SHA-1", "sha1")]
    } else {
        &[("Computed data SHA-1", "computed_raw_sha1")]
    };
    for (name, key) in hashes.iter().chain(&[("Parent SHA-1", "parent_sha1")]) {
        if let Some(hash) = nonempty_string_field(chd, key) {
            pairs.push(((*name).to_string(), hash));
        }
    }
    surface.key_values(&pairs);
}

/// The label without the warning, which has its own line, and without the hashes. Both cuts are
/// at the end: a path in the label can hold any text.
fn verify_verdict(event: &ProgressEvent, verified: bool) -> String {
    let mut verdict = event.label.as_str();
    let warnings = event
        .details
        .as_ref()
        .and_then(|details| details.get("warnings")?.as_array());
    for warning in warnings.into_iter().flatten().filter_map(Value::as_str) {
        verdict = verdict
            .strip_suffix(warning)
            .and_then(|rest| rest.strip_suffix("; warning: "))
            .unwrap_or(verdict);
    }
    match verdict
        .rsplit_once(" and matched the ")
        .filter(|_| verified)
    {
        Some((head, _)) => format!("{head} and matched the checksums in its header"),
        None => verdict.to_string(),
    }
}

fn render_database(surface: &Surface, event: &ProgressEvent) {
    let Some(details) = &event.details else {
        return;
    };
    match event.stage.as_str() {
        "path" => {
            if let Some(path) = details.get("database_dir").and_then(Value::as_str) {
                surface.line(path);
            }
        }
        "list" => {
            if let Some(platforms) = details.get("platforms").and_then(Value::as_array) {
                let rows = platforms
                    .iter()
                    .map(|platform| {
                        vec![
                            string_field(platform, "platform"),
                            string_field(platform, "source"),
                            string_field(platform, "pack_slug"),
                            if platform.get("installed").and_then(Value::as_bool) == Some(true) {
                                "installed".to_string()
                            } else {
                                "not installed".to_string()
                            },
                        ]
                    })
                    .collect::<Vec<_>>();
                surface.rows(&rows);
            }
        }
        "status" => {
            if let Some(packs) = details.get("packs").and_then(Value::as_array) {
                if packs.is_empty() {
                    return label_line(surface, event);
                }
                let rows = packs
                    .iter()
                    .map(|pack| {
                        vec![
                            string_field(pack, "slug"),
                            string_field(pack, "format"),
                            size_field(pack, "bytes"),
                            string_field(pack, "sha256"),
                        ]
                    })
                    .collect::<Vec<_>>();
                surface.rows(&rows);
            }
        }
        _ => {}
    }
}

fn save_editor_details(event: &ProgressEvent) -> Option<&Value> {
    event.details.as_ref()?.get("save_editor")
}

/// A `save set` whose values already match, which still writes an explicit output.
fn is_unchanged_save_copy(event: &ProgressEvent) -> bool {
    event.command == "save-set"
        && save_editor_details(event)
            .and_then(|save| save.pointer("/result/preview/changed"))
            .and_then(Value::as_bool)
            == Some(false)
}

fn render_save_games(surface: &Surface, event: &ProgressEvent) {
    let Some(save) = save_editor_details(event) else {
        return label_line(surface, event);
    };
    let Some(games) = save.get("games").and_then(Value::as_array) else {
        return label_line(surface, event);
    };
    let generation = save.get("generation_games").and_then(Value::as_array);
    for game in games {
        let identity = &game["identity"];
        let id = string_field(identity, "id");
        let support = if generation
            .is_some_and(|games| games.iter().any(|game| game.as_str() == Some(&id)))
        {
            "fresh or template"
        } else {
            "template"
        };
        surface.line(&format!(
            "{id}: {} ({support})",
            string_field(identity, "name")
        ));
    }
}

fn render_save_identify(surface: &Surface, event: &ProgressEvent) {
    let Some(save) = save_editor_details(event) else {
        return label_line(surface, event);
    };
    let document = save.get("document").filter(|value| value.is_object());
    if let Some(document) = document {
        let identity = document.get("identity").unwrap_or(&Value::Null);
        let integrity = document.get("integrity").unwrap_or(&Value::Null);
        let confidence = save
            .get("recognition")
            .and_then(|recognition| recognition.get("outcome"))
            .and_then(|outcome| outcome.get("recognized"))
            .and_then(|recognized| recognized.get("candidate"))
            .map(|candidate| title_case(&string_field(candidate, "confidence")))
            .filter(|value| !value.is_empty())
            .map(|value| format!("{value} confidence"))
            .unwrap_or_default();
        surface.key_values(&[
            ("Game".to_string(), string_field(identity, "name")),
            ("Platform".to_string(), string_field(document, "platform")),
            (
                "Save format".to_string(),
                string_field(document, "save_format_name"),
            ),
            ("Parser".to_string(), string_field(document, "handler_id")),
            ("Save size".to_string(), size_field(save, "save_size")),
            ("Container".to_string(), container_field(save)),
            (
                "Integrity".to_string(),
                title_case(&string_field(integrity, "state").replace('_', " ")),
            ),
            ("Recognition".to_string(), confidence),
            (
                "Active save slot".to_string(),
                number_field(document, "active_slot"),
            ),
        ]);
        return;
    }
    let recognition = save.get("recognition").unwrap_or(&Value::Null);
    let outcome = recognition.get("outcome").unwrap_or(&Value::Null);
    let recognition_label = if outcome.get("recognized").is_some() {
        "Recognized"
    } else if outcome.get("ambiguous").is_some() {
        "Ambiguous"
    } else {
        "Unsupported"
    };
    surface.key_values(&[
        ("Recognition".to_string(), recognition_label.to_string()),
        ("Save size".to_string(), size_field(save, "save_size")),
        ("Container".to_string(), container_field(save)),
        (
            "Potential format".to_string(),
            string_field(save, "potential_format"),
        ),
    ]);
    if let Some(candidate) = outcome
        .get("recognized")
        .and_then(|recognized| recognized.get("candidate"))
    {
        render_save_candidate(surface, candidate);
    }
    if let Some(candidates) = outcome
        .get("ambiguous")
        .and_then(|ambiguous| ambiguous.get("candidates"))
        .and_then(Value::as_array)
    {
        for candidate in candidates {
            render_save_candidate(surface, candidate);
        }
    }
}

fn render_save_candidate(surface: &Surface, candidate: &Value) {
    if let Some(identity) = candidate.get("identity") {
        surface.key_values(&[
            ("Game".to_string(), string_field(identity, "name")),
            ("Game ID".to_string(), string_field(identity, "id")),
            (
                "Confidence".to_string(),
                string_field(candidate, "confidence"),
            ),
        ]);
    }
}

fn container_field(save: &Value) -> String {
    save.get("container")
        .filter(|container| container.is_object())
        .map_or_else(
            || "none".to_string(),
            |container| string_field(container, "name"),
        )
}

/// A cartridge ROM's header in `probe`: the common fields, then any system-specific ones.
fn rom_info_pairs(info: &Value) -> Vec<(String, String)> {
    let text = |key: &str| info.get(key).and_then(Value::as_str).map(str::to_string);
    let size = |key: &str| {
        info.get(key).and_then(Value::as_u64).map(|bytes| {
            format!(
                "{} ({bytes} bytes)",
                crate::rom_header_info::format_bytes(bytes)
            )
        })
    };
    let mut rows: Vec<(String, String)> = Vec::new();
    let mut push = |name: &str, value: Option<String>| {
        if let Some(value) = value {
            rows.push((name.to_string(), value));
        }
    };
    push("Title", text("title"));
    push("Game code", text("game_code"));
    push("Maker", text("maker"));
    push("Region", text("region"));
    push("Version", text("version"));
    push("Cartridge type", text("cartridge_type"));
    push("ROM size", size("rom_size_bytes"));
    push("Save type", text("save_type"));
    push("Save size", size("save_size_bytes"));
    push("Byte order", text("byte_order"));
    if let Some(header) = info
        .get("removable_header")
        .filter(|value| !value.is_null())
    {
        let kind = header
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or("copier");
        let bytes = header.get("bytes").and_then(Value::as_u64).unwrap_or(0);
        push("Removable header", Some(format!("{kind}, {bytes} bytes")));
    }
    if let Some(checksum) = info.get("checksum").filter(|value| !value.is_null()) {
        let stored = checksum.get("stored").and_then(Value::as_str).unwrap_or("");
        let value = if checksum.get("valid").and_then(Value::as_bool) == Some(true) {
            format!("{stored} (valid)")
        } else {
            match checksum.get("expected").and_then(Value::as_str) {
                Some(expected) => format!("{stored} (invalid, expected {expected})"),
                None => format!("{stored} (invalid)"),
            }
        };
        push("Checksum", Some(value));
    }
    for field in info
        .get("fields")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        push(
            &string_field(field, "name"),
            field
                .get("value")
                .and_then(Value::as_str)
                .map(str::to_string),
        );
    }
    rows
}

fn render_save_inspect(surface: &Surface, event: &ProgressEvent) {
    let Some(document) = save_editor_details(event).and_then(|save| save.get("document")) else {
        return label_line(surface, event);
    };
    let Some(fields) = document.get("fields").and_then(Value::as_array) else {
        render_object(surface, document);
        return;
    };
    let mut current_group = String::new();
    for field in fields {
        let id = field.get("id").and_then(Value::as_str).unwrap_or("");
        let group = id.split_once('.').map(|(group, _)| group).unwrap_or("Save");
        if group != current_group {
            current_group = group.to_string();
            surface.note(&title_case(group));
        }
        surface.key_values(&[(
            string_field(field, "label"),
            save_json_value(field.get("value").unwrap_or(&Value::Null)),
        )]);
    }
}

fn render_save_result(surface: &Surface, event: &ProgressEvent) {
    let Some(save) = save_editor_details(event) else {
        return label_line(surface, event);
    };
    if let Some(result) = save.get("result") {
        if let Some(changes) = result
            .get("preview")
            .and_then(|preview| preview.get("changes"))
            .and_then(Value::as_array)
        {
            for change in changes {
                let field = change
                    .get("field")
                    .and_then(Value::as_str)
                    .unwrap_or("field");
                let old = change
                    .get("old_value")
                    .or_else(|| change.get("old"))
                    .map(save_json_value)
                    .unwrap_or_default();
                let new = change
                    .get("new_value")
                    .or_else(|| change.get("value"))
                    .map(save_json_value)
                    .unwrap_or_default();
                surface.key_values(&[(field.to_string(), format!("{old} -> {new}"))]);
            }
        }
    } else if let Some(schema) = save.get("schema") {
        render_object(surface, schema);
    } else {
        return label_line(surface, event);
    }
    label_line(surface, event);
    surface.note("no files written");
}

fn is_save_preview(event: &ProgressEvent) -> bool {
    matches!(event.command.as_str(), "save-set" | "save-create") && event.stage == "preview"
}

fn render_save_schema(surface: &Surface, event: &ProgressEvent) {
    let Some(schema) = save_editor_details(event).and_then(|save| save.get("schema")) else {
        return label_line(surface, event);
    };
    if let Some(game) = schema.get("game") {
        surface.key_values(&[("Game".to_string(), string_field(game, "name"))]);
    }
    let Some(fields) = schema.get("fields").and_then(Value::as_array) else {
        return;
    };
    surface.note("Fields");
    let mut rows = vec![vec![
        "ID".to_string(),
        "Kind".to_string(),
        "Editable".to_string(),
    ]];
    rows.extend(fields.iter().map(|field| {
        vec![
            string_field(field, "id"),
            string_field(field, "kind"),
            field
                .get("editable")
                .and_then(Value::as_bool)
                .unwrap_or(false)
                .to_string(),
        ]
    }));
    surface.rows(&rows);
}

fn save_json_value(value: &Value) -> String {
    if let Some(object) = value.as_object()
        && let Some(value) = object.values().next()
    {
        return match value {
            Value::String(value) => value.clone(),
            other => other.to_string(),
        };
    }
    match value {
        Value::String(value) => value.clone(),
        other => other.to_string(),
    }
}

fn number_field(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_u64)
        .map(|value| value.to_string())
        .unwrap_or_default()
}

fn title_case(value: &str) -> String {
    let mut chars = value.chars();
    chars
        .next()
        .map(|first| first.to_uppercase().collect::<String>() + chars.as_str())
        .unwrap_or_default()
}

fn label_line(surface: &Surface, event: &ProgressEvent) {
    if !event.label.is_empty() {
        surface.line(&event.label);
    }
}

/// Probe/list: the container entries or a patch metadata block; otherwise the label.
fn render_container_or_patch(surface: &Surface, event: &ProgressEvent) {
    let Some(details) = event.details.as_ref() else {
        return render_details_or_label(surface, event);
    };
    if let Some(container) = details.get("container") {
        return render_container(surface, event, container);
    }
    if let Some(patch) = details.get("patch")
        && render_object(surface, patch)
    {
        return;
    }
    if let Some(format) = &event.format {
        surface.key_values(&[("Format".to_string(), format.clone())]);
    }
    let mut pairs = probe_pairs(details);
    if let Some(info) = details.get("rom_info") {
        if details.get("platform").is_none()
            && let Some(system) = nonempty_string_field(info, "system_name")
        {
            pairs.push(("Platform".to_string(), system));
        }
        pairs.extend(rom_info_pairs(info));
    }
    if pairs.is_empty() {
        label_line(surface, event);
    } else {
        surface.key_values(&pairs);
    }
}

fn probe_pairs(details: &Value) -> Vec<(String, String)> {
    let mut pairs = Vec::new();
    if let Some(details) = details.as_object() {
        // `rom_info` covers what `rom_header` holds, and `rom_info_pairs` lays it out.
        let has_rom_info = details.contains_key("rom_info");
        for (key, value) in details {
            if !matches!(
                key.as_str(),
                "container" | "recommended_compress_format" | "reason" | "rom_info"
            ) && !(has_rom_info && key == "rom_header")
            {
                collect_value(key, value, &mut pairs);
            }
        }
    }
    pairs
}

fn render_container(surface: &Surface, event: &ProgressEvent, container: &Value) {
    if let Some(format) = &event.format {
        surface.key_values(&[("Format".to_string(), format.clone())]);
    }
    if let Some(details) = event.details.as_ref() {
        surface.key_values(&probe_pairs(details));
    }
    if let Some(container) = container.as_object() {
        let mut pairs = Vec::new();
        for (key, value) in container {
            if !matches!(
                key.as_str(),
                "entries"
                    | "entry_records"
                    | "recommended_compress_format"
                    | "compress_recommendation"
                    | "reason"
            ) {
                collect_value(key, value, &mut pairs);
            }
        }
        surface.key_values(&pairs);
    }
    let Some(entries) = container.get("entry_records").and_then(Value::as_array) else {
        return;
    };
    let rows = entries
        .iter()
        .map(|entry| {
            vec![
                string_field(entry, "file_name"),
                size_field(entry, "size_bytes"),
            ]
        })
        .collect::<Vec<_>>();
    surface.rows(&rows);
}

/// One `error: PATH: reason` line per file a trim run could not process, then a count for a batch.
/// `None` when the run stopped before it reached the files.
pub(super) fn trim_failure_lines(event: &ProgressEvent) -> Option<Vec<String>> {
    if event.command != "trim" {
        return None;
    }
    let details = event.details.as_ref()?;
    let failures = details.get("failures")?.as_array()?;
    let mut lines: Vec<String> = failures
        .iter()
        .map(|failure| {
            let (subject, message) = trim_failure_parts(failure);
            format!("error: {subject}: {}", human_error_text(message))
        })
        .collect();
    lines.extend(trim_failure_summary(details));
    Some(lines)
}

fn render_no_write(surface: &Surface, event: &ProgressEvent) {
    let command = command_spelling(&event.command);
    // The warning already names the first five kept outputs.
    let kept_outputs = event
        .details
        .as_ref()
        .is_some_and(|details| details.get("kept_outputs").is_some());
    if kept_outputs {
        return surface
            .diagnostics()
            .line(&format!("{command}: no files written"));
    }
    surface
        .diagnostics()
        .line(&format!("{command}: {}", event.label));
}

fn has_emitted_files(event: &ProgressEvent) -> bool {
    event
        .details
        .as_ref()
        .and_then(|details| details.get("emitted_files"))
        .and_then(Value::as_array)
        .is_some_and(|files| !files.is_empty())
}

fn render_emitted_files(surface: &Surface, event: &ProgressEvent, selection: &OutputSelection) {
    let Some(files) = event
        .details
        .as_ref()
        .and_then(|details| details.get("emitted_files"))
        .and_then(Value::as_array)
    else {
        return;
    };
    let rows = files
        .iter()
        .filter(|file| selection.shows_file(file))
        .map(|file| emitted_file_row(file, selection.probe))
        .collect::<Vec<_>>();
    surface.rows(&rows);
}

fn emitted_file_path(file: &Value) -> String {
    nonempty_string_field(file, "path").unwrap_or_else(|| string_field(file, "file_name"))
}

fn emitted_file_row(file: &Value, probe: bool) -> Vec<String> {
    let mut row = vec![emitted_file_path(file)];
    if probe {
        if let Some(kind) = file.get("kind").and_then(Value::as_str) {
            row.push(kind.to_string());
        }
        for field in ["format", "platform", "disc_format"] {
            if let Some(value) = file.get(field).and_then(Value::as_str) {
                row.push(format!("{field}={value}"));
            }
        }
    }
    if let Some(checksums) = file.get("checksums").and_then(Value::as_object) {
        for (algorithm, digest) in checksums {
            if let Some(digest) = digest.as_str() {
                row.push(format!("{algorithm}={digest}"));
            }
        }
    }
    row
}

/// Dry runs describe the command plan without using the normal success renderer, which would say
/// that planned files were written. Existing detailed plans retain their fields, and common plans
/// use `writes`/`downloads` to make every side effect explicit.
fn render_dry_run(surface: &Surface, event: &ProgressEvent) {
    let command = event
        .details
        .as_ref()
        .and_then(|details| details.get("command"))
        .and_then(Value::as_str);
    // These labels list one rename per line, each path already escaped.
    if matches!(command, Some("rename" | "playlist")) {
        for line in event.label.lines() {
            surface.line(line);
        }
    } else {
        label_line(surface, event);
    }
    let Some(details) = event.details.as_ref().and_then(Value::as_object) else {
        surface.note("no files written");
        return;
    };

    surface.key_values(&dry_run_pairs(details));

    if needs_no_files_written_notice(&event.label) {
        surface.note("no files written");
    }
}

fn needs_no_files_written_notice(label: &str) -> bool {
    !label.contains("nothing written") && !label.contains("no changes planned")
}

fn dry_run_pairs(details: &Map<String, Value>) -> Vec<(String, String)> {
    let mut pairs = Vec::new();
    for (key, value) in details {
        if matches!(
            key.as_str(),
            "dry_run" | "command" | "writes" | "downloads" | "read_only"
        ) {
            continue;
        }
        // Only the exceptional case needs a line; the JSON report keeps the field either way.
        if key == "outputs_unknown" && value == &Value::Bool(false) {
            continue;
        }
        collect_value(key, value, &mut pairs);
    }
    append_plan_targets("Writes", details.get("writes"), &mut pairs);
    append_plan_targets("Downloads", details.get("downloads"), &mut pairs);
    if let Some(read_only) = details.get("read_only").and_then(Value::as_bool) {
        pairs.push(("Read only".to_string(), yes_no(read_only).to_string()));
    }
    pairs
}

pub(super) fn is_dry_run(event: &ProgressEvent) -> bool {
    event
        .details
        .as_ref()
        .and_then(|details| details.get("dry_run"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

fn append_plan_targets(label: &str, value: Option<&Value>, pairs: &mut Vec<(String, String)>) {
    let Some(value) = value else {
        pairs.push((label.to_string(), "none".to_string()));
        return;
    };
    match value {
        Value::Array(items) if items.is_empty() => {
            pairs.push((label.to_string(), "none".to_string()));
        }
        Value::Array(items) => {
            for item in items {
                pairs.push((label.to_string(), display_value(item)));
            }
        }
        _ => pairs.push((label.to_string(), display_value(value))),
    }
}

/// A multi-file run renders one block per file, in input order, each led by a `File` line;
/// a single file renders its block alone.
fn render_checksum(surface: &Surface, event: &ProgressEvent, selection: &OutputSelection) {
    if !has_checksum_files(event) {
        let source = selection
            .checksum_input
            .as_deref()
            .and_then(|input| {
                checksum_source(
                    event,
                    input,
                    SourceNaming::Single {
                        no_extract: selection.checksum_no_extract,
                    },
                )
            })
            .map(|source| ("Source".to_string(), source));
        return render_checksum_file(surface, event, source, selection.probe);
    }
    render_checksum_files(surface, event, selection);
}

fn checksum_files(event: &ProgressEvent) -> Option<&Vec<Value>> {
    event.details.as_ref()?.get("files")?.as_array()
}

/// Whether `event` is a `checksum` report on several files.
pub(super) fn has_checksum_files(event: &ProgressEvent) -> bool {
    event.command == "checksum" && checksum_files(event).is_some()
}

/// Renders one block per hashed file and returns the message of each file that failed.
pub(super) fn render_checksum_files(
    surface: &Surface,
    event: &ProgressEvent,
    selection: &OutputSelection,
) -> Vec<String> {
    let mut errors = Vec::new();
    let mut is_first = true;
    let mut file_event = ProgressEvent {
        details: None,
        ..event.clone()
    };
    for file in checksum_files(event).into_iter().flatten() {
        if let Some(message) = file.pointer("/error/message").and_then(Value::as_str) {
            errors.push(message.to_string());
            continue;
        }
        if !std::mem::take(&mut is_first) {
            surface.line("");
        }
        file_event.label = file
            .get("label")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        file_event.details = Some(file.clone());
        let path = file.get("path").and_then(Value::as_str).unwrap_or("-");
        let source = checksum_source(
            &file_event,
            std::path::Path::new(path),
            SourceNaming::Listed,
        )
        .map(|source| ("File".to_string(), source));
        render_checksum_file(surface, &file_event, source, selection.probe);
    }
    errors
}

/// How `checksum_source` names an input that is not inside an archive.
#[derive(Clone, Copy)]
enum SourceNaming {
    /// The only input: named by file name, and only with `--no-extract`, which names a plain
    /// file as well as an archive.
    Single { no_extract: bool },
    /// One of several inputs: always named, by its full path.
    Listed,
}

/// Names what was hashed: `input`, or `input → member` when the bytes came from inside an
/// archive. Without a member, `naming` decides whether and how the input is named.
fn checksum_source(
    event: &ProgressEvent,
    input: &std::path::Path,
    naming: SourceNaming,
) -> Option<String> {
    let (full_path, always) = match naming {
        SourceNaming::Single { no_extract } => (false, no_extract),
        SourceNaming::Listed => (true, true),
    };
    let input_name = if input.as_os_str() == "-" {
        "stdin".to_string()
    } else if full_path {
        input.to_string_lossy().into_owned()
    } else {
        input
            .file_name()
            .unwrap_or(input.as_os_str())
            .to_string_lossy()
            .into_owned()
    };
    // Both the extract path and the streamed paths record how the source resolved.
    let resolved_inside_archive = event.label.contains("; checksum source ");
    let member = event
        .details
        .as_ref()
        .and_then(|details| details.get("file_name"))
        .and_then(Value::as_str)
        .filter(|_| resolved_inside_archive);
    match member {
        Some(member) => Some(format!("{input_name} → {member}")),
        None => always.then_some(input_name),
    }
}

/// Structured digests MUST take precedence over labels, which can contain contextual suffixes.
fn render_checksum_file(
    surface: &Surface,
    event: &ProgressEvent,
    source: Option<(String, String)>,
    probe: bool,
) {
    let digests = checksum_pairs(event);
    if digests.is_empty() {
        if let Some(source) = source {
            surface.key_values(&[source]);
        }
        return render_details_or_label(surface, event);
    }
    surface.key_values(&source.into_iter().chain(digests).collect::<Vec<_>>());
    surface.key_values(&checksum_variant_pairs(event));
    if probe && let Some(details) = &event.details {
        let mut identity = Vec::new();
        for key in ["platform", "disc_format", "rom_header"] {
            if let Some(value) = details.get(key) {
                collect_value(key, value, &mut identity);
            }
        }
        surface.key_values(&identity);
    }
    for token in checksum_label(event).split_whitespace() {
        let Some((key, value)) = token.split_once('=') else {
            continue;
        };
        if key == "range" {
            surface.key_values(&[("Range".to_string(), value.to_string())]);
        }
    }
    if let Some(verified) = event
        .details
        .as_ref()
        .and_then(|details| details.get("verified_checksums"))
        .and_then(Value::as_object)
    {
        let pairs = verified
            .keys()
            .map(|algorithm| {
                (
                    "Verified".to_string(),
                    format!("{} matches", algorithm.to_uppercase()),
                )
            })
            .collect::<Vec<_>>();
        surface.key_values(&pairs);
    }
}

fn checksum_variant_pairs(event: &ProgressEvent) -> Vec<(String, String)> {
    let Some(variants) = event
        .details
        .as_ref()
        .and_then(|details| details.get("checksum_variants"))
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };
    let mut pairs = Vec::new();
    for variant in variants {
        if variant.get("id").and_then(Value::as_str) == Some("raw") {
            continue;
        }
        let label = variant
            .get("label")
            .and_then(Value::as_str)
            .or_else(|| variant.get("id").and_then(Value::as_str))
            .unwrap_or("Variant");
        if let Some(checksums) = variant.get("checksums").and_then(Value::as_object) {
            for (algorithm, digest) in checksums {
                if let Some(digest) = digest.as_str() {
                    pairs.push((
                        format!("{label} / {}", algorithm.to_uppercase()),
                        digest.to_string(),
                    ));
                }
            }
        }
    }
    pairs
}

fn checksum_label(event: &ProgressEvent) -> &str {
    event.label.split(';').next().unwrap_or(&event.label)
}

fn checksum_pairs(event: &ProgressEvent) -> Vec<(String, String)> {
    if let Some(checksums) = event
        .details
        .as_ref()
        .and_then(|details| details.get("checksums"))
        .and_then(Value::as_object)
    {
        return checksums
            .iter()
            .filter_map(|(algorithm, value)| {
                value
                    .as_str()
                    .map(|value| (algorithm.to_uppercase(), value.to_string()))
            })
            .collect();
    }
    checksum_label(event)
        .split_whitespace()
        .filter_map(|token| token.split_once('='))
        .filter(|(key, _)| !matches!(*key, "range" | "cache"))
        .map(|(key, value)| (key.to_uppercase(), value.to_string()))
        .collect()
}

/// Patch create planning: the ranked formats with the default marked.
fn render_candidates(surface: &Surface, event: &ProgressEvent) {
    let candidates = event
        .details
        .as_ref()
        .and_then(|details| details.get("patch_create_format_candidates"));
    let Some(candidates) = candidates else {
        return render_details_or_label(surface, event);
    };
    let default = candidates.get("default").and_then(Value::as_str);
    if let Some(formats) = candidates
        .get("formats")
        .and_then(Value::as_array)
        .filter(|formats| !formats.is_empty())
    {
        let rows = formats
            .iter()
            .filter_map(Value::as_str)
            .map(|format| {
                if Some(format) == default {
                    vec![format.to_string(), "(default)".to_string()]
                } else {
                    vec![format.to_string()]
                }
            })
            .collect::<Vec<_>>();
        surface.rows(&rows);
    } else if let Some(default) = default {
        surface.key_values(&[("Default".to_string(), default.to_string())]);
    } else {
        label_line(surface, event);
    }
}

/// Cheat attribution MUST remain visible with every result, including an empty list.
fn render_cheat_list(surface: &Surface, event: &ProgressEvent) {
    let Some(list) = event
        .details
        .as_ref()
        .and_then(|details| details.get("cheat_list"))
    else {
        return render_details_or_label(surface, event);
    };
    label_line(surface, event);
    let text = |key: &str| list.get(key).and_then(Value::as_str).unwrap_or("");
    surface.line(&format!(
        "system {}, matched by {}{}",
        text("system"),
        text("match_kind"),
        match text("game_id") {
            "" => String::new(),
            id => format!(" (game {id})"),
        }
    ));
    let entries = list.get("entries").and_then(Value::as_array);
    let Some(entries) = entries else {
        return surface.line(text("attribution"));
    };
    let rows = entries
        .iter()
        .map(|entry| {
            ["id", "delivery", "code", "description"]
                .iter()
                .map(|key| string_field(entry, key))
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>();
    surface.rows(&rows);
    surface.line(text("attribution"));
}

fn render_identify(surface: &Surface, event: &ProgressEvent) {
    let Some(identify) = event
        .details
        .as_ref()
        .and_then(|details| details.get("identify"))
        .and_then(Value::as_object)
    else {
        return render_details_or_label(surface, event);
    };
    if let Some(hint) = identify.get("hint").and_then(Value::as_str) {
        surface.diagnostics().line(&format!("identify: {hint}"));
    }
    let Some(matches) = identify.get("matches").and_then(Value::as_array) else {
        return label_line(surface, event);
    };
    if matches.is_empty() {
        return label_line(surface, event);
    }
    surface.rows(&identify_rows(matches));
    let mut qualifiers = Vec::new();
    if let Some(quality) = identify.get("quality").and_then(Value::as_str) {
        qualifiers.push(("Match quality".to_string(), quality.to_string()));
    }
    if let Some(evidence) = identify.get("evidence") {
        for key in ["missing_components", "unexpected_components"] {
            if let Some(value) = evidence
                .get(key)
                .filter(|value| value.as_array().is_some_and(|items| !items.is_empty()))
            {
                collect_value(key, value, &mut qualifiers);
            }
        }
    }
    surface.key_values(&qualifiers);
    // A name search lists candidates and hashes nothing, so its rows stay links-free.
    let is_name_search = identify
        .get("checksums")
        .and_then(Value::as_object)
        .is_none_or(serde_json::Map::is_empty);
    if !is_name_search {
        render_hack_links(surface, matches);
    }
}

fn render_hack_links(surface: &Surface, matches: &[Value]) {
    let mut rows: Vec<Vec<String>> = Vec::new();
    for link in matches
        .iter()
        .filter_map(|entry| entry.get("hack_links").and_then(Value::as_array))
        .flatten()
    {
        let row = vec![
            string_field(link, "site"),
            string_field(link, "label"),
            string_field(link, "url"),
        ];
        if !rows.contains(&row) {
            rows.push(row);
        }
    }
    if rows.is_empty() {
        return;
    }
    surface.line("Hack links:");
    surface.rows(&rows);
}

/// One row for each file, then each new name, then the counts in the label.
fn render_audit(surface: &Surface, event: &ProgressEvent, audit: &Value) {
    let list = |value: &Value, key: &str| {
        value
            .get(key)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    let rows = list(audit, "files")
        .iter()
        .map(|file| {
            let names = list(file, "names")
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join("; ");
            let mut row = vec![
                string_field(file, "status").replace('_', " "),
                string_field(file, "path"),
                names,
            ];
            row.extend(nonempty_string_field(file, "note"));
            row
        })
        .collect::<Vec<_>>();
    surface.rows(&rows);
    for rename in list(audit, "renames") {
        surface.line(&format!(
            "{} -> {}",
            string_field(&rename, "from"),
            string_field(&rename, "to")
        ));
    }
    label_line(surface, event);
}

fn identify_rows(matches: &[Value]) -> Vec<Vec<String>> {
    matches
        .iter()
        .map(|entry| {
            let mut row = vec![string_field(entry, "name"), string_field(entry, "platform")];
            if let Some(names) = entry.get("alternate_names").and_then(Value::as_array) {
                let names = names
                    .iter()
                    .filter_map(Value::as_str)
                    .filter(|name| Some(*name) != entry.get("name").and_then(Value::as_str))
                    .collect::<Vec<_>>();
                if !names.is_empty() {
                    row.push(format!("also={}", names.join("; ")));
                }
            }
            for key in ["region", "language", "revision", "disc_number", "game_id"] {
                if let Some(value) = entry.get(key).and_then(scalar) {
                    row.push(format!("{key}={value}"));
                }
            }
            if let Some(tags) = entry.get("dump_tags").and_then(Value::as_array) {
                row.extend(tags.iter().filter_map(Value::as_str).map(str::to_string));
            }
            if let Some(component) = entry
                .get("expected_components")
                .and_then(Value::as_array)
                .and_then(|components| components.first())
            {
                for algorithm in ["crc32", "sha1", "md5"] {
                    if let Some(digest) = component.get(algorithm).and_then(Value::as_str) {
                        row.push(format!("{algorithm}={digest}"));
                        break;
                    }
                }
            }
            if let Some(variant) = entry.get("variant").and_then(Value::as_str)
                && variant != "name"
            {
                row.push(format!("variant={variant}"));
            }
            if let Some(database) = entry.get("database").and_then(Value::as_str) {
                row.push(format!("database={database}"));
            }
            row
        })
        .collect()
}

/// `weave parse` keeps the pre-rename `bundle` aliases in its JSON for older
/// consumers, so every field appears up to four times. Print one copy.
fn render_weave_parse(surface: &Surface, event: &ProgressEvent) {
    let Some(mut weave) = event
        .details
        .as_ref()
        .and_then(|details| details.get("weave"))
        .cloned()
    else {
        return render_details_or_label(surface, event);
    };
    label_line(surface, event);
    if let Some(object) = weave.as_object_mut() {
        object.remove("bundle");
    }
    render_object(surface, &weave);
}

fn render_details_or_label(surface: &Surface, event: &ProgressEvent) {
    label_line(surface, event);
    if let Some(details) = event.details.as_ref() {
        render_object(surface, details);
    }
}

pub(crate) fn format_elapsed_ms(elapsed_ms: u32) -> String {
    if elapsed_ms < 1_000 {
        return format!("{elapsed_ms}ms");
    }
    if elapsed_ms < 60_000 {
        return format!("{:.1}s", elapsed_ms as f64 / 1_000.0);
    }
    let total_seconds = elapsed_ms / 1_000;
    let seconds = total_seconds % 60;
    let total_minutes = total_seconds / 60;
    if total_minutes < 60 {
        return format!("{total_minutes}m {seconds:02}s");
    }
    let minutes = total_minutes % 60;
    let hours = total_minutes / 60;
    format!("{hours}h {minutes:02}m {seconds:02}s")
}

/// Render a JSON object as key/values, flattening nested objects. Arrays keep all their values,
/// including objects, so an otherwise valid response never becomes a blank terminal summary.
/// `*_bytes` numeric fields are humanized. Returns whether it rendered anything.
fn render_object(surface: &Surface, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let mut pairs = Vec::new();
    collect_pairs("", object, &mut pairs);
    if pairs.is_empty() {
        return false;
    }
    surface.key_values(&pairs);
    true
}

fn collect_pairs(prefix: &str, object: &Map<String, Value>, pairs: &mut Vec<(String, String)>) {
    for (key, value) in object {
        let full_key = if prefix.is_empty() {
            key.clone()
        } else {
            format!("{prefix}.{key}")
        };
        collect_value(&full_key, value, pairs);
    }
}

fn collect_value(key: &str, value: &Value, pairs: &mut Vec<(String, String)>) {
    if key == "warnings" || is_execution_detail(key) {
        return;
    }
    match value {
        Value::Object(nested) if nested.is_empty() => {
            pairs.push((humanize_key(key), "none".to_string()));
        }
        Value::Object(nested) => collect_pairs(key, nested, pairs),
        Value::Array(items) if items.iter().any(|item| item.is_object() || item.is_array()) => {
            for (index, item) in items.iter().enumerate() {
                collect_value(&format!("{key}[{}]", index + 1), item, pairs);
            }
        }
        Value::Array(_) => pairs.push((humanize_key(key), display_value(value))),
        _ => {
            if let Some(text) = scalar_for_key(key, value) {
                pairs.push((humanize_key(key), text));
            }
        }
    }
}

fn is_execution_detail(key: &str) -> bool {
    let Some((parent, field)) = key.rsplit_once('.') else {
        return false;
    };
    matches!(parent, "compression" | "extraction")
        && matches!(
            field,
            "requested_threads"
                | "effective_threads"
                | "thread_mode"
                | "used_parallelism"
                | "thread_fallback"
                | "thread_fallback_reason"
        )
}

fn display_value(value: &Value) -> String {
    match value {
        Value::Array(items) => {
            let values = items
                .iter()
                .filter(|item| !item.is_null())
                .map(|item| scalar(item).unwrap_or_else(|| item.to_string()))
                .collect::<Vec<_>>();
            if values.is_empty() {
                "none".to_string()
            } else {
                values.join(", ")
            }
        }
        _ => scalar(value).unwrap_or_else(|| value.to_string()),
    }
}

fn string_field(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or("-")
        .to_string()
}

fn nonempty_string_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
        .map(ToString::to_string)
}

fn size_field(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_u64)
        .map(humanize_bytes)
        .unwrap_or_else(|| "-".to_string())
}

/// Convert a scalar JSON value to a display string; `None` for null/array/object.
fn scalar(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        Value::Bool(flag) => Some(flag.to_string()),
        _ => None,
    }
}

fn scalar_for_key(key: &str, value: &Value) -> Option<String> {
    if key.ends_with("_bytes")
        && let Some(bytes) = value.as_u64()
    {
        return Some(humanize_bytes(bytes));
    }
    scalar(value)
}

fn yes_no(value: bool) -> &'static str {
    if value { "yes" } else { "no" }
}

/// Parent labels MUST remain visible so source and target values do not share the same heading.
fn humanize_key(key: &str) -> String {
    key.split('.')
        .map(|part| title_case(&part.replace('_', " ")))
        .collect::<Vec<_>>()
        .join(" / ")
}

#[cfg(test)]
#[path = "../../tests/unit/render_commands.rs"]
mod tests;
