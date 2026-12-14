//! `tools lpl`: write a RetroArch JSON playlist (`.lpl`) that lists each game under the title
//! Identify gives it.
//!
//! The webapp builds the same playlist from its own Identify results
//! (`packages/rom-weaver-webapp/src/lib/retroarch/lpl-playlist.ts`). Both follow
//! `tests/fixtures/retroarch-lpl-cases.json`, so a rule changed here MUST change there too.
//! The format is RetroArch's `playlist_write_file`, version 1.5:
//! <https://github.com/libretro/RetroArch/blob/master/playlist.c>.

use std::collections::HashSet;
use std::io::Write as _;
use std::path::{Path, PathBuf};

use super::identify_command::{IdentifyFileOptions, IdentifyPackRequest, IdentifyPackSources};
use super::playlist::file_name_of;
use super::*;
use rom_weaver_core::{IoOp, IoResultExt};

const LPL_FORMAT: &str = "lpl";
pub(super) const LPL_COMMAND: &str = "tools-lpl";
const LPL_SUFFIX: &str = ".lpl";
const PLAYLIST_VERSION: &str = "1.5";
/// The core RetroArch's own scanner writes for a game with no core chosen.
const DETECT_CORE: &str = "DETECT";
/// The CRC field RetroArch writes for a game it has no checksum for.
const NO_CRC32: &str = "00000000|crc";
const SEVERAL_ROMS: &str = "it holds more than one ROM, so Identify cannot pick one";

/// A RetroArch JSON playlist, with its fields in the order RetroArch writes them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RetroArchPlaylist {
    pub version: String,
    pub default_core_path: String,
    pub default_core_name: String,
    pub label_display_mode: u32,
    pub right_thumbnail_mode: u32,
    pub left_thumbnail_mode: u32,
    pub thumbnail_match_mode: u32,
    pub sort_mode: u32,
    pub items: Vec<RetroArchPlaylistItem>,
}

/// One game in a [`RetroArchPlaylist`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct RetroArchPlaylistItem {
    /// Where the game is on the device that runs RetroArch.
    pub path: String,
    pub label: String,
    pub core_path: String,
    pub core_name: String,
    /// `<CRC32 in capitals>|crc`.
    pub crc32: String,
    /// The database's playlist name, such as `Sega - Mega Drive - Genesis.lpl`.
    pub db_name: String,
}

/// What `tools lpl` writes, or would write in a dry run.
#[derive(Debug, Serialize)]
pub(super) struct LplPlan {
    #[serde(skip)]
    output_path: PathBuf,
    output: String,
    playlist: RetroArchPlaylist,
    /// The inputs listed under their file names because Identify could not name them.
    unidentified: Vec<String>,
}

/// One ROM Identify hashed in a file: its CRC32 and the title of each database match.
struct IdentifiedRom {
    crc32: Option<String>,
    titles: Vec<String>,
}

/// A file to list, with what Identify made of it.
struct LplSource {
    /// The input as the user named it.
    input: String,
    /// Where the file is on the device.
    path: String,
    file_name: String,
    roms: Vec<IdentifiedRom>,
    /// Why Identify did not name the file, when it did not.
    reason: Option<String>,
}

/// An input with the path it takes on the device.
struct LplInput {
    input: PathBuf,
    path: String,
    file_name: String,
}

/// The checked arguments of a `tools lpl` run.
struct LplRequest {
    output: PathBuf,
    db_name: String,
    inputs: Vec<LplInput>,
}

impl LplRequest {
    /// Checks the output, database name, and path prefix, and works out each entry's path.
    fn from_args(args: &LplCommand) -> Result<Self> {
        let output = &args.output;
        let output_name = file_name_of(output);
        if !has_lpl_suffix(&output_name) {
            return Err(RomWeaverError::Validation(format!(
                "tools lpl --output `{}` must end in .lpl, the extension RetroArch reads playlists from",
                output.display()
            )));
        }
        super::playlist::check_file_output_is_free(&args.input, output)?;
        let db_name = db_name_field(args.db_name.as_deref().unwrap_or(&output_name))?;
        let prefix = args.path_prefix.as_deref().map(str::trim);
        if prefix == Some("") {
            return Err(RomWeaverError::Validation(
                "--path-prefix is empty; give the folder that holds the games on the device"
                    .to_string(),
            ));
        }
        let inputs = args
            .input
            .iter()
            .map(|input| {
                let file_name = file_name_of(input);
                let path = match prefix {
                    Some(prefix) => device_path(prefix, &file_name),
                    None => super::playlist::absolute_normalized(input)?
                        .to_string_lossy()
                        .into_owned(),
                };
                Ok(LplInput {
                    input: input.clone(),
                    path,
                    file_name,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        check_paths_are_unique(inputs.iter().map(|input| input.path.as_str()))?;
        trace!(output = %output.display(), %db_name, ?prefix, inputs = inputs.len(), "tools lpl request");
        Ok(Self {
            output: output.clone(),
            db_name,
            inputs,
        })
    }
}

fn has_lpl_suffix(name: &str) -> bool {
    name.to_ascii_lowercase().ends_with(LPL_SUFFIX)
}

/// `name` as RetroArch's `db_name`, the database's playlist file name: trimmed, ending in `.lpl`.
fn db_name_field(name: &str) -> Result<String> {
    let name = name.trim();
    let invalid = matches!(name, "" | "." | "..")
        || name
            .chars()
            .any(|c| c.is_control() || matches!(c, '/' | '\\'));
    if invalid {
        return Err(RomWeaverError::Validation(format!(
            "`{name}` cannot name a RetroArch database; use a file name without `/` or `\\`, such as `Nintendo - Super Nintendo Entertainment System`"
        )));
    }
    Ok(if has_lpl_suffix(name) {
        name.to_string()
    } else {
        format!("{name}{LPL_SUFFIX}")
    })
}

/// `file_name` inside the device folder `prefix`, joined with the separator `prefix` uses.
fn device_path(prefix: &str, file_name: &str) -> String {
    let prefix = prefix.trim();
    if prefix.ends_with(['/', '\\']) {
        return format!("{prefix}{file_name}");
    }
    let separator = if prefix.contains('\\') && !prefix.contains('/') {
        '\\'
    } else {
        '/'
    };
    format!("{prefix}{separator}{file_name}")
}

fn check_paths_are_unique<'a>(paths: impl Iterator<Item = &'a str>) -> Result<()> {
    let mut seen = HashSet::new();
    for path in paths {
        if !seen.insert(path) {
            return Err(RomWeaverError::Validation(format!(
                "two inputs give the playlist path `{path}`; list each game once, with its own file name"
            )));
        }
    }
    Ok(())
}

/// The title Identify gives a file holding one ROM whose matches all share one title, and that
/// ROM's CRC32.
fn identified_game(roms: &[IdentifiedRom]) -> Option<(&str, Option<&str>)> {
    let [rom] = roms else {
        return None;
    };
    let (first, others) = rom.titles.split_first()?;
    others
        .iter()
        .all(|title| title == first)
        .then_some((first.as_str(), rom.crc32.as_deref()))
}

/// The label RetroArch's manual scan gives a file: its name without the last extension.
fn file_name_label(file_name: &str) -> &str {
    match file_name.rfind('.') {
        Some(dot) if dot > 0 => &file_name[..dot],
        _ => file_name,
    }
}

fn crc32_field(crc32: Option<&str>) -> String {
    crc32.map_or_else(
        || NO_CRC32.to_string(),
        |crc32| format!("{}|crc", crc32.to_ascii_uppercase()),
    )
}

/// The playlist of `sources`, in order, and the inputs it lists under their file names. Without
/// `allow_unidentified`, a file Identify cannot name fails the playlist.
fn build_playlist(
    sources: &[LplSource],
    db_name: &str,
    allow_unidentified: bool,
) -> Result<(RetroArchPlaylist, Vec<String>)> {
    let mut items = Vec::with_capacity(sources.len());
    let mut unidentified = Vec::new();
    for source in sources {
        let (label, crc32) = match identified_game(&source.roms) {
            Some(game) => game,
            None => {
                unidentified.push(source);
                let crc32 = match source.roms.as_slice() {
                    [rom] => rom.crc32.as_deref(),
                    _ => None,
                };
                (file_name_label(&source.file_name), crc32)
            }
        };
        items.push(RetroArchPlaylistItem {
            path: source.path.clone(),
            label: label.to_string(),
            core_path: DETECT_CORE.to_string(),
            core_name: DETECT_CORE.to_string(),
            crc32: crc32_field(crc32),
            db_name: db_name.to_string(),
        });
    }
    if !(unidentified.is_empty() || allow_unidentified) {
        return Err(unidentified_error(&unidentified, sources.len()));
    }
    let playlist = RetroArchPlaylist {
        version: PLAYLIST_VERSION.to_string(),
        default_core_path: String::new(),
        default_core_name: String::new(),
        label_display_mode: 0,
        right_thumbnail_mode: 0,
        left_thumbnail_mode: 0,
        thumbnail_match_mode: 0,
        sort_mode: 0,
        items,
    };
    let unidentified = unidentified
        .into_iter()
        .map(|source| source.input.clone())
        .collect();
    Ok((playlist, unidentified))
}

fn unidentified_reason(source: &LplSource) -> &str {
    source
        .reason
        .as_deref()
        .unwrap_or("Identify found no single title")
}

/// One line, since terminal output escapes the control characters a file name could carry.
fn unidentified_error(unidentified: &[&LplSource], total: usize) -> RomWeaverError {
    let files = unidentified
        .iter()
        .map(|source| format!("`{}`: {}", source.input, unidentified_reason(source)))
        .collect::<Vec<_>>()
        .join("; ");
    RomWeaverError::Validation(format!(
        "Identify could not name {} of {total} file(s), so no playlist was written: {files}. Add --allow-unidentified to list them under their file names, or leave them out",
        unidentified.len()
    ))
}

/// The playlist as RetroArch writes it: two-space indented JSON and a final newline.
fn render_playlist(playlist: &RetroArchPlaylist) -> Result<String> {
    let mut text = serde_json::to_string_pretty(playlist).map_err(|error| {
        RomWeaverError::Validation(format!("could not render the playlist: {error}"))
    })?;
    text.push('\n');
    Ok(text)
}

/// Create `path` with `text`, refusing a file that already exists. A failed write removes it.
fn write_new_file(path: &Path, text: &str) -> Result<()> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .io_op(IoOp::Create, path)?;
    let written = file.write_all(text.as_bytes()).io_op(IoOp::Write, path);
    drop(file);
    if written.is_err()
        && let Err(error) = fs::remove_file(path)
    {
        warn!(path = %path.display(), %error, "could not remove the partial playlist");
    }
    written
}

pub(super) fn lpl_failure(error: RomWeaverError) -> OperationReport {
    OperationReport::failed_with_error(
        OperationFamily::Command,
        Some(LPL_FORMAT.to_string()),
        "lpl",
        error,
        None,
    )
}

impl LplPlan {
    pub(super) fn output(&self) -> &Path {
        &self.output_path
    }

    /// One warning for each input listed under its file name.
    pub(super) fn warnings(&self) -> Vec<String> {
        self.unidentified
            .iter()
            .map(|input| {
                format!("Identify could not name `{input}`, so the playlist lists it under its file name")
            })
            .collect()
    }
}

impl CliApp {
    pub(super) fn run_lpl(&self, args: LplCommand) -> AppRunOutcome {
        if let Some(report) = self.require_writable_output_parent(
            LPL_COMMAND,
            OperationFamily::Command,
            Some(LPL_FORMAT.to_string()),
            &args.output,
            None,
        ) {
            return self.finish(LPL_COMMAND, report);
        }
        let report = match self.plan_lpl(&args) {
            Ok(plan) => self.write_lpl(&plan).unwrap_or_else(lpl_failure),
            Err(report) => *report,
        };
        self.finish(LPL_COMMAND, report)
    }

    /// Check `args`, identify each input, and build the playlist. A dry run reports this plan, and
    /// a run writes it. The failed report ends the run.
    pub(super) fn plan_lpl(
        &self,
        args: &LplCommand,
    ) -> std::result::Result<LplPlan, Box<OperationReport>> {
        for input in &args.input {
            if let Some(report) = self.require_readable_file(
                OperationFamily::Command,
                Some(LPL_FORMAT.to_string()),
                input,
                None,
            ) {
                return Err(Box::new(report));
            }
        }
        let request = LplRequest::from_args(args).map_err(|error| Box::new(lpl_failure(error)))?;
        let packs = IdentifyPackSources::open(IdentifyPackRequest {
            database: args.database.clone(),
            system: args.system.clone(),
            database_dir: args.database_dir.clone(),
            exhaustive_database_search: false,
        })?;
        packs
            .load_database_packs()
            .map_err(|error| Box::new(lpl_failure(error)))?;
        let sources = self
            .identify_lpl_inputs(&request.inputs, &packs, args.threads)
            .map_err(|error| Box::new(lpl_failure(error)))?;
        let (playlist, unidentified) =
            build_playlist(&sources, &request.db_name, args.allow_unidentified)
                .map_err(|error| Box::new(lpl_failure(error)))?;
        debug!(
            games = playlist.items.len(),
            unidentified = unidentified.len(),
            "tools lpl planned"
        );
        Ok(LplPlan {
            output: request.output.display().to_string(),
            output_path: request.output,
            playlist,
            unidentified,
        })
    }

    /// Identify each input as `identify` would. An input Identify cannot read or name gets the
    /// reason in its source; a cancel stops the run.
    fn identify_lpl_inputs(
        &self,
        inputs: &[LplInput],
        packs: &IdentifyPackSources,
        threads: ThreadBudget,
    ) -> Result<Vec<LplSource>> {
        let mut sources = Vec::with_capacity(inputs.len());
        for (index, input) in inputs.iter().enumerate() {
            self.emit_running(
                OperationLabel {
                    command: LPL_COMMAND,
                    family: OperationFamily::Command,
                    format: Some(LPL_FORMAT),
                },
                "identify",
                format!(
                    "identifying {} of {}: {}",
                    index + 1,
                    inputs.len(),
                    input.file_name
                ),
                Some(index as f32 * 100.0 / inputs.len() as f32),
                None,
            );
            let report = self.identify_file(
                input.input.clone(),
                packs,
                IdentifyFileOptions {
                    selection: ArchiveSelectionArgs::default(),
                    no_trim_fix: false,
                    threads,
                },
            );
            rom_weaver_core::process_cancellation_token().check()?;
            sources.push(lpl_source(input, report)?);
        }
        Ok(sources)
    }

    fn write_lpl(&self, plan: &LplPlan) -> Result<OperationReport> {
        let output = plan.output();
        let games = plan.playlist.items.len();
        self.emit_running(
            OperationLabel {
                command: LPL_COMMAND,
                family: OperationFamily::Command,
                format: Some(LPL_FORMAT),
            },
            "lpl",
            format!("writing `{}` listing {games} game(s)", output.display()),
            None,
            None,
        );
        let text = render_playlist(&plan.playlist)?;
        // `plan_lpl` refused an existing output, so a cancelled run may remove this one.
        rom_weaver_core::register_in_progress_output(output);
        write_new_file(output, &text)?;
        rom_weaver_core::process_cancellation_token().check()?;
        rom_weaver_core::complete_in_progress_output(output);
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some(LPL_FORMAT.to_string()),
            "lpl",
            format!("wrote `{}` listing {games} game(s)", output.display()),
            Some(100.0),
            None,
        );
        report.details = Some(json!({ "lpl": plan }));
        Self::append_report_warnings(&mut report, plan.warnings());
        Ok(Self::attach_emitted_files_details(
            report,
            vec![output.to_path_buf()],
            Some("playlist"),
        ))
    }
}

/// What Identify's report says about `input`: the ROM it hashed and the titles it matched, or
/// why it could not read the file.
fn lpl_source(input: &LplInput, mut report: OperationReport) -> Result<LplSource> {
    let mut source = LplSource {
        input: input.input.display().to_string(),
        path: input.path.clone(),
        file_name: input.file_name.clone(),
        roms: Vec::new(),
        reason: Some(report.label.clone()),
    };
    if report.error_code.as_deref() == Some(rom_weaver_core::ERROR_CODE_EXTRACT_AMBIGUOUS_ENTRIES) {
        trace!(input = %source.input, reason = %report.label, "identify found several ROMs in the input");
        source.reason = Some(SEVERAL_ROMS.to_string());
        return Ok(source);
    }
    if report.status != OperationStatus::Succeeded {
        trace!(input = %source.input, reason = %report.label, "identify could not read the input");
        return Ok(source);
    }
    let identify = report
        .details
        .as_mut()
        .and_then(|details| details.get_mut("identify"))
        .map(Value::take)
        .ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "identify returned no result for `{}`",
                source.input
            ))
        })?;
    let result: IdentifyResult = serde_json::from_value(identify).map_err(|error| {
        RomWeaverError::Validation(format!(
            "could not read the identify result for `{}`: {error}",
            source.input
        ))
    })?;
    trace!(input = %source.input, status = ?result.status, matches = result.matches.len(), "identified lpl input");
    source.roms.push(IdentifiedRom {
        crc32: result.checksums.get("crc32").cloned(),
        titles: result.matches.into_iter().map(|found| found.name).collect(),
    });
    Ok(source)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "../tests/unit/lpl.rs"]
mod tests;
