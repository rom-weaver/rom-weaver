use super::*;

#[test]
fn extract_threads_fit_the_shared_pool_with_hash_workers() {
    for (budget, algorithms, shared_pool, decode, hash_workers) in [
        (20, 1, true, 15, 1),
        (20, 3, true, 13, 3),
        (20, 0, true, 16, 0),
        (4, 3, true, 4, 3),
        (1, 3, true, 1, 0),
        (20, 3, false, 20, 3),
    ] {
        assert_eq!(
            Z3dsExtractThreads::split(budget, budget, algorithms, shared_pool),
            Z3dsExtractThreads {
                decode,
                hash: budget,
                hash_workers
            },
            "budget={budget} algorithms={algorithms} shared_pool={shared_pool}"
        );
    }
}

#[test]
fn extract_tasks_stay_within_the_chunk_limit_unless_one_frame_exceeds_it() {
    const KIB: u32 = 1024;
    for (frame_len, frames, task_lens) in [
        (
            768 * KIB,
            15,
            [vec![1536 * KIB; 7], vec![768 * KIB]].concat(),
        ),
        (1024 * KIB, 8, vec![2048 * KIB; 4]),
        (3072 * KIB, 4, vec![3072 * KIB; 4]),
    ] {
        let mut seek_table = ZeekstdSeekTable::new();
        for _ in 0..frames {
            seek_table.log_frame(1, frame_len).expect("log frame");
        }
        let tasks = Z3dsContainerHandler
            .build_extract_tasks(&seek_table, 1)
            .expect("extract tasks");
        let lens = tasks.iter().map(|task| task.len).collect::<Vec<_>>();
        let expected = task_lens.into_iter().map(u64::from).collect::<Vec<_>>();
        assert_eq!(lens, expected, "frame_len={frame_len}");
        assert_eq!(tasks.last().map(|task| task.frames.end), Some(frames));
    }
}

#[test]
fn extract_heap_reserve_covers_the_frames_in_flight() {
    const MIB: usize = 1024 * 1024;
    let threads = |decode: usize, hash_workers: usize| Z3dsExtractThreads {
        decode,
        hash: hash_workers.max(1),
        hash_workers,
    };
    // Four decoders hold eight 8 MiB frames, their stacks and scratch, and a 2 MiB window each.
    // One more frame covers fragmentation.
    assert_eq!(
        z3ds_extract_heap_reserve(&threads(4, 0), 100, 8 * MIB, 2 * MIB),
        (9 * 8 + 4 * (3 + 2) + 8) * MIB
    );
    // Checksum workers hold three more frames and their own stacks.
    assert_eq!(
        z3ds_extract_heap_reserve(&threads(4, 3), 100, 8 * MIB, 2 * MIB),
        (12 * 8 + 4 * (3 + 2) + 3 * 2 + 8) * MIB
    );
    // An image with fewer frames never holds more than it has.
    assert_eq!(
        z3ds_extract_heap_reserve(&threads(4, 3), 2, 8 * MIB, 2 * MIB),
        (2 * 8 + 4 * (3 + 2) + 3 * 2 + 8) * MIB
    );
    assert_eq!(
        z3ds_extract_heap_reserve(&threads(usize::MAX, 3), usize::MAX, 8 * MIB, 0),
        usize::MAX
    );
}

#[test]
fn extract_threads_drop_decoders_until_the_heap_reserve_fits() {
    const MIB: usize = 1024 * 1024;
    for (frame_mib, decode) in [(8, 13), (32, 8), (512, 1)] {
        let threads = Z3dsExtractThreads::split(20, 20, 3, true).fit_heap(768 * MIB, |threads| {
            z3ds_extract_heap_reserve(threads, 100, frame_mib * MIB, 8 * MIB)
        });
        assert_eq!(threads.decode, decode, "{frame_mib} MiB frames");
        assert_eq!(threads.hash_workers, 3, "{frame_mib} MiB frames");
    }
}

#[test]
fn frame_window_bytes_reads_the_zstd_header() {
    let source =
        std::env::temp_dir().join(format!("rom-weaver-z3ds-window-{}", std::process::id()));
    let mut data = vec![7_u8; 4 * 1024 * 1024];
    data[..4].copy_from_slice(b"NCSD");
    let frame = zstd::bulk::compress(&data, 3).expect("compress frame");
    let garbage = [0_u8; 64];
    let header = Z3dsFileHeader {
        underlying_magic: *b"NCSD",
        metadata_size: 0,
        compressed_size: (frame.len() + garbage.len()) as u64,
        uncompressed_size: 2 * data.len() as u64,
    };
    let mut file = File::create(&source).expect("create fixture");
    header.write_to(&mut file).expect("write header");
    file.seek(SeekFrom::Start(header.payload_offset()))
        .expect("seek payload");
    file.write_all(&frame).expect("write frame");
    file.write_all(&garbage).expect("write garbage");
    drop(file);
    let mut seek_table = ZeekstdSeekTable::new();
    for len in [frame.len(), garbage.len()] {
        seek_table
            .log_frame(len as u32, data.len() as u32)
            .expect("log frame");
    }
    let buffers = IoBufferPool::new(1, 1);
    let input = Z3dsExtractInput {
        source: &source,
        header,
        seek_table: &seek_table,
        buffers: &buffers,
    };

    // Level 3 uses a 2 MiB window for an input this large.
    assert_eq!(
        Z3dsContainerHandler::frame_window_bytes(&input, 0).expect("window"),
        2 * 1024 * 1024
    );
    assert_eq!(
        Z3dsContainerHandler::frame_window_bytes(&input, 1).expect("no window"),
        0
    );
    let _ = fs::remove_file(&source);
}

#[test]
fn metadata_keeps_an_item_that_ends_with_the_last_byte() {
    let mut bytes = vec![Z3dsMetadata::VERSION];
    Z3dsMetadata::push_binary_item(&mut bytes, "first", b"1");
    Z3dsMetadata::push_binary_item(&mut bytes, "last", b"22");
    assert_eq!(Z3dsMetadata::parse(&bytes).item_names, ["first", "last"]);
    bytes.pop();
    assert_eq!(Z3dsMetadata::parse(&bytes).item_names, ["first"]);
}

#[test]
fn create_heap_reserve_grows_with_the_context_of_the_level() {
    let reserve = |level| z3ds_create_heap_reserve(3, level);
    for (low, high, context_mib) in [(3, 4, 9), (12, 13, 7)] {
        assert_eq!(
            reserve(high) - reserve(low),
            3 * context_mib * 1024 * 1024,
            "levels {low} and {high}"
        );
    }
    assert_eq!(reserve(4), reserve(12));
}
