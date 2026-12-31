use super::*;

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
        let (report, patch_count) = checked?;
        if report.status != OperationStatus::Succeeded {
            return Ok(report);
        }
        Ok(weave_passed_report(&report, patch_count, context))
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
            return Err(RomWeaverError::usage(
                "at least one --patch value is required, unless --weave names a weave or --input is one",
            ));
        }
        match unused {
            Some(flag) => Err(RomWeaverError::usage(format!(
                "{flag} works on --patch files; drop it to check a weave"
            ))),
            None => Ok(apply),
        }
    }
}

/// The first option of `args` that a weave gives no use, if one is set.
fn patch_only_flag(args: &PatchValidateCommand) -> Option<&'static str> {
    [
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

fn weave_passed_report(
    applied: &OperationReport,
    patch_count: usize,
    context: &OperationContext,
) -> OperationReport {
    // The apply label says what it applied, then what it verified. Only the checks belong here.
    let checks: String = applied
        .label
        .split("; ")
        .filter(|part| !(part.starts_with("applied ") && part.contains(" patch")))
        .map(|part| format!("; {part}"))
        .collect();
    let format = applied.format.as_deref().unwrap_or("patch");
    let mut report = OperationReport::succeeded(
        OperationFamily::Patch,
        applied.format.clone(),
        "validate",
        format!("patch validation passed for {patch_count} patch(es) ({format}){checks}"),
        Some(100.0),
        context.single_thread_execution(),
    );
    report.details = Some(json!({
        "patch_validation": {
            "preflight": true,
            "format": applied.format,
            "patch_count": patch_count,
            "status": "passed",
        }
    }));
    CliApp::append_report_warnings(&mut report, CliApp::report_warnings(applied));
    report
}
