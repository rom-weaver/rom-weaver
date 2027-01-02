//! The `tools msu1` wire tag: rename an MSU-1 audio pack to follow a ROM.
//!
//! An MSU-1 pack is a data file `<game>.msu` and numbered audio tracks `<game>-<n>.pcm`.
//! Emulators and flash carts load the pack only when `<game>` is the ROM's file name without its
//! extension. Each track starts with the `MSU1` signature and a 4-byte loop point.
//!
//! Planning checks each track's header and file length without decoding the samples.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use super::extract_command::{register_missing_dirs, remove_created_empty_dirs};
use super::*;
use rom_weaver_core::{IoOp, IoResultExt, TempPathAllocator, read_up_to};

#[path = "msu1/archive.rs"]
mod archive;
pub(super) use archive::is_pack_archive;

const MSU1_FORMAT: &str = "msu1";
pub(super) const MSU1_COMMAND: &str = "rename";
const MSU1_TRACK_SIGNATURE: &[u8; 4] = b"MSU1";
/// The signature plus the 4-byte loop point.
const MSU1_TRACK_HEADER_LEN: usize = 8;
/// One 16-bit sample for each stereo channel.
const MSU1_FRAME_BYTES: u64 = 4;
/// The MSU-1 track register is 16 bits wide.
const MSU1_HIGHEST_TRACK: u32 = 0xFFFF;
const DATA_EXTENSION: &str = "msu";
const TRACK_EXTENSION: &str = "pcm";

/// A problem with a track's header or audio layout.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "snake_case"))]
pub enum Msu1TrackProblem {
    /// Shorter than the 8-byte track header.
    Truncated,
    /// Does not start with the `MSU1` signature.
    NoSignature,
    /// No stereo frames follow the header.
    NoSamples,
    /// Fewer than four bytes remain at the end of the audio.
    PartialFrame,
    /// The loop frame is outside the audio.
    InvalidLoopPoint,
}

impl Msu1TrackProblem {
    fn describe(self) -> &'static str {
        match self {
            Self::Truncated => "is shorter than the 8-byte MSU-1 track header and will not play",
            Self::NoSignature => "does not start with the MSU1 signature and will not play",
            Self::NoSamples => "contains no audio samples",
            Self::PartialFrame => "ends with a partial stereo frame",
            Self::InvalidLoopPoint => "has a loop point outside its audio",
        }
    }
}

/// One pack file and the name it gets.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct Msu1PlannedFile {
    /// The pack file to copy.
    pub source: String,
    /// Its new file name in the output folder.
    pub name: String,
    /// The track number; absent for the `.msu` data file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub track: Option<u32>,
    /// The track's header or audio layout problem, when found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub problem: Option<Msu1TrackProblem>,
}

/// What `tools msu1` copies, and what it found wrong with the pack.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct Msu1PackPlan {
    /// The name the renamed pack follows: the ROM's file name without its extension.
    pub name: String,
    /// The name the pack had.
    pub pack_name: String,
    /// The folder the renamed copies go in.
    pub output: String,
    /// The data file first, when there is one, then the tracks by number.
    pub files: Vec<Msu1PlannedFile>,
    pub has_data_file: bool,
    /// Numbers from 1 to the highest track that have no file.
    pub missing_tracks: Vec<u32>,
    /// Numbers of tracks with a header or audio layout problem.
    pub bad_tracks: Vec<u32>,
    /// Input files that are not part of the pack.
    pub ignored: Vec<String>,
    /// The `ignored` files that look like pack files, which the user is told about.
    pub skipped: Vec<String>,
}

impl Msu1PackPlan {
    /// The problems to report. None of them stops the copy.
    pub(super) fn warnings(&self) -> Vec<String> {
        let mut warnings = Vec::new();
        if !self.has_data_file {
            warnings.push(format!(
                "the MSU-1 pack has no .msu data file; most emulators turn MSU-1 on only when `{}.msu` is beside the ROM",
                self.name
            ));
        }
        if !self.missing_tracks.is_empty() {
            let numbers = self
                .missing_tracks
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(", ");
            warnings.push(format!("the MSU-1 pack has no file for track(s) {numbers}"));
        }
        for file in &self.files {
            if let (Some(track), Some(problem)) = (file.track, file.problem) {
                warnings.push(format!(
                    "MSU-1 track {track} (`{}`) {}",
                    file.source,
                    problem.describe()
                ));
            }
        }
        for skipped in &self.skipped {
            warnings.push(format!(
                "skipped `{skipped}`: it is not `{pack}.msu` or a numbered `{pack}-N.pcm` track",
                pack = self.pack_name
            ));
        }
        warnings
    }

    pub(super) fn target_paths(&self) -> Vec<PathBuf> {
        let output = Path::new(&self.output);
        self.files
            .iter()
            .map(|file| output.join(&file.name))
            .collect()
    }
}

/// The name a renamed pack takes and the folder it goes in.
pub(super) struct Msu1Target {
    pub(super) name: String,
    pub(super) output: PathBuf,
}

impl Msu1Target {
    /// Follow `rom`: its file name without a known ROM or disc image extension, in its folder.
    /// A `.zip`, `.zipx`, or `.7z` output drops that extension first, so `Game.sfc.zip` gives `Game`.
    pub(super) fn beside_rom(rom: &Path) -> Result<Self> {
        let file_name = rom
            .file_name()
            .map(|name| CliApp::strip_archive_extension(&name.to_string_lossy()))
            .unwrap_or_default();
        let name = strip_rom_extension(&file_name);
        if name.is_empty() {
            return Err(RomWeaverError::Validation(format!(
                "`{}` has no file name to name an MSU-1 pack after",
                rom.display()
            )));
        }
        Ok(Self {
            name: name.to_string(),
            output: weave_apply::parent_dir(rom),
        })
    }

    /// The target `args` asks for. The folder defaults to the ROM's, else the pack's.
    pub(super) fn from_args(args: &Msu1Command) -> Result<Self> {
        let rom_target = args.rom.as_deref().map(Self::beside_rom).transpose()?;
        let name = match (&args.name, &rom_target) {
            (Some(name), _) => name.clone(),
            (None, Some(target)) => target.name.clone(),
            (None, None) => {
                return Err(RomWeaverError::usage(
                    "pass --rom or --name to say which ROM the MSU-1 pack follows",
                ));
            }
        };
        let output = match (&args.output, rom_target, args.input.first()) {
            (Some(output), _, _) => output.clone(),
            (None, Some(target), _) => target.output,
            (None, None, Some(input)) if input.is_dir() => input.clone(),
            (None, None, Some(input)) => weave_apply::parent_dir(input),
            (None, None, None) => PathBuf::from("."),
        };
        Ok(Self { name, output })
    }
}

/// `file_name` without a known ROM, disc image, or playlist extension. Any other dot, as in
/// `Hack v1.2`, is part of the name.
fn strip_rom_extension(file_name: &str) -> &str {
    let lower = file_name.to_ascii_lowercase();
    // Disc images such as `.chd` are in the container list.
    rom_weaver_core::CONTAINER_FILTER_FILE_EXTENSIONS
        .iter()
        .chain(rom_weaver_core::ROM_FILTER_FILE_EXTENSIONS)
        .chain(&[".m3u", ".ccd", ".mds", ".mdf", ".cdi", ".ufo", ".mgd"])
        .find(|extension| lower.len() > extension.len() && lower.ends_with(*extension))
        .map_or(file_name, |extension| {
            &file_name[..file_name.len() - extension.len()]
        })
}

/// The stem of `<stem>.<extension>`, matching the extension in any case.
fn stem_with_extension<'a>(file_name: &'a str, extension: &str) -> Option<&'a str> {
    let (stem, found) = file_name.rsplit_once('.')?;
    (!stem.is_empty() && found.eq_ignore_ascii_case(extension)).then_some(stem)
}

fn looks_like_pack_file(path: &str) -> bool {
    let name = playlist::file_name_of(Path::new(path));
    stem_with_extension(&name, DATA_EXTENSION).is_some()
        || stem_with_extension(&name, TRACK_EXTENSION).is_some()
}

/// The pack name and track number of `<pack>-<n>.pcm`.
pub(super) fn parse_track_name(file_name: &str) -> Option<(&str, u32)> {
    let stem = stem_with_extension(file_name, TRACK_EXTENSION)?;
    let (pack, digits) = stem.rsplit_once('-')?;
    let is_number = !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit());
    if pack.is_empty() || !is_number {
        return None;
    }
    let number = digits.parse::<u32>().ok()?;
    (number <= MSU1_HIGHEST_TRACK).then_some((pack, number))
}

fn check_track(path: &Path) -> Result<Option<Msu1TrackProblem>> {
    let file = fs::File::open(path).io_op(IoOp::Open, path)?;
    let header = read_up_to(&file, MSU1_TRACK_HEADER_LEN).io_op(IoOp::Inspect, path)?;
    trace!(path = %path.display(), header_bytes = header.len(), "read MSU-1 track header");
    if header.len() >= MSU1_TRACK_SIGNATURE.len() && !header.starts_with(MSU1_TRACK_SIGNATURE) {
        return Ok(Some(Msu1TrackProblem::NoSignature));
    }
    if header.len() < MSU1_TRACK_HEADER_LEN {
        return Ok(Some(Msu1TrackProblem::Truncated));
    }

    let size = file.metadata().io_op(IoOp::Inspect, path)?.len();
    let sample_bytes = size.saturating_sub(MSU1_TRACK_HEADER_LEN as u64);
    let loop_point = u32::from_le_bytes(header[4..8].try_into().expect("four-byte loop point"));
    Ok(match sample_bytes {
        0 => Some(Msu1TrackProblem::NoSamples),
        size if !size.is_multiple_of(MSU1_FRAME_BYTES) => Some(Msu1TrackProblem::PartialFrame),
        size if u64::from(loop_point) >= size / MSU1_FRAME_BYTES => {
            Some(Msu1TrackProblem::InvalidLoopPoint)
        }
        _ => None,
    })
}

fn check_pack_name(name: &str) -> Result<()> {
    let is_blank = matches!(name.trim(), "" | "." | "..");
    let has_unsafe_char = name
        .chars()
        .any(|ch| ch == '/' || ch == '\\' || ch.is_control());
    if is_blank || has_unsafe_char || playlist::opens_a_stream(name) {
        return Err(RomWeaverError::usage(format!(
            "`{name}` cannot name an MSU-1 pack; use a name that is not blank, `.`, or `..`, with no folder separators, control characters, or, on Windows, `:`"
        )));
    }
    Ok(())
}

struct PackFile {
    path: PathBuf,
    name: String,
    source: String,
    /// The folder of the input this came from.
    folder: PathBuf,
}

impl PackFile {
    fn loose(path: PathBuf) -> Self {
        Self {
            name: playlist::file_name_of(&path),
            source: path.display().to_string(),
            folder: weave_apply::parent_dir(&path),
            path,
        }
    }
}

fn expand_inputs(
    inputs: &[PathBuf],
    temporary: &mut Option<TempPathAllocator>,
) -> Result<Vec<PackFile>> {
    let mut files = Vec::new();
    for input in inputs {
        if input.is_file() {
            if archive::is_pack_archive(input) {
                let temporary = temporary.get_or_insert_with(|| {
                    TempPathAllocator::new_private(&std::env::temp_dir(), "rw-msu1")
                });
                files.extend(archive::stage_archive(input, temporary)?);
            } else {
                files.push(PackFile::loose(input.clone()));
            }
            continue;
        }
        if !input.is_dir() {
            return Err(RomWeaverError::Validation(format!(
                "MSU-1 pack input `{}` does not exist",
                input.display()
            )));
        }
        let mut entries = Vec::new();
        for entry in fs::read_dir(input).io_op(IoOp::ReadDir, input)? {
            let path = entry.io_op(IoOp::ReadDir, input)?.path();
            if path.is_file() {
                entries.push(path);
            }
        }
        entries.sort_by(|left, right| {
            rom_weaver_core::natural_cmp_ignore_case(
                &playlist::file_name_of(left),
                &playlist::file_name_of(right),
            )
        });
        trace!(folder = %input.display(), files = entries.len(), "listed MSU-1 pack folder");
        files.extend(entries.into_iter().map(PackFile::loose));
    }
    Ok(files)
}

fn quoted_list<'a>(names: impl IntoIterator<Item = &'a str>) -> String {
    names
        .into_iter()
        .map(|name| format!("`{name}`"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The pack name: the `.msu` file's, else the one name every numbered track shares.
fn find_pack_name(
    data_files: &[(PackFile, String)],
    tracks: &[(PackFile, String, u32)],
) -> Result<String> {
    match data_files {
        [(_, name)] => return Ok(name.clone()),
        [] => {}
        _ => {
            let paths = data_files.iter().map(|(file, _)| file.source.as_str());
            return Err(RomWeaverError::Validation(format!(
                "the inputs hold more than one MSU-1 data file ({}); add one game's pack",
                quoted_list(paths)
            )));
        }
    }
    let mut names: Vec<&str> = tracks.iter().map(|(_, pack, _)| pack.as_str()).collect();
    names.sort_by_key(|name| name.to_lowercase());
    names.dedup_by(|left, right| left.eq_ignore_ascii_case(right));
    match names.as_slice() {
        [name] => Ok((*name).to_string()),
        [] => Err(RomWeaverError::Validation(
            "found no MSU-1 pack files: add the `.msu` data file and the numbered `-N.pcm` tracks"
                .to_string(),
        )),
        _ => Err(RomWeaverError::Validation(format!(
            "the tracks belong to more than one MSU-1 pack ({}); add one game's pack, or its .msu file",
            quoted_list(names)
        ))),
    }
}

/// The files of one game's pack, sorted into its parts.
pub(super) struct Msu1Pack {
    name: String,
    data_file: Option<PackFile>,
    tracks: BTreeMap<u32, PackFile>,
    ignored: Vec<PackFile>,
    _temporary: Option<TempPathAllocator>,
}

impl Msu1Pack {
    fn pack_files(&self) -> impl Iterator<Item = &PackFile> {
        self.data_file.iter().chain(self.tracks.values())
    }

    /// Bytes of the longest text after the pack name in a file of this pack.
    pub(super) fn longest_suffix_bytes(&self) -> usize {
        self.tracks
            .keys()
            .map(|number| format!("-{number}.{TRACK_EXTENSION}").len())
            .fold(".".len() + DATA_EXTENSION.len(), usize::max)
    }

    /// Yields `(path, original_name)` for each pack file; staged paths exist until `self` drops.
    pub(super) fn materialized_files(&self) -> impl Iterator<Item = (&Path, &str)> {
        self.pack_files()
            .map(|file| (file.path.as_path(), file.name.as_str()))
    }
}

/// Read the pack in `inputs`: find its name, data file, and numbered tracks. Fails when the
/// inputs hold no pack, more than one, or two files for one track.
pub(super) fn read_pack(inputs: &[PathBuf]) -> Result<Msu1Pack> {
    let mut data_files = Vec::new();
    let mut tracks = Vec::new();
    let mut ignored = Vec::new();
    let mut temporary = None;
    for file in expand_inputs(inputs, &mut temporary)? {
        // Such as the `._Game.msu` that macOS writes on an exFAT card.
        if rom_weaver_core::should_ignore_common_container_file(&file.name) {
            ignored.push(file);
        } else if let Some(pack) =
            stem_with_extension(&file.name, DATA_EXTENSION).map(str::to_owned)
        {
            data_files.push((file, pack));
        } else if let Some((pack, number)) = parse_track_name(&file.name) {
            let pack = pack.to_owned();
            tracks.push((file, pack, number));
        } else {
            ignored.push(file);
        }
    }
    let name = find_pack_name(&data_files, &tracks)?;
    let mut by_number: BTreeMap<u32, PackFile> = BTreeMap::new();
    for (file, pack, number) in tracks {
        if !pack.eq_ignore_ascii_case(&name) {
            ignored.push(file);
            continue;
        }
        if let Some(previous) = by_number.get(&number) {
            return Err(RomWeaverError::Validation(format!(
                "MSU-1 track {number} has two files, `{}` and `{}`; keep one",
                previous.source, file.source
            )));
        }
        by_number.insert(number, file);
    }
    Ok(Msu1Pack {
        name,
        data_file: data_files.into_iter().next().map(|(file, _)| file),
        tracks: by_number,
        ignored,
        _temporary: temporary,
    })
}

/// The files `rename` places for the pack in `pack`: each in `output`, else in its own folder.
pub(super) fn plan_pack_rename(
    pack: &Msu1Pack,
    name: &str,
    output: Option<&Path>,
) -> Result<(Msu1PackPlan, Vec<relocate::FileOp>)> {
    let folder = output
        .map(Path::to_path_buf)
        .or_else(|| pack.pack_files().next().map(|file| file.folder.clone()))
        .unwrap_or_else(|| PathBuf::from("."));
    let plan = plan_pack(
        pack,
        &Msu1Target {
            name: name.to_string(),
            output: folder,
        },
    )?;
    let ops = pack
        .pack_files()
        .zip(&plan.files)
        .map(|(file, planned)| relocate::FileOp {
            source: Some(file.path.clone()),
            target: output.unwrap_or(&file.folder).join(&planned.name),
            content: relocate::OpContent::Source,
            replaces: false,
        })
        .collect();
    Ok((plan, ops))
}

/// Plan copying `pack` to `<name>.msu` and `<name>-N.pcm` and check each track.
fn plan_pack(pack: &Msu1Pack, target: &Msu1Target) -> Result<Msu1PackPlan> {
    let name = &target.name;
    check_pack_name(name)?;
    let Msu1Pack {
        data_file,
        tracks: by_number,
        ignored,
        ..
    } = pack;
    let mut files: Vec<Msu1PlannedFile> = data_file
        .iter()
        .map(|file| Msu1PlannedFile {
            source: file.source.clone(),
            name: format!("{name}.{DATA_EXTENSION}"),
            track: None,
            problem: None,
        })
        .collect();
    let mut bad_tracks = Vec::new();
    for (number, file) in by_number {
        let problem = check_track(&file.path)?;
        if problem.is_some() {
            bad_tracks.push(*number);
        }
        files.push(Msu1PlannedFile {
            source: file.source.clone(),
            name: format!("{name}-{number}.{TRACK_EXTENSION}"),
            track: Some(*number),
            problem,
        });
    }
    let highest = by_number.keys().next_back().copied().unwrap_or(0);
    let plan = Msu1PackPlan {
        name: name.clone(),
        pack_name: pack.name.clone(),
        output: target.output.display().to_string(),
        files,
        has_data_file: data_file.is_some(),
        missing_tracks: (1..highest)
            .filter(|number| !by_number.contains_key(number))
            .collect(),
        bad_tracks,
        ignored: ignored.iter().map(|file| file.source.clone()).collect(),
        skipped: ignored
            .iter()
            .filter(|file| {
                looks_like_pack_file(&file.source)
                    && !rom_weaver_core::should_ignore_common_container_file(&file.name)
            })
            .map(|file| file.source.clone())
            .collect(),
    };
    debug!(
        name = %plan.name,
        pack = %plan.pack_name,
        files = plan.files.len(),
        missing = plan.missing_tracks.len(),
        bad = plan.bad_tracks.len(),
        ignored = plan.ignored.len(),
        "planned MSU-1 pack rename"
    );
    Ok(plan)
}

/// Plan the copy and refuse one that would replace a file, unless `force`. A file already at
/// its target counts as copied.
pub(super) fn plan_checked_pack(
    pack: &Msu1Pack,
    target: &Msu1Target,
    force: bool,
) -> Result<Msu1PackPlan> {
    let plan = plan_pack(pack, target)?;
    if target.output.exists() && !target.output.is_dir() {
        return Err(RomWeaverError::Validation(format!(
            "MSU-1 pack output `{}` is a file; pass a folder",
            target.output.display()
        )));
    }
    for ((source, _), path) in pack.materialized_files().zip(plan.target_paths()) {
        if !rom_weaver_core::paths_refer_to_same_file(source, &path) {
            rom_weaver_core::check_output_available(&path, force)?;
        }
    }
    Ok(plan)
}

pub(super) fn msu1_failure(error: RomWeaverError) -> OperationReport {
    OperationReport::failed_with_error(
        OperationFamily::Command,
        Some(MSU1_FORMAT.to_string()),
        "msu1",
        error,
        None,
    )
}

fn apply_output_target(rom: Option<&Path>) -> Result<Msu1Target> {
    let rom = rom.ok_or_else(|| {
        RomWeaverError::Validation("the apply named no ROM file to name the pack after".to_string())
    })?;
    Msu1Target::beside_rom(rom)
}

fn apply_msu1_warning(error: &RomWeaverError) -> String {
    debug!(%error, "apply succeeded but --msu1 failed");
    format!("apply succeeded but --msu1 failed: {error}")
}

/// Plan the copy `patch apply --dry-run --msu1` makes beside `rom`. If the pack cannot
/// go there, return its warning instead.
pub(super) fn plan_apply_msu1_copy(
    pack: &Msu1Pack,
    rom: Option<&Path>,
    force: bool,
) -> std::result::Result<Msu1PackPlan, String> {
    plan_msu1_copy(pack, rom, force).map_err(|error| apply_msu1_warning(&error))
}

/// Like [`plan_apply_msu1_copy`], but returns the error itself.
pub(super) fn plan_msu1_copy(
    pack: &Msu1Pack,
    rom: Option<&Path>,
    force: bool,
) -> Result<Msu1PackPlan> {
    apply_output_target(rom).and_then(|target| plan_checked_pack(pack, &target, force))
}

/// Add `plan` and its warnings to an apply's report details.
fn record_msu1_plan(report: &mut OperationReport, plan: &Msu1PackPlan) {
    let mut details = operation_report_details(report);
    details.insert("msu1".to_string(), json!(plan));
    report.details = Some(Value::Object(details));
    CliApp::append_report_warnings(report, plan.warnings());
}

impl CliApp {
    /// Read the pack `patch apply --msu1` names first, so a bad pack stops the run before the ROM
    /// is written.
    pub(super) fn read_apply_msu1_pack(inputs: &[PathBuf]) -> Result<Option<Msu1Pack>> {
        if inputs.is_empty() {
            return Ok(None);
        }
        read_pack(inputs).map(Some).map_err(|error| match error {
            RomWeaverError::Cancelled => RomWeaverError::Cancelled,
            other => other.with_context("--msu1", None),
        })
    }

    pub(super) fn run_msu1(&self, args: Msu1Command) -> AppRunOutcome {
        let report = read_pack(&args.input)
            .and_then(|pack| {
                let target = Msu1Target::from_args(&args)?;
                let plan = plan_checked_pack(&pack, &target, args.force)?;
                self.write_msu1_pack(&pack, &plan, args.force)
            })
            .unwrap_or_else(msu1_failure);
        self.finish(MSU1_COMMAND, report)
    }

    /// Copy the files `plan` lists and report what it copied.
    fn write_msu1_pack(
        &self,
        pack: &Msu1Pack,
        plan: &Msu1PackPlan,
        force: bool,
    ) -> Result<OperationReport> {
        self.emit_running(
            OperationLabel {
                command: MSU1_COMMAND,
                family: OperationFamily::Command,
                format: Some(MSU1_FORMAT),
            },
            "msu1",
            format!("copying MSU-1 pack `{}` as `{}`", plan.pack_name, plan.name),
            None,
            None,
        );
        let output = Path::new(&plan.output);
        let created_dirs = register_missing_dirs(output);
        let written = fs::create_dir_all(output)
            .io_op(IoOp::CreateDir, output)
            .and_then(|()| copy_pack_files(pack, plan, force))
            .inspect_err(|_| remove_created_empty_dirs(&created_dirs))?;
        for dir in &created_dirs {
            rom_weaver_core::complete_in_progress_output(dir);
        }
        let track_count = plan
            .files
            .iter()
            .filter(|file| file.track.is_some())
            .count();
        let data_note = if plan.has_data_file {
            " and its .msu data file"
        } else {
            ""
        };
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some(MSU1_FORMAT.to_string()),
            "msu1",
            format!(
                "copied MSU-1 pack `{}` as `{}`: {track_count} track(s){data_note}",
                plan.pack_name, plan.name
            ),
            Some(100.0),
            None,
        );
        record_msu1_plan(&mut report, plan);
        Ok(Self::attach_emitted_files_details(report, written, None))
    }

    /// After a successful apply, copy `pack` beside the ROM it wrote: `final_output`, else its
    /// first emitted file. A failed copy keeps the ROM and adds a warning.
    pub(super) fn copy_msu1_pack_beside_output(
        &self,
        mut report: OperationReport,
        pack: Option<Msu1Pack>,
        final_output: Option<&Path>,
        force: bool,
    ) -> OperationReport {
        let Some(pack) = pack.filter(|_| report.status == OperationStatus::Succeeded) else {
            return report;
        };
        let rom = final_output.map(Path::to_path_buf).or_else(|| {
            Self::emitted_file_detail_paths(report.details.as_ref())
                .into_iter()
                .next()
        });
        let copied = apply_output_target(rom.as_deref()).and_then(|target| {
            let plan = plan_checked_pack(&pack, &target, force)?;
            let written = copy_pack_files(&pack, &plan, force)?;
            Ok((plan, written))
        });
        let (plan, written) = match copied {
            Ok(copied) => copied,
            Err(error) => {
                Self::append_report_warnings(&mut report, [apply_msu1_warning(&error)]);
                return report;
            }
        };
        record_msu1_plan(&mut report, &plan);
        let mut paths = Self::emitted_file_detail_paths(report.details.as_ref());
        paths.extend(written);
        Self::attach_emitted_files_details(report, paths, None)
    }

    /// Add the copy `patch apply --dry-run --msu1` would make beside `rom` to its plan.
    pub(super) fn plan_msu1_pack_beside_output(
        mut report: OperationReport,
        pack: Option<Msu1Pack>,
        force: bool,
    ) -> OperationReport {
        let Some(pack) = pack.filter(|_| report.status == OperationStatus::Succeeded) else {
            return report;
        };
        let rom = report
            .details
            .as_ref()
            .and_then(|details| details.get("output"))
            .and_then(Value::as_str)
            .map(PathBuf::from);
        let plan = match plan_apply_msu1_copy(&pack, rom.as_deref(), force) {
            Ok(plan) => plan,
            Err(warning) => {
                Self::append_report_warnings(&mut report, [warning]);
                return report;
            }
        };
        record_msu1_plan(&mut report, &plan);
        let mut details = operation_report_details(&mut report);
        if let Some(Value::Array(writes)) = details.get_mut("writes") {
            writes.extend(
                plan.target_paths()
                    .iter()
                    .map(|path| json!(path.display().to_string())),
            );
        }
        report.details = Some(Value::Object(details));
        report
    }
}

/// Copy an explicit pack beside a staged ROM without replacing any staged file.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn stage_msu1_pack(inputs: &[PathBuf], staged_rom: &Path) -> Result<()> {
    let pack = read_pack(inputs)?;
    let target = Msu1Target::beside_rom(staged_rom)?;
    let plan = plan_checked_pack(&pack, &target, false)?;
    copy_pack_files(&pack, &plan, false)?;
    Ok(())
}

/// Copy each planned file to its new name. A failed or cancelled run removes the new files it
/// made, so no half-renamed pack is left behind.
fn copy_pack_files(pack: &Msu1Pack, plan: &Msu1PackPlan, force: bool) -> Result<Vec<PathBuf>> {
    let token = rom_weaver_core::process_cancellation_token();
    let mut written = Vec::new();
    let mut made: Vec<PathBuf> = Vec::new();
    let result = (|| -> Result<()> {
        let mut replacements = Vec::new();
        for ((source, _), target) in pack.materialized_files().zip(plan.target_paths()) {
            token.check()?;
            if rom_weaver_core::paths_refer_to_same_file(source, &target) {
                written.push(target);
                continue;
            }
            if force && fs::symlink_metadata(&target).is_ok() {
                let staged = rom_weaver_core::StagedOutput::new(&target)?;
                rom_weaver_core::copy_file_naming_paths(source, staged.path())?;
                replacements.push(staged);
            } else {
                copy_to_new_file(source, &target, &token, &mut made)?;
            }
            trace!(from = %source.display(), to = %target.display(), "copied MSU-1 pack file");
            written.push(target);
        }
        token.check()?;
        rom_weaver_core::StagedOutput::commit_all(replacements)
    })();
    if let Err(error) = result {
        for path in &made {
            let _ = fs::remove_file(path);
        }
        return Err(error);
    }
    for path in &made {
        rom_weaver_core::complete_in_progress_output(path);
    }
    Ok(written)
}

/// Copy `source` to a `target` that does not exist yet, recording it in `made` once created.
pub(super) fn copy_to_new_file(
    source: &Path,
    target: &Path,
    token: &rom_weaver_core::CancellationToken,
    made: &mut Vec<PathBuf>,
) -> Result<()> {
    let mut reader = fs::File::open(source).io_op(IoOp::Open, source)?;
    let mut writer = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(target)
        .io_op(IoOp::Create, target)?;
    // A forced second Ctrl-C exits without unwinding; the registry still removes this.
    rom_weaver_core::register_in_progress_output(target);
    made.push(target.to_path_buf());
    rom_weaver_core::copy_cancelable(&mut reader, &mut writer, token).map_err(
        |error| match error {
            RomWeaverError::Io(error) => RomWeaverError::io_path(IoOp::Write, target, error),
            other => other,
        },
    )?;
    Ok(())
}
