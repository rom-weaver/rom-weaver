//! Shared dry-run planning for commands that do not have a command-specific
//! planner. Plans validate inputs without publishing output files or downloading
//! remote sources.

use super::*;
use crate::patch_apply::{DiscFlags, code_flag_conflict, dcp_flag_conflict, flag_conflict_report};
use crate::patch_apply_dcp::DCP_NEEDS_DISC_SHEET;
use crate::rom_header_tools::{refuse_disc_sheet, refuse_empty_input};

/// What a dry-run plan reports beyond the command, family, and label.
#[derive(Default)]
pub(super) struct PlanReportOptions {
    pub(super) writes: Vec<String>,
    pub(super) downloads: Vec<String>,
    pub(super) notes: Vec<String>,
    pub(super) read_only: bool,
    /// An extra `details` entry keyed by the command name.
    pub(super) command_details: Option<(&'static str, Value)>,
    pub(super) warnings: Vec<String>,
}

impl CliApp {
    /// Return a terminal plan for commands whose normal path can mutate data.
    /// `compress`, `trim`, and the ordinary `patch apply` path keep their
    /// existing detailed planners.
    pub(super) fn plan_dry_run(&self, command: &Commands) -> Option<AppRunOutcome> {
        match command {
            // Save writes render their field-level preview and integrity summary.
            // The shared planner MUST NOT intercept them.
            Commands::Compress(_)
            | Commands::Trim(_)
            | Commands::Save(SaveCommands::Set(_) | SaveCommands::Create(_)) => None,
            Commands::Patch(PatchCommands::Apply(args)) if self.plain_patch_plan(args) => None,
            Commands::Patch(PatchCommands::Apply(args)) => {
                Some(self.plan_patch_apply_dry_run(args))
            }
            Commands::Probe(args) => Some(self.plan_selecting_input(
                "probe",
                &args.input,
                &SelectFlag {
                    flag: "--select",
                    select: &args.selection.select,
                    no_extract: args.selection.no_extract,
                },
                true,
            )),
            #[cfg(not(target_arch = "wasm32"))]
            Commands::Verify(args) | Commands::Tools(ToolsCommands::ChdVerify(args)) => {
                let command = Self::command_name(command);
                Some(match self.chd_verify_input_failure(args) {
                    Some(report) => self.finish(command, report),
                    None => self.read_only_dry_run(command),
                })
            }
            Commands::Checksum(args) => {
                // Check every input in order, as the real run reads them.
                let unreadable = std::iter::once(&args.input)
                    .chain(&args.more_inputs)
                    .find_map(|input| {
                        self.plan_readable_file("checksum", OperationFamily::Command, input)
                            .or_else(|| {
                                self.plan_unused_select(
                                    "checksum",
                                    input,
                                    &SelectFlag {
                                        flag: "--select",
                                        select: &args.select,
                                        no_extract: args.no_extract,
                                    },
                                    false,
                                )
                            })
                    });
                Some(unreadable.unwrap_or_else(|| self.read_only_dry_run("checksum")))
            }
            Commands::Cheat(args) => {
                Some(self.plan_read_only_input("cheat", OperationFamily::Patch, &args.input))
            }
            Commands::Save(
                SaveCommands::Identify(SaveIdentifyCommand { input, .. })
                | SaveCommands::Inspect(SaveInspectCommand { input, .. })
                | SaveCommands::Get(SaveGetCommand { input, .. })
                | SaveCommands::ExportSchema(SaveExportSchemaCommand {
                    input: Some(input), ..
                }),
            ) => Some(self.plan_read_only_input(
                Self::command_name(command),
                OperationFamily::Save,
                input,
            )),
            Commands::Save(SaveCommands::Convert(args)) => {
                Some(self.plan_save_convert_dry_run(args))
            }
            Commands::Patch(PatchCommands::Validate(args)) => {
                Some(self.plan_patch_validate_dry_run(args))
            }
            Commands::Extract(args) => Some(self.plan_extract_dry_run(args)),
            #[cfg(not(target_arch = "wasm32"))]
            Commands::Convert(args) => Some(self.plan_convert_dry_run(args)),
            Commands::Ingest(args) => Some(self.plan_ingest_dry_run(args)),
            Commands::Patch(PatchCommands::Create(args)) => {
                Some(self.plan_patch_create_dry_run(args))
            }
            Commands::Bundle(WeaveCommands::Create(args)) => {
                Some(self.plan_weave_create_dry_run(args))
            }
            Commands::Bundle(WeaveCommands::Parse(args)) => {
                Some(self.plan_weave_parse_dry_run(args))
            }
            Commands::Patch(PatchCommands::Undo(args)) => Some(self.plan_ppf_undo_dry_run(args)),
            Commands::Tools(ToolsCommands::Msu1(args)) => Some(self.plan_msu1_dry_run(args)),
            Commands::Header(HeaderCommands::Remove(args)) => {
                let output = (args.output.as_path(), args.common.force);
                Some(self.plan_header_tool_dry_run(command, &args.input, None, output))
            }
            Commands::Header(HeaderCommands::Add(args)) => Some(self.plan_header_tool_dry_run(
                command,
                &args.input,
                args.from.as_deref(),
                (args.output.as_path(), args.common.force),
            )),
            Commands::Header(HeaderCommands::Repair(args)) => {
                let output = (args.output.as_path(), args.common.force);
                Some(self.plan_header_tool_dry_run(command, &args.input, None, output))
            }
            Commands::Header(HeaderCommands::N64ByteOrder(args)) => {
                let output = (args.output.as_path(), args.common.force);
                Some(self.plan_header_tool_dry_run(command, &args.input, None, output))
            }
            Commands::Setup(args) => Some(self.plan_full_database_dry_run("setup", args)),
            Commands::Identify(args) => Some(self.plan_identify_dry_run(args)),
            Commands::Database(command) => Some(self.plan_database_dry_run(command)),
            Commands::Playlist(args) => Some(self.plan_playlist_dry_run(args)),
            Commands::Rename(args) => Some(self.plan_rename_dry_run(args)),
            _ => Some(self.read_only_dry_run(Self::command_name(command))),
        }
    }

    /// Plans a command that only reads one input and may pick a file inside it.
    fn plan_selecting_input(
        &self,
        command: &str,
        input: &Path,
        selection: &SelectFlag<'_>,
        stop_on_single_payload_codec: bool,
    ) -> AppRunOutcome {
        self.plan_readable_file(command, OperationFamily::Command, input)
            .or_else(|| {
                self.plan_unused_select(command, input, selection, stop_on_single_payload_codec)
            })
            .unwrap_or_else(|| self.read_only_dry_run(command))
    }

    /// Fail a plan whose `--select` no archive can use, as the real run does.
    fn plan_unused_select(
        &self,
        command: &str,
        input: &Path,
        selection: &SelectFlag<'_>,
        stop_on_single_payload_codec: bool,
    ) -> Option<AppRunOutcome> {
        let error = self
            .plan_select(selection, &[input], stop_on_single_payload_codec)
            .err()?;
        Some(self.plan_failed(command, OperationFamily::Command, &error.to_string()))
    }

    /// A plain apply already resolves its complete output/compression plan
    /// without network or persistent writes. More indirect forms are planned
    /// here before weave loading can download or extract a member.
    fn plain_patch_plan(&self, args: &PatchApplyCommand) -> bool {
        args.bundle.is_none()
            && (!args.patches.is_empty() || !args.codes.is_empty())
            && args.emit_bundle.is_none()
            && !args.tui
            && !self.applies_dcp(args)
            && matches!(self.detect_weave_apply_source(args), Ok(None))
    }

    /// Check the flags that depend on whether there is a weave. A weave can add patches and cheats
    /// this plan does not read, so what depends on them stays unchecked.
    fn plan_weave_dependent_flags(&self, args: &PatchApplyCommand) -> Option<AppRunOutcome> {
        match self.detect_weave_apply_source(args) {
            Ok(Some(_)) => super::weave_apply::ensure_weave_patches_not_replaced(args)
                .and_then(|()| {
                    // Without extraction no archive opens, so nothing in the weave can use it.
                    if args.no_extract {
                        self.plan_patch_apply_select(args)?;
                    }
                    Ok(())
                })
                .err()
                .map(|error| self.plan_patch_apply_error(error)),
            Ok(None) => self.refuse_unwoven_apply_flags(args),
            Err(error) => Some(self.plan_patch_apply_error(error)),
        }
    }

    /// Refuse the flags a run without a weave refuses or leaves unused.
    pub(super) fn refuse_unwoven_apply_flags(
        &self,
        args: &PatchApplyCommand,
    ) -> Option<AppRunOutcome> {
        if let Err(error) = super::weave_apply::ensure_no_weave_only_flag(args) {
            return Some(self.plan_patch_apply_error(error));
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(outcome) = self.refuse_unused_cheat_flag(args, None) {
            return Some(outcome);
        }
        let error = self.plan_patch_apply_select(args).err()?;
        Some(self.plan_patch_apply_error(error))
    }

    /// Fail a `patch apply` plan with the exit code the error gives the real run.
    fn plan_patch_apply_error(&self, error: RomWeaverError) -> AppRunOutcome {
        let report = OperationReport::failed_with_error(
            OperationFamily::Patch,
            None,
            "validate",
            error,
            None,
        );
        self.finish("patch-apply", report)
    }

    /// Refuse the flag conflicts the real run refuses.
    fn plan_flag_conflicts(&self, args: &PatchApplyCommand) -> Option<AppRunOutcome> {
        if self.applies_dcp(args) {
            return self.plan_plain_dcp_output(args).or_else(|| {
                dcp_flag_conflict(args)
                    .map(|message| self.finish("patch-apply", flag_conflict_report(message, None)))
            });
        }
        let mut message = code_flag_conflict(args);
        if message.is_none() && detect_disc_sheet(&args.input).is_some() {
            match parse_expect_tokens(&args.expect_out, "--expect-out", false) {
                Ok(spec) => {
                    message = DiscFlags::new(args, !spec.checksums.is_empty()).conflict();
                }
                Err(error) => return Some(self.plan_patch_apply_error(error)),
            }
        }
        message.map(|message| self.finish("patch-apply", flag_conflict_report(message, None)))
    }

    fn plan_plain_dcp_output(&self, args: &PatchApplyCommand) -> Option<AppRunOutcome> {
        if !self.is_plain_dcp_apply(args) {
            return None;
        }
        if args.output.is_none() {
            return Some(self.refuse_missing_patch_output(args));
        }
        self.validate_patch_apply_output_preflight(args, None, &args.input, None)
    }

    fn plan_dcp_input(&self, args: &PatchApplyCommand) -> Option<AppRunOutcome> {
        if let Err(error) = self.plan_dcp_compression_input(args) {
            return Some(self.plan_patch_apply_error(error));
        }
        if !self.is_plain_dcp_apply(args) {
            return None;
        }
        if detect_disc_sheet(&args.input).is_some() {
            let error = self.plan_dcp_destinations(args).err()?;
            return Some(self.plan_patch_apply_error(error));
        }
        let report = OperationReport::failed(
            OperationFamily::Patch,
            None,
            "validate",
            DCP_NEEDS_DISC_SHEET,
            None,
        );
        Some(self.finish("patch-apply", report))
    }

    pub(super) fn plan_patch_apply_dry_run(&self, args: &PatchApplyCommand) -> AppRunOutcome {
        let command = "patch-apply";
        if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Patch, &args.input)
        {
            return outcome;
        }
        for patch in &args.patches {
            if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Patch, patch) {
                return outcome;
            }
        }
        if let Some(outcome) = self.plan_weave_dependent_flags(args) {
            return outcome;
        }
        let downloads = match self.plan_weave_source(command, args.bundle.as_deref()) {
            Ok(downloads) => downloads,
            Err(outcome) => return outcome,
        };
        if let Some(outcome) = self.plan_flag_conflicts(args) {
            return outcome;
        }
        if let Some(outcome) =
            self.plan_available_outputs(command, OperationFamily::Patch, &args.output, args.force)
        {
            return outcome;
        }
        if let Some(outcome) = self.plan_dcp_input(args) {
            return outcome;
        }
        let msu1_pack = match Self::read_apply_msu1_pack(&args.msu1) {
            Ok(pack) => pack,
            Err(error) => {
                return self.plan_patch_apply_error(error);
            }
        };
        let msu1_sources = Self::msu1_source_paths(&args.msu1, msu1_pack.as_ref());
        let output_check = args.output.as_deref().map_or(Ok(()), |output| {
            Self::ensure_patch_output_preserves_sources(output, &msu1_sources, None)
        });
        let sources = std::iter::once(&args.input)
            .chain(&args.patches)
            .chain(args.bundle.iter().filter(|path| path.exists()));
        if let Err(error) = output_check
            .and_then(|()| Self::ensure_emit_weave_destination(args, sources, &msu1_sources))
        {
            return self.plan_patch_apply_error(error);
        }
        let mut writes = args
            .output
            .as_ref()
            .map(|path| vec![path.display().to_string()])
            .unwrap_or_default();
        if let Some(weave) = &args.emit_bundle {
            writes.push(weave.display().to_string());
        }
        let mut options = PlanReportOptions {
            writes,
            downloads,
            notes: vec![
                "weave contents, archive members, and remote sources are not resolved during dry run"
                    .to_string(),
            ],
            ..PlanReportOptions::default()
        };
        if let Some(pack) = msu1_pack {
            Self::plan_apply_msu1_dry_run(args, &pack, &mut options);
        }
        self.plan_report(
            command,
            OperationFamily::Patch,
            "dry run: would resolve the patch weave or source; nothing written",
            options,
        )
    }

    /// Add the `--msu1` copies to an apply plan. A pack that cannot be copied is a warning.
    /// Without an `-o` file, the output name is not resolved here, so the plan only notes the
    /// copy.
    fn plan_apply_msu1_dry_run(
        args: &PatchApplyCommand,
        pack: &super::msu1::Msu1Pack,
        options: &mut PlanReportOptions,
    ) {
        let Some(rom) = args.output.as_deref().filter(|path| !path.is_dir()) else {
            options.notes.push(
                "--msu1 copies the pack beside the output file, which dry run does not resolve without an -o file"
                    .to_string(),
            );
            return;
        };
        match super::msu1::plan_apply_msu1_copy(pack, Some(rom), args.force) {
            Ok(plan) => {
                options.writes.extend(
                    plan.target_paths()
                        .iter()
                        .map(|path| path.display().to_string()),
                );
                options.warnings.extend(plan.warnings());
                options.command_details = Some(("msu1", json!(plan)));
            }
            Err(warning) => options.warnings.push(warning),
        }
    }

    fn plan_extract_dry_run(&self, args: &ExtractCommand) -> AppRunOutcome {
        let command = "extract";
        if let Some(outcome) =
            self.plan_readable_file(command, OperationFamily::Container, &args.input)
        {
            return outcome;
        }
        if let Err(report) = self.validate_extract_dry_run(args) {
            return self.finish(command, *report);
        }
        self.plan_succeeded(
            command,
            OperationFamily::Container,
            "dry run: would extract matching entries; nothing written",
            vec![args.output.display().to_string()],
            vec![
                "nested archives, entry data, and output-directory access are not validated during dry run"
                    .to_string(),
            ],
        )
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn plan_convert_dry_run(&self, args: &ConvertCommand) -> AppRunOutcome {
        match self.plan_convert(args) {
            Ok(plan) => self.plan_report(
                "convert",
                OperationFamily::Container,
                &format!(
                    "dry run: would convert `{}` to {}; nothing written",
                    args.input.display(),
                    plan.format
                ),
                PlanReportOptions {
                    writes: plan
                        .writes
                        .iter()
                        .map(|path| path.display().to_string())
                        .collect(),
                    notes: plan.notes,
                    warnings: plan.warnings,
                    ..PlanReportOptions::default()
                },
            ),
            Err(report) => self.finish("convert", *report),
        }
    }

    /// Fail an extract plan where the real run would without asking a question: no container
    /// matches the input, a `--select` pattern matches no entry, the filters leave nothing to
    /// extract, or an output already exists and `--force` is not set.
    fn validate_extract_dry_run(
        &self,
        args: &ExtractCommand,
    ) -> std::result::Result<(), Box<OperationReport>> {
        let context = self.context(args.threading.threads);
        let threads = context.single_thread_execution();
        if args.output.exists() && !args.output.is_dir() {
            return Err(Box::new(OperationReport::failed_with_error(
                OperationFamily::Container,
                None,
                "validate",
                RomWeaverError::io_path(
                    IoOp::Write,
                    &args.output,
                    std::io::Error::from(std::io::ErrorKind::NotADirectory),
                ),
                threads,
            )));
        }
        let handler = self.probe_extract_container(&args.input, threads.clone())?;
        if let Some(report) =
            self.extract_parent_failure(&args.input, args.parent.as_deref(), handler.as_ref())
        {
            return Err(Box::new(report));
        }
        let descriptor = handler.descriptor();
        // The real run ignores --split-bin, with a warning, for any other container.
        let split_bin = args.split_bin && Self::honors_split_bin(handler.as_ref());
        Self::expanded_extract_selections(
            handler.as_ref(),
            &args.input,
            &args.select,
            split_bin,
            &context,
        )
        .and_then(|selections| {
            handler.validate_extract(
                &ContainerExtractRequest {
                    source: args.input.clone(),
                    selections,
                    kind_filter: Self::archive_entry_kind_filter(
                        args.rom_filter(),
                        args.patch_filter(),
                    ),
                    out_dir: args.output.clone(),
                    split_bin,
                    ignore_common_files: !args.no_ignore,
                    overwrite: args.force,
                    parent: args.parent.clone(),
                    containing_archive: None,
                },
                &context,
            )
        })
        .map_err(|error| {
            debug!(
                source = %args.input.display(),
                format = descriptor.name,
                error = %error,
                "extract dry run rejected the request"
            );
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Container,
                Some(descriptor.name.to_string()),
                "extract",
                error,
                threads,
            ))
        })
    }

    /// Fail a plan whose `outputs` the real run would refuse to overwrite.
    fn plan_available_outputs<'a>(
        &self,
        command: &str,
        family: OperationFamily,
        outputs: impl IntoIterator<Item = &'a PathBuf>,
        force: bool,
    ) -> Option<AppRunOutcome> {
        let error = outputs
            .into_iter()
            .find_map(|output| check_output_available(output, force).err())?;
        debug!(command, error = %error, "dry run rejected an occupied output");
        Some(self.finish(
            command,
            OperationReport::failed_with_error(family, None, "validate", error, None),
        ))
    }

    fn plan_playlist_dry_run(&self, args: &PlaylistCommand) -> AppRunOutcome {
        let command = "playlist";
        match args.lpl_job() {
            Ok(Some(job)) => return self.plan_lpl_dry_run(&job),
            Ok(None) => {}
            Err(error) => return self.finish(command, super::playlist::playlist_failure(error)),
        }
        for input in &args.input {
            if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Command, input)
            {
                return outcome;
            }
        }
        let planned = super::playlist::plan_job(args, &self.containers).and_then(|job| {
            if let Some(codec) = args.codec.as_deref() {
                self.validate_playlist_zip_codec(&job, codec)?;
            }
            self.check_playlist_discs_compress(&job)?;
            Ok(job)
        });
        match planned {
            Ok(job) => {
                let plan = json!(job.dry_run_plan());
                let mut label = "dry run: would write the playlist; nothing written".to_string();
                label.push_str(&super::rename::change_lines(job.changes()));
                self.plan_report(
                    command,
                    OperationFamily::Command,
                    &label,
                    PlanReportOptions {
                        writes: job
                            .writes()
                            .iter()
                            .map(|path| path.display().to_string())
                            .collect(),
                        command_details: Some(("playlist", plan)),
                        ..PlanReportOptions::default()
                    },
                )
            }
            Err(error) => self.finish(command, super::playlist::playlist_failure(error)),
        }
    }

    fn plan_msu1_dry_run(&self, args: &Msu1Command) -> AppRunOutcome {
        let planned = super::msu1::read_pack(&args.input).and_then(|pack| {
            let target = super::msu1::Msu1Target::from_args(args)?;
            super::msu1::plan_checked_pack(&pack, &target, args.force)
        });
        match planned {
            Ok(plan) => self.plan_report(
                super::msu1::MSU1_COMMAND,
                OperationFamily::Command,
                "dry run: would copy the MSU-1 pack under its new names; nothing written",
                PlanReportOptions {
                    writes: plan
                        .target_paths()
                        .iter()
                        .map(|path| path.display().to_string())
                        .collect(),
                    warnings: plan.warnings(),
                    command_details: Some(("msu1", json!(plan))),
                    ..PlanReportOptions::default()
                },
            ),
            Err(error) => self.finish(super::msu1::MSU1_COMMAND, super::msu1::msu1_failure(error)),
        }
    }

    /// Identifies the inputs and builds the playlist as a run does, without writing it.
    fn plan_lpl_dry_run(&self, args: &LplCommand) -> AppRunOutcome {
        let command = super::lpl::LPL_COMMAND;
        match self.plan_lpl(args) {
            Ok(plan) => self.plan_report(
                command,
                OperationFamily::Command,
                "dry run: would write the RetroArch playlist; nothing written",
                PlanReportOptions {
                    writes: vec![plan.output().display().to_string()],
                    warnings: plan.warnings(),
                    command_details: Some(("lpl", json!(plan))),
                    ..PlanReportOptions::default()
                },
            ),
            Err(report) => self.finish(command, *report),
        }
    }

    /// Converts in memory as a run does, so the plan lists the exact files.
    fn plan_save_convert_dry_run(&self, args: &SaveConvertCommand) -> AppRunOutcome {
        let command = "save-convert";
        match self.plan_save_convert(args) {
            Ok(plan) => self.plan_report(
                command,
                OperationFamily::Save,
                "dry run: would write the converted save; nothing written",
                PlanReportOptions {
                    writes: plan.writes(),
                    warnings: plan.warnings(),
                    command_details: Some(("save_convert", plan.details(args.format))),
                    ..PlanReportOptions::default()
                },
            ),
            Err(report) => self.finish(command, *report),
        }
    }

    fn plan_ingest_dry_run(&self, args: &IngestCommand) -> AppRunOutcome {
        let command = "ingest";
        if let Some(outcome) =
            self.plan_readable_file(command, OperationFamily::Command, &args.input)
        {
            return outcome;
        }
        for database in &args.database {
            if let Some(outcome) =
                self.plan_readable_file(command, OperationFamily::Command, database)
            {
                return outcome;
            }
        }
        // Only an unpacked container needs a free output directory.
        if self.ingest_unpack_handler(&args.input).is_some()
            && let Err(error) =
                super::ingest_command::ensure_ingest_output_free(&args.output, args.force)
        {
            return self.finish(
                command,
                OperationReport::failed_with_error(
                    OperationFamily::Command,
                    Some(command.to_string()),
                    "validate",
                    error,
                    None,
                ),
            );
        }
        self.plan_succeeded(
            command,
            OperationFamily::Command,
            "dry run: would classify, extract, and identify assets; nothing written",
            vec![args.output.display().to_string()],
            vec!["archive entries, checksums, and output-directory access are not validated during dry run".to_string()],
        )
    }

    /// Refuses sources that exclude each other.
    fn plan_patch_create_source_conflict(
        &self,
        args: &PatchCreateCommand,
    ) -> Option<AppRunOutcome> {
        let command = "patch-create";
        if let Some(message) = patch_create::patch_source_conflict(args) {
            return Some(self.plan_usage_failed(command, OperationFamily::Patch, message));
        }
        if let Err(error) = patch_create::refuse_cheat_with_other_source(args) {
            return Some(self.finish(
                command,
                OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "prepare",
                    error,
                    None,
                ),
            ));
        }
        if args.modified.is_some() && !args.codes.is_empty() {
            return Some(self.plan_usage_failed(
                command,
                OperationFamily::Patch,
                "--modified cannot be combined with --code",
            ));
        }
        None
    }

    /// The refusals that apply only to a run that writes a patch, not to `--plan`.
    fn plan_patch_create_write_refusal(&self, args: &PatchCreateCommand) -> Option<AppRunOutcome> {
        let command = "patch-create";
        if args.output.is_none() {
            return Some(self.plan_usage_failed(
                command,
                OperationFamily::Patch,
                "patch create requires --output unless --plan is used",
            ));
        }
        if let Some(message) = patch_create::missing_modified_source(args) {
            return Some(self.plan_usage_failed(command, OperationFamily::Patch, message));
        }
        // --checksum-name renames the output after hashing the original, so only a name the
        // run writes as given is checked.
        if args.checksum_name {
            return None;
        }
        if let Some(outcome) = self.plan_patch_create_input_refusal(args) {
            return Some(outcome);
        }
        self.plan_available_outputs(command, OperationFamily::Patch, &args.output, args.force)
    }

    /// Refuses an output that is an input or a track of an input disc sheet.
    fn plan_patch_create_input_refusal(&self, args: &PatchCreateCommand) -> Option<AppRunOutcome> {
        let output = args.output.as_ref()?;
        let error =
            patch_create::ensure_output_is_not_an_input(args, args.modified.as_deref(), output)
                .err()
                .or_else(|| {
                    std::iter::once(&args.original)
                        .chain(args.modified.as_ref())
                        .find_map(|input| {
                            super::compress_trim_batch::ensure_output_is_not_a_sheet_file(
                                input, output,
                            )
                            .err()
                        })
                })?;
        Some(self.finish(
            "patch-create",
            OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                "validate",
                error,
                None,
            ),
        ))
    }

    /// Runs the real run's `--patch` input checks.
    #[cfg(not(target_arch = "wasm32"))]
    fn plan_patch_create_patches_refusal(
        &self,
        args: &PatchCreateCommand,
    ) -> Option<AppRunOutcome> {
        if args.plan || args.patches.is_empty() {
            return None;
        }
        let context = self.context(args.threading.threads);
        let error = self.check_patch_create_patch_inputs(args, &context).err()?;
        let report = OperationReport::failed_with_error(
            OperationFamily::Patch,
            None,
            "validate",
            error,
            None,
        );
        Some(self.finish("patch-create", report))
    }

    /// Refuses a format-specific option that the output format cannot take.
    fn plan_patch_create_format_refusal(&self, args: &PatchCreateCommand) -> Option<AppRunOutcome> {
        // An unresolvable format is not validated by a dry run.
        let resolution = self
            .resolve_patch_create_format(args.format.as_deref(), args.output.as_ref()?)
            .ok()?;
        let message = patch_create::options_for_other_format(args, &resolution.format)?;
        Some(self.plan_usage_failed("patch-create", OperationFamily::Patch, &message))
    }

    fn plan_patch_create_dry_run(&self, args: &PatchCreateCommand) -> AppRunOutcome {
        let command = "patch-create";
        if args.plan
            && let Err(report) = patch_create::plan_modified_path(args, None)
        {
            return self.finish(command, *report);
        }
        if !args.plan
            && let Some(outcome) = self.plan_patch_create_format_refusal(args)
        {
            return outcome;
        }
        if let Some(outcome) =
            self.plan_readable_file(command, OperationFamily::Patch, &args.original)
        {
            return outcome;
        }
        // Ahead of the other inputs, as the real run refuses this before reading them.
        if !args.plan
            && let Some(outcome) = self.plan_patch_create_source_conflict(args)
        {
            return outcome;
        }
        if let Some(modified) = &args.modified
            && let Some(outcome) =
                self.plan_readable_file(command, OperationFamily::Patch, modified)
        {
            return outcome;
        }
        for patch in &args.patches {
            if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Patch, patch) {
                return outcome;
            }
        }
        if !args.plan
            && let Some(outcome) = self.plan_patch_create_write_refusal(args)
        {
            return outcome;
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(outcome) = self.plan_patch_create_patches_refusal(args) {
            return outcome;
        }
        let writes = args
            .output
            .as_ref()
            .map(|path| vec![path.display().to_string()])
            .unwrap_or_default();
        self.plan_succeeded(
            command,
            OperationFamily::Patch,
            "dry run: would create a patch; nothing written",
            writes,
            vec!["patch format, checksums, and output-parent access are not validated during dry run".to_string()],
        )
    }

    fn plan_weave_create_dry_run(&self, args: &WeaveCreateCommand) -> AppRunOutcome {
        let command = "weave-create";
        if let Some(rom) = &args.rom
            && let Some(outcome) = self.plan_readable_file(command, OperationFamily::Command, rom)
        {
            return outcome;
        }
        for patch in &args.patch {
            if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Command, patch)
            {
                return outcome;
            }
        }
        if let Some(bundle_rom) = &args.bundle_rom
            && let Some(outcome) =
                self.plan_readable_file(command, OperationFamily::Command, bundle_rom)
        {
            return outcome;
        }
        if let Err(error) = Self::read_apply_msu1_pack(&args.msu1) {
            let report = OperationReport::failed_with_error(
                OperationFamily::Command,
                None,
                "validate",
                error,
                None,
            );
            return self.finish(command, report);
        }
        if let Some(outcome) = self.plan_available_outputs(
            command,
            OperationFamily::Command,
            args.bundle.iter().chain([&args.output]),
            args.force,
        ) {
            return outcome;
        }
        let mut writes = vec![args.output.display().to_string()];
        if let Some(weave) = &args.bundle {
            writes.push(weave.display().to_string());
        }
        self.plan_succeeded(
            command,
            OperationFamily::Command,
            "dry run: would create a weave; nothing written",
            writes,
            vec!["weave metadata, checksums, and output-parent access are not validated during dry run".to_string()],
        )
    }

    fn plan_weave_parse_dry_run(&self, args: &WeaveParseCommand) -> AppRunOutcome {
        let command = "weave-parse";
        if let Some(outcome) =
            self.plan_readable_file(command, OperationFamily::Command, &args.input)
        {
            return outcome;
        }
        let extracts = args.output.is_some() && !args.no_extract;
        self.plan_succeeded(
            command,
            OperationFamily::Command,
            if extracts {
                "dry run: would parse the weave and extract selected members; nothing written"
            } else {
                "dry run: weave parse only reads; no changes planned"
            },
            if extracts {
                args.output
                    .iter()
                    .map(|path| path.display().to_string())
                    .collect()
            } else {
                Vec::new()
            },
            vec![
                "weave entries and output-directory access are not validated during dry run"
                    .to_string(),
            ],
        )
    }

    /// The resolved output, compression plan, and whether the plan awaits an archive member.
    fn plan_ppf_undo_output(
        &self,
        args: &PpfUndoCommand,
    ) -> Result<(PathBuf, Option<PatchApplyCompressionPlan>, bool)> {
        let options = Self::parse_patch_apply_compression_options(
            args.no_compress,
            args.compress_format.clone(),
            args.compress_codec.clone(),
            args.compress_level,
        )?;
        // Without an extraction step the ROM is the compression input itself.
        let extracts_container = !args.no_extract && self.containers.probe(&args.rom).is_some();
        let unresolved = extracts_container
            && options.enabled
            && options.requested_format.is_none()
            && options.codec.is_none()
            && !options.level_explicit
            && self
                .containers
                .find_by_output_extension(&args.output)
                .is_none();
        if unresolved {
            return Ok((args.output.clone(), None, true));
        }
        let options = self.resolve_patch_apply_output_options(options, &args.output, &args.rom)?;
        let checked_input = (!extracts_container).then_some(args.rom.as_path());
        let plan =
            self.plan_patch_apply_compression(&args.output, &args.rom, &options, checked_input)?;
        let output = plan
            .as_ref()
            .map(|plan| plan.output_path.clone())
            .unwrap_or_else(|| args.output.clone());
        Ok((output, plan, false))
    }

    fn validate_ppf_undo_dry_run_output(
        output: &Path,
        force: bool,
        compression: Option<&PatchApplyCompressionPlan>,
        sources: &[PathBuf],
    ) -> Result<()> {
        let output_format = compression.map(|plan| plan.format.as_str());
        for source in sources {
            if rom_weaver_core::paths_refer_to_same_file(source, output) {
                return Err(RomWeaverError::Validation(
                    "patch undo output and source resolve to the same file; choose a different --output path"
                        .to_string(),
                ));
            }
            if rom_weaver_containers::is_split_disc_collision(source, output, output_format) {
                return Err(RomWeaverError::Validation(format!(
                    "patch undo output `{}` is a split sibling of source `{}`; choose a different --output path",
                    output.display(),
                    source.display()
                )));
            }
        }
        Self::check_tool_output_available(output, force)?;
        if !compression.is_some_and(|plan| plan.format.eq_ignore_ascii_case("wbfs")) {
            return Ok(());
        }
        rom_weaver_containers::wbfs_check_existing_outputs(output, force)?;
        Ok(())
    }

    fn plan_ppf_undo_dry_run(&self, args: &PpfUndoCommand) -> AppRunOutcome {
        let command = "patch-undo";
        for path in [&args.rom, &args.patch] {
            if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Patch, path) {
                return outcome;
            }
        }
        for (flag, source, select) in [
            ("--select", &args.rom, &args.select),
            ("--patch-select", &args.patch, &args.patch_select),
        ] {
            let selection = SelectFlag {
                flag,
                select,
                no_extract: args.no_extract,
            };
            if let Err(error) = self.plan_select(&selection, &[source.as_path()], false) {
                return self.plan_failed(command, OperationFamily::Patch, &error.to_string());
            }
        }
        let planned = self.plan_ppf_undo_output(args);
        let (output, compression, unresolved) = match planned {
            Ok(plan) => plan,
            Err(error) => {
                return self.plan_failed(command, OperationFamily::Patch, &error.to_string());
            }
        };
        if let Err(error) = Self::validate_ppf_undo_dry_run_output(
            &output,
            args.force,
            compression.as_ref(),
            &[args.rom.clone(), args.patch.clone()],
        ) {
            return self.plan_failed(command, OperationFamily::Patch, &error.to_string());
        }
        let mut report = OperationReport::succeeded(
            OperationFamily::Patch,
            Some("PPF".to_string()),
            "plan",
            "dry run: would restore the ROM from PPF undo data; nothing written".to_string(),
            Some(100.0),
            None,
        );
        let outputs_unknown = unresolved
            || (compression.is_none()
                && (detect_disc_sheet(&args.rom).is_some()
                    || (!args.no_extract && self.containers.probe(&args.rom).is_some())));
        let mut notes = vec![if unresolved {
            "output format awaits archive payload selection; PPF undo data and destination access are not validated during dry run"
        } else {
            "archive members, PPF undo data, and destination access are not validated during dry run"
        }];
        if outputs_unknown {
            notes.push("raw disc companion output paths, when present, await source inspection");
        }
        report.details = Some(json!({
            "dry_run": true,
            "command": command,
            "writes": [output.display().to_string()],
            "downloads": [],
            "read_only": false,
            "outputs_unknown": outputs_unknown,
            "format": compression.as_ref().map(|plan| plan.format.as_str())
                .unwrap_or(if unresolved { "unresolved" } else { "raw" }),
            "codec": compression.as_ref().and_then(|plan| plan.codec.as_deref()),
            "level": compression.as_ref().and_then(|plan| plan.level),
            "notes": notes,
        }));
        if let Some(plan) = compression {
            Self::append_report_warnings(&mut report, plan.warning);
        }
        self.finish(command, report)
    }

    /// Plans `setup` and `database install-all`, which do the same work.
    fn plan_full_database_dry_run(&self, command: &str, args: &SetupCommand) -> AppRunOutcome {
        if let Some(outcome) = args
            .from
            .as_ref()
            .and_then(|from| self.plan_readable_file(command, OperationFamily::Command, from))
        {
            return outcome;
        }
        let output = args
            .database_dir
            .as_ref()
            .map(|path| path.display().to_string())
            .unwrap_or_else(|| "default identify database directory".to_string());
        #[cfg(not(target_arch = "wasm32"))]
        if !args.force && args.from.is_none() && super::identify_builtin::builtin_packs().is_some()
        {
            return self.plan_succeeded_with_downloads(
                command,
                OperationFamily::Command,
                "dry run: the identify database is built in; nothing to install",
                Vec::new(),
                Vec::new(),
                Vec::new(),
            );
        }
        let downloads = match &args.from {
            Some(_) => Vec::new(),
            None => vec!["identify database release assets".to_string()],
        };
        self.plan_succeeded_with_downloads(
            command,
            OperationFamily::Command,
            "dry run: would install the identify database; nothing written or downloaded",
            vec![output],
            downloads,
            vec!["installed database state is not inspected during dry run".to_string()],
        )
    }

    fn plan_identify_dry_run(&self, args: &IdentifyCommand) -> AppRunOutcome {
        let Some(IdentifySubcommands::Database(command)) = &args.subcommand else {
            return args
                .input
                .as_ref()
                .map(|input| {
                    self.plan_selecting_input(
                        "identify",
                        input,
                        &SelectFlag {
                            flag: "--select",
                            select: &args.selection.select,
                            no_extract: args.selection.no_extract,
                        },
                        false,
                    )
                })
                .unwrap_or_else(|| self.read_only_dry_run("identify"));
        };
        self.plan_database_dry_run(command)
    }

    fn plan_database_dry_run(&self, command: &IdentifyDatabaseCommands) -> AppRunOutcome {
        #[cfg(not(target_arch = "wasm32"))]
        if let Err(error) = super::identify_database::validate_identify_database_args(command) {
            return self.finish(
                "database",
                OperationReport::failed_with_error(
                    OperationFamily::Command,
                    None,
                    "validate",
                    error,
                    None,
                ),
            );
        }
        if let Some(input) = super::identify_database::identify_database_input(command)
            && let Some(outcome) =
                self.plan_readable_file("database", OperationFamily::Command, input)
        {
            return outcome;
        }
        match command {
            IdentifyDatabaseCommands::List(_)
            | IdentifyDatabaseCommands::Status(_)
            | IdentifyDatabaseCommands::Path(_) => self.read_only_dry_run("database"),
            IdentifyDatabaseCommands::Remove(args) => self.plan_succeeded(
                "database",
                OperationFamily::Command,
                "dry run: would remove the installed identify pack; nothing written",
                vec![
                    args.directory
                        .database_dir
                        .as_ref()
                        .map(|path| path.display().to_string())
                        .unwrap_or_else(|| "default identify database directory".to_string()),
                ],
                vec![
                    "the requested system and installed pack are not validated during dry run"
                        .to_string(),
                ],
            ),
            IdentifyDatabaseCommands::ImportRedump(args) => self.database_import_plan(
                args.directory.database_dir.as_ref(),
                "import local Redump data",
                None,
            ),
            IdentifyDatabaseCommands::InstallAll(args) => {
                self.plan_full_database_dry_run("database", args)
            }
            IdentifyDatabaseCommands::InstallGroup(args) => self.database_import_plan(
                args.directory.database_dir.as_ref(),
                "install the identify pack group",
                args.from
                    .is_none()
                    .then(|| "identify pack group archive".to_string()),
            ),
            IdentifyDatabaseCommands::Install(args) => self.database_import_plan(
                args.directory.database_dir.as_ref(),
                "install Redump identify packs",
                args.from.is_none().then(|| "Redump DAT files".to_string()),
            ),
            IdentifyDatabaseCommands::Update(args) => self.database_import_plan(
                args.directory.database_dir.as_ref(),
                "update Redump identify packs",
                args.from.is_none().then(|| "Redump DAT files".to_string()),
            ),
        }
    }

    fn database_import_plan(
        &self,
        database_dir: Option<&PathBuf>,
        action: &str,
        download: Option<String>,
    ) -> AppRunOutcome {
        self.plan_succeeded_with_downloads(
            "database",
            OperationFamily::Command,
            &format!("dry run: would {action}; nothing written or downloaded"),
            vec![
                database_dir
                    .map(|path| path.display().to_string())
                    .unwrap_or_else(|| "default identify database directory".to_string()),
            ],
            download.into_iter().collect(),
            vec![
                "database contents and remote Redump data are not inspected during dry run"
                    .to_string(),
            ],
        )
    }

    /// Plans a `header` run: the inputs must be readable, and the output must not be one of them
    /// or be occupied. An input that needs no extraction is also refused if it is a disc sheet,
    /// if `header add` or `header repair` finds it empty, or if `header remove` finds no header.
    fn plan_header_tool_dry_run(
        &self,
        command: &Commands,
        input: &Path,
        extra: Option<&Path>,
        (output, force): (&Path, bool),
    ) -> AppRunOutcome {
        let (no_extract, select, empty_outcome): (bool, &[String], _) = match command {
            Commands::Header(HeaderCommands::Remove(args)) => {
                (args.common.no_extract, &args.common.select, None)
            }
            Commands::Header(HeaderCommands::Add(args)) => {
                (args.common.no_extract, &args.common.select, Some("added"))
            }
            Commands::Header(HeaderCommands::Repair(args)) => (
                args.common.no_extract,
                &args.common.select,
                Some("repaired"),
            ),
            Commands::Header(HeaderCommands::N64ByteOrder(args)) => {
                (args.common.no_extract, &args.common.select, None)
            }
            _ => (false, &[], None),
        };
        let reads_input = no_extract || self.containers.probe(input).is_none();
        let checks_header =
            reads_input && matches!(command, Commands::Header(HeaderCommands::Remove(_)));
        let command = Self::command_name(command);
        for path in std::iter::once(input).chain(extra) {
            if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Command, path)
            {
                return outcome;
            }
            if rom_weaver_core::paths_refer_to_same_file(path, output) {
                return self.plan_failed(
                    command,
                    OperationFamily::Command,
                    "--output and an input resolve to the same file; choose a different --output path",
                );
            }
        }
        if let Err(error) = Self::check_tool_output_available(output, force) {
            return self.plan_failed(command, OperationFamily::Command, &error.to_string());
        }
        if let Some(outcome) = self.plan_unused_select(
            command,
            input,
            &SelectFlag {
                flag: "--select",
                select,
                no_extract,
            },
            false,
        ) {
            return outcome;
        }
        if reads_input {
            let checked = refuse_disc_sheet(input, || input.display().to_string()).and_then(|()| {
                match empty_outcome {
                    Some(outcome) => refuse_empty_input(input, outcome),
                    None => Ok(()),
                }
            });
            if let Err(error) = checked {
                return self.plan_failed(command, OperationFamily::Command, &error.to_string());
            }
        }
        if checks_header && let Err(error) = Self::detect_editable_rom_header(input) {
            return self.plan_failed(command, OperationFamily::Command, &error.to_string());
        }
        let unchecked = if checks_header {
            "destination access is not validated during dry run"
        } else {
            "archive members, the ROM header, and destination access are not validated during dry run"
        };
        self.plan_succeeded(
            command,
            OperationFamily::Command,
            &format!(
                "dry run: would write `{}`; nothing written",
                output.display()
            ),
            vec![output.display().to_string()],
            vec![unchecked.to_string()],
        )
    }

    fn read_only_dry_run(&self, command: &str) -> AppRunOutcome {
        self.plan_report(
            command,
            OperationFamily::Command,
            &format!("dry run: {command} only reads; no changes planned"),
            PlanReportOptions {
                read_only: true,
                ..PlanReportOptions::default()
            },
        )
    }

    fn plan_read_only_input(
        &self,
        command: &str,
        family: OperationFamily,
        input: &Path,
    ) -> AppRunOutcome {
        if let Some(outcome) = self.plan_readable_file(command, family, input) {
            return outcome;
        }
        self.read_only_dry_run(command)
    }

    fn plan_patch_validate_dry_run(&self, args: &PatchValidateCommand) -> AppRunOutcome {
        let command = "patch-validate";
        if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Patch, &args.input)
        {
            return outcome;
        }
        for patch in &args.patches {
            if let Some(outcome) = self.plan_readable_file(command, OperationFamily::Patch, patch) {
                return outcome;
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        if args.patches.is_empty() || super::weave_apply::is_canonical_weave_input(&args.input) {
            return self.plan_weave_validate_dry_run(command, args);
        }
        let selection = SelectFlag {
            flag: "--select",
            select: &args.select,
            no_extract: args.no_extract,
        };
        if let Err(error) =
            self.plan_patch_select(&selection, &args.input, &args.patches, &args.patch_select)
        {
            return self.plan_failed(command, OperationFamily::Patch, &error.to_string());
        }
        // A dry run only checks that the files can be read. Say so outright, so a
        // script reading exit 0 does not mistake it for a passing validation.
        trace!(
            patches = args.patches.len(),
            "patch validate dry run: inputs readable, no patches validated"
        );
        self.plan_report(
            command,
            OperationFamily::Command,
            "dry run: patch-validate only checked that the ROM and patches can be read; no patches were validated",
            PlanReportOptions {
                read_only: true,
                notes: vec![
                    "no patches were validated; run without --dry-run to validate them".to_string(),
                ],
                ..PlanReportOptions::default()
            },
        )
    }

    /// [`Self::plan_patch_validate_dry_run`] for a run whose patches come from a weave.
    #[cfg(not(target_arch = "wasm32"))]
    fn plan_weave_validate_dry_run(
        &self,
        command: &str,
        args: &PatchValidateCommand,
    ) -> AppRunOutcome {
        let checked = self.weave_check_command(args.clone()).and_then(|apply| {
            // Without extraction no archive opens, so nothing in the weave can use `--select`.
            if apply.no_extract {
                self.plan_patch_apply_select(&apply)?;
            }
            Ok(apply.bundle)
        });
        let weave = match checked {
            Ok(weave) => weave,
            Err(error) => {
                let report = OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    None,
                );
                return self.finish(command, report);
            }
        };
        let downloads = match self.plan_weave_source(command, weave.as_deref()) {
            Ok(downloads) => downloads,
            Err(outcome) => return outcome,
        };
        trace!(
            ?weave,
            "patch validate dry run: weave readable, nothing validated"
        );
        self.plan_report(
            command,
            OperationFamily::Command,
            "dry run: patch-validate only checked that the input and weave can be read; no patches were validated",
            PlanReportOptions {
                read_only: true,
                downloads,
                notes: vec![
                    "no patches were validated; run without --dry-run to validate them".to_string(),
                ],
                ..PlanReportOptions::default()
            },
        )
    }

    /// The download a URL `weave` needs. A local one must be readable, or its failure is returned.
    fn plan_weave_source(
        &self,
        command: &str,
        weave: Option<&Path>,
    ) -> std::result::Result<Vec<String>, AppRunOutcome> {
        let Some(weave) = weave else {
            return Ok(Vec::new());
        };
        if let Some(url) = super::weave_apply::weave_ref_as_url(weave) {
            return Ok(vec![url.to_string()]);
        }
        match self.plan_readable_file(command, OperationFamily::Patch, weave) {
            Some(outcome) => Err(outcome),
            None => Ok(Vec::new()),
        }
    }

    /// Plans the readability check for an input that must be a single file, so a
    /// directory fails as the real run does.
    fn plan_readable_file(
        &self,
        command: &str,
        family: OperationFamily,
        path: &Path,
    ) -> Option<AppRunOutcome> {
        if path.as_os_str() == "-" {
            return None;
        }
        self.require_readable_file(family, None, path, None)
            .map(|report| self.finish(command, report))
    }

    fn plan_failed(&self, command: &str, family: OperationFamily, label: &str) -> AppRunOutcome {
        self.finish(
            command,
            OperationReport::failed(family, None, "validate", label.to_string(), None),
        )
    }

    /// [`Self::plan_failed`] for a command line the real run refuses with the same exit code.
    fn plan_usage_failed(
        &self,
        command: &str,
        family: OperationFamily,
        label: &str,
    ) -> AppRunOutcome {
        self.finish(
            command,
            OperationReport::failed(family, None, "validate", label.to_string(), None)
                .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
        )
    }

    fn plan_succeeded(
        &self,
        command: &str,
        family: OperationFamily,
        label: &str,
        writes: Vec<String>,
        notes: Vec<String>,
    ) -> AppRunOutcome {
        self.plan_succeeded_with_downloads(command, family, label, writes, Vec::new(), notes)
    }

    fn plan_succeeded_with_downloads(
        &self,
        command: &str,
        family: OperationFamily,
        label: &str,
        writes: Vec<String>,
        downloads: Vec<String>,
        notes: Vec<String>,
    ) -> AppRunOutcome {
        let read_only = matches!(
            command,
            "probe"
                | "checksum"
                | "identify"
                | "patch-validate"
                | "weave-schema"
                | "formats"
                | "completions"
                | "man"
                | "plan-extract-batch"
        ) || (command == "weave-parse" && writes.is_empty());
        self.plan_report(
            command,
            family,
            label,
            PlanReportOptions {
                writes,
                downloads,
                notes,
                read_only,
                command_details: None,
                warnings: Vec::new(),
            },
        )
    }

    pub(super) fn plan_report(
        &self,
        command: &str,
        family: OperationFamily,
        label: &str,
        options: PlanReportOptions,
    ) -> AppRunOutcome {
        let PlanReportOptions {
            writes,
            downloads,
            notes,
            read_only,
            command_details,
            warnings,
        } = options;
        let mut report =
            OperationReport::succeeded(family, None, "plan", label.to_string(), Some(100.0), None);
        let mut details = json!({
            "dry_run": true,
            "command": command,
            "writes": writes,
            "downloads": downloads,
            "read_only": read_only,
            "outputs_unknown": !read_only && writes.is_empty(),
            "notes": notes,
        });
        if let (Some((key, value)), Some(object)) = (command_details, details.as_object_mut()) {
            object.insert(key.to_string(), value);
        }
        report.details = Some(details);
        Self::append_report_warnings(&mut report, warnings);
        self.finish(command, report)
    }
}
