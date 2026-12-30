//! Patch handler probing: resolving patch inputs, detecting patch formats, and
//! reading embedded source checksums.

use super::*;

/// Why a `.dcp` has no per-patch handler. A DCP rebuilds a GD-ROM filesystem from a `.cue`/`.gdi`
/// disc instead of patching one ROM file, so it never goes through the generic preflight or chain.
const DCP_UNSUPPORTED_HERE: &str = "rebuilds a Dreamcast disc, so it cannot be validated or \
     chained like a byte patch; apply it alone with a .cue or .gdi input using `patch apply`";

impl CliApp {
    /// When the single `--patch` is an archive whose resolved patch is a `.dcp`, swap the extracted
    /// `.dcp` in as the patch so the DCP route handles it. `context` owns the temp namespace and must outlive the apply. Returns the temp paths to clean up
    /// (empty when nothing was swapped; resolution errors fall through to the normal path).
    pub(super) fn unwrap_zipped_dcp_patch(
        &self,
        args: &mut PatchApplyCommand,
        context: &OperationContext,
    ) -> Vec<PathBuf> {
        let [patch] = args.patches.as_slice() else {
            return Vec::new();
        };
        if args.no_extract || Self::is_dcp_patch(patch) {
            return Vec::new();
        }
        if !self.archive_lists_dcp_entry(patch, context) {
            return Vec::new();
        }
        let mut temp_paths = Vec::new();
        let resolved = self.resolve_patches(
            std::slice::from_ref(patch),
            PatchSelectors {
                select: &args.select,
                per_patch: &args.patch_select,
            },
            context,
            AutoExtractResolutionFlags {
                no_extract: false,
                no_ignore: args.no_ignore,
                kind_filter: Self::archive_entry_kind_filter(false, args.patch_filter()),
                stop_on_single_payload_codec: false,
            },
            PatchResolveLabels {
                command: "patch-apply",
                noun: "patch apply",
                temp_prefix: "patch-apply-patch-extract",
            },
            &mut temp_paths,
        );
        match resolved {
            Ok(list) => match list.patches.as_slice() {
                [only] if Self::is_dcp_patch(&only.resolved) => {
                    args.patches[0] = only.resolved.clone();
                }
                _ => {
                    Self::cleanup_temp_paths(&temp_paths);
                    temp_paths.clear();
                }
            },
            Err(_) => {
                Self::cleanup_temp_paths(&temp_paths);
                temp_paths.clear();
            }
        }
        temp_paths
    }

    /// Listing-only scan, cheaper than the full extraction probe (a central-directory read for zip
    /// and 7z; tar.* and solid archives decode while listing). Only an archive naming a `.dcp`
    /// entry, or a nested archive / disc image that may hold one, is worth the probe, so other
    /// archives are extracted (and prompted for) once by the main path.
    fn archive_lists_dcp_entry(&self, patch: &Path, context: &OperationContext) -> bool {
        self.list_patch_archive(patch, context)
            .is_some_and(|entries| {
                entries.iter().any(|entry| {
                    Self::is_dcp_patch(Path::new(entry)) || self.is_nested_archive_name(entry)
                })
            })
    }

    /// Whether a patch is a `.dcp`, or one archive whose only patch is a `.dcp`.
    /// Lists the archive without extracting it. A selection or a nested archive gives `false`.
    pub(crate) fn applies_dcp(&self, args: &PatchApplyCommand) -> bool {
        if args.patches.iter().any(|patch| Self::is_dcp_patch(patch)) {
            return true;
        }
        let [patch] = args.patches.as_slice() else {
            return false;
        };
        if args.no_extract
            || !args.select.is_empty()
            || args.patch_select.iter().any(|select| !select.is_empty())
        {
            return false;
        }
        let Some(mut entries) = self.list_patch_archive(patch, &self.context(args.threads)) else {
            return false;
        };
        entries.retain(|entry| args.no_ignore || !should_ignore_common_container_file(entry));
        let is_dcp = |entry: &&String| Self::is_dcp_patch(Path::new(entry));
        entries.iter().filter(is_dcp).count() == 1
            && !entries.iter().filter(|entry| !is_dcp(entry)).any(|entry| {
                is_patch_filter_candidate_name(entry) || self.is_nested_archive_name(entry)
            })
    }

    fn is_nested_archive_name(&self, entry: &str) -> bool {
        self.containers
            .find_by_output_extension(Path::new(entry))
            .is_some()
    }

    fn list_patch_archive(&self, patch: &Path, context: &OperationContext) -> Option<Vec<String>> {
        self.containers
            .probe(patch)?
            .list_entries(
                &ContainerProbeRequest {
                    source: patch.to_path_buf(),
                    split_bin: false,
                    parent: None,
                },
                context,
            )
            .ok()
    }

    pub(crate) fn is_dcp_patch(path: &Path) -> bool {
        path.extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("dcp"))
    }

    /// Read the first patch's embedded expected-source CRC32 (UPS/BPS store it in
    /// their header/footer) without applying the patch, formatted as the same
    /// lowercase 8-digit hex the checksum engine emits.
    pub(crate) fn embedded_patch_source_crc32(
        &self,
        patch_path: &Path,
        context: &OperationContext,
    ) -> Option<String> {
        let handler = self.patches.probe(patch_path)?;
        let report = handler.describe_metadata(patch_path, context).ok()?;
        let source_crc32 = report
            .details
            .as_ref()?
            .as_object()?
            .get("patch")?
            .as_object()?
            .get("source_crc32")?
            .as_u64()
            .and_then(|value| u32::try_from(value).ok())?;
        Some(format!("{source_crc32:08x}"))
    }

    /// Resolve each requested patch path through auto-extract, returning
    /// `(original, resolved)` pairs plus any container-extract notes. Shared by
    /// patch-apply and patch-validate, which differ only in the labels.
    pub(crate) fn resolve_patches(
        &self,
        patches: &[PathBuf],
        selectors: PatchSelectors<'_>,
        context: &OperationContext,
        flags: AutoExtractResolutionFlags,
        labels: PatchResolveLabels<'_>,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<ResolvedPatchList> {
        let PatchResolveLabels {
            command,
            noun,
            temp_prefix,
        } = labels;
        let mut resolved_patches = Vec::with_capacity(patches.len());
        let mut extracted_patch_notes = Vec::new();
        let mut used_select = false;
        for (index, patch_path) in patches.iter().enumerate() {
            let patch_source_label = if patches.len() == 1 {
                format!("{noun} patch source")
            } else {
                format!("{noun} patch {}/{} source", index + 1, patches.len())
            };
            let ResolvedChecksumSource {
                source: resolved_patch_source,
                extracted_archives: resolved_patch_extracted_archives,
                cleanup_paths: resolved_patch_cleanup_paths,
            } = self
                .resolve_source_with_auto_extract(
                    patch_path,
                    // A per-patch selector overrides --select, which otherwise
                    // applies to the input and every patch alike.
                    selectors.for_patch(index),
                    context,
                    AutoExtractResolutionLabels {
                        command,
                        family: OperationFamily::Patch,
                        format: None,
                        source_label: patch_source_label.as_str(),
                        temp_prefix,
                    },
                    flags,
                    false,
                )
                .map_err(|error| {
                    selectors.suggest_patch_select(error, index, patches.len(), patch_path)
                })?;
            if resolved_patch_extracted_archives > 0 {
                used_select |= selectors.inherits_select(index);
                let note = if patches.len() == 1 {
                    format!(
                        "{noun} patch source resolved via {} container extract step(s)",
                        resolved_patch_extracted_archives
                    )
                } else {
                    format!(
                        "patch {}/{} source resolved via {} container extract step(s)",
                        index + 1,
                        patches.len(),
                        resolved_patch_extracted_archives
                    )
                };
                extracted_patch_notes.push(note);
            }
            temp_paths.extend(resolved_patch_cleanup_paths);
            resolved_patches.push(ResolvedPatch {
                source: patch_path.clone(),
                resolved: resolved_patch_source,
            });
        }
        Ok(ResolvedPatchList {
            patches: resolved_patches,
            extracted_notes: extracted_patch_notes,
            used_select,
        })
    }

    /// Probe a resolved patch path for a handler, or build the standard
    /// "patch i/n: ... is explicitly not supported / no registered patch handler
    /// matched ..." failure report shared by patch-apply and patch-validate.
    pub(crate) fn probe_patch_handler(
        &self,
        patch_path: &Path,
        resolved_patch_path: &Path,
        index: usize,
        patch_count: usize,
        probe_threads: Option<ThreadExecution>,
    ) -> std::result::Result<Arc<dyn rom_weaver_core::PatchHandler>, Box<OperationReport>> {
        if let Some(handler) = self.patches.probe(resolved_patch_path) {
            return Ok(handler);
        }
        let patch_label = if patch_path == resolved_patch_path {
            format!("`{}`", patch_path.display())
        } else {
            format!(
                "`{}` (resolved from `{}`)",
                resolved_patch_path.display(),
                patch_path.display()
            )
        };
        let unsupported_reason = explicitly_unsupported_patch_reason_for_path(resolved_patch_path);
        let (format_name, label) = match unsupported_reason {
            Some(reason) => (
                Some("PDS".to_string()),
                format!(
                    "patch {}/{}: {} is explicitly not supported: {reason}",
                    index + 1,
                    patch_count,
                    patch_label
                ),
            ),
            None if Self::is_dcp_patch(patch_path) || Self::is_dcp_patch(resolved_patch_path) => (
                Some("DCP".to_string()),
                format!(
                    "patch {}/{}: {} is a Dreamcast DCP patch, which {}",
                    index + 1,
                    patch_count,
                    patch_label,
                    DCP_UNSUPPORTED_HERE
                ),
            ),
            None => (
                None,
                format!(
                    "patch {}/{}: no registered patch handler matched {}",
                    index + 1,
                    patch_count,
                    patch_label
                ),
            ),
        };
        Err(Box::new(OperationReport::failed(
            OperationFamily::Patch,
            format_name,
            "probe",
            label,
            probe_threads,
        )))
    }
}
