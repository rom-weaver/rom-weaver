//! `save convert`: writes a save in another emulator or flashcart layout.

use super::save_command::{
    free_marked_path, is_name_free, save_error_report, save_report, write_save_output,
};
use super::*;
use rom_weaver_core::paths_refer_to_same_file;
use rom_weaver_save::{
    DEFAULT_SAVE_FILL, SAVE_ROM_HEADER_SIZE, SaveConversion, SaveConvertInput, SaveConvertOptions,
    SaveLayout, convert_save,
};

const SAVE_CONVERT_COMMAND: &str = "save-convert";

/// A finished conversion and where each of its files goes.
pub(super) struct SaveConvertPlan {
    conversion: SaveConversion,
    paths: Vec<PathBuf>,
}

impl SaveConvertPlan {
    pub(super) fn writes(&self) -> Vec<String> {
        self.paths
            .iter()
            .map(|path| path.display().to_string())
            .collect()
    }

    pub(super) fn warnings(&self) -> Vec<String> {
        self.conversion.warnings.clone()
    }

    pub(super) fn details(&self, target: SaveLayout) -> Value {
        let outputs = self.paths.iter().zip(&self.conversion.outputs);
        json!({
            "source": self.conversion.source,
            "target": target,
            "outputs": outputs
                .map(|(path, output)| json!({
                    "path": path.display().to_string(),
                    "suffix": output.suffix,
                    "size": output.bytes.len(),
                }))
                .collect::<Vec<_>>(),
        })
    }
}

impl CliApp {
    pub(super) fn run_save_convert(&self, args: SaveConvertCommand) -> AppRunOutcome {
        let plan = match self.plan_save_convert(&args) {
            Ok(plan) => plan,
            Err(report) => return self.finish(SAVE_CONVERT_COMMAND, *report),
        };
        for (path, output) in plan.paths.iter().zip(&plan.conversion.outputs) {
            if let Err(error) = write_save_output(path, &output.bytes, args.force) {
                return self.finish(SAVE_CONVERT_COMMAND, save_error_report("write", error));
            }
        }
        let mut report = save_report(
            OperationStatus::Succeeded,
            "convert",
            format!(
                "Converted {} to {}",
                plan.conversion.source,
                args.format.display_name()
            ),
            Some(json!({ "save_convert": plan.details(args.format) })),
        );
        Self::append_report_warnings(&mut report, plan.warnings());
        let report = Self::attach_emitted_files_details(report, plan.paths, Some("game-save"));
        self.finish(SAVE_CONVERT_COMMAND, report)
    }

    /// Converts in memory and checks every output path, without writing.
    pub(super) fn plan_save_convert(
        &self,
        args: &SaveConvertCommand,
    ) -> std::result::Result<SaveConvertPlan, Box<OperationReport>> {
        let inputs = args
            .input
            .iter()
            .map(|path| {
                Ok((
                    path.to_string_lossy().into_owned(),
                    self.read_save_file(path)?,
                ))
            })
            .collect::<std::result::Result<Vec<_>, Box<OperationReport>>>()?;
        let inputs = inputs
            .iter()
            .map(|(name, bytes)| SaveConvertInput { name, bytes })
            .collect::<Vec<_>>();
        let template = args
            .template
            .as_deref()
            .map(|path| self.read_save_file(path))
            .transpose()?;
        let rom = args
            .rom
            .as_deref()
            .map(|path| self.read_save_rom_header(path))
            .transpose()?;
        let options = SaveConvertOptions {
            size: args.size.map(|size| size as usize),
            fill: args.fill.unwrap_or(DEFAULT_SAVE_FILL),
            truncate: args.truncate,
            swap_words: args.swap_words,
            split_paks: args.split_paks,
            template: template.as_deref(),
            rom: rom.as_deref(),
            system: args.system,
            ..SaveConvertOptions::new(args.format)
        };
        let conversion = convert_save(&inputs, &options)
            .map_err(|error| Box::new(save_error_report("convert", error)))?;
        let paths = convert_output_paths(args, &conversion)
            .map_err(|error| Box::new(save_error_report("output", error)))?;
        Ok(SaveConvertPlan { conversion, paths })
    }

    fn read_save_rom_header(
        &self,
        path: &Path,
    ) -> std::result::Result<Vec<u8>, Box<OperationReport>> {
        if let Some(report) = self.require_readable_file(OperationFamily::Save, None, path, None) {
            return Err(Box::new(report));
        }
        let mut header = Vec::new();
        fs::File::open(path)
            .and_then(|file| {
                file.take(SAVE_ROM_HEADER_SIZE as u64)
                    .read_to_end(&mut header)
            })
            .map_err(|error| {
                Box::new(save_error_report(
                    "read",
                    RomWeaverError::io_path(rom_weaver_core::IoOp::Open, path, error),
                ))
            })?;
        Ok(header)
    }
}

/// One path per output. Every path is free, or `--force` is set. None is a file being read, and
/// no two are the same file.
fn convert_output_paths(
    args: &SaveConvertCommand,
    conversion: &SaveConversion,
) -> Result<Vec<PathBuf>> {
    let source = args.input.first().map_or(Path::new(""), PathBuf::as_path);
    let parent = source.parent().unwrap_or_else(|| Path::new("."));
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("save");
    // `n64-files` always names a folder, so a script gets the same paths for every save.
    let is_folder = args.format == SaveLayout::N64Files
        || conversion.outputs.len() > 1
        || (args.format.writes_several_files()
            && args
                .output
                .as_deref()
                .is_some_and(crate::playlist::names_folder));
    let paths: Vec<PathBuf> = match &args.output {
        output if is_folder => {
            let folder = output.as_deref().unwrap_or(parent);
            conversion
                .outputs
                .iter()
                .map(|file| folder.join(format!("{stem}{}", file.suffix)))
                .collect()
        }
        Some(output) => vec![output.clone()],
        None => conversion
            .outputs
            .iter()
            .map(|file| free_sibling(parent, stem, &file.suffix))
            .collect(),
    };
    let reads = || args.input.iter().chain(&args.template).chain(&args.rom);
    for (index, path) in paths.iter().enumerate() {
        if paths[..index]
            .iter()
            .any(|earlier| paths_refer_to_same_file(earlier, path))
        {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("save_outputs_share_a_file")
                    .with_message("two converted saves would be written to the same file")
                    .with_field("path", path.display().to_string()),
            ));
        }
        if reads().any(|read| paths_refer_to_same_file(read, path)) {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("save_output_is_source")
                    .with_message("the converted save must not replace a file it is read from")
                    .with_field("path", path.display().to_string()),
            ));
        }
        check_output_available(path, args.force)?;
    }
    Ok(paths)
}

/// `game.dsv`, or `game-converted.dsv` and so on when that name is taken.
fn free_sibling(parent: &Path, stem: &str, suffix: &str) -> PathBuf {
    let plain = parent.join(format!("{stem}{suffix}"));
    if is_name_free(&plain) {
        return plain;
    }
    free_marked_path(parent, stem, "converted", suffix).unwrap_or(plain)
}
