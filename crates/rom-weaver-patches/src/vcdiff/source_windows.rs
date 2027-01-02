//! Picks the part of the original file that each VCDIFF window copies from.
//!
//! A window can copy from one contiguous range of the original. Data that moved, for example after
//! an insertion or in a rebuilt disc, sits at another offset there. Reading the original at the
//! window's own offset would store that data in the patch again.
//!
//! [`MovedDataIndex`] samples the original by content: a rolling hash picks the same positions in
//! both files wherever the data sits. [`WindowPlanner`] looks up the samples of each target chunk
//! and grows a window while one bounded source range serves all of its chunks. A chunk whose parts
//! come from places too far apart for one window is cut between them. A wrong choice costs
//! patch size only, because the match engine compares the real bytes.

use std::collections::{HashMap, VecDeque, hash_map::Entry};

use super::*;

/// Target bytes that share one source choice. Windows start and end on these boundaries.
const PLAN_CHUNK_BYTES: usize = 256 * 1024;
/// Largest source range of one window, as a multiple of the target window size.
const SOURCE_WINDOW_FACTOR: u64 = 2;
/// Average distance between two samples. Larger originals use a longer distance.
const MIN_SAMPLE_SPACING_BITS: u32 = 12;
/// Bounds the index memory: an original never gets more expected samples than this.
const MAX_EXPECTED_SAMPLES: u64 = 1 << 20;
/// A rolling hash covers this many bytes, one per bit of the hash.
const SAMPLE_BYTES: u64 = u64::BITS as u64;
/// Marks a sample that occurs at several places, so it says nothing about where data moved from.
const AMBIGUOUS: u64 = u64::MAX;

/// One random number per byte value (splitmix64).
const GEAR: [u64; 256] = {
    let mut table = [0_u64; 256];
    let mut state = 0_u64;
    let mut byte = 0;
    while byte < table.len() {
        state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut mixed = state;
        mixed = (mixed ^ (mixed >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        table[byte] = mixed ^ (mixed >> 31);
        byte += 1;
    }
    table
};

/// Finds the sampled positions of one file, which arrives in consecutive pieces.
struct Sampler {
    hash: u64,
    consumed: u64,
    spacing_bits: u32,
}

impl Sampler {
    const fn new(spacing_bits: u32) -> Self {
        Self {
            hash: 0,
            consumed: 0,
            spacing_bits,
        }
    }

    /// Calls `sample(hash, end)` for each sampled position; `end` is the file offset after the
    /// hashed bytes.
    fn update(&mut self, bytes: &[u8], mut sample: impl FnMut(u64, u64)) {
        let limit = u64::MAX >> self.spacing_bits;
        let mut hash = self.hash;
        for (index, byte) in bytes.iter().enumerate() {
            let previous = hash;
            hash = (hash << 1).wrapping_add(GEAR[usize::from(*byte)]);
            // A run of one byte value keeps its hash, so only its first position counts.
            if hash <= limit && hash != previous {
                let end = self.consumed + index as u64 + 1;
                if end >= SAMPLE_BYTES {
                    sample(hash, end);
                }
            }
        }
        self.hash = hash;
        self.consumed += bytes.len() as u64;
    }
}

/// Where the sampled contents of the original sit.
pub(super) struct MovedDataIndex {
    ends: HashMap<u64, u64>,
    spacing_bits: u32,
}

impl MovedDataIndex {
    /// Reads the original once. `progress` gets the bytes read so far.
    pub(super) fn build<R: Read>(
        source: &mut R,
        source_len: u64,
        cancel: &rom_weaver_core::CancellationToken,
        mut progress: impl FnMut(u64),
    ) -> Result<Self> {
        let spacing_bits = source_len
            .div_ceil(MAX_EXPECTED_SAMPLES)
            .next_power_of_two()
            .trailing_zeros()
            .max(MIN_SAMPLE_SPACING_BITS);
        let mut sampler = Sampler::new(spacing_bits);
        let mut ends = HashMap::new();
        let mut buffer = vec![0_u8; PLAN_CHUNK_BYTES];
        loop {
            cancel.check()?;
            let read = rom_weaver_core::read_full(source, &mut buffer)?;
            if read == 0 {
                break;
            }
            sampler.update(&buffer[..read], |hash, end| match ends.entry(hash) {
                Entry::Vacant(entry) => {
                    entry.insert(end);
                }
                Entry::Occupied(mut entry) => {
                    entry.insert(AMBIGUOUS);
                }
            });
            progress(sampler.consumed);
        }
        debug!(
            source_len,
            spacing_bits,
            samples = ends.len(),
            "VCDIFF create: indexed the original for moved data"
        );
        Ok(Self { ends, spacing_bits })
    }

    fn find(&self, hash: u64) -> Option<u64> {
        self.ends
            .get(&hash)
            .copied()
            .filter(|end| *end != AMBIGUOUS)
    }
}

/// A byte range of the original; empty when `start == end`.
#[derive(Clone, Copy, Debug)]
struct SourceSpan {
    start: u64,
    end: u64,
}

impl SourceSpan {
    const fn len(self) -> u64 {
        self.end - self.start
    }

    /// The range from `start` to `end` in target offsets, moved by `shift` and cut to the original.
    fn shifted(start: u64, end: u64, shift: i64, source_len: u64) -> Self {
        let start = start.saturating_add_signed(shift).min(source_len);
        let end = end.saturating_add_signed(shift).min(source_len);
        Self {
            start,
            end: end.max(start),
        }
    }

    fn union(self, other: Self) -> Self {
        if self.len() == 0 {
            return other;
        }
        if other.len() == 0 {
            return self;
        }
        Self {
            start: self.start.min(other.start),
            end: self.end.max(other.end),
        }
    }
}

/// One window ready to encode: the source bytes, their offset, and the target bytes.
pub(super) struct PlannedWindow {
    pub(super) source_offset: u64,
    pub(super) source: Vec<u8>,
    pub(super) target: Vec<u8>,
}

/// Samples of one chunk that moved by the same distance.
struct ShiftVotes {
    shift: i64,
    votes: usize,
    first_end: u64,
    last_end: u64,
}

/// Splits the target into windows and reads the source range of each one.
pub(super) struct WindowPlanner<'a> {
    source: File,
    target: BufReader<File>,
    source_len: u64,
    window_size: usize,
    /// `None` only when the whole original fits in one window.
    index: Option<&'a MovedDataIndex>,
    sampler: Sampler,
    target_offset: u64,
    /// How far the last recognized chunk moved. A chunk with no samples often moved as far.
    shift: i64,
    /// Chunks, or parts of one, that have a source range and wait for a window.
    pending: VecDeque<(SourceSpan, Vec<u8>)>,
}

impl<'a> WindowPlanner<'a> {
    pub(super) fn new(
        source_path: &Path,
        target_path: &Path,
        window_size: usize,
        index: Option<&'a MovedDataIndex>,
    ) -> Result<Self> {
        let source = File::open(source_path)?;
        Ok(Self {
            source_len: source.metadata()?.len(),
            source,
            target: BufReader::with_capacity(NATIVE_CHUNK_SIZE, File::open(target_path)?),
            window_size,
            index,
            sampler: Sampler::new(
                index.map_or(MIN_SAMPLE_SPACING_BITS, |index| index.spacing_bits),
            ),
            target_offset: 0,
            shift: 0,
            pending: VecDeque::new(),
        })
    }

    /// The next window, or `None` after the last one.
    pub(super) fn next_window(&mut self) -> Result<Option<PlannedWindow>> {
        let max_source = (self.window_size as u64).saturating_mul(SOURCE_WINDOW_FACTOR);
        let Some((mut span, mut target)) = self.next_chunk()? else {
            return Ok(None);
        };
        while target.len() < self.window_size {
            let Some((chunk_span, chunk)) = self.next_chunk()? else {
                break;
            };
            let union = span.union(chunk_span);
            if union.len() > max_source || target.len() + chunk.len() > self.window_size {
                self.pending.push_front((chunk_span, chunk));
                break;
            }
            span = union;
            target.extend_from_slice(&chunk);
        }
        let source_bytes = usize::try_from(span.len()).map_err(|_| {
            RomWeaverError::Validation("source window exceeded addressable memory".into())
        })?;
        let source =
            read_source_window(&mut self.source, span.start, source_bytes, self.source_len)?;
        Ok(Some(PlannedWindow {
            source_offset: span.start,
            source,
            target,
        }))
    }

    fn next_chunk(&mut self) -> Result<Option<(SourceSpan, Vec<u8>)>> {
        if self.pending.is_empty() {
            let mut chunk = vec![0_u8; PLAN_CHUNK_BYTES.min(self.window_size)];
            let read = read_next_chunk(&mut self.target, &mut chunk)?;
            if read == 0 {
                return Ok(None);
            }
            let start = self.target_offset;
            self.target_offset = checked_add(start, read as u64, "encoded target offset")?;
            let samples = self.moved_samples(&chunk);
            self.plan_chunk(chunk, start, samples)?;
        }
        Ok(self.pending.pop_front())
    }

    /// How far each sample of the next chunk moved, with the target offset where it ends.
    fn moved_samples(&mut self, chunk: &[u8]) -> Vec<(i64, u64)> {
        let mut samples = Vec::new();
        if let Some(index) = self.index {
            self.sampler.update(chunk, |hash, target_end| {
                if let Some(source_end) = index.find(hash) {
                    samples.push((
                        source_end.cast_signed() - target_end.cast_signed(),
                        target_end,
                    ));
                }
            });
        }
        samples
    }

    /// Queues the chunk at target offset `start` with its source range, in two or more parts when
    /// one window cannot reach all of its data.
    fn plan_chunk(
        &mut self,
        mut chunk: Vec<u8>,
        start: u64,
        mut samples: Vec<(i64, u64)>,
    ) -> Result<()> {
        let end = start + chunk.len() as u64;
        let shifts = rank_shifts(&mut samples, self.shift);
        if let Some((before, after)) = self.find_junction(&shifts, start, end) {
            let cut = self.junction_offset(&chunk, start, before, after)?;
            let rest = chunk.split_off(cut);
            let cut_end = start + cut as u64;
            trace!(
                chunk_start = start,
                cut,
                before_shift = before.shift,
                after_shift = after.shift,
                "VCDIFF create: cut a chunk at a junction"
            );
            let (head, tail) = samples
                .into_iter()
                .partition(|(_, sample_end)| *sample_end <= cut_end);
            self.plan_chunk(chunk, start, head)?;
            return self.plan_chunk(rest, cut_end, tail);
        }
        let span = self.choose_span(&chunk, start, &shifts)?;
        self.pending.push_back((span, chunk));
        Ok(())
    }

    /// The source range for the chunk at target offset `start`.
    fn choose_span(
        &mut self,
        chunk: &[u8],
        start: u64,
        shifts: &[ShiftVotes],
    ) -> Result<SourceSpan> {
        let end = start + chunk.len() as u64;
        if self.index.is_none() {
            return Ok(SourceSpan {
                start: 0,
                end: self.source_len,
            });
        }
        if let Some(best) = shifts.first() {
            self.shift = best.shift;
        }
        // Without samples, the chunk can also be repeated data that stayed where it was.
        let stayed = shifts.is_empty()
            && self.shift != 0
            && self.matching_bytes(chunk, start, 0)?
                > self.matching_bytes(chunk, start, self.shift)?;
        let shift = if stayed { 0 } else { self.shift };
        let mut span = SourceSpan::shifted(start, end, shift, self.source_len);
        // Other parts of the chunk can come from elsewhere. Take those in while they stay close.
        for other in shifts.iter().skip(1) {
            let union = span.union(self.part_span(other, start, end));
            if union.len() <= self.window_size as u64 {
                span = union;
            }
        }
        trace!(
            chunk_start = start,
            shift,
            source_start = span.start,
            source_end = span.end,
            "VCDIFF create: chose the source span of a chunk"
        );
        Ok(span)
    }

    /// The source range of the samples that moved by one distance, within the target range.
    fn part_span(&self, part: &ShiftVotes, start: u64, end: u64) -> SourceSpan {
        // Samples only mark positions, so the data reaches about their spacing past them.
        let margin = SAMPLE_BYTES + self.index.map_or(0, |index| 2 << index.spacing_bits);
        SourceSpan::shifted(
            part.first_end.saturating_sub(margin).max(start),
            (part.last_end + margin).min(end),
            part.shift,
            self.source_len,
        )
    }

    /// The main distance and one whose data sits elsewhere in the chunk and too far away in the
    /// original for one window, in target order.
    fn find_junction<'s>(
        &self,
        shifts: &'s [ShiftVotes],
        start: u64,
        end: u64,
    ) -> Option<(&'s ShiftVotes, &'s ShiftVotes)> {
        let (best, others) = shifts.split_first()?;
        let best_span = SourceSpan::shifted(start, end, best.shift, self.source_len);
        others.iter().find_map(|other| {
            let union = best_span.union(self.part_span(other, start, end));
            if union.len() <= self.window_size as u64 {
                None
            } else if other.last_end < best.first_end {
                Some((other, best))
            } else if best.last_end < other.first_end {
                Some((best, other))
            } else {
                None
            }
        })
    }

    /// The offset in the chunk at which to switch from the distance of `before` to that of `after`:
    /// the one with the most bytes equal to the original.
    fn junction_offset(
        &mut self,
        chunk: &[u8],
        start: u64,
        before: &ShiftVotes,
        after: &ShiftVotes,
    ) -> Result<usize> {
        let from = (before.last_end - start) as usize;
        let to = ((after.first_end - SAMPLE_BYTES).saturating_sub(start) as usize).max(from);
        let gap_start = start + from as u64;
        let equal_before = self.equal_bytes(&chunk[from..to], gap_start, before.shift)?;
        let equal_after = self.equal_bytes(&chunk[from..to], gap_start, after.shift)?;
        let mut cut = from;
        let (mut gain, mut best_gain) = (0_i64, 0_i64);
        for (index, (left, right)) in equal_before.into_iter().zip(equal_after).enumerate() {
            gain += i64::from(left) - i64::from(right);
            if gain > best_gain {
                best_gain = gain;
                cut = from + index + 1;
            }
        }
        Ok(cut)
    }

    /// Counts the bytes of the chunk at target offset `start` that equal the original `shift` away.
    fn matching_bytes(&mut self, chunk: &[u8], start: u64, shift: i64) -> Result<usize> {
        let equal = self.equal_bytes(chunk, start, shift)?;
        Ok(equal.into_iter().filter(|equal| *equal).count())
    }

    /// Whether each byte at target offset `start` equals the original's byte `shift` away.
    fn equal_bytes(&mut self, bytes: &[u8], start: u64, shift: i64) -> Result<Vec<bool>> {
        let span = SourceSpan::shifted(start, start + bytes.len() as u64, shift, self.source_len);
        let source = read_source_window(
            &mut self.source,
            span.start,
            span.len() as usize,
            self.source_len,
        )?;
        // Bytes that the shift puts before the original have nothing to equal.
        let before_original = shift
            .checked_add_unsigned(start)
            .map_or(0, |first| usize::try_from(-first).unwrap_or(0))
            .min(bytes.len());
        let mut equal = vec![false; bytes.len()];
        for ((equal, byte), original) in equal
            .iter_mut()
            .zip(bytes)
            .skip(before_original)
            .zip(&source)
        {
            *equal = byte == original;
        }
        Ok(equal)
    }
}

/// Groups the samples by how far they moved, most samples first. A tie keeps the distance closest
/// to `expected`.
fn rank_shifts(samples: &mut [(i64, u64)], expected: i64) -> Vec<ShiftVotes> {
    samples.sort_unstable();
    let mut shifts: Vec<ShiftVotes> = samples
        .chunk_by(|left, right| left.0 == right.0)
        .map(|group| ShiftVotes {
            shift: group[0].0,
            votes: group.len(),
            first_end: group[0].1,
            last_end: group[group.len() - 1].1,
        })
        .collect();
    shifts.sort_by_key(|group| {
        (
            std::cmp::Reverse(group.votes),
            group.shift.abs_diff(expected),
        )
    });
    shifts
}

#[cfg(test)]
#[path = "../../tests/unit/vcdiff_source_windows.rs"]
mod tests;
