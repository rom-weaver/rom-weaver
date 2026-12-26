use super::*;

const CHECKSUM_VARIANT_CHUNK_SIZE: usize = 1024 * 1024;
const RA_NOT_COMPUTED: &str = "ra was not computed: ";

impl CliApp {
    /// Thread plan reported for hashing a `file_len`-byte file through the variant engine: one
    /// worker per algorithm, or single-threaded below the shared cut-off, where every variant
    /// hashes inline whatever the budget. Progress events and the final report MUST share it.
    pub(super) fn checksum_variant_execution(
        context: &OperationContext,
        algorithm_count: usize,
        file_len: u64,
    ) -> ThreadExecution {
        context.plan_threads(if parallel_hashing_pays_off(file_len) {
            ThreadCapability::parallel(Some(algorithm_count.max(1)))
        } else {
            ThreadCapability::single_threaded()
        })
    }

    /// Stream applicable checksum variants through `rom-weaver-checksum`, then
    /// finish deferred header repairs with an extra read when needed.
    /// Progress events use the invoking command's name and format.
    pub(super) fn run_checksum_variants_with_progress<F>(
        &self,
        request: &ChecksumRequest,
        context: &OperationContext,
        command: &'static str,
        stage: &'static str,
        precomputed_raw_checksums: Option<&BTreeMap<String, String>>,
        on_progress: &mut F,
    ) -> Result<OperationReport>
    where
        F: FnMut(ChecksumProgress),
    {
        let algorithms = request
            .algorithms
            .iter()
            .map(|algorithm| algorithm.to_ascii_lowercase())
            .collect::<Vec<_>>();
        let file_len = fs::metadata(&request.source)?.len();
        let name_hint = request.source.file_name().and_then(|name| name.to_str());
        // Give the variant engine the full shared budget so it can split threads
        // across variants. Report the per-variant algorithm cap, matching the
        // common single-variant worker count and the callers' progress events.
        let engine_budget = context.variant_hash_execution().effective_threads;
        let execution = Self::checksum_variant_execution(context, algorithms.len(), file_len);
        trace!(
            source = %request.source.display(),
            file_len,
            algorithm_count = algorithms.len(),
            engine_budget,
            reported_threads = execution.effective_threads,
            used_parallelism = execution.used_parallelism,
            "planned checksum variant hashing budget"
        );
        let mut engine = StreamingVariantChecksums::new_with_precomputed_raw(
            &algorithms,
            precomputed_raw_checksums.cloned().unwrap_or_default(),
            file_len,
            name_hint,
            engine_budget,
        )?;

        // Identity detection shares the checksum stream; PBP headers beyond the prefix
        // are read with bounded seeks after hashing.
        let mut identity = IdentityPrefix::new();
        let mut file = File::open(&request.source)?;
        let mut buffer = vec![0_u8; CHECKSUM_VARIANT_CHUNK_SIZE];
        let mut processed = 0_u64;
        let mut next_percent = 1_u64;
        loop {
            context.cancel().check()?;
            let read = file.read(&mut buffer)?;
            if read == 0 {
                break;
            }
            engine.update(&buffer[..read])?;
            // Surface the variant plan the moment the header scan settles it, so the host reserves
            // the checks rows before the full-file hash finishes (bare ROMs never hit the extract
            // path that emits this for archives).
            if let Some(plan) = engine.take_planned_variants() {
                emit_variant_plan(
                    context,
                    command,
                    OperationFamily::Checksum,
                    Some(self.checksum.name()),
                    &plan,
                );
            }
            identity.push(&buffer[..read]);
            processed = processed.saturating_add(read as u64);
            Self::emit_checksum_variant_progress(
                processed,
                file_len,
                &mut next_percent,
                on_progress,
            );
        }
        // The file was cut short after its length was read, so this is no hash of the ROM.
        if processed < file_len {
            debug!(processed, file_len, "checksum source ended early");
            return Err(RomWeaverError::Io(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "source ended before checksum range was fully read",
            )));
        }
        on_progress(ChecksumProgress {
            processed_bytes: file_len,
            total_bytes: file_len,
        });

        let VariantOutput {
            mut rows,
            deferred_fix_header,
            ..
        } = engine.finalize()?;
        // Genesis repairs and repairs beyond the prefix cap need another file read.
        finish_deferred_fix_header(&mut rows, deferred_fix_header, &algorithms, &request.source)?;
        let extension = request
            .source
            .extension()
            .map(|ext| format!(".{}", ext.to_string_lossy()));
        let mut rom_identity = identity.detect(extension.as_deref());
        if identity.has_pbp_signature()
            && rom_weaver_core::pbp::classify_pbp(&mut file, file_len)
                .is_ok_and(|layout| layout.kind.psp_layout().is_some())
        {
            rom_identity = rom_weaver_checksum::RomIdentity {
                platform: Some(rom_weaver_checksum::platform_detection::platform::PSP),
                disc_format: None,
            };
        }

        let mut primary_checksums = rows
            .iter()
            .find(|row| row.id == "raw")
            .map(|row| row.checksums.clone())
            .unwrap_or_default();
        let (ra_hash, ra_failure) = Self::ra_hash_for_identity(&rom_identity, &request.source);
        Self::insert_ra_checksum(&mut primary_checksums, &algorithms, ra_hash.as_deref());
        let rows_json = rows.iter().map(VariantRow::to_json).collect::<Vec<_>>();

        let mut report = OperationReport::succeeded(
            OperationFamily::Checksum,
            Some(self.checksum.name().to_string()),
            stage,
            Self::render_checksum_details_label(&algorithms, &primary_checksums),
            Some(100.0),
            Some(execution),
        );
        let mut details = json!({
            "checksums": primary_checksums,
            "checksum_variants": rows_json,
            // The raw payload size in bytes; identify needs it to route RWFP1
            // (crc32, size) keys.
            "size": file_len,
        });
        if let Some(map) = details.as_object_mut() {
            Self::write_identity_details(map, &rom_identity, ra_hash);
        }
        report.details = Some(details);
        if let Some(error) = ra_failure {
            Self::warn_ra_not_computed(
                &mut report,
                &algorithms,
                &format!("the image could not be hashed ({error})"),
            );
        }
        Ok(report)
    }

    /// Adds the `ra` checksum row when `ra` was requested and a hash was computed.
    pub(super) fn insert_ra_checksum(
        checksums: &mut BTreeMap<String, String>,
        algorithms: &[String],
        ra_hash: Option<&str>,
    ) {
        if let Some(hash) = ra_hash
            && Self::is_ra_requested(algorithms)
        {
            checksums.insert(
                rom_weaver_checksum::RA_ALGORITHM.to_string(),
                hash.to_string(),
            );
        }
    }

    pub(super) fn is_ra_requested(algorithms: &[String]) -> bool {
        algorithms
            .iter()
            .any(|algorithm| algorithm == rom_weaver_checksum::RA_ALGORITHM)
    }

    /// Adds the `ra was not computed` warning with a cause the caller knows, when `ra` was requested.
    pub(super) fn warn_ra_not_computed(
        report: &mut OperationReport,
        algorithms: &[String],
        cause: &str,
    ) {
        if Self::is_ra_requested(algorithms) {
            Self::append_report_warnings(report, [format!("{RA_NOT_COMPUTED}{cause}")]);
        }
    }

    /// Warns with the cause when `ra` was requested but the report has no `ra` checksum.
    /// Skips the warning when a more specific cause is already set.
    pub(super) fn warn_when_ra_missing(
        report: &mut OperationReport,
        algorithms: &[String],
        is_ranged: bool,
    ) {
        let details = report.details.as_ref().and_then(Value::as_object);
        let produced = details
            .and_then(|map| map.get("checksums"))
            .and_then(|checksums| checksums.get(rom_weaver_checksum::RA_ALGORITHM))
            .is_some();
        let already_explained = details
            .and_then(|map| map.get("warnings"))
            .and_then(Value::as_array)
            .is_some_and(|warnings| {
                warnings
                    .iter()
                    .filter_map(Value::as_str)
                    .any(|warning| warning.starts_with(RA_NOT_COMPUTED))
            });
        if !Self::is_ra_requested(algorithms)
            || produced
            || already_explained
            || report.status != OperationStatus::Succeeded
        {
            return;
        }
        let platform = details
            .and_then(|map| map.get("platform"))
            .and_then(Value::as_str);
        let is_disc = details.is_some_and(|map| map.contains_key("disc_format"));
        let cause = match (is_ranged, platform) {
            (true, _) => {
                "RetroAchievements hashes a whole image, not a --start/--length range".to_string()
            }
            (false, None) => {
                "no RetroAchievements platform was detected for this input".to_string()
            }
            (false, Some(platform))
                if !is_disc
                    && rom_weaver_checksum::ra_cartridge_capture_bytes(platform).is_none() =>
            {
                format!(
                    "{platform} has no cartridge hash rule and the file was not read as a disc image"
                )
            }
            (false, Some(platform)) if is_disc && !rom_weaver_checksum::has_disc_rule(platform) => {
                format!("{platform} has no disc hash rule")
            }
            (false, Some(platform)) => {
                format!("the {platform} image did not match its RetroAchievements hash rule")
            }
        };
        Self::warn_ra_not_computed(report, algorithms, &cause);
    }

    /// Writes the detected platform fields and `ra_hash` into a checksum report's details.
    pub(super) fn write_identity_details(
        details: &mut serde_json::Map<String, Value>,
        identity: &rom_weaver_checksum::RomIdentity,
        ra_hash: Option<String>,
    ) {
        identity.write_into(details);
        if let Some(ra_hash) = ra_hash {
            details.insert("ra_hash".to_string(), Value::from(ra_hash));
        }
    }

    /// RetroAchievements hash for the detected platform, plus the error text when hashing failed.
    /// A failure only drops the optional field, never the checksum report.
    fn ra_hash_for_identity(
        identity: &rom_weaver_checksum::RomIdentity,
        source: &Path,
    ) -> (Option<String>, Option<String>) {
        let Some(platform) = identity.platform else {
            return (None, None);
        };
        match rom_weaver_checksum::ra_hash_for(platform, identity.disc_format, source) {
            Ok(hash) => (hash, None),
            Err(error) => {
                warn!(source = %source.display(), %error, "ra hash failed");
                (None, Some(error.to_string()))
            }
        }
    }

    pub(super) fn attach_checksum_details(
        mut report: OperationReport,
        checksums: BTreeMap<String, String>,
    ) -> OperationReport {
        let mut details = operation_report_details(&mut report);
        details.insert("checksums".to_string(), json!(checksums.clone()));
        details.insert(
            "checksum_variants".to_string(),
            json!([{
                "id": "raw",
                "label": "Raw",
                "checksums": checksums,
                "applyCompatibility": {},
                "transforms": {},
            }]),
        );
        report.details = Some(Value::Object(details));
        report
    }

    fn emit_checksum_variant_progress<F>(
        processed_bytes: u64,
        total_bytes: u64,
        next_percent: &mut u64,
        on_progress: &mut F,
    ) where
        F: FnMut(ChecksumProgress),
    {
        if total_bytes == 0 {
            return;
        }
        let percent = processed_bytes
            .saturating_mul(100)
            .checked_div(total_bytes)
            .unwrap_or(100)
            .min(100);
        // One event per read that crosses a percent boundary; a chunk that
        // jumps several percent must not replay the same progress per percent.
        if *next_percent <= percent {
            on_progress(ChecksumProgress {
                processed_bytes,
                total_bytes,
            });
            *next_percent = percent.saturating_add(1);
        }
    }

    fn render_checksum_details_label(
        algorithms: &[String],
        checksums: &BTreeMap<String, String>,
    ) -> String {
        algorithms
            .iter()
            .filter_map(|algorithm| {
                checksums
                    .get(algorithm.as_str())
                    .map(|value| format!("{algorithm}={value}"))
            })
            .collect::<Vec<_>>()
            .join(" ")
    }
}
