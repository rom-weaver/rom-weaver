use super::*;

impl CliApp {
    pub(super) fn ingest_container(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestRequest<'_>,
    ) -> Result<IngestOutcome> {
        let IngestRequest {
            source,
            out_dir,
            raw_selections,
            no_ignore,
            no_nested_extract,
            preserve_nested_formats,
            split_bin,
            algorithms,
            force,
            context,
        } = request;
        ensure_ingest_output_free(out_dir, force)?;
        // Stream the early identity/type manifest so the host can route the drop and render its card
        // immediately, exactly as `extract` does (best-effort, streaming-only).
        self.emit_probe_manifest(handler, source, false, !no_ignore, context);
        let entries = handler.list_entry_records(
            &ContainerProbeRequest {
                source: source.to_path_buf(),
                split_bin: false,
                parent: None,
            },
            context,
        )?;
        let (is_rom, summaries, _has_rom, has_patch) =
            Self::classify_container_entries(&entries, !no_ignore);
        trace!(
            source = %source.display(),
            format = handler.descriptor().name,
            is_rom,
            has_patch,
            entry_count = entries.len(),
            "classified ingest container"
        );

        let has_nested_containers = entries.iter().any(|entry| {
            rom_weaver_core::is_container_filter_passthrough_candidate_name(&entry.path)
                && !rom_weaver_core::is_rom_filter_candidate_name(&entry.path)
        });
        let has_nested_archives = has_nested_containers
            && entries.iter().any(|entry| {
                rom_weaver_core::is_container_filter_passthrough_candidate_name(&entry.path)
                    && !rom_weaver_core::is_rom_filter_candidate_name(&entry.path)
                    && !rom_weaver_core::is_stream_wrapped_payload_name(&entry.path)
            });
        // An archive holding other archives could pair its ROMs and patches across levels, so
        // nothing is dropped and nothing is asked: every ROM and patch at every level is kept.
        if has_nested_archives && raw_selections.is_empty() && !no_nested_extract {
            let resolved_split_bin =
                self.resolve_ingest_split_bin(handler, source, split_bin, context)?;
            let (assets, mut patches) = self.ingest_rom_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &[],
                    kind_filter: Self::archive_entry_kind_filter(true, true).with_containers(),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin: resolved_split_bin,
                    interactive: false,
                    source_label: "ingest input",
                    context,
                },
                algorithms,
                false,
                false,
            )?;
            if assets.is_empty() && patches.is_empty() {
                return Err(RomWeaverError::Validation(format!(
                    "`{}` holds no ROM or patch; rerun with --no-ignore if its files were skipped by default",
                    source.display()
                )));
            }
            // Sidecars MUST derive ordering from the top-level ROM name.
            if let Some(rom_hint) = summaries
                .iter()
                .find(|entry| entry.kind.as_deref() == Some("rom"))
                .map(|entry| Self::archive_entry_file_name(&entry.file_name).to_string())
            {
                for patch in &mut patches {
                    if patch.sidecar_order.is_none() {
                        patch.sidecar_order =
                            Self::entry_matches_libretro_sidecar(&rom_hint, &patch.file_name);
                    }
                }
            }
            trace!(
                source = %source.display(),
                asset_count = assets.len(),
                patch_count = patches.len(),
                "ingest kept every ROM and patch of an archive with nested archives"
            );
            // A patch-only weave of named patches uses terminal patch selection, so a manifest would
            // open a competing ROM sidecar dialog. Patches found by content classification are
            // announced together, as the mixed-archive route does.
            let classified_patches = !has_patch
                && patches.iter().any(|patch| {
                    rom_weaver_core::payload_name_needs_content_classification(&patch.leaf_path)
                });
            if !assets.is_empty() || classified_patches {
                self.emit_patch_manifest(source, &patches);
            }
            let kind = if assets.is_empty() {
                IngestKind::Patch
            } else {
                IngestKind::Rom
            };
            return Ok(IngestOutcome {
                kind,
                is_rom: !assets.is_empty(),
                assets,
                patches,
            });
        }

        if !is_rom {
            // Patch-only weave: describe every patch leaf, no ROM checksumming. An explicit `--select`
            // still pins specific leaves; interactive resolution stays driven by the global flag.
            let PatchLeafPass {
                patches,
                unnamed_leaves,
            } = self.ingest_patch_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &raw_selections,
                    kind_filter: Self::archive_entry_kind_filter(false, true),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin: false,
                    interactive: true,
                    source_label: "ingest patch input",
                    context,
                },
                None,
                true,
            )?;
            Self::remove_unreported_unnamed_leaves(
                out_dir,
                &unnamed_leaves,
                patches.iter().map(|patch| patch.leaf_path.clone()),
            );
            return Ok(IngestOutcome {
                kind: IngestKind::Patch,
                is_rom,
                assets: Vec::new(),
                patches,
            });
        }

        // Resolve split-bin only for the ROM branch: explicit arg wins; otherwise a multi-track CD
        // CHD prompts the host (per-track vs single BIN), defaulting to per-track split when the host
        // cannot be asked (matches the prior auto-split behavior). Resolved BEFORE the patch manifest
        // streams so the only mid-ingest host prompt (split choice) settles before the host opens the
        // patch dialog - the two single-modal prompts never overlap.
        let resolved_split_bin =
            self.resolve_ingest_split_bin(handler, source, split_bin, context)?;
        let has_unnamed_payloads = entries
            .iter()
            .any(|entry| rom_weaver_core::payload_name_needs_content_classification(&entry.path));
        // Hosts MUST see signature-classified and named patches together in their first manifest.
        let defer_patch_manifest = has_unnamed_payloads || has_nested_containers;
        // Nested containers MUST retain top-level selection and prompt-free descent.
        let classify_before_selection = has_unnamed_payloads && !has_nested_containers;
        // Sidecars MUST remain independent of ROM selection; derive ordering from ROM names.
        let mut named_pass_unnamed = Vec::new();
        let mut patches = if has_patch {
            // Unnamed entries sit beside the named patches under the kind filter, so the pass
            // would extract them before the ROM prompt and again in the ROM pass. Pinning the
            // named patches keeps those entries out of it; nested containers still need the
            // filter to descend.
            let patch_selections = if has_unnamed_payloads && !has_nested_containers {
                Self::named_patch_selections(&entries, !no_ignore)
            } else {
                Vec::new()
            };
            let rom_hint = summaries
                .iter()
                .find(|entry| entry.kind.as_deref() == Some("rom"))
                .map(|entry| Self::archive_entry_file_name(&entry.file_name).to_string());
            let PatchLeafPass {
                patches,
                unnamed_leaves,
            } = self.ingest_patch_leaves(
                handler,
                IngestLeavesRequest {
                    source,
                    out_dir,
                    raw_selections: &patch_selections,
                    kind_filter: Self::archive_entry_kind_filter(false, true),
                    no_ignore,
                    no_nested_extract,
                    preserve_nested_formats,
                    split_bin: false,
                    interactive: false,
                    source_label: "ingest patch input",
                    context,
                },
                rom_hint.as_deref(),
                false,
            )?;
            // The unnamed entries extracted beside the named patches are dropped once the ROM
            // selection below settles; only the chosen ROMs and signature patches stay.
            named_pass_unnamed = unnamed_leaves;
            if !defer_patch_manifest {
                self.emit_patch_manifest(source, &patches);
            }
            patches
        } else {
            Vec::new()
        };
        let (assets, signature_patches) = match self.ingest_rom_leaves(
            handler,
            IngestLeavesRequest {
                source,
                out_dir,
                raw_selections: &raw_selections,
                kind_filter: Self::archive_entry_kind_filter(true, false),
                no_ignore,
                no_nested_extract,
                preserve_nested_formats,
                split_bin: resolved_split_bin,
                interactive: true,
                source_label: "ingest input",
                context,
            },
            algorithms,
            classify_before_selection,
            has_unnamed_payloads && has_nested_containers,
        ) {
            Ok(assets) => assets,
            Err(rom_error) => {
                // A cancelled or failed ROM pass must not leave the unnamed entries behind.
                Self::remove_unreported_unnamed_leaves(
                    out_dir,
                    &named_pass_unnamed,
                    patches.iter().map(|patch| patch.leaf_path.clone()),
                );
                if matches!(&rom_error, RomWeaverError::Cancelled)
                    || rom_error.code() == Some(rom_weaver_core::ERROR_CODE_SELECTION_CANCELLED)
                {
                    return Err(rom_error);
                }
                // Top-level classification can mistake nested patch-only archives for ROM archives.
                // Retry as patches before preserving the original ROM failure.
                if patches.is_empty() {
                    // The ROM selection must not filter nested patch leaves.
                    let retry = self
                        .ingest_patch_leaves(
                            handler,
                            IngestLeavesRequest {
                                source,
                                out_dir,
                                raw_selections: &[],
                                kind_filter: Self::archive_entry_kind_filter(false, true),
                                no_ignore,
                                no_nested_extract,
                                preserve_nested_formats,
                                split_bin: false,
                                interactive: false,
                                source_label: "ingest patch input",
                                context,
                            },
                            None,
                            true,
                        )
                        .ok();
                    if let Some(PatchLeafPass {
                        patches: retried,
                        unnamed_leaves,
                    }) = retry
                    {
                        Self::remove_unreported_unnamed_leaves(
                            out_dir,
                            &unnamed_leaves,
                            retried.iter().map(|patch| patch.leaf_path.clone()),
                        );
                        patches = retried;
                    }
                }
                if patches.is_empty() {
                    return Err(rom_error);
                }
                trace!(
                    source = %source.display(),
                    patch_count = patches.len(),
                    "ingest ROM branch found no ROM; re-routed nested weave as patch source"
                );
                // Patch-source selection uses the terminal descriptors. A sidecar manifest here
                // would open a competing ROM-sidecar dialog before that selection.
                return Ok(IngestOutcome {
                    kind: IngestKind::Patch,
                    is_rom: false,
                    assets: Vec::new(),
                    patches,
                });
            }
        };
        Self::remove_unreported_unnamed_leaves(
            out_dir,
            &named_pass_unnamed,
            patches
                .iter()
                .chain(&signature_patches)
                .map(|patch| patch.leaf_path.clone())
                .chain(assets.iter().map(|asset| asset.path.clone())),
        );
        if !signature_patches.is_empty() {
            let named_pass_ran = assets.is_empty() && patches.is_empty();
            if named_pass_ran {
                // The archive listing showed no patch, so the named-patch pass never ran; run it now
                // so a named patch beside an unnamed one is not dropped.
                let PatchLeafPass {
                    patches: found,
                    unnamed_leaves,
                } = self.ingest_patch_leaves(
                    handler,
                    IngestLeavesRequest {
                        source,
                        out_dir,
                        raw_selections: &[],
                        kind_filter: Self::archive_entry_kind_filter(false, true),
                        no_ignore,
                        no_nested_extract,
                        preserve_nested_formats,
                        split_bin: false,
                        interactive: false,
                        source_label: "ingest patch input",
                        context,
                    },
                    None,
                    false,
                )?;
                Self::remove_unreported_unnamed_leaves(
                    out_dir,
                    &unnamed_leaves,
                    found
                        .iter()
                        .chain(&signature_patches)
                        .map(|patch| patch.leaf_path.clone()),
                );
                patches = found;
            }
            patches.extend(signature_patches);
            if assets.is_empty() {
                trace!(
                    source = %source.display(),
                    patch_count = patches.len(),
                    "ingest ROM branch found only signature-classified patches; routing as patch source"
                );
                // A listing that names patches was a patch-only weave before content classification;
                // like that branch, it MUST NOT open a sidecar dialog that competes with patch selection.
                if defer_patch_manifest && !has_patch {
                    self.emit_patch_manifest(source, &patches);
                }
                return Ok(IngestOutcome {
                    kind: IngestKind::Patch,
                    is_rom: false,
                    assets,
                    patches,
                });
            }
        }
        if defer_patch_manifest {
            self.emit_patch_manifest(source, &patches);
        }
        Ok(IngestOutcome {
            kind: IngestKind::Rom,
            is_rom,
            assets,
            patches,
        })
    }
}
