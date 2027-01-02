//! Lightweight disc-sheet reference enumeration.
//!
//! Purely enumerates files referenced by `.cue` and `.gdi` sheets without disc
//! geometry or filesystem access. The app needs this smaller view for staging
//! and `--target` matching before track files exist; full geometry remains in
//! the container layer.

use std::ops::Range;
use std::path::{Path, PathBuf};

use crate::error::{Result, RomWeaverError};

/// The 0-based column of the track file name on a GDI track line.
const GDI_FILE_FIELD: usize = 4;

/// The kind of disc sheet, distinguished by extension.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiscSheetKind {
    /// A CD-ROM `.cue` sheet.
    Cue,
    /// A GD-ROM `.gdi` sheet.
    Gdi,
}

/// The data files a disc sheet references, in declaration order with duplicates
/// removed (a single `FILE` can back several `TRACK`s).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscSheetRefs {
    /// Whether this came from a `.cue` or a `.gdi`.
    pub kind: DiscSheetKind,
    /// The sheet that was parsed.
    pub sheet_path: PathBuf,
    /// Referenced data-file names exactly as written in the sheet (no path
    /// resolution), in order, de-duplicated.
    pub referenced_files: Vec<String>,
}

/// Split `text` into its leading byte order mark, if it has one, and the rest.
pub fn split_byte_order_mark(text: &str) -> (&str, &str) {
    let rest = text.strip_prefix('\u{feff}').unwrap_or(text);
    text.split_at(text.len() - rest.len())
}

/// The CUE line that opens a GD-ROM's single-density area.
pub const CUE_SINGLE_DENSITY_MARKER: &str = "REM SINGLE-DENSITY AREA";
/// The CUE line that opens a GD-ROM's high-density area.
pub const CUE_HIGH_DENSITY_MARKER: &str = "REM HIGH-DENSITY AREA";

/// Whether `line` is the `REM` comment `marker`, ignoring letter case, the whitespace after
/// `REM`, and trailing text.
pub fn is_cue_rem_marker(line: &str, marker: &str) -> bool {
    let area = marker.trim_start_matches("REM ");
    line.trim_start()
        .split_once(char::is_whitespace)
        .is_some_and(|(keyword, rest)| {
            keyword.eq_ignore_ascii_case("REM")
                && rest
                    .trim_start()
                    .get(..area.len())
                    .is_some_and(|start| start.eq_ignore_ascii_case(area))
        })
}

/// Classify `path` as a disc sheet by its extension. Returns `None` for any
/// other input (a plain ROM, an archive, ...).
pub fn detect_disc_sheet(path: &Path) -> Option<DiscSheetKind> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    match extension.as_str() {
        "cue" => Some(DiscSheetKind::Cue),
        "gdi" => Some(DiscSheetKind::Gdi),
        _ => None,
    }
}

/// Parse a `.cue`/`.gdi` and return the ordered, de-duplicated list of data
/// files it references. Does no frame math and does **not** require the
/// referenced files to exist.
///
/// Returns an error if `path` is not a recognized disc sheet or if the sheet is
/// malformed (missing `FILE` name, empty/invalid `.gdi`).
pub fn enumerate_disc_sheet_refs(path: &Path) -> Result<DiscSheetRefs> {
    let (kind, referenced_files) = read_disc_sheet_refs(path, push_unique)?;
    Ok(DiscSheetRefs {
        kind,
        sheet_path: path.to_path_buf(),
        referenced_files,
    })
}

/// Read every declared filename, preserving repeated names and case variants.
/// Source protection MUST keep these names distinct until filesystem identity is checked.
pub fn enumerate_disc_sheet_file_names(path: &Path) -> Result<Vec<String>> {
    read_disc_sheet_refs(path, |out, name| out.push(name.to_string())).map(|(_, names)| names)
}

fn read_disc_sheet_refs(
    path: &Path,
    collect: fn(&mut Vec<String>, &str),
) -> Result<(DiscSheetKind, Vec<String>)> {
    let kind = detect_disc_sheet(path).ok_or_else(|| {
        RomWeaverError::Validation(format!(
            "`{}` is not a disc sheet (.cue/.gdi)",
            path.display()
        ))
    })?;
    let text = std::fs::read_to_string(path)?;
    let referenced_files = match kind {
        DiscSheetKind::Cue => enumerate_cue_refs_with(&text, path, collect)?,
        DiscSheetKind::Gdi => enumerate_gdi_refs_with(&text, path, collect)?,
    };
    Ok((kind, referenced_files))
}

/// Parse sheet text into ordered, de-duplicated references without I/O.
/// `label` is used only in errors.
pub fn parse_disc_sheet_refs_from_text(
    kind: DiscSheetKind,
    text: &str,
    label: &str,
) -> Result<Vec<String>> {
    let path = Path::new(label);
    match kind {
        DiscSheetKind::Cue => enumerate_cue_refs(text, path),
        DiscSheetKind::Gdi => enumerate_gdi_refs(text, path),
    }
}

/// Return the `.gdi` sitting next to a `.cue` (same stem) when it exists. A
/// `.cue` with a sibling `.gdi` is treated as a GD-ROM whose referenced files
/// are the union of both sheets, so callers stage both sheets and both file
/// sets.
pub fn sibling_gdi_path(cue_path: &Path) -> Option<PathBuf> {
    if detect_disc_sheet(cue_path) != Some(DiscSheetKind::Cue) {
        return None;
    }
    let gdi_path = cue_path.with_extension("gdi");
    gdi_path.is_file().then_some(gdi_path)
}

/// Push `name` onto `out` unless an equal name (case-insensitive) is already
/// present, preserving first-seen order.
fn push_unique(out: &mut Vec<String>, name: &str) {
    let lowered = name.to_ascii_lowercase();
    if !out
        .iter()
        .any(|existing| existing.to_ascii_lowercase() == lowered)
    {
        out.push(name.to_string());
    }
}

/// Collect the `FILE "<name>" <TYPE>` references from a cue sheet, in order.
fn enumerate_cue_refs(text: &str, path: &Path) -> Result<Vec<String>> {
    enumerate_cue_refs_with(text, path, push_unique)
}

fn enumerate_cue_refs_with(
    text: &str,
    path: &Path,
    collect: fn(&mut Vec<String>, &str),
) -> Result<Vec<String>> {
    let mut files = Vec::new();
    for raw_line in split_byte_order_mark(text).1.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let keyword_end = line.find(char::is_whitespace).unwrap_or(line.len());
        if !line[..keyword_end].eq_ignore_ascii_case("FILE") {
            continue;
        }
        let remainder = line[keyword_end..].trim_start();
        let (name, _) = split_token(remainder)
            .filter(|(name, _)| !name.is_empty())
            .ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "invalid FILE entry in cue `{}`",
                    path.display()
                ))
            })?;
        collect(&mut files, name);
    }
    if files.is_empty() {
        return Err(RomWeaverError::Validation(format!(
            "cue `{}` does not reference any FILE entries",
            path.display()
        )));
    }
    Ok(files)
}

/// Collect the filename column (5th token) from each track line of a gdi sheet.
fn enumerate_gdi_refs(text: &str, path: &Path) -> Result<Vec<String>> {
    enumerate_gdi_refs_with(text, path, push_unique)
}

fn enumerate_gdi_refs_with(
    text: &str,
    path: &Path,
    collect: fn(&mut Vec<String>, &str),
) -> Result<Vec<String>> {
    let mut files = Vec::new();
    for entry in gdi_track_entries(text, path)? {
        collect(&mut files, entry.name);
    }
    if files.is_empty() {
        return Err(RomWeaverError::Validation(format!(
            "gdi `{}` does not define any tracks",
            path.display()
        )));
    }
    Ok(files)
}

/// One track line of a gdi sheet.
struct GdiTrackEntry<'a> {
    name: &'a str,
    /// The byte offset column; `None` when it is absent or not a number.
    file_offset: Option<u64>,
}

/// Walk the track lines of a gdi sheet after validating its track-count header.
fn gdi_track_entries<'a>(text: &'a str, path: &Path) -> Result<Vec<GdiTrackEntry<'a>>> {
    let mut entries = Vec::new();
    let mut saw_header = false;
    for raw_line in split_byte_order_mark(text).1.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if !saw_header {
            line.parse::<usize>().map_err(|_| {
                RomWeaverError::Validation(format!(
                    "gdi `{}` has an invalid track count header",
                    path.display()
                ))
            })?;
            saw_header = true;
            continue;
        }
        // number, physframeofs, track_type, sector_size, name, file_offset
        let entry = (|| {
            let (_number, rest) = split_token(line)?;
            let (_physframeofs, rest) = split_token(rest)?;
            let (_track_type, rest) = split_token(rest)?;
            let (_sector_size, rest) = split_token(rest)?;
            let (name, rest) = split_token(rest)?;
            let file_offset = split_token(rest).and_then(|(offset, _)| offset.parse().ok());
            (!name.is_empty()).then_some(GdiTrackEntry { name, file_offset })
        })()
        .ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "gdi track entry in `{}` is missing its filename",
                path.display()
            ))
        })?;
        entries.push(entry);
    }
    Ok(entries)
}

/// Read each track's `(file name, file offset)` pair from a `.gdi` sheet, in
/// declaration order. Repeated names are kept. A track whose offset column is
/// missing or not a number is left out.
pub fn enumerate_gdi_file_offsets(path: &Path) -> Result<Vec<(String, u64)>> {
    let text = std::fs::read_to_string(path)?;
    Ok(gdi_track_entries(&text, path)?
        .into_iter()
        .filter_map(|entry| Some((entry.name.to_string(), entry.file_offset?)))
        .collect())
}

/// Split the first whitespace- or quote-delimited token off `text`, returning
/// `(token, remainder)`. Mirrors the cue/gdi tokenizer used by the container
/// crates: a leading `"` quotes a token up to the next `"`.
fn split_token(text: &str) -> Option<(&str, &str)> {
    let trimmed = text.trim_start();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        Some((&rest[..end], &rest[end + 1..]))
    } else {
        let end = trimmed.find(char::is_whitespace).unwrap_or(trimmed.len());
        Some((&trimmed[..end], &trimmed[end..]))
    }
}

/// Token content range plus next-token offset, retaining whitespace and quotes.
/// These are the same boundaries the enumerators in this module use.
pub fn disc_sheet_token_range(text: &str, start: usize) -> Option<(Range<usize>, usize)> {
    let rest = &text[start..];
    let start = start + rest.len() - rest.trim_start().len();
    let rest = &text[start..];
    if let Some(quoted) = rest.strip_prefix('"') {
        let end = start + 1 + quoted.find('"')?;
        Some((start + 1..end, end + 1))
    } else if !rest.is_empty() {
        let end = start + rest.find(char::is_whitespace).unwrap_or(rest.len());
        Some((start..end, end))
    } else {
        None
    }
}

/// Byte range of the 0-based `field` on a GDI track line, if it has one.
pub fn gdi_field_range(line: &str, field: usize) -> Option<Range<usize>> {
    let mut end = 0;
    for _ in 0..field {
        end = disc_sheet_token_range(line, end)
            .map(|(_, end)| end)
            .unwrap_or(line.len());
    }
    disc_sheet_token_range(line, end).map(|(range, _)| range)
}

/// Byte range of the file reference on one sheet line, if it has one.
/// `saw_gdi_header` tracks the GDI track-count line across calls.
pub fn disc_sheet_reference_range(
    kind: DiscSheetKind,
    line: &str,
    saw_gdi_header: &mut bool,
) -> Option<Range<usize>> {
    match kind {
        DiscSheetKind::Cue => disc_sheet_token_range(line, 0).and_then(|(keyword, end)| {
            (!line.trim_start().starts_with('"') && line[keyword].eq_ignore_ascii_case("FILE"))
                .then(|| disc_sheet_token_range(line, end).map(|(range, _)| range))
                .flatten()
        }),
        DiscSheetKind::Gdi if line.trim().is_empty() => None,
        DiscSheetKind::Gdi if !*saw_gdi_header => {
            *saw_gdi_header = true;
            None
        }
        DiscSheetKind::Gdi => gdi_field_range(line, GDI_FILE_FIELD),
    }
}

/// Append `line` with the file reference at `range` replaced by `name`. A name with whitespace gains
/// quotes when the reference had none.
pub fn push_renamed_reference(output: &mut String, line: &str, range: &Range<usize>, name: &str) {
    let quote = !line[..range.start].ends_with('"') && name.contains(char::is_whitespace);
    output.push_str(&line[..range.start]);
    if quote {
        output.push('"');
    }
    output.push_str(name);
    if quote {
        output.push('"');
    }
    output.push_str(&line[range.end..]);
}

/// The sheet `text` with each file reference replaced by `rename(reference)` and every other byte
/// kept.
pub fn rename_disc_sheet_references(
    kind: DiscSheetKind,
    text: &str,
    mut rename: impl FnMut(&str) -> String,
) -> String {
    let (byte_order_mark, lines) = split_byte_order_mark(text);
    let mut output = String::with_capacity(text.len());
    output.push_str(byte_order_mark);
    let mut saw_gdi_header = false;
    for line in lines.split_inclusive('\n') {
        match disc_sheet_reference_range(kind, line, &mut saw_gdi_header) {
            Some(range) => {
                let name = rename(&line[range.clone()]);
                push_renamed_reference(&mut output, line, &range, &name);
            }
            None => output.push_str(line),
        }
    }
    output
}

#[cfg(test)]
#[path = "../tests/unit/disc_sheet.rs"]
mod source_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use assert_fs::prelude::*;

    #[test]
    fn cue_rem_marker_ignores_case_spacing_and_trailing_text() {
        for (line, expected) in [
            ("REM HIGH-DENSITY AREA", true),
            ("  rem \t  High-Density Area (45000)\r\n", true),
            ("REMHIGH-DENSITY AREA", false),
            ("REM SINGLE-DENSITY AREA", false),
            ("REM not the HIGH-DENSITY AREA", false),
            ("REM HIGH-DENSIT\u{e9}", false),
            ("REM", false),
        ] {
            assert_eq!(
                is_cue_rem_marker(line, CUE_HIGH_DENSITY_MARKER),
                expected,
                "{line:?}"
            );
        }
    }

    #[test]
    fn detect_recognizes_cue_and_gdi_case_insensitively() {
        assert_eq!(
            detect_disc_sheet(Path::new("game.cue")),
            Some(DiscSheetKind::Cue)
        );
        assert_eq!(
            detect_disc_sheet(Path::new("game.CUE")),
            Some(DiscSheetKind::Cue)
        );
        assert_eq!(
            detect_disc_sheet(Path::new("game.GDI")),
            Some(DiscSheetKind::Gdi)
        );
        assert_eq!(detect_disc_sheet(Path::new("game.bin")), None);
        assert_eq!(detect_disc_sheet(Path::new("game")), None);
    }

    #[test]
    fn enumerate_cue_collects_files_in_order() {
        let cue = concat!(
            "FILE \"Game (Track 1).bin\" BINARY\n",
            "  TRACK 01 MODE2/2352\n",
            "    INDEX 01 00:00:00\n",
            "FILE \"Game (Track 2).bin\" BINARY\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 00 00:00:00\n",
            "    INDEX 01 00:02:00\n",
        );
        let files = enumerate_cue_refs(cue, Path::new("game.cue")).expect("parse");
        assert_eq!(
            files,
            vec![
                "Game (Track 1).bin".to_string(),
                "Game (Track 2).bin".to_string()
            ]
        );
    }

    #[test]
    fn enumerate_cue_dedupes_repeated_file_and_takes_bareword() {
        let cue = concat!(
            "FILE game.bin BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 00 10:00:00\n",
            "FILE game.bin BINARY\n",
            "  TRACK 03 AUDIO\n",
            "    INDEX 01 20:00:00\n",
        );
        let files = enumerate_cue_refs(cue, Path::new("game.cue")).expect("parse");
        assert_eq!(files, vec!["game.bin".to_string()]);
    }

    #[test]
    fn enumerate_cue_rejects_empty() {
        let error = enumerate_cue_refs("REM nothing here\n", Path::new("game.cue"))
            .expect_err("should reject");
        assert!(matches!(error, RomWeaverError::Validation(_)));
    }

    #[test]
    fn enumerate_gdi_collects_filename_column() {
        let gdi = "2\n1 0 4 2352 track01.bin 0\n2 600 0 2352 track02.raw 0\n";
        let files = enumerate_gdi_refs(gdi, Path::new("game.gdi")).expect("parse");
        assert_eq!(
            files,
            vec!["track01.bin".to_string(), "track02.raw".to_string()]
        );
    }

    #[test]
    fn enumerate_gdi_handles_quoted_filename_with_spaces() {
        let gdi = "1\n1 0 4 2352 \"disc track 01.bin\" 0\n";
        let files = enumerate_gdi_refs(gdi, Path::new("game.gdi")).expect("parse");
        assert_eq!(files, vec!["disc track 01.bin".to_string()]);
    }

    #[test]
    fn enumerate_gdi_rejects_bad_header() {
        let error =
            enumerate_gdi_refs("notanumber\n", Path::new("game.gdi")).expect_err("should reject");
        assert!(matches!(error, RomWeaverError::Validation(_)));
    }

    #[test]
    fn parse_from_text_matches_cue_and_gdi_grammar() {
        let cue = "FILE \"a.bin\" BINARY\n  TRACK 01 MODE1/2352\nFILE \"b.bin\" BINARY\n";
        assert_eq!(
            parse_disc_sheet_refs_from_text(DiscSheetKind::Cue, cue, "game.cue").expect("cue"),
            vec!["a.bin".to_string(), "b.bin".to_string()]
        );
        let gdi = "1\n1 0 4 2352 track01.bin 0\n";
        assert_eq!(
            parse_disc_sheet_refs_from_text(DiscSheetKind::Gdi, gdi, "game.gdi").expect("gdi"),
            vec!["track01.bin".to_string()]
        );
        assert!(
            parse_disc_sheet_refs_from_text(DiscSheetKind::Cue, "REM only\n", "game.cue").is_err()
        );
    }

    #[test]
    fn enumerate_disc_sheet_refs_reads_from_disk() {
        let dir = assert_fs::TempDir::new().expect("tempdir");
        let cue = dir.child("game.cue");
        cue.write_str("FILE \"track01.bin\" BINARY\n  TRACK 01 MODE1/2352\n")
            .expect("write");
        let refs = enumerate_disc_sheet_refs(cue.path()).expect("enumerate");
        assert_eq!(refs.kind, DiscSheetKind::Cue);
        assert_eq!(refs.referenced_files, vec!["track01.bin".to_string()]);
    }

    #[test]
    fn enumerate_rejects_non_sheet() {
        let dir = assert_fs::TempDir::new().expect("tempdir");
        let bin = dir.child("game.bin");
        bin.write_str("not a sheet").expect("write");
        let error = enumerate_disc_sheet_refs(bin.path()).expect_err("should reject");
        assert!(matches!(error, RomWeaverError::Validation(_)));
    }

    #[test]
    fn sibling_gdi_only_for_cue_with_existing_gdi() {
        let dir = assert_fs::TempDir::new().expect("tempdir");
        let cue = dir.child("game.cue");
        cue.write_str("FILE \"game.bin\" BINARY\n")
            .expect("write cue");
        assert_eq!(sibling_gdi_path(cue.path()), None);
        let gdi = dir.child("game.gdi");
        gdi.write_str("1\n1 0 4 2352 game.bin 0\n")
            .expect("write gdi");
        assert_eq!(sibling_gdi_path(cue.path()), Some(gdi.path().to_path_buf()));
        assert_eq!(sibling_gdi_path(dir.child("game.bin").path()), None);
    }
}
