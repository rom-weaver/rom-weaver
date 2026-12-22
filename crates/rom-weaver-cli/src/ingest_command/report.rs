use super::*;

impl CliApp {
    /// Stream a bare (non-container) source's identity before the checksum pass begins, so the host
    /// can tag the platform and settle its automatic output format immediately instead of waiting out
    /// a multi-GB hash. Purely additive and gated on streaming output (`emit_progress_events`).
    ///
    /// Reuses the `probe-identity` stage and `details.probe_manifest` payload that a decoded archive
    /// leaf emits (see `rom_weaver_containers::extract_support::emit_extract_identity`), so hosts
    /// share one parser. Deliberately NOT `probe-manifest`: that stage additionally carries the
    /// ROM-vs-patch routing verdict (`is_rom`) and doubles as the host's "this source is being
    /// extracted" signal, neither of which applies to a bare source hashed in place.
    pub(super) fn emit_bare_identity_manifest(
        &self,
        source: &Path,
        identity: &rom_weaver_checksum::rom_identity::RomIdentity,
        recommended_format: Option<&'static str>,
        chd_create_mode: Option<&'static str>,
    ) {
        if !self.emit_progress_events
            || (identity.is_empty() && recommended_format.is_none() && chd_create_mode.is_none())
        {
            return;
        }
        let mut manifest = Map::new();
        identity.write_into(&mut manifest);
        if let Some(format_name) = recommended_format {
            manifest.insert("recommended_format".to_string(), json!(format_name));
        }
        if let Some(mode) = chd_create_mode {
            manifest.insert("chd_create_mode".to_string(), json!(mode));
        }
        let mut details = Map::new();
        details.insert("probe_manifest".to_string(), Value::Object(manifest));
        trace!(
            source = %source.display(),
            platform = ?identity.platform,
            recommended_format = ?recommended_format,
            chd_create_mode = ?chd_create_mode,
            "emitting bare source identity event"
        );
        self.reporter.emit(ProgressEvent {
            command: "ingest".to_string(),
            family: OperationFamily::Container,
            format: None,
            stage: "probe-identity".to_string(),
            label: format!("identified `{}`", source.display()),
            details: Some(Value::Object(details)),
            percent: None,
            elapsed_ms: None,
            status: OperationStatus::Running,
            ..ProgressEvent::from_thread_execution(None)
        });
    }

    /// Expand a merged bin's `track_checksums` rows into per-track fingerprint
    /// components. A malformed row (no hashes or zero size) is skipped.
    pub(super) fn track_checksum_components(asset: &IngestRomAsset) -> Vec<FingerprintComponent> {
        asset
            .track_checksums
            .iter()
            .filter_map(|row| {
                let map = row.as_object()?;
                let size = map.get("size_bytes").and_then(Value::as_u64)?;
                let checksums = map.get("checksums").and_then(Value::as_object)?;
                if size == 0 || checksums.is_empty() {
                    return None;
                }
                let hash = |algorithm: &str| {
                    checksums
                        .get(algorithm)
                        .and_then(Value::as_str)
                        .map(str::to_string)
                };
                Some(FingerprintComponent {
                    role: ComponentRole::DataTrack,
                    ordinal: map.get("track_number").and_then(Value::as_u64).unwrap_or(0) as u32,
                    hash_scope: "track_file".to_string(),
                    size,
                    crc32: hash("crc32"),
                    md5: hash("md5"),
                    sha1: hash("sha1"),
                    sha256: hash("sha256"),
                    filename: None,
                })
            })
            .collect()
    }

    pub(super) fn ingest_success_report(
        &self,
        source: &Path,
        outcome: IngestOutcome,
        thread_execution: Option<ThreadExecution>,
        identify_database: Option<&IdentifyDatabaseSet>,
    ) -> Result<OperationReport> {
        let source_file_name = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let kind_label = match outcome.kind {
            IngestKind::Rom => "rom",
            IngestKind::Patch => "patch",
        };
        let label = format!(
            "ingested `{}` ({kind_label}; {} asset(s); {} patch(es))",
            source.display(),
            outcome.assets.len(),
            outcome.patches.len()
        );
        // Single choke point: stamp each asset's recommended rom-specific container from
        // the already-detected platform/disc_format via the shared Rust recommender. Only
        // chd/rvz/z3ds are surfaced; the 7z fallback stays `None` so the host falls back to
        // its own extension heuristics.
        let mut assets = outcome.assets;
        Self::resolve_disc_group_media(&mut assets);
        let mut assets = assets
            .into_iter()
            .map(|mut asset| {
                let recommendation = rom_weaver_containers::recommend_container_for_identity(
                    asset.platform.as_deref(),
                    asset.disc_format.as_deref(),
                );
                if let Some(format_name) =
                    Self::rom_specific_recommended_format(recommendation.format_name)
                {
                    asset.recommended_format = Some(format_name.to_string());
                }
                if asset.chd_create_mode.is_none() && asset.disc_group_id.is_none() {
                    asset.chd_create_mode =
                        Self::chd_create_mode_for_path(Path::new(&asset.path)).map(str::to_string);
                }
                asset
            })
            .collect::<Vec<_>>();
        if let Some(identify_database) = identify_database {
            for asset in &mut assets {
                if !asset.checksum_variants.is_empty() {
                    let raw_size = (asset.size_bytes > 0).then_some(asset.size_bytes);
                    asset.identification = Some(
                        identify_database.resolve_variants(&asset.checksum_variants, raw_size)?,
                    );
                }
            }
            Self::resolve_disc_group_identifications(identify_database, &mut assets)?;
        }
        let mut patches = outcome.patches;
        if let Some(identify_database) = identify_database {
            for patch in &mut patches {
                patch.source_identification = identify_database.resolve_source(
                    patch.source_crc32,
                    &patch.source_checksum_variants,
                    &patch.filename_checksums,
                )?;
            }
        }
        let result = IngestResult {
            kind: outcome.kind,
            source_file_name,
            is_rom: outcome.is_rom,
            assets,
            patches,
        };
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some("ingest".to_string()),
            "ingest",
            label,
            Some(100.0),
            thread_execution,
        );
        let details = CommandResultDetails {
            ingest: Some(result),
            ..CommandResultDetails::default()
        };
        match serde_json::to_value(&details) {
            Ok(value) => report.details = Some(value),
            Err(error) => {
                return Ok(OperationReport::failed(
                    OperationFamily::Command,
                    Some("ingest".to_string()),
                    "ingest",
                    format!("failed to serialize ingest result: {error}"),
                    report.thread_execution.clone(),
                ));
            }
        }
        Ok(report)
    }
}
