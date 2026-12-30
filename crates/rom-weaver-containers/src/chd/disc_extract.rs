use super::*;

#[path = "sheet_extract.rs"]
mod sheet_extract;
pub use sheet_extract::disc_sheet_extract_handler;
pub(crate) use sheet_extract::split_cue_disc;

/// Split tracks retain their checksum workers concurrently, so divide rather than duplicate the
/// operation budget. A one-thread share hashes inline and consumes no WASI worker slot.
pub(super) fn split_checksum_thread_budget(operation_threads: usize, output_count: usize) -> usize {
    (operation_threads / output_count.max(1)).max(1)
}

use crate::extract_support::{DiscThreadSplit, extract_thread_split};

/// Build one output's extract checksum on its [`DiscThreadSplit::checksum_threads`] share; an
/// unset share keeps the context's own checksum budget.
pub(super) fn create_split_extract_checksum(
    context: &OperationContext,
    split: &DiscThreadSplit,
    allow_parallel_checksums: bool,
) -> Result<Option<StreamingChecksum>> {
    match split.checksum_threads {
        Some(threads) if allow_parallel_checksums => {
            StreamingChecksum::new_parallel(context.extract_checksum_algorithms(), threads)
        }
        _ => create_extract_checksum(context, allow_parallel_checksums),
    }
}

/// Cook a CD/GD data-frame payload for extraction: audio sectors are byte-swapped (CHD stores
/// audio big-endian); data sectors pass through untouched.
fn cook_disc_frame_payload<'d>(track: &DiscTrack, data: &'d [u8]) -> Cow<'d, [u8]> {
    if track.mode == DiscTrackMode::Audio {
        let mut swapped = data.to_vec();
        track.mode.swap_audio_bytes(&mut swapped);
        Cow::Owned(swapped)
    } else {
        Cow::Borrowed(data)
    }
}

/// Per-frame track router shared by the CD single-bin, CD split-track, and GD-ROM extract loops.
/// A decoded frame stream is each track's data frames followed by its trailing pad frames; the
/// router owns the track cursor and the data/pad accounting, handing every *data* frame's payload
/// slice to `emit(track_index, track, data)` while pad frames only advance the cursor.
struct DiscFrameRouter<'a> {
    tracks: &'a [DiscTrack],
    track_index: usize,
    data_frames_remaining: u32,
    pad_frames_remaining: u32,
    processed_frames: u64,
}

impl<'a> DiscFrameRouter<'a> {
    fn new(tracks: &'a [DiscTrack]) -> Self {
        Self {
            tracks,
            track_index: 0,
            data_frames_remaining: 0,
            pad_frames_remaining: 0,
            processed_frames: 0,
        }
    }

    fn expected_frames(tracks: &[DiscTrack]) -> u64 {
        tracks.iter().fold(0_u64, |total, track| {
            total.saturating_add(u64::from(track.frames))
        })
    }

    fn route_frame<E>(&mut self, frame: &[u8], mut emit: E) -> Result<()>
    where
        E: FnMut(usize, &DiscTrack, &[u8]) -> Result<()>,
    {
        loop {
            if self.track_index >= self.tracks.len() {
                return Ok(());
            }
            if self.data_frames_remaining == 0 && self.pad_frames_remaining == 0 {
                let track = &self.tracks[self.track_index];
                self.data_frames_remaining = track.frames.saturating_sub(track.pad_frames);
                self.pad_frames_remaining = track.pad_frames;
            }
            if self.data_frames_remaining == 0 && self.pad_frames_remaining == 0 {
                self.track_index += 1;
                continue;
            }

            let track = &self.tracks[self.track_index];
            if self.data_frames_remaining > 0 {
                emit(self.track_index, track, &frame[..track.mode.data_bytes()])?;
                self.data_frames_remaining -= 1;
            } else {
                self.pad_frames_remaining -= 1;
            }
            if self.data_frames_remaining == 0 && self.pad_frames_remaining == 0 {
                self.track_index += 1;
            }
            self.processed_frames = self.processed_frames.saturating_add(1);
            break;
        }
        Ok(())
    }

    fn processed_frames(&self) -> u64 {
        self.processed_frames
    }

    fn finished(&self) -> bool {
        self.track_index == self.tracks.len()
    }
}

/// The most frames a GD-ROM holds, which bounds the gaps a merged BIN writes.
const GD_ROM_MAX_FRAMES: u32 = 549_150;

/// `layout` as one BIN holds it: each gap between tracks becomes data of the track before it, so
/// later tracks keep their addresses. The gap before the high-density area stays out, because
/// `REM HIGH-DENSITY AREA` marks it.
fn merged_bin_layout(layout: &DiscLayout, high_density_first: Option<u32>) -> Result<DiscLayout> {
    let mut merged = layout.clone();
    let mut gap_frames = 0_u32;
    let next_numbers = layout.tracks.iter().skip(1).map(|track| Some(track.number));
    // `zip` stops before the last track, which no gap follows.
    for (track, next_number) in merged.tracks.iter_mut().zip(next_numbers) {
        if high_density_first.is_some() && next_number == high_density_first {
            continue;
        }
        gap_frames = gap_frames.saturating_add(track.pad_frames - track.align_pad_frames);
        track.pad_frames = track.align_pad_frames;
    }
    if gap_frames > GD_ROM_MAX_FRAMES {
        return Err(RomWeaverError::Validation(format!(
            "the gaps between tracks hold {gap_frames} frames, more than a GD-ROM; use --split-bin"
        )));
    }
    Ok(merged)
}

/// The layout of the merged BIN that `frames` writes. A CHD extracts as chdman does, without the
/// gaps between tracks.
fn single_bin_layout<'a>(
    frames: &DiscFrames<'_>,
    layout: &'a DiscLayout,
) -> Result<Cow<'a, DiscLayout>> {
    Ok(match frames {
        DiscFrames::Chd(_) => Cow::Borrowed(layout),
        DiscFrames::Sheet { high_density_first } => {
            Cow::Owned(merged_bin_layout(layout, *high_density_first)?)
        }
    })
}

/// Resolved CD extract plan: which of the cue / single-bin / per-track outputs to
/// write, computed once up front so [`ChdContainerHandler::extract_cd`] reads as a
/// clear sequence of steps. `write_split_tracks` and `split_track_names` are
/// parallel to `layout.tracks` and are only populated when `single_bin` is false.
struct CdSelectionPlan {
    single_bin: bool,
    selection_requested: bool,
    write_cue: bool,
    write_single_bin: bool,
    single_bin_name: String,
    split_track_names: Vec<String>,
    write_split_tracks: Vec<bool>,
}

/// Where the writers read a disc's frames from.
#[derive(Clone, Copy)]
enum DiscFrames<'a> {
    Chd(&'a ChdReadSession),
    /// The track files the layout names. `high_density_first` becomes a `REM` line in the cue.
    Sheet {
        high_density_first: Option<u32>,
    },
}

impl DiscFrames<'_> {
    fn high_density_first(self) -> Option<u32> {
        match self {
            Self::Chd(_) => None,
            Self::Sheet { high_density_first } => high_density_first,
        }
    }
}

/// Read-only inputs shared by the CD single-bin and split-track writer paths,
/// grouped so those helpers take a single borrow instead of a long argument list.
struct CdExtractInputs<'a> {
    frames: DiscFrames<'a>,
    layout: &'a DiscLayout,
    request: &'a ContainerExtractRequest,
    context: &'a OperationContext,
    execution: &'a ThreadExecution,
    extract_progress: &'a Arc<dyn Fn(u64) + Send + Sync>,
    allow_parallel_checksums: bool,
}

/// Mutable accumulators threaded through the CD writer paths: the shared cue
/// writer plus the outputs/checksums and flags reported back to `extract_cd`.
struct CdExtractSink<'a> {
    cue_writer: &'a mut Option<BufWriter<File>>,
    produced_outputs: &'a mut Vec<PathBuf>,
    output_checksums: &'a mut Vec<ExtractedFileChecksum>,
    omitted_subcode: &'a mut bool,
    wrote_single_bin_output: &'a mut bool,
    cleanup: &'a ChdOutputCleanup,
}

/// A cue `TRACK` as parsed, before its byte span in the file is resolved.
#[derive(Clone, Debug)]
struct CuePendingTrack {
    number: u32,
    mode: DiscTrackMode,
    file_path: PathBuf,
    file_offset_base_bytes: u64,
    file_data_len_bytes: u64,
    index00_frames: Option<u32>,
    index01_frames: Option<u32>,
    pregap_frames: u32,
    postgap_frames: u32,
    swap_audio_on_read: bool,
}

/// The cue `FILE` that later `TRACK` directives read from.
#[derive(Clone, Debug)]
struct CuePendingFile {
    path: PathBuf,
    data_offset_bytes: u64,
    data_len_bytes: u64,
    swap_audio_on_read: bool,
}

/// A `.gdi` track line as parsed, before its padding to the next track is known.
#[derive(Clone, Debug)]
struct GdiPendingTrack {
    number: u32,
    physframeofs: u32,
    mode: DiscTrackMode,
    file_path: PathBuf,
    file_offset_bytes: u64,
    data_frames: u32,
    swap_audio_on_read: bool,
}

impl ChdContainerHandler {
    /// Resolve a cue sheet into unpadded CD-shaped tracks plus the number of the
    /// first track that falls inside a GD-ROM high-density area (when the sheet
    /// carries `REM HIGH-DENSITY AREA` markers). Callers frame the result as a CD
    /// (with implicit 4-frame padding) or synthesize a GD-ROM layout from it.
    pub(crate) fn resolve_cue_tracks(&self, path: &Path) -> Result<(Vec<DiscTrack>, Option<u32>)> {
        let (tracks, high_density_first) = self.parse_cue_pending_tracks(path)?;
        if tracks.is_empty() {
            return Err(RomWeaverError::Validation(format!(
                "cue `{}` did not define any tracks",
                path.display()
            )));
        }

        let resolved = Self::resolve_cue_track_spans(path, &tracks)?;
        Ok((resolved, high_density_first))
    }

    /// Read every cue directive into pending tracks, plus the first track number
    /// that follows a `REM HIGH-DENSITY AREA` marker.
    fn parse_cue_pending_tracks(&self, path: &Path) -> Result<(Vec<CuePendingTrack>, Option<u32>)> {
        let cue_dir = path.parent().unwrap_or_else(|| Path::new("."));
        let mut cue_reader = BufReader::new(File::open(path)?);
        let mut tracks = Vec::<CuePendingTrack>::new();
        let mut current_file: Option<CuePendingFile> = None;
        let mut current_track: Option<usize> = None;
        // GD-ROM cue sheets mark the inner program area with `REM HIGH-DENSITY
        // AREA`; remember the first track number that follows the marker.
        let mut high_density_first: Option<u32> = None;
        let mut next_track_high_density = false;

        let mut raw_line = String::new();
        loop {
            raw_line.clear();
            if cue_reader.read_line(&mut raw_line)? == 0 {
                break;
            }
            let line = raw_line.trim();
            if line.is_empty() {
                continue;
            }
            let keyword_end = line.find(char::is_whitespace).unwrap_or(line.len());
            let keyword = line[..keyword_end].to_ascii_uppercase();
            let remainder = line[keyword_end..].trim_start();
            match keyword.as_str() {
                "REM" => {
                    if remainder.to_ascii_uppercase().contains("HIGH-DENSITY AREA") {
                        next_track_high_density = true;
                    }
                }
                "TITLE" | "PERFORMER" | "SONGWRITER" | "FLAGS" | "CATALOG" | "ISRC" => {}
                "FILE" => {
                    current_file = Some(self.parse_cue_file_entry(path, cue_dir, remainder)?);
                    current_track = None;
                }
                "TRACK" => {
                    let Some(file) = current_file.as_ref() else {
                        return Err(RomWeaverError::Validation(format!(
                            "TRACK entry appeared before FILE in cue `{}`",
                            path.display()
                        )));
                    };
                    let track = self.parse_cue_track_entry(path, file, remainder)?;
                    if next_track_high_density {
                        high_density_first.get_or_insert(track.number);
                        next_track_high_density = false;
                    }
                    tracks.push(track);
                    current_track = Some(tracks.len() - 1);
                }
                "INDEX" => {
                    let track = Self::current_cue_track(path, &mut tracks, current_track, "INDEX")?;
                    self.parse_cue_index_entry(path, track, remainder)?;
                }
                "PREGAP" => {
                    let track =
                        Self::current_cue_track(path, &mut tracks, current_track, "PREGAP")?;
                    track.pregap_frames = self.parse_msf(remainder)?;
                }
                "POSTGAP" => {
                    let track =
                        Self::current_cue_track(path, &mut tracks, current_track, "POSTGAP")?;
                    track.postgap_frames = self.parse_msf(remainder)?;
                }
                other => {
                    return Err(RomWeaverError::Validation(format!(
                        "cue `{}` uses unsupported directive `{other}`",
                        path.display()
                    )));
                }
            }
        }
        Ok((tracks, high_density_first))
    }

    /// Return the track a per-track cue directive applies to, or reject a
    /// directive that appears before any `TRACK`.
    fn current_cue_track<'t>(
        path: &Path,
        tracks: &'t mut [CuePendingTrack],
        current_track: Option<usize>,
        directive: &str,
    ) -> Result<&'t mut CuePendingTrack> {
        let Some(track_index) = current_track else {
            return Err(RomWeaverError::Validation(format!(
                "{directive} entry appeared before TRACK in cue `{}`",
                path.display()
            )));
        };
        Ok(&mut tracks[track_index])
    }

    /// Parse the operands of a cue `FILE` directive into its data span and byte order.
    fn parse_cue_file_entry(
        &self,
        path: &Path,
        cue_dir: &Path,
        remainder: &str,
    ) -> Result<CuePendingFile> {
        let (name, rest) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!("invalid FILE entry in cue `{}`", path.display()))
        })?;
        let (kind, _) = split_token(rest).ok_or_else(|| {
            RomWeaverError::Validation(format!("missing FILE type in cue `{}`", path.display()))
        })?;
        let full_path = cue_dir.join(name);
        let kind = kind.trim().to_ascii_uppercase();
        Ok(match kind.as_str() {
            "BINARY" => CuePendingFile {
                path: full_path.clone(),
                data_offset_bytes: 0,
                data_len_bytes: fs::metadata(&full_path)?.len(),
                swap_audio_on_read: true,
            },
            "MOTOROLA" => CuePendingFile {
                path: full_path.clone(),
                data_offset_bytes: 0,
                data_len_bytes: fs::metadata(&full_path)?.len(),
                swap_audio_on_read: false,
            },
            "WAVE" => {
                let (data_offset_bytes, data_len_bytes) = self.parse_wave_file(&full_path)?;
                CuePendingFile {
                    path: full_path,
                    data_offset_bytes,
                    data_len_bytes,
                    swap_audio_on_read: true,
                }
            }
            other => {
                return Err(RomWeaverError::Validation(format!(
                    "cue `{}` uses FILE type `{other}`; current chd cue support accepts BINARY, MOTOROLA, and WAVE files",
                    path.display()
                )));
            }
        })
    }

    /// Parse the operands of a cue `TRACK` directive against the current `FILE`.
    fn parse_cue_track_entry(
        &self,
        path: &Path,
        file: &CuePendingFile,
        remainder: &str,
    ) -> Result<CuePendingTrack> {
        let (number, rest) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!("invalid TRACK entry in cue `{}`", path.display()))
        })?;
        let (mode, _) = split_token(rest).ok_or_else(|| {
            RomWeaverError::Validation(format!("missing TRACK type in cue `{}`", path.display()))
        })?;
        let number = number.parse::<u32>().map_err(|_| {
            RomWeaverError::Validation(format!(
                "invalid TRACK number `{number}` in cue `{}`",
                path.display()
            ))
        })?;
        let mode = self.parse_disc_mode(mode)?;
        if file.data_offset_bytes != 0 && mode != DiscTrackMode::Audio {
            return Err(RomWeaverError::Validation(format!(
                "cue `{}` uses a WAVE file for non-audio track {}",
                path.display(),
                number
            )));
        }
        Ok(CuePendingTrack {
            number,
            mode,
            file_path: file.path.clone(),
            file_offset_base_bytes: file.data_offset_bytes,
            file_data_len_bytes: file.data_len_bytes,
            index00_frames: None,
            index01_frames: None,
            pregap_frames: 0,
            postgap_frames: 0,
            swap_audio_on_read: file.swap_audio_on_read,
        })
    }

    /// Parse the operands of a cue `INDEX` directive into the current track.
    fn parse_cue_index_entry(
        &self,
        path: &Path,
        track: &mut CuePendingTrack,
        remainder: &str,
    ) -> Result<()> {
        let (index_number, rest) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!("invalid INDEX entry in cue `{}`", path.display()))
        })?;
        let (time, _) = split_token(rest).ok_or_else(|| {
            RomWeaverError::Validation(format!("missing INDEX time in cue `{}`", path.display()))
        })?;
        match index_number {
            "00" => track.index00_frames = Some(self.parse_msf(time)?),
            "01" => track.index01_frames = Some(self.parse_msf(time)?),
            other => {
                return Err(RomWeaverError::Validation(format!(
                    "cue `{}` uses unsupported index `{other}`; current chd cue support accepts INDEX 00 and INDEX 01",
                    path.display()
                )));
            }
        }
        Ok(())
    }

    /// Return a pending cue track's `INDEX 01` frame, which every track requires.
    fn cue_track_index01(path: &Path, track: &CuePendingTrack) -> Result<u32> {
        track.index01_frames.ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "cue track {} in `{}` is missing INDEX 01",
                track.number,
                path.display()
            ))
        })
    }

    /// Resolve the pending tracks into byte spans of their files the way
    /// chdman's `parse_cue` does. Consecutive tracks that share a file split it
    /// by the difference of their first indexes (`INDEX 00`, else `INDEX 01`);
    /// each such track starts where the previous track's frames end, and the
    /// last one takes the rest of the file. A track alone in its file spans the
    /// whole file whatever its index times say.
    fn resolve_cue_track_spans(path: &Path, tracks: &[CuePendingTrack]) -> Result<Vec<DiscTrack>> {
        let mut resolved = Vec::<DiscTrack>::with_capacity(tracks.len());
        for (index, track) in tracks.iter().enumerate() {
            let index01_frames = Self::cue_track_index01(path, track)?;
            if track.pregap_frames > 0 && track.index00_frames.is_some() {
                return Err(RomWeaverError::Validation(format!(
                    "cue track {} in `{}` uses both INDEX 00 and PREGAP; current chd cue support requires one pregap style",
                    track.number,
                    path.display()
                )));
            }
            let sector_bytes = u64::try_from(track.mode.data_bytes()).unwrap_or(2352);
            let first_index = track.index00_frames.unwrap_or(index01_frames);
            let file_end = track.file_offset_base_bytes + track.file_data_len_bytes;
            // A track that continues the previous track's file starts after that
            // track's frames (checked below); `INDEX` times count frames, not
            // bytes, once the file mixes sector sizes.
            let continues_previous_file =
                index > 0 && tracks[index - 1].file_path == track.file_path;
            if !continues_previous_file
                && track.file_offset_base_bytes + u64::from(first_index) * sector_bytes > file_end
            {
                return Err(RomWeaverError::Validation(format!(
                    "cue track {} starts past the end of `{}`",
                    track.number,
                    track.file_path.display()
                )));
            }
            // chdman places a track after the previous one's frames (whatever
            // file that was) unless it is alone in its file or a WAVE track.
            let after_previous = match resolved.last() {
                Some(previous) => {
                    let previous_sector_bytes =
                        u64::try_from(previous.mode.data_bytes()).unwrap_or(2352);
                    previous.file_offset_bytes + u64::from(previous.frames) * previous_sector_bytes
                }
                None => 0,
            };
            if continues_previous_file && after_previous > file_end {
                return Err(RomWeaverError::Validation(format!(
                    "cue track {} starts past the end of `{}`",
                    track.number,
                    track.file_path.display()
                )));
            }
            let shares_with_previous = index > 0 && tracks[index - 1].file_path == track.file_path;
            let shares_with_next = tracks
                .get(index + 1)
                .is_some_and(|next| next.file_path == track.file_path);
            let (start, byte_len) = if track.file_offset_base_bytes != 0 {
                (track.file_offset_base_bytes, track.file_data_len_bytes)
            } else if shares_with_previous && index + 1 == tracks.len() {
                if after_previous > file_end {
                    return Err(RomWeaverError::Validation(format!(
                        "cue track {} starts past the end of `{}`",
                        track.number,
                        track.file_path.display()
                    )));
                }
                (after_previous, file_end - after_previous)
            } else if shares_with_next {
                let next = &tracks[index + 1];
                let next_first_index = next
                    .index00_frames
                    .unwrap_or(Self::cue_track_index01(path, next)?);
                let frames = i64::from(next_first_index) - i64::from(first_index);
                if frames < 0 {
                    return Err(RomWeaverError::Validation(format!(
                        "cue track {} has descending frame offsets in `{}`",
                        track.number,
                        path.display()
                    )));
                }
                if frames == 0 {
                    return Err(RomWeaverError::Validation(format!(
                        "cue track {} in `{}` has no frames before the next track in its file",
                        track.number,
                        path.display()
                    )));
                }
                let start = if index > 0 { after_previous } else { 0 };
                (start, u64::try_from(frames).unwrap_or(0) * sector_bytes)
            } else {
                (0, track.file_data_len_bytes)
            };
            if !byte_len.is_multiple_of(sector_bytes) {
                return Err(RomWeaverError::Validation(format!(
                    "cue track {} length in `{}` is not divisible by {} bytes",
                    track.number,
                    track.file_path.display(),
                    sector_bytes
                )));
            }
            let frames = u32::try_from(byte_len / sector_bytes).map_err(|_| {
                RomWeaverError::Validation(format!(
                    "cue track {} is too large for current chd cd support",
                    track.number
                ))
            })?;
            // chdman marks the pregap as data whenever the sheet has an
            // `INDEX 00` line, even one equal to `INDEX 01` (a zero pregap).
            let pregap_has_data = track.index00_frames.is_some();
            let pregap_frames = if pregap_has_data {
                index01_frames.saturating_sub(first_index)
            } else {
                track.pregap_frames
            };
            trace!(
                track = track.number,
                start, frames, pregap_frames, "resolved cue track span"
            );
            resolved.push(DiscTrack {
                number: track.number,
                mode: track.mode,
                file_path: track.file_path.clone(),
                memory_source: None,
                file_offset_bytes: start,
                frames,
                pregap_frames,
                postgap_frames: track.postgap_frames,
                pregap_has_data,
                has_subcode: false,
                pad_frames: 0,
                align_pad_frames: 0,
                pgtype_track_mode: false,
                tail: None,
                swap_audio_on_read: track.swap_audio_on_read,
            });
        }
        Ok(resolved)
    }

    /// Parse a cue sheet as a plain CD-ROM layout (with MAME's implicit 4-frame
    /// track padding applied).
    pub(super) fn parse_cue_file(&self, path: &Path) -> Result<DiscLayout> {
        let (tracks, _high_density_first) = self.resolve_cue_tracks(path)?;
        let mut layout = DiscLayout {
            kind: DiscKind::CdRom,
            tracks,
        };
        layout.apply_cd_track_padding();
        Ok(layout)
    }

    /// Resolve the default `chd` disc layout. A sibling GDI MUST take precedence
    /// over CUE density markers and ISO9660 evidence because it supplies physical offsets.
    pub(super) fn parse_disc_input(&self, path: &Path) -> Result<DiscLayout> {
        if let Some(gdi_path) = Self::sibling_gdi_path(path) {
            return self.parse_gdi_file(&gdi_path);
        }
        let (tracks, high_density_first) = self.resolve_cue_tracks(path)?;
        let high_density_first = high_density_first.or_else(|| {
            tracks.iter().enumerate().find_map(|(index, track)| {
                self.cue_track_has_gd_iso_root(track, index > 0)
                    .then_some(track.number)
            })
        });
        match high_density_first {
            Some(first) => self.synthesize_gd_from_cue_tracks(tracks, first),
            None => {
                let mut layout = DiscLayout {
                    kind: DiscKind::CdRom,
                    tracks,
                };
                layout.apply_cd_track_padding();
                Ok(layout)
            }
        }
    }

    fn cue_track_has_gd_iso_root(&self, track: &DiscTrack, moves_pregap: bool) -> bool {
        let user_offset = match track.mode {
            DiscTrackMode::Mode1 | DiscTrackMode::Mode2Form1 => 0,
            DiscTrackMode::Mode1Raw => 16,
            DiscTrackMode::Mode2 | DiscTrackMode::Mode2FormMix => 8,
            DiscTrackMode::Mode2Raw => 24,
            DiscTrackMode::Mode2Form2 | DiscTrackMode::Audio => return false,
        };
        // Density detection MUST skip the same pregap frames that GD synthesis
        // moves onto the preceding track, including gaps declared with PREGAP.
        let pregap = if moves_pregap { track.pregap_frames } else { 0 };
        let Some(frames) = track.frames.checked_sub(pregap) else {
            return false;
        };
        let sector_bytes = track.mode.data_bytes() as u64;
        let read_sector = |frame: u32| {
            if frame >= frames {
                return None;
            }
            let offset = track
                .file_offset_bytes
                .checked_add((u64::from(pregap) + u64::from(frame)) * sector_bytes + user_offset)?;
            self.read_bytes_at(&track.file_path, offset, 2048)
        };
        let Some(pvd) = read_sector(16) else {
            return false;
        };
        if pvd[0] != 1
            || &pvd[1..6] != Self::ISO9660_STANDARD_ID
            || pvd[6] != 1
            || pvd[128..132] != [0, 8, 8, 0]
        {
            return false;
        }
        let Some((extent, data_len)) = Self::gd_iso_root_record(&pvd[156..190], 0) else {
            return false;
        };
        let Some(root_frame) = extent.checked_sub(Self::GD_HIGH_DENSITY_START_LBA) else {
            return false;
        };
        if root_frame <= 16
            || data_len == 0
            || !data_len.is_multiple_of(2048)
            || u64::from(root_frame) + u64::from(data_len) / 2048 > u64::from(frames)
        {
            return false;
        }
        // GD inference MUST verify data at the biased extent rather than trust
        // PVD metadata or platform headers alone.
        let Some(root) = read_sector(root_frame) else {
            return false;
        };
        let fields = Some((extent, data_len));
        let parent_offset = usize::from(root[0]);
        let found = Self::gd_iso_root_record(&root, 0) == fields
            && root
                .get(parent_offset..)
                .is_some_and(|parent| Self::gd_iso_root_record(parent, 1) == fields);
        trace!(
            track = track.number,
            extent, data_len, found, "chd infer: biased GD ISO9660 root probe"
        );
        found
    }

    fn gd_iso_root_record(record: &[u8], name: u8) -> Option<(u32, u32)> {
        let fields = record.get(..34)?;
        if fields[0] < 34
            || usize::from(fields[0]) > record.len()
            || fields[1] != 0
            || fields[25] & 0x82 != 2
            || fields[26..28] != [0, 0]
            || fields[32..34] != [1, name]
        {
            return None;
        }
        let extent = Self::read_le_u32(fields, 2)?;
        let data_len = Self::read_le_u32(fields, 10)?;
        if fields[6..10] != extent.to_be_bytes() || fields[14..18] != data_len.to_be_bytes() {
            return None;
        }
        Some((extent, data_len))
    }

    /// Return the `.gdi` next to a `.cue` (same stem) when it exists on disk.
    fn sibling_gdi_path(cue_path: &Path) -> Option<PathBuf> {
        if !Self::is_extension(cue_path, "cue") {
            return None;
        }
        let gdi_path = cue_path.with_extension("gdi");
        gdi_path.is_file().then_some(gdi_path)
    }

    /// Build a GD-ROM layout from cue-resolved tracks by anchoring the
    /// high-density area at its standard physical start LBA. Track data stays
    /// contiguous within each density area and the gap between areas becomes
    /// padding frames, mirroring how `parse_gdi_file` frames an explicit `.gdi`.
    fn synthesize_gd_from_cue_tracks(
        &self,
        mut tracks: Vec<DiscTrack>,
        high_density_first: u32,
    ) -> Result<DiscLayout> {
        Self::move_gd_cue_pregaps_to_previous_track(&mut tracks)?;
        let mut phys_ofs = 0_u32;
        let mut phys_starts = Vec::with_capacity(tracks.len());
        for track in &tracks {
            if track.number == high_density_first {
                phys_ofs = Self::GD_HIGH_DENSITY_START_LBA;
            }
            phys_starts.push(phys_ofs);
            phys_ofs = phys_ofs.checked_add(track.frames).ok_or_else(|| {
                RomWeaverError::Validation(
                    "gd-rom track layout exceeds addressable frames".to_string(),
                )
            })?;
        }

        let mut resolved = Vec::with_capacity(tracks.len());
        for (index, track) in tracks.into_iter().enumerate() {
            let phys_start = phys_starts[index];
            let data_frames = track.frames;
            let pad_frames = match phys_starts.get(index + 1) {
                Some(next_start) => next_start
                    .checked_sub(phys_start.saturating_add(data_frames))
                    .ok_or_else(|| {
                        RomWeaverError::Validation(format!(
                            "gd-rom track {} overlaps the next track",
                            track.number
                        ))
                    })?,
                None => 0,
            };
            // Only the first track keeps its pregap in the metadata (see
            // `move_gd_cue_pregaps_to_previous_track`). chdman reports the
            // default `MODE1` pregap type for every other GD track, audio
            // included, but leaves a first-track `INDEX 00` pregap typed as
            // the track itself.
            let keeps_pregap = index == 0 && (track.pregap_frames > 0 || track.pregap_has_data);
            resolved.push(DiscTrack {
                frames: data_frames.saturating_add(pad_frames),
                pregap_frames: if keeps_pregap { track.pregap_frames } else { 0 },
                postgap_frames: 0,
                pgtype_track_mode: keeps_pregap && track.pregap_has_data,
                pregap_has_data: false,
                pad_frames,
                ..track
            });
        }

        let mut layout = DiscLayout {
            kind: DiscKind::GdRom,
            tracks: resolved,
        };
        layout.apply_cd_track_padding();
        Ok(layout)
    }

    /// chdman treats a pregap on GD cue track 2 and up (an `INDEX 00` gap or a
    /// `PREGAP` directive) as the first frames of that track's file and files
    /// them under the end of the previous track instead. The hunk stream is
    /// unchanged; only the track boundaries, and so the `FRAMES` counts and
    /// the physical offsets, move.
    fn move_gd_cue_pregaps_to_previous_track(tracks: &mut [DiscTrack]) -> Result<()> {
        for index in 1..tracks.len() {
            let pregap = tracks[index].pregap_frames;
            if pregap == 0 {
                continue;
            }
            let track = &tracks[index];
            if pregap > track.frames {
                return Err(RomWeaverError::Validation(format!(
                    "gd-rom track {} pregap is longer than the track",
                    track.number
                )));
            }
            let sector_bytes = u64::try_from(track.mode.data_bytes()).unwrap_or(2352);
            debug!(
                track = track.number,
                pregap, "moving gd cue pregap onto the previous track"
            );
            // The frames are stored as part of the previous track, so they
            // take its type (an audio pregap after a data track is not
            // byte-swapped) while the bytes come from this track's file.
            let tail = TrackTail {
                mode: tracks[index - 1].mode,
                file_path: track.file_path.clone(),
                memory_source: None,
                file_offset_bytes: 0,
                frames: pregap,
                swap_audio_on_read: tracks[index - 1].swap_audio_on_read,
            };
            let previous_frames =
                tracks[index - 1]
                    .frames
                    .checked_add(pregap)
                    .ok_or_else(|| {
                        RomWeaverError::Validation(
                            "gd-rom track layout exceeds addressable frames".to_string(),
                        )
                    })?;
            let track = &mut tracks[index];
            track.file_offset_bytes += u64::from(pregap) * sector_bytes;
            track.frames -= pregap;
            track.pregap_frames = 0;
            track.pregap_has_data = false;
            let previous = &mut tracks[index - 1];
            previous.frames = previous_frames;
            previous.tail = Some(Box::new(tail));
        }
        Ok(())
    }

    pub(super) fn parse_gdi_file(&self, path: &Path) -> Result<DiscLayout> {
        let gdi_dir = path.parent().unwrap_or_else(|| Path::new("."));
        let mut gdi_reader = BufReader::new(File::open(path)?);
        let mut raw_line = String::new();
        let mut track_count = None::<usize>;
        let mut tracks = Vec::new();
        loop {
            raw_line.clear();
            if gdi_reader.read_line(&mut raw_line)? == 0 {
                break;
            }
            let line = raw_line.trim();
            if line.is_empty() {
                continue;
            }
            if track_count.is_none() {
                let parsed_track_count = Self::parse_gdi_track_count(path, line)?;
                track_count = Some(parsed_track_count);
                tracks = Vec::with_capacity(parsed_track_count);
                continue;
            }
            tracks.push(Self::parse_gdi_track_line(path, gdi_dir, line)?);
        }

        let track_count = track_count.ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "gdi `{}` is missing its track count header",
                path.display()
            ))
        })?;

        if tracks.len() != track_count {
            return Err(RomWeaverError::Validation(format!(
                "gdi `{}` declared {} tracks but defined {}",
                path.display(),
                track_count,
                tracks.len()
            )));
        }

        let mut layout = DiscLayout {
            kind: DiscKind::GdRom,
            tracks: Self::resolve_gdi_tracks(path, tracks)?,
        };
        layout.apply_cd_track_padding();
        Ok(layout)
    }

    /// Parse the `.gdi` header line, which declares a non-zero track count.
    fn parse_gdi_track_count(path: &Path, line: &str) -> Result<usize> {
        let parsed_track_count = line.parse::<usize>().map_err(|_| {
            RomWeaverError::Validation(format!(
                "gdi `{}` has an invalid track count header",
                path.display()
            ))
        })?;
        if parsed_track_count == 0 {
            return Err(RomWeaverError::Validation(format!(
                "gdi `{}` does not define any tracks",
                path.display()
            )));
        }
        Ok(parsed_track_count)
    }

    /// Parse one `.gdi` track line and measure its data frames from the track file.
    fn parse_gdi_track_line(path: &Path, gdi_dir: &Path, line: &str) -> Result<GdiPendingTrack> {
        let (number, remainder) = split_token(line).ok_or_else(|| {
            RomWeaverError::Validation(format!("invalid gdi track entry in `{}`", path.display()))
        })?;
        let (physframeofs, remainder) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "gdi track entry in `{}` is missing its physical offset",
                path.display()
            ))
        })?;
        let (track_type, remainder) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "gdi track entry in `{}` is missing its track type",
                path.display()
            ))
        })?;
        let (sector_size, remainder) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "gdi track entry in `{}` is missing its sector size",
                path.display()
            ))
        })?;
        let (name, remainder) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "gdi track entry in `{}` is missing its filename",
                path.display()
            ))
        })?;
        let (file_offset, _) = split_token(remainder).ok_or_else(|| {
            RomWeaverError::Validation(format!(
                "gdi track entry in `{}` is missing its file offset",
                path.display()
            ))
        })?;

        let number = number.parse::<u32>().map_err(|_| {
            RomWeaverError::Validation(format!(
                "gdi `{}` has an invalid track number `{number}`",
                path.display()
            ))
        })?;
        let physframeofs = physframeofs.parse::<u32>().map_err(|_| {
            RomWeaverError::Validation(format!(
                "gdi `{}` has an invalid physical offset `{physframeofs}`",
                path.display()
            ))
        })?;
        let track_type = track_type.parse::<u32>().map_err(|_| {
            RomWeaverError::Validation(format!(
                "gdi `{}` has an invalid track type `{track_type}`",
                path.display()
            ))
        })?;
        let sector_size = sector_size.parse::<u32>().map_err(|_| {
            RomWeaverError::Validation(format!(
                "gdi `{}` has an invalid sector size `{sector_size}`",
                path.display()
            ))
        })?;
        let file_offset_bytes = file_offset.parse::<u64>().map_err(|_| {
            RomWeaverError::Validation(format!(
                "gdi `{}` has an invalid file offset `{file_offset}`",
                path.display()
            ))
        })?;

        let (mode, swap_audio_on_read) = match (track_type, sector_size) {
            (4, 2352) => (DiscTrackMode::Mode1Raw, false),
            (4, 2048) => (DiscTrackMode::Mode1, false),
            (0, 2352) => (DiscTrackMode::Audio, true),
            _ => {
                return Err(RomWeaverError::Validation(format!(
                    "gdi `{}` uses unsupported track type/sector-size pair `{track_type}/{sector_size}`",
                    path.display()
                )));
            }
        };

        let file_path = gdi_dir.join(name);
        let file_size = fs::metadata(&file_path)?.len();
        if file_offset_bytes > file_size {
            return Err(RomWeaverError::Validation(format!(
                "gdi track {} starts past the end of `{}`",
                number,
                file_path.display()
            )));
        }
        let payload_bytes = file_size - file_offset_bytes;
        if payload_bytes % u64::from(sector_size) != 0 {
            return Err(RomWeaverError::Validation(format!(
                "gdi track {} length in `{}` is not divisible by {} bytes",
                number,
                file_path.display(),
                sector_size
            )));
        }
        let data_frames = u32::try_from(payload_bytes / u64::from(sector_size)).map_err(|_| {
            RomWeaverError::Validation(format!(
                "gdi track {} is too large for current chd gd-rom support",
                number
            ))
        })?;

        Ok(GdiPendingTrack {
            number,
            physframeofs,
            mode,
            file_path,
            file_offset_bytes,
            data_frames,
            swap_audio_on_read,
        })
    }

    /// Order the parsed `.gdi` tracks, require numbers `1..=n`, and pad each
    /// track up to the physical start of the next one.
    fn resolve_gdi_tracks(path: &Path, mut tracks: Vec<GdiPendingTrack>) -> Result<Vec<DiscTrack>> {
        tracks.sort_by_key(|track| track.number);
        for (index, track) in tracks.iter().enumerate() {
            let expected = u32::try_from(index + 1).unwrap_or(u32::MAX);
            if track.number != expected {
                return Err(RomWeaverError::Validation(format!(
                    "gdi `{}` is missing track {}",
                    path.display(),
                    expected
                )));
            }
        }

        let mut resolved = Vec::with_capacity(tracks.len());
        for (index, track) in tracks.iter().enumerate() {
            let next_physframeofs = tracks
                .get(index + 1)
                .map(|candidate| candidate.physframeofs);
            let pad_frames = next_physframeofs
                .map(|next| {
                    next.checked_sub(track.physframeofs.saturating_add(track.data_frames))
                        .ok_or_else(|| {
                            RomWeaverError::Validation(format!(
                                "gdi track {} overlaps the next track in `{}`",
                                track.number,
                                path.display()
                            ))
                        })
                })
                .transpose()?
                .unwrap_or(0);

            resolved.push(DiscTrack {
                number: track.number,
                mode: track.mode,
                file_path: track.file_path.clone(),
                memory_source: None,
                file_offset_bytes: track.file_offset_bytes,
                frames: track.data_frames.saturating_add(pad_frames),
                pregap_frames: 0,
                postgap_frames: 0,
                pregap_has_data: false,
                has_subcode: false,
                pad_frames,
                align_pad_frames: 0,
                // chdman's gdi parser never sets a pregap type, so every GD
                // track reports the default `MODE1` (even audio tracks).
                pgtype_track_mode: false,
                tail: None,
                swap_audio_on_read: track.swap_audio_on_read,
            });
        }

        Ok(resolved)
    }

    pub(super) fn read_disc_tracks(
        &self,
        chd: &ChdReadSession,
        kind: DiscKind,
    ) -> Result<DiscLayout> {
        let mut tracks = Vec::new();
        for index in 0..99_u32 {
            let Some(metadata) = chd.read_metadata(kind.metadata_tag(), index)? else {
                break;
            };
            let text = String::from_utf8_lossy(&metadata)
                .trim_end_matches('\0')
                .to_string();
            let mut number = None;
            let mut mode = None;
            let mut subtype = None;
            let mut frames = None;
            let mut pad_frames = 0_u32;
            let mut pregap = 0_u32;
            let mut pgtype = String::new();
            let mut postgap = 0_u32;

            for field in text.split_whitespace() {
                let Some((key, value)) = field.split_once(':') else {
                    continue;
                };
                match key {
                    "TRACK" => number = value.parse::<u32>().ok(),
                    "TYPE" => mode = Some(self.parse_disc_mode(value)?),
                    "SUBTYPE" => subtype = Some(value.to_ascii_uppercase()),
                    "FRAMES" => frames = value.parse::<u32>().ok(),
                    "PAD" => pad_frames = value.parse::<u32>().unwrap_or(0),
                    "PREGAP" => pregap = value.parse::<u32>().unwrap_or(0),
                    "PGTYPE" => pgtype = value.to_string(),
                    "POSTGAP" => postgap = value.parse::<u32>().unwrap_or(0),
                    _ => {}
                }
            }

            let number = number.ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "invalid cd metadata entry `{text}`: missing track number"
                ))
            })?;
            let mode = mode.ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "invalid cd metadata entry `{text}`: missing track type"
                ))
            })?;
            let frames = frames.ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "invalid cd metadata entry `{text}`: missing frame count"
                ))
            })?;
            let subtype = subtype.unwrap_or_else(|| "NONE".to_string());
            tracks.push(DiscTrack {
                number,
                mode,
                file_path: PathBuf::new(),
                memory_source: None,
                file_offset_bytes: 0,
                frames,
                pregap_frames: pregap,
                postgap_frames: postgap,
                pregap_has_data: pgtype.starts_with('V'),
                has_subcode: subtype != "NONE",
                pad_frames,
                align_pad_frames: 0,
                // Keep a pregap type that names the track's own type (chdman's
                // GD cue first track) so rewriting the metadata preserves it.
                pgtype_track_mode: pgtype == mode.metadata_label(),
                tail: None,
                swap_audio_on_read: false,
            });
        }

        if tracks.is_empty() {
            return Err(RomWeaverError::Validation(
                match kind {
                    DiscKind::CdRom => "cd chd is missing CD track metadata",
                    DiscKind::GdRom => "gd chd is missing GD track metadata",
                }
                .into(),
            ));
        }

        // CD and GD metadata store the unaligned frame count; re-derive the
        // implicit 4-frame track padding so extraction skips it.
        let mut layout = DiscLayout { kind, tracks };
        // GD-ROM CHDs written by earlier rom-weaver versions have unaligned hunk
        // streams: the CHD holds exactly the metadata frames. Detect that by the
        // logical size and skip the alignment, or extraction would run past the end.
        if kind == DiscKind::GdRom {
            let stream_frames = chd.header().logical_bytes / u64::from(Self::CD_FRAME_BYTES);
            let metadata_frames: u64 = layout.tracks.iter().map(|t| u64::from(t.frames)).sum();
            let aligned_frames: u64 = layout
                .tracks
                .iter()
                .map(|t| u64::from(t.frames.next_multiple_of(Self::CD_TRACK_PADDING)))
                .sum();
            if stream_frames == metadata_frames && stream_frames != aligned_frames {
                debug!(
                    stream_frames,
                    metadata_frames,
                    aligned_frames,
                    "legacy unaligned gd chd detected; skipping 4-frame track alignment"
                );
                return Ok(layout);
            }
        }
        layout.apply_cd_track_padding();
        Ok(layout)
    }

    /// The disc ID of a CD CHD from its hunk CRCs, or `None` when the CHD cannot give one.
    /// See [`rom_weaver_checksum::disc_id`].
    pub(crate) fn read_disc_id(&self, source: &Path) -> Result<Option<String>> {
        let chd = ChdReadSession::open(source, None)?;
        if chd.media_kind() != ChdMediaKind::CdRom
            || chd.header().hunk_bytes != disc_id::DISC_ID_HUNK_BYTES
        {
            return Ok(None);
        }
        let layout = self.read_disc_tracks(&chd, DiscKind::CdRom)?;
        let track = &layout.tracks[0];
        let is_raw_data = matches!(
            track.mode,
            DiscTrackMode::Mode1Raw | DiscTrackMode::Mode2Raw
        );
        if !is_raw_data || track.has_subcode {
            debug!(mode = ?track.mode, "no chd disc id: the first track is not raw data");
            return Ok(None);
        }
        let track_sectors = track.frames.saturating_sub(track.pad_frames);
        // A track under 24 sectors gets no ID: no full hunk follows its volume descriptor.
        if disc_id::disc_id_hunks(track_sectors, None).is_none() {
            return Ok(None);
        }
        let descriptor_hunk =
            chd.read_hunk(disc_id::DISC_ID_VOLUME_SECTOR / disc_id::DISC_ID_HUNK_SECTORS)?;
        let volume = disc_id::raw_volume_sectors(&descriptor_hunk);
        let Some(crcs) = disc_id::disc_id_hunks(track_sectors, volume)
            .and_then(|hunks| chd.stored_hunk_crc16s(hunks))
        else {
            debug!("no chd disc id: its map does not hold every hunk CRC");
            return Ok(None);
        };
        trace!(
            hunks = crcs.len(),
            ?volume,
            "chd disc id read from the hunk map"
        );
        Ok(Some(disc_id::disc_id_from_hunk_crcs(crcs)))
    }

    pub(crate) fn track_output_name(&self, stem: &str, track_number: u32) -> String {
        format!("{stem} (Track {track_number}).bin")
    }

    /// Call `on_frame` with every frame of the disc, in layout order.
    fn stream_disc_frames<F>(
        &self,
        inputs: &CdExtractInputs<'_>,
        decode_threads: usize,
        mut on_frame: F,
    ) -> Result<()>
    where
        F: FnMut(&[u8]) -> Result<()>,
    {
        let chd = match inputs.frames {
            DiscFrames::Chd(chd) => chd,
            DiscFrames::Sheet { .. } => {
                let mut reader = DiscImageReader::new(inputs.layout);
                let mut frame = vec![0_u8; Self::CD_FRAME_BYTES as usize];
                // The reader fills whole frames, and reads nothing only at the end of the disc.
                while reader.read(&mut frame)? != 0 {
                    inputs.context.cancel().check()?;
                    on_frame(&frame)?;
                    (inputs.extract_progress)(u64::from(Self::CD_FRAME_BYTES));
                }
                return Ok(());
            }
        };
        self.stream_chd_frames_with_progress(
            chd,
            decode_threads,
            Some(inputs.extract_progress),
            inputs.context.cancel(),
            on_frame,
        )
    }

    pub(super) fn stream_chd_frames_with_progress<F>(
        &self,
        chd: &ChdReadSession,
        thread_count: usize,
        on_progress: Option<&Arc<dyn Fn(u64) + Send + Sync>>,
        cancel: &CancellationToken,
        mut on_frame: F,
    ) -> Result<()>
    where
        F: FnMut(&[u8]) -> Result<()>,
    {
        let frame_len = Self::CD_FRAME_BYTES as usize;
        let mut frame = vec![0_u8; frame_len];
        let mut filled = 0_usize;
        chd.stream_with_progress(thread_count, on_progress, cancel, |chunk| {
            let mut offset = 0_usize;
            while offset < chunk.len() {
                if filled == 0 {
                    let full_frame_bytes = ((chunk.len() - offset) / frame_len) * frame_len;
                    let full_frame_end = offset + full_frame_bytes;
                    while offset < full_frame_end {
                        on_frame(&chunk[offset..offset + frame_len])?;
                        offset += frame_len;
                    }
                    if offset == chunk.len() {
                        break;
                    }
                }
                let copy_len = (frame_len - filled).min(chunk.len() - offset);
                frame[filled..filled + copy_len].copy_from_slice(&chunk[offset..offset + copy_len]);
                filled += copy_len;
                offset += copy_len;
                if filled == frame_len {
                    on_frame(&frame)?;
                    filled = 0;
                }
            }
            Ok(())
        })?;
        if filled != 0 {
            return Err(RomWeaverError::Validation(
                "cd/gd chd payload ended with a partial frame".to_string(),
            ));
        }
        Ok(())
    }

    pub(super) fn extract_cd(
        &self,
        chd: ChdReadSession,
        request: &ContainerExtractRequest,
        context: &OperationContext,
        execution: rom_weaver_core::ThreadExecution,
    ) -> Result<OperationReport> {
        let header = chd.header();
        if header.unit_bytes != Self::CD_FRAME_BYTES {
            return Err(RomWeaverError::Validation(format!(
                "cd chd uses {}-byte units; current extract expects {}-byte frames",
                header.unit_bytes,
                Self::CD_FRAME_BYTES
            )));
        }

        let layout = self.read_disc_tracks(&chd, DiscKind::CdRom)?;
        debug!(
            tracks = layout.tracks.len(),
            media = ?chd.media_kind(),
            expected_frames = DiscFrameRouter::expected_frames(&layout.tracks),
            logical_bytes = header.logical_bytes,
            threads = execution.effective_threads,
            "chd extract cd start"
        );
        fs::create_dir_all(&request.out_dir)?;
        let stem = disc_output_stem(request);
        let cue_path = request.out_dir.join(format!("{stem}.cue"));
        let extract_progress = self.disc_extract_progress(context, &execution, header);
        let plan = self.plan_cd_selection(&layout, request, stem)?;
        cd_plan_outputs(request, stem, &plan)
            .iter()
            .try_for_each(|output| request.ensure_output_is_not_source(output))?;
        let selection_requested = plan.selection_requested;

        // Each writer registers its output with `cleanup` only after the file is
        // actually created, so a mid-decode error removes the partial
        // `.cue`/`.bin` files this op created without ever deleting a pre-existing
        // target a `--no-overwrite` refusal left untouched.
        let cleanup = ChdOutputCleanup::new();

        let inputs = CdExtractInputs {
            frames: DiscFrames::Chd(&chd),
            layout: &layout,
            request,
            context,
            execution: &execution,
            extract_progress: &extract_progress,
            allow_parallel_checksums: request.containing_archive.is_none(),
        };
        let outcome = self.build_cd_extract_result(&inputs, &plan, &cue_path, &cleanup)?;
        ensure_disc_outputs_produced(
            request,
            selection_requested,
            &outcome.produced_outputs,
            "cd",
        )?;
        cleanup.commit();

        let label = self.cd_extract_label(header, request, &plan, &cue_path, &outcome);
        let CdExtractOutcome {
            omitted_subcode,
            produced_outputs,
            output_checksums,
            ..
        } = outcome;
        let (file_count, written_bytes) = written_output_totals(&produced_outputs);
        debug!(
            files = file_count,
            written_bytes, omitted_subcode, "chd extract cd done"
        );
        Ok(disc_extract_report(
            (CHD.name, label),
            &execution,
            &produced_outputs,
            (file_count, written_bytes),
            output_checksums,
        ))
    }

    /// Byte-progress callback for a CD/GD extract over the CHD's logical size.
    fn disc_extract_progress(
        &self,
        context: &OperationContext,
        execution: &ThreadExecution,
        header: ChdHeader,
    ) -> Arc<dyn Fn(u64) + Send + Sync> {
        self.progress_bytes_callback(
            context,
            execution,
            (CHD.name, "extract"),
            "extract",
            header.logical_bytes,
            format!("extracting `{}`", CHD.name),
        )
    }

    /// Build the human-readable report label for a finished CD extract.
    fn cd_extract_label(
        &self,
        header: ChdHeader,
        request: &ContainerExtractRequest,
        plan: &CdSelectionPlan,
        cue_path: &Path,
        outcome: &CdExtractOutcome,
    ) -> String {
        let produced_outputs = &outcome.produced_outputs;
        let suffix = if outcome.omitted_subcode {
            "; subcode data was omitted from cue/bin output"
        } else {
            ""
        };

        let split_bin_suffix = if request.split_bin {
            let emitted_files = produced_outputs
                .iter()
                .map(|path| {
                    path.strip_prefix(&request.out_dir)
                        .unwrap_or(path.as_path())
                        .to_string_lossy()
                        .replace('\\', "/")
                })
                .collect::<Vec<_>>()
                .join(",");
            format!("; splitbin=true emitted_files={emitted_files}")
        } else {
            String::new()
        };

        if !plan.selection_requested && outcome.wrote_single_bin_output {
            let bin_path = request.out_dir.join(&plan.single_bin_name);
            format!(
                "extracted `{}` to `{}` and `{}` (cd, {}){}{}",
                request.source.display(),
                cue_path.display(),
                bin_path.display(),
                self.header_codec_label(header),
                suffix,
                split_bin_suffix
            )
        } else if !plan.selection_requested {
            format!(
                "extracted `{}` to `{}` and per-track bin files (cd, {}){}{}",
                request.source.display(),
                cue_path.display(),
                self.header_codec_label(header),
                suffix,
                split_bin_suffix
            )
        } else {
            format!(
                "extracted `{}` to selected outputs: {} (cd, {}){}{}",
                request.source.display(),
                quoted_output_list(produced_outputs),
                self.header_codec_label(header),
                suffix,
                split_bin_suffix
            )
        }
    }

    pub(super) fn ensure_split_bin_supported(
        &self,
        request: &ContainerExtractRequest,
        media_kind: ChdMediaKind,
    ) -> Result<()> {
        if request.split_bin && media_kind != ChdMediaKind::CdRom {
            return Err(RomWeaverError::Validation(format!(
                "chd extract --split-bin is only supported for cd media; `{}` is {}",
                request.source.display(),
                self.media_label(media_kind)
            )));
        }
        Ok(())
    }

    /// The files [`Self::extract_cd`] would write for `request`.
    pub(super) fn planned_cd_outputs(
        &self,
        chd: &ChdReadSession,
        request: &ContainerExtractRequest,
    ) -> Result<Vec<PathBuf>> {
        let layout = self.read_disc_tracks(chd, DiscKind::CdRom)?;
        let stem = disc_output_stem(request);
        let plan = self.plan_cd_selection(&layout, request, stem)?;
        let outputs = cd_plan_outputs(request, stem, &plan);
        ensure_disc_outputs_produced(request, plan.selection_requested, &outputs, "cd")?;
        Ok(outputs)
    }

    /// The files [`Self::extract_gd`] would write for `request`.
    pub(super) fn planned_gd_outputs(
        &self,
        chd: &ChdReadSession,
        request: &ContainerExtractRequest,
    ) -> Result<Vec<PathBuf>> {
        let layout = self.read_disc_tracks(chd, DiscKind::GdRom)?;
        let stem = disc_output_stem(request);
        let plan = self.plan_gd_selection(&layout, request, stem)?;
        let outputs = gd_plan_outputs(request, stem, &plan);
        ensure_disc_outputs_produced(request, plan.selection_requested, &outputs, "gd")?;
        Ok(outputs)
    }

    /// Resolve which CD outputs to write (cue, single combined bin, or per-track
    /// bins) from the request's split-bin flag, explicit selections, and
    /// kind-filter. Every layout extracts as a single bin, as chdman does even when
    /// track sector sizes differ, unless split-bin was requested.
    /// When the cue alone was selected, the matching payload outputs are re-enabled
    /// so the cue does not reference files that were never written.
    fn plan_cd_selection(
        &self,
        layout: &DiscLayout,
        request: &ContainerExtractRequest,
        stem: &str,
    ) -> Result<CdSelectionPlan> {
        // chdman `extractcd` writes one bin whatever the sector sizes of the
        // tracks (each track keeps its own data size in the merged bin).
        let single_bin = !request.split_bin;
        let selection_requested = !request.selections.is_empty();
        let cue_name = format!("{stem}.cue");
        let mut selections = SelectionMatcher::new(&request.selections);
        let cue_selected = selections.matches(&cue_name);
        let write_cue = cue_selected && request.kind_filter.matches_payload_name(&cue_name);
        let single_bin_name = format!("{stem}.bin");
        let mut write_single_bin = single_bin
            && selections.matches(&single_bin_name)
            && request.kind_filter.matches_payload_name(&single_bin_name);
        let mut split_track_names = Vec::new();
        let mut write_split_tracks = Vec::new();
        if !single_bin {
            for track in &layout.tracks {
                let track_name = self.track_output_name(stem, track.number);
                let track_selected = selections.matches(&track_name);
                write_split_tracks
                    .push(track_selected && request.kind_filter.matches_payload_name(&track_name));
                split_track_names.push(track_name);
            }
        }
        if selection_requested && write_cue {
            let any_selected = if single_bin {
                write_single_bin
            } else {
                write_split_tracks.iter().any(|selected| *selected)
            };
            if !any_selected {
                if single_bin {
                    write_single_bin = request.kind_filter.matches_payload_name(&single_bin_name);
                } else {
                    for (selected, track_name) in
                        write_split_tracks.iter_mut().zip(split_track_names.iter())
                    {
                        *selected = request.kind_filter.matches_payload_name(track_name);
                    }
                }
            }
        }
        selections.ensure_all_matched()?;

        Ok(CdSelectionPlan {
            single_bin,
            selection_requested,
            write_cue,
            write_single_bin,
            single_bin_name,
            split_track_names,
            write_split_tracks,
        })
    }

    /// Write the planned CD outputs: open the cue writer (when selected), dispatch
    /// to the single-bin or split-track writer, then flush the cue.
    fn build_cd_extract_result(
        &self,
        inputs: &CdExtractInputs<'_>,
        plan: &CdSelectionPlan,
        cue_path: &Path,
        cleanup: &ChdOutputCleanup,
    ) -> Result<CdExtractOutcome> {
        let mut omitted_subcode = false;
        let mut produced_outputs = Vec::new();
        let mut output_checksums = Vec::new();
        let mut cue_writer = if plan.write_cue {
            let writer = cleanup.create_output(cue_path, inputs.request.overwrite)?;
            produced_outputs.push(cue_path.to_path_buf());
            let mut writer = BufWriter::new(writer);
            // chdman needs the opening marker to honor the high-density boundary.
            if inputs.frames.high_density_first().is_some() {
                writer.write_all(b"REM SINGLE-DENSITY AREA\n")?;
            }
            Some(writer)
        } else {
            None
        };
        let mut wrote_single_bin_output = false;

        let mut sink = CdExtractSink {
            cue_writer: &mut cue_writer,
            produced_outputs: &mut produced_outputs,
            output_checksums: &mut output_checksums,
            omitted_subcode: &mut omitted_subcode,
            wrote_single_bin_output: &mut wrote_single_bin_output,
            cleanup,
        };
        if plan.single_bin {
            self.write_cd_single_bin(inputs, plan, &mut sink)?;
        } else {
            self.write_cd_split_tracks(inputs, plan, &mut sink)?;
        }

        if let Some(writer) = cue_writer.as_mut() {
            writer.flush()?;
        }
        Ok(CdExtractOutcome {
            omitted_subcode,
            produced_outputs,
            wrote_single_bin_output,
            output_checksums,
        })
    }

    /// Single combined-bin CD path: emit the cue body (with running output-frame
    /// MSF offsets), stream every track's cooked frames into one `.bin`, and
    /// finalize its checksum. Sets `omitted_subcode` when subcode is dropped and
    /// `wrote_single_bin_output` when the bin is actually written.
    fn write_cd_single_bin(
        &self,
        inputs: &CdExtractInputs<'_>,
        plan: &CdSelectionPlan,
        sink: &mut CdExtractSink<'_>,
    ) -> Result<()> {
        let CdExtractInputs {
            frames,
            layout,
            request,
            context,
            allow_parallel_checksums,
            ..
        } = *inputs;
        let single_bin_name = &plan.single_bin_name;
        let write_single_bin = plan.write_single_bin;
        let merged = single_bin_layout(&frames, layout)?;
        let bin_path = request.out_dir.join(single_bin_name);
        let mut bin_writer = if write_single_bin {
            let writer = sink.cleanup.create_output(&bin_path, request.overwrite)?;
            *sink.wrote_single_bin_output = true;
            sink.produced_outputs.push(bin_path.clone());
            Some(BufWriter::new(writer))
        } else {
            None
        };
        let split = self.disc_thread_split(inputs, 1)?;
        let mut single_bin_checksum = if write_single_bin {
            create_split_extract_checksum(context, &split, allow_parallel_checksums)?
        } else {
            None
        };
        // Per-track checksums for a merged multi-track bin, hashed inline from the
        // same cooked bytes the writer streams, so identify can still fingerprint
        // the disc against per-track database entries.
        let mut track_checksums = MergedTrackChecksums::new(
            write_single_bin && layout.tracks.len() > 1 && single_bin_checksum.is_some(),
        );
        if let Some(writer) = sink.cue_writer.as_mut() {
            let marker = frames.high_density_first();
            self.write_single_bin_cue(writer, &merged, single_bin_name, marker)?;
        }

        let expected_frames = DiscFrameRouter::expected_frames(&merged.tracks);
        let mut router = DiscFrameRouter::new(&merged.tracks);
        let omitted_subcode = &mut *sink.omitted_subcode;
        // A track's checksum covers its own frames, not the gap written after them.
        let (mut hashed_track, mut hashed_frames) = (0, 0_u32);
        self.stream_disc_frames(inputs, split.decode_threads, |frame| {
            router.route_frame(frame, |track_index, track, data| {
                if track_index != hashed_track {
                    (hashed_track, hashed_frames) = (track_index, 0);
                }
                let source = &layout.tracks[track_index];
                let is_gap = hashed_frames >= source.frames.saturating_sub(source.pad_frames);
                hashed_frames = hashed_frames.saturating_add(1);
                if write_single_bin && track.has_subcode {
                    *omitted_subcode = true;
                }
                if let Some(writer) = bin_writer.as_mut() {
                    let data = cook_disc_frame_payload(track, data);
                    writer.write_all(data.as_ref())?;
                    if let Some(checksum) = single_bin_checksum.as_mut() {
                        checksum.update(data.as_ref())?;
                    }
                    if !is_gap {
                        track_checksums.update(context, track.number, data.as_ref())?;
                    }
                }
                Ok(())
            })
        })?;
        ensure_router_finished(&router, expected_frames, "cd")?;
        if let Some(writer) = bin_writer.as_mut() {
            writer.flush()?;
        }
        push_finalized_extract_checksum_with_tracks(
            sink.output_checksums,
            bin_path,
            single_bin_checksum.take(),
            track_checksums.finish()?,
        )?;
        Ok(())
    }

    /// Write the cue body for a single combined bin: one `FILE` entry, then every
    /// track with MSF indexes at its running frame offset inside that bin.
    fn write_single_bin_cue(
        &self,
        writer: &mut BufWriter<File>,
        layout: &DiscLayout,
        single_bin_name: &str,
        high_density_first: Option<u32>,
    ) -> Result<()> {
        writer.write_all(format!("FILE \"{single_bin_name}\" BINARY\n").as_bytes())?;
        let mut output_frame_offset = 0_u32;
        for track in &layout.tracks {
            if high_density_first == Some(track.number) {
                writer.write_all(b"REM HIGH-DENSITY AREA\n")?;
            }
            writer.write_all(
                format!("  TRACK {:02} {}\n", track.number, track.mode.cue_label()).as_bytes(),
            )?;
            if track.pregap_frames > 0 && track.pregap_has_data {
                writer.write_all(
                    format!("    INDEX 00 {}\n", self.format_msf(output_frame_offset)).as_bytes(),
                )?;
                writer.write_all(
                    format!(
                        "    INDEX 01 {}\n",
                        self.format_msf(output_frame_offset + track.pregap_frames)
                    )
                    .as_bytes(),
                )?;
            } else if track.pregap_frames > 0 {
                writer.write_all(
                    format!("    PREGAP {}\n", self.format_msf(track.pregap_frames)).as_bytes(),
                )?;
                writer.write_all(
                    format!("    INDEX 01 {}\n", self.format_msf(output_frame_offset)).as_bytes(),
                )?;
            } else {
                writer.write_all(
                    format!("    INDEX 01 {}\n", self.format_msf(output_frame_offset)).as_bytes(),
                )?;
            }
            if track.postgap_frames > 0 {
                writer.write_all(
                    format!("    POSTGAP {}\n", self.format_msf(track.postgap_frames)).as_bytes(),
                )?;
            }
            output_frame_offset =
                output_frame_offset.saturating_add(track.frames.saturating_sub(track.pad_frames));
        }
        Ok(())
    }

    /// Per-track CD path: emit one cue FILE entry per selected track, stream each
    /// selected track's cooked frames into its own `.bin`, flush, and finalize the
    /// per-track checksums. Sets `omitted_subcode` when subcode is dropped.
    fn write_cd_split_tracks(
        &self,
        inputs: &CdExtractInputs<'_>,
        plan: &CdSelectionPlan,
        sink: &mut CdExtractSink<'_>,
    ) -> Result<()> {
        let CdExtractInputs {
            layout,
            request,
            context,
            execution,
            allow_parallel_checksums,
            ..
        } = *inputs;
        let split_track_names = &plan.split_track_names;
        let write_split_tracks = &plan.write_split_tracks;
        if let Some(writer) = sink.cue_writer.as_mut() {
            self.write_split_track_cue(
                writer,
                layout,
                (split_track_names, write_split_tracks),
                inputs.frames.high_density_first(),
            )?;
        }

        let selected_outputs = write_split_tracks
            .iter()
            .filter(|selected| **selected)
            .count();
        let split = self.disc_thread_split(inputs, selected_outputs)?;
        let checksum_threads = if allow_parallel_checksums {
            split.checksum_threads.unwrap_or_else(|| {
                split_checksum_thread_budget(execution.effective_threads, selected_outputs)
            })
        } else {
            1
        };
        let mut outputs = PerTrackOutputs::open(
            request,
            split_track_names,
            write_split_tracks,
            sink.cleanup,
            sink.produced_outputs,
            || {
                StreamingChecksum::new_parallel(
                    context.extract_checksum_algorithms(),
                    checksum_threads,
                )
            },
        )?;
        outputs.stream(
            self,
            inputs,
            split.decode_threads,
            write_split_tracks,
            sink.omitted_subcode,
            "cd",
        )?;
        outputs.finish(
            request,
            split_track_names,
            write_split_tracks,
            sink.output_checksums,
        )
    }

    /// Write one cue `FILE`/`TRACK` entry per selected track, each indexed from
    /// the start of its own bin.
    fn write_split_track_cue(
        &self,
        writer: &mut BufWriter<File>,
        layout: &DiscLayout,
        (split_track_names, write_split_tracks): (&[String], &[bool]),
        high_density_first: Option<u32>,
    ) -> Result<()> {
        for (track_index, track) in layout.tracks.iter().enumerate() {
            if !write_split_tracks[track_index] {
                continue;
            }
            if high_density_first == Some(track.number) {
                writer.write_all(b"REM HIGH-DENSITY AREA\n")?;
            }
            let track_name = &split_track_names[track_index];
            writer.write_all(format!("FILE \"{track_name}\" BINARY\n").as_bytes())?;
            writer.write_all(
                format!("  TRACK {:02} {}\n", track.number, track.mode.cue_label()).as_bytes(),
            )?;
            if track.pregap_frames > 0 && track.pregap_has_data {
                writer.write_all(b"    INDEX 00 00:00:00\n")?;
                writer.write_all(
                    format!("    INDEX 01 {}\n", self.format_msf(track.pregap_frames)).as_bytes(),
                )?;
            } else if track.pregap_frames > 0 {
                writer.write_all(
                    format!("    PREGAP {}\n", self.format_msf(track.pregap_frames)).as_bytes(),
                )?;
                writer.write_all(b"    INDEX 01 00:00:00\n")?;
            } else {
                writer.write_all(b"    INDEX 01 00:00:00\n")?;
            }
            if track.postgap_frames > 0 {
                writer.write_all(
                    format!("    POSTGAP {}\n", self.format_msf(track.postgap_frames)).as_bytes(),
                )?;
            }
        }
        Ok(())
    }

    pub(super) fn extract_gd(
        &self,
        chd: ChdReadSession,
        request: &ContainerExtractRequest,
        context: &OperationContext,
        execution: rom_weaver_core::ThreadExecution,
    ) -> Result<OperationReport> {
        let header = chd.header();
        if header.unit_bytes != Self::CD_FRAME_BYTES {
            return Err(RomWeaverError::Validation(format!(
                "gd chd uses {}-byte units; current extract expects {}-byte frames",
                header.unit_bytes,
                Self::CD_FRAME_BYTES
            )));
        }

        let layout = self.read_disc_tracks(&chd, DiscKind::GdRom)?;
        debug!(
            tracks = layout.tracks.len(),
            media = ?chd.media_kind(),
            expected_frames = DiscFrameRouter::expected_frames(&layout.tracks),
            logical_bytes = header.logical_bytes,
            threads = execution.effective_threads,
            "chd extract gd start"
        );
        fs::create_dir_all(&request.out_dir)?;
        let stem = disc_output_stem(request);
        let gdi_path = request.out_dir.join(format!("{stem}.gdi"));
        let extract_progress = self.disc_extract_progress(context, &execution, header);
        let plan = self.plan_gd_selection(&layout, request, stem)?;
        gd_plan_outputs(request, stem, &plan)
            .iter()
            .try_for_each(|output| request.ensure_output_is_not_source(output))?;

        // Each track/gdi writer registers its output with `cleanup` only after
        // the file is created, so a mid-decode error removes the partial files
        // this op created without ever deleting a pre-existing target a
        // `--no-overwrite` refusal left untouched.
        let cleanup = ChdOutputCleanup::new();

        let inputs = CdExtractInputs {
            frames: DiscFrames::Chd(&chd),
            layout: &layout,
            request,
            context,
            execution: &execution,
            extract_progress: &extract_progress,
            allow_parallel_checksums: request.containing_archive.is_none(),
        };
        let (omitted_subcode, produced_outputs, output_checksums) =
            self.write_gd_outputs(&inputs, &plan, &gdi_path, &cleanup)?;
        ensure_disc_outputs_produced(request, plan.selection_requested, &produced_outputs, "gd")?;
        cleanup.commit();
        let suffix = if omitted_subcode {
            "; subcode data was omitted from gdi output"
        } else {
            ""
        };

        let label = if plan.selection_requested {
            format!(
                "extracted `{}` to selected outputs: {} (gd, {}){}",
                request.source.display(),
                quoted_output_list(&produced_outputs),
                self.header_codec_label(header),
                suffix
            )
        } else {
            format!(
                "extracted `{}` to `{}` and per-track gd files (gd, {}){}",
                request.source.display(),
                gdi_path.display(),
                self.header_codec_label(header),
                suffix
            )
        };

        let (file_count, written_bytes) = written_output_totals(&produced_outputs);
        debug!(
            files = file_count,
            written_bytes, omitted_subcode, "chd extract gd done"
        );
        Ok(disc_extract_report(
            (CHD.name, label),
            &execution,
            &produced_outputs,
            (file_count, written_bytes),
            output_checksums,
        ))
    }

    /// Resolve which GD-ROM outputs to write (`.gdi` and per-track bins) from the
    /// request's selections and kind-filter. When the `.gdi` alone was selected,
    /// the matching track outputs are re-enabled so it does not reference files
    /// that were never written.
    fn plan_gd_selection(
        &self,
        layout: &DiscLayout,
        request: &ContainerExtractRequest,
        stem: &str,
    ) -> Result<GdSelectionPlan> {
        let selection_requested = !request.selections.is_empty();
        let gdi_name = format!("{stem}.gdi");
        let mut selections = SelectionMatcher::new(&request.selections);
        let gdi_selected = selections.matches(&gdi_name);
        let write_gdi = gdi_selected && request.kind_filter.matches_payload_name(&gdi_name);
        let mut track_names = Vec::with_capacity(layout.tracks.len());
        let mut write_tracks = Vec::with_capacity(layout.tracks.len());
        for track in &layout.tracks {
            let track_name = self.track_output_name(stem, track.number);
            let track_selected = selections.matches(&track_name);
            write_tracks
                .push(track_selected && request.kind_filter.matches_payload_name(&track_name));
            track_names.push(track_name);
        }
        if selection_requested && write_gdi && !write_tracks.iter().any(|selected| *selected) {
            for (selected, track_name) in write_tracks.iter_mut().zip(track_names.iter()) {
                *selected = request.kind_filter.matches_payload_name(track_name);
            }
        }
        selections.ensure_all_matched()?;
        Ok(GdSelectionPlan {
            selection_requested,
            write_gdi,
            track_names,
            write_tracks,
        })
    }

    /// Split the operation budget between the decode wave and the per-output checksum
    /// workers of a disc extract (see [`extract_thread_split`]).
    fn disc_thread_split(
        &self,
        inputs: &CdExtractInputs<'_>,
        output_count: usize,
    ) -> Result<DiscThreadSplit> {
        extract_thread_split(
            inputs.context,
            inputs.execution.effective_threads,
            output_count,
            inputs.allow_parallel_checksums,
        )
    }

    /// Write the planned GD-ROM outputs: every selected track bin, then the
    /// `.gdi`. Returns `(omitted_subcode, produced_outputs, output_checksums)`.
    fn write_gd_outputs(
        &self,
        inputs: &CdExtractInputs<'_>,
        plan: &GdSelectionPlan,
        gdi_path: &Path,
        cleanup: &ChdOutputCleanup,
    ) -> Result<(bool, Vec<PathBuf>, Vec<ExtractedFileChecksum>)> {
        let CdExtractInputs {
            layout,
            request,
            context,
            allow_parallel_checksums,
            ..
        } = *inputs;
        let mut omitted_subcode = false;
        let mut produced_outputs = Vec::new();
        let mut output_checksums = Vec::new();
        let gdi_lines = gdi_track_lines(layout, &plan.track_names, &plan.write_tracks)?;

        let selected_outputs = plan
            .write_tracks
            .iter()
            .filter(|selected| **selected)
            .count();
        let split = self.disc_thread_split(inputs, selected_outputs)?;
        let mut outputs = PerTrackOutputs::open(
            request,
            &plan.track_names,
            &plan.write_tracks,
            cleanup,
            &mut produced_outputs,
            || create_split_extract_checksum(context, &split, allow_parallel_checksums),
        )?;
        outputs.stream(
            self,
            inputs,
            split.decode_threads,
            &plan.write_tracks,
            &mut omitted_subcode,
            "gd",
        )?;
        outputs.finish(
            request,
            &plan.track_names,
            &plan.write_tracks,
            &mut output_checksums,
        )?;

        if plan.write_gdi {
            let mut gdi_writer =
                BufWriter::new(cleanup.create_output(gdi_path, request.overwrite)?);
            produced_outputs.push(gdi_path.to_path_buf());
            gdi_writer.write_all(format!("{}\n", gdi_lines.len()).as_bytes())?;
            for line in &gdi_lines {
                gdi_writer.write_all(line.as_bytes())?;
                gdi_writer.write_all(b"\n")?;
            }
            gdi_writer.flush()?;
        }

        Ok((omitted_subcode, produced_outputs, output_checksums))
    }
}

/// What the CD writer paths produced, reported back to `extract_cd`.
struct CdExtractOutcome {
    omitted_subcode: bool,
    produced_outputs: Vec<PathBuf>,
    wrote_single_bin_output: bool,
    output_checksums: Vec<ExtractedFileChecksum>,
}

/// Resolved GD-ROM extract plan; `track_names` and `write_tracks` are parallel to
/// the layout's tracks.
struct GdSelectionPlan {
    selection_requested: bool,
    write_gdi: bool,
    track_names: Vec<String>,
    write_tracks: Vec<bool>,
}

/// One `.gdi` line per selected track, with physical frame offsets that still
/// count every track (selected or not) so the layout stays intact.
fn gdi_track_lines(
    layout: &DiscLayout,
    track_names: &[String],
    write_tracks: &[bool],
) -> Result<Vec<String>> {
    let mut gdi_lines = Vec::new();
    let mut physframeofs = 0_u32;
    for (track_index, track) in layout.tracks.iter().enumerate() {
        let (track_type, sector_size) = track.mode.gdi_track_descriptor();
        if write_tracks[track_index] {
            gdi_lines.push(format!(
                "{} {} {} {} \"{}\" 0",
                track.number, physframeofs, track_type, sector_size, track_names[track_index]
            ));
        }
        // chdman advances the offset by the data frames plus explicit PAD only;
        // the 4-frame alignment frames exist only in the hunk stream.
        physframeofs = physframeofs.saturating_add(track.frames - track.align_pad_frames);
    }
    Ok(gdi_lines)
}

/// Writers and checksums for per-track disc outputs (split CD bins and GD-ROM
/// tracks), parallel to the layout's tracks; unselected tracks hold `None`.
struct PerTrackOutputs {
    writers: Vec<Option<BufWriter<File>>>,
    checksums: Vec<Option<StreamingChecksum>>,
}

impl PerTrackOutputs {
    /// Create each selected track's output file and checksum, in track order.
    fn open<C>(
        request: &ContainerExtractRequest,
        track_names: &[String],
        write_tracks: &[bool],
        cleanup: &ChdOutputCleanup,
        produced_outputs: &mut Vec<PathBuf>,
        mut new_checksum: C,
    ) -> Result<Self>
    where
        C: FnMut() -> Result<Option<StreamingChecksum>>,
    {
        let mut writers = Vec::with_capacity(track_names.len());
        let mut checksums = Vec::with_capacity(track_names.len());
        for (track_index, track_name) in track_names.iter().enumerate() {
            if write_tracks[track_index] {
                let track_path = request.out_dir.join(track_name);
                let writer = cleanup.create_output(&track_path, request.overwrite)?;
                produced_outputs.push(track_path.clone());
                writers.push(Some(BufWriter::new(writer)));
                checksums.push(new_checksum()?);
            } else {
                writers.push(None);
                checksums.push(None);
            }
        }
        Ok(Self { writers, checksums })
    }

    /// Decode every frame and write each selected track's cooked data to its
    /// output. Sets `omitted_subcode` when a selected track drops subcode.
    fn stream(
        &mut self,
        handler: &ChdContainerHandler,
        inputs: &CdExtractInputs<'_>,
        decode_threads: usize,
        write_tracks: &[bool],
        omitted_subcode: &mut bool,
        media_label: &str,
    ) -> Result<()> {
        let layout = inputs.layout;
        let expected_frames = DiscFrameRouter::expected_frames(&layout.tracks);
        let mut router = DiscFrameRouter::new(&layout.tracks);
        handler.stream_disc_frames(inputs, decode_threads, |frame| {
            router.route_frame(frame, |track_index, track, data| {
                if write_tracks[track_index] {
                    if track.has_subcode {
                        *omitted_subcode = true;
                    }
                    let data = cook_disc_frame_payload(track, data);
                    if let Some(writer) = self.writers[track_index].as_mut() {
                        writer.write_all(data.as_ref())?;
                        if let Some(checksum) = self.checksums[track_index].as_mut() {
                            checksum.update(data.as_ref())?;
                        }
                    }
                }
                Ok(())
            })
        })?;
        ensure_router_finished(&router, expected_frames, media_label)
    }

    /// Flush every track output, then record each selected track's checksum.
    fn finish(
        mut self,
        request: &ContainerExtractRequest,
        track_names: &[String],
        write_tracks: &[bool],
        output_checksums: &mut Vec<ExtractedFileChecksum>,
    ) -> Result<()> {
        for writer in &mut self.writers {
            if let Some(writer) = writer.as_mut() {
                writer.flush()?;
            }
        }
        for (track_index, checksum) in self.checksums.iter_mut().enumerate() {
            if !write_tracks[track_index] {
                continue;
            }
            let track_path = request.out_dir.join(&track_names[track_index]);
            push_finalized_extract_checksum(output_checksums, track_path, checksum.take())?;
        }
        Ok(())
    }
}

/// Per-track checksums for a merged multi-track bin. Frames arrive in disc
/// order, so exactly one track checksum is live at a time.
struct MergedTrackChecksums {
    enabled: bool,
    current: Option<(u32, u64, StreamingChecksum)>,
    finished: Vec<ExtractedTrackChecksum>,
}

impl MergedTrackChecksums {
    fn new(enabled: bool) -> Self {
        Self {
            enabled,
            current: None,
            finished: Vec::new(),
        }
    }

    /// Hash one cooked frame of `track_number`, closing the previous track's
    /// checksum when the track changes.
    fn update(&mut self, context: &OperationContext, track_number: u32, data: &[u8]) -> Result<()> {
        if !self.enabled {
            return Ok(());
        }
        if self
            .current
            .as_ref()
            .is_some_and(|(number, _, _)| *number != track_number)
        {
            self.close_current()?;
        }
        if self.current.is_none() {
            self.current = create_extract_checksum(context, false)?
                .map(|checksum| (track_number, 0, checksum));
        }
        if let Some((_, size_bytes, checksum)) = self.current.as_mut() {
            checksum.update(data)?;
            *size_bytes += data.len() as u64;
        }
        Ok(())
    }

    fn close_current(&mut self) -> Result<()> {
        if let Some((number, size_bytes, checksum)) = self.current.take() {
            self.finished.push(ExtractedTrackChecksum {
                number,
                size_bytes,
                values: checksum.finalize()?,
            });
        }
        Ok(())
    }

    fn finish(mut self) -> Result<Vec<ExtractedTrackChecksum>> {
        self.close_current()?;
        Ok(self.finished)
    }
}

/// Reject a decode that stopped before every track frame was routed.
fn ensure_router_finished(
    router: &DiscFrameRouter<'_>,
    expected_frames: u64,
    media_label: &str,
) -> Result<()> {
    if router.processed_frames() != expected_frames || !router.finished() {
        return Err(RomWeaverError::Validation(format!(
            "{media_label} chd ended before all track frames were decoded"
        )));
    }
    Ok(())
}

/// Output file stem taken from the source name, or `output` when it has none.
fn disc_output_stem(request: &ContainerExtractRequest) -> &str {
    request
        .source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("output")
}

/// The files a CD extract writes for `plan`.
fn cd_plan_outputs(
    request: &ContainerExtractRequest,
    stem: &str,
    plan: &CdSelectionPlan,
) -> Vec<PathBuf> {
    let mut outputs = Vec::new();
    if plan.write_cue {
        outputs.push(request.out_dir.join(format!("{stem}.cue")));
    }
    if plan.write_single_bin {
        outputs.push(request.out_dir.join(&plan.single_bin_name));
    }
    outputs.extend(selected_track_paths(
        request,
        &plan.split_track_names,
        &plan.write_split_tracks,
    ));
    outputs
}

/// The files a GD-ROM extract writes for `plan`.
fn gd_plan_outputs(
    request: &ContainerExtractRequest,
    stem: &str,
    plan: &GdSelectionPlan,
) -> Vec<PathBuf> {
    let mut outputs =
        selected_track_paths(request, &plan.track_names, &plan.write_tracks).collect::<Vec<_>>();
    if plan.write_gdi {
        outputs.push(request.out_dir.join(format!("{stem}.gdi")));
    }
    outputs
}

/// Output paths of the tracks marked in `write_tracks`, which is parallel to `track_names`.
fn selected_track_paths<'a>(
    request: &'a ContainerExtractRequest,
    track_names: &'a [String],
    write_tracks: &'a [bool],
) -> impl Iterator<Item = PathBuf> + 'a {
    track_names
        .iter()
        .zip(write_tracks)
        .filter(|(_, write)| **write)
        .map(|(name, _)| request.out_dir.join(name))
}

/// Reject an extract whose kind-filter or selections produced no output files.
fn ensure_disc_outputs_produced(
    request: &ContainerExtractRequest,
    selection_requested: bool,
    produced_outputs: &[PathBuf],
    media_label: &str,
) -> Result<()> {
    if request.kind_filter.enabled() && produced_outputs.is_empty() {
        return Err(RomWeaverError::no_matching_extract_entries(
            &request.source,
            &request.kind_filter.flag_label(),
            "",
        ));
    }
    if selection_requested && produced_outputs.is_empty() {
        return Err(RomWeaverError::Validation(format!(
            "requested selections resolved to no extractable {media_label} outputs"
        )));
    }
    Ok(())
}

fn quoted_output_list(produced_outputs: &[PathBuf]) -> String {
    produced_outputs
        .iter()
        .map(|path| format!("`{}`", path.display()))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Number of produced outputs and their total size on disk.
fn written_output_totals(produced_outputs: &[PathBuf]) -> (usize, u64) {
    let written_bytes = produced_outputs
        .iter()
        .filter_map(|path| fs::metadata(path).ok().map(|metadata| metadata.len()))
        .sum::<u64>();
    (produced_outputs.len(), written_bytes)
}

/// Build the succeeded extract report with its file, byte, checksum, and path details.
fn disc_extract_report(
    (format, label): (&str, String),
    execution: &ThreadExecution,
    produced_outputs: &[PathBuf],
    (file_count, written_bytes): (usize, u64),
    output_checksums: Vec<ExtractedFileChecksum>,
) -> OperationReport {
    let report = OperationReport::succeeded(
        OperationFamily::Container,
        Some(format.to_string()),
        "extract",
        label,
        Some(100.0),
        Some(execution.clone()),
    );
    let report =
        attach_extraction_details(report, file_count, file_count, written_bytes, execution);
    let report = attach_extract_checksum_details(report, output_checksums);
    attach_emitted_file_paths(report, produced_outputs)
}

#[cfg(test)]
#[path = "../../tests/unit/disc_extract.rs"]
mod disc_extract_tests;
