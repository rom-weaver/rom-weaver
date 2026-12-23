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
    fn emit_bare_identity_manifest(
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

    pub(super) fn ingest_bare_source(
        &self,
        source: &Path,
        input_name: Option<&str>,
        algorithms: &[String],
        context: &OperationContext,
    ) -> Result<IngestOutcome> {
        if let Some(outcome) = self.ingest_bare_disc_sheet(source, algorithms, context)? {
            return Ok(outcome);
        }
        if self.is_patch_payload(source) {
            let descriptor = self.build_patch_descriptor(source, input_name, None, context)?;
            return Ok(IngestOutcome {
                kind: IngestKind::Patch,
                is_rom: false,
                assets: Vec::new(),
                patches: vec![descriptor],
            });
        }
        // Bare ROM: checksum the source bytes in a single pass - no extraction, no copy.
        // Resolve identity up front (bounded prefix read, no decode) so the recommended container is
        // known before the hash rather than after it: a bare multi-GB disc image otherwise leaves the
        // host guessing its output format for the entire checksum pass.
        let identity = rom_weaver_checksum::detect_rom_identity_for_path(source);
        let recommended_format = Self::rom_specific_recommended_format(
            self.containers
                .recommend_compress_format(source)
                .format_name,
        );
        let chd_create_mode = Self::chd_create_mode_for_path(source);
        self.emit_bare_identity_manifest(source, &identity, recommended_format, chd_create_mode);
        let canonical = fs::canonicalize(source).unwrap_or_else(|_| source.to_path_buf());
        let file_name = canonical
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let asset = IngestRomAsset {
            path: Self::normalize_emitted_path_string(&canonical.to_string_lossy()),
            file_name,
            size_bytes: fs::metadata(source)?.len(),
            kind: Self::infer_emitted_file_kind(&canonical).map(str::to_string),
            checksums: BTreeMap::new(),
            checksum_variants: Vec::new(),
            identification: None,
            platform: identity.platform.map(str::to_string),
            disc_format: identity
                .disc_format
                .map(|medium| medium.label().to_string()),
            ra_hash: None,
            recommended_format: recommended_format.map(str::to_string),
            chd_create_mode: chd_create_mode.map(str::to_string),
            disc_group_id: None,
            track_number: None,
            track_checksums: Vec::new(),
            cue_text: None,
            gdi_text: None,
            extract_time_ms: None,
            copied_in_place: true,
            checksum_ms: None,
        };
        let asset = self.fill_asset_checksums(asset, source, algorithms, context)?;
        Ok(IngestOutcome {
            kind: IngestKind::Rom,
            is_rom: true,
            assets: vec![asset],
            patches: Vec::new(),
        })
    }
}
