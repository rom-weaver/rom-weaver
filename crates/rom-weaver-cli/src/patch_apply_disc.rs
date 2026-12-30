//! Disc-aware support for `patch apply`.
//!
//! Resolves tracks from a `.cue`/`.gdi` and reassembles patched tracks with the
//! untouched tracks and sheets. Reports unreferenced data files beside the sheet.

mod staging;
pub(crate) use staging::rewrite_sheet;

use super::patch_filename_checksum::parse_filename_requirements;
use super::*;

/// One data file referenced by a disc sheet.
struct DiscFile {
    /// The name exactly as written in the source sheet (also used by --target).
    name: String,
    /// A collision-free, single-component name for staged/output files.
    output_name: String,
    /// Absolute path to the file next to the sheet.
    path: PathBuf,
}

/// A disc resolved from a sheet input for patching.
pub(super) struct DiscContext {
    /// Sheets to copy into the staged disc with rebased references: the `.cue` and, for a
    /// GD-ROM `.cue` with a sibling `.gdi`, that `.gdi` too.
    sheet_paths: Vec<PathBuf>,
    /// Every referenced data file (union across sheets), in declaration order.
    files: Vec<DiscFile>,
    /// The single track selected by `--target` (or the only track).
    pub target_file: PathBuf,
    /// The target track's name exactly as written in the source sheet.
    pub target_name: String,
    /// Non-fatal notes (e.g. ignored unreferenced files) to surface in the
    /// report label.
    pub warnings: Vec<String>,
    /// Set when the target track is rebuilt as raw MODE1/2352.
    rebuilds_target_raw: bool,
}

impl DiscContext {
    /// The sheet the run was given, which stands for the disc when it is compressed. Its directory
    /// holds every untouched track, so the create handler reads them where they sit and only the
    /// patched track is redirected by an input override.
    pub(super) fn sheet_path(&self) -> &Path {
        &self.sheet_paths[0]
    }

    /// Output name of the target track when staged sheets must declare it raw MODE1/2352.
    fn raw_target_output_name(&self) -> Option<&str> {
        self.rebuilds_target_raw
            .then(|| self.files.iter().find(|file| file.path == self.target_file))
            .flatten()
            .map(|file| file.output_name.as_str())
    }

    /// Whether a source sheet declares the target track as other than raw MODE1/2352.
    pub(super) fn declares_non_raw_target(&self) -> Result<bool> {
        for sheet in &self.sheet_paths {
            if staging::declares_non_raw_target(sheet, &self.target_name)? {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

/// Default cap for buffering a single freshly produced disc track in memory
/// instead of a temp file during compression.
const DISC_TRACK_IN_MEMORY_LIMIT_BYTES: u64 = 256 * 1024 * 1024;

/// Effective in-memory cap for a single patched/rebuilt disc track. Defaults to
/// [`DISC_TRACK_IN_MEMORY_LIMIT_BYTES`]; override via
/// `ROM_WEAVER_DISC_TRACK_IN_MEMORY_LIMIT` in bytes. A value of `0` selects the
/// on-disk path. The cap applies to one track, not the full disc.
fn disc_track_in_memory_limit_bytes() -> u64 {
    // The shared helper logs malformed values; `0` selects the on-disk path.
    env_u64(
        "ROM_WEAVER_DISC_TRACK_IN_MEMORY_LIMIT",
        DISC_TRACK_IN_MEMORY_LIMIT_BYTES,
    )
}

/// Directory holding the disc sheet's tracks. `Path::parent` returns `Some("")`
/// (not `None`) for a bare filename, so a plain `unwrap_or(".")` never fires and
/// `read_dir("")` fails ENOENT - breaking "cd into the disc folder, pass
/// game.cue". Normalize an empty parent to `.`.
fn sheet_directory(input: &Path) -> &Path {
    match input.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent,
        _ => Path::new("."),
    }
}

/// A read-only view of a file that starts `start` bytes in.
struct OffsetFile {
    file: fs::File,
    start: u64,
}

impl std::io::Read for OffsetFile {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        self.file.read(buf)
    }
}

impl std::io::Seek for OffsetFile {
    fn seek(&mut self, pos: std::io::SeekFrom) -> std::io::Result<u64> {
        let absolute = match pos {
            std::io::SeekFrom::Start(offset) => {
                std::io::SeekFrom::Start(self.start.saturating_add(offset))
            }
            other => other,
        };
        let position = self.file.seek(absolute)?;
        position.checked_sub(self.start).ok_or_else(|| {
            std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "seek before the start of the offset track",
            )
        })
    }
}

/// Whether `path` holds a GD-ROM ISO9660 filesystem starting `offset` bytes in.
fn track_has_iso_at_offset(path: &Path, offset: u64) -> bool {
    let Ok(file) = fs::File::open(path) else {
        return false;
    };
    crate::gdrom::GdRomFs::open(
        std::io::BufReader::new(OffsetFile {
            file,
            start: offset,
        }),
        crate::gdrom::GD_HIGH_DENSITY_START_LBA,
    )
    .is_ok()
}

/// Returns each `.gdi` offset declared for `name`, paired with its sheet.
/// Non-`.gdi` sheets are skipped.
fn gdi_file_offsets(sheet_paths: &[PathBuf], name: &str) -> Result<Vec<(PathBuf, u64)>> {
    let mut offsets = Vec::new();
    for sheet in sheet_paths {
        if detect_disc_sheet(sheet) != Some(DiscSheetKind::Gdi) {
            continue;
        }
        for (line_name, offset) in rom_weaver_core::enumerate_gdi_file_offsets(sheet)? {
            if line_name.eq_ignore_ascii_case(name) {
                offsets.push((sheet.clone(), offset));
            }
        }
    }
    Ok(offsets)
}

fn discover_disc_refs(input: &Path, kind: DiscSheetKind) -> Result<(Vec<PathBuf>, Vec<String>)> {
    let mut sheet_paths = vec![input.to_path_buf()];
    let mut referenced_names = enumerate_disc_sheet_refs(input)?.referenced_files;
    // A `.cue` with a sibling `.gdi` is a GD-ROM whose tracks are the union
    // of both sheets; the CHD create path reads both, so stage both.
    if kind == DiscSheetKind::Cue
        && let Some(gdi) = sibling_gdi_path(input)
    {
        for name in enumerate_disc_sheet_refs(&gdi)?.referenced_files {
            if !referenced_names
                .iter()
                .any(|existing| existing.eq_ignore_ascii_case(&name))
            {
                referenced_names.push(name);
            }
        }
        sheet_paths.push(gdi);
    }
    Ok((sheet_paths, referenced_names))
}

fn discover_disc_files(input: &Path, kind: DiscSheetKind) -> Result<(Vec<PathBuf>, Vec<DiscFile>)> {
    let (sheet_paths, referenced_names) = discover_disc_refs(input, kind)?;
    let sheet_dir = sheet_directory(input);
    let output_names = staging::output_names(&sheet_paths, &referenced_names);
    let files = referenced_names
        .into_iter()
        .zip(output_names)
        .map(|(name, output_name)| {
            let path = sheet_dir.join(&name);
            if !path.is_file() {
                return Err(RomWeaverError::Validation(format!(
                    "disc sheet `{}` references `{name}`, which was not found next to it",
                    input.display()
                )));
            }
            Ok(DiscFile {
                name,
                output_name,
                path,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok((sheet_paths, files))
}

/// Every file a `.cue`/`.gdi` input stands for, so no output replaces one: the sheet, the sheet of
/// the other kind beside it, and the files both name. `None` when `input` is not a sheet file.
///
/// A neighbor that cannot be parsed names no files; a run that reads it reports the error itself.
pub(super) fn disc_source_paths(input: &Path) -> Result<Option<Vec<PathBuf>>> {
    let Some(kind) = detect_disc_sheet(input).filter(|_| input.is_file()) else {
        return Ok(None);
    };
    let neighbor = input.with_extension(match kind {
        DiscSheetKind::Cue => "gdi",
        DiscSheetKind::Gdi => "cue",
    });
    let neighbor = Some(neighbor).filter(|path| path.is_file());
    let mut sources = sheet_and_named_files(input)?;
    if let Some(neighbor) = neighbor {
        match sheet_and_named_files(&neighbor) {
            Ok(files) => sources.extend(files),
            Err(error) => {
                trace!(sheet = %neighbor.display(), %error, "neighbor sheet names no files");
                sources.push(neighbor);
            }
        }
    }
    trace!(input = %input.display(), sources = sources.len(), "enumerated disc source paths");
    Ok(Some(sources))
}

/// A name with `\` is kept both as written and as a folder path, since either can be the file.
fn sheet_and_named_files(sheet: &Path) -> Result<Vec<PathBuf>> {
    let mut files = vec![sheet.to_path_buf()];
    for name in rom_weaver_core::enumerate_disc_sheet_file_names(sheet)? {
        if name.contains('\\') {
            files.push(sheet_directory(sheet).join(name.replace('\\', "/")));
        }
        files.push(sheet_directory(sheet).join(name));
    }
    Ok(files)
}

impl CliApp {
    pub(super) fn patch_source_crc32_for_auto_target(
        &self,
        patch: &Path,
        context: &OperationContext,
    ) -> Option<String> {
        self.embedded_patch_source_crc32(patch, context)
            .or_else(|| {
                patch
                    .file_name()
                    .and_then(|name| name.to_str())
                    .and_then(|name| {
                        parse_filename_requirements(name)
                            .checksums
                            .get("crc32")
                            .cloned()
                    })
            })
    }

    /// Resolve `input` as a disc sheet for patching. Returns `Ok(None)` when
    /// `input` is not a `.cue`/`.gdi` (the caller falls back to the plain
    /// single-file path). Errors when a referenced track is missing, when
    /// `--target` does not resolve to exactly one track, or when the user
    /// declines the unreferenced-files confirmation.
    pub(super) fn build_disc_context(
        &self,
        input: &Path,
        target: Option<&str>,
        patch_source_crc32: Option<&str>,
        context: &OperationContext,
    ) -> Result<Option<DiscContext>> {
        let Some(kind) = detect_disc_sheet(input) else {
            return Ok(None);
        };
        trace!(input = %input.display(), ?kind, ?target, "resolving disc patch input");

        let (sheet_paths, files) = discover_disc_files(input, kind)?;
        trace!(tracks = files.len(), "enumerated disc tracks");
        let target_index =
            self.select_disc_target(input, &files, target, patch_source_crc32, context)?;
        trace!(target = %files[target_index].path.display(), "selected disc patch target track");
        self.finish_disc_context(input, sheet_paths, files, target_index)
            .map(Some)
    }

    /// Build a disc context for a `.dcp` apply: enumerate the disc's tracks and
    /// auto-select the GD-ROM high-density data track (the one whose ISO9660
    /// filesystem the patch rebuilds) as the target, without requiring
    /// `--target`. Returns `Ok(None)` when `input` is not a disc sheet.
    pub(super) fn build_dcp_disc_context(&self, input: &Path) -> Result<Option<DiscContext>> {
        let Some(mut disc) = self.read_dcp_disc(input)? else {
            return Ok(None);
        };
        disc.warnings = self.confirm_disc_grouping(input, sheet_directory(input), &disc.files)?;
        Ok(Some(disc))
    }

    /// [`Self::build_dcp_disc_context`] without the question or warnings about unreferenced files.
    pub(super) fn read_dcp_disc(&self, input: &Path) -> Result<Option<DiscContext>> {
        let Some(kind) = detect_disc_sheet(input) else {
            return Ok(None);
        };
        trace!(input = %input.display(), ?kind, "resolving .dcp disc input");

        let (sheet_paths, files) = discover_disc_files(input, kind)?;
        let target_index = self.select_dcp_data_track(input, &sheet_paths, &files)?;
        trace!(target = %files[target_index].path.display(), "selected GD-ROM data track for .dcp rebuild");
        Ok(Some(DiscContext {
            target_file: files[target_index].path.clone(),
            target_name: files[target_index].name.clone(),
            sheet_paths,
            files,
            warnings: Vec::new(),
            rebuilds_target_raw: true,
        }))
    }

    fn finish_disc_context(
        &self,
        input: &Path,
        sheet_paths: Vec<PathBuf>,
        files: Vec<DiscFile>,
        target_index: usize,
    ) -> Result<DiscContext> {
        let target_file = files[target_index].path.clone();
        let target_name = files[target_index].name.clone();
        let warnings = self.confirm_disc_grouping(input, sheet_directory(input), &files)?;
        Ok(DiscContext {
            sheet_paths,
            files,
            target_file,
            target_name,
            warnings,
            rebuilds_target_raw: false,
        })
    }

    /// Choose the GD-ROM high-density data track from a disc's files: the
    /// largest track whose bytes parse as an ISO9660 filesystem at the GD high
    /// density start LBA. That is the track a `.dcp` rebuilds.
    fn select_dcp_data_track(
        &self,
        input: &Path,
        sheet_paths: &[PathBuf],
        files: &[DiscFile],
    ) -> Result<usize> {
        let mut order: Vec<usize> = (0..files.len()).collect();
        order.sort_by_key(|&i| {
            std::cmp::Reverse(fs::metadata(&files[i].path).map(|m| m.len()).unwrap_or(0))
        });
        // The CHD path honors a `.gdi` file offset, such as `track03.bin 2048`.
        // `.dcp` rebuilds write a raw track with no prefix, so they reject any non-zero offset.
        for &index in &order {
            let file = &files[index];
            if !track_has_iso_at_offset(&file.path, 0) {
                continue;
            }
            let declared = gdi_file_offsets(sheet_paths, &file.name)?;
            if let Some((sheet, offset)) = declared.into_iter().find(|(_, offset)| *offset > 0) {
                debug!(track = %file.path.display(), offset, "GD-ROM data track starts at byte 0 despite a GDI file offset");
                return Err(RomWeaverError::Validation(format!(
                    "GD-ROM data track `{}` holds its ISO at byte 0, but `{}` gives file offset {offset}. Set the offset to 0, then retry",
                    file.name,
                    sheet.display()
                )));
            }
            return Ok(index);
        }
        for &index in &order {
            let file = &files[index];
            for (sheet, offset) in gdi_file_offsets(sheet_paths, &file.name)? {
                if offset > 0 && track_has_iso_at_offset(&file.path, offset) {
                    debug!(track = %file.path.display(), offset, "GD-ROM data track starts at a GDI file offset");
                    return Err(RomWeaverError::Validation(format!(
                        "GD-ROM data track `{}` starts at file offset {offset} in `{}`; a .dcp patch cannot honor a GDI data-track file offset. Remove the {offset}-byte prefix from the track file and set the offset to 0, then retry",
                        file.name,
                        sheet.display()
                    )));
                }
            }
        }
        Err(RomWeaverError::Validation(format!(
            "disc `{}` has no GD-ROM data track (ISO9660 filesystem) for a .dcp patch",
            input.display()
        )))
    }

    /// Resolve `--target` to exactly one track index. With no `--target`, a
    /// single-track disc is targeted implicitly. A multi-track disc uses the
    /// first patch's source CRC32 when available, otherwise it requires an
    /// explicit `--target`. A glob must match exactly one track.
    fn select_disc_target(
        &self,
        input: &Path,
        files: &[DiscFile],
        target: Option<&str>,
        patch_source_crc32: Option<&str>,
        context: &OperationContext,
    ) -> Result<usize> {
        let track_list = || {
            files
                .iter()
                .map(|file| file.name.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        };
        let Some(glob) = target else {
            if files.len() == 1 {
                return Ok(0);
            }
            if let Some(expected) = patch_source_crc32 {
                let mut matches = Vec::new();
                for (index, file) in files.iter().enumerate() {
                    let mut reader = BufReader::new(File::open(&file.path)?);
                    if Self::crc32_of_reader(&mut reader, context)?
                        .is_some_and(|actual| actual.eq_ignore_ascii_case(expected))
                    {
                        matches.push(index);
                    }
                }
                return match matches.as_slice() {
                    [only] => Ok(*only),
                    [] => Err(RomWeaverError::Validation(format!(
                        "patch source crc32 `{expected}` matched none of the {} tracks in `{}` ({})",
                        files.len(),
                        input.display(),
                        track_list()
                    ))),
                    many => Err(RomWeaverError::Validation(format!(
                        "patch source crc32 `{expected}` matched {} tracks in `{}` ({}); pass --target <glob> to choose one",
                        many.len(),
                        input.display(),
                        many.iter()
                            .map(|index| files[*index].name.as_str())
                            .collect::<Vec<_>>()
                            .join(", ")
                    ))),
                };
            }
            return Err(RomWeaverError::Validation(format!(
                "disc sheet `{}` references {} tracks; pass --target <glob> to choose one ({})",
                input.display(),
                files.len(),
                track_list()
            )));
        };

        let mut matcher = SelectionMatcher::new(&[glob.to_string()]);
        let matched = files
            .iter()
            .enumerate()
            .filter(|(_, file)| matcher.matches(&file.name))
            .map(|(index, _)| index)
            .collect::<Vec<_>>();
        match matched.as_slice() {
            [] => Err(RomWeaverError::Validation(format!(
                "--target `{glob}` matched none of the {} track(s) in `{}` ({})",
                files.len(),
                input.display(),
                track_list()
            ))),
            [only] => Ok(*only),
            many => Err(RomWeaverError::Validation(format!(
                "--target `{glob}` matched {} tracks in `{}` ({}); narrow the pattern to select exactly one",
                many.len(),
                input.display(),
                many.iter()
                    .map(|index| files[*index].name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            ))),
        }
    }

    /// Look for `.bin`/`.img`/`.iso` files in the sheet's directory that the
    /// sheet does not reference. Interactively confirm proceeding (ignoring
    /// them); non-interactively, proceed and return a warning note. Only
    /// sheet-referenced files are staged; untouched tracks retain their bytes
    /// when the disc is rebuilt.
    fn confirm_disc_grouping(
        &self,
        input: &Path,
        sheet_dir: &Path,
        files: &[DiscFile],
    ) -> Result<Vec<String>> {
        // Compare resolved paths, not sheet names: an absolute reference (the
        // browser stages tracks and points its sheet at them) names a file in
        // this directory by its full path.
        let referenced = files
            .iter()
            .map(|file| file.path.to_string_lossy().to_ascii_lowercase())
            .collect::<std::collections::BTreeSet<_>>();
        let mut loose = Vec::new();
        for entry in fs::read_dir(sheet_dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let lower = name.to_ascii_lowercase();
            if !(lower.ends_with(".bin") || lower.ends_with(".img") || lower.ends_with(".iso")) {
                continue;
            }
            if referenced.contains(&sheet_dir.join(&name).to_string_lossy().to_ascii_lowercase()) {
                continue;
            }
            loose.push(name);
        }
        if loose.is_empty() {
            return Ok(Vec::new());
        }
        loose.sort();
        trace!(
            unreferenced = loose.len(),
            "disc directory has unreferenced data files"
        );

        let sheet_name = input
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| input.display().to_string());
        if self.assume_yes {
            return Ok(Vec::new());
        }
        if self.interactive_selection_enabled {
            let heading = format!(
                "Directory `{}` contains data file(s) not referenced by `{sheet_name}`. Proceed patching the disc, ignoring them?",
                sheet_dir.display()
            );
            if !self.prompter.confirm(&heading, &loose) {
                return Err(RomWeaverError::Validation(format!(
                    "disc patch cancelled: `{}` contains data file(s) not referenced by `{sheet_name}` ({})",
                    sheet_dir.display(),
                    loose.join(", ")
                )));
            }
            Ok(Vec::new())
        } else {
            Ok(vec![format!(
                "ignored {} unreferenced data file(s) in disc directory ({})",
                loose.len(),
                loose.join(", ")
            )])
        }
    }

    pub(super) fn disc_target_path(
        &self,
        disc: &DiscContext,
        target: Option<&WeavePatchInput>,
    ) -> Result<Option<PathBuf>> {
        match target {
            Some(WeavePatchInput::Rom {
                member: Some(member),
                ..
            }) => self.disc_member_path(disc, member).map(Some),
            Some(WeavePatchInput::Rom { member: None, .. }) | None => {
                Ok(Some(disc.target_file.clone()))
            }
            Some(WeavePatchInput::Patch { .. }) => Ok(None),
        }
    }

    pub(super) fn disc_member_path(&self, disc: &DiscContext, member: &str) -> Result<PathBuf> {
        let member = member.replace('\\', "/");
        let mut matches = disc
            .files
            .iter()
            .filter(|file| file.name.replace('\\', "/") == member);
        let matched = matches.next();
        match (matched, matches.next()) {
            (Some(file), None) => Ok(file.path.clone()),
            _ => Err(RomWeaverError::Validation(format!(
                "disc member `{member}` must identify exactly one referenced track"
            ))),
        }
    }

    fn validate_disc_replacements(
        disc: &DiscContext,
        replacements: &BTreeMap<PathBuf, PathBuf>,
    ) -> Result<()> {
        for path in replacements.keys() {
            if !disc.files.iter().any(|file| file.path == *path) {
                return Err(RomWeaverError::Validation(format!(
                    "replacement track `{}` is not referenced by this disc",
                    path.display()
                )));
            }
        }
        Ok(())
    }

    /// Whether every replacement track keeps its original byte length. A create
    /// override swaps a track's bytes but keeps the layout built from the
    /// original files, so a resized track (a `.dcp` rebuild that adds sectors,
    /// a patch that grows a track) must be compressed from a staged disc.
    pub(super) fn disc_replacements_keep_track_sizes(
        replacements: &BTreeMap<PathBuf, PathBuf>,
    ) -> Result<bool> {
        for (original_path, path) in replacements {
            let original_len = fs::metadata(original_path)?.len();
            let len = fs::metadata(path)?.len();
            if original_len != len {
                debug!(
                    track = %original_path.display(),
                    original_len,
                    len,
                    "replacement disc track changed size; staging the disc for compression"
                );
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Multiple target results MUST remain file-backed until compression ends
    /// so memory use does not grow with the combined size of patched tracks.
    pub(super) fn disc_track_overrides(
        &self,
        disc: &DiscContext,
        replacements: &BTreeMap<PathBuf, PathBuf>,
    ) -> Result<Vec<CreateInputOverride>> {
        Self::validate_disc_replacements(disc, replacements)?;
        trace!(
            tracks = replacements.len(),
            "using patched disc track files"
        );
        Ok(replacements
            .iter()
            .map(|(original_path, path)| CreateInputOverride {
                original_path: original_path.clone(),
                source: CreateInputSource::Path(path.clone()),
            })
            .collect())
    }

    /// Build the single create input override that redirects the disc's target
    /// track to a freshly produced track at `track_path` (the patched or
    /// `.dcp`-rebuilt track temp). When the track fits under the in-memory cap
    /// it is read into memory and its temp deleted - so no whole-disc copy and
    /// no lingering scratch - otherwise it streams from the temp file. Every
    /// untouched track stays read in place from the original disc.
    pub(super) fn disc_target_track_override(
        &self,
        disc: &DiscContext,
        track_path: &Path,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<CreateInputOverride> {
        let len = fs::metadata(track_path)?.len();
        let cap = disc_track_in_memory_limit_bytes();
        let source = if len <= cap {
            let bytes = fs::read(track_path)?;
            // The track now lives in memory; drop the transient temp so no disc
            // scratch lingers through compression.
            let _ = fs::remove_file(track_path);
            temp_paths.retain(|path| path != track_path);
            trace!(
                track = %track_path.display(),
                bytes = len,
                "buffered patched disc track in memory"
            );
            CreateInputSource::Bytes(std::sync::Arc::from(bytes))
        } else {
            trace!(
                track = %track_path.display(),
                bytes = len,
                cap,
                "streaming patched disc track from temp (over in-memory cap)"
            );
            CreateInputSource::Path(track_path.to_path_buf())
        };
        Ok(CreateInputOverride {
            original_path: disc.target_file.clone(),
            source,
        })
    }

    /// Stage the reassembled disc in a temp directory: every sheet copied
    /// with safe references, every untouched track copied under its output name,
    /// and the patched track written under the target's name. Registers the
    /// stage directory in `temp_paths` for cleanup. Returns the path to the
    /// primary sheet inside the stage directory (the input to the compressor).
    /// Used only for `--no-compress`; the compress path reads tracks in place
    /// via [`Self::disc_target_track_override`] instead of copying the disc.
    pub(super) fn stage_disc_directory(
        &self,
        disc: &DiscContext,
        patched_target: &Path,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<PathBuf> {
        self.stage_disc_directory_with_tracks(
            disc,
            &BTreeMap::from([(disc.target_file.clone(), patched_target.to_path_buf())]),
            context,
            temp_paths,
        )
    }

    pub(super) fn stage_disc_directory_with_tracks(
        &self,
        disc: &DiscContext,
        replacements: &BTreeMap<PathBuf, PathBuf>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<PathBuf> {
        Self::validate_disc_replacements(disc, replacements)?;
        let stage_dir = context
            .temp_paths()
            .next_path("patch-apply-disc-stage", None);
        if let Some(parent) = stage_dir.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        // Never reuse an existing directory (or symlink) as our private stage.
        fs::create_dir(&stage_dir).io_op(IoOp::CreateDir, &stage_dir)?;
        temp_paths.push(stage_dir.clone());
        trace!(stage_dir = %stage_dir.display(), tracks = replacements.len(), "staging patched disc");

        let mut primary_sheet = None;
        for (index, sheet) in disc.sheet_paths.iter().enumerate() {
            let name = sheet.file_name().ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "disc sheet `{}` has no file name",
                    sheet.display()
                ))
            })?;
            let dest = stage_dir.join(name);
            staging::write_sheet(sheet, &dest, &disc.files, disc.raw_target_output_name())?;
            if index == 0 {
                primary_sheet = Some(dest);
            }
        }

        for file in &disc.files {
            let dest = stage_dir.join(&file.output_name);
            if let Some(parent) = dest.parent()
                && !parent.exists()
            {
                fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
            }
            let source = replacements.get(&file.path).unwrap_or(&file.path);
            // Exclusive creation also catches filesystem-specific name aliases.
            let mut source = File::open(source)?;
            let mut target = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&dest)
                .io_op(IoOp::Create, &dest)?;
            rom_weaver_core::copy_retrying_interrupted(&mut source, &mut target)?;
        }

        primary_sheet
            .ok_or_else(|| RomWeaverError::Validation("disc has no sheet to stage".to_string()))
    }

    pub(super) fn disc_source_paths(disc: &DiscContext) -> Vec<PathBuf> {
        disc.sheet_paths
            .iter()
            .chain(disc.files.iter().map(|file| &file.path))
            .cloned()
            .collect()
    }

    pub(super) fn disc_output_paths(disc: &DiscContext, output: &Path) -> Vec<PathBuf> {
        let out_dir = output.parent().unwrap_or_else(|| Path::new("."));
        let mut paths = vec![output.to_path_buf()];
        paths.extend(
            disc.sheet_paths
                .iter()
                .skip(1)
                .filter_map(|sheet| sheet.file_name())
                .map(|name| out_dir.join(name)),
        );
        paths.extend(
            disc.files
                .iter()
                .map(|file| out_dir.join(&file.output_name)),
        );
        paths
    }

    /// Check the entire output set before publishing any file. `--force`
    /// permits replacing unrelated outputs, never a source or another member.
    pub(super) fn validate_disc_output_destinations(
        disc: &DiscContext,
        output: &Path,
        additional_sources: &[PathBuf],
        overwrite: bool,
    ) -> Result<()> {
        let outputs = Self::disc_output_paths(disc, output);
        let sources = disc
            .sheet_paths
            .iter()
            .chain(disc.files.iter().map(|file| &file.path))
            .chain(additional_sources);
        for source in sources {
            for destination in &outputs {
                if rom_weaver_core::paths_refer_to_same_file(source, destination) {
                    return Err(RomWeaverError::Validation(format!(
                        "disc output `{}` and source `{}` resolve to the same file; choose a different --output directory",
                        destination.display(),
                        source.display()
                    )));
                }
            }
        }
        for (index, destination) in outputs.iter().enumerate() {
            if outputs[..index]
                .iter()
                .any(|other| {
                    rom_weaver_core::paths_refer_to_same_file(other, destination)
                        // Disc reference enumeration is ASCII-case-insensitive;
                        // keep emitted names unambiguous on every host too.
                        // Components normalize Windows' interchangeable path
                        // separators before the case-insensitive comparison.
                        || other.components()
                            .map(|part| part.as_os_str().to_string_lossy().to_ascii_lowercase())
                            .eq(destination.components()
                                .map(|part| part.as_os_str().to_string_lossy().to_ascii_lowercase()))
                        // Unicode normalization/case folding differs between
                        // filesystems. Conservatively refuse same-extension
                        // names when either is outside the portable ASCII
                        // namespace, before --force can overwrite a member.
                        || (other.extension().zip(destination.extension()).is_some_and(|(left, right)| {
                            left.to_string_lossy().eq_ignore_ascii_case(&right.to_string_lossy())
                        }) && [other, destination].iter().any(|path| {
                            path.file_name().is_some_and(|name| !name.to_string_lossy().is_ascii())
                        }))
                })
            {
                return Err(RomWeaverError::Validation(format!(
                    "disc output `{}` conflicts with another disc output; choose distinct ASCII output names (non-ASCII names with the same extension may alias on some filesystems)",
                    destination.display()
                )));
            }
            // `exists` follows links and misses dangling links. Those are
            // occupied destinations too, even before the no-clobber install.
            match fs::symlink_metadata(destination) {
                Ok(_) if !overwrite => {
                    return Err(overwrite_refusal(destination));
                }
                Ok(metadata) if metadata.is_dir() => {
                    return Err(RomWeaverError::Validation(format!(
                        "disc output `{}` is a directory; choose a different --output path",
                        destination.display()
                    )));
                }
                Ok(_) => {}
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
            ensure_output_available(destination, overwrite)?;
        }
        Ok(())
    }

    /// Write the reassembled disc to disk for `--no-compress` output: the
    /// primary sheet is written to `output` (which must be a `.cue`/`.gdi`
    /// path) and every track (and any secondary sheet) is written beside it
    /// under its staged output name (the sheet-referenced name or a rebased or
    /// generated portable name). `staged_sheet` points into the stage
    /// directory produced by [`Self::stage_disc_directory`].
    pub(super) fn write_disc_output(
        &self,
        disc: &DiscContext,
        staged_sheet: &Path,
        output: &Path,
        overwrite: bool,
    ) -> Result<String> {
        if detect_disc_sheet(output).is_none() {
            return Err(RomWeaverError::usage(format!(
                "--no-compress disc output `{}` must be a .cue/.gdi path so the tracks can be written beside it",
                output.display()
            )));
        }
        Self::validate_disc_output_destinations(disc, output, &[], overwrite)?;
        let staged_outputs = Self::disc_output_paths(disc, staged_sheet);
        let outputs = Self::disc_output_paths(disc, output);
        trace!(output = %output.display(), overwrite, files = outputs.len(), "publishing full patched disc");
        // Install companions before the primary sheet so an interrupted copy
        // cannot publish a new sheet that references unfinished tracks.
        for (source, destination) in staged_outputs
            .iter()
            .zip(&outputs)
            .skip(1)
            .chain(staged_outputs.iter().zip(&outputs).take(1))
        {
            if let Some(parent) = destination.parent()
                && !parent.as_os_str().is_empty()
            {
                fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
            }
            if overwrite {
                // Some filesystems create additional aliases (such as NTFS
                // short names) only after an earlier member exists. Recheck
                // identities before each destructive copy, not only before
                // the first publication.
                Self::validate_disc_output_destinations(disc, output, &[], true)?;
                rom_weaver_core::copy_file_naming_paths(source, destination)?;
            } else {
                Self::copy_to_new_output_file(source, destination)?;
            }
        }
        Ok(format!(
            "wrote full disc ({} track(s)) beside `{}`",
            disc.files.len(),
            output.display()
        ))
    }
}
