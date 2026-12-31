use super::*;

impl CliApp {
    #[cfg(any(not(target_arch = "wasm32"), test))]
    pub(super) fn new(
        reporter: Arc<dyn ProgressSink>,
        prompter: Arc<dyn SelectionPrompter>,
        emit_progress_events: bool,
        interactive_selection_enabled: bool,
        assume_yes: bool,
    ) -> Self {
        Self::new_with_dry_run(
            reporter,
            prompter,
            emit_progress_events,
            interactive_selection_enabled,
            assume_yes,
            false,
        )
    }

    pub(super) fn new_with_dry_run(
        reporter: Arc<dyn ProgressSink>,
        prompter: Arc<dyn SelectionPrompter>,
        emit_progress_events: bool,
        interactive_selection_enabled: bool,
        assume_yes: bool,
        dry_run: bool,
    ) -> Self {
        Self {
            containers: ContainerRegistry::new(),
            patches: PatchRegistry::new(),
            ..Self::new_for_saves(
                reporter,
                prompter,
                emit_progress_events,
                interactive_selection_enabled,
                assume_yes,
                dry_run,
            )
        }
    }

    /// An app that opens no container or patch, so the save module links none of their code.
    pub(super) fn new_for_saves(
        reporter: Arc<dyn ProgressSink>,
        prompter: Arc<dyn SelectionPrompter>,
        emit_progress_events: bool,
        interactive_selection_enabled: bool,
        assume_yes: bool,
        dry_run: bool,
    ) -> Self {
        Self {
            reporter,
            prompter,
            emit_progress_events,
            interactive_selection_enabled,
            assume_yes,
            dry_run,
            containers: ContainerRegistry::from_handlers(Vec::new()),
            patches: PatchRegistry::from_handlers(Vec::new()),
            checksum: NativeChecksumEngine,
            extraction_warnings: std::sync::Mutex::new(Vec::new()),
        }
    }

    pub(super) fn run(&self, command: Commands) -> AppRunOutcome {
        let command_name = Self::command_name(&command);
        trace!(command = command_name, "dispatching CLI command");
        if self.dry_run
            && let Some(outcome) = self.plan_dry_run(&command)
        {
            return outcome;
        }
        match command {
            Commands::Probe(args) => self.run_probe(args),
            Commands::Extract(args) => self.run_extract(args),
            Commands::Checksum(args) => self.run_checksum(args),
            Commands::Identify(args) => self.run_identify(*args),
            Commands::Setup(args) => self.run_setup(args),
            Commands::Database(command) => self.run_identify_database(command),
            Commands::Ingest(args) => self.run_ingest(args),
            Commands::Playlist(args) => self.run_playlist(args),
            Commands::Rename(args) => self.run_rename(args),
            Commands::Cheat(args) => self.run_cheat(*args),
            Commands::Compress(mut args) => {
                args.dry_run |= self.dry_run;
                self.run_compress(args)
            }
            #[cfg(not(target_arch = "wasm32"))]
            Commands::Convert(args) => self.run_convert(args),
            Commands::Trim(mut args) => {
                args.dry_run |= self.dry_run;
                self.run_trim(args)
            }
            Commands::Patch(command) => match command {
                PatchCommands::Apply(mut args) => {
                    args.dry_run |= self.dry_run;
                    self.run_patch_apply(*args)
                }
                PatchCommands::Validate(args) => self.run_patch_validate(*args),
                PatchCommands::Create(args) => self.run_patch_create(*args),
                PatchCommands::Undo(args) => self.run_ppf_undo(*args),
            },
            Commands::Bundle(command) => match command {
                WeaveCommands::Create(args) => self.run_weave_create(*args),
                WeaveCommands::Parse(args) => self.run_weave_parse(args),
                WeaveCommands::Schema => self.run_weave_schema(),
            },
            #[cfg(not(target_arch = "wasm32"))]
            Commands::Save(command) => self.run_save_command(command),
            // The browser runs saves in `rom-weaver-save.wasm`. A call here would link the save engine twice.
            #[cfg(target_arch = "wasm32")]
            Commands::Save(command) => self.finish(
                Self::save_command_name(&command),
                OperationReport::failed(
                    OperationFamily::Save,
                    None,
                    "validate",
                    "save commands run in rom-weaver-save.wasm".to_string(),
                    None,
                ),
            ),
            Commands::Header(command) => self.run_header(command),
            Commands::Tools(command) => self.run_tools(command),
            Commands::Verify(args) => self.run_chd_verify(args),
            Commands::PlanExtractBatch(args) => self.run_plan_extract_batch(args),
        }
    }

    /// Runs one save command. The CLI and the save module share it.
    pub(super) fn run_save_command(&self, mut command: SaveCommands) -> AppRunOutcome {
        if self.dry_run
            && let Some(outcome) = self.plan_save_dry_run(&command)
        {
            return outcome;
        }
        if let SaveCommands::Set(args) = &mut command {
            args.dry_run |= self.dry_run;
        }
        if let SaveCommands::Create(args) = &mut command {
            args.dry_run |= self.dry_run;
        }
        self.run_save(command)
    }

    pub(super) fn save_command_name(command: &SaveCommands) -> &'static str {
        match command {
            SaveCommands::Identify(_) => "save-identify",
            SaveCommands::ListGames(_) => "save-list-games",
            SaveCommands::Create(_) => "save-create",
            SaveCommands::Inspect(_) => "save-inspect",
            SaveCommands::Get(_) => "save-get",
            SaveCommands::Set(_) => "save-set",
            SaveCommands::ExportSchema(_) => "save-export-schema",
            SaveCommands::Convert(_) => "save-convert",
        }
    }

    pub(super) fn command_name(command: &Commands) -> &'static str {
        match command {
            Commands::Probe(_) => "probe",
            Commands::Extract(_) => "extract",
            Commands::Checksum(_) => "checksum",
            Commands::Identify(args) if args.subcommand.is_some() => "database",
            Commands::Identify(_) => "identify",
            Commands::Database(_) => "database",
            Commands::Setup(_) => "setup",
            Commands::Ingest(_) => "ingest",
            Commands::Playlist(_) => "playlist",
            Commands::Rename(_) => "rename",
            Commands::Cheat(_) => "cheat",
            Commands::Compress(_) => "compress",
            #[cfg(not(target_arch = "wasm32"))]
            Commands::Convert(_) => "convert",
            Commands::Trim(_) => "trim",
            Commands::Patch(PatchCommands::Apply(_)) => "patch-apply",
            Commands::Patch(PatchCommands::Validate(_)) => "patch-validate",
            Commands::Patch(PatchCommands::Create(_)) => "patch-create",
            Commands::Bundle(WeaveCommands::Create(_)) => "weave-create",
            Commands::Bundle(WeaveCommands::Parse(_)) => "weave-parse",
            Commands::Bundle(WeaveCommands::Schema) => "weave-schema",
            Commands::Save(command) => Self::save_command_name(command),
            Commands::Patch(PatchCommands::Undo(_))
            | Commands::Tools(ToolsCommands::PpfUndo(_)) => "patch-undo",
            Commands::Verify(_) | Commands::Tools(ToolsCommands::ChdVerify(_)) => "verify",
            Commands::Tools(ToolsCommands::Msu1(_)) => "rename",
            Commands::Tools(ToolsCommands::Lpl(_)) => "playlist",
            Commands::Header(HeaderCommands::Remove(_)) => "header-remove",
            Commands::Header(HeaderCommands::Add(_)) => "header-add",
            Commands::Header(HeaderCommands::Repair(_)) => "header-repair",
            Commands::Header(HeaderCommands::N64ByteOrder(_)) => "header-n64-byte-order",
            Commands::PlanExtractBatch(_) => "plan-extract-batch",
        }
    }
}
