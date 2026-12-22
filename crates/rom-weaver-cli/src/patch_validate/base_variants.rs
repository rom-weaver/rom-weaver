use super::*;

impl CliApp {
    /// Build the planner record shared by plan-mode validation and apply-time
    /// basis resolution. Plan validation adds every filename declaration before
    /// calling; apply deliberately does not, because only the first patch name
    /// is part of apply's long-standing hard input gate.
    pub(crate) fn build_plan_patch_input(
        patch_path: &Path,
        resolved_patch_path: &Path,
        handler: Option<&dyn rom_weaver_core::PatchHandler>,
        declared_basis: Option<PatchInputBasis>,
        declared_input: patch_plan::PlanState,
        declared_output: patch_plan::PlanState,
        context: &OperationContext,
    ) -> patch_plan::PlanPatchInput {
        let embedded = handler
            .and_then(|handler| handler.describe_metadata(resolved_patch_path, context).ok())
            .map(|report| patch_plan::parse_endpoint_variants(report.details.as_ref()))
            .unwrap_or_default();
        patch_plan::PlanPatchInput {
            name: patch_path.to_string_lossy().to_string(),
            format: handler.map(|handler| handler.descriptor().name.to_string()),
            declared_basis,
            declared_input,
            declared_input_infers_base: true,
            declared_output,
            embedded,
            base_executions: Vec::new(),
        }
    }

    /// Resolve handler-normalized base endpoints against both the exact bytes
    /// the chain consumes and the original resolved representation. Compat
    /// transforms can make either path the only one a format recognizes.
    pub(crate) fn resolve_base_endpoint_selections(
        handler: &dyn rom_weaver_core::PatchHandler,
        patch_path: &Path,
        base_inputs: &[(&Path, &str, patch_plan::BaseRepresentation)],
        context: &OperationContext,
    ) -> Result<Vec<patch_plan::BaseEndpointMatch>> {
        let mut matches = Vec::new();
        let mut first_error = None;
        for &(input, variant, representation) in base_inputs {
            match handler.resolve_endpoint_selections(patch_path, input, context) {
                Ok(found) => {
                    for selection in found {
                        if !matches
                            .iter()
                            .any(|matched: &patch_plan::BaseEndpointMatch| {
                                matched.selection == selection
                            })
                        {
                            matches.push(patch_plan::BaseEndpointMatch {
                                selection,
                                variant: variant.to_string(),
                                representation,
                            });
                        }
                    }
                }
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) => {
                    debug!(
                        %error,
                        input = %input.display(),
                        "handler-normalized endpoint resolution failed for base representation"
                    );
                    first_error.get_or_insert(error);
                }
            }
        }
        if matches.is_empty()
            && let Some(error) = first_error
        {
            return Err(error);
        }
        Ok(matches)
    }

    /// Compute all base representations used by strict plan validation.
    pub(crate) fn plan_base_variants(
        &self,
        validate_input: &Path,
        plan_inputs: &[patch_plan::PlanPatchInput],
        context: &OperationContext,
    ) -> Result<Vec<patch_plan::BaseVariant>> {
        let mut algorithms: Vec<String> = Vec::new();
        for input in plan_inputs {
            let mut collect = |state: &patch_plan::PlanState| {
                for algorithm in state.checksums.keys() {
                    if !algorithms.iter().any(|existing| existing == algorithm) {
                        algorithms.push(algorithm.clone());
                    }
                }
            };
            collect(&input.declared_input);
            for variant in &input.embedded {
                collect(&variant.input);
            }
        }

        let representation = Self::base_representation(validate_input, None, None)?;
        Self::base_variants_for_algorithms(
            validate_input,
            &algorithms,
            context,
            false,
            "",
            representation,
        )
    }

    /// Apply only needs extra whole-base hashes for a declared base check or
    /// when an automatic later step has embedded endpoint evidence that can
    /// distinguish base from previous. Inference-only hashing is best-effort;
    /// an explicit declared base state remains a strict validation request.
    pub(crate) fn plan_apply_base_variants(
        original_input: &Path,
        original_representation: patch_plan::BaseRepresentation,
        prepared_input: &Path,
        prepared_representation: patch_plan::BaseRepresentation,
        plan_inputs: &[patch_plan::PlanPatchInput],
        first_step_reads_base: bool,
        context: &OperationContext,
    ) -> Result<Vec<patch_plan::BaseVariant>> {
        let mut algorithms = Vec::new();
        let mut has_required_base_state = false;
        for (index, input) in plan_inputs.iter().enumerate() {
            let declared_base = input.declared_basis == Some(PatchInputBasis::Base);
            // A first step that reads the base needs hashed variants only for
            // a declared base check: without them a pinned size alone decides
            // the verdict and can conflict with the headerless variant. Its
            // embedded endpoints are matched by the handler-normalized
            // endpoint selection instead. A first step reading another source
            // is verified against that source at run time.
            if (index == 0 && !(declared_base && first_step_reads_base))
                || input.declared_basis == Some(PatchInputBasis::Previous)
            {
                continue;
            }
            for algorithm in input.declared_input.checksums.keys() {
                if !algorithms.iter().any(|existing| existing == algorithm) {
                    algorithms.push(algorithm.clone());
                }
            }
            if declared_base {
                has_required_base_state |= !input.declared_input.is_empty();
            }
            if index == 0 {
                continue;
            }
            for variant in &input.embedded {
                for algorithm in variant.input.checksums.keys() {
                    if !algorithms.iter().any(|existing| existing == algorithm) {
                        algorithms.push(algorithm.clone());
                    }
                }
            }
        }
        debug!(
            ?algorithms,
            has_required_base_state, first_step_reads_base, "planning apply base variants"
        );
        let build_variants = || -> Result<Vec<patch_plan::BaseVariant>> {
            let mut variants = Self::base_variants_for_algorithms(
                original_input,
                &algorithms,
                context,
                !has_required_base_state,
                "",
                original_representation,
            )?;
            if prepared_input != original_input {
                for variant in Self::base_variants_for_algorithms(
                    prepared_input,
                    &algorithms,
                    context,
                    !has_required_base_state,
                    "prepared-",
                    prepared_representation,
                )? {
                    if !variants
                        .iter()
                        .any(|existing| existing.state == variant.state)
                    {
                        variants.push(variant);
                    }
                }
            }
            Ok(variants)
        };
        match build_variants() {
            Ok(variants) => Ok(variants),
            Err(RomWeaverError::Cancelled) => Err(RomWeaverError::Cancelled),
            Err(error) if !has_required_base_state => {
                debug!(%error, "base inference unavailable; preserving normal patch execution");
                Ok(vec![patch_plan::BaseVariant {
                    name: "raw".to_string(),
                    state: patch_plan::PlanState::default(),
                    representation: original_representation,
                }])
            }
            Err(error) => Err(error),
        }
    }

    pub(crate) fn base_variants_for_algorithms(
        input: &Path,
        algorithms: &[String],
        context: &OperationContext,
        best_effort: bool,
        name_prefix: &str,
        raw_representation: patch_plan::BaseRepresentation,
    ) -> Result<Vec<patch_plan::BaseVariant>> {
        let input_size = match fs::metadata(input) {
            Ok(metadata) => Some(metadata.len()),
            Err(error) if best_effort => {
                debug!(%error, input = %input.display(), "base size unavailable for inference");
                None
            }
            Err(error) => return Err(error.into()),
        };

        if let Some(input_size) = input_size
            && !algorithms.is_empty()
            && input_size.is_multiple_of(4)
            && raw_representation.n64_byte_order.is_some()
        {
            let n64_variants = (|| {
                trace!(?algorithms, "computing N64 base byte-order checksums");
                let variants =
                    Self::hash_n64_byte_order_rows(input, algorithms, input_size, context)?
                        .into_iter()
                        .map(|(order, row)| {
                            let name = if raw_representation.n64_byte_order == Some(order) {
                                format!("{name_prefix}raw")
                            } else {
                                format!("{name_prefix}n64-{}", order.id())
                            };
                            patch_plan::BaseVariant {
                                name,
                                state: patch_plan::PlanState {
                                    checksums: row.checksums,
                                    size: Some(input_size),
                                },
                                representation: patch_plan::BaseRepresentation {
                                    n64_byte_order: Some(order),
                                    ..raw_representation
                                },
                            }
                        })
                        .collect::<Vec<_>>();
                Ok::<_, RomWeaverError>(variants)
            })();
            match n64_variants {
                Ok(variants) if variants.len() == 3 => return Ok(variants),
                Ok(_) => {}
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) if best_effort => {
                    debug!(%error, input = %input.display(), "N64 base variants unavailable for inference");
                }
                Err(error) => return Err(error),
            }
        }

        let mut raw = patch_plan::PlanState {
            checksums: BTreeMap::new(),
            size: input_size,
        };
        let mut missing = Vec::new();
        for algorithm in algorithms {
            if let Some(value) = context.seeded_checksum(input, algorithm) {
                raw.checksums
                    .insert(algorithm.clone(), value.to_ascii_lowercase());
            } else {
                missing.push(algorithm.as_str());
            }
        }
        if !missing.is_empty() {
            trace!(algorithms = ?missing, "computing base checksums for verification plan");
            match checksum_file_values(input, &missing, context) {
                Ok(computed) => raw.checksums.extend(computed),
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) if best_effort => {
                    debug!(%error, input = %input.display(), "base checksums unavailable for inference");
                }
                Err(error) => return Err(error),
            }
        }
        let mut variants = vec![patch_plan::BaseVariant {
            name: format!("{name_prefix}raw"),
            state: raw,
            representation: raw_representation,
        }];

        if let Ok(header_match) = Self::detect_strippable_rom_header(input)
            && let Some(stripped) = header_match.stripped_bytes()
        {
            let stripped = stripped as u64;
            let headerless = if algorithms.is_empty() {
                Ok(patch_plan::BaseVariant {
                    name: format!("{name_prefix}headerless"),
                    state: patch_plan::PlanState {
                        checksums: BTreeMap::new(),
                        size: input_size.map(|size| size.saturating_sub(stripped)),
                    },
                    representation: patch_plan::BaseRepresentation {
                        headerless: Some(true),
                        ..raw_representation
                    },
                })
            } else {
                (|| {
                    let mut reader = BufReader::new(File::open(input)?);
                    reader.seek(SeekFrom::Start(stripped))?;
                    let values = checksum_reader_values_with_progress(
                        &mut reader,
                        algorithms,
                        context,
                        &mut |_| {},
                    )?;
                    Ok::<_, RomWeaverError>(patch_plan::BaseVariant {
                        name: format!("{name_prefix}headerless"),
                        state: patch_plan::PlanState {
                            checksums: values.values,
                            size: input_size.map(|size| size.saturating_sub(stripped)),
                        },
                        representation: patch_plan::BaseRepresentation {
                            headerless: Some(true),
                            ..raw_representation
                        },
                    })
                })()
            };
            match headerless {
                Ok(variant) => variants.push(variant),
                Err(RomWeaverError::Cancelled) => return Err(RomWeaverError::Cancelled),
                Err(error) if best_effort => {
                    debug!(%error, input = %input.display(), "headerless base checksums unavailable for inference");
                }
                Err(error) => return Err(error),
            }
        }
        Ok(variants)
    }

    pub(crate) fn base_representation(
        input: &Path,
        headerless: Option<bool>,
        n64_byte_order: Option<N64ByteOrder>,
    ) -> Result<patch_plan::BaseRepresentation> {
        let headerless = headerless.or_else(|| {
            Self::detect_strippable_rom_header(input)
                .ok()
                .map(|_| false)
        });
        let n64_byte_order = match n64_byte_order {
            Some(order) => Some(order),
            None => Self::detect_n64_byte_order_path(input)?,
        };
        Ok(patch_plan::BaseRepresentation {
            headerless,
            n64_byte_order,
        })
    }
}
