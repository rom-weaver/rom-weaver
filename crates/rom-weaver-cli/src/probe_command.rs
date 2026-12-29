use super::rom_header_tools::{RomInfoSource, archive_member_path};
use super::selection_resolution::{RomSelectionFlags, SoleArchiveRom};
use super::*;
use rom_weaver_checksum::platform_detection::platform;

struct ProbeContainerOptions {
    kind_filter: ArchiveEntryKindFilter,
    no_ignore: bool,
    split_bin: bool,
    trim_members: bool,
    /// Parent of a differential CHD input; only the CHD probe takes it.
    parent: Option<PathBuf>,
}

/// What the user passed to `probe`, beside the file it was resolved to.
struct ProbedInput<'a> {
    source: &'a Path,
    from_stdin: bool,
    probe_source: &'a Path,
    extracted_archives: usize,
}

impl CliApp {
    pub(super) fn run_probe(&self, mut args: ProbeCommand) -> AppRunOutcome {
        let from_stdin = args.input == Path::new("-");
        let _stdin_guard = match crate::stdin_input::spool_stdin_if_dash(&mut args.input) {
            Ok(guard) => guard,
            Err(error) => {
                return self.finish(
                    "probe",
                    OperationReport::failed(
                        OperationFamily::Command,
                        None,
                        "read",
                        format!("failed to read stdin input: {error}"),
                        None,
                    )
                    .with_error(&error),
                );
            }
        };
        let rom_filter = args.selection.rom_filter();
        let patch_filter = args.selection.patch_filter();
        let ProbeCommand {
            input: source,
            selection:
                ArchiveSelectionArgs {
                    select,
                    filter: _,
                    no_extract,
                    no_ignore,
                },
            split_bin,
            trim_members,
            disc_id,
            rom_info,
            parent,
        } = args;
        // Trim members are reported for the input itself, so it must not be extracted first.
        let no_extract = no_extract || trim_members;
        let kind_filter = Self::archive_entry_kind_filter(rom_filter, patch_filter);
        trace!(
            source = %source.display(),
            selections = select.len(),
            rom_filter,
            patch_filter,
            no_extract,
            no_ignore,
            split_bin,
            trim_members,
            disc_id,
            rom_info,
            parent = ?parent.as_ref().map(|path| path.display().to_string()),
            "starting probe command"
        );
        let context = self.context(ThreadBudget::Fixed(1));
        for path in std::iter::once(&source).chain(parent.as_ref()) {
            if let Some(report) =
                self.require_readable_file(OperationFamily::Command, None, path, None)
            {
                return self.finish("probe", report);
            }
        }

        // A `--filter` already says what to pick, so the listing is judged without one only.
        let reads_listing = rom_info && !kind_filter.enabled();
        let mut sole_rom = None;
        let ResolvedChecksumSource {
            source: probe_source,
            extracted_archives,
            mut cleanup_paths,
        } = match self
            .require_one_rom_for_header(
                &source,
                RomSelectionFlags {
                    select: &select,
                    no_extract: no_extract || !reads_listing,
                    no_ignore,
                },
                &context,
            )
            .and_then(|found| {
                sole_rom = found;
                // Saves and patches beside the one ROM do not make the archive ambiguous.
                // `--no-ignore` asks for every file to count, so the ambiguity stands.
                let resolve_filter = if sole_rom == Some(SoleArchiveRom::Cartridge) && !no_ignore {
                    Self::archive_entry_kind_filter(true, false)
                } else {
                    kind_filter
                };
                self.resolve_probe_source(
                    &source,
                    &select,
                    &context,
                    no_extract,
                    no_ignore,
                    resolve_filter,
                )
            })
            .and_then(|resolved| {
                let shown = if from_stdin {
                    Path::new("-")
                } else {
                    source.as_path()
                };
                Self::refuse_unused_select(
                    &SelectFlag {
                        flag: "--select",
                        select: &select,
                        no_extract,
                    },
                    shown,
                    resolved.extracted_archives,
                )?;
                Ok(resolved)
            }) {
            Ok(resolved) => resolved,
            Err(error) => {
                let mut report = OperationReport::failed_with_error(
                    OperationFamily::Command,
                    None,
                    "prepare",
                    error,
                    context.single_thread_execution(),
                );
                if sole_rom == Some(SoleArchiveRom::Disc)
                    && report.error_code.as_deref()
                        == Some(rom_weaver_core::ERROR_CODE_EXTRACT_AMBIGUOUS_ENTRIES)
                {
                    report.error_code = Some(rom_weaver_core::ERROR_CODE_NO_ROM_HEADER.to_string());
                }
                return self.finish("probe", report);
            }
        };
        let probe_recommendation = self.probe_compress_recommendation(&probe_source);

        self.emit_running(
            OperationLabel {
                command: "probe",
                family: OperationFamily::Command,
                format: None,
            },
            "probe",
            format!("probing handlers for `{}`", probe_source.display()),
            Some(0.0),
            None,
        );

        let options = ProbeContainerOptions {
            kind_filter,
            no_ignore,
            split_bin,
            trim_members,
            parent,
        };
        let mut report = self.probe_resolved_source(
            &probe_source,
            &context,
            &options,
            probe_recommendation.as_ref(),
        );
        if disc_id {
            Self::attach_disc_id_details(&mut report, &probe_source);
        }
        if rom_info {
            let is_stream_codec = self.is_stream_codec(&source);
            let rom = RomInfoSource {
                file: &probe_source,
                extracted_name: (extracted_archives > 0)
                    .then(|| probe_source.file_name())
                    .flatten()
                    .map(|name| name.to_string_lossy().into_owned()),
                extracted_path: cleanup_paths
                    .last()
                    .filter(|_| extracted_archives == 1 && !is_stream_codec)
                    .and_then(|dir| archive_member_path(&probe_source, dir)),
            };
            Self::attach_rom_info(&mut report, rom, &context, &mut cleanup_paths);
        }
        Self::name_user_input_in_failure(
            &mut report,
            ProbedInput {
                source: &source,
                from_stdin,
                probe_source: &probe_source,
                extracted_archives,
            },
        );
        self.finish_probe(
            report,
            &probe_source,
            extracted_archives,
            cleanup_paths,
            probe_recommendation.as_ref(),
        )
    }

    /// Name what the user passed in a failure, not the private staging path it was resolved to.
    fn name_user_input_in_failure(report: &mut OperationReport, input: ProbedInput<'_>) {
        let ProbedInput {
            source,
            from_stdin,
            probe_source,
            extracted_archives,
        } = input;
        if report.status != OperationStatus::Failed || (!from_stdin && probe_source == source) {
            return;
        }
        let shown = if from_stdin {
            "<stdin>".to_string()
        } else {
            source.display().to_string()
        };
        report.label = report
            .label
            .replace(&probe_source.display().to_string(), &shown);
        if from_stdin || extracted_archives == 0 {
            return;
        }
        let prefix = format!("no registered handler matched `{shown}`");
        if report.label.contains(&prefix) {
            let member = probe_source
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default();
            report.label = report.label.replace(
                &prefix,
                &format!(
                    "selected archive member `{member}` of `{shown}` is not a recognised container, patch, or disc image; use `checksum -s` to hash it"
                ),
            );
        }
    }

    fn resolve_probe_source(
        &self,
        source: &Path,
        select: &[String],
        context: &OperationContext,
        no_extract: bool,
        no_ignore: bool,
        kind_filter: ArchiveEntryKindFilter,
    ) -> Result<ResolvedChecksumSource> {
        if !no_extract {
            let labels = AutoExtractResolutionLabels {
                command: "probe",
                family: OperationFamily::Command,
                format: None,
                source_label: "probe",
                temp_prefix: "probe-extract",
            };
            self.resolve_source_with_auto_extract(
                source,
                select,
                context,
                labels,
                AutoExtractResolutionFlags {
                    no_extract: false,
                    no_ignore,
                    kind_filter,
                    stop_on_single_payload_codec: true,
                },
                false,
            )
        } else {
            Ok(ResolvedChecksumSource {
                source: source.to_path_buf(),
                extracted_archives: 0,
                cleanup_paths: Vec::new(),
            })
        }
    }

    fn with_recommended_label(
        &self,
        report: OperationReport,
        recommendation: Option<&CompressFormatRecommendation>,
    ) -> OperationReport {
        if self.emit_progress_events {
            return report;
        }
        Self::append_recommended_compress_label(report, recommendation)
    }

    /// `--parent` names the parent of a differential CHD, so it is refused for any other input
    /// rather than silently ignored.
    pub(super) fn reject_chd_parent_for_non_chd(
        command: &str,
        handler: Option<&dyn ContainerHandler>,
        parent: Option<&Path>,
        source: &Path,
    ) -> Option<OperationReport> {
        let parent = parent?;
        let format = handler.map(|handler| handler.descriptor().name);
        if format.is_some_and(|name| name == rom_weaver_containers::chd::CHD.name) {
            return None;
        }
        debug!(
            command,
            source = %source.display(),
            parent = %parent.display(),
            format,
            "--parent refused for a non-CHD input"
        );
        Some(OperationReport::failed(
            OperationFamily::Container,
            format.map(str::to_string),
            "validate",
            format!(
                "--parent applies only to a CHD input, but `{}` {}",
                source.display(),
                format.map_or_else(
                    || "is not a recognized container".to_string(),
                    |name| format!("was read as {name}")
                )
            ),
            None,
        ))
    }

    /// Tries each probe surface in priority order and returns the first report.
    fn probe_resolved_source(
        &self,
        probe_source: &Path,
        context: &OperationContext,
        options: &ProbeContainerOptions,
        probe_recommendation: Option<&CompressFormatRecommendation>,
    ) -> OperationReport {
        if let Some(report) = Self::reject_chd_parent_for_non_chd(
            "probe",
            self.containers.probe(probe_source).as_deref(),
            options.parent.as_deref(),
            probe_source,
        ) {
            return report;
        }
        if let Some(handler) = self.containers.probe(probe_source) {
            return self.probe_container_source(
                handler.as_ref(),
                probe_source,
                context,
                options,
                probe_recommendation,
            );
        }

        if let Some(handler) = self.patches.probe(probe_source) {
            self.emit_running(
                OperationLabel {
                    command: "probe",
                    family: OperationFamily::Patch,
                    format: Some(handler.descriptor().name),
                },
                "probe",
                format!("parsing `{}`", probe_source.display()),
                Some(0.0),
                None,
            );
            let report = handler
                .parse(probe_source, context)
                .unwrap_or_else(|error| {
                    OperationReport::failed_with_error(
                        OperationFamily::Patch,
                        Some(handler.descriptor().name.to_string()),
                        "probe",
                        error,
                        None,
                    )
                });
            let report = self.with_recommended_label(report, probe_recommendation);
            return Self::attach_patch_probe_details(report);
        }

        if let Some(reason) = explicitly_unsupported_patch_reason_for_path(probe_source) {
            let report = OperationReport::failed(
                OperationFamily::Patch,
                Some("PDS".to_string()),
                "probe",
                format!(
                    "patch format for `{}` is explicitly not supported: {reason}",
                    probe_source.display()
                ),
                context.single_thread_execution(),
            )
            .with_error_code(rom_weaver_core::ERROR_CODE_OPERATION_UNSUPPORTED);
            return self.with_recommended_label(report, probe_recommendation);
        }

        if let Ok(Some(header_match)) = Self::detect_known_rom_header(probe_source) {
            return self.probe_rom_header_report(
                &header_match,
                probe_source,
                context,
                probe_recommendation,
            );
        }

        // A bare `.cue`/`.gdi` sheet: list its referenced track files and detect the
        // console from the first existing one, so hosts can stage identify data for
        // a raw disc dump exactly as they do for a container's probe.
        if let Some(report) = Self::probe_disc_sheet(probe_source) {
            return self.with_recommended_label(report, probe_recommendation);
        }

        // A bare file no handler claims can still carry a disc signature (a raw
        // `.bin` track, a plain `.iso`): report the detected identity instead of
        // failing, so the "no handler" error is reserved for truly opaque bytes.
        let identity = rom_weaver_checksum::detect_rom_identity_for_path(probe_source);
        if !identity.is_empty() {
            let mut report = OperationReport::succeeded(
                OperationFamily::Command,
                Some("rom-identity".to_string()),
                "probe",
                format!(
                    "detected {} data in `{}`",
                    identity.platform.unwrap_or("disc"),
                    probe_source.display()
                ),
                Some(100.0),
                context.single_thread_execution(),
            );
            Self::attach_rom_identity_details(&mut report, probe_source);
            if matches!(identity.platform, Some(platform::GAMECUBE | platform::WII)) {
                Self::attach_raw_disc_header_details(&mut report, probe_source);
            }
            return self.with_recommended_label(report, probe_recommendation);
        }

        let report = OperationReport::failed(
            OperationFamily::Command,
            None,
            "probe",
            format!("no registered handler matched `{}`", probe_source.display()),
            None,
        );
        self.with_recommended_label(report, probe_recommendation)
    }

    fn probe_container_source(
        &self,
        handler: &dyn ContainerHandler,
        probe_source: &Path,
        context: &OperationContext,
        options: &ProbeContainerOptions,
        probe_recommendation: Option<&CompressFormatRecommendation>,
    ) -> OperationReport {
        self.emit_running(
            OperationLabel {
                command: "probe",
                family: OperationFamily::Container,
                format: Some(handler.descriptor().name),
            },
            "probe",
            format!("probing `{}`", probe_source.display()),
            Some(0.0),
            context.single_thread_execution(),
        );
        let request = ContainerProbeRequest {
            source: probe_source.to_path_buf(),
            split_bin: options.split_bin,
            parent: options.parent.clone(),
        };
        let report = handler
            .probe_details(&request, context)
            .unwrap_or_else(|error| {
                // An XISO has no container details to list, but its volume signature still
                // carries the platform. Report that identity instead of failing so hosts
                // can keep CHD out of its output formats; the handler's own probe stays
                // unsupported because other commands read its success as "extractable".
                if handler.descriptor().name == "xiso"
                    && !rom_weaver_checksum::detect_rom_identity_for_path(probe_source).is_empty()
                {
                    debug!(
                        source = %probe_source.display(),
                        "xiso probe reports identity only"
                    );
                    return OperationReport::succeeded(
                        OperationFamily::Container,
                        Some(handler.descriptor().name.to_string()),
                        "probe",
                        format!("{}: XDVDFS volume", handler.descriptor().name),
                        Some(100.0),
                        None,
                    );
                }
                OperationReport::failed_with_error(
                    OperationFamily::Container,
                    Some(handler.descriptor().name.to_string()),
                    "probe",
                    error,
                    None,
                )
            });
        let report = self.with_recommended_label(report, probe_recommendation);
        // Enumerate the container's selectable entries (a cheap, decompression-free
        // central-directory/header scan) so probe is a strict superset of the former `list`
        // command. Honors the same `rom_filter`/`patch_filter`/`no_ignore` selection as extraction.
        let listed_entries = handler
            .list_entry_records(&request, context)
            .ok()
            .map(|entries| {
                if options.kind_filter.disabled() {
                    return entries;
                }
                rom_weaver_core::select_kind_filter_matches(
                    entries
                        .into_iter()
                        .filter(|entry| {
                            options.no_ignore || !should_ignore_common_container_file(&entry.path)
                        })
                        .map(|entry| (options.kind_filter.classify_name(&entry.path), entry))
                        .collect(),
                    false,
                )
            });
        let mut report =
            Self::attach_container_probe_details(report, listed_entries, probe_recommendation);
        if options.trim_members {
            self.attach_trim_member_details(&mut report, handler, probe_source, context);
        }
        // Console + optical medium of the resolved (decoded) source, from a bounded
        // prefix read - the same identity detection checksum/extract surface, now in
        // the probe path so platform identify lives with probe (no-op for archives
        // and other inputs with no on-disc signature).
        Self::attach_rom_identity_details(&mut report, probe_source);
        report
    }

    fn probe_rom_header_report(
        &self,
        header_match: &KnownRomHeaderMatch,
        probe_source: &Path,
        context: &OperationContext,
        probe_recommendation: Option<&CompressFormatRecommendation>,
    ) -> OperationReport {
        let report = OperationReport::succeeded(
            OperationFamily::Command,
            Some("rom-header".to_string()),
            "probe",
            format!(
                "detected ROM header {}; stripped_bytes={}; headered_extension={}; headerless_extension={}",
                header_match.profile_name(),
                header_match
                    .stripped_bytes()
                    .map(|value| value.to_string())
                    .unwrap_or_else(|| "n/a".to_string()),
                header_match.header.headered_extension(),
                header_match.header.headerless_extension()
            ),
            Some(100.0),
            context.single_thread_execution(),
        );
        let mut report = self.with_recommended_label(report, probe_recommendation);
        report.details = Some(json!({
            "rom_header": {
                "profile": header_match.profile_name(),
                "stripped_bytes": header_match.stripped_bytes(),
                "headered_extension": header_match.header.headered_extension(),
                "headerless_extension": header_match.header.headerless_extension(),
            },
        }));
        // Same console/medium detection the container branch attaches, so a bare
        // cartridge ROM reports its platform too. Hosts use it to pick which
        // identify database to load before hashing, and a headered ROM whose
        // extension says nothing (`.bin`, `.rom`) has no other cheap signal.
        Self::attach_rom_identity_details(&mut report, probe_source);
        report
    }

    /// Probe a bare `.cue`/`.gdi` sheet: the referenced files become container-style
    /// entries and the first existing referenced file supplies the platform, read
    /// through the same bounded-prefix detector every other probe surface uses.
    /// `None` when the source is not a sheet or references no existing files.
    fn probe_disc_sheet(source: &Path) -> Option<OperationReport> {
        rom_weaver_core::detect_disc_sheet(source)?;
        let refs = rom_weaver_core::enumerate_disc_sheet_refs(source).ok()?;
        let sheet_dir = source.parent().unwrap_or_else(|| Path::new("."));
        let entries: Vec<rom_weaver_core::ContainerListEntry> = refs
            .referenced_files
            .iter()
            .filter_map(|reference| {
                let path = sheet_dir.join(reference);
                path.is_file().then(|| rom_weaver_core::ContainerListEntry {
                    path: reference.clone(),
                    size: std::fs::metadata(&path).ok().map(|metadata| metadata.len()),
                })
            })
            .collect();
        if entries.is_empty() {
            return None;
        }
        let first_track = sheet_dir.join(&entries[0].path);
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some("disc-sheet".to_string()),
            "probe",
            format!(
                "disc sheet `{}` references {} track file(s)",
                source.display(),
                entries.len()
            ),
            Some(100.0),
            None,
        );
        report = Self::attach_container_probe_details(report, Some(entries), None);
        Self::attach_rom_identity_details(&mut report, &first_track);
        Some(report)
    }

    /// Adds the game ID and title of an uncompressed GameCube or Wii disc, as a container
    /// probe reports them. A header that cannot be read leaves the details unchanged.
    fn attach_raw_disc_header_details(report: &mut OperationReport, source: &Path) {
        let Some(serde_json::Value::Object(details)) = report.details.as_mut() else {
            return;
        };
        if let Err(error) = rom_weaver_containers::write_raw_disc_header_details(source, details) {
            debug!(%error, source = %source.display(), "raw disc header unreadable");
        }
    }

    /// Adds the ID of a CD or GameCube disc. A disc that has none leaves the details unchanged.
    fn attach_disc_id_details(report: &mut OperationReport, source: &Path) {
        if report.status != OperationStatus::Succeeded {
            return;
        }
        match rom_weaver_containers::read_disc_id(source) {
            Ok(Some(disc_id)) => {
                let mut details = operation_report_details(report);
                details.insert("disc_id".to_string(), json!(disc_id));
                report.details = Some(Value::Object(details));
            }
            Ok(None) => trace!(source = %source.display(), "probe source has no disc id"),
            Err(error) => {
                debug!(%error, source = %source.display(), "probe could not read a disc id");
            }
        }
    }

    pub(super) fn finish_probe(
        &self,
        mut report: OperationReport,
        probe_source: &Path,
        extracted_archives: usize,
        cleanup_paths: Vec<PathBuf>,
        recommendation: Option<&CompressFormatRecommendation>,
    ) -> AppRunOutcome {
        if report.status == OperationStatus::Succeeded
            && let Some(recommendation) = recommendation
        {
            let mut details = operation_report_details(&mut report);
            if !details.contains_key("container") {
                details.insert(
                    "recommended_compress_format".to_string(),
                    json!(recommendation.format_name),
                );
                details.insert("reason".to_string(), json!(recommendation.reason));
            }
            report.details = Some(Value::Object(details));
        }
        // The create mode native `chd` auto-inference would pick for a loose disc/raw image, so
        // hosts read it rather than re-deriving it from a byte prefix.
        if report.status == OperationStatus::Succeeded
            && probe_source.is_file()
            && let Some(mode) = Self::chd_create_mode_for_path(probe_source)
        {
            let mut details = operation_report_details(&mut report);
            details.insert("chd_create_mode".to_string(), json!(mode));
            report.details = Some(Value::Object(details));
        }
        if report.status == OperationStatus::Succeeded && extracted_archives > 0 {
            report.label = format!(
                "{}; probe source resolved via {extracted_archives} container extract step(s)",
                report.label
            );
        }
        Self::cleanup_temp_paths(&cleanup_paths);
        self.finish("probe", report)
    }
}
