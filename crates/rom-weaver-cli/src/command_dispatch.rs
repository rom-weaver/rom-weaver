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
            reporter,
            prompter,
            emit_progress_events,
            interactive_selection_enabled,
            assume_yes,
            dry_run,
            containers: ContainerRegistry::new(),
            patches: PatchRegistry::new(),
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
            #[cfg(not(target_arch = "wasm32"))]
            Commands::Audit(args) => self.run_audit(args),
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
            Commands::Save(SaveCommands::Set(mut args)) => {
                args.dry_run |= self.dry_run;
                self.run_save_set(args)
            }
            Commands::Save(SaveCommands::Create(mut args)) => {
                args.dry_run |= self.dry_run;
                self.run_save(SaveCommands::Create(args))
            }
            Commands::Save(command) => self.run_save(command),
            Commands::Header(command) => self.run_header(command),
            Commands::Tools(command) => self.run_tools(command),
            Commands::Verify(args) => self.run_chd_verify(args),
            Commands::PlanExtractBatch(args) => self.run_plan_extract_batch(args),
        }
    }

    pub(super) fn command_name(command: &Commands) -> &'static str {
        match command {
            Commands::Probe(_) => "probe",
            Commands::Extract(_) => "extract",
            Commands::Checksum(_) => "checksum",
            Commands::Identify(args) if args.subcommand.is_some() => "database",
            Commands::Identify(_) => "identify",
            #[cfg(not(target_arch = "wasm32"))]
            Commands::Audit(_) => "audit",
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
            Commands::Save(SaveCommands::Identify(_)) => "save-identify",
            Commands::Save(SaveCommands::ListGames(_)) => "save-list-games",
            Commands::Save(SaveCommands::Create(_)) => "save-create",
            Commands::Save(SaveCommands::Inspect(_)) => "save-inspect",
            Commands::Save(SaveCommands::Get(_)) => "save-get",
            Commands::Save(SaveCommands::Set(_)) => "save-set",
            Commands::Save(SaveCommands::ExportSchema(_)) => "save-export-schema",
            Commands::Save(SaveCommands::Convert(_)) => "save-convert",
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
