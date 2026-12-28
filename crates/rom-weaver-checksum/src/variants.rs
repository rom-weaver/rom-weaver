//! Streaming checksum-variant engine shared by the `checksum` command and the
//! extract write path.
//!
//! Computes header, checksum-repair, and N64 byte-order variants in one
//! streaming pass for both files and extracted chunks.
//!
//! Repairs whose bytes precede their checksum range use a bounded prefix. Past
//! [`FIX_HEADER_PREFIX_CAP`], [`overlay_checksums`] finishes the digest in one
//! extra read.

use std::collections::BTreeMap;
use std::io::Read;

use rom_weaver_core::{N64ByteOrder, Result, RomWeaverError};
use serde_json::{Value, json};
use tracing::{trace, warn};

use crate::disc_id::{DISC_ID_ALGORITHM, DiscIdHasher};
use crate::rom_headers::{
    KnownRomHeaderMatch, ROM_HEADER_SCAN_BYTES, detect_strippable_rom_header_from_prefix,
    header_has_gba_boot_signature, header_has_nsrt_metadata,
};
use crate::{StreamingChecksum, StreamingChecksumTiming, parallel_hashing_pays_off};

/// Largest prefix the `fix-header` variant buffers to keep hashing in one pass.
/// Larger inputs defer the variant to the caller.
pub const FIX_HEADER_PREFIX_CAP: u64 = 64 * 1024 * 1024;

const PLAN_SCAN_BYTES: u64 = ROM_HEADER_SCAN_BYTES as u64;

/// One emitted variant: a transform applied to the source plus its digests.
#[derive(Clone, Debug)]
pub struct VariantRow {
    pub id: String,
    pub label: String,
    pub checksums: BTreeMap<String, String>,
    pub apply_compatibility: Value,
    pub transforms: Value,
}

impl VariantRow {
    /// JSON shape shared by the `checksum` command's `checksum_variants` details and the extract
    /// `emitted_files[].checksum_variants` entries, so both surfaces emit byte-identical rows
    /// (asserted by the `extract_checksum_variants_match_checksum_command` parity test).
    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "label": self.label,
            "checksums": self.checksums,
            "applyCompatibility": self.apply_compatibility,
            "transforms": self.transforms,
        })
    }
}

const N64_BYTE_ORDER_ROW_PREFIX: &str = "n64-byte-order:";

/// Variant row id for the N64 byte-order variant `order` (`n64-byte-order:<id>`).
#[must_use]
pub fn n64_byte_order_row_id(order: N64ByteOrder) -> String {
    format!("{N64_BYTE_ORDER_ROW_PREFIX}{}", order.id())
}

/// Inverse of [`n64_byte_order_row_id`]; `None` for any other row id.
#[must_use]
pub fn n64_byte_order_from_row_id(id: &str) -> Option<N64ByteOrder> {
    let suffix = id.strip_prefix(N64_BYTE_ORDER_ROW_PREFIX)?;
    N64ByteOrder::ALL
        .into_iter()
        .find(|order| order.id() == suffix)
}

/// A `fix-header` variant that exceeded [`FIX_HEADER_PREFIX_CAP`]: its repair
/// patches are known, but the caller must apply them in a separate read to
/// produce the digest (e.g. via [`overlay_checksums`]).
#[derive(Clone, Debug)]
pub struct DeferredFixHeader {
    pub id: String,
    pub label: String,
    pub apply_compatibility: Value,
    pub transforms: Value,
    pub patches: BTreeMap<u64, Vec<u8>>,
    /// Engine hash budget, carried over so the deferred overlay pass can hash in
    /// parallel. The in-pass variants are finished by then, so the full budget is
    /// available rather than a per-variant share.
    pub hash_thread_budget: usize,
}

/// Result of finalizing the engine: the in-pass variant rows plus an optional
/// deferred `fix-header` the caller still needs to compute.
#[derive(Clone, Debug)]
pub struct VariantOutput {
    pub rows: Vec<VariantRow>,
    pub deferred_fix_header: Option<DeferredFixHeader>,
    /// Hashing timing for the `raw` variant (the file's primary checksum), so an
    /// inline-extract caller can report how much of the checksum overlapped decode.
    /// Default (not threaded) when the raw variant ran the synchronous fan-out.
    pub raw_timing: StreamingChecksumTiming,
}

/// Per-variant transform applied to each chunk before hashing.
enum Transform {
    Raw,
    RemoveHeader {
        stripped: u64,
    },
    N64ByteOrder {
        source: N64ByteOrder,
        target: N64ByteOrder,
        carry: Vec<u8>,
    },
}

struct VariantHasher {
    id: String,
    label: String,
    apply_compatibility: Value,
    transforms: Value,
    transform: Transform,
    checksum: Option<StreamingChecksum>,
    precomputed_checksums: BTreeMap<String, String>,
}

impl VariantHasher {
    fn update(&mut self, offset: u64, chunk: &[u8]) -> Result<()> {
        let Some(checksum) = self.checksum.as_mut() else {
            return Ok(());
        };
        match &mut self.transform {
            Transform::Raw => checksum.update(chunk),
            Transform::RemoveHeader { stripped } => {
                let chunk_end = offset.saturating_add(chunk.len() as u64);
                if chunk_end <= *stripped {
                    return Ok(());
                }
                let start = stripped.saturating_sub(offset).min(chunk.len() as u64) as usize;
                checksum.update(&chunk[start..])
            }
            Transform::N64ByteOrder {
                source,
                target,
                carry,
            } => {
                if source == target {
                    return checksum.update(chunk);
                }
                let mut buffer = std::mem::take(carry);
                buffer.extend_from_slice(chunk);
                let full = buffer.len() - (buffer.len() % 4);
                let mut transformed = Vec::with_capacity(full);
                for word in buffer[..full].chunks_exact(4) {
                    let mut bytes = [word[0], word[1], word[2], word[3]];
                    source.transform_word(&mut bytes);
                    target.transform_word(&mut bytes);
                    transformed.extend_from_slice(&bytes);
                }
                *carry = buffer[full..].to_vec();
                checksum.update_owned(transformed)
            }
        }
    }

    fn finalize(self) -> Result<VariantRow> {
        Ok(self.finalize_timed()?.0)
    }

    fn finalize_timed(self) -> Result<(VariantRow, StreamingChecksumTiming)> {
        let (mut checksums, timing) = match self.checksum {
            Some(checksum) => checksum.finalize_timed()?,
            None => (BTreeMap::new(), StreamingChecksumTiming::default()),
        };
        checksums.extend(self.precomputed_checksums);
        Ok((
            VariantRow {
                id: self.id,
                label: self.label,
                checksums,
                apply_compatibility: self.apply_compatibility,
                transforms: self.transforms,
            },
            timing,
        ))
    }
}

/// Running accumulator for the Genesis 16-bit big-endian word sum over a range.
struct SegaAccumulator {
    start: u64,
    end: u64,
    sum: u32,
    pending_high: Option<u8>,
}

impl SegaAccumulator {
    fn feed(&mut self, offset: u64, chunk: &[u8]) {
        for (index, value) in chunk.iter().enumerate() {
            let absolute = offset.saturating_add(index as u64);
            if absolute < self.start || absolute >= self.end {
                continue;
            }
            if let Some(high) = self.pending_high.take() {
                let word = u16::from_be_bytes([high, *value]);
                self.sum = self.sum.wrapping_add(u32::from(word));
            } else {
                self.pending_high = Some(*value);
            }
        }
    }
}

/// Running accumulator for the N64 boot-code CRC pair over `[start, end)`.
struct N64Accumulator {
    order: N64ByteOrder,
    start: u64,
    end: u64,
    word: Vec<u8>,
    t1: u32,
    t2: u32,
    t3: u32,
    t4: u32,
    t5: u32,
    t6: u32,
}

impl N64Accumulator {
    fn new(order: N64ByteOrder, start: u64, end: u64) -> Self {
        let seed = 0xF8CA_4DDCu32;
        Self {
            order,
            start,
            end,
            word: Vec::with_capacity(4),
            t1: seed,
            t2: seed,
            t3: seed,
            t4: seed,
            t5: seed,
            t6: seed,
        }
    }

    fn feed(&mut self, offset: u64, chunk: &[u8]) {
        for (index, value) in chunk.iter().enumerate() {
            let absolute = offset.saturating_add(index as u64);
            if absolute < self.start || absolute >= self.end {
                continue;
            }
            self.word.push(*value);
            if self.word.len() == 4 {
                let raw = [self.word[0], self.word[1], self.word[2], self.word[3]];
                self.word.clear();
                self.consume_word(self.order.word_normalized(raw));
            }
        }
    }

    fn consume_word(&mut self, d: u32) {
        if self.t6.wrapping_add(d) < self.t6 {
            self.t4 = self.t4.wrapping_add(1);
        }
        self.t6 = self.t6.wrapping_add(d);
        self.t3 ^= d;
        let shift = d & 0x1F;
        let rotated = if shift == 0 { d } else { d.rotate_left(shift) };
        self.t5 = self.t5.wrapping_add(rotated);
        if self.t2 > d {
            self.t2 ^= rotated;
        } else {
            self.t2 ^= self.t6 ^ d;
        }
        self.t1 = self.t1.wrapping_add(self.t5 ^ d);
    }

    fn crc_pair(&self) -> (u32, u32) {
        (self.t6 ^ self.t4 ^ self.t3, self.t5 ^ self.t2 ^ self.t1)
    }
}

/// GBA repair patch, fully computable from the header prefix.
struct GbaRepair {
    offset: u64,
    corrected: u8,
}

/// Genesis repair patch: known offset, corrected value pending the streamed sum.
struct SegaRepair {
    offset: u64,
    old_checksum: u16,
    accumulator: SegaAccumulator,
}

/// N64 repair patch pair: known offsets, corrected values pending the streamed CRC.
struct N64Repair {
    crc1_offset: u64,
    crc2_offset: u64,
    old_crc1: u32,
    old_crc2: u32,
    accumulator: N64Accumulator,
}

/// The `fix-header` variant: corrects internal header checksums, buffering the
/// prefix up to `flush_offset` so the bytes can be patched in their original
/// order before hashing.
struct FixHeader {
    checksum: Option<StreamingChecksum>,
    flush_offset: u64,
    /// Emit a [`DeferredFixHeader`] (patches resolved in-pass, digest via one
    /// extra [`overlay_checksums`] read) instead of hashing inline. Set when the
    /// prefix would exceed the in-memory cap *or* for Genesis, whose checksum
    /// sits near the start yet sums to EOF (inline hashing would buffer it all).
    deferred: bool,
    /// True only when `deferred` was forced by [`FIX_HEADER_PREFIX_CAP`] (an
    /// anomaly worth a warning); a routine Genesis deferral leaves this false.
    cap_exceeded: bool,
    flushed: bool,
    prefix: Vec<u8>,
    gba: Option<GbaRepair>,
    sega: Option<SegaRepair>,
    n64: Option<N64Repair>,
}

impl FixHeader {
    fn feed(&mut self, offset: u64, chunk: &[u8]) -> Result<()> {
        if let Some(sega) = self.sega.as_mut() {
            sega.accumulator.feed(offset, chunk);
        }
        if let Some(n64) = self.n64.as_mut() {
            n64.accumulator.feed(offset, chunk);
        }

        if self.deferred {
            return Ok(());
        }

        if self.flushed {
            if let Some(checksum) = self.checksum.as_mut() {
                checksum.update(chunk)?;
            }
            return Ok(());
        }

        let chunk_end = offset.saturating_add(chunk.len() as u64);
        if chunk_end <= self.flush_offset {
            self.prefix.extend_from_slice(chunk);
            if chunk_end == self.flush_offset {
                self.flush()?;
            }
            return Ok(());
        }

        // Chunk crosses the flush boundary: buffer the prefix part, flush, hash the rest live.
        let split = (self.flush_offset - offset) as usize;
        self.prefix.extend_from_slice(&chunk[..split]);
        self.flush()?;
        if let Some(checksum) = self.checksum.as_mut() {
            checksum.update(&chunk[split..])?;
        }
        Ok(())
    }

    /// Resolve every pending repair, patch the buffered prefix, and fold it into
    /// the hash. Leaves `flushed = true`.
    fn flush(&mut self) -> Result<()> {
        let patches = self.resolve_patches();
        if patches.is_empty() {
            // Nothing to repair: the variant collapses to `raw` and is dropped.
            self.checksum = None;
            self.flushed = true;
            self.prefix = Vec::new();
            return Ok(());
        }
        for (offset, bytes) in &patches {
            let start = *offset as usize;
            let end = start + bytes.len();
            if end <= self.prefix.len() {
                self.prefix[start..end].copy_from_slice(bytes);
            }
        }
        if let Some(checksum) = self.checksum.as_mut() {
            checksum.update(&self.prefix)?;
        }
        self.flushed = true;
        self.prefix = Vec::new();
        Ok(())
    }

    fn resolve_patches(&self) -> BTreeMap<u64, Vec<u8>> {
        let mut patches = BTreeMap::new();
        if let Some(gba) = self.gba.as_ref() {
            patches.insert(gba.offset, vec![gba.corrected]);
        }
        if let Some(sega) = self.sega.as_ref() {
            let new_checksum = (sega.accumulator.sum & 0xFFFF) as u16;
            if sega.old_checksum != new_checksum {
                patches.insert(sega.offset, new_checksum.to_be_bytes().to_vec());
            }
        }
        if let Some(n64) = self.n64.as_ref() {
            let (new_crc1, new_crc2) = n64.accumulator.crc_pair();
            if n64.old_crc1 != new_crc1 {
                patches.insert(
                    n64.crc1_offset,
                    n64.accumulator.order.word_original_order(new_crc1).to_vec(),
                );
            }
            if n64.old_crc2 != new_crc2 {
                patches.insert(
                    n64.crc2_offset,
                    n64.accumulator.order.word_original_order(new_crc2).to_vec(),
                );
            }
        }
        patches
    }

    fn repaired_profiles(&self, patches: &BTreeMap<u64, Vec<u8>>) -> Vec<&'static str> {
        let mut profiles = Vec::new();
        if self.gba.is_some() {
            profiles.push("gba");
        }
        if let Some(sega) = self.sega.as_ref()
            && patches.contains_key(&sega.offset)
        {
            profiles.push("sega-genesis");
        }
        if let Some(n64) = self.n64.as_ref()
            && (patches.contains_key(&n64.crc1_offset) || patches.contains_key(&n64.crc2_offset))
        {
            profiles.push("n64");
        }
        profiles
    }

    fn into_output(mut self, hash_thread_budget: usize) -> Result<FixHeaderOutcome> {
        // Resolve even if the stream ended before the flush boundary (invalid inputs).
        let patches = self.resolve_patches();
        if patches.is_empty() {
            return Ok(FixHeaderOutcome::None);
        }
        let repaired = self.repaired_profiles(&patches);
        let apply_compatibility = json!({
            "fixChecksum": true,
            "repair_checksum": true,
        });
        let transforms = json!({
            "fixChecksum": {
                "repairedProfiles": repaired,
            }
        });
        if self.deferred {
            if self.cap_exceeded {
                warn!(
                    flush_offset = self.flush_offset,
                    cap = FIX_HEADER_PREFIX_CAP,
                    "fix-header variant deferred: repair dependency exceeds in-memory prefix cap"
                );
            } else {
                trace!(
                    flush_offset = self.flush_offset,
                    "fix-header variant deferred: checksum spans the full file; applying sparse overlay in a second read"
                );
            }
            return Ok(FixHeaderOutcome::Deferred(DeferredFixHeader {
                id: "fix-header".to_string(),
                label: "Fix header".to_string(),
                apply_compatibility,
                transforms,
                patches,
                hash_thread_budget,
            }));
        }
        if !self.flushed {
            self.flush()?;
        }
        let Some(checksum) = self.checksum.take() else {
            return Ok(FixHeaderOutcome::None);
        };
        Ok(FixHeaderOutcome::Row(VariantRow {
            id: "fix-header".to_string(),
            label: "Fix header".to_string(),
            checksums: checksum.finalize()?,
            apply_compatibility,
            transforms,
        }))
    }
}

enum FixHeaderOutcome {
    None,
    Row(VariantRow),
    Deferred(DeferredFixHeader),
}

struct Planned {
    raw: VariantHasher,
    remove_header: Option<VariantHasher>,
    fix: Option<FixHeader>,
    n64_orders: Vec<VariantHasher>,
}

enum State {
    Buffering,
    Planned(Box<Planned>),
    Empty,
}

/// Push-based engine that computes all applicable checksum variants in one pass.
pub struct StreamingVariantChecksums {
    algorithms: Vec<String>,
    precomputed_raw_checksums: BTreeMap<String, String>,
    total_len: u64,
    extension: Option<String>,
    consumed: u64,
    header_buf: Vec<u8>,
    state: State,
    /// Total worker-thread budget split across the active variants' hashers so their
    /// crc32/md5/sha1 run in parallel and overlap the producer. 1 (or non-threaded wasm)
    /// → every variant hashes synchronously.
    hash_thread_budget: usize,
    /// Set once [`take_planned_variants`](Self::take_planned_variants) has yielded the plan, so the
    /// early reservation is surfaced exactly once.
    plan_taken: bool,
}

impl StreamingVariantChecksums {
    /// Create an engine for `algorithms` over a stream of exactly `total_len`
    /// bytes. `total_len` is authoritative for header/size-rule detection.
    ///
    /// `name_hint` is the source's file name (or path); its extension drives
    /// extension-ordered header candidate selection and the SNES/PCE copier
    /// size rules, matching the file-based detection used elsewhere.
    pub fn new(
        algorithms: &[String],
        total_len: u64,
        name_hint: Option<&str>,
        hash_thread_budget: usize,
    ) -> Result<Self> {
        Self::new_with_precomputed_raw(
            algorithms,
            BTreeMap::new(),
            total_len,
            name_hint,
            hash_thread_budget,
        )
    }

    /// Create an engine with already-known checksums for the raw variant. Other variants still
    /// hash every requested algorithm, so a metadata shortcut cannot hide a transformed checksum.
    pub fn new_with_precomputed_raw(
        algorithms: &[String],
        precomputed_raw_checksums: BTreeMap<String, String>,
        total_len: u64,
        name_hint: Option<&str>,
        hash_thread_budget: usize,
    ) -> Result<Self> {
        let precomputed_raw_checksums = precomputed_raw_checksums
            .into_iter()
            .filter_map(|(algorithm, checksum)| {
                let algorithm = algorithm.to_ascii_lowercase();
                algorithms
                    .iter()
                    .any(|requested| requested.eq_ignore_ascii_case(&algorithm))
                    .then_some((algorithm, checksum))
            })
            .collect();
        let extension = name_hint
            .and_then(extension_with_dot)
            .map(|value| value.to_ascii_lowercase());
        Ok(Self {
            algorithms: algorithms.to_vec(),
            precomputed_raw_checksums,
            total_len,
            extension,
            consumed: 0,
            header_buf: Vec::new(),
            state: State::Buffering,
            // Every hasher this engine starts, including the deferred fix-header re-read,
            // draws on this budget, so gating it here covers them all.
            hash_thread_budget: if parallel_hashing_pays_off(total_len) {
                hash_thread_budget.max(1)
            } else {
                1
            },
            plan_taken: false,
        })
    }

    /// The certain variants' `(id, label)` as soon as the plan is known (after the header scan
    /// window is buffered), yielded exactly once. Callers use it to reserve UI rows before the
    /// checksums finish so the layout does not grow variant-by-variant as values stream in.
    ///
    /// `fix-header` is deliberately EXCLUDED even when a repair profile matched: whether it
    /// produces a row depends on the streamed checksum, and a correct stored checksum - every
    /// healthy dump - drops it at finalize. Listing it would make the reservation one group too
    /// tall for the common case, trading a grow for a shrink. So the plan is a SUBSET of the
    /// finalized rows, and `fix-header` is the only id finalize can add to it - which happens only
    /// for a ROM that actually needs the repair.
    pub fn take_planned_variants(&mut self) -> Option<Vec<(String, String)>> {
        if self.plan_taken {
            return None;
        }
        let State::Planned(planned) = &self.state else {
            return None;
        };
        self.plan_taken = true;
        let mut plan = vec![(planned.raw.id.clone(), planned.raw.label.clone())];
        if let Some(remove_header) = planned.remove_header.as_ref() {
            plan.push((remove_header.id.clone(), remove_header.label.clone()));
        }
        for variant in &planned.n64_orders {
            plan.push((variant.id.clone(), variant.label.clone()));
        }
        Some(plan)
    }

    /// Feed the next ordered slice of source bytes.
    pub fn update(&mut self, bytes: &[u8]) -> Result<()> {
        if bytes.is_empty() {
            return Ok(());
        }
        match &mut self.state {
            State::Empty => {
                self.consumed = self.consumed.saturating_add(bytes.len() as u64);
                Ok(())
            }
            State::Buffering => {
                self.header_buf.extend_from_slice(bytes);
                self.consumed = self.consumed.saturating_add(bytes.len() as u64);
                let scan_target = PLAN_SCAN_BYTES.min(self.total_len);
                if self.header_buf.len() as u64 >= scan_target || self.consumed >= self.total_len {
                    self.plan()?;
                }
                Ok(())
            }
            State::Planned(_) => {
                let offset = self.consumed;
                self.feed_planned(offset, bytes)?;
                self.consumed = self.consumed.saturating_add(bytes.len() as u64);
                Ok(())
            }
        }
    }

    /// Finalize and return the variant rows plus any deferred `fix-header`.
    pub fn finalize(mut self) -> Result<VariantOutput> {
        if matches!(self.state, State::Buffering) {
            // Stream shorter than the scan window: plan now from what we have.
            self.plan()?;
        }
        let hash_thread_budget = self.hash_thread_budget;
        let State::Planned(planned) = self.state else {
            return Ok(VariantOutput {
                rows: Vec::new(),
                deferred_fix_header: None,
                raw_timing: StreamingChecksumTiming::default(),
            });
        };
        let Planned {
            raw,
            remove_header,
            fix,
            n64_orders,
        } = *planned;

        let mut rows = Vec::new();
        let (raw_row, raw_timing) = raw.finalize_timed()?;
        rows.push(raw_row);
        if let Some(remove_header) = remove_header {
            rows.push(remove_header.finalize()?);
        }
        let mut deferred_fix_header = None;
        if let Some(fix) = fix {
            match fix.into_output(hash_thread_budget)? {
                FixHeaderOutcome::None => {}
                FixHeaderOutcome::Row(row) => rows.push(row),
                FixHeaderOutcome::Deferred(deferred) => deferred_fix_header = Some(deferred),
            }
        }
        for variant in n64_orders {
            rows.push(variant.finalize()?);
        }
        Ok(VariantOutput {
            rows,
            deferred_fix_header,
            raw_timing,
        })
    }

    fn feed_planned(&mut self, offset: u64, bytes: &[u8]) -> Result<()> {
        let State::Planned(planned) = &mut self.state else {
            return Ok(());
        };
        planned.raw.update(offset, bytes)?;
        if let Some(remove_header) = planned.remove_header.as_mut() {
            remove_header.update(offset, bytes)?;
        }
        if let Some(fix) = planned.fix.as_mut() {
            fix.feed(offset, bytes)?;
        }
        for variant in &mut planned.n64_orders {
            variant.update(offset, bytes)?;
        }
        Ok(())
    }

    /// Build the active variant set from the buffered header + total length,
    /// then replay the buffered bytes through it.
    fn plan(&mut self) -> Result<()> {
        let header = std::mem::take(&mut self.header_buf);
        // Build each variant with a synchronous hasher first so the active count is known, then
        // split the worker budget and upgrade each to a parallel hasher - independent per-variant
        // hashing overlaps the producer instead of serializing on the decode thread.
        // Only the raw bytes of a CD image can have a disc ID. Anything else MUST NOT start a
        // hasher thread for one.
        let has_disc_id = DiscIdHasher::accepts(&header);
        let raw_algorithms = self
            .algorithms
            .iter()
            .filter(|algorithm| {
                !self
                    .precomputed_raw_checksums
                    .contains_key(&algorithm.to_ascii_lowercase())
                    && (has_disc_id || !algorithm.eq_ignore_ascii_case(DISC_ID_ALGORITHM))
            })
            .cloned()
            .collect::<Vec<_>>();
        self.algorithms
            .retain(|algorithm| !algorithm.eq_ignore_ascii_case(DISC_ID_ALGORITHM));
        let raw_checksum = StreamingChecksum::new(&raw_algorithms)?;
        if raw_checksum.is_none() && self.precomputed_raw_checksums.is_empty() {
            self.state = State::Empty;
            return Ok(());
        };
        let mut raw = VariantHasher {
            id: "raw".to_string(),
            label: "Raw".to_string(),
            apply_compatibility: json!({}),
            transforms: json!({}),
            transform: Transform::Raw,
            checksum: raw_checksum,
            precomputed_checksums: std::mem::take(&mut self.precomputed_raw_checksums),
        };

        // PBP sections and padding MUST NOT be interpreted as cartridge headers.
        let (mut remove_header, mut fix, mut n64_orders) = if header.starts_with(b"\0PBP") {
            (None, None, Vec::new())
        } else {
            (
                self.plan_remove_header(&header)?,
                self.plan_fix_header(&header)?,
                self.plan_n64_orders(&header)?,
            )
        };

        // Split the budget evenly across active variants: a deferred `fix-header` carries no hasher
        // so it doesn't count; `new_parallel` caps each share at its algorithm count; a share of 1
        // keeps the synchronous hasher, so over-subscription degrades to fully-inline hashing
        // rather than spawning more workers than the op budgeted.
        let active = 1
            + usize::from(remove_header.is_some())
            + usize::from(fix.as_ref().is_some_and(|fix| fix.checksum.is_some()))
            + n64_orders.len();
        let per_variant = (self.hash_thread_budget / active).max(1);
        if let Some(checksum) = raw.checksum.as_mut() {
            Self::upgrade_variant_checksum(checksum, &raw_algorithms, per_variant)?;
        }
        if let Some(remove_header) = remove_header.as_mut()
            && let Some(checksum) = remove_header.checksum.as_mut()
        {
            Self::upgrade_variant_checksum(checksum, &self.algorithms, per_variant)?;
        }
        for variant in &mut n64_orders {
            if let Some(checksum) = variant.checksum.as_mut() {
                Self::upgrade_variant_checksum(checksum, &self.algorithms, per_variant)?;
            }
        }
        if let Some(fix) = fix.as_mut()
            && let Some(checksum) = fix.checksum.as_mut()
        {
            Self::upgrade_variant_checksum(checksum, &self.algorithms, per_variant)?;
        }

        self.state = State::Planned(Box::new(Planned {
            raw,
            remove_header,
            fix,
            n64_orders,
        }));

        // Replay the buffered header bytes; `consumed` already counted them during buffering.
        self.feed_planned(0, &header)?;
        Ok(())
    }

    /// Replace a freshly-built synchronous variant hasher with a parallel one when the variant's
    /// thread share allows it. No bytes have been fed yet, so swapping the hasher is safe; a share
    /// of 1 (or the non-threaded wasm build) leaves the synchronous hasher untouched.
    fn upgrade_variant_checksum(
        checksum: &mut StreamingChecksum,
        algorithms: &[String],
        per_variant: usize,
    ) -> Result<()> {
        if per_variant <= 1 {
            return Ok(());
        }
        if let Some(parallel) = StreamingChecksum::new_parallel(algorithms, per_variant)? {
            *checksum = parallel;
        }
        Ok(())
    }

    fn plan_remove_header(&self, header: &[u8]) -> Result<Option<VariantHasher>> {
        let Some(header_match) =
            detect_strippable_rom_header(header, self.total_len, self.extension.as_deref())
        else {
            return Ok(None);
        };
        let Some(stripped) = header_match.stripped_bytes() else {
            return Ok(None);
        };
        let Some(checksum) = StreamingChecksum::new(&self.algorithms)? else {
            return Ok(None);
        };
        // Kind-level retention plus the byte-level NSRT exception: an NSRT-signed
        // SNES copier header is real dump metadata, so apply's `--output-header auto`
        // re-adds it. The check is bounded to the header extent so a short format
        // header (iNES) never reads ROM payload bytes at the NSRT offset.
        let retain_on_output = header_match.header.retained_on_output()
            || header.get(..stripped).is_some_and(header_has_nsrt_metadata);
        Ok(Some(VariantHasher {
            id: "remove-header".to_string(),
            label: "Header removed".to_string(),
            apply_compatibility: json!({
                "removeHeader": true,
                "strip_header": true,
            }),
            transforms: json!({
                "removeHeader": {
                    "headeredExtension": header_match.header.headered_extension(),
                    "headerlessExtension": header_match.header.headerless_extension(),
                    "profile": header_match.profile_name(),
                    "retainOnOutput": retain_on_output,
                    "strippedBytes": stripped,
                }
            }),
            transform: Transform::RemoveHeader {
                stripped: stripped as u64,
            },
            checksum: Some(checksum),
            precomputed_checksums: BTreeMap::new(),
        }))
    }

    fn plan_n64_orders(&self, header: &[u8]) -> Result<Vec<VariantHasher>> {
        if !self.total_len.is_multiple_of(4) {
            return Ok(Vec::new());
        }
        let Some(source) = N64ByteOrder::detect(header) else {
            return Ok(Vec::new());
        };
        let mut variants = Vec::with_capacity(N64ByteOrder::ALL.len());
        for target in N64ByteOrder::ALL {
            let Some(checksum) = StreamingChecksum::new(&self.algorithms)? else {
                continue;
            };
            variants.push(VariantHasher {
                id: n64_byte_order_row_id(target),
                label: format!("N64 byte order: {}", target.id()),
                apply_compatibility: json!({
                    "n64ByteOrder": target.id(),
                    "n64_byte_order": target.id(),
                }),
                transforms: json!({
                    "n64ByteOrder": {
                        "detected": source.id(),
                        "sourceOrder": source.id(),
                        "targetOrder": target.id(),
                    }
                }),
                transform: Transform::N64ByteOrder {
                    source,
                    target,
                    carry: Vec::new(),
                },
                checksum: Some(checksum),
                precomputed_checksums: BTreeMap::new(),
            });
        }
        Ok(variants)
    }

    fn plan_fix_header(&self, header: &[u8]) -> Result<Option<FixHeader>> {
        let gba = plan_gba_repair(header, self.total_len);
        let sega = plan_sega_repair(header, self.total_len);
        let n64 = plan_n64_repair(header, self.total_len);
        if gba.is_none() && sega.is_none() && n64.is_none() {
            return Ok(None);
        }

        let mut flush_offset = 0u64;
        if let Some(gba) = gba.as_ref() {
            flush_offset = flush_offset.max(gba.offset + 1);
        }
        if let Some(sega) = sega.as_ref() {
            flush_offset = flush_offset.max(sega.accumulator.end);
        }
        if let Some(n64) = n64.as_ref() {
            flush_offset = flush_offset.max(n64.accumulator.end);
        }
        let cap_exceeded = flush_offset > FIX_HEADER_PREFIX_CAP;
        // The Genesis checksum sits near the start (0x18E) yet sums to EOF, so an
        // in-pass hasher would buffer the whole file. Defer it: the streamed
        // accumulator still computes the sum and the 2-byte repair lands via the
        // same sparse-overlay read the cap-exceeded path uses (`overlay_checksums`).
        let deferred = cap_exceeded || sega.is_some();
        let checksum = if deferred {
            None
        } else {
            StreamingChecksum::new(&self.algorithms)?
        };
        trace!(
            flush_offset,
            cap_exceeded,
            deferred,
            gba = gba.is_some(),
            sega = sega.is_some(),
            n64 = n64.is_some(),
            "planned fix-header variant"
        );
        Ok(Some(FixHeader {
            checksum,
            flush_offset,
            deferred,
            cap_exceeded,
            flushed: false,
            prefix: Vec::new(),
            gba,
            sega,
            n64,
        }))
    }
}

fn plan_gba_repair(header: &[u8], total_len: u64) -> Option<GbaRepair> {
    if total_len < 0xBE || header.len() < 0xBE {
        return None;
    }
    if !header_has_gba_boot_signature(header) {
        return None;
    }
    let old_checksum = header[0xBD];
    let mut checksum = 0i32;
    for value in &header[0xA0..=0xBC] {
        checksum -= i32::from(*value);
    }
    let corrected = ((checksum - 0x19) & 0xFF) as u8;
    if old_checksum == corrected {
        return None;
    }
    Some(GbaRepair {
        offset: 0xBD,
        corrected,
    })
}

fn plan_sega_repair(header: &[u8], total_len: u64) -> Option<SegaRepair> {
    if total_len < 0x200 || header.len() < 0x190 {
        return None;
    }
    let sega_probe = &header[0x100..0x105];
    if sega_probe[0..4] != *b"SEGA" && sega_probe[1..5] != *b"SEGA" {
        return None;
    }
    let old_checksum = u16::from_be_bytes([header[0x18E], header[0x18F]]);
    Some(SegaRepair {
        offset: 0x18E,
        old_checksum,
        accumulator: SegaAccumulator {
            start: 0x200,
            end: total_len,
            sum: 0,
            pending_high: None,
        },
    })
}

fn plan_n64_repair(header: &[u8], total_len: u64) -> Option<N64Repair> {
    if total_len < 0x101000 || header.len() < 0x18 {
        return None;
    }
    let order = N64ByteOrder::detect(header)?;
    // The streamed CRC pair implements only the CIC-6101/6102 seed and round
    // function; 6103/6105/6106 use a different seed (6105 also a different round
    // and final combine), so running it on them would emit a wrong digest and a
    // corrupting "repair" - skip the variant when the IPL3 bootcode positively
    // identifies one. Unidentified bootcode (homebrew, synthetic fixtures) keeps
    // the 6101/6102 default.
    if let Some(cic) = detect_n64_cic(header, order)
        && !cic.uses_6102_algorithm()
    {
        trace!(?cic, "n64 fix-header skipped: unsupported CIC seed/round");
        return None;
    }
    let old_crc1 = order.word_normalized([header[0x10], header[0x11], header[0x12], header[0x13]]);
    let old_crc2 = order.word_normalized([header[0x14], header[0x15], header[0x16], header[0x17]]);
    Some(N64Repair {
        crc1_offset: 0x10,
        crc2_offset: 0x14,
        old_crc1,
        old_crc2,
        accumulator: N64Accumulator::new(order, 0x1000, 0x101000),
    })
}

/// N64 boot chip (CIC) variant, identified from the IPL3 bootcode CRC.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum N64Cic {
    Cic6101,
    Cic6102,
    Cic6103,
    Cic6105,
    Cic6106,
    Cic7102,
}

impl N64Cic {
    /// Map a CRC32 of the (big-endian-normalized) IPL3 bootcode `[0x40, 0x1000)`
    /// to its boot chip. Values are the well-known constants used by `n64crc`.
    fn from_bootcode_crc(crc: u32) -> Option<Self> {
        match crc {
            0x6170_A4A1 => Some(Self::Cic6101),
            0x90BB_6CB5 => Some(Self::Cic6102),
            0x0B05_0EE0 => Some(Self::Cic6103),
            0x98BC_2C86 => Some(Self::Cic6105),
            0xACC8_580A => Some(Self::Cic6106),
            0x009E_9EA3 => Some(Self::Cic7102),
            _ => None,
        }
    }

    /// The chip number, such as `6102`.
    pub fn label(self) -> &'static str {
        match self {
            Self::Cic6101 => "6101",
            Self::Cic6102 => "6102",
            Self::Cic6103 => "6103",
            Self::Cic6105 => "6105",
            Self::Cic6106 => "6106",
            Self::Cic7102 => "7102",
        }
    }

    /// Whether the CIC-6102 checksum seed and round function apply to this chip. 6101 and
    /// 7102 share them; the rest differ.
    pub fn uses_6102_algorithm(self) -> bool {
        matches!(self, Self::Cic6101 | Self::Cic6102 | Self::Cic7102)
    }
}

/// Identify the N64 boot chip from the IPL3 bootcode `[0x40, 0x1000)`. Returns
/// `None` when the bootcode is unavailable or matches no known chip (treated as
/// the 6101/6102 default by the caller).
pub fn detect_n64_cic(header: &[u8], order: N64ByteOrder) -> Option<N64Cic> {
    const BOOTCODE_START: usize = 0x40;
    const BOOTCODE_END: usize = 0x1000;
    if header.len() < BOOTCODE_END {
        return None;
    }
    // The reference CRCs are over big-endian bootcode bytes, so normalize each
    // word out of the source byte order before hashing.
    let mut bootcode = Vec::with_capacity(BOOTCODE_END - BOOTCODE_START);
    for word in header[BOOTCODE_START..BOOTCODE_END].chunks_exact(4) {
        let value = order.word_normalized([word[0], word[1], word[2], word[3]]);
        bootcode.extend_from_slice(&value.to_be_bytes());
    }
    N64Cic::from_bootcode_crc(crate::crc32_bytes(&bootcode))
}

/// Mirror of the file-based strippable-header detection, but driven by an
/// in-memory prefix + the known total length + an optional file extension so it
/// works during streaming. Matches `header_detection_and_finalize`'s logic.
fn detect_strippable_rom_header(
    prefix: &[u8],
    total_len: u64,
    extension: Option<&str>,
) -> Option<KnownRomHeaderMatch> {
    let header_match = detect_strippable_rom_header_from_prefix(prefix, total_len, extension)?;
    let header_len = header_match.stripped_bytes()?;
    if total_len < header_len as u64 {
        return None;
    }
    Some(header_match)
}

/// Extract a `.ext` suffix (lowercased by the caller) from a file name/path.
fn extension_with_dot(name: &str) -> Option<String> {
    let name = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let dot = name.rfind('.')?;
    if dot == 0 || dot + 1 >= name.len() {
        return None;
    }
    Some(name[dot..].to_string())
}

/// Complete a deferred `fix-header` variant (if any) by applying its already-known repair patches
/// in one extra read of `path`, appending the finished row to `rows`. Both variant callers finish
/// deferrals this way; `None` is a no-op so `VariantOutput::deferred_fix_header` pipes straight in.
pub fn finish_deferred_fix_header(
    rows: &mut Vec<VariantRow>,
    deferred: Option<DeferredFixHeader>,
    algorithms: &[String],
    path: &std::path::Path,
) -> Result<()> {
    let Some(deferred) = deferred else {
        return Ok(());
    };
    trace!(
        path = %path.display(),
        hash_thread_budget = deferred.hash_thread_budget,
        "hashing deferred fix-header variant via sparse overlay re-read"
    );
    let mut file = std::fs::File::open(path)?;
    let checksums = overlay_checksums(
        &mut file,
        algorithms,
        &deferred.patches,
        deferred.hash_thread_budget,
    )?;
    rows.push(VariantRow {
        id: deferred.id,
        label: deferred.label,
        checksums,
        apply_compatibility: deferred.apply_compatibility,
        transforms: deferred.transforms,
    });
    Ok(())
}

/// Compute checksums for a stream after applying a sparse byte overlay. Used to
/// produce a deferred `fix-header` digest in a single extra read. `max_threads`
/// caps the parallel hash workers; a budget of 1 (or the non-threaded wasm
/// build) hashes inline exactly as before.
pub fn overlay_checksums<R: Read>(
    reader: &mut R,
    algorithms: &[String],
    patches: &BTreeMap<u64, Vec<u8>>,
    max_threads: usize,
) -> Result<BTreeMap<String, String>> {
    let Some(mut checksum) = StreamingChecksum::new_parallel(algorithms, max_threads)? else {
        return Ok(BTreeMap::new());
    };
    let mut buffer = vec![0u8; 1024 * 1024];
    let mut offset = 0u64;
    loop {
        let read = reader.read(&mut buffer).map_err(RomWeaverError::from)?;
        if read == 0 {
            break;
        }
        let chunk_start = offset;
        let chunk_end = offset + read as u64;
        let mut patched: Option<Vec<u8>> = None;
        for (patch_offset, patch_bytes) in patches {
            let patch_end = patch_offset + patch_bytes.len() as u64;
            if patch_end <= chunk_start || *patch_offset >= chunk_end {
                continue;
            }
            let target = patched.get_or_insert_with(|| buffer[..read].to_vec());
            let write_start = patch_offset.saturating_sub(chunk_start) as usize;
            let source_start = chunk_start.saturating_sub(*patch_offset) as usize;
            let write_len = (patch_bytes.len() - source_start).min(target.len() - write_start);
            target[write_start..write_start + write_len]
                .copy_from_slice(&patch_bytes[source_start..source_start + write_len]);
        }
        match patched {
            Some(bytes) => checksum.update_owned(bytes)?,
            None => checksum.update(&buffer[..read])?,
        }
        offset = chunk_end;
    }
    checksum.finalize()
}

#[cfg(test)]
#[path = "../tests/unit/variants_gba.rs"]
mod gba_tests;

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::io::Cursor;

    use super::*;
    use rom_weaver_core::{N64_BIG_ENDIAN_MAGIC, N64_BYTE_SWAPPED_MAGIC, N64_LITTLE_ENDIAN_MAGIC};

    #[test]
    fn n64_byte_order_row_id_round_trips() {
        for order in N64ByteOrder::ALL {
            let id = n64_byte_order_row_id(order);
            assert_eq!(id, format!("n64-byte-order:{}", order.id()));
            assert_eq!(n64_byte_order_from_row_id(&id), Some(order));
        }
        for bad in [
            "n64-byte-order:",
            "n64-byte-order:z64",
            "remove-header",
            "big-endian",
        ] {
            assert_eq!(n64_byte_order_from_row_id(bad), None, "{bad}");
        }
    }

    fn algorithms() -> Vec<String> {
        vec!["crc32".to_string(), "sha1".to_string()]
    }

    #[test]
    fn n64_cic_maps_known_bootcode_crcs() {
        assert_eq!(
            N64Cic::from_bootcode_crc(0x6170_A4A1),
            Some(N64Cic::Cic6101)
        );
        assert_eq!(
            N64Cic::from_bootcode_crc(0x90BB_6CB5),
            Some(N64Cic::Cic6102)
        );
        assert_eq!(
            N64Cic::from_bootcode_crc(0x0B05_0EE0),
            Some(N64Cic::Cic6103)
        );
        assert_eq!(
            N64Cic::from_bootcode_crc(0x98BC_2C86),
            Some(N64Cic::Cic6105)
        );
        assert_eq!(
            N64Cic::from_bootcode_crc(0xACC8_580A),
            Some(N64Cic::Cic6106)
        );
        assert_eq!(
            N64Cic::from_bootcode_crc(0x009E_9EA3),
            Some(N64Cic::Cic7102)
        );
        assert_eq!(N64Cic::from_bootcode_crc(0xDEAD_BEEF), None);
    }

    #[test]
    fn n64_cic_labels_name_each_chip() {
        for (cic, label) in [
            (N64Cic::Cic6101, "6101"),
            (N64Cic::Cic6102, "6102"),
            (N64Cic::Cic6103, "6103"),
            (N64Cic::Cic6105, "6105"),
            (N64Cic::Cic6106, "6106"),
            (N64Cic::Cic7102, "7102"),
        ] {
            assert_eq!(cic.label(), label);
        }
    }

    #[test]
    fn only_6101_6102_and_7102_use_the_streamed_algorithm() {
        assert!(N64Cic::Cic6101.uses_6102_algorithm());
        assert!(N64Cic::Cic6102.uses_6102_algorithm());
        assert!(N64Cic::Cic7102.uses_6102_algorithm());
        assert!(!N64Cic::Cic6103.uses_6102_algorithm());
        assert!(!N64Cic::Cic6105.uses_6102_algorithm());
        assert!(!N64Cic::Cic6106.uses_6102_algorithm());
    }

    fn build_n64_rom() -> Vec<u8> {
        let mut rom = vec![0u8; 0x101000];
        rom[..4].copy_from_slice(&N64_BIG_ENDIAN_MAGIC);
        for (index, value) in rom[0x1000..].iter_mut().enumerate() {
            *value = (index as u8).wrapping_mul(9).wrapping_add(0x11);
        }
        rom
    }

    #[test]
    fn n64_repair_kept_for_unidentified_bootcode() {
        // An all-zero IPL3 bootcode matches no known CIC, so the engine keeps the
        // 6101/6102 default rather than dropping the variant.
        let rom = build_n64_rom();
        assert!(detect_n64_cic(&rom, N64ByteOrder::BigEndian).is_none());
        assert!(plan_n64_repair(&rom, rom.len() as u64).is_some());
    }

    /// Drain the plan while streaming `rom` in chunks, returning the planned ids and the finalized
    /// ids (including any deferred `fix-header`). Chunked so the plan settles mid-stream the way it
    /// does during extraction.
    fn stream_plan_and_finalized_ids(
        rom: &[u8],
        name_hint: &str,
    ) -> (BTreeSet<String>, BTreeSet<String>) {
        let algorithms = algorithms();
        let mut engine =
            StreamingVariantChecksums::new(&algorithms, rom.len() as u64, Some(name_hint), 1)
                .expect("engine");
        let mut plan: Option<Vec<(String, String)>> = None;
        for chunk in rom.chunks(4096) {
            engine.update(chunk).expect("update");
            if let Some(rows) = engine.take_planned_variants() {
                assert!(plan.is_none(), "plan must be yielded exactly once");
                plan = Some(rows);
            }
        }
        let plan_ids = plan
            .expect("plan available once the header is scanned")
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        let output = engine.finalize().expect("finalize");
        let mut final_ids: BTreeSet<String> =
            output.rows.iter().map(|row| row.id.clone()).collect();
        if let Some(deferred) = output.deferred_fix_header.as_ref() {
            final_ids.insert(deferred.id.clone());
        }
        (plan_ids, final_ids)
    }

    #[test]
    fn streamed_rows_hash_the_raw_and_byte_order_converted_bytes() {
        let big = build_n64_rom();
        let mut little = big.clone();
        for word in little.chunks_exact_mut(4) {
            word.reverse();
        }
        let crc = |bytes: &[u8]| format!("{:08x}", crc32fast::hash(bytes));
        let algorithms = algorithms();
        let mut engine =
            StreamingVariantChecksums::new(&algorithms, little.len() as u64, Some("game.n64"), 1)
                .expect("engine");
        for chunk in little.chunks(4099) {
            engine.update(chunk).expect("update");
        }
        let output = engine.finalize().expect("finalize");
        let crc_of = |id: &str| {
            output
                .rows
                .iter()
                .find(|row| row.id == id)
                .and_then(|row| row.checksums.get("crc32").cloned())
        };
        assert_eq!(crc_of("raw"), Some(crc(&little)));
        assert_eq!(crc_of("n64-byte-order:big-endian"), Some(crc(&big)));
        assert_eq!(crc_of("n64-byte-order:little-endian"), Some(crc(&little)));
    }

    #[test]
    fn planned_variants_are_a_subset_of_the_finalized_rows() {
        // This N64 fixture carries a wrong crc1/crc2, so the repair DOES produce a row - the one
        // case where finalize adds an id the plan omitted, and only ever that id.
        let (plan_ids, final_ids) = stream_plan_and_finalized_ids(&build_n64_rom(), "game.n64");
        // N64: raw + the three byte-order variants are certain, so all are reserved up front.
        assert!(plan_ids.contains("raw"));
        assert!(plan_ids.contains("n64-byte-order:big-endian"));
        assert!(
            !plan_ids.contains("fix-header"),
            "fix-header is conditional on the streamed checksum and must not be reserved"
        );
        assert!(
            plan_ids.is_subset(&final_ids),
            "planned rows {plan_ids:?} must all appear in the finalized rows {final_ids:?}"
        );
        let added: Vec<&String> = final_ids.difference(&plan_ids).collect();
        assert_eq!(
            added,
            vec!["fix-header"],
            "fix-header is the only id finalize may add to the plan"
        );
    }

    #[test]
    fn a_healthy_rom_reserves_exactly_the_rows_it_finalizes() {
        // Correct stored Genesis checksum: the repair profile matches but produces no patch, so
        // fix-header never materializes. Reserving it would leave the panel a group too tall.
        let mut rom = vec![0u8; 0x400];
        rom[0x100..0x104].copy_from_slice(b"SEGA");
        rom[0x200..0x210].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
        rom[0x18E] = 0x40;
        rom[0x18F] = 0x48;
        assert!(
            plan_sega_repair(&rom, rom.len() as u64).is_some(),
            "the repair profile must match, so the plan is exercised against a real candidate"
        );

        let (plan_ids, final_ids) = stream_plan_and_finalized_ids(&rom, "game.md");
        assert_eq!(
            plan_ids, final_ids,
            "a healthy ROM's reservation must match its finalized rows exactly"
        );
    }

    #[test]
    fn genesis_fix_header_defers_with_matching_overlay_digest() {
        let mut rom = vec![0u8; 0x400];
        rom[0x100..0x104].copy_from_slice(b"SEGA");
        rom[0x200..0x210].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
        // Deliberately wrong stored checksum so a repair patch is produced.
        rom[0x18E] = 0xFF;
        rom[0x18F] = 0xFF;

        let algorithms = algorithms();
        let mut engine =
            StreamingVariantChecksums::new(&algorithms, rom.len() as u64, Some("game.md"), 1)
                .expect("engine");
        engine.update(&rom).expect("update");
        let output = engine.finalize().expect("finalize");

        // Genesis must not buffer the whole file in-pass: it defers instead.
        assert!(
            output.rows.iter().all(|row| row.id != "fix-header"),
            "genesis fix-header should not be an in-pass row"
        );
        let deferred = output
            .deferred_fix_header
            .expect("genesis fix-header should defer");
        assert_eq!(deferred.id, "fix-header");

        // The deferred overlay digest must equal hashing the repaired bytes.
        let overlay = overlay_checksums(
            &mut Cursor::new(&rom),
            &algorithms,
            &deferred.patches,
            deferred.hash_thread_budget,
        )
        .expect("overlay");
        let mut repaired = rom.clone();
        for (offset, bytes) in &deferred.patches {
            let start = *offset as usize;
            repaired[start..start + bytes.len()].copy_from_slice(bytes);
        }
        let direct = overlay_checksums(
            &mut Cursor::new(&repaired),
            &algorithms,
            &BTreeMap::new(),
            1,
        )
        .expect("direct");
        assert_eq!(overlay, direct);

        // Parallel overlay hashing must produce the same digests as the inline pass.
        let parallel = overlay_checksums(&mut Cursor::new(&rom), &algorithms, &deferred.patches, 4)
            .expect("parallel overlay");
        assert_eq!(parallel, direct);
    }

    #[test]
    fn precomputed_raw_sha1_is_normalized_and_does_not_replace_variants() {
        let mut rom = vec![0_u8; 16 + 16_384];
        rom[..4].copy_from_slice(b"NES\x1A");
        for (index, value) in rom[16..].iter_mut().enumerate() {
            *value = (index as u8).wrapping_mul(7).wrapping_add(3);
        }
        let algorithms = vec!["crc32".to_string(), "sha1".to_string()];
        let precomputed = BTreeMap::from([(String::from("SHA1"), String::from("raw-sha1"))]);
        let mut engine = StreamingVariantChecksums::new_with_precomputed_raw(
            &algorithms,
            precomputed,
            rom.len() as u64,
            Some("game.nes"),
            1,
        )
        .expect("engine");
        engine.update(&rom).expect("update");
        let output = engine.finalize().expect("finalize");

        let raw = output
            .rows
            .iter()
            .find(|row| row.id == "raw")
            .expect("raw row");
        assert_eq!(raw.checksums.get("sha1"), Some(&String::from("raw-sha1")));
        assert!(!raw.checksums.contains_key("SHA1"));

        let remove_header = output
            .rows
            .iter()
            .find(|row| row.id == "remove-header")
            .expect("remove-header row");
        assert_ne!(
            remove_header.checksums.get("sha1"),
            Some(&String::from("raw-sha1"))
        );
    }

    use crate::trace_capture::TraceCapture;

    fn deferred(patches: BTreeMap<u64, Vec<u8>>) -> DeferredFixHeader {
        DeferredFixHeader {
            id: "fix-header".to_string(),
            label: "Fixed header".to_string(),
            apply_compatibility: json!({ "apply": true }),
            transforms: json!([{ "kind": "fix-header" }]),
            patches,
            hash_thread_budget: 2,
        }
    }

    #[test]
    fn variant_row_renders_the_shared_json_shape() {
        let row = VariantRow {
            id: "raw".to_string(),
            label: "Raw".to_string(),
            checksums: BTreeMap::from([("crc32".to_string(), "0d4a1185".to_string())]),
            apply_compatibility: json!({ "apply": true }),
            transforms: json!([]),
        };
        // Both the `checksum` command and the extract `emitted_files` entries
        // serialize through this one shape, so the key names are a contract.
        assert_eq!(
            row.to_json(),
            json!({
                "id": "raw",
                "label": "Raw",
                "checksums": { "crc32": "0d4a1185" },
                "applyCompatibility": { "apply": true },
                "transforms": [],
            })
        );
    }

    #[test]
    fn n64_order_detection_needs_a_full_four_byte_magic() {
        assert!(N64ByteOrder::detect(&[]).is_none());
        assert!(N64ByteOrder::detect(&[0x80, 0x37, 0x12]).is_none());
        assert!(N64ByteOrder::detect(&[0x00, 0x11, 0x22, 0x33]).is_none());

        for (magic, order, label) in [
            (N64_BIG_ENDIAN_MAGIC, N64ByteOrder::BigEndian, "big-endian"),
            (
                N64_LITTLE_ENDIAN_MAGIC,
                N64ByteOrder::LittleEndian,
                "little-endian",
            ),
            (
                N64_BYTE_SWAPPED_MAGIC,
                N64ByteOrder::ByteSwapped,
                "byte-swapped",
            ),
        ] {
            let mut prefix = magic.to_vec();
            prefix.extend_from_slice(&[0u8; 8]);
            let detected = N64ByteOrder::detect(&prefix).expect("magic must be recognized");
            assert!(detected == order);
            assert_eq!(detected.id(), label);
        }
    }

    #[test]
    fn extension_with_dot_ignores_directories_and_degenerate_dots() {
        assert_eq!(extension_with_dot("game.sfc").as_deref(), Some(".sfc"));
        assert_eq!(
            extension_with_dot("dir/sub\\game.SMC").as_deref(),
            Some(".SMC")
        );
        // A dotfile has no extension, and neither does a trailing dot.
        assert_eq!(extension_with_dot(".gitignore"), None);
        assert_eq!(extension_with_dot("game."), None);
        assert_eq!(extension_with_dot("game"), None);
        assert_eq!(extension_with_dot("dir.d/game"), None);
    }

    #[test]
    fn overlay_checksums_applies_patches_that_straddle_chunk_bounds() {
        // The reader chunk is 1 MiB, so a patch that starts before the second
        // chunk and ends inside it exercises both the write and source offsets.
        let mut payload = vec![0xAAu8; (1024 * 1024) + 16];
        let patch_offset = (1024 * 1024 - 4) as u64;
        let patch_bytes = vec![0xBBu8; 8];
        let patches = BTreeMap::from([
            (patch_offset, patch_bytes.clone()),
            // Far past the end of the stream, so every chunk skips it.
            (u64::from(u32::MAX), vec![0xCCu8; 4]),
        ]);

        let overlaid = overlay_checksums(
            &mut Cursor::new(payload.clone()),
            &algorithms(),
            &patches,
            1,
        )
        .expect("overlay");

        // The same bytes hashed directly must produce the same digests.
        let start = patch_offset as usize;
        payload[start..start + patch_bytes.len()].copy_from_slice(&patch_bytes);
        let direct = overlay_checksums(
            &mut Cursor::new(payload.clone()),
            &algorithms(),
            &BTreeMap::new(),
            1,
        )
        .expect("direct");
        assert_eq!(overlaid, direct);
        assert_eq!(
            overlaid.get("crc32"),
            Some(&format!("{:08x}", crc32fast::hash(&payload)))
        );
    }

    #[test]
    fn overlay_checksums_without_algorithms_produces_no_digests() {
        let result = overlay_checksums(&mut Cursor::new(vec![0u8; 32]), &[], &BTreeMap::new(), 4)
            .expect("overlay");
        assert!(result.is_empty());
    }

    #[test]
    fn finishing_no_deferred_header_is_a_no_op() {
        let mut rows = Vec::new();
        finish_deferred_fix_header(
            &mut rows,
            None,
            &algorithms(),
            std::path::Path::new("/definitely/absent"),
        )
        .expect("a missing deferral must not touch the filesystem");
        assert!(rows.is_empty());
    }

    /// A copier-headered SNES image, which yields a `raw` and a `remove-header` variant.
    fn copier_headered_snes(payload_len: usize) -> Vec<u8> {
        let mut rom = vec![0u8; 512];
        rom.extend((0..payload_len).map(|index| (index % 251) as u8));
        rom
    }

    fn finalize_with_budget(rom: &[u8], hash_thread_budget: usize) -> VariantOutput {
        let algorithms = ["crc32", "md5", "sha1"].map(String::from);
        let mut engine = StreamingVariantChecksums::new(
            &algorithms,
            rom.len() as u64,
            Some("game.sfc"),
            hash_thread_budget,
        )
        .expect("engine");
        for chunk in rom.chunks(1 << 20) {
            engine.update(chunk).expect("update");
        }
        engine.finalize().expect("finalize")
    }

    fn row_digests(output: &VariantOutput) -> Vec<(String, BTreeMap<String, String>)> {
        output
            .rows
            .iter()
            .map(|row| (row.id.clone(), row.checksums.clone()))
            .collect()
    }

    #[test]
    fn small_inputs_hash_every_variant_inline_whatever_the_budget() {
        let rom = copier_headered_snes(64 * 1024);
        assert!(!parallel_hashing_pays_off(rom.len() as u64));

        let inline = finalize_with_budget(&rom, 1);
        let budgeted = finalize_with_budget(&rom, 16);

        assert!(!budgeted.raw_timing.threaded);
        assert_eq!(budgeted.raw_timing.workers, 0);
        let digests = row_digests(&budgeted);
        assert_eq!(
            digests
                .iter()
                .map(|(id, _)| id.as_str())
                .collect::<Vec<_>>(),
            ["raw", "remove-header"]
        );
        assert_eq!(digests, row_digests(&inline));
    }

    #[test]
    fn inputs_past_the_threshold_keep_threaded_variant_hashing() {
        let rom = copier_headered_snes(9 << 20);
        assert!(parallel_hashing_pays_off(rom.len() as u64));

        let inline = finalize_with_budget(&rom, 1);
        let budgeted = finalize_with_budget(&rom, 16);

        assert!(budgeted.raw_timing.threaded);
        assert!(budgeted.raw_timing.workers > 1);
        assert_eq!(row_digests(&budgeted), row_digests(&inline));
    }

    #[test]
    fn finishing_a_deferred_header_re_reads_the_file_and_appends_one_row() {
        let dir = std::env::temp_dir().join(format!(
            "rom-weaver-variants-deferred-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("time")
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        let path = dir.join("rom.bin");
        let mut payload = (0..=255u8).cycle().take(4096).collect::<Vec<_>>();
        std::fs::write(&path, &payload).expect("write fixture");

        let patches = BTreeMap::from([(4u64, vec![0xDE, 0xAD, 0xBE, 0xEF])]);
        let mut rows = Vec::new();
        let capture = TraceCapture::default();
        capture
            .record(|| {
                finish_deferred_fix_header(
                    &mut rows,
                    Some(deferred(patches.clone())),
                    &algorithms(),
                    &path,
                )
            })
            .expect("deferred finish");

        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "fix-header");
        assert_eq!(rows[0].label, "Fixed header");
        assert_eq!(rows[0].transforms, json!([{ "kind": "fix-header" }]));

        // The appended row's digests are those of the patched bytes.
        payload[4..8].copy_from_slice(&[0xDE, 0xAD, 0xBE, 0xEF]);
        assert_eq!(
            rows[0].checksums.get("crc32"),
            Some(&format!("{:08x}", crc32fast::hash(&payload)))
        );
        capture.assert_contains_all(&[
            "hashing deferred fix-header variant via sparse overlay re-read",
            "hash_thread_budget=2",
        ]);

        std::fs::remove_dir_all(&dir).expect("cleanup");
    }

    #[test]
    fn finishing_a_deferred_header_surfaces_a_missing_source() {
        let mut rows = Vec::new();
        let error = finish_deferred_fix_header(
            &mut rows,
            Some(deferred(BTreeMap::new())),
            &algorithms(),
            std::path::Path::new("/definitely/absent/rom.bin"),
        )
        .map(|_| ())
        .expect_err("a missing source must fail");
        assert!(matches!(error, RomWeaverError::Io(_)), "{error}");
        assert!(rows.is_empty());
    }

    #[test]
    fn n64_accumulator_computes_exact_cic_6102_crc_pair() {
        let mut acc = N64Accumulator::new(N64ByteOrder::BigEndian, 0, 12);
        let mut words = Vec::new();
        for word in [0xFFFF_FFF0u32, 0x1234_5678, 0x8000_0001] {
            words.extend_from_slice(&word.to_be_bytes());
        }
        acc.feed(0, &words);
        assert_eq!(acc.crc_pair(), (0xe735_0dce, 0xa4f6_1f04));
    }

    #[test]
    fn repair_planners_and_cic_detector_enforce_exact_length_boundaries() {
        let mut sega = vec![0u8; 0x190];
        sega[0x100..0x104].copy_from_slice(b"SEGA");
        assert!(plan_sega_repair(&sega, 0x1FF).is_none());
        assert!(plan_sega_repair(&sega[..0x18F], 0x200).is_none());
        assert!(plan_sega_repair(&sega, 0x200).is_some());

        let mut n64 = vec![0u8; 0x18];
        n64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
        assert!(plan_n64_repair(&n64, 0x100_FFF).is_none());
        assert!(plan_n64_repair(&n64[..0x17], 0x101_000).is_none());
        assert!(plan_n64_repair(&n64, 0x101_000).is_some());

        // Bootcode at [0x40..0x1000] requires header length >= 0x1000; last 4 bytes force
        // IEEE CRC-32 0x90BB_6CB5 (CIC-6102) so 0x0FFF returns None and 0x1000 matches.
        let mut n64_boot = vec![0u8; 0x1000];
        n64_boot[0x0FFC..0x1000].copy_from_slice(&[0x89, 0x26, 0x79, 0xfb]);
        assert!(detect_n64_cic(&n64_boot[..0x0FFF], N64ByteOrder::BigEndian).is_none());
        assert_eq!(
            detect_n64_cic(&n64_boot, N64ByteOrder::BigEndian),
            Some(N64Cic::Cic6102)
        );

        // Strippable iNES header (16 bytes) requires total_len >= 16.
        let mut ines = vec![0u8; 16];
        ines[..4].copy_from_slice(b"NES\x1A");
        assert!(detect_strippable_rom_header(&ines, 16, Some(".nes")).is_some());
        assert!(detect_strippable_rom_header(&ines, 15, Some(".nes")).is_none());
    }

    const N64_FIXED_ROM_CRC32: &str = "a7605600";

    fn crc32_hex(bytes: &[u8]) -> String {
        format!("{:08x}", crc32fast::hash(bytes))
    }

    fn crc32_only() -> Vec<String> {
        vec!["crc32".to_string()]
    }

    fn row_for<'a>(output: &'a VariantOutput, id: &str) -> &'a VariantRow {
        output
            .rows
            .iter()
            .find(|row| row.id == id)
            .unwrap_or_else(|| panic!("row {id}"))
    }

    #[test]
    fn fix_header_prefix_cap_is_64_mib() {
        assert_eq!(FIX_HEADER_PREFIX_CAP, 67_108_864);
    }

    #[test]
    fn remove_header_row_hashes_exactly_the_payload() {
        let payload = (0..4096)
            .map(|index| (index % 251) as u8)
            .collect::<Vec<_>>();
        let mut rom = vec![0u8; 512];
        rom.extend_from_slice(&payload);
        let mut engine =
            StreamingVariantChecksums::new(&crc32_only(), rom.len() as u64, Some("a.smc"), 1)
                .expect("engine");
        engine.update(&rom).expect("update");
        let output = engine.finalize().expect("finalize");
        assert_eq!(
            row_for(&output, "remove-header").checksums["crc32"],
            crc32_hex(&payload)
        );
        assert_eq!(row_for(&output, "raw").checksums["crc32"], crc32_hex(&rom));
    }

    fn remove_header_transforms(rom: &[u8], name: &str) -> Value {
        let mut engine =
            StreamingVariantChecksums::new(&crc32_only(), rom.len() as u64, Some(name), 1)
                .expect("engine");
        engine.update(rom).expect("update");
        let output = engine.finalize().expect("finalize");
        row_for(&output, "remove-header").transforms["removeHeader"].clone()
    }

    #[test]
    fn remove_header_retention_follows_kind_or_nsrt_metadata() {
        // A plain SNES copier header is dropped on output.
        let plain = copier_headered_snes(1024);
        assert_eq!(
            remove_header_transforms(&plain, "a.smc")["retainOnOutput"],
            json!(false)
        );
        // An NSRT signature inside the header keeps it.
        let mut nsrt = copier_headered_snes(1024);
        nsrt[0x1e8..0x1ec].copy_from_slice(b"NSRT");
        assert_eq!(
            remove_header_transforms(&nsrt, "a.smc")["retainOnOutput"],
            json!(true)
        );
        // An iNES header is retained by kind without any NSRT bytes.
        let mut ines = vec![0u8; 16 + 1024];
        ines[..4].copy_from_slice(b"NES\x1A");
        let transforms = remove_header_transforms(&ines, "a.nes");
        assert_eq!(transforms["retainOnOutput"], json!(true));
        assert_eq!(transforms["strippedBytes"], json!(16));
        assert_eq!(transforms["profile"], json!("No-Intro_NES.xml"));
    }

    #[test]
    fn plan_is_available_once_the_header_scan_window_is_buffered() {
        let rom = build_n64_rom();
        let mut engine =
            StreamingVariantChecksums::new(&crc32_only(), rom.len() as u64, Some("a.z64"), 1)
                .expect("engine");
        engine
            .update(&rom[..ROM_HEADER_SCAN_BYTES - 1])
            .expect("update");
        assert!(engine.take_planned_variants().is_none());
        engine
            .update(&rom[ROM_HEADER_SCAN_BYTES - 1..ROM_HEADER_SCAN_BYTES])
            .expect("update");
        assert!(engine.take_planned_variants().is_some());
    }

    #[test]
    fn n64_fix_header_row_hashes_the_rom_with_repaired_checksums() {
        let rom = build_n64_rom();
        let mut engine =
            StreamingVariantChecksums::new(&crc32_only(), rom.len() as u64, Some("a.z64"), 1)
                .expect("engine");
        for chunk in rom.chunks(ROM_HEADER_SCAN_BYTES) {
            engine.update(chunk).expect("update");
        }
        let output = engine.finalize().expect("finalize");
        let row = row_for(&output, "fix-header");
        assert_eq!(row.checksums["crc32"], N64_FIXED_ROM_CRC32);
        assert_eq!(
            row.transforms["fixChecksum"]["repairedProfiles"],
            json!(["n64"])
        );
        assert_eq!(row_for(&output, "raw").checksums["crc32"], crc32_hex(&rom));
    }

    fn n64_with_bootcode_trailer(trailer: [u8; 4]) -> Vec<u8> {
        let mut rom = vec![0u8; 0x101000];
        rom[..4].copy_from_slice(&N64_BIG_ENDIAN_MAGIC);
        rom[0x0FFC..0x1000].copy_from_slice(&trailer);
        rom
    }

    #[test]
    fn n64_repair_is_planned_for_cic_6102_and_skipped_for_other_chips() {
        // Trailer bytes force the bootcode IEEE CRC-32 to 0x90BB6CB5 (6102) or 0x98BC2C86 (6105).
        let cic_6102 = n64_with_bootcode_trailer([0x89, 0x26, 0x79, 0xfb]);
        assert_eq!(
            detect_n64_cic(&cic_6102, N64ByteOrder::BigEndian),
            Some(N64Cic::Cic6102)
        );
        assert!(plan_n64_repair(&cic_6102, cic_6102.len() as u64).is_some());

        let cic_6105 = n64_with_bootcode_trailer([0x8f, 0xe6, 0x5e, 0x21]);
        assert_eq!(
            detect_n64_cic(&cic_6105, N64ByteOrder::BigEndian),
            Some(N64Cic::Cic6105)
        );
        assert!(plan_n64_repair(&cic_6105, cic_6105.len() as u64).is_none());
    }

    fn sega_header() -> Vec<u8> {
        let mut header = vec![0u8; 0x400];
        header[0x100..0x104].copy_from_slice(b"SEGA");
        header
    }

    #[test]
    fn genesis_fix_header_warns_only_past_the_prefix_cap() {
        let plan_at = |total_len: u64| {
            StreamingVariantChecksums::new(&crc32_only(), total_len, Some("a.md"), 1)
                .expect("engine")
                .plan_fix_header(&sega_header())
                .expect("plan")
                .expect("sega repair")
        };
        let at_cap = plan_at(FIX_HEADER_PREFIX_CAP);
        assert!(at_cap.deferred);
        assert!(!at_cap.cap_exceeded);
        let past_cap = plan_at(FIX_HEADER_PREFIX_CAP + 1);
        assert!(past_cap.deferred);
        assert!(past_cap.cap_exceeded);
    }

    /// A fix-header over `flush_offset` bytes that patches one GBA-style byte.
    fn gba_fix_header(flush_offset: u64, patch_offset: u64) -> FixHeader {
        FixHeader {
            checksum: StreamingChecksum::new(&crc32_only()).expect("checksum"),
            flush_offset,
            deferred: false,
            cap_exceeded: false,
            flushed: false,
            prefix: Vec::new(),
            gba: Some(GbaRepair {
                offset: patch_offset,
                corrected: 0xFF,
            }),
            sega: None,
            n64: None,
        }
    }

    fn fix_header_crc32(fix: FixHeader) -> String {
        let FixHeaderOutcome::Row(row) = fix.into_output(1).expect("output") else {
            panic!("expected an inline row");
        };
        row.checksums["crc32"].clone()
    }

    #[test]
    fn fix_header_patches_a_byte_after_the_first_buffered_chunk() {
        let mut fix = gba_fix_header(8, 6);
        fix.feed(0, &[1, 2, 3, 4]).expect("feed");
        fix.feed(4, &[5, 6, 7, 8]).expect("feed");
        assert_eq!(
            fix_header_crc32(fix),
            crc32_hex(&[1, 2, 3, 4, 5, 6, 0xFF, 8])
        );
    }

    #[test]
    fn fix_header_splits_a_chunk_that_crosses_the_flush_offset() {
        let mut fix = gba_fix_header(6, 5);
        fix.feed(0, &[1, 2, 3, 4]).expect("feed");
        fix.feed(4, &[5, 6, 7, 8]).expect("feed");
        assert_eq!(
            fix_header_crc32(fix),
            crc32_hex(&[1, 2, 3, 4, 5, 0xFF, 7, 8])
        );
    }

    #[test]
    fn fix_header_flushes_a_stream_that_ends_before_the_flush_offset() {
        let mut fix = gba_fix_header(8, 2);
        fix.feed(0, &[1, 2, 3, 4]).expect("feed");
        assert_eq!(fix_header_crc32(fix), crc32_hex(&[1, 2, 0xFF, 4]));
    }

    fn n64_fix_header(old_crc1: u32, old_crc2: u32) -> FixHeader {
        let mut accumulator = N64Accumulator::new(N64ByteOrder::BigEndian, 0, 12);
        let mut words = Vec::new();
        for word in [0xFFFF_FFF0u32, 0x1234_5678, 0x8000_0001] {
            words.extend_from_slice(&word.to_be_bytes());
        }
        accumulator.feed(0, &words);
        FixHeader {
            checksum: None,
            flush_offset: 12,
            deferred: false,
            cap_exceeded: false,
            flushed: false,
            prefix: Vec::new(),
            gba: None,
            sega: None,
            n64: Some(N64Repair {
                crc1_offset: 0x10,
                crc2_offset: 0x14,
                old_crc1,
                old_crc2,
                accumulator,
            }),
        }
    }

    #[test]
    fn n64_patches_only_the_crc_words_that_differ() {
        // The accumulated pair is (0xe7350dce, 0xa4f61f04).
        let only_second = n64_fix_header(0xe735_0dce, 0).resolve_patches();
        assert_eq!(
            only_second,
            BTreeMap::from([(0x14, vec![0xa4, 0xf6, 0x1f, 0x04])])
        );
        let only_first = n64_fix_header(0, 0xa4f6_1f04).resolve_patches();
        assert_eq!(
            only_first,
            BTreeMap::from([(0x10, vec![0xe7, 0x35, 0x0d, 0xce])])
        );
        assert!(
            n64_fix_header(0xe735_0dce, 0xa4f6_1f04)
                .resolve_patches()
                .is_empty()
        );
    }

    #[test]
    fn repaired_profiles_list_every_repair_that_produced_a_patch() {
        let fix = n64_fix_header(0, 0);
        let patches = fix.resolve_patches();
        assert_eq!(fix.repaired_profiles(&patches), ["n64"]);

        let mut gba = gba_fix_header(8, 6);
        gba.n64 = fix.n64;
        let patches = gba.resolve_patches();
        assert_eq!(gba.repaired_profiles(&patches), ["gba", "n64"]);
    }

    #[test]
    fn n64_is_a_repaired_profile_when_only_one_crc_word_was_patched() {
        for (old_crc1, old_crc2) in [(0xe735_0dce, 0), (0, 0xa4f6_1f04)] {
            let fix = n64_fix_header(old_crc1, old_crc2);
            let patches = fix.resolve_patches();
            assert_eq!(patches.len(), 1);
            assert_eq!(fix.repaired_profiles(&patches), ["n64"]);
        }
    }

    #[test]
    fn n64_accumulator_only_consumes_bytes_inside_its_window() {
        let mut acc = N64Accumulator::new(N64ByteOrder::BigEndian, 4, 16);
        let mut bytes = vec![0xAA; 4];
        for word in [0xFFFF_FFF0u32, 0x1234_5678, 0x8000_0001] {
            bytes.extend_from_slice(&word.to_be_bytes());
        }
        bytes.extend_from_slice(&[0xBB; 4]);
        acc.feed(0, &bytes);
        assert_eq!(acc.crc_pair(), (0xe735_0dce, 0xa4f6_1f04));
    }

    #[test]
    fn n64_accumulator_tracks_carries_and_equal_comparisons() {
        // Values from an independent n64crc round-function model.
        let mut zero_word = N64Accumulator::new(N64ByteOrder::BigEndian, 0, 4);
        zero_word.feed(0, &[0, 0, 0, 0]);
        assert_eq!(zero_word.crc_pair(), (0xf8ca_4ddc, 0xf194_9bb8));

        let mut seed_word = N64Accumulator::new(N64ByteOrder::BigEndian, 0, 4);
        seed_word.feed(0, &0xF8CA_4DDCu32.to_be_bytes());
        assert_eq!(seed_word.crc_pair(), (0x095e_d665, 0x10a5_6440));
    }

    #[test]
    fn overlay_skips_patches_that_end_before_a_later_chunk() {
        let mut payload = (0..(1024 * 1024 + 16))
            .map(|index| (index % 251) as u8)
            .collect::<Vec<_>>();
        let patch = (1u8..=10).collect::<Vec<_>>();
        let patches = BTreeMap::from([(600_000u64, patch.clone())]);
        let overlaid = overlay_checksums(
            &mut Cursor::new(payload.clone()),
            &crc32_only(),
            &patches,
            1,
        )
        .expect("overlay");
        payload[600_000..600_010].copy_from_slice(&patch);
        assert_eq!(overlaid["crc32"], crc32_hex(&payload));
    }

    #[test]
    fn hash_thread_budget_is_split_across_every_active_variant() {
        // Raw, the inline fix-header, and three byte orders share the budget: 20 / 5 = 4 workers.
        let rom = build_n64_rom();
        let algorithms = ["crc32", "md5", "sha1", "sha256", "blake3"].map(String::from);
        let mut engine =
            StreamingVariantChecksums::new(&algorithms, rom.len() as u64, Some("a.z64"), 20)
                .expect("engine");
        engine.update(&rom).expect("update");
        let output = engine.finalize().expect("finalize");
        assert!(output.raw_timing.threaded);
        assert_eq!(output.raw_timing.workers, 4);
    }
}
