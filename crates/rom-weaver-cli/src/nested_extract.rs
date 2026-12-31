use super::*;

pub(super) struct NestedExtractRequest<'a> {
    pub(super) root_source: &'a Path,
    pub(super) root_candidates: &'a [PathBuf],
    pub(super) preserve_nested_formats: &'a [String],
    pub(super) kind_filter: ArchiveEntryKindFilter,
    pub(super) ignore_common_files: bool,
    pub(super) overwrite: bool,
}

/// Unpack folder and container file name pairs, one per nested container.
pub(super) type UnpackedDirs = Vec<(PathBuf, String)>;

fn record_unpacked_dir(unpacked_dirs: &mut UnpackedDirs, source: &Path, out_dir: &Path) {
    if let Some(name) = source.file_name() {
        unpacked_dirs.push((
            fs::canonicalize(out_dir).unwrap_or_else(|_| out_dir.to_path_buf()),
            name.to_string_lossy().into_owned(),
        ));
    }
}

/// The result of descending nested archives during a single `extract` command.
pub(super) struct NestedExtractOutcome {
    /// Number of nested containers that were extracted.
    pub(super) count: usize,
    /// Normalized canonical paths of every container we descended into (the intermediate archives).
    pub(super) descended: HashSet<String>,
    /// `emitted_files` detail objects (with checksums when requested) for every file produced by the
    /// nested levels, in extraction order.
    pub(super) emitted_details: Vec<Value>,
    /// Each folder a nested container was unpacked into, with that container's file name. The
    /// folder is named after the stem, so this is the only record of the real name.
    pub(super) unpacked_dirs: UnpackedDirs,
    /// Failure message of the first recognized NFS head that could not be decoded (for example a
    /// missing or wrong `htk.bin`). The raw files stay as plain outputs; only a caller that needs the
    /// decoded disc (Apply/ingest) turns this into an error.
    pub(super) unreadable_nfs: Option<RomWeaverError>,
}

impl CliApp {
    pub(super) fn finish(&self, command: &str, mut report: OperationReport) -> AppRunOutcome {
        trace!(
            command,
            family = ?report.family,
            format = ?report.format,
            stage = %report.stage,
            status = ?report.status,
            percent = ?report.percent,
            label = %report.label,
            "finishing command with terminal report"
        );
        let warnings = std::mem::take(
            &mut *self
                .extraction_warnings
                .lock()
                .unwrap_or_else(|error| error.into_inner()),
        );
        Self::append_report_warnings(&mut report, warnings);
        let event = report.into_event(command);
        let outcome = AppRunOutcome {
            status: event.status,
            exit_code: event.exit_code(),
        };
        self.reporter.emit(event);
        outcome
    }

    pub(super) fn extract_nested_archives(
        &self,
        request: NestedExtractRequest<'_>,
        context: &OperationContext,
    ) -> Result<NestedExtractOutcome> {
        let NestedExtractRequest {
            root_source,
            root_candidates,
            preserve_nested_formats,
            kind_filter,
            ignore_common_files,
            overwrite,
        } = request;
        trace!(
            root_source = %root_source.display(),
            candidate_count = root_candidates.len(),
            "starting nested archive extraction scan"
        );
        let root_source =
            fs::canonicalize(root_source).unwrap_or_else(|_| root_source.to_path_buf());
        let mut nested_count = 0usize;
        let mut descended: HashSet<String> = HashSet::new();
        let mut emitted_details: Vec<Value> = Vec::new();
        let mut unpacked_dirs = UnpackedDirs::new();
        let mut unreadable_nfs: Option<RomWeaverError> = None;
        let mut processed = HashSet::new();
        processed.insert(root_source.clone());

        let mut queue = VecDeque::new();
        for candidate in root_candidates {
            self.enqueue_nested_candidate(candidate, 1, kind_filter, &processed, &mut queue);
        }

        while let Some((source, depth)) = queue.pop_front() {
            trace!(
                source = %source.display(),
                depth,
                queue_remaining = queue.len(),
                extracted_nested_archives = nested_count,
                "processing nested archive candidate"
            );
            if depth > MAX_NESTED_EXTRACT_DEPTH {
                trace!(
                    source = %source.display(),
                    depth,
                    max_depth = MAX_NESTED_EXTRACT_DEPTH,
                    "nested archive extraction failed: exceeded max depth"
                );
                return Err(RomWeaverError::ValidationCode(
                    rom_weaver_core::ValidationCodeError::new(
                        rom_weaver_core::ERROR_CODE_EXTRACT_MAX_DEPTH_EXCEEDED,
                    )
                    .with_message(format!(
                        "nested extract exceeded max depth of {MAX_NESTED_EXTRACT_DEPTH} at `{}`",
                        source.display()
                    ))
                    .with_field("max_depth", MAX_NESTED_EXTRACT_DEPTH)
                    .with_field("path", source.display().to_string()),
                ));
            }
            if nested_count >= MAX_NESTED_EXTRACT_ARCHIVES {
                trace!(
                    source = %source.display(),
                    extracted_nested_archives = nested_count,
                    max_archives = MAX_NESTED_EXTRACT_ARCHIVES,
                    "nested archive extraction failed: exceeded max archive count"
                );
                return Err(RomWeaverError::Validation(format!(
                    "nested extract exceeded max archive count of {MAX_NESTED_EXTRACT_ARCHIVES}"
                )));
            }

            let canonical_source = fs::canonicalize(&source).unwrap_or_else(|_| source.clone());
            let canonical_source_key =
                Self::normalize_emitted_path_string(&canonical_source.to_string_lossy());
            if !processed.insert(canonical_source) {
                trace!(
                    source = %source.display(),
                    "skipping nested archive candidate already processed"
                );
                continue;
            }

            let Some(handler) = self.containers.probe(&source) else {
                trace!(
                    source = %source.display(),
                    "skipping nested archive candidate with no container handler"
                );
                continue;
            };

            // Only recurse into containers that successfully probe, so extension-only matches
            // do not fail nested extraction on non-container payload files.
            let probe_request = ContainerProbeRequest {
                source: source.clone(),
                split_bin: false,
                parent: None,
            };
            if let Err(error) = handler.probe_details(&probe_request, context) {
                if (!kind_filter.patch || kind_filter.rom)
                    && handler.descriptor().name == "nfs"
                    && handler.probe(&source) == rom_weaver_core::ProbeConfidence::Signature
                {
                    debug!(
                        source = %source.display(),
                        error = %error,
                        "recognized NFS head failed to decode; keeping raw files and deferring the error"
                    );
                    unreadable_nfs.get_or_insert(error);
                    continue;
                }
                trace!(
                    source = %source.display(),
                    format = handler.descriptor().name,
                    error = %error,
                    "skipping nested archive candidate because probe failed"
                );
                continue;
            }

            if preserve_nested_formats
                .iter()
                .any(|name| handler.descriptor().matches_name(name))
            {
                debug!(source = %source.display(), format = handler.descriptor().name, "preserving nested container");
                continue;
            }

            let nested_out_dir = self.next_nested_out_dir(&source);
            // A new path, so a cancelled run removes it once its files are gone.
            rom_weaver_core::register_in_progress_output(&nested_out_dir);
            // Auto-extract every branch while descending: nested archives never prompt for a
            // payload selection, so an ambiguous multi-branch container fully unpacks instead of
            // pausing for input. The top-level `--select` still narrows the primary container
            // above; it intentionally does not propagate into nested levels.
            let nested_selections: Vec<String> = Vec::new();
            trace!(
                source = %source.display(),
                format = handler.descriptor().name,
                nested_out_dir = %nested_out_dir.display(),
                "extracting all branches of nested archive candidate"
            );
            let nested_request = ContainerExtractRequest {
                source: source.clone(),
                selections: nested_selections,
                kind_filter,
                out_dir: nested_out_dir.clone(),
                split_bin: false,
                ignore_common_files,
                overwrite,
                // A nested source is never a parented CHD here, so it has no parent CHD.
                parent: None,
                containing_archive: Some(root_source.clone()),
            };
            let format_name = handler.descriptor().name;
            let step_threads = Some(context.plan_threads(handler.capabilities().extract_threads));
            self.emit_extract_step(ExtractStepEvent {
                format: format_name,
                depth,
                source: &source,
                out_dir: &nested_out_dir,
                step_status: "running",
                outputs: &[],
                elapsed_ms: None,
                thread_execution: step_threads.clone(),
            });
            let step_started = std::time::Instant::now();
            let nested_report =
                match self.extract_container(handler.as_ref(), &nested_request, context) {
                    Ok(report) => report,
                    // A filter for both kinds keeps every nested archive, so one that holds only
                    // ignored or unrelated files has nothing to extract and must not fail the rest.
                    Err(error)
                        if kind_filter.include_containers
                            && Self::is_empty_nested_selection_error(&error) =>
                    {
                        debug!(
                            source = %source.display(),
                            error = %error,
                            "skipping nested archive with no ROM or patch entries"
                        );
                        fs::remove_dir(&nested_out_dir).ok();
                        // The archive is consumed: it holds no ROM or patch to report.
                        descended.insert(canonical_source_key);
                        self.emit_extract_step(ExtractStepEvent {
                            format: format_name,
                            depth,
                            source: &source,
                            out_dir: &nested_out_dir,
                            step_status: "succeeded",
                            outputs: &[],
                            elapsed_ms: Some(
                                step_started.elapsed().as_millis().min(u32::MAX as u128) as u32,
                            ),
                            thread_execution: step_threads,
                        });
                        continue;
                    }
                    Err(error) => {
                        // A cancel stays a cancel, so the exit code and JSON report agree.
                        if matches!(error, RomWeaverError::Cancelled) {
                            return Err(error);
                        }
                        return Err(RomWeaverError::Validation(format!(
                            "nested extract failed for `{}` ({}): {error}",
                            source.display(),
                            format_name
                        )));
                    }
                };
            let step_elapsed_ms = step_started.elapsed().as_millis().min(u32::MAX as u128) as u32;
            descended.insert(canonical_source_key);
            nested_count = nested_count.saturating_add(1);
            record_unpacked_dir(&mut unpacked_dirs, &source, &nested_out_dir);
            // Take this level's outputs from the handler's authoritative report (every container
            // handler records its full emitted set), then surface them as a succeeded step event and
            // accumulate them for leaf selection by the caller. Tag each output with this step's elapsed
            // time so the caller can report per-file extract timing (each leaf carries the time of the
            // archive level that produced it).
            let nested_emitted = Self::emitted_file_detail_paths(nested_report.details.as_ref());
            let mut nested_details = Self::build_emitted_file_detail_values(
                nested_report.details.as_ref(),
                &nested_emitted,
                None,
            );
            for detail in &mut nested_details {
                if let Value::Object(map) = detail {
                    map.entry("extract_time_ms".to_string())
                        .or_insert_with(|| json!(step_elapsed_ms));
                }
            }
            self.emit_extract_step(ExtractStepEvent {
                format: format_name,
                depth,
                source: &source,
                out_dir: &nested_out_dir,
                step_status: "succeeded",
                outputs: &nested_details,
                elapsed_ms: Some(step_elapsed_ms),
                thread_execution: step_threads,
            });
            emitted_details.extend(nested_details);
            trace!(
                source = %source.display(),
                nested_out_dir = %nested_out_dir.display(),
                format = format_name,
                extracted_nested_archives = nested_count,
                "nested archive extraction completed"
            );

            self.enqueue_nested_candidates(
                &nested_out_dir,
                depth + 1,
                kind_filter,
                &processed,
                &mut queue,
            )?;
            trace!(
                source = %source.display(),
                queue_len = queue.len(),
                next_depth = depth + 1,
                "queued additional nested archive candidates"
            );
        }

        trace!(
            extracted_nested_archives = nested_count,
            processed_sources = processed.len(),
            descended_containers = descended.len(),
            emitted_outputs = emitted_details.len(),
            "completed nested archive extraction scan"
        );
        Ok(NestedExtractOutcome {
            count: nested_count,
            descended,
            emitted_details,
            unpacked_dirs,
            unreadable_nfs,
        })
    }

    pub(super) fn enqueue_nested_candidate(
        &self,
        path: &Path,
        depth: usize,
        kind_filter: ArchiveEntryKindFilter,
        processed: &HashSet<PathBuf>,
        queue: &mut VecDeque<(PathBuf, usize)>,
    ) {
        if !path.is_file()
            || !Self::should_probe_nested_candidate(path, kind_filter)
            || self.nested_candidate_container(path).is_none()
        {
            return;
        }
        let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        if processed.contains(&canonical)
            || queue
                .iter()
                .any(|(queued_path, _)| queued_path.as_path() == path)
        {
            return;
        }
        queue.push_back((path.to_path_buf(), depth));
        if let Some((queued_path, queued_depth)) = queue.back() {
            trace!(
                source = %queued_path.display(),
                depth = *queued_depth,
                queue_len = queue.len(),
                "queued nested extract candidate"
            );
        }
    }

    pub(super) fn enqueue_nested_candidates(
        &self,
        root: &Path,
        depth: usize,
        kind_filter: ArchiveEntryKindFilter,
        processed: &HashSet<PathBuf>,
        queue: &mut VecDeque<(PathBuf, usize)>,
    ) -> Result<()> {
        trace!(
            root = %root.display(),
            depth,
            processed_count = processed.len(),
            existing_queue_len = queue.len(),
            "scanning nested extract candidates"
        );
        let mut directories = vec![root.to_path_buf()];
        let mut queued_count = 0usize;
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
                if !file_type.is_file()
                    || !Self::should_probe_nested_candidate(&path, kind_filter)
                    || self.nested_candidate_container(&path).is_none()
                {
                    continue;
                }
                let prior_len = queue.len();
                self.enqueue_nested_candidate(&path, depth, kind_filter, processed, queue);
                if queue.len() > prior_len {
                    queued_count = queued_count.saturating_add(1);
                }
            }
        }
        trace!(
            root = %root.display(),
            depth,
            queued_count,
            final_queue_len = queue.len(),
            "completed nested candidate scan"
        );
        Ok(())
    }

    /// Resolve a nested container, skipping signature-confirmed patch leaves.
    ///
    /// Avoids dozens of container header reads per patch. A `.dcp` is a ZIP-shaped patch, so it is
    /// a patch leaf and never descended: its inner `PATH.xdelta`/`.DAT` entries are DCP operations,
    /// not standalone patches or ROM payloads.
    fn nested_candidate_container(&self, path: &Path) -> Option<Arc<dyn ContainerHandler>> {
        if is_dcp_patch_name(&path.to_string_lossy()) {
            return None;
        }
        if is_patch_filter_candidate_name(&path.to_string_lossy())
            && self.patches.probe_signature(path).is_some()
        {
            trace!(
                candidate = %path.display(),
                "skipping container probe for signature-confirmed patch leaf"
            );
            return None;
        }
        self.containers
            .probe(path)
            .filter(|handler| !handler.is_self_contained_rom(path))
    }

    /// The planner's refusal to extract an archive whose every entry is ignored or unrelated.
    fn is_empty_nested_selection_error(error: &RomWeaverError) -> bool {
        matches!(
            error.code(),
            Some(
                rom_weaver_core::ERROR_CODE_EXTRACT_ALL_ENTRIES_IGNORED
                    | rom_weaver_core::ERROR_CODE_EXTRACT_NO_MATCHING_ENTRIES
            )
        )
    }

    pub(super) fn should_probe_nested_candidate(
        path: &Path,
        kind_filter: ArchiveEntryKindFilter,
    ) -> bool {
        if kind_filter.disabled() {
            return true;
        }
        match Self::infer_emitted_file_kind(path) {
            Some("archive") | None => true,
            Some(_) => false,
        }
    }

    pub(super) fn next_nested_out_dir(&self, source: &Path) -> PathBuf {
        let parent = source
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        let file_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("archive");
        let base_name = self.nested_base_name(file_name);

        let mut candidate = parent.join(&base_name);
        if candidate != source && !candidate.exists() {
            return candidate;
        }

        for index in 1usize.. {
            candidate = parent.join(format!("{base_name}.nested-{index}"));
            if candidate != source && !candidate.exists() {
                return candidate;
            }
        }

        unreachable!("nested output directory search is unbounded");
    }

    pub(super) fn nested_base_name(&self, file_name: &str) -> String {
        let file_name_lower = file_name.to_ascii_lowercase();
        let mut longest_extension = 0usize;
        for handler in self.containers.handlers() {
            for extension in handler.descriptor().extensions {
                let extension_lower = extension.to_ascii_lowercase();
                if file_name_lower.ends_with(&extension_lower)
                    && extension_lower.len() > longest_extension
                {
                    longest_extension = extension_lower.len();
                }
            }
        }

        let mut base = if longest_extension == 0 || longest_extension >= file_name.len() {
            Path::new(file_name)
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or("archive")
                .to_string()
        } else {
            file_name[..file_name.len() - longest_extension].to_string()
        };

        base = base.trim().trim_matches('.').to_string();
        if base.is_empty() {
            "archive".to_string()
        } else {
            base
        }
    }
}

#[cfg(test)]
mod nfs_probe_tests {
    use super::*;
    use rom_weaver_core::{NoninteractivePrompter, NoopProgressSink};

    #[test]
    fn nested_nfs_reports_missing_and_incorrect_keys() {
        let directory = assert_fs::TempDir::new().expect("fixture directory");
        let source = directory.path().join("hif_000000.nfs");
        let mut bytes = vec![0u8; 0x20200];
        bytes[..4].copy_from_slice(b"EGGS");
        bytes[4..8].copy_from_slice(&1u32.to_be_bytes());
        bytes[16..20].copy_from_slice(&1u32.to_be_bytes());
        bytes[24..28].copy_from_slice(&4u32.to_be_bytes());
        bytes[0x1fc..0x200].copy_from_slice(b"SGGE");
        fs::write(&source, bytes).expect("NFS fixture");
        let app = CliApp::new(
            Arc::new(NoopProgressSink),
            Arc::new(NoninteractivePrompter),
            false,
            false,
            false,
        );
        let context = app.context(ThreadBudget::Fixed(1));
        for (key, expected) in [
            (None, "Failed to locate"),
            (Some([0u8; 16]), "Invalid disc header"),
        ] {
            if let Some(key) = key {
                fs::write(directory.path().join("htk.bin"), key).expect("key fixture");
            }
            let result = app.extract_nested_archives(
                crate::nested_extract::NestedExtractRequest {
                    root_source: &directory.path().join("outer.zip"),
                    root_candidates: std::slice::from_ref(&source),
                    preserve_nested_formats: &[],
                    kind_filter: ArchiveEntryKindFilter::default(),
                    ignore_common_files: true,
                    overwrite: false,
                },
                &context,
            );
            let outcome = result.expect("a keyless NFS must not fail the nested scan");
            assert_eq!(outcome.count, 0);
            let message = outcome
                .unreadable_nfs
                .expect("recognized NFS probe failure must be reported to the caller");
            assert!(message.to_string().contains(expected), "{message}");
        }
    }

    #[test]
    fn patch_only_nested_nfs_does_not_require_a_key() {
        let directory = assert_fs::TempDir::new().expect("fixture directory");
        let source = directory.path().join("hif_000000.nfs");
        let mut bytes = vec![0u8; 0x20200];
        bytes[..4].copy_from_slice(b"EGGS");
        bytes[4..8].copy_from_slice(&1u32.to_be_bytes());
        bytes[16..20].copy_from_slice(&1u32.to_be_bytes());
        bytes[24..28].copy_from_slice(&4u32.to_be_bytes());
        bytes[0x1fc..0x200].copy_from_slice(b"SGGE");
        fs::write(&source, bytes).expect("NFS fixture");
        let app = CliApp::new(
            Arc::new(NoopProgressSink),
            Arc::new(NoninteractivePrompter),
            false,
            false,
            false,
        );
        let context = app.context(ThreadBudget::Fixed(1));
        let outcome = app
            .extract_nested_archives(
                crate::nested_extract::NestedExtractRequest {
                    root_source: &directory.path().join("outer.zip"),
                    root_candidates: &[source],
                    preserve_nested_formats: &[],
                    kind_filter: ArchiveEntryKindFilter::new(false, true),
                    ignore_common_files: true,
                    overwrite: false,
                },
                &context,
            )
            .expect("patch-only extraction skips NFS probe errors");
        assert_eq!(outcome.count, 0);
    }

    #[test]
    fn nested_nfs_extension_only_payload_stays_opaque() {
        let directory = assert_fs::TempDir::new().expect("fixture directory");
        let source = directory.path().join("unrelated.nfs");
        fs::write(&source, b"plain extension-only payload").expect("fixture");
        let app = CliApp::new(
            Arc::new(NoopProgressSink),
            Arc::new(NoninteractivePrompter),
            false,
            false,
            false,
        );
        let context = app.context(ThreadBudget::Fixed(1));
        let outcome = app
            .extract_nested_archives(
                crate::nested_extract::NestedExtractRequest {
                    root_source: &directory.path().join("outer.zip"),
                    root_candidates: &[source],
                    preserve_nested_formats: &[],
                    kind_filter: ArchiveEntryKindFilter::default(),
                    ignore_common_files: true,
                    overwrite: false,
                },
                &context,
            )
            .expect("extension-only candidates are skipped");
        assert_eq!(outcome.count, 0);
    }
}
