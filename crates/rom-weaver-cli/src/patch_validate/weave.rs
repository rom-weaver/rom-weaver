use super::*;
use crate::patch_apply::WeaveCheck;
use crate::selection_resolution::MEMBER_ARCHIVE_FORMATS;

/// Runs under `patch validate`, so the apply's progress carries that name.
struct ValidateProgressSink(Arc<dyn ProgressSink>);

impl ProgressSink for ValidateProgressSink {
    fn emit(&self, mut event: ProgressEvent) {
        if event.command == "patch-apply" {
            event.command = COMMAND.to_string();
        }
        self.0.emit(event);
    }
}

const COMMAND: &str = "patch-validate";

impl CliApp {
    /// Whether `args` check a weave, not a list of `--patch` files.
    pub(crate) fn validates_weave(args: &PatchValidateCommand) -> bool {
        args.patches.is_empty() || crate::weave_apply::is_canonical_weave_input(&args.input)
    }

    /// Checks the weave that `--weave` names or the input is, by running it into a folder that is
    /// then discarded. It is the run `patch apply` makes, so both give the same verdict.
    pub(super) fn run_weave_validate(&self, args: PatchValidateCommand) -> AppRunOutcome {
        let app = CliApp::new_with_dry_run(
            Arc::new(ValidateProgressSink(self.reporter.clone())),
            self.prompter.clone(),
            self.emit_progress_events,
            self.interactive_selection_enabled,
            self.assume_yes,
            false,
        );
        let context = app.context(args.threading.threads);
        if let Some(report) =
            app.require_readable_file(OperationFamily::Patch, None, &args.input, None)
        {
            return app.finish(COMMAND, report);
        }
        let report = app
            .weave_validate_report(args, &context)
            .unwrap_or_else(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    context.single_thread_execution(),
                )
            });
        app.finish(COMMAND, report)
    }

    fn weave_validate_report(
        &self,
        args: PatchValidateCommand,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let apply = self.weave_check_command(args)?;
        let check_dir = context.temp_paths().next_path("patch-validate-weave", None);
        fs::create_dir_all(&check_dir).io_op(IoOp::CreateDir, &check_dir)?;
        debug!(
            weave = ?apply.bundle,
            input = %apply.input.display(),
            dir = %check_dir.display(),
            "patch validate runs the weave and discards its output"
        );
        let checked = self.check_weave_apply(apply, check_dir.clone(), context);
        Self::cleanup_temp_paths(&[check_dir]);
        let checked = checked?;
        if checked.report.status != OperationStatus::Succeeded {
            return Ok(checked.report);
        }
        Ok(weave_passed_report(checked, context))
    }

    /// The `patch apply` command that runs the weave `args` names. Refuses an input that brings
    /// no weave, and the options only a `--patch` list has a use for.
    pub(crate) fn weave_check_command(
        &self,
        args: PatchValidateCommand,
    ) -> Result<PatchApplyCommand> {
        let unused = patch_only_flag(&args);
        let apply = PatchApplyCommand {
            select: args.select,
            filter: args.filter,
            no_extract: args.no_extract,
            no_ignore: args.no_ignore,
            bundle: args.weave.weave,
            with_patches: args.weave.with_patches,
            without_patches: args.weave.without_patches,
            without_cheats: args.weave.without_cheats,
            assume_in: args.assume_in,
            expect_in: args.expect_in,
            // The default, auto, leaves each patch the header choice its weave records.
            patch_header: args
                .patch_header
                .filter(|mode| *mode != PatchApplyHeaderMode::Auto)
                .into_iter()
                .collect(),
            n64_byte_order: args.n64_byte_order.into_iter().collect(),
            default_patch_basis: args.default_patch_basis,
            ignore_checksum_validation: args.ignore_checksum_validation,
            threads: args.threading.threads,
            ..PatchApplyCommand::with_defaults(args.input, Vec::new())
        };
        if self.detect_weave_apply_source(&apply)?.is_none() {
            self.refuse_unlistable_archive(&apply.input)?;
            return Err(RomWeaverError::usage(
                "at least one --patch value is required, unless --weave names a weave or --input is one",
            ));
        }
        match unused {
            Some(flag) => Err(RomWeaverError::usage(format!(
                "{flag} cannot be used with a weave; drop it to check the weave"
            ))),
            None => Ok(apply),
        }
    }

    /// Report an archive that cannot be listed, which weave detection treats as holding no weave.
    fn refuse_unlistable_archive(&self, input: &Path) -> Result<()> {
        let is_archive = self
            .containers
            .probe(input)
            .is_some_and(|handler| MEMBER_ARCHIVE_FORMATS.contains(&handler.descriptor().name));
        if !is_archive {
            return Ok(());
        }
        match self.load_weave_source(input) {
            Err(RomWeaverError::ValidationCode(coded)) if coded.code() == "bundle.missing" => {
                Ok(())
            }
            Err(error) => Err(error),
            Ok(_) => Ok(()),
        }
    }
}

/// The first option of `args` that a weave gives no use, if one is set.
fn patch_only_flag(args: &PatchValidateCommand) -> Option<&'static str> {
    [
        ("--patch", !args.patches.is_empty()),
        ("--independent", args.independent),
        ("--plan", args.plan),
        ("--patch-select", !args.patch_select.is_empty()),
        ("--patch-basis", !args.patch_basis.is_empty()),
        ("--patch-input-check", !args.patch_input_check.is_empty()),
        ("--patch-output-check", !args.patch_output_check.is_empty()),
    ]
    .into_iter()
    .find_map(|(flag, used)| used.then_some(flag))
}

fn weave_passed_report(checked: WeaveCheck, context: &OperationContext) -> OperationReport {
    let applied = &checked.report;
    // The apply label also says what it applied and wrote, and that output is gone. Its warnings
    // are also in the details.
    let checks = applied
        .label
        .split("; ")
        .filter(|part| part.contains(" verified") && !part.starts_with("warning="))
        .map(str::to_string)
        .chain(checked.products.guess_notes)
        .collect();
    let mut report = patch_validate_passed_report(
        checked
            .products
            .formats
            .iter()
            .map(ToString::to_string)
            .collect(),
        checked.patch_count,
        checks,
        None,
        None,
        BTreeMap::new(),
        context,
    );
    CliApp::append_report_warnings(&mut report, CliApp::report_warnings(applied));
    report
}
