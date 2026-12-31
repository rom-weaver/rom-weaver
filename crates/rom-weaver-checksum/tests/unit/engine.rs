use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{Cursor, Write},
    path::{Path, PathBuf},
    sync::Arc,
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

use crc32fast::Hasher as Crc32Hasher;
use proptest::prelude::*;
use rom_weaver_core::{
    CancellationToken, ChecksumRequest, NoopProgressSink, OperationContext, ThreadBudget,
    ThreadCapability,
};

use super::{
    ADLER32_PARALLEL_MIN_BYTES_PER_THREAD, ADLER32_PARALLEL_THRESHOLD, ARC, Algorithm,
    BLAKE3_PARALLEL_MIN_BYTES_PER_THREAD, BLAKE3_PARALLEL_THRESHOLD, CRC16_GF2_DIM,
    CRC16_PARALLEL_MIN_BYTES_PER_THREAD, CRC16_PARALLEL_THRESHOLD,
    CRC32_PARALLEL_MIN_BYTES_PER_THREAD, CRC32_PARALLEL_THRESHOLD,
    CRC32C_PARALLEL_MIN_BYTES_PER_THREAD, CRC32C_PARALLEL_THRESHOLD, ChecksumMode, ChecksumPlan,
    ChecksumProgress, ChecksumProgressTracker, ChecksumSourceRef, Crc16State,
    FANOUT_PARALLEL_THRESHOLD, MAX_EAGER_MAP_RANGE_BYTES, MappedRange, NativeChecksumEngine,
    ParallelSingleAlgorithm, ResolvedRange, STREAMING_PARALLEL_THRESHOLD, StreamingChecksum,
    StreamingChecksumTiming, adler32_checksum, adler32_combine,
    checksum_reader_values_with_progress, collect_parallel_partials_mapped,
    collect_parallel_partials_stream, combine_adler32_partials, combine_crc16_partials,
    combine_crc32_partials, combine_crc32c_partials, compute_parallel_adler32,
    compute_parallel_blake3, compute_parallel_crc16, compute_parallel_crc32,
    compute_parallel_crc32c, compute_parallel_fanout, compute_sequential,
    compute_sequential_stream, crc16_arc_combine, crc32_parallel_chunk_size, crc32c_append,
    execute_plan, gf2_matrix_square_u16, gf2_matrix_times_u16, map_range, parallel_max_threads,
    parallel_table_is_sound, partition_algorithms, plan_checksum, supported_algorithms,
    tuned_chunk_size,
};
use crate::test_deadline::within_deadline;
use crate::{
    ALGORITHM_TABLE, BARE_FILENAME_ALGORITHMS, checksum_hex_len, parallel_hashing_pays_off,
    standard_algorithm_for_hex_len,
};

#[test]
fn streaming_checksum_batches_match_across_sync_and_worker_paths() {
    let algorithms = vec!["crc32".into(), "md5".into(), "sha1".into()];
    let expected = BTreeMap::from([
        ("crc32".to_string(), "0d4a1185".to_string()),
        (
            "md5".to_string(),
            "5eb63bbbe01eeed093cb22bb8f5acdc3".to_string(),
        ),
        (
            "sha1".to_string(),
            "2aae6c35c94fcfb415dbe95f408b9ce91ee846ed".to_string(),
        ),
    ]);

    let mut sync = StreamingChecksum::new(&algorithms)
        .expect("sync checksum")
        .expect("algorithms");
    sync.update(b"hello ").expect("sync update");
    sync.update_owned(b"world".to_vec())
        .expect("sync owned update");
    assert_eq!(sync.finalize().expect("sync finalize"), expected);

    let mut parallel = StreamingChecksum::new_parallel(&algorithms, 2)
        .expect("parallel checksum")
        .expect("algorithms");
    parallel.update(b"hello ").expect("parallel update");
    parallel
        .update_owned(b"world".to_vec())
        .expect("parallel owned update");
    assert_eq!(parallel.finalize().expect("parallel finalize"), expected);
}

static TEST_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TestDir {
    path: PathBuf,
}

impl TestDir {
    fn new() -> Self {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default();
        let sequence = TEST_DIR_COUNTER.fetch_add(1, Ordering::SeqCst);
        let path = std::env::temp_dir().join(format!(
            "rom-weaver-checksum-tests-{}-{unique}-{sequence}",
            std::process::id(),
        ));
        fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn checksum_context(root: &Path, threads: ThreadBudget) -> OperationContext {
    OperationContext::new(
        threads,
        root.join("op"),
        Arc::new(NoopProgressSink),
        CancellationToken::new(),
    )
}

fn write_patterned_file(path: &Path, len: usize) {
    let pattern = (0..(64 * 1024))
        .map(|index| (index % 251) as u8)
        .collect::<Vec<_>>();
    let mut file = File::create(path).expect("fixture");
    let mut remaining = len;
    while remaining > 0 {
        let chunk = remaining.min(pattern.len());
        file.write_all(&pattern[..chunk]).expect("write fixture");
        remaining -= chunk;
    }
}

/// Random bytes, with a random length below `max_len`. `vec(any::<u8>(), ..)` builds and drops a
/// proptest value per byte. That costs over 20 seconds for each test that uses this.
fn random_bytes(max_len: usize) -> impl Strategy<Value = Vec<u8>> {
    (0..max_len, any::<u64>()).prop_map(|(len, seed)| splitmix64_bytes(len, seed))
}

fn splitmix64_bytes(len: usize, seed: u64) -> Vec<u8> {
    let mut state = seed;
    let mut bytes = Vec::with_capacity(len + 8);
    while bytes.len() < len {
        state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut word = state;
        word = (word ^ (word >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        word = (word ^ (word >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        bytes.extend_from_slice(&(word ^ (word >> 31)).to_le_bytes());
    }
    bytes.truncate(len);
    bytes
}

fn chunk_boundaries(data_len: usize, split_hints: &[u16]) -> Vec<usize> {
    let mut boundaries = Vec::with_capacity(split_hints.len() + 2);
    boundaries.push(0);
    boundaries.push(data_len);
    for hint in split_hints {
        boundaries.push(usize::from(*hint) % (data_len.saturating_add(1)));
    }
    boundaries.sort_unstable();
    boundaries.dedup();
    if boundaries.first().copied() != Some(0) {
        boundaries.insert(0, 0);
    }
    if boundaries.last().copied() != Some(data_len) {
        boundaries.push(data_len);
    }
    boundaries
}

fn assert_parallel_range_for_algorithm(
    algorithm: &str,
    file_name: &str,
    threshold: u64,
    min_bytes_per_thread: u64,
) {
    let temp = TestDir::new();
    let source = temp.path().join(file_name);
    let range_start = 1_u64 << 20;
    let range_len = threshold + min_bytes_per_thread;
    let file_len = range_start + range_len + (1_u64 << 20);
    write_patterned_file(
        &source,
        usize::try_from(file_len).expect("range fixture length fits usize"),
    );

    let request = ChecksumRequest {
        source,
        algorithms: vec![algorithm.into()],
        start: Some(range_start),
        length: Some(range_len),
    };

    let sequential = NativeChecksumEngine
        .checksum_range(
            &request,
            &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
        )
        .expect("sequential report");
    let parallel = NativeChecksumEngine
        .checksum_range(
            &request,
            &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
        )
        .expect("parallel report");

    assert_eq!(parallel.label, sequential.label);
    assert!(parallel.label.contains(&format!(
        "range={}..{}",
        range_start,
        range_start + range_len
    )));
    let execution = parallel.thread_execution.expect("thread execution");
    assert!(execution.effective_threads > 1);
    assert!(execution.used_parallelism);
}

proptest! {
    #[test]
    fn crc32c_chunk_combine_matches_sequential(
        data in random_bytes(512 * 1024),
        split_hints in proptest::collection::vec(any::<u16>(), 0..32),
    ) {
        let boundaries = chunk_boundaries(data.len(), &split_hints);
        let mut partials = Vec::with_capacity(boundaries.len().saturating_sub(1));
        for window in boundaries.windows(2) {
            let start = window[0];
            let end = window[1];
            let chunk = &data[start..end];
            partials.push(Ok((crc32c_append(0, chunk), chunk.len())));
        }

        let combined = combine_crc32c_partials(partials).expect("combine");
        let sequential = crc32c_append(0, &data);
        prop_assert_eq!(combined, sequential);
    }
}

proptest! {
    #[test]
    fn crc16_chunk_combine_matches_sequential(
        data in random_bytes(512 * 1024),
        split_hints in proptest::collection::vec(any::<u16>(), 0..32),
    ) {
        let boundaries = chunk_boundaries(data.len(), &split_hints);
        let mut partials = Vec::with_capacity(boundaries.len().saturating_sub(1));
        for window in boundaries.windows(2) {
            let start = window[0];
            let end = window[1];
            let chunk = &data[start..end];
            let mut state = Crc16State::<ARC>::new();
            state.update(chunk);
            partials.push(Ok((state.get(), chunk.len())));
        }

        let combined = within_deadline(move || combine_crc16_partials(partials).expect("combine"));
        let mut sequential_state = Crc16State::<ARC>::new();
        sequential_state.update(&data);
        let sequential = sequential_state.get();
        prop_assert_eq!(combined, sequential);
    }
}

proptest! {
    #[test]
    fn adler32_chunk_combine_matches_sequential(
        data in random_bytes(512 * 1024),
        split_hints in proptest::collection::vec(any::<u16>(), 0..32),
    ) {
        let boundaries = chunk_boundaries(data.len(), &split_hints);
        let mut partials = Vec::with_capacity(boundaries.len().saturating_sub(1));
        for window in boundaries.windows(2) {
            let start = window[0];
            let end = window[1];
            let chunk = &data[start..end];
            partials.push(Ok((adler32_checksum(chunk), chunk.len())));
        }

        let combined = combine_adler32_partials(partials).expect("combine");
        let sequential = adler32_checksum(&data);
        prop_assert_eq!(combined, sequential);
    }
}

#[test]
fn registry_contains_planned_algorithms() {
    assert_eq!(
        supported_algorithms(),
        &[
            "crc32", "md5", "sha1", "sha256", "blake3", "crc32c", "crc16", "adler32",
        ]
    );
}

#[test]
fn native_checksum_engine_reports_the_native_backend() {
    assert_eq!(NativeChecksumEngine.name(), "native");
}

#[test]
fn checksum_file_reports_expected_digests() {
    let temp = TestDir::new();
    let source = temp.path().join("sample.bin");
    fs::write(&source, b"hello world").expect("fixture");

    let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
    let request = ChecksumRequest {
        source,
        algorithms: vec![
            "crc32".into(),
            "md5".into(),
            "sha1".into(),
            "sha256".into(),
            "blake3".into(),
            "crc32c".into(),
        ],
        start: None,
        length: None,
    };

    let report = NativeChecksumEngine
        .checksum_file(&request, &context)
        .expect("checksum report");

    assert_eq!(report.stage, "checksum");
    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    assert!(report.label.contains("crc32=0d4a1185"));
    assert!(
        report
            .label
            .contains("md5=5eb63bbbe01eeed093cb22bb8f5acdc3")
    );
    assert!(
        report
            .label
            .contains("sha1=2aae6c35c94fcfb415dbe95f408b9ce91ee846ed")
    );
    assert!(
        report
            .label
            .contains("sha256=b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9")
    );
    assert!(
        report
            .label
            .contains("blake3=d74981efa70a0c880b8d8c1985d075dbcbf679b99a5f9914e5aaf96b831a9e24")
    );
    assert!(report.label.contains("crc32c=c99465aa"));
    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.effective_threads, 1);
    assert!(!execution.used_parallelism);
}

#[test]
fn large_multi_algorithm_request_uses_parallel_fanout() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("large.bin");
        write_patterned_file(&source, FANOUT_PARALLEL_THRESHOLD as usize + (1 << 20));

        let request = ChecksumRequest {
            source,
            algorithms: vec!["crc32".into(), "md5".into(), "sha1".into()],
            start: None,
            length: None,
        };

        let sequential = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
            )
            .expect("sequential report");
        let parallel = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
            )
            .expect("parallel report");

        assert_eq!(parallel.label, sequential.label);
        let execution = parallel.thread_execution.expect("thread execution");
        assert_eq!(execution.effective_threads, 3);
        assert!(execution.used_parallelism);
    });
}

#[test]
fn parallel_hashing_starts_exactly_at_the_streaming_threshold() {
    assert!(!parallel_hashing_pays_off(0));
    assert!(!parallel_hashing_pays_off(STREAMING_PARALLEL_THRESHOLD - 1));
    assert!(parallel_hashing_pays_off(STREAMING_PARALLEL_THRESHOLD));
    assert!(parallel_hashing_pays_off(u64::MAX));
}

#[test]
fn checksum_report_with_progress_emits_incremental_updates() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("progress.bin");
        write_patterned_file(&source, (FANOUT_PARALLEL_THRESHOLD + (4 << 20)) as usize);

        let request = ChecksumRequest {
            source,
            algorithms: vec!["crc32".into(), "md5".into(), "sha1".into()],
            start: None,
            length: None,
        };

        let context = checksum_context(temp.path(), ThreadBudget::Fixed(1));
        let mut checkpoints = Vec::new();
        let report = NativeChecksumEngine
            .checksum_report_with_progress(&request, &context, "checksum", &mut |progress| {
                checkpoints.push(progress.percent())
            })
            .expect("checksum report");

        assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
        assert!(!checkpoints.is_empty());
        assert!((checkpoints.last().copied().unwrap_or_default() - 100.0).abs() < 0.001);
        assert!(checkpoints.windows(2).all(|window| window[0] <= window[1]));
    });
}

#[test]
fn standalone_crc32_uses_parallel_chunks_on_large_files() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("large-crc32.bin");
        write_patterned_file(
            &source,
            (CRC32_PARALLEL_THRESHOLD + CRC32_PARALLEL_MIN_BYTES_PER_THREAD) as usize,
        );

        let request = ChecksumRequest {
            source,
            algorithms: vec!["crc32".into()],
            start: None,
            length: None,
        };

        let sequential = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
            )
            .expect("sequential report");
        let parallel = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
            )
            .expect("parallel report");

        assert_eq!(parallel.label, sequential.label);
        let execution = parallel.thread_execution.expect("thread execution");
        assert!(execution.effective_threads > 1);
        assert!(execution.used_parallelism);
    });
}

#[test]
fn standalone_blake3_uses_parallel_mode_on_large_files() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("large-blake3.bin");
        write_patterned_file(
            &source,
            (BLAKE3_PARALLEL_THRESHOLD + BLAKE3_PARALLEL_MIN_BYTES_PER_THREAD) as usize,
        );

        let request = ChecksumRequest {
            source,
            algorithms: vec!["blake3".into()],
            start: None,
            length: None,
        };

        let sequential = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
            )
            .expect("sequential report");
        let parallel = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
            )
            .expect("parallel report");

        assert_eq!(parallel.label, sequential.label);
        let execution = parallel.thread_execution.expect("thread execution");
        assert!(execution.effective_threads > 1);
        assert!(execution.used_parallelism);
    });
}

#[test]
fn standalone_crc32c_uses_parallel_mode_on_large_files() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("large-crc32c.bin");
        write_patterned_file(
            &source,
            (CRC32C_PARALLEL_THRESHOLD + CRC32C_PARALLEL_MIN_BYTES_PER_THREAD) as usize,
        );

        let request = ChecksumRequest {
            source,
            algorithms: vec!["crc32c".into()],
            start: None,
            length: None,
        };

        let sequential = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
            )
            .expect("sequential report");
        let parallel = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
            )
            .expect("parallel report");

        assert_eq!(parallel.label, sequential.label);
        let execution = parallel.thread_execution.expect("thread execution");
        assert!(execution.effective_threads > 1);
        assert!(execution.used_parallelism);
    });
}

#[test]
fn standalone_crc16_uses_parallel_mode_on_large_files() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("large-crc16.bin");
        write_patterned_file(
            &source,
            (CRC16_PARALLEL_THRESHOLD + CRC16_PARALLEL_MIN_BYTES_PER_THREAD) as usize,
        );

        let request = ChecksumRequest {
            source,
            algorithms: vec!["crc16".into()],
            start: None,
            length: None,
        };

        let sequential = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
            )
            .expect("sequential report");
        let parallel = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
            )
            .expect("parallel report");

        assert_eq!(parallel.label, sequential.label);
        let execution = parallel.thread_execution.expect("thread execution");
        assert!(execution.effective_threads > 1);
        assert!(execution.used_parallelism);
    });
}

#[test]
fn standalone_adler32_uses_parallel_mode_on_large_files() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("large-adler32.bin");
        write_patterned_file(
            &source,
            (ADLER32_PARALLEL_THRESHOLD + ADLER32_PARALLEL_MIN_BYTES_PER_THREAD) as usize,
        );

        let request = ChecksumRequest {
            source,
            algorithms: vec!["adler32".into()],
            start: None,
            length: None,
        };

        let sequential = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
            )
            .expect("sequential report");
        let parallel = NativeChecksumEngine
            .checksum_file(
                &request,
                &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
            )
            .expect("parallel report");

        assert_eq!(parallel.label, sequential.label);
        let execution = parallel.thread_execution.expect("thread execution");
        assert!(execution.effective_threads > 1);
        assert!(execution.used_parallelism);
    });
}

#[test]
fn standalone_crc32c_range_uses_parallel_mode_on_large_files() {
    within_deadline(|| {
        assert_parallel_range_for_algorithm(
            "crc32c",
            "large-range-crc32c.bin",
            CRC32C_PARALLEL_THRESHOLD,
            CRC32C_PARALLEL_MIN_BYTES_PER_THREAD,
        );
    });
}

#[test]
fn standalone_crc16_range_uses_parallel_mode_on_large_files() {
    within_deadline(|| {
        assert_parallel_range_for_algorithm(
            "crc16",
            "large-range-crc16.bin",
            CRC16_PARALLEL_THRESHOLD,
            CRC16_PARALLEL_MIN_BYTES_PER_THREAD,
        );
    });
}

#[test]
fn standalone_adler32_range_uses_parallel_mode_on_large_files() {
    within_deadline(|| {
        assert_parallel_range_for_algorithm(
            "adler32",
            "large-range-adler32.bin",
            ADLER32_PARALLEL_THRESHOLD,
            ADLER32_PARALLEL_MIN_BYTES_PER_THREAD,
        );
    });
}

#[test]
fn planner_keeps_standalone_algorithms_sequential_below_threshold() {
    let cases: &[(Vec<String>, u64)] = &[
        (vec!["crc32".into()], CRC32_PARALLEL_THRESHOLD - 1),
        (vec!["crc32c".into()], CRC32C_PARALLEL_THRESHOLD - 1),
        (vec!["crc16".into()], CRC16_PARALLEL_THRESHOLD - 1),
        (vec!["adler32".into()], ADLER32_PARALLEL_THRESHOLD - 1),
        (vec!["blake3".into()], BLAKE3_PARALLEL_THRESHOLD - 1),
    ];
    for (values, len) in cases {
        let algorithms = super::resolve_algorithms(values).expect("algorithms");
        let range = ResolvedRange {
            start: 0,
            len: *len,
            file_len: *len,
            explicit: false,
        };
        let plan = plan_checksum(&algorithms, &range);
        assert_eq!(plan.mode, ChecksumMode::Sequential);
    }
}

#[test]
fn planner_pins_mode_and_thread_cap_per_standalone_algorithm() {
    let cases: &[(&str, ChecksumMode, u64, usize)] = &[
        (
            "crc32",
            ChecksumMode::ParallelCrc32,
            CRC32_PARALLEL_THRESHOLD,
            4,
        ),
        (
            "crc32c",
            ChecksumMode::ParallelCrc32c,
            CRC32C_PARALLEL_THRESHOLD,
            4,
        ),
        (
            "crc16",
            ChecksumMode::ParallelCrc16,
            CRC16_PARALLEL_THRESHOLD,
            4,
        ),
        (
            "adler32",
            ChecksumMode::ParallelAdler32,
            ADLER32_PARALLEL_THRESHOLD,
            4,
        ),
        (
            "blake3",
            ChecksumMode::ParallelBlake3,
            BLAKE3_PARALLEL_THRESHOLD,
            8,
        ),
    ];
    for (id, mode, threshold, cap) in cases {
        let algorithms = super::resolve_algorithms(&[(*id).to_owned()]).expect("algorithms");
        for len in [*threshold, 1024 * 1024 * 1024] {
            let range = ResolvedRange {
                start: 0,
                len,
                file_len: len,
                explicit: false,
            };
            let plan = plan_checksum(&algorithms, &range);
            assert_eq!(plan.mode, *mode, "{id} mode at {len}");
            let expected_cap = if len == *threshold {
                parallel_max_threads(len, 16 * 1024 * 1024, *cap)
            } else {
                *cap
            };
            assert_eq!(
                plan.capability,
                ThreadCapability::parallel(Some(expected_cap)),
                "{id} cap at {len}"
            );
        }
    }
}

#[test]
fn checksum_range_respects_requested_slice() {
    let temp = TestDir::new();
    let source = temp.path().join("sample.bin");
    fs::write(&source, b"hello world").expect("fixture");

    let context = checksum_context(temp.path(), ThreadBudget::Fixed(8));
    let request = ChecksumRequest {
        source,
        algorithms: vec!["crc32".into(), "md5".into(), "sha1".into()],
        start: Some(6),
        length: Some(5),
    };

    let report = NativeChecksumEngine
        .checksum_range(&request, &context)
        .expect("checksum report");

    assert_eq!(report.stage, "checksum-range");
    assert!(report.label.contains("range=6..11"));
    assert!(report.label.contains("crc32=3a771143"));
    assert!(
        report
            .label
            .contains("md5=7d793037a0760186574b0282f2f435e7")
    );
    assert!(
        report
            .label
            .contains("sha1=7c211433f02071597741e6ff5a8ea34789abbf43")
    );
}

#[test]
fn checksum_requests_do_not_write_on_disk_cache() {
    let temp = TestDir::new();
    let source = temp.path().join("sample.bin");
    fs::write(&source, b"hello world").expect("fixture");

    let request = ChecksumRequest {
        source,
        algorithms: vec!["crc32".into(), "md5".into()],
        start: None,
        length: None,
    };

    let first = NativeChecksumEngine
        .checksum_file(
            &request,
            &checksum_context(temp.path(), ThreadBudget::Fixed(4)),
        )
        .expect("first report");
    let second_context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
    let second = NativeChecksumEngine
        .checksum_file(&request, &second_context)
        .expect("second report");

    assert!(!first.label.contains("cache=hit"));
    assert!(!first.label.contains("cache=partial"));
    assert!(!second.label.contains("cache=hit"));
    assert!(!second.label.contains("cache=partial"));
    assert!(
        !temp.path().join("op/cache/checksums-v1").exists(),
        "checksum operations should not persist on-disk cache files"
    );
    assert!(second.thread_execution.is_some());
}

#[test]
fn checksum_recomputes_when_source_changes() {
    let temp = TestDir::new();
    let source = temp.path().join("sample.bin");
    fs::write(&source, b"hello world").expect("fixture");

    let request = ChecksumRequest {
        source: source.clone(),
        algorithms: vec!["crc32".into()],
        start: None,
        length: None,
    };

    let first = NativeChecksumEngine
        .checksum_file(
            &request,
            &checksum_context(temp.path(), ThreadBudget::Fixed(2)),
        )
        .expect("first report");

    fs::write(&source, b"hello world!").expect("updated fixture");

    let second = NativeChecksumEngine
        .checksum_file(
            &request,
            &checksum_context(temp.path(), ThreadBudget::Fixed(2)),
        )
        .expect("second report");

    assert_ne!(first.label, second.label);
    assert!(!second.label.contains("cache=hit"));
    assert!(!second.label.contains("cache=partial"));
}

#[test]
fn checksum_range_rejects_out_of_bounds_requests() {
    let temp = TestDir::new();
    let source = temp.path().join("sample.bin");
    fs::write(&source, b"hello").expect("fixture");

    let request = ChecksumRequest {
        source,
        algorithms: vec!["sha1".into()],
        start: Some(6),
        length: Some(1),
    };

    let error = NativeChecksumEngine
        .checksum_range(
            &request,
            &checksum_context(temp.path(), ThreadBudget::Fixed(1)),
        )
        .expect_err("range should fail");

    assert!(
        error
            .to_string()
            .contains("checksum range start 6 is past the end")
    );
}

fn assert_crc32_combine_matches_sequential(data: &[u8], split_hints: &[u16]) {
    let boundaries = chunk_boundaries(data.len(), split_hints);
    let mut partials = Vec::with_capacity(boundaries.len().saturating_sub(1));
    for window in boundaries.windows(2) {
        let start = window[0];
        let end = window[1];
        let chunk = &data[start..end];
        let mut hasher = Crc32Hasher::new();
        hasher.update(chunk);
        partials.push(Ok(hasher));
    }

    let combined = combine_crc32_partials(partials).expect("combine");
    let sequential = crc32fast::hash(data);
    assert_eq!(combined.finalize(), sequential);
}

#[test]
fn combine_crc32_partials_empty_data() {
    assert_crc32_combine_matches_sequential(&[], &[]);
}

#[test]
fn combine_crc32_partials_single_byte() {
    assert_crc32_combine_matches_sequential(&[0x42], &[]);
}

#[test]
fn combine_crc32_partials_unaligned_splits() {
    let data: Vec<u8> = (0..10_007u32).map(|index| (index % 251) as u8).collect();
    assert_crc32_combine_matches_sequential(&data, &[7, 1_000, 5_003, 9_999]);
}

#[test]
fn combine_crc32_partials_large_buffer() {
    let data: Vec<u8> = (0..(300 * 1024_u32))
        .map(|index| (index % 251) as u8)
        .collect();
    assert_crc32_combine_matches_sequential(&data, &[1, 4_096, 65_535, 30_000, 50_000]);
}

#[test]
fn combine_crc32_partials_empty_vec_returns_fresh_hasher() {
    let combined = combine_crc32_partials(Vec::new()).expect("combine");
    assert_eq!(combined.finalize(), Crc32Hasher::new().finalize());
}

proptest! {
    #[test]
    fn crc32_chunk_combine_matches_sequential(
        data in random_bytes(512 * 1024),
        split_hints in proptest::collection::vec(any::<u16>(), 0..32),
    ) {
        let boundaries = chunk_boundaries(data.len(), &split_hints);
        let mut partials = Vec::with_capacity(boundaries.len().saturating_sub(1));
        for window in boundaries.windows(2) {
            let start = window[0];
            let end = window[1];
            let chunk = &data[start..end];
            let mut hasher = Crc32Hasher::new();
            hasher.update(chunk);
            partials.push(Ok(hasher));
        }

        let combined = combine_crc32_partials(partials).expect("combine");
        let sequential = crc32fast::hash(&data);
        prop_assert_eq!(combined.finalize(), sequential);
    }
}

#[test]
fn crc16_arc_combine_matches_known_concatenation() {
    within_deadline(|| {
        let first = b"hello ";
        let second = b"world";

        let mut state1 = Crc16State::<ARC>::new();
        state1.update(first);
        let crc1 = state1.get();

        let mut state2 = Crc16State::<ARC>::new();
        state2.update(second);
        let crc2 = state2.get();

        let combined = crc16_arc_combine(crc1, crc2, second.len());

        let mut sequential_state = Crc16State::<ARC>::new();
        sequential_state.update(b"hello world");
        assert_eq!(combined, sequential_state.get());
    });
}

#[test]
fn crc16_arc_combine_of_every_split_reaches_the_arc_check_value() {
    within_deadline(|| {
        // CRC-16/ARC of "123456789" is 0xBB3D.
        let message = b"123456789";
        for split in 1..message.len() {
            let (first, second) = message.split_at(split);
            let mut state1 = Crc16State::<ARC>::new();
            state1.update(first);
            let mut state2 = Crc16State::<ARC>::new();
            state2.update(second);
            assert_eq!(
                crc16_arc_combine(state1.get(), state2.get(), second.len()),
                0xBB3D,
                "split at {split}"
            );
        }
    });
}

#[test]
fn crc16_arc_combine_len2_zero_returns_crc1_unchanged() {
    within_deadline(|| {
        assert_eq!(crc16_arc_combine(0x1234, 0x5678, 0), 0x1234);
    });
}

#[test]
fn adler32_combine_matches_known_concatenation() {
    let first = b"hello ";
    let second = b"world";

    let adler1 = adler32_checksum(first);
    let adler2 = adler32_checksum(second);
    let combined = adler32_combine(adler1, adler2, second.len());

    assert_eq!(combined, adler32_checksum(b"hello world"));
}

#[test]
fn adler32_combine_of_every_split_reaches_the_known_checksum() {
    // Adler-32 of "Wikipedia" is 0x11E60398.
    let message = b"Wikipedia";
    for split in 1..message.len() {
        let (first, second) = message.split_at(split);
        assert_eq!(
            adler32_combine(
                adler32_checksum(first),
                adler32_checksum(second),
                second.len()
            ),
            0x11E6_0398,
            "split at {split}"
        );
    }
}

#[cfg(target_pointer_width = "64")]
#[test]
fn adler32_combine_reduces_a_maximal_length_without_overflow() {
    // Adler-32 of "ab" is 0x012600c4 and of "cd" is 0x012c00c8; the length
    // only enters the high half, as (2^64 - 1) mod 65521 times (a1 - 1).
    assert_eq!(
        adler32_combine(0x0126_00c4, 0x012c_00c8, usize::MAX),
        0xac5c_018b
    );
}

#[test]
fn adler32_combine_len2_zero_returns_adler1_unchanged() {
    assert_eq!(adler32_combine(0xdead_beef, 0x1234_5678, 0), 0xdead_beef);
}

#[test]
fn gf2_matrix_square_u16_of_zero_matrix_is_zero() {
    within_deadline(|| {
        let zero = [0u16; CRC16_GF2_DIM];
        let mut squared = [1u16; CRC16_GF2_DIM];
        gf2_matrix_square_u16(&mut squared, &zero);
        assert_eq!(squared, [0u16; CRC16_GF2_DIM]);
    });
}

#[test]
fn gf2_matrix_times_u16_of_zero_vector_is_zero() {
    within_deadline(|| {
        let mat = [0xffffu16; CRC16_GF2_DIM];
        assert_eq!(gf2_matrix_times_u16(&mat, 0), 0);
    });
}

#[test]
fn gf2_matrix_times_u16_xors_the_rows_selected_by_set_bits() {
    within_deadline(|| {
        let mut mat = [0u16; CRC16_GF2_DIM];
        for (index, row) in mat.iter_mut().enumerate() {
            *row = 0x0101 << (index % 8);
        }
        // Bits 0, 2 and 15 select rows 0, 2 and 15.
        assert_eq!(
            gf2_matrix_times_u16(&mat, 0b1000_0000_0000_0101),
            0x0101 ^ 0x0404 ^ 0x8080
        );
        assert_eq!(gf2_matrix_times_u16(&mat, 0x0002), 0x0202);
    });
}

#[test]
fn partition_algorithms_preserves_all_algorithms_without_duplication() {
    let algorithms = [
        Algorithm::Crc32,
        Algorithm::Md5,
        Algorithm::Sha1,
        Algorithm::Sha256,
        Algorithm::Blake3,
    ];
    let groups = partition_algorithms(&algorithms, 3);
    let mut flattened = groups.into_iter().flatten().collect::<Vec<_>>();
    flattened.sort();
    let mut expected = algorithms.to_vec();
    expected.sort();
    assert_eq!(flattened, expected);
}

#[test]
fn partition_algorithms_filters_empty_groups() {
    let algorithms = [Algorithm::Crc32, Algorithm::Md5];
    let groups = partition_algorithms(&algorithms, 5);
    assert_eq!(groups.len(), algorithms.len());
    assert!(groups.iter().all(|group| group.len() == 1));
}

#[test]
fn partition_algorithms_single_worker_yields_one_group() {
    let algorithms = [Algorithm::Crc32, Algorithm::Md5, Algorithm::Sha1];
    let groups = partition_algorithms(&algorithms, 1);
    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0], algorithms.to_vec());
}

#[test]
fn partition_algorithms_round_robin_distribution() {
    let algorithms = [
        Algorithm::Crc32,
        Algorithm::Md5,
        Algorithm::Sha1,
        Algorithm::Sha256,
        Algorithm::Blake3,
    ];
    let groups = partition_algorithms(&algorithms, 2);
    assert_eq!(groups.len(), 2);
    assert_eq!(
        groups[0],
        vec![Algorithm::Crc32, Algorithm::Sha1, Algorithm::Blake3]
    );
    assert_eq!(groups[1], vec![Algorithm::Md5, Algorithm::Sha256]);
}

fn assert_single_algorithm_matches_at_size(algorithm: &str, file_name: &str, size: usize) {
    let temp = TestDir::new();
    let source = temp.path().join(file_name);
    write_patterned_file(&source, size);

    let request = ChecksumRequest {
        source,
        algorithms: vec![algorithm.into()],
        start: None,
        length: None,
    };

    let sequential = NativeChecksumEngine
        .checksum_file(
            &request,
            &checksum_context(&temp.path().join("seq"), ThreadBudget::Fixed(1)),
        )
        .expect("sequential report");
    let parallel = NativeChecksumEngine
        .checksum_file(
            &request,
            &checksum_context(&temp.path().join("par"), ThreadBudget::Fixed(8)),
        )
        .expect("parallel report");

    assert_eq!(parallel.label, sequential.label);
}

#[test]
fn chunked_checksum_matches_sequential_at_small_and_unaligned_sizes() {
    within_deadline(|| {
        let sizes = [0usize, 1, 1_000_003];
        for algorithm in ["crc32", "crc32c", "crc16", "adler32"] {
            for (index, size) in sizes.iter().enumerate() {
                let file_name = format!("small-{algorithm}-{index}.bin");
                assert_single_algorithm_matches_at_size(algorithm, &file_name, *size);
            }
        }
    });
}

#[test]
fn streaming_checksum_new_parallel_low_thread_counts_match_sync() {
    let algorithms = vec!["crc32".into(), "md5".into(), "sha1".into()];
    let expected = BTreeMap::from([
        ("crc32".to_string(), "0d4a1185".to_string()),
        (
            "md5".to_string(),
            "5eb63bbbe01eeed093cb22bb8f5acdc3".to_string(),
        ),
        (
            "sha1".to_string(),
            "2aae6c35c94fcfb415dbe95f408b9ce91ee846ed".to_string(),
        ),
    ]);

    for max_threads in [0usize, 1usize] {
        let mut checksum = StreamingChecksum::new_parallel(&algorithms, max_threads)
            .expect("parallel checksum")
            .expect("algorithms");
        checksum.update(b"hello ").expect("update");
        checksum
            .update_owned(b"world".to_vec())
            .expect("owned update");
        assert_eq!(checksum.finalize().expect("finalize"), expected);
    }
}

#[test]
fn streaming_checksum_new_recycling_returns_every_buffer_once() {
    use std::sync::{Arc, Mutex};
    for algorithms in [
        vec!["sha1".to_string()],
        vec!["crc32".into(), "sha1".into()],
    ] {
        for max_threads in [1usize, 2, 4] {
            let returned = Arc::new(Mutex::new(Vec::new()));
            let sink = returned.clone();
            let mut checksum = StreamingChecksum::new_recycling(
                &algorithms,
                max_threads,
                Arc::new(move |buffer| sink.lock().expect("sink").push(buffer)),
            )
            .expect("recycling checksum")
            .expect("algorithms");
            for chunk in [b"hello ".to_vec(), b"world".to_vec()] {
                checksum.update_owned(chunk).expect("owned update");
            }
            let (values, timing) = checksum.finalize_timed().expect("finalize");
            assert_eq!(values["sha1"], "2aae6c35c94fcfb415dbe95f408b9ce91ee846ed");
            assert_eq!(timing.threaded, max_threads > 1);
            assert_eq!(
                *returned.lock().expect("returned"),
                [b"hello ".to_vec(), b"world".to_vec()],
                "algorithms={algorithms:?} max_threads={max_threads}"
            );
        }
    }
    let none = StreamingChecksum::new_recycling(&[], 4, Arc::new(drop)).expect("no algorithms");
    assert!(none.is_none());
}

#[test]
fn finalize_timed_reports_default_timing_for_sync_path() {
    let algorithms = vec!["crc32".into()];
    let mut checksum = StreamingChecksum::new(&algorithms)
        .expect("sync checksum")
        .expect("algorithms");
    checksum.update(b"hello world").expect("update");
    let (_, timing) = checksum.finalize_timed().expect("finalize");
    assert_eq!(timing, StreamingChecksumTiming::default());
    assert!(!timing.threaded);
    assert_eq!(timing.workers, 0);
    assert_eq!(timing.hash_busy_ns, 0);
}

#[test]
fn finalize_timed_reports_threaded_for_parallel_path() {
    let algorithms = vec!["crc32".into(), "md5".into()];
    let mut checksum = StreamingChecksum::new_parallel(&algorithms, 2)
        .expect("parallel checksum")
        .expect("algorithms");
    let chunk = vec![0xabu8; 1 << 16];
    for _ in 0..8 {
        checksum.update(&chunk).expect("update");
    }
    let (_, timing) = checksum.finalize_timed().expect("finalize");
    assert!(timing.threaded);
    assert!(timing.workers > 0);
}

#[test]
fn checksum_reader_values_with_progress_reports_total_and_digests() {
    let temp = TestDir::new();
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(2));
    let algorithms = vec!["crc32".into(), "adler32".into()];
    let data = b"hello world".to_vec();
    let mut reader = Cursor::new(data.clone());

    let mut progress_events = Vec::new();
    let values =
        checksum_reader_values_with_progress(&mut reader, &algorithms, &context, &mut |progress| {
            progress_events.push(progress)
        })
        .expect("checksum reader values");

    assert_eq!(progress_events.len(), 1);
    let progress = progress_events[0];
    assert_eq!(progress.processed_bytes, data.len() as u64);
    assert_eq!(progress.total_bytes, data.len() as u64);

    assert_eq!(
        values.values.get("crc32").expect("crc32 present"),
        &format!("{:08x}", crc32fast::hash(&data))
    );
    assert_eq!(
        values.values.get("adler32").expect("adler32 present"),
        &format!("{:08x}", adler32_checksum(&data))
    );
}

// --- execution.rs: parallel and streaming checksum paths ---------------------

/// A range that deliberately claims more bytes than the file holds, so the
/// streaming readers run past EOF and take their short-source branch.
fn oversized_range(file_len: u64) -> ResolvedRange {
    ResolvedRange {
        start: 0,
        len: file_len.saturating_add(4096),
        file_len,
        explicit: true,
    }
}

fn whole_file_range(file_len: u64) -> ResolvedRange {
    ResolvedRange {
        start: 0,
        len: file_len,
        file_len,
        explicit: false,
    }
}

fn short_fixture(temp: &TestDir, name: &str) -> (PathBuf, u64) {
    let path = temp.path().join(name);
    fs::write(&path, b"0123456789abcdef").expect("fixture");
    (path, 16)
}

fn assert_unexpected_eof(error: &rom_weaver_core::RomWeaverError) {
    let rom_weaver_core::RomWeaverError::Io(io_error) = error else {
        panic!("expected an io error, got {error}");
    };
    assert_eq!(io_error.kind(), std::io::ErrorKind::UnexpectedEof);
}

#[test]
fn sequential_stream_fails_when_the_source_ends_before_the_range() {
    let temp = TestDir::new();
    let (source, file_len) = short_fixture(&temp, "short.bin");
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(1));
    let execution = context.plan_threads(ThreadCapability::single_threaded());
    let range = oversized_range(file_len);
    let mut noop = |_: ChecksumProgress| {};
    let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);

    let error = compute_sequential_stream(
        &source,
        &range,
        &[Algorithm::Crc32],
        &execution,
        context.cancel(),
        &mut progress,
    )
    .expect_err("a range past EOF must fail");
    assert_unexpected_eof(&error);
}

#[test]
fn sequential_stream_and_mapped_agree_on_a_partial_range() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("range.bin");
        write_patterned_file(&source, 300 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(1));
        let execution = context.plan_threads(ThreadCapability::single_threaded());
        let range = ResolvedRange {
            start: 1024,
            len: 200 * 1024,
            file_len: bytes.len() as u64,
            explicit: true,
        };
        let slice = &bytes[1024..1024 + 200 * 1024];
        let algorithms = [Algorithm::Crc32, Algorithm::Md5];

        let mut noop = |_: ChecksumProgress| {};
        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        let streamed = compute_sequential_stream(
            &source,
            &range,
            &algorithms,
            &execution,
            context.cancel(),
            &mut progress,
        )
        .expect("streamed sequential");

        let mapped = MappedRange {
            bytes: slice.to_vec(),
        };
        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        let from_map = compute_sequential(
            Some(&mapped),
            &source,
            &range,
            &algorithms,
            &execution,
            context.cancel(),
            &mut progress,
        )
        .expect("mapped sequential");

        assert_eq!(streamed, from_map);
        assert_eq!(
            streamed.get("crc32").expect("crc32"),
            &format!("{:08x}", crc32fast::hash(slice))
        );
    });
}

#[test]
fn parallel_fanout_agrees_across_mapped_and_streamed_sources() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("fanout.bin");
        write_patterned_file(&source, 768 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
        let (execution, pool) = context
            .build_pool(ThreadCapability::parallel(None))
            .expect("pool");
        let algorithms = [Algorithm::Crc32, Algorithm::Md5, Algorithm::Sha1];
        let range = whole_file_range(bytes.len() as u64);

        let streamed_bytes = AtomicU64::new(0);
        let mut on_stream = |progress: ChecksumProgress| {
            streamed_bytes.store(progress.processed_bytes, Ordering::SeqCst);
        };
        let mut progress = ChecksumProgressTracker::new(range.len, &mut on_stream);
        let streamed = compute_parallel_fanout(
            ChecksumSourceRef {
                mapped: None,
                source: &source,
                range: &range,
            },
            &algorithms,
            &pool,
            &execution,
            context.cancel(),
            &mut progress,
        )
        .expect("streamed fanout");

        let mapped = MappedRange {
            bytes: bytes.clone(),
        };
        let mut noop = |_: ChecksumProgress| {};
        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        let from_map = compute_parallel_fanout(
            ChecksumSourceRef {
                mapped: Some(&mapped),
                source: &source,
                range: &range,
            },
            &algorithms,
            &pool,
            &execution,
            context.cancel(),
            &mut progress,
        )
        .expect("mapped fanout");

        assert_eq!(streamed, from_map);
        assert_eq!(streamed.len(), algorithms.len());
        assert_eq!(streamed_bytes.load(Ordering::SeqCst), range.len);
        assert_eq!(
            streamed.get("crc32").expect("crc32"),
            &format!("{:08x}", crc32fast::hash(&bytes))
        );
    });
}

#[test]
fn parallel_fanout_stream_fails_when_the_source_ends_before_the_range() {
    let temp = TestDir::new();
    let (source, file_len) = short_fixture(&temp, "short-fanout.bin");
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
    let (execution, pool) = context
        .build_pool(ThreadCapability::parallel(None))
        .expect("pool");
    let range = oversized_range(file_len);
    let mut noop = |_: ChecksumProgress| {};
    let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);

    let error = compute_parallel_fanout(
        ChecksumSourceRef {
            mapped: None,
            source: &source,
            range: &range,
        },
        &[Algorithm::Crc32, Algorithm::Md5],
        &pool,
        &execution,
        context.cancel(),
        &mut progress,
    )
    .expect_err("a range past EOF must fail");
    assert_unexpected_eof(&error);
}

#[test]
fn parallel_blake3_agrees_across_mapped_and_streamed_sources() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("blake3.bin");
        write_patterned_file(&source, 512 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
        let (execution, pool) = context
            .build_pool(ThreadCapability::parallel(None))
            .expect("pool");
        let range = whole_file_range(bytes.len() as u64);
        let mut noop = |_: ChecksumProgress| {};

        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        let streamed = compute_parallel_blake3(
            None,
            &source,
            &range,
            &pool,
            &execution,
            context.cancel(),
            &mut progress,
        )
        .expect("streamed blake3");

        let mapped = MappedRange {
            bytes: bytes.clone(),
        };
        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        let from_map = compute_parallel_blake3(
            Some(&mapped),
            &source,
            &range,
            &pool,
            &execution,
            context.cancel(),
            &mut progress,
        )
        .expect("mapped blake3");

        assert_eq!(streamed, from_map);
        assert_eq!(
            streamed.get("blake3").expect("blake3"),
            &blake3::hash(&bytes).to_hex().to_string()
        );
    });
}

#[test]
fn parallel_blake3_fails_when_the_source_ends_before_the_range() {
    let temp = TestDir::new();
    let (source, file_len) = short_fixture(&temp, "short-blake3.bin");
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
    let (execution, pool) = context
        .build_pool(ThreadCapability::parallel(None))
        .expect("pool");
    let range = oversized_range(file_len);
    let mut noop = |_: ChecksumProgress| {};
    let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);

    let error = compute_parallel_blake3(
        None,
        &source,
        &range,
        &pool,
        &execution,
        context.cancel(),
        &mut progress,
    )
    .expect_err("a range past EOF must fail");
    assert_unexpected_eof(&error);
}

#[test]
fn parallel_chunked_checksums_agree_across_mapped_and_streamed_sources() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("chunked.bin");
        write_patterned_file(&source, 640 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
        let (execution, pool) = context
            .build_pool(ThreadCapability::parallel(None))
            .expect("pool");
        let range = whole_file_range(bytes.len() as u64);
        let mapped = MappedRange {
            bytes: bytes.clone(),
        };

        let mut crc16_state = Crc16State::<ARC>::new();
        crc16_state.update(&bytes);
        let expected = [
            ("crc32", format!("{:08x}", crc32fast::hash(&bytes))),
            ("crc32c", format!("{:08x}", crc32c_append(0, &bytes))),
            ("crc16", format!("{:04x}", crc16_state.get())),
            ("adler32", format!("{:08x}", adler32_checksum(&bytes))),
        ];

        type ChunkedFn = fn(
            Option<&MappedRange>,
            &Path,
            &ResolvedRange,
            &rom_weaver_core::SharedThreadPool,
            &rom_weaver_core::ThreadExecution,
            &CancellationToken,
            &mut ChecksumProgressTracker<'_>,
        ) -> rom_weaver_core::Result<BTreeMap<String, String>>;
        let computers: [ChunkedFn; 4] = [
            compute_parallel_crc32,
            compute_parallel_crc32c,
            compute_parallel_crc16,
            compute_parallel_adler32,
        ];

        let mut noop = |_: ChecksumProgress| {};
        for (compute, (name, value)) in computers.into_iter().zip(expected) {
            let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
            let streamed = compute(
                None,
                &source,
                &range,
                &pool,
                &execution,
                context.cancel(),
                &mut progress,
            )
            .unwrap_or_else(|error| panic!("streamed {name}: {error}"));

            let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
            let from_map = compute(
                Some(&mapped),
                &source,
                &range,
                &pool,
                &execution,
                context.cancel(),
                &mut progress,
            )
            .unwrap_or_else(|error| panic!("mapped {name}: {error}"));

            assert_eq!(streamed, from_map, "{name} mapped/streamed disagreement");
            assert_eq!(streamed.get(name), Some(&value), "{name}");
        }
    });
}

#[test]
fn parallel_chunked_stream_fails_when_the_source_ends_before_the_range() {
    let temp = TestDir::new();
    let (source, file_len) = short_fixture(&temp, "short-chunked.bin");
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
    let (execution, pool) = context
        .build_pool(ThreadCapability::parallel(None))
        .expect("pool");
    let range = oversized_range(file_len);
    let mut noop = |_: ChecksumProgress| {};
    let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);

    let error = compute_parallel_crc32(
        None,
        &source,
        &range,
        &pool,
        &execution,
        context.cancel(),
        &mut progress,
    )
    .expect_err("a range past EOF must fail");
    assert_unexpected_eof(&error);
}

#[test]
fn collect_parallel_partials_agree_between_mapped_and_streamed_readers() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("partials.bin");
        write_patterned_file(&source, 400 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(3));
        let (_, pool) = context
            .build_pool(ThreadCapability::parallel(None))
            .expect("pool");
        let range = whole_file_range(bytes.len() as u64);
        let chunk_size = crc32_parallel_chunk_size(range.len, 3);
        let compute = |chunk: &[u8]| (crc32c_append(0, chunk), chunk.len());

        let mapped_bytes = AtomicU64::new(0);
        let mut on_mapped = |progress: ChecksumProgress| {
            mapped_bytes.store(progress.processed_bytes, Ordering::SeqCst);
        };
        let mut progress = ChecksumProgressTracker::new(range.len, &mut on_mapped);
        let mapped = collect_parallel_partials_mapped(
            &bytes,
            chunk_size,
            &pool,
            context.cancel(),
            &mut progress,
            compute,
        )
        .expect("mapped partials");

        let mut noop = |_: ChecksumProgress| {};
        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        let streamed = collect_parallel_partials_stream(
            &source,
            &range,
            3,
            &pool,
            context.cancel(),
            &mut progress,
            compute,
        )
        .expect("streamed partials");

        assert_eq!(mapped.len(), streamed.len());
        assert_eq!(mapped_bytes.load(Ordering::SeqCst), range.len);
        assert_eq!(
            combine_crc32c_partials(mapped).expect("combine mapped"),
            combine_crc32c_partials(streamed).expect("combine streamed")
        );
    });
}

#[test]
fn parallel_partial_collection_is_cancelled_before_any_read() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("cancelled.bin");
        write_patterned_file(&source, 128 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let range = whole_file_range(bytes.len() as u64);
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(2));
        let (_, pool) = context
            .build_pool(ThreadCapability::parallel(None))
            .expect("pool");
        let cancel = CancellationToken::new();
        cancel.cancel();
        let mut noop = |_: ChecksumProgress| {};

        let count_bytes = |chunk: &[u8]| chunk.len();
        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        assert!(matches!(
            collect_parallel_partials_mapped(
                &bytes,
                4096,
                &pool,
                &cancel,
                &mut progress,
                count_bytes
            ),
            Err(rom_weaver_core::RomWeaverError::Cancelled)
        ));

        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);
        assert!(matches!(
            collect_parallel_partials_stream(
                &source,
                &range,
                2,
                &pool,
                &cancel,
                &mut progress,
                count_bytes
            ),
            Err(rom_weaver_core::RomWeaverError::Cancelled)
        ));
    });
}

#[test]
fn empty_partial_lists_combine_to_each_algorithm_identity() {
    within_deadline(|| {
        // An empty partial list means an empty range, so each combine must return
        // the algorithm's identity value rather than a sum over nothing.
        assert_eq!(combine_crc32c_partials(Vec::new()).expect("crc32c"), 0);
        assert_eq!(combine_crc16_partials(Vec::new()).expect("crc16"), 0);
        assert_eq!(combine_adler32_partials(Vec::new()).expect("adler32"), 1);
        assert_eq!(
            combine_adler32_partials(Vec::new()).expect("adler32"),
            adler32_checksum(b"")
        );
    });
}

#[test]
fn map_range_declines_ranges_it_cannot_serve() {
    let temp = TestDir::new();
    let source = temp.path().join("map.bin");
    fs::write(&source, b"0123456789abcdef").expect("fixture");

    assert!(
        map_range(
            &source,
            &ResolvedRange {
                start: 0,
                len: 0,
                file_len: 16,
                explicit: true,
            }
        )
        .is_none(),
        "an empty range has nothing to map"
    );
    assert!(
        map_range(
            &source,
            &ResolvedRange {
                start: 0,
                len: 16,
                file_len: 0,
                explicit: false,
            }
        )
        .is_none(),
        "an empty file has nothing to map"
    );
    // Over the eager threshold the range streams instead, so progress can be
    // reported while it is read.
    assert!(
        map_range(
            &source,
            &ResolvedRange {
                start: 0,
                len: MAX_EAGER_MAP_RANGE_BYTES + 1,
                file_len: MAX_EAGER_MAP_RANGE_BYTES + 1,
                explicit: false,
            }
        )
        .is_none(),
        "a range over the eager threshold must stream"
    );
    // A range the file cannot satisfy fails the eager read and falls back.
    assert!(
        map_range(&source, &oversized_range(16)).is_none(),
        "a short source cannot be mapped"
    );
    let mapped = map_range(&source, &whole_file_range(16)).expect("mapped");
    assert_eq!(mapped.bytes(), b"0123456789abcdef");
}

#[test]
fn map_range_returns_none_for_a_missing_source() {
    let temp = TestDir::new();
    let missing = temp.path().join("absent.bin");
    assert!(map_range(&missing, &whole_file_range(16)).is_none());
}

#[test]
fn map_range_serves_exactly_the_eager_limit_and_streams_beyond_it() {
    let temp = TestDir::new();
    let source = temp.path().join("eager-limit.bin");
    File::create(&source)
        .expect("fixture")
        .set_len(MAX_EAGER_MAP_RANGE_BYTES + 1)
        .expect("sparse fixture");

    let at_limit = map_range(&source, &whole_file_range(MAX_EAGER_MAP_RANGE_BYTES))
        .expect("a range at the limit is mapped");
    assert_eq!(at_limit.bytes().len() as u64, 32 * 1024 * 1024);
    assert!(
        map_range(&source, &whole_file_range(MAX_EAGER_MAP_RANGE_BYTES + 1)).is_none(),
        "one byte past the limit must stream"
    );
}

#[test]
fn tuned_chunk_size_divides_the_range_across_workers_and_clamps() {
    const MIB: u64 = 1024 * 1024;
    let cases: &[(u64, usize, usize)] = &[
        // 64 MiB / (4 workers * 8 chunks) = 2 MiB.
        (64 * MIB, 4, 2 * 1024 * 1024),
        (8 * MIB, 1, 1024 * 1024),
        (0, 0, 256 * 1024),
        (1024 * 1024, 4, 256 * 1024),
        (1 << 40, 1, 4 * 1024 * 1024),
    ];
    for &(range_len, workers, expected) in cases {
        assert_eq!(
            tuned_chunk_size(range_len, workers),
            expected,
            "{range_len} bytes over {workers} workers"
        );
    }
}

#[test]
fn crc32_parallel_chunk_size_splits_evenly_and_caps_at_four_mib() {
    assert_eq!(crc32_parallel_chunk_size(10, 3), 4);
    assert_eq!(crc32_parallel_chunk_size(0, 4), 1);
    assert_eq!(crc32_parallel_chunk_size(1 << 40, 4), 4 * 1024 * 1024);
}

#[test]
fn planner_fans_out_multiple_algorithms_from_exactly_eight_mib() {
    let algorithms =
        super::resolve_algorithms(&["crc32".into(), "md5".into()]).expect("algorithms");
    let plan_for = |len: u64| plan_checksum(&algorithms, &whole_file_range(len));
    assert_eq!(plan_for(8 * 1024 * 1024 - 1).mode, ChecksumMode::Sequential);
    assert_eq!(plan_for(8 * 1024 * 1024).mode, ChecksumMode::ParallelFanout);
}

#[test]
fn parallel_blake3_streams_a_range_that_is_not_a_chunk_multiple() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("blake3-tail.bin");
        // One minimum chunk plus a 100-byte tail.
        write_patterned_file(&source, 256 * 1024 + 100);
        let bytes = fs::read(&source).expect("read fixture");
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
        let (execution, pool) = context
            .build_pool(ThreadCapability::parallel(None))
            .expect("pool");
        let range = whole_file_range(bytes.len() as u64);
        let mut noop = |_: ChecksumProgress| {};
        let mut progress = ChecksumProgressTracker::new(range.len, &mut noop);

        let streamed = compute_parallel_blake3(
            None,
            &source,
            &range,
            &pool,
            &execution,
            context.cancel(),
            &mut progress,
        )
        .expect("streamed blake3");

        assert_eq!(
            streamed.get("blake3").expect("blake3"),
            &blake3::hash(&bytes).to_hex().to_string()
        );
    });
}

/// Runs the streaming collector over a patterned file and returns each partial's
/// length with the processed-byte count of every progress report.
fn collect_stream_partial_lengths(len: u64, workers: usize) -> (Vec<usize>, Vec<u64>) {
    let temp = TestDir::new();
    let source = temp.path().join("stream-partials.bin");
    File::create(&source)
        .expect("fixture")
        .set_len(len)
        .expect("sparse fixture");
    let root = temp.path().to_path_buf();
    within_deadline(move || {
        let context = checksum_context(&root, ThreadBudget::Fixed(workers));
        let (_, pool) = context
            .build_pool(ThreadCapability::parallel(None))
            .expect("pool");
        let range = whole_file_range(len);
        let mut reports = Vec::new();
        let mut record = |progress: ChecksumProgress| reports.push(progress.processed_bytes);
        let mut tracker = ChecksumProgressTracker::new(len, &mut record);
        let partials = collect_parallel_partials_stream(
            &source,
            &range,
            workers,
            &pool,
            context.cancel(),
            &mut tracker,
            |chunk: &[u8]| chunk.len(),
        )
        .expect("streamed partials");
        let lengths = partials
            .into_iter()
            .map(|partial| partial.expect("partial"))
            .collect::<Vec<_>>();
        (lengths, reports)
    })
}

#[test]
fn stream_partials_split_the_range_into_one_chunk_per_worker() {
    let (lengths, reports) = collect_stream_partial_lengths(1000, 3);
    assert_eq!(lengths, [334, 334, 332]);
    assert_eq!(reports, [1000]);
}

#[test]
fn stream_partials_stop_reading_once_the_range_is_consumed() {
    // Two 1-byte chunks for three workers: the batch never fills.
    let (lengths, reports) = collect_stream_partial_lengths(2, 3);
    assert_eq!(lengths, [1, 1]);
    assert_eq!(reports, [2]);
}

#[test]
fn stream_partials_report_progress_once_per_batch_of_worker_count_chunks() {
    // One worker and a range just over the 4 MiB chunk cap gives two batches.
    let (lengths, reports) = collect_stream_partial_lengths(4 * 1024 * 1024 + 10, 1);
    assert_eq!(lengths, [4 * 1024 * 1024, 10]);
    assert_eq!(reports, [4 * 1024 * 1024, 4 * 1024 * 1024 + 10]);
}

// --- planning.rs: plan selection and dispatch --------------------------------

use crate::trace_capture::TraceCapture;

#[test]
fn execute_plan_dispatches_every_mode_to_a_matching_digest() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("dispatch.bin");
        write_patterned_file(&source, 512 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let range = whole_file_range(bytes.len() as u64);
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));

        let mut crc16_state = Crc16State::<ARC>::new();
        crc16_state.update(&bytes);
        let cases: Vec<(ChecksumMode, Vec<Algorithm>, &str, String)> = vec![
            // `Sequential` reaches the pooled match only when a caller hands
            // `execute_plan` a parallel capability with a sequential mode; the
            // planner itself never pairs the two.
            (
                ChecksumMode::Sequential,
                vec![Algorithm::Crc32],
                "crc32",
                format!("{:08x}", crc32fast::hash(&bytes)),
            ),
            (
                ChecksumMode::ParallelFanout,
                vec![Algorithm::Crc32, Algorithm::Md5],
                "crc32",
                format!("{:08x}", crc32fast::hash(&bytes)),
            ),
            (
                ChecksumMode::ParallelCrc32,
                vec![Algorithm::Crc32],
                "crc32",
                format!("{:08x}", crc32fast::hash(&bytes)),
            ),
            (
                ChecksumMode::ParallelCrc32c,
                vec![Algorithm::Crc32c],
                "crc32c",
                format!("{:08x}", crc32c_append(0, &bytes)),
            ),
            (
                ChecksumMode::ParallelCrc16,
                vec![Algorithm::Crc16],
                "crc16",
                format!("{:04x}", crc16_state.get()),
            ),
            (
                ChecksumMode::ParallelAdler32,
                vec![Algorithm::Adler32],
                "adler32",
                format!("{:08x}", adler32_checksum(&bytes)),
            ),
            (
                ChecksumMode::ParallelBlake3,
                vec![Algorithm::Blake3],
                "blake3",
                blake3::hash(&bytes).to_hex().to_string(),
            ),
        ];

        for (mode, algorithms, name, expected) in cases {
            let plan = ChecksumPlan::parallel(mode, 4);
            let mut noop = |_: ChecksumProgress| {};
            let (execution, values) =
                execute_plan(&source, &range, &algorithms, &context, &plan, &mut noop)
                    .unwrap_or_else(|error| panic!("{mode:?}: {error}"));
            assert!(execution.used_parallelism, "{mode:?} lost its pool");
            assert_eq!(values.get(name), Some(&expected), "{mode:?}");
            assert_eq!(values.len(), algorithms.len(), "{mode:?}");
        }
    });
}

#[test]
fn execute_plan_runs_sequentially_when_the_budget_allows_one_thread() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("sequential.bin");
        write_patterned_file(&source, 128 * 1024);
        let bytes = fs::read(&source).expect("read fixture");
        let range = whole_file_range(bytes.len() as u64);
        // A one-thread budget collapses even a parallel plan onto the calling thread.
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(1));
        let plan = ChecksumPlan::parallel(ChecksumMode::ParallelCrc32, 4);

        let mut percents = Vec::new();
        let mut on_progress = |progress: ChecksumProgress| percents.push(progress.processed_bytes);
        let (execution, values) = execute_plan(
            &source,
            &range,
            &[Algorithm::Crc32],
            &context,
            &plan,
            &mut on_progress,
        )
        .expect("sequential execution");

        assert!(!execution.used_parallelism);
        assert_eq!(execution.effective_threads, 1);
        assert_eq!(
            values.get("crc32"),
            Some(&format!("{:08x}", crc32fast::hash(&bytes)))
        );
        // Progress always ends at the full range so a UI bar reaches 100%.
        assert_eq!(percents.last(), Some(&range.len));
    });
}

#[test]
fn an_empty_algorithm_list_short_circuits_before_any_read() {
    let temp = TestDir::new();
    let source = temp.path().join("unread.bin");
    fs::write(&source, b"never hashed").expect("fixture");
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
    let request = ChecksumRequest {
        source,
        algorithms: Vec::new(),
        start: None,
        length: None,
    };

    let computed = super::compute_checksum_values(&request, &context).expect("empty algorithms");
    assert!(computed.values.is_empty());
    // Nothing was hashed, so the plan must not claim any parallelism.
    assert!(!computed.execution.used_parallelism);
    assert_eq!(computed.execution.effective_threads, 1);
}

#[test]
fn compute_checksum_values_matches_the_progress_reporting_variant() {
    let temp = TestDir::new();
    let source = temp.path().join("values.bin");
    fs::write(&source, b"hello world").expect("fixture");
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(2));
    let request = ChecksumRequest {
        source,
        algorithms: vec!["crc32".into(), "sha1".into()],
        start: None,
        length: None,
    };

    let quiet = super::compute_checksum_values(&request, &context).expect("quiet");
    let mut seen = Vec::new();
    let loud = super::compute_checksum_values_with_progress(&request, &context, &mut |progress| {
        seen.push(progress.processed_bytes)
    })
    .expect("loud");

    assert_eq!(quiet.values, loud.values);
    assert_eq!(
        quiet.values.get("crc32"),
        Some(&"0d4a1185".to_string()),
        "{:?}",
        quiet.values
    );
    assert_eq!(seen.last(), Some(&11));
}

#[test]
fn an_unknown_algorithm_is_rejected_before_the_range_is_resolved() {
    let temp = TestDir::new();
    let context = checksum_context(temp.path(), ThreadBudget::Fixed(1));
    let request = ChecksumRequest {
        // The source does not exist; the algorithm check must fail first.
        source: temp.path().join("absent.bin"),
        algorithms: vec!["crc99".into()],
        start: None,
        length: None,
    };
    let error = super::compute_checksum_values(&request, &context)
        .map(|_| ())
        .expect_err("an unknown algorithm must fail");
    assert!(error.to_string().contains("crc99"), "{error}");
}

#[test]
fn the_checksum_planner_traces_the_plan_it_selected_and_the_result() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("traced.bin");
        write_patterned_file(&source, 64 * 1024);
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(2));
        let request = ChecksumRequest {
            source,
            algorithms: vec!["crc32".into(), "md5".into()],
            start: Some(0),
            length: Some(64 * 1024),
        };

        let capture = TraceCapture::default();
        let computed = capture
            .record(|| super::compute_checksum_values(&request, &context))
            .expect("checksum");
        assert_eq!(computed.values.len(), 2);

        capture.assert_contains_all(&[
            "computing checksum values",
            "selected checksum execution plan",
            "executing checksum plan",
            "checksum execution thread plan resolved",
            "checksum plan completed with",
            "mode=Sequential",
        ]);
    });
}

#[test]
fn a_pooled_plan_traces_its_pooled_completion() {
    within_deadline(|| {
        let temp = TestDir::new();
        let source = temp.path().join("pooled.bin");
        write_patterned_file(&source, 256 * 1024);
        let range = whole_file_range(256 * 1024);
        let context = checksum_context(temp.path(), ThreadBudget::Fixed(4));
        let plan = ChecksumPlan::parallel(ChecksumMode::ParallelFanout, 2);

        let capture = TraceCapture::default();
        let mut noop = |_: ChecksumProgress| {};
        let (_, values) = capture
            .record(|| {
                execute_plan(
                    &source,
                    &range,
                    &[Algorithm::Crc32, Algorithm::Md5],
                    &context,
                    &plan,
                    &mut noop,
                )
            })
            .expect("pooled execution");
        assert_eq!(values.len(), 2);

        capture.assert_contains_all(&[
            "executing checksum plan",
            "mode=ParallelFanout",
            "checksum plan completed with pooled execution",
            "algorithm_count=2",
        ]);
    });
}

fn edge_checksum_bytes() -> impl Strategy<Value = Vec<u8>> {
    prop_oneof![
        Just(Vec::new()),
        any::<u8>().prop_map(|byte| vec![byte]),
        (
            any::<u8>(),
            prop::sample::select(vec![
                127, 128, 129, 255, 256, 257, 4095, 4096, 4097, 65535, 65536, 65537
            ]),
        )
            .prop_map(|(byte, len)| vec![byte; len]),
        prop::collection::vec(any::<u8>(), 0..4097),
    ]
}

fn bitwise_crc(bytes: &[u8], polynomial: u32, initial: u32, final_xor: u32) -> u32 {
    let mut crc = initial;
    for byte in bytes {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            crc = (crc >> 1) ^ if crc & 1 == 0 { 0 } else { polynomial };
        }
    }
    crc ^ final_xor
}

proptest! {
    #![proptest_config(ProptestConfig {
        cases: std::env::var("PROPTEST_CASES").map_or(32, |value| value.parse::<u32>().ok().filter(|cases| *cases > 0).expect("positive PROPTEST_CASES")),
        ..ProptestConfig::default()
    })]

    #[test]
    fn edge_checksum_chunking_matches_independent_bitwise_oracles(
        data in edge_checksum_bytes(),
        split_hints in prop::collection::vec(any::<u16>(), 0..32),
    ) {
        let boundaries = chunk_boundaries(data.len(), &split_hints);
        let mut crc32c_parts = vec![Ok((crc32c_append(0, &[]), 0))];
        let mut crc16_parts = vec![Ok((0, 0))];
        let mut adler_parts = vec![Ok((1, 0))];
        for window in boundaries.windows(2) {
            let bytes = &data[window[0]..window[1]];
            crc32c_parts.push(Ok((crc32c_append(0, bytes), bytes.len())));
            let mut crc16 = Crc16State::<ARC>::new();
            crc16.update(bytes);
            crc16_parts.push(Ok((crc16.get(), bytes.len())));
            adler_parts.push(Ok((adler32_checksum(bytes), bytes.len())));
        }
        let crc32c_reference = bitwise_crc(&data, 0x82f6_3b78, u32::MAX, u32::MAX);
        let crc16_reference = bitwise_crc(&data, 0xa001, 0, 0) as u16;
        let mut a = 1_u32;
        let mut b = 0_u32;
        for byte in &data {
            a = (a + u32::from(*byte)) % 65521;
            b = (b + a) % 65521;
        }
        prop_assert_eq!(combine_crc32c_partials(crc32c_parts).expect("combine"), crc32c_reference);
        let crc16_combined = within_deadline(move || combine_crc16_partials(crc16_parts).expect("combine"));
        prop_assert_eq!(crc16_combined, crc16_reference);
        prop_assert_eq!(combine_adler32_partials(adler_parts).expect("combine"), (b << 16) | a);
    }
}

#[test]
fn algorithm_table_drives_supported_algorithms_and_hex_lengths() {
    let ids: Vec<&str> = ALGORITHM_TABLE.iter().map(|info| info.id).collect();
    assert_eq!(ids, supported_algorithms());
    for (id, hex_len) in [
        ("crc16", 4),
        ("crc32", 8),
        ("crc32c", 8),
        ("adler32", 8),
        ("md5", 32),
        ("sha1", 40),
        ("sha256", 64),
        ("blake3", 64),
    ] {
        assert_eq!(checksum_hex_len(id), Some(hex_len), "{id}");
    }
    assert_eq!(checksum_hex_len("nope"), None);
}

#[test]
fn standard_algorithm_inference_is_limited_to_the_standard_set() {
    // Inferable widths must be unambiguous across the whole table.
    for id in BARE_FILENAME_ALGORITHMS {
        let len = checksum_hex_len(id).expect("table id");
        let sharing = ALGORITHM_TABLE
            .iter()
            .filter(|info| info.hex_len == len)
            .count();
        // crc32 shares 8 hex with crc32c/adler32 by deliberate convention (crc32 dominates).
        assert!(
            sharing == 1 || *id == "crc32",
            "{id} width {len} is ambiguous"
        );
    }
    assert_eq!(standard_algorithm_for_hex_len(8), Some("crc32"));
    assert_eq!(standard_algorithm_for_hex_len(32), Some("md5"));
    assert_eq!(standard_algorithm_for_hex_len(40), Some("sha1"));
    assert_eq!(standard_algorithm_for_hex_len(4), None);
    assert_eq!(standard_algorithm_for_hex_len(64), None);
}

#[test]
fn parallel_max_threads_scales_with_length_and_clamps() {
    assert_eq!(parallel_max_threads(0, 16, 4), 1);
    assert_eq!(parallel_max_threads(47, 16, 4), 2);
    assert_eq!(parallel_max_threads(48, 16, 4), 3);
    assert_eq!(parallel_max_threads(1_000, 16, 4), 4);
}

#[test]
fn direct_byte_and_file_hash_helpers_match_known_vectors() {
    use crate::{checksum_file_values, crc16_ccitt_bytes, crc32_bytes, md5_bytes, md5_file};

    assert_eq!(crc32_bytes(b"123456789"), 0xcbf4_3926);
    // Standard CRC-16/CCITT-FALSE check value for ASCII "123456789".
    assert_eq!(crc16_ccitt_bytes(b""), 0xffff);
    assert_eq!(crc16_ccitt_bytes(b"123456789"), 0x29b1);

    let expected_md5: [u8; 16] = [
        0x25, 0xf9, 0xe7, 0x94, 0x32, 0x3b, 0x45, 0x38, 0x85, 0xf5, 0x18, 0x1f, 0x1b, 0x62, 0x4d,
        0x0b,
    ];
    assert_eq!(md5_bytes(b"123456789"), expected_md5);

    let temp = TestDir::new();
    let file = temp.path().join("sample.bin");
    fs::write(&file, b"123456789").expect("write fixture");
    assert_eq!(md5_file(&file).expect("md5_file"), expected_md5);

    let context = checksum_context(temp.path(), ThreadBudget::Fixed(1));
    let values =
        checksum_file_values(&file, &["crc32", "md5"], &context).expect("checksum_file_values");
    assert_eq!(values.get("crc32").map(String::as_str), Some("cbf43926"));
    assert_eq!(
        values.get("md5").map(String::as_str),
        Some("25f9e794323b453885f5181f1b624d0b")
    );
}

#[test]
fn a_cancelled_md5_of_a_file_stops() {
    let temp = TestDir::new();
    let file = temp.path().join("sample.bin");
    fs::write(&file, b"123456789").expect("write fixture");
    let cancel = rom_weaver_core::CancellationToken::new();
    assert_eq!(
        crate::md5_file_cancelable(&file, &cancel).expect("md5"),
        crate::md5_bytes(b"123456789")
    );
    cancel.cancel();
    assert!(matches!(
        crate::md5_file_cancelable(&file, &cancel),
        Err(rom_weaver_core::RomWeaverError::Cancelled)
    ));
}

#[test]
fn progress_percent_and_tracker_enforce_boundaries() {
    assert_eq!(
        ChecksumProgress {
            processed_bytes: 0,
            total_bytes: 0,
        }
        .percent(),
        100.0
    );
    assert_eq!(
        ChecksumProgress {
            processed_bytes: 25,
            total_bytes: 100,
        }
        .percent(),
        25.0
    );

    let mut emitted = Vec::new();
    {
        let mut push = |p| emitted.push(p);
        let mut tracker = ChecksumProgressTracker::new(100, &mut push);
        tracker.advance(0);
        tracker.advance(1);
        tracker.advance(0);
        tracker.finish();
    }
    assert_eq!(
        emitted
            .iter()
            .map(|p| p.processed_bytes)
            .collect::<Vec<_>>(),
        vec![1, 100]
    );

    let mut empty_emitted = Vec::new();
    {
        let mut push = |p| empty_emitted.push(p);
        let mut tracker = ChecksumProgressTracker::new(0, &mut push);
        tracker.advance(10);
        tracker.finish();
    }
    assert!(empty_emitted.is_empty());
}

#[test]
fn streaming_checksum_count_context_and_resolved_range_edges() {
    assert_eq!(
        StreamingChecksum::requested_algorithm_count(&["crc32".into(), "md5".into()]).unwrap(),
        2
    );
    assert_eq!(
        StreamingChecksum::requested_algorithm_count(&[]).unwrap(),
        0
    );

    let temp = TestDir::new();
    let seq_ctx = checksum_context(temp.path(), ThreadBudget::Fixed(1));
    let par_ctx = checksum_context(temp.path(), ThreadBudget::Fixed(2));
    let mut sync_hasher =
        StreamingChecksum::new_with_context(&["crc32".into(), "md5".into()], &seq_ctx)
            .unwrap()
            .expect("some");
    sync_hasher.update(b"123456789").unwrap();
    let (sync_values, sync_timing) = sync_hasher.finalize_timed().unwrap();
    assert!(!sync_timing.threaded);
    assert_eq!(
        sync_values.get("crc32").map(String::as_str),
        Some("cbf43926")
    );

    let par_hasher = StreamingChecksum::new_with_context(&["crc32".into(), "md5".into()], &par_ctx)
        .unwrap()
        .expect("some");
    let (_, par_timing) = par_hasher.finalize_timed().unwrap();
    assert!(par_timing.threaded);
    assert_eq!(par_timing.workers, 2);

    let single_budget = StreamingChecksum::new_parallel(&["crc32".into(), "md5".into()], 1)
        .unwrap()
        .expect("some");
    assert!(!single_budget.finalize_timed().unwrap().1.threaded);
    let multi_budget = StreamingChecksum::new_parallel(&["crc32".into(), "md5".into()], 2)
        .unwrap()
        .expect("some");
    assert!(multi_budget.finalize_timed().unwrap().1.threaded);

    let file = temp.path().join("range.bin");
    fs::write(&file, b"abcdefgh").expect("write fixture");
    let whole = ResolvedRange::from_request(&file, None, None).unwrap();
    assert!(!whole.explicit);
    let with_start = ResolvedRange::from_request(&file, Some(2), None).unwrap();
    assert!(with_start.explicit);
    let with_len = ResolvedRange::from_request(&file, Some(0), Some(4)).unwrap();
    assert!(with_len.explicit);
}

#[test]
fn a_parallel_entry_needs_two_full_threads_at_its_threshold() {
    let sound = |threshold, max_threads| {
        parallel_table_is_sound(&[ParallelSingleAlgorithm {
            algorithm: Algorithm::Crc32,
            mode: ChecksumMode::ParallelCrc32,
            threshold,
            min_bytes_per_thread: 8,
            max_threads,
        }])
    };
    assert!(sound(16, 2));
    assert!(!sound(15, 2), "one byte short of two full threads");
    assert!(!sound(16, 1), "one thread is not parallel");
}
