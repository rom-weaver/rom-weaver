use super::*;
use crate::shared::labels::append_warning_labels;
use crate::shared::threading::{
    PartialOutput, PreparedWrite, WholeWriteBatchOptions, apply_batched_whole_writes,
};
use rom_weaver_core::{
    IoOp, IoResultExt, ValidationCodeError, checksum_validation_suffix, require_single_patch_file,
};

pub(super) const VCDIFF_MAGIC_BYTES: [u8; 3] = [0xD6, 0xC3, 0xC4];
pub(super) const VCDIFF_VERSION_STANDARD: u8 = 0x00;

pub(super) const HDR_SECONDARY: u8 = 0x01;
pub(super) const HDR_CODE_TABLE: u8 = 0x02;
pub(super) const HDR_APP_HEADER: u8 = 0x04;
pub(super) const HDR_KNOWN_MASK: u8 = 0x07;

pub(super) const WIN_SOURCE: u8 = 0x01;
pub(super) const WIN_TARGET: u8 = 0x02;
pub(super) const WIN_CHECKSUM: u8 = 0x04;
pub(super) const WIN_KNOWN_MASK: u8 = 0x07;

pub(super) const DELTA_DATA_COMP: u8 = 0x01;
pub(super) const DELTA_INST_COMP: u8 = 0x02;
pub(super) const DELTA_ADDR_COMP: u8 = 0x04;
pub(super) const DELTA_KNOWN_MASK: u8 = 0x07;
/// Largest target window the decoder accepts: xdelta3's `XD3_HARDMAXWINSIZE`. Windows that
/// rom-weaver writes are 8 MiB.
pub(super) const MAX_TARGET_WINDOW_SIZE: u64 = 1 << 26;
pub(super) const NATIVE_CHUNK_SIZE: usize = 64 * 1024;

/// Output buffer for windowed VCDIFF apply paths. It coalesces per-window
/// writes and avoids a seek for each window.
pub(super) const APPLY_OUTPUT_BUFFER_BYTES: usize = 1_048_576;
pub(super) const XDELTA_SECONDARY_MIN_INPUT: usize = 10;
pub(super) const XDELTA_SECONDARY_MIN_SAVINGS: usize = 2;
pub(super) const XDELTA_DJW_SECONDARY_ID: u8 = 1;
pub(super) const XDELTA_LZMA_SECONDARY_ID: u8 = 2;
pub(super) const XDELTA_FGK_SECONDARY_ID: u8 = 16;
/// Secondary compressors `auto` tries. FGK is left out because xdelta3 3.2 and later leave the FGK
/// decoder out by default, so an auto-chosen FGK patch would not apply there; `fgk` stays available explicitly.
pub(super) const XDELTA_AUTO_SECONDARY_CANDIDATES: [u8; 2] =
    [XDELTA_DJW_SECONDARY_ID, XDELTA_LZMA_SECONDARY_ID];
pub(super) const DJW_MAX_CODELEN: usize = 20;
pub(super) const DJW_TOTAL_CODES: usize = DJW_MAX_CODELEN + 2;
pub(super) const DJW_BASIC_CODES: usize = 5;
pub(super) const DJW_RUN_CODES: usize = 2;
pub(super) const DJW_EXTRA_12OFFSET: usize = DJW_BASIC_CODES + DJW_RUN_CODES;
pub(super) const DJW_EXTRA_CODE_BITS: usize = 4;
pub(super) const DJW_MAX_GROUPS: usize = 8;
pub(super) const DJW_GROUP_BITS: usize = 3;
pub(super) const DJW_SECTORSZ_MULT: usize = 5;
pub(super) const DJW_SECTORSZ_BITS: usize = 5;
pub(super) const DJW_SECTORSZ_MAX: usize = (1 << DJW_SECTORSZ_BITS) * DJW_SECTORSZ_MULT;
pub(super) const DJW_MAX_ITER: usize = 6;
pub(super) const DJW_MIN_IMPROVEMENT: usize = 20;
pub(super) const DJW_MAX_CLCLEN: usize = 15;
pub(super) const DJW_CLCLEN_BITS: usize = 4;
pub(super) const DJW_MAX_GBCLEN: usize = 7;
pub(super) const DJW_GBCLEN_BITS: usize = 3;
pub(super) const DJW_RUN_1: usize = 1;
pub(super) const DJW_ALPHABET_SIZE: usize = 256;

pub(super) const DJW_ENCODE_12EXTRA: [u8; 15] =
    [9, 10, 3, 11, 2, 12, 13, 1, 14, 15, 16, 17, 18, 19, 20];
pub(super) const DJW_ENCODE_12BASIC: [u8; 5] = [4, 5, 6, 7, 8];

pub(super) fn xdelta_secondary_candidates_for_mode(mode: XdeltaSecondaryMode) -> &'static [u8] {
    match mode {
        XdeltaSecondaryMode::Auto => &XDELTA_AUTO_SECONDARY_CANDIDATES,
        XdeltaSecondaryMode::Djw => &[XDELTA_DJW_SECONDARY_ID],
        XdeltaSecondaryMode::Fgk => &[XDELTA_FGK_SECONDARY_ID],
        XdeltaSecondaryMode::Lzma => &[XDELTA_LZMA_SECONDARY_ID],
        XdeltaSecondaryMode::None => &[],
    }
}

pub struct VcdiffPatchHandler {
    descriptor: &'static FormatDescriptor,
}

impl VcdiffPatchHandler {
    pub const fn new(descriptor: &'static FormatDescriptor) -> Self {
        Self { descriptor }
    }

    fn apply_windows(
        &self,
        request: &PatchApplyRequest,
        context: &OperationContext,
        patch: &ParsedPatch,
        patch_path: &Path,
    ) -> Result<OperationReport> {
        let validate_checksums = context.validate_target_checks();
        let input_len = std::fs::metadata(&request.input)?.len();
        crate::ensure_plausible_output_size("VCDIFF", patch.target_size()?, input_len, patch_path)?;
        // A window-less patch is valid (it encodes an empty target) but is also what a patch cut
        // after its header looks like, so the empty result is surfaced.
        let empty_patch_warnings = if patch.windows.is_empty() {
            debug!(patch = %patch_path.display(), "VCDIFF patch has no windows");
            vec![format!(
                "VCDIFF patch `{}` has no delta windows; it produces an empty ROM",
                patch_path.display()
            )]
        } else {
            Vec::new()
        };
        let uses_xdelta_lzma_sections = patch.secondary_compressor_id
            == Some(XDELTA_LZMA_SECONDARY_ID)
            && patch_uses_xdelta_lzma_sections(patch, patch_path)?;
        debug!(
            format = self.descriptor.name,
            windows = patch.windows.len(),
            secondary = patch.secondary_compressor_id,
            input_len,
            validate_checksums,
            "xdelta apply start"
        );

        if uses_xdelta_lzma_sections {
            trace!(
                windows = patch.windows.len(),
                "xdelta apply path: serial xdelta-lzma sections"
            );
            apply_windows_with_xdelta_lzma_sections(
                patch,
                patch_path,
                &request.input,
                &request.output,
                input_len,
                validate_checksums,
                context.cancel(),
            )?;

            let execution = context.plan_threads(ThreadCapability::single_threaded());
            return Ok(self.apply_report(
                patch,
                validate_checksums,
                &empty_patch_warnings,
                execution,
            ));
        }

        if patch
            .windows
            .iter()
            .any(|window| matches!(window.source_kind, Some(WindowSourceKind::Target)))
        {
            trace!(
                windows = patch.windows.len(),
                "xdelta apply path: serial target-referencing windows"
            );
            apply_windows_with_target_sources(
                patch,
                patch_path,
                &request.input,
                &request.output,
                input_len,
                validate_checksums,
                context.cancel(),
            )?;

            let execution = context.plan_threads(ThreadCapability::single_threaded());
            return Ok(self.apply_report(
                patch,
                validate_checksums,
                &empty_patch_warnings,
                execution,
            ));
        }

        let requested_threads = patch.windows.len().max(1);
        let thread_capability = ThreadCapability::parallel(Some(requested_threads));
        let planned_execution = context.plan_threads(thread_capability.clone());
        trace!(
            windows = patch.windows.len(),
            requested_threads,
            used_parallelism = planned_execution.used_parallelism,
            "xdelta apply path: streaming per-window decode"
        );
        let (execution, pool) = if planned_execution.used_parallelism {
            let (execution, pool) = context.build_pool(thread_capability)?;
            (execution, Some(pool))
        } else {
            (planned_execution, None)
        };

        let decoder = WindowDecoder {
            patch_path,
            input_path: &request.input,
            input_len,
            secondary_compressor_id: patch.secondary_compressor_id,
            validate_checksums,
            cancel: context.cancel(),
        };
        let mut output = PartialOutput::new(
            rom_weaver_core::with_output_creation(context.cancel(), || {
                File::create(&request.output).io_op(IoOp::Create, &request.output)
            })?,
            &request.output,
        );

        let write_result = apply_batched_whole_writes(
            output.output(),
            &patch.windows,
            WholeWriteBatchOptions {
                pool: pool.as_ref(),
                effective_threads: execution.effective_threads,
                write_len: |window| {
                    usize::try_from(window.target_window_size).unwrap_or(usize::MAX)
                },
                memory_len: &|window| window.decode_memory_bytes(patch.secondary_compressor_id),
                fixed_memory_bytes: patch.apply_memory_bytes(),
                cancel: context.cancel(),
            },
            |window, target| decoder.decode_write(window, target),
        );
        write_result?;
        output.complete();

        Ok(self.apply_report(patch, validate_checksums, &empty_patch_warnings, execution))
    }

    fn apply_report(
        &self,
        patch: &ParsedPatch,
        validate_checksums: bool,
        warnings: &[String],
        execution: ThreadExecution,
    ) -> OperationReport {
        OperationReport::succeeded(
            OperationFamily::Patch,
            Some(self.descriptor.name.to_string()),
            "apply",
            append_warning_labels(
                format!(
                    "applied {} patch with {} window(s){}",
                    self.descriptor.name,
                    patch.windows.len(),
                    checksum_validation_suffix(validate_checksums)
                ),
                warnings,
            ),
            Some(100.0),
            Some(execution),
        )
    }
}

impl PatchHandler for VcdiffPatchHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.descriptor
    }

    fn probe(&self, _patch_path: &Path) -> ProbeConfidence {
        ProbeConfidence::Extension
    }

    fn parse(&self, patch_path: &Path, _context: &OperationContext) -> Result<OperationReport> {
        let mut reader = BufReader::new(File::open(patch_path)?);
        let patch = parse_patch_file(&mut reader, patch_path)?;
        let minimum_source_size = patch.minimum_source_size()?;
        let target_size = patch.target_size()?;
        let checksum_windows = patch
            .windows
            .iter()
            .filter(|window| window.checksum.is_some())
            .count();
        let source_windows = patch
            .windows
            .iter()
            .filter(|window| matches!(window.source_kind, Some(WindowSourceKind::Source)))
            .count();
        let target_windows = patch
            .windows
            .iter()
            .filter(|window| matches!(window.source_kind, Some(WindowSourceKind::Target)))
            .count();
        let mut label = if patch.secondary_compressor_id.is_some() {
            format!(
                "parsed {} patch with {} window(s) and secondary compression",
                self.descriptor.name,
                patch.windows.len()
            )
        } else {
            format!(
                "parsed {} patch with {} window(s)",
                self.descriptor.name,
                patch.windows.len()
            )
        };
        if checksum_windows > 0 {
            label.push_str(&format!(
                "; {} window checksum(s) declared",
                checksum_windows
            ));
        }
        if patch.app_header.is_some() {
            label.push_str("; application header declared");
        }
        if let Some(code_table) = &patch.custom_code_table {
            label.push_str(&format!(
                "; custom code table declared (near={}, same={}, bytes={})",
                code_table.near_size, code_table.same_size, code_table.data_len
            ));
        }
        let mut report = OperationReport::succeeded(
            OperationFamily::Patch,
            Some(self.descriptor.name.to_string()),
            "parse",
            label,
            Some(100.0),
            None,
        );
        let armor_source = patch
            .app_header
            .as_deref()
            .and_then(|header| parse_armor_hashes(header).source);
        report.details = Some(json!({
            "patch": {
                "format": self.descriptor.name,
                // Not an `endpoints` entry: the chain planner does not hash with BLAKE3.
                "source_blake3": armor_source,
                "minimum_source_size": minimum_source_size,
                "record_count": patch.windows.len(),
                "source_window_count": source_windows,
                "target_size": target_size,
                "target_window_count": target_windows,
                "window_checksum_count": checksum_windows,
                "secondary_compression": patch.secondary_compressor_id.is_some(),
                "application_header": patch.app_header.is_some(),
                "custom_code_table": patch.custom_code_table.is_some(),
            }
        }));
        Ok(report)
    }

    fn apply(
        &self,
        request: &PatchApplyRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        context.cancel().check()?;
        let patch_path = require_single_patch_file(&request.patches, self.descriptor.name)?.clone();
        let mut patch_reader = BufReader::new(File::open(&patch_path)?);
        let patch = parse_patch_file(&mut patch_reader, &patch_path)?;
        if patch.custom_code_table.is_some() {
            return Err(RomWeaverError::Validation(
                "native VCDIFF backend does not support custom code tables".into(),
            ));
        }
        let armor = patch
            .app_header
            .as_deref()
            .map(parse_armor_hashes)
            .unwrap_or_default();
        if context.validate_source_checks() {
            verify_armor_source(&armor, &request.input, context)?;
        }
        let report = self.apply_windows(request, context, &patch, &patch_path)?;
        if context.validate_target_checks() {
            verify_armor_target(&armor, &request.output, context)?;
        }
        Ok(report)
    }

    fn validate(
        &self,
        request: &PatchValidateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.validate_via_apply(request, context)
    }

    fn create(
        &self,
        request: &PatchCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let compare_secondary = is_xdelta_descriptor(self.descriptor);
        let secondary_mode = context.xdelta_secondary_mode();
        let include_checksums = context.strict_patch_checksums();
        let xdelta_app_header = if compare_secondary {
            Some(build_default_xdelta_app_header(
                &request.original,
                &request.modified,
            ))
        } else {
            None
        };
        let output_extension = request.output.extension().and_then(|value| value.to_str());
        let baseline_raw_path = context
            .temp_paths()
            .next_path("vcdiff-create-baseline-raw", output_extension);
        let baseline_path = context
            .temp_paths()
            .next_path("vcdiff-create-baseline", output_extension);
        let mut secondary_candidate_paths = Vec::new();

        // One monotonic 0→100 stream across whichever phases actually run, so the bar never jumps
        // across an empty band.
        let create_progress = CreateProgress::new(context, self.descriptor.name);
        let will_run_secondary =
            compare_secondary && !xdelta_secondary_candidates_for_mode(secondary_mode).is_empty();
        debug!(
            format = self.descriptor.name,
            compare_secondary,
            secondary_candidates = xdelta_secondary_candidates_for_mode(secondary_mode).len(),
            will_run_secondary,
            include_checksums,
            "xdelta create start"
        );
        let encode_band_end = if will_run_secondary {
            // Leave room for the secondary recode band that follows the diff.
            CREATE_ENCODE_BAND_END
        } else if xdelta_app_header.is_some() {
            // No secondary, but the uncompressed app-header baseline is still written as the output;
            // split the bar between the diff and that write.
            CREATE_NO_SECONDARY_ENCODE_BAND_END
        } else {
            // The encode writes the final patch directly (e.g. vcdiff with no app header).
            CREATE_FINALIZE_PERCENT
        };
        // The uncompressed baseline is materialized either as the rare winner after the secondary
        // recode, or as the output itself when no secondary runs; its band starts where the prior
        // phase ended.
        let baseline_recode_band_start = if will_run_secondary {
            CREATE_SECONDARY_RECODE_BAND_END
        } else {
            encode_band_end
        };

        let create_result =
            (|| -> Result<(ParsedPatch, rom_weaver_core::ThreadExecution, Vec<String>)> {
                let encode_start = SystemTime::now();
                let (baseline_raw, encode_execution) = encode_patch_create(
                    &request.original,
                    &request.modified,
                    &baseline_raw_path,
                    create_native_compress_options(self.descriptor, include_checksums),
                    &CreateEncodeProgress {
                        progress: &create_progress,
                        band_start: 0.0,
                        band_end: encode_band_end,
                    },
                )?;
                let encode_ms = elapsed_ms(encode_start);
                let baseline_raw_bytes = baseline_raw.size;
                let baseline_secondary_source_path = baseline_raw.path.clone();
                let load_start = SystemTime::now();
                let baseline_loaded_for_secondary = if compare_secondary {
                    Some(Arc::new(load_patch_for_xdelta_recode(
                        &baseline_secondary_source_path,
                    )?))
                } else {
                    None
                };
                let load_ms = elapsed_ms(load_start);
                let secondary_candidates = if compare_secondary {
                    xdelta_secondary_candidates_for_mode(secondary_mode)
                } else {
                    &[]
                };
                let (secondary_execution, secondary_pool) = if secondary_candidates.len() > 1 {
                    let (execution, pool) = context
                        .build_pool(ThreadCapability::parallel(Some(secondary_candidates.len())))?;
                    (execution, Some(pool))
                } else {
                    (
                        context.plan_threads(ThreadCapability::single_threaded()),
                        None,
                    )
                };
                // Measure the app-header baseline analytically: a secondary candidate almost always
                // wins, so materializing it here would be a wasted full-patch rewrite. It is written
                // lazily below only if it wins (or no candidate ran).
                let baseline_size = if xdelta_app_header.is_some() {
                    measure_appheader_baseline_size(
                        baseline_loaded_for_secondary
                            .as_ref()
                            .expect("xdelta baseline should be loaded when app header is enabled"),
                        xdelta_app_header
                            .as_deref()
                            .expect("xdelta app header should be present when comparing secondary"),
                    )?
                } else {
                    baseline_raw.size
                };

                let secondary_start = SystemTime::now();
                let mut best_candidate: Option<CreatedPatchCandidate> = None;
                let mut candidate_warnings = Vec::new();
                if compare_secondary && !secondary_candidates.is_empty() {
                    let baseline_loaded = Arc::clone(
                        baseline_loaded_for_secondary
                            .as_ref()
                            .expect("xdelta baseline should be loaded when evaluating candidates"),
                    );
                    let candidate_specs = secondary_candidates
                        .iter()
                        .copied()
                        .map(|secondary_id| {
                            (
                                secondary_id,
                                context.temp_paths().next_path(
                                    &format!("vcdiff-create-secondary-{secondary_id}"),
                                    output_extension,
                                ),
                            )
                        })
                        .collect::<Vec<_>>();
                    secondary_candidate_paths
                        .extend(candidate_specs.iter().map(|(_, path)| path.clone()));
                    let app_header = xdelta_app_header.as_deref();
                    trace!(
                        candidates = candidate_specs.len(),
                        parallel = secondary_pool.is_some(),
                        "xdelta create secondary recode fan-out"
                    );
                    let candidate_results = if let Some(pool) = secondary_pool.as_ref() {
                        // Candidates run concurrently on worker threads, so they can't share the
                        // (main-thread) progress tracker; the band is reported around the batch below.
                        let baseline_for_workers = Arc::clone(&baseline_loaded);
                        pool.install(|| {
                            candidate_specs
                                .into_par_iter()
                                .map(|(secondary_id, candidate_path)| {
                                    (
                                        secondary_id,
                                        recode_loaded_patch_with_xdelta_options(
                                            &baseline_for_workers,
                                            &candidate_path,
                                            Some(secondary_id),
                                            app_header,
                                            None,
                                        ),
                                    )
                                })
                                .collect::<Vec<_>>()
                        })
                    } else {
                        candidate_specs
                            .into_iter()
                            .map(|(secondary_id, candidate_path)| {
                                (
                                    secondary_id,
                                    recode_loaded_patch_with_xdelta_options(
                                        &baseline_loaded,
                                        &candidate_path,
                                        Some(secondary_id),
                                        app_header,
                                        Some(&CreateRecodeProgress {
                                            progress: &create_progress,
                                            band_start: CREATE_ENCODE_BAND_END,
                                            band_end: CREATE_SECONDARY_RECODE_BAND_END,
                                        }),
                                    ),
                                )
                            })
                            .collect::<Vec<_>>()
                    };

                    let (smallest, warnings) =
                        pick_smallest_secondary_candidate(candidate_results, secondary_mode)?;
                    best_candidate = smallest;
                    candidate_warnings = warnings;
                    // Land on the secondary band end whichever branch ran (the parallel branch can't
                    // report per-window, and rounding can leave the sequential branch just shy).
                    create_progress.emit_overall(CREATE_SECONDARY_RECODE_BAND_END);
                }
                let secondary_ms = elapsed_ms(secondary_start);

                // Winner is the smallest of the uncompressed baseline and the secondary candidates;
                // ties favour the baseline. Materialize the baseline only if it actually wins.
                let select_start = SystemTime::now();
                let selected = match best_candidate {
                    Some(candidate) if candidate.size < baseline_size => candidate,
                    _ if xdelta_app_header.is_some() => recode_loaded_patch_with_xdelta_options(
                        baseline_loaded_for_secondary
                            .as_ref()
                            .expect("xdelta baseline should be loaded when app header is enabled"),
                        &baseline_path,
                        None,
                        xdelta_app_header.as_deref(),
                        Some(&CreateRecodeProgress {
                            progress: &create_progress,
                            band_start: baseline_recode_band_start,
                            band_end: CREATE_FINALIZE_PERCENT,
                        }),
                    )?,
                    _ => baseline_raw,
                };
                let select_ms = elapsed_ms(select_start);
                let output_bytes = selected.size;

                if let Some(parent) = request.output.parent() {
                    fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
                }
                // Reuse the completed candidate file; `move_or_copy_file` handles
                // native rename failures and WASM's required copy.
                let finalize_start = SystemTime::now();
                move_or_copy_file(&selected.path, &request.output)?;
                create_progress.emit_overall(CREATE_FINALIZE_PERCENT);

                let mut reader = BufReader::new(File::open(&request.output)?);
                let parsed = parse_patch(&mut reader)?;
                let finalize_ms = elapsed_ms(finalize_start);
                debug!(
                    format = self.descriptor.name,
                    windows = parsed.windows.len(),
                    uncompressed_patch_bytes = baseline_raw_bytes,
                    output_patch_bytes = output_bytes,
                    encode_ms,
                    load_ms,
                    secondary_ms,
                    select_ms,
                    finalize_ms,
                    total_ms = encode_ms + load_ms + secondary_ms + select_ms + finalize_ms,
                    "xdelta create phase timings"
                );
                Ok((
                    parsed,
                    richer_thread_execution(encode_execution, secondary_execution),
                    candidate_warnings,
                ))
            })();

        for candidate_path in secondary_candidate_paths {
            let _ = fs::remove_file(candidate_path);
        }
        let _ = fs::remove_file(&baseline_raw_path);
        let _ = fs::remove_file(&baseline_path);

        let (parsed, execution, candidate_warnings) = create_result?;

        let label = if parsed.secondary_compressor_id.is_some() {
            format!(
                "created {} patch with {} window(s) and secondary compression",
                self.descriptor.name,
                parsed.windows.len()
            )
        } else {
            format!(
                "created {} patch with {} window(s)",
                self.descriptor.name,
                parsed.windows.len()
            )
        };

        Ok(OperationReport::succeeded(
            OperationFamily::Patch,
            Some(self.descriptor.name.to_string()),
            "create",
            append_warning_labels(label, &candidate_warnings),
            Some(100.0),
            Some(execution),
        ))
    }

    fn capabilities(&self) -> PatchCapabilities {
        PatchCapabilities {
            parse: true,
            apply: true,
            create: true,
            threaded_scan: false,
            threaded_diff: true,
            threaded_output: true,
        }
    }
}

/// Picks the smallest successfully recoded secondary candidate. A candidate that errors is a
/// failure when the user forced that one compressor and a warning under `auto`, where the other
/// candidates can still win.
pub(super) fn pick_smallest_secondary_candidate(
    results: Vec<(u8, Result<CreatedPatchCandidate>)>,
    mode: XdeltaSecondaryMode,
) -> Result<(Option<CreatedPatchCandidate>, Vec<String>)> {
    let mut smallest: Option<CreatedPatchCandidate> = None;
    let mut warnings = Vec::new();
    for (secondary_id, result) in results {
        match result {
            Ok(candidate) => {
                if smallest
                    .as_ref()
                    .is_none_or(|current| candidate.size < current.size)
                {
                    smallest = Some(candidate);
                }
            }
            Err(error) if mode != XdeltaSecondaryMode::Auto => return Err(error),
            Err(error) => {
                warn!(secondary_id, %error, "xdelta secondary candidate failed; skipping it");
                warnings.push(format!(
                    "xdelta secondary compressor {secondary_id} failed and was skipped: {error}"
                ));
            }
        }
    }
    Ok((smallest, warnings))
}

#[derive(Debug)]
pub(super) struct ParsedPatch {
    pub(super) secondary_compressor_id: Option<u8>,
    pub(super) custom_code_table: Option<CustomCodeTableInfo>,
    pub(super) app_header: Option<Vec<u8>>,
    pub(super) windows: Vec<WindowIndex>,
}

#[derive(Debug)]
pub(super) struct CustomCodeTableInfo {
    pub(super) near_size: u8,
    pub(super) same_size: u8,
    pub(super) data_len: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum WindowSourceKind {
    Source,
    Target,
}

#[derive(Clone, Copy)]
pub(super) enum DjwSectionKind {
    Data,
    Inst,
    Addr,
}

#[derive(Clone, Debug)]
pub(super) struct WindowIndex {
    pub(super) source_kind: Option<WindowSourceKind>,
    pub(super) source_segment_size: u64,
    pub(super) source_segment_position: u64,
    pub(super) target_window_size: u64,
    pub(super) delta_indicator: u8,
    pub(super) checksum: Option<u32>,
    pub(super) data_start: u64,
    pub(super) data_len: u64,
    pub(super) inst_start: u64,
    pub(super) inst_len: u64,
    pub(super) addr_start: u64,
    pub(super) addr_len: u64,
    pub(super) output_offset: u64,
}

impl WindowIndex {
    pub(super) fn decode_memory_bytes(&self, secondary: Option<u8>) -> u64 {
        let sections = self
            .data_len
            .saturating_add(self.inst_len)
            .saturating_add(self.addr_len);
        // The slice-backed decoder borrows source COPY spans; its fallback COPY buffer stays empty.
        // Fixed scratch covers buffered input and the tables of xdelta's DJW (static Huffman)
        // and FGK (adaptive Huffman) secondary decoders.
        let mut memory = self
            .source_segment_size
            .saturating_add(self.target_window_size)
            .saturating_add(sections)
            .saturating_add((2 * NATIVE_CHUNK_SIZE) as u64);
        if self.delta_indicator != 0 {
            if !matches!(
                secondary,
                Some(XDELTA_DJW_SECONDARY_ID | XDELTA_FGK_SECONDARY_ID)
            ) {
                // Ordinary LZMA libraries can allocate dictionaries independent of window size.
                return u64::MAX;
            }
            for (len, flag) in [
                (self.data_len, DELTA_DATA_COMP),
                (self.inst_len, DELTA_INST_COMP),
                (self.addr_len, DELTA_ADDR_COMP),
            ] {
                let decoded = if self.delta_indicator & flag != 0 {
                    len.saturating_mul(8)
                } else {
                    len
                };
                // DJW (static Huffman) selectors need at most one byte per five output bytes.
                // One more decoded length covers them while raw and decoded sections coexist.
                memory = memory.saturating_add(decoded.saturating_mul(2));
            }
        }
        memory
    }
}

impl ParsedPatch {
    pub(super) fn apply_memory_bytes(&self) -> u64 {
        self.windows
            .capacity()
            .saturating_mul(size_of::<WindowIndex>())
            .saturating_add(self.app_header.as_ref().map_or(0, Vec::capacity))
            .saturating_add(size_of::<Self>()) as u64
    }

    pub(super) fn minimum_source_size(&self) -> Result<Option<u64>> {
        self.windows
            .iter()
            .filter(|window| matches!(window.source_kind, Some(WindowSourceKind::Source)))
            .try_fold(None, |required, window| {
                let end = checked_add(
                    window.source_segment_position,
                    window.source_segment_size,
                    "source requirement size",
                )?;
                Ok(Some(required.map_or(end, |current: u64| current.max(end))))
            })
    }

    pub(super) fn target_size(&self) -> Result<u64> {
        self.windows.iter().try_fold(0, |total, window| {
            checked_add(total, window.target_window_size, "patch target size")
        })
    }
}

pub(super) fn read_source_segment<R: Read + Seek>(
    reader: &mut R,
    segment_position: u64,
    segment_size: u64,
    available_len: u64,
    kind_label: &str,
) -> Result<Vec<u8>> {
    let end = checked_add(segment_position, segment_size, "source segment range")?;
    if end > available_len {
        return Err(RomWeaverError::Validation(format!(
            "{kind_label} segment [{segment_position}..{end}) exceeds available length {available_len}"
        )));
    }

    let size = usize::try_from(segment_size).map_err(|_| {
        RomWeaverError::Validation(
            "source segment is too large to fit in memory on this platform".into(),
        )
    })?;
    let mut segment = vec![0; size];
    reader.seek(SeekFrom::Start(segment_position))?;
    reader.read_exact(&mut segment)?;
    Ok(segment)
}

#[derive(Debug)]
pub(super) struct CreatedPatchCandidate {
    pub(super) path: PathBuf,
    pub(super) size: u64,
}

#[derive(Debug)]
pub(super) struct LoadedXdeltaRecodePatch {
    pub(super) parsed: ParsedPatch,
    pub(super) path: PathBuf,
}

#[derive(Debug)]
pub(super) struct XdeltaRecodeWindowSections {
    pub(super) data: Vec<u8>,
    pub(super) inst: Vec<u8>,
    pub(super) addr: Vec<u8>,
}

/// Parse a patch read from `path`, naming the file when the stream ends before
/// a complete header or window was read.
pub(super) fn parse_patch_file<R: Read + Seek>(reader: &mut R, path: &Path) -> Result<ParsedPatch> {
    parse_patch(reader).map_err(|error| match error {
        RomWeaverError::Io(io_error) if io_error.kind() == std::io::ErrorKind::UnexpectedEof => {
            debug!(path = %path.display(), "VCDIFF/xdelta patch ended before a complete record");
            RomWeaverError::Validation(format!(
                "VCDIFF/xdelta patch `{}` is truncated or corrupt: it ended unexpectedly",
                path.display()
            ))
        }
        other => other,
    })
}

pub(super) fn parse_patch<R: Read + Seek>(reader: &mut R) -> Result<ParsedPatch> {
    reader.seek(SeekFrom::Start(0))?;

    let mut magic = [0; 4];
    reader.read_exact(&mut magic)?;
    if magic[..3] != VCDIFF_MAGIC_BYTES {
        return Err(RomWeaverError::Validation(
            "invalid VCDIFF header magic".into(),
        ));
    }
    if magic[3] != VCDIFF_VERSION_STANDARD {
        return Err(RomWeaverError::Validation(format!(
            "unsupported VCDIFF header version byte 0x{:02X}",
            magic[3]
        )));
    }

    let hdr_indicator = read_u8(reader)?;
    if hdr_indicator & !HDR_KNOWN_MASK != 0 {
        return Err(RomWeaverError::Validation(format!(
            "unsupported VCDIFF header flags 0x{hdr_indicator:02X}"
        )));
    }

    let secondary_compressor_id = if hdr_indicator & HDR_SECONDARY != 0 {
        Some(read_u8(reader)?)
    } else {
        None
    };
    ensure_supported_secondary_compressor(secondary_compressor_id)?;

    let custom_code_table = if hdr_indicator & HDR_CODE_TABLE != 0 {
        let (code_table_len, _) = read_varint(reader)?;
        if code_table_len <= 2 {
            return Err(RomWeaverError::Validation(
                "invalid custom code table size".into(),
            ));
        }
        let near_size = read_u8(reader)?;
        let same_size = read_u8(reader)?;
        let code_table_data_len = code_table_len - 2;
        skip_bytes(reader, code_table_data_len)?;
        Some(CustomCodeTableInfo {
            near_size,
            same_size,
            data_len: code_table_data_len,
        })
    } else {
        None
    };

    let app_header = if hdr_indicator & HDR_APP_HEADER != 0 {
        let (app_header_len, _) = read_varint(reader)?;
        let start = reader.stream_position()?;
        Some(read_section(reader, start, app_header_len)?)
    } else {
        None
    };

    let mut windows = Vec::new();
    let mut output_offset = 0u64;
    while let Some(window) = read_window_index(reader, output_offset)? {
        output_offset = checked_add(
            output_offset,
            window.target_window_size,
            "patch output size",
        )?;
        windows.push(window);
    }
    if secondary_compressor_id.is_none() && windows.iter().any(|window| window.delta_indicator != 0)
    {
        return Err(RomWeaverError::Validation(
            "patch declares compressed sections without a VCD_SECONDARY header".into(),
        ));
    }

    Ok(ParsedPatch {
        secondary_compressor_id,
        custom_code_table,
        app_header,
        windows,
    })
}

pub(super) fn read_window_index<R: Read + Seek>(
    reader: &mut R,
    output_offset: u64,
) -> Result<Option<WindowIndex>> {
    let Some(win_indicator) = read_optional_u8(reader)? else {
        return Ok(None);
    };

    if win_indicator & !WIN_KNOWN_MASK != 0 {
        return Err(RomWeaverError::Validation(format!(
            "unsupported window flags 0x{win_indicator:02X}"
        )));
    }

    let uses_source = win_indicator & WIN_SOURCE != 0;
    let uses_target = win_indicator & WIN_TARGET != 0;
    if uses_source && uses_target {
        return Err(RomWeaverError::Validation(
            "window cannot reference both VCD_SOURCE and VCD_TARGET".into(),
        ));
    }

    let source_kind = if uses_source {
        Some(WindowSourceKind::Source)
    } else if uses_target {
        Some(WindowSourceKind::Target)
    } else {
        None
    };

    let (source_segment_size, source_segment_position) = if source_kind.is_some() {
        let (size, _) = read_varint(reader)?;
        let (position, _) = read_varint(reader)?;
        (size, position)
    } else {
        (0, 0)
    };

    let (delta_encoding_len, _) = read_varint(reader)?;
    let delta_encoding_start = reader.stream_position()?;

    let (target_window_size, _) = read_varint(reader)?;
    if target_window_size > MAX_TARGET_WINDOW_SIZE {
        debug!(
            target_window_size,
            "VCDIFF window declares an oversized target"
        );
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new(crate::VALIDATION_CODE_PATCH_OUTPUT_IMPLAUSIBLE)
                .with_message(format!(
                    "VCDIFF window declares a {target_window_size} byte target, more than the {MAX_TARGET_WINDOW_SIZE} byte window limit; the patch is probably corrupt"
                ))
                .with_field("format", "VCDIFF".to_string())
                .with_field("output_size", target_window_size)
                .with_field("limit", MAX_TARGET_WINDOW_SIZE),
        ));
    }
    let delta_indicator = read_u8(reader)?;
    if delta_indicator & !DELTA_KNOWN_MASK != 0 {
        return Err(RomWeaverError::Validation(format!(
            "unsupported delta section flags 0x{delta_indicator:02X}"
        )));
    }

    let (data_len, _) = read_varint(reader)?;
    let (inst_len, _) = read_varint(reader)?;
    let (addr_len, _) = read_varint(reader)?;

    let checksum = if win_indicator & WIN_CHECKSUM != 0 {
        Some(read_be_u32(reader)?)
    } else {
        None
    };

    let data_start = reader.stream_position()?;
    let inst_start = checked_add(data_start, data_len, "instruction section start")?;
    let addr_start = checked_add(inst_start, inst_len, "address section start")?;
    let window_end = checked_add(addr_start, addr_len, "window end")?;

    let header_and_sections = checked_add(
        data_start - delta_encoding_start,
        checked_add(
            data_len,
            checked_add(inst_len, addr_len, "window section size")?,
            "window section size",
        )?,
        "delta encoding size",
    )?;
    if header_and_sections != delta_encoding_len {
        return Err(RomWeaverError::Validation(format!(
            "delta encoding length mismatch: header declared {delta_encoding_len} bytes but window needs {header_and_sections}"
        )));
    }

    // Validate the full window extent against the real patch length so a malformed window
    // cannot drive `read_section`/`skip_bytes` into an oversized allocation.
    let patch_len = reader.seek(SeekFrom::End(0))?;
    if window_end > patch_len {
        return Err(RomWeaverError::Validation(format!(
            "window sections end at offset {window_end} but the patch is only {patch_len} byte(s)"
        )));
    }
    reader.seek(SeekFrom::Start(window_end))?;

    Ok(Some(WindowIndex {
        source_kind,
        source_segment_size,
        source_segment_position,
        target_window_size,
        delta_indicator,
        checksum,
        data_start,
        data_len,
        inst_start,
        inst_len,
        addr_start,
        addr_len,
        output_offset,
    }))
}

struct WindowDecoder<'a> {
    patch_path: &'a Path,
    input_path: &'a Path,
    input_len: u64,
    secondary_compressor_id: Option<u8>,
    validate_checksums: bool,
    cancel: &'a rom_weaver_core::CancellationToken,
}

impl WindowDecoder<'_> {
    fn decode_write(&self, window: &WindowIndex, target: Vec<u8>) -> Result<PreparedWrite> {
        self.cancel.check()?;
        let source = match window.source_kind {
            None => Vec::new(),
            Some(WindowSourceKind::Target) => {
                return Err(RomWeaverError::Validation(
                    "parallel decoding cannot be used for VCD_TARGET windows".into(),
                ));
            }
            Some(WindowSourceKind::Source) => {
                let mut input_reader = BufReader::new(File::open(self.input_path)?);
                read_source_segment(
                    &mut input_reader,
                    window.source_segment_position,
                    window.source_segment_size,
                    self.input_len,
                    "source",
                )?
            }
        };
        let mut patch_reader = BufReader::new(File::open(self.patch_path)?);
        let (data, inst, addr) =
            read_window_sections(&mut patch_reader, window, self.secondary_compressor_id)?;
        let target = decode_native_window_sections(
            window,
            oxidelta_decoder::WindowSections {
                data: &data,
                inst: &inst,
                addr: &addr,
            },
            &source,
            self.validate_checksums,
            target,
        )?;
        Ok(PreparedWrite {
            offset: window.output_offset,
            data: target,
        })
    }
}

fn apply_windows_serial<F>(
    patch: &ParsedPatch,
    patch_path: &Path,
    input_path: &Path,
    output_path: &Path,
    input_len: u64,
    cancel: &rom_weaver_core::CancellationToken,
    mut decode_window: F,
) -> Result<()>
where
    F: FnMut(&mut BufReader<File>, &WindowIndex, &[u8]) -> Result<Vec<u8>>,
{
    let mut input_reader = BufReader::new(File::open(input_path)?);
    let mut patch_reader = BufReader::new(File::open(patch_path)?);
    let mut output = BufWriter::with_capacity(
        APPLY_OUTPUT_BUFFER_BYTES,
        rom_weaver_core::with_output_creation(cancel, || {
            if let Some(parent) = output_path.parent() {
                fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
            }
            OpenOptions::new()
                .create(true)
                .truncate(true)
                .read(true)
                .write(true)
                .open(output_path)
                .io_op(IoOp::Create, output_path)
        })?,
    );
    let mut assembled_output_size = 0u64;

    for window in &patch.windows {
        cancel.check()?;
        if window.output_offset != assembled_output_size {
            return Err(RomWeaverError::Validation(format!(
                "window output offset mismatch: expected {assembled_output_size}, got {}",
                window.output_offset
            )));
        }

        let source = match window.source_kind {
            None => Vec::new(),
            Some(WindowSourceKind::Source) => read_source_segment(
                &mut input_reader,
                window.source_segment_position,
                window.source_segment_size,
                input_len,
                "source",
            )?,
            Some(WindowSourceKind::Target) => {
                // The output file doubles as a copy source for target-referencing windows: flush
                // so the requested span is on disk, read it, then restore the append cursor.
                output.flush()?;
                let segment = read_source_segment(
                    output.get_mut(),
                    window.source_segment_position,
                    window.source_segment_size,
                    assembled_output_size,
                    "target",
                )?;
                output
                    .get_mut()
                    .seek(SeekFrom::Start(assembled_output_size))?;
                segment
            }
        };

        let target = decode_window(&mut patch_reader, window, &source)?;
        cancel.check()?;
        output.write_all(&target)?;
        assembled_output_size = checked_add(
            assembled_output_size,
            target.len() as u64,
            "assembled output size",
        )?;
    }

    output.flush()?;
    Ok(())
}

pub(super) fn apply_windows_with_xdelta_lzma_sections(
    patch: &ParsedPatch,
    patch_path: &Path,
    input_path: &Path,
    output_path: &Path,
    input_len: u64,
    validate_checksums: bool,
    cancel: &rom_weaver_core::CancellationToken,
) -> Result<()> {
    let mut lzma_decoders = XdeltaLzmaSectionDecoders::new();
    apply_windows_serial(
        patch,
        patch_path,
        input_path,
        output_path,
        input_len,
        cancel,
        |patch_reader, window, source| {
            decode_window_with_xdelta_lzma_sections(
                patch_reader,
                window,
                &mut lzma_decoders,
                source,
                validate_checksums,
            )
        },
    )
}

pub(super) fn apply_windows_with_target_sources(
    patch: &ParsedPatch,
    patch_path: &Path,
    input_path: &Path,
    output_path: &Path,
    input_len: u64,
    validate_checksums: bool,
    cancel: &rom_weaver_core::CancellationToken,
) -> Result<()> {
    apply_windows_serial(
        patch,
        patch_path,
        input_path,
        output_path,
        input_len,
        cancel,
        |patch_reader, window, source| {
            decode_window_with_native_engine(
                patch_reader,
                window,
                patch.secondary_compressor_id,
                source,
                validate_checksums,
            )
        },
    )
}

/// Apply a VCDIFF/xdelta patch held entirely in memory against an in-memory
/// `source`, returning the reconstructed target bytes.
///
/// Byte-slice counterpart to [`VcdiffPatchHandler::apply`] for callers (e.g. the
/// `.dcp` pipeline) that patch many small files in memory. Supports the shapes
/// stock xdelta3 emits with `flags=0`; LZMA secondary sections require the
/// file-based handler, and custom code tables are unsupported by both paths.
/// Target-window checksums are validated when present.
pub fn apply_patch_bytes(source: &[u8], patch_bytes: &[u8]) -> Result<Vec<u8>> {
    let patch = parse_patch(&mut std::io::Cursor::new(patch_bytes))?;
    if patch.custom_code_table.is_some() {
        return Err(RomWeaverError::Validation(
            "native VCDIFF backend does not support custom code tables".into(),
        ));
    }
    if patch.secondary_compressor_id == Some(XDELTA_LZMA_SECONDARY_ID)
        && patch_bytes_use_xdelta_lzma_sections(&patch, patch_bytes)?
    {
        return Err(RomWeaverError::Validation(
            "xdelta LZMA secondary-compressed patches must be applied via the file-based handler"
                .into(),
        ));
    }

    let declared_size = patch.target_size()?;
    crate::ensure_plausible_output_len(
        "VCDIFF",
        declared_size,
        source.len() as u64,
        patch_bytes.len() as u64,
    )?;
    let target_size = usize::try_from(declared_size).map_err(|_| {
        RomWeaverError::Validation(
            "patch target is too large to fit in memory on this platform".into(),
        )
    })?;
    let mut output: Vec<u8> = Vec::new();
    output.try_reserve_exact(target_size).map_err(|err| {
        RomWeaverError::coded(
            rom_weaver_core::ERROR_CODE_RESOURCE_OUT_OF_MEMORY,
            format!("cannot reserve {target_size} bytes for patch target: {err}"),
        )
    })?;
    tracing::debug!(
        target_size,
        windows = patch.windows.len(),
        "applying in-memory VCDIFF patch"
    );
    for window in &patch.windows {
        if window.output_offset != output.len() as u64 {
            return Err(RomWeaverError::Validation(format!(
                "window output offset mismatch: expected {}, got {}",
                output.len(),
                window.output_offset
            )));
        }
        let (available, kind_label) = match window.source_kind {
            None => (&[][..], "source"),
            Some(WindowSourceKind::Source) => (source, "source"),
            Some(WindowSourceKind::Target) => (output.as_slice(), "target"),
        };
        let end = checked_add(
            window.source_segment_position,
            window.source_segment_size,
            "source segment range",
        )?;
        if end > available.len() as u64 {
            return Err(RomWeaverError::Validation(format!(
                "{kind_label} segment [{}..{end}) exceeds available length {}",
                window.source_segment_position,
                available.len()
            )));
        }
        let segment = &available[window.source_segment_position as usize..end as usize];
        let target = decode_window_with_native_engine(
            &mut std::io::Cursor::new(patch_bytes),
            window,
            patch.secondary_compressor_id,
            segment,
            true,
        )?;
        output.extend_from_slice(&target);
    }
    Ok(output)
}

/// The decoded output (target) size of a VCDIFF/xdelta patch, read from the window
/// headers without decoding - lets callers (e.g. the `.dcp` rebuild) size outputs up front.
pub fn vcdiff_output_size(patch_bytes: &[u8]) -> Result<u64> {
    let patch = parse_patch(&mut std::io::Cursor::new(patch_bytes))?;
    patch.target_size()
}

/// In-memory counterpart to [`patch_uses_xdelta_lzma_sections`].
fn patch_bytes_use_xdelta_lzma_sections(patch: &ParsedPatch, patch_bytes: &[u8]) -> Result<bool> {
    patch_reader_uses_xdelta_lzma_sections(patch, &mut std::io::Cursor::new(patch_bytes))
}

fn patch_reader_uses_xdelta_lzma_sections<R: Read + Seek>(
    patch: &ParsedPatch,
    patch_reader: &mut R,
) -> Result<bool> {
    for window in &patch.windows {
        for (compressed, start, len) in [
            (
                window.delta_indicator & DELTA_DATA_COMP != 0,
                window.data_start,
                window.data_len,
            ),
            (
                window.delta_indicator & DELTA_INST_COMP != 0,
                window.inst_start,
                window.inst_len,
            ),
            (
                window.delta_indicator & DELTA_ADDR_COMP != 0,
                window.addr_start,
                window.addr_len,
            ),
        ] {
            if !compressed {
                continue;
            }
            let section = read_section(patch_reader, start, len)?;
            return Ok(xdelta_lzma_section_has_stream_header(&section));
        }
    }
    Ok(false)
}

pub(super) fn is_xdelta_descriptor(descriptor: &FormatDescriptor) -> bool {
    descriptor.name.eq_ignore_ascii_case("xdelta")
}

pub(super) fn patch_uses_xdelta_lzma_sections(
    patch: &ParsedPatch,
    patch_path: &Path,
) -> Result<bool> {
    let mut patch_reader = BufReader::new(File::open(patch_path)?);
    patch_reader_uses_xdelta_lzma_sections(patch, &mut patch_reader)
}

pub(super) fn create_native_compress_options(
    descriptor: &FormatDescriptor,
    include_checksums: bool,
) -> CompressOptions {
    let level = if is_xdelta_descriptor(descriptor) {
        3
    } else {
        6
    };
    CompressOptions {
        level,
        checksum: is_xdelta_descriptor(descriptor) && include_checksums,
        ..CompressOptions::default()
    }
}

/// Shared, monotonic progress for the whole `patch-create` operation. Each phase emits into a
/// slice ("band") of the 0→100 range, so the percentage reflects the entire process and the
/// stall point identifies the slow phase. All emission happens on the calling (main) thread, so
/// `Cell`/`RefCell` interior mutability is sufficient (the parallel encode never captures this).
pub(super) struct CreateProgress<'a> {
    context: &'a OperationContext,
    format: &'a str,
    execution: RefCell<ThreadExecution>,
    last_percent: Cell<i32>,
}

impl<'a> CreateProgress<'a> {
    pub(super) fn new(context: &'a OperationContext, format: &'a str) -> Self {
        Self {
            context,
            format,
            execution: RefCell::new(
                ThreadCapability::single_threaded().negotiate(ThreadBudget::Fixed(1)),
            ),
            last_percent: Cell::new(-1),
        }
    }

    /// Records the thread execution the encode negotiated so running events carry accurate counts.
    pub(super) fn set_execution(&self, execution: &ThreadExecution) {
        *self.execution.borrow_mut() = execution.clone();
    }

    /// Maps `completed/total` work into the `[band_start, band_end]` slice of the overall range.
    pub(super) fn emit_band(&self, band_start: f64, band_end: f64, completed: u64, total: u64) {
        let fraction = if total == 0 {
            1.0
        } else {
            (completed.min(total) as f64) / (total as f64)
        };
        self.emit_overall(band_start + fraction * (band_end - band_start));
    }

    /// Emits a `patch-create` running event at `percent`, deduplicated to whole-percent advances so
    /// the bar moves forward monotonically across phases.
    pub(super) fn emit_overall(&self, percent: f64) {
        let percent = (percent.floor() as i32).clamp(0, 100);
        if percent <= self.last_percent.get() {
            return;
        }
        self.last_percent.set(percent);
        let execution = self.execution.borrow();
        self.context.emit(ProgressEvent {
            command: "patch-create".to_string(),
            family: OperationFamily::Patch,
            format: Some(self.format.to_string()),
            stage: "create".to_string(),
            label: format!("creating {} patch", self.format),
            percent: Some(percent as f32),
            status: OperationStatus::Running,
            ..ProgressEvent::from_thread_execution(Some(&*execution))
        });
    }
}

/// Overall-range bands for each create phase. The secondary LZMA recode dominates for large
/// patches, so it owns the widest slice. The app-header baseline is normally not materialized
/// (its size is computed analytically); when it rarely wins it borrows the finalize slice.
pub(super) const CREATE_ENCODE_BAND_END: f64 = 35.0;
pub(super) const CREATE_SECONDARY_RECODE_BAND_END: f64 = 95.0;
pub(super) const CREATE_FINALIZE_PERCENT: f64 = 98.0;
/// Encode band end when no secondary recode runs but the uncompressed app-header baseline is still
/// written as the output (e.g. `--xdelta-secondary none`): the diff and that write split the bar.
pub(super) const CREATE_NO_SECONDARY_ENCODE_BAND_END: f64 = 60.0;

/// The band of the overall create range a recode pass (app-header rewrite or secondary compression)
/// occupies. Threaded through [`recode_loaded_patch_with_xdelta_options`] so it can report per-window.
pub(super) struct CreateRecodeProgress<'a> {
    progress: &'a CreateProgress<'a>,
    band_start: f64,
    band_end: f64,
}

/// The band of the overall create range the window diff occupies.
pub(super) struct CreateEncodeProgress<'a> {
    progress: &'a CreateProgress<'a>,
    band_start: f64,
    band_end: f64,
}

impl CreateEncodeProgress<'_> {
    fn emit(&self, completed: u64, total: u64) {
        self.progress
            .emit_band(self.band_start, self.band_end, completed, total);
    }

    /// Splits the band in two. The first part is `share` of its width.
    fn split(&self, share: f64) -> (Self, Self) {
        let middle = self.band_start + (self.band_end - self.band_start) * share;
        let part = |band_start, band_end| CreateEncodeProgress {
            progress: self.progress,
            band_start,
            band_end,
        };
        (part(self.band_start, middle), part(middle, self.band_end))
    }
}

/// Share of the diff's progress band that reading the original for moved data takes.
const INDEX_PROGRESS_SHARE: f64 = 0.25;

/// File inputs and window geometry shared by both window-encode loops.
pub(super) struct WindowEncodeInputs<'a> {
    source_path: &'a Path,
    target_path: &'a Path,
    source_len: u64,
    target_len: u64,
    window_size: usize,
    index: Option<&'a MovedDataIndex>,
    options: &'a CompressOptions,
    cancel: rom_weaver_core::CancellationToken,
}

impl<'a> WindowEncodeInputs<'a> {
    fn planner(&self) -> Result<WindowPlanner<'a>> {
        WindowPlanner::new(
            self.source_path,
            self.target_path,
            self.window_size,
            self.index,
        )
    }
}

/// Sequential single-threaded entry point. Produces output byte-identical to the parallel path;
/// retained for tests that exercise the encoder without an `OperationContext`.
#[cfg(test)]
pub(super) fn encode_patch_with_native_streaming(
    source_path: &Path,
    target_path: &Path,
    output_path: &Path,
    options: CompressOptions,
) -> Result<CreatedPatchCandidate> {
    encode_patch_native(source_path, target_path, output_path, options, None)
        .map(|(candidate, _execution)| candidate)
}

/// Create-command encode: fans the independent VCDIFF windows across the negotiated thread budget
/// with per-window progress. Returns the resolved [`ThreadExecution`] so the report reflects the
/// diff threading rather than the (often single-thread) secondary pass.
pub(super) fn encode_patch_create(
    source_path: &Path,
    target_path: &Path,
    output_path: &Path,
    options: CompressOptions,
    progress: &CreateEncodeProgress<'_>,
) -> Result<(CreatedPatchCandidate, ThreadExecution)> {
    encode_patch_native(
        source_path,
        target_path,
        output_path,
        options,
        Some(progress),
    )
}

pub(super) fn encode_patch_native(
    source_path: &Path,
    target_path: &Path,
    output_path: &Path,
    options: CompressOptions,
    progress: Option<&CreateEncodeProgress<'_>>,
) -> Result<(CreatedPatchCandidate, ThreadExecution)> {
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
    }

    let output_file = File::create(output_path).io_op(IoOp::Create, output_path)?;
    let writer = BufWriter::with_capacity(NATIVE_CHUNK_SIZE, output_file);
    let mut encoder = StreamEncoder::new(writer, options.checksum);
    if let Some(backend) = options.secondary.backend() {
        encoder.set_secondary_id(backend.id());
    }

    let source_len = fs::metadata(source_path)?.len();
    let target_len = fs::metadata(target_path)?.len();
    let window_size = options.window_size.max(64);

    // Only the create path negotiates threads; the streaming entry point stays single-threaded so
    // it never needs an `OperationContext`.
    let (execution, pool) = match progress {
        Some(progress) => {
            let window_count = usize::try_from(target_len.div_ceil(window_size as u64).max(1))
                .unwrap_or(usize::MAX);
            let (execution, pool) = progress
                .progress
                .context
                .build_pool(ThreadCapability::parallel(Some(window_count)))?;
            progress.progress.set_execution(&execution);
            (execution, Some(pool))
        }
        None => (
            ThreadCapability::single_threaded().negotiate(ThreadBudget::Fixed(1)),
            None,
        ),
    };

    // The streaming test entry point has no context, so it never cancels.
    let cancel = progress.map_or_else(rom_weaver_core::CancellationToken::new, |progress| {
        progress.progress.context.cancel().clone()
    });
    // Each window reads all of an original that fits in one, so only a larger original needs the
    // index.
    let finds_moved_data = source_len > window_size as u64;
    let bands = progress.map(|progress| {
        progress.split(if finds_moved_data {
            INDEX_PROGRESS_SHARE
        } else {
            0.0
        })
    });
    let index = finds_moved_data
        .then(|| {
            MovedDataIndex::build(
                &mut File::open(source_path)?,
                source_len,
                &cancel,
                |completed| {
                    if let Some((progress, _)) = &bands {
                        progress.emit(completed, source_len);
                    }
                },
            )
        })
        .transpose()?;
    let progress = bands.as_ref().map(|(_, progress)| progress);

    let inputs = WindowEncodeInputs {
        source_path,
        target_path,
        source_len,
        target_len,
        window_size,
        index: index.as_ref(),
        options: &options,
        cancel,
    };
    if execution.used_parallelism {
        let pool = pool
            .as_ref()
            .expect("thread pool is present when parallelism is used");
        encode_windows_parallel(&mut encoder, &inputs, pool, &execution, progress)?;
    } else {
        encode_windows_sequential(&mut encoder, &inputs, progress)?;
    }
    if target_len == 0 {
        // A header with no windows is legal per RFC 3284, but xdelta3 refuses to decode it
        // ("nothing to output"); its own encoder writes one empty window for an empty target.
        debug!(
            source_len,
            checksum = options.checksum,
            "VCDIFF create: writing one empty window for an empty target"
        );
        let empty_window = build_native_window(&[], 0, &[], &options)?;
        encoder.write_raw_window(&empty_window)?;
    }

    let writer = encoder.finish()?;
    let output = writer.into_inner().map_err(|error| {
        RomWeaverError::Validation(format!(
            "native VCDIFF encoder failed to flush output: {}",
            error.into_error()
        ))
    })?;

    Ok((
        CreatedPatchCandidate {
            path: output_path.to_path_buf(),
            size: output.metadata()?.len(),
        },
        execution,
    ))
}

pub(super) fn encode_windows_sequential<W: Write>(
    encoder: &mut StreamEncoder<W>,
    inputs: &WindowEncodeInputs<'_>,
    progress: Option<&CreateEncodeProgress<'_>>,
) -> Result<()> {
    let mut planner = inputs.planner()?;
    let mut target_offset = 0_u64;

    loop {
        inputs.cancel.check()?;
        let Some(window) = planner.next_window()? else {
            break;
        };
        let encoded = build_native_window(
            &window.source,
            window.source_offset,
            &window.target,
            inputs.options,
        )?;
        encoder.write_raw_window(&encoded)?;
        target_offset = checked_add(
            target_offset,
            window.target.len() as u64,
            "encoded target offset",
        )?;
        if let Some(progress) = progress {
            progress.emit(target_offset, inputs.target_len);
        }
    }

    Ok(())
}

/// Encodes the VCDIFF windows in parallel: each window is self-contained, so the diff work fans
/// out while assembled bytes are written back in order. Source/target reads stay on the calling
/// thread (OPFS-safe in wasm) and only `effective_threads` windows are buffered at a time to
/// bound peak memory.
pub(super) fn encode_windows_parallel<W: Write>(
    encoder: &mut StreamEncoder<W>,
    inputs: &WindowEncodeInputs<'_>,
    pool: &SharedThreadPool,
    execution: &ThreadExecution,
    progress: Option<&CreateEncodeProgress<'_>>,
) -> Result<()> {
    let mut planner = inputs.planner()?;
    let mut target_offset = 0_u64;
    let batch_size = execution.effective_threads.max(1);
    debug!(
        effective_threads = execution.effective_threads,
        batch_size,
        window_size = inputs.window_size,
        source_len = inputs.source_len,
        target_len = inputs.target_len,
        "xdelta create parallel window encode start"
    );

    loop {
        inputs.cancel.check()?;
        let mut batch: Vec<PlannedWindow> = Vec::with_capacity(batch_size);
        while batch.len() < batch_size {
            let Some(window) = planner.next_window()? else {
                break;
            };
            target_offset = checked_add(
                target_offset,
                window.target.len() as u64,
                "encoded target offset",
            )?;
            batch.push(window);
        }
        if batch.is_empty() {
            break;
        }
        trace!(
            windows = batch.len(),
            target_offset_end = target_offset,
            "xdelta create encoding window batch"
        );

        let encoded_windows = pool.install(|| {
            batch
                .into_par_iter()
                .map(|window| {
                    inputs.cancel.check()?;
                    build_native_window(
                        &window.source,
                        window.source_offset,
                        &window.target,
                        inputs.options,
                    )
                })
                .collect::<Result<Vec<Vec<u8>>>>()
        })?;
        for encoded in &encoded_windows {
            encoder.write_raw_window(encoded)?;
        }
        if let Some(progress) = progress {
            progress.emit(target_offset, inputs.target_len);
        }
    }

    Ok(())
}

/// Create runs two independently parallelizable phases (window diff, secondary comparison); the
/// report describes whichever fanned out widest, so pick the execution with more effective threads.
pub(super) fn richer_thread_execution(a: ThreadExecution, b: ThreadExecution) -> ThreadExecution {
    if b.effective_threads > a.effective_threads {
        b
    } else {
        a
    }
}

/// Milliseconds since `start`, saturating to 0 if the clock went backwards. `SystemTime` is the
/// wasm-supported clock in this runtime.
pub(super) fn elapsed_ms(start: SystemTime) -> u64 {
    start
        .elapsed()
        .map(|elapsed| u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

/// Moves `from` onto `to`. Native builds prefer a metadata-only `rename`, while WASM copies the
/// file because browser-wasi-shim can report a cross-mount rename as successful without persisting
/// the destination to OPFS. The source temp file is consumed on either path.
pub(super) fn move_or_copy_file(from: &Path, to: &Path) -> Result<()> {
    #[cfg(target_arch = "wasm32")]
    {
        rom_weaver_core::copy_file_naming_paths(from, to)?;
        let _ = fs::remove_file(from);
        Ok(())
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        if fs::rename(from, to).is_ok() {
            return Ok(());
        }
        rom_weaver_core::copy_file_naming_paths(from, to)?;
        let _ = fs::remove_file(from);
        Ok(())
    }
}

pub(super) fn read_next_chunk(reader: &mut BufReader<File>, buffer: &mut Vec<u8>) -> Result<usize> {
    let capacity = buffer.capacity().max(buffer.len()).max(64);
    buffer.resize(capacity, 0);
    let total = rom_weaver_core::read_full(reader, &mut buffer[..capacity])?;
    buffer.truncate(total);
    Ok(total)
}

pub(super) fn read_source_window(
    source: &mut File,
    offset: u64,
    max_len: usize,
    source_len: u64,
) -> Result<Vec<u8>> {
    if offset >= source_len || max_len == 0 {
        return Ok(Vec::new());
    }
    let len = usize::try_from((source_len - offset).min(max_len as u64)).map_err(|_| {
        RomWeaverError::Validation("source window exceeded addressable memory".into())
    })?;
    let mut bytes = vec![0_u8; len];
    source.seek(SeekFrom::Start(offset))?;
    source.read_exact(&mut bytes)?;
    Ok(bytes)
}

/// Encodes a single VCDIFF window into its assembled section bytes. Pure and self-contained (no
/// shared encoder state), so it can run on a worker thread; the caller writes the returned bytes to
/// the stream encoder in window order.
pub(super) fn build_native_window(
    source: &[u8],
    source_offset: u64,
    target: &[u8],
    options: &CompressOptions,
) -> Result<Vec<u8>> {
    let source_window = if source.is_empty() {
        None
    } else {
        Some(SourceWindow {
            len: source.len() as u64,
            offset: source_offset,
        })
    };
    let instructions = if options.level == 0 {
        if target.is_empty() {
            Vec::new()
        } else {
            vec![Instruction::Add {
                len: target.len() as u32,
            }]
        }
    } else {
        let config = config::config_for_level(options.level);
        let raw = find_matches(config, source, target);
        split_invalid_merges(
            pipeline::optimize(&raw, target),
            source.len() as u64,
            target,
        )
    };

    let mut window = WindowEncoder::new(source_window, options.checksum);
    emit_native_instructions(&mut window, target, &instructions);
    let sections = window.finish_sections(Some(target));
    assemble_native_sections(sections, options)
}

/// Undoes two merges of `try_coalesce` in oxidelta 0.1.4 (`compress/pipeline.rs`). It joins `Run`s
/// of different bytes, though a `Run` carries one byte, and it joins a source `Copy` to a target
/// `Copy`, though a `Copy` MUST NOT cross `source_len`.
fn split_invalid_merges(
    instructions: Vec<Instruction>,
    source_len: u64,
    target: &[u8],
) -> Vec<Instruction> {
    let mut result = Vec::with_capacity(instructions.len());
    let mut target_pos = 0_usize;
    for instruction in instructions {
        let (len, is_run) = match instruction {
            Instruction::Run { len } => (len as usize, true),
            Instruction::Add { len } | Instruction::Copy { len, .. } => (len as usize, false),
        };
        let covered = &target[target_pos..target_pos + len];
        target_pos += len;
        if !is_run {
            match instruction {
                Instruction::Copy { len, addr, mode }
                    if addr < source_len && addr + u64::from(len) > source_len =>
                {
                    let source_part = (source_len - addr) as u32;
                    result.push(Instruction::Copy {
                        len: source_part,
                        addr,
                        mode,
                    });
                    result.push(Instruction::Copy {
                        len: len - source_part,
                        addr: source_len,
                        mode,
                    });
                }
                _ => result.push(instruction),
            }
            continue;
        }
        result.extend(
            covered
                .chunk_by(|left, right| left == right)
                .map(|run| Instruction::Run {
                    len: run.len() as u32,
                }),
        );
    }
    result
}

pub(super) fn assemble_native_sections(
    sections: WindowSections,
    options: &CompressOptions,
) -> Result<Vec<u8>> {
    if let Some(backend) = options.secondary.backend() {
        let (data_section, inst_section, addr_section, del_ind) = secondary::compress_sections(
            backend.as_ref(),
            &sections.data_section,
            &sections.inst_section,
            &sections.addr_section,
        )?;
        return Ok(WindowSections {
            source_window: sections.source_window,
            target_len: sections.target_len,
            checksum: sections.checksum,
            data_section,
            inst_section,
            addr_section,
        }
        .assemble(del_ind));
    }

    Ok(sections.assemble(0))
}

pub(super) fn emit_native_instructions(
    window: &mut WindowEncoder,
    target: &[u8],
    instructions: &[Instruction],
) {
    let mut target_pos = 0_usize;
    for instruction in instructions {
        match *instruction {
            Instruction::Add { len } => {
                let len = len as usize;
                window.add(&target[target_pos..target_pos + len]);
                target_pos += len;
            }
            Instruction::Copy { len, addr, .. } => {
                window.copy_with_auto_mode(len, addr);
                target_pos += len as usize;
            }
            Instruction::Run { len } => {
                let byte = target[target_pos];
                window.run(len, byte);
                target_pos += len as usize;
            }
        }
    }
}

pub(super) fn load_patch_for_xdelta_recode(
    baseline_patch_path: &Path,
) -> Result<LoadedXdeltaRecodePatch> {
    let mut reader = BufReader::new(File::open(baseline_patch_path)?);
    let parsed = parse_patch(&mut reader)?;
    if parsed.custom_code_table.is_some() {
        return Err(RomWeaverError::Validation(
            "native VCDIFF secondary recoder does not support custom code tables".into(),
        ));
    }

    Ok(LoadedXdeltaRecodePatch {
        parsed,
        path: baseline_patch_path.to_path_buf(),
    })
}

#[cfg(test)]
pub(super) fn recode_patch_with_xdelta_options(
    baseline_patch_path: &Path,
    output_path: &Path,
    secondary_compressor_id: Option<u8>,
    app_header: Option<&[u8]>,
) -> Result<CreatedPatchCandidate> {
    let loaded = load_patch_for_xdelta_recode(baseline_patch_path)?;
    recode_loaded_patch_with_xdelta_options(
        &loaded,
        output_path,
        secondary_compressor_id,
        app_header,
        None,
    )
}

pub(super) fn read_xdelta_recode_window_sections<R: Read + Seek>(
    reader: &mut R,
    window: &WindowIndex,
) -> Result<XdeltaRecodeWindowSections> {
    Ok(XdeltaRecodeWindowSections {
        data: read_section(reader, window.data_start, window.data_len)?,
        inst: read_section(reader, window.inst_start, window.inst_len)?,
        addr: read_section(reader, window.addr_start, window.addr_len)?,
    })
}

pub(super) fn recode_loaded_patch_with_xdelta_options(
    baseline_patch: &LoadedXdeltaRecodePatch,
    output_path: &Path,
    secondary_compressor_id: Option<u8>,
    app_header: Option<&[u8]>,
    progress: Option<&CreateRecodeProgress<'_>>,
) -> Result<CreatedPatchCandidate> {
    ensure_supported_secondary_compressor(secondary_compressor_id)?;
    if secondary_compressor_id.is_some() && baseline_patch.parsed.secondary_compressor_id.is_some()
    {
        return Err(RomWeaverError::Validation(
            "native VCDIFF secondary recoder expected an uncompressed baseline patch".into(),
        ));
    }
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
    }

    let output_file = File::create(output_path).io_op(IoOp::Create, output_path)?;
    let mut recoded = BufWriter::with_capacity(NATIVE_CHUNK_SIZE, output_file);
    let mut lzma_encoders = if secondary_compressor_id == Some(XDELTA_LZMA_SECONDARY_ID) {
        Some(XdeltaLzmaSectionEncoders::new()?)
    } else {
        None
    };
    recoded.write_all(&VCDIFF_MAGIC_BYTES)?;
    recoded.write_all(&[VCDIFF_VERSION_STANDARD])?;
    let mut header_flags = 0u8;
    if secondary_compressor_id.is_some() {
        header_flags |= HDR_SECONDARY;
    }
    if app_header.is_some() {
        header_flags |= HDR_APP_HEADER;
    }
    recoded.write_all(&[header_flags])?;
    if let Some(id) = secondary_compressor_id {
        recoded.write_all(&[id])?;
    }
    if let Some(header) = app_header {
        write_varint_raw(&mut recoded, header.len() as u64)?;
        recoded.write_all(header)?;
    }

    let total_windows = baseline_patch.parsed.windows.len() as u64;
    let mut patch_reader = BufReader::new(File::open(&baseline_patch.path)?);
    for (window_index, window) in baseline_patch.parsed.windows.iter().enumerate() {
        let sections = read_xdelta_recode_window_sections(&mut patch_reader, window)?;
        let (data_out, data_comp, inst_out, inst_comp, addr_out, addr_comp) =
            if let Some(encoders) = lzma_encoders.as_mut() {
                let (data_out, data_comp) = encoders.encode_data(&sections.data)?;
                let (inst_out, inst_comp) = encoders.encode_inst(&sections.inst)?;
                let (addr_out, addr_comp) = encoders.encode_addr(&sections.addr)?;
                (
                    data_out, data_comp, inst_out, inst_comp, addr_out, addr_comp,
                )
            } else {
                let (data_out, data_comp) = recode_window_section(
                    &sections.data,
                    secondary_compressor_id,
                    DjwSectionKind::Data,
                )?;
                let (inst_out, inst_comp) = recode_window_section(
                    &sections.inst,
                    secondary_compressor_id,
                    DjwSectionKind::Inst,
                )?;
                let (addr_out, addr_comp) = recode_window_section(
                    &sections.addr,
                    secondary_compressor_id,
                    DjwSectionKind::Addr,
                )?;
                (
                    data_out, data_comp, inst_out, inst_comp, addr_out, addr_comp,
                )
            };

        let delta_indicator = recode_delta_indicator(
            window.delta_indicator,
            data_comp,
            inst_comp,
            addr_comp,
            secondary_compressor_id,
        );

        let delta_len = recoded_delta_len(
            window,
            data_out.len() as u64,
            inst_out.len() as u64,
            addr_out.len() as u64,
        )?;

        recoded.write_all(&[window_win_indicator(window)])?;
        if window.source_kind.is_some() {
            write_varint_raw(&mut recoded, window.source_segment_size)?;
            write_varint_raw(&mut recoded, window.source_segment_position)?;
        }
        write_varint_raw(&mut recoded, delta_len)?;
        write_varint_raw(&mut recoded, window.target_window_size)?;
        recoded.write_all(&[delta_indicator])?;
        write_varint_raw(&mut recoded, data_out.len() as u64)?;
        write_varint_raw(&mut recoded, inst_out.len() as u64)?;
        write_varint_raw(&mut recoded, addr_out.len() as u64)?;
        if let Some(checksum) = window.checksum {
            recoded.write_all(&checksum.to_be_bytes())?;
        }
        recoded.write_all(&data_out)?;
        recoded.write_all(&inst_out)?;
        recoded.write_all(&addr_out)?;
        if let Some(progress) = progress {
            progress.progress.emit_band(
                progress.band_start,
                progress.band_end,
                window_index as u64 + 1,
                total_windows,
            );
        }
    }

    recoded.flush()?;
    let output_file = recoded.into_inner().map_err(|error| {
        RomWeaverError::Validation(format!(
            "native VCDIFF secondary recoder failed to flush output: {}",
            error.into_error()
        ))
    })?;
    Ok(CreatedPatchCandidate {
        path: output_path.to_path_buf(),
        size: output_file.metadata()?.len(),
    })
}

pub(super) fn recode_window_section(
    section: &[u8],
    secondary_compressor_id: Option<u8>,
    section_kind: DjwSectionKind,
) -> Result<(Cow<'_, [u8]>, bool)> {
    match secondary_compressor_id {
        Some(XDELTA_DJW_SECONDARY_ID) => maybe_compress_xdelta_djw_section(section, section_kind),
        Some(XDELTA_FGK_SECONDARY_ID) => maybe_compress_xdelta_fgk_section(section),
        _ => Ok((Cow::Borrowed(section), false)),
    }
}

/// Computes, from window metadata alone (no I/O), the exact byte size the uncompressed app-header
/// baseline would have if materialized by [`recode_loaded_patch_with_xdelta_options`] with no
/// secondary compressor - so `create` can compare it against candidates without a full-patch
/// rewrite. `create_xdelta_appheader_baseline_size_matches_materialized` guards the formula
/// against serialization drift.
pub(super) fn measure_appheader_baseline_size(
    baseline_patch: &LoadedXdeltaRecodePatch,
    app_header: &[u8],
) -> Result<u64> {
    // File header: magic (3) + version (1) + flags (1) + app-header length varint + app-header bytes.
    // No secondary id is written for the uncompressed baseline.
    let mut total = checked_add(
        5,
        checked_add(
            varint_len(app_header.len() as u64) as u64,
            app_header.len() as u64,
            "app-header baseline file header size",
        )?,
        "app-header baseline file header size",
    )?;
    for window in &baseline_patch.parsed.windows {
        let delta_len =
            recoded_delta_len(window, window.data_len, window.inst_len, window.addr_len)?;
        // win_indicator (1) + delta length varint + the delta encoding itself.
        let mut window_len = checked_add(
            1,
            checked_add(
                varint_len(delta_len) as u64,
                delta_len,
                "app-header baseline window size",
            )?,
            "app-header baseline window size",
        )?;
        if window.source_kind.is_some() {
            window_len = checked_add(
                window_len,
                checked_add(
                    varint_len(window.source_segment_size) as u64,
                    varint_len(window.source_segment_position) as u64,
                    "app-header baseline window source size",
                )?,
                "app-header baseline window size",
            )?;
        }
        total = checked_add(total, window_len, "app-header baseline size")?;
    }
    Ok(total)
}

pub(super) fn recoded_delta_len(
    window: &WindowIndex,
    data_len: u64,
    inst_len: u64,
    addr_len: u64,
) -> Result<u64> {
    let header_len = checked_add(
        varint_len(window.target_window_size) as u64,
        checked_add(
            1,
            checked_add(
                varint_len(data_len) as u64,
                checked_add(
                    varint_len(inst_len) as u64,
                    varint_len(addr_len) as u64,
                    "delta header size",
                )?,
                "delta header size",
            )?,
            "delta header size",
        )?,
        "delta header size",
    )?;
    let section_len = checked_add(
        data_len,
        checked_add(inst_len, addr_len, "delta section size")?,
        "delta section size",
    )?;
    let checksum_len = if window.checksum.is_some() { 4 } else { 0 };
    checked_add(
        checked_add(header_len, checksum_len, "delta encoding size")?,
        section_len,
        "delta encoding size",
    )
}

pub(super) fn varint_len(mut value: u64) -> usize {
    if value == 0 {
        return 1;
    }

    let mut len = 0usize;
    while value > 0 {
        len += 1;
        value /= 128;
    }
    len
}

pub(super) fn write_varint_raw<W: Write>(writer: &mut W, value: u64) -> Result<()> {
    let mut encoded = [0u8; 10];
    let mut len = 0usize;
    encode_base128(value, |byte| {
        encoded[len] = byte;
        len += 1;
    });
    writer.write_all(&encoded[..len])?;
    Ok(())
}

pub(super) fn recode_delta_indicator(
    original_indicator: u8,
    data_comp: bool,
    inst_comp: bool,
    addr_comp: bool,
    secondary_compressor_id: Option<u8>,
) -> u8 {
    if secondary_compressor_id.is_none() {
        return original_indicator;
    }
    let mut indicator = 0u8;
    if data_comp {
        indicator |= DELTA_DATA_COMP;
    }
    if inst_comp {
        indicator |= DELTA_INST_COMP;
    }
    if addr_comp {
        indicator |= DELTA_ADDR_COMP;
    }
    indicator
}

/// Separates the xdelta3 `target//source/` filename fields from the rom-weaver tag. When decoding,
/// xdelta3 copies the header into a NUL-terminated string, so everything after the NUL is ignored;
/// a visible fifth field would instead make it warn about an unrecognized external compression ID
/// on every decode. `xdelta3 printhdr` still writes the raw header bytes, tag included.
pub(super) const XDELTA_APP_HEADER_TAG_SEPARATOR: u8 = 0;

/// Xdelta producer tag, such as `rom-weaver 0.23.0`, or `rom-weaver` when the version is unknown.
pub(super) fn xdelta_app_header_producer_tag() -> String {
    match rom_weaver_core::app_version() {
        Some(version) => format!("rom-weaver {version}"),
        None => "rom-weaver".to_owned(),
    }
}

pub(super) fn build_default_xdelta_app_header(source_path: &Path, target_path: &Path) -> Vec<u8> {
    let source = xdelta_app_header_name_component(source_path);
    let target = xdelta_app_header_name_component(target_path);
    let mut header = format!("{target}//{source}/").into_bytes();
    header.push(XDELTA_APP_HEADER_TAG_SEPARATOR);
    header.extend_from_slice(xdelta_app_header_producer_tag().as_bytes());
    header
}

pub(super) fn xdelta_app_header_name_component(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("-")
        .to_string()
}

pub(super) fn maybe_compress_xdelta_djw_section(
    section: &[u8],
    section_kind: DjwSectionKind,
) -> Result<(Cow<'_, [u8]>, bool)> {
    if section.is_empty() {
        return Ok((Cow::Borrowed(section), false));
    }

    let compressed = xdelta_djw_compress(section, section_kind)?;
    let mut candidate = Vec::new();
    encode_varint_raw(&mut candidate, section.len() as u64);
    candidate.extend_from_slice(&compressed);

    if xdelta_secondary_candidate_is_efficient(section.len(), candidate.len()) {
        Ok((Cow::Owned(candidate), true))
    } else {
        Ok((Cow::Borrowed(section), false))
    }
}

pub(super) fn maybe_compress_xdelta_fgk_section(section: &[u8]) -> Result<(Cow<'_, [u8]>, bool)> {
    if section.len() < XDELTA_SECONDARY_MIN_INPUT {
        return Ok((Cow::Borrowed(section), false));
    }

    let compressed = xdelta_fgk_compress(section)?;
    let mut candidate = Vec::new();
    encode_varint_raw(&mut candidate, section.len() as u64);
    candidate.extend_from_slice(&compressed);

    if xdelta_secondary_candidate_is_efficient(section.len(), candidate.len()) {
        Ok((Cow::Owned(candidate), true))
    } else {
        Ok((Cow::Borrowed(section), false))
    }
}

pub(super) fn xdelta_secondary_candidate_is_efficient(
    original_size: usize,
    candidate_size: usize,
) -> bool {
    candidate_size < original_size.saturating_sub(XDELTA_SECONDARY_MIN_SAVINGS)
}

#[cfg(test)]
mod audit_alloc_guard_tests {
    use super::vcdiff_output_size;

    fn push_varint(out: &mut Vec<u8>, mut value: u64) {
        if value == 0 {
            out.push(0);
            return;
        }
        let mut groups = Vec::new();
        while value > 0 {
            groups.push((value % 128) as u8);
            value /= 128;
        }
        for index in (0..groups.len()).rev() {
            let last = index == 0;
            out.push(if last {
                groups[index]
            } else {
                groups[index] | 0x80
            });
        }
    }

    /// Sections running past the end of the patch must be rejected at parse time,
    /// not trusted into an oversized `read_section` allocation downstream.
    #[test]
    fn oversized_window_extent_is_rejected() {
        let huge_data_len: u64 = 1_000_000_000;

        // Header bytes after `delta_encoding_len`: target_window_size(1) +
        // delta_indicator(1) + data_len(5) + inst_len(1) + addr_len(1) = 9.
        let mut section_header = Vec::new();
        push_varint(&mut section_header, 16); // target_window_size
        section_header.push(0); // delta_indicator
        push_varint(&mut section_header, huge_data_len); // data_len
        push_varint(&mut section_header, 1); // inst_len
        push_varint(&mut section_header, 1); // addr_len

        let delta_encoding_len = section_header.len() as u64 + huge_data_len + 1 + 1;

        let mut patch = vec![0xD6, 0xC3, 0xC4, 0x00, 0x00, 0x00];
        push_varint(&mut patch, delta_encoding_len);
        patch.extend_from_slice(&section_header);

        let error = vcdiff_output_size(&patch).expect_err("oversized window must be rejected");
        let message = error.to_string();
        assert!(
            message.contains("window sections end at offset"),
            "unexpected error: {message}"
        );
    }
}

#[cfg(test)]
mod recode_progress_tests {
    use super::*;
    use crate::test_support::finishes_within_deadline;
    use rom_weaver_core::RecordingProgressSink;

    /// `CreateRecodeProgress` fields are private to this module, so the recode band is checked here.
    #[test]
    fn recode_reports_each_completed_window_across_its_band() {
        finishes_within_deadline(|| {
            let temp = std::env::temp_dir()
                .join(format!("rom-weaver-recode-progress-{}", std::process::id()));
            fs::create_dir_all(&temp).expect("create temp dir");
            let source_path = temp.join("source.bin");
            let target_path = temp.join("target.bin");
            let baseline_path = temp.join("baseline.vcdiff");
            let recoded_path = temp.join("recoded.xdelta");
            let source: Vec<u8> = (0..=255u8).collect();
            let mut target = source.clone();
            target[100] ^= 0xFF;
            fs::write(&source_path, &source).expect("write source");
            fs::write(&target_path, &target).expect("write target");
            let options = CompressOptions {
                window_size: 64,
                ..create_native_compress_options(&XDELTA, false)
            };
            encode_patch_native(&source_path, &target_path, &baseline_path, options, None)
                .expect("encode baseline");
            let baseline = load_patch_for_xdelta_recode(&baseline_path).expect("load baseline");
            assert_eq!(baseline.parsed.windows.len(), 4);

            let sink = Arc::new(RecordingProgressSink::default());
            let context = crate::test_support::test_context_with_sink(1, sink.clone());
            let progress = CreateProgress::new(&context, "xdelta");
            recode_loaded_patch_with_xdelta_options(
                &baseline,
                &recoded_path,
                None,
                Some(b"header"),
                Some(&CreateRecodeProgress {
                    progress: &progress,
                    band_start: 0.0,
                    band_end: 100.0,
                }),
            )
            .expect("recode");

            let percents: Vec<_> = sink.snapshot().iter().map(|event| event.percent).collect();
            assert_eq!(percents, [Some(25.0), Some(50.0), Some(75.0), Some(100.0)]);
            let _ = fs::remove_dir_all(&temp);
        });
    }

    #[test]
    fn djw_section_is_left_uncompressed_when_too_small_to_shrink() {
        finishes_within_deadline(|| {
            for len in 0..XDELTA_SECONDARY_MIN_INPUT {
                for section in [vec![0_u8; len], (0..len as u8).collect::<Vec<_>>()] {
                    let (out, compressed) =
                        maybe_compress_xdelta_djw_section(&section, DjwSectionKind::Data)
                            .expect("small section");
                    assert!(!compressed, "len {len}");
                    assert_eq!(out.as_ref(), section.as_slice());
                }
            }
        });
    }
}
