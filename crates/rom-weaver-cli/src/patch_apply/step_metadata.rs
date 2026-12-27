//! Step metadata for `patch apply`: validating per-step selectors and ids, normalizing,
//! and merging declared steps.

use super::*;

fn validate_patch_step_selectors(steps: &[PatchApplyStepMetadata]) -> Result<()> {
    let mut producers = BTreeSet::new();
    for (index, step) in steps.iter().enumerate() {
        for (kind, selector) in [("input", &step.input), ("target", &step.target)] {
            let Some(selector) = selector else {
                continue;
            };
            match selector {
                WeavePatchInput::Rom { rom, member } => {
                    if !rom {
                        return Err(RomWeaverError::Validation(format!(
                            "patch {kind} at index {index} has rom=false"
                        )));
                    }
                    if let Some(member) = member
                        && normalized_member_path(member, "patch member").is_err()
                    {
                        return Err(RomWeaverError::Validation(format!(
                            "patch {kind} at index {index} has an invalid member selector"
                        )));
                    }
                }
                WeavePatchInput::Patch { patch, member } => {
                    if patch.trim().is_empty() || !producers.contains(patch) {
                        return Err(RomWeaverError::Validation(format!(
                            "patch {kind} at index {index} must reference an earlier patch ID"
                        )));
                    }
                    if let Some(member) = member
                        && normalized_member_path(member, "patch member").is_err()
                    {
                        return Err(RomWeaverError::Validation(format!(
                            "patch {kind} at index {index} has an invalid member selector"
                        )));
                    }
                }
            }
        }
        if let Some(id) = &step.id
            && (id.trim().is_empty() || !producers.insert(id.clone()))
        {
            return Err(RomWeaverError::Validation(format!(
                "patch ID at index {index} must be unique and non-empty"
            )));
        }
    }
    Ok(())
}

pub(super) fn validate_resolved_patch_apply_step_metadata(
    steps: &[PatchApplyStepMetadata],
    resolved_patch_count: usize,
    weave_step_metadata_selected: bool,
    direct_has_step_selectors: bool,
    direct_selectors_align: bool,
    thread_execution: &Option<ThreadExecution>,
) -> std::result::Result<(), Box<OperationReport>> {
    let has_step_selectors = if weave_step_metadata_selected {
        !steps.is_empty()
    } else {
        direct_has_step_selectors
    };
    if !has_step_selectors {
        return Ok(());
    }
    if steps.len() != resolved_patch_count
        || (!weave_step_metadata_selected && !direct_selectors_align)
    {
        return Err(Box::new(OperationReport::failed(
            OperationFamily::Patch,
            None,
            "prepare",
            "weave patch targets require one resolved file per selected patch",
            thread_execution.clone(),
        )));
    }
    validate_patch_step_selectors(steps).map_err(|error| {
        Box::new(OperationReport::failed_with_error(
            OperationFamily::Patch,
            None,
            "validate",
            error,
            thread_execution.clone(),
        ))
    })
}

/// Direct JSON/WASM selectors bypass weave parsing, so normalize their member
/// keys before they become lane-map keys. Invalid values remain for the shared
/// validator to report with the command's normal error shape.
fn normalize_patch_step_member_selectors(selectors: &mut [Option<WeavePatchInput>]) {
    for selector in selectors.iter_mut().flatten() {
        let member = match selector {
            WeavePatchInput::Rom { member, .. } | WeavePatchInput::Patch { member, .. } => member,
        };
        if let Some(value) = member
            && let Ok(normalized) = normalized_member_path(value, "patch member")
        {
            *value = normalized;
        }
    }
}

pub(super) struct DirectPatchStepSelectors {
    pub(super) steps: Vec<PatchApplyStepMetadata>,
    pub(super) has_selectors: bool,
    pub(super) selectors_align: bool,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct PatchApplyStepMetadata {
    pub(crate) input: Option<WeavePatchInput>,
    pub(crate) target: Option<WeavePatchInput>,
    pub(crate) id: Option<String>,
    pub(crate) verification: Option<patch_plan::PatchStepVerification>,
    pub(crate) cli_basis: Option<PatchBasisMode>,
    pub(crate) header_mode: PatchApplyHeaderMode,
    pub(crate) n64_byte_order_mode: PatchN64ByteOrderMode,
    pub(crate) emit_header: Option<PatchApplyHeaderMode>,
    pub(crate) emit_basis: Option<PatchBasisMode>,
}

#[derive(Clone, Debug)]
pub(super) struct PatchApplyStep {
    pub(super) patch: ResolvedPatch,
    pub(super) metadata: PatchApplyStepMetadata,
    /// This existing leading-slot mapping MUST remain visible on each record
    /// so chain planning can preserve the current selector-to-patch behavior.
    pub(super) user_index: Option<usize>,
}

pub(super) fn prepare_direct_patch_step_selectors(
    mut inputs: Vec<Option<WeavePatchInput>>,
    mut targets: Vec<Option<WeavePatchInput>>,
    ids: Vec<String>,
    patch_count: usize,
) -> DirectPatchStepSelectors {
    let has_selectors = !inputs.is_empty() || !targets.is_empty() || !ids.is_empty();
    let count = if !has_selectors { 0 } else { patch_count };
    if inputs.is_empty() {
        inputs.resize(count, None);
    }
    if targets.is_empty() {
        targets.resize(count, None);
    }
    let ids = if ids.is_empty() {
        vec![None; count]
    } else {
        ids.into_iter().map(Some).collect()
    };
    let selectors_align = inputs.len() == targets.len() && inputs.len() == ids.len();
    normalize_patch_step_member_selectors(&mut inputs);
    normalize_patch_step_member_selectors(&mut targets);
    DirectPatchStepSelectors {
        steps: inputs
            .into_iter()
            .enumerate()
            .map(|(index, input)| PatchApplyStepMetadata {
                input,
                target: targets.get(index).cloned().unwrap_or_default(),
                id: ids.get(index).cloned().unwrap_or_default(),
                ..PatchApplyStepMetadata::default()
            })
            .collect(),
        has_selectors,
        selectors_align,
    }
}

pub(super) fn normalize_patch_apply_steps(
    patches: Vec<ResolvedPatch>,
    metadata: &[PatchApplyStepMetadata],
    cli_basis: &[PatchBasisMode],
    header_modes: &[PatchApplyHeaderMode],
    n64_byte_order_modes: &[PatchN64ByteOrderMode],
    step_input_offset: usize,
) -> Vec<PatchApplyStep> {
    patches
        .into_iter()
        .enumerate()
        .map(|(index, patch)| {
            let user_index = index.checked_sub(step_input_offset);
            let mut metadata = user_index
                .and_then(|user_index| metadata.get(user_index))
                .cloned()
                .unwrap_or_default();
            metadata.cli_basis = user_index
                .and_then(|user_index| cli_basis.get(user_index))
                .copied();
            metadata.header_mode = header_modes.get(index).copied().unwrap_or_default();
            metadata.n64_byte_order_mode =
                n64_byte_order_modes.get(index).copied().unwrap_or_default();
            PatchApplyStep {
                patch,
                metadata,
                user_index,
            }
        })
        .collect()
}

/// The selectors a patch source may use: the shared `--select`, and the
/// per-patch `--patch-select` bound index-aligned with `--patch`.
#[derive(Clone, Copy)]
pub(crate) struct PatchSelectors<'a> {
    pub select: &'a [String],
    pub per_patch: &'a [String],
}

impl<'a> PatchSelectors<'a> {
    /// The patch at `index` uses its own selector when it has a non-empty one,
    /// and otherwise falls back to `--select`.
    pub(super) fn for_patch(&self, index: usize) -> &'a [String] {
        self.per_patch
            .get(index)
            .filter(|pattern| !pattern.is_empty())
            .map(std::slice::from_ref)
            .unwrap_or(self.select)
    }

    /// Whether the patch at `index` reuses the ROM's `--select` because it has
    /// no `--patch-select` of its own.
    pub(super) fn inherits_select(&self, index: usize) -> bool {
        !self.select.is_empty()
            && self
                .per_patch
                .get(index)
                .is_none_or(|pattern| pattern.is_empty())
    }
}

impl PatchSelectors<'_> {
    /// A `--select` meant for the ROM is also tried inside every patch archive
    /// without its own `--patch-select`. When that lookup misses, point at the
    /// per-patch flag instead of leaving only the ROM's file name in the error.
    pub(super) fn suggest_patch_select(
        &self,
        error: RomWeaverError,
        index: usize,
        patch_count: usize,
        patch_path: &Path,
    ) -> RomWeaverError {
        if !self.inherits_select(index) {
            return error;
        }
        match error {
            RomWeaverError::Validation(message)
                if message.contains("requested selections were not found") =>
            {
                debug!(
                    patch = %patch_path.display(),
                    "patch archive missed the inherited --select; suggesting --patch-select"
                );
                let patch_label = if patch_count == 1 {
                    "the patch".to_string()
                } else {
                    format!("patch {}/{patch_count}", index + 1)
                };
                RomWeaverError::Validation(format!(
                    "{message}; {patch_label} reused --select, so add --patch-select <NAME> after its --patch `{}` to choose the file inside it",
                    patch_path.display()
                ))
            }
            other => other,
        }
    }
}

/// Merge JSON-wire per-step checks into weave declarations. These values are
/// authored requirements only; execution inputs are selected separately.
pub(super) fn merge_apply_step_declarations(
    steps: &mut Vec<PatchApplyStepMetadata>,
    input_checks: &[String],
    output_checks: &[String],
    patch_count: usize,
    shared_basis: PatchBasisMode,
) -> Result<()> {
    if input_checks.is_empty() && output_checks.is_empty() {
        return Ok(());
    }
    for (flag, checks) in [
        ("--patch-input-check", input_checks),
        ("--patch-output-check", output_checks),
    ] {
        if !checks.is_empty() && checks.len() != patch_count {
            return Err(RomWeaverError::Validation(format!(
                "{flag} binds to the preceding --patch; got {} value(s) for {patch_count} patch(es)",
                checks.len()
            )));
        }
    }
    let check_at = |checks: &[String], index: usize| -> String {
        checks.get(index).cloned().unwrap_or_default()
    };
    if steps.is_empty() {
        steps.resize_with(patch_count, PatchApplyStepMetadata::default);
    } else if steps.len() != patch_count {
        return Err(RomWeaverError::Validation(
            "weave patch declarations do not align with the resolved patches".to_string(),
        ));
    }
    for (index, step) in steps.iter_mut().enumerate() {
        // A step no weave declared still takes the shared basis
        // (--default-patch-basis); creating its verification here would
        // otherwise read as a weave declaration and skip that basis.
        let verification = step.verification.get_or_insert_with(|| {
            let basis = shared_basis.declared();
            trace!(
                index,
                ?basis,
                "check flags: undeclared step takes the shared basis"
            );
            patch_plan::PatchStepVerification {
                basis,
                basis_source: basis.map(|_| PatchBasisSource::Declared),
                ..patch_plan::PatchStepVerification::default()
            }
        });
        verification.enforce_declared_checks = true;
        let input_check = check_at(input_checks, index);
        if !input_check.trim().is_empty() {
            let parsed =
                crate::expect_tokens::parse_patch_check_value(&input_check, "--patch-input-check")?;
            verification.declared_input = Some(patch_plan::PlanState {
                checksums: parsed.checksums,
                size: parsed.size,
            });
        }
        let output_check = check_at(output_checks, index);
        if !output_check.trim().is_empty() {
            let parsed = crate::expect_tokens::parse_patch_check_value(
                &output_check,
                "--patch-output-check",
            )?;
            verification.declared_output = Some(patch_plan::PlanState {
                checksums: parsed.checksums,
                size: parsed.size,
            });
        }
    }
    Ok(())
}
