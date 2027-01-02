//! `extract` for `.cue` and `.gdi` sheets: rewrite a disc's tracks as one BIN, or one file per
//! track. The sheet is read into the same [`DiscLayout`] that CHD create uses. The CHD extract
//! writers write it. A merged BIN then matches one extracted from a CHD of the disc.

use super::*;
use rom_weaver_core::{
    ContainerCapabilities, ContainerHandler, ContainerHandlerRegistration, CreateSupport,
    DiscSheetKind, detect_disc_sheet, enumerate_disc_sheet_file_names, enumerate_disc_sheet_refs,
    paths_refer_to_same_file, traced_container_handler,
};

pub(crate) const CUE_SHEET: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Container,
    name: "cue",
    aliases: &[],
    extensions: &[".cue"],
};

pub(crate) const GDI_SHEET: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Container,
    name: "gdi",
    aliases: &[],
    extensions: &[".gdi"],
};

const DREAMCAST_MERGE_WARNING: &str = "some Dreamcast emulators may only load a GDI with one file \
     per track; use --split-bin to write one file per track";
const MISSING_PREGAP_SPLIT_WARNING: &str = "this CUE has no INDEX 00; each audio gap stays at the \
     end of the track before it, so the split BINs may not match Redump checksums";

/// The files one sheet rewrite produced.
pub(crate) struct SheetOutputs {
    sheet_path: PathBuf,
    pub(crate) produced_outputs: Vec<PathBuf>,
    pub(crate) output_checksums: Vec<ExtractedFileChecksum>,
    pub(crate) warnings: Vec<&'static str>,
}

/// Split the disc of the CUE at `request.source` into `request.out_dir`, one BIN per track.
pub(crate) fn split_cue_disc(
    request: &ContainerExtractRequest,
    context: &OperationContext,
) -> Result<SheetOutputs> {
    let handler = DiscSheetHandler {
        kind: DiscSheetKind::Cue,
        descriptor: &CUE_SHEET,
    };
    let execution = context.plan_threads(ThreadCapability::parallel(None));
    handler.write(request, context, &execution)
}

/// The handler that extracts `source`, when it is a disc sheet. Sheets are not in the container
/// registry. Probing, ingest, and create MUST keep treating them as plain files.
pub fn disc_sheet_extract_handler(source: &Path) -> Option<Arc<dyn ContainerHandler>> {
    let kind = detect_disc_sheet(source)?;
    let descriptor = match kind {
        DiscSheetKind::Cue => &CUE_SHEET,
        DiscSheetKind::Gdi => &GDI_SHEET,
    };
    Some(traced_container_handler(
        Arc::new(DiscSheetHandler { kind, descriptor }),
        ContainerHandlerRegistration {
            descriptor,
            capabilities: ContainerCapabilities {
                probe_details: false,
                extract: true,
                create: false,
                extract_threads: ThreadCapability::parallel(None),
                create_threads: ThreadCapability::single_threaded(),
            },
            is_single_payload_codec_container: false,
            create_support: CreateSupport::ExtractOnly {
                supported_create_formats: crate::supported_create_formats_text(),
            },
        },
    ))
}

struct DiscSheetHandler {
    kind: DiscSheetKind,
    descriptor: &'static FormatDescriptor,
}

/// A parsed sheet and what the writers need to know about it beyond its layout.
struct SheetDisc {
    layout: DiscLayout,
    /// The GD-ROM high-density area's first track, kept as a `REM` line in a written cue.
    high_density_first: Option<u32>,
    /// Distinct track files the sheet names.
    track_files: Vec<PathBuf>,
    /// Every name the sheet declares. None of these files may be overwritten.
    source_files: Vec<PathBuf>,
}

impl DiscSheetHandler {
    fn load(&self, source: &Path) -> Result<SheetDisc> {
        let directory = source.parent().unwrap_or_else(|| Path::new("."));
        let track_files: Vec<PathBuf> = enumerate_disc_sheet_refs(source)?
            .referenced_files
            .iter()
            .map(|name| directory.join(name))
            .collect();
        let missing: Vec<String> = track_files
            .iter()
            .filter(|path| !path.is_file())
            .map(|path| format!("`{}`", path.display()))
            .collect();
        if !missing.is_empty() {
            return Err(RomWeaverError::Validation(format!(
                "disc sheet `{}` is missing track files: {}",
                source.display(),
                missing.join(", ")
            )));
        }
        let chd = ChdContainerHandler;
        let (layout, high_density_first) = match self.kind {
            DiscSheetKind::Cue => {
                let (tracks, high_density_first) = chd.resolve_cue_tracks(source)?;
                let mut layout = DiscLayout {
                    kind: DiscKind::CdRom,
                    tracks,
                };
                layout.apply_cd_track_padding();
                (layout, high_density_first)
            }
            DiscSheetKind::Gdi => {
                let layout = chd.parse_gdi_file(source)?;
                let high_density_first = first_high_density_track(&layout);
                (layout, high_density_first)
            }
        };
        // `track_files` drops case variants, which can be different files.
        let source_files = enumerate_disc_sheet_file_names(source)?
            .iter()
            .map(|name| directory.join(name))
            .collect();
        Ok(SheetDisc {
            layout,
            high_density_first,
            track_files,
            source_files,
        })
    }

    /// A split GDI stays a GDI; every other rewrite writes a cue.
    fn writes_gdi(&self, request: &ContainerExtractRequest) -> bool {
        self.kind == DiscSheetKind::Gdi && request.split_bin
    }

    fn planned_outputs(
        &self,
        disc: &SheetDisc,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<Vec<PathBuf>> {
        let chd = ChdContainerHandler;
        let stem = &context.output_stem(&request.source);
        let (outputs, selection_requested) = if self.writes_gdi(request) {
            let plan = chd.plan_gd_selection(&disc.layout, request, stem)?;
            (
                gd_plan_outputs(request, stem, &plan),
                plan.selection_requested,
            )
        } else {
            let plan = chd.plan_cd_selection(&disc.layout, request, stem)?;
            (
                cd_plan_outputs(request, stem, &plan),
                plan.selection_requested,
            )
        };
        ensure_disc_outputs_produced(request, selection_requested, &outputs, self.descriptor.name)?;
        for output in &outputs {
            request.ensure_output_is_not_source(output)?;
            if output.exists()
                && disc
                    .source_files
                    .iter()
                    .any(|track| paths_refer_to_same_file(track, output))
            {
                return Err(RomWeaverError::Validation(format!(
                    "refusing to write `{}` over a track of its own source disc; choose a different output directory",
                    output.display()
                )));
            }
        }
        Ok(outputs)
    }

    fn write(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
        execution: &ThreadExecution,
    ) -> Result<SheetOutputs> {
        let chd = ChdContainerHandler;
        let disc = self.load(&request.source)?;
        self.planned_outputs(&disc, request, context)?;
        let logical_bytes = disc.layout.logical_bytes()?;
        debug!(
            source = %request.source.display(),
            tracks = disc.layout.tracks.len(),
            split_bin = request.split_bin,
            logical_bytes,
            "disc sheet extract start"
        );
        fs::create_dir_all(&request.out_dir)?;
        let stem = &context.output_stem(&request.source);
        let extract_progress = chd.progress_bytes_callback(
            context,
            execution,
            (self.descriptor.name, "extract"),
            "extract",
            logical_bytes,
            format!("extracting `{}`", self.descriptor.name),
        );
        let cleanup = ChdOutputCleanup::new();
        let inputs = CdExtractInputs {
            frames: DiscFrames::Sheet {
                high_density_first: disc.high_density_first,
            },
            layout: &disc.layout,
            request,
            context,
            execution,
            extract_progress: &extract_progress,
            allow_parallel_checksums: request.containing_archive.is_none(),
        };
        let (sheet_path, produced_outputs, output_checksums) = if self.writes_gdi(request) {
            let sheet_path = request.out_dir.join(format!("{stem}.gdi"));
            let plan = chd.plan_gd_selection(&disc.layout, request, stem)?;
            let (_, produced, checksums) =
                chd.write_gd_outputs(&inputs, &plan, &sheet_path, &cleanup)?;
            (sheet_path, produced, checksums)
        } else {
            let sheet_path = request.out_dir.join(format!("{stem}.cue"));
            let plan = chd.plan_cd_selection(&disc.layout, request, stem)?;
            let outcome = chd.build_cd_extract_result(&inputs, &plan, &sheet_path, &cleanup)?;
            (
                sheet_path,
                outcome.produced_outputs,
                outcome.output_checksums,
            )
        };
        cleanup.commit();
        Ok(SheetOutputs {
            sheet_path,
            produced_outputs,
            output_checksums,
            warnings: self.warnings(&disc, request),
        })
    }

    fn warnings(&self, disc: &SheetDisc, request: &ContainerExtractRequest) -> Vec<&'static str> {
        let tracks = &disc.layout.tracks;
        // Fewer files than tracks: at least one file holds several tracks.
        let has_shared_file = disc.track_files.len() < tracks.len();
        let mut warnings = Vec::new();
        if !request.split_bin && disc.high_density_first.is_some() && disc.track_files.len() > 1 {
            warnings.push(DREAMCAST_MERGE_WARNING);
        }
        if request.split_bin
            && self.kind == DiscSheetKind::Cue
            && has_shared_file
            && !tracks.iter().any(|track| track.pregap_has_data)
        {
            warnings.push(MISSING_PREGAP_SPLIT_WARNING);
        }
        warnings
    }
}

fn first_high_density_track(layout: &DiscLayout) -> Option<u32> {
    let mut physframeofs = 0_u32;
    for track in &layout.tracks {
        if physframeofs >= ChdContainerHandler::GD_HIGH_DENSITY_START_LBA {
            return Some(track.number);
        }
        physframeofs = physframeofs.saturating_add(track.frames - track.align_pad_frames);
    }
    None
}

impl ContainerHandlerOperations for DiscSheetHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.descriptor
    }

    fn probe_details(
        &self,
        _request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<OperationReport> {
        Err(RomWeaverError::Validation(
            "disc sheets have no container details".to_string(),
        ))
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(self
            .list_entry_records(request, context)?
            .into_iter()
            .map(|entry| entry.path)
            .collect())
    }

    fn list_entry_records(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        let disc = self.load(&request.source)?;
        let chd = ChdContainerHandler;
        let stem = &context.output_stem(&request.source);
        let sheet_extension = if self.kind == DiscSheetKind::Gdi && request.split_bin {
            "gdi"
        } else {
            "cue"
        };
        let track_bytes = |track: &DiscTrack| {
            u64::from(track.frames.saturating_sub(track.pad_frames))
                .saturating_mul(track.mode.data_bytes() as u64)
        };
        let mut entries = vec![ContainerListEntry {
            path: format!("{stem}.{sheet_extension}"),
            size: None,
        }];
        if request.split_bin {
            entries.extend(disc.layout.tracks.iter().map(|track| ContainerListEntry {
                path: chd.track_output_name(stem, track.number),
                size: Some(track_bytes(track)),
            }));
        } else {
            let merged = merged_bin_layout(&disc.layout, disc.high_density_first)?;
            entries.push(ContainerListEntry {
                path: format!("{stem}.bin"),
                size: Some(merged.tracks.iter().map(track_bytes).sum()),
            });
        }
        Ok(entries)
    }

    fn validate_extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<()> {
        let disc = self.load(&request.source)?;
        self.planned_outputs(&disc, request, context)?
            .iter()
            .try_for_each(|output| request.check_output(output))
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let execution = context.plan_threads(ThreadCapability::parallel(None));
        let SheetOutputs {
            sheet_path,
            produced_outputs,
            output_checksums,
            warnings,
        } = self.write(request, context, &execution)?;

        let mut label = format!(
            "extracted `{}` to `{}` ({})",
            request.source.display(),
            sheet_path.display(),
            if request.split_bin {
                "one file per track"
            } else {
                "one BIN"
            }
        );
        for warning in &warnings {
            label.push_str("; warning=");
            label.push_str(warning);
        }
        let totals = written_output_totals(&produced_outputs);
        let mut report = disc_extract_report(
            (self.descriptor.name, label),
            &execution,
            &produced_outputs,
            totals,
            output_checksums,
        );
        if !warnings.is_empty() {
            let mut details = operation_report_details(&mut report);
            details.insert("warnings".to_string(), json!(warnings));
            report.details = Some(Value::Object(details));
        }
        Ok(report)
    }

    fn create(
        &self,
        _request: &ContainerCreateRequest,
        _context: &OperationContext,
    ) -> Result<OperationReport> {
        Err(crate::extract_only_create_error(self.descriptor.name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merging_warns_only_for_a_gd_rom_with_several_track_files() {
        let handler = DiscSheetHandler {
            kind: DiscSheetKind::Gdi,
            descriptor: &GDI_SHEET,
        };
        let warnings = |split_bin, high_density_first, files: usize| {
            let disc = SheetDisc {
                layout: DiscLayout {
                    kind: DiscKind::GdRom,
                    tracks: Vec::new(),
                },
                high_density_first,
                track_files: vec![PathBuf::from("track.bin"); files],
                source_files: Vec::new(),
            };
            let request = ContainerExtractRequest {
                source: PathBuf::from("game.gdi"),
                selections: Vec::new(),
                kind_filter: Default::default(),
                out_dir: PathBuf::from("."),
                split_bin,
                ignore_common_files: false,
                overwrite: false,
                parent: None,
                containing_archive: None,
            };
            handler.warnings(&disc, &request)
        };
        assert_eq!(warnings(false, Some(3), 2), [DREAMCAST_MERGE_WARNING]);
        assert!(warnings(true, Some(3), 2).is_empty());
        assert!(warnings(false, None, 2).is_empty());
        assert!(warnings(false, Some(3), 1).is_empty());
    }
}
