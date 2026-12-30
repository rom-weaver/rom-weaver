use std::cell::{Cell, RefCell};

use super::*;

pub struct ChdContainerHandler;

/// Removes the tracked output files on drop unless [`commit`](Self::commit)ed.
/// Incremental CHD writes can fail or panic mid-file; cleanup prevents partial
/// output from blocking `--no-overwrite` retries.
///
/// Paths are tracked only after this operation creates or truncates them, so a
/// refused pre-existing file is never deleted. Interior mutability lets deep
/// writer call chains share the guard immutably.
pub(super) struct ChdOutputCleanup {
    paths: RefCell<Vec<PathBuf>>,
    committed: Cell<bool>,
}

impl ChdOutputCleanup {
    pub(super) fn new() -> Self {
        Self {
            paths: RefCell::new(Vec::new()),
            committed: Cell::new(false),
        }
    }

    /// Create and then track output, preserving files refused by `--no-overwrite`.
    pub(super) fn create_output(&self, path: &Path, overwrite: bool) -> Result<File> {
        let file = create_extract_output_file(path, overwrite)?;
        self.paths.borrow_mut().push(path.to_path_buf());
        Ok(file)
    }

    /// Track output already created or truncated elsewhere in this operation.
    pub(super) fn track(&self, path: PathBuf) {
        self.paths.borrow_mut().push(path);
    }

    pub(super) fn commit(&self) {
        self.committed.set(true);
    }
}

impl Drop for ChdOutputCleanup {
    fn drop(&mut self) {
        if self.committed.get() {
            return;
        }
        for path in self.paths.borrow().iter() {
            trace!(path = %path.display(), "removing partial chd output after error");
            let _ = fs::remove_file(path);
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct HdGeometry {
    cylinders: u32,
    heads: u32,
    sectors: u32,
    bytes_per_sector: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct DiscLayout {
    kind: DiscKind,
    tracks: Vec<DiscTrack>,
}

impl DiscLayout {
    fn logical_bytes(&self) -> Result<u64> {
        self.tracks.iter().try_fold(0_u64, |total, track| {
            let track_bytes = u64::from(track.frames)
                .checked_mul(u64::from(ChdContainerHandler::CD_FRAME_BYTES))
                .ok_or_else(|| {
                    RomWeaverError::Validation(format!(
                        "disc track {} is too large for current chd support",
                        track.number
                    ))
                })?;
            total.checked_add(track_bytes).ok_or_else(|| {
                RomWeaverError::Validation(
                    "disc logical size exceeded current chd limits".to_string(),
                )
            })
        })
    }

    /// Apply MAME's track padding to a freshly built CD-ROM or GD-ROM layout.
    ///
    /// Round every track (including any explicit GD `PAD` frames) up to
    /// `CD_TRACK_PADDING`, recording the zero-filled tail in `pad_frames` and
    /// `align_pad_frames`. Must run once while `align_pad_frames == 0`.
    fn apply_cd_track_padding(&mut self) {
        let padding = ChdContainerHandler::CD_TRACK_PADDING;
        for track in &mut self.tracks {
            let data_frames = track.frames;
            let pad = (padding - data_frames % padding) % padding;
            trace!(
                track = track.number,
                pad, "applying 4-frame track alignment"
            );
            track.align_pad_frames = pad;
            track.pad_frames = track.pad_frames.saturating_add(pad);
            track.frames = data_frames.saturating_add(pad);
        }
    }

    /// Redirect matching tracks to alternate path or memory sources. Shared-bin
    /// tracks retain their offsets. A track matches when its file is the same
    /// file as `original_path`, however either path spells it. An unmatched
    /// override errors rather than silently emitting original bytes, and so
    /// does one whose size differs from the original file: the layout's frame
    /// counts come from the original, so the replacement would be truncated
    /// or padded.
    fn apply_input_overrides(&mut self, overrides: &[CreateInputOverride]) -> Result<()> {
        for ovr in overrides {
            let original_len = fs::metadata(&ovr.original_path)?.len();
            let len = match &ovr.source {
                CreateInputSource::Path(path) => fs::metadata(path)?.len(),
                CreateInputSource::Bytes(bytes) => bytes.len() as u64,
            };
            if len != original_len {
                return Err(RomWeaverError::Validation(format!(
                    "disc create track override for `{}` is {len} bytes but the original track file is {original_len} bytes; stage the resized disc instead",
                    ovr.original_path.display()
                )));
            }
            let mut matched = false;
            for track in &mut self.tracks {
                let sources = std::iter::once((&mut track.file_path, &mut track.memory_source))
                    .chain(
                        track
                            .tail
                            .iter_mut()
                            .map(|tail| (&mut tail.file_path, &mut tail.memory_source)),
                    );
                for (file_path, memory_source) in sources {
                    if !is_same_track_file(file_path, &ovr.original_path) {
                        continue;
                    }
                    trace!(
                        track = track.number,
                        track_file = %file_path.display(),
                        original = %ovr.original_path.display(),
                        "disc create track override matched"
                    );
                    match &ovr.source {
                        CreateInputSource::Path(path) => {
                            *file_path = path.clone();
                            *memory_source = None;
                        }
                        CreateInputSource::Bytes(bytes) => {
                            *memory_source = Some(Arc::clone(bytes));
                        }
                    }
                    matched = true;
                }
            }
            if !matched {
                return Err(RomWeaverError::Validation(format!(
                    "disc create track override for `{}` matched no track in the layout",
                    ovr.original_path.display()
                )));
            }
        }
        Ok(())
    }
}

/// Whether two paths name the same disc track file. A sheet and its caller can
/// spell one file differently: `./a.bin` versus `a.bin`, or a case variant
/// that is the same file (a case-insensitive filesystem or a symlink). Paths
/// are first compared with `.` components dropped. A case-only variant then
/// matches only when it is the same file. Differently named hard links or
/// symlinks stay separate tracks, as they do for `--no-compress` output.
/// WASI has no file identity API, so wasm builds compare lexically only.
fn is_same_track_file(track_path: &Path, original_path: &Path) -> bool {
    let without_cur_dir = |path: &Path| {
        path.components()
            .filter(|component| *component != std::path::Component::CurDir)
            .collect::<PathBuf>()
    };
    let (track_path, original_path) = (without_cur_dir(track_path), without_cur_dir(original_path));
    if track_path == original_path {
        return true;
    }
    if !track_path
        .to_string_lossy()
        .eq_ignore_ascii_case(&original_path.to_string_lossy())
    {
        return false;
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        same_file::is_same_file(&track_path, &original_path).unwrap_or(false)
    }
    #[cfg(target_arch = "wasm32")]
    {
        false
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct AvProfile {
    frame_bytes: u32,
    fps: u32,
    fpsfrac: u32,
    width: u32,
    height: u32,
    interlaced: u32,
    channels: u32,
    sample_rate: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct DiscTrack {
    pub(crate) number: u32,
    pub(crate) mode: DiscTrackMode,
    pub(crate) file_path: PathBuf,
    /// When set, the track's bytes are read from this in-memory buffer instead
    /// of `file_path` - used for a freshly produced track (e.g. a patched track)
    /// sourced from memory rather than a staged file. `file_offset_bytes` still
    /// indexes into the buffer, matching the file case so the emitted stream is
    /// byte-identical.
    memory_source: Option<Arc<[u8]>>,
    pub(crate) file_offset_bytes: u64,
    pub(crate) frames: u32,
    pub(crate) pregap_frames: u32,
    pub(crate) postgap_frames: u32,
    pub(crate) pregap_has_data: bool,
    has_subcode: bool,
    pad_frames: u32,
    /// Zero-filled tail added by chdman's 4-frame track alignment. Included in
    /// `frames` and `pad_frames`, but excluded from the metadata `FRAMES`/`PAD`.
    align_pad_frames: u32,
    /// Report the track's own type (no `V` prefix) as `PGTYPE`. chdman does
    /// this for a GD cue's first track when the sheet has an `INDEX 00` line
    /// (even a zero-length pregap), because it only resets the pregap type for
    /// tracks 2 and up.
    pgtype_track_mode: bool,
    /// Data frames at the end of this track that are read from the start of
    /// the next track's file, from its byte 0 even for a WAVE file (chdman
    /// moves a GD cue track's `INDEX 00` pregap onto the end of the previous
    /// track).
    tail: Option<Box<TrackTail>>,
    pub(crate) swap_audio_on_read: bool,
}

/// A run of frames appended to a track from another track's source.
#[derive(Clone, Debug, PartialEq, Eq)]
struct TrackTail {
    mode: DiscTrackMode,
    file_path: PathBuf,
    memory_source: Option<Arc<[u8]>>,
    file_offset_bytes: u64,
    frames: u32,
    swap_audio_on_read: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DiscKind {
    CdRom,
    GdRom,
}

impl DiscKind {
    fn metadata_tag(self) -> u32 {
        match self {
            Self::CdRom => CDROM_TRACK_METADATA2_TAG,
            Self::GdRom => GDROM_TRACK_METADATA_TAG,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DiscTrackMode {
    Mode1,
    Mode1Raw,
    Mode2,
    Mode2Form1,
    Mode2Form2,
    Mode2FormMix,
    Mode2Raw,
    Audio,
}

/// Per-track byte source for [`DiscImageReader`]: a buffered file (the default)
/// or an in-memory cursor for a track sourced from memory.
enum TrackReader {
    File(BufReader<File>),
    Memory(Cursor<Arc<[u8]>>),
}

impl Read for TrackReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::File(reader) => reader.read(buf),
            Self::Memory(reader) => reader.read(buf),
        }
    }
}

/// Streams a layout's frames in chdman's order. Each track is its main data,
/// then its physical gap padding, then any tail frames moved onto it from the
/// next track's file, then the 4-frame alignment padding.
struct DiscImageReader<'a> {
    tracks: &'a [DiscTrack],
    track_index: usize,
    track_initialized: bool,
    track_reader: Option<TrackReader>,
    track_main_frames_remaining: u32,
    track_gap_pad_frames_remaining: u32,
    track_tail_frames_remaining: u32,
    track_align_pad_frames_remaining: u32,
    frame: Vec<u8>,
    frame_cursor: usize,
    frame_len: usize,
    data: Vec<u8>,
}

impl<'a> DiscImageReader<'a> {
    fn new(layout: &'a DiscLayout) -> Self {
        Self {
            tracks: &layout.tracks,
            track_index: 0,
            track_initialized: false,
            track_reader: None,
            track_main_frames_remaining: 0,
            track_gap_pad_frames_remaining: 0,
            track_tail_frames_remaining: 0,
            track_align_pad_frames_remaining: 0,
            frame: vec![0_u8; ChdContainerHandler::CD_FRAME_BYTES as usize],
            frame_cursor: 0,
            frame_len: 0,
            data: Vec::new(),
        }
    }

    fn open_track_reader(
        memory_source: Option<&Arc<[u8]>>,
        file_path: &Path,
        file_offset_bytes: u64,
    ) -> io::Result<TrackReader> {
        Ok(match memory_source {
            Some(bytes) => {
                let mut reader = Cursor::new(Arc::clone(bytes));
                reader.seek(SeekFrom::Start(file_offset_bytes))?;
                TrackReader::Memory(reader)
            }
            None => {
                let mut reader = BufReader::new(File::open(file_path)?);
                reader.seek(SeekFrom::Start(file_offset_bytes))?;
                TrackReader::File(reader)
            }
        })
    }

    fn load_next_frame(&mut self) -> io::Result<bool> {
        loop {
            if self.track_index >= self.tracks.len() {
                self.track_reader = None;
                return Ok(false);
            }

            let track = &self.tracks[self.track_index];
            if !self.track_initialized {
                let data_frames = track.frames.saturating_sub(track.pad_frames);
                let tail_frames = track
                    .tail
                    .as_ref()
                    .map_or(0, |tail| tail.frames)
                    .min(data_frames);
                let align_pad_frames = track.align_pad_frames.min(track.pad_frames);
                self.track_main_frames_remaining = data_frames - tail_frames;
                self.track_gap_pad_frames_remaining = track.pad_frames - align_pad_frames;
                self.track_tail_frames_remaining = tail_frames;
                self.track_align_pad_frames_remaining = align_pad_frames;
                self.track_initialized = true;
            }

            let in_main = self.track_main_frames_remaining > 0;
            let in_tail = !in_main
                && self.track_gap_pad_frames_remaining == 0
                && self.track_tail_frames_remaining > 0;
            if in_main || in_tail {
                let (mode, swap_audio, memory_source, file_path, file_offset_bytes) =
                    match (&track.tail, in_tail) {
                        (Some(tail), true) => (
                            tail.mode,
                            tail.swap_audio_on_read,
                            tail.memory_source.as_ref(),
                            tail.file_path.as_path(),
                            tail.file_offset_bytes,
                        ),
                        _ => (
                            track.mode,
                            track.swap_audio_on_read,
                            track.memory_source.as_ref(),
                            track.file_path.as_path(),
                            track.file_offset_bytes,
                        ),
                    };
                if self.track_reader.is_none() {
                    self.track_reader = Some(Self::open_track_reader(
                        memory_source,
                        file_path,
                        file_offset_bytes,
                    )?);
                }
                let data_len = mode.data_bytes();
                if self.data.len() != data_len {
                    self.data.resize(data_len, 0);
                }
                self.track_reader
                    .as_mut()
                    .expect("track reader should be initialized")
                    .read_exact(&mut self.data)?;
                if swap_audio {
                    mode.swap_audio_bytes(&mut self.data);
                }
                self.frame.fill(0);
                self.frame[..data_len].copy_from_slice(&self.data);
                if in_main {
                    self.track_main_frames_remaining -= 1;
                    if self.track_main_frames_remaining == 0 {
                        self.track_reader = None;
                    }
                } else {
                    self.track_tail_frames_remaining -= 1;
                }
            } else if self.track_gap_pad_frames_remaining > 0 {
                self.frame.fill(0);
                self.track_gap_pad_frames_remaining -= 1;
            } else if self.track_align_pad_frames_remaining > 0 {
                self.frame.fill(0);
                self.track_align_pad_frames_remaining -= 1;
            } else {
                self.track_index += 1;
                self.track_initialized = false;
                self.track_reader = None;
                continue;
            }
            self.frame_cursor = 0;
            self.frame_len = self.frame.len();
            return Ok(true);
        }
    }
}

impl Read for DiscImageReader<'_> {
    fn read(&mut self, output: &mut [u8]) -> io::Result<usize> {
        if output.is_empty() {
            return Ok(0);
        }

        let mut written = 0_usize;
        while written < output.len() {
            if self.frame_cursor >= self.frame_len && !self.load_next_frame()? {
                break;
            }
            let available = self.frame_len.saturating_sub(self.frame_cursor);
            if available == 0 {
                break;
            }
            let write_len = available.min(output.len() - written);
            output[written..written + write_len]
                .copy_from_slice(&self.frame[self.frame_cursor..self.frame_cursor + write_len]);
            self.frame_cursor += write_len;
            written += write_len;
        }
        Ok(written)
    }
}

impl DiscTrackMode {
    fn cue_label(self) -> &'static str {
        match self {
            Self::Mode1 => "MODE1/2048",
            Self::Mode1Raw => "MODE1/2352",
            Self::Mode2 => "MODE2/2336",
            Self::Mode2Form1 => "MODE2/2048",
            Self::Mode2Form2 => "MODE2/2324",
            Self::Mode2FormMix => "MODE2_FORM_MIX",
            Self::Mode2Raw => "MODE2/2352",
            Self::Audio => "AUDIO",
        }
    }

    fn metadata_label(self) -> &'static str {
        match self {
            Self::Mode1 => "MODE1",
            Self::Mode1Raw => "MODE1_RAW",
            Self::Mode2 => "MODE2",
            Self::Mode2Form1 => "MODE2_FORM1",
            Self::Mode2Form2 => "MODE2_FORM2",
            Self::Mode2FormMix => "MODE2_FORM_MIX",
            Self::Mode2Raw => "MODE2_RAW",
            Self::Audio => "AUDIO",
        }
    }

    fn data_bytes(self) -> usize {
        match self {
            Self::Mode1 | Self::Mode2Form1 => 2048,
            Self::Mode2 | Self::Mode2FormMix => 2336,
            Self::Mode2Form2 => 2324,
            Self::Mode1Raw | Self::Mode2Raw | Self::Audio => 2352,
        }
    }

    /// `.gdi` track type and sector size as `chdman extractcd` writes them:
    /// type 0 for audio, 4 for every other track, with the track's data size.
    fn gdi_track_descriptor(self) -> (u32, u32) {
        let sector_bytes = u32::try_from(self.data_bytes()).unwrap_or(2352);
        match self {
            Self::Audio => (0, sector_bytes),
            _ => (4, sector_bytes),
        }
    }

    fn swap_audio_bytes(self, buffer: &mut [u8]) {
        if !matches!(self, Self::Audio) {
            return;
        }
        for pair in buffer.chunks_exact_mut(2) {
            pair.swap(0, 1);
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum ChdCreateKind {
    Raw,
    HardDisk(HdGeometry),
    Dvd,
    Disc(DiscLayout),
    Av(AvProfile),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ChdCreateModeOverride {
    Cd,
    Gd,
    Dvd,
    Raw,
    HardDisk,
    Av,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct ChdCompressionPlan {
    codecs: [ChdCodec; CHD_MAX_COMPRESSORS],
    primary_codec: ChdCodec,
}

/// What a create request resolves to before any output is written.
struct ChdCreatePlan {
    create_kind: ChdCreateKind,
    compression_plan: ChdCompressionPlan,
    /// The level handed to the codec, or `None` when an auto-selected level-less codec drops it.
    level_for_codec: Option<i32>,
    compression_level: i32,
    input_bytes: u64,
}

fn create_logical_bytes(create_kind: &ChdCreateKind, input_bytes: u64) -> Result<u64> {
    match create_kind {
        ChdCreateKind::Disc(layout) => layout.logical_bytes(),
        _ => Ok(input_bytes),
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct RustMetadataEntry {
    tag: u32,
    flags: u8,
    data: Vec<u8>,
}

const CDROM_OLD_METADATA_TAG: u32 = make_tag(b'C', b'H', b'C', b'D');
const CDROM_TRACK_METADATA_TAG: u32 = make_tag(b'C', b'H', b'T', b'R');
const GDROM_OLD_METADATA_TAG: u32 = make_tag(b'C', b'H', b'G', b'T');
const AV_METADATA_TAG: u32 = make_tag(b'A', b'V', b'A', b'V');
const AV_LD_METADATA_TAG: u32 = make_tag(b'A', b'V', b'L', b'D');

fn split_token(text: &str) -> Option<(&str, &str)> {
    let trimmed = text.trim_start();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        let token = &rest[..end];
        let remainder = &rest[end + 1..];
        Some((token, remainder))
    } else {
        let end = trimmed.find(char::is_whitespace).unwrap_or(trimmed.len());
        Some((&trimmed[..end], &trimmed[end..]))
    }
}

#[path = "core.rs"]
mod core;
#[path = "create_pipeline.rs"]
mod create_pipeline;
#[path = "disc_extract.rs"]
mod disc_extract;
pub use disc_extract::disc_sheet_extract_handler;
pub(crate) use disc_extract::split_cue_disc;
#[path = "handler_trait.rs"]
mod handler_trait;
#[path = "header_metadata.rs"]
mod header_metadata;
#[path = "infer.rs"]
mod infer;
#[path = "read_session.rs"]
mod read_session;
#[path = "verify.rs"]
mod verify;

/// The sync header that starts every CD data sector.
const CD_SYNC_HEADER: [u8; 12] = [
    0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00,
];
use create_pipeline::{CompressedCreateParams, UncompressedCreateParams};
use read_session::ChdReadSession;

#[cfg(test)]
#[path = "../../tests/unit/chd.rs"]
mod chd_tests;
