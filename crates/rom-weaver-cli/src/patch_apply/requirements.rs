//! Merging the patch, weave, and ROM requirements that gate a `patch apply` run.

use super::*;

pub(super) struct MergePatchApplyRequirementsInputs<'a> {
    pub(super) ignore_checksum_validation: bool,
    pub(super) weave_resolution: Option<&'a WeaveApplyResolution>,
    pub(super) is_disc: bool,
    pub(super) patches: &'a [PathBuf],
    pub(super) expected_input_checksums: &'a mut BTreeMap<String, String>,
    pub(super) expected_input_size: &'a mut Option<u64>,
    pub(super) expected_output_checksums: &'a mut BTreeMap<String, String>,
    pub(super) probe_threads: Option<ThreadExecution>,
}

impl CliApp {
    /// Preflight every path `patch apply` is about to touch: each patch must be
    /// readable and the destination writable, checked before the ROM is opened
    /// so an access problem costs nothing.
    pub(super) fn validate_patch_apply_access(
        &self,
        patches: &[PathBuf],
        output: &Path,
        thread_execution: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        for patch_path in patches {
            if let Some(report) = self.require_readable_file(
                OperationFamily::Patch,
                None,
                patch_path,
                thread_execution.clone(),
            ) {
                return Some(report);
            }
        }
        self.require_writable_output_parent(
            "patch-apply",
            OperationFamily::Patch,
            None,
            output,
            thread_execution,
        )
    }

    /// Fold the weave's declared checks and then the first patch's file name
    /// into the expected input/output requirements. Precedence runs CLI, then
    /// weave, then file name, so the weave merges first and the file name
    /// only fills what is still unset. Returns the first conflicting report.
    pub(super) fn merge_patch_apply_requirements(
        &self,
        inputs: MergePatchApplyRequirementsInputs<'_>,
    ) -> Option<OperationReport> {
        let MergePatchApplyRequirementsInputs {
            ignore_checksum_validation,
            weave_resolution,
            is_disc,
            patches,
            expected_input_checksums,
            expected_input_size,
            expected_output_checksums,
            probe_threads,
        } = inputs;
        if ignore_checksum_validation {
            return None;
        }
        if let Some(resolution) = weave_resolution
            && let Some(report) = self.merge_patch_apply_weave_requirements(
                resolution,
                is_disc,
                expected_input_checksums,
                expected_input_size,
                expected_output_checksums,
                probe_threads.clone(),
            )
        {
            return Some(report);
        }
        if let Some(first_patch) = patches.first()
            && let Some(patch_name) = first_patch.file_name().and_then(|name| name.to_str())
            && let Some(report) = self.merge_filename_requirements(
                "patch-apply",
                first_patch,
                patch_name,
                expected_input_checksums,
                expected_input_size,
                probe_threads,
            )
        {
            return Some(report);
        }
        None
    }

    pub(super) fn merge_patch_apply_weave_requirements(
        &self,
        resolution: &WeaveApplyResolution,
        is_disc: bool,
        expected_input_checksums: &mut BTreeMap<String, String>,
        expected_input_size: &mut Option<u64>,
        expected_output_checksums: &mut BTreeMap<String, String>,
        probe_threads: Option<ThreadExecution>,
    ) -> Option<OperationReport> {
        for (source_label, requirements) in &resolution.checks {
            if let Some(report) = self.merge_expected_input_requirements(
                "patch-apply",
                source_label,
                requirements,
                expected_input_checksums,
                expected_input_size,
                probe_threads.clone(),
            ) {
                return Some(report);
            }
        }

        let (source_label, requirements) = resolution.output_checks.as_ref()?;
        if is_disc {
            trace!(
                source = %source_label,
                "weave output checks skipped: disc apply emits no single checksummable output"
            );
            return None;
        }
        for (algorithm, hex) in &requirements.checksums {
            match expected_output_checksums.get(algorithm) {
                Some(existing) if existing != hex => {
                    return Some(OperationReport::failed(
                        OperationFamily::Patch,
                        None,
                        "validate",
                        format!(
                            "{source_label} requires output {algorithm} {hex} but {existing} was already requested"
                        ),
                        probe_threads.clone(),
                    ));
                }
                Some(_) => {}
                None => {
                    trace!(
                        source = %source_label,
                        algorithm = %algorithm,
                        checksum = %hex,
                        "merged expected output checksum requirement"
                    );
                    expected_output_checksums.insert(algorithm.clone(), hex.clone());
                }
            }
        }
        None
    }
}
