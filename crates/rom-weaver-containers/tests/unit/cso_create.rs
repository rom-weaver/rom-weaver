use super::*;
use crate::test_support::TempPath;
use rom_weaver_core::{CancellationToken, NoopProgressSink, ThreadBudget};
use std::sync::atomic::AtomicUsize;

const KINDS: [CsoKind; 2] = [CsoKind::Cso, CsoKind::Zso];

fn handler(kind: CsoKind) -> CsoContainerHandler {
    let descriptor = match kind {
        CsoKind::Cso => &crate::formats::CSO,
        CsoKind::Zso => &crate::formats::ZSO,
    };
    CsoContainerHandler::new(descriptor, kind)
}

fn scratch_dir() -> TempPath {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let dir = TempPath::new(std::env::temp_dir().join(format!(
        "rom-weaver-cso-create-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )));
    fs::create_dir_all(&dir).expect("scratch dir");
    dir
}

fn context(dir: &Path, threads: usize) -> OperationContext {
    OperationContext::new(
        ThreadBudget::Fixed(threads),
        dir.to_path_buf(),
        Arc::new(NoopProgressSink),
        CancellationToken::new(),
    )
}

fn request(inputs: &[&Path], output: &Path) -> ContainerCreateRequest {
    ContainerCreateRequest {
        rvz_block_size: None,
        archive_names: None,
        inputs: inputs.iter().map(|input| input.to_path_buf()).collect(),
        output: output.to_path_buf(),
        format: String::new(),
        codec: None,
        level: None,
        parent: None,
        overwrite: false,
    }
}

/// Sectors that compress well, a little, and not at all, in turn.
fn image(sectors: usize) -> Vec<u8> {
    let mut seed = 0x2545_F491_u32;
    let mut out = Vec::with_capacity(sectors * 2048);
    for sector in 0..sectors {
        for index in 0..2048_usize {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            out.push(match sector % 4 {
                0 => 0,
                1 => seed as u8,
                2 => (index / 16) as u8,
                // Mostly noise, so the compressed block ends close to the block size.
                _ if index < 1970 => seed as u8,
                _ => 0x20,
            });
        }
    }
    out
}

/// One block of a decoded image.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct StoredBlock {
    raw: bool,
    stored: usize,
}

/// Decodes one compressed block to exactly `block_bytes`. LZ4 has no end mark, so as in Open PS2
/// Loader's `ziso.py` the zero padding is dropped until the block decodes.
fn decode_block(kind: CsoKind, stored: &[u8], block_bytes: usize) -> Vec<u8> {
    if kind == CsoKind::Cso {
        let mut inflate = flate2::Decompress::new(false);
        let mut out = vec![0; block_bytes + 1];
        let status = inflate
            .decompress(stored, &mut out, flate2::FlushDecompress::Finish)
            .expect("raw deflate block");
        assert_eq!(status, flate2::Status::StreamEnd);
        out.truncate(inflate.total_out() as usize);
        assert_zero_padding(&stored[inflate.total_in() as usize..]);
        return out;
    }
    (0..stored.len())
        .find_map(|padding| {
            let (data, padding) = stored.split_at(stored.len() - padding);
            assert_zero_padding(padding);
            lz4_flex::block::decompress(data, block_bytes).ok()
        })
        .expect("bare lz4 block")
}

fn assert_zero_padding(padding: &[u8]) {
    assert!(padding.iter().all(|byte| *byte == 0), "{padding:?}");
}

/// Reads an image by the layout maxcso documents, sharing no code with the handler's own reader.
fn reference_decode(kind: CsoKind, file: &[u8]) -> (Vec<u8>, Vec<StoredBlock>) {
    let word =
        |at: usize| u32::from_le_bytes(file[at..at + 4].try_into().expect("four bytes")) as usize;
    assert_eq!(
        &file[..4],
        if kind == CsoKind::Cso {
            b"CISO"
        } else {
            b"ZISO"
        }
    );
    assert_eq!(word(4), 24, "header size");
    let image_bytes = u64::from_le_bytes(file[8..16].try_into().expect("size")) as usize;
    let block_bytes = word(16);
    assert_eq!(file[20], 1, "version");
    let shift = file[21];
    assert_eq!(&file[22..24], [0, 0], "reserved bytes");

    let count = image_bytes.div_ceil(block_bytes);
    let entry = |block: usize| word(24 + block * 4);
    let offset = |block: usize| (entry(block) & 0x7FFF_FFFF) << shift;
    let index_end = 24 + (count + 1) * 4;
    assert_eq!(offset(0), index_end.next_multiple_of(1 << shift));
    assert_zero_padding(&file[index_end..offset(0)]);
    assert_eq!(entry(count) >> 31, 0, "the end entry has no flag");
    assert_eq!(offset(count), file.len(), "the end entry is the file end");

    let mut out = Vec::with_capacity(count * block_bytes);
    let mut blocks = Vec::new();
    for block in 0..count {
        let stored = &file[offset(block)..offset(block + 1)];
        let raw = entry(block) >> 31 == 1;
        if raw {
            assert_eq!(stored.len(), block_bytes, "raw block {block}");
            out.extend_from_slice(stored);
        } else {
            // Open PS2 Loader reads blocks into the end of the output buffer, so none may be larger.
            assert!(stored.len() < block_bytes, "compressed block {block}");
            let decoded = decode_block(kind, stored, block_bytes);
            assert_eq!(decoded.len(), block_bytes, "block {block}");
            out.extend_from_slice(&decoded);
        }
        blocks.push(StoredBlock {
            raw,
            stored: stored.len(),
        });
    }
    assert_zero_padding(&out[image_bytes..]);
    out.truncate(image_bytes);
    (out, blocks)
}

fn extracted(kind: CsoKind, source: &Path, dir: &Path, threads: usize) -> Vec<u8> {
    let out_dir = dir.join(format!("out-{threads}"));
    handler(kind)
        .extract(
            &ContainerExtractRequest {
                source: source.to_path_buf(),
                out_dir: out_dir.clone(),
                selections: Vec::new(),
                kind_filter: rom_weaver_core::ArchiveEntryKindFilter::default(),
                containing_archive: None,
                split_bin: false,
                ignore_common_files: false,
                overwrite: true,
                parent: None,
            },
            &context(dir, threads),
        )
        .expect("extract");
    fs::read(out_dir.join("disc.iso")).expect("extracted image")
}

#[test]
fn geometry_follows_the_image_size() {
    for (kind, image_bytes, block_bytes, alignment, data_start) in [
        (CsoKind::Cso, 2048, 2048, 0, 32),
        // The last size whose worst case ends below 2 GiB, then the first that needs a shift.
        (CsoKind::Cso, 1_046_531 * 2048, 2048, 0, 4_186_152),
        (CsoKind::Cso, 1_046_532 * 2048, 2048, 1, 4_186_156),
        (CsoKind::Zso, 1_046_531 * 2048, 2048, 0, 4_186_152),
        (CsoKind::Zso, 1_046_532 * 2048, 2048, 1, 4_186_156),
        // maxcso's CSO block size grows at 2 GiB. ZSO keeps the only one Open PS2 Loader reads.
        (CsoKind::Cso, (1 << 31) - 2048, 2048, 1, 4_194_328),
        (CsoKind::Cso, 1 << 31, 16_384, 1, 524_316),
        (CsoKind::Zso, 1 << 31, 2048, 1, 4_194_332),
        // A dual-layer DVD: the first block moves up to the next aligned position.
        (CsoKind::Zso, 4_186_128 * 2048, 2048, 3, 16_744_544),
        (CsoKind::Cso, 4_186_128 * 2048, 16_384, 2, 2_093_092),
    ] {
        let geometry = CsoGeometry::new(kind, image_bytes).expect("geometry");
        assert_eq!(
            geometry,
            CsoGeometry {
                block_bytes,
                blocks: image_bytes.div_ceil(block_bytes as u64) as usize,
                alignment,
                data_start,
            },
            "{kind:?} {image_bytes}"
        );
        // Every position fits the 31 bits an index entry has, even with no block compressed.
        let end = data_start + (geometry.blocks * block_bytes) as u64;
        assert!(end >> alignment < 1 << 31, "{kind:?} {image_bytes}");
    }
    for kind in KINDS {
        CsoGeometry::new(kind, MAX_IMAGE_BYTES).expect("largest image");
        assert!(CsoGeometry::new(kind, MAX_IMAGE_BYTES + 2048).is_err());
    }
}

#[test]
fn a_blank_sector_has_the_documented_bytes() {
    // zlib's raw deflate of 2048 zero bytes at level 9, and their LZ4 block: one literal, a match
    // of 2042 at offset 1, and five literals.
    let deflate = [
        0x63, 0x60, 0x18, 0x05, 0xA3, 0x60, 0x14, 0x8C, 0x82, 0x51, 0x30, 0x0A, 0x46, 0xC1, 0x48,
        0x03, 0x00,
    ];
    let lz4 = [
        0x1F, 0, 1, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xEE, 0x50, 0, 0, 0, 0, 0,
    ];
    for (kind, magic, block) in [
        (CsoKind::Cso, b"CISO", &deflate[..]),
        (CsoKind::Zso, b"ZISO", &lz4[..]),
    ] {
        let dir = scratch_dir();
        let input = dir.join("blank.iso");
        fs::write(&input, vec![0; 2048]).expect("image");
        let output = dir.join("blank.bin");
        handler(kind)
            .write_image(&request(&[&input], &output), &context(&dir, 1))
            .expect("create");
        let mut expected = magic.to_vec();
        expected.extend_from_slice(&[24, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 1, 0, 0, 0]);
        expected.extend_from_slice(&32_u32.to_le_bytes());
        expected.extend_from_slice(&(32 + block.len() as u32).to_le_bytes());
        expected.extend_from_slice(block);
        assert_eq!(fs::read(&output).expect("output"), expected, "{kind:?}");
    }
}

#[test]
fn cso_and_zso_round_trip_with_the_same_bytes_at_any_thread_count() {
    let source = image(1029);
    for kind in KINDS {
        let dir = scratch_dir();
        let input = dir.join("source.iso");
        fs::write(&input, &source).expect("image");
        let mut images = Vec::new();
        for threads in [1, 4] {
            let output = dir.join(format!("disc.{}", handler(kind).descriptor.name));
            let report = handler(kind)
                .create(&request(&[&input], &output), &context(&dir, threads))
                .expect("create");
            assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
            let execution = report.thread_execution.expect("thread execution");
            assert_eq!(execution.used_parallelism, threads > 1);
            assert_eq!(extracted(kind, &output, &dir, threads), source, "{kind:?}");
            images.push(fs::read(&output).expect("output"));
        }
        assert_eq!(images[0], images[1], "{kind:?}");

        let (decoded, blocks) = reference_decode(kind, &images[0]);
        assert!(decoded == source, "{kind:?}: reference decode differs");
        assert_eq!(blocks.len(), 1029);
        for (index, block) in blocks.iter().enumerate() {
            assert_eq!(block.raw, index % 4 == 1, "{kind:?} block {index}");
        }
    }
}

#[test]
fn aligned_and_large_block_images_round_trip() {
    let source = image(133);
    for kind in KINDS {
        for (block_bytes, alignment) in [(2048, 1), (2048, 3), (2048, 6), (16_384, 0), (16_384, 2)]
        {
            let dir = scratch_dir();
            let input = dir.join("source.iso");
            fs::write(&input, &source).expect("image");
            let output = dir.join(format!("disc.{}", handler(kind).descriptor.name));
            let mut plan = handler(kind)
                .plan_create(&request(&[&input], &output))
                .expect("plan");
            let blocks = source.len().div_ceil(block_bytes);
            plan.geometry = CsoGeometry {
                block_bytes,
                blocks,
                alignment,
                data_start: (24 + (blocks as u64 + 1) * 4).next_multiple_of(1 << alignment),
            };
            let context = context(&dir, 1);
            let execution = context.plan_threads(ThreadCapability::single_threaded());
            let raw_blocks = handler(kind)
                .write_blocks(&plan, 1, &output, &context, &execution)
                .expect("write");

            let case = format!("{kind:?} block={block_bytes} alignment={alignment}");
            let (decoded, blocks) =
                reference_decode(kind, &fs::read(&output).expect("output bytes"));
            assert!(decoded == source, "{case}: reference decode differs");
            assert_eq!(
                raw_blocks,
                blocks.iter().filter(|block| block.raw).count(),
                "{case}"
            );
            if block_bytes == 2048 {
                // Sector 3 compresses to just under a block, which 64-byte alignment grows back.
                assert_eq!(blocks[3].raw, alignment == 6, "{case} {:?}", blocks[3]);
            }
            assert!(
                extracted(kind, &output, &dir, 1) == source,
                "{case}: extract differs"
            );
        }
    }
}

#[test]
fn every_level_round_trips_and_a_stored_level_keeps_blocks_raw() {
    let source = image(9);
    for (kind, levels) in [(CsoKind::Cso, 0..=9), (CsoKind::Zso, 1..=12)] {
        let dir = scratch_dir();
        let input = dir.join("source.iso");
        fs::write(&input, &source).expect("image");
        for level in levels {
            let output = dir.join(format!("disc.{}", handler(kind).descriptor.name));
            let mut request = request(&[&input], &output);
            request.level = Some(level);
            handler(kind)
                .create(&request, &context(&dir, 1))
                .expect("create");
            let (decoded, blocks) = reference_decode(kind, &fs::read(&output).expect("output"));
            assert!(decoded == source, "{kind:?} level {level}");
            // Level 0 deflate only wraps the bytes, so no block gets smaller.
            assert_eq!(
                blocks.iter().all(|block| block.raw),
                level == 0,
                "{kind:?} level {level}"
            );
        }
    }
}

#[test]
fn inputs_that_are_not_one_sector_image_are_refused_before_writing() {
    let dir = scratch_dir();
    let sectors = dir.join("sectors.iso");
    fs::write(&sectors, vec![1; 2048]).expect("sectors");
    let empty = dir.join("empty.iso");
    fs::write(&empty, b"").expect("empty");
    let short = dir.join("short.iso");
    fs::write(&short, vec![1; 2049]).expect("short");
    // 128 raw CD sectors are also a whole number of 2048-byte ones.
    let raw = dir.join("raw.bin");
    let mut track = RAW_SECTOR_SYNC.to_vec();
    track.resize(2352 * 128, 0);
    fs::write(&raw, track).expect("raw track");
    let missing = dir.join("missing.iso");
    let output = dir.join("disc.out");
    for kind in KINDS {
        for (inputs, reason) in [
            (vec![], "exactly one input"),
            (vec![&*sectors, &*sectors], "exactly one input"),
            (vec![&*empty], "is empty"),
            (vec![&*short], "not a whole number of 2048-byte sectors"),
            (vec![&*raw], "raw CD track"),
            (vec![&*dir], "is not a file"),
            (vec![&*missing], "missing.iso"),
        ] {
            let request = request(&inputs, &output);
            let context = context(&dir, 1);
            for error in [
                handler(kind)
                    .validate_create(&request, &context)
                    .expect_err(reason),
                handler(kind).create(&request, &context).expect_err(reason),
            ] {
                assert!(error.to_string().contains(reason), "{kind:?}: {error}");
            }
            assert!(!output.exists(), "{kind:?} {reason}");
        }
    }
}

#[test]
fn a_failed_write_removes_the_partial_image() {
    let dir = scratch_dir();
    let input = dir.join("source.iso");
    fs::write(&input, image(4)).expect("image");
    for kind in KINDS {
        let output = dir.join("disc.out");
        let cancel = CancellationToken::new();
        cancel.cancel();
        let context = OperationContext::new(
            ThreadBudget::Fixed(1),
            dir.to_path_buf(),
            Arc::new(NoopProgressSink),
            cancel,
        );
        let error = handler(kind)
            .create(&request(&[&input], &output), &context)
            .expect_err("cancelled");
        assert!(matches!(error, RomWeaverError::Cancelled), "{error:?}");
        assert!(!output.exists());
    }
}

#[test]
fn create_heap_reserve_covers_queued_tasks_and_workers() {
    const MIB: usize = 1024 * 1024;
    // 16 workers: 48 task buffers of 1 MiB, 2.5 MiB of stack and codec state each, and the shared
    // 32 MiB margin.
    assert_eq!(create_heap_reserve(16), (48 + 40 + 32) * MIB);
    assert_eq!(create_heap_reserve(usize::MAX), usize::MAX);
}
