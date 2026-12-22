use super::*;

pub(super) fn patch_validate_passed_report(
    formats: Vec<String>,
    patch_count: usize,
    validation_labels: Vec<String>,
    validate_with_min_size: Option<u64>,
    effective_expected_size: Option<u64>,
    expected_input_checksums: BTreeMap<String, String>,
    context: &OperationContext,
) -> OperationReport {
    let format_label = if formats.is_empty() {
        "patch".to_string()
    } else {
        formats.join(", ")
    };
    let suffix = if validation_labels.is_empty() {
        String::new()
    } else {
        format!("; {}", validation_labels.join("; "))
    };
    let final_format = formats.last().cloned();
    let mut report = OperationReport::succeeded(
        OperationFamily::Patch,
        final_format.clone(),
        "validate",
        format!(
            "patch validation passed for {} patch(es) ({format_label}){suffix}",
            patch_count
        ),
        Some(100.0),
        context.single_thread_execution(),
    );
    report.details = Some(json!({
        "patch_validation": {
            "preflight": true,
            "format": final_format,
            "formats": formats,
            "patch_count": patch_count,
            "source_values": {
                "minimum_size": validate_with_min_size,
                "size": effective_expected_size,
                "checksums": expected_input_checksums,
            },
            "status": "passed",
        }
    }));
    report
}

pub(super) fn patch_structure_failure(
    handler: &dyn rom_weaver_core::PatchHandler,
    patch: &Path,
    context: &OperationContext,
) -> Result<Option<String>> {
    context.cancel().check()?;
    match handler.parse(patch, context) {
        Ok(_) | Err(RomWeaverError::Unsupported(_)) => Ok(None),
        Err(error) => {
            if !is_structural_parse_error(&error) {
                return Err(error);
            }
            // Some parse checks (trailing bytes, patch CRC, ...) are policy checks the Ignore
            // policy accepts on purpose, so the patch is still applicable with
            // `--ignore-checksum-validation`. Only a patch that fails to parse even then is
            // genuinely unreadable.
            let lenient = context
                .clone()
                .with_patch_checksum_validation(PatchChecksumValidation::Ignore)
                .with_patch_check_scopes(PatchCheckScopes::all(false));
            match handler.parse(patch, &lenient) {
                Ok(_) | Err(RomWeaverError::Unsupported(_)) => Ok(None),
                Err(lenient_error) if is_structural_parse_error(&lenient_error) => {
                    Ok(Some(lenient_error.to_string()))
                }
                Err(lenient_error) => Err(lenient_error),
            }
        }
    }
}

pub(super) fn is_implausible_output_error(error: &RomWeaverError) -> bool {
    matches!(
        error,
        RomWeaverError::ValidationCode(coded)
            if coded.code() == rom_weaver_patches::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE
    )
}

fn is_structural_parse_error(error: &RomWeaverError) -> bool {
    match error {
        RomWeaverError::Validation(_) | RomWeaverError::ValidationCode(_) => true,
        RomWeaverError::Io(source) | RomWeaverError::IoPath { source, .. } => matches!(
            source.kind(),
            std::io::ErrorKind::UnexpectedEof | std::io::ErrorKind::InvalidData
        ),
        _ => false,
    }
}

pub(super) fn patch_validation_plan_report(
    mut resolved: patch_plan::ResolvedPlan,
    per_patch: Vec<PatchPlanVerdict>,
    plan_inputs: &[patch_plan::PlanPatchInput],
    summary: IndependentValidationSummary,
    patch_count: usize,
    planned: ThreadExecution,
) -> OperationReport {
    let passed_count = per_patch
        .iter()
        .filter(|verdict| verdict.input_verdict == PatchInputVerdict::Passed)
        .count();
    let failed_count = per_patch
        .iter()
        .filter(|verdict| verdict.input_verdict == PatchInputVerdict::Failed)
        .count();
    let status = if failed_count == 0 { "passed" } else { "mixed" };
    let mut formats: Vec<String> = Vec::new();
    for verdict in &per_patch {
        if let Some(format) = &verdict.format
            && !formats.iter().any(|existing| existing == format)
        {
            formats.push(format.clone());
        }
    }

    let IndependentValidationSummary {
        extracted_archives,
        n64_byte_order,
        extracted_patch_notes,
        mut validation_labels,
        min_size,
        expected_size,
        expected_input_checksums,
    } = summary;
    if extracted_archives > 0 {
        validation_labels.push(format!(
            "input resolved via {extracted_archives} container extract step(s)"
        ));
    }
    if let Some(target_order) = n64_byte_order {
        validation_labels.push(format!("n64_byte_order={}", target_order.id()));
    }
    validation_labels.extend(extracted_patch_notes);
    if let Some(order) = &resolved.suggested_order {
        let rendered = order
            .iter()
            .map(|index| (index + 1).to_string())
            .collect::<Vec<_>>()
            .join(", ");
        validation_labels.push(format!("suggested patch order: {rendered}"));
    }

    let format_label = if formats.is_empty() {
        "patch".to_string()
    } else {
        formats.join(", ")
    };
    let suffix = if validation_labels.is_empty() {
        String::new()
    } else {
        format!("; {}", validation_labels.join("; "))
    };
    resolved.output_verification = patch_plan::resolve_output_verification(plan_inputs, &per_patch);

    let plan_payload = PatchValidationPlan {
        plan: true,
        per_patch,
        suggested_order: resolved.suggested_order,
        output_verification: resolved.output_verification,
        status: status.to_string(),
        patch_count: patch_count as u32,
        passed_count: passed_count as u32,
        failed_count: failed_count as u32,
        formats: formats.clone(),
    };
    let mut payload = serde_json::to_value(&plan_payload)
        .expect("verification plan serializes")
        .as_object()
        .cloned()
        .expect("verification plan is a JSON object");
    payload.insert("preflight".to_string(), json!(true));
    payload.insert(
        "source_values".to_string(),
        json!({
            "minimum_size": min_size,
            "size": expected_size,
            "checksums": expected_input_checksums,
        }),
    );

    let mut report = OperationReport::succeeded(
        OperationFamily::Patch,
        formats.first().cloned(),
        "validate",
        format!(
            "patch verification plan {status}: {passed_count} passed, {failed_count} failed, {} deferred of {patch_count} ({format_label}){suffix}",
            patch_count - passed_count - failed_count
        ),
        Some(100.0),
        Some(planned),
    );
    report.details = Some(json!({ "patch_validation": payload }));
    report
}

/// A failed verdict's message without the `[code]` suffix, and that code. The webapp shows the
/// message on the patch card and branches on the code.
pub(super) fn split_verdict_message(message: String) -> (String, Option<String>) {
    match rom_weaver_core::ValidationCodeError::split_display_tag(&message) {
        Some((head, code, _)) => (head.to_owned(), Some(code)),
        None => (message, None),
    }
}
