//! Source paths may leave the sheet directory; generated paths must never do so.

use super::{
    DiscFile, DiscSheetKind, IoOp, IoResultExt, Path, PathBuf, Result, RomWeaverError, fs,
};
use crate::path_access::path_basename;
use rom_weaver_core::{CUE_HIGH_DENSITY_MARKER, CUE_SINGLE_DENSITY_MARKER, is_cue_rem_marker};
use std::collections::BTreeSet;

const GDI_SECTOR_SIZE_FIELD: usize = 3;
const GDI_FILE_FIELD: usize = 4;
const COOKED_SECTOR_SIZE: &str = "2048";
const RAW_SECTOR_SIZE: &str = "2352";
const RAW_CUE_TRACK_MODE: &str = "MODE1/2352";

fn portable_file_name(name: &str) -> bool {
    name.is_ascii()
        && !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name
            .chars()
            .any(|c| c.is_control() || "\\/:*?\"<>|".contains(c))
        && !matches!(
            name.split('.')
                .next()
                .unwrap_or_default()
                .trim_end_matches(' ')
                .to_ascii_uppercase()
                .as_str(),
            "CON"
                | "CONIN$"
                | "CONOUT$"
                | "CLOCK$"
                | "PRN"
                | "AUX"
                | "NUL"
                | "COM1"
                | "COM2"
                | "COM3"
                | "COM4"
                | "COM5"
                | "COM6"
                | "COM7"
                | "COM8"
                | "COM9"
                | "LPT1"
                | "LPT2"
                | "LPT3"
                | "LPT4"
                | "LPT5"
                | "LPT6"
                | "LPT7"
                | "LPT8"
                | "LPT9"
        )
}

/// Reserve existing simple ASCII names first so rebasing cannot steal a later
/// track's name. Sheets share this namespace. Non-ASCII source names get ASCII
/// names to avoid filesystem-specific Unicode case and normalization aliases.
pub(super) fn output_names(sheets: &[PathBuf], names: &[String]) -> Vec<String> {
    let mut used: BTreeSet<String> = sheets
        .iter()
        .filter_map(|path| path.file_name())
        .map(|name| name.to_string_lossy().to_lowercase())
        .collect();
    let preserved: Vec<bool> = names
        .iter()
        .map(|name| portable_file_name(name) && used.insert(name.to_ascii_lowercase()))
        .collect();
    names
        .iter()
        .zip(preserved)
        .enumerate()
        .map(|(index, (name, preserve))| {
            if preserve {
                return name.clone();
            }
            let base = path_basename(name);
            if portable_file_name(base) && used.insert(base.to_ascii_lowercase()) {
                return base.to_owned();
            }
            let extension = Path::new(base)
                .extension()
                .and_then(|value| value.to_str())
                .filter(|value| {
                    !value.is_empty()
                        && value.len() <= 32
                        && value.chars().all(|c| c.is_ascii_alphanumeric())
                })
                .unwrap_or("bin");
            for suffix in 0_u64.. {
                let candidate = format!("rom-weaver-track-{}-{suffix}.{extension}", index + 1);
                if used.insert(candidate.to_ascii_lowercase()) {
                    return candidate;
                }
            }
            unreachable!("finite disc references cannot exhaust output names")
        })
        .collect()
}

/// Token content range plus next-token offset, retaining whitespace and quotes.
/// These are the same boundaries used by the core disc-sheet enumerator.
fn token(text: &str, start: usize) -> Option<(std::ops::Range<usize>, usize)> {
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
fn gdi_field_range(line: &str, field: usize) -> Option<std::ops::Range<usize>> {
    let mut end = 0;
    for _ in 0..field {
        end = token(line, end).map(|(_, end)| end).unwrap_or(line.len());
    }
    token(line, end).map(|(range, _)| range)
}

/// Byte range of the file reference on one sheet line, if it has one.
/// `saw_gdi_header` tracks the GDI track-count line across calls.
fn reference_range(
    kind: DiscSheetKind,
    line: &str,
    saw_gdi_header: &mut bool,
) -> Option<std::ops::Range<usize>> {
    match kind {
        DiscSheetKind::Cue => token(line, 0).and_then(|(keyword, end)| {
            (!line.trim_start().starts_with('"') && line[keyword].eq_ignore_ascii_case("FILE"))
                .then(|| token(line, end).map(|(range, _)| range))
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

/// Byte range of the mode (`MODE1/2048`) on a CUE `TRACK` line, if it is one.
fn cue_track_mode_range(line: &str) -> Option<std::ops::Range<usize>> {
    let (keyword, end) = token(line, 0)?;
    if !line[keyword].eq_ignore_ascii_case("TRACK") {
        return None;
    }
    let (_, end) = token(line, end)?;
    token(line, end).map(|(range, _)| range)
}

/// Whether a CUE track mode is neither audio nor a raw MODE1 spelling.
fn cue_mode_needs_raw_declaration(mode: &str) -> bool {
    !["AUDIO", RAW_CUE_TRACK_MODE, "MODE1_RAW"]
        .iter()
        .any(|raw| mode.eq_ignore_ascii_case(raw))
}

/// The edit that declares the line's track raw MODE1/2352, or `None` if it needs none.
fn raw_declaration_edit(
    kind: DiscSheetKind,
    line: &str,
    is_reference: bool,
) -> Option<(std::ops::Range<usize>, &'static str)> {
    match kind {
        DiscSheetKind::Gdi if is_reference => gdi_field_range(line, GDI_SECTOR_SIZE_FIELD)
            .filter(|range| &line[range.clone()] == COOKED_SECTOR_SIZE)
            .map(|range| (range, RAW_SECTOR_SIZE)),
        DiscSheetKind::Cue if !is_reference => cue_track_mode_range(line)
            .filter(|range| cue_mode_needs_raw_declaration(&line[range.clone()]))
            .map(|range| (range, RAW_CUE_TRACK_MODE)),
        _ => None,
    }
}

/// The sheet `text` with the tracks of `is_target` files declared raw MODE1/2352.
/// Audio, raw tracks, and all other bytes stay.
fn declare_raw_sectors(
    kind: DiscSheetKind,
    text: &str,
    is_target: impl Fn(&str) -> bool,
) -> String {
    let (byte_order_mark, lines) = rom_weaver_core::split_byte_order_mark(text);
    let mut output = String::with_capacity(text.len());
    output.push_str(byte_order_mark);
    let mut saw_gdi_header = false;
    let mut in_target = false;
    for line in lines.split_inclusive('\n') {
        let reference = reference_range(kind, line, &mut saw_gdi_header);
        if let Some(range) = &reference {
            in_target = is_target(&line[range.clone()]);
        }
        let edit = in_target
            .then(|| raw_declaration_edit(kind, line, reference.is_some()))
            .flatten();
        let Some((range, replacement)) = edit else {
            output.push_str(line);
            continue;
        };
        output.push_str(&line[..range.start]);
        output.push_str(replacement);
        output.push_str(&line[range.end..]);
    }
    output
}

/// References are matched ignoring case, so a differently-cased reference must
/// be the same file as `file` (case-insensitive filesystem or symlink);
/// otherwise its data would silently be replaced by `file`'s.
fn check_case_alias(source: &Path, name: &str, file: &DiscFile) -> Result<()> {
    if file.name == name {
        return Ok(());
    }
    let alias = super::sheet_directory(source).join(name);
    if !alias.is_file() {
        return Err(RomWeaverError::Validation(format!(
            "disc sheet `{}` references `{name}`, which was not found (differs only by case from `{}`)",
            source.display(),
            file.name
        )));
    }
    if !rom_weaver_core::paths_refer_to_same_file(&alias, &file.path) {
        return Err(RomWeaverError::Validation(format!(
            "disc sheet `{}` references `{}` and `{name}`, which differ only by case but are different files",
            source.display(),
            file.name
        )));
    }
    Ok(())
}

fn sheet_kind(source: &Path) -> Result<DiscSheetKind> {
    super::detect_disc_sheet(source).ok_or_else(|| {
        RomWeaverError::Validation(format!("unrecognized disc sheet `{}`", source.display()))
    })
}

/// The text of the sheet at `source` with each file reference replaced by `rename(reference)`
/// and every other byte kept. A new name with whitespace gains quotes when the reference had none.
/// A GD-ROM CUE loses its byte order mark and gets density markers that chdman can read.
pub(crate) fn rewrite_sheet(
    source: &Path,
    mut rename: impl FnMut(&str) -> Result<String>,
) -> Result<String> {
    let text = fs::read_to_string(source)?;
    let kind = sheet_kind(source)?;
    let (byte_order_mark, lines) = rom_weaver_core::split_byte_order_mark(&text);
    let mut output = String::with_capacity(text.len());
    let has_marker = |marker| lines.lines().any(|line| is_cue_rem_marker(line, marker));
    // chdman reads a sheet as GD-ROM only when it has both markers in capital letters, and
    // skips a marker that follows a byte order mark.
    let is_gd_cue = kind == DiscSheetKind::Cue && has_marker(CUE_HIGH_DENSITY_MARKER);
    if !is_gd_cue {
        output.push_str(byte_order_mark);
    } else if !has_marker(CUE_SINGLE_DENSITY_MARKER) {
        output.push_str(CUE_SINGLE_DENSITY_MARKER);
        output.push_str(if lines.contains("\r\n") { "\r\n" } else { "\n" });
    }
    let mut written = Vec::new();
    let mut saw_gdi_header = false;
    for line in lines.split_inclusive('\n') {
        let Some(range) = reference_range(kind, line, &mut saw_gdi_header) else {
            let marker = [CUE_SINGLE_DENSITY_MARKER, CUE_HIGH_DENSITY_MARKER]
                .into_iter()
                .find(|marker| is_gd_cue && is_cue_rem_marker(line, marker));
            match marker {
                Some(marker)
                    if !(line.trim_start().starts_with("REM")
                        && line.contains(marker.trim_start_matches("REM "))) =>
                {
                    output.push_str(marker);
                    output.push_str(&line[line.trim_end_matches(['\r', '\n']).len()..]);
                }
                _ => output.push_str(line),
            }
            continue;
        };
        let name = rename(&line[range.clone()])?;
        let quote = !line[..range.start].ends_with('"') && name.contains(char::is_whitespace);
        output.push_str(&line[..range.start]);
        if quote {
            output.push('"');
        }
        output.push_str(&name);
        if quote {
            output.push('"');
        }
        output.push_str(&line[range.end..]);
        written.push(name);
    }
    // Reject any unhandled reference before copying track bytes.
    let refs = rom_weaver_core::parse_disc_sheet_refs_from_text(
        kind,
        &output,
        &source.display().to_string(),
    )?;
    if refs.iter().any(|name| !written.contains(name)) {
        return Err(RomWeaverError::Validation(format!(
            "disc sheet `{}` has an unexpected staged reference",
            source.display()
        )));
    }
    Ok(output)
}

/// Stage the sheet into `dest`, renaming each reference to its output name.
/// Tracks of the `raw_target` output file are declared raw MODE1/2352.
pub(super) fn write_sheet(
    source: &Path,
    dest: &Path,
    files: &[DiscFile],
    raw_target: Option<&str>,
) -> Result<()> {
    let mut output = rewrite_sheet(source, |name| {
        let file = files
            .iter()
            .find(|file| file.name.eq_ignore_ascii_case(name))
            .ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "disc sheet `{}` changed its referenced files before staging",
                    source.display()
                ))
            })?;
        check_case_alias(source, name, file)?;
        Ok(file.output_name.clone())
    })?;
    if let Some(raw_target) = raw_target {
        output = declare_raw_sectors(sheet_kind(source)?, &output, |name| name == raw_target);
    }
    let mut target = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dest)
        .io_op(IoOp::Create, dest)?;
    std::io::Write::write_all(&mut target, output.as_bytes()).io_op(IoOp::Write, dest)?;
    Ok(())
}

/// Whether the sheet declares a `target_name` track as other than raw MODE1/2352.
pub(super) fn declares_non_raw_target(source: &Path, target_name: &str) -> Result<bool> {
    let text = fs::read_to_string(source)?;
    let raw = declare_raw_sectors(sheet_kind(source)?, &text, |name| {
        name.eq_ignore_ascii_case(target_name)
    });
    Ok(raw != text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn output_names_are_portable_unique_and_cannot_replace_sheets() {
        let names: Vec<String> = [
            "../track.bin",
            "track.bin",
            "nested/track.bin",
            "/absolute/track.bin",
            "C:\\tracks\\track.bin",
            "\\\\server\\share\\track.bin",
            "C:track.bin",
            "disc.cue",
            "DISC.GDI",
            "CON",
            "NUL.bin",
            "LPT1.bin",
            "trailing.",
            "track.bin:stream",
            "../rom-weaver-track-1-0.bin",
            "rom-weaver-track-1-0.bin",
            "dir/Unicode 日本語.bin",
            "dir/track.bin ",
            "Ä.bin",
            "ä.bin",
            "é.bin",
            "e\u{301}.bin",
            "CON .bin",
            "CONIN$",
            "CONOUT$",
            "COM¹.bin",
            "COM².bin",
            "COM³.bin",
            "LPT¹.bin",
            "LPT².bin",
            "LPT³.bin",
            ".",
            "..",
        ]
        .into_iter()
        .map(str::to_owned)
        .collect();
        let outputs = output_names(&["disc.cue".into(), "disc.gdi".into()], &names);
        assert_eq!(outputs.len(), names.len());
        assert_eq!(outputs[1], "track.bin");
        assert_eq!(outputs[15], "rom-weaver-track-1-0.bin");
        let mut unique = BTreeSet::new();
        for name in outputs {
            assert!(portable_file_name(&name), "unsafe output: {name}");
            assert_eq!(Path::new(&name).components().count(), 1);
            assert!(!name.eq_ignore_ascii_case("disc.cue"));
            assert!(!name.eq_ignore_ascii_case("disc.gdi"));
            assert!(
                unique.insert(name.to_ascii_lowercase()),
                "duplicate output: {name}"
            );
        }
    }

    #[test]
    fn write_sheet_never_replaces_an_existing_staged_member() {
        let temp = assert_fs::TempDir::new().expect("temp directory");
        let source = temp.path().join("source.cue");
        let dest = temp.path().join("staged.cue");
        fs::write(
            &source,
            "FILE track.bin BINARY\n TRACK 01 MODE1/2352\n INDEX 01 00:00:00\n",
        )
        .expect("source");
        fs::write(&dest, b"existing member").expect("member");
        let files = [DiscFile {
            name: "track.bin".into(),
            output_name: "track.bin".into(),
            path: temp.path().join("track.bin"),
        }];
        assert!(write_sheet(&source, &dest, &files, None).is_err());
        assert_eq!(
            fs::read(dest).expect("preserved member"),
            b"existing member"
        );
    }

    #[test]
    fn write_sheet_preserves_token_boundaries_and_non_reference_text() {
        let temp = assert_fs::TempDir::new().expect("temp directory");
        let files = [DiscFile {
            name: "../a.bin".into(),
            output_name: "a.bin".into(),
            path: temp.path().join("a.bin"),
        }];
        for (extension, text, expected) in [
            (
                "cue",
                "REM ../a.bin\r\n\"FILE\" ../ignored.bin BINARY\r\n\tFILE\u{2003}\"../a.bin\"BINARY\r\n TRACK 01 AUDIO\r\n",
                "REM ../a.bin\r\n\"FILE\" ../ignored.bin BINARY\r\n\tFILE\u{2003}\"a.bin\"BINARY\r\n TRACK 01 AUDIO\r\n",
            ),
            (
                "gdi",
                "\r\n 1 \r\n\"1\" 0\t4\u{2003}2352 \"../a.bin\"0\r\n",
                "\r\n 1 \r\n\"1\" 0\t4\u{2003}2352 \"a.bin\"0\r\n",
            ),
        ] {
            let source = temp.path().join(format!("source.{extension}"));
            let dest = temp.path().join(format!("staged.{extension}"));
            fs::write(&source, text).expect("source");
            write_sheet(&source, &dest, &files, None).expect("staged sheet");
            assert_eq!(fs::read_to_string(dest).expect("staged text"), expected);
        }
    }

    #[test]
    fn write_sheet_declares_raw_sectors_only_for_the_raw_target() {
        let temp = assert_fs::TempDir::new().expect("temp directory");
        let files = ["a.bin", "b.bin"].map(|name| DiscFile {
            name: name.into(),
            output_name: name.into(),
            path: temp.path().join(name),
        });
        for (extension, text, expected) in [
            (
                "gdi",
                "2\r\n1 0 4 2048 \"a.bin\" 0\r\n2 5 4 2048 b.bin 0\r\n",
                "2\r\n1 0 4 2352 \"a.bin\" 0\r\n2 5 4 2048 b.bin 0\r\n",
            ),
            (
                "cue",
                "FILE a.bin BINARY\n  TRACK 01 mode2/2048\n    INDEX 01 00:00:00\nFILE b.bin BINARY\n  TRACK 02 MODE1/2048\n    INDEX 01 00:00:00\n",
                "FILE a.bin BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE b.bin BINARY\n  TRACK 02 MODE1/2048\n    INDEX 01 00:00:00\n",
            ),
        ] {
            let source = temp.path().join(format!("source.{extension}"));
            let dest = temp.path().join(format!("staged.{extension}"));
            fs::write(&source, text).expect("source");
            write_sheet(&source, &dest, &files, Some("a.bin")).expect("staged sheet");
            assert_eq!(fs::read_to_string(dest).expect("staged text"), expected);
            assert!(declares_non_raw_target(&source, "A.BIN").expect("declares"));
            assert!(!declares_non_raw_target(&source, "c.bin").expect("declares"));
        }
    }

    #[test]
    fn write_sheet_keeps_raw_and_audio_tracks_of_the_raw_target() {
        let temp = assert_fs::TempDir::new().expect("temp directory");
        let files = [DiscFile {
            name: "a.bin".into(),
            output_name: "a.bin".into(),
            path: temp.path().join("a.bin"),
        }];
        let text = "FILE a.bin BINARY\n  TRACK 01 mode1_raw\n    INDEX 01 00:00:00\n  TRACK 02 mode1/2352\n    INDEX 01 00:01:00\n  TRACK 03 AUDIO\n    INDEX 01 00:02:00\n";
        let source = temp.path().join("source.cue");
        let dest = temp.path().join("staged.cue");
        fs::write(&source, text).expect("source");
        write_sheet(&source, &dest, &files, Some("a.bin")).expect("staged sheet");
        assert_eq!(fs::read_to_string(dest).expect("staged text"), text);
        assert!(!declares_non_raw_target(&source, "a.bin").expect("declares"));
    }
}
