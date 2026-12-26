//! Report decoration for `patch apply`.

use super::*;

pub(super) struct PatchApplyReportDecoration<'a> {
    pub(super) patch_count: usize,
    pub(super) applied_formats: &'a [&'static str],
    pub(super) header_state: &'a ChainHeaderState,
    pub(super) extension_swap_note: Option<&'a str>,
    pub(super) n64_order: Option<N64ByteOrderTransform>,
    pub(super) steps: &'a [PatchApplyStep],
    pub(super) extracted_archives: usize,
    pub(super) extracted_patch_notes: &'a [String],
    pub(super) expected_output_checksums: &'a BTreeMap<String, String>,
    pub(super) raw_ready_output: &'a Path,
    pub(super) context: &'a OperationContext,
}

/// The repair note for a run whose only change dropped a PC Engine copier header, which is no
/// checksum fix.
fn pce_header_removal_note(repaired_profiles: &[&str]) -> Option<String> {
    (repaired_profiles == ["pce-tg16"])
        .then(|| format!("removed {ROM_HEADER_BYTES}-byte copier header (pce-tg16)"))
}

impl CliApp {
    pub(super) fn decorate_patch_apply_report(
        &self,
        report: &mut OperationReport,
        checksum_verification_labels: &mut Vec<String>,
        decoration: PatchApplyReportDecoration<'_>,
    ) -> std::result::Result<(), Box<OperationReport>> {
        if decoration.patch_count > 1 {
            report.label = format!(
                "applied {} patches sequentially ({}); {}",
                decoration.patch_count,
                decoration.applied_formats.join(" -> "),
                report.label
            );
        }
        if let Some(header_match) = decoration.header_state.stripped_header_match.as_ref() {
            report.label = format!(
                "{}; input header stripped ({} bytes, {})",
                report.label,
                header_match.stripped_bytes().unwrap_or(ROM_HEADER_BYTES),
                header_match.profile_name()
            );
        }
        if let Some(note) = decoration.extension_swap_note {
            report.label = format!("{}; {note}", report.label);
        }
        if decoration.n64_order.is_some() {
            let modes = decoration
                .steps
                .iter()
                .map(|step| step.metadata.n64_byte_order_mode.id())
                .collect::<Vec<_>>()
                .join(",");
            report.label = format!("{}; n64_byte_order={modes}", report.label);
        }
        if decoration.extracted_archives > 0 {
            report.label = format!(
                "{}; patch apply input source resolved via {} container extract step(s)",
                report.label, decoration.extracted_archives
            );
        }
        if !decoration.extracted_patch_notes.is_empty() {
            report.label = format!(
                "{}; {}",
                report.label,
                decoration.extracted_patch_notes.join("; ")
            );
        }
        if report.status == OperationStatus::Succeeded
            && !decoration.expected_output_checksums.is_empty()
        {
            self.emit_running(
                OperationLabel {
                    command: "patch-apply",
                    family: OperationFamily::Patch,
                    format: report.format.as_deref(),
                },
                "validate",
                format!(
                    "validating {} requested output checksum(s)",
                    decoration.expected_output_checksums.len()
                ),
                None,
                decoration.context.single_thread_execution(),
            );
            let label = Self::validate_patch_apply_expected_checksums(
                decoration.raw_ready_output,
                decoration.expected_output_checksums,
                &BTreeMap::new(),
                "output",
                decoration.context,
            )
            .map_err(|error| {
                // The patched ROM failed the caller's --expect-out gate, so do
                // not leave a ROM they asked us to reject sitting at the output.
                let _ = fs::remove_file(decoration.raw_ready_output);
                Box::new(OperationReport::failed_with_error(
                    OperationFamily::Patch,
                    report.format.clone(),
                    "validate",
                    error,
                    decoration.context.single_thread_execution(),
                ))
            })?;
            checksum_verification_labels.push(label);
        }
        if !checksum_verification_labels.is_empty() {
            report.label = format!(
                "{}; {}",
                report.label,
                checksum_verification_labels.join("; ")
            );
            let warnings = checksum_verification_labels
                .iter()
                .filter_map(|label| label.strip_prefix("warning="))
                .map(str::to_owned)
                .collect::<Vec<_>>();
            Self::append_report_warnings(report, warnings);
        }
        Ok(())
    }

    pub(super) fn append_patch_apply_repair_notes(
        report: &mut OperationReport,
        finalized: PatchApplyFinalizeResult,
    ) {
        if let Some(note) = pce_header_removal_note(&finalized.repaired_profiles) {
            report.label = format!("{}; {note}", report.label);
        } else if finalized.repaired_profiles.len() == 1 {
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
}
