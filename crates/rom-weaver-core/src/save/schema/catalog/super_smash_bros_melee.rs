//! Super Smash Bros. Melee (GameCube `.gci`, Europe, USA, and Japan).
//!
//! Every 0x2000-byte block after the first (starting at 0x2040) keeps a 16-byte checksum, then
//! 0x1ff0 bytes scrambled by a byte-chained cipher: each byte is bit-permuted by the previous
//! stored byte modulo 7 and xor-ed with that byte and a table entry. The block whose 16-bit
//! marker at +0x10 is 1, last in the file, is the live save. Only plain counters are exposed.
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/super-smash-bros-melee/saveEditor>

use super::gamecube_card::{self, BLOCK_SIZE, Region};
use super::*;
use rules::Condition;

const FIRST_BLOCK: usize = 0x2040;
const SAVE_SIZE: usize = gamecube_card::file_size(11);
const BLOCKS: usize = (SAVE_SIZE - FIRST_BLOCK) / BLOCK_SIZE;
const CHECKSUM_SIZE: usize = 0x10;
const MARKER: usize = 0x10;
const CHECKSUM_SEED: [u8; 16] = [
    0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0xfe, 0xdc, 0xba, 0x98, 0x76, 0x54, 0x32, 0x10,
];
const KEY: [u8; 13] = [
    0x26, 0xff, 0xe8, 0xef, 0x42, 0xd6, 0x01, 0x54, 0x14, 0xa3, 0x80, 0xfd, 0x6e,
];

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "super-smash-bros-melee",
    title: "Super Smash Bros. Melee",
    description: "Edits the VS record counters and coin statistics of the live block of a GameCube .gci save and repairs its block checksum. Europe, USA, and Japan.",
    prefixes: &[b"GALP01\xff", b"GALE01\xff", b"GALJ01\xff"],
    size: SAVE_SIZE,
    extra: None,
};

/// Reverses the bit permutation `scramble` applies, selected by the previous stored byte.
fn unscramble(value: u32, selector: u8) -> u32 {
    match selector % 7 {
        0 => {
            let mut out = (value & 0x80) | ((value >> 0x1) & 0x20);
            out |= ((value >> 0x2) & 0x8) | ((value >> 0x3) & 0x2);
            out |= ((value & 0x8) << 0x3) | ((value & 0x4) << 0x2);
            out |= (value & 0x1) | ((value & 0x2) << 0x1);
            out
        }
        1 => {
            let mut out = ((value >> 0x1) & 0x40) | ((value >> 0x3) & 0x8);
            out |= ((value >> 0x1) & 0x10) | ((value & 0x10) << 0x1);
            out |= ((value >> 0x3) & 0x1) | (value & 0x4);
            out |= ((value & 0x1) << 0x1) | ((value & 0x2) << 0x6);
            out
        }
        2 => {
            let mut out = ((value >> 0x2) & 0x20) | ((value >> 0x6) & 0x1);
            out |= ((value >> 0x4) & 0x2) | ((value & 0x10) << 0x3);
            out |= ((value & 0x8) << 0x1) | ((value & 0x4) << 0x4);
            out |= (value & 0x3) << 0x2;
            out
        }
        3 => {
            let mut out = ((value >> 0x5) & 0x4) | ((value & 0x40) << 0x1);
            out |= ((value & 0x20) << 0x1) | ((value >> 0x1) & 0x8);
            out |= ((value >> 0x2) & 0x2) | ((value & 0x4) << 0x3);
            out |= ((value & 0x1) << 0x4) | ((value >> 0x1) & 0x1);
            out
        }
        4 => {
            let mut out = ((value >> 0x7) & 0x1) | ((value >> 0x2) & 0x10);
            out |= ((value >> 0x3) & 0x4) | ((value & 0x10) << 0x2);
            out |= ((value & 0x8) << 0x4) | ((value >> 0x1) & 0x2);
            out |= ((value & 0x1) << 0x3) | ((value & 0x2) << 0x4);
            out
        }
        5 => {
            let mut out = ((value >> 0x3) & 0x10) | ((value >> 0x5) & 0x2);
            out |= ((value >> 0x5) & 0x1) | ((value >> 0x2) & 0x4);
            out |= (value & 0x8) | ((value & 0x7) << 0x5);
            out
        }
        6 => {
            let mut out = ((value >> 0x4) & 0x8) | ((value >> 0x4) & 0x4);
            out |= ((value & 0x20) << 0x2) | (value & 0x10);
            out |= ((value & 0x8) << 0x2) | ((value >> 0x2) & 0x1);
            out |= ((value & 0x1) << 0x6) | (value & 0x2);
            out
        }
        _ => unreachable!("a remainder modulo 7 is below 7"),
    }
}

fn scramble(value: u32, selector: u8) -> u32 {
    match selector % 7 {
        0 => {
            let mut out = (value & 0x80) | ((value >> 0x3) & 0x8);
            out |= ((value & 0x20) << 0x1) | ((value >> 0x2) & 0x4);
            out |= ((value & 0x8) << 0x2) | ((value >> 0x1) & 0x2);
            out |= (value & 0x1) | ((value & 0x2) << 0x3);
            out
        }
        1 => {
            let mut out = ((value >> 0x6) & 0x2) | ((value & 0x40) << 0x1);
            out |= ((value >> 0x1) & 0x10) | ((value & 0x10) << 0x1);
            out |= ((value & 0x8) << 0x3) | (value & 0x4);
            out |= ((value & 0x1) << 0x3) | ((value >> 0x1) & 0x1);
            out
        }
        2 => {
            let mut out = ((value >> 0x3) & 0x10) | ((value >> 0x4) & 0x4);
            out |= ((value & 0x20) << 0x2) | ((value >> 0x1) & 0x8);
            out |= ((value >> 0x2) & 0x2) | ((value >> 0x2) & 0x1);
            out |= ((value & 0x1) << 0x6) | ((value & 0x2) << 0x4);
            out
        }
        3 => {
            let mut out = ((value >> 0x1) & 0x40) | ((value >> 0x1) & 0x20);
            out |= ((value >> 0x3) & 0x4) | ((value >> 0x4) & 0x1);
            out |= ((value & 0x8) << 0x1) | ((value & 0x4) << 0x5);
            out |= ((value & 0x1) << 0x1) | ((value & 0x2) << 0x2);
            out
        }
        4 => {
            let mut out = ((value >> 0x4) & 0x8) | ((value >> 0x2) & 0x10);
            out |= ((value >> 0x4) & 0x2) | ((value & 0x10) << 0x2);
            out |= ((value >> 0x3) & 0x1) | ((value & 0x4) << 0x3);
            out |= ((value & 0x1) << 0x7) | ((value & 0x2) << 0x1);
            out
        }
        5 => {
            let mut out = ((value >> 0x5) & 0x4) | ((value >> 0x5) & 0x2);
            out |= ((value >> 0x5) & 0x1) | ((value & 0x10) << 0x3);
            out |= (value & 0x8) | ((value & 0x4) << 0x2);
            out |= (value & 0x3) << 0x5;
            out
        }
        6 => {
            let mut out = ((value >> 0x2) & 0x20) | ((value >> 0x6) & 0x1);
            out |= ((value >> 0x2) & 0x8) | (value & 0x10);
            out |= ((value & 0x8) << 0x4) | ((value & 0x4) << 0x4);
            out |= ((value & 0x1) << 0x2) | (value & 0x2);
            out
        }
        _ => unreachable!("a remainder modulo 7 is below 7"),
    }
}

fn decode_blocks(region: &mut [u8]) {
    for block in region.chunks_exact_mut(BLOCK_SIZE) {
        let mut previous = block[CHECKSUM_SIZE - 1];
        for byte in &mut block[CHECKSUM_SIZE..] {
            let stored = *byte;
            let plain = unscramble(u32::from(stored), previous)
                ^ u32::from(previous)
                ^ u32::from(KEY[usize::from(previous) % KEY.len()]);
            *byte = plain as u8;
            previous = stored;
        }
    }
}

fn encode_blocks(region: &mut [u8]) {
    for block in region.chunks_exact_mut(BLOCK_SIZE) {
        let mut previous = block[CHECKSUM_SIZE - 1];
        for byte in &mut block[CHECKSUM_SIZE..] {
            let mixed = u32::from(*byte)
                ^ u32::from(previous)
                ^ u32::from(KEY[usize::from(previous) % KEY.len()]);
            let stored = scramble(mixed, previous) as u8;
            *byte = stored;
            previous = stored;
        }
    }
}

/// The block checksum: 16 running byte sums, one per low nibble of the byte offset, as the
/// first 16 bytes of the block.
fn block_checksum(block: &[u8]) -> [u8; CHECKSUM_SIZE] {
    let mut sums = CHECKSUM_SEED;
    for (index, byte) in block.iter().enumerate().skip(CHECKSUM_SIZE) {
        sums[index & 0xf] = sums[index & 0xf].wrapping_add(*byte);
    }
    sums
}

fn block_start(index: usize) -> usize {
    FIRST_BLOCK + index * BLOCK_SIZE
}

fn is_live_marker(save: &[u8], index: usize) -> bool {
    let marker = block_start(index) + MARKER;
    save[marker..marker + 2] == [0, 1]
}

fn block_valid(save: &[u8], index: usize) -> bool {
    let block = &save[block_start(index)..block_start(index + 1)];
    block[..CHECKSUM_SIZE] == block_checksum(block)
}

/// A block is the live save when it is the last block carrying the live marker and its checksum holds.
fn live_candidate(index: usize) -> layout::Candidate {
    layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: FIRST_BLOCK,
            physical_offset: block_start(index),
            length: BLOCK_SIZE,
        }],
        predicates: vec![Condition::new(move |save| {
            Ok(is_live_marker(save, index)
                && (index + 1..BLOCKS).all(|later| !is_live_marker(save, later))
                && block_valid(save, index))
        })],
        ..Default::default()
    }
}

const COUNTERS: &[(&str, &str, usize, Storage)] = &[
    ("power_count", "Power count", 0x208, Storage::U32Be),
    ("self_destructs", "Self-destructs", 0x718, Storage::U16Be),
    ("hits_landed", "Hits landed", 0x71c, Storage::U32Be),
    (
        "attacks_attempted",
        "Attacks attempted",
        0x720,
        Storage::U32Be,
    ),
    ("damage_given", "Damage given", 0x724, Storage::U32Be),
    ("damage_taken", "Damage taken", 0x728, Storage::U32Be),
    (
        "damage_recovered",
        "Damage recovered",
        0x72c,
        Storage::U32Be,
    ),
    ("peak_damage", "Peak damage", 0x730, Storage::U16Be),
    ("matches", "Matches", 0x732, Storage::U16Be),
    ("victories", "Victories", 0x734, Storage::U16Be),
    ("losses", "Losses", 0x736, Storage::U16Be),
    ("coin_points", "Coin points", 0x750, Storage::U32Be),
    ("swiped_coins", "Swiped coins", 0x754, Storage::U32Be),
    ("lost_coins", "Lost coins", 0x758, Storage::U32Be),
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = COUNTERS
        .iter()
        .map(|&(id, label, offset, storage)| {
            catalog_field(id, label, FIRST_BLOCK + offset, storage).behavior(field::FieldBehavior {
                group: Some("live".into()),
                ..Default::default()
            })
        })
        .collect();
    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.codec = Some(runtime::ByteCodec {
        region: FIRST_BLOCK..SAVE_SIZE,
        decode: decode_blocks,
        encode: encode_blocks,
    });
    game.runtime.layout = Some(layout::Layout {
        groups: vec![layout::Group {
            id: "live".into(),
            logical_offset: FIRST_BLOCK,
            logical_length: BLOCK_SIZE,
            copies: layout::Copies::Fixed {
                candidates: (0..BLOCKS).map(live_candidate).collect(),
            },
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::Selected,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }],
    });
    let stored: Vec<(usize, Storage)> = (0..4)
        .map(|word| (FIRST_BLOCK + word * 4, Storage::U32Be))
        .collect();
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "melee_checksum",
            message: "the Melee block checksum is invalid",
            stored: &stored,
        },
        |_| true,
        |bytes| {
            block_checksum(&bytes[FIRST_BLOCK..FIRST_BLOCK + BLOCK_SIZE])
                .chunks_exact(4)
                .map(|word| u32::from_be_bytes([word[0], word[1], word[2], word[3]]))
                .collect()
        },
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, edit, fixture, real_save, recognized};
    use super::*;

    const ID: &str = "super-smash-bros-melee";
    const LIVE_BLOCK: usize = 6;

    fn reference_checksum(block: &[u8]) -> Vec<u8> {
        let mut sums = CHECKSUM_SEED.to_vec();
        for offset in 0x10..block.len() {
            sums[offset % 16] = sums[offset % 16].wrapping_add(block[offset]);
        }
        sums
    }

    fn decoded(stored: &[u8]) -> Vec<u8> {
        let mut plain = stored.to_vec();
        decode_blocks(&mut plain[FIRST_BLOCK..]);
        plain
    }

    fn stored(plain: &[u8]) -> Vec<u8> {
        let mut stored = plain.to_vec();
        encode_blocks(&mut stored[FIRST_BLOCK..]);
        stored
    }

    /// A decoded save whose blocks 2 and 6 carry the live marker, with every checksum set.
    fn plain_input() -> Vec<u8> {
        let mut plain = fixture(b"GALE01\xff", SAVE_SIZE);
        for index in 0..BLOCKS {
            let start = block_start(index);
            let marker = if index == 2 || index == LIVE_BLOCK {
                1
            } else {
                0
            };
            plain[start + MARKER..start + MARKER + 2].copy_from_slice(&[0, marker]);
            let checksum = reference_checksum(&plain[start..start + BLOCK_SIZE]);
            plain[start..start + CHECKSUM_SIZE].copy_from_slice(&checksum);
        }
        plain
    }

    #[test]
    fn the_cipher_is_a_bijection_per_selector_and_round_trips_a_save() {
        for selector in 0..7u8 {
            let mut seen = [false; 256];
            for value in 0..=255u32 {
                let restored = unscramble(scramble(value, selector), selector);
                assert_eq!(restored, value, "selector {selector}");
                assert!(!std::mem::replace(
                    &mut seen[scramble(value, selector) as usize],
                    true
                ));
            }
        }
        let plain = plain_input();
        assert_eq!(decoded(&stored(&plain)), plain);
        assert_ne!(stored(&plain), plain);
    }

    #[test]
    fn an_edit_changes_only_the_live_block_and_repairs_its_checksum() {
        let plain = plain_input();
        let input = stored(&plain);
        let live = block_start(LIVE_BLOCK);
        let output = apply(schemas, ID, &input, &[edit("victories", 321)]).unwrap();
        let mut expected = plain.clone();
        expected[live + 0x734..live + 0x736].copy_from_slice(&321u16.to_be_bytes());
        let checksum = reference_checksum(&expected[live..live + BLOCK_SIZE]);
        expected[live..live + CHECKSUM_SIZE].copy_from_slice(&checksum);
        assert_eq!(decoded(&output), expected);
        assert_eq!(output[..live], input[..live]);
        assert_eq!(output[live + BLOCK_SIZE..], input[live + BLOCK_SIZE..]);
        let again = apply(schemas, ID, &output, &[edit("victories", 321)]).unwrap();
        assert_eq!(again, output);
    }

    #[test]
    fn every_counter_round_trips_and_a_no_op_edit_changes_nothing() {
        let plain = plain_input();
        let input = stored(&plain);
        let live = block_start(LIVE_BLOCK);
        for &(id, _, offset, storage) in COUNTERS {
            let width = if matches!(storage, Storage::U16Be) {
                2
            } else {
                4
            };
            let value = if width == 2 { 0xabcd } else { 0x00ab_cdef };
            let output = apply(schemas, ID, &input, &[edit(id, value)]).unwrap();
            let mut expected = plain.clone();
            expected[live + offset..live + offset + width]
                .copy_from_slice(&value.to_be_bytes()[4 - width..]);
            let checksum = reference_checksum(&expected[live..live + BLOCK_SIZE]);
            expected[live..live + CHECKSUM_SIZE].copy_from_slice(&checksum);
            assert_eq!(decoded(&output), expected, "{id}");
        }
        let stored_value = u16::from_be_bytes([plain[live + 0x734], plain[live + 0x735]]);
        let same = apply(
            schemas,
            ID,
            &input,
            &[edit("victories", u32::from(stored_value))],
        )
        .unwrap();
        assert_eq!(same, input);
    }

    #[test]
    fn invalid_inputs_are_rejected() {
        let input = stored(&plain_input());
        let first = [edit("victories", 1)];
        assert!(recognized(schemas, ID, &input));
        let mut short = input.clone();
        short.pop();
        assert!(apply(schemas, ID, &short, &first).is_err());
        let mut long = input.clone();
        long.push(0);
        assert!(apply(schemas, ID, &long, &first).is_err());
        let garbage: Vec<u8> = (0..input.len())
            .map(|index| (index * 31 + 7) as u8)
            .collect();
        assert!(apply(schemas, ID, &garbage, &first).is_err());
        let mut damaged_plain = plain_input();
        damaged_plain[block_start(LIVE_BLOCK) + 0x300] ^= 0x55;
        let damaged = stored(&damaged_plain);
        assert!(apply(schemas, ID, &damaged, &first).is_err());
        assert!(!recognized(schemas, ID, &damaged));
        let mut unmarked = plain_input();
        for index in 0..BLOCKS {
            let marker = block_start(index) + MARKER;
            unmarked[marker + 1] = 0;
            let start = block_start(index);
            let checksum = reference_checksum(&unmarked[start..start + BLOCK_SIZE]);
            unmarked[start..start + CHECKSUM_SIZE].copy_from_slice(&checksum);
        }
        assert!(apply(schemas, ID, &stored(&unmarked), &first).is_err());
        let mut wrong_code = input.clone();
        wrong_code[0] ^= 1;
        assert!(apply(schemas, ID, &wrong_code, &first).is_err());
    }

    #[test]
    #[ignore = "quality-reason: reads real saves from the checkout GTC_SAVES_DIR names"]
    fn real_saves_decode_validate_and_edit() {
        for name in ["europe.gci", "japan.gci", "usa.gci"] {
            let input = real_save(ID, name);
            let plain = decoded(&input);
            assert_eq!(stored(&plain), input, "{name} cipher round trip");
            let live = (0..BLOCKS)
                .rev()
                .find(|&index| is_live_marker(&plain, index))
                .unwrap();
            assert!(block_valid(&plain, live), "{name} live block checksum");
            assert!(recognized(schemas, ID, &input), "{name} recognized");
            let start = block_start(live);
            let output = apply(schemas, ID, &input, &[edit("matches", 4242)]).unwrap();
            let mut expected = plain.clone();
            expected[start + 0x732..start + 0x734].copy_from_slice(&4242u16.to_be_bytes());
            let checksum = reference_checksum(&expected[start..start + BLOCK_SIZE]);
            expected[start..start + CHECKSUM_SIZE].copy_from_slice(&checksum);
            assert_eq!(decoded(&output), expected, "{name}");
        }
    }

    #[test]
    fn the_block_checksum_sums_each_nibble_lane_after_the_header() {
        let mut block = vec![0u8; BLOCK_SIZE];
        // Bytes 0..0x10 are the checksum itself and are not summed.
        block[0] = 0xff;
        block[0x10] = 1;
        block[0x11] = 0xff;
        block[0x20] = 3;
        block[0x1fff] = 3;
        // Lane 0 is 0x01 + 1 + 3, lane 1 is 0x23 + 0xff modulo 256, lane 15 is 0x10 + 3.
        let expected = [
            0x05, 0x22, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0xfe, 0xdc, 0xba, 0x98, 0x76, 0x54,
            0x32, 0x13,
        ];
        assert_eq!(block_checksum(&block), expected);
    }

    #[test]
    fn the_cipher_encodes_zeros_to_the_hand_derived_stream() {
        // Byte 0: previous 0, key 0x26, permutation 0 gives 0x52. Byte 1: previous 0x52, key
        // 0x52 % 13 = 4 -> 0x42, mixed 0x10, permutation 5 gives 0x80. Byte 2: previous 0x80,
        // key 0x80 % 13 = 11 -> 0xfd, mixed 0x7d, permutation 2 gives 0xcf.
        let mut block = vec![0u8; BLOCK_SIZE];
        encode_blocks(&mut block);
        assert_eq!(block[CHECKSUM_SIZE..CHECKSUM_SIZE + 3], [0x52, 0x80, 0xcf]);
        decode_blocks(&mut block);
        assert!(block.iter().all(|byte| *byte == 0));
    }
}
