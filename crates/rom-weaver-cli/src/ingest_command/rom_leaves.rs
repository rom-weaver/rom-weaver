use super::*;
use rom_weaver_checksum::DISC_ID_ALGORITHM;

impl CliApp {
    pub(super) fn ingest_rom_leaves(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestLeavesRequest<'_>,
        algorithms: &[String],
        classify_before_selection: bool,
        sniff_unnamed_before_prompt: bool,
    ) -> Result<(Vec<IngestRomAsset>, Vec<PatchDescriptor>)> {
        let IngestLeavesRequest {
            source,
            out_dir,
            raw_selections,
            kind_filter,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            interactive,
            source_label,
            context,
        } = request;
        let prompt_ready =
            interactive && self.interactive_selection_enabled && raw_selections.is_empty();
        // Unnamed entries are classified from their headers without extracting, so the ROM prompt
        // runs first and only the chosen ROMs (plus patches) are extracted. When the container
        // cannot read an unnamed entry's prefix, the leaves are classified after extraction instead
        // and the unselected ones are deleted again.
        let mut select_classified_leaves = false;
        let mut signature_selection = None;
        if prompt_ready && (classify_before_selection || sniff_unnamed_before_prompt) {
            match self.resolve_signature_patch_selection(
                handler,
                source,
                SelectionResolutionOptions {
                    kind_filter,
                    split_bin,
                    ignore_common_files: !no_ignore,
                    source_label,
                },
                classify_before_selection,
                context,
            )? {
                SignatureResolution::Selected(selection) => signature_selection = Some(selection),
                SignatureResolution::NoSignaturePatches => {}
                SignatureResolution::NeedsExtractedClassification => {
                    select_classified_leaves = true;
                }
            }
        }
        trace!(
            source = %source.display(),
            classify_before_selection,
            select_classified_leaves,
            signature_patches = signature_selection
                .as_ref()
                .map_or(0, |selection| selection.patch_names.len()),
            "resolved ingest ROM selection strategy"
        );
        let rom_selections = signature_selection
            .as_ref()
            .map_or(raw_selections, |selection| &selection.rom_selections);
        let mut leaves = self.ingest_extract_leaves(
            handler,
            IngestLeavesRequest {
                source,
                out_dir,
                raw_selections: rom_selections,
                kind_filter,
                no_ignore,
                no_nested_extract,
                preserve_nested_formats,
                split_bin,
                interactive: interactive
                    && !select_classified_leaves
                    && signature_selection.is_none(),
                source_label,
                context,
            },
        )?;
        if let Some(selection) =
            signature_selection.filter(|selection| !selection.patch_names.is_empty())
        {
            let patch_leaves = self.ingest_extract_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &selection.patch_names,
                    kind_filter: Self::archive_entry_kind_filter(false, true),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin,
                    interactive: false,
                    source_label,
                    context,
                },
            )?;
            let known = leaves
                .iter()
                .filter_map(|leaf| leaf.get("path").and_then(Value::as_str))
                .map(str::to_string)
                .collect::<HashSet<_>>();
            let before = leaves.len();
            leaves.extend(patch_leaves.into_iter().filter(|leaf| {
                leaf.get("path")
                    .and_then(Value::as_str)
                    .is_some_and(|path| !known.contains(path))
            }));
            trace!(
                source = %source.display(),
                patch_leaf_count = leaves.len() - before,
                "added signature-classified patch leaves beside the selected ROMs"
            );
        }
        if select_classified_leaves {
            let selection_root = Self::normalized_emitted_path_key(out_dir);
            let selection_name = |path: &str| {
                normalize_archive_name(
                    &Path::new(path)
                        .strip_prefix(&selection_root)
                        .unwrap_or(Path::new(path))
                        .to_string_lossy(),
                )
            };
            let entries = leaves
                .iter()
                .filter_map(|leaf| {
                    let path = leaf.get("path")?.as_str()?;
                    (!self.is_patch_payload(Path::new(path))).then(|| ContainerListEntry {
                        path: selection_name(path),
                        size: leaf.get("size_bytes").and_then(Value::as_u64),
                    })
                })
                .collect::<Vec<_>>();
            trace!(
                source = %source.display(),
                leaf_count = leaves.len(),
                rom_count = entries.len(),
                "classifying ingest leaves before ROM selection"
            );
            let selections = match self.resolve_listed_payload_selections(
                &entries,
                source,
                SelectionResolutionOptions {
                    kind_filter,
                    split_bin,
                    ignore_common_files: !no_ignore,
                    source_label,
                },
            ) {
                Ok(selections) => selections,
                Err(error) => {
                    // A cancelled prompt aborts the ingest, so the ROMs extracted for
                    // classification must not linger in the output directory.
                    let (_, rom_leaves): (Vec<_>, Vec<_>) =
                        leaves.iter().cloned().partition(|leaf| {
                            leaf.get("path")
                                .and_then(Value::as_str)
                                .is_some_and(|path| self.is_patch_payload(Path::new(path)))
                        });
                    Self::remove_unselected_leaves(out_dir, &rom_leaves, &[]);
                    return Err(error);
                }
            };
            if !selections.is_empty() {
                let selected = selections.into_iter().collect::<HashSet<_>>();
                let (kept, dropped): (Vec<_>, Vec<_>) =
                    std::mem::take(&mut leaves).into_iter().partition(|leaf| {
                        leaf.get("path")
                            .and_then(Value::as_str)
                            .is_some_and(|path| {
                                self.is_patch_payload(Path::new(path))
                                    || selected.contains(&selection_name(path))
                            })
                    });
                leaves = kept;
                Self::remove_unselected_leaves(out_dir, &dropped, &leaves);
            }
        }
        let mut assets = Vec::with_capacity(leaves.len());
        let mut signature_patches = Vec::new();
        for leaf in &leaves {
            let Some(map) = leaf.as_object() else {
                continue;
            };
            let Some(path) = map.get("path").and_then(Value::as_str) else {
                continue;
            };
            // Unnamed leaves MUST use patch signatures; other bytes remain raw ROM candidates.
            if self.is_patch_payload(Path::new(path)) {
                trace!(leaf = path, "ingest leaf classified as a patch");
                let mut descriptor =
                    self.build_patch_descriptor(Path::new(path), None, None, context)?;
                Self::apply_archive_location(&mut descriptor, leaf);
                signature_patches.push(descriptor);
                continue;
            }
            let mut asset = IngestRomAsset {
                path: path.to_string(),
                file_name: map
                    .get("file_name")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                size_bytes: map.get("size_bytes").and_then(Value::as_u64).unwrap_or(0),
                kind: map.get("kind").and_then(Value::as_str).map(str::to_string),
                checksums: BTreeMap::new(),
                checksum_variants: Vec::new(),
                identification: None,
                platform: map
                    .get("platform")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                disc_format: map
                    .get("disc_format")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                ra_hash: None,
                recommended_format: None,
                chd_create_mode: None,
                disc_group_id: map
                    .get("disc_group_id")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                track_number: map
                    .get("track_number")
                    .and_then(Value::as_u64)
                    .map(|value| value as u32),
                track_checksums: map
                    .get("track_checksums")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default(),
                cue_text: map
                    .get("cue_text")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                gdi_text: map
                    .get("gdi_text")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                extract_time_ms: map
                    .get("extract_time_ms")
                    .and_then(Value::as_u64)
                    .map(|value| value as u32),
                copied_in_place: false,
                checksum_ms: None,
            };
            // Reuse the checksums the extract already streamed for this leaf instead of re-reading it.
            // libarchive emits the full variant set (`checksum_variants`); the single-payload
            // codecs (CHD/RVZ/Z3DS) emit only raw `checksums`, so synthesize the single "raw"
            // variant row the `checksum` command produces - no header transforms apply to the
            // decoded payload, so that row is byte-identical to a re-read.
            let inline_variants = map
                .get("checksum_variants")
                .and_then(Value::as_array)
                .filter(|rows| !rows.is_empty());
            let inline_checksums = map
                .get("checksums")
                .and_then(|value| {
                    serde_json::from_value::<BTreeMap<String, String>>(value.clone()).ok()
                })
                .filter(|checksums| !checksums.is_empty());
            let mut asset = if let Some(checksums) = inline_checksums {
                asset.checksum_variants = match inline_variants {
                    Some(variants) => variants.clone(),
                    None => vec![json!({
                        "id": "raw",
                        "label": "Raw",
                        "checksums": checksums.clone(),
                        "applyCompatibility": {},
                        "transforms": {},
                    })],
                };
                asset.checksums = checksums;
                asset
            } else if Self::is_disc_sheet_file_name(&asset.file_name) {
                // A `.cue`/`.gdi` sheet is a text sidecar, not ROM data - never hashed (the rom-only
                // extract and the webapp both skip sheets). Leaving it unhashed avoids re-reading it, so
                // a disc extract (track reused inline + sheet skipped) does NO post-extract checksum pass.
                asset
            } else {
                self.fill_asset_checksums(asset, Path::new(path), algorithms, context)?
            };
            Self::fill_gamecube_disc_id(&mut asset, Path::new(path), algorithms);
            assets.push(asset);
        }
        Ok((assets, signature_patches))
    }

    /// A GameCube disc ID samples across the disc, so streaming hashers cannot give it.
    fn fill_gamecube_disc_id(asset: &mut IngestRomAsset, path: &Path, algorithms: &[String]) {
        if asset.platform.as_deref()
            != Some(rom_weaver_checksum::platform_detection::platform::GAMECUBE)
            || !algorithms
                .iter()
                .any(|algorithm| algorithm.eq_ignore_ascii_case(DISC_ID_ALGORITHM))
        {
            return;
        }
        match rom_weaver_containers::read_disc_id(path) {
            Ok(Some(id)) => {
                asset.checksums.insert(DISC_ID_ALGORITHM.to_string(), id);
            }
            Ok(None) => trace!(path = %path.display(), "extracted disc has no disc id"),
            Err(error) => debug!(%error, path = %path.display(), "could not read the disc id"),
        }
    }

    /// Delete ROM leaves that were extracted only to be classified and were then not selected, so
    /// nothing unselected remains in `out_dir`. Only files strictly inside `out_dir` and absent from
    /// `kept` are removed; directories left empty by the removal are pruned up to (never including)
    /// `out_dir`.
    pub(crate) fn remove_unselected_leaves(out_dir: &Path, dropped: &[Value], kept: &[Value]) {
        let root = PathBuf::from(Self::normalized_emitted_path_key(out_dir));
        let kept_paths = kept
            .iter()
            .filter_map(|leaf| leaf.get("path").and_then(Value::as_str))
            .map(Self::normalize_emitted_path_string)
            .collect::<HashSet<_>>();
        for path in dropped
            .iter()
            .filter_map(|leaf| leaf.get("path").and_then(Value::as_str))
        {
            let candidate = Path::new(path);
            let inside_root = candidate.strip_prefix(&root).is_ok_and(|relative| {
                !relative.as_os_str().is_empty()
                    && relative
                        .components()
                        .all(|component| matches!(component, std::path::Component::Normal(_)))
            });
            if !inside_root || kept_paths.contains(&Self::normalize_emitted_path_string(path)) {
                debug!(
                    path,
                    inside_root, "keeping unselected leaf outside the removable set"
                );
                continue;
            }
            match fs::remove_file(candidate) {
                Ok(()) => trace!(path, "removed unselected extracted ROM"),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => {
                    debug!(path, error = %error, "could not remove unselected extracted ROM");
                    continue;
                }
            }
            let mut parent = candidate.parent();
            while let Some(dir) = parent.filter(|dir| *dir != root && dir.starts_with(&root)) {
                // `remove_dir` only succeeds on an empty directory.
                if fs::remove_dir(dir).is_err() {
                    break;
                }
                trace!(dir = %dir.display(), "removed empty directory left by an unselected ROM");
                parent = dir.parent();
            }
        }
    }

    /// Extract `source` (and any nested containers) to `out_dir`, returning the bottom/leaf
    /// `emitted_files` detail objects. Shares the exact selection-resolution and nested-leaf
    /// assembly the `extract` command uses.
    pub(super) fn ingest_extract_leaves(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestLeavesRequest<'_>,
    ) -> Result<Vec<Value>> {
        let IngestLeavesRequest {
            source,
            out_dir,
            raw_selections,
            kind_filter,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            interactive,
            source_label,
            context,
        } = request;
        // The sidecar-patch sub-pass runs non-interactively: empty `raw_selections` then extract every
        // patch leaf rather than resolving/prompting a payload choice. The ROM pass keeps interactive
        // resolution (keep-one disambiguation).
        let selections = if interactive {
            let request = ExtractSelectionRequest {
                handler,
                source,
                raw_selections: raw_selections.to_vec(),
                options: SelectionResolutionOptions {
                    kind_filter,
                    split_bin,
                    ignore_common_files: !no_ignore,
                    source_label,
                },
                offer_all_files: false,
            };
            self.resolved_extract_selections(request, context)?
        } else {
            raw_selections.to_vec()
        };
        self.emit_running(
            OperationLabel {
                command: "ingest",
                family: OperationFamily::Container,
                format: Some(handler.descriptor().name),
            },
            "extract",
            format!("extracting `{}`", source.display()),
            None,
            Some(context.plan_threads(handler.capabilities().extract_threads)),
        );
        let started = std::time::Instant::now();
        let report = self.extract_with_selection_fallback(
            handler,
            source,
            SelectionExtract {
                out_dir,
                selections: &selections,
                kind_filter,
                split_bin,
                ignore_common_files: !no_ignore,
                overwrite: true,
                source_label,
                allow_multi_select: true,
                parent: None,
            },
            context,
        )?;
        if report.status != OperationStatus::Succeeded {
            return Err(RomWeaverError::Validation(report.label));
        }
        let elapsed_ms = started.elapsed().as_millis().min(u32::MAX as u128) as u32;
        let (mut leaves, _nested_count, unpacked_dirs) = self.assemble_extracted_leaves(
            crate::extract_command::AssembleExtractedLeavesInputs {
                format_name: handler.descriptor().name,
                source,
                out_dir,
                primary_report: &report,
                primary_extract_elapsed_ms: elapsed_ms,
                kind_filter,
                ignore_common_files: !no_ignore,
                overwrite: true,
                no_nested_extract,
                preserve_nested_formats,
                discard_consumed_nfs_companions: true,
                require_decodable_nfs: true,
                context,
            },
        )?;
        Self::attach_archive_locations(&mut leaves, out_dir, &unpacked_dirs);
        Ok(leaves)
    }

    /// Resolve whether a CHD CD extracts per-track split BINs. An explicit `requested` value wins.
    /// Otherwise, when the source is a multi-track CD CHD that offers the choice (merged → one BIN,
    /// split → many), prompt the host (single vs per-track); default to per-track split when the host
    /// declines or cannot be asked (matches the prior auto-split behavior). Non-eligible sources
    /// (non-CHD, single-track, GD-ROM, DVD) never split.
    pub(super) fn resolve_ingest_split_bin(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        requested: Option<bool>,
        context: &OperationContext,
    ) -> Result<bool> {
        if let Some(value) = requested {
            return Ok(value);
        }
        if !handler.descriptor().matches_name("chd") {
            return Ok(false);
        }
        let bin_count = |split_bin: bool| -> usize {
            handler
                .list_entry_records(
                    &ContainerProbeRequest {
                        source: source.to_path_buf(),
                        split_bin,
                        parent: None,
                    },
                    context,
                )
                .map(|entries| {
                    entries
                        .iter()
                        .filter(|entry| entry.path.to_ascii_lowercase().ends_with(".bin"))
                        .count()
                })
                .unwrap_or(0)
        };
        // Merged-single vs split-many is only a real choice for a uniform multi-track CD.
        if !(bin_count(false) == 1 && bin_count(true) > 1) {
            return Ok(false);
        }
        let candidates = vec![
            PromptCandidate {
                value: "merged".to_string(),
                label: "Single .bin file (one combined track)".to_string(),
                size: None,
            },
            PromptCandidate {
                value: "split".to_string(),
                label: "Split into per-track .bin files".to_string(),
                size: None,
            },
        ];
        let heading = format!(
            "`{}` is a multi-track CD image. How should its tracks be extracted?",
            source.display()
        );
        // Host declined / non-interactive keeps the prior per-track auto-split (only "merged" opts out).
        Ok(self.prompt_for_selection(&heading, &candidates)? != Some(0))
    }

    /// Fill the asset's checksums, variants, and identity through the shared checksum path.
    pub(super) fn fill_asset_checksums(
        &self,
        mut asset: IngestRomAsset,
        hash_path: &Path,
        algorithms: &[String],
        context: &OperationContext,
    ) -> Result<IngestRomAsset> {
        let request = ChecksumRequest {
            source: hash_path.to_path_buf(),
            algorithms: algorithms.to_vec(),
            start: None,
            length: None,
        };
        let thread_execution = Some(Self::checksum_variant_execution(
            context,
            algorithms.len(),
            fs::metadata(hash_path)?.len(),
        ));
        let file_name = asset.file_name.clone();
        let hash_started = std::time::SystemTime::now();
        let report = self.run_checksum_variants_with_progress(
            &request,
            context,
            "ingest",
            "checksum",
            None,
            &mut |progress| {
                self.emit_running(
                    OperationLabel {
                        command: "ingest",
                        family: OperationFamily::Checksum,
                        format: Some(self.checksum.name()),
                    },
                    "checksum",
                    format!("checksumming `{file_name}`"),
                    Some(progress.percent()),
                    thread_execution.clone(),
                );
            },
        )?;
        // Record the hashing wall time from Rust so the host shows a real checksum duration (a bare ROM
        // is checksummed in place; an extracted leaf folds this into its extract timing instead).
        asset.checksum_ms = hash_started
            .elapsed()
            .ok()
            .map(|elapsed| elapsed.as_millis().min(u128::from(u32::MAX)) as u32);
        if let Some(details) = report.details.as_ref().and_then(Value::as_object) {
            if let Some(checksums) = details.get("checksums").and_then(|value| {
                serde_json::from_value::<BTreeMap<String, String>>(value.clone()).ok()
            }) {
                asset.checksums = checksums;
            }
            if let Some(variants) = details.get("checksum_variants").and_then(Value::as_array) {
                asset.checksum_variants = variants.clone();
            }
            if asset.platform.is_none() {
                asset.platform = details
                    .get("platform")
                    .and_then(Value::as_str)
                    .map(str::to_string);
            }
            asset.ra_hash = details
                .get("ra_hash")
                .and_then(Value::as_str)
                .map(str::to_string);
            if asset.disc_format.is_none() {
                asset.disc_format = details
                    .get("disc_format")
                    .and_then(Value::as_str)
                    .map(str::to_string);
            }
        }
        Ok(asset)
    }
}
