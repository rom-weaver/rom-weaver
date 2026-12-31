use super::*;
use crate::path_access::path_basename;
use rom_weaver_core::{KindFilterNameMatch, is_dcp_patch_name};

/// The destination and selection settings for an extract-with-interactive-fallback call,
/// grouped so the helper takes one descriptor instead of six positional arguments.
#[derive(Clone, Copy)]
pub(super) struct SelectionExtract<'a> {
    pub(super) out_dir: &'a Path,
    pub(super) selections: &'a [String],
    pub(super) kind_filter: ArchiveEntryKindFilter,
    pub(super) split_bin: bool,
    pub(super) ignore_common_files: bool,
    pub(super) overwrite: bool,
    pub(super) source_label: &'a str,
    pub(super) allow_multi_select: bool,
    /// Parent of a differential CHD source (`extract --parent`); `None` everywhere else.
    pub(super) parent: Option<&'a Path>,
}

#[derive(Clone, Copy)]
pub(super) struct SelectionResolutionOptions<'a> {
    pub(super) kind_filter: ArchiveEntryKindFilter,
    pub(super) split_bin: bool,
    pub(super) ignore_common_files: bool,
    pub(super) source_label: &'a str,
}

/// The container and pinned entries to turn into the selections an extract uses.
pub(super) struct ExtractSelectionRequest<'a> {
    pub(super) handler: &'a dyn ContainerHandler,
    pub(super) source: &'a Path,
    pub(super) raw_selections: Vec<String>,
    pub(super) options: SelectionResolutionOptions<'a>,
    /// Adds a last choice that extracts what a run without a prompt does.
    pub(super) offer_all_files: bool,
}

/// One selectable unit in a fallback prompt: a single entry, or a loose multi-track disc
/// (its sheet + tracks) collapsed under one display label that expands to every member.
pub(super) struct DiscSelectionGroup {
    label: String,
    key: String,
    members: Vec<String>,
    /// Summed size of every member file, when known; drives the prompt's size hint.
    size: Option<u64>,
}

/// The containers that hold named members of any kind.
const MEMBER_ARCHIVE_FORMATS: [&str; 8] = [
    "zip", "zipx", "7z", "rar", "tar", "tar.gz", "tar.bz2", "tar.xz",
];
/// The containers that compress one file.
const STREAM_CODEC_FORMATS: [&str; 5] = ["gz", "bz2", "xz", "zst", "lz4"];

/// What the one ROM in an archive's listing is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum SoleArchiveRom {
    Cartridge,
    /// A disc sheet with its tracks, which has no cartridge header.
    Disc,
    /// The archive's only file, which is neither a patch nor named like a ROM.
    Unlisted,
}

/// The flags that decide which file of an archive input is read.
#[derive(Clone, Copy)]
pub(super) struct RomSelectionFlags<'a> {
    pub(super) select: &'a [String],
    pub(super) no_extract: bool,
    pub(super) no_ignore: bool,
}

impl CliApp {
    pub(super) fn archive_entry_kind_filter(
        rom_filter: bool,
        patch_filter: bool,
    ) -> ArchiveEntryKindFilter {
        ArchiveEntryKindFilter::new(rom_filter, patch_filter)
    }

    pub(super) fn kind_filtered_container_list_entries(
        entries: &[ContainerListEntry],
        kind_filter: ArchiveEntryKindFilter,
        ignore_common_files: bool,
    ) -> (Vec<ContainerListEntry>, Vec<ContainerListEntry>) {
        if kind_filter.disabled() {
            return (entries.to_vec(), Vec::new());
        }
        let mut payload_matches = Vec::new();
        let mut container_fallback_matches = Vec::new();
        for entry in entries {
            if ignore_common_files && should_ignore_common_container_file(&entry.path) {
                continue;
            }
            if kind_filter.matches_payload_name(&entry.path) {
                payload_matches.push(entry.clone());
            } else if kind_filter.matches_container_fallback_name(&entry.path) {
                container_fallback_matches.push(entry.clone());
            }
        }
        (payload_matches, container_fallback_matches)
    }

    /// Multi-file discs MUST stay together when selected: cue/gdi sheets retain their tracks,
    /// and NFS heads retain their parts and key. Other entries remain separate candidates.
    fn group_disc_selection_entries(entries: &[String]) -> Vec<DiscSelectionGroup> {
        let nfs_groups = Self::nfs_selection_groups(entries);
        let mut groups: Vec<DiscSelectionGroup> = Vec::new();
        for entry in entries {
            if let Some(group) = nfs_groups
                .iter()
                .find(|group| group.members.contains(entry))
            {
                if group.label == *entry {
                    groups.push(DiscSelectionGroup {
                        label: group.label.clone(),
                        key: group.key.clone(),
                        members: group.members.clone(),
                        size: None,
                    });
                }
                continue;
            }
            match Self::disc_base_key(entry) {
                Some(key) => {
                    let lower = entry.to_ascii_lowercase();
                    let is_sheet = lower.ends_with(".cue") || lower.ends_with(".gdi");
                    if let Some(group) = groups.iter_mut().find(|group| group.key == key) {
                        group.members.push(entry.clone());
                        // Prefer a sheet (.cue/.gdi) name as the disc's display label.
                        if is_sheet {
                            group.label = entry.clone();
                        }
                    } else {
                        groups.push(DiscSelectionGroup {
                            label: entry.clone(),
                            key,
                            members: vec![entry.clone()],
                            size: None,
                        });
                    }
                }
                None => groups.push(DiscSelectionGroup {
                    label: entry.clone(),
                    key: entry.to_ascii_lowercase(),
                    members: vec![entry.clone()],
                    size: None,
                }),
            }
        }
        groups
    }

    /// Base key for grouping a disc's sheet + tracks: strips the directory, the file extension,
    /// and a trailing `(Track N)` segment. Returns `None` for non-disc entries so unrelated ROMs
    /// never collapse together.
    fn disc_base_key(name: &str) -> Option<String> {
        let base = path_basename(name);
        let lower = base.to_ascii_lowercase();
        let is_disc_member = [".bin", ".cue", ".gdi", ".iso", ".img", ".raw", ".wav"]
            .iter()
            .any(|ext| lower.ends_with(ext));
        if !is_disc_member {
            return None;
        }
        let stem = base.rfind('.').map_or(base, |idx| &base[..idx]);
        let mut key = stem.trim();
        // Drop a trailing "(Track N)" descriptor so every track shares the disc base.
        if let Some(open) = key.to_ascii_lowercase().rfind("(track") {
            let trimmed = key[..open].trim();
            if !trimmed.is_empty() {
                key = trimmed;
            }
        }
        Some(key.to_ascii_lowercase())
    }

    fn nfs_selection_groups(entries: &[String]) -> Vec<DiscSelectionGroup> {
        entries
            .iter()
            .filter(|name| path_basename(name) == "hif_000000.nfs")
            .map(|head| {
                let directory = head.rsplit_once('/').map_or("", |(parent, _)| parent);
                let sibling_key = if directory.is_empty() {
                    "htk.bin".to_string()
                } else {
                    format!("{directory}/htk.bin")
                };
                let parent_key = directory.rsplit_once('/').map_or_else(
                    || "code/htk.bin".to_string(),
                    |(parent, _)| format!("{parent}/code/htk.bin"),
                );
                let members = entries
                    .iter()
                    .filter(|name| {
                        let (parent, base) = name.rsplit_once('/').unwrap_or(("", name.as_str()));
                        let is_part = base
                            .strip_prefix("hif_")
                            .and_then(|part| part.strip_suffix(".nfs"))
                            .is_some_and(|digits| {
                                digits.len() == 6
                                    && digits.bytes().all(|digit| digit.is_ascii_digit())
                            });
                        (parent == directory && is_part)
                            || **name == sibling_key
                            || (!directory.is_empty() && **name == parent_key)
                    })
                    .cloned()
                    .collect();
                DiscSelectionGroup {
                    label: head.clone(),
                    key: head.clone(),
                    members,
                    size: None,
                }
            })
            .collect()
    }

    pub(super) fn consumed_nfs_members(
        entries: &[String],
        descended: &HashSet<String>,
    ) -> HashSet<String> {
        let consumed = Self::nfs_selection_groups(entries)
            .into_iter()
            .filter(|group| descended.contains(&group.label))
            .flat_map(|group| group.members)
            .collect::<HashSet<_>>();
        trace!(
            entries = entries.len(),
            descended = descended.len(),
            consumed = consumed.len(),
            "resolved NFS members consumed by a successful descent"
        );
        consumed
    }

    /// Whether `path` is an NFS part (`hif_NNNNNN.nfs`) or its `htk.bin` key.
    pub(super) fn is_nfs_dump_member(path: &str) -> bool {
        let base = path_basename(path);
        base == "htk.bin"
            || base
                .strip_prefix("hif_")
                .and_then(|part| part.strip_suffix(".nfs"))
                .is_some_and(|digits| {
                    digits.len() == 6 && digits.bytes().all(|digit| digit.is_ascii_digit())
                })
    }

    fn expand_nfs_selections(entries: &[String], selections: &[String]) -> Vec<String> {
        let mut expanded = selections.to_vec();
        let mut matcher = SelectionMatcher::new(selections);
        for group in Self::nfs_selection_groups(entries) {
            if !matcher.matches(&group.label) {
                continue;
            }
            for member in group.members {
                if !expanded.contains(&member) {
                    trace!(
                        head = %group.label,
                        member = %member,
                        "expanding NFS selection to include disc member"
                    );
                    expanded.push(member);
                }
            }
        }
        expanded
    }

    /// The selections `extract` hands to `handler`: the typed `selections`, matched to the names it
    /// writes, plus the parts and key of every selected NFS disc.
    pub(super) fn expanded_extract_selections(
        handler: &dyn ContainerHandler,
        source: &Path,
        selections: &[String],
        split_bin: bool,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let probe = ContainerProbeRequest {
            source: source.to_path_buf(),
            split_bin,
            parent: None,
        };
        let selections = Self::written_name_selections(handler, &probe, selections, context)?;
        if !selections.iter().any(|name| name.ends_with(".nfs")) {
            return Ok(selections);
        }
        trace!(
            source = %source.display(),
            selections = selections.len(),
            "listing archive entries to expand NFS selections"
        );
        let entries = Self::listed_names(handler, &probe, context)?;
        Ok(Self::expand_nfs_selections(&entries, &selections))
    }

    fn listed_names(
        handler: &dyn ContainerHandler,
        probe: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(handler
            .list_entries(probe, context)?
            .iter()
            .map(|name| normalize_archive_name(name))
            .collect())
    }

    /// `probe` lists names as the source spells them, and a handler that names its output after the
    /// source writes the cleaned name. A selection of the first also selects the second.
    fn written_name_selections(
        handler: &dyn ContainerHandler,
        probe: &ContainerProbeRequest,
        selections: &[String],
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let Some(rule) = context.file_name_rule() else {
            return Ok(selections.to_vec());
        };
        let stem = probe
            .source
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy();
        // Listing can cost a decompression pass, so skip it when no name can differ.
        if selections.is_empty()
            || (rule.clean_path(&stem) == stem
                && selections.iter().all(|name| rule.clean_path(name) == *name))
        {
            return Ok(selections.to_vec());
        }
        let written = Self::listed_names(handler, probe, context)?;
        let source_context = context.clone().without_file_name_rule();
        let listed = Self::listed_names(handler, probe, &source_context)?;
        let renamed: Vec<_> = listed
            .iter()
            .zip(&written)
            .filter(|(listed, written)| listed != written)
            .collect();
        let mut expanded = Vec::with_capacity(selections.len());
        for selection in selections {
            let mut matcher = SelectionMatcher::new(std::slice::from_ref(selection));
            let added: Vec<_> = renamed
                .iter()
                .filter(|(listed, _)| matcher.matches(listed))
                .map(|(_, written)| literal_selection(written))
                .collect();
            // A selection that matches no written name would be reported as not found.
            if added.is_empty() || written.iter().any(|name| matcher.matches(name)) {
                expanded.push(selection.clone());
            }
            expanded.extend(added);
        }
        Ok(expanded)
    }

    pub(super) fn extract_with_selection_fallback(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        extract: SelectionExtract,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let SelectionExtract {
            out_dir,
            selections,
            kind_filter,
            split_bin,
            ignore_common_files,
            overwrite,
            source_label,
            allow_multi_select,
            parent,
        } = extract;
        let expanded_selections =
            Self::expanded_extract_selections(handler, source, selections, split_bin, context)?;
        let request = ContainerExtractRequest {
            source: source.to_path_buf(),
            selections: expanded_selections,
            kind_filter,
            out_dir: out_dir.to_path_buf(),
            split_bin,
            ignore_common_files,
            overwrite,
            parent: parent.map(Path::to_path_buf),
            containing_archive: None,
        };
        match self.extract_container(handler, &request, context) {
            Ok(report) => Ok(report),
            Err(error) => {
                if !self.interactive_selection_enabled
                    || !Self::is_selection_resolution_error(&error.to_string())
                {
                    return Err(error);
                }

                let selected_entries = self.prompt_for_container_selections(
                    handler,
                    source,
                    source_label,
                    allow_multi_select,
                    context,
                )?;
                if selected_entries.is_empty() {
                    return Err(RomWeaverError::coded(
                        rom_weaver_core::ERROR_CODE_SELECTION_CANCELLED,
                        format!(
                            "interactive selection was cancelled for `{}`",
                            source.display()
                        ),
                    ));
                }

                let retry_request = ContainerExtractRequest {
                    source: source.to_path_buf(),
                    selections: selected_entries,
                    kind_filter,
                    out_dir: out_dir.to_path_buf(),
                    split_bin,
                    ignore_common_files,
                    overwrite,
                    parent: parent.map(Path::to_path_buf),
                    containing_archive: None,
                };
                self.extract_container(handler, &retry_request, context)
            }
        }
    }

    /// Resolve payload entries to extract from `source`. Used when interactive selection is enabled
    /// and no explicit `--select` was given: lists the container's payload candidates (grouping a
    /// CD/GD-ROM disc's cue/gdi sheet + bin/iso/img/raw tracks into the single sheet candidate so a
    /// disc is not treated as ambiguous), keeps 0/1 logical payloads whole, and otherwise prompts the host to choose one or
    /// more entries. Returns an empty list when the container exposes no distinct ambiguous payload
    /// set, in which case the caller extracts everything as before.
    pub(super) fn resolve_extract_payload_selections(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        options: SelectionResolutionOptions<'_>,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let entries = Self::list_selection_entries(handler, source, options.split_bin, context)?;
        self.resolve_listed_payload_selections(&entries, source, options)
    }

    pub(super) fn list_selection_entries(
        handler: &dyn ContainerHandler,
        source: &Path,
        split_bin: bool,
        context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        handler
            .list_entry_records(
                &ContainerProbeRequest {
                    source: source.to_path_buf(),
                    split_bin,
                    parent: None,
                },
                context,
            )
            .map_err(|error| {
                RomWeaverError::Validation(format!(
                    "interactive selection could not list entries for `{}` ({}): {error}",
                    source.display(),
                    handler.descriptor().name
                ))
            })
    }

    pub(super) fn resolve_listed_payload_selections(
        &self,
        entries: &[ContainerListEntry],
        source: &Path,
        options: SelectionResolutionOptions<'_>,
    ) -> Result<Vec<String>> {
        self.choose_listed_payloads(entries, source, options, false)
    }

    /// Resolves the payloads to extract, prompting when there are several. `offer_all_files` adds
    /// a last choice to the single-select prompt. It extracts what a run without a prompt does.
    /// Choosing it returns an empty selection.
    pub(super) fn choose_listed_payloads(
        &self,
        entries: &[ContainerListEntry],
        source: &Path,
        options: SelectionResolutionOptions<'_>,
        offer_all_files: bool,
    ) -> Result<Vec<String>> {
        // Collapse the container's entries into the LOGICAL ROMs it carries: a CD/GD-ROM disc
        // (its `.cue`/`.gdi` sheet plus every track) becomes one unit, while each loose ROM stays
        // its own unit. A disc must extract as a whole - sheet + all tracks together - so a chosen
        // unit expands back to every member file.
        let groups = Self::build_logical_payload_groups(
            entries,
            options.kind_filter,
            options.ignore_common_files,
        );
        // Patch payloads stay multi-select (apply several patches at once); a ROM disambiguation is
        // "keep exactly one" so it is single-select.
        let multi_select = options.kind_filter.patch && !options.kind_filter.rom;
        trace!(
            source = %source.display(),
            group_count = groups.len(),
            entry_count = entries.len(),
            multi_select,
            interactive = self.interactive_selection_enabled,
            "resolving extract payload selections"
        );
        match groups.len() {
            // 0 or 1 logical payload: extract everything at this level. This keeps a single logical
            // payload whole - notably a CD image whose cue + bin/iso/img tracks were grouped into one
            // unit must be extracted together, not just the cue.
            0 | 1 => Ok(Vec::new()),
            _ => {
                let mut prompt_candidates = groups
                    .iter()
                    .map(|group| PromptCandidate {
                        value: group.label.clone(),
                        label: group.label.clone(),
                        size: group.size,
                    })
                    .collect::<Vec<_>>();
                if offer_all_files && !multi_select {
                    prompt_candidates.push(Self::all_files_candidate(&groups, options));
                }
                let heading = format!(
                    "{source_label} payload selection for `{}` is ambiguous. {choose}:",
                    source.display(),
                    source_label = options.source_label,
                    choose = if multi_select {
                        "Choose one or more entries"
                    } else {
                        "Choose one ROM to keep"
                    }
                );
                let selected_indexes = if multi_select {
                    self.prompt_for_selections(&heading, &prompt_candidates)?
                } else {
                    self.prompt_for_selection(&heading, &prompt_candidates)?
                        .into_iter()
                        .collect()
                };
                if selected_indexes.is_empty() {
                    return Err(RomWeaverError::coded(
                        rom_weaver_core::ERROR_CODE_SELECTION_CANCELLED,
                        format!(
                            "interactive selection was cancelled for `{}`",
                            source.display()
                        ),
                    ));
                }
                if selected_indexes == [groups.len()] {
                    debug!(source = %source.display(), "user chose to extract all files");
                    return Ok(Vec::new());
                }
                // Expand each chosen logical ROM back to its member files so a disc's sheet + tracks
                // all extract together.
                Ok(selected_indexes
                    .into_iter()
                    .flat_map(|index| groups[index].members.clone())
                    .collect())
            }
        }
    }

    /// The choice that extracts every file. Without a filter, the prompt also lists files that
    /// extraction skips. The label MUST say when this choice leaves some of them out.
    fn all_files_candidate(
        groups: &[DiscSelectionGroup],
        options: SelectionResolutionOptions<'_>,
    ) -> PromptCandidate {
        let skips_listed_files = options.ignore_common_files
            && groups.iter().any(|group| {
                group
                    .members
                    .iter()
                    .any(|name| should_ignore_common_container_file(name))
            });
        let label = if skips_listed_files {
            "all files, except notes and other ignored files (--no-ignore keeps them)"
        } else {
            "all files"
        };
        PromptCandidate {
            value: label.to_string(),
            label: label.to_string(),
            size: None,
        }
    }

    /// Collapse a container's listed entries into the logical ROMs it carries, applying the
    /// `kind_filter`/common-file ignore rules. A CD/GD-ROM disc (a `.cue`/`.gdi` sheet plus its
    /// track media) becomes one group whose `members` are every file to extract; NFS groups MUST
    /// also retain their parts and key. Detect sheets from the FULL entry list (a sheet that the kind
    /// filter drops from the payload must still anchor its disc) and keep listing order so prompts
    /// match the listing.
    pub(super) fn build_logical_payload_groups(
        entries: &[ContainerListEntry],
        kind_filter: ArchiveEntryKindFilter,
        ignore_common_files: bool,
    ) -> Vec<DiscSelectionGroup> {
        let (payload, containers) =
            Self::kind_filtered_container_list_entries(entries, kind_filter, ignore_common_files);
        // Candidate payload names (payload preferred, else container fallbacks), order-preserving.
        let mut size_by_name: BTreeMap<String, Option<u64>> = BTreeMap::new();
        let mut candidate_names: Vec<String> = Vec::new();
        let mut seen = HashSet::new();
        for entry in payload.iter().chain(containers.iter()) {
            let name = normalize_archive_name(&entry.path);
            if name.is_empty() {
                continue;
            }
            size_by_name.entry(name.clone()).or_insert(entry.size);
            if seen.insert(name.clone()) {
                candidate_names.push(name);
            }
        }
        let all_names = entries
            .iter()
            .map(|entry| normalize_archive_name(&entry.path))
            .collect::<Vec<_>>();
        let mut nfs_groups = Self::nfs_selection_groups(&all_names);
        nfs_groups.retain(|group| candidate_names.contains(&group.label));
        candidate_names.retain(|name| !nfs_groups.iter().any(|group| group.members.contains(name)));
        for entry in entries {
            size_by_name
                .entry(normalize_archive_name(&entry.path))
                .or_insert(entry.size);
        }
        // Disc sheets from the full listing - a sheet anchors its disc even when the kind filter
        // excludes it (e.g. a `--filter rom` run drops the non-payload `.cue`).
        let sheet_names: Vec<String> = entries
            .iter()
            .filter(|entry| {
                let lower = entry.path.to_ascii_lowercase();
                lower.ends_with(".cue") || lower.ends_with(".gdi")
            })
            .filter(|entry| {
                !(ignore_common_files
                    && rom_weaver_core::should_ignore_common_container_file(&entry.path))
            })
            .map(|entry| normalize_archive_name(&entry.path))
            .filter(|name| !name.is_empty())
            .collect();
        for sheet in &sheet_names {
            size_by_name.entry(sheet.clone()).or_insert_with(|| {
                entries
                    .iter()
                    .find_map(|entry| {
                        (normalize_archive_name(&entry.path) == *sheet).then_some(entry.size)
                    })
                    .flatten()
            });
        }

        let is_disc_media = |name: &str| {
            let lower = name.to_ascii_lowercase();
            [".bin", ".iso", ".img", ".raw", ".wav"]
                .iter()
                .any(|ext| lower.ends_with(ext))
        };

        let mut groups: Vec<DiscSelectionGroup> = if sheet_names.len() <= 1 {
            match sheet_names.first() {
                // Exactly one disc: collapse every disc-media candidate under the sheet; non-media
                // candidates stay their own logical ROMs.
                Some(sheet) => {
                    let mut disc_members = vec![sheet.clone()];
                    let mut others: Vec<DiscSelectionGroup> = Vec::new();
                    for name in &candidate_names {
                        if name == sheet {
                            continue;
                        }
                        if is_disc_media(name) {
                            disc_members.push(name.clone());
                        } else {
                            others.push(DiscSelectionGroup {
                                label: name.clone(),
                                key: name.to_ascii_lowercase(),
                                members: vec![name.clone()],
                                size: None,
                            });
                        }
                    }
                    let mut grouped = vec![DiscSelectionGroup {
                        label: sheet.clone(),
                        key: sheet.to_ascii_lowercase(),
                        members: disc_members,
                        size: None,
                    }];
                    grouped.extend(others);
                    grouped
                }
                // No sheet: each candidate is its own ROM, but loose same-base disc media (e.g. two
                // bins of one sheet-less disc) still collapse into one unit by shared base name.
                None => Self::group_disc_selection_entries(&candidate_names),
            }
        } else {
            // Multiple discs: group by shared base name so each disc's sheet + tracks collapse
            // together. Seed the sheets (kind-filtered out of the candidate list) so they anchor.
            let mut grouping_names = candidate_names.clone();
            for sheet in &sheet_names {
                if !grouping_names.iter().any(|name| name == sheet) {
                    grouping_names.push(sheet.clone());
                }
            }
            Self::group_disc_selection_entries(&grouping_names)
        };

        if !nfs_groups.is_empty() {
            groups.append(&mut nfs_groups);
            groups.sort_by_key(|group| {
                all_names
                    .iter()
                    .position(|name| group.members.contains(name))
                    .unwrap_or(usize::MAX)
            });
        }

        // Attach a summed size for each logical ROM so the prompt can show disc totals.
        for group in &mut groups {
            let total: u64 = group
                .members
                .iter()
                .filter_map(|name| size_by_name.get(name).copied().flatten())
                .sum();
            group.size = (total > 0).then_some(total);
        }
        groups
    }

    /// Fails for an archive that holds several ROMs when nothing can choose one, from its listing
    /// and so before anything is extracted, and otherwise says what its one ROM is. Also fails for
    /// several files none of which is named like a ROM or an archive. Returns `None` when the
    /// listing is not read or does not settle the question. A listing that fails is left to
    /// extraction to report.
    pub(super) fn require_one_rom_for_header(
        &self,
        source: &Path,
        flags: RomSelectionFlags<'_>,
        context: &OperationContext,
    ) -> Result<Option<SoleArchiveRom>> {
        let RomSelectionFlags {
            select,
            no_extract,
            no_ignore,
        } = flags;
        // A `.dcp` is a ZIP-shaped patch, not an archive of ROMs.
        if no_extract || !select.is_empty() || is_dcp_patch_name(&source.to_string_lossy()) {
            return Ok(None);
        }
        let Some(handler) = self
            .containers
            .probe(source)
            .filter(|handler| MEMBER_ARCHIVE_FORMATS.contains(&handler.descriptor().name))
        else {
            return Ok(None);
        };
        let entries = match Self::list_selection_entries(handler.as_ref(), source, false, context) {
            Ok(entries) => entries,
            Err(error) => {
                debug!(%error, source = %source.display(), "could not count the archive's ROMs");
                return Ok(None);
            }
        };
        let rom_filter = Self::archive_entry_kind_filter(true, false);
        let roms: Vec<String> =
            Self::build_logical_payload_groups(&entries, rom_filter, !no_ignore)
                .into_iter()
                // Extraction prefers a ROM over an archive beside it, so a nested archive is not counted.
                .filter(|group| !self.is_archive_name(Path::new(&group.label)))
                // A name that says nothing, such as an extensionless patch, is classified by extraction.
                .filter(|group| {
                    !matches!(
                        rom_filter.classify_name(&group.label),
                        KindFilterNameMatch::Unnamed | KindFilterNameMatch::UnnamedStream
                    )
                })
                .map(|group| group.label)
                .collect();
        // A person at the prompt chooses among several files.
        let can_prompt = self.interactive_selection_enabled;
        match roms.as_slice() {
            [] => self.judge_unlisted_files(source, &entries, !no_ignore),
            _ if can_prompt => Ok(None),
            [rom] if rom_weaver_core::detect_disc_sheet(Path::new(rom)).is_some() => {
                Ok(Some(SoleArchiveRom::Disc))
            }
            [_] => Ok(Some(SoleArchiveRom::Cartridge)),
            _ => {
                let choices: Vec<String> = roms.iter().map(|rom| format!("`{rom}`")).collect();
                Err(Self::ambiguous_payload_error(
                    source,
                    "ROM",
                    &choices.join(", "),
                ))
            }
        }
    }

    /// [`CliApp::require_one_rom_for_header`] for a listing that names no ROM.
    fn judge_unlisted_files(
        &self,
        source: &Path,
        entries: &[ContainerListEntry],
        ignore_common_files: bool,
    ) -> Result<Option<SoleArchiveRom>> {
        let rom_filter = Self::archive_entry_kind_filter(true, false);
        // A disabled kind filter keeps the common files, so they are dropped here.
        let listed: Vec<ContainerListEntry> = entries
            .iter()
            .filter(|entry| {
                !(ignore_common_files && should_ignore_common_container_file(&entry.path))
            })
            .cloned()
            .collect();
        let files: Vec<String> = Self::build_logical_payload_groups(
            &listed,
            ArchiveEntryKindFilter::default(),
            ignore_common_files,
        )
        .into_iter()
        .map(|group| group.label)
        .collect();
        // A nested archive or an extensionless name can still hold the ROM.
        let may_hold_rom = |name: &String| {
            self.is_archive_name(Path::new(name))
                || rom_filter.classify_name(name) != KindFilterNameMatch::Rejected
        };
        if files.iter().any(may_hold_rom) {
            return Ok(None);
        }
        match files.as_slice() {
            [] => Ok(None),
            [file] => {
                Ok((!is_patch_filter_candidate_name(file)).then_some(SoleArchiveRom::Unlisted))
            }
            _ if self.interactive_selection_enabled => Ok(None),
            _ => Err(RomWeaverError::no_matching_extract_entries(
                source,
                &rom_filter.flag_label(),
                &format!(
                    "; candidates: {}. Pass --select <pattern> to choose one",
                    files.join(", ")
                ),
            )),
        }
    }

    /// Judged by extension alone: `name` is an archive entry, so no local file of that name is read.
    fn is_archive_name(&self, name: &Path) -> bool {
        self.containers.handlers().iter().any(|handler| {
            let format = handler.descriptor().name;
            (MEMBER_ARCHIVE_FORMATS.contains(&format) || STREAM_CODEC_FORMATS.contains(&format))
                && handler.descriptor().matches_path(name)
        })
    }

    /// Whether `source` is a single compressed stream, such as `.gz`, with no member to select.
    pub(super) fn is_stream_codec(&self, source: &Path) -> bool {
        self.containers
            .probe(source)
            .is_some_and(|handler| STREAM_CODEC_FORMATS.contains(&handler.descriptor().name))
    }

    pub(super) fn is_selection_resolution_error(label: &str) -> bool {
        let lower = label.to_ascii_lowercase();
        lower.contains("requested selections were not found")
            || lower.contains("requested selections resolved to no extractable")
            || lower.contains("does not support --select")
    }

    pub(super) fn prompt_for_container_selections(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        source_label: &str,
        allow_multi_select: bool,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        let entries = handler
            .list_entries(
                &ContainerProbeRequest {
                    source: source.to_path_buf(),
                    split_bin: false,
                    parent: None,
                },
                context,
            )
            .map_err(|error| {
                RomWeaverError::Validation(format!(
                    "interactive selection could not list entries for `{}` ({}): {error}",
                    source.display(),
                    handler.descriptor().name
                ))
            })?;

        let mut unique_entries = Vec::new();
        let mut seen = HashSet::new();
        for entry in entries {
            let normalized = normalize_archive_name(&entry);
            if normalized.is_empty() || !seen.insert(normalized.clone()) {
                continue;
            }
            unique_entries.push(normalized);
        }
        if unique_entries.is_empty() {
            return Err(RomWeaverError::Validation(format!(
                "interactive selection could not list selectable entries for `{}` ({})",
                source.display(),
                handler.descriptor().name
            )));
        }

        // A loose multi-track disc ships a `.cue`/`.gdi` sheet plus its track files of a similar
        // name; group those into a SINGLE candidate so the disc reads as one ROM rather than
        // prompting per track (and dropping the sheet). Selecting the disc expands to every member.
        let groups = Self::group_disc_selection_entries(&unique_entries);
        // A single logical payload (e.g. one disc) needs no prompt - extract its whole group.
        if groups.len() == 1 {
            return Ok(groups
                .into_iter()
                .next()
                .map(|group| group.members)
                .unwrap_or_default());
        }

        let prompt_candidates = groups
            .iter()
            .map(|group| PromptCandidate {
                value: group.label.clone(),
                label: group.label.clone(),
                size: None,
            })
            .collect::<Vec<_>>();
        let heading = format!(
            "{source_label} selection for `{}` did not resolve. Choose {}:",
            source.display(),
            if allow_multi_select {
                "one or more entries"
            } else {
                "one entry"
            }
        );
        let selected_indexes = if allow_multi_select {
            self.prompt_for_selections(&heading, &prompt_candidates)?
        } else {
            self.prompt_for_selection(&heading, &prompt_candidates)?
                .into_iter()
                .collect()
        };
        Ok(selected_indexes
            .into_iter()
            .flat_map(|index| groups[index].members.clone())
            .collect())
    }

    pub(super) fn prompt_for_checksum_candidate(
        &self,
        source: &Path,
        candidates: &[ChecksumExtractCandidate],
        source_label: &str,
        ignored_only: bool,
    ) -> Result<Option<ChecksumExtractCandidate>> {
        if candidates.is_empty() {
            return Ok(None);
        }
        let heading = if ignored_only {
            format!(
                "{source_label} payload candidates for `{}` were ignored by default filters. Choose one entry to continue:",
                source.display()
            )
        } else {
            format!(
                "{source_label} payload selection for `{}` is ambiguous. Choose one entry:",
                source.display()
            )
        };
        let prompt_candidates = candidates
            .iter()
            .map(|candidate| PromptCandidate {
                value: candidate.display_name.clone(),
                label: if ignored_only && candidate.ignored {
                    format!("{} [ignored by default]", candidate.display_name)
                } else {
                    candidate.display_name.clone()
                },
                size: fs::metadata(&candidate.source)
                    .ok()
                    .map(|metadata| metadata.len()),
            })
            .collect::<Vec<_>>();
        let selected_index = self.prompt_for_selection(&heading, &prompt_candidates)?;
        Ok(selected_index.map(|index| candidates[index].clone()))
    }

    pub(super) fn render_checksum_candidate_choices(
        candidates: &[ChecksumExtractCandidate],
    ) -> String {
        if candidates.is_empty() {
            return "(none)".to_string();
        }
        candidates
            .iter()
            .map(|candidate| format!("`{}`", candidate.display_name))
            .collect::<Vec<_>>()
            .join(", ")
    }

    #[cfg(test)]
    pub(super) fn parse_selection_input(
        input: &str,
        candidate_count: usize,
    ) -> ParsedSelectionInput {
        parse_selection_input(input, candidate_count)
    }

    /// Resolve a selection by delegating the terminal IO to the injected prompter. The control flow
    /// (candidate building, retries) stays here; only the rendering and stdin read live in the
    /// front-end's [`SelectionPrompter`].
    pub(super) fn prompt_for_selection(
        &self,
        heading: &str,
        candidates: &[PromptCandidate],
    ) -> Result<Option<usize>> {
        if !self.interactive_selection_enabled || candidates.is_empty() {
            return Ok(None);
        }
        match self.prompter.select(heading, candidates) {
            Selection::Selected(index) if index < candidates.len() => Ok(Some(index)),
            Selection::Selected(_) | Selection::Cancelled => Ok(None),
        }
    }

    pub(super) fn prompt_for_selections(
        &self,
        heading: &str,
        candidates: &[PromptCandidate],
    ) -> Result<Vec<usize>> {
        if !self.interactive_selection_enabled || candidates.is_empty() {
            return Ok(Vec::new());
        }
        match self.prompter.select_many(heading, candidates) {
            SelectionList::Selected(indexes) => Ok(indexes
                .into_iter()
                .filter(|index| *index < candidates.len())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect()),
            SelectionList::Cancelled => Ok(Vec::new()),
        }
    }

    pub(super) fn collect_checksum_extract_candidates(
        &self,
        root: &Path,
    ) -> Result<Vec<ChecksumExtractCandidate>> {
        let mut directories = vec![root.to_path_buf()];
        let mut candidates = Vec::new();
        while let Some(directory) = directories.pop() {
            let mut entries =
                fs::read_dir(&directory)?.collect::<std::result::Result<Vec<_>, _>>()?;
            entries.sort_by_key(|entry| entry.path());

            for entry in entries {
                let path = entry.path();
                let file_type = entry.file_type()?;
                if file_type.is_dir() {
                    directories.push(path);
                    continue;
                }
                if !file_type.is_file() {
                    continue;
                }

                let relative = path.strip_prefix(root).map_err(|_| {
                    RomWeaverError::Validation(format!(
                        "failed to derive checksum candidate path from `{}`",
                        path.display()
                    ))
                })?;
                let display_name = Self::normalize_checksum_candidate_name(relative);
                if display_name.is_empty() {
                    continue;
                }
                let ignored = Self::should_ignore_checksum_candidate(&display_name);
                candidates.push(ChecksumExtractCandidate {
                    source: path,
                    display_name,
                    ignored,
                });
            }
        }

        candidates.sort_by(|left, right| left.display_name.cmp(&right.display_name));
        Ok(candidates)
    }

    pub(super) fn normalize_checksum_candidate_name(path: &Path) -> String {
        path.to_string_lossy()
            .replace('\\', "/")
            .trim_start_matches("./")
            .trim_matches('/')
            .to_string()
    }

    pub(super) fn should_ignore_checksum_candidate(candidate_name: &str) -> bool {
        should_ignore_common_container_file(candidate_name)
    }
}

#[cfg(test)]
mod disc_grouping_tests {
    use super::CliApp;

    #[test]
    fn nfs_companions_are_consumed_only_after_successful_descent() {
        let entries = [
            "a/content/hif_000000.nfs",
            "a/content/hif_000001.nfs",
            "a/code/htk.bin",
            "b/content/hif_000000.nfs",
            "b/content/htk.bin",
        ]
        .map(String::from);
        assert!(CliApp::consumed_nfs_members(&entries, &super::HashSet::new()).is_empty());
        let descended = super::HashSet::from([entries[0].clone()]);
        let consumed = CliApp::consumed_nfs_members(&entries, &descended);
        assert_eq!(consumed, entries[..3].iter().cloned().collect());
    }

    #[test]
    fn nfs_fallback_prompt_groups_parts_with_the_key() {
        let entries = [
            "extra.nes",
            "content/hif_000001.nfs",
            "code/htk.bin",
            "content/hif_000000.nfs",
        ]
        .map(String::from);
        let groups = CliApp::group_disc_selection_entries(&entries);
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].label, "extra.nes");
        assert_eq!(groups[1].label, "content/hif_000000.nfs");
        assert_eq!(groups[1].members, entries[1..]);
    }

    #[test]
    fn nfs_explicit_selection_expands_only_the_selected_dump() {
        let names = [
            "a/content/hif_000000.nfs",
            "a/content/hif_000001.nfs",
            "a/code/htk.bin",
            "b/content/hif_000000.nfs",
            "b/content/htk.bin",
        ]
        .map(String::from);
        let expanded = CliApp::expand_nfs_selections(&names, &[names[0].clone()]);
        assert_eq!(expanded, names[..3]);
        assert!(super::ArchiveEntryKindFilter::new(true, false).matches_payload_name(&names[2]));
    }

    #[test]
    fn nfs_logical_payload_keeps_parts_and_both_key_locations() {
        let names = [
            "game/content/hif_000000.nfs",
            "game/content/hif_000001.nfs",
            "game/content/htk.bin",
            "game/code/htk.bin",
            "other/content/hif_000000.nfs",
            "other/content/htk.bin",
            "game/content/hif_bad.nfs",
            "extra.nes",
        ];
        let entries = names
            .iter()
            .map(|name| super::ContainerListEntry {
                path: (*name).into(),
                size: Some(10),
            })
            .collect::<Vec<_>>();
        let groups = CliApp::build_logical_payload_groups(
            &entries,
            super::ArchiveEntryKindFilter::new(true, false),
            true,
        );
        let group = groups
            .iter()
            .find(|group| group.label == names[0])
            .expect("NFS payload");
        assert_eq!(group.members, names[..4]);
        assert_eq!(group.size, Some(40));
        assert!(!groups.iter().any(|group| group.label == names[1]
            || group.label == names[2]
            || group.label == names[3]));
    }

    #[test]
    fn disc_base_key_strips_directory_extension_and_track_suffix() {
        assert_eq!(CliApp::disc_base_key("Game.cue").as_deref(), Some("game"));
        assert_eq!(
            CliApp::disc_base_key("Game (Track 1).bin").as_deref(),
            Some("game")
        );
        assert_eq!(
            CliApp::disc_base_key("disc/Game (Track 02).bin").as_deref(),
            Some("game")
        );
        assert_eq!(
            CliApp::disc_base_key("nested\\Game.gdi").as_deref(),
            Some("game")
        );
        assert_eq!(CliApp::disc_base_key("image.iso").as_deref(), Some("image"));
    }

    #[test]
    fn disc_base_key_returns_none_for_non_disc_members() {
        assert_eq!(CliApp::disc_base_key("readme.txt"), None);
        assert_eq!(CliApp::disc_base_key("cover.png"), None);
        assert_eq!(CliApp::disc_base_key("patch.bps"), None);
    }

    #[test]
    fn group_disc_selection_entries_collapses_one_disc_into_a_single_group() {
        let entries = vec![
            "Game (Track 1).bin".to_string(),
            "Game (Track 2).bin".to_string(),
            "Game.cue".to_string(),
        ];
        let groups = CliApp::group_disc_selection_entries(&entries);
        assert_eq!(groups.len(), 1);
        let group = &groups[0];
        // The `.cue` sheet wins the display label even though it is listed last.
        assert_eq!(group.label, "Game.cue");
        assert_eq!(group.members.len(), 3);
        assert!(group.members.contains(&"Game (Track 1).bin".to_string()));
        assert!(group.members.contains(&"Game.cue".to_string()));
    }

    #[test]
    fn group_disc_selection_entries_keeps_separate_discs_and_extras_apart() {
        let entries = vec![
            "Alpha.cue".to_string(),
            "Alpha (Track 1).bin".to_string(),
            "Beta.cue".to_string(),
            "Beta (Track 1).bin".to_string(),
            "manual.txt".to_string(),
        ];
        let groups = CliApp::group_disc_selection_entries(&entries);
        // Two discs + one unrelated file => three selection groups (still ambiguous => prompt).
        assert_eq!(groups.len(), 3);
        let labels: Vec<&str> = groups.iter().map(|group| group.label.as_str()).collect();
        assert_eq!(labels, vec!["Alpha.cue", "Beta.cue", "manual.txt"]);
        assert_eq!(groups[0].members.len(), 2);
        assert_eq!(groups[2].members, vec!["manual.txt".to_string()]);
    }

    #[test]
    fn group_disc_selection_entries_preserves_listing_order() {
        let entries = vec!["second.nes".to_string(), "first.nes".to_string()];
        let groups = CliApp::group_disc_selection_entries(&entries);
        let labels: Vec<&str> = groups.iter().map(|group| group.label.as_str()).collect();
        assert_eq!(labels, vec!["second.nes", "first.nes"]);
    }
}
