//! Chain step sources: resolving each step's input and verifying a step's state.

use super::*;

/// Which end of a weave chain step a `WeavePatchInput` reference names. The
/// two roles resolve identically and differ only in the validation codes and
/// messages reported when a reference cannot be resolved.
#[derive(Clone, Copy)]
pub(super) enum ChainSourceRole {
    Target,
    Input,
}

impl ChainSourceRole {
    fn rom_member_code(self) -> &'static str {
        match self {
            Self::Target => "bundle.patch.target.rom.member.unavailable",
            Self::Input => "bundle.patch.input.rom.member.unavailable",
        }
    }

    fn rom_member_message(self) -> &'static str {
        match self {
            Self::Target => "target ROM member was not resolved from the weave input",
            Self::Input => "input ROM member was not resolved from the weave input",
        }
    }

    fn patch_code(self) -> &'static str {
        match self {
            Self::Target => "bundle.patch.target.patch.unavailable",
            Self::Input => "bundle.patch.input.patch.unavailable",
        }
    }

    fn patch_message(self) -> &'static str {
        match self {
            Self::Target => "target patch producer has not produced bytes",
            Self::Input => "patch input producer has not produced bytes",
        }
    }
}

pub(super) struct ChainSourceInputs<'a> {
    /// The unpatched apply input, used when a ROM reference names no member.
    pub(super) initial: &'a ProducedPatchOutput,
    pub(super) rom_member_inputs: &'a BTreeMap<String, PathBuf>,
    pub(super) producer_outputs: &'a BTreeMap<String, ProducedPatchOutput>,
    pub(super) generated_member_flags: AutoExtractResolutionFlags,
    pub(super) context: &'a OperationContext,
    pub(super) temp_paths: &'a mut Vec<PathBuf>,
}

pub(super) struct LaneVerificationInputs<'a> {
    pub(super) index: usize,
    pub(super) steps: &'a [PatchApplyStep],
    pub(super) plan_target_lanes: bool,
    pub(super) lane_key: &'a Option<WeavePatchInput>,
    pub(super) lane_seeds: &'a BTreeMap<Option<WeavePatchInput>, ProducedPatchOutput>,
    pub(super) lane_plans: &'a mut BTreeMap<
        Option<WeavePatchInput>,
        BTreeMap<usize, patch_plan::PatchStepVerification>,
    >,
    pub(super) shared_patch_basis: PatchBasisMode,
    pub(super) context: &'a OperationContext,
}

#[derive(Clone)]
pub(super) struct ProducedPatchOutput {
    pub(super) path: PathBuf,
    pub(super) header_state: ChainHeaderState,
    pub(super) n64_order: Option<N64ByteOrderTransform>,
}

impl CliApp {
    pub(super) fn resolve_lane_step_verification(
        &self,
        inputs: LaneVerificationInputs<'_>,
    ) -> Result<Option<patch_plan::PatchStepVerification>> {
        let LaneVerificationInputs {
            index,
            steps,
            plan_target_lanes,
            lane_key,
            lane_seeds,
            lane_plans,
            shared_patch_basis,
            context,
        } = inputs;
        if !plan_target_lanes {
            return Ok(steps
                .get(index)
                .and_then(|step| step.metadata.verification.clone()));
        }
        if !lane_plans.contains_key(lane_key) {
            let lane_indices = steps
                .iter()
                .enumerate()
                .filter(|(_, step)| step.metadata.target == *lane_key)
                .map(|(index, _)| index)
                .collect::<Vec<_>>();
            let mut lane_steps = lane_indices
                .iter()
                .map(|index| steps[*index].clone())
                .collect::<Vec<_>>();
            let lane_cheat_steps = lane_steps
                .iter()
                .take_while(|step| step.user_index.is_none())
                .count();
            let lane_cli_basis_count = lane_steps
                .iter()
                .filter(|step| step.metadata.cli_basis.is_some())
                .count();
            let lane_seed = lane_seeds.get(lane_key).expect("lane seed initialized");
            // An explicit input replaces the lane seed at run time.
            let first_step_reads_base = lane_steps
                .first()
                .is_some_and(|step| step.metadata.input.is_none());
            self.plan_apply_step_verifications(
                &mut lane_steps,
                lane_cheat_steps,
                shared_patch_basis,
                lane_cli_basis_count,
                PatchApplyBaseInputs {
                    prepared: &lane_seed.path,
                    original: &lane_seed.path,
                    prepared_headerless: lane_seed.header_state.headerless.then_some(true),
                    prepared_n64_byte_order: lane_seed.n64_order.map(|order| order.from),
                    original_n64_byte_order: lane_seed.n64_order.map(|order| order.from),
                    first_step_reads_base,
                },
                context,
            )?;
            lane_plans.insert(
                lane_key.clone(),
                lane_indices
                    .into_iter()
                    .zip(lane_steps.into_iter().map(|step| {
                        step.metadata
                            .verification
                            .expect("planned lane steps have verification metadata")
                    }))
                    .collect(),
            );
        }
        Ok(lane_plans
            .get(lane_key)
            .and_then(|plan| plan.get(&index))
            .cloned())
    }

    /// Resolve the bytes a chain step reads from, for either the step's target
    /// lane seed or its explicit input. Errors carry the failing operation
    /// report so the caller can return it unchanged.
    pub(super) fn resolve_chain_source(
        &self,
        reference: &WeavePatchInput,
        role: ChainSourceRole,
        sources: ChainSourceInputs<'_>,
    ) -> std::result::Result<ProducedPatchOutput, Box<OperationReport>> {
        let ChainSourceInputs {
            initial,
            rom_member_inputs,
            producer_outputs,
            generated_member_flags,
            context,
            temp_paths,
        } = sources;
        let failed = |stage: &'static str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                None,
                stage,
                error,
                context.single_thread_execution(),
            ))
        };
        match reference {
            WeavePatchInput::Rom { member, .. } => match member {
                Some(member) => {
                    let path = rom_member_inputs.get(member).cloned().ok_or_else(|| {
                        failed(
                            "validate",
                            RomWeaverError::ValidationCode(
                                ValidationCodeError::new(role.rom_member_code())
                                    .with_message(role.rom_member_message())
                                    .with_field("member", member.clone()),
                            ),
                        )
                    })?;
                    self.produced_patch_output_for_source(path)
                        .map_err(|error| failed("prepare", error))
                }
                None => Ok(initial.clone()),
            },
            WeavePatchInput::Patch { patch, member } => {
                let producer = producer_outputs.get(patch).ok_or_else(|| {
                    failed(
                        "validate",
                        RomWeaverError::ValidationCode(
                            ValidationCodeError::new(role.patch_code())
                                .with_message(role.patch_message())
                                .with_field("patch", patch.clone()),
                        ),
                    )
                })?;
                match member {
                    Some(member) => self
                        .resolve_generated_patch_output_member(
                            producer,
                            member,
                            generated_member_flags,
                            context,
                            temp_paths,
                        )
                        .map_err(|error| failed("prepare", error)),
                    None => Ok(producer.clone()),
                }
            }
        }
    }

    fn resolve_generated_patch_output_member(
        &self,
        producer: &ProducedPatchOutput,
        member: &str,
        flags: AutoExtractResolutionFlags,
        context: &OperationContext,
        temp_paths: &mut Vec<PathBuf>,
    ) -> Result<ProducedPatchOutput> {
        let resolved = self.resolve_exact_member_source(
            &producer.path,
            member,
            context,
            AutoExtractResolutionLabels {
                command: "patch-apply",
                family: OperationFamily::Patch,
                format: None,
                source_label: "generated patch output member",
                temp_prefix: "patch-apply-generated-output-member",
            },
            flags,
        )?;
        temp_paths.extend(resolved.cleanup_paths);
        let output = self.produced_patch_output_for_source(resolved.source)?;
        trace!(
            producer = %producer.path.display(),
            member,
            selected = %output.path.display(),
            headerless = output.header_state.headerless,
            n64_order = ?output.n64_order,
            "resolved generated patch output member"
        );
        Ok(output)
    }

    fn produced_patch_output_for_source(&self, path: PathBuf) -> Result<ProducedPatchOutput> {
        let has_header = Self::detect_known_rom_header(&path)?.is_some();
        let n64_order =
            Self::detect_n64_byte_order_path(&path)?.map(|order| N64ByteOrderTransform {
                from: order,
                to: order,
            });
        trace!(
            source = %path.display(),
            has_header,
            n64_order = ?n64_order,
            "recomputed selected source representation"
        );
        Ok(ProducedPatchOutput {
            path,
            header_state: ChainHeaderState {
                headerless: false,
                stripped_header: None,
                stripped_header_match: None,
            },
            n64_order,
        })
    }

    /// Verify a chain intermediate against declared checks: every declared
    /// digest plus the exact size when pinned. A fresh read of the temp file -
    /// only runs at declared boundaries, which weaves rarely carry.
    pub(crate) fn verify_chain_step_state(
        state_path: &Path,
        side: &str,
        declared: &patch_plan::PlanState,
        context: &OperationContext,
    ) -> Result<()> {
        if let Some(expected_size) = declared.size {
            Self::validate_patch_size(state_path, side, Some(expected_size), None)?;
        }
        if !declared.checksums.is_empty() {
            Self::validate_patch_apply_expected_checksums(
                state_path,
                &declared.checksums,
                &BTreeMap::new(),
                "chain step",
                context,
            )?;
        }
        Ok(())
    }

    pub(super) fn verify_declared_chain_output(
        &self,
        context: &OperationContext,
        target: Option<&WeavePatchInput>,
        is_last: bool,
        step: Option<&patch_plan::PatchStepVerification>,
        explicit_input: Option<&WeavePatchInput>,
        output: &Path,
    ) -> Result<()> {
        let Some(step) = step else {
            return Ok(());
        };
        if !(context.strict_patch_checksums()
            && (step.enforce_declared_checks
                || ((target.is_some() || !is_last)
                    && (step.is_chain_prefix || explicit_input.is_some()))))
        {
            return Ok(());
        }
        let Some(declared) = step.declared_output.as_ref() else {
            return Ok(());
        };
        Self::verify_chain_step_state(output, "output", declared, context)
    }
}
