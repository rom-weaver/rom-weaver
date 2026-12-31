use super::*;

impl CliApp {
    pub(super) fn ingest_patch_leaves(
        &self,
        handler: &dyn ContainerHandler,
        request: IngestLeavesRequest<'_>,
        rom_hint: Option<&str>,
        include_signature_patches: bool,
    ) -> Result<PatchLeafPass> {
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
        let leaves = self.ingest_extract_leaves(
            handler,
            IngestLeavesRequest {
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
            },
        )?;
        let mut patches = Vec::new();
        let mut unnamed_leaves = Vec::new();
        for leaf in &leaves {
            let Some(path) = leaf
                .as_object()
                .and_then(|map| map.get("path"))
                .and_then(Value::as_str)
            else {
                continue;
            };
            let leaf_path = Path::new(path);
            // Mixed enumeration MUST leave unnamed patches to the ROM pass, avoiding duplicate copies.
            // Checked first so those unnamed leaves are not signature-sniffed twice.
            let skipped = if !include_signature_patches && !is_patch_filter_candidate_name(path) {
                true
            } else {
                !self.is_patch_payload(leaf_path)
            };
            if skipped {
                // The kind filter extracts unnamed entries beside named patches before any ROM
                // prompt. They are not reported here, so the caller deletes the ones it does not keep.
                if rom_weaver_core::payload_name_needs_content_classification(path) {
                    unnamed_leaves.push(leaf.clone());
                }
                continue;
            }
            let mut descriptor = self.build_patch_descriptor(leaf_path, None, rom_hint, context)?;
            Self::apply_archive_location(&mut descriptor, leaf);
            patches.push(descriptor);
        }
        Ok(PatchLeafPass {
            patches,
            unnamed_leaves,
        })
    }

    /// Entry names of the extension-named patches, to pin the named-patch pass to exactly those.
    /// Empty (no pinning) when there are none or a name holds selection-pattern characters that
    /// would match other entries.
    pub(super) fn named_patch_selections(
        entries: &[ContainerListEntry],
        ignore_common_files: bool,
    ) -> Vec<String> {
        let filter = Self::archive_entry_kind_filter(false, true);
        // An explicit selection turns the container's default ignore rules off, so apply them here.
        let names = entries
            .iter()
            .filter(|entry| {
                filter.classify_name(&entry.path) == rom_weaver_core::KindFilterNameMatch::Payload
                    && !(ignore_common_files
                        && rom_weaver_core::should_ignore_common_container_file(&entry.path))
            })
            .map(|entry| entry.path.clone())
            .collect::<Vec<_>>();
        if names.iter().any(|name| name.contains(['*', '?', '['])) {
            trace!("named patch entries hold selection-pattern characters; not pinning them");
            return Vec::new();
        }
        names
    }

    /// Delete the unnamed leaves a patch pass extracted but never reported, once the ROM selection
    /// is resolved. Leaves the caller kept (selected ROMs, signature patches, patches) stay;
    /// everything else would be an unselected ROM left in `out_dir`.
    pub(super) fn remove_unreported_unnamed_leaves(
        out_dir: &Path,
        unnamed_leaves: &[Value],
        kept_paths: impl IntoIterator<Item = String>,
    ) {
        if unnamed_leaves.is_empty() {
            return;
        }
        let kept = kept_paths
            .into_iter()
            .map(|path| json!({ "path": path }))
            .collect::<Vec<_>>();
        Self::remove_unselected_leaves(out_dir, unnamed_leaves, &kept);
    }

    /// Record on each extracted leaf where it sits below the source archive: the folders and inner
    /// archives leading to it, under their real names, and how many of the leading names (counting
    /// the source archive itself) reach the archive that holds it.
    pub(super) fn attach_archive_locations(
        leaves: &mut [Value],
        out_dir: &Path,
        unpacked_dirs: &[(PathBuf, String)],
    ) {
        let root = fs::canonicalize(out_dir).unwrap_or_else(|_| out_dir.to_path_buf());
        for leaf in leaves {
            let Some(map) = leaf.as_object_mut() else {
                continue;
            };
            let Some(path) = map.get("path").and_then(Value::as_str).map(PathBuf::from) else {
                continue;
            };
            let path = fs::canonicalize(&path).unwrap_or(path);
            let Some(relative) = path
                .strip_prefix(&root)
                .ok()
                .and_then(|relative| relative.parent())
            else {
                trace!(leaf = %path.display(), root = %root.display(), "leaf is outside the ingest output");
                continue;
            };
            let mut dir = root.clone();
            let mut names = Vec::new();
            let mut depth = 1usize;
            for component in relative.components() {
                dir.push(component);
                if let Some((_, name)) = unpacked_dirs.iter().find(|(unpacked, _)| *unpacked == dir)
                {
                    names.push(name.clone());
                    depth = names.len() + 1;
                } else {
                    names.push(component.as_os_str().to_string_lossy().into_owned());
                }
            }
            trace!(leaf = %path.display(), archive_path = ?names, archive_depth = depth, "located ingest leaf");
            map.insert("archive_path".to_string(), json!(names));
            map.insert("archive_depth".to_string(), json!(depth));
        }
    }

    pub(super) fn apply_archive_location(descriptor: &mut PatchDescriptor, leaf: &Value) {
        descriptor.archive_path = leaf
            .get("archive_path")
            .and_then(Value::as_array)
            .map(|names| {
                names
                    .iter()
                    .filter_map(|name| name.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        descriptor.archive_depth = leaf.get("archive_depth").and_then(Self::json_u32);
    }

    /// Aggregate one patch's consolidated descriptor: format + embedded metadata (`handler.parse`),
    /// file-name requirements (`parse_filename_requirements`), and libretro sidecar order.
    /// `original_name` replaces the leaf's own name for the file-name requirements when the host
    /// staged the patch under another name.
    pub(crate) fn build_patch_descriptor(
        &self,
        leaf_path: &Path,
        original_name: Option<&str>,
        rom_hint: Option<&str>,
        context: &OperationContext,
    ) -> Result<PatchDescriptor> {
        let canonical = fs::canonicalize(leaf_path).unwrap_or_else(|_| leaf_path.to_path_buf());
        let file_name = canonical
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        if let Some(original_name) = original_name {
            trace!(
                staged_name = %file_name,
                original_name,
                "reading patch file-name requirements from the original name"
            );
        }
        let requirements = parse_filename_requirements(original_name.unwrap_or(&file_name));
        let sidecar_order =
            rom_hint.and_then(|rom| Self::entry_matches_libretro_sidecar(rom, &file_name));

        let size_bytes = fs::metadata(&canonical)
            .or_else(|_| fs::metadata(leaf_path))
            .map(|metadata| metadata.len())
            .unwrap_or(0);
        let mut descriptor = PatchDescriptor {
            leaf_path: Self::normalize_emitted_path_string(&canonical.to_string_lossy()),
            file_name: file_name.clone(),
            size_bytes,
            format: Self::patch_format_from_extension(&canonical),
            patch_crc32: None,
            source_size: None,
            target_size: None,
            source_crc32: None,
            target_crc32: None,
            minimum_source_size: None,
            record_count: None,
            filename_checksums: requirements.checksums,
            source_identification: None,
            source_checksum_variants: Vec::new(),
            filename_size: requirements.size,
            sidecar_order,
            archive_path: Vec::new(),
            archive_depth: None,
            is_valid_patch: false,
        };

        let Some(handler) = self.patches.probe(leaf_path) else {
            // Unsupported/unknown patch: keep the file-name-derived requirements and the extension
            // format so the host can still surface it; no embedded metadata to read, not a valid patch.
            return Ok(descriptor);
        };
        // Metadata probing can skip action records, so success is not full patch validation.
        // Keep metadata failures in the manifest as invalid entries without aborting ingest.
        let report = match handler.describe_metadata(leaf_path, context) {
            Ok(report) => {
                descriptor.is_valid_patch = true;
                Self::attach_patch_probe_details(report)
            }
            Err(error) => {
                trace!(
                    leaf = %leaf_path.display(),
                    %error,
                    "patch leaf recognized by handler but failed to describe; marking invalid"
                );
                return Ok(descriptor);
            }
        };
        if let Some(patch) = report
            .details
            .as_ref()
            .and_then(Value::as_object)
            .and_then(|map| map.get("patch"))
            .and_then(Value::as_object)
        {
            descriptor.source_checksum_variants =
                Self::source_checksum_variants(patch.get("endpoints"));
            // An armored xdelta declares its source digest in the application header.
            if let Some(blake3) = patch.get("source_blake3").and_then(Value::as_str) {
                descriptor.source_checksum_variants.push(BTreeMap::from([(
                    String::from("blake3"),
                    blake3.to_string(),
                )]));
            }
            if let Some(format) = patch.get("format").and_then(Value::as_str) {
                descriptor.format = format.to_string();
            } else if let Some(format) = report.format.clone() {
                descriptor.format = format;
            }
            descriptor.patch_crc32 = patch.get("patch_crc32").and_then(Self::json_u32);
            descriptor.source_size = patch.get("source_size").and_then(Value::as_u64);
            descriptor.target_size = patch.get("target_size").and_then(Value::as_u64);
            descriptor.source_crc32 = patch.get("source_crc32").and_then(Self::json_u32);
            descriptor.target_crc32 = patch.get("target_crc32").and_then(Self::json_u32);
            descriptor.minimum_source_size =
                patch.get("minimum_source_size").and_then(Value::as_u64);
            descriptor.record_count = patch.get("record_count").and_then(Value::as_u64);
        } else if let Some(format) = report.format.clone() {
            descriptor.format = format;
        }
        Ok(descriptor)
    }

    fn patch_format_from_extension(path: &Path) -> String {
        path.extension()
            .and_then(|extension| extension.to_str())
            .map(|extension| extension.to_ascii_lowercase())
            .unwrap_or_else(|| "unknown".to_string())
    }

    /// Hosts MUST receive one complete sidecar list before the terminal report, because selection
    /// uses the first manifest. Referenced leaves are already extracted and ready for selection.
    pub(super) fn emit_patch_manifest(&self, source: &Path, patches: &[PatchDescriptor]) {
        if !self.emit_progress_events || patches.is_empty() {
            return;
        }
        let source_file_name = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let mut manifest = Map::new();
        manifest.insert("source_file_name".to_string(), json!(source_file_name));
        manifest.insert("patches".to_string(), json!(patches));
        let mut details = Map::new();
        details.insert("patch_manifest".to_string(), Value::Object(manifest));
        trace!(
            source = %source.display(),
            patch_count = patches.len(),
            "emitting patch manifest event"
        );
        self.reporter.emit(ProgressEvent {
            command: "ingest".to_string(),
            family: OperationFamily::Container,
            format: None,
            stage: "patch-manifest".to_string(),
            label: format!(
                "found {} sidecar patch(es) in `{}`",
                patches.len(),
                source.display()
            ),
            details: Some(Value::Object(details)),
            percent: None,
            elapsed_ms: None,
            status: OperationStatus::Running,
            ..ProgressEvent::from_thread_execution(None)
        });
    }

    fn json_u32(value: &Value) -> Option<u32> {
        value.as_u64().and_then(|number| u32::try_from(number).ok())
    }

    fn source_checksum_variants(value: Option<&Value>) -> Vec<BTreeMap<String, String>> {
        let Some(endpoints) = value.and_then(Value::as_array) else {
            return Vec::new();
        };
        let mut variants = Vec::new();
        for endpoint in endpoints {
            let Some(checksums) = endpoint
                .get("input")
                .and_then(Value::as_object)
                .and_then(|input| input.get("checksums"))
                .and_then(Value::as_object)
            else {
                continue;
            };
            let checksums = checksums
                .iter()
                .filter_map(|(algorithm, value)| {
                    value
                        .as_str()
                        .map(|value| (algorithm.to_ascii_lowercase(), value.to_ascii_lowercase()))
                })
                .collect::<BTreeMap<_, _>>();
            if !checksums.is_empty() && !variants.contains(&checksums) {
                variants.push(checksums);
            }
        }
        variants
    }
}
