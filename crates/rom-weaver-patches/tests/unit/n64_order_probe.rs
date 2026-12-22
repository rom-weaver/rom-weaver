use std::{fs, path::Path};

use rom_weaver_core::{PatchCreateRequest, PatchHandler};

use super::{
    N64_ORDER_CANDIDATES, N64_STORED_CHECKSUM_RANGE, N64MagicEvidence, N64OrderCandidate,
    N64OrderEvidence, N64OrderProbe, accumulate_edges, decide_n64_order, effective_output_len,
    probe_n64_order, writes_into,
};
use crate::{
    IPS,
    ips::{IpsPatchHandler, IpsProbeRecord},
    probe_reader::ProbeReader,
    test_support::{TestDir, captured_events, test_context_with_threads},
};

const BIG_ENDIAN_MAGIC: [u8; 4] = [0x80, 0x37, 0x12, 0x40];
const LITTLE_ENDIAN_MAGIC: [u8; 4] = [0x40, 0x12, 0x37, 0x80];
const BYTE_SWAPPED_MAGIC: [u8; 4] = [0x37, 0x80, 0x40, 0x12];

const BODY_LEN: usize = 0x8000;

/// The three interleavings, as the within-word permutations the real rewrite
/// performs. Index 0 is big-endian, 1 little-endian, 2 byte-swapped, matching
/// the order the candidates are built in.
fn permute(order: usize, word: &mut [u8; 4]) {
    match order {
        0 => {}
        1 => word.reverse(),
        2 => {
            word.swap(0, 1);
            word.swap(2, 3);
        }
        _ => unreachable!("only three N64 byte orders exist"),
    }
}

fn magic(order: usize) -> [u8; 4] {
    match order {
        0 => BIG_ENDIAN_MAGIC,
        1 => LITTLE_ENDIAN_MAGIC,
        2 => BYTE_SWAPPED_MAGIC,
        _ => unreachable!("only three N64 byte orders exist"),
    }
}

fn label(order: usize) -> &'static str {
    match order {
        0 => "big-endian",
        1 => "little-endian",
        2 => "byte-swapped",
        _ => unreachable!("only three N64 byte orders exist"),
    }
}

/// Rewrite whole words from `source` order into `target` order, the same two
/// transforms the CLI's rewrite applies.
fn rewrite(bytes: &[u8], source: usize, target: usize) -> Vec<u8> {
    let mut rewritten = bytes.to_vec();
    for chunk in rewritten.chunks_exact_mut(4) {
        let mut word = [chunk[0], chunk[1], chunk[2], chunk[3]];
        permute(source, &mut word);
        permute(target, &mut word);
        chunk.copy_from_slice(&word);
    }
    rewritten
}

/// Build the candidate set the CLI would build for an input already in
/// `source` order.
fn candidates(source: usize) -> [N64OrderCandidate; N64_ORDER_CANDIDATES] {
    std::array::from_fn(|target| {
        let mut tags = [0_u8, 1, 2, 3];
        permute(source, &mut tags);
        permute(target, &mut tags);
        N64OrderCandidate {
            label: label(target),
            word_map: tags.map(usize::from),
            magic: magic(target),
        }
    })
}

/// A deterministic pseudo-random N64 ROM in big-endian order.
fn big_endian_rom(seed: u64) -> Vec<u8> {
    // Mix the seed before use: a bare `seed | 1` collides on consecutive seeds,
    // which would quietly hand two fixtures the same body.
    let mut state = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
    let mut rom = BIG_ENDIAN_MAGIC.to_vec();
    rom.extend((0..BODY_LEN - 4).map(|_| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state >> 24) as u8
    }));
    rom
}

fn build_ips(records: &[(u32, Vec<u8>)]) -> Vec<u8> {
    let mut patch = b"PATCH".to_vec();
    for (offset, data) in records {
        patch.extend_from_slice(&offset.to_be_bytes()[1..]);
        patch.extend_from_slice(
            &u16::try_from(data.len())
                .expect("record fits an IPS size field")
                .to_be_bytes(),
        );
        patch.extend_from_slice(data);
    }
    patch.extend_from_slice(b"EOF");
    patch
}

fn decide(temp: &TestDir, rom: &[u8], patch: &[u8], source: usize) -> Option<&'static str> {
    let rom_path = temp.child("rom.n64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, rom).expect("rom fixture");
    fs::write(&patch_path, patch).expect("patch fixture");
    decide_paths(&patch_path, &rom_path, source)
}

fn decide_paths(patch_path: &Path, rom_path: &Path, source: usize) -> Option<&'static str> {
    let probe = probe_n64_order(patch_path, rom_path, candidates(source))
        .expect("probe")
        .expect("patch is IPS and the input holds whole words");
    decide_n64_order(&probe)
        .candidate()
        .map(|index| probe.candidates[index].label)
}

// The word maps these tests build are checked against the real rewrite in the
// CLI's `patch_n64_order_decision` unit tests, which own the transform.

#[test]
fn a_record_writing_the_magic_names_its_own_order() {
    // The finished ROM has to start with the N64 magic, and each order spells it
    // differently, so a record covering offset 0 settles the question outright.
    let temp = TestDir::new();
    let rom = big_endian_rom(1);
    let patch = build_ips(&[(0, LITTLE_ENDIAN_MAGIC.to_vec())]);
    assert_eq!(decide(&temp, &rom, &patch, 0), Some("little-endian"));
}

#[test]
fn a_partial_first_word_write_is_completed_from_the_candidate_bytes() {
    // A record covering only part of the first word still decides: the bytes it
    // does not write come from the input, read through each candidate's map.
    let temp = TestDir::new();
    let rom = big_endian_rom(2);
    // The input is byte-swapped, so its first word already reads 37 80 40 12.
    // Rewriting the first two bytes to 0x80 0x37 leaves 80 37 40 12, which is a
    // valid magic only for the big-endian candidate.
    let swapped = rewrite(&rom, 0, 2);
    let patch = build_ips(&[(0, vec![0x80, 0x37])]);
    assert_eq!(decide(&temp, &swapped, &patch, 2), Some("big-endian"));
}

#[test]
fn a_first_word_that_is_no_magic_decides_nothing() {
    // A record that leaves a first word no order recognises proves nothing, and
    // with too few records to compare edges the probe stays quiet.
    let temp = TestDir::new();
    let rom = big_endian_rom(3);
    let patch = build_ips(&[(0, vec![0x11, 0x22, 0x33, 0x44])]);
    assert_eq!(decide(&temp, &rom, &patch, 0), None);
}

/// The first byte value that appears nowhere in `window`. Record edges built
/// from it cannot match any candidate's byte by accident.
fn byte_unlike(window: &[u8]) -> u8 {
    (0..=u8::MAX)
        .find(|byte| !window.contains(byte))
        .expect("a window this short cannot use every byte value")
}

#[test]
fn untrimmed_record_edges_rule_out_the_orders_they_match() {
    // Every record's edges differ from the byte-swapped bytes; several match
    // what the other two orders would put underneath them, which a trimming
    // differ never produces.
    const RECORD_LEN: usize = 8;
    let temp = TestDir::new();
    let swapped = rewrite(&big_endian_rom(4), 0, 2);
    let maps = candidates(2);
    let mut records = Vec::new();
    let mut planted = [0_usize; N64_ORDER_CANDIDATES];
    for index in 0..24_u32 {
        // Word-aligned, and clear of the first word so the magic rule cannot
        // fire first.
        let offset = 0x1000 + index * 0x40;
        let at = offset as usize;
        let window = &swapped[at..at + RECORD_LEN];
        // What each candidate would put under this record's first edge.
        let under = maps.map(|candidate| window[candidate.word_map[0]]);
        let mut data = vec![byte_unlike(window); RECORD_LEN];
        // Plant a first-edge match for each wrong order, twice over, while
        // keeping the byte-swapped edge different from all of them.
        for wrong in [0_usize, 1] {
            if planted[wrong] < 2 && under[wrong] != under[2] {
                planted[wrong] += 1;
                data[0] = under[wrong];
                break;
            }
        }
        records.push((offset, data));
    }
    assert_eq!(planted[0], 2, "fixture must plant two big-endian matches");
    assert_eq!(
        planted[1], 2,
        "fixture must plant two little-endian matches"
    );
    assert_eq!(
        decide(&temp, &swapped, &build_ips(&records), 2),
        Some("byte-swapped")
    );
}

#[test]
fn edges_that_fit_every_order_decide_nothing() {
    // With every record's edges differing from all three candidates, the edge
    // rule cannot separate them and the probe keeps quiet rather than guessing.
    const RECORD_LEN: usize = 8;
    let temp = TestDir::new();
    let rom = big_endian_rom(5);
    let mut records = Vec::new();
    for index in 0..24_u32 {
        let offset = 0x1000 + index * 0x40;
        let at = offset as usize;
        let data = vec![byte_unlike(&rom[at..at + RECORD_LEN]); RECORD_LEN];
        records.push((offset, data));
    }
    assert_eq!(decide(&temp, &rom, &build_ips(&records), 0), None);
}

#[test]
fn a_patch_created_against_another_order_is_recognised() {
    // The end-to-end shape: author the patch the way a hacker does - against the
    // big-endian ROM - then hand the probe the byte-swapped dump a user has.
    //
    // The big-endian records can never carry an untrimmed edge, because a differ
    // only ever emits bytes that changed. Ruling the other two orders out needs
    // edges that match what they would put underneath, so the fixture plants a
    // couple of each.
    const REGION_LEN: usize = 24;
    let temp = TestDir::new();
    let rom = big_endian_rom(6);
    let swapped = rewrite(&rom, 0, 2);
    let maps = candidates(2);
    let mut modified = rom.clone();
    let mut planted = [0_usize; N64_ORDER_CANDIDATES];
    for index in 0..16_usize {
        let at = 0x1000 + index * 0x400;
        let window = &rom[at..at + REGION_LEN];
        modified[at..at + REGION_LEN].fill(byte_unlike(window));
        for wrong in [1_usize, 2] {
            let under = swapped[at + maps[wrong].word_map[0]];
            if planted[wrong] < 2 && under != rom[at] {
                planted[wrong] += 1;
                modified[at] = under;
                break;
            }
        }
    }
    assert_eq!(
        planted[1], 2,
        "fixture must plant two little-endian matches"
    );
    assert_eq!(planted[2], 2, "fixture must plant two byte-swapped matches");

    let original_path = temp.child("original.z64");
    let modified_path = temp.child("modified.z64");
    let patch_path = temp.child("update.ips");
    fs::write(&original_path, &rom).expect("original fixture");
    fs::write(&modified_path, &modified).expect("modified fixture");
    IpsPatchHandler::new(&IPS)
        .create(
            &PatchCreateRequest {
                original: original_path,
                modified: modified_path,
                output: patch_path.clone(),
                format: "ips".into(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("create");

    let dump_path = temp.child("dump.v64");
    fs::write(&dump_path, &swapped).expect("dump fixture");
    assert_eq!(decide_paths(&patch_path, &dump_path, 2), Some("big-endian"));
}

#[test]
fn a_patch_that_is_not_ips_is_not_probed() {
    let temp = TestDir::new();
    let rom_path = temp.child("rom.z64");
    let patch_path = temp.child("update.bps");
    fs::write(&rom_path, big_endian_rom(7)).expect("rom fixture");
    fs::write(&patch_path, b"BPS1\0\0\0\0").expect("patch fixture");

    assert!(
        probe_n64_order(&patch_path, &rom_path, candidates(0))
            .expect("probe")
            .is_none()
    );
}

#[test]
fn an_input_that_is_not_whole_words_is_not_probed() {
    // A byte-order rewrite refuses a length that is not a multiple of four, so
    // no candidate could ever be produced for one.
    let temp = TestDir::new();
    let rom_path = temp.child("rom.z64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, &big_endian_rom(8)[..0x1001]).expect("rom fixture");
    fs::write(&patch_path, build_ips(&[(0x100, vec![0xAA; 4])])).expect("patch fixture");

    assert!(
        probe_n64_order(&patch_path, &rom_path, candidates(0))
            .expect("probe")
            .is_none()
    );
}

#[test]
fn records_writing_the_stored_checksums_are_counted() {
    // The CLI spends three speculative applies only when the patch rewrites the
    // stored boot checksums, so the count has to see a record that overlaps
    // 0x10..0x18 and ignore one that stops short of it.
    let temp = TestDir::new();
    let rom_path = temp.child("rom.z64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, big_endian_rom(9)).expect("rom fixture");
    fs::write(
        &patch_path,
        build_ips(&[(0x0C, vec![0xAA; 8]), (0x2000, vec![0xBB; 8])]),
    )
    .expect("patch fixture");
    let probe = probe_n64_order(&patch_path, &rom_path, candidates(0))
        .expect("probe")
        .expect("probe data");
    assert_eq!(probe.stored_checksum_writes, 1);

    fs::write(&patch_path, build_ips(&[(0x08, vec![0xAA; 8])])).expect("patch fixture");
    let probe = probe_n64_order(&patch_path, &rom_path, candidates(0))
        .expect("probe")
        .expect("probe data");
    assert_eq!(probe.stored_checksum_writes, 0);
}

#[test]
fn an_unwritten_first_word_leaves_the_magic_rule_silent() {
    let temp = TestDir::new();
    let rom_path = temp.child("rom.z64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, big_endian_rom(10)).expect("rom fixture");
    fs::write(&patch_path, build_ips(&[(0x2000, vec![0xAA; 8])])).expect("patch fixture");
    let probe = probe_n64_order(&patch_path, &rom_path, candidates(0))
        .expect("probe")
        .expect("probe data");
    assert!(
        probe
            .evidence
            .iter()
            .all(|evidence| evidence.magic == N64MagicEvidence::Unwritten)
    );
}

fn build_ips_with_truncate(records: &[(u32, Vec<u8>)], truncate: u32) -> Vec<u8> {
    let mut patch = build_ips(records);
    patch.extend_from_slice(&truncate.to_be_bytes()[1..]);
    patch
}

#[test]
fn overlapping_records_void_the_edge_rule() {
    // The edge rule reads each record's first and last byte against the bytes
    // underneath, which only says anything about records a trimming differ
    // produced - and such a differ never writes one byte twice. Eight writes to
    // one offset are enough records to reach the rule, so without the overlap
    // guard the last write's byte decides an order on its own.
    let temp = TestDir::new();
    let mut rom = big_endian_rom(11);
    rom[0x1000..0x1004].copy_from_slice(&[0x10, 0x20, 0x30, 0x40]);
    let swapped = rewrite(&rom, 0, 2);
    // Two writes match the byte big-endian would put under them and two match
    // byte-swapped's, leaving little-endian the only edge-clean candidate.
    let patch = build_ips(
        &[0x10_u8, 0x10, 0x20, 0x20, 0xAA, 0xAB, 0xAC, 0xAD]
            .iter()
            .map(|value| (0x1000_u32, vec![*value]))
            .collect::<Vec<_>>(),
    );
    assert_eq!(decide(&temp, &swapped, &patch, 2), None);
}

#[test]
fn overlap_after_the_edge_sample_cap_still_voids_the_edge_rule() {
    let temp = TestDir::new();
    let rom = big_endian_rom(14);
    let mut records = Vec::with_capacity(4097);
    for index in 0..4096_u32 {
        records.push((0x1000 + index * 4, vec![0xAA]));
    }
    records.push((0x1000, vec![0xBB]));

    let patch = build_ips(&records);
    let rom_path = temp.child("rom.n64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, &rom).expect("rom fixture");
    fs::write(&patch_path, patch).expect("patch fixture");
    let probe = probe_n64_order(&patch_path, &rom_path, candidates(0))
        .expect("probe")
        .expect("patch is IPS and the input holds whole words");
    assert!(probe.overlapping_records);
    assert!(matches!(
        decide_n64_order(&probe),
        super::N64OrderDecision::Inconclusive { .. }
    ));
}

#[test]
fn a_truncated_result_that_is_not_whole_words_is_left_alone() {
    // A truncate footer states the size of the result, and the rewrite refuses a
    // result that is not whole words. Inferring an order here would turn an
    // apply that works into a failure at finalization.
    let temp = TestDir::new();
    let rom = big_endian_rom(12);
    let patch = build_ips_with_truncate(&[(0, LITTLE_ENDIAN_MAGIC.to_vec())], 2);
    let rom_path = temp.child("rom.n64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, &rom).expect("rom fixture");
    fs::write(&patch_path, &patch).expect("patch fixture");
    assert!(
        probe_n64_order(&patch_path, &rom_path, candidates(0))
            .expect("probe")
            .is_none(),
        "a result that cannot be rewritten must not be probed"
    );
}

#[test]
fn a_truncated_result_that_stays_whole_words_still_decides() {
    // The guard above must not swallow the ordinary truncate: a result that is
    // still a whole number of words rewrites fine, so the magic rule applies.
    let temp = TestDir::new();
    let rom = big_endian_rom(13);
    let patch = build_ips_with_truncate(&[(0, LITTLE_ENDIAN_MAGIC.to_vec())], 0x400);
    let rom_path = temp.child("rom.n64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, &rom).expect("rom fixture");
    fs::write(&patch_path, &patch).expect("patch fixture");
    assert_eq!(
        decide_paths(&patch_path, &rom_path, 0),
        Some("little-endian")
    );
}

/// A probe whose three orders carry identical edge counts and no magic
/// evidence, so no rule fires unless a test changes one of the fields.
fn alike_probe(records: usize, untrimmed: usize) -> N64OrderProbe {
    let evidence = N64OrderEvidence {
        comparable_records: records,
        untrimmed_records: untrimmed,
        magic: N64MagicEvidence::default(),
    };
    N64OrderProbe {
        candidates: candidates(0),
        evidence: [evidence; N64_ORDER_CANDIDATES],
        overlapping_records: false,
        records,
        stored_checksum_writes: 0,
    }
}

#[test]
fn a_patch_with_no_records_decides_nothing() {
    let decision = decide_n64_order(&alike_probe(0, 0));

    assert_eq!(decision.candidate(), None);
    assert_eq!(decision.reason(), "patch has no records");
}

#[test]
fn a_first_word_that_is_a_valid_magic_in_two_orders_decides_nothing() {
    let mut probe = alike_probe(12, 0);
    probe.evidence[0].magic = N64MagicEvidence::Matches;
    probe.evidence[1].magic = N64MagicEvidence::Matches;
    // Every order is edge-clean too, so the edge rule cannot break the tie.

    let decision = decide_n64_order(&probe);
    assert_eq!(decision.candidate(), None);
    assert_eq!(
        decision.reason(),
        "record edges look alike across the orders (0/0/0 untrimmed)"
    );
}

#[test]
fn a_decided_order_reports_the_rule_that_fired() {
    let mut probe = alike_probe(12, 0);
    probe.evidence[1].magic = N64MagicEvidence::Matches;

    let decision = decide_n64_order(&probe);
    assert_eq!(decision.candidate(), Some(1));
    assert_eq!(
        decision.reason(),
        "the patch writes the little-endian N64 magic at offset 0"
    );
}

#[test]
fn too_few_comparable_records_leaves_the_edge_rule_silent() {
    let decision = decide_n64_order(&alike_probe(4, 0));

    assert_eq!(decision.candidate(), None);
    assert_eq!(
        decision.reason(),
        "too few records lie inside the input to compare edges"
    );
}

fn probe_paths(temp: &TestDir, rom: &[u8], patch: &[u8]) -> Option<N64OrderProbe> {
    let rom_path = temp.child("rom.n64");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, rom).expect("rom fixture");
    fs::write(&patch_path, patch).expect("patch fixture");
    probe_n64_order(&patch_path, &rom_path, candidates(0)).expect("probe")
}

#[test]
fn an_input_of_exactly_one_word_is_probed() {
    let temp = TestDir::new();
    let patch = build_ips(&[(0, LITTLE_ENDIAN_MAGIC.to_vec())]);
    let probe = probe_paths(&temp, &BIG_ENDIAN_MAGIC, &patch).expect("one whole word");
    assert_eq!(decide_n64_order(&probe).candidate(), Some(1));
}

#[test]
fn an_input_that_is_not_whole_words_is_not_probed_even_if_the_patch_grows_it() {
    let temp = TestDir::new();
    let rom = [0x80, 0x37, 0x12, 0x40, 1, 2];
    let patch = build_ips(&[(4, vec![9, 9, 9, 9])]);
    assert!(probe_paths(&temp, &rom, &patch).is_none());
}

#[test]
fn a_truncate_footer_below_one_word_or_off_a_word_boundary_blocks_the_probe() {
    let rom = big_endian_rom(13);
    for truncate in [0, 6] {
        let temp = TestDir::new();
        let patch = build_ips_with_truncate(&[(0, LITTLE_ENDIAN_MAGIC.to_vec())], truncate);
        assert!(
            probe_paths(&temp, &rom, &patch).is_none(),
            "truncate {truncate}"
        );
    }
}

#[test]
fn only_the_first_4096_records_are_compared_for_edges() {
    let temp = TestDir::new();
    let records: Vec<(u32, Vec<u8>)> = (0..4097_u32)
        .map(|index| (0x100 + index * 4, vec![0xAA]))
        .collect();
    let probe = probe_paths(&temp, &big_endian_rom(14), &build_ips(&records)).expect("probe");
    assert_eq!(probe.records, 4097);
    assert_eq!(probe.evidence[0].comparable_records, 4096);
}

#[test]
fn the_sampling_notice_is_logged_only_when_records_exceed_the_comparison_cap() {
    for (record_count, logged) in [(3_u32, false), (4096, false), (4097, true)] {
        let temp = TestDir::new();
        let records: Vec<(u32, Vec<u8>)> = (0..record_count)
            .map(|index| (0x100 + index * 4, vec![0xAA]))
            .collect();
        let (probe, events) =
            captured_events(|| probe_paths(&temp, &big_endian_rom(15), &build_ips(&records)));
        probe.expect("probe");
        assert_eq!(
            events
                .iter()
                .any(|event| event.contains("comparing only the first records")),
            logged,
            "{record_count} records: {events:?}"
        );
    }
}

/// Decides `probe` and reports which of the two magic-rule diagnostics were logged.
fn magic_rule_diagnostics(probe: &N64OrderProbe) -> (bool, bool) {
    let (_, events) = captured_events(|| decide_n64_order(probe));
    let logged = |needle: &str| events.iter().any(|event| event.contains(needle));
    (
        logged("is no N64 magic in any order"),
        logged("is a valid magic in more than one order"),
    )
}

#[test]
fn the_magic_rule_logs_why_it_stayed_silent() {
    let mut differs = alike_probe(12, 0);
    differs.evidence[1].magic = N64MagicEvidence::Differs;
    assert_eq!(magic_rule_diagnostics(&differs), (true, false));

    let unwritten = alike_probe(12, 0);
    assert_eq!(magic_rule_diagnostics(&unwritten), (false, false));

    let mut two = alike_probe(12, 0);
    two.evidence[0].magic = N64MagicEvidence::Matches;
    two.evidence[1].magic = N64MagicEvidence::Matches;
    assert_eq!(magic_rule_diagnostics(&two), (false, true));

    let mut one = alike_probe(12, 0);
    one.evidence[2].magic = N64MagicEvidence::Matches;
    assert_eq!(magic_rule_diagnostics(&one), (false, false));
}

fn probe_record(offset: u64, len: u64) -> IpsProbeRecord {
    IpsProbeRecord {
        offset,
        len,
        first: 0,
        last: 0,
    }
}

#[test]
fn the_output_length_grows_with_non_empty_records_and_caps_at_the_truncate_size() {
    let records = [probe_record(8, 4), probe_record(100, 0)];
    assert_eq!(effective_output_len(&records, None, 8), 12);
    assert_eq!(effective_output_len(&records, None, 16), 16);
    assert_eq!(effective_output_len(&records, Some(10), 8), 10);
    assert_eq!(effective_output_len(&records[1..], None, 8), 8);
    assert_eq!(effective_output_len(&[], None, 8), 8);
}

#[test]
fn writes_into_needs_a_non_empty_record_overlapping_the_range() {
    let range = &N64_STORED_CHECKSUM_RANGE;
    for (offset, len, expected) in [
        (0x0F, 1, false),
        (0x0F, 2, true),
        (0x10, 1, true),
        (0x17, 1, true),
        (0x18, 1, false),
        (0x12, 0, false),
        (0, 0x100, true),
        (0x20, 4, false),
    ] {
        assert_eq!(
            writes_into(&probe_record(offset, len), range),
            expected,
            "offset {offset:#x} len {len}"
        );
    }
}

fn edge_evidence(record: &IpsProbeRecord, input_len: usize) -> N64OrderEvidence {
    let temp = TestDir::new();
    let path = temp.child("input.bin");
    let bytes: Vec<u8> = (0..input_len as u8).collect();
    fs::write(&path, &bytes).expect("fixture");
    let mut input = ProbeReader::open(&path).expect("open");
    let mut evidence = [N64OrderEvidence::default(); N64_ORDER_CANDIDATES];
    accumulate_edges(&mut evidence, record, &candidates(0), &mut input).expect("edges");
    evidence[0]
}

#[test]
fn edge_comparison_skips_empty_records_and_those_past_the_input() {
    let empty = edge_evidence(&probe_record(4, 0), 12);
    assert_eq!(empty.comparable_records, 0);
    let ending_at_the_end = edge_evidence(&probe_record(8, 4), 12);
    assert_eq!(ending_at_the_end.comparable_records, 1);
    let past_the_end = edge_evidence(&probe_record(9, 4), 12);
    assert_eq!(past_the_end.comparable_records, 0);
}

#[test]
fn the_last_edge_reads_the_word_that_holds_the_last_byte() {
    // Bytes equal their offsets; offset 5 is the last byte of this record.
    let record = IpsProbeRecord {
        offset: 0,
        len: 6,
        first: 99,
        last: 5,
    };
    let evidence = edge_evidence(&record, 12);
    assert_eq!(
        (evidence.comparable_records, evidence.untrimmed_records),
        (1, 1)
    );
}

#[test]
fn the_edge_rule_names_the_untrimmed_counts_of_the_other_orders() {
    let mut evidence = [N64OrderEvidence::default(); N64_ORDER_CANDIDATES];
    for (slot, untrimmed) in evidence.iter_mut().zip([0, 3, 5]) {
        slot.comparable_records = 8;
        slot.untrimmed_records = untrimmed;
    }
    let mut probe = N64OrderProbe {
        candidates: candidates(0),
        evidence,
        overlapping_records: false,
        records: 8,
        stored_checksum_writes: 0,
    };
    let decision = decide_n64_order(&probe);
    assert_eq!(decision.candidate(), Some(0));
    assert_eq!(
        decision.reason(),
        "every record edge differs from the big-endian bytes, against 3/5 untrimmed on the other orders"
    );

    probe.evidence[1].comparable_records = 7;
    let decision = decide_n64_order(&probe);
    assert_eq!(decision.candidate(), None);
    assert_eq!(
        decision.reason(),
        "too few records lie inside the input to compare edges"
    );
}
