//! Input preparation for `patch apply`. Parses options, prepares the chain's ROM and
//! disc inputs, and resolves the first step's input.

use super::*;

pub(super) struct PatchApplyPrepareChainInputs<'a> {
    pub(super) resolved_patches: &'a [ResolvedPatch],
    pub(super) resolved_input: &'a Path,
    pub(super) is_disc: bool,
    pub(super) has_codes: bool,
    pub(super) patch_header: &'a [PatchApplyHeaderMode],
    pub(super) auto_evidence_available: bool,
    pub(super) n64_byte_order: &'a [PatchN64ByteOrderMode],
    pub(super) expected_input_checksums: &'a BTreeMap<String, String>,
    pub(super) cached_input_checksums: &'a BTreeMap<String, String>,
    pub(super) expected_input_size: Option<u64>,
    pub(super) repair_checksum: bool,
    /// The transformed ROM form the weave `rom.checks` matched; it settles
    /// the header and N64 decision only when the patch gives no clue.
    pub(super) weave_rom_form: Option<patch_plan::BaseRepresentation>,
    pub(super) context: &'a OperationContext,
    pub(super) temp_paths: &'a mut Vec<PathBuf>,
}

pub(super) struct PatchApplyPreparedChain {
    pub(super) chain_header_modes: Vec<PatchApplyHeaderMode>,
    pub(super) chain_n64_modes: Vec<PatchN64ByteOrderMode>,
    pub(super) checksum_verification_labels: Vec<String>,
    pub(super) guess_notes: Vec<String>,
    pub(super) apply_input: PathBuf,
    pub(super) header_state: ChainHeaderState,
    pub(super) n64_order: Option<N64ByteOrderTransform>,
}

pub(super) struct PatchApplyDiscInputs<'a> {
    pub(super) input: &'a Path,
    pub(super) target: Option<&'a str>,
    pub(super) patches: &'a [PathBuf],
    pub(super) ignore_checksum_validation: bool,
    pub(super) any_explicit_strip: bool,
    pub(super) output_header: Option<PatchApplyOutputHeaderMode>,
    pub(super) repair_checksum: bool,
    pub(super) any_explicit_n64_transform: bool,
    pub(super) has_expected_output_checksums: bool,
    pub(super) context: &'a OperationContext,
}

/// Parsed-and-validated patch-apply inputs: the compression options and the
/// three checksum maps (cache, expected-input, expected-output).
pub(super) struct ParsedPatchApplyInputs {
    pub(super) compression_options: PatchApplyCompressionOptions,
    pub(super) cached_input_checksums: BTreeMap<String, String>,
    pub(super) expected_input_checksums: BTreeMap<String, String>,
    pub(super) expected_output_checksums: BTreeMap<String, String>,
}

/// The patch-apply input after the optional pre-apply compatibility transforms
/// (header strip, N64 byte-order rewrite, N64 normalize-for-repair), plus the
/// state needed to reverse/finalize them on the output.
pub(super) struct PreparedApplyInput {
    pub(super) apply_input: PathBuf,
    pub(super) stripped_header: Option<Vec<u8>>,
    stripped_header_match: Option<KnownRomHeaderMatch>,
    pub(super) n64_order: Option<N64ByteOrderTransform>,
    /// Set when the byte order came from structural evidence rather than
    /// checksum proof. Always reported.
    pub(super) n64_order_note: Option<String>,
}

pub(super) struct PreparePatchApplyInputInputs<'a> {
    pub(super) resolved_input: &'a Path,
    pub(super) strip_header: bool,
    pub(super) n64_byte_order: PatchN64ByteOrderMode,
    pub(super) inference: N64AutoInference,
    pub(super) first_patch: Option<&'a Path>,
    pub(super) expected_input_checksums: &'a BTreeMap<String, String>,
    pub(super) weave_rom_n64_order: Option<N64ByteOrder>,
    pub(super) repair_checksum: bool,
    pub(super) context: &'a OperationContext,
    pub(super) temp_paths: &'a mut Vec<PathBuf>,
}

impl CliApp {
    pub(super) fn prepare_patch_apply_chain(
        &self,
        inputs: PatchApplyPrepareChainInputs<'_>,
    ) -> std::result::Result<PatchApplyPreparedChain, Box<OperationReport>> {
        let PatchApplyPrepareChainInputs {
            resolved_patches,
            resolved_input,
            is_disc,
            has_codes,
            patch_header,
            auto_evidence_available,
            n64_byte_order,
            expected_input_checksums,
            cached_input_checksums,
            expected_input_size,
            repair_checksum,
            weave_rom_form,
            context,
            temp_paths,
        } = inputs;
        let chain_header_modes = if is_disc || has_codes {
            vec![PatchApplyHeaderMode::Keep; resolved_patches.len()]
        } else {
            (0..resolved_patches.len())
                .map(|index| {
                    let mode = patch_header
                        .get(index)
                        .or_else(|| patch_header.last())
                        .copied()
                        .unwrap_or_default();
                    if mode == PatchApplyHeaderMode::Auto && !auto_evidence_available {
                        PatchApplyHeaderMode::Keep
                    } else {
                        mode
                    }
                })
                .collect()
        };
        let chain_n64_modes = (0..resolved_patches.len())
            .map(|index| {
                n64_byte_order
                    .get(index)
                    .or_else(|| n64_byte_order.last())
                    .copied()
                    .unwrap_or_default()
            })
            .collect::<Vec<_>>();
        let first_patch = resolved_patches
            .first()
            .map(|patch| patch.resolved.as_path());
        // Any declared input checksum or embedded source check, of any
        // algorithm, is the patch's own layout evidence and outranks the form
        // the weave ROM checks matched.
        let weave_rom_form = weave_rom_form.filter(|form| {
            let own_evidence = !expected_input_checksums.is_empty()
                || self
                    .embedded_input_states(first_patch, context)
                    .iter()
                    .any(patch_plan::PlanState::has_checksum_evidence);
            if own_evidence {
                debug!(
                    ?form,
                    "weave ROM form ignored: the first patch carries its own input checks"
                );
            }
            !own_evidence
        });
        let (strip_header, inferred_basis_note) =
            match chain_header_modes.first().copied().unwrap_or_default() {
                PatchApplyHeaderMode::Strip => (true, None),
                PatchApplyHeaderMode::Keep => (false, None),
                PatchApplyHeaderMode::Auto => self.auto_header_strip_decision(
                    resolved_input,
                    first_patch,
                    AutoHeaderEvidence {
                        expected_input_checksums,
                        cached_input_checksums,
                        weave_rom_headerless: weave_rom_form
                            .is_some_and(|form| form.headerless == Some(true)),
                    },
                    context,
                    temp_paths,
                ),
            };
        let PreparedApplyInput {
            apply_input,
            stripped_header,
            stripped_header_match,
            n64_order,
            n64_order_note,
        } = self
            .prepare_patch_apply_input(PreparePatchApplyInputInputs {
                resolved_input,
                strip_header,
                n64_byte_order: chain_n64_modes.first().copied().unwrap_or_default(),
                inference: if auto_evidence_available {
                    N64AutoInference::Structural
                } else {
                    N64AutoInference::ChecksumOnly
                },
                first_patch,
                expected_input_checksums,
                weave_rom_n64_order: weave_rom_form.and_then(|form| form.n64_byte_order),
                repair_checksum,
                context,
                temp_paths,
            })
            .map_err(|error| {
                Box::new(OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "compat",
                    error,
                    context.single_thread_execution(),
                ))
            })?;

        // An inferred header basis or byte order changes output bytes on
        // evidence rather than proof, so both are always reported.
        let mut checksum_verification_labels = Vec::from_iter(inferred_basis_note.clone());
        let n64_guess_note = n64_order_note
            .as_ref()
            .filter(|note| !note.starts_with("warning="))
            .cloned();
        checksum_verification_labels.extend(n64_order_note);
        if let Some(expected_size) = expected_input_size {
            let label = Self::validate_patch_size(&apply_input, "input", Some(expected_size), None)
                .map_err(|error| {
                    Box::new(OperationReport::failed_with_error(
                        OperationFamily::Patch,
                        None,
                        "validate",
                        error,
                        context.single_thread_execution(),
                    ))
                })?;
            checksum_verification_labels.push(label);
        }
        if !expected_input_checksums.is_empty() {
            self.emit_running(
                OperationLabel {
                    command: "patch-apply",
                    family: OperationFamily::Patch,
                    format: None,
                },
                "validate",
                format!(
                    "validating {} requested input checksum(s)",
                    expected_input_checksums.len()
                ),
                None,
                context.single_thread_execution(),
            );
            let transformed_checksum_hints = BTreeMap::new();
            let effective_checksum_hints = if apply_input == resolved_input {
                cached_input_checksums
            } else {
                &transformed_checksum_hints
            };
            let label = Self::validate_patch_apply_expected_checksums(
                &apply_input,
                expected_input_checksums,
                effective_checksum_hints,
                "input",
                context,
            )
            .map_err(|error| {
                Box::new(OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "validate",
                    error,
                    context.single_thread_execution(),
                ))
            })?;
            // The values just verified equal the input's real checksums, so
            // base planning can reuse them instead of hashing the input again.
            trace!(
                input = %apply_input.display(),
                algorithms = ?expected_input_checksums.keys().collect::<Vec<_>>(),
                "seeding verified input checksums"
            );
            context.seed_checksums(&apply_input, expected_input_checksums);
            checksum_verification_labels.push(label);
        }

        let header_state = ChainHeaderState {
            headerless: stripped_header_match.is_some(),
            stripped_header,
            stripped_header_match,
        };
        Ok(PatchApplyPreparedChain {
            chain_header_modes,
            chain_n64_modes,
            checksum_verification_labels,
            guess_notes: inferred_basis_note
                .into_iter()
                .chain(n64_guess_note)
                .collect(),
            apply_input,
            header_state,
            n64_order,
        })
    }

    pub(super) fn resolve_patch_apply_disc(
        &self,
        inputs: PatchApplyDiscInputs<'_>,
    ) -> std::result::Result<Option<DiscContext>, Box<OperationReport>> {
        let patch_source_crc32 = if inputs.ignore_checksum_validation {
            None
        } else {
            inputs
                .patches
                .first()
                .and_then(|patch| self.patch_source_crc32_for_auto_target(patch, inputs.context))
        };
        let disc = self
            .build_disc_context(
                inputs.input,
                inputs.target,
                patch_source_crc32.as_deref(),
                inputs.context,
            )
            .map_err(|error| {
                Box::new(OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    None,
                    "prepare",
                    error,
                    inputs.context.single_thread_execution(),
                ))
            })?;
        if disc.is_none() && inputs.target.is_some() {
            return Err(Box::new(OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "--target requires a disc-sheet (.cue/.gdi) input",
                inputs.context.single_thread_execution(),
            )));
        }
        if disc.is_some()
            && (inputs.any_explicit_strip
                || inputs.output_header.is_some()
                || inputs.repair_checksum
                || inputs.any_explicit_n64_transform)
        {
            let report = OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "disc patch apply (.cue/.gdi input) cannot be combined with --patch-header strip, --output-header, --repair-checksum, or --n64-byte-order",
                inputs.context.single_thread_execution(),
            );
            return Err(Box::new(
                report.with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            ));
        }
        // A disc reassembles into multiple track files (or a CHD), not a single
        // checksummable artifact, so --expect-out could never reflect the
        // patched disc; reject rather than fail validate misleadingly.
        if disc.is_some() && inputs.has_expected_output_checksums {
            let report = OperationReport::failed(
                OperationFamily::Patch,
                None,
                "validate",
                "disc patch apply (.cue/.gdi input) cannot be combined with --expect-out; the reassembled disc is emitted as multiple track files (or a CHD), not a single checksummable output",
                inputs.context.single_thread_execution(),
            );
            return Err(Box::new(
                report.with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            ));
        }
        Ok(disc)
    }

    /// Parse the compression options and the three checksum maps. Parse errors
    /// surface as [`RomWeaverError`]; the caller wraps them into a
    /// `validate`-stage report. Consumes the owned compress-* args (no later
    /// use).
    pub(super) fn parse_patch_apply_inputs(
        assume_in: &[String],
        expect_in: &[String],
        expect_out: &[String],
        no_compress: bool,
        compress_format: Option<String>,
        compress_codec: Vec<String>,
        compress_level: Option<CompressionLevelProfile>,
    ) -> Result<ParsedPatchApplyInputs> {
        let compression_options = Self::parse_patch_apply_compression_options(
            no_compress,
            compress_format,
            compress_codec,
            compress_level,
        )?;
        // Patch apply has no input-size preflight, so `--expect-in`/`--assume-in`
        // are checksum-only here (`--expect-in size=N` size gating lives on
        // `patch validate`); `--expect-out` is checksum-only everywhere.
        let cached_input_checksums =
            parse_expect_tokens(assume_in, "--assume-in", false)?.checksums;
        let expected_input_checksums =
            parse_expect_tokens(expect_in, "--expect-in", false)?.checksums;
        let expected_output_checksums =
            parse_expect_tokens(expect_out, "--expect-out", false)?.checksums;
        Ok(ParsedPatchApplyInputs {
            compression_options,
            cached_input_checksums,
            expected_input_checksums,
            expected_output_checksums,
        })
    }

    /// Apply the optional pre-apply compatibility transforms to `resolved_input`
    /// (strip ROM header, rewrite N64 byte order, normalize N64 to big-endian
    /// for checksum repair), pushing any temp files into `temp_paths`. Returns
    /// the prepared input plus the state needed to finalize the output; failures
    /// surface as [`RomWeaverError`] for the caller to wrap into a `compat`
    /// report.
    pub(super) fn prepare_patch_apply_input(
        &self,
        inputs: PreparePatchApplyInputInputs<'_>,
    ) -> Result<PreparedApplyInput> {
        let PreparePatchApplyInputInputs {
            resolved_input,
            strip_header,
            n64_byte_order,
            inference,
            first_patch,
            expected_input_checksums,
            weave_rom_n64_order,
            repair_checksum,
            context,
            temp_paths,
        } = inputs;
        let mut stripped_header = None;
        let mut stripped_header_match = None;
        let mut n64_order = None;
        let apply_input = if strip_header {
            self.emit_running(
                OperationLabel {
                    command: "patch-apply",
                    family: OperationFamily::Patch,
                    format: None,
                },
                "prepare",
                "stripping ROM header before patch apply",
                None,
                None,
            );
            let stripped_path = context
                .temp_paths()
                .next_path("patch-apply-input-noheader", Some("bin"));
            let result = Self::strip_header_to_temp(resolved_input, &stripped_path)?;
            stripped_header = Some(result.header_bytes);
            stripped_header_match = result.matched_header;
            temp_paths.push(stripped_path.clone());
            stripped_path
        } else {
            resolved_input.to_path_buf()
        };
        let resolved_n64 = self.resolve_patch_n64_target(
            N64TargetRequest {
                input: &apply_input,
                patch: first_patch,
                expected_input_checksums,
                weave_rom_order: weave_rom_n64_order,
                mode: n64_byte_order,
                inference,
            },
            context,
            temp_paths,
        )?;
        let mut n64_order_note = None;
        let apply_input = match resolved_n64 {
            Some(N64TargetResolution {
                source: source_order,
                target: target_order,
                inferred_note,
            }) => {
                n64_order_note = inferred_note;
                n64_order = Some(N64ByteOrderTransform {
                    from: target_order,
                    to: source_order,
                });
                if source_order == target_order {
                    apply_input
                } else {
                    self.emit_running(
                        OperationLabel {
                            command: "patch-apply",
                            family: OperationFamily::Patch,
                            format: None,
                        },
                        "compat",
                        format!("transforming N64 input byte order to {}", target_order.id()),
                        None,
                        context.single_thread_execution(),
                    );
                    let transformed_path = context
                        .temp_paths()
                        .next_path("patch-apply-input-n64-byte-order", Some("bin"));
                    Self::rewrite_n64_byte_order(
                        &apply_input,
                        &transformed_path,
                        source_order,
                        target_order,
                    )?;
                    temp_paths.push(transformed_path.clone());
                    transformed_path
                }
            }
            None => apply_input,
        };
        let apply_input = if repair_checksum {
            let normalized_path = context
                .temp_paths()
                .next_path("patch-apply-input-z64", Some("bin"));
            match Self::normalize_n64_to_big_endian_to_temp(&apply_input, &normalized_path) {
                Ok(Some(order)) => {
                    self.emit_running(
                        OperationLabel {
                            command: "patch-apply",
                            family: OperationFamily::Patch,
                            format: None,
                        },
                        "compat",
                        "normalizing N64 byte order for header repair",
                        None,
                        context.single_thread_execution(),
                    );
                    if n64_order.is_none() {
                        n64_order = Some(N64ByteOrderTransform {
                            from: N64ByteOrder::BigEndian,
                            to: order,
                        });
                    } else if let Some(transform) = n64_order.as_mut() {
                        transform.from = N64ByteOrder::BigEndian;
                    }
                    temp_paths.push(normalized_path.clone());
                    normalized_path
                }
                Ok(None) => apply_input,
                Err(error) => return Err(error),
            }
        } else {
            apply_input
        };
        Ok(PreparedApplyInput {
            apply_input,
            stripped_header,
            stripped_header_match,
            n64_order,
            n64_order_note,
        })
    }
}
