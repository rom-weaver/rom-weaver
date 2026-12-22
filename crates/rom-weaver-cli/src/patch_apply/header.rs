//! Header transitions for `patch apply`: header stripping decisions, output header
//! resolution, extension swaps, and per-step header changes.

use super::*;

/// What the automatic header decision weighs for the first patch.
pub(super) struct AutoHeaderEvidence<'a> {
    pub(super) expected_input_checksums: &'a BTreeMap<String, String>,
    pub(super) cached_input_checksums: &'a BTreeMap<String, String>,
    /// The weave `rom.checks` matched only the header-stripped bytes.
    pub(super) weave_rom_headerless: bool,
}

/// The ROM copier-header state threaded through the patch chain: whether the
/// bytes currently feeding the next patch are headerless, plus the header
/// captured at the first strip (for mid-chain restores and the output re-add).
#[derive(Clone)]
pub(super) struct ChainHeaderState {
    pub(super) headerless: bool,
    pub(super) stripped_header: Option<Vec<u8>>,
    pub(super) stripped_header_match: Option<KnownRomHeaderMatch>,
}

pub(super) struct ChainHeaderTransitionPlan<'a> {
    pub(super) mode: PatchApplyHeaderMode,
    pub(super) base_variant: Option<&'a str>,
    pub(super) base_representation: Option<patch_plan::BaseRepresentation>,
}

impl CliApp {
    pub(super) fn resolve_patch_apply_output_header(
        state: &ChainHeaderState,
        output_header_mode: PatchApplyOutputHeaderMode,
        output_header: Option<PatchApplyOutputHeaderMode>,
        is_disc: bool,
    ) -> (bool, bool) {
        // On a headerless final state `--output-header` decides whether the
        // stripped header returns: auto re-adds emulator-required headers
        // (iNES/fwNES/LNX/A78) and NSRT-signed copier headers (real dump
        // metadata, matching RUP's normalization) but drops junk copier
        // headers (SNES/PCE/Game Doctor). Explicit strip removes a
        // still-present header during finalize. Chains re-evaluate after the
        // loop; they always stage, so the staging decision below holds.
        let add_header = state.headerless
            && state
                .stripped_header_match
                .as_ref()
                .is_some_and(|header_match| {
                    let nsrt_metadata = state
                        .stripped_header
                        .as_deref()
                        .is_some_and(header_has_nsrt_metadata);
                    let add = match output_header_mode {
                        PatchApplyOutputHeaderMode::Keep => true,
                        PatchApplyOutputHeaderMode::Strip => false,
                        PatchApplyOutputHeaderMode::Auto => {
                            header_match.header.retained_on_output() || nsrt_metadata
                        }
                    };
                    debug!(
                        header = ?header_match.header,
                        output_header = ?output_header_mode,
                        nsrt_metadata,
                        add_header = add,
                        "output header resolved for stripped input"
                    );
                    add
                });
        let strip_output_header = output_header == Some(PatchApplyOutputHeaderMode::Strip)
            && !state.headerless
            && !is_disc;
        (add_header, strip_output_header)
    }

    /// Decide `--patch-header auto` for the FIRST patch: strip the detected
    /// copier header only when a required input checksum - declared or embedded
    /// in the patch, under whatever algorithm the patch offers - proves the
    /// patch was authored against the headerless bytes
    /// ([`Self::checksum_basis_proof`]). A patch with no checksum to prove it
    /// falls back to structural evidence, record geometry then the ROM-header
    /// tiebreak ([`Self::structural_strip_decision`]). When nothing decides,
    /// a weave whose `rom.checks` matched only the headerless bytes strips the
    /// header; otherwise the input stays as-is. Later chain steps decide per
    /// patch in [`Self::chain_header_transition`].
    pub(super) fn auto_header_strip_decision(
        &self,
        resolved_input: &Path,
        first_resolved_patch: Option<&Path>,
        evidence: AutoHeaderEvidence<'_>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> (bool, Option<String>) {
        let AutoHeaderEvidence {
            expected_input_checksums,
            cached_input_checksums,
            weave_rom_headerless,
        } = evidence;
        let Ok(header_match) = Self::detect_strippable_rom_header(resolved_input) else {
            trace!(
                input = %resolved_input.display(),
                "auto header: no strippable ROM header detected; keeping input as-is"
            );
            return (false, None);
        };
        let header_len = header_match.stripped_bytes().unwrap_or(ROM_HEADER_BYTES);
        match self.checksum_basis_proof(
            resolved_input,
            first_resolved_patch,
            header_len as u64,
            expected_input_checksums,
            cached_input_checksums,
            context,
        ) {
            ChecksumBasisProof::Proved(PatchBasis::Headerless) => {
                debug!(
                    header = ?header_match.header,
                    header_bytes = header_len,
                    "auto header: a required input checksum matches the headerless bytes; stripping header before apply and re-adding it after"
                );
                // Proof, not evidence: no report note.
                return (true, None);
            }
            ChecksumBasisProof::Proved(PatchBasis::Raw) => {
                trace!(
                    input = %resolved_input.display(),
                    "auto header: a required input checksum matches the raw (headered) input; keeping header"
                );
                return (false, None);
            }
            ChecksumBasisProof::Unproven => {
                trace!(
                    input = %resolved_input.display(),
                    "auto header: required checksums prove no basis; keeping header without guessing"
                );
                return (false, None);
            }
            ChecksumBasisProof::NoEvidence => {}
        }
        trace!(
            input = %resolved_input.display(),
            header = ?header_match.header,
            "auto header: strippable header present but no required input checksum; falling back to structural evidence"
        );
        let header = header_match.header;
        if let Some(patch) = first_resolved_patch
            && let Some((strip, note)) = self.structural_strip_decision(
                resolved_input,
                patch,
                header_match,
                context,
                temp_paths,
            )
        {
            return (strip, Some(note));
        }
        // Nothing from the patch decides. On the ROM the weave was recorded
        // from, the patch could only meet these headerless bytes.
        if weave_rom_headerless {
            debug!(
                ?header,
                header_bytes = header_len,
                "auto header: the weave ROM checks match the headerless bytes; stripping header before apply"
            );
            return (
                true,
                Some(
                    "patch header basis taken as headerless (the weave ROM checks match the header-stripped ROM)"
                        .to_string(),
                ),
            );
        }
        trace!(input = %resolved_input.display(), "auto header: no evidence decides; keeping input as-is");
        (false, None)
    }

    /// The ROM leaf path whose extension the output-extension check should
    /// compare against. With an explicit output-header strip the written ROM is
    /// headerless, so its conventional extension is the headerless counterpart
    /// of the source's (SNES `.smc` becomes `.sfc`), matching what
    /// `resolve_header_extension_swap` does for a requested `.smc` output.
    /// Only a requested headerless extension switches the source; a requested
    /// headered extension (`.smc`) keeps it so that swap still renames it.
    /// Anything else keeps the source path unchanged.
    pub(super) fn output_extension_source(
        resolved_input: &Path,
        output: &Path,
        output_header: Option<PatchApplyOutputHeaderMode>,
    ) -> PathBuf {
        if output_header != Some(PatchApplyOutputHeaderMode::Strip) {
            return resolved_input.to_path_buf();
        }
        let Ok(header_match) = Self::detect_strippable_rom_header(resolved_input) else {
            return resolved_input.to_path_buf();
        };
        let headered = header_match.header.headered_extension();
        let headerless = header_match.header.headerless_extension();
        let source_matches_headered = resolved_input
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| {
                headered
                    .strip_prefix('.')
                    .is_some_and(|from| extension.eq_ignore_ascii_case(from))
            });
        let output_matches_headerless = output
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| {
                headerless
                    .strip_prefix('.')
                    .is_some_and(|to| extension.eq_ignore_ascii_case(to))
            });
        if headered == headerless || !source_matches_headered || !output_matches_headerless {
            return resolved_input.to_path_buf();
        }
        resolved_input.with_extension(headerless.trim_start_matches('.'))
    }

    /// Adjust the requested output path when the final header state changes the
    /// ROM's conventional extension (SNES `.smc` vs headerless `.sfc`, LNX `.lnx`
    /// vs `.lyx`, ...). Fires only when the requested extension IS the known
    /// counterpart - unrelated extensions are never touched - and only when a
    /// header was actually in play (a strip somewhere in the chain, or an explicit
    /// output strip, whose header is detected from `detect_source`). Returns the
    /// swapped path plus the report-label note; mirrors the compression step's
    /// extension-adjustment precedent.
    pub(super) fn resolve_header_extension_swap(
        output: &Path,
        state: &ChainHeaderState,
        add_header: bool,
        strip_output_header: bool,
        detect_source: &Path,
    ) -> Option<(PathBuf, String)> {
        let known_header = if state.headerless || state.stripped_header_match.is_some() {
            state
                .stripped_header_match
                .as_ref()
                .map(|header_match| header_match.header)
        } else if strip_output_header {
            Self::detect_strippable_rom_header(detect_source)
                .ok()
                .map(|header_match| header_match.header)
        } else {
            // The header was never touched: leave the requested name alone.
            None
        }?;
        let final_headerless = (state.headerless && !add_header) || strip_output_header;
        let (from_extension, to_extension) = if final_headerless {
            (
                known_header.headered_extension(),
                known_header.headerless_extension(),
            )
        } else {
            (
                known_header.headerless_extension(),
                known_header.headered_extension(),
            )
        };
        if from_extension == to_extension {
            return None;
        }
        let output_matches_from = output
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| {
                from_extension
                    .strip_prefix('.')
                    .is_some_and(|from| extension.eq_ignore_ascii_case(from))
            });
        if !output_matches_from {
            return None;
        }
        let swapped_output = output.with_extension(to_extension.trim_start_matches('.'));
        debug!(
            header = ?known_header,
            final_headerless,
            from = from_extension,
            to = to_extension,
            output = %swapped_output.display(),
            "adjusting output extension to match final header state"
        );
        Some((
            swapped_output,
            format!(
                "output extension adjusted ({from_extension} -> {to_extension}) to match {} output",
                if final_headerless {
                    "headerless"
                } else {
                    "headered"
                }
            ),
        ))
    }

    /// Hash a reader's remaining bytes as the engine-formatted lowercase CRC32.
    pub(crate) fn crc32_of_reader(
        reader: &mut impl Read,
        context: &OperationContext,
    ) -> Result<Option<String>> {
        let values = checksum_reader_values_with_progress(
            reader,
            &["crc32".to_string()],
            context,
            &mut |_| {},
        )?;
        Ok(values.values.get("crc32").cloned())
    }

    /// Transition the on-disk header state between chain steps so patch `mode`'s
    /// step applies against the bytes it was authored for. Explicit keep/strip
    /// force a compatible state; auto first honors a base representation proven
    /// by the shared planner, then falls back to this patch's embedded source
    /// CRC32. With no evidence, the current state carries over untouched.
    pub(super) fn chain_header_transition(
        &self,
        plan: ChainHeaderTransitionPlan<'_>,
        resolved_patch: &Path,
        current_input: &mut PathBuf,
        state: &mut ChainHeaderState,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<()> {
        context.cancel().check()?;
        let ChainHeaderTransitionPlan {
            mode,
            base_variant,
            base_representation,
        } = plan;
        let planned_headerless = base_representation.and_then(|value| value.headerless);
        let requested_headerless = match mode {
            PatchApplyHeaderMode::Keep => Some(false),
            PatchApplyHeaderMode::Strip => Some(true),
            PatchApplyHeaderMode::Auto => None,
        };
        if let (Some(planned), Some(requested)) = (planned_headerless, requested_headerless)
            && planned != requested
        {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("patch.base.header_mode_mismatch")
                    .with_message(
                        "patch header mode conflicts with the base ROM representation selected by checksum planning",
                    )
                    .with_field("patch", resolved_patch.display().to_string())
                    .with_field("base_variant", base_variant.unwrap_or_default().to_string())
                    .with_field(
                        "patch_header",
                        match mode {
                            PatchApplyHeaderMode::Keep => "keep",
                            PatchApplyHeaderMode::Strip => "strip",
                            PatchApplyHeaderMode::Auto => "auto",
                        },
                    ),
            ));
        }
        let desired_headerless = match (mode, planned_headerless) {
            (PatchApplyHeaderMode::Auto, Some(planned)) => {
                debug!(
                    base_variant = base_variant.unwrap_or_default(),
                    headerless = planned,
                    "chain header: enforcing the planner-selected base representation"
                );
                planned
            }
            (PatchApplyHeaderMode::Keep, _) => false,
            (PatchApplyHeaderMode::Strip, _) => true,
            (PatchApplyHeaderMode::Auto, None) => {
                let Some(required_crc32) =
                    self.embedded_patch_source_crc32(resolved_patch, context)
                else {
                    trace!(
                        patch = %resolved_patch.display(),
                        headerless = state.headerless,
                        "chain header: patch embeds no source checksum; header state carries over"
                    );
                    return Ok(());
                };
                let current_crc32 = {
                    let mut reader = BufReader::new(File::open(&*current_input)?);
                    Self::crc32_of_reader(&mut reader, context)?
                };
                if current_crc32
                    .as_deref()
                    .is_some_and(|crc| crc.eq_ignore_ascii_case(&required_crc32))
                {
                    trace!(
                        required_crc32 = %required_crc32,
                        headerless = state.headerless,
                        "chain header: patch targets the current bytes; header state carries over"
                    );
                    return Ok(());
                }
                if !state.headerless {
                    let Ok(header_match) = Self::detect_strippable_rom_header(current_input) else {
                        trace!(
                            required_crc32 = %required_crc32,
                            "chain header: checksum mismatch but no strippable header on the current bytes; leaving state for strict validation"
                        );
                        return Ok(());
                    };
                    let header_len = header_match.stripped_bytes().unwrap_or(ROM_HEADER_BYTES);
                    let headerless_crc32 = {
                        let mut reader = BufReader::new(File::open(&*current_input)?);
                        reader.seek(SeekFrom::Start(header_len as u64))?;
                        Self::crc32_of_reader(&mut reader, context)?
                    };
                    if !headerless_crc32
                        .as_deref()
                        .is_some_and(|crc| crc.eq_ignore_ascii_case(&required_crc32))
                    {
                        trace!(
                            required_crc32 = %required_crc32,
                            "chain header: checksum matches neither the current nor the headerless bytes; leaving state for strict validation"
                        );
                        return Ok(());
                    }
                    debug!(
                        header = ?header_match.header,
                        required_crc32 = %required_crc32,
                        "chain header: patch targets the headerless bytes; stripping between steps"
                    );
                    true
                } else if let Some(header_bytes) = state.stripped_header.as_deref() {
                    let headered_crc32 = {
                        let file = BufReader::new(File::open(&*current_input)?);
                        let mut reader = header_bytes.chain(file);
                        Self::crc32_of_reader(&mut reader, context)?
                    };
                    if !headered_crc32
                        .as_deref()
                        .is_some_and(|crc| crc.eq_ignore_ascii_case(&required_crc32))
                    {
                        trace!(
                            required_crc32 = %required_crc32,
                            "chain header: checksum matches neither the headerless nor the re-headered bytes; leaving state for strict validation"
                        );
                        return Ok(());
                    }
                    debug!(
                        required_crc32 = %required_crc32,
                        "chain header: patch targets the re-headered bytes; restoring the stripped header between steps"
                    );
                    false
                } else {
                    return Ok(());
                }
            }
        };
        if desired_headerless == state.headerless {
            return Ok(());
        }
        if desired_headerless {
            let stripped_path = context
                .temp_paths()
                .next_path("patch-apply-chain-noheader", Some("bin"));
            temp_paths.push(stripped_path.clone());
            let result = Self::strip_header_to_temp(current_input, &stripped_path)?;
            debug!(
                header = ?result.matched_header,
                "chain header: stripped header before this patch"
            );
            state.stripped_header = Some(result.header_bytes);
            if state.stripped_header_match.is_none() {
                state.stripped_header_match = result.matched_header;
            }
            state.headerless = true;
            *current_input = stripped_path;
        } else {
            let Some(header_bytes) = state.stripped_header.clone() else {
                // Keep on a chain that never stripped: nothing to restore.
                return Ok(());
            };
            let restored_path = context
                .temp_paths()
                .next_path("patch-apply-chain-rehead", Some("bin"));
            temp_paths.push(restored_path.clone());
            Self::copy_with_optional_header(current_input, &restored_path, Some(&header_bytes))?;
            debug!("chain header: restored the stripped header before this patch");
            state.headerless = false;
            *current_input = restored_path;
        }
        Ok(())
    }
}
