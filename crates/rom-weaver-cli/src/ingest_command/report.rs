use super::*;

impl CliApp {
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
