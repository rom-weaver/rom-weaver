use std::{
    io,
    io::{BufRead, Read},
    ops::Range,
};

use bytes::{Bytes, BytesMut};
use dyn_clone::DynClone;

use crate::nod::{
    Result, ResultContext,
    common::{PartitionInfo, PartitionKind},
    disc::{
        SECTOR_SIZE,
        reader::DiscReader,
        wii::{HASHES_SIZE, SECTOR_DATA_SIZE},
    },
    util::{aes::decrypt_sector_b2b, array_ref, array_ref_mut, lfg::LaggedFibonacci},
    write::{DataCallback, DiscFinalization, DiscWriterWeight, ProcessOptions},
};

/// A trait for writing disc images.
pub trait DiscWriter: DynClone {
    /// Processes the disc writer to completion.
    ///
    /// The data callback will be called, in order, for each block of data to write to the output
    /// file. The callback should write all data before returning, or return an error if writing
    /// fails.
    fn process(
        &self,
        data_callback: &mut DataCallback,
        options: &ProcessOptions,
    ) -> Result<DiscFinalization>;

    /// Returns the progress upper bound for the disc writer.
    ///
    /// For most formats, this has no relation to the written disc size, but can be used to display
    /// progress.
    fn progress_bound(&self) -> u64;

    /// Returns the weight of the disc writer.
    ///
    /// This can help determine the number of threads to dedicate for output processing, and may
    /// differ based on the format's configuration, such as whether compression is enabled.
    fn weight(&self) -> DiscWriterWeight;
}

dyn_clone::clone_trait_object!(DiscWriter);

#[derive(Default)]
pub struct BlockResult<T> {
    /// Input block index
    pub block_idx: u32,
    /// Input disc data (before processing)
    pub disc_data: Bytes,
    /// Output block data (after processing). If None, the disc data is used.
    pub block_data: Bytes,
    /// Output metadata
    pub meta: T,
}

pub trait BlockProcessor: Clone + Send {
    type BlockMeta;

    fn process_block(&mut self, block_idx: u32) -> io::Result<BlockResult<Self::BlockMeta>>;
}

pub fn read_block(reader: &mut DiscReader, block_size: usize) -> io::Result<(Bytes, Bytes)> {
    let initial_block = reader.fill_buf_internal()?;
    if initial_block.len() >= block_size {
        // Happy path: we have a full block that we can cheaply slice
        let data = initial_block.slice(0..block_size);
        reader.consume(block_size);
        return Ok((data.clone(), data));
    } else if initial_block.is_empty() {
        return Err(io::Error::from(io::ErrorKind::UnexpectedEof));
    }
    reader.consume(initial_block.len());

    // Combine smaller blocks into a new buffer
    let mut buf = BytesMut::zeroed(block_size);
    let mut len = initial_block.len();
    buf[..len].copy_from_slice(initial_block.as_ref());
    drop(initial_block);
    while len < block_size {
        let read = reader.read(&mut buf[len..])?;
        if read == 0 {
            break;
        }
        len += read;
    }
    // The block data is full size, padded with zeroes
    let block_data = buf.freeze();
    // The disc data is the actual data read, without padding
    let disc_data = block_data.slice(0..len);
    Ok((block_data, disc_data))
}

/// Process blocks in parallel, ensuring that they are written in order.
#[cfg_attr(not(feature = "threading"), inline)]
pub(crate) fn par_process<P, T>(
    processor: P,
    block_count: u32,
    #[cfg(feature = "threading")] num_threads: usize,
    mut callback: impl FnMut(BlockResult<T>) -> Result<()>,
) -> Result<()>
where
    T: Send,
    P: BlockProcessor<BlockMeta = T>,
{
    #[cfg(feature = "threading")]
    if num_threads > 0 {
        return std::thread::scope(|s| {
            use std::collections::VecDeque;

            use crate::nod::Error;

            let (block_tx, block_rx) = crossbeam_channel::bounded(block_count as usize);
            for block_idx in 0..block_count {
                block_tx.send(block_idx).unwrap();
            }
            drop(block_tx); // Disconnect channel

            // Buffer up to one result per worker, allowing processing to continue while the
            // main thread reorders and writes completed blocks.
            let (result_tx, result_rx) = crossbeam_channel::bounded(num_threads);

            // Spawn threads to process blocks
            let mut started = 0;
            for index in 0..num_threads {
                let block_rx = block_rx.clone();
                let result_tx = result_tx.clone();
                let mut processor = processor.clone();
                let worker = move || {
                    while let Ok(block_idx) = block_rx.recv() {
                        let result = processor
                            .process_block(block_idx)
                            .with_context(|| format!("Failed to process block {block_idx}"));
                        let failed = result.is_err(); // Stop processing if an error occurs
                        if result_tx.send(result).is_err() || failed {
                            break;
                        }
                    }
                };
                if let Err(error) = rom_weaver_core::worker_builder(index)
                    .and_then(|builder| builder.spawn_scoped(s, worker))
                {
                    tracing::debug!(started, num_threads, %error, "block processor thread refused");
                    break;
                }
                started += 1;
            }
            if started == 0 {
                return process_serially(processor, block_count, callback);
            }
            // Only the threads may hold these, or the loop below never sees the channel close.
            drop((processor, block_rx, result_tx));

            // Main thread processes results
            let mut current_block = 0;
            let mut out_of_order = VecDeque::<BlockResult<T>>::new();
            while let Ok(result) = result_rx.recv() {
                let result = result?;
                if result.block_idx == current_block {
                    callback(result)?;
                    current_block += 1;
                    // Check if any out of order blocks can be written
                    while out_of_order
                        .front()
                        .is_some_and(|r| r.block_idx == current_block)
                    {
                        callback(out_of_order.pop_front().unwrap())?;
                        current_block += 1;
                    }
                } else {
                    // Insert sorted
                    match out_of_order.binary_search_by_key(&result.block_idx, |r| r.block_idx) {
                        Ok(idx) => Err(Error::Other(format!("Unexpected duplicate block {idx}")))?,
                        Err(idx) => out_of_order.insert(idx, result),
                    }
                }
            }

            Ok(())
        });
    }

    // Fall back to single-threaded processing
    process_serially(processor, block_count, callback)
}

fn process_serially<P: BlockProcessor>(
    mut processor: P,
    block_count: u32,
    mut callback: impl FnMut(BlockResult<P::BlockMeta>) -> Result<()>,
) -> Result<()> {
    for block_idx in 0..block_count {
        let block = processor
            .process_block(block_idx)
            .with_context(|| format!("Failed to process block {block_idx}"))?;
        callback(block)?;
    }
    Ok(())
}

/// The determined block type.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum CheckBlockResult {
    Normal,
    Zeroed,
    Junk,
}

/// Byte ranges of real disc content, taken from the partition structure and FST.
/// Blocks overlapping them are never dropped, even when zeroed or matching the
/// junk pattern.
pub(crate) struct PartitionUsage {
    ranges: Option<Vec<Range<u64>>>,
}

impl PartitionUsage {
    pub(crate) fn new(partition: &PartitionInfo) -> Self {
        let Some(fst) = partition.fst() else {
            return Self { ranges: None };
        };
        let is_wii = partition.disc_header().is_wii();
        let boot_header = partition.boot_header();

        let mut ranges = Vec::new();
        let system_end = boot_header
            .fst_offset(is_wii)
            .saturating_add(boot_header.fst_size(is_wii));
        if system_end > 0 {
            ranges.push(0..system_end);
        }

        for &node in fst.nodes {
            if !node.is_file() || node.length() == 0 {
                continue;
            }
            let start = node.offset(is_wii);
            let end = start.saturating_add(u64::from(node.length()));
            ranges.push(start..end);
        }

        ranges.sort_unstable_by_key(|range| range.start);
        let mut merged: Vec<Range<u64>> = Vec::with_capacity(ranges.len());
        for range in ranges {
            match merged.last_mut() {
                Some(last) if range.start <= last.end => last.end = last.end.max(range.end),
                _ => merged.push(range),
            }
        }
        Self {
            ranges: Some(merged),
        }
    }

    fn overlaps_used(&self, start: u64, end: u64) -> bool {
        let Some(ranges) = &self.ranges else {
            return false;
        };
        let index = ranges.partition_point(|range| range.end <= start);
        ranges.get(index).is_some_and(|range| range.start < end)
    }
}

#[derive(Clone, Copy)]
pub(crate) struct CheckBlockOptions<'a> {
    pub disc_id: [u8; 4],
    pub disc_num: u8,
    pub scrub_update_partition: bool,
    pub partition_usage: &'a [PartitionUsage],
}

struct PartitionBlockInput<'a> {
    buf: &'a [u8],
    decrypted_block: &'a mut [u8],
    input_position: u64,
    partition_idx: usize,
    partition: &'a PartitionInfo,
}

/// Check if a block is zeroed or junk data.
pub(crate) fn check_block(
    buf: &[u8],
    decrypted_block: &mut [u8],
    input_position: u64,
    partition_info: &[PartitionInfo],
    lfg: &mut LaggedFibonacci,
    options: CheckBlockOptions<'_>,
) -> io::Result<CheckBlockResult> {
    let start_sector = (input_position / SECTOR_SIZE as u64) as u32;
    let end_sector = ((input_position + buf.len() as u64) / SECTOR_SIZE as u64) as u32;
    let partition = partition_info.iter().enumerate().find(|(_, p)| {
        p.has_hashes && start_sector >= p.data_start_sector && end_sector < p.data_end_sector
    });
    match partition {
        Some((partition_idx, partition)) => check_partition_block(
            PartitionBlockInput {
                buf,
                decrypted_block,
                input_position,
                partition_idx,
                partition,
            },
            lfg,
            options,
        ),
        None => Ok(check_outer_block(buf, input_position, lfg, options)),
    }
}

fn check_partition_block(
    input: PartitionBlockInput<'_>,
    lfg: &mut LaggedFibonacci,
    options: CheckBlockOptions<'_>,
) -> io::Result<CheckBlockResult> {
    let PartitionBlockInput {
        buf,
        decrypted_block,
        input_position,
        partition_idx,
        partition,
    } = input;
    // Ignore update partition data
    if options.scrub_update_partition && partition.kind == PartitionKind::Update {
        return Ok(CheckBlockResult::Zeroed);
    }
    let block = decrypt_partition_block(buf, decrypted_block, input_position, partition)?;
    let partition_start = partition.data_start_sector as u64 * SECTOR_SIZE as u64;
    let partition_offset =
        ((input_position - partition_start) / SECTOR_SIZE as u64) * SECTOR_DATA_SIZE as u64;
    let num_sectors = block.len() as u64 / SECTOR_SIZE as u64;
    let block_end = partition_offset + num_sectors * SECTOR_DATA_SIZE as u64;
    // Real file or system data MUST stay stored, even if zeroed or matching LFG junk.
    // Wii hash-tree verification depends on it.
    if options
        .partition_usage
        .get(partition_idx)
        .is_some_and(|usage| usage.overlaps_used(partition_offset, block_end))
    {
        return Ok(CheckBlockResult::Normal);
    }
    if partition_data_is_zero(block) {
        return Ok(CheckBlockResult::Zeroed);
    }
    if partition_data_is_junk(block, partition, lfg, partition_offset) {
        return Ok(CheckBlockResult::Junk);
    }
    Ok(CheckBlockResult::Normal)
}

fn decrypt_partition_block<'a>(
    buf: &'a [u8],
    decrypted_block: &'a mut [u8],
    input_position: u64,
    partition: &PartitionInfo,
) -> io::Result<&'a [u8]> {
    if input_position % SECTOR_SIZE as u64 != 0 {
        return Err(io::Error::other(
            "Partition block not aligned to sector boundary",
        ));
    }
    if buf.len() % SECTOR_SIZE != 0 {
        return Err(io::Error::other(
            "Partition block not a multiple of sector size",
        ));
    }
    if !partition.has_encryption {
        return Ok(buf);
    }
    if decrypted_block.len() < buf.len() {
        return Err(io::Error::other("Decrypted block buffer too small"));
    }
    for i in 0..buf.len() / SECTOR_SIZE {
        decrypt_sector_b2b(
            array_ref![buf, SECTOR_SIZE * i, SECTOR_SIZE],
            array_ref_mut![decrypted_block, SECTOR_SIZE * i, SECTOR_SIZE],
            &partition.key,
        );
    }
    Ok(&decrypted_block[..buf.len()])
}

fn partition_data_is_zero(block: &[u8]) -> bool {
    sector_data_iter(block).all(|sector_data| sector_data.iter().all(|&b| b == 0))
}

fn partition_data_is_junk(
    block: &[u8],
    partition: &PartitionInfo,
    lfg: &mut LaggedFibonacci,
    partition_offset: u64,
) -> bool {
    // Junk data is seeded from the partition's own disc header, as read-time
    // regeneration is. The outer disc header often matches, but nothing guarantees
    // it.
    let partition_header = partition.disc_header();
    let disc_id = *array_ref![partition_header.game_id, 0, 4];
    let disc_num = partition_header.disc_num;
    sector_data_iter(block).enumerate().all(|(i, sector_data)| {
        let sector_offset = partition_offset + i as u64 * SECTOR_DATA_SIZE as u64;
        lfg.check_sector_chunked(sector_data, disc_id, disc_num, sector_offset) == sector_data.len()
    })
}

fn check_outer_block(
    buf: &[u8],
    input_position: u64,
    lfg: &mut LaggedFibonacci,
    options: CheckBlockOptions<'_>,
) -> CheckBlockResult {
    if buf.iter().all(|&b| b == 0) {
        return CheckBlockResult::Zeroed;
    }
    if lfg.check_sector_chunked(buf, options.disc_id, options.disc_num, input_position) == buf.len()
    {
        return CheckBlockResult::Junk;
    }
    CheckBlockResult::Normal
}

#[inline]
fn sector_data_iter(buf: &[u8]) -> impl Iterator<Item = &[u8; SECTOR_DATA_SIZE]> {
    buf.chunks_exact(SECTOR_SIZE)
        .map(|chunk| (&chunk[HASHES_SIZE..]).try_into().unwrap())
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use zerocopy::FromZeros;

    use super::*;
    use crate::nod::{
        common::PartitionKind,
        disc::{BOOT_SIZE, wii::WiiPartitionHeader},
        util::lfg::LaggedFibonacci,
    };

    const PARTITION_ID: [u8; 4] = *b"GKQJ";
    const OUTER_ID: [u8; 4] = *b"GKQE";

    fn partition_info() -> PartitionInfo {
        let mut raw_boot = [0u8; BOOT_SIZE];
        raw_boot[..4].copy_from_slice(&PARTITION_ID);
        raw_boot[4..6].copy_from_slice(b"01");
        PartitionInfo {
            index: 0,
            kind: PartitionKind::Data,
            start_sector: 0,
            data_start_sector: 0,
            data_end_sector: 16,
            key: [0u8; 16],
            header: Arc::new(WiiPartitionHeader::new_zeroed()),
            has_encryption: false,
            has_hashes: true,
            raw_boot: Arc::new(raw_boot),
            raw_fst: None,
        }
    }

    fn junk_sector(disc_id: [u8; 4]) -> Vec<u8> {
        let mut buf = vec![0u8; SECTOR_SIZE];
        let mut lfg = LaggedFibonacci::default();
        lfg.fill_sector_chunked(&mut buf[HASHES_SIZE..], disc_id, 0, 0);
        buf
    }

    fn run_check_block(buf: &[u8], partition: &PartitionInfo) -> CheckBlockResult {
        let mut decrypted = vec![0u8; buf.len()];
        let partition_usage = [PartitionUsage::new(partition)];
        check_block(
            buf,
            &mut decrypted,
            0,
            std::slice::from_ref(partition),
            &mut LaggedFibonacci::default(),
            CheckBlockOptions {
                disc_id: OUTER_ID,
                disc_num: 0,
                scrub_update_partition: false,
                partition_usage: &partition_usage,
            },
        )
        .unwrap()
    }

    #[test]
    fn check_block_keeps_zeroed_sector_overlapping_used_fst_file() {
        use crate::nod::disc::{WII_MAGIC, fst::FstBuilder};

        let mut partition = partition_info();
        let mut raw_boot = *partition.raw_boot;
        raw_boot[0x18..0x1C].copy_from_slice(&WII_MAGIC);
        let mut fst = FstBuilder::new(true);
        fst.add_file("zero.bin", 0, SECTOR_DATA_SIZE as u32);
        let raw_fst = fst.finalize();
        partition.raw_boot = Arc::new(raw_boot);
        partition.raw_fst = Some(Arc::from(raw_fst));

        let zero_sector = vec![0u8; SECTOR_SIZE];
        let result = run_check_block(&zero_sector, &partition);
        assert!(matches!(result, CheckBlockResult::Normal));
    }

    #[test]
    fn check_block_keeps_a_zeroed_block_whose_last_sector_holds_a_file() {
        use crate::nod::disc::fst::FstBuilder;

        let mut partition = partition_info();
        let mut raw_boot = *partition.raw_boot;
        raw_boot[0x18..0x1C].copy_from_slice(&crate::nod::disc::WII_MAGIC);
        partition.raw_boot = Arc::new(raw_boot);
        let zeroes = vec![0u8; 3 * SECTOR_SIZE];
        for (sector, kept) in [(2, true), (3, false)] {
            let mut fst = FstBuilder::new(true);
            fst.add_file("zero.bin", sector * SECTOR_DATA_SIZE as u64, 4);
            partition.raw_fst = Some(Arc::from(fst.finalize()));
            let result = run_check_block(&zeroes, &partition);
            assert_eq!(
                matches!(result, CheckBlockResult::Normal),
                kept,
                "a file in sector {sector}"
            );
        }
    }

    /// Junk inside a partition is seeded from the partition's own disc header, which may differ
    /// from the outer disc header (and is what read-time regeneration uses).
    #[test]
    fn check_block_seeds_partition_junk_from_partition_header() {
        let partition = partition_info();
        let result = run_check_block(&junk_sector(PARTITION_ID), &partition);
        assert!(matches!(result, CheckBlockResult::Junk));
    }

    /// Junk generated from the outer disc header's ID must NOT be detected inside a partition
    /// with a different ID: read-time regeneration would produce different bytes.
    #[test]
    fn check_block_rejects_outer_header_junk_in_partition() {
        let partition = partition_info();
        let result = run_check_block(&junk_sector(OUTER_ID), &partition);
        assert!(matches!(result, CheckBlockResult::Normal));
    }

    #[cfg(feature = "threading")]
    #[derive(Clone)]
    struct EchoProcessor;

    #[cfg(feature = "threading")]
    impl BlockProcessor for EchoProcessor {
        type BlockMeta = ();

        fn process_block(&mut self, block_idx: u32) -> io::Result<BlockResult<()>> {
            Ok(BlockResult {
                block_idx,
                ..Default::default()
            })
        }
    }

    #[cfg(feature = "threading")]
    #[test]
    fn par_process_finishes_with_the_threads_the_host_allowed() {
        for limit in [0, 1, 2] {
            rom_weaver_core::set_test_worker_limit(Some(limit));
            let mut written = Vec::new();
            let result = par_process(EchoProcessor, 32, 4, |block| {
                written.push(block.block_idx);
                Ok(())
            });
            rom_weaver_core::set_test_worker_limit(None);
            result.unwrap();
            assert_eq!(written, (0..32).collect::<Vec<_>>(), "limit {limit}");
        }
    }
}
