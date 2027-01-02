//! `playlist`: build an `.m3u` disc-change playlist for a multi-disc game.
//!
//! The ordering and playlist-text helpers are pure so the native CLI and the
//! browser (the same code compiled to WASM) produce identical playlists.

use std::cmp::Ordering;
use std::collections::HashMap;
use std::ops::Range;
use std::path::{Component, Path, PathBuf};
#[cfg(not(target_arch = "wasm32"))]
use unicode_normalization::UnicodeNormalization;

use super::relocate::{self, FileOp, OpContent};
use super::weave_apply;
use super::*;
use rom_weaver_core::{
    FileNameRule, IoOp, IoResultExt, natural_cmp_ignore_case as natural_cmp, shorten_file_stem,
};

const PLAYLIST_FORMAT: &str = "m3u";

/// Characters that join a disc marker to the rest of a name, as in `Game - Disc 2` or `Game.disc02`.
const NAME_SEPARATORS: [char; 4] = [' ', '.', '_', '-'];

/// A file name without its final extension. A dotted tail containing a space is not an extension.
pub(super) fn stem_of(file_name: &str) -> &str {
    match file_name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() && !extension.contains(' ') => stem,
        _ => file_name,
    }
}

/// The byte range and number of the disc marker in a file stem, such as `Disc 2` in
/// `Game (Disc 2)`.
///
/// Recognizes `Disc 1`, `(Disc 2)`, `[Disk 3]`, `CD1`, `Disc_4`, and the
/// `.disc02` suffix rom-weaver writes when it extracts a multi-disc PBP. The
/// keyword must start a word, so `Abcd1` is not a disc. A `Disc` or `Disk`
/// marker wins over a `CD` one. A `CD` followed by 32 is not a marker,
/// as in the platform tags `CD32`, `CD-32`, and `CD 32X`.
fn disc_marker(stem: &str) -> Option<(Range<usize>, u32)> {
    let lowered = stem.to_ascii_lowercase();
    let bytes = lowered.as_bytes();
    let mut best: Option<(Range<usize>, u32)> = None;
    for keyword in ["disc", "disk", "cd"] {
        let mut from = 0;
        while let Some(found) = lowered[from..].find(keyword) {
            let start = from + found;
            let end = start + keyword.len();
            from = end;
            if start > 0 && bytes[start - 1].is_ascii_alphanumeric() {
                continue;
            }
            let mut digits_at = end;
            while digits_at < bytes.len() && matches!(bytes[digits_at], b' ' | b'_' | b'-') {
                digits_at += 1;
            }
            let digits = lowered[digits_at..]
                .bytes()
                .take_while(u8::is_ascii_digit)
                .count();
            if digits == 0 {
                continue;
            }
            let is_platform_tag =
                keyword == "cd" && &lowered[digits_at..digits_at + digits] == "32";
            if is_platform_tag {
                continue;
            }
            if let Ok(number) = lowered[digits_at..digits_at + digits].parse::<u32>()
                && best
                    .as_ref()
                    .is_none_or(|(marker, _)| keyword != "cd" && start < marker.start)
            {
                best = Some((start..digits_at + digits, number));
            }
        }
    }
    best
}

/// The disc number a file name carries, if any. The final extension is ignored.
pub(crate) fn disc_number(file_name: &str) -> Option<u32> {
    disc_marker(stem_of(file_name)).map(|(_, number)| number)
}

/// The game a disc file belongs to: its name without the extension and the disc marker, so
/// `Game (Disc 1).cue`, `Game (Disc 1 of 2)[!].gdi`, and `Game.disc01.cue` name `Game`,
/// `Game[!]`, and `Game`.
pub(crate) fn game_name(file_name: &str) -> String {
    let stem = stem_of(file_name);
    let Some((marker, _)) = disc_marker(stem) else {
        return stem.trim().to_string();
    };
    let bytes = stem.as_bytes();
    let (mut start, mut end) = (marker.start, marker.end);
    // TOSEC names count the discs: `(Disc 1 of 2)`.
    if bytes[end..].len() > 4 && bytes[end..end + 4].eq_ignore_ascii_case(b" of ") {
        let digits = bytes[end + 4..]
            .iter()
            .take_while(|byte| byte.is_ascii_digit())
            .count();
        if digits > 0 {
            end += 4 + digits;
        }
    }
    if start > 0
        && end < bytes.len()
        && matches!((bytes[start - 1], bytes[end]), (b'(', b')') | (b'[', b']'))
    {
        start -= 1;
        end += 1;
    }
    let before = stem[..start].trim_end_matches(NAME_SEPARATORS);
    let after = if before.is_empty() {
        stem[end..].trim_start_matches(NAME_SEPARATORS)
    } else {
        &stem[end..]
    };
    format!("{before}{after}").trim().to_string()
}

/// Whether writing `name` would fill an alternate data stream of another file, as `:` does on
/// Windows.
pub(super) fn opens_a_stream(name: &str) -> bool {
    cfg!(windows) && name.contains(':')
}

/// `name` as a file and folder name that every filesystem accepts, or `None` when nothing usable is
/// left. A folder separator is a path in the wrong place, so it is refused and not replaced.
pub(super) fn checked_game_name(name: &str, rule: FileNameRule) -> Option<String> {
    if name.contains(['/', '\\']) {
        return None;
    }
    Some(rule.clean(name.trim())).filter(|name| !name.is_empty() && !opens_a_stream(name))
}

/// `game`, cut so every file name composed from it fits the length limit.
/// Those are the playlist's name and, under a rename, each disc's and track's.
fn fit_game_name(game: &str, discs: &[PlannedDisc], rename: bool) -> String {
    let reserved = discs
        .iter()
        .filter(|_| rename)
        .map(renamed_suffix_bytes)
        .fold(".m3u".len(), usize::max);
    shorten_file_stem(game, reserved).to_string()
}

/// Bytes of the longest text a rename of `disc` puts after the game name.
fn renamed_suffix_bytes(disc: &PlannedDisc) -> usize {
    const NUMBER: &str = " (Disc 99)";
    let name = file_name_of(&disc.path);
    // A compressed disc's extension is four bytes.
    let extension = (name.len() - stem_of(&name).len()).max(".chd".len());
    renamed_companions(disc, NUMBER)
        .iter()
        .map(String::len)
        .fold(NUMBER.len() + extension, usize::max)
}

/// What [`checked_game_name`] refuses, for its error messages.
const REFUSED_IN_GAME_NAMES: &str = if cfg!(windows) {
    "`/`, `\\`, and, with --keep-names, `:`"
} else {
    "`/` and `\\`"
};

pub(super) fn unusable_name_error(name: &str) -> RomWeaverError {
    RomWeaverError::usage(format!(
        "`{name}` cannot name a file; use a letter or digit, and leave out {REFUSED_IN_GAME_NAMES}"
    ))
}

/// Whether `name` has a drive prefix, a root, or a `..` part. Both `/` and `\` separate, and the
/// string is parsed here because `Path` follows the host's rules.
pub(super) fn leaves_folder(name: &str) -> bool {
    let name = name.replace('\\', "/");
    let has_drive = matches!(name.as_bytes(), [letter, b':', ..] if letter.is_ascii_alphabetic());
    has_drive || name.starts_with('/') || name.split('/').any(|part| part == "..")
}

/// Refuse a track name that leaves the sheet's folder, as a downloaded sheet could use it to read
/// any file.
pub(super) fn refuse_reference_outside_folder(sheet: &Path, reference: &str) -> Result<()> {
    if !leaves_folder(reference) {
        return Ok(());
    }
    Err(RomWeaverError::Validation(format!(
        "`{}` names `{reference}`, which is outside the sheet's folder",
        sheet.display()
    )))
}

fn sheet_track_path(
    sheet_dir: &Path,
    archive_name: &str,
    staged_paths: &BTreeMap<PathBuf, PathBuf>,
) -> Option<PathBuf> {
    let exact = sheet_dir.join(archive_name);
    if staged_paths.is_empty() {
        return Some(exact);
    }
    let key = normalize_lexically(&exact);
    if let Some(staged) = staged_paths.get(&key) {
        return Some(staged.clone());
    }
    // A sheet made on a case-insensitive filesystem can name `GAME.BIN` for `Game.bin`. Natively
    // the filesystem resolves that, so the staging map accepts one file differing only in case.
    let parent = key.parent()?;
    let name = key.file_name()?.to_str()?;
    let mut matches = staged_paths
        .range(parent.to_path_buf()..)
        .take_while(|(logical, _)| logical.starts_with(parent))
        .filter(|(logical, _)| {
            logical.parent() == Some(parent)
                && logical
                    .file_name()
                    .and_then(|file_name| file_name.to_str())
                    .is_some_and(|file_name| file_name.eq_ignore_ascii_case(name))
        });
    let (_, staged) = matches.next()?;
    matches.next().is_none().then(|| staged.clone())
}

pub(super) fn file_name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Order disc files by their disc number; unnumbered files follow, and ties
/// fall back to a natural name order.
pub(crate) fn order_discs(discs: Vec<PathBuf>) -> Vec<PathBuf> {
    let compare = |left: &Path, right: &Path| {
        let (left_name, right_name) = (file_name_of(left), file_name_of(right));
        let left_number = disc_number(&left_name).unwrap_or(u32::MAX);
        let right_number = disc_number(&right_name).unwrap_or(u32::MAX);
        left_number
            .cmp(&right_number)
            .then_with(|| natural_cmp(&left_name, &right_name))
    };
    // A stable insertion by binary search: the same order `sort_by` gives, without
    // pulling a whole generic sort for `PathBuf` into the WASM module.
    let mut sorted: Vec<PathBuf> = Vec::with_capacity(discs.len());
    for disc in discs {
        let at = sorted.partition_point(|other| compare(other, &disc) != Ordering::Greater);
        sorted.insert(at, disc);
    }
    sorted
}

/// Playlist text: one path per line, `/` separators, LF line ends, with a
/// trailing newline. RetroArch reads this form (no `#EXTM3U` header needed).
pub(crate) fn render_m3u(entries: &[String]) -> String {
    let mut text = entries.join("\n");
    text.push('\n');
    text
}

fn normalize_lexically(path: &Path) -> PathBuf {
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir if normalized.file_name().is_some() => {
                normalized.pop();
            }
            other => normalized.push(other.as_os_str()),
        }
    }
    normalized
}

pub(super) fn absolute_normalized(path: &Path) -> Result<PathBuf> {
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()?.join(path)
    };
    Ok(normalize_lexically(&absolute))
}

/// `target` as a `/`-separated path relative to the directory `base_dir`.
/// Whether both spell one path, such as `Game.cue` and `./Game.cue`.
pub(super) fn is_same_path(left: &Path, right: &Path) -> bool {
    matches!(
        (absolute_normalized(left), absolute_normalized(right)),
        (Ok(left), Ok(right)) if left == right
    )
}

pub(crate) fn relative_playlist_path(base_dir: &Path, target: &Path) -> Result<String> {
    let base = absolute_normalized(base_dir)?;
    let target = absolute_normalized(target)?;
    let base_parts = base.components().collect::<Vec<_>>();
    let target_parts = target.components().collect::<Vec<_>>();
    let shared = base_parts
        .iter()
        .zip(&target_parts)
        .take_while(|(a, b)| a == b)
        .count();
    if shared == 0 {
        return Err(RomWeaverError::Validation(format!(
            "cannot write `{}` relative to the playlist directory `{}`; keep them on one drive",
            target.display(),
            base.display()
        )));
    }
    let mut parts = vec!["..".to_string(); base_parts.len() - shared];
    parts.extend(
        target_parts[shared..]
            .iter()
            .map(|part| part.as_os_str().to_string_lossy().into_owned()),
    );
    Ok(parts.join("/"))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PlaylistOutput {
    M3u,
    Zip,
    Folder,
}

/// Whether `path` is an existing folder or ends in a separator.
pub(super) fn names_folder(path: &Path) -> bool {
    path.is_dir()
        || path
            .as_os_str()
            .to_string_lossy()
            .ends_with(['/', std::path::MAIN_SEPARATOR])
}

impl PlaylistOutput {
    fn from_path(path: &Path) -> Result<Self> {
        if path == Path::new("-") {
            return Err(RomWeaverError::usage(
                "playlist cannot write to stdout; give a .m3u, .zip, or folder --output",
            ));
        }
        if names_folder(path) {
            return Ok(Self::Folder);
        }
        let extension = path
            .extension()
            .and_then(|extension| extension.to_str())
            .map(str::to_ascii_lowercase);
        match extension.as_deref() {
            Some("m3u" | "m3u8") => Ok(Self::M3u),
            Some("zip") => Ok(Self::Zip),
            None => Ok(Self::Folder),
            Some(_) => Err(RomWeaverError::usage(format!(
                "playlist --output `{}` must end in .m3u (playlist alone) or .zip (playlist with its discs) or .lpl (RetroArch), or name a folder; end a folder path with `/`",
                path.display()
            ))),
        }
    }
}

impl PlaylistCommand {
    /// Whether `--rename` also orders the discs by the numbers it gives them.
    fn sorts_by_new_number(&self) -> bool {
        self.rename && !self.no_sort
    }

    /// Whether this run writes a RetroArch `.lpl` playlist instead of a disc playlist. A folder
    /// named `X.lpl` is still a folder.
    pub(crate) fn writes_lpl(&self) -> bool {
        self.from_tools_lpl
            || self.output.as_deref().is_some_and(|output| {
                !names_folder(output)
                    && output
                        .extension()
                        .is_some_and(|extension| extension.eq_ignore_ascii_case("lpl"))
            })
    }

    /// The `.lpl` job to run when `--output` asks for one. Refuses a flag of the other kind of
    /// playlist.
    pub(super) fn lpl_job(&self) -> Result<Option<LplCommand>> {
        let output = self.output.as_ref().filter(|_| self.writes_lpl());
        let Some(output) = output else {
            let lpl_flags = [
                ("--db-name", self.lpl.db_name.is_some()),
                ("--path-prefix", self.lpl.path_prefix.is_some()),
                ("--allow-unidentified", self.lpl.allow_unidentified),
                ("--database", !self.lpl.database.is_empty()),
                ("--system", self.lpl.system.is_some()),
                ("--database-dir", self.lpl.database_dir.is_some()),
            ];
            if let Some((flag, _)) = lpl_flags.iter().find(|(_, given)| *given) {
                return Err(RomWeaverError::usage(format!(
                    "{flag} applies only to a .lpl --output"
                )));
            }
            return Ok(None);
        };
        let disc_flags = [
            ("--name", self.name.is_some()),
            ("--layout", self.layout.is_some()),
            ("--mode", self.mode.is_some()),
            ("--rename", self.rename || self.rename_in_place),
            ("--compress", self.compress),
            ("--codec", self.codec.is_some()),
            ("--no-sort", self.no_sort),
            ("--flat", self.flat),
        ];
        if let Some((flag, _)) = disc_flags.iter().find(|(_, given)| *given) {
            return Err(RomWeaverError::usage(format!(
                "{flag} applies only to a .m3u, .zip, or folder output, not a .lpl playlist"
            )));
        }
        Ok(Some(LplCommand {
            input: self.input.clone(),
            output: output.clone(),
            force: self.force,
            lpl: self.lpl.clone(),
            threading: ThreadArgs {
                threads: self.threads,
            },
        }))
    }
}

/// A file a disc needs beside it: a track its `.cue`/`.gdi` names, a data file stored with its
/// `.ccd`/`.mds`, or a LibCrypt `.sbi` that shares its name.
struct Companion {
    source: PathBuf,
    /// The `/`-separated path from the disc's folder.
    name: String,
    /// The reference exactly as the sheet writes it; `None` for a `.ccd`/`.mds` data file or an
    /// `.sbi`.
    reference: Option<String>,
}

/// A disc the playlist lists, with the files it needs.
struct PlannedDisc {
    path: PathBuf,
    companions: Vec<Companion>,
}

/// The files a disc is stored with that no sheet names, as they sit next to it: a `.ccd`'s
/// `.img` and `.sub`, an `.mds`'s `.mdf`, and the `.sbi` that emulators read LibCrypt data from.
/// Only files that exist count, and an `.sbi` is not its own companion.
fn image_companions(input: &Path) -> Vec<Companion> {
    let extension = input
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase);
    let wanted: &[&str] = match extension.as_deref() {
        Some("ccd") => &["img", "sub", "sbi"],
        Some("mds") => &["mdf", "sbi"],
        Some("sbi") => &[],
        _ => &["sbi"],
    };
    let Some(stem) = input
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
    else {
        return Vec::new();
    };
    let dir = input.parent().unwrap_or_else(|| Path::new(""));
    let mut found = Vec::new();
    for extension in wanted {
        for cased in [extension.to_string(), extension.to_ascii_uppercase()] {
            let name = format!("{stem}.{cased}");
            let path = dir.join(&name);
            // A case-insensitive filesystem finds one file under both spellings.
            if path.is_file()
                && !found.iter().any(|companion: &Companion| {
                    rom_weaver_core::paths_refer_to_same_file(&companion.source, &path)
                })
            {
                found.push(Companion {
                    source: path,
                    name,
                    reference: None,
                });
            }
        }
    }
    found
}

/// The discs among the inputs, each with the files it needs. An input that a disc sheet among
/// the inputs names (a `.cue`/`.gdi` track file, or the data files stored with a `.ccd`/`.mds`),
/// or that is another input's same-named `.sbi`, is not a disc. Only a bundle copies companions,
/// so only a bundle refuses names that point outside the sheet's folder or are missing.
fn plan_playlist(
    inputs: &[PathBuf],
    sort: bool,
    bundle: bool,
    staged_paths: &BTreeMap<PathBuf, PathBuf>,
) -> Result<Vec<PlannedDisc>> {
    let found = inputs
        .iter()
        .map(|input| disc_companions(input, bundle, staged_paths))
        .collect::<Result<Vec<_>>>()?;
    let named: Vec<PathBuf> = found
        .iter()
        .flatten()
        .map(|companion| companion.source.clone())
        .collect();
    let mut discs: Vec<PlannedDisc> = Vec::new();
    for (input, companions) in inputs.iter().zip(found) {
        if detect_disc_sheet(input).is_none()
            && named
                .iter()
                .any(|track| rom_weaver_core::paths_refer_to_same_file(input, track))
        {
            trace!(input = %input.display(), "playlist input is a track file of a given sheet");
            continue;
        }
        if !discs.iter().any(|disc| disc.path == *input) {
            discs.push(PlannedDisc {
                path: input.clone(),
                companions,
            });
        }
    }
    if discs.is_empty() {
        return Err(RomWeaverError::Validation(
            "playlist needs at least one disc file".to_string(),
        ));
    }
    if sort {
        let mut sorted = Vec::with_capacity(discs.len());
        for path in order_discs(discs.iter().map(|disc| disc.path.clone()).collect()) {
            if let Some(at) = discs.iter().position(|disc| disc.path == path) {
                sorted.push(discs.swap_remove(at));
            }
        }
        discs = sorted;
    }
    Ok(discs)
}

/// The files `input` needs beside it.
fn disc_companions(
    input: &Path,
    bundle: bool,
    staged_paths: &BTreeMap<PathBuf, PathBuf>,
) -> Result<Vec<Companion>> {
    let mut companions = image_companions(input);
    if detect_disc_sheet(input).is_some() {
        companions.extend(sheet_companions(input, bundle, staged_paths)?);
    }
    Ok(companions)
}

/// The track files the disc sheet `input` names.
/// A bundle copies them, so it refuses missing names and names outside the sheet's folder.
fn sheet_companions(
    input: &Path,
    bundle: bool,
    staged_paths: &BTreeMap<PathBuf, PathBuf>,
) -> Result<Vec<Companion>> {
    let referenced_files = enumerate_disc_sheet_refs(input)?.referenced_files;
    let sheet_dir = input.parent().unwrap_or_else(|| Path::new(""));
    if bundle {
        check_one_spelling(input, &referenced_files)?;
    }
    let mut companions = Vec::new();
    for reference in referenced_files {
        let archive_name = reference.replace('\\', "/");
        if bundle {
            refuse_reference_outside_folder(input, &reference)?;
        }
        if let Some(source) = sheet_track_path(sheet_dir, &archive_name, staged_paths) {
            companions.push(Companion {
                source,
                name: archive_name,
                reference: Some(reference),
            });
        } else if bundle {
            return Err(RomWeaverError::Validation(format!(
                "`{reference}` is missing; disc sheet `{}` names it",
                input.display()
            )));
        }
    }
    Ok(companions)
}

/// The parser keeps one of two names that differ only by case.
/// A copied sheet could then name a track the bundle lacks on a case-sensitive filesystem.
fn check_one_spelling(input: &Path, referenced_files: &[String]) -> Result<()> {
    let mut written = Vec::new();
    super::patch_apply_disc::rewrite_sheet(input, |reference| {
        written.push(reference.to_string());
        Ok(reference.to_string())
    })?;
    let Some(variant) = written
        .iter()
        .find(|name| !referenced_files.contains(*name))
    else {
        return Ok(());
    };
    let kept = referenced_files
        .iter()
        .find(|name| name.eq_ignore_ascii_case(variant))
        .map_or("", String::as_str);
    Err(RomWeaverError::Validation(format!(
        "`{}` names both `{kept}` and `{variant}`; use one spelling so the copied sheet finds its tracks",
        input.display()
    )))
}

/// A disc or ROM and the files it needs beside it. Each is (source, name beside the disc).
#[cfg(not(target_arch = "wasm32"))]
pub(super) struct DiscFiles {
    /// The disc sheet's text naming its renamed tracks; `None` when nothing was renamed or the
    /// disc is not a sheet.
    pub(super) sheet: Option<String>,
    pub(super) companions: Vec<(PathBuf, String)>,
}

/// The files `disc` needs beside it. `stem` renames them after a disc of that name, as
/// `playlist --rename` does.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn disc_files(disc: &Path, stem: Option<&str>) -> Result<DiscFiles> {
    let planned = plan_playlist(&[disc.to_path_buf()], false, true, &BTreeMap::new())?;
    let Some(planned) = planned.into_iter().next() else {
        return Ok(DiscFiles {
            sheet: None,
            companions: Vec::new(),
        });
    };
    let names = match stem {
        Some(stem) => renamed_companions(&planned, stem),
        None => planned
            .companions
            .iter()
            .map(|companion| companion.name.clone())
            .collect(),
    };
    let sheet = match copied_disc_source(&planned, &names, stem.is_some())? {
        BundleSource::Sheet { text, .. } => Some(text),
        _ => None,
    };
    let companions = planned
        .companions
        .into_iter()
        .map(|companion| companion.source)
        .zip(names)
        .collect();
    Ok(DiscFiles { sheet, companions })
}

enum BundleSource {
    File(PathBuf),
    Text(String),
    /// A disc sheet's text naming its renamed tracks.
    Sheet {
        source: PathBuf,
        text: String,
    },
    Compressed(CompressedDisc),
}

/// The format `--compress` writes a disc in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DiscFormat {
    Chd,
    Rvz,
}

impl DiscFormat {
    const ALL: [Self; 2] = [Self::Chd, Self::Rvz];

    /// RVZ when `compress` recommends it, as it does for a GameCube or Wii disc, else CHD.
    fn for_disc(containers: &ContainerRegistry, disc: &Path) -> Self {
        let recommendation = containers.recommend_compress_format(disc);
        trace!(disc = %disc.display(), format = recommendation.format_name, reason = recommendation.reason, "playlist disc compress recommendation");
        if recommendation.format_name == Self::Rvz.name() {
            Self::Rvz
        } else {
            Self::Chd
        }
    }

    /// The container format name `compress` takes.
    fn name(self) -> &'static str {
        match self {
            Self::Chd => "chd",
            Self::Rvz => "rvz",
        }
    }
}

/// A disc to compress, with the track files its sheet names.
struct CompressedDisc {
    format: DiscFormat,
    disc: PathBuf,
    tracks: Vec<PathBuf>,
    /// The sheet text with each track named by the file found for it. Set only when a track was
    /// found under another name, such as in another case. `compress` opens the exact names.
    sheet: Option<String>,
}

/// One file of a `.zip` or folder output, or of a rename.
struct BundleEntry {
    /// The `/`-separated path inside the output.
    path: String,
    source: BundleSource,
    /// The folder of the disc it belongs to, where an in-place rename puts it; empty for the
    /// playlist.
    disc_folder: PathBuf,
}

/// A disc's companions under `--rename`: a lone sheet track takes the disc's name, and several
/// become `<disc> (Track N)` as Redump names them. A `.ccd`/`.mds` data file keeps the disc's
/// name, because its descriptor finds it by name.
fn renamed_companions(disc: &PlannedDisc, disc_stem: &str) -> Vec<String> {
    let tracks = disc
        .companions
        .iter()
        .filter(|companion| companion.reference.is_some())
        .count();
    let width = tracks.to_string().len();
    let mut track = 0;
    disc.companions
        .iter()
        .map(|companion| {
            let base = companion.name.rsplit('/').next().unwrap_or_default();
            let extension = &base[stem_of(base).len()..];
            if companion.reference.is_none() || tracks == 1 {
                return format!("{disc_stem}{extension}");
            }
            track += 1;
            format!("{disc_stem} (Track {track:0width$}){extension}")
        })
        .collect()
}

/// How a `.zip` or folder output names, places, and stores the discs.
#[derive(Clone, Copy)]
struct BundleOptions<'a> {
    layout: PlaylistLayout,
    rename: bool,
    /// Compress each disc that is not already a CHD or RVZ. Use RVZ when these containers
    /// recommend it, else CHD. `None` copies the discs.
    compress: Option<&'a ContainerRegistry>,
}

/// A disc copied as it is, or under `--rename` a disc sheet's text naming its renamed tracks.
fn copied_disc_source(disc: &PlannedDisc, names: &[String], rename: bool) -> Result<BundleSource> {
    if !(rename && detect_disc_sheet(&disc.path).is_some()) {
        return Ok(BundleSource::File(disc.path.clone()));
    }
    let text = super::patch_apply_disc::rewrite_sheet(&disc.path, |reference| {
        disc.companions
            .iter()
            .zip(names)
            .find(|(companion, _)| companion.reference.as_deref() == Some(reference))
            .map(|(_, name)| name.clone())
            .ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "disc sheet `{}` changed its files while the playlist was planned",
                    file_name_of(&disc.path)
                ))
            })
    })?;
    Ok(BundleSource::Sheet {
        source: disc.path.clone(),
        text,
    })
}

/// A disc to compress. See [`CompressedDisc::sheet`] for when it carries a rewritten sheet.
fn compressed_disc_source(disc: &PlannedDisc, format: DiscFormat) -> Result<BundleSource> {
    let sheet_dir = disc.path.parent().unwrap_or_else(|| Path::new(""));
    let tracks: Vec<&Companion> = disc
        .companions
        .iter()
        .filter(|companion| companion.reference.is_some())
        .collect();
    let found_by_other_name = tracks.iter().any(|companion| {
        let named = sheet_dir.join(companion.reference.as_deref().unwrap_or_default());
        normalize_lexically(&named) != normalize_lexically(&companion.source)
    });
    let sheet = if found_by_other_name {
        Some(super::patch_apply_disc::rewrite_sheet(
            &disc.path,
            |reference| {
                let companion = tracks
                    .iter()
                    .find(|companion| companion.reference.as_deref() == Some(reference))
                    .ok_or_else(|| {
                        RomWeaverError::Validation(format!(
                            "disc sheet `{}` changed its files while the playlist was planned",
                            file_name_of(&disc.path)
                        ))
                    })?;
                let source = std::path::absolute(&companion.source)
                    .io_op(IoOp::Inspect, &companion.source)?;
                Ok(source.to_string_lossy().into_owned())
            },
        )?)
    } else {
        None
    };
    trace!(disc = %disc.path.display(), ?format, rewritten = sheet.is_some(), "playlist disc compresses");
    Ok(BundleSource::Compressed(CompressedDisc {
        format,
        disc: disc.path.clone(),
        tracks: tracks
            .iter()
            .map(|companion| companion.source.clone())
            .collect(),
        sheet,
    }))
}

/// Under `--rename`, each disc takes the number in its name. Otherwise it takes the lowest number
/// no disc's name holds, in playlist order.
fn disc_numbers(discs: &[PlannedDisc]) -> Result<Vec<u32>> {
    let named: Vec<Option<u32>> = discs
        .iter()
        .map(|disc| disc_number(&file_name_of(&disc.path)))
        .collect();
    let mut taken: HashMap<u32, &Path> = HashMap::new();
    for (disc, number) in discs.iter().zip(&named) {
        let Some(number) = *number else {
            continue;
        };
        if let Some(other) = taken.insert(number, &disc.path) {
            return Err(RomWeaverError::Validation(format!(
                "`{}` and `{}` are both Disc {number}; give each disc its own number",
                other.display(),
                disc.path.display()
            )));
        }
    }
    let mut free = (1..).filter(|number| !taken.contains_key(number));
    Ok(named
        .into_iter()
        .filter_map(|number| number.or_else(|| free.next()))
        .collect())
}

/// The discs in the order of the numbers `--rename` gives them, so a playlist lists Disc 1 first.
/// Without `reorder`, as under `--no-sort`, they keep their order.
fn order_by_new_number(discs: Vec<PlannedDisc>, reorder: bool) -> Result<Vec<PlannedDisc>> {
    if !reorder {
        return Ok(discs);
    }
    let numbers = disc_numbers(&discs)?;
    let by_number: BTreeMap<u32, PlannedDisc> = numbers.into_iter().zip(discs).collect();
    Ok(by_number.into_values().collect())
}

/// The discs as a dry run reports them. `renamed` adds the number each takes.
fn planned_discs(discs: &[PlannedDisc], renamed: bool) -> Result<Vec<PlaylistPlannedDisc>> {
    let numbers = renamed.then(|| disc_numbers(discs)).transpose()?;
    Ok(discs
        .iter()
        .enumerate()
        .map(|(index, disc)| PlaylistPlannedDisc {
            path: disc.path.display().to_string(),
            game: game_name(&file_name_of(&disc.path)),
            number: numbers.as_ref().map(|numbers| numbers[index]),
        })
        .collect())
}

/// The name a disc takes in a `.zip` or folder output, and its `--compress` format. `number`
/// renames it `<game> (Disc N)`.
fn bundle_disc_name(
    disc: &PlannedDisc,
    number: Option<u32>,
    game: &str,
    options: BundleOptions,
) -> Result<(String, Option<DiscFormat>)> {
    let original = file_name_of(&disc.path);
    let original_extension = &original[stem_of(&original).len()..];
    if options.rename && original_extension.eq_ignore_ascii_case(".mds") {
        return Err(RomWeaverError::Validation(format!(
            "--rename cannot rename `{original}`: an .mds can name its .mdf inside"
        )));
    }
    let is_compressed = DiscFormat::ALL
        .iter()
        .any(|format| original_extension.eq_ignore_ascii_case(&format!(".{}", format.name())));
    let format = options
        .compress
        .filter(|_| !is_compressed)
        .map(|containers| DiscFormat::for_disc(containers, &disc.path));
    let extension = format.map_or_else(
        || original_extension.to_string(),
        |format| format!(".{}", format.name()),
    );
    let stem = match number {
        Some(number) => format!("{game} (Disc {number})"),
        None => stem_of(&original).to_string(),
    };
    Ok((format!("{stem}{extension}"), format))
}

/// The names of a disc's companions in a `.zip` or folder output.
fn bundle_companion_names(disc: &PlannedDisc, disc_stem: &str, rename: bool) -> Vec<String> {
    if rename {
        return renamed_companions(disc, disc_stem);
    }
    disc.companions
        .iter()
        .map(|companion| companion.name.clone())
        .collect()
}

/// The playlist lines and the files of a `.zip` or folder output, the playlist first, placed as
/// the layout arranges them for a frontend. A compressed disc holds its sheet's tracks, so they are
/// left out.
fn plan_bundle(
    discs: &[PlannedDisc],
    game: &str,
    options: BundleOptions,
) -> Result<(Vec<String>, Vec<BundleEntry>)> {
    let root = match options.layout {
        PlaylistLayout::Flat | PlaylistLayout::DiscFolders => String::new(),
        PlaylistLayout::Folder => format!("{game}/"),
        PlaylistLayout::M3uFolder => format!("{game}.m3u/"),
    };
    let mut lines = Vec::with_capacity(discs.len());
    let mut files = Vec::with_capacity(discs.len());
    let mut companions = Vec::new();
    let numbers = options.rename.then(|| disc_numbers(discs)).transpose()?;
    for (index, disc) in discs.iter().enumerate() {
        let number = numbers.as_ref().map(|numbers| numbers[index]);
        let (name, format) = bundle_disc_name(disc, number, game, options)?;
        let disc_stem = stem_of(&name);
        let folder = if options.layout == PlaylistLayout::DiscFolders {
            format!("{disc_stem}/")
        } else {
            String::new()
        };
        let names = bundle_companion_names(disc, disc_stem, options.rename);
        let source = match format {
            Some(format) => compressed_disc_source(disc, format)?,
            None => copied_disc_source(disc, &names, options.rename)?,
        };
        let disc_folder = disc.path.parent().unwrap_or_else(|| Path::new(""));
        files.push(BundleEntry {
            path: format!("{root}{folder}{name}"),
            source,
            disc_folder: disc_folder.to_path_buf(),
        });
        for (companion, companion_name) in disc.companions.iter().zip(names) {
            if format.is_some() && companion.reference.is_some() {
                continue;
            }
            companions.push(BundleEntry {
                path: format!("{root}{folder}{companion_name}"),
                source: BundleSource::File(companion.source.clone()),
                disc_folder: disc_folder.to_path_buf(),
            });
        }
        lines.push(format!("{folder}{name}"));
    }
    let mut entries = vec![BundleEntry {
        path: format!("{root}{game}.m3u"),
        source: BundleSource::Text(render_m3u(&lines)),
        disc_folder: PathBuf::new(),
    }];
    entries.extend(files);
    entries.extend(companions);
    Ok((lines, entries))
}

/// Merge a file listed twice under one path, and reject two different files that would share
/// one.
fn unique_entries(entries: Vec<BundleEntry>) -> Result<Vec<BundleEntry>> {
    let mut unique: Vec<BundleEntry> = Vec::with_capacity(entries.len());
    for entry in entries {
        if let Some(taken) = unique
            .iter()
            .find(|taken| taken.path.eq_ignore_ascii_case(&entry.path))
        {
            if let (BundleSource::File(left), BundleSource::File(right)) =
                (&taken.source, &entry.source)
                && rom_weaver_core::paths_refer_to_same_file(left, right)
            {
                continue;
            }
            return Err(RomWeaverError::Validation(format!(
                "two files would both be written as `{}`; rename one of them",
                entry.path
            )));
        }
        if let BundleSource::File(source) = &entry.source
            && !source.is_file()
        {
            return Err(RomWeaverError::Validation(format!(
                "`{}` is missing; a disc sheet names it",
                source.display()
            )));
        }
        unique.push(entry);
    }
    Ok(unique)
}

/// One file a rename-in-place plan gives a new name in the folder it is already in.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PlaylistRename {
    /// The file to rename.
    pub from: String,
    /// Its new file name.
    pub to: String,
    /// A disc sheet's new text, naming its renamed tracks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub text: Option<String>,
}

/// A disc a dry-run `playlist` lists, with the game its name names.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PlaylistPlannedDisc {
    /// The disc file.
    pub path: String,
    /// The disc's name without its extension and disc number.
    pub game: String,
    /// The number the disc takes; present only when the plan renames the discs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub number: Option<u32>,
}

/// One file a `.zip` or folder plan writes.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PlaylistBundleFile {
    /// The `/`-separated path inside the output.
    pub path: String,
    /// The input file it copies; none for the playlist.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub source: Option<String>,
    /// A disc sheet's new text, naming its renamed tracks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub text: Option<String>,
}

impl BundleEntry {
    fn planned_file(&self) -> PlaylistBundleFile {
        let (source, text) = match &self.source {
            BundleSource::File(source)
            | BundleSource::Compressed(CompressedDisc { disc: source, .. }) => (Some(source), None),
            BundleSource::Text(_) => (None, None),
            BundleSource::Sheet { source, text } => (Some(source), Some(text.clone())),
        };
        PlaylistBundleFile {
            path: self.path.clone(),
            source: source.map(|source| source.display().to_string()),
            text,
        }
    }
}

/// The playlist a dry-run `playlist` plans, reported under `details.playlist`.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PlaylistDryRunPlan {
    /// The playlist lines, in order.
    pub entries: Vec<String>,
    /// The listed discs, in playlist order.
    pub discs: Vec<PlaylistPlannedDisc>,
    /// The playlist's file name.
    pub file_name: String,
    /// The playlist's text.
    pub text: String,
    /// What a rename-in-place plan renames; empty for every other plan.
    pub renames: Vec<PlaylistRename>,
    /// The files a `.zip` or folder plan writes, the playlist first; empty for every other plan.
    pub bundle: Vec<PlaylistBundleFile>,
}

/// What a `playlist` run writes, decided before anything is written.
pub(super) struct PlaylistJob {
    kind: PlaylistOutput,
    /// The `.m3u`, `.zip`, or folder to write.
    output: PathBuf,
    /// The playlist's file name.
    playlist_name: String,
    lines: Vec<String>,
    /// The listed discs, in playlist order.
    discs: Vec<PlaylistPlannedDisc>,
    /// The files of a `.zip` or folder output, the playlist first; empty for a lone `.m3u`.
    entries: Vec<BundleEntry>,
    /// The files an in-place rename renames.
    renames: Vec<PlaylistRename>,
    /// The files to place; empty for a `.zip` and for the browser's in-place plan.
    pub(super) ops: Vec<FileOp>,
    /// How `ops` places the discs.
    pub(super) mode: TransferMode,
}

impl PlaylistJob {
    /// The files a run creates.
    pub(super) fn writes(&self) -> Vec<PathBuf> {
        if !self.ops.is_empty() {
            return self.ops.iter().map(|op| op.target.clone()).collect();
        }
        let folder = self.output.parent().unwrap_or_else(|| Path::new(""));
        let mut writes = vec![self.output.clone()];
        writes.extend(self.renames.iter().map(|rename| folder.join(&rename.to)));
        writes
    }

    /// Each file that gets a new name, as `(old, new)` paths.
    pub(super) fn changes(&self) -> Vec<(PathBuf, PathBuf)> {
        self.ops
            .iter()
            .filter_map(|op| Some((op.source.clone()?, op.target.clone())))
            .filter(|(source, target)| !is_same_path(source, target))
            .collect()
    }

    pub(super) fn dry_run_plan(&self) -> PlaylistDryRunPlan {
        PlaylistDryRunPlan {
            entries: self.lines.clone(),
            discs: self.discs.clone(),
            file_name: self.playlist_name.clone(),
            text: render_m3u(&self.lines),
            renames: self.renames.clone(),
            bundle: self.entries.iter().map(BundleEntry::planned_file).collect(),
        }
    }
}

/// Where a folder output writes an entry: its `/`-separated path joined part by part, so the
/// result uses the platform's separator.
fn folder_target(folder: &Path, entry_path: &str) -> PathBuf {
    entry_path
        .split('/')
        .fold(folder.to_path_buf(), |path, part| path.join(part))
}

fn check_inputs_are_files(command: &str, inputs: &[PathBuf]) -> Result<()> {
    for input in inputs {
        if !input.is_file() {
            return Err(RomWeaverError::Validation(format!(
                "{command} input `{}` is not a readable file",
                input.display()
            )));
        }
    }
    Ok(())
}

/// Refuse an MSU-1 file, which would be moved or copied without the rest of its pack. A `.zip`
/// may hold a disc.
fn check_no_input_is_msu1(inputs: &[PathBuf]) -> Result<()> {
    let is_zip = |input: &Path| {
        input
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("zip"))
    };
    match inputs
        .iter()
        .find(|input| !is_zip(input) && rename::is_msu1_input(input))
    {
        Some(input) => Err(RomWeaverError::Validation(format!(
            "`{}` is part of an MSU-1 pack, which `playlist` would break apart; use `rename` for the pack",
            input.display()
        ))),
        None => Ok(()),
    }
}

/// The game's name: `--name`, else the `.m3u`/`.zip` output's stem, else the first disc's name
/// without its disc number.
fn resolve_game_name(
    args: &PlaylistCommand,
    kind: PlaylistOutput,
    discs: &[PlannedDisc],
) -> Result<String> {
    let rule = args.file_names.rule();
    match (&args.name, &args.output) {
        (Some(name), _) => checked_game_name(name, rule).ok_or_else(|| {
            RomWeaverError::usage(format!(
                "--name `{name}` cannot name a file; use a letter or digit, and leave out {REFUSED_IN_GAME_NAMES}"
            ))
        }),
        (None, Some(output)) if kind != PlaylistOutput::Folder => {
            let name = output.file_stem().map_or_else(
                || "playlist".to_string(),
                |stem| stem.to_string_lossy().into_owned(),
            );
            if opens_a_stream(&name) {
                return Err(RomWeaverError::usage(format!(
                    "output name `{name}` cannot name a file on Windows; leave out `:`"
                )));
            }
            Ok(rule.clean_or_placeholder(&name))
        }
        _ => {
            let first = file_name_of(&discs[0].path);
            checked_game_name(&game_name(&first), rule).ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "cannot name the game from `{first}`; pass --name"
                ))
            })
        }
    }
}

/// Plan renaming the discs `<game> (Disc N)` in the folder they are in, with their track files
/// and same-named companions (such as a LibCrypt `.sbi`), and the playlist beside them. The
/// browser carries it out, so the plan refuses anything a rename could lose or overwrite.
fn plan_rename_in_place(args: &PlaylistCommand) -> Result<PlaylistJob> {
    let copies_discs =
        args.layout.unwrap_or_default() != PlaylistLayout::Flat || args.rename || args.compress;
    if args.output.is_some() || copies_discs || args.flat {
        return Err(RomWeaverError::usage(
            "renaming in place writes the playlist beside the discs; drop --output, --layout, --rename, --compress, and --flat",
        ));
    }
    check_inputs_are_files("playlist", &args.input)?;
    check_no_input_is_msu1(&args.input)?;
    let discs = plan_playlist(&args.input, !args.no_sort, true, &args.staged_paths)?;
    let folder = discs[0]
        .path
        .parent()
        .unwrap_or_else(|| Path::new(""))
        .to_path_buf();
    check_discs_share_folder(&discs, &folder)?;
    let game = fit_game_name(
        &resolve_game_name(args, PlaylistOutput::M3u, &discs)?,
        &discs,
        true,
    );
    // After naming the game, which comes from the first disc by its current number.
    let discs = order_by_new_number(discs, !args.no_sort)?;
    let options = BundleOptions {
        layout: PlaylistLayout::Flat,
        rename: true,
        compress: None,
    };
    let (lines, entries) = plan_bundle(&discs, &game, options)?;
    let entries = unique_entries(entries)?;
    let (mut renames, mut sources) = disc_renames(&entries)?;
    let folder_names = folder_file_names(&folder)?;
    for (path, companion) in companion_renames(&folder, &folder_names, &sources, &renames)? {
        sources.insert(path);
        renames.push(companion);
    }
    let playlist_name = format!("{game}.m3u");
    let others = names_outside_renames(&folder, &folder_names, &sources);
    check_rename_targets(&renames, &playlist_name, &others)?;
    debug!(
        discs = discs.len(),
        renames = renames.len(),
        "planned renaming the discs in place"
    );
    Ok(PlaylistJob {
        kind: PlaylistOutput::M3u,
        output: folder.join(&playlist_name),
        playlist_name,
        lines,
        discs: planned_discs(&discs, true)?,
        entries: Vec::new(),
        renames,
        ops: Vec::new(),
        mode: TransferMode::Move,
    })
}

fn check_discs_share_folder(discs: &[PlannedDisc], folder: &Path) -> Result<()> {
    for path in discs.iter().flat_map(|disc| {
        std::iter::once(&disc.path).chain(disc.companions.iter().map(|companion| &companion.source))
    }) {
        if path.parent() != Some(folder) {
            return Err(RomWeaverError::Validation(format!(
                "renaming in place needs every disc and track file in one folder; `{}` is in another",
                path.display()
            )));
        }
    }
    Ok(())
}

/// The renames of the planned disc and track files, and the set of files they rename.
fn disc_renames(entries: &[BundleEntry]) -> Result<(Vec<PlaylistRename>, HashSet<PathBuf>)> {
    let mut sources: HashSet<PathBuf> = HashSet::new();
    let mut renames = Vec::with_capacity(entries.len());
    for entry in entries {
        let (source, text) = match &entry.source {
            BundleSource::File(source) => (source, None),
            BundleSource::Sheet { source, text } => (source, Some(text.clone())),
            // Renaming in place refuses --compress.
            BundleSource::Text(_) | BundleSource::Compressed(_) => continue,
        };
        if !sources.insert(source.clone()) {
            return Err(RomWeaverError::Validation(format!(
                "`{}` belongs to two discs, so it cannot take both names",
                file_name_of(source)
            )));
        }
        renames.push(PlaylistRename {
            from: source.display().to_string(),
            to: entry.path.clone(),
            text,
        });
    }
    Ok((renames, sources))
}

/// The sorted names of the files directly in `folder`.
fn folder_file_names(folder: &Path) -> Result<Vec<String>> {
    let mut folder_names = Vec::new();
    for item in fs::read_dir(folder).io_op(IoOp::ReadDir, folder)? {
        let item = item.io_op(IoOp::ReadDir, folder)?;
        if item
            .file_type()
            .io_op(IoOp::Inspect, item.path())?
            .is_file()
        {
            folder_names.push(item.file_name().to_string_lossy().into_owned());
        }
    }
    folder_names.sort();
    Ok(folder_names)
}

/// A file sharing a renamed file's name, such as `Game.sbi` beside `Game.cue`, follows it. Maps
/// each old lowercase stem to its new stem, or to `None` when its files get different new stems.
fn renamed_stems(renames: &[PlaylistRename]) -> HashMap<String, Option<String>> {
    let mut new_stems: HashMap<String, Option<String>> = HashMap::new();
    for rename in renames {
        let old = file_name_of(Path::new(&rename.from));
        let new_stem = stem_of(&rename.to).to_string();
        new_stems
            .entry(stem_of(&old).to_ascii_lowercase())
            .and_modify(|stem| {
                if stem.as_deref() != Some(new_stem.as_str()) {
                    *stem = None;
                }
            })
            .or_insert(Some(new_stem));
    }
    new_stems
}

/// The renames of the same-named companions in `folder` that follow a renamed disc or track
/// file, each with the companion's path.
fn companion_renames(
    folder: &Path,
    folder_names: &[String],
    sources: &HashSet<PathBuf>,
    renames: &[PlaylistRename],
) -> Result<Vec<(PathBuf, PlaylistRename)>> {
    let new_stems = renamed_stems(renames);
    let mut companions = Vec::new();
    for name in folder_names {
        let path = folder.join(name);
        let extension = &name[stem_of(name).len()..];
        if sources.contains(&path)
            || extension.eq_ignore_ascii_case(".m3u")
            || extension.eq_ignore_ascii_case(".m3u8")
        {
            continue;
        }
        let Some(new_stem) = new_stems.get(&stem_of(name).to_ascii_lowercase()) else {
            continue;
        };
        let Some(new_stem) = new_stem else {
            return Err(RomWeaverError::Validation(format!(
                "`{name}` shares its name with files that get different names; rename it first"
            )));
        };
        trace!(file = %name, "renaming a same-named companion with its disc");
        let rename = PlaylistRename {
            from: path.display().to_string(),
            to: format!("{new_stem}{extension}"),
            text: None,
        };
        companions.push((path, rename));
    }
    Ok(companions)
}

/// The lowercase names of the files in `folder` that the plan does not rename.
fn names_outside_renames(
    folder: &Path,
    folder_names: &[String],
    sources: &HashSet<PathBuf>,
) -> HashSet<String> {
    folder_names
        .iter()
        .filter(|name| !sources.contains(&folder.join(name)))
        .map(|name| name.to_ascii_lowercase())
        .collect()
}

/// Refuse a new name, the playlist's included, that an untouched file already has or that two
/// files would share.
fn check_rename_targets(
    renames: &[PlaylistRename],
    playlist_name: &str,
    others: &HashSet<String>,
) -> Result<()> {
    let mut targets = HashSet::new();
    for target in renames
        .iter()
        .map(|rename| rename.to.as_str())
        .chain(std::iter::once(playlist_name))
    {
        let folded = target.to_ascii_lowercase();
        if others.contains(&folded) {
            return Err(RomWeaverError::Validation(format!(
                "`{target}` already exists beside the discs; move it away first"
            )));
        }
        if !targets.insert(folded) {
            return Err(RomWeaverError::Validation(format!(
                "two files would both be named `{target}`; rename one of them"
            )));
        }
    }
    Ok(())
}

/// Validate a `playlist` request and decide every file it writes, without writing any.
/// `containers` picks each disc's format under `--compress`.
pub(super) fn plan_job(
    args: &PlaylistCommand,
    containers: &ContainerRegistry,
) -> Result<PlaylistJob> {
    if args.rename_in_place {
        return plan_rename_in_place(args);
    }
    let kind = checked_output_kind(args)?;
    let mode = checked_mode(args, kind)?;
    check_inputs_are_files("playlist", &args.input)?;
    let renames_in_place = kind == PlaylistOutput::M3u && args.rename;
    // A lone playlist leaves its files where they are.
    if kind != PlaylistOutput::M3u || args.rename {
        check_no_input_is_msu1(&args.input)?;
    }
    let discs = plan_playlist(
        &args.input,
        !args.no_sort,
        kind != PlaylistOutput::M3u || renames_in_place,
        &args.staged_paths,
    )?;
    let game = fit_game_name(&resolve_game_name(args, kind, &discs)?, &discs, args.rename);
    // After naming the game, which comes from the first disc by its current number.
    let discs = order_by_new_number(discs, args.sorts_by_new_number())?;
    if renames_in_place {
        return plan_disc_rename(DiscRename {
            discs,
            game: &game,
            destination: None,
            playlist: args
                .output
                .clone()
                .map_or(RenamedPlaylist::Named, RenamedPlaylist::At),
            flat: args.flat,
            mode,
            force: Some(args.force),
        });
    }
    let output = args.output.clone().unwrap_or_else(|| {
        discs[0]
            .path
            .parent()
            .unwrap_or_else(|| Path::new(""))
            .join(format!("{game}.m3u"))
    });
    if kind != PlaylistOutput::Folder {
        check_file_output_is_free(&args.input, &output, args.force)?;
    }
    let (lines, entries) = if kind == PlaylistOutput::M3u {
        (m3u_lines(args, &discs, &output)?, Vec::new())
    } else {
        let options = BundleOptions {
            layout: args.layout.unwrap_or_default(),
            rename: args.rename,
            compress: args.compress.then_some(containers),
        };
        let (lines, entries) = plan_bundle(&discs, &game, options)?;
        (lines, unique_entries(entries)?)
    };
    check_lines_are_unique(&lines)?;
    if kind == PlaylistOutput::Folder {
        check_output_folder(&output)?;
    }
    check_entries_are_readable(&entries)?;
    let mut ops = match kind {
        PlaylistOutput::M3u => vec![FileOp {
            source: None,
            target: output.clone(),
            content: OpContent::Text(render_m3u(&lines)),
            replaces: false,
        }],
        PlaylistOutput::Folder => entry_ops(&entries, Some(&output))?,
        PlaylistOutput::Zip => Vec::new(),
    };
    relocate::check(&mut ops, mode, Some(args.force))?;
    check_no_unlisted_track_is_replaced(&discs, &ops)?;
    debug!(
        ?kind,
        ?mode,
        layout = ?args.layout,
        rename = args.rename,
        compress = args.compress,
        discs = discs.len(),
        files = entries.len(),
        "planned playlist"
    );
    let playlist_name = if kind == PlaylistOutput::M3u {
        file_name_of(&output)
    } else {
        format!("{game}.m3u")
    };
    Ok(PlaylistJob {
        kind,
        output,
        playlist_name,
        lines,
        discs: planned_discs(&discs, args.rename)?,
        entries,
        renames: Vec::new(),
        ops,
        mode,
    })
}

/// How the discs reach a new name or folder. A `.zip` and `--compress` write new files, so they
/// only copy.
fn checked_mode(args: &PlaylistCommand, kind: PlaylistOutput) -> Result<TransferMode> {
    if kind == PlaylistOutput::Zip || args.compress {
        if matches!(args.mode, Some(TransferMode::Move | TransferMode::Hardlink)) {
            return Err(RomWeaverError::usage(
                "a .zip --output and --compress write new files and leave the originals; drop --mode or pass --mode copy",
            ));
        }
        return Ok(TransferMode::Copy);
    }
    // A lone playlist leaves the discs where they are.
    if kind == PlaylistOutput::M3u && !args.rename {
        if args.mode.is_some() {
            return Err(RomWeaverError::usage(
                "--mode has nothing to move, copy, or link for a .m3u playlist; add --rename or a folder --output, or drop --mode",
            ));
        }
        return Ok(TransferMode::Copy);
    }
    // A folder output leaves the originals unless asked to move them. The browser's engine run
    // keeps moving within the directory it staged.
    let copies = kind == PlaylistOutput::Folder && !cfg!(target_arch = "wasm32");
    let default = TransferMode::default_for(copies);
    Ok(args.mode.unwrap_or(default))
}

/// The ops that place a bundle's files under `destination`, or without one beside each disc.
fn entry_ops(entries: &[BundleEntry], destination: Option<&Path>) -> Result<Vec<FileOp>> {
    let mut ops = Vec::with_capacity(entries.len());
    for (index, entry) in entries.iter().enumerate() {
        let target = folder_target(destination.unwrap_or(&entry.disc_folder), &entry.path);
        let (source, content) = match &entry.source {
            BundleSource::File(source) => (Some(source.clone()), OpContent::Source),
            BundleSource::Text(text) => (None, OpContent::Text(text.clone())),
            // A sheet that already names its tracks keeps its bytes.
            BundleSource::Sheet { source, text } => {
                let unchanged = fs::read(source).io_op(IoOp::Open, source)? == text.as_bytes();
                let content = if unchanged {
                    OpContent::Source
                } else {
                    OpContent::Text(text.clone())
                };
                (Some(source.clone()), content)
            }
            BundleSource::Compressed(_) => (None, OpContent::Generated(index)),
        };
        ops.push(FileOp {
            source,
            target,
            content,
            replaces: false,
        });
    }
    Ok(ops)
}

/// Where a disc rename writes its playlist.
pub(super) enum RenamedPlaylist {
    None,
    /// `<game>.m3u` beside the renamed discs.
    Named,
    At(PathBuf),
}

/// Discs to name `<game> (Disc N)`, in `destination` or each in its own folder.
struct DiscRename<'a> {
    discs: Vec<PlannedDisc>,
    game: &'a str,
    destination: Option<PathBuf>,
    playlist: RenamedPlaylist,
    /// List each disc by its bare file name.
    flat: bool,
    mode: TransferMode,
    force: Option<bool>,
}

/// The disc rename `rename` asks for.
pub(super) fn plan_rename_command(
    args: &RenameCommand,
    game: &str,
    mode: TransferMode,
) -> Result<PlaylistJob> {
    let game =
        checked_game_name(game, args.file_names.rule()).ok_or_else(|| unusable_name_error(game))?;
    check_inputs_are_files("rename", &args.input)?;
    let discs = order_by_new_number(
        plan_playlist(&args.input, true, true, &BTreeMap::new())?,
        true,
    )?;
    let game = fit_game_name(&game, &discs, true);
    plan_disc_rename(DiscRename {
        discs,
        game: &game,
        destination: args.output.clone(),
        playlist: if args.playlist {
            RenamedPlaylist::Named
        } else {
            RenamedPlaylist::None
        },
        flat: false,
        mode,
        force: Some(args.force),
    })
}

/// A file name in lower case without its extension and ` (Track N)`: what the tracks of one disc
/// share.
fn track_set_name(path: &Path) -> String {
    let file_name = file_name_of(path).to_lowercase();
    // macOS can give a name decomposed (NFD) where a typed name is composed (NFC). The browser
    // build has no `--force` and leaves the normalization tables out.
    #[cfg(not(target_arch = "wasm32"))]
    let file_name: String = file_name.nfc().collect();
    let stem = stem_of(&file_name);
    let numbered = stem
        .strip_suffix(')')
        .and_then(|stem| stem.rsplit_once(" (track "))
        .filter(|(_, number)| !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()));
    numbered.map_or(stem, |(name, _)| name).to_string()
}

/// Refuse to replace an unlisted file in a disc's folder that is named like the disc or its tracks.
/// It may be a track the sheet lost. `--force` does not lift this.
fn check_no_unlisted_track_is_replaced(discs: &[PlannedDisc], ops: &[FileOp]) -> Result<()> {
    for disc in discs {
        let tracks: Vec<&Path> = disc
            .companions
            .iter()
            .filter(|companion| companion.reference.is_some())
            .map(|companion| companion.source.as_path())
            .collect();
        let names: HashSet<String> = std::iter::once(disc.path.as_path())
            .chain(tracks.iter().copied())
            .map(track_set_name)
            .collect();
        let folder = weave_apply::parent_dir(&disc.path);
        let replaced_tracks = ops.iter().filter(|op| {
            op.replaces
                && op
                    .source
                    .as_deref()
                    .is_some_and(|source| tracks.contains(&source))
        });
        for op in replaced_tracks {
            // A file another op reads is moved to a new name, not lost.
            let is_read = ops
                .iter()
                .filter_map(|other| other.source.as_deref())
                .any(|source| rom_weaver_core::paths_refer_to_same_file(source, &op.target));
            let is_beside_disc = rom_weaver_core::paths_refer_to_same_file(
                &weave_apply::parent_dir(&op.target),
                &folder,
            );
            if !is_read && is_beside_disc && names.contains(&track_set_name(&op.target)) {
                return Err(RomWeaverError::Validation(format!(
                    "`{}` is named like a track of `{}`, which does not list it, so replacing it would lose it; move it away first",
                    op.target.display(),
                    disc.path.display()
                )));
            }
        }
    }
    Ok(())
}

/// The one folder every disc is in, where `<game>.m3u` goes without `--output`.
fn shared_disc_folder(discs: &[PlannedDisc]) -> Result<PathBuf> {
    let folder = weave_apply::parent_dir(&discs[0].path);
    for disc in discs {
        if !is_same_path(&weave_apply::parent_dir(&disc.path), &folder) {
            return Err(RomWeaverError::Validation(format!(
                "the discs are in different folders, so the playlist has no one folder; `{}` is in another; pass -o",
                disc.path.display()
            )));
        }
    }
    Ok(folder)
}

fn plan_disc_rename(request: DiscRename) -> Result<PlaylistJob> {
    let DiscRename {
        discs,
        game,
        destination,
        playlist,
        flat,
        mode,
        force,
    } = request;
    let options = BundleOptions {
        layout: PlaylistLayout::Flat,
        rename: true,
        compress: None,
    };
    let (_, entries) = plan_bundle(&discs, game, options)?;
    let entries = unique_entries(entries)?;
    // The first entry is the playlist, then one entry for each disc.
    let mut ops = entry_ops(&entries[1..], destination.as_deref())?;
    let playlist = match playlist {
        RenamedPlaylist::None => None,
        RenamedPlaylist::Named => {
            let folder = match destination {
                Some(folder) => folder,
                None => shared_disc_folder(&discs)?,
            };
            Some(folder.join(format!("{game}.m3u")))
        }
        RenamedPlaylist::At(path) => Some(path),
    };
    let folder = playlist
        .as_deref()
        .map_or_else(|| PathBuf::from("."), weave_apply::parent_dir);
    let mut lines = Vec::with_capacity(discs.len());
    for op in &ops[..discs.len()] {
        lines.push(if flat || playlist.is_none() {
            file_name_of(&op.target)
        } else {
            relative_playlist_path(&folder, &op.target)?
        });
    }
    check_lines_are_unique(&lines)?;
    let renames = ops
        .iter()
        .filter_map(|op| {
            let source = op
                .source
                .as_ref()
                .filter(|source| !is_same_path(source, &op.target))?;
            Some(PlaylistRename {
                from: source.display().to_string(),
                to: file_name_of(&op.target),
                text: match &op.content {
                    OpContent::Text(text) => Some(text.clone()),
                    OpContent::Source | OpContent::Generated(_) => None,
                },
            })
        })
        .collect();
    if let Some(path) = &playlist {
        ops.push(FileOp {
            source: None,
            target: path.clone(),
            content: OpContent::Text(render_m3u(&lines)),
            replaces: false,
        });
    }
    relocate::check(&mut ops, mode, force)?;
    check_no_unlisted_track_is_replaced(&discs, &ops)?;
    debug!(
        discs = discs.len(),
        files = ops.len(),
        ?mode,
        "planned disc rename"
    );
    let output = playlist.unwrap_or_default();
    Ok(PlaylistJob {
        kind: PlaylistOutput::M3u,
        playlist_name: format!("{game}.m3u"),
        output,
        lines,
        discs: planned_discs(&discs, true)?,
        entries: Vec::new(),
        renames,
        ops,
        mode,
    })
}

/// The output kind `--output` names (a lone `.m3u` without it), after refusing options that
/// kind cannot honor.
fn checked_output_kind(args: &PlaylistCommand) -> Result<PlaylistOutput> {
    let kind = match &args.output {
        Some(output) => PlaylistOutput::from_path(output)?,
        None => PlaylistOutput::M3u,
    };
    if kind == PlaylistOutput::M3u
        && (args.layout.unwrap_or_default() != PlaylistLayout::Flat || args.compress)
    {
        return Err(RomWeaverError::usage(
            "--layout and --compress copy the discs, so they need a .zip or folder --output",
        ));
    }
    if kind != PlaylistOutput::Zip && args.codec.is_some() {
        return Err(RomWeaverError::usage(
            "--codec sets a .zip's compression, so it needs a .zip --output",
        ));
    }
    if kind == PlaylistOutput::M3u && args.output.is_some() && args.name.is_some() {
        return Err(RomWeaverError::usage(
            "the .m3u --output already names the playlist; drop --name",
        ));
    }
    Ok(kind)
}

/// Refuse a file output that is one of the inputs, or that already exists without `--force`.
pub(super) fn check_file_output_is_free(
    inputs: &[PathBuf],
    output: &Path,
    force: bool,
) -> Result<()> {
    if let Some(input) = inputs
        .iter()
        .find(|input| rom_weaver_core::paths_refer_to_same_file(input, output))
    {
        return Err(RomWeaverError::Validation(format!(
            "playlist output and input `{}` are the same file",
            input.display()
        )));
    }
    CliApp::check_tool_output_available(output, force)
}

/// The playlist lines of a lone `.m3u`: each disc's file name with `--flat`, else its path
/// relative to the playlist's folder.
fn m3u_lines(args: &PlaylistCommand, discs: &[PlannedDisc], output: &Path) -> Result<Vec<String>> {
    let output_dir = output
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let mut lines = Vec::with_capacity(discs.len());
    for disc in discs {
        lines.push(if args.flat {
            file_name_of(&disc.path)
        } else {
            relative_playlist_path(output_dir, &disc.path)?
        });
    }
    Ok(lines)
}

fn check_lines_are_unique(lines: &[String]) -> Result<()> {
    if let Some(duplicate) = lines.iter().enumerate().find_map(|(index, line)| {
        lines[..index]
            .iter()
            .any(|earlier| earlier.eq_ignore_ascii_case(line))
            .then_some(line)
    }) {
        return Err(RomWeaverError::Validation(format!(
            "two discs share the name `{duplicate}`; rename one so each playlist line is unique"
        )));
    }
    Ok(())
}

/// Refuse a folder output that is, or sits under, a file.
fn check_output_folder(output: &Path) -> Result<()> {
    let folder: PathBuf = output.components().collect();
    if let Some(file) = folder
        .ancestors()
        .find(|dir| !dir.as_os_str().is_empty() && dir.exists())
        .filter(|dir| !dir.is_dir())
    {
        return Err(RomWeaverError::Validation(format!(
            "`{}` is a file, so it cannot hold the --output folder",
            file.display()
        )));
    }
    Ok(())
}

fn check_entries_are_readable(entries: &[BundleEntry]) -> Result<()> {
    let sources = entries.iter().flat_map(|entry| match &entry.source {
        BundleSource::File(source) => vec![source],
        BundleSource::Compressed(compressed) => std::iter::once(&compressed.disc)
            .chain(&compressed.tracks)
            .collect(),
        BundleSource::Text(_) | BundleSource::Sheet { .. } => Vec::new(),
    });
    for source in sources {
        // Name an unreadable disc or track file before anything is written.
        fs::File::open(source).io_op(IoOp::Open, source)?;
    }
    Ok(())
}

/// The sheet or image `compress` reads for a [`CompressedDisc`]. It is the disc, or a temporary
/// copy of its rewritten sheet that drop removes.
struct DiscInput {
    path: PathBuf,
    temporary: bool,
}

impl DiscInput {
    fn new(compressed: &CompressedDisc, context: &OperationContext) -> Result<Self> {
        let Some(text) = &compressed.sheet else {
            return Ok(Self {
                path: compressed.disc.clone(),
                temporary: false,
            });
        };
        let extension = compressed
            .disc
            .extension()
            .and_then(|extension| extension.to_str());
        let input = Self {
            path: context.temp_paths().next_path("playlist", extension),
            temporary: true,
        };
        if let Some(parent) = input.path.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        fs::write(&input.path, text).io_op(IoOp::Write, &input.path)?;
        Ok(input)
    }
}

impl Drop for DiscInput {
    fn drop(&mut self) {
        if self.temporary {
            let _ = fs::remove_file(&self.path);
        }
    }
}

/// Write a file output through `write`. With `force` a file already there stays as it was until
/// the new one is complete. A cancelled run removes a new file; `write` removes one it could not
/// finish.
pub(super) fn write_file_output(
    output: &Path,
    force: bool,
    write: impl FnOnce(&Path) -> Result<()>,
) -> Result<()> {
    if fs::symlink_metadata(output).is_ok() {
        // Checked again, because the file can appear after the plan.
        CliApp::check_tool_output_available(output, force)?;
    }
    write_staged_output(output, write)?;
    rom_weaver_core::complete_in_progress_output(output);
    Ok(())
}

/// Write `output` through `write`, keeping an existing file until the new one is complete. A new
/// file stays registered for cancel cleanup, so the caller decides when it is finished.
pub(super) fn write_staged_output(
    output: &Path,
    write: impl FnOnce(&Path) -> Result<()>,
) -> Result<()> {
    let staged = StagedOutput::new(output)?;
    if fs::symlink_metadata(output).is_err() {
        rom_weaver_core::register_in_progress_output(output);
    }
    debug!(output = %output.display(), staged = staged.is_staged(), "writing output");
    write(staged.path())?;
    // Flushing can take a while, and a Ctrl-C during it counts too.
    staged.sync()?;
    // A Ctrl-C after the last write ends the run, and the registry removes a new output. So a
    // cancelled run never keeps it.
    rom_weaver_core::process_cancellation_token().check()?;
    staged.commit()
}

pub(super) fn playlist_failure(error: RomWeaverError) -> OperationReport {
    OperationReport::failed_with_error(
        OperationFamily::Command,
        Some(PLAYLIST_FORMAT.to_string()),
        "playlist",
        error,
        None,
    )
}

impl CliApp {
    pub(super) fn run_playlist(&self, args: PlaylistCommand) -> AppRunOutcome {
        let command = "playlist";
        match args.lpl_job() {
            Ok(Some(job)) => return self.run_lpl(job),
            Ok(None) => {}
            Err(error) => return self.finish(command, playlist_failure(error)),
        }
        for input in &args.input {
            if let Some(report) =
                self.require_readable_file(OperationFamily::Command, None, input, None)
            {
                return self.finish(command, report);
            }
        }
        let report = self.build_playlist(&args).unwrap_or_else(playlist_failure);
        self.finish(command, report)
    }

    fn build_playlist(&self, args: &PlaylistCommand) -> Result<OperationReport> {
        if args.rename_in_place {
            return Err(RomWeaverError::Validation(
                "renaming in place runs only as a dry run; the browser renames the files"
                    .to_string(),
            ));
        }
        let job = plan_job(args, &self.containers)?;
        self.check_playlist_discs_compress(&job)?;
        let thread_execution = None;
        self.emit_running(
            OperationLabel {
                command: "playlist",
                family: OperationFamily::Command,
                format: Some(PLAYLIST_FORMAT),
            },
            "playlist",
            format!("writing playlist of {} disc(s)", job.lines.len()),
            None,
            thread_execution.clone(),
        );
        let writes = job.writes();
        // The writers' errors name no path, so a denied folder is reported here first.
        if job.kind == PlaylistOutput::Zip || (job.kind == PlaylistOutput::M3u && !args.rename) {
            let parent = job
                .output
                .parent()
                .filter(|parent| !parent.as_os_str().is_empty())
                .unwrap_or_else(|| Path::new("."));
            super::path_access::check_writable_dir(parent)?;
        }
        let mut warnings = Vec::new();
        if job.kind == PlaylistOutput::Zip {
            write_file_output(&job.output, args.force, |output| {
                let is_new = fs::symlink_metadata(output).is_err();
                let written =
                    self.write_playlist_zip(&job, output, args.codec.clone(), args.threads);
                if written.is_err() && is_new {
                    // Nothing was here before, so this is the run's partial ZIP.
                    let _ = fs::remove_file(output);
                }
                written
            })?;
        } else {
            let context = self.context(args.threads);
            let compress_disc = |index: usize, target: &Path| match &job.entries[index].source {
                BundleSource::Compressed(compressed) => {
                    self.compress_playlist_disc(compressed, target, &context)
                }
                _ => Ok(()),
            };
            warnings = relocate::apply(
                &job.ops,
                job.mode,
                &compress_disc,
                &relocate::NATIVE_FILE_CALLS,
            )?;
        }
        let playlist = match job.kind {
            PlaylistOutput::Folder => &writes[0],
            _ => &job.output,
        };
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some(PLAYLIST_FORMAT.to_string()),
            "playlist",
            format!(
                "wrote `{}` listing {} disc(s)",
                playlist.display(),
                job.lines.len()
            ),
            Some(100.0),
            thread_execution,
        );
        report.details = Some(json!({ "playlist": { "entries": job.lines } }));
        Self::append_report_warnings(&mut report, warnings);
        let kind = match job.kind {
            PlaylistOutput::M3u if writes.len() == 1 => Some("playlist"),
            PlaylistOutput::Zip => Some("archive"),
            PlaylistOutput::M3u | PlaylistOutput::Folder => None,
        };
        Ok(Self::attach_emitted_files_details(report, writes, kind))
    }

    /// Reject a `--codec` the `.zip` handler would reject. A dry run then fails where the real run does.
    pub(super) fn validate_playlist_zip_codec(&self, job: &PlaylistJob, codec: &str) -> Result<()> {
        let handler = self.containers.find_creatable_by_name("zip")?;
        let input = job
            .entries
            .iter()
            .find_map(|entry| match &entry.source {
                BundleSource::File(path)
                | BundleSource::Compressed(CompressedDisc { disc: path, .. }) => Some(path.clone()),
                BundleSource::Text(_) | BundleSource::Sheet { .. } => None,
            })
            .ok_or_else(|| {
                RomWeaverError::Validation("the .zip output holds no disc file".to_string())
            })?;
        let request = ContainerCreateRequest {
            inputs: vec![input],
            archive_names: Some(vec![job.playlist_name.clone()]),
            output: job.output.clone(),
            format: handler.descriptor().name.to_string(),
            codec: Some(codec.to_string()),
            level: None,
            rvz_block_size: None,
            parent: None,
            overwrite: false,
        };
        handler.validate_create(&request, &self.context(ThreadBudget::default()))
    }

    /// Refuse a disc that `compress` cannot store in its format. A CHD must hold a CD, GD-ROM,
    /// or DVD, and an RVZ must pass the RVZ writer's check. The error gives `compress`'s reason
    /// when it has one.
    pub(super) fn check_playlist_discs_compress(&self, job: &PlaylistJob) -> Result<()> {
        let context = self.context(ThreadBudget::default());
        for entry in &job.entries {
            let BundleSource::Compressed(compressed) = &entry.source else {
                continue;
            };
            let input = DiscInput::new(compressed, &context)?;
            let mode = match compressed.format {
                DiscFormat::Chd => Self::chd_create_mode_for_path(&input.path),
                DiscFormat::Rvz => None,
            };
            if matches!(mode, Some("cd" | "gd" | "dvd")) {
                continue;
            }
            let handler = self
                .containers
                .find_creatable_by_name(compressed.format.name())?;
            let request =
                Self::default_compress_request(handler.as_ref(), &input.path, &job.output);
            // `compress` says why it cannot read a sheet or image.
            let reason = match (
                handler.validate_create(&request, &context),
                compressed.format,
            ) {
                (Err(RomWeaverError::Validation(reason)), _) => reason,
                (Err(error), _) => return Err(error),
                (Ok(()), DiscFormat::Rvz) => continue,
                // `compress` stores other files as raw or hard-disk CHDs, which Compress does not
                // offer.
                (Ok(()), DiscFormat::Chd) => {
                    "it is not a CD, GD-ROM, or DVD image such as a .cue, .gdi, or .iso".to_string()
                }
            };
            trace!(disc = %compressed.disc.display(), format = ?compressed.format, ?mode, "playlist disc cannot be compressed");
            return Err(RomWeaverError::Validation(format!(
                "--compress cannot compress `{}` to {}: {reason}",
                file_name_of(&compressed.disc),
                compressed.format.name().to_ascii_uppercase()
            )));
        }
        Ok(())
    }

    /// The request `compress` makes for `input` with its default codecs and level.
    fn default_compress_request(
        handler: &dyn ContainerHandler,
        input: &Path,
        output: &Path,
    ) -> ContainerCreateRequest {
        let format = handler.descriptor().name.to_string();
        let level = Self::resolve_compression_level_for_profile(
            &format,
            None,
            None,
            CompressionLevelProfile::Max,
        );
        ContainerCreateRequest {
            inputs: vec![input.to_path_buf()],
            archive_names: None,
            output: output.to_path_buf(),
            format,
            codec: None,
            level,
            rvz_block_size: None,
            parent: None,
            overwrite: true,
        }
    }

    /// Compress a disc to the file `compress` writes in its format with its default codecs and
    /// level.
    fn compress_playlist_disc(
        &self,
        compressed: &CompressedDisc,
        output: &Path,
        context: &OperationContext,
    ) -> Result<()> {
        let handler = self
            .containers
            .find_creatable_by_name(compressed.format.name())?;
        let input = DiscInput::new(compressed, context)?;
        let request = Self::default_compress_request(handler.as_ref(), &input.path, output);
        self.emit_running(
            OperationLabel {
                command: "playlist",
                family: OperationFamily::Command,
                format: Some(PLAYLIST_FORMAT),
            },
            "compress",
            format!(
                "compressing `{}` to {}",
                file_name_of(&compressed.disc),
                compressed.format.name().to_ascii_uppercase()
            ),
            None,
            None,
        );
        debug!(disc = %compressed.disc.display(), format = ?compressed.format, input = %input.path.display(), output = %output.display(), level = ?request.level, "compressing playlist disc");
        handler.create(&request, context).map(|_| ())
    }

    fn write_playlist_zip(
        &self,
        job: &PlaylistJob,
        output: &Path,
        codec: Option<String>,
        threads: ThreadBudget,
    ) -> Result<()> {
        let context = self.context(threads);
        let mut staged = Vec::new();
        let result = (|| {
            let mut inputs = Vec::with_capacity(job.entries.len());
            for entry in &job.entries {
                inputs.push(match &entry.source {
                    BundleSource::File(path) => path.clone(),
                    BundleSource::Compressed(compressed) => {
                        let path = context
                            .temp_paths()
                            .next_path("playlist", Some(compressed.format.name()));
                        if let Some(parent) = path.parent() {
                            fs::create_dir_all(parent)?;
                        }
                        staged.push(path.clone());
                        self.compress_playlist_disc(compressed, &path, &context)?;
                        path
                    }
                    BundleSource::Text(text) | BundleSource::Sheet { text, .. } => {
                        let extension = Path::new(&entry.path)
                            .extension()
                            .and_then(|extension| extension.to_str());
                        let path = context.temp_paths().next_path("playlist", extension);
                        if let Some(parent) = path.parent() {
                            fs::create_dir_all(parent)?;
                        }
                        staged.push(path.clone());
                        fs::write(&path, text)?;
                        path
                    }
                });
            }
            let handler = self.containers.find_creatable_by_name("zip")?;
            let request = ContainerCreateRequest {
                inputs,
                archive_names: Some(job.entries.iter().map(|entry| entry.path.clone()).collect()),
                output: output.to_path_buf(),
                format: handler.descriptor().name.to_string(),
                codec,
                level: None,
                rvz_block_size: None,
                parent: None,
                overwrite: true,
            };
            handler.create(&request, &context).map(|_| ())
        })();
        for path in &staged {
            let _ = fs::remove_file(path);
        }
        result
    }
}

#[cfg(test)]
#[path = "../tests/unit/playlist.rs"]
mod tests;
