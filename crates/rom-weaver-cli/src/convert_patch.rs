//! `convert --original`: rewrite a patch in another format with `patch create --patch`.
//! It reports as `convert`, unpacks archived patches, and refuses what does not fit a patch.

use rom_weaver_core::paths_refer_to_same_file;

use super::compress_trim_batch::ensure_output_is_not_a_sheet_file;
use super::convert_command::{COMMAND, ConvertPlan, validation};
use super::extract_command::{missing_dirs_to_create, remove_created_empty_dirs};
use super::source_resolution::ConvertPayloadOptions;
use super::*;

impl CliApp {
    pub(super) fn run_convert_patch(
        &self,
        args: &ConvertCommand,
        original: &Path,
    ) -> AppRunOutcome {
        let context = self.context(args.threading.threads);
        let created_dirs = args
            .output
            .parent()
            .map(missing_dirs_to_create)
            .unwrap_or_default();
        let report = match self.convert_patch_request(args, original, &context) {
            Ok(request) => {
                let mut report = self.patch_create_report(request);
                if report.status == OperationStatus::Succeeded {
                    report.label = format!(
                        "converted `{}` to `{}`",
                        args.input.display(),
                        args.output.display()
                    );
                }
                report
            }
            Err(report) => *report,
        };
        if report.status != OperationStatus::Succeeded {
            remove_created_empty_dirs(&created_dirs);
        }
        self.finish(COMMAND, report)
    }

    /// The `--dry-run` answer: every check that does not need an archive unpacked.
    pub(super) fn plan_convert_patch(
        &self,
        args: &ConvertCommand,
        original: &Path,
    ) -> std::result::Result<ConvertPlan, Box<OperationReport>> {
        let context = self.context(args.threading.threads);
        let resolution = self.check_convert_patch_args(args, original, &context)?;
        self.plan_convert_patch_checks(args, original, resolution, &context)
            .map_err(|error| Box::new(Self::convert_patch_failure(args, error, &context)))
    }

    fn plan_convert_patch_checks(
        &self,
        args: &ConvertCommand,
        original: &Path,
        resolution: FormatResolution,
        context: &OperationContext,
    ) -> Result<ConvertPlan> {
        let mut notes = vec![
            "destination write access is not validated during dry run".to_string(),
            "whether the patch fits the ROM is checked only when the conversion runs".to_string(),
        ];
        // A `.dcp` is a ZIP-shaped patch, which only `--select` opens.
        let is_whole_patch =
            args.select.is_empty() && is_dcp_patch_name(&args.input.to_string_lossy());
        let container = if is_whole_patch {
            None
        } else {
            self.convertible_container(&args.input, context)?
        };
        if let Some(handler) = container {
            self.check_convert_selection(handler.as_ref(), args, &args.select, context)?;
            self.check_patch_create_original(original, context)?;
            notes.push(format!(
                "what `{}` holds is checked only when the conversion runs",
                args.input.display()
            ));
        } else {
            Self::refuse_select_without_archive(args)?;
            self.check_convert_patch_payload(args, &args.input, false, &resolution.format)?;
            self.check_patch_create_patch_inputs(
                &Self::patch_create_request(args, original, args.input.clone()),
                context,
            )?;
        }
        Ok(ConvertPlan {
            format: resolution.format,
            writes: vec![args.output.clone()],
            notes,
            warnings: resolution.warning.into_iter().collect(),
        })
    }

    /// Checks the options, unpacks an archived patch, and words the run as a `patch create`.
    fn convert_patch_request(
        &self,
        args: &ConvertCommand,
        original: &Path,
        context: &OperationContext,
    ) -> std::result::Result<PatchCreateCommand, Box<OperationReport>> {
        let resolution = self.check_convert_patch_args(args, original, context)?;
        self.unpack_convert_patch(args, original, &resolution.format, context)
            .map_err(|error| Box::new(Self::convert_patch_failure(args, error, context)))
    }

    fn unpack_convert_patch(
        &self,
        args: &ConvertCommand,
        original: &Path,
        format: &str,
        context: &OperationContext,
    ) -> Result<PatchCreateCommand> {
        let resolved = self.resolve_convert_payload(
            &args.input,
            ConvertPayloadOptions {
                select: &args.select,
                no_ignore: args.no_ignore,
                ..ConvertPayloadOptions::default()
            },
            context,
        )?;
        let unpacked = resolved.extracted_archives > 0;
        if !unpacked {
            Self::refuse_select_without_archive(args)?;
        }
        self.check_convert_patch_payload(args, &resolved.source, unpacked, format)?;
        debug!(
            patch = %resolved.source.display(),
            original = %original.display(),
            format,
            unpacked,
            "convert: rewriting a patch against its ROM"
        );
        Ok(Self::patch_create_request(args, original, resolved.source))
    }

    fn patch_create_request(
        args: &ConvertCommand,
        original: &Path,
        patch: PathBuf,
    ) -> PatchCreateCommand {
        PatchCreateCommand {
            format: args.format.clone(),
            threading: args.threading,
            force: args.force,
            ..PatchCreateCommand::from_patch(original.to_path_buf(), patch, args.output.clone())
        }
    }

    /// The checks that read neither the patch nor the ROM. Returns the format to write.
    fn check_convert_patch_args(
        &self,
        args: &ConvertCommand,
        original: &Path,
        context: &OperationContext,
    ) -> std::result::Result<FormatResolution, Box<OperationReport>> {
        let resolution = self
            .check_convert_patch_files(args, original)
            .map_err(|error| Box::new(Self::convert_patch_failure(args, error, context)))?;
        self.check_convert_patch_format(args, &resolution.format, context)?;
        Ok(resolution)
    }

    /// Refuses a format that no handler can create, with the report `patch create` gives.
    fn check_convert_patch_format(
        &self,
        args: &ConvertCommand,
        format: &str,
        context: &OperationContext,
    ) -> std::result::Result<(), Box<OperationReport>> {
        let handler =
            self.find_patch_create_handler(format.to_string(), &context.single_thread_execution())?;
        if handler.capabilities().create {
            return Ok(());
        }
        // An apply-only handler refuses `create` in its own words and never reads the request.
        let request = PatchCreateRequest {
            original: PathBuf::new(),
            modified: PathBuf::new(),
            output: args.output.clone(),
            format: format.to_string(),
        };
        Err(Box::new(handler.create(&request, context).unwrap_or_else(
            |error| Self::convert_patch_failure(args, error, context),
        )))
    }

    fn check_convert_patch_files(
        &self,
        args: &ConvertCommand,
        original: &Path,
    ) -> Result<FormatResolution> {
        if !args.codec.is_empty()
            || args.level.is_some()
            || args.rvz_block_size.is_some()
            || args.split_bin
            || args.parent.is_some()
        {
            return Err(RomWeaverError::usage(
                "--codec, --level, --rvz-block-size, --split-bin, and --parent do not apply to a patch; leave them out, or leave out --original to convert a ROM or disc image",
            ));
        }
        for path in [args.input.as_path(), original] {
            if let Some(report) =
                self.require_readable_file(OperationFamily::Patch, None, path, None)
            {
                return Err(validation(report.label));
            }
            if args.output.exists() && paths_refer_to_same_file(path, &args.output) {
                return Err(validation(format!(
                    "`{}` is both an input and the output; choose a different --output",
                    path.display()
                )));
            }
            ensure_output_is_not_a_sheet_file(path, &args.output)?;
        }
        let resolution = self.resolve_patch_create_format(args.format.as_deref(), &args.output)?;
        check_output_available(&args.output, args.force)?;
        Ok(resolution)
    }

    /// Refuses an input that is not a patch or is already in the output format.
    fn check_convert_patch_payload(
        &self,
        args: &ConvertCommand,
        payload: &Path,
        unpacked: bool,
        format: &str,
    ) -> Result<()> {
        // `--original` already says the input is a patch. So a weak signature is enough
        // for an unnamed file, such as one from stdin.
        if !self.is_patch_payload(payload) && self.patches.probe_signature(payload).is_none() {
            return Err(validation(format!(
                "`{}` is not a patch; --original is only for converting a patch, so leave it out",
                playlist::file_name_of(payload)
            )));
        }
        let same = self
            .patches
            .find_by_output_extension(payload)
            .is_some_and(|handler| handler.descriptor().matches_name(format));
        if same && !unpacked {
            return Err(Self::same_format(&args.input, &format.to_ascii_lowercase()));
        }
        Ok(())
    }

    fn convert_patch_failure(
        args: &ConvertCommand,
        error: RomWeaverError,
        context: &OperationContext,
    ) -> OperationReport {
        debug!(source = %args.input.display(), %error, "patch conversion failed");
        OperationReport::failed_with_error(
            OperationFamily::Patch,
            args.format.clone(),
            COMMAND,
            error,
            context.single_thread_execution(),
        )
    }
}
