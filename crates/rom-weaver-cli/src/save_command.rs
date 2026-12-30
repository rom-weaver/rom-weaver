use std::{
    collections::HashSet,
    fs::OpenOptions,
    num::{IntErrorKind, ParseIntError},
};

use super::*;
use rom_weaver_core::paths_refer_to_same_file;
use rom_weaver_core::{
    SaveDetectionInput, SaveDocument, SaveEdit, SaveField, SaveFormatCandidate, SaveGameIdentity,
    SaveGameRegistry, SaveRecognition, SaveRecognitionOutcome, SaveRecognitionReason, SaveValue,
    candidate_save_formats,
};

const SAVE_DETAILS_KEY: &str = "save_editor";
const MAX_SAVE_INPUT_SIZE: u64 = 128 * 1024 * 1024;

impl CliApp {
    pub(super) fn run_save(&self, command: SaveCommands) -> AppRunOutcome {
        match command {
            SaveCommands::ListGames(args) => self.run_save_list_games(args),
            SaveCommands::Create(args) => self.run_save_create(args),
            SaveCommands::Identify(args) => self.run_save_identify(args),
            SaveCommands::Inspect(args) => self.run_save_inspect(args),
            SaveCommands::Get(args) => self.run_save_get(args),
            SaveCommands::Set(args) => self.run_save_set(args),
            SaveCommands::ExportSchema(args) => self.run_save_export_schema(args),
            SaveCommands::Convert(args) => self.run_save_convert(args),
        }
    }

    fn run_save_list_games(&self, _args: SaveListGamesCommand) -> AppRunOutcome {
        let command = "save-list-games";
        let registry = SaveGameRegistry::default();
        let games = registry.definitions();
        let generation_games = registry
            .generation_definitions()
            .into_iter()
            .map(|definition| definition.identity.id)
            .collect::<Vec<_>>();
        let label = games
            .iter()
            .map(|definition| {
                let generation = if generation_games.contains(&definition.identity.id) {
                    "fresh or template"
                } else {
                    "template"
                };
                format!(
                    "{}: {} ({generation})",
                    definition.identity.id, definition.identity.name
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        self.finish(command, save_report(OperationStatus::Succeeded, "list-games", label,
            Some(json!({ SAVE_DETAILS_KEY: { "games": games, "generation_games": generation_games } }))))
    }

    fn run_save_create(&self, args: SaveCreateCommand) -> AppRunOutcome {
        let command = "save-create";
        let registry = SaveGameRegistry::default();
        if !args.dry_run && args.output.is_none() {
            return self.finish(
                command,
                save_error_report(
                    "validate",
                    RomWeaverError::usage("save create requires --output unless --dry-run is set"),
                ),
            );
        }
        let input = if let Some(template) = &args.template {
            match self.load_save_input(template, args.game.clone(), None) {
                Ok(input) => input,
                Err(report) => return self.finish(command, *report),
            }
        } else {
            let Some(game) = &args.game else {
                return self.finish(command, save_error_report("validate", RomWeaverError::usage(
                    "fresh save generation requires --game; use save list-games to list supported games")));
            };
            match registry.generate(game) {
                Ok(input) => input,
                Err(error) => return self.finish(command, save_error_report("generate", error)),
            }
        };
        self.run_save_write(
            command,
            input,
            SaveSetCommand {
                input: args.template.unwrap_or_default(),
                assignments: args.assignments,
                output: args.output,
                detection: SaveDetectionArgs {
                    game: args.game,
                    rom_sha1: None,
                },
                dry_run: args.dry_run,
                force: args.force,
            },
            &registry,
            true,
        )
    }

    fn run_save_identify(&self, args: SaveIdentifyCommand) -> AppRunOutcome {
        let command = "save-identify";
        let registry = SaveGameRegistry::default();
        let input =
            match self.load_save_input(&args.input, args.detection.game, args.detection.rom_sha1) {
                Ok(input) => input,
                Err(report) => return self.finish(command, *report),
            };
        // An unknown game id is not an error here: the save is reported as unrecognized.
        if let Err(error) = registry.ensure_selection(&input)
            && error.code() != Some("save_game_unsupported")
        {
            return self.finish(command, save_error_report("validate", error));
        }
        let recognition = registry.detect(&input);
        let document = recognized_identity(&recognition)
            .and_then(|identity| registry.parse(&input, identity).ok());
        // Report the raw save, not the outer file, when the save is inside a
        // wrapper such as a GameShark SP export or a DeSmuME .dsv.
        let container = rom_weaver_core::unwrap_save_container_for(
            &input.bytes,
            input
                .selected_game
                .as_deref()
                .or_else(|| recognized_identity(&recognition).map(|identity| identity.id.as_str())),
        );
        let raw_bytes = container
            .as_ref()
            .map_or(input.bytes.as_slice(), |(_, inner)| inner.as_slice());
        let save_size = raw_bytes.len();
        // A recognized game names its own format; every same-size candidate
        // only matters when no handler claimed the save.
        let mut potential_formats = candidate_save_formats(raw_bytes);
        if let Some(document) = &document {
            potential_formats.retain(|candidate| candidate.id == document.save_format);
        }
        let potential_format = (!potential_formats.is_empty()).then(|| {
            potential_formats
                .iter()
                .map(SaveFormatCandidate::label)
                .collect::<Vec<_>>()
                .join("; ")
        });
        let details = json!({
            SAVE_DETAILS_KEY: {
                "file_size": input.bytes.len(),
                "save_size": save_size,
                "container": container.as_ref().map(|(container, _)| json!({
                    "kind": container.kind().id(),
                    "name": container.kind().display_name(),
                    "output_extension": container.output_extension(),
                })),
                "potential_format": potential_format,
                "potential_formats": potential_formats,
                "recognition": recognition,
                "document": document,
            }
        });
        let (status, label) = match &recognition.outcome {
            SaveRecognitionOutcome::Recognized { candidate } => (
                OperationStatus::Succeeded,
                format!("Game: {}", candidate.identity.name),
            ),
            SaveRecognitionOutcome::Ambiguous { candidates } => (
                OperationStatus::Succeeded,
                format!(
                    "Recognition: Ambiguous ({} compatible games)",
                    candidates.len()
                ),
            ),
            SaveRecognitionOutcome::Unsupported { .. } => {
                // Non-success reports print only the label, so the wrapper and
                // the size-matched formats MUST travel in it.
                let mut label = format!("Recognition: Unsupported\nSave size: {save_size} bytes");
                if let Some((container, _)) = &container {
                    label.push_str(&format!("\nContainer: {}", container.kind().display_name()));
                }
                if let Some(formats) = &potential_format {
                    label.push_str(&format!("\nPotential format: {formats}"));
                }
                (OperationStatus::Unsupported, label)
            }
        };
        self.finish(
            command,
            save_report(status, "identify", label, Some(details)),
        )
    }

    fn run_save_inspect(&self, args: SaveInspectCommand) -> AppRunOutcome {
        let command = "save-inspect";
        let registry = SaveGameRegistry::default();
        let input =
            match self.load_save_input(&args.input, args.detection.game, args.detection.rom_sha1) {
                Ok(input) => input,
                Err(report) => return self.finish(command, *report),
            };
        let (recognition, identity, document) =
            match self.load_save_document(command, &input, &registry) {
                Ok(loaded) => loaded,
                Err(outcome) => return *outcome,
            };
        let raw_save = if args.raw_save {
            match registry.raw_save(&input, &identity) {
                Ok(bytes) => Some(base16ct::lower::encode_string(&bytes)),
                Err(error) => return self.finish(command, save_error_report("inspect", error)),
            }
        } else {
            None
        };
        self.finish(
            command,
            save_report(
                OperationStatus::Succeeded,
                "inspect",
                format!("{} save is valid", identity.name),
                Some(json!({ SAVE_DETAILS_KEY: {
                    "recognition": recognition,
                    "document": document,
                    "raw_offset": rom_weaver_core::save::unwrap_save_container_for(&input.bytes, input.selected_game.as_deref().or(Some(identity.id.as_str())))
                        .map_or(0, |(container, _)| container.inner_offset()),
                    "raw_save": raw_save,
                }})),
            ),
        )
    }

    /// Recognizes an editable save and parses it, turning either failure into
    /// the finished report the edit commands return.
    fn load_save_document(
        &self,
        command: &str,
        input: &SaveDetectionInput,
        registry: &SaveGameRegistry,
    ) -> std::result::Result<(SaveRecognition, SaveGameIdentity, SaveDocument), Box<AppRunOutcome>>
    {
        if let Err(error) = registry.ensure_selection(input) {
            return Err(Box::new(
                self.finish(command, save_error_report("validate", error)),
            ));
        }
        let (recognition, identity) = match detect_for_edit(input, registry) {
            Ok(result) => result,
            Err(failure) => {
                let (recognition, message) = *failure;
                return Err(Box::new(self.finish(
                    command,
                    Self::unrecognized_save_report(recognition, message),
                )));
            }
        };
        match registry.parse(input, &identity) {
            Ok(document) => Ok((recognition, identity, document)),
            Err(error) => Err(Box::new(
                self.finish(command, save_error_report("validate", error)),
            )),
        }
    }

    /// A save that no handler reads exits 2 from every `save` command, as `save identify` does.
    /// This holds even when the message blames a failed integrity check. An ambiguous one exits 1.
    fn unrecognized_save_report(recognition: SaveRecognition, message: String) -> OperationReport {
        let unsupported = matches!(
            recognition.outcome,
            SaveRecognitionOutcome::Unsupported { .. }
        );
        let report = save_report(
            OperationStatus::Failed,
            "recognize",
            message,
            Some(json!({ SAVE_DETAILS_KEY: { "recognition": recognition } })),
        );
        if unsupported {
            report.with_error_code(rom_weaver_core::ERROR_CODE_OPERATION_UNSUPPORTED)
        } else {
            report
        }
    }

    fn run_save_get(&self, args: SaveGetCommand) -> AppRunOutcome {
        let command = "save-get";
        let registry = SaveGameRegistry::default();
        let input =
            match self.load_save_input(&args.input, args.detection.game, args.detection.rom_sha1) {
                Ok(input) => input,
                Err(report) => return self.finish(command, *report),
            };
        let (recognition, _identity, document) =
            match self.load_save_document(command, &input, &registry) {
                Ok(loaded) => loaded,
                Err(outcome) => return *outcome,
            };
        let Some(field) = document.fields.iter().find(|field| field.id == args.field) else {
            return self.finish(
                command,
                save_error_report("get", unknown_field_error(&document, &args.field)),
            );
        };
        self.finish(
            command,
            save_report(
                OperationStatus::Succeeded,
                "get",
                save_value_text(&field.value),
                Some(json!({ SAVE_DETAILS_KEY: {
                    "recognition": recognition,
                    "field": field,
                }})),
            ),
        )
    }

    pub(super) fn run_save_set(&self, args: SaveSetCommand) -> AppRunOutcome {
        let command = "save-set";
        let registry = SaveGameRegistry::default();
        let input = match self.load_save_input(
            &args.input,
            args.detection.game.clone(),
            args.detection.rom_sha1.clone(),
        ) {
            Ok(input) => input,
            Err(report) => return self.finish(command, *report),
        };
        self.run_save_write(command, input, args, &registry, false)
    }

    fn run_save_write(
        &self,
        command: &str,
        input: SaveDetectionInput,
        args: SaveSetCommand,
        registry: &SaveGameRegistry,
        create: bool,
    ) -> AppRunOutcome {
        let (recognition, identity, document) =
            match self.load_save_document(command, &input, registry) {
                Ok(loaded) => loaded,
                Err(outcome) => return *outcome,
            };
        let edits = match parse_save_assignments(&document, &args.assignments) {
            Ok(edits) => edits,
            Err(error) => return self.finish(command, save_error_report("validate", error)),
        };
        let mut result = match registry.apply(&input, &identity, &edits, args.dry_run) {
            Ok(result) => result,
            Err(error) => return self.finish(command, save_error_report("edit", error)),
        };

        // The default output takes a free name, so only a named one can be occupied.
        if args.dry_run
            && (result.preview.changed || create)
            && let Some(path) = args.output.as_deref()
            && let Err(error) = check_save_output(&args.input, path, args.force)
        {
            return self.finish(command, save_error_report("output", error));
        }

        let mut output = None;
        // An explicit output MUST exist after a success, so unchanged values still write it.
        let writes_unchanged = create || args.output.is_some();
        if !args.dry_run && (result.preview.changed || writes_unchanged) {
            if !result.preview.changed {
                result.bytes = match unchanged_save(&input, &identity) {
                    Ok(bytes) => Some(bytes),
                    Err(error) => {
                        return self.finish(command, save_error_report("serialize", error));
                    }
                };
            }
            let Some(bytes) = result.bytes.take() else {
                return self.finish(
                    command,
                    save_error_report(
                        "serialize",
                        RomWeaverError::ValidationCode(
                            ValidationCodeError::new("save_serialization_failed")
                                .with_message("the save editor returned no output bytes"),
                        ),
                    ),
                );
            };
            let extension = edited_extension(&input, &identity);
            let output_path =
                match resolve_save_output(&args.input, args.output.as_deref(), extension) {
                    Ok(path) => path,
                    Err(error) => return self.finish(command, save_error_report("output", error)),
                };
            if !args.input.as_os_str().is_empty()
                && paths_refer_to_same_file(&args.input, &output_path)
            {
                return self.finish(
                    command,
                    save_error_report(
                        "output",
                        RomWeaverError::ValidationCode(
                            ValidationCodeError::new("save_output_is_source")
                                .with_message("the edited save output must differ from the source"),
                        ),
                    ),
                );
            }
            if let Err(error) = write_save_output(&output_path, &bytes, args.force) {
                return self.finish(command, save_error_report("write", error));
            }
            output = Some(output_path);
        }

        let report_result = result;
        let mut report = save_report(
            OperationStatus::Succeeded,
            if args.dry_run {
                "preview"
            } else if create {
                "create"
            } else {
                "set"
            },
            if args.dry_run {
                "Save edit preview is valid".to_string()
            } else if create {
                "Created save is valid".to_string()
            } else if report_result.preview.changed {
                "Edited save is valid".to_string()
            } else {
                "The requested values already match the save".to_string()
            },
            Some(json!({ SAVE_DETAILS_KEY: {
                "recognition": recognition,
                "result": report_result,
                "output": output,
            }})),
        );
        // The terminal shows `details.warnings`; the editor shows the same document warnings.
        Self::append_report_warnings(&mut report, report_result.document.warnings.clone());
        if args.dry_run
            && let Some(details) = report.details.as_mut().and_then(Value::as_object_mut)
        {
            details.insert("dry_run".to_string(), json!(true));
            details.insert("writes".to_string(), json!([]));
            details.insert("downloads".to_string(), json!([]));
            details.insert("read_only".to_string(), json!(true));
        }
        if let Some(path) = output {
            report = Self::attach_emitted_files_details(report, vec![path], Some("game-save"));
        }
        self.finish(command, report)
    }

    fn run_save_export_schema(&self, args: SaveExportSchemaCommand) -> AppRunOutcome {
        let command = "save-export-schema";
        let registry = SaveGameRegistry::default();
        let Some(path) = args.input else {
            return self.finish(
                command,
                save_error_report(
                    "validate",
                    RomWeaverError::Validation(
                        "export-schema needs a save file so the handler can validate its layout"
                            .to_string(),
                    ),
                ),
            );
        };
        let input = match self.load_save_input(&path, args.detection.game, args.detection.rom_sha1)
        {
            Ok(input) => input,
            Err(report) => return self.finish(command, *report),
        };
        let (recognition, identity, document) =
            match self.load_save_document(command, &input, &registry) {
                Ok(loaded) => loaded,
                Err(outcome) => return *outcome,
            };
        self.finish(
            command,
            save_report(
                OperationStatus::Succeeded,
                "schema",
                format!("{} save field schema", identity.name),
                Some(json!({ SAVE_DETAILS_KEY: {
                    "recognition": recognition,
                    "schema": {
                        "game": document.identity,
                        "fields": document.fields,
                    },
                }})),
            ),
        )
    }

    /// Reads a whole save file, up to the editor's size limit.
    pub(super) fn read_save_file(
        &self,
        path: &Path,
    ) -> std::result::Result<Vec<u8>, Box<OperationReport>> {
        if let Some(report) = self.require_readable_file(OperationFamily::Save, None, path, None) {
            return Err(Box::new(report));
        }
        process_cancellation_token()
            .check()
            .map_err(|error| Box::new(save_error_report("read", error)))?;
        let metadata = fs::metadata(path).map_err(|error| {
            Box::new(save_error_report(
                "read",
                RomWeaverError::io_path(rom_weaver_core::IoOp::Open, path, error),
            ))
        })?;
        if metadata.len() > MAX_SAVE_INPUT_SIZE {
            return Err(Box::new(save_error_report(
                "validate",
                RomWeaverError::ValidationCode(
                    ValidationCodeError::new("save_size_limit")
                        .with_message("the save file is larger than 128 MiB")
                        .with_field("save_size", metadata.len()),
                ),
            )));
        }
        let bytes = fs::read(path).map_err(|error| {
            Box::new(save_error_report(
                "read",
                RomWeaverError::io_path(rom_weaver_core::IoOp::Open, path, error),
            ))
        })?;
        process_cancellation_token()
            .check()
            .map_err(|error| Box::new(save_error_report("read", error)))?;
        trace!(path = %path.display(), save_size = bytes.len(), "loaded save editor input");
        Ok(bytes)
    }

    fn load_save_input(
        &self,
        path: &Path,
        selected_game: Option<String>,
        rom_sha1: Option<String>,
    ) -> std::result::Result<SaveDetectionInput, Box<OperationReport>> {
        let bytes = self.read_save_file(path)?;
        let rom_sha1 = match rom_sha1 {
            Some(value)
                if value.len() == 40 && value.bytes().all(|byte| byte.is_ascii_hexdigit()) =>
            {
                Some(value.to_ascii_lowercase())
            }
            Some(value) => {
                return Err(Box::new(save_error_report(
                    "validate",
                    RomWeaverError::ValidationCode(
                        ValidationCodeError::new("save_rom_sha1_invalid")
                            .with_message(format!(
                                "--rom-sha1 must be 40 hexadecimal characters, not `{value}`"
                            ))
                            .with_field("rom_sha1", value),
                    ),
                )));
            }
            None => None,
        };
        Ok(SaveDetectionInput {
            bytes,
            selected_game,
            rom_sha1,
        })
    }
}

fn detect_for_edit(
    input: &SaveDetectionInput,
    registry: &SaveGameRegistry,
) -> std::result::Result<(SaveRecognition, SaveGameIdentity), Box<(SaveRecognition, String)>> {
    let recognition = registry.detect(input);
    match &recognition.outcome {
        SaveRecognitionOutcome::Recognized { candidate } => {
            let identity = candidate.identity.clone();
            Ok((recognition, identity))
        }
        // A Dreamcast VMU card with several games opens the first one listed.
        SaveRecognitionOutcome::Ambiguous { candidates }
            if rom_weaver_core::save::is_vmu_image(&input.bytes) =>
        {
            let identity = candidates[0].identity.clone();
            Ok((recognition, identity))
        }
        SaveRecognitionOutcome::Ambiguous { candidates } => Err(Box::new((
            recognition.clone(),
            format!(
                "validation failed: save recognition is ambiguous; select one of: {}",
                candidates
                    .iter()
                    .map(|candidate| candidate.identity.id.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            ),
        ))),
        SaveRecognitionOutcome::Unsupported { reasons } => Err(Box::new((
            recognition.clone(),
            unsupported_save_message(input, reasons, registry),
        ))),
    }
}

/// A save for a game the caller chose that fails its checksums is a blank or
/// damaged save, not a missing editor; say so instead of "no editor".
fn unsupported_save_message(
    input: &SaveDetectionInput,
    reasons: &[SaveRecognitionReason],
    registry: &SaveGameRegistry,
) -> String {
    match &input.selected_game {
        Some(game) if reasons.contains(&SaveRecognitionReason::ChecksumMismatch) => {
            let game_name = registry
                .definitions()
                .into_iter()
                .find(|definition| {
                    definition.identity.id == rom_weaver_core::save::split_game_selection(game).0
                })
                .map_or_else(|| game.clone(), |definition| definition.identity.name);
            format!(
                "This save failed its integrity checks for {game_name}. It may be blank, corrupt, or from another game."
            )
        }
        _ => "unsupported operation: rom-weaver has no editor for this save".to_string(),
    }
}

fn recognized_identity(recognition: &SaveRecognition) -> Option<&SaveGameIdentity> {
    match &recognition.outcome {
        SaveRecognitionOutcome::Recognized { candidate } => Some(&candidate.identity),
        SaveRecognitionOutcome::Ambiguous { .. } | SaveRecognitionOutcome::Unsupported { .. } => {
            None
        }
    }
}

fn parse_save_assignments(
    document: &SaveDocument,
    assignments: &[String],
) -> Result<Vec<SaveEdit>> {
    let mut fields = HashSet::new();
    assignments
        .iter()
        .map(|assignment| {
            let (field_id, raw_value) = assignment.split_once('=').ok_or_else(|| {
                RomWeaverError::ValidationCode(
                    ValidationCodeError::new("save_assignment_invalid")
                        .with_message(format!("`{assignment}` is not a FIELD=VALUE assignment"))
                        .with_field("assignment", assignment.as_str()),
                )
            })?;
            if field_id.is_empty() || !fields.insert(field_id.to_string()) {
                let message = if field_id.is_empty() {
                    format!("`{assignment}` names no save field; use FIELD=VALUE")
                } else {
                    format!("save field `{field_id}` is set more than once; keep one value")
                };
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new("save_edit_conflict")
                        .with_message(message)
                        .with_field("field", field_id),
                ));
            }
            let field = document
                .fields
                .iter()
                .find(|field| field.id == field_id)
                .ok_or_else(|| unknown_field_error(document, field_id))?;
            Ok(SaveEdit {
                field: field_id.to_string(),
                value: parse_save_value(field, raw_value)?,
            })
        })
        .collect()
}

/// How many field IDs an unknown-field error lists.
const LISTED_SAVE_FIELDS: usize = 12;

fn unknown_field_error(document: &SaveDocument, requested: &str) -> RomWeaverError {
    let ids = || document.fields.iter().map(|field| field.id.as_str());
    let hint = rom_weaver_core::did_you_mean_suffix(requested, ids().map(|id| (id, id)));
    let hint = hint.strip_suffix('?').unwrap_or(&hint);
    let listed = ids()
        .take(LISTED_SAVE_FIELDS)
        .collect::<Vec<_>>()
        .join(", ");
    let count = document.fields.len();
    let fields = if count > LISTED_SAVE_FIELDS {
        format!("it has {count} fields, such as {listed}")
    } else {
        format!("valid fields: {listed}")
    };
    RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_field_invalid")
            .with_message(format!(
                "this save has no field `{requested}`{hint}; {fields}. Run `rom-weaver save \
                 export-schema SAVE` for every field ID, or `rom-weaver save inspect SAVE` for the \
                 current values"
            ))
            .with_field("field", requested),
    )
}

/// What a number field takes, such as `a whole number from 0 to 255`. Also returns whether
/// `error` is about the size of the number.
fn number_field_needs(field: &SaveField, signed: bool, error: &ParseIntError) -> String {
    let (lowest, highest) = if signed {
        (i64::from(i32::MIN), i64::from(i32::MAX))
    } else {
        (0, i64::from(u32::MAX))
    };
    let min = field.constraints.min.unwrap_or(lowest);
    let max = field.constraints.max.unwrap_or(highest);
    let out_of_range = matches!(
        error.kind(),
        IntErrorKind::PosOverflow | IntErrorKind::NegOverflow
    );
    let note = if out_of_range { "out of range: " } else { "" };
    format!(
        "{note}save field `{}` needs a whole number from {min} to {max}",
        field.id
    )
}

fn parse_save_value(field: &SaveField, raw: &str) -> Result<SaveValue> {
    let type_error = |needs: &str| {
        RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_value_type_invalid")
                .with_message(format!("{needs}, not `{raw}`"))
                .with_field("field", field.id.as_str())
                .with_field("value", raw),
        )
    };
    match &field.value {
        SaveValue::Text(_) => Ok(SaveValue::Text(raw.to_string())),
        SaveValue::U32(_) => raw
            .parse::<u32>()
            .map(SaveValue::U32)
            .map_err(|error| type_error(&number_field_needs(field, false, &error))),
        SaveValue::I32(_) => raw
            .parse::<i32>()
            .map(SaveValue::I32)
            .map_err(|error| type_error(&number_field_needs(field, true, &error))),
        SaveValue::Bool(_) => match raw.to_ascii_lowercase().as_str() {
            "true" | "yes" | "1" => Ok(SaveValue::Bool(true)),
            "false" | "no" | "0" => Ok(SaveValue::Bool(false)),
            _ => Err(type_error(&format!(
                "save field `{}` needs true or false",
                field.id
            ))),
        },
        SaveValue::Enum(_) => field
            .constraints
            .choices
            .iter()
            .find(|choice| choice.eq_ignore_ascii_case(raw))
            .cloned()
            .map(SaveValue::Enum)
            .ok_or_else(|| {
                RomWeaverError::ValidationCode(
                    ValidationCodeError::new("save_enum_invalid")
                        .with_message(format!(
                            "save field `{}` cannot be `{raw}`; choose one of: {}",
                            field.id,
                            field.constraints.choices.join(", ")
                        ))
                        .with_field("field", field.id.as_str())
                        .with_field("value", raw),
                )
            }),
        SaveValue::List(_) | SaveValue::Table(_) | SaveValue::Object(_) => {
            Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("save_value_type_invalid")
                    .with_message(format!(
                        "save field `{}` holds a list or table, which FIELD=VALUE cannot set",
                        field.id
                    ))
                    .with_field("field", field.id.as_str()),
            ))
        }
    }
}

pub(super) fn save_report(
    status: OperationStatus,
    stage: &str,
    label: String,
    details: Option<Value>,
) -> OperationReport {
    let mut report = match status {
        OperationStatus::Succeeded => OperationReport::succeeded(
            OperationFamily::Save,
            Some("game-save".to_string()),
            stage,
            label,
            Some(100.0),
            None,
        ),
        OperationStatus::Unsupported => OperationReport::unsupported(
            OperationFamily::Save,
            Some("game-save".to_string()),
            stage,
            label,
            None,
        ),
        _ => OperationReport::failed(
            OperationFamily::Save,
            Some("game-save".to_string()),
            stage,
            label,
            None,
        ),
    };
    report.details = details;
    report
}

pub(super) fn save_error_report(stage: &str, error: RomWeaverError) -> OperationReport {
    let structured = match &error {
        RomWeaverError::ValidationCode(error) => json!({
            "code": error.code(),
            "fields": error.fields().iter().map(|field| json!({
                "key": field.key,
                "value": field.value.to_string(),
            })).collect::<Vec<_>>(),
        }),
        RomWeaverError::Cancelled => json!({ "code": "save_cancelled", "fields": [] }),
        RomWeaverError::Unsupported(_) => {
            json!({ "code": "save_unsupported", "fields": [] })
        }
        RomWeaverError::Io(_) | RomWeaverError::IoPath { .. } => {
            json!({ "code": "save_io_failed", "fields": [] })
        }
        RomWeaverError::Validation(_) => {
            json!({ "code": "save_validation_failed", "fields": [] })
        }
        RomWeaverError::UnknownFormat { .. } => {
            json!({ "code": "save_format_unknown", "fields": [] })
        }
        RomWeaverError::ThreadPoolBuild(_) => {
            json!({ "code": "save_thread_pool_failed", "fields": [] })
        }
    };
    save_report(
        OperationStatus::Failed,
        stage,
        error.to_string(),
        Some(json!({ SAVE_DETAILS_KEY: { "error": structured } })),
    )
    .with_error(&error)
}

fn save_value_text(value: &SaveValue) -> String {
    match value {
        SaveValue::Text(value) | SaveValue::Enum(value) => value.clone(),
        SaveValue::U32(value) => value.to_string(),
        SaveValue::I32(value) => value.to_string(),
        SaveValue::Bool(value) => value.to_string(),
        SaveValue::List(value) => serde_json::to_string(value).unwrap_or_else(|_| "[]".into()),
        SaveValue::Table(value) => serde_json::to_string(value).unwrap_or_else(|_| "[]".into()),
        SaveValue::Object(value) => serde_json::to_string(value).unwrap_or_else(|_| "{}".into()),
    }
}

/// The input's bytes, or the save in the layout an edit writes when the input's is only read.
fn unchanged_save(input: &SaveDetectionInput, identity: &SaveGameIdentity) -> Result<Vec<u8>> {
    let selection = input.selected_game.as_deref().or(Some(&identity.id));
    match rom_weaver_core::unwrap_save_container_for(&input.bytes, selection) {
        Some((container, inner)) if container.output_extension().is_some() => {
            container.wrap(&inner)
        }
        _ => Ok(input.bytes.clone()),
    }
}

/// The extension of an edited save whose layout is only read, so that the output has another one.
fn edited_extension(
    input: &SaveDetectionInput,
    identity: &SaveGameIdentity,
) -> Option<&'static str> {
    let selection = input.selected_game.as_deref().or(Some(&identity.id));
    rom_weaver_core::unwrap_save_container_for(&input.bytes, selection)?
        .0
        .output_extension()
}

/// `game-edited.sav`, numbered when that name is taken. `extension` replaces the input's own.
/// The checks a save write makes on its output before it writes.
fn check_save_output(input: &Path, output: &Path, force: bool) -> Result<()> {
    if !input.as_os_str().is_empty() && paths_refer_to_same_file(input, output) {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_output_is_source")
                .with_message("the edited save output must differ from the source"),
        ));
    }
    check_output_available(output, force)
}

fn resolve_save_output(
    input: &Path,
    requested: Option<&Path>,
    extension: Option<&str>,
) -> Result<PathBuf> {
    if let Some(requested) = requested {
        return Ok(requested.to_path_buf());
    }
    let parent = input.parent().unwrap_or_else(|| Path::new("."));
    let stem = input
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("save");
    let extension = extension.or_else(|| input.extension().and_then(|value| value.to_str()));
    let suffix = match extension {
        Some(extension) if !extension.is_empty() => format!(".{extension}"),
        _ => String::new(),
    };
    free_marked_path(parent, stem, "edited", &suffix).ok_or_else(|| {
        RomWeaverError::Validation("could not find an unused edited save output path".to_string())
    })
}

/// `{stem}-{marker}{suffix}`, numbered when that name is taken. `None` when every number is.
pub(super) fn free_marked_path(
    parent: &Path,
    stem: &str,
    marker: &str,
    suffix: &str,
) -> Option<PathBuf> {
    (0u32..=u32::MAX)
        .map(|attempt| match attempt {
            0 => parent.join(format!("{stem}-{marker}{suffix}")),
            _ => parent.join(format!("{stem}-{marker}-{attempt}{suffix}")),
        })
        .find(|candidate| !candidate.exists())
}

#[cfg(target_arch = "wasm32")]
pub(super) fn write_save_output(path: &Path, bytes: &[u8], force: bool) -> Result<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|error| {
            RomWeaverError::io_path(rom_weaver_core::IoOp::CreateDir, parent, error)
        })?;
    }
    ensure_output_available(path, force)?;
    process_cancellation_token().check()?;
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(path)
        .map_err(|error| RomWeaverError::io_path(rom_weaver_core::IoOp::Create, path, error))?;
    file.write_all(bytes)
        .map_err(|error| RomWeaverError::io_path(rom_weaver_core::IoOp::Write, path, error))?;
    file.sync_all()
        .map_err(|error| RomWeaverError::io_path(rom_weaver_core::IoOp::Write, path, error))?;
    Ok(())
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn write_save_output(path: &Path, bytes: &[u8], force: bool) -> Result<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|error| {
            RomWeaverError::io_path(rom_weaver_core::IoOp::CreateDir, parent, error)
        })?;
    }
    ensure_output_available(path, force)?;
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("edited-save");
    let staged = (0u32..=u32::MAX)
        .map(|suffix| parent.join(format!(".{name}.rom-weaver-{suffix}.tmp")))
        .find(|candidate| !candidate.exists())
        .ok_or_else(|| {
            RomWeaverError::Validation("could not reserve a staged save output path".into())
        })?;
    rom_weaver_core::register_in_progress_output(&staged);
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&staged)
            .map_err(|error| {
                RomWeaverError::io_path(rom_weaver_core::IoOp::Create, &staged, error)
            })?;
        file.write_all(bytes).map_err(|error| {
            RomWeaverError::io_path(rom_weaver_core::IoOp::Write, &staged, error)
        })?;
        file.sync_all().map_err(|error| {
            RomWeaverError::io_path(rom_weaver_core::IoOp::Write, &staged, error)
        })?;
        drop(file);
        process_cancellation_token().check()?;
        let install = if force {
            fs::rename(&staged, path)
        } else {
            CliApp::install_staged_no_overwrite_with(&staged, path, |source, destination| {
                fs::hard_link(source, destination)
            })
            .inspect(|()| {
                if let Err(error) = fs::remove_file(&staged)
                    && error.kind() != std::io::ErrorKind::NotFound
                {
                    warn!(path = %staged.display(), %error, "could not remove installed save staging file");
                }
            })
        };
        match install {
            Ok(()) => Ok(()),
            Err(_error) if force && path.exists() => {
                let backup = (0u32..=u32::MAX)
                    .map(|suffix| parent.join(format!(".{name}.rom-weaver-backup-{suffix}.tmp")))
                    .find(|candidate| !candidate.exists())
                    .ok_or_else(|| {
                        RomWeaverError::Validation(
                            "could not reserve a save output backup path".into(),
                        )
                    })?;
                fs::rename(path, &backup).map_err(|backup_error| {
                    RomWeaverError::io_path(rom_weaver_core::IoOp::Write, path, backup_error)
                })?;
                if let Err(install_error) = fs::rename(&staged, path) {
                    let _ = fs::rename(&backup, path);
                    return Err(RomWeaverError::io_path(
                        rom_weaver_core::IoOp::Write,
                        path,
                        install_error,
                    ));
                }
                fs::remove_file(&backup).map_err(|cleanup_error| {
                    RomWeaverError::io_path(rom_weaver_core::IoOp::Write, &backup, cleanup_error)
                })
            }
            Err(error) => Err(RomWeaverError::io_path(
                rom_weaver_core::IoOp::Write,
                path,
                error,
            )),
        }
    })();
    if result.is_err() {
        let _ = fs::remove_file(&staged);
    }
    rom_weaver_core::complete_in_progress_output(&staged);
    if result.is_err() {
        rom_weaver_core::complete_in_progress_output(path);
    }
    result?;
    rom_weaver_core::complete_in_progress_output(path);
    Ok(())
}
