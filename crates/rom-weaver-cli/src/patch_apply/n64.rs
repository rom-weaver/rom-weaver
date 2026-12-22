//! Nintendo 64 byte-order resolution and transitions for `patch apply`.

use super::*;

pub(crate) struct ChainN64TransitionPlan<'a> {
    pub(crate) mode: PatchN64ByteOrderMode,
    pub(crate) base_variant: Option<&'a str>,
    pub(crate) base_representation: Option<patch_plan::BaseRepresentation>,
}

/// What `--n64-byte-order auto` may act on for one step.
///
/// Only the first patch has a channel to report an inferred order in the
/// operation label, and cheat codes or an explicit byte-order transform pin
/// offsets to the bytes the user passed in. Everything else stays on checksum
/// proof.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum N64AutoInference {
    /// Checksum proof, then structural evidence.
    Structural,
    /// Checksum proof only.
    ChecksumOnly,
}

/// What to resolve an N64 byte-order target from.
pub(crate) struct N64TargetRequest<'a> {
    pub(crate) input: &'a Path,
    pub(crate) patch: Option<&'a Path>,
    pub(crate) expected_input_checksums: &'a BTreeMap<String, String>,
    /// The order of the form the weave `rom.checks` matched, used only when
    /// neither a checksum nor the patch's record structure settles the order.
    pub(crate) weave_rom_order: Option<N64ByteOrder>,
    pub(crate) mode: PatchN64ByteOrderMode,
    pub(crate) inference: N64AutoInference,
}

/// What the checksumless half of `--n64-byte-order auto` weighs.
struct N64Inference<'a> {
    input: &'a Path,
    patch: Option<&'a Path>,
    source: N64ByteOrder,
    inference: N64AutoInference,
    /// The order of the form the weave `rom.checks` matched; used only when
    /// the patch's record structure decides nothing.
    weave_rom_order: Option<N64ByteOrder>,
}

/// The order the input is in, the order the patch needs, and how that was
/// settled.
pub(crate) struct N64TargetResolution {
    pub(crate) source: N64ByteOrder,
    pub(crate) target: N64ByteOrder,
    /// Set only when the target came from structural evidence rather than
    /// checksum proof, for the operation label.
    pub(crate) inferred_note: Option<String>,
}

impl CliApp {
    /// Resolve the N64 order a patch should see. Auto acts on checksum proof
    /// first; a patch with no source checksum falls back to structural evidence
    /// ([`Self::structural_n64_order_decision`]: record structure, then the
    /// boot-checksum tiebreak) when the caller allows it. When nothing decides,
    /// the order the weave `rom.checks` matched is used if there is one;
    /// otherwise the current bytes stay.
    pub(crate) fn resolve_patch_n64_target(
        &self,
        request: N64TargetRequest<'_>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<Option<N64TargetResolution>> {
        let N64TargetRequest {
            input,
            patch,
            expected_input_checksums,
            weave_rom_order,
            mode,
            inference,
        } = request;
        let source = Self::detect_n64_byte_order_path(input)?;
        let Some(source) = source else {
            if mode.target().is_some() {
                return Err(RomWeaverError::Validation(format!(
                    "could not detect N64 byte order for `{}`",
                    input.display()
                )));
            }
            return Ok(None);
        };
        let (target, inferred_note) = match mode {
            PatchN64ByteOrderMode::Keep => (source, None),
            PatchN64ByteOrderMode::Auto => {
                let required = if expected_input_checksums.is_empty() {
                    self.embedded_input_states(patch, context)
                } else {
                    vec![patch_plan::PlanState {
                        checksums: expected_input_checksums.clone(),
                        size: None,
                    }]
                };
                match required.is_empty() {
                    false => (
                        Self::resolve_n64_byte_order_for_checks(input, &required, context)?
                            .unwrap_or(source),
                        None,
                    ),
                    true => self.infer_patch_n64_target(
                        N64Inference {
                            input,
                            patch,
                            source,
                            inference,
                            weave_rom_order,
                        },
                        context,
                        temp_paths,
                    ),
                }
            }
            concrete => (concrete.target().unwrap_or(source), None),
        };
        Ok(Some(N64TargetResolution {
            source,
            target,
            inferred_note,
        }))
    }

    /// The checksumless half of `auto`: structural evidence plus the note that
    /// reports it. When nothing separates the three, the order the weave
    /// `rom.checks` matched, with its note, or else the current order.
    fn infer_patch_n64_target(
        &self,
        request: N64Inference<'_>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> (N64ByteOrder, Option<String>) {
        let N64Inference {
            input,
            patch,
            source,
            inference,
            weave_rom_order,
        } = request;
        let (N64AutoInference::Structural, Some(patch)) = (inference, patch) else {
            trace!(
                input = %input.display(),
                "auto n64: patch embeds no source checksum and structural evidence is off for this step; keeping the current order"
            );
            return (source, None);
        };
        let Some((target, reason)) =
            self.structural_n64_order_decision(input, patch, source, context, temp_paths)
        else {
            trace!(
                input = %input.display(),
                patch = %patch.display(),
                "auto n64: nothing separates the three orders"
            );
            // The weave was recorded from this order, so without evidence
            // from the patch it beats keeping the current order.
            if let Some(order) = weave_rom_order {
                debug!(
                    input = %input.display(),
                    order = order.id(),
                    "auto n64: the weave ROM checks match this byte order; converting before apply"
                );
                return (
                    order,
                    Some(format!(
                        "patch N64 byte order taken as {} (the weave ROM checks match that form of the ROM)",
                        order.id()
                    )),
                );
            }
            trace!(input = %input.display(), "auto n64: keeping the current order");
            return (source, Self::n64_order_guess_warning(source));
        };
        let note = format!(
            "patch N64 byte order inferred as {} ({reason})",
            target.id()
        );
        (target, Some(note))
    }

    /// Keeping the input's order when no evidence separates the orders is a guess. Big-endian
    /// is the common authoring order, so only a kept v64 or n64 input warns.
    fn n64_order_guess_warning(source: N64ByteOrder) -> Option<String> {
        if source == N64ByteOrder::BigEndian {
            return None;
        }
        Some(format!(
            "warning=N64 byte order could not be determined from the patch; assuming {} (the input's order). If the output is wrong, rerun with --n64-byte-order set to the order the patch was made for",
            source.id()
        ))
    }

    pub(crate) fn transition_n64_byte_order(
        &self,
        plan: ChainN64TransitionPlan<'_>,
        resolved_patch: &Path,
        current_input: &mut PathBuf,
        state: &mut Option<N64ByteOrderTransform>,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<()> {
        context.cancel().check()?;
        let ChainN64TransitionPlan {
            mode,
            base_variant,
            base_representation,
        } = plan;
        let planned_order = base_representation.and_then(|value| value.n64_byte_order);
        let (source, target) = if let Some(planned) = planned_order {
            let source = if let Some(order) = *state {
                order.from
            } else {
                Self::detect_n64_byte_order_path(current_input)?.ok_or_else(|| {
                    RomWeaverError::Validation(format!(
                        "could not detect N64 byte order for `{}`",
                        current_input.display()
                    ))
                })?
            };
            let requested = match mode {
                PatchN64ByteOrderMode::Auto => planned,
                PatchN64ByteOrderMode::Keep => source,
                concrete => concrete.target().unwrap_or(source),
            };
            if mode != PatchN64ByteOrderMode::Auto && requested != planned {
                return Err(RomWeaverError::ValidationCode(
                    ValidationCodeError::new("patch.base.n64_byte_order_mismatch")
                        .with_message(
                            "patch N64 byte-order mode conflicts with the base ROM representation selected by checksum planning",
                        )
                        .with_field("patch", resolved_patch.display().to_string())
                        .with_field("base_variant", base_variant.unwrap_or_default().to_string())
                        .with_field("n64_byte_order", mode.id()),
                ));
            }
            debug!(
                base_variant = base_variant.unwrap_or_default(),
                n64_byte_order = planned.id(),
                "chain N64: enforcing the planner-selected base representation"
            );
            (source, requested)
        } else {
            // Later chain steps stay on checksum proof. The inferred-order note
            // has no channel out of the apply loop, and a decision that changes
            // output bytes on evidence must never go unreported.
            let Some(resolved) = self.resolve_patch_n64_target(
                N64TargetRequest {
                    input: current_input,
                    patch: Some(resolved_patch),
                    expected_input_checksums: &BTreeMap::new(),
                    weave_rom_order: None,
                    mode,
                    inference: N64AutoInference::ChecksumOnly,
                },
                context,
                temp_paths,
            )?
            else {
                return Ok(());
            };
            (resolved.source, resolved.target)
        };
        let original = state.map(|order| order.to).unwrap_or(source);
        if source != target {
            let transformed_path = context
                .temp_paths()
                .next_path("patch-apply-chain-n64-byte-order", Some("bin"));
            temp_paths.push(transformed_path.clone());
            Self::rewrite_n64_byte_order(current_input, &transformed_path, source, target)?;
            *current_input = transformed_path;
            debug!(
                from = source.id(),
                to = target.id(),
                "chain N64 byte order transformed for patch"
            );
        }
        *state = Some(N64ByteOrderTransform {
            from: target,
            to: original,
        });
        Ok(())
    }
}
