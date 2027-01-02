use std::ops::Range;

use super::*;
use crate::test_support::TestDir;

const WINDOW: usize = 64 * 1024;
const MAX_SOURCE: u64 = WINDOW as u64 * SOURCE_WINDOW_FACTOR;

/// Bytes that don't repeat, so a patch can only be small by copying them from the original.
fn noise(len: usize, mut state: u64) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(len + 8);
    while bytes.len() < len {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        bytes.extend_from_slice(&state.to_le_bytes());
    }
    bytes.truncate(len);
    bytes
}

/// The source range and target length of each planned window.
fn plan(original: &[u8], modified: &[u8]) -> Vec<(Range<u64>, usize)> {
    let temp = TestDir::new();
    let (source_path, target_path) = (temp.child("original.bin"), temp.child("modified.bin"));
    fs::write(&source_path, original).expect("write original");
    fs::write(&target_path, modified).expect("write modified");
    let index = MovedDataIndex::build(
        &mut &*original,
        original.len() as u64,
        &rom_weaver_core::CancellationToken::new(),
        |_| {},
    )
    .expect("index");
    let mut planner =
        WindowPlanner::new(&source_path, &target_path, WINDOW, Some(&index)).expect("planner");
    let mut windows = Vec::new();
    let mut rebuilt = Vec::new();
    while let Some(window) = planner.next_window().expect("window") {
        let start = window.source_offset;
        let end = start + window.source.len() as u64;
        assert_eq!(window.source, original[start as usize..end as usize]);
        rebuilt.extend_from_slice(&window.target);
        windows.push((start..end, window.target.len()));
    }
    assert_eq!(rebuilt, modified, "the windows cover the target in order");
    windows
}

/// Creates a patch with 64 KiB windows, applies it, and returns its size.
fn patch_size(original: &[u8], modified: &[u8]) -> usize {
    let temp = TestDir::new();
    let paths = ["original.bin", "modified.bin", "patch.xdelta"].map(|name| temp.child(name));
    fs::write(&paths[0], original).expect("write original");
    fs::write(&paths[1], modified).expect("write modified");
    let options = CompressOptions {
        level: 3,
        window_size: WINDOW,
        ..CompressOptions::default()
    };
    encode_patch_with_native_streaming(&paths[0], &paths[1], &paths[2], options).expect("create");
    let patch = fs::read(&paths[2]).expect("read patch");
    assert!(apply_patch_bytes(original, &patch).expect("apply") == modified);
    patch.len()
}

#[test]
fn edits_in_place_read_the_original_at_the_same_offset() {
    let original = noise(5 * WINDOW + 1000, 1);
    let mut modified = original.clone();
    for offset in (500..modified.len()).step_by(7001) {
        modified[offset] ^= 0x55;
    }
    let windows = plan(&original, &modified);
    let expected: Vec<_> = (0..6_u64)
        .map(|window| {
            let start = window * WINDOW as u64;
            let end = (start + WINDOW as u64).min(original.len() as u64);
            (start..end, (end - start) as usize)
        })
        .collect();
    assert_eq!(windows, expected);
}

#[test]
fn a_patch_stays_small_when_an_insertion_moves_the_rest() {
    let original = noise(20 * WINDOW, 2);
    for inserted in [1, 3000, WINDOW, 5 * WINDOW] {
        let mut modified = original.clone();
        modified.splice(WINDOW..WINDOW, std::iter::repeat_n(0xA5, inserted));
        let size = patch_size(&original, &modified);
        assert!(size < WINDOW / 4, "{inserted} bytes inserted: {size}");
    }
}

#[test]
fn a_patch_stays_small_when_a_deletion_moves_the_rest() {
    let original = noise(20 * WINDOW, 3);
    let mut modified = original.clone();
    modified.drain(WINDOW..7 * WINDOW + 123);
    let size = patch_size(&original, &modified);
    assert!(size < WINDOW / 4, "{size}");
}

#[test]
fn a_patch_stays_small_when_a_block_moves_far_away() {
    let original = noise(20 * WINDOW, 4);
    let mut modified = original.clone();
    let block: Vec<u8> = modified.drain(2 * WINDOW + 77..5 * WINDOW + 1234).collect();
    modified.splice(12 * WINDOW + 9..12 * WINDOW + 9, block);
    // The two windows where the source changes can lose part of a chunk.
    let size = patch_size(&original, &modified);
    assert!(size < 2 * WINDOW, "{size}");
}

#[test]
fn a_patch_stays_small_when_blocks_meet_inside_a_planning_chunk() {
    // The junction of the moved block falls inside a chunk, with either block making up most of it.
    for past_chunk in [WINDOW / 3, 2 * WINDOW / 3] {
        let third = 20 * WINDOW + past_chunk;
        let original = noise(3 * third, 11);
        let (head, tail) = original.split_at(2 * third);
        let size = patch_size(&original, &[tail, head].concat());
        assert!(size < 3000, "{past_chunk}: patch is {size} bytes");
    }
}

#[test]
fn a_patch_stays_small_when_data_is_copied_past_the_end_of_the_original() {
    let original = noise(4 * WINDOW, 5);
    let mut modified = original.clone();
    modified.resize(10 * WINDOW, 0xFF);
    modified.extend_from_slice(&original[WINDOW..3 * WINDOW]);
    let size = patch_size(&original, &modified);
    assert!(size < WINDOW / 4, "{size}");
}

#[test]
fn a_window_never_reads_more_of_the_original_than_the_bound() {
    let original = noise(40 * WINDOW, 6);
    // Each target chunk comes from another end of the original.
    let mut modified = Vec::new();
    for part in 0..10 {
        let offset = if part % 2 == 0 { part } else { 39 - part } * WINDOW;
        modified.extend_from_slice(&original[offset..offset + WINDOW / 2]);
    }
    let windows = plan(&original, &modified);
    assert!(
        windows
            .iter()
            .all(|(source, target)| source.end - source.start <= MAX_SOURCE && *target <= WINDOW),
        "{windows:?}"
    );
}

#[test]
fn data_found_at_several_places_does_not_move_the_source() {
    let block = noise(2 * WINDOW, 7);
    let original = [&block[..], &block, &block].concat();
    let windows = plan(&original, &original);
    for (window, (source, target)) in windows.iter().enumerate() {
        assert_eq!(source.start, (window * WINDOW) as u64);
        assert_eq!(*target, WINDOW);
    }
}

#[test]
fn a_patch_stays_small_when_a_small_file_loses_its_start() {
    let original = noise(WINDOW, 8);
    let size = patch_size(&original, &original[WINDOW / 2..]);
    assert!(size < WINDOW / 4, "{size}");
}

#[test]
fn a_patch_stays_small_when_a_small_original_is_rearranged_into_a_larger_file() {
    let [repeated, moved, added] =
        [(WINDOW / 4, 14), (WINDOW / 2, 15), (WINDOW / 8, 16)].map(|(len, seed)| noise(len, seed));
    let original = [&repeated[..], &repeated, &moved].concat();
    let modified = [&moved[..], &repeated, &repeated, &added].concat();
    let size = patch_size(&original, &modified);
    assert!(size < added.len() + 1000, "{size}");
}

#[test]
fn repeated_data_is_found_whether_or_not_it_moved_with_other_data() {
    let [x, y, repeated] = [9, 10, 11].map(|seed| noise(4 * WINDOW, seed));
    let original = [&x[..], &y, &repeated, &repeated].concat();
    let stayed = [&y[..], &x, &repeated, &repeated].concat();
    let moved = [&[0xA5; WINDOW][..], &original].concat();
    for (name, modified) in [("stayed", stayed), ("moved", moved)] {
        let size = patch_size(&original, &modified);
        assert!(size < WINDOW / 4, "{name}: {size}");
    }
}

#[test]
fn a_window_follows_the_data_that_makes_up_most_of_it() {
    let original = noise(20 * WINDOW, 13);
    let eighth = WINDOW / 8;
    // The two parts are too far apart for one source range. The small one sits inside the large
    // one, so no single cut separates them.
    for (small, large) in [(2 * WINDOW, 15 * WINDOW), (15 * WINDOW, 2 * WINDOW)] {
        let modified = [
            &original[large..large + 3 * eighth],
            &original[small..small + 2 * eighth],
            &original[large + 5 * eighth..large + WINDOW],
        ]
        .concat();
        let (source, _) = plan(&original, &modified).remove(0);
        assert!(
            source.start <= large as u64 && (large + WINDOW) as u64 <= source.end,
            "{source:?}"
        );
    }
}
