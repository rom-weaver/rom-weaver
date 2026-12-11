use super::*;

/// Identifies the inner payload selected from a tar stream for the streamed-checksum fast path.
#[derive(Clone, Copy)]
pub(super) struct TarStreamCandidate<'a> {
    tar_format: &'a str,
    candidate_name: &'a str,
    candidate_index: usize,
}

/// The checksum command's stream/auto-extract option flags, grouped so the streaming-checksum
/// helpers take one descriptor instead of threading eight individual arguments.
#[derive(Clone, Copy)]
pub(super) struct ChecksumStreamOptions<'a> {
    pub(super) algo: &'a [String],
    pub(super) select: &'a [String],
    pub(super) kind_filter: ArchiveEntryKindFilter,
    pub(super) no_extract: bool,
    pub(super) no_ignore: bool,
    pub(super) no_trim_fix: bool,
    pub(super) start: Option<u64>,
    pub(super) length: Option<u64>,
}

impl CliApp {
    pub(super) fn try_get_chd_raw_sha1(
        &self,
        source: &Path,
        options: &ChecksumStreamOptions,
        context: &OperationContext,
    ) -> Result<Option<String>> {
        let ChecksumStreamOptions {
            algo,
            select,
            kind_filter,
            no_extract,
            start,
            length,
            ..
        } = *options;
        if self.interactive_selection_enabled
            || no_extract
            || !select.is_empty()
            || start.is_some()
            || length.is_some()
            || !algo
                .iter()
                .any(|algorithm| algorithm.eq_ignore_ascii_case("sha1"))
        {
            return Ok(None);
        }

        let Some(handler) = self.containers.probe(source) else {
            return Ok(None);
        };
        if !handler.descriptor().matches_name("chd") {
            return Ok(None);
        }

        let request = ContainerProbeRequest {
            source: source.to_path_buf(),
            split_bin: false,
        };
        let entries = handler.list_entries(&request, context)?;
        if !Self::chd_raw_sha1_fast_path_entries_supported(&entries) {
            return Ok(None);
        }
        if kind_filter.enabled() && !kind_filter.matches_payload_name(&entries[0]) {
            return Ok(None);
        }

        let report = handler.probe_details(&request, context)?;
        if report.status != OperationStatus::Succeeded {
            return Ok(None);
        }
        let Some(raw_sha1) = Self::extract_chd_raw_sha1_from_probe_details(report.details.as_ref())
        else {
            return Ok(None);
        };
        if !Self::is_valid_sha1_hex(&raw_sha1) {
            return Ok(None);
        }

        Ok(Some(raw_sha1))
    }

    pub(super) fn try_run_checksum_chd_raw_sha1_fast_path(
        &self,
        source: &Path,
        options: &ChecksumStreamOptions,
        context: &OperationContext,
        thread_execution: Option<ThreadExecution>,
    ) -> Result<Option<OperationReport>> {
        let ChecksumStreamOptions {
            algo, no_trim_fix, ..
        } = *options;
        if !no_trim_fix || algo.len() != 1 || !algo[0].eq_ignore_ascii_case("sha1") {
            return Ok(None);
        }
        let Some(raw_sha1) = self.try_get_chd_raw_sha1(source, options, context)? else {
            return Ok(None);
        };

        let mut checksums = BTreeMap::new();
        checksums.insert("sha1".to_string(), raw_sha1.clone());
        Ok(Some(Self::attach_checksum_details(
            OperationReport::succeeded(
                OperationFamily::Checksum,
                Some(self.checksum.name().to_string()),
                "checksum",
                format!("sha1={raw_sha1}; checksum source resolved via chd raw_sha1 fast path"),
                Some(100.0),
                thread_execution,
            ),
            checksums,
        )))
    }

    pub(super) fn chd_raw_sha1_fast_path_entries_supported(entries: &[String]) -> bool {
        if entries.len() != 1 {
            return false;
        }
        let entry = entries[0].to_ascii_lowercase();
        entry.ends_with(".bin") || entry.ends_with(".iso") || entry.ends_with(".img")
    }

    pub(super) fn extract_chd_raw_sha1_from_probe_details(
        details: Option<&Value>,
    ) -> Option<String> {
        let details = details?;
        let Value::Object(map) = details else {
            return None;
        };
        let Value::Object(chd) = map.get("chd")? else {
            return None;
        };
        let value = chd.get("raw_sha1")?.as_str()?.trim().to_ascii_lowercase();
        if value.is_empty() {
            return None;
        }
        Some(value)
    }

    pub(super) fn is_valid_sha1_hex(value: &str) -> bool {
        value.len() == 40 && value.chars().all(|ch| ch.is_ascii_hexdigit())
    }

    pub(super) fn try_run_checksum_tar_stream_auto_extract(
        &self,
        source: &Path,
        options: &ChecksumStreamOptions,
        context: &OperationContext,
    ) -> Result<Option<OperationReport>> {
        let ChecksumStreamOptions {
            algo,
            select,
            kind_filter,
            no_extract,
            no_ignore,
            no_trim_fix,
            start,
            length,
        } = *options;
        if no_extract || !select.is_empty() || start.is_some() || length.is_some() {
            return Ok(None);
        }

        let Some(handler) = self.containers.probe(source) else {
            return Ok(None);
        };
        let tar_format = handler.descriptor().name;
        if !matches!(tar_format, "tar" | "tar.gz" | "tar.bz2" | "tar.xz") {
            return Ok(None);
        }

        let Some((candidate_name, candidate_index)) =
            self.select_tar_stream_checksum_candidate(source, tar_format, no_ignore, kind_filter)?
        else {
            return Ok(None);
        };

        if let Some(next_handler) = self.containers.probe(Path::new(&candidate_name))
            && !next_handler.descriptor().matches_name("xiso")
            && next_handler.capabilities().extract
        {
            return Ok(None);
        }

        if !no_trim_fix {
            let candidate_lower = candidate_name.to_ascii_lowercase();
            if self
                .trim_eligible_kind_for_path(Path::new(&candidate_name))
                .is_some()
                || candidate_lower.ends_with(".iso")
            {
                return Ok(None);
            }
        }

        let report = self.run_checksum_tar_stream_auto_extract(
            source,
            TarStreamCandidate {
                tar_format,
                candidate_name: &candidate_name,
                candidate_index,
            },
            algo,
            context,
        );
        Ok(Some(report))
    }

    pub(super) fn run_checksum_tar_stream_auto_extract(
        &self,
        source: &Path,
        candidate: TarStreamCandidate,
        algo: &[String],
        context: &OperationContext,
    ) -> OperationReport {
        let TarStreamCandidate {
            tar_format,
            candidate_name,
            candidate_index,
        } = candidate;
        trace!(
            source = %source.display(),
            tar_format,
            candidate_name,
            candidate_index,
            algorithm_count = algo.len(),
            "running streamed tar checksum auto-extract fast path"
        );
        let thread_execution = Some(checksum_reader_execution(context));
        self.emit_running(
            OperationLabel {
                command: "checksum",
                family: OperationFamily::Checksum,
                format: Some(self.checksum.name()),
            },
            "prepare",
            format!(
                "streaming checksum payload `{candidate_name}` from `{}` ({tar_format})",
                source.display()
            ),
            None,
            thread_execution.clone(),
        );

        let source_label = format!(
            "checksum source streamed from {tar_format} container entry `{candidate_name}`"
        );
        // A failure keeps the inline plan the `prepare` event reported, not the requested one.
        with_regular_archive_file_entry_reader(
            source,
            tar_format,
            candidate_index,
            candidate_name,
            |entry_reader| {
                self.checksum_stream_reader(
                    entry_reader,
                    algo,
                    context,
                    &thread_execution,
                    &source_label,
                    candidate_name,
                )
            },
        )
        .unwrap_or_else(|error| self.checksum_error_report("checksum", error, thread_execution))
    }

    pub(super) fn select_tar_stream_checksum_candidate(
        &self,
        source: &Path,
        tar_format: &str,
        no_ignore: bool,
        kind_filter: ArchiveEntryKindFilter,
    ) -> Result<Option<(String, usize)>> {
        let mut candidates = BTreeMap::new();
        for entry in list_regular_archive_file_entries(source, tar_format)? {
            let ignored = Self::should_ignore_checksum_candidate(&entry.name);
            candidates.insert(entry.name, (entry.index, ignored));
        }

        let selected = if no_ignore {
            candidates
                .into_iter()
                .map(|(name, (index, _ignored))| (name, index))
                .collect::<Vec<_>>()
        } else {
            candidates
                .into_iter()
                .filter_map(|(name, (index, ignored))| (!ignored).then_some((name, index)))
                .collect::<Vec<_>>()
        };
        if kind_filter.enabled()
            && selected
                .iter()
                .any(|(name, _)| rom_weaver_core::payload_name_needs_content_classification(name))
        {
            return Ok(None);
        }
        let selected = if kind_filter.enabled() {
            rom_weaver_core::select_kind_filter_matches(
                selected
                    .into_iter()
                    .map(|(name, index)| (kind_filter.classify_name(&name), (name, index)))
                    .collect(),
                false,
            )
        } else {
            selected
        };
        if selected.len() != 1 {
            return Ok(None);
        }

        Ok(selected.into_iter().next())
    }

    pub(super) fn select_streamed_checksum_auto_extract_format(
        &self,
        source: &Path,
        options: &ChecksumStreamOptions,
    ) -> Option<&'static str> {
        let ChecksumStreamOptions {
            select,
            kind_filter,
            no_extract,
            no_trim_fix,
            start,
            length,
            ..
        } = *options;
        if no_extract || !select.is_empty() || start.is_some() || length.is_some() {
            return None;
        }

        let handler = self.containers.probe(source)?;
        let stream_format = handler.descriptor().name;
        if !matches!(stream_format, "gz" | "bz2" | "xz" | "zst" | "lz4") {
            return None;
        }
        // A signature-only match may be a raw ROM; the general resolver decides whether to use it raw.
        if !handler.descriptor().matches_path(source) {
            trace!(source = %source.display(), stream_format, "streamed checksum skipped: extension not owned by the container");
            return None;
        }

        if let Some(inferred_output) =
            Self::inferred_stream_extract_output_path(source, stream_format)
        {
            if kind_filter.enabled()
                && (rom_weaver_core::payload_name_needs_content_classification(
                    &inferred_output.to_string_lossy(),
                ) || !kind_filter.matches_payload_name(&inferred_output.to_string_lossy()))
            {
                return None;
            }
            if let Some(next_handler) = self.containers.probe(&inferred_output)
                && !next_handler.descriptor().matches_name("xiso")
                && next_handler.capabilities().extract
            {
                return None;
            }

            if !no_trim_fix && self.trim_eligible_kind_for_path(&inferred_output).is_some() {
                return None;
            }
        } else if kind_filter.enabled() {
            return None;
        }

        Some(stream_format)
    }

    pub(super) fn run_checksum_stream_auto_extract(
        &self,
        source: &Path,
        stream_format: &str,
        algo: &[String],
        context: &OperationContext,
    ) -> OperationReport {
        trace!(
            source = %source.display(),
            stream_format,
            algorithm_count = algo.len(),
            "running streamed checksum auto-extract fast path"
        );
        let thread_execution = Some(checksum_reader_execution(context));
        self.emit_running(
            OperationLabel {
                command: "checksum",
                family: OperationFamily::Checksum,
                format: Some(self.checksum.name()),
            },
            "prepare",
            format!(
                "streaming checksum payload from `{}` ({stream_format})",
                source.display()
            ),
            None,
            thread_execution.clone(),
        );

        let source_label = format!("checksum source streamed from {stream_format} container");
        let output_name = Self::inferred_stream_extract_output_path(source, stream_format)
            .and_then(|path| {
                path.file_name()
                    .map(|name| name.to_string_lossy().into_owned())
            })
            .unwrap_or_else(|| "Extracted file".to_string());
        // A failure keeps the inline plan the `prepare` event reported, not the requested one.
        Self::libarchive_read_filter_for_stream_format(stream_format)
            .and_then(|filter| {
                with_raw_stream_reader(source, stream_format, filter, 64 * 1024, |stream_reader| {
                    self.checksum_stream_reader(
                        stream_reader,
                        algo,
                        context,
                        &thread_execution,
                        &source_label,
                        &output_name,
                    )
                })
            })
            .unwrap_or_else(|error| self.checksum_error_report("checksum", error, thread_execution))
    }

    fn checksum_stream_reader<R: Read + ?Sized>(
        &self,
        reader: &mut R,
        algo: &[String],
        context: &OperationContext,
        thread_execution: &Option<ThreadExecution>,
        source_label: &str,
        file_name: &str,
    ) -> Result<OperationReport> {
        let algorithms = algo
            .iter()
            .map(|algorithm| algorithm.to_ascii_lowercase())
            .collect::<Vec<_>>();
        let checksum_algorithm_count = algorithms.len();
        let mut size = 0;
        let extension = Path::new(file_name)
            .extension()
            .map(|ext| format!(".{}", ext.to_string_lossy()));
        let mut capture = RomCapture::new(
            reader,
            extension,
            algorithms
                .iter()
                .any(|name| name == rom_weaver_checksum::RA_ALGORITHM),
        );
        let mut values = checksum_reader_values_with_progress(
            &mut capture,
            &algorithms,
            context,
            &mut |progress| {
                size = progress.processed_bytes;
                self.emit_running(
                    OperationLabel {
                        command: "checksum",
                        family: OperationFamily::Checksum,
                        format: Some(self.checksum.name()),
                    },
                    "checksum",
                    format!("computing {checksum_algorithm_count} checksum algorithm(s)"),
                    Some(progress.percent()),
                    thread_execution.clone(),
                );
            },
        )?;
        let (rom_identity, ra_hash) = capture.identify_and_hash();
        Self::insert_ra_checksum(&mut values.values, &algorithms, ra_hash.as_deref());
        let mut label = Self::render_streamed_checksum_label(&algorithms, &values.values);
        label.push_str(&format!("; {source_label}"));
        let mut report = Self::attach_checksum_details(
            OperationReport::succeeded(
                OperationFamily::Checksum,
                Some(self.checksum.name().to_string()),
                "checksum",
                label,
                Some(100.0),
                Some(values.execution),
            ),
            values.values,
        );
        let mut details = operation_report_details(&mut report);
        details.insert("size".to_string(), json!(size));
        details.insert("file_name".to_string(), json!(file_name));
        Self::write_identity_details(&mut details, &rom_identity, ra_hash);
        report.details = Some(Value::Object(details));
        if rom_identity.disc_format.is_some() {
            Self::warn_ra_not_computed(
                &mut report,
                &algorithms,
                "a streamed disc image cannot be hashed because disc hashing needs a seekable file",
            );
        }
        Self::warn_when_ra_missing(&mut report, &algorithms, false);
        Ok(report)
    }

    pub(super) fn libarchive_read_filter_for_stream_format(
        stream_format: &str,
    ) -> Result<LibarchiveReadFilter> {
        match stream_format {
            "gz" => Ok(LibarchiveReadFilter::Gzip),
            "bz2" => Ok(LibarchiveReadFilter::Bzip2),
            "xz" => Ok(LibarchiveReadFilter::Xz),
            "zst" => Ok(LibarchiveReadFilter::Zstd),
            "lz4" => Ok(LibarchiveReadFilter::Lz4),
            _ => Err(RomWeaverError::Validation(format!(
                "streamed checksum auto-extract does not support `{stream_format}`"
            ))),
        }
    }

    pub(super) fn inferred_stream_extract_output_path(
        source: &Path,
        stream_format: &str,
    ) -> Option<PathBuf> {
        let file_name = source.file_name()?.to_str()?;
        let extension = match stream_format {
            "gz" => ".gz",
            "bz2" => ".bz2",
            "xz" => ".xz",
            "zst" => ".zst",
            "lz4" => ".lz4",
            _ => return None,
        };
        let file_name_lower = file_name.to_ascii_lowercase();
        let trimmed = if file_name_lower.ends_with(extension) && extension.len() < file_name.len() {
            file_name[..file_name.len() - extension.len()].to_string()
        } else {
            Path::new(file_name)
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or(file_name)
                .to_string()
        };
        let normalized = trimmed.trim().trim_matches('.');
        let output_name = if normalized.is_empty() {
            format!("{stream_format}.out")
        } else {
            normalized.to_string()
        };
        let parent = source
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        Some(parent.join(output_name))
    }

    pub(super) fn render_streamed_checksum_label(
        algorithms: &[String],
        values: &BTreeMap<String, String>,
    ) -> String {
        let mut ordered = Vec::new();
        let mut seen = BTreeSet::new();
        for algorithm in algorithms {
            let normalized = algorithm.trim().to_ascii_lowercase();
            if !seen.insert(normalized.clone()) {
                continue;
            }
            if let Some(value) = values.get(&normalized) {
                ordered.push(format!("{normalized}={value}"));
            }
        }
        if ordered.is_empty() {
            values
                .iter()
                .map(|(algorithm, value)| format!("{algorithm}={value}"))
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            ordered.join(" ")
        }
    }
}

/// How much of a stream [`RomCapture`] keeps for the cartridge RetroAchievements hash.
enum RaCapture {
    /// The platform is not known yet, so everything is kept (at most the identity prefix).
    Pending,
    /// Keep at most this many leading bytes.
    Limit(usize),
    /// No hash is possible or wanted, so nothing is kept.
    Off,
}

/// Passes a stream through while capturing its identity prefix and the leading bytes the
/// cartridge RetroAchievements hash needs. A streamed disc gets an identity but no hash,
/// because disc hashing needs a seekable file.
struct RomCapture<'a, R: Read + ?Sized> {
    inner: &'a mut R,
    identity: rom_weaver_checksum::IdentityPrefix,
    extension: Option<String>,
    bytes: Vec<u8>,
    capture: RaCapture,
}

impl<'a, R: Read + ?Sized> RomCapture<'a, R> {
    fn new(inner: &'a mut R, extension: Option<String>, wants_ra: bool) -> Self {
        Self {
            inner,
            identity: rom_weaver_checksum::IdentityPrefix::new(),
            extension,
            bytes: Vec::new(),
            capture: if wants_ra {
                RaCapture::Pending
            } else {
                RaCapture::Off
            },
        }
    }

    /// Picks the capture limit from the platform detected in the identity prefix.
    fn decide_capture(&self) -> RaCapture {
        let identity = self.identity.detect(self.extension.as_deref());
        if identity.disc_format.is_some() {
            return RaCapture::Off;
        }
        match identity.platform {
            None => RaCapture::Off,
            Some(platform) => rom_weaver_checksum::ra_cartridge_capture_bytes(platform)
                .map_or(RaCapture::Off, RaCapture::Limit),
        }
    }

    /// Detects the platform from the captured prefix and hashes cartridge images.
    fn identify_and_hash(self) -> (rom_weaver_checksum::RomIdentity, Option<String>) {
        let identity = self.identity.detect(self.extension.as_deref());
        let hash = match (identity.platform, &self.capture) {
            (Some(platform), RaCapture::Pending | RaCapture::Limit(_))
                if identity.disc_format.is_none() =>
            {
                rom_weaver_checksum::ra_hash_cartridge_bytes(platform, &self.bytes)
            }
            _ => None,
        };
        (identity, hash)
    }
}

impl<R: Read + ?Sized> Read for RomCapture<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let read = self.inner.read(buf)?;
        self.identity.push(&buf[..read]);
        if matches!(self.capture, RaCapture::Pending) && self.identity.is_full() {
            self.capture = self.decide_capture();
        }
        match self.capture {
            RaCapture::Pending => self.bytes.extend_from_slice(&buf[..read]),
            RaCapture::Limit(limit) => {
                let room = limit.saturating_sub(self.bytes.len());
                self.bytes.extend_from_slice(&buf[..read.min(room)]);
            }
            RaCapture::Off => self.bytes = Vec::new(),
        }
        Ok(read)
    }
}
