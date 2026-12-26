use super::*;

impl CliApp {
    /// Unnamed payloads MUST use reliable signatures; weak patch magic can match raw dumps.
    pub(crate) fn is_patch_payload(&self, path: &Path) -> bool {
        let name = path.to_string_lossy();
        if is_patch_filter_candidate_name(&name) {
            return true;
        }
        if !rom_weaver_core::payload_name_needs_content_classification(&name) {
            return false;
        }
        let Some(handler) = self.patches.probe_signature(path) else {
            return false;
        };
        Self::is_reliable_unnamed_patch_format(path, handler.descriptor().name)
    }

    fn is_reliable_unnamed_patch_format(path: &Path, format: &str) -> bool {
        let reliable = !UNRELIABLE_EXTENSIONLESS_SIGNATURE_FORMATS
            .iter()
            .any(|unreliable| unreliable.eq_ignore_ascii_case(format));
        trace!(
            path = %path.display(),
            format,
            reliable,
            "unnamed payload matched a patch signature"
        );
        reliable
    }

    /// Resolve the ROM prompt for an archive holding unnamed entries, classifying them from bounded
    /// prefix reads so no ROM is extracted before the user chooses. Entries with a reliable patch
    /// signature are not ROM candidates, so the prompt never offers them; the caller MUST extract
    /// `patch_names` in a separate pass because ROM selection drops them. With
    /// `require_complete`, an unreadable unnamed entry yields
    /// [`SignatureResolution::NeedsExtractedClassification`] before any prompt.
    pub(super) fn resolve_signature_patch_selection(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        options: SelectionResolutionOptions<'_>,
        require_complete: bool,
        context: &OperationContext,
    ) -> Result<SignatureResolution> {
        let entries = Self::list_selection_entries(handler, source, options.split_bin, context)?;
        let scan = self.scan_unnamed_entries(handler, source, &entries, options.split_bin, context);
        if require_complete && !scan.unread_names.is_empty() {
            debug!(
                source = %source.display(),
                unread_count = scan.unread_names.len(),
                "unnamed entries cannot be classified without extraction; deferring the ROM prompt"
            );
            return Ok(SignatureResolution::NeedsExtractedClassification);
        }
        if scan.patch_names.is_empty() {
            return Ok(SignatureResolution::NoSignaturePatches);
        }
        let patch_names = scan.patch_names;
        let candidates = entries
            .iter()
            .filter(|entry| !patch_names.contains(&normalize_archive_name(&entry.path)))
            .cloned()
            .collect::<Vec<_>>();
        trace!(
            source = %source.display(),
            entry_count = entries.len(),
            patch_count = patch_names.len(),
            "excluded signature-classified patches from ROM selection candidates"
        );
        let rom_selections =
            self.resolve_listed_payload_selections(&candidates, source, options)?;
        Ok(SignatureResolution::Selected(SignaturePatchSelection {
            rom_selections,
            patch_names,
        }))
    }

    /// Classify unnamed archive entries from a bounded prefix read without extracting. Entries the
    /// container cannot read stay unclassified, which keeps them as ROM candidates.
    fn scan_unnamed_entries(
        &self,
        handler: &dyn ContainerHandler,
        source: &Path,
        entries: &[ContainerListEntry],
        split_bin: bool,
        context: &OperationContext,
    ) -> UnnamedEntryScan {
        let unnamed = entries
            .iter()
            .filter(|entry| rom_weaver_core::payload_name_needs_content_classification(&entry.path))
            .map(|entry| normalize_archive_name(&entry.path))
            .filter(|name| !name.is_empty())
            .collect::<Vec<_>>();
        if unnamed.is_empty() {
            return UnnamedEntryScan {
                patch_names: Vec::new(),
                unread_names: Vec::new(),
            };
        }
        let prefixes = match handler.read_entry_prefixes(
            &ContainerProbeRequest {
                source: source.to_path_buf(),
                split_bin,
                parent: None,
            },
            &unnamed,
            rom_weaver_patches::SIGNATURE_PREFIX_LEN,
            context,
        ) {
            Ok(prefixes) => prefixes,
            Err(error) => {
                debug!(
                    source = %source.display(),
                    error = %error,
                    "could not read unnamed entry prefixes; leaving them as ROM candidates"
                );
                BTreeMap::new()
            }
        };
        let (read, unread_names): (Vec<_>, Vec<_>) = unnamed
            .into_iter()
            .partition(|name| prefixes.contains_key(name));
        let patch_names = read
            .into_iter()
            .filter(|name| {
                let path = Path::new(name);
                prefixes
                    .get(name)
                    .and_then(|prefix| self.patches.probe_signature_prefix(path, prefix))
                    .is_some_and(|patch| {
                        Self::is_reliable_unnamed_patch_format(path, patch.descriptor().name)
                    })
            })
            .collect::<Vec<_>>();
        trace!(
            source = %source.display(),
            patch_count = patch_names.len(),
            unread_count = unread_names.len(),
            "scanned unnamed entry prefixes"
        );
        UnnamedEntryScan {
            patch_names,
            unread_names,
        }
    }
}
