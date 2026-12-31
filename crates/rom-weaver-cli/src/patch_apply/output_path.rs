//! Output path resolution, collision checks, and no-overwrite publishing for `patch apply`.

use super::*;

pub(super) fn path_is_occupied(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(RomWeaverError::Io(error)),
    }
}

fn inferred_path_is_occupied(path: &Path) -> Result<bool> {
    if path_is_occupied(path)? {
        return Ok(true);
    }
    let is_wbfs = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("wbfs"));
    if !is_wbfs {
        return Ok(false);
    }
    Ok(!rom_weaver_containers::wbfs_existing_continuation_parts(path)?.is_empty())
}

static INFERRED_PUBLISH_COUNTER: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);

impl CliApp {
    pub(crate) fn refuse_missing_patch_output(&self, args: &PatchApplyCommand) -> AppRunOutcome {
        let thread_execution = self.context(args.threads).single_thread_execution();
        self.finish(
            "patch-apply",
            OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                weave_validation(
                    "bundle.output.missing",
                    "patch apply requires --output or a weave output.name",
                )
                .to_string(),
                thread_execution,
            ),
        )
    }

    pub(crate) fn validate_patch_apply_output_preflight(
        &self,
        args: &PatchApplyCommand,
        weave_resolution: Option<&WeaveApplyResolution>,
        original_input: &Path,
        local_weave: Option<&Path>,
    ) -> Option<AppRunOutcome> {
        // `--output -` takes one file, and an MSU-1 pack adds more.
        if args.writes_stdout && weave_resolution.is_some_and(|weave| weave.msu1.is_some()) {
            let report = OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "patch apply output - cannot use a weave with an MSU-1 pack",
                None,
            )
            .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS);
            return Some(self.finish("patch-apply", report));
        }
        // Weave-driven runs retain their existing output requirement. DCP
        // rebuilds a disc sheet and also needs an explicit destination; plain
        // file applies can infer one after the ROM leaf is selected.
        let requires_explicit_output = weave_resolution.is_some()
            || args.patches.iter().any(|patch| Self::is_dcp_patch(patch));
        if args.output.is_none() && requires_explicit_output {
            return Some(self.refuse_missing_patch_output(args));
        }
        let output = args.output.as_deref()?;
        let message = Self::patch_apply_output_alias_message(
            &args.input,
            &args.patches,
            original_input,
            local_weave,
            output,
        )?;
        let thread_execution = self.context(args.threads).single_thread_execution();
        Some(self.finish(
            "patch-apply",
            OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                message,
                thread_execution,
            ),
        ))
    }

    pub(crate) fn ensure_patch_output_preserves_sources(
        output: &Path,
        sources: &[PathBuf],
        output_format: Option<&str>,
    ) -> Result<()> {
        if let Some(source) = sources
            .iter()
            .find(|source| paths_refer_to_same_file(source, output))
        {
            return Err(RomWeaverError::Validation(format!(
                "patch apply output `{}` and source `{}` resolve to the same file; choose a different --output path",
                output.display(),
                source.display()
            )));
        }
        if let Some(source) = sources.iter().find(|source| {
            rom_weaver_containers::is_split_disc_collision(source, output, output_format)
        }) {
            return Err(RomWeaverError::Validation(format!(
                "patch apply output `{}` is a split sibling of source `{}`; choose a different --output path",
                output.display(),
                source.display()
            )));
        }
        Ok(())
    }

    pub(super) fn patch_apply_output_alias_message(
        input: &Path,
        patches: &[PathBuf],
        original_input: &Path,
        local_weave: Option<&Path>,
        output: &Path,
    ) -> Option<String> {
        if paths_refer_to_same_file(original_input, output)
            || paths_refer_to_same_file(input, output)
        {
            return Some(
                "patch apply input and output resolve to the same file; choose a different --output path"
                    .to_string(),
            );
        }
        if let Some(patch) = patches
            .iter()
            .find(|patch| paths_refer_to_same_file(patch, output))
        {
            return Some(format!(
                "patch apply output and patch file `{}` resolve to the same file; choose a different --output path",
                patch.display()
            ));
        }
        local_weave
            .filter(|weave| paths_refer_to_same_file(weave, output))
            .map(|weave| {
                format!(
                    "patch apply output and weave source `{}` resolve to the same file; choose a different --output path",
                    weave.display()
                )
            })
    }

    pub(super) fn resolve_patch_apply_output_path(
        &self,
        output: Option<PathBuf>,
        input: &Path,
        resolved_input: &Path,
        no_compress: bool,
        compress_format: Option<&str>,
    ) -> Result<(PathBuf, bool)> {
        let output_was_inferred = output.is_none();
        let mut output = match output {
            Some(output) => output,
            None => Self::default_patch_apply_output_path(input, resolved_input)?,
        };
        if !output_was_inferred || no_compress {
            return Ok((output, output_was_inferred));
        }
        let Some(compress_format) = compress_format else {
            return Ok((output, output_was_inferred));
        };
        let handler = self
            .containers
            .find_by_name(compress_format)
            .ok_or_else(|| {
                RomWeaverError::usage(unregistered_output_format_message(compress_format))
            })?;
        if handler.descriptor().extensions.is_empty() {
            return Err(RomWeaverError::Validation(format!(
                "output format `{compress_format}` has no usable file extension"
            )));
        }
        output = Self::default_patch_apply_output_path_for_format(
            input,
            resolved_input,
            handler.descriptor().extensions,
        )?;
        Ok((output, output_was_inferred))
    }

    /// Pick a user-visible raw-ROM destination when a plain file apply omitted
    /// `--output`. The candidate lives beside the original input and advances
    /// with a numeric suffix instead of replacing an existing path.
    pub(crate) fn default_patch_apply_output_path(
        input: &Path,
        extension_source: &Path,
    ) -> Result<PathBuf> {
        let extension = extension_source
            .extension()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                RomWeaverError::Validation(
                    "cannot infer a patch output name because the selected ROM leaf has no file extension; pass --output"
                        .to_string(),
                )
            })?;
        Self::default_patch_apply_output_path_for_extension(input, extension)
    }

    fn default_patch_apply_output_path_for_extension(
        input: &Path,
        extension: &str,
    ) -> Result<PathBuf> {
        let extension = extension.trim_start_matches('.');
        if extension.is_empty() {
            return Err(RomWeaverError::Validation(
                "cannot infer a patch output name because the selected format has no file extension"
                    .to_string(),
            ));
        }
        let parent = input.parent().unwrap_or_else(|| Path::new("."));
        let stem = input
            .file_stem()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or("rom");
        let base_name = format!("{stem}-patched.{extension}");
        let candidate = parent.join(&base_name);
        if !inferred_path_is_occupied(&candidate)? {
            trace!(output = %candidate.display(), "inferred patch apply output path");
            return Ok(candidate);
        }

        let mut suffix = 1u64;
        loop {
            let candidate = parent.join(format!("{stem}-patched-{suffix}.{extension}"));
            if !inferred_path_is_occupied(&candidate)? {
                trace!(output = %candidate.display(), suffix, "inferred collision-safe patch apply output path");
                return Ok(candidate);
            }
            suffix = suffix.checked_add(1).ok_or_else(|| {
                RomWeaverError::Validation(
                    "could not find an unused inferred patch output path".to_string(),
                )
            })?;
        }
    }

    fn default_patch_apply_output_path_for_format(
        input: &Path,
        extension_source: &Path,
        extensions: &[&str],
    ) -> Result<PathBuf> {
        let parent = input.parent().unwrap_or_else(|| Path::new("."));
        let stem = input
            .file_stem()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or("rom");
        let base = parent.join(format!("{stem}-patched"));
        let (candidate, _) =
            Self::append_output_extension_if_missing(&base, extensions, Some(extension_source));
        let extension = candidate
            .extension()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                RomWeaverError::Validation(
                    "cannot infer a patch output name because the selected format has no file extension"
                        .to_string(),
                )
            })?;
        Self::default_patch_apply_output_path_for_extension(input, extension)
    }

    pub(super) fn ensure_inferred_output_available(
        output_was_inferred: bool,
        output: &mut PathBuf,
        input: &Path,
    ) -> Result<()> {
        if !output_was_inferred {
            return Ok(());
        }
        if !inferred_path_is_occupied(output)? {
            return Ok(());
        }
        let extension = output
            .extension()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                RomWeaverError::Validation(
                    "inferred patch output path became occupied and has no file extension"
                        .to_string(),
                )
            })?;
        *output = Self::default_patch_apply_output_path_for_extension(input, extension)?;
        Ok(())
    }

    pub(super) fn inferred_output_collision_report(
        output_was_inferred: bool,
        output: &mut PathBuf,
        input: &Path,
        thread_execution: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        Self::ensure_inferred_output_available(output_was_inferred, output, input)
            .err()
            .map(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    thread_execution,
                )
            })
    }

    fn inferred_output_extension(destination: &Path) -> Result<String> {
        destination
            .extension()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
            .ok_or_else(|| {
                RomWeaverError::Validation(
                    "inferred patch output path has no file extension".to_string(),
                )
            })
    }

    pub(crate) fn publish_inferred_patch_apply_output(
        source: &Path,
        destination: &mut PathBuf,
        input: &Path,
    ) -> Result<()> {
        let extension = Self::inferred_output_extension(destination)?;
        loop {
            match Self::copy_to_new_output_file(source, destination) {
                Ok(()) => return Ok(()),
                Err(RomWeaverError::Io(error)) if error.kind() == io::ErrorKind::AlreadyExists => {
                    *destination =
                        Self::default_patch_apply_output_path_for_extension(input, &extension)?;
                }
                Err(error) => return Err(error),
            }
        }
    }

    /// Publishes all parts of an inferred split WBFS output under one shared stem. When any planned
    /// part path is occupied, it retries with a fresh suffix.
    pub(super) fn publish_inferred_patch_apply_output_parts(
        sources: &[PathBuf],
        destination: &mut PathBuf,
        input: &Path,
    ) -> Result<Vec<PathBuf>> {
        if sources.len() <= 1 {
            let source = sources
                .first()
                .ok_or_else(|| RomWeaverError::Validation("missing patch output source".into()))?;
            Self::publish_inferred_patch_apply_output(source, destination, input)?;
            return Ok(vec![destination.clone()]);
        }
        let extension = Self::inferred_output_extension(destination)?;
        loop {
            if let Some(published) = Self::try_publish_inferred_parts(sources, destination)? {
                return Ok(published);
            }
            *destination = Self::default_patch_apply_output_path_for_extension(input, &extension)?;
        }
    }

    pub(crate) fn remove_published_files(paths: &[PathBuf]) {
        for path in paths {
            let _ = fs::remove_file(path);
        }
    }

    /// Publishes all parts or none; returns `None` when any target already exists.
    fn try_publish_inferred_parts(
        sources: &[PathBuf],
        destination: &Path,
    ) -> Result<Option<Vec<PathBuf>>> {
        let mut published = Vec::with_capacity(sources.len());
        for (index, source) in sources.iter().enumerate() {
            let target = rom_weaver_containers::wbfs_split_part_path(
                destination,
                u32::try_from(index).unwrap_or(u32::MAX),
            );
            match Self::copy_to_new_output_file(source, &target) {
                Ok(()) => published.push(target),
                Err(RomWeaverError::Io(error)) if error.kind() == io::ErrorKind::AlreadyExists => {
                    Self::remove_published_files(&published);
                    return Ok(None);
                }
                Err(error) => {
                    Self::remove_published_files(&published);
                    return Err(error);
                }
            }
        }
        Ok(Some(published))
    }

    pub(super) fn copy_file_create_new(source: &Path, destination: &Path) -> io::Result<()> {
        let mut source_file = File::open(source)?;
        let mut destination_file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(destination)?;
        let copy_result = (|| {
            rom_weaver_core::copy_retrying_interrupted(&mut source_file, &mut destination_file)?;
            destination_file.sync_all()
        })();
        drop(destination_file);
        if let Err(error) = copy_result {
            let _ = fs::remove_file(destination);
            return Err(error);
        }
        Ok(())
    }

    #[cfg(not(target_family = "wasm"))]
    pub(crate) fn install_staged_no_overwrite_with<F>(
        staged_path: &Path,
        destination_path: &Path,
        hard_link: F,
    ) -> io::Result<()>
    where
        F: FnOnce(&Path, &Path) -> io::Result<()>,
    {
        match hard_link(staged_path, destination_path) {
            Ok(()) => Ok(()),
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::AlreadyExists | io::ErrorKind::NotFound
                ) =>
            {
                Err(error)
            }
            Err(_) => Self::copy_file_create_new(staged_path, destination_path),
        }
    }

    #[cfg(not(target_family = "wasm"))]
    fn install_staged_no_overwrite(staged_path: &Path, destination_path: &Path) -> io::Result<()> {
        Self::install_staged_no_overwrite_with(
            staged_path,
            destination_path,
            |source, destination| fs::hard_link(source, destination),
        )
    }

    #[cfg(target_family = "wasm")]
    fn install_staged_no_overwrite(staged_path: &Path, destination_path: &Path) -> io::Result<()> {
        Self::copy_file_create_new(staged_path, destination_path)
    }

    pub(crate) fn copy_to_new_output_file(source: &Path, destination: &Path) -> Result<()> {
        let mut source_file = File::open(source).io_op(IoOp::Open, source)?;
        let (staged_path, mut staged_file) = loop {
            let counter =
                INFERRED_PUBLISH_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let file_name = destination
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("output");
            let staged_path = destination
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join(format!(
                    ".{file_name}.rom-weaver-stage-{}-{counter}",
                    Self::runtime_process_id()
                ));
            match fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&staged_path)
            {
                Ok(file) => break (staged_path, file),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => {
                    return Err(Self::new_output_io_error(IoOp::Create, destination, error));
                }
            }
        };
        let publish_result = (|| -> Result<()> {
            rom_weaver_core::copy_retrying_interrupted(&mut source_file, &mut staged_file)?;
            staged_file.sync_all().io_op(IoOp::Write, &staged_path)?;
            drop(staged_file);
            Self::install_staged_no_overwrite(&staged_path, destination)
                .map_err(|error| Self::new_output_io_error(IoOp::Create, destination, error))
        })();
        let cleanup_result = fs::remove_file(&staged_path);
        if let Err(error) = cleanup_result
            && error.kind() != io::ErrorKind::NotFound
        {
            if publish_result.is_ok() {
                warn!(
                    stage = %staged_path.display(),
                    "published inferred patch output but could not remove private stage"
                );
                return Ok(());
            }
            return Err(Self::new_output_io_error(IoOp::Write, &staged_path, error));
        }
        publish_result
    }

    /// Names `path` in a failure of a create-new output write. An existing
    /// destination stays a bare `AlreadyExists` so callers can pick another name.
    fn new_output_io_error(op: IoOp, path: &Path, error: io::Error) -> RomWeaverError {
        if error.kind() == io::ErrorKind::AlreadyExists {
            return RomWeaverError::Io(error);
        }
        RomWeaverError::io_path(op, path, error)
    }

    pub(super) fn patch_apply_staged_output(
        output: &Path,
        resolved_input: &Path,
        output_was_inferred: bool,
        needs_staged_output: bool,
        compression_enabled: bool,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<PathBuf> {
        if output_was_inferred {
            return Self::patch_apply_raw_output_path(
                output,
                resolved_input,
                context,
                "patch-apply-output-inferred",
                temp_paths,
            );
        }
        if !needs_staged_output {
            return Ok(output.to_path_buf());
        }
        if compression_enabled {
            return Self::patch_apply_raw_output_path(
                output,
                resolved_input,
                context,
                "patch-apply-output-staged",
                temp_paths,
            );
        }
        let staged_path = context
            .temp_paths()
            .next_path("patch-apply-output-staged", Some("bin"));
        temp_paths.push(staged_path.clone());
        Ok(staged_path)
    }
}
