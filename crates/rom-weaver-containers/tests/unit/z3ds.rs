use super::*;

#[test]
fn extract_threads_fit_the_shared_pool_with_hash_workers() {
    for (budget, algorithms, shared_pool, decode) in [
        (20, 1, true, 15),
        (20, 3, true, 13),
        (20, 0, true, 16),
        (4, 3, true, 4),
        (1, 3, true, 1),
        (20, 3, false, 20),
    ] {
        assert_eq!(
            Z3dsExtractThreads::split(budget, budget, algorithms, shared_pool),
            Z3dsExtractThreads {
                decode,
                hash: budget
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
