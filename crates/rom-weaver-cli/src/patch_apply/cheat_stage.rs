//! Database cheat stages that run between patch steps.

use super::*;

pub(super) struct ApplyDatabaseCheatStageInputs<'a> {
    pub(super) input: &'a Path,
    pub(super) output: &'a Path,
    pub(super) records: &'a [CheatRecord],
    pub(super) allow_conflicts: bool,
    pub(super) stage_index: usize,
    pub(super) stage_count: usize,
    pub(super) context: &'a OperationContext,
}

pub(super) fn resolve_cheat_stage_positions(
    positions: &[usize],
    cheat_count: usize,
    patch_count: usize,
) -> Result<(Vec<usize>, bool, usize)> {
    if positions.is_empty() {
        return Ok((
            vec![patch_count; cheat_count],
            false,
            usize::from(cheat_count > 0),
        ));
    }
    if positions.len() != cheat_count {
        return Err(RomWeaverError::Validation(
            "cheat positions must align with the cheat record list".to_string(),
        ));
    }
    if let Some(position) = positions.iter().find(|position| **position > patch_count) {
        return Err(RomWeaverError::Validation(format!(
            "cheat position {position} exceeds the {patch_count} normal patch stages"
        )));
    }
    let stage_count = positions.iter().copied().collect::<BTreeSet<_>>().len();
    Ok((positions.to_vec(), true, stage_count))
}

pub(super) fn cheat_records_at_position(
    records: &[CheatRecord],
    positions: &[usize],
    position: usize,
) -> Vec<CheatRecord> {
    records
        .iter()
        .zip(positions)
        .filter(|(_, candidate)| **candidate == position)
        .map(|(record, _)| record.clone())
        .collect()
}

pub(super) fn database_cheat_stage_output(
    stage_index: usize,
    stage_count: usize,
    staged_output: &Path,
    context: &OperationContext,
    temp_paths: &mut Vec<PathBuf>,
) -> PathBuf {
    if stage_index + 1 == stage_count {
        return staged_output.to_path_buf();
    }
    let output = context
        .temp_paths()
        .next_path("patch-apply-cheat-step", Some("bin"));
    temp_paths.push(output.clone());
    output
}

impl CliApp {
    pub(super) fn append_patch_apply_repair_notes(
        report: &mut OperationReport,
        finalized: PatchApplyFinalizeResult,
    ) {
        if finalized.repaired_profiles.len() == 1 {
            report.label = format!(
                "{}; repaired checksum ({})",
                report.label, finalized.repaired_profiles[0]
            );
        } else if !finalized.repaired_profiles.is_empty() {
            report.label = format!(
                "{}; repaired headers ({})",
                report.label,
                finalized.repaired_profiles.join(", ")
            );
        }
        if let Some(repair_warning) = finalized.repair_warning {
            report.label = format!("{}; warning={repair_warning}", report.label);
            Self::append_report_warnings(report, [repair_warning]);
        }
    }

    pub(super) fn apply_database_cheat_stage(
        &self,
        inputs: ApplyDatabaseCheatStageInputs<'_>,
    ) -> std::result::Result<OperationReport, Box<OperationReport>> {
        let ApplyDatabaseCheatStageInputs {
            input,
            output,
            records,
            allow_conflicts,
            stage_index,
            stage_count,
            context,
        } = inputs;
        let description = if records.len() == 1 {
            format!("`{}`", records[0].description)
        } else {
            format!("{} database ROM cheats", records.len())
        };
        self.emit_running(
            OperationLabel {
                command: "patch-apply",
                family: OperationFamily::Patch,
                format: Some("cheat"),
            },
            "apply",
            format!(
                "applying cheat {}/{} ({})",
                stage_index + 1,
                stage_count,
                description
            ),
            Some(patch_progress_segment_start(stage_index, stage_count)),
            None,
        );
        let fail = |stage: &str, error: RomWeaverError| {
            Box::new(OperationReport::failed_with_error(
                OperationFamily::Patch,
                Some("cheat".to_string()),
                stage,
                error,
                context.single_thread_execution(),
            ))
        };
        let fail_io = |stage: &str, error: std::io::Error| {
            Box::new(
                OperationReport::failed(
                    OperationFamily::Patch,
                    Some("cheat".to_string()),
                    stage,
                    error.to_string(),
                    context.single_thread_execution(),
                )
                .with_error_kind(rom_weaver_core::RomWeaverErrorKind::Io),
            )
        };
        let mut rom = fs::read(input).map_err(|error| fail_io("apply", error))?;
        let (writes, summary) = Self::resolve_database_cheat_writes(&rom, records, allow_conflicts)
            .map_err(|error| fail("validate", error))?;
        cheats::apply_writes(&mut rom, summary.system, &writes)
            .map_err(|error| fail("apply", error))?;
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent)
                .io_op(IoOp::CreateDir, parent)
                .map_err(|error| fail("prepare", error))?;
        }
        fs::write(output, rom)
            .io_op(IoOp::Create, output)
            .map_err(|error| fail("apply", error))?;
        Ok(OperationReport::succeeded(
            OperationFamily::Patch,
            Some("cheat".to_string()),
            "apply",
            format!("applied {description}; {}", summary.label()),
            Some(((stage_index + 1) as f32 / stage_count as f32) * 100.0),
            context.single_thread_execution(),
        ))
    }
}
