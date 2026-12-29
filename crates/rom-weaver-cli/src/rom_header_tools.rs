//! The `header` commands, and the ROM header fields `probe` shows.
//!
//! Each tool runs the same routine `patch apply` uses for the matching option, so its output has
//! the same bytes: [`CliApp::copy_skipping_prefix`] for `--output-header strip`,
//! [`CliApp::copy_with_optional_header`] for `--output-header keep`,
//! [`CliApp::rewrite_n64_byte_order`] for `--n64-byte-order`, and
//! [`CliApp::repair_checksum_file_in_place`] for `--repair-checksum`.

use super::rom_header_info::{
    ROM_TAIL_BYTES, RomHeaderChecksum, RomHeaderInfo, RomHeaderSource, STORED_CHECKSUM_FIELD,
    find_gba_save_marker, gba_save_marker_overlap, has_copier_header_size, is_blank_prefix_only,
    parse_rom_header,
};
use super::*;
use crate::header_detection_and_finalize::pce_header_removal_note;
use crate::header_repair_systems::{
    SNES_EXTENDED_HEADER_BYTES, SNES_HEADER_BYTES, snes_exhirom_header_offset,
};
use crate::selection_resolution::{RomSelectionFlags, SoleArchiveRom};
use rom_weaver_core::ERROR_CODE_NO_ROM_HEADER;

const HEADER_REMOVE_COMMAND: &str = "header-remove";
const HEADER_ADD_COMMAND: &str = "header-add";
const HEADER_REPAIR_COMMAND: &str = "header-repair";
const N64_BYTE_ORDER_COMMAND: &str = "header-n64-byte-order";

/// The JSON key `probe` puts a ROM's [`RomHeaderInfo`] under.
const ROM_INFO_DETAILS_KEY: &str = "rom_info";

/// Repair profiles that only check or clean a header, which stores no checksum.
const CHECKSUMLESS_PROFILES: [&str; 12] = [
    "atari-7800",
    "atari-jaguar",
    "atari-lynx",
    "colecovision",
    "fds",
    "intellivision",
    "msx",
    "neo-geo-pocket",
    "nes",
    "pce-tg16",
    "virtual-boy",
    "watara-supervision",
];

/// GBA ROMs larger than this are not scanned for a save library name.
const GBA_SAVE_SCAN_LIMIT: u64 = 64 * 1024 * 1024;
const GBA_SAVE_SCAN_CHUNK: usize = 1024 * 1024;

/// What a header tool reads and where it writes, gathered from its command arguments.
struct HeaderToolRequest<'a> {
    command: &'static str,
    input: &'a Path,
    output: &'a Path,
    select: &'a [String],
    no_extract: bool,
    no_ignore: bool,
    threads: ThreadBudget,
    force: bool,
}

/// The ROM a header tool works on once any archive is extracted.
struct ResolvedHeaderToolInput {
    path: PathBuf,
    notes: Vec<String>,
    /// Its path inside the innermost archive it came out of.
    member: Option<String>,
}

/// The ROM file `probe` reads a header from.
pub(super) struct RomInfoSource<'a> {
    pub(super) file: &'a Path,
    /// Its file name, when it came out of an archive.
    pub(super) extracted_name: Option<String>,
    /// Its path inside the archive, set only when `--select` picks it again.
    pub(super) extracted_path: Option<String>,
}

/// `path` relative to the directory it was extracted into, `/`-separated.
/// Fails when `source` is a disc sheet. `shown` names it the way the user passed it.
pub(super) fn refuse_disc_sheet(source: &Path, shown: impl FnOnce() -> String) -> Result<()> {
    if rom_weaver_core::detect_disc_sheet(source).is_none() {
        return Ok(());
    }
    Err(RomWeaverError::Validation(format!(
        "`{}` is a disc sheet, not a cartridge ROM; header commands do not change discs",
        shown()
    )))
}

/// Fails when `input` is an empty file. `outcome` says what was not done, such as `added`.
pub(super) fn refuse_empty_input(input: &Path, outcome: &str) -> Result<()> {
    if fs::metadata(input).io_op(IoOp::Inspect, input)?.len() > 0 {
        return Ok(());
    }
    Err(RomWeaverError::Validation(format!(
        "`{}` is empty; nothing {outcome}",
        input.display()
    )))
}

/// The `header repair` result line, from the repaired profiles that have no checksum and those
/// that do.
fn repaired_label((headers, checksums): (Vec<&str>, Vec<&str>)) -> String {
    let checksum = format!("repaired internal checksum ({})", checksums.join(", "));
    let header = format!("header ({})", headers.join(", "));
    match (checksums.is_empty(), headers.is_empty()) {
        (true, _) => format!("repaired {header}"),
        (false, true) => checksum,
        (false, false) => format!("{checksum} and {header}"),
    }
}

pub(super) fn archive_member_path(path: &Path, extract_dir: &Path) -> Option<String> {
    let member = path.strip_prefix(extract_dir).ok()?;
    let parts: Vec<_> = member.iter().map(|part| part.to_string_lossy()).collect();
    Some(parts.join("/"))
}

/// What one header tool did to the bytes, for its report.
struct HeaderToolResult {
    stage: &'static str,
    label: String,
    details: Value,
    warnings: Vec<String>,
}

impl CliApp {
    pub(super) fn run_header(&self, command: HeaderCommands) -> AppRunOutcome {
        match command {
            HeaderCommands::Remove(args) => self.run_header_remove(args),
            HeaderCommands::Add(args) => self.run_header_add(args),
            HeaderCommands::Repair(args) => self.run_header_repair(args),
            HeaderCommands::N64ByteOrder(args) => self.run_n64_byte_order(args),
        }
    }

    /// Adds a cartridge ROM's header fields to a `probe` report as `details.rom_info`, and turns
    /// the "no handler" failure into a success when the header is all there is to report. A
    /// container, patch, or disc image keeps its report.
    pub(super) fn attach_rom_info(
        report: &mut OperationReport,
        source: RomInfoSource<'_>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) {
        let path = source.file;
        if report.family != OperationFamily::Command
            || rom_weaver_core::detect_disc_sheet(path).is_some()
            || rom_weaver_checksum::detect_rom_identity_for_path(path)
                .disc_format
                .is_some()
        {
            return;
        }
        let mut info = match Self::inspect_rom_header(path, context, temp_paths) {
            Ok(Some(info)) => info,
            Ok(None) => {
                if report.status != OperationStatus::Succeeded {
                    report.error_code = Some(ERROR_CODE_NO_ROM_HEADER.to_string());
                }
                return trace!(path = %path.display(), "probe: no readable ROM header");
            }
            Err(error) => {
                debug!(%error, path = %path.display(), "probe could not read the ROM header");
                return;
            }
        };
        info.extracted_name = source.extracted_name;
        info.extracted_path = source.extracted_path;
        if report.status != OperationStatus::Succeeded {
            *report = OperationReport::succeeded(
                OperationFamily::Command,
                Some("rom-header".to_string()),
                "probe",
                format!("detected {} ROM header", info.system_name),
                Some(100.0),
                context.single_thread_execution(),
            );
            Self::attach_rom_identity_details(report, path);
        }
        let mut details = operation_report_details(report);
        details.insert(ROM_INFO_DETAILS_KEY.to_string(), json!(info));
        report.details = Some(Value::Object(details));
    }

    /// Reads the header of the ROM at `path` and checks its stored checksum, or returns `None`
    /// when no supported system's header is there. `path`'s extension guides detection, as it
    /// does for `patch apply`.
    fn inspect_rom_header(
        path: &Path,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<Option<RomHeaderInfo>> {
        let Some(mut info) = Self::read_rom_header(path)? else {
            return Ok(None);
        };
        let stored = info.stored_checksum();
        info.fields
            .retain(|field| field.name != STORED_CHECKSUM_FIELD);
        let Some(stored) = stored else {
            return Ok(Some(info));
        };
        let not_checked = |mut info: RomHeaderInfo, stored: String| {
            info.fields.push(RomHeaderField {
                name: "Checksum (not checked)".to_string(),
                value: stored,
            });
            Ok(Some(info))
        };
        let Some(profile) = info.checksum_profile() else {
            debug!(system = %info.system, "probe: stored checksum cannot be checked here");
            return not_checked(info, stored);
        };
        let scratch = context.temp_paths().next_path(
            "rom-info-checksum",
            path.extension().and_then(|value| value.to_str()),
        );
        temp_paths.push(scratch.clone());
        let outcome = match Self::validate_rom_info_checksum(path, profile, &scratch) {
            Ok(outcome) => outcome,
            // The header itself was read, so a folder with no room for the copy only costs the
            // verdict.
            Err(error) => {
                debug!(%error, profile, "probe: header checksum could not be checked");
                return not_checked(info, stored);
            }
        };
        let valid = outcome.matched_without_changes.contains(&profile);
        let repaired = outcome.repaired_profiles.contains(&profile);
        if !valid && !repaired {
            // The repair did not recognise this header (a size it refuses, for instance), so it
            // has no verdict to give.
            trace!(profile, "probe: checksum profile did not match the header");
            return not_checked(info, stored);
        }
        let expected = if valid {
            Some(stored.clone())
        } else {
            Self::read_rom_header(&scratch)?.and_then(|repaired| repaired.stored_checksum())
        };
        info.checksum = Some(RomHeaderChecksum {
            stored,
            expected,
            valid,
        });
        Ok(Some(info))
    }

    /// Runs the checksum repair on a scratch copy of the ROM at `path`. The Nintendo DS checksum
    /// covers only the header, so its ROMs, up to 512 MiB, are copied no further than that.
    fn validate_rom_info_checksum(
        path: &Path,
        profile: &str,
        scratch: &Path,
    ) -> Result<HeaderRepairOutcome> {
        if let Some(parent) = scratch.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        if profile != "nds" {
            return Self::validate_checksum_file(path, Some(path), scratch);
        }
        let mut file = File::open(path).io_op(IoOp::Open, path)?;
        let header = rom_weaver_core::read_up_to(&mut file, ROM_HEADER_SCAN_BYTES)?;
        fs::write(scratch, header).io_op(IoOp::Write, scratch)?;
        Self::repair_checksum_file_in_place(scratch, Some(path))
    }

    /// Parses the header at `path` without checking its checksum.
    fn read_rom_header(path: &Path) -> Result<Option<RomHeaderInfo>> {
        let len = fs::metadata(path).io_op(IoOp::Inspect, path)?.len();
        let mut file = File::open(path).io_op(IoOp::Open, path)?;
        let prefix = rom_weaver_core::read_up_to(&mut file, ROM_HEADER_SCAN_BYTES)?;
        let tail = if len > prefix.len() as u64 {
            let tail_len = ROM_TAIL_BYTES.min(usize::try_from(len).unwrap_or(ROM_TAIL_BYTES));
            file.seek(SeekFrom::Start(len - tail_len as u64))?;
            rom_weaver_core::read_up_to(&mut file, tail_len)?
        } else {
            prefix[prefix.len().saturating_sub(ROM_TAIL_BYTES)..].to_vec()
        };
        let gba_save_marker =
            if header_has_gba_boot_signature(&prefix) && len <= GBA_SAVE_SCAN_LIMIT {
                Self::scan_gba_save_marker(path)?
            } else {
                None
            };
        let exhirom_offset = snes_exhirom_header_offset(len);
        let snes_exhirom_header = if len >= (exhirom_offset + SNES_HEADER_BYTES) as u64 {
            file.seek(SeekFrom::Start(
                (exhirom_offset - SNES_EXTENDED_HEADER_BYTES) as u64,
            ))?;
            Some(rom_weaver_core::read_up_to(
                &mut file,
                SNES_EXTENDED_HEADER_BYTES + SNES_HEADER_BYTES,
            )?)
        } else {
            None
        };
        let extension = Self::header_extension(path);
        Ok(parse_rom_header(&RomHeaderSource {
            prefix: &prefix,
            tail: &tail,
            len,
            extension: extension.as_deref(),
            gba_save_marker,
            snes_exhirom_header: snes_exhirom_header.as_deref(),
        }))
    }

    /// The save library a GBA ROM links, found by reading the whole file in overlapping chunks.
    fn scan_gba_save_marker(path: &Path) -> Result<Option<usize>> {
        let mut file = BufReader::new(File::open(path).io_op(IoOp::Open, path)?);
        let overlap = gba_save_marker_overlap();
        let mut window = Vec::with_capacity(GBA_SAVE_SCAN_CHUNK + overlap);
        let mut chunk = vec![0_u8; GBA_SAVE_SCAN_CHUNK];
        loop {
            let read = file.read(&mut chunk)?;
            if read == 0 {
                return Ok(None);
            }
            window.extend_from_slice(&chunk[..read]);
            if let Some((index, _)) = find_gba_save_marker(&window) {
                trace!(path = %path.display(), index, "GBA save library found");
                return Ok(Some(index));
            }
            let keep = window.len().min(overlap.saturating_sub(1));
            window.drain(..window.len() - keep);
        }
    }

    /// Checks a header tool's input and output, resolves any archive, and runs `transform` from
    /// the resolved ROM into a staged file that is published to `--output` once it succeeds.
    fn run_header_tool(
        &self,
        request: &HeaderToolRequest<'_>,
        extra_inputs: &[&Path],
        transform: impl FnOnce(&Path, &Path) -> Result<HeaderToolResult>,
    ) -> AppRunOutcome {
        let command = request.command;
        for path in std::iter::once(request.input).chain(extra_inputs.iter().copied()) {
            if let Some(report) =
                self.require_readable_file(OperationFamily::Command, None, path, None)
            {
                return self.finish(command, report);
            }
            if rom_weaver_core::paths_refer_to_same_file(path, request.output) {
                return self.finish(
                    command,
                    OperationReport::failed(
                        OperationFamily::Command,
                        None,
                        "validate",
                        format!(
                            "--output and `{}` resolve to the same file; choose a different --output path",
                            path.display()
                        ),
                        None,
                    ),
                );
            }
        }
        if let Err(error) = Self::require_tool_outputs_available(
            std::slice::from_ref(&request.output.to_path_buf()),
            request.force,
        ) {
            return self.finish(
                command,
                OperationReport::failed_with_error(
                    OperationFamily::Command,
                    None,
                    "validate",
                    error,
                    None,
                ),
            );
        }
        let context = self.context(request.threads);
        let mut temp_paths = Vec::new();
        let report = self
            .prepare_header_tool(request, &context, &mut temp_paths, transform)
            .unwrap_or_else(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Command,
                    None,
                    "write",
                    error,
                    context.single_thread_execution(),
                )
            });
        Self::cleanup_temp_paths(&temp_paths);
        self.finish(command, report)
    }

    fn prepare_header_tool(
        &self,
        request: &HeaderToolRequest<'_>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
        transform: impl FnOnce(&Path, &Path) -> Result<HeaderToolResult>,
    ) -> Result<OperationReport> {
        let resolved = self.resolve_header_tool_input(request, context, temp_paths)?;
        if rom_weaver_core::paths_refer_to_same_file(&resolved.path, request.output) {
            return Err(RomWeaverError::Validation(format!(
                "--output and `{}` resolve to the same file; choose a different --output path",
                resolved.path.display()
            )));
        }
        self.emit_running(
            OperationLabel {
                command: request.command,
                family: OperationFamily::Command,
                format: None,
            },
            "write",
            format!("writing `{}`", request.output.display()),
            Some(0.0),
            context.single_thread_execution(),
        );
        let staged = context.temp_paths().next_path(
            "header-tool-output",
            request.output.extension().and_then(|value| value.to_str()),
        );
        temp_paths.push(staged.clone());
        let result = transform(&resolved.path, &staged).map_err(|error| {
            match (error, &resolved.member) {
                // Name what the user passed, not the temporary file extracted from it.
                (RomWeaverError::Validation(message), Some(member)) => {
                    RomWeaverError::Validation(message.replace(
                        &resolved.path.display().to_string(),
                        &format!("{member}` in `{}", request.input.display()),
                    ))
                }
                (error, _) => error,
            }
        })?;
        context.cancel().check()?;
        Self::require_tool_outputs_available(
            std::slice::from_ref(&request.output.to_path_buf()),
            request.force,
        )?;
        if let Some(parent) = request
            .output
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        Self::publish_tool_output(&staged, request.output, request.force)?;
        let mut label = format!("{}; wrote `{}`", result.label, request.output.display());
        for note in &resolved.notes {
            label.push_str(&format!("; {note}"));
        }
        for warning in &result.warnings {
            label.push_str(&format!("; warning: {warning}"));
        }
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            None,
            result.stage,
            label,
            Some(100.0),
            context.single_thread_execution(),
        );
        report.details = Some(result.details);
        Self::append_report_warnings(&mut report, result.warnings);
        Ok(Self::attach_emitted_files_details(
            report,
            vec![request.output.to_path_buf()],
            Some("rom"),
        ))
    }

    /// Extracts the ROM from an archive input, as `patch apply` does, unless `--no-extract`.
    fn resolve_header_tool_input(
        &self,
        request: &HeaderToolRequest<'_>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<ResolvedHeaderToolInput> {
        let &HeaderToolRequest {
            command,
            input,
            select,
            no_extract,
            no_ignore,
            ..
        } = request;
        let flags = RomSelectionFlags {
            select,
            no_extract,
            no_ignore,
        };
        // The extraction's own ROM filter picks the one ROM. An unlisted sole file would fail it.
        let sole_rom = self.require_one_rom_for_header(input, flags, context)?;
        let rom_filter = sole_rom != Some(SoleArchiveRom::Unlisted);
        let resolved = self.resolve_source_with_auto_extract(
            input,
            select,
            context,
            AutoExtractResolutionLabels {
                command,
                family: OperationFamily::Command,
                format: None,
                source_label: "ROM",
                temp_prefix: "header-tool-input-extract",
            },
            AutoExtractResolutionFlags {
                no_extract,
                no_ignore,
                kind_filter: Self::archive_entry_kind_filter(rom_filter, false),
                stop_on_single_payload_codec: false,
            },
            true,
        )?;
        Self::refuse_unused_select(
            &SelectFlag {
                flag: "--select",
                select,
                no_extract,
            },
            input,
            resolved.extracted_archives,
        )?;
        let member = resolved
            .cleanup_paths
            .last()
            .and_then(|dir| archive_member_path(&resolved.source, dir));
        temp_paths.extend(resolved.cleanup_paths);
        refuse_disc_sheet(&resolved.source, || {
            member.as_deref().map_or_else(
                || input.display().to_string(),
                |member| format!("{member}` in `{}", input.display()),
            )
        })?;
        let mut notes = Vec::new();
        if resolved.extracted_archives > 0 {
            notes.push(format!(
                "ROM resolved via {} container extract step(s)",
                resolved.extracted_archives
            ));
        }
        Ok(ResolvedHeaderToolInput {
            path: resolved.source,
            notes,
            member,
        })
    }

    /// [`CliApp::detect_strippable_rom_header`], refusing a file that only starts with zeros.
    pub(super) fn detect_editable_rom_header(path: &Path) -> Result<KnownRomHeaderMatch> {
        let matched = Self::detect_strippable_rom_header(path)?;
        let len = fs::metadata(path).io_op(IoOp::Inspect, path)?.len();
        if is_blank_prefix_only(matched.header, len) {
            return Err(RomWeaverError::Validation(format!(
                "`{}` has no removable header: its first {ROM_HEADER_BYTES} bytes are zeros, but its size is not that of a ROM with a copier header",
                path.display()
            )));
        }
        Ok(matched)
    }

    fn run_header_remove(&self, args: HeaderRemoveCommand) -> AppRunOutcome {
        let request = HeaderToolRequest {
            command: HEADER_REMOVE_COMMAND,
            input: &args.input,
            output: &args.output,
            select: &args.common.select,
            no_extract: args.common.no_extract,
            no_ignore: args.common.no_ignore,
            threads: args.common.threading.threads,
            force: args.common.force,
        };
        self.run_header_tool(&request, &[], |input, staged| {
            let header = Self::detect_editable_rom_header(input)?;
            let bytes = header.stripped_bytes().unwrap_or(ROM_HEADER_BYTES);
            debug!(header = ?header.header, bytes, "removing ROM header");
            Self::copy_skipping_prefix(input, staged, bytes as u64)?;
            let kind = super::rom_header_info::removable_header_kind_for(
                header.header,
                Self::header_extension(input).as_deref(),
            );
            Ok(HeaderToolResult {
                stage: "strip",
                label: format!("removed {bytes}-byte {kind} header"),
                details: json!({ "header": { "kind": kind, "bytes": bytes } }),
                warnings: Vec::new(),
            })
        })
    }

    fn run_header_add(&self, args: HeaderAddCommand) -> AppRunOutcome {
        let request = HeaderToolRequest {
            command: HEADER_ADD_COMMAND,
            input: &args.input,
            output: &args.output,
            select: &args.common.select,
            no_extract: args.common.no_extract,
            no_ignore: args.common.no_ignore,
            threads: args.common.threading.threads,
            force: args.common.force,
        };
        let from = args.from.clone();
        let blank = args.blank;
        let extra: Vec<&Path> = from.iter().map(PathBuf::as_path).collect();
        self.run_header_tool(&request, &extra, |input, staged| {
            if let Ok(existing) = Self::detect_editable_rom_header(input) {
                return Err(RomWeaverError::Validation(format!(
                    "`{}` already has a removable header ({}); remove it first with `header remove`",
                    input.display(),
                    super::rom_header_info::removable_header_kind_for(existing.header, Self::header_extension(input).as_deref())
                )));
            }
            let (header, kind, source) = match (&from, blank) {
                (Some(from), _) => {
                    let matched = Self::detect_editable_rom_header(from)?;
                    let bytes = matched.stripped_bytes().unwrap_or(ROM_HEADER_BYTES);
                    let mut header = vec![0_u8; bytes];
                    File::open(from)
                        .io_op(IoOp::Open, from)?
                        .read_exact(&mut header)?;
                    (
                        header,
                        super::rom_header_info::removable_header_kind_for(matched.header, Self::header_extension(from).as_deref()),
                        json!(from.display().to_string()),
                    )
                }
                (None, Some(BlankCopierHeader::Snes)) => {
                    (vec![0_u8; ROM_HEADER_BYTES], "snes-copier", json!("blank"))
                }
                (None, Some(BlankCopierHeader::Pce)) => {
                    (vec![0_u8; ROM_HEADER_BYTES], "pce-copier", json!("blank"))
                }
                (None, None) => {
                    return Err(RomWeaverError::usage(
                        "header add needs --from ROM or --blank snes|pce",
                    ));
                }
            };
            refuse_empty_input(input, "added")?;
            let input_len = fs::metadata(input).io_op(IoOp::Inspect, input)?.len();
            // A file this shape already starts with a copier header, recognised or not.
            if header.len() == ROM_HEADER_BYTES && has_copier_header_size(input_len) {
                return Err(RomWeaverError::Validation(format!(
                    "`{}` is {ROM_HEADER_BYTES} bytes over a whole number of KiB, so it seems to have a copier header already; nothing added",
                    input.display()
                )));
            }
            debug!(kind, bytes = header.len(), "adding ROM header");
            Self::copy_with_optional_header(input, staged, Some(&header))?;
            Ok(HeaderToolResult {
                stage: "add-header",
                label: format!("added {}-byte {kind} header", header.len()),
                details: json!({ "header": { "kind": kind, "bytes": header.len(), "source": source } }),
                warnings: Vec::new(),
            })
        })
    }

    fn run_n64_byte_order(&self, args: N64ByteOrderCommand) -> AppRunOutcome {
        let request = HeaderToolRequest {
            command: N64_BYTE_ORDER_COMMAND,
            input: &args.input,
            output: &args.output,
            select: &args.common.select,
            no_extract: args.common.no_extract,
            no_ignore: args.common.no_ignore,
            threads: args.common.threading.threads,
            force: args.common.force,
        };
        let target = args.to;
        self.run_header_tool(&request, &[], |input, staged| {
            let Some(from) = Self::detect_n64_byte_order_path(input)? else {
                return Err(RomWeaverError::Validation(format!(
                    "`{}` is not an N64 ROM: its first word is not an N64 header in any byte order",
                    input.display()
                )));
            };
            let to = target.order();
            debug!(from = from.id(), to = to.id(), "rewriting N64 byte order");
            let label = if from == to {
                Self::copy_with_optional_header(input, staged, None)?;
                format!("ROM is already {}; copied unchanged", target.id())
            } else {
                Self::rewrite_n64_byte_order(input, staged, from, to)?;
                format!(
                    "converted N64 ROM from {} to {}",
                    N64ByteOrderTarget::from_order(from).id(),
                    target.id()
                )
            };
            Ok(HeaderToolResult {
                stage: "convert",
                label,
                details: json!({
                    "n64_byte_order": {
                        "from": N64ByteOrderTarget::from_order(from),
                        "to": target,
                    }
                }),
                warnings: Vec::new(),
            })
        })
    }

    fn run_header_repair(&self, args: HeaderRepairCommand) -> AppRunOutcome {
        let request = HeaderToolRequest {
            command: HEADER_REPAIR_COMMAND,
            input: &args.input,
            output: &args.output,
            select: &args.common.select,
            no_extract: args.common.no_extract,
            no_ignore: args.common.no_ignore,
            threads: args.common.threading.threads,
            force: args.common.force,
        };
        self.run_header_tool(&request, &[], |input, staged| {
            refuse_empty_input(input, "repaired")?;
            Self::copy_with_optional_header(input, staged, None)?;
            let outcome = Self::repair_checksum_file_in_place(staged, Some(input))?;
            if let Some(cic) = outcome.unsupported_n64_cic
                && outcome.repaired_profiles.is_empty()
            {
                return Err(RomWeaverError::Validation(format!(
                    "`{}` uses the N64 CIC-{} boot chip, whose checksum cannot be repaired; nothing written",
                    input.display(),
                    cic.label()
                )));
            }
            let split_by_checksum = |profiles: &[&'static str]| -> (Vec<_>, Vec<_>) {
                profiles
                    .iter()
                    .copied()
                    .partition(|profile| CHECKSUMLESS_PROFILES.contains(profile))
            };
            let (without_checksum, already_valid) =
                split_by_checksum(&outcome.matched_without_changes);
            let mut warnings = Vec::new();
            let label = if let Some(note) = pce_header_removal_note(&outcome.repaired_profiles) {
                note
            } else if !outcome.repaired_profiles.is_empty() {
                repaired_label(split_by_checksum(&outcome.repaired_profiles))
            } else if !already_valid.is_empty() {
                format!(
                    "internal checksum already valid ({}); copied unchanged",
                    already_valid.join(", ")
                )
            } else if !without_checksum.is_empty() {
                format!(
                    "no checksum to repair: this header has none ({}); copied unchanged",
                    without_checksum.join(", ")
                )
            } else {
                warnings.push(
                    "no supported header repair profile matched; output left unchanged".to_string(),
                );
                "no checksum repaired".to_string()
            };
            Ok(HeaderToolResult {
                stage: "repair",
                label,
                details: json!({
                    "checksum_repair": {
                        "repaired": outcome.repaired_profiles,
                        "already_valid": already_valid,
                    }
                }),
                warnings,
            })
        })
    }
}

#[cfg(test)]
#[path = "../tests/unit/rom_header_tools.rs"]
mod tests;
