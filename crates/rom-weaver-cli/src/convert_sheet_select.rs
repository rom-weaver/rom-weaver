//! `convert --select` on a disc sheet inside an archive also takes the files the sheet names.

use rom_weaver_core::enumerate_disc_sheet_file_names;

use super::playlist::refuse_reference_outside_folder;
use super::*;

/// The `--select` patterns a conversion unpacks with.
pub(super) struct SheetSelection {
    pub(super) patterns: Vec<String>,
    /// Says which files were added, or `None` when none were.
    pub(super) note: Option<String>,
}

/// Where `reference` in the sheet at archive path `sheet` points, as an archive path.
fn entry_beside(sheet: &str, reference: &str) -> String {
    let folder = sheet.rsplit_once('/').map_or("", |(folder, _)| folder);
    let reference = reference.replace('\\', "/");
    folder
        .split('/')
        .chain(reference.split('/'))
        .filter(|part| !part.is_empty() && *part != ".")
        .collect::<Vec<_>>()
        .join("/")
}

/// The entry called `name`, ignoring case where the file system does.
fn find_entry<'a>(entries: &'a [String], name: &str) -> Option<&'a String> {
    let ignores_case = cfg!(any(target_os = "macos", windows));
    entries.iter().find(|entry| *entry == name).or_else(|| {
        entries
            .iter()
            .find(|entry| ignores_case && entry.eq_ignore_ascii_case(name))
    })
}

/// A GD-ROM can come with both sheets, and each names its own tracks.
fn neighbor_sheets(entries: &[String], sheets: &[String]) -> Vec<String> {
    sheets
        .iter()
        .filter_map(|sheet| {
            let other = match detect_disc_sheet(Path::new(sheet)) {
                Some(DiscSheetKind::Cue) => "gdi",
                _ => "cue",
            };
            let neighbor = Path::new(sheet).with_extension(other);
            find_entry(entries, neighbor.to_str()?).cloned()
        })
        .filter(|neighbor| !sheets.contains(neighbor))
        .collect()
}

impl CliApp {
    /// Adds the files each `--select`ed `.cue`/`.gdi` names, so the unpacked disc is complete.
    pub(super) fn select_sheet_files(
        &self,
        args: &ConvertCommand,
        context: &OperationContext,
    ) -> Result<SheetSelection> {
        let mut selection = SheetSelection {
            patterns: args.select.clone(),
            note: None,
        };
        if args.select.is_empty() {
            return Ok(selection);
        }
        let Some(handler) = self.convertible_container(&args.input, context)? else {
            return Ok(selection);
        };
        if handler.is_single_payload_codec_container() {
            return Ok(selection);
        }
        let probe = ContainerProbeRequest {
            source: args.input.clone(),
            split_bin: args.split_bin,
            parent: args.parent.clone(),
        };
        let entries: Vec<String> = handler
            .list_entries(&probe, context)?
            .iter()
            .map(|name| normalize_archive_name(name))
            .collect();
        let mut matcher = SelectionMatcher::new(&args.select);
        let mut sheets: Vec<String> = entries
            .iter()
            .filter(|entry| matcher.matches(entry) && detect_disc_sheet(Path::new(entry)).is_some())
            // An ignored sheet, such as macOS metadata, need not parse.
            .filter(|entry| args.no_ignore || !should_ignore_common_container_file(entry))
            .cloned()
            .collect();
        if sheets.is_empty() {
            return Ok(selection);
        }
        let neighbors = neighbor_sheets(&entries, &sheets);
        sheets.extend(neighbors);

        let out_dir = context.temp_paths().next_path("convert-sheet", None);
        fs::create_dir_all(&out_dir).io_op(IoOp::CreateDir, &out_dir)?;
        self.extract_container(
            handler.as_ref(),
            &ContainerExtractRequest {
                source: args.input.clone(),
                selections: sheets.clone(),
                kind_filter: ArchiveEntryKindFilter::default(),
                out_dir: out_dir.clone(),
                split_bin: args.split_bin,
                ignore_common_files: false,
                overwrite: true,
                parent: args.parent.clone(),
                containing_archive: None,
            },
            context,
        )?;

        let mut wanted = sheets.clone();
        for sheet in &sheets {
            for reference in enumerate_disc_sheet_file_names(&out_dir.join(sheet))? {
                refuse_reference_outside_folder(Path::new(sheet), &reference)?;
                let name = entry_beside(sheet, &reference);
                let Some(entry) = find_entry(&entries, &name) else {
                    return Err(RomWeaverError::Validation(format!(
                        "`{reference}` is missing from `{}`; disc sheet `{sheet}` names it",
                        args.input.display()
                    )));
                };
                wanted.push(entry.clone());
            }
        }
        let mut added: Vec<String> = Vec::new();
        for entry in wanted {
            if !matcher.matches(&entry) && !added.contains(&entry) {
                added.push(entry);
            }
        }
        if !added.is_empty() {
            selection.note = Some(format!(
                "also selected `{}`, which the selected disc sheet needs",
                added.join("`, `")
            ));
            selection.patterns.extend(added);
        }
        Ok(selection)
    }
}
