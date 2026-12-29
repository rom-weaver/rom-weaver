use super::checksum_streaming::ChecksumStreamOptions;
use super::*;

/// `checksum --expect-in` found a different checksum. No webapp branch reads it,
/// so it stays local.
const CHECKSUM_EXPECT_IN_MISMATCH: &str = "checksum.expect_in_mismatch";

impl CliApp {
    pub(super) fn run_checksum(&self, args: ChecksumCommand) -> AppRunOutcome {
        let report = if args.more_inputs.is_empty() {
            self.checksum_file_report(args)
        } else {
            self.checksum_files_report(args)
        };
        self.finish("checksum", report)
    }

    /// The finished report for one input: hash it, then apply the `--probe` and
    /// `--expect-in` gates.
    fn checksum_file_report(&self, mut args: ChecksumCommand) -> OperationReport {
        let expected = match parse_expect_tokens(&args.expect_in, "--expect-in", false) {
            Ok(spec) => spec.checksums,
            Err(error) => return self.checksum_error_report("validate", error, None),
        };
        // Every expected algorithm MUST be computed so it can be compared.
        for algorithm in expected.keys() {
            if !args
                .algo
                .iter()
                .any(|requested| requested.eq_ignore_ascii_case(algorithm))
            {
                trace!(%algorithm, "adding --expect-in algorithm to the computed set");
                args.algo.push(algorithm.clone());
            }
        }
        let from_stdin = args.input == Path::new("-");
        let _stdin_guard = match crate::stdin_input::spool_stdin_if_dash(&mut args.input) {
            Ok(guard) => guard,
            Err(error) => {
                return OperationReport::failed(
                    OperationFamily::Checksum,
                    Some(self.checksum.name().to_string()),
                    "read",
                    format!("failed to read stdin input: {error}"),
                    None,
                )
                .with_error(&error);
            }
        };
        let probe = args.probe;
        let spool = from_stdin.then(|| args.input.display().to_string());
        let mut report = self.run_checksum_inner(args);
        Self::hide_stdin_spool(&mut report, spool.as_deref());
        report = Self::require_computed_checksum(report);
        if probe {
            report = Self::apply_checksum_probe_gate(report);
        }
        Self::apply_checksum_expectations(report, &expected)
    }

    /// Names standard input in a failure, not the private file it was copied to.
    pub(super) fn hide_stdin_spool(report: &mut OperationReport, spool: Option<&str>) {
        if let Some(spool) = spool
            && report.status == OperationStatus::Failed
        {
            report.label = report.label.replace(spool, "<stdin>");
        }
    }

    /// `checksum FILE FILE...`: hashes each file in input order with the same options and
    /// reports them together under `details.files`, each entry carrying the single-file
    /// details plus its `path` and `label`. A file that fails has an `error` in place of the
    /// details, and the files after it are still hashed. One failed file fails the run, whose
    /// message names each of them.
    fn checksum_files_report(&self, args: ChecksumCommand) -> OperationReport {
        let inputs: Vec<PathBuf> = std::iter::once(args.input.clone())
            .chain(args.more_inputs.iter().cloned())
            .collect();
        trace!(input_count = inputs.len(), "starting multi-file checksum");
        // A bad option would fail every file the same way, so report it once.
        if let Err(error) = parse_expect_tokens(&args.expect_in, "--expect-in", false) {
            return self.checksum_error_report("validate", error, None);
        }
        if let Some(report) = self.unsupported_algorithm_failure(&args.algo, &None) {
            return report;
        }
        let mut files = Vec::with_capacity(inputs.len());
        let mut warnings = Vec::new();
        let mut thread_execution = None;
        let mut failures = Vec::new();
        for path in &inputs {
            let file_args = ChecksumCommand {
                input: path.clone(),
                more_inputs: Vec::new(),
                ..args.clone()
            };
            let mut report = self.checksum_file_report(file_args);
            if report.status != OperationStatus::Succeeded {
                debug!(path = %path.display(), error = %report.label, "multi-file checksum failed for a file");
                report.label = format!("{}: {}", path.display(), report.label);
                if process_cancellation_token().is_cancelled() {
                    return report;
                }
                files.push(json!({
                    "path": path.to_string_lossy(),
                    "label": report.label,
                    "error": {
                        "code": report.error_code,
                        "kind": report.error_kind,
                        "message": report.label,
                    },
                }));
                failures.push(report);
                continue;
            }
            let mut details = operation_report_details(&mut report);
            if let Some(file_warnings) = details.get("warnings").and_then(Value::as_array) {
                warnings.extend(
                    file_warnings
                        .iter()
                        .filter_map(Value::as_str)
                        .map(|warning| json!(format!("{}: {warning}", path.display()))),
                );
            }
            details.insert("path".to_string(), json!(path.to_string_lossy()));
            details.insert("label".to_string(), json!(report.label));
            files.push(Value::Object(details));
            thread_execution = report.thread_execution;
        }
        let mut report = Self::checksum_files_outcome(failures, files.len()).unwrap_or_else(|| {
            OperationReport::succeeded(
                OperationFamily::Checksum,
                Some(self.checksum.name().to_string()),
                "checksum",
                format!("checksummed {} files", files.len()),
                Some(100.0),
                thread_execution,
            )
        });
        let mut details = Map::new();
        details.insert("files".to_string(), Value::Array(files));
        if !warnings.is_empty() {
            details.insert("warnings".to_string(), Value::Array(warnings));
        }
        report.details = Some(Value::Object(details));
        report
    }

    /// The failed report for a multi-file run in which `failures` of `total` files failed, or
    /// `None` without one. It carries the first failure's stage and error, and names every file.
    fn checksum_files_outcome(
        failures: Vec<OperationReport>,
        total: usize,
    ) -> Option<OperationReport> {
        let failed = failures.len();
        let messages = failures
            .iter()
            .map(|report| report.label.as_str())
            .collect::<Vec<_>>()
            .join("; ");
        let mut report = failures.into_iter().next()?;
        report.label = format!("{failed} of {total} files failed: {messages}");
        report.status = OperationStatus::Failed;
        Some(report)
    }

    /// `--expect-in`: fails a succeeded report whose primary checksum differs from an
    /// expected value, naming both; records the verified values otherwise.
    fn apply_checksum_expectations(
        mut report: OperationReport,
        expected: &BTreeMap<String, String>,
    ) -> OperationReport {
        if expected.is_empty() || report.status != OperationStatus::Succeeded {
            return report;
        }
        let details = report.details.as_ref().and_then(Value::as_object);
        let actual = details
            .and_then(|map| map.get("checksums"))
            .and_then(Value::as_object);
        for (algorithm, expected_value) in expected {
            let Some(actual_value) = actual
                .and_then(|checksums| checksums.get(algorithm))
                .and_then(Value::as_str)
                .map(str::to_ascii_lowercase)
            else {
                return OperationReport::failed(
                    report.family,
                    report.format,
                    "verify",
                    format!("--expect-in names `{algorithm}`, but it was not computed"),
                    report.thread_execution,
                );
            };
            if &actual_value == expected_value {
                continue;
            }
            debug!(%algorithm, %expected_value, %actual_value, "checksum --expect-in mismatch");
            let mut message = format!(
                "checksum mismatch for {algorithm}; expected {expected_value}, actual {actual_value}"
            );
            if let Some(variant) = details
                .and_then(|map| Self::matching_checksum_variant(map, algorithm, expected_value))
            {
                message.push_str(&format!(
                    "; the {variant} variant has the expected checksum"
                ));
            }
            // The message already names the algorithm and both values.
            let error = RomWeaverError::coded(CHECKSUM_EXPECT_IN_MISMATCH, message);
            return OperationReport::failed_with_error(
                report.family,
                report.format,
                "verify",
                error,
                report.thread_execution,
            );
        }
        let rendered = expected
            .iter()
            .map(|(algorithm, value)| format!("{algorithm}={value}"))
            .collect::<Vec<_>>()
            .join(", ");
        report
            .label
            .push_str(&format!("; expected checksum(s) verified ({rendered})"));
        let mut details = operation_report_details(&mut report);
        details.insert("verified_checksums".to_string(), json!(expected));
        report.details = Some(Value::Object(details));
        report
    }

    /// The label of a non-raw checksum variant whose `algorithm` digest is `expected`.
    fn matching_checksum_variant(
        details: &Map<String, Value>,
        algorithm: &str,
        expected: &str,
    ) -> Option<String> {
        details
            .get("checksum_variants")?
            .as_array()?
            .iter()
            .filter(|variant| variant.get("id").and_then(Value::as_str) != Some("raw"))
            .find(|variant| {
                variant
                    .get("checksums")
                    .and_then(|checksums| checksums.get(algorithm))
                    .and_then(Value::as_str)
                    .is_some_and(|digest| digest.eq_ignore_ascii_case(expected))
            })
            .and_then(|variant| {
                variant
                    .get("label")
                    .or_else(|| variant.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_owned)
            })
    }

    /// Compute the checksum report (every path returns the report instead of finishing,
    /// so [`run_checksum`](Self::run_checksum) can apply the `--probe` fail-on-unidentified
    /// gate before the single terminal `finish`).
    pub(super) fn run_checksum_inner(&self, args: ChecksumCommand) -> OperationReport {
        self.run_checksum_inner_with_streaming(args, true)
    }

    pub(super) fn run_checksum_inner_for_identify(&self, args: ChecksumCommand) -> OperationReport {
        // Identify MUST materialize compressed inputs because the streaming report has no ROM variants.
        self.run_checksum_inner_with_streaming(args, false)
    }

    fn run_checksum_inner_with_streaming(
        &self,
        args: ChecksumCommand,
        allow_streaming_fast_paths: bool,
    ) -> OperationReport {
        let rom_filter = args.rom_filter();
        let patch_filter = args.patch_filter();
        trace!(
            source = %args.input.display(),
            algorithm_count = args.algo.len(),
            selections = args.select.len(),
            rom_filter,
            patch_filter,
            no_extract = args.no_extract,
            no_ignore = args.no_ignore,
            no_trim_fix = args.no_trim_fix,
            start = ?args.start,
            length = ?args.length,
            threads = %args.threads,
            "starting checksum command"
        );
        let ChecksumCommand {
            input: source,
            // `run_checksum` hashes each extra input in its own inner run.
            more_inputs: _,
            algo,
            select,
            filter: _,
            no_extract,
            no_ignore,
            no_trim_fix,
            start,
            length,
            // Consumed by the `run_checksum` wrapper before the inner body runs.
            probe: _,
            expect_in: _,
            threads,
        } = args;
        let kind_filter = Self::archive_entry_kind_filter(rom_filter, patch_filter);
        let context = self.context(threads);
        let thread_execution =
            Some(context.plan_threads(ThreadCapability::parallel(Some(algo.len().max(1)))));
        if let Some(report) = self.validate_checksum_request(&source, &algo, &thread_execution) {
            return report;
        }

        let checksum_options = ChecksumStreamOptions {
            algo: &algo,
            select: &select,
            kind_filter,
            no_extract,
            no_ignore,
            no_trim_fix,
            start,
            length,
        };
        let chd_raw_sha1 = match self.run_checksum_fast_paths(
            &source,
            &checksum_options,
            &context,
            &thread_execution,
            allow_streaming_fast_paths,
        ) {
            ChecksumFastPath::Finished(report) => return report,
            ChecksumFastPath::Continue { chd_raw_sha1 } => chd_raw_sha1,
        };

        let resolved = match self
            .resolve_source_with_auto_extract(
                &source,
                &select,
                &context,
                AutoExtractResolutionLabels {
                    command: "checksum",
                    family: OperationFamily::Checksum,
                    format: Some(self.checksum.name()),
                    source_label: "checksum",
                    temp_prefix: "checksum-extract",
                },
                AutoExtractResolutionFlags {
                    no_extract,
                    no_ignore,
                    kind_filter,
                    stop_on_single_payload_codec: false,
                },
                false,
            )
            .and_then(|resolved| {
                let selection = SelectFlag {
                    flag: "--select",
                    select: &select,
                    no_extract,
                };
                Self::refuse_unused_select(&selection, &source, resolved.extracted_archives)?;
                Ok(resolved)
            }) {
            Ok(resolved) => resolved,
            Err(error) => {
                return self.checksum_error_report("prepare", error, thread_execution);
            }
        };
        let request = ChecksumRequest {
            source: resolved.source.clone(),
            algorithms: algo
                .into_iter()
                .map(|algorithm| algorithm.to_ascii_lowercase())
                .collect(),
            start,
            length,
        };
        self.compute_resolved_checksum(resolved, request, chd_raw_sha1, &context, thread_execution)
    }

    pub(super) fn checksum_error_report(
        &self,
        stage: &str,
        error: RomWeaverError,
        thread_execution: Option<ThreadExecution>,
    ) -> OperationReport {
        OperationReport::failed_with_error(
            OperationFamily::Checksum,
            Some(self.checksum.name().to_string()),
            stage,
            error,
            thread_execution,
        )
    }

    /// Rejects an unreadable source or an unknown algorithm before any work starts.
    fn validate_checksum_request(
        &self,
        source: &Path,
        algo: &[String],
        thread_execution: &Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        if let Some(report) = self.require_readable_file(
            OperationFamily::Checksum,
            Some(self.checksum.name().to_string()),
            source,
            thread_execution.clone(),
        ) {
            return Some(report);
        }
        self.unsupported_algorithm_failure(algo, thread_execution)
    }

    fn unsupported_algorithm_failure(
        &self,
        algo: &[String],
        thread_execution: &Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        let invalid = algo.iter().find(|algo| {
            !supported_algorithms()
                .iter()
                .chain([
                    &rom_weaver_checksum::RA_ALGORITHM,
                    &rom_weaver_checksum::DISC_ID_ALGORITHM,
                ])
                .any(|supported| supported.eq_ignore_ascii_case(algo))
        })?;
        Some(OperationReport::failed(
            OperationFamily::Checksum,
            Some(self.checksum.name().to_string()),
            "validate",
            unsupported_checksum_algorithm_message(invalid),
            thread_execution.clone(),
        ))
    }

    /// Tries the CHD raw-sha1 and streaming fast paths in order. When none of them finishes
    /// the command, returns the CHD raw sha1 metadata (if any) for the materialized path.
    fn run_checksum_fast_paths(
        &self,
        source: &Path,
        checksum_options: &ChecksumStreamOptions,
        context: &OperationContext,
        thread_execution: &Option<ThreadExecution>,
        allow_streaming_fast_paths: bool,
    ) -> ChecksumFastPath {
        match self.try_run_checksum_chd_raw_sha1_fast_path(
            source,
            checksum_options,
            context,
            thread_execution.clone(),
        ) {
            Ok(Some(report)) => return ChecksumFastPath::Finished(report),
            Ok(None) => {}
            Err(error) => {
                return ChecksumFastPath::Finished(self.checksum_error_report(
                    "checksum",
                    error,
                    thread_execution.clone(),
                ));
            }
        }

        let chd_raw_sha1 = match self.try_get_chd_raw_sha1(source, checksum_options, context) {
            Ok(raw_sha1) => raw_sha1,
            Err(error) => {
                return ChecksumFastPath::Finished(self.checksum_error_report(
                    "checksum",
                    error,
                    thread_execution.clone(),
                ));
            }
        };

        if allow_streaming_fast_paths {
            match self.try_run_checksum_tar_stream_auto_extract(source, checksum_options, context) {
                Ok(Some(report)) => return ChecksumFastPath::Finished(report),
                Ok(None) => {}
                Err(error) => {
                    return ChecksumFastPath::Finished(self.checksum_error_report(
                        "checksum",
                        error,
                        thread_execution.clone(),
                    ));
                }
            }
        }

        if allow_streaming_fast_paths
            && let Some(stream_format) =
                self.select_streamed_checksum_auto_extract_format(source, checksum_options)
        {
            return ChecksumFastPath::Finished(self.run_checksum_stream_auto_extract(
                source,
                stream_format,
                checksum_options.algo,
                context,
            ));
        }
        ChecksumFastPath::Continue { chd_raw_sha1 }
    }

    fn emit_checksum_progress(
        &self,
        algorithm_count: usize,
        percent: f32,
        thread_execution: &Option<ThreadExecution>,
    ) {
        self.emit_running(
            OperationLabel {
                command: "checksum",
                family: OperationFamily::Checksum,
                format: Some(self.checksum.name()),
            },
            "checksum",
            format!("computing {} checksum algorithm(s)", algorithm_count),
            Some(percent),
            thread_execution.clone(),
        );
    }

    /// Hashes the resolved (possibly extracted) source and removes its temp paths.
    fn compute_resolved_checksum(
        &self,
        resolved: ResolvedChecksumSource,
        request: ChecksumRequest,
        chd_raw_sha1: Option<String>,
        context: &OperationContext,
        thread_execution: Option<ThreadExecution>,
    ) -> OperationReport {
        let ResolvedChecksumSource {
            source: resolved_source,
            extracted_archives,
            mut cleanup_paths,
        } = resolved;

        // The checksum command always hashes the full file so its output matches the inline checksum
        // computed during extract (extract has no trim step). A trimmed-boundary checksum is a
        // separate concern handled by the `trim` command, not folded into the primary value here.
        let user_requested_range = request.start.is_some() || request.length.is_some();
        let variants_enabled = !user_requested_range;
        // Every event reports the plan the hash runs with: variant hashing runs small files inline,
        // and a range runs the plan the engine picks for its length.
        let planned_execution = if variants_enabled {
            fs::metadata(&request.source).ok().map(|metadata| {
                Self::checksum_variant_execution(context, request.algorithms.len(), metadata.len())
            })
        } else {
            self.checksum.planned_execution(&request, context).ok()
        };
        let thread_execution = planned_execution.or(thread_execution);
        self.emit_checksum_progress(request.algorithms.len(), 0.0, &thread_execution);

        let mut temp_paths = Vec::new();
        temp_paths.append(&mut cleanup_paths);
        let checksum_stage = if request.start.is_some() || request.length.is_some() {
            "checksum-range"
        } else {
            "checksum"
        };
        let checksum_algorithm_count = request.algorithms.len();
        if chd_raw_sha1.is_some() && extracted_archives != 1 {
            trace!(
                resolved_source = %resolved_source.display(),
                extracted_archives,
                "skipping chd raw_sha1 metadata because checksum source did not resolve directly"
            );
        }
        let precomputed_raw_checksums = chd_raw_sha1
            .filter(|_| extracted_archives == 1)
            .map(|raw_sha1| BTreeMap::from([(String::from("sha1"), raw_sha1)]));
        let mut report = if variants_enabled {
            self.run_checksum_variants_with_progress(
                &request,
                context,
                "checksum",
                checksum_stage,
                precomputed_raw_checksums.as_ref(),
                &mut |progress| {
                    self.emit_checksum_progress(
                        checksum_algorithm_count,
                        progress.percent(),
                        &thread_execution,
                    );
                },
            )
        } else {
            self.checksum.checksum_report_with_progress(
                &request,
                context,
                checksum_stage,
                &mut |progress| {
                    self.emit_checksum_progress(
                        checksum_algorithm_count,
                        progress.percent(),
                        &thread_execution,
                    );
                },
            )
        }
        .unwrap_or_else(|error| {
            self.checksum_error_report("checksum", error, thread_execution.clone())
        });
        if report.status == OperationStatus::Succeeded && extracted_archives > 0 {
            report.label = format!(
                "{}; checksum source resolved via {extracted_archives} container extract step(s)",
                report.label
            );
        }
        if report.status == OperationStatus::Succeeded && precomputed_raw_checksums.is_some() {
            report
                .label
                .push_str("; sha1 reused from chd raw_sha1 metadata");
        }
        if !variants_enabled {
            // The variant path detects identity from the streamed prefix;
            // the range/plain path needs this separate prefix read.
            Self::attach_rom_identity_details(&mut report, &request.source);
        }
        Self::warn_when_ra_missing(&mut report, &request.algorithms, !variants_enabled);
        if report.status == OperationStatus::Succeeded {
            let mut details = operation_report_details(&mut report);
            details.insert(
                "file_name".to_string(),
                json!(
                    request
                        .source
                        .file_name()
                        .map(|name| name.to_string_lossy())
                ),
            );
            report.details = Some(Value::Object(details));
        }
        Self::cleanup_temp_paths(&temp_paths);
        report
    }

    /// Fails a succeeded checksum report when none of the requested hashes were computed,
    /// promoting any recorded warning (such as why `ra` was unavailable) into the error label.
    fn require_computed_checksum(report: OperationReport) -> OperationReport {
        if report.status != OperationStatus::Succeeded {
            return report;
        }
        let details = report.details.as_ref().and_then(Value::as_object);
        let has_checksum = details
            .and_then(|map| map.get("checksums"))
            .and_then(Value::as_object)
            .is_some_and(|checksums| !checksums.is_empty());
        if has_checksum {
            return report;
        }
        let warnings: Vec<&str> = details
            .and_then(|map| map.get("warnings"))
            .and_then(Value::as_array)
            .map(|items| items.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        let message = if warnings.is_empty() {
            "no requested checksum was computed".to_string()
        } else {
            warnings.join("; ")
        };
        OperationReport::failed(
            report.family,
            report.format,
            report.stage,
            message,
            report.thread_execution,
        )
    }

    /// `--probe` gate: a succeeded checksum whose details carry no resolved platform
    /// (`platform`/`disc_format`) is failed. Plain checksum happily hashes unidentified
    /// bytes; `--probe` callers (the input section) want unknown inputs rejected. Identity
    /// is already attached during the run (streamed on the variant path, fallback read on
    /// the range path), so this never reads the source again.
    fn apply_checksum_probe_gate(report: OperationReport) -> OperationReport {
        if report.status != OperationStatus::Succeeded {
            return report;
        }
        let has_identity = report
            .details
            .as_ref()
            .and_then(serde_json::Value::as_object)
            .is_some_and(|map| map.contains_key("platform") || map.contains_key("disc_format"));
        if has_identity {
            return report;
        }
        OperationReport::failed(
            report.family,
            report.format.clone(),
            "probe",
            "probe: source did not resolve to a known platform",
            report.thread_execution.clone(),
        )
    }

    /// Augment a succeeded checksum report's `details` with the resolved source's
    /// console + optical medium (a bounded prefix read; no exact-title lookup).
    /// The resolved source is decoded bytes - a bare ROM or an extracted track -
    /// so prefix-based detection sees real header/system-area data.
    pub(super) fn attach_rom_identity_details(
        report: &mut OperationReport,
        source: &std::path::Path,
    ) {
        if report.status != OperationStatus::Succeeded {
            return;
        }
        let identity = rom_weaver_checksum::detect_rom_identity_for_path(source);
        if identity.is_empty() {
            return;
        }
        let mut details = match report.details.take() {
            Some(serde_json::Value::Object(map)) => map,
            // Checksum details are always an object; leave anything else untouched.
            Some(other) => {
                report.details = Some(other);
                return;
            }
            None => serde_json::Map::new(),
        };
        identity.write_into(&mut details);
        report.details = Some(serde_json::Value::Object(details));
    }
}

/// Outcome of the checksum fast paths: a finished report, or the CHD raw sha1 metadata to
/// carry into the materialized hashing path.
enum ChecksumFastPath {
    Finished(OperationReport),
    Continue { chd_raw_sha1: Option<String> },
}
