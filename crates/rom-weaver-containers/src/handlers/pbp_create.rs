//! Writes single-disc and multi-disc PlayStation 1 PBP (EBOOT) images.
//!
//! The container layout matches Popstation / PSXPackager and satisfies `pbp.rs`,
//! PCSX-ReARMed, and DuckStation (valid `PARAM.SFO`, `PSISOIMG + 0xBFC` ISO
//! offset, PSXPackager-style TOC, and trailing block-index end offset).

use super::pbp::PbpContainerHandler;
use super::*;
use crate::chd::{ChdContainerHandler, DiscTrack, DiscTrackMode};
use rom_weaver_checksum::{
    DETECT_PREFIX_BYTES, detect_disc_game_code, detect_rom_identity, platform_detection::platform,
};
use rom_weaver_core::{
    CreateInputOverride, CreateInputSource, DiscSheetKind, ERROR_CODE_DISC_NOT_PS1, IoOp,
    IoResultExt, detect_disc_sheet, enumerate_disc_sheet_refs, parallel_heap_reserve,
    paths_refer_to_same_file, reserve_parallel_heap,
};
use tracing::{debug, trace};

const PBP_VERSION: u32 = 0x0001_0000;
const DATA_PSAR_ALIGNMENT: usize = 0x1_0000;
const MULTI_DISC_HEADER_BYTES: usize = 0x8000;
const MULTI_DISC_ALIGNMENT: u64 = 0x8000;
const PSAR_ISO_OFFSET_U32: u32 = PbpContainerHandler::PSAR_ISO_OFFSET as u32;
const PSAR_DISC_HEADER_BYTES: usize = PbpContainerHandler::PSAR_ISO_OFFSET as usize;
const SECTOR_BYTES: usize = PbpContainerHandler::ISO_SECTOR_BYTES;
const BLOCK_SECTORS: usize = PbpContainerHandler::ISO_BLOCK_SECTORS;
const BLOCK_BYTES: usize = PbpContainerHandler::ISO_BLOCK_BYTES;
const INDEX_OFFSET: usize = PbpContainerHandler::PSAR_INDEX_OFFSET as usize;
const INDEX_ENTRY_BYTES: usize = PbpContainerHandler::PSAR_INDEX_ENTRY_SIZE;
/// One trailing entry is reserved for the PCSX-ReARMed end-offset sentinel.
const MAX_DATA_BLOCKS: usize = (PSAR_DISC_HEADER_BYTES - INDEX_OFFSET) / INDEX_ENTRY_BYTES - 1;
const MAX_TRACKS: usize = 99;
/// Highest frame count whose disc-relative MSF (`frames + 150`) still fits in 2-digit BCD minutes.
const MAX_DISC_SECTORS: u32 = 100 * 60 * 75 - 1 - 150;
/// 32 blocks (1.15 MiB) per parallel compression task.
const TASK_BLOCKS: usize = 32;
const TASK_BYTES: usize = TASK_BLOCKS * BLOCK_BYTES;
const WORKER_STATE_BYTES: usize = 512 * 1024;
const THREAD_STACK_BYTES: usize = 2 * 1024 * 1024;
const RAW_SECTOR_SYNC: [u8; 12] = crate::cd_sector::SYNC_PATTERN;
const MODE2_SECTOR_MODE: u8 = 0x02;
const MODE2_FORM1_USER_DATA_OFFSET: usize = 24;
const PVD_SECTOR: usize = 16;
const PVD_VOLUME_SIZE_OFFSET: usize = 80;
const TRACK_TYPE_MODE2_RAW: u8 = 0x41;
const TRACK_TYPE_AUDIO: u8 = 0x01;
const CD_XA_DISC_TYPE: u8 = 0x20;
const LEAD_IN_FRAMES: u32 = 150;
const PSAR_ISO_OFFSET_FIELD: usize = 0xBFC;
const PSAR_END_OFFSET_ADDEND: u32 = 0x2D31;
const SINGLE_DISC_META_OFFSET: usize = 0x1220;
const MULTI_DISC_TABLE_OFFSET: usize = 0x200;
const MULTI_DISC_GAME_ID_OFFSET: usize = 0x240;
const MULTI_DISC_END_ADDEND_OFFSET: usize = 0x260;
const MULTI_DISC_TITLE_OFFSET: usize = 0x2E8;
const MULTI_DISC_TITLE_LEN: usize = 128;
const DEFAULT_DISC_ID: [u8; 9] = *b"SLUS00000";

const SFO_MAGIC: [u8; 4] = *b"\0PSF";
const SFO_VERSION: u32 = 0x0000_0101;
const SFO_FMT_UTF8: u16 = 0x0204;
const SFO_FMT_U32: u16 = 0x0404;

/// A planned PBP create request, with every input validated up front.
#[derive(Clone, Debug)]
pub(crate) struct PbpCreatePlan {
    discs: Vec<PbpDiscPlan>,
    level: i32,
    title: String,
    total_logical_bytes: u64,
    total_tasks: usize,
}

#[derive(Clone, Debug)]
struct PbpDiscPlan {
    source_path: PathBuf,
    disc_id: [u8; 9],
    tracks: Vec<PbpTrackSpan>,
    toc: Vec<PbpTocEntry>,
    total_sectors: u32,
    block_count: usize,
}

#[derive(Clone, Debug)]
enum PbpTrackSource {
    File(PathBuf),
    Memory(Arc<[u8]>),
}

#[derive(Clone, Debug)]
struct PbpTrackSpan {
    source: PbpTrackSource,
    file_offset_bytes: u64,
    frames: u32,
    pregap_zero_frames: u32,
    postgap_zero_frames: u32,
    swap_audio_for_pbp: bool,
}

fn read_source_bytes(source: &PbpTrackSource, offset: u64, len: usize) -> Result<Vec<u8>> {
    match source {
        PbpTrackSource::File(path) => {
            let mut file = File::open(path).io_op(IoOp::Open, path)?;
            file.seek(SeekFrom::Start(offset))?;
            let mut bytes = vec![0u8; len];
            file.read_exact(&mut bytes)?;
            Ok(bytes)
        }
        PbpTrackSource::Memory(bytes) => {
            let start = usize::try_from(offset).map_err(|_| {
                RomWeaverError::Validation("pbp track source offset overflowed".into())
            })?;
            let end = start.checked_add(len).ok_or_else(|| {
                RomWeaverError::Validation("pbp track source range overflowed".into())
            })?;
            bytes.get(start..end).map(<[u8]>::to_vec).ok_or_else(|| {
                RomWeaverError::Validation(
                    "pbp track override ended before its planned sector range".into(),
                )
            })
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct PbpTocEntry {
    track_type: u8,
    track_number: u8,
    index01_frames: u32,
}

struct PbpCompressedTask {
    data: Vec<u8>,
    block_lengths: Vec<u32>,
}

struct PbpBlockCompressor<'a> {
    level: i32,
    buffers: &'a IoBufferPool,
    deflate: Option<flate2::Compress>,
    scratch: Vec<u8>,
}

impl<'a> PbpBlockCompressor<'a> {
    fn new(level: i32, buffers: &'a IoBufferPool) -> Self {
        Self {
            level,
            buffers,
            deflate: None,
            scratch: vec![0; BLOCK_BYTES],
        }
    }

    fn compress(&mut self, data: Vec<u8>) -> Result<PbpCompressedTask> {
        let mut stored = self.buffers.take_empty(data.len());
        let mut block_lengths = Vec::with_capacity(data.len() / BLOCK_BYTES);
        for block in data.chunks_exact(BLOCK_BYTES) {
            let compressed_len = if self.level == 0 {
                None
            } else {
                self.deflate_block(block)?
            };
            match compressed_len.filter(|len| *len < BLOCK_BYTES) {
                Some(len) => {
                    stored.extend_from_slice(&self.scratch[..len]);
                    block_lengths.push(len as u32);
                }
                None => {
                    stored.extend_from_slice(block);
                    block_lengths.push(BLOCK_BYTES as u32);
                }
            }
        }
        self.buffers.recycle(data);
        Ok(PbpCompressedTask {
            data: stored,
            block_lengths,
        })
    }

    fn deflate_block(&mut self, block: &[u8]) -> Result<Option<usize>> {
        let compression = flate2::Compression::new(self.level.unsigned_abs());
        let deflate = self
            .deflate
            .get_or_insert_with(|| flate2::Compress::new(compression, false));
        deflate.reset();
        let status = deflate
            .compress(block, &mut self.scratch, flate2::FlushCompress::Finish)
            .map_err(|error| {
                RomWeaverError::Validation(format!("pbp block compression failed: {error}"))
            })?;
        Ok((status == flate2::Status::StreamEnd).then(|| deflate.total_out() as usize))
    }
}

/// Streams raw 2352-byte sectors across one disc's tracks and synthetic gap runs.
struct DiscSectorStream {
    segments: Vec<SectorSegment>,
    cursor: usize,
    segment_remaining: usize,
    open_file: Option<(PathBuf, File)>,
    remaining_bytes: u64,
}

#[derive(Clone, Debug)]
enum SectorSegment {
    Zeros(usize),
    Source {
        source: PbpTrackSource,
        offset: u64,
        len: usize,
        swap_audio: bool,
    },
}

impl DiscSectorStream {
    fn new(disc: &PbpDiscPlan) -> Self {
        let mut segments = Vec::with_capacity(disc.tracks.len() * 2);
        for track in &disc.tracks {
            if track.pregap_zero_frames > 0 {
                segments.push(SectorSegment::Zeros(
                    track.pregap_zero_frames as usize * SECTOR_BYTES,
                ));
            }
            if track.frames > 0 {
                segments.push(SectorSegment::Source {
                    source: track.source.clone(),
                    offset: track.file_offset_bytes,
                    len: track.frames as usize * SECTOR_BYTES,
                    swap_audio: track.swap_audio_for_pbp,
                });
            }
            if track.postgap_zero_frames > 0 {
                segments.push(SectorSegment::Zeros(
                    track.postgap_zero_frames as usize * SECTOR_BYTES,
                ));
            }
        }
        let first_len = segments.first().map_or(0, SectorSegment::len);
        Self {
            segments,
            cursor: 0,
            segment_remaining: first_len,
            open_file: None,
            remaining_bytes: u64::from(disc.total_sectors) * SECTOR_BYTES as u64,
        }
    }

    fn read_task(&mut self, buffers: &IoBufferPool) -> Result<(Vec<u8>, u64)> {
        let byte_len = self.remaining_bytes.min(TASK_BYTES as u64) as usize;
        let mut buf = buffers.take_empty(TASK_BYTES);
        buf.resize(byte_len, 0);
        let mut filled = 0;
        while filled < byte_len {
            let written = self.read_from_current_segment(&mut buf[filled..byte_len])?;
            filled += written;
        }
        self.remaining_bytes -= byte_len as u64;
        // Final partial block is zero-padded to a full 16-sector PBP block.
        buf.resize(byte_len.next_multiple_of(BLOCK_BYTES), 0);
        Ok((buf, byte_len as u64))
    }

    fn read_from_current_segment(&mut self, dst: &mut [u8]) -> Result<usize> {
        while self.segment_remaining == 0 {
            self.cursor += 1;
            let Some(segment) = self.segments.get(self.cursor) else {
                return Err(RomWeaverError::Validation(
                    "pbp disc track stream ended earlier than planned".into(),
                ));
            };
            self.segment_remaining = segment.len();
        }
        let take = dst.len().min(self.segment_remaining);
        match self.segments[self.cursor].clone() {
            SectorSegment::Zeros(_) => {
                dst[..take].fill(0);
            }
            SectorSegment::Source {
                source,
                offset,
                len,
                swap_audio,
            } => {
                let consumed = (len - self.segment_remaining) as u64;
                self.read_source_segment(&source, offset + consumed, &mut dst[..take])?;
                if swap_audio {
                    swap_pcm_16bit(&mut dst[..take]);
                }
            }
        }
        self.segment_remaining -= take;
        Ok(take)
    }

    fn read_source_segment(
        &mut self,
        source: &PbpTrackSource,
        offset: u64,
        dst: &mut [u8],
    ) -> Result<()> {
        match source {
            PbpTrackSource::File(path) => {
                let file = self.file_for(path, offset)?;
                file.read_exact(dst)?;
                Ok(())
            }
            PbpTrackSource::Memory(bytes) => {
                let start = usize::try_from(offset).map_err(|_| {
                    RomWeaverError::Validation("pbp track source offset overflowed".into())
                })?;
                let end = start.checked_add(dst.len()).ok_or_else(|| {
                    RomWeaverError::Validation("pbp track source range overflowed".into())
                })?;
                let slice = bytes.get(start..end).ok_or_else(|| {
                    RomWeaverError::Validation(
                        "pbp track override ended before its planned sector range".into(),
                    )
                })?;
                dst.copy_from_slice(slice);
                Ok(())
            }
        }
    }

    fn file_for(&mut self, path: &Path, offset: u64) -> Result<&mut File> {
        let needs_open = self
            .open_file
            .as_ref()
            .is_none_or(|(open_path, _)| open_path != path);
        if needs_open {
            let mut file = File::open(path).io_op(IoOp::Open, path)?;
            file.seek(SeekFrom::Start(offset))?;
            self.open_file = Some((path.to_path_buf(), file));
        }
        let (_, file) = self.open_file.as_mut().expect("opened above");
        if needs_open {
            return Ok(file);
        }
        let current = file.stream_position()?;
        if current != offset {
            file.seek(SeekFrom::Start(offset))?;
        }
        Ok(file)
    }
}

impl SectorSegment {
    fn len(&self) -> usize {
        match self {
            Self::Zeros(len) | Self::Source { len, .. } => *len,
        }
    }
}

fn swap_pcm_16bit(bytes: &mut [u8]) {
    for pair in bytes.chunks_exact_mut(2) {
        pair.swap(0, 1);
    }
}

#[derive(Clone, Copy)]
enum SfoValue<'a> {
    Utf8(&'a str, usize),
    U32(u32),
}

fn build_param_sfo(disc_id: &[u8; 9], disc_count: usize, title: &str) -> Vec<u8> {
    let disc_id_str = std::str::from_utf8(disc_id).unwrap_or("SLUS00000");
    // Keys MUST be sorted lexicographically per PSP SFO specification.
    let entries: [(&str, SfoValue<'_>); 9] = [
        ("BOOTABLE", SfoValue::U32(1)),
        ("CATEGORY", SfoValue::Utf8("ME", 4)),
        ("DISC_ID", SfoValue::Utf8(disc_id_str, 16)),
        ("DISC_TOTAL", SfoValue::U32(disc_count as u32)),
        ("DISC_VERSION", SfoValue::Utf8("1.00", 8)),
        ("PARENTAL_LEVEL", SfoValue::U32(1)),
        ("PSP_SYSTEM_VER", SfoValue::Utf8("3.01", 8)),
        ("REGION", SfoValue::U32(0x8000)),
        ("TITLE", SfoValue::Utf8(title, 128)),
    ];
    let mut key_table = Vec::new();
    let mut data_table = Vec::new();
    let mut index = Vec::with_capacity(entries.len() * 16);
    for (key, value) in entries {
        let key_offset = key_table.len() as u16;
        key_table.extend_from_slice(key.as_bytes());
        key_table.push(0);
        let data_offset = data_table.len() as u32;
        let (fmt, data_len, max_len) = encode_sfo_value(value, &mut data_table);
        index.extend_from_slice(&key_offset.to_le_bytes());
        index.extend_from_slice(&fmt.to_le_bytes());
        index.extend_from_slice(&data_len.to_le_bytes());
        index.extend_from_slice(&max_len.to_le_bytes());
        index.extend_from_slice(&data_offset.to_le_bytes());
    }
    let key_table_offset = 20 + index.len();
    let key_padded_len = key_table.len().next_multiple_of(4);
    key_table.resize(key_padded_len, 0);
    let data_table_offset = key_table_offset + key_table.len();
    let mut out = Vec::with_capacity(data_table_offset + data_table.len());
    out.extend_from_slice(&SFO_MAGIC);
    out.extend_from_slice(&SFO_VERSION.to_le_bytes());
    out.extend_from_slice(&(key_table_offset as u32).to_le_bytes());
    out.extend_from_slice(&(data_table_offset as u32).to_le_bytes());
    out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    out.extend_from_slice(&index);
    out.extend_from_slice(&key_table);
    out.extend_from_slice(&data_table);
    out
}

fn encode_sfo_value(value: SfoValue<'_>, data_table: &mut Vec<u8>) -> (u16, u32, u32) {
    match value {
        SfoValue::U32(number) => {
            data_table.extend_from_slice(&number.to_le_bytes());
            (SFO_FMT_U32, 4, 4)
        }
        SfoValue::Utf8(text, max_len) => {
            let truncated = truncate_utf8(text, max_len.saturating_sub(1));
            let data_len = truncated.len() + 1;
            data_table.extend_from_slice(truncated.as_bytes());
            data_table.resize(data_table.len() + (max_len - truncated.len()), 0);
            (SFO_FMT_UTF8, data_len as u32, max_len as u32)
        }
    }
}

fn truncate_utf8(text: &str, max_bytes: usize) -> &str {
    if text.len() <= max_bytes {
        return text;
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

fn encode_bcd(value: u8) -> u8 {
    ((value / 10) << 4) | (value % 10)
}

fn write_msf_bcd(dst: &mut [u8], frames: u32) {
    let minutes = (frames / (60 * 75)) as u8;
    let seconds = ((frames / 75) % 60) as u8;
    let sector = (frames % 75) as u8;
    dst[0] = encode_bcd(minutes);
    dst[1] = encode_bcd(seconds);
    dst[2] = encode_bcd(sector);
}

fn format_psar_game_id(disc_id: &[u8; 9]) -> [u8; 11] {
    let mut formatted = [0u8; 11];
    formatted[0] = b'_';
    formatted[1..5].copy_from_slice(&disc_id[..4]);
    formatted[5] = b'_';
    formatted[6..11].copy_from_slice(&disc_id[4..9]);
    formatted
}

fn write_u32_le(buf: &mut [u8], offset: usize, value: u32) {
    buf[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
}

fn write_padded_title(buf: &mut [u8], offset: usize, title: &str) {
    let truncated = truncate_utf8(title, MULTI_DISC_TITLE_LEN - 1);
    buf[offset..offset + truncated.len()].copy_from_slice(truncated.as_bytes());
}

fn build_outer_pbp_header(
    sfo_len: usize,
    psar_offset: u32,
) -> [u8; PbpContainerHandler::PBP_HEADER_SIZE] {
    let mut header = [0u8; PbpContainerHandler::PBP_HEADER_SIZE];
    header[..4].copy_from_slice(&PBP_SIGNATURE);
    write_u32_le(&mut header, 4, PBP_VERSION);
    let sfo_start = PbpContainerHandler::PBP_HEADER_SIZE as u32;
    let empty_section = sfo_start + sfo_len as u32;
    write_u32_le(&mut header, 8, sfo_start);
    for slot in 1..7 {
        write_u32_le(&mut header, 8 + slot * 4, empty_section);
    }
    write_u32_le(&mut header, 8 + 7 * 4, psar_offset);
    header
}

fn write_toc(header: &mut [u8], disc: &PbpDiscPlan) {
    let base = PbpContainerHandler::PSAR_TOC_OFFSET as usize;
    let first_type = disc.toc[0].track_type;
    let last_type = disc.toc.last().map_or(first_type, |entry| entry.track_type);
    header[base] = first_type;
    header[base + 2] = 0xA0;
    header[base + 7] = encode_bcd(1);
    header[base + 8] = CD_XA_DISC_TYPE;

    header[base + 10] = last_type;
    header[base + 12] = 0xA1;
    header[base + 17] = encode_bcd(disc.toc.len() as u8);

    header[base + 20] = TRACK_TYPE_AUDIO;
    header[base + 22] = 0xA2;
    write_msf_bcd(&mut header[base + 27..base + 30], disc.total_sectors);

    for (index, track) in disc.toc.iter().enumerate() {
        let entry = base + 30 + index * 10;
        header[entry] = track.track_type;
        header[entry + 2] = encode_bcd(track.track_number);
        write_msf_bcd(&mut header[entry + 3..entry + 6], track.index01_frames);
        write_msf_bcd(
            &mut header[entry + 7..entry + 10],
            track.index01_frames + LEAD_IN_FRAMES,
        );
    }
}

struct DiscHeaderInput<'a> {
    disc: &'a PbpDiscPlan,
    title: &'a str,
    single_disc: bool,
    indexes: &'a [(u32, u32)],
    payload_len: u32,
}

fn build_disc_header(input: &DiscHeaderInput<'_>) -> Result<Vec<u8>> {
    let aligned_end = PSAR_ISO_OFFSET_U32
        .checked_add(input.payload_len)
        .and_then(|value| value.checked_next_multiple_of(16))
        .ok_or_else(|| {
            RomWeaverError::Validation("pbp disc payload exceeds the 4 GiB PBP format limit".into())
        })?;
    let mut header = vec![0u8; PSAR_DISC_HEADER_BYTES];
    header[..12].copy_from_slice(&PbpContainerHandler::SINGLE_DISC_MAGIC);
    write_u32_le(&mut header, 12, aligned_end);
    header[PbpContainerHandler::PSAR_GAME_ID_OFFSET as usize
        ..PbpContainerHandler::PSAR_GAME_ID_OFFSET as usize + 11]
        .copy_from_slice(&format_psar_game_id(&input.disc.disc_id));
    write_toc(&mut header, input.disc);
    // DuckStation reads the ISO data offset from PSISOIMG + 0xBFC.
    write_u32_le(&mut header, PSAR_ISO_OFFSET_FIELD, PSAR_ISO_OFFSET_U32);
    if input.single_disc {
        let end_with_addend = aligned_end
            .checked_add(PSAR_END_OFFSET_ADDEND)
            .ok_or_else(|| {
                RomWeaverError::Validation("pbp output exceeds the 4 GiB PBP format limit".into())
            })?;
        write_u32_le(&mut header, SINGLE_DISC_META_OFFSET, end_with_addend);
    }
    header[SINGLE_DISC_META_OFFSET + 8] = 0xFF;
    header[SINGLE_DISC_META_OFFSET + 9] = 0x07;
    write_padded_title(&mut header, SINGLE_DISC_META_OFFSET + 12, input.title);
    header[SINGLE_DISC_META_OFFSET + 12 + MULTI_DISC_TITLE_LEN] = 0x03;

    for (index, &(offset, length)) in input.indexes.iter().enumerate() {
        let pos = INDEX_OFFSET + index * INDEX_ENTRY_BYTES;
        write_u32_le(&mut header, pos, offset);
        write_u32_le(&mut header, pos + 4, length);
    }
    // End-offset sentinel lets PCSX-ReARMed and rom-weaver compute the last block's length.
    let sentinel = INDEX_OFFSET + input.indexes.len() * INDEX_ENTRY_BYTES;
    write_u32_le(&mut header, sentinel, input.payload_len);
    Ok(header)
}

fn build_multi_disc_header(
    first_disc_id: &[u8; 9],
    disc_offsets: &[u32],
    psar_end: u32,
    title: &str,
) -> Result<Vec<u8>> {
    let end_with_addend = psar_end
        .checked_add(PSAR_END_OFFSET_ADDEND)
        .ok_or_else(|| {
            RomWeaverError::Validation("pbp output exceeds the 4 GiB PBP format limit".into())
        })?;
    let mut header = vec![0u8; MULTI_DISC_HEADER_BYTES];
    header[..16].copy_from_slice(&PbpContainerHandler::MULTI_DISC_MAGIC);
    write_u32_le(&mut header, 16, psar_end);
    for (index, &key) in PbpContainerHandler::MULTI_DISC_HEADER_KEYS
        .iter()
        .enumerate()
    {
        write_u32_le(&mut header, 24 + index * 4, key);
    }
    for (index, &offset) in disc_offsets.iter().enumerate() {
        write_u32_le(&mut header, MULTI_DISC_TABLE_OFFSET + index * 4, offset);
    }
    header[MULTI_DISC_GAME_ID_OFFSET..MULTI_DISC_GAME_ID_OFFSET + 11]
        .copy_from_slice(&format_psar_game_id(first_disc_id));
    write_u32_le(&mut header, MULTI_DISC_END_ADDEND_OFFSET, end_with_addend);
    write_padded_title(&mut header, MULTI_DISC_TITLE_OFFSET, title);
    write_u32_le(
        &mut header,
        MULTI_DISC_TITLE_OFFSET + MULTI_DISC_TITLE_LEN,
        7,
    );
    Ok(header)
}

fn not_ps1_error(input: &Path, reason: &str) -> RomWeaverError {
    RomWeaverError::coded(
        ERROR_CODE_DISC_NOT_PS1,
        format!(
            "`{}` {reason}; pbp create only supports PlayStation 1 Mode 2/2352 CD images (.cue or raw .bin)",
            input.display()
        ),
    )
}

fn parse_disc_id_bytes(code: Option<String>) -> [u8; 9] {
    let Some(code) = code else {
        return DEFAULT_DISC_ID;
    };
    let clean: Vec<u8> = code
        .bytes()
        .filter(|byte| byte.is_ascii_alphanumeric())
        .map(|byte| byte.to_ascii_uppercase())
        .collect();
    clean.try_into().unwrap_or(DEFAULT_DISC_ID)
}

fn validate_ps1_track_prefix(
    input: &Path,
    track1: &PbpTrackSpan,
    total_sectors: u32,
) -> Result<[u8; 9]> {
    let track1_bytes = u64::from(track1.frames) * SECTOR_BYTES as u64;
    let read_len = usize::try_from(track1_bytes.min(DETECT_PREFIX_BYTES as u64)).unwrap_or(0);
    let min_bytes = (PVD_SECTOR + 1) * SECTOR_BYTES;
    if read_len < min_bytes {
        return Err(not_ps1_error(
            input,
            "is too small to hold an ISO 9660 volume descriptor at sector 16",
        ));
    }
    let prefix = read_source_bytes(&track1.source, track1.file_offset_bytes, read_len)?;

    if prefix[..12] != RAW_SECTOR_SYNC || prefix[15] != MODE2_SECTOR_MODE {
        return Err(not_ps1_error(
            input,
            "does not start with a raw Mode 2/2352 CD sector",
        ));
    }
    let pvd_sector = &prefix[PVD_SECTOR * SECTOR_BYTES..(PVD_SECTOR + 1) * SECTOR_BYTES];
    if pvd_sector[..12] != RAW_SECTOR_SYNC || pvd_sector[15] != MODE2_SECTOR_MODE {
        return Err(not_ps1_error(
            input,
            "does not contain a Mode 2/2352 sector at LBA 16",
        ));
    }
    let pvd = &pvd_sector[MODE2_FORM1_USER_DATA_OFFSET..];
    if pvd[0] != 0x01 || &pvd[1..6] != b"CD001" {
        return Err(not_ps1_error(
            input,
            "does not contain an ISO 9660 primary volume descriptor at sector 16",
        ));
    }
    let volume_sectors = u32::from_le_bytes([
        pvd[PVD_VOLUME_SIZE_OFFSET],
        pvd[PVD_VOLUME_SIZE_OFFSET + 1],
        pvd[PVD_VOLUME_SIZE_OFFSET + 2],
        pvd[PVD_VOLUME_SIZE_OFFSET + 3],
    ]);
    if volume_sectors == 0 || volume_sectors > total_sectors {
        return Err(not_ps1_error(
            input,
            "reports an ISO 9660 volume size outside its disc bounds",
        ));
    }
    let identity = detect_rom_identity(&prefix, track1_bytes, Some(".bin"));
    match identity.platform {
        Some(platform::PS1) => {}
        Some(detected) => {
            return Err(not_ps1_error(
                input,
                &format!("is a {detected} disc, not a PlayStation 1 disc"),
            ));
        }
        None => {
            return Err(not_ps1_error(
                input,
                "is not identified as a PlayStation 1 disc",
            ));
        }
    }
    Ok(parse_disc_id_bytes(detect_disc_game_code(&prefix)))
}

fn check_cue_missing_tracks(cue_path: &Path) -> Result<()> {
    let directory = cue_path.parent().unwrap_or_else(|| Path::new("."));
    let missing: Vec<String> = enumerate_disc_sheet_refs(cue_path)?
        .referenced_files
        .iter()
        .map(|name| directory.join(name))
        .filter(|path| !path.is_file())
        .map(|path| format!("`{}`", path.display()))
        .collect();
    if !missing.is_empty() {
        return Err(RomWeaverError::Validation(format!(
            "cue `{}` is missing track files: {}",
            cue_path.display(),
            missing.join(", ")
        )));
    }
    Ok(())
}

struct PlannedCueTrack {
    span: PbpTrackSpan,
    toc: PbpTocEntry,
    next_frame: u32,
}

fn plan_cue_track(
    cue_path: &Path,
    track: &DiscTrack,
    index: usize,
    current_frame: u32,
) -> Result<PlannedCueTrack> {
    let track_type = match (index, track.mode) {
        (0, DiscTrackMode::Mode2Raw) => TRACK_TYPE_MODE2_RAW,
        (_, DiscTrackMode::Audio) if index > 0 => TRACK_TYPE_AUDIO,
        _ => {
            return Err(not_ps1_error(
                cue_path,
                &format!(
                    "uses unsupported track {} mode {:?}; track 1 must be MODE2/2352 and later tracks AUDIO",
                    track.number, track.mode
                ),
            ));
        }
    };
    if index == 0 && track.pregap_frames > 0 {
        return Err(RomWeaverError::Validation(format!(
            "cue `{}` track 1 has a pregap; track 1 must start at sector 00:00:00",
            cue_path.display()
        )));
    }
    let pregap_zero_frames = if track.pregap_has_data {
        0
    } else {
        track.pregap_frames
    };
    let index01_frames = current_frame
        .checked_add(track.pregap_frames)
        .ok_or_else(|| RomWeaverError::Validation("pbp track frame offset overflowed".into()))?;
    let track_total_frames = pregap_zero_frames
        .checked_add(track.frames)
        .and_then(|value| value.checked_add(track.postgap_frames))
        .ok_or_else(|| RomWeaverError::Validation("pbp disc sector count overflowed".into()))?;
    let next_frame = current_frame
        .checked_add(track_total_frames)
        .ok_or_else(|| RomWeaverError::Validation("pbp disc sector count overflowed".into()))?;
    Ok(PlannedCueTrack {
        span: PbpTrackSpan {
            source: PbpTrackSource::File(track.file_path.clone()),
            file_offset_bytes: track.file_offset_bytes,
            frames: track.frames,
            pregap_zero_frames,
            postgap_zero_frames: track.postgap_frames,
            // CHD swaps little-endian BINARY/WAVE to big-endian; PBP keeps little-endian, so only
            // big-endian MOTOROLA (`swap_audio_on_read == false`) needs byte swapping.
            swap_audio_for_pbp: track.mode == DiscTrackMode::Audio && !track.swap_audio_on_read,
        },
        toc: PbpTocEntry {
            track_type,
            track_number: track.number as u8,
            index01_frames,
        },
        next_frame,
    })
}

fn convert_cue_tracks(
    cue_path: &Path,
    tracks: &[DiscTrack],
) -> Result<(Vec<PbpTrackSpan>, Vec<PbpTocEntry>, u32)> {
    if tracks.len() > MAX_TRACKS {
        return Err(RomWeaverError::Validation(format!(
            "cue `{}` has {} tracks; pbp supports at most {MAX_TRACKS} tracks per disc",
            cue_path.display(),
            tracks.len()
        )));
    }
    let mut spans = Vec::with_capacity(tracks.len());
    let mut toc = Vec::with_capacity(tracks.len());
    let mut current_frame = 0u32;
    for (index, track) in tracks.iter().enumerate() {
        let expected_number = (index + 1) as u32;
        if track.number != expected_number {
            return Err(RomWeaverError::Validation(format!(
                "cue `{}` has non-sequential track {} (expected {expected_number})",
                cue_path.display(),
                track.number
            )));
        }
        let planned = plan_cue_track(cue_path, track, index, current_frame)?;
        spans.push(planned.span);
        toc.push(planned.toc);
        current_frame = planned.next_frame;
    }
    Ok((spans, toc, current_frame))
}

fn validate_sector_bounds(input: &Path, total_sectors: u32) -> Result<usize> {
    if total_sectors > MAX_DISC_SECTORS {
        return Err(RomWeaverError::Validation(format!(
            "`{}` has {total_sectors} sectors, exceeding the PBP TOC limit of {MAX_DISC_SECTORS} sectors",
            input.display()
        )));
    }
    let block_count = (total_sectors as usize).div_ceil(BLOCK_SECTORS);
    if block_count > MAX_DATA_BLOCKS {
        return Err(RomWeaverError::Validation(format!(
            "`{}` requires {block_count} blocks, exceeding the PBP index capacity of {MAX_DATA_BLOCKS} blocks",
            input.display()
        )));
    }
    Ok(block_count)
}

fn plan_cue_disc(input: &Path) -> Result<PbpDiscPlan> {
    check_cue_missing_tracks(input)?;
    let (tracks, high_density_first) = ChdContainerHandler.resolve_cue_tracks(input)?;
    if high_density_first.is_some() {
        return Err(not_ps1_error(input, "is a Dreamcast GD-ROM cue sheet"));
    }
    let (spans, toc, total_sectors) = convert_cue_tracks(input, &tracks)?;
    let block_count = validate_sector_bounds(input, total_sectors)?;
    let disc_id = validate_ps1_track_prefix(input, &spans[0], total_sectors)?;
    Ok(PbpDiscPlan {
        source_path: input.to_path_buf(),
        disc_id,
        tracks: spans,
        toc,
        total_sectors,
        block_count,
    })
}

/// Whether a CUE sheet resolves to a PlayStation 1 MODE2/2352 disc PBP creation accepts.
pub fn cue_is_pbp_compatible(input: &Path) -> bool {
    detect_disc_sheet(input) == Some(DiscSheetKind::Cue) && plan_cue_disc(input).is_ok()
}

fn plan_raw_bin_disc(input: &Path) -> Result<PbpDiscPlan> {
    let metadata = fs::metadata(input).io_op(IoOp::Inspect, input)?;
    if !metadata.is_file() {
        return Err(not_ps1_error(input, "is not a regular file"));
    }
    let len = metadata.len();
    if len == 0 || !len.is_multiple_of(SECTOR_BYTES as u64) {
        return Err(not_ps1_error(
            input,
            "is not a whole number of 2352-byte CD sectors",
        ));
    }
    let total_sectors = u32::try_from(len / SECTOR_BYTES as u64).map_err(|_| {
        RomWeaverError::Validation(format!(
            "`{}` exceeds the PBP disc sector limit",
            input.display()
        ))
    })?;
    let block_count = validate_sector_bounds(input, total_sectors)?;
    let track = PbpTrackSpan {
        source: PbpTrackSource::File(input.to_path_buf()),
        file_offset_bytes: 0,
        frames: total_sectors,
        pregap_zero_frames: 0,
        postgap_zero_frames: 0,
        swap_audio_for_pbp: false,
    };
    let disc_id = validate_ps1_track_prefix(input, &track, total_sectors)?;
    Ok(PbpDiscPlan {
        source_path: input.to_path_buf(),
        disc_id,
        tracks: vec![track],
        toc: vec![PbpTocEntry {
            track_type: TRACK_TYPE_MODE2_RAW,
            track_number: 1,
            index01_frames: 0,
        }],
        total_sectors,
        block_count,
    })
}

fn plan_disc(input: &Path) -> Result<PbpDiscPlan> {
    match detect_disc_sheet(input) {
        Some(DiscSheetKind::Cue) => plan_cue_disc(input),
        Some(DiscSheetKind::Gdi) => Err(not_ps1_error(input, "is a Dreamcast GDI disc sheet")),
        None => plan_raw_bin_disc(input),
    }
}

fn ensure_no_redundant_track_inputs(inputs: &[PathBuf], discs: &[PbpDiscPlan]) -> Result<()> {
    let referenced: Vec<&Path> = discs
        .iter()
        .filter(|disc| detect_disc_sheet(&disc.source_path) == Some(DiscSheetKind::Cue))
        .flat_map(|disc| {
            disc.tracks.iter().filter_map(|track| match &track.source {
                PbpTrackSource::File(path) => Some(path.as_path()),
                PbpTrackSource::Memory(_) => None,
            })
        })
        .collect();
    for input in inputs {
        if detect_disc_sheet(input).is_some() {
            continue;
        }
        if referenced
            .iter()
            .any(|track| paths_refer_to_same_file(input, track))
        {
            return Err(RomWeaverError::Validation(format!(
                "`{}` is already referenced by a .cue input; pass only each disc's .cue file",
                input.display()
            )));
        }
    }
    Ok(())
}

fn is_generated_output_stem(stem: &str) -> bool {
    stem.starts_with("patch-apply-output-compressed-") || stem.starts_with("ppf-undo-compressed-")
}

fn unstaged_output_stem(output: &Path) -> Option<String> {
    let file_name = output.file_name()?.to_str()?;
    let stem_of = |name: &str| {
        Path::new(name)
            .file_stem()
            .and_then(|stem| stem.to_str())
            .map(str::to_string)
    };
    let Some(rest) = file_name.strip_prefix(".rw-partial-") else {
        let stem = output.file_stem()?.to_str()?;
        return (!is_generated_output_stem(stem)).then(|| stem.to_string());
    };
    let original = rest
        .split_once('-')
        .and_then(|(index, name)| {
            (!index.is_empty() && index.bytes().all(|byte| byte.is_ascii_digit())).then_some(name)
        })
        .unwrap_or(rest);
    stem_of(original).filter(|stem| !is_generated_output_stem(stem))
}

fn derive_pbp_title(output: &Path, first_disc: &Path) -> String {
    unstaged_output_stem(output)
        .filter(|stem| !stem.is_empty())
        .or_else(|| {
            first_disc
                .file_stem()
                .and_then(|stem| stem.to_str())
                .filter(|stem| !stem.is_empty())
                .map(str::to_string)
        })
        .unwrap_or_else(|| "PlayStation".to_string())
}

/// Heap a threaded create allocates while its workers run, so it MUST be reserved on the
/// coordinating thread first: a buffer per task in flight, raw or compressed, plus the one each
/// worker is filling, and each worker's stack and deflate state.
fn create_heap_reserve(workers: usize) -> usize {
    bounded_items_for_threads(workers)
        .saturating_add(workers)
        .saturating_mul(TASK_BYTES)
        .saturating_add(workers.saturating_mul(WORKER_STATE_BYTES + THREAD_STACK_BYTES))
        .saturating_add(parallel_heap_reserve(0))
}

struct PbpProgressTracker<'a> {
    context: &'a OperationContext,
    execution: &'a ThreadExecution,
    label: String,
    total_bytes: u64,
    completed_bytes: u64,
    bucket: AtomicU8,
}

impl<'a> PbpProgressTracker<'a> {
    fn new(
        context: &'a OperationContext,
        execution: &'a ThreadExecution,
        total_bytes: u64,
    ) -> Self {
        Self {
            context,
            execution,
            label: format!("creating `{}`", PBP.name),
            total_bytes,
            completed_bytes: 0,
            bucket: AtomicU8::new(0),
        }
    }

    fn advance(&mut self, bytes: u64) {
        self.completed_bytes = self.completed_bytes.saturating_add(bytes);
        maybe_emit_container_byte_progress(
            self.context,
            self.completed_bytes.min(self.total_bytes),
            self.total_bytes,
            ContainerByteProgress {
                command: "compress",
                format: PBP.name,
                stage: "create",
                label: &self.label,
                thread_execution: Some(self.execution),
                emitted_progress_bucket: &self.bucket,
            },
        );
    }
}

fn write_zero_padding(writer: &mut BufWriter<File>, count: u64) -> Result<()> {
    if count > 0 {
        io::copy(&mut io::repeat(0).take(count), writer)?;
    }
    Ok(())
}

struct WrittenDiscBlocks {
    indexes: Vec<(u32, u32)>,
    payload_offset: u32,
    stored_blocks: usize,
}

fn write_compressed_disc_blocks(
    disc: &PbpDiscPlan,
    level: i32,
    writer: &mut BufWriter<File>,
    run: &mut PbpWriteRun<'_>,
) -> Result<WrittenDiscBlocks> {
    let task_count = disc.block_count.div_ceil(TASK_BLOCKS);
    let mut stream = DiscSectorStream::new(disc);
    let mut indexes = Vec::with_capacity(disc.block_count);
    let mut payload_offset = 0u32;
    let mut stored_blocks = 0usize;

    let mut append_task = |task: &PbpCompressedTask| -> Result<()> {
        writer.write_all(&task.data)?;
        for &length in &task.block_lengths {
            stored_blocks += usize::from(length == BLOCK_BYTES as u32);
            indexes.push((payload_offset, length));
            payload_offset = payload_offset.checked_add(length).ok_or_else(|| {
                RomWeaverError::Validation(
                    "pbp disc payload exceeds the 4 GiB PBP format limit".into(),
                )
            })?;
        }
        Ok(())
    };

    let buffers = &run.buffers;
    let progress = &mut run.progress;
    if progress.execution.used_parallelism && task_count > 1 {
        let workers = progress.execution.effective_threads.min(task_count);
        ordered_streaming_compress(
            0..task_count,
            workers,
            OrderedStreamingMessages {
                worker_closed: "pbp compression workers ended before all blocks were consumed",
                result_closed: "pbp compression pipeline ended before all blocks were produced",
            },
            |_, _| {
                progress.context.cancel().check()?;
                let (data, read_bytes) = stream.read_task(buffers)?;
                progress.advance(read_bytes);
                Ok(data)
            },
            || PbpBlockCompressor::new(level, buffers),
            |compressor, _, data| compressor.compress(data),
            |_, task| {
                append_task(&task)?;
                buffers.recycle(task.data);
                Ok(())
            },
        )?;
    } else {
        let mut compressor = PbpBlockCompressor::new(level, buffers);
        for _ in 0..task_count {
            progress.context.cancel().check()?;
            let (data, read_bytes) = stream.read_task(buffers)?;
            progress.advance(read_bytes);
            let task = compressor.compress(data)?;
            append_task(&task)?;
            buffers.recycle(task.data);
        }
    }
    Ok(WrittenDiscBlocks {
        indexes,
        payload_offset,
        stored_blocks,
    })
}

struct PbpWriteRun<'a> {
    plan: &'a PbpCreatePlan,
    psar_offset: u32,
    buffers: IoBufferPool,
    progress: PbpProgressTracker<'a>,
}

fn override_track_source(ovr: &CreateInputOverride) -> Result<PbpTrackSource> {
    let original_len = fs::metadata(&ovr.original_path)
        .io_op(IoOp::Inspect, &ovr.original_path)?
        .len();
    let replacement_len = match &ovr.source {
        CreateInputSource::Path(path) => fs::metadata(path).io_op(IoOp::Inspect, path)?.len(),
        CreateInputSource::Bytes(bytes) => bytes.len() as u64,
    };
    if replacement_len != original_len {
        return Err(RomWeaverError::Validation(format!(
            "disc create track override for `{}` is {replacement_len} bytes but the original track file is {original_len} bytes; stage the resized disc instead",
            ovr.original_path.display()
        )));
    }
    Ok(match &ovr.source {
        CreateInputSource::Path(path) => PbpTrackSource::File(path.clone()),
        CreateInputSource::Bytes(bytes) => PbpTrackSource::Memory(bytes.clone()),
    })
}

fn replace_track_source(
    disc: &mut PbpDiscPlan,
    original_path: &Path,
    replacement: &PbpTrackSource,
) -> bool {
    let mut matched = false;
    for track in &mut disc.tracks {
        if let PbpTrackSource::File(track_path) = &track.source
            && paths_refer_to_same_file(track_path, original_path)
        {
            track.source = replacement.clone();
            matched = true;
        }
    }
    matched
}

fn apply_input_overrides(
    plan: &mut PbpCreatePlan,
    overrides: &[CreateInputOverride],
) -> Result<()> {
    for ovr in overrides {
        let replacement = override_track_source(ovr)?;
        let mut matched = false;
        for disc in &mut plan.discs {
            if replace_track_source(disc, &ovr.original_path, &replacement) {
                matched = true;
            }
        }
        if !matched {
            return Err(RomWeaverError::Validation(format!(
                "disc create track override for `{}` did not match a track of the pbp input",
                ovr.original_path.display()
            )));
        }
    }
    Ok(())
}

impl PbpContainerHandler {
    pub(crate) fn plan_create(&self, request: &ContainerCreateRequest) -> Result<PbpCreatePlan> {
        self.plan_create_with_overrides(request, &[])
    }

    pub(crate) fn plan_create_with_overrides(
        &self,
        request: &ContainerCreateRequest,
        overrides: &[CreateInputOverride],
    ) -> Result<PbpCreatePlan> {
        if request.inputs.is_empty() || request.inputs.len() > Self::MULTI_DISC_SLOT_COUNT {
            return Err(RomWeaverError::Validation(format!(
                "pbp create requires 1 to {} disc inputs (received {})",
                Self::MULTI_DISC_SLOT_COUNT,
                request.inputs.len()
            )));
        }
        resolve_create_codec(PBP.name, request.codec.as_deref(), &["deflate"], "deflate")?;
        let level = request.level.unwrap_or(9);
        if !(0..=9).contains(&level) {
            return Err(RomWeaverError::usage(format!(
                "pbp level `{level}` is out of range; expected 0..=9"
            )));
        }
        let mut discs = Vec::with_capacity(request.inputs.len());
        for input in &request.inputs {
            discs.push(plan_disc(input)?);
        }
        ensure_no_redundant_track_inputs(&request.inputs, &discs)?;
        let title = derive_pbp_title(&request.output, &request.inputs[0]);
        let total_logical_bytes = discs
            .iter()
            .map(|disc| u64::from(disc.total_sectors) * SECTOR_BYTES as u64)
            .sum();
        let total_tasks = discs
            .iter()
            .map(|disc| disc.block_count.div_ceil(TASK_BLOCKS))
            .sum();
        let mut plan = PbpCreatePlan {
            discs,
            level,
            title,
            total_logical_bytes,
            total_tasks,
        };
        apply_input_overrides(&mut plan, overrides)?;
        Ok(plan)
    }

    pub(crate) fn write_image(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.write_image_with_overrides(request, &[], context)
    }

    pub(crate) fn write_image_with_overrides(
        &self,
        request: &ContainerCreateRequest,
        overrides: &[CreateInputOverride],
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let plan = self.plan_create_with_overrides(request, overrides)?;
        let execution = context.plan_threads(ThreadCapability::parallel(Some(plan.total_tasks)));
        debug!(
            format = PBP.name,
            discs = plan.discs.len(),
            logical_bytes = plan.total_logical_bytes,
            level = plan.level,
            tasks = plan.total_tasks,
            used_parallelism = execution.used_parallelism,
            effective_threads = execution.effective_threads,
            "pbp create start"
        );
        let stored_blocks = write_pbp_file(&plan, &request.output, context, &execution)
            .inspect_err(|_| {
                let _ = fs::remove_file(&request.output);
            })?;
        let output_bytes = fs::metadata(&request.output)?.len();
        debug!(
            format = PBP.name,
            discs = plan.discs.len(),
            output_bytes,
            stored_blocks,
            "pbp create done"
        );
        let report = OperationReport::succeeded(
            OperationFamily::Container,
            Some(PBP.name.to_string()),
            "create",
            format!(
                "created pbp `{}` from {} disc(s) (deflate level={}, {output_bytes} bytes)",
                request.output.display(),
                plan.discs.len(),
                plan.level,
            ),
            Some(100.0),
            Some(execution.clone()),
        );
        Ok(attach_compression_details(
            report,
            "deflate",
            Some(plan.level),
            plan.total_logical_bytes,
            &execution,
        ))
    }
}

fn write_pbp_file(
    plan: &PbpCreatePlan,
    output: &Path,
    context: &OperationContext,
    execution: &ThreadExecution,
) -> Result<usize> {
    if let Some(parent) = output.parent() {
        fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
    }
    let file = File::create(output).io_op(IoOp::Create, output)?;
    let mut writer = BufWriter::with_capacity(4 * 1024 * 1024, file);
    let param_sfo = build_param_sfo(&plan.discs[0].disc_id, plan.discs.len(), &plan.title);
    let psar_offset = (PbpContainerHandler::PBP_HEADER_SIZE + param_sfo.len())
        .next_multiple_of(DATA_PSAR_ALIGNMENT) as u32;
    writer.write_all(&build_outer_pbp_header(param_sfo.len(), psar_offset))?;
    writer.write_all(&param_sfo)?;
    write_zero_padding(
        &mut writer,
        u64::from(psar_offset) - (PbpContainerHandler::PBP_HEADER_SIZE + param_sfo.len()) as u64,
    )?;

    let multi_disc = plan.discs.len() > 1;
    if multi_disc {
        write_zero_padding(&mut writer, MULTI_DISC_HEADER_BYTES as u64)?;
    }

    let workers = execution.effective_threads;
    if execution.used_parallelism {
        reserve_parallel_heap(create_heap_reserve(workers));
    }
    let mut run = PbpWriteRun {
        plan,
        psar_offset,
        buffers: IoBufferPool::new(
            TASK_BYTES,
            bounded_items_for_threads(workers).saturating_add(workers),
        ),
        progress: PbpProgressTracker::new(context, execution, plan.total_logical_bytes),
    };
    let mut disc_offsets = Vec::with_capacity(plan.discs.len());
    let mut total_stored_blocks = 0usize;

    for disc_index in 0..plan.discs.len() {
        let (rel_offset, stored) = write_one_disc(&mut writer, &mut run, disc_index)?;
        disc_offsets.push(rel_offset);
        total_stored_blocks += stored;
    }

    if multi_disc {
        let psar_end =
            u32::try_from(writer.stream_position()? - u64::from(psar_offset)).map_err(|_| {
                RomWeaverError::Validation("pbp output exceeds the 4 GiB PBP format limit".into())
            })?;
        let multi_header =
            build_multi_disc_header(&plan.discs[0].disc_id, &disc_offsets, psar_end, &plan.title)?;
        writer.seek(SeekFrom::Start(u64::from(psar_offset)))?;
        writer.write_all(&multi_header)?;
    }
    writer.flush()?;
    Ok(total_stored_blocks)
}

fn write_one_disc(
    writer: &mut BufWriter<File>,
    run: &mut PbpWriteRun<'_>,
    disc_index: usize,
) -> Result<(u32, usize)> {
    let plan = run.plan;
    let psar_offset = run.psar_offset;
    let disc = &plan.discs[disc_index];
    let multi_disc = plan.discs.len() > 1;
    let disc_abs_start = writer.stream_position()?;
    let disc_rel_offset = u32::try_from(disc_abs_start - u64::from(psar_offset)).map_err(|_| {
        RomWeaverError::Validation("pbp output exceeds the 4 GiB PBP format limit".into())
    })?;
    write_zero_padding(writer, PSAR_DISC_HEADER_BYTES as u64)?;
    let WrittenDiscBlocks {
        indexes,
        payload_offset: payload_len,
        stored_blocks,
    } = write_compressed_disc_blocks(disc, plan.level, writer, run)?;
    let rel_end = writer.stream_position()? - u64::from(psar_offset);
    let align = if multi_disc && disc_index + 1 < plan.discs.len() {
        MULTI_DISC_ALIGNMENT
    } else {
        16
    };
    write_zero_padding(writer, rel_end.next_multiple_of(align) - rel_end)?;
    let after_pad = writer.stream_position()?;
    let header = build_disc_header(&DiscHeaderInput {
        disc,
        title: &plan.title,
        single_disc: !multi_disc,
        indexes: &indexes,
        payload_len,
    })?;
    writer.seek(SeekFrom::Start(disc_abs_start))?;
    writer.write_all(&header)?;
    writer.seek(SeekFrom::Start(after_pad))?;
    trace!(
        disc = disc_index + 1,
        disc_rel_offset, payload_len, stored_blocks, "pbp disc written"
    );
    Ok((disc_rel_offset, stored_blocks))
}

#[cfg(test)]
#[path = "../../tests/unit/pbp_create.rs"]
mod tests;
