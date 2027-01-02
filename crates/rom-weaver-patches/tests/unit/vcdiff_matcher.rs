use oxidelta::hash::matching::MatchEngine;

use super::*;

const LEVELS: [u32; 5] = [1, 2, 3, 6, 9];

fn noise(len: usize, seed: u64) -> Vec<u8> {
    let mut state = seed;
    std::iter::repeat_with(|| {
        state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mixed = (state ^ (state >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        (mixed ^ (mixed >> 27)).to_le_bytes()
    })
    .flatten()
    .take(len)
    .collect()
}

/// Rebuilds the target, and returns it with the number of bytes that the instructions store.
fn replay(instructions: &[Instruction], source: &[u8], target: &[u8]) -> (Vec<u8>, usize) {
    let mut rebuilt = Vec::new();
    let mut stored = 0;
    for instruction in instructions {
        match *instruction {
            Instruction::Add { len } => {
                stored += len as usize;
                rebuilt.extend_from_slice(&target[rebuilt.len()..][..len as usize]);
            }
            Instruction::Run { len } => {
                rebuilt.extend(std::iter::repeat_n(target[rebuilt.len()], len as usize));
            }
            Instruction::Copy { len, addr, .. } => {
                // A copy can read bytes that it just wrote.
                let held = |rebuilt: &[u8], offset: usize| {
                    let in_target = offset.checked_sub(source.len());
                    in_target.map_or_else(|| source[offset], |offset| rebuilt[offset])
                };
                (addr as usize..addr as usize + len as usize)
                    .for_each(|offset| rebuilt.push(held(&rebuilt, offset)));
            }
        }
    }
    (rebuilt, stored)
}

fn stored_bytes(level: u32, source: &[u8], target: &[u8]) -> usize {
    let instructions = find_matches(config::config_for_level(level), source, target);
    let (rebuilt, stored) = replay(&instructions, source, target);
    assert!(rebuilt == target, "level {level} does not rebuild the data");
    stored
}

#[test]
fn neighbors_that_share_bytes_are_both_copied() {
    let mut source = noise(60_000, 1);
    // The eight bytes before the cut equal the eight before the data that follows it.
    source.copy_within(39_992..40_000, 19_992);
    for (from, name) in [(0, "the first is longer"), (15_000, "the second is longer")] {
        let target = [&source[from..20_000], &source[40_000..][..15_000]].concat();
        for level in LEVELS {
            let stored = stored_bytes(level, &source, &target);
            assert!(stored < 100, "level {level}, {name}: {stored} bytes");
        }
    }
}

#[test]
fn every_kind_of_target_is_rebuilt() {
    let source = noise(5_000, 2);
    let repeated = source[..700].repeat(3);
    let mixed = [
        &source[100..900],
        &[7; 400],
        &noise(300, 3),
        &repeated,
        &[7; 9],
    ]
    .concat();
    let targets = [
        &[][..],
        &[1],
        &[1; 3],
        &[1; 4],
        &[0; 5_000],
        &source,
        &mixed,
    ];
    for target in targets {
        for level in LEVELS {
            stored_bytes(level, &source, target);
            stored_bytes(level, &source[..3], target);
            stored_bytes(level, &[], target);
        }
    }
}

#[test]
fn other_data_gives_the_same_instructions_as_oxidelta() {
    // No two of these matches share a byte.
    let source = noise(40_000, 4);
    let repeated = noise(700, 5);
    let target = [
        &source[5_000..25_000],
        &repeated,
        &[0; 64],
        &repeated,
        &source[..4_000],
    ]
    .concat();
    for level in LEVELS {
        let config = config::config_for_level(level);
        let mut engine = MatchEngine::new(config, source.len() as u64, target.len());
        engine.index_source(&source);
        let expected = engine.find_matches(&target, Some(&source));
        assert_eq!(
            find_matches(config, &source, &target),
            expected,
            "level {level}"
        );
    }
}

#[test]
fn a_match_left_too_short_by_an_overlap_is_dropped() {
    // Both places are ones that every level indexes.
    let (first, second) = (1_871, 3_431);
    let target = noise(40, 6);
    let copy = |len, addr: usize| Instruction::Copy {
        len,
        addr: addr as u64,
        mode: 0,
    };
    let add = |len| Instruction::Add { len };
    for (second_len, expected) in [
        // The second match keeps one byte of its own.
        (20, vec![copy(20, first), add(20)]),
        // The first match keeps one byte of its own.
        (30, vec![add(1), copy(30, second), add(9)]),
    ] {
        let mut source = noise(5_000, 7);
        source[first..][..20].copy_from_slice(&target[..20]);
        source[second..][..second_len].copy_from_slice(&target[1..][..second_len]);
        // Only these levels still search inside a match of this length.
        for level in [6, 9] {
            let config = config::config_for_level(level);
            assert_eq!(
                find_matches(config, &source, &target),
                expected,
                "level {level}, second match of {second_len} bytes"
            );
        }
    }
}
