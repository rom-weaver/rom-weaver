use super::*;

impl CliApp {
    /// Ingest a bare `.cue`/`.gdi` sheet with its referenced track files sitting
    /// beside it: the sheet plus each existing referenced file become one disc
    /// group, checksummed in place, so the disc-group identify lookup can
    /// fingerprint the raw dump exactly like an extracted one. Returns `None`
    /// when the sheet parses but references no existing files.
    pub(super) fn ingest_bare_disc_sheet(
        &self,
        source: &Path,
        algorithms: &[String],
        context: &OperationContext,
    ) -> Result<Option<IngestOutcome>> {
        let Some(kind) = rom_weaver_core::detect_disc_sheet(source) else {
            return Ok(None);
        };
        let Ok(refs) = rom_weaver_core::enumerate_disc_sheet_refs(source) else {
            return Ok(None);
        };
        let sheet_dir = source.parent().unwrap_or_else(|| Path::new("."));
        let sheet_text = fs::read_to_string(source).unwrap_or_default();
        let group_id = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let mut assets = Vec::new();
        for (order, reference) in refs.referenced_files.iter().enumerate() {
            let track_path = sheet_dir.join(reference);
            if !track_path.is_file() {
                continue;
            }
            let canonical = fs::canonicalize(&track_path).unwrap_or(track_path);
            let identity = rom_weaver_checksum::detect_rom_identity_for_path(&canonical);
            let asset = IngestRomAsset {
                path: Self::normalize_emitted_path_string(&canonical.to_string_lossy()),
                file_name: canonical
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                size_bytes: fs::metadata(&canonical)?.len(),
                kind: Self::infer_emitted_file_kind(&canonical).map(str::to_string),
                checksums: BTreeMap::new(),
                checksum_variants: Vec::new(),
                identification: None,
                platform: identity.platform.map(str::to_string),
                disc_format: identity
                    .disc_format
                    .map(|medium| medium.label().to_string()),
                ra_hash: None,
                recommended_format: None,
                chd_create_mode: None,
                disc_group_id: Some(group_id.clone()),
                track_number: Some(order as u32 + 1),
                track_checksums: Vec::new(),
                cue_text: None,
                gdi_text: None,
                extract_time_ms: None,
                copied_in_place: true,
                checksum_ms: None,
            };
            assets.push(self.fill_asset_checksums(asset, &canonical, algorithms, context)?);
        }
        if assets.is_empty() {
            return Ok(None);
        }
        let canonical_sheet = fs::canonicalize(source).unwrap_or_else(|_| source.to_path_buf());
        // The sheet itself is a text sidecar, never hashed - matching the extract
        // paths, which skip sheets in their post-extract checksum pass.
        let sheet_asset = IngestRomAsset {
            path: Self::normalize_emitted_path_string(&canonical_sheet.to_string_lossy()),
            file_name: group_id.clone(),
            size_bytes: fs::metadata(source)?.len(),
            kind: Self::infer_emitted_file_kind(&canonical_sheet).map(str::to_string),
            checksums: BTreeMap::new(),
            checksum_variants: Vec::new(),
            identification: None,
            platform: None,
            disc_format: None,
            ra_hash: None,
            recommended_format: None,
            chd_create_mode: None,
            disc_group_id: Some(group_id),
            track_number: None,
            track_checksums: Vec::new(),
            cue_text: matches!(kind, rom_weaver_core::DiscSheetKind::Cue)
                .then(|| sheet_text.clone()),
            gdi_text: matches!(kind, rom_weaver_core::DiscSheetKind::Gdi)
                .then(|| sheet_text.clone()),
            extract_time_ms: None,
            copied_in_place: true,
            checksum_ms: None,
        };
        let mut all_assets = vec![sheet_asset];
        all_assets.append(&mut assets);
        Ok(Some(IngestOutcome {
            kind: IngestKind::Rom,
            is_rom: true,
            assets: all_assets,
            patches: Vec::new(),
        }))
    }

    /// The CHD create mode native `chd` auto-inference picks for a loose disc/raw image at `path`.
    /// An Xbox XISO is not storable as CHD, so it carries no verdict.
    pub(crate) fn chd_create_mode_for_path(path: &Path) -> Option<&'static str> {
        if rom_weaver_checksum::detect_rom_identity_for_path(path).platform
            == Some(rom_weaver_checksum::platform_detection::platform::XBOX)
        {
            tracing::trace!(path = %path.display(), "no chd create mode for an Xbox XISO");
            return None;
        }
        rom_weaver_containers::chd::ChdContainerHandler.infer_auto_create_mode_label(path)
    }

    pub(crate) fn is_disc_sheet_file_name(file_name: &str) -> bool {
        let lower = file_name.to_ascii_lowercase();
        lower.ends_with(".cue") || lower.ends_with(".gdi")
    }

    /// Match disc groups using existing track checksums, without reading files again.
    /// Fill each asset's missing identification from the group result.
    pub(super) fn resolve_disc_group_identifications(
        identify_database: &IdentifyDatabaseSet,
        assets: &mut [IngestRomAsset],
    ) -> Result<()> {
        // The group id is the sheet's file name, and one archive can hold two
        // discs whose sheets share a name (`d1/game.cue`, `d2/game.cue`), so
        // the key MUST also carry the asset's directory or the discs merge
        // into one fingerprint.
        let mut groups: BTreeMap<(String, String), Vec<usize>> = BTreeMap::new();
        for (index, asset) in assets.iter().enumerate() {
            if let Some(group_id) = &asset.disc_group_id {
                let directory = Path::new(&asset.path)
                    .parent()
                    .map(|parent| parent.to_string_lossy().into_owned())
                    .unwrap_or_default();
                groups
                    .entry((directory, group_id.clone()))
                    .or_default()
                    .push(index);
            }
        }
        for ((directory, group_id), indexes) in groups {
            let mut components: Vec<FingerprintComponent> = indexes
                .iter()
                .flat_map(|&index| {
                    let asset = &assets[index];
                    // A merged single-bin extract carries per-track checksum rows;
                    // expand them so the fingerprint has one component per track,
                    // matching what a split extract's separate files produce.
                    if !asset.track_checksums.is_empty() {
                        return Self::track_checksum_components(asset);
                    }
                    if asset.checksums.is_empty() || asset.size_bytes == 0 {
                        return Vec::new();
                    }
                    vec![FingerprintComponent {
                        // The matcher compares scope, size, and hashes; role and
                        // ordinal are informational.
                        role: ComponentRole::DataTrack,
                        ordinal: asset.track_number.unwrap_or(0),
                        hash_scope: "track_file".to_string(),
                        size: asset.size_bytes,
                        crc32: asset.checksums.get("crc32").cloned(),
                        md5: asset.checksums.get("md5").cloned(),
                        sha1: asset.checksums.get("sha1").cloned(),
                        sha256: asset.checksums.get("sha256").cloned(),
                        filename: Some(asset.file_name.clone()),
                    }]
                })
                .collect();
            if components.is_empty() {
                continue;
            }
            components.sort_by_key(|component| component.ordinal);
            let fingerprint = ArtifactFingerprint { components };
            let lookup = identify_database.resolve_fingerprint(&fingerprint, "disc-tracks")?;
            trace!(
                group = group_id,
                directory = directory,
                tracks = fingerprint.components.len(),
                status = ?lookup.status,
                matches = lookup.matches.len(),
                "disc group identify lookup"
            );
            if lookup.status == IdentifyStatus::Unknown {
                continue;
            }
            for &index in &indexes {
                let asset = &mut assets[index];
                let unresolved = asset
                    .identification
                    .as_ref()
                    .is_none_or(|current| current.matches.is_empty());
                if unresolved {
                    asset.identification = Some(lookup.clone());
                }
            }
        }
        Ok(())
    }

    /// Expand a merged bin's `track_checksums` rows into per-track fingerprint
    /// components. A malformed row (no hashes or zero size) is skipped.
    fn track_checksum_components(asset: &IngestRomAsset) -> Vec<FingerprintComponent> {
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

    pub(super) fn resolve_disc_group_media(assets: &mut [IngestRomAsset]) {
        let mut media_by_path = BTreeMap::new();
        for asset in assets.iter() {
            let sheet = Path::new(&asset.path);
            if rom_weaver_core::detect_disc_sheet(sheet).is_none() {
                continue;
            }
            let Some(mode) =
                rom_weaver_containers::chd::ChdContainerHandler.infer_auto_create_mode_label(sheet)
            else {
                continue;
            };
            let medium = match mode {
                "gd" => "GD-ROM",
                "cd" => "CD",
                _ => continue,
            };
            media_by_path.insert(Self::normalized_emitted_path_key(sheet), (medium, mode));
            if let Ok(refs) = rom_weaver_core::enumerate_disc_sheet_refs(sheet) {
                let directory = sheet.parent().unwrap_or_else(|| Path::new("."));
                for reference in refs.referenced_files {
                    media_by_path.insert(
                        Self::normalized_emitted_path_key(&directory.join(reference)),
                        (medium, mode),
                    );
                }
            }
            trace!(path = %sheet.display(), medium, mode, "resolved ingest disc media from sheet layout");
        }
        for asset in assets {
            let key = Self::normalized_emitted_path_key(Path::new(&asset.path));
            if let Some(&(medium, mode)) = media_by_path.get(&key) {
                asset.disc_format = Some(medium.to_string());
                asset.chd_create_mode = Some(mode.to_string());
            }
        }
    }
}
