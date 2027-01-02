//! `audit`: check a folder of ROMs against the identify data, and rename each match to its dump
//! name.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::identify_command::{
    DiscTitles, IdentifyComponent, IdentifyFileOptions, IdentifyPackRequest, IdentifyPackSources,
};
use super::identify_name_search::is_bad_dump_tag;
use super::playlist::file_name_of;
use super::relocate::{self, FileOp, OpContent};
use super::*;
use rom_weaver_core::{FileNameRule, natural_cmp_ignore_case, should_ignore_common_container_file};

const AUDIT_COMMAND: &str = "audit";

/// What the identify data says about one file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum AuditStatus {
    Matched,
    /// The data lists this exact dump, and marks it as bad.
    BadDump,
    /// Several titles have this checksum.
    Ambiguous,
    Unknown,
}

/// One audited file, or a disc sheet with the track files it names.
#[derive(Debug, Serialize)]
struct AuditFile {
    path: String,
    status: AuditStatus,
    /// The dump name; several when they differ.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    names: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    platform: Option<String>,
    /// The form of the ROM that matched, when it is not the bytes as stored.
    #[serde(skip_serializing_if = "Option::is_none")]
    variant: Option<String>,
    /// The track files checked with this disc sheet.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    tracks: Vec<String>,
    /// Why the file is unknown, or was matched but keeps its name.
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    #[serde(skip)]
    source: AuditSource,
    /// The new name without an extension, for a file that may be renamed.
    #[serde(skip)]
    new_stem: Option<String>,
}

#[derive(Debug, Serialize)]
struct AuditRename {
    from: String,
    to: String,
}

#[derive(Debug, Default, Serialize)]
struct AuditReport {
    folder: String,
    matched: usize,
    bad_dumps: usize,
    ambiguous: usize,
    unknown: usize,
    files: Vec<AuditFile>,
    /// Files that are not ROMs by name, such as text, pictures, and system files.
    skipped: Vec<String>,
    /// Each old and new name; only with `--rename`.
    #[serde(skip_serializing_if = "Option::is_none")]
    renames: Option<Vec<AuditRename>>,
    #[serde(skip)]
    warnings: Vec<String>,
}

/// A file to audit, and for a disc sheet the track files that go with it.
#[derive(Clone, Debug, Default)]
struct AuditSource {
    path: PathBuf,
    tracks: Vec<PathBuf>,
    /// Why a disc sheet's track files are not known.
    sheet_error: Option<String>,
}

/// The files of the folder, sorted into what to audit.
#[derive(Debug, Default)]
struct FolderListing {
    sources: Vec<AuditSource>,
    skipped: Vec<PathBuf>,
    warnings: Vec<String>,
    /// Why a file must keep its name, whatever it matches.
    fixed_names: HashMap<PathBuf, String>,
}

/// The entries of `folder` with what each one is, and a warning for each that cannot be inspected.
fn inspect_folder(folder: &Path, warnings: &mut Vec<String>) -> Vec<(PathBuf, fs::Metadata)> {
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) => {
            let error = RomWeaverError::io_path(IoOp::ReadDir, folder, error);
            warnings.push(format!("skipped a folder: {error}"));
            return Vec::new();
        }
    };
    let mut inspected = Vec::new();
    for entry in entries {
        let path = match entry {
            Ok(entry) => entry.path(),
            Err(error) => {
                let error = RomWeaverError::io_path(IoOp::ReadDir, folder, error);
                warnings.push(format!("skipped a file: {error}"));
                continue;
            }
        };
        match fs::metadata(&path) {
            Ok(metadata) => inspected.push((path, metadata)),
            Err(error) => {
                let error = RomWeaverError::io_path(IoOp::Inspect, &path, error);
                warnings.push(format!("skipped a file: {error}"));
            }
        }
    }
    inspected
}

/// Every regular file under `folder`, and warnings for what cannot be read. A linked folder is not
/// followed, since it can lead back here.
fn walk_folder(folder: &Path, recursive: bool) -> (Vec<PathBuf>, Vec<String>) {
    let mut files = Vec::new();
    let mut warnings = Vec::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for (path, metadata) in inspect_folder(&folder, &mut warnings) {
            if metadata.is_file() {
                files.push(path);
            } else if recursive && metadata.is_dir() && !relocate::is_symlink(&path) {
                folders.push(path);
            }
        }
    }
    files.sort_by(|left, right| {
        natural_cmp_ignore_case(&left.to_string_lossy(), &right.to_string_lossy())
            .then_with(|| left.cmp(right))
    });
    (files, warnings)
}

/// The track files a disc sheet names, or why they cannot be read.
fn sheet_tracks(sheet: &Path) -> std::result::Result<Vec<PathBuf>, String> {
    let folder = weave_apply::parent_dir(sheet);
    let refs = enumerate_disc_sheet_refs(sheet).map_err(|error| error.to_string())?;
    Ok(refs
        .referenced_files
        .iter()
        .map(|reference| folder.join(reference.replace('\\', "/")))
        .collect())
}

fn is_sbi(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("sbi"))
}

/// Whether `name` is a part of a set whose other files find it by name, going by its own name and
/// the lower-case names beside it. Renaming one file would break the set.
fn is_part_of_a_set(name: &str, beside: &HashSet<String>) -> bool {
    let name = name.to_lowercase();
    let stem = playlist::stem_of(&name);
    let extension = name[stem.len()..].trim_start_matches('.');
    let is_number = |text: &str| !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit());
    let is_numbered_part = is_number(extension)
        || stem
            .rsplit_once(".part")
            .is_some_and(|(_, number)| is_number(number));
    is_numbered_part
        || ["ccd", "mds", "wbf1", "z01", "r00"]
            .iter()
            .any(|partner| beside.contains(&format!("{stem}.{partner}")))
}

impl FolderListing {
    fn read(folder: &Path, recursive: bool) -> Self {
        let (files, warnings) = walk_folder(folder, recursive);
        let mut listing = Self {
            warnings,
            ..Self::default()
        };
        let mut candidates = Vec::new();
        for file in files {
            // The folder's own path MUST NOT decide what is skipped inside it.
            let relative = file.strip_prefix(folder).unwrap_or(&file);
            if should_ignore_common_container_file(&relative.to_string_lossy()) {
                listing.skipped.push(file);
            } else {
                candidates.push(file);
            }
        }
        listing.fix_names(&candidates);
        listing.group_discs(candidates);
        listing
    }

    /// Note the files that links and set parts need to keep their names.
    fn fix_names(&mut self, files: &[PathBuf]) {
        let mut folders: HashMap<PathBuf, HashSet<String>> = HashMap::new();
        for file in files {
            folders
                .entry(weave_apply::parent_dir(file))
                .or_default()
                .insert(file_name_of(file).to_lowercase());
        }
        let linked: HashSet<PathBuf> = files
            .iter()
            .filter(|file| relocate::is_symlink(file))
            .filter_map(|file| fs::canonicalize(file).ok())
            .collect();
        for file in files {
            let reason = if relocate::is_symlink(file) {
                "it is a link"
            } else if !linked.is_empty()
                && fs::canonicalize(file).is_ok_and(|path| linked.contains(&path))
            {
                "a link in this folder points to it"
            } else if folders
                .get(&weave_apply::parent_dir(file))
                .is_some_and(|beside| is_part_of_a_set(&file_name_of(file), beside))
            {
                "it is one file of a set that must be renamed together"
            } else {
                continue;
            };
            self.fixed_names.insert(file.clone(), reason.to_string());
        }
    }

    /// Put each disc sheet's track files with it, so they are checked and renamed together.
    fn group_discs(&mut self, files: Vec<PathBuf>) {
        // Each track file, and the sheet that names it.
        let mut owners: HashMap<PathBuf, PathBuf> = HashMap::new();
        let mut unread_sheet_folders = HashSet::new();
        let mut discs = HashMap::new();
        for sheet in files
            .iter()
            .filter(|file| detect_disc_sheet(file).is_some())
        {
            let tracks = sheet_tracks(sheet);
            match &tracks {
                Ok(tracks) => self.claim_tracks(sheet, tracks, &mut owners),
                Err(error) => {
                    self.warnings.push(format!(
                        "could not read the disc sheet `{}`: {error}",
                        sheet.display()
                    ));
                    unread_sheet_folders.insert(weave_apply::parent_dir(sheet));
                }
            }
            discs.insert(sheet.clone(), tracks);
        }
        let shared_stems: HashSet<PathBuf> = files
            .iter()
            .filter(|file| !is_sbi(file))
            .map(|file| file.with_extension(""))
            .collect();
        for file in files {
            // An `.sbi` goes with the file that shares its name, which renames it.
            let is_companion = is_sbi(&file) && shared_stems.contains(&file.with_extension(""));
            let is_track = !owners.is_empty()
                && fs::canonicalize(&file).is_ok_and(|path| owners.contains_key(&path));
            if is_companion || (is_track && !discs.contains_key(&file)) {
                trace!(file = %file.display(), "audited with its disc");
                continue;
            }
            if unread_sheet_folders.contains(&weave_apply::parent_dir(&file)) {
                self.fixed_names.entry(file.clone()).or_insert_with(|| {
                    "a disc sheet in its folder that cannot be read may name it".to_string()
                });
            }
            let (tracks, sheet_error) = match discs.remove(&file) {
                Some(Ok(tracks)) => (tracks, None),
                Some(Err(error)) => (Vec::new(), Some(error)),
                None => (Vec::new(), None),
            };
            self.sources.push(AuditSource {
                path: file,
                tracks,
                sheet_error,
            });
        }
    }

    /// Record `sheet` as the owner of `tracks`. When two sheets name one track, both keep their names.
    fn claim_tracks(
        &mut self,
        sheet: &Path,
        tracks: &[PathBuf],
        owners: &mut HashMap<PathBuf, PathBuf>,
    ) {
        for track in tracks {
            let key = fs::canonicalize(track).unwrap_or_else(|_| track.clone());
            if let Some(other) = owners.insert(key, sheet.to_path_buf()) {
                let reason = "two disc sheets name the same track file".to_string();
                self.fixed_names.insert(other, reason.clone());
                self.fixed_names.insert(sheet.to_path_buf(), reason);
            }
        }
    }
}

/// Whether the data marks this dump as bad: in its tags, or in brackets in its name, where the
/// Libretro records keep them.
fn is_bad_dump(found: &IdentifyTitleMatch) -> bool {
    found.dump_tags.iter().any(|tag| is_bad_dump_tag(tag))
        || found
            .name
            .split('[')
            .skip(1)
            .filter_map(|group| group.split_once(']'))
            .any(|(tag, _)| is_bad_dump_tag(tag))
}

/// The verdict `matches` give, as status, distinct names, platform, and matched form.
fn verdict(
    matches: &[IdentifyTitleMatch],
) -> (AuditStatus, Vec<String>, Option<String>, Option<String>) {
    let names: BTreeSet<&str> = matches.iter().map(|found| found.name.as_str()).collect();
    let names: Vec<String> = names.into_iter().map(str::to_string).collect();
    let status = match names.len() {
        0 => AuditStatus::Unknown,
        1 if matches.iter().any(is_bad_dump) => AuditStatus::BadDump,
        1 => AuditStatus::Matched,
        _ => AuditStatus::Ambiguous,
    };
    let first = matches.first().filter(|_| names.len() == 1);
    (
        status,
        names,
        first.map(|found| found.platform.clone()),
        first
            .map(|found| found.variant.clone())
            .filter(|variant| !matches!(variant.as_str(), "raw" | "disc-tracks")),
    )
}

/// The name of the database's own file for one file of several, such as `Game (Track 2)`. Without
/// it, every track of a disc would take the disc's name.
fn lone_track_stem(path: &Path, result: &IdentifyResult) -> Option<String> {
    let size = result.components.first()?.size;
    // An archive or a CHD holds the track, so it is not the track file.
    if fs::metadata(path).ok()?.len() != size {
        return None;
    }
    let crc32 = result.checksums.get("crc32")?;
    let file_name = result
        .matches
        .iter()
        .find_map(|found| {
            // A record with no sheet may hold two forms of one cartridge, not two tracks.
            let is_disc = found
                .expected_components
                .iter()
                .any(IdentifyComponent::is_disc_sheet);
            // The built-in data marks a track by its scope, and may list only one of them.
            found.expected_components.iter().find(|component| {
                (is_disc || component.hash_scope.as_deref() == Some("track_file"))
                    && component.size == size
                    && component.crc32.as_ref() == Some(crc32)
            })
        })?
        .filename
        .as_deref()?;
    Some(playlist::stem_of(file_name).to_string())
}

/// The extension a renamed file keeps, with its dot. `.xiso.iso` and `.tar.gz` are one extension.
fn kept_extension(file_name: &str) -> &str {
    let stem = playlist::stem_of(file_name);
    let inner = playlist::stem_of(stem);
    let inner_extension = stem[inner.len()..].to_ascii_lowercase();
    if matches!(inner_extension.as_str(), ".tar" | ".xiso") {
        &file_name[inner.len()..]
    } else {
        &file_name[stem.len()..]
    }
}

/// The files `file` becomes under its dump name, or why it must keep its name. Empty when it has
/// that name already.
fn rename_ops(file: &AuditFile, stem: &str) -> std::result::Result<Vec<FileOp>, String> {
    let source = &file.source.path;
    let kept = playlist::checked_game_name(stem, FileNameRule::default());
    if kept.as_deref() != Some(stem) {
        return Err(format!("`{stem}` cannot name a file here"));
    }
    if file
        .source
        .tracks
        .iter()
        .any(|track| relocate::is_symlink(track))
    {
        return Err("one of its track files is a link".to_string());
    }
    let folder = weave_apply::parent_dir(source);
    let name = file_name_of(source);
    let files = playlist::disc_files(source, Some(stem)).map_err(|error| error.to_string())?;
    let companions: Vec<(PathBuf, PathBuf)> = files
        .companions
        .into_iter()
        .map(|(path, name)| (path, folder.join(name)))
        .collect();
    let target = folder.join(format!("{stem}{}", kept_extension(&name)));
    let is_named = std::iter::once((source, &target))
        .chain(companions.iter().map(|(from, to)| (from, to)))
        .all(|(from, to)| playlist::is_same_path(from, to));
    if is_named {
        return Ok(Vec::new());
    }
    let content = match files.sheet {
        Some(text) if fs::read(source).is_ok_and(|bytes| bytes != text.as_bytes()) => {
            OpContent::Text(text)
        }
        _ => OpContent::Source,
    };
    let mut ops = vec![FileOp {
        source: Some(source.clone()),
        target,
        content,
        replaces: false,
    }];
    ops.extend(companions.into_iter().map(|(source, target)| FileOp {
        source: Some(source),
        target,
        content: OpContent::Source,
        replaces: false,
    }));
    match ops
        .iter()
        .map(|op| file_name_of(&op.target))
        .find(|name| name.len() > relocate::MAX_NAME_BYTES)
    {
        Some(name) => Err(format!("`{name}` is too long for a file name")),
        None => Ok(ops),
    }
}

/// Every new name that two files would share or that another file already has, in one error, so a
/// large folder needs one run to find them all. [`relocate::check`] still refuses each of them.
fn check_new_names_are_free(ops: &[FileOp]) -> Result<()> {
    let mut takers: HashMap<String, Vec<&FileOp>> = HashMap::new();
    let mut moved = HashSet::new();
    for op in ops {
        takers
            .entry(relocate::folded_key(&op.target)?)
            .or_default()
            .push(op);
        if let Some(source) = &op.source {
            moved.insert(playlist::absolute_normalized(source)?);
        }
    }
    let mut problems = Vec::new();
    for op in ops {
        let sharing = &takers[&relocate::folded_key(&op.target)?];
        if sharing.len() > 1 {
            if std::ptr::eq(sharing[0], op) {
                let sources = sharing
                    .iter()
                    .filter_map(|op| op.source.as_deref())
                    .map(|source| format!("`{}`", source.display()))
                    .collect::<Vec<_>>()
                    .join(" and ");
                problems.push(format!(
                    "{sources} would both be `{}`",
                    file_name_of(&op.target)
                ));
            }
            continue;
        }
        let is_taken = fs::symlink_metadata(&op.target).is_ok()
            && !moved.contains(&playlist::absolute_normalized(&op.target)?)
            // On a case-insensitive filesystem, a case-only rename finds the file itself.
            && !op.source.as_deref().is_some_and(|source| {
                rom_weaver_core::paths_refer_to_same_file(source, &op.target)
                    && relocate::folded_key(source).ok() == relocate::folded_key(&op.target).ok()
            });
        if is_taken {
            problems.push(format!("`{}` already exists", op.target.display()));
        }
    }
    if problems.is_empty() {
        return Ok(());
    }
    Err(RomWeaverError::Validation(format!(
        "nothing was renamed, because {} new name(s) are taken: {}. Move or delete the extra files, then run again",
        problems.len(),
        problems.join("; ")
    )))
}

/// The rename of every matched file, checked before anything changes. A file that cannot take its
/// dump name keeps its name, with a note and a warning.
fn plan_renames(
    report: &mut AuditReport,
    fixed_names: &HashMap<PathBuf, String>,
) -> Result<Vec<FileOp>> {
    let mut ops = Vec::new();
    for file in &mut report.files {
        let Some(stem) = file.new_stem.take() else {
            continue;
        };
        let planned = rename_ops(file, &stem).and_then(|ops| {
            match std::iter::once(&file.source.path)
                .chain(&file.source.tracks)
                .find_map(|path| fixed_names.get(path))
            {
                Some(reason) if !ops.is_empty() => Err(reason.clone()),
                _ => Ok(ops),
            }
        });
        match planned {
            Ok(planned) => ops.extend(planned),
            Err(reason) => {
                report
                    .warnings
                    .push(format!("`{}` was not renamed: {reason}", file.path));
                file.note = Some(format!("not renamed: {reason}"));
            }
        }
    }
    check_new_names_are_free(&ops)?;
    relocate::check_renames_in_place(&mut ops)?;
    debug!(files = ops.len(), "planned audit renames");
    Ok(ops)
}

impl AuditReport {
    fn push(&mut self, file: AuditFile) {
        let count = match file.status {
            AuditStatus::Matched => &mut self.matched,
            AuditStatus::BadDump => &mut self.bad_dumps,
            AuditStatus::Ambiguous => &mut self.ambiguous,
            AuditStatus::Unknown => &mut self.unknown,
        };
        *count += 1;
        self.files.push(file);
    }

    fn warn_once(&mut self, warning: String) {
        if !self.warnings.contains(&warning) {
            self.warnings.push(warning);
        }
    }

    fn summary(&self) -> String {
        let mut summary = format!(
            "audited {}: {} matched, {} bad dump(s), {} ambiguous, {} unknown",
            self.files.len(),
            self.matched,
            self.bad_dumps,
            self.ambiguous,
            self.unknown
        );
        if !self.skipped.is_empty() {
            summary.push_str(&format!("; skipped {}", self.skipped.len()));
        }
        summary
    }

    fn set_renames(&mut self, ops: &[FileOp]) -> usize {
        let renames: Vec<AuditRename> = ops
            .iter()
            .filter_map(|op| {
                let source = op.source.as_deref()?;
                (!playlist::is_same_path(source, &op.target)).then(|| AuditRename {
                    from: source.display().to_string(),
                    to: op.target.display().to_string(),
                })
            })
            .collect();
        self.renames.insert(renames).len()
    }
}

fn audit_failure(error: RomWeaverError) -> OperationReport {
    OperationReport::failed_with_error(OperationFamily::Command, None, AUDIT_COMMAND, error, None)
}

/// The failure of a run that finished its checks, which the report still carries.
fn failure_after_audit(error: RomWeaverError, audit: &AuditReport) -> Box<OperationReport> {
    let mut report = audit_failure(error);
    report.details = Some(json!({ "audit": audit }));
    CliApp::append_report_warnings(&mut report, audit.warnings.clone());
    Box::new(report)
}

impl CliApp {
    pub(super) fn run_audit(&self, args: AuditCommand) -> AppRunOutcome {
        let report = self
            .audit_folder(&args)
            .and_then(|(audit, ops)| self.finish_audit(&args, audit, &ops))
            .unwrap_or_else(|report| *report);
        self.finish(AUDIT_COMMAND, report)
    }

    /// Without `--rename` an audit only reads, so its plan checks the folder and stops. With it,
    /// the plan needs the matches, so it runs the audit.
    pub(super) fn plan_audit_dry_run(&self, args: &AuditCommand) -> AppRunOutcome {
        if let Err(report) = self.check_audit_folder(&args.input) {
            return self.finish(AUDIT_COMMAND, *report);
        }
        if !args.rename {
            return self.read_only_dry_run(AUDIT_COMMAND);
        }
        match self.audit_folder(args) {
            Ok((mut audit, ops)) => {
                let count = audit.set_renames(&ops);
                self.plan_report(
                    AUDIT_COMMAND,
                    OperationFamily::Command,
                    &format!(
                        "dry run: would rename {count} file(s); nothing written; {}",
                        audit.summary()
                    ),
                    dry_run::PlanReportOptions {
                        writes: ops
                            .iter()
                            .map(|op| op.target.display().to_string())
                            .collect(),
                        warnings: std::mem::take(&mut audit.warnings),
                        command_details: Some((AUDIT_COMMAND, json!(audit))),
                        ..dry_run::PlanReportOptions::default()
                    },
                )
            }
            Err(report) => self.finish(AUDIT_COMMAND, *report),
        }
    }

    fn check_audit_folder(&self, folder: &Path) -> std::result::Result<(), Box<OperationReport>> {
        if let Some(report) =
            self.require_readable_path(AUDIT_COMMAND, OperationFamily::Command, None, folder, None)
        {
            return Err(Box::new(report));
        }
        if folder.is_dir() {
            return Ok(());
        }
        Err(Box::new(audit_failure(RomWeaverError::Validation(
            format!(
                "`{}` is not a folder; use `identify` for one file",
                folder.display()
            ),
        ))))
    }

    /// Identify every file, and with `--rename` plan the new names.
    fn audit_folder(
        &self,
        args: &AuditCommand,
    ) -> std::result::Result<(AuditReport, Vec<FileOp>), Box<OperationReport>> {
        let failed = |error| Box::new(audit_failure(error));
        self.check_audit_folder(&args.input)?;
        let packs = IdentifyPackSources::open(IdentifyPackRequest {
            database: args.database.clone(),
            system: args.system.clone(),
            database_dir: args.database_dir.clone(),
            hack_links: None,
            exhaustive_database_search: false,
        })?;
        packs.require_installed_pack().map_err(failed)?;
        packs.load_database_packs().map_err(failed)?;
        let listing = FolderListing::read(&args.input, args.recursive);
        debug!(
            folder = %args.input.display(),
            files = listing.sources.len(),
            skipped = listing.skipped.len(),
            "auditing folder"
        );
        let mut audit = AuditReport {
            folder: args.input.display().to_string(),
            skipped: listing
                .skipped
                .iter()
                .map(|path| path.display().to_string())
                .collect(),
            warnings: listing.warnings,
            ..AuditReport::default()
        };
        // A question about one archive would stop a run over a whole folder.
        let checker = Self::new_with_dry_run(
            Arc::clone(&self.reporter),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            self.emit_progress_events,
            false,
            self.assume_yes,
            self.dry_run,
        );
        let total = listing.sources.len();
        for (index, source) in listing.sources.into_iter().enumerate() {
            self.emit_running(
                OperationLabel {
                    command: AUDIT_COMMAND,
                    family: OperationFamily::Command,
                    format: None,
                },
                "identify",
                format!(
                    "checking {} of {total}: {}",
                    index + 1,
                    file_name_of(&source.path)
                ),
                Some(index as f32 * 100.0 / total as f32),
                None,
            );
            let file = checker.audit_source(source, &packs, args.threads, &mut audit);
            process_cancellation_token().check().map_err(failed)?;
            audit.push(file);
        }
        let warnings = std::mem::take(
            &mut *checker
                .extraction_warnings
                .lock()
                .unwrap_or_else(|error| error.into_inner()),
        );
        for warning in warnings {
            audit.warn_once(warning);
        }
        if !args.rename {
            return Ok((audit, Vec::new()));
        }
        match plan_renames(&mut audit, &listing.fixed_names) {
            Ok(ops) => Ok((audit, ops)),
            Err(error) => Err(failure_after_audit(error, &audit)),
        }
    }

    fn audit_source(
        &self,
        source: AuditSource,
        packs: &IdentifyPackSources,
        threads: ThreadBudget,
        audit: &mut AuditReport,
    ) -> AuditFile {
        let mut file = AuditFile {
            path: source.path.display().to_string(),
            status: AuditStatus::Unknown,
            names: Vec::new(),
            platform: None,
            variant: None,
            tracks: source
                .tracks
                .iter()
                .map(|track| track.display().to_string())
                .collect(),
            note: None,
            source,
            new_stem: None,
        };
        // A file that cannot be read is reported as unknown. Its note gives the reason.
        if let Some(problem) = std::iter::once(&file.source.path)
            .chain(&file.source.tracks)
            .find_map(|path| {
                fs::File::open(path)
                    .map_err(|error| RomWeaverError::io_path(IoOp::Open, path, error))
                    .err()
            })
        {
            audit.warn_once(format!("could not check `{}`: {problem}", file.path));
            file.note = Some(problem.to_string());
            return file;
        }
        if detect_disc_sheet(&file.source.path).is_some() {
            self.audit_disc(&mut file, packs, threads, audit);
        } else {
            self.audit_file(&mut file, packs, threads, audit);
        }
        trace!(path = %file.path, status = ?file.status, names = ?file.names, "audited file");
        file
    }

    /// Fill in a disc sheet's verdict from its track files.
    fn audit_disc(
        &self,
        file: &mut AuditFile,
        packs: &IdentifyPackSources,
        threads: ThreadBudget,
        audit: &mut AuditReport,
    ) {
        if let Some(error) = &file.source.sheet_error {
            file.note = Some(format!("could not read the disc sheet: {error}"));
            return;
        }
        if file.source.tracks.is_empty() {
            file.note = Some("the disc sheet names no track files".to_string());
            return;
        }
        match self.identify_disc_tracks(&file.source.tracks, packs, threads) {
            Ok(titles) => Self::apply_disc_titles(file, titles, audit),
            Err(report) => file.note = Some(report.label),
        }
    }

    fn apply_disc_titles(file: &mut AuditFile, titles: DiscTitles, audit: &mut AuditReport) {
        if let Some(hint) = titles.hint {
            file.note = Some(hint.clone());
            audit.warn_once(hint);
        }
        if let Some(found) = titles.incomplete.first() {
            file.note = Some(format!(
                "some tracks match `{}`, but not all the tracks the data lists for it",
                found.name
            ));
        }
        (file.status, file.names, file.platform, file.variant) = verdict(&titles.complete);
        if file.status == AuditStatus::Matched {
            file.new_stem = file.names.first().cloned();
        }
    }

    /// Fill in the verdict of a file that `identify` can hash by itself.
    fn audit_file(
        &self,
        file: &mut AuditFile,
        packs: &IdentifyPackSources,
        threads: ThreadBudget,
        audit: &mut AuditReport,
    ) {
        let mut report = self.identify_file(
            file.source.path.clone(),
            packs,
            IdentifyFileOptions {
                selection: ArchiveSelectionArgs::default(),
                no_trim_fix: false,
                threads,
            },
        );
        let result = report
            .details
            .as_mut()
            .and_then(|details| details.get_mut("identify"))
            .map(Value::take)
            .and_then(|identify| serde_json::from_value::<IdentifyResult>(identify).ok());
        let Some(result) = result else {
            // Identify needs one payload, and a packed disc has a sheet and its tracks.
            if report.error_code.as_deref()
                != Some(rom_weaver_core::ERROR_CODE_EXTRACT_AMBIGUOUS_ENTRIES)
            {
                file.note = Some(report.label);
                return;
            }
            match self.identify_packed_disc(&file.source.path, packs, threads) {
                Ok(Some(titles)) => Self::apply_disc_titles(file, titles, audit),
                Ok(None) => {
                    file.note = Some("it holds more than one ROM".to_string());
                }
                Err(error) => file.note = Some(error.to_string()),
            }
            return;
        };
        if let Some(hint) = &result.hint {
            file.note = Some(report.label);
            audit.warn_once(hint.clone());
        }
        // The dump with these exact bytes is the file's own; another form of it, such as one
        // without its copier header, only counts when there is none.
        let raw: Vec<IdentifyTitleMatch> = result
            .matches
            .iter()
            .filter(|found| found.variant == "raw")
            .cloned()
            .collect();
        (file.status, file.names, file.platform, file.variant) = verdict(if raw.is_empty() {
            &result.matches
        } else {
            &raw
        });
        if file.status == AuditStatus::Matched {
            file.new_stem =
                lone_track_stem(&file.source.path, &result).or_else(|| file.names.first().cloned());
        }
    }

    /// The titles of the one disc that a CHD or an archive holds; `None` when it holds anything
    /// else. The disc is unpacked to a temporary folder, one file for each track.
    fn identify_packed_disc(
        &self,
        source: &Path,
        packs: &IdentifyPackSources,
        threads: ThreadBudget,
    ) -> Result<Option<DiscTitles>> {
        let context = self.context(threads);
        let Some(handler) = self.containers.probe_for_extract(source) else {
            return Ok(None);
        };
        let entries = handler.list_entries(
            &ContainerProbeRequest {
                source: source.to_path_buf(),
                split_bin: true,
                parent: None,
            },
            &context,
        )?;
        let has_sheet = entries
            .iter()
            .any(|entry| Self::is_disc_sheet_file_name(entry));
        if !has_sheet {
            return Ok(None);
        }
        let folder = context.temp_paths().next_path("audit-disc", None);
        fs::create_dir_all(&folder).io_op(IoOp::CreateDir, &folder)?;
        debug!(source = %source.display(), folder = %folder.display(), "unpacking a disc to audit");
        self.extract_container(
            handler.as_ref(),
            &ContainerExtractRequest {
                source: source.to_path_buf(),
                selections: Vec::new(),
                kind_filter: ArchiveEntryKindFilter::default(),
                out_dir: folder.clone(),
                split_bin: true,
                ignore_common_files: true,
                overwrite: true,
                parent: None,
                containing_archive: None,
            },
            &context,
        )?;
        let listing = FolderListing::read(&folder, true);
        // An unreadable sheet leaves its tracks listed as ROMs of their own.
        if let Some(error) = listing
            .sources
            .iter()
            .find_map(|source| source.sheet_error.as_ref())
        {
            return Err(RomWeaverError::Validation(format!(
                "could not read the disc sheet: {error}"
            )));
        }
        match listing.sources.as_slice() {
            [disc] if !disc.tracks.is_empty() => self
                .identify_disc_tracks(&disc.tracks, packs, threads)
                .map(Some)
                .map_err(|report| RomWeaverError::Validation(report.label)),
            _ => Ok(None),
        }
    }

    /// Rename the files, and report the audit.
    fn finish_audit(
        &self,
        args: &AuditCommand,
        mut audit: AuditReport,
        ops: &[FileOp],
    ) -> std::result::Result<OperationReport, Box<OperationReport>> {
        let mut label = audit.summary();
        let mut written = Vec::new();
        if args.rename {
            if !ops.is_empty() {
                let warnings = relocate::apply(
                    ops,
                    TransferMode::Move,
                    &|_, _| Ok(()),
                    &relocate::NATIVE_FILE_CALLS,
                )
                .map_err(|error| failure_after_audit(error, &audit))?;
                audit.warnings.extend(warnings);
            }
            let count = audit.set_renames(ops);
            label.push_str(&format!("; renamed {count} file(s)"));
            written.extend(ops.iter().map(|op| op.target.clone()));
        }
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            None,
            AUDIT_COMMAND,
            label,
            Some(100.0),
            None,
        );
        report.details = Some(json!({ "audit": audit }));
        Self::append_report_warnings(&mut report, std::mem::take(&mut audit.warnings));
        Ok(if written.is_empty() {
            report
        } else {
            Self::attach_emitted_files_details(report, written, None)
        })
    }
}
