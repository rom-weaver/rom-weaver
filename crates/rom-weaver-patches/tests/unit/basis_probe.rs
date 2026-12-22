use std::{fs, path::Path};

use rom_weaver_core::{PatchCreateRequest, PatchHandler};

use super::{
    BasisEvidence, BasisProbe, PatchBasis, accumulate_edges, decide_basis, probe_patch_basis,
};
use crate::{
    IPS,
    ips::{IpsPatchHandler, IpsProbeRecord},
    probe_reader::ProbeReader,
    test_support::{TestDir, captured_events, test_context_with_threads},
};

const HEADER_LEN: usize = 512;
const BODY_LEN: usize = 0x8000;

/// Deterministic pseudo-random ROM body. Real ROM data has enough entropy that
/// a record edge rarely matches the byte under it by chance; a body of zeros or
/// a repeating pattern would make every rule fire on coincidence.
fn rom_body(len: usize, seed: u64) -> Vec<u8> {
    let mut state = seed | 1;
    (0..len)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 24) as u8
        })
        .collect()
}

/// A ROM carrying a zeroed copier header, the case the whole module exists for.
fn headered_rom(seed: u64) -> Vec<u8> {
    let mut rom = vec![0_u8; HEADER_LEN];
    rom.extend_from_slice(&rom_body(BODY_LEN, seed));
    rom
}

fn build_ips(records: &[(u32, Vec<u8>)], truncate: Option<u32>) -> Vec<u8> {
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
    if let Some(truncate) = truncate {
        patch.extend_from_slice(&truncate.to_be_bytes()[1..]);
    }
    patch
}

/// Write a ROM and a patch into `temp`, then score the two bases.
fn decide(
    temp: &TestDir,
    rom: &[u8],
    patch: &[u8],
    header_len: usize,
    header_is_copier_junk: bool,
) -> Option<PatchBasis> {
    let rom_path = temp.child("rom.sfc");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, rom).expect("rom fixture");
    fs::write(&patch_path, patch).expect("patch fixture");
    probe_and_decide(&patch_path, &rom_path, header_len, header_is_copier_junk)
}

fn probe_and_decide(
    patch_path: &Path,
    rom_path: &Path,
    header_len: usize,
    header_is_copier_junk: bool,
) -> Option<PatchBasis> {
    let probe = probe_patch_basis(
        patch_path,
        rom_path,
        header_len as u64,
        header_is_copier_junk,
    )
    .expect("probe")
    .expect("patch is IPS and the header leaves a headerless candidate");
    decide_basis(&probe).basis()
}

#[test]
fn records_inside_the_copier_header_choose_the_headerless_basis() {
    // Copier headers are padding left by dumping hardware. A patch writing at
    // offset 0x10 was addressing ROM data, so its offsets skip the header.
    let temp = TestDir::new();
    let patch = build_ips(
        &[
            (0x10, vec![0xAA; 8]),
            (0x2000, vec![0xBB; 8]),
            (0x4000, vec![0xCC; 8]),
        ],
        None,
    );
    assert_eq!(
        decide(&temp, &headered_rom(1), &patch, HEADER_LEN, true),
        Some(PatchBasis::Headerless)
    );
}

#[test]
fn format_headers_do_not_trigger_the_header_write_rule() {
    // An iNES header is ROM data an author may legitimately edit, so a write
    // inside it proves nothing. With no other rule firing this stays undecided
    // rather than guessing.
    let temp = TestDir::new();
    let patch = build_ips(
        &[
            (0x04, vec![0xAA; 8]),
            (0x2000, vec![0xBB; 8]),
            (0x4000, vec![0xCC; 8]),
        ],
        None,
    );
    assert_eq!(decide(&temp, &headered_rom(2), &patch, 16, false), None);
}

#[test]
fn records_past_the_headerless_end_choose_the_raw_basis() {
    // The headerless candidate is shorter by the header, so only it can leave a
    // record starting past the end - bytes no patcher would leave unwritten.
    let temp = TestDir::new();
    let rom = headered_rom(3);
    let past_headerless_end = u32::try_from(BODY_LEN + 0x100).expect("offset fits");
    let patch = build_ips(&[(past_headerless_end, vec![0xAA; 8])], None);
    assert_eq!(
        decide(&temp, &rom, &patch, HEADER_LEN, true),
        Some(PatchBasis::Raw)
    );
}

#[test]
fn untrimmed_record_edges_rule_out_the_basis_they_match() {
    // A differ trims unchanged bytes off both ends of every record, so at the
    // right basis a record's edge bytes always differ from the source. Here
    // every record's edges differ from the headerless bytes, and several match
    // the raw bytes - a pattern only the wrong basis produces.
    let temp = TestDir::new();
    let rom = headered_rom(6);
    let record_len = 8_usize;
    let mut records = Vec::new();
    let mut matched_on_raw = 0;
    for index in 0..12_u32 {
        // Stay clear of the copier header so the header-write rule cannot fire
        // first, and well inside both candidates so both edges are comparable.
        let offset = 0x1000 + index * 0x200;
        let at = offset as usize;
        let raw_first = rom[at];
        let headerless_first = rom[HEADER_LEN + at];
        let headerless_last = rom[HEADER_LEN + at + record_len - 1];
        let mut data = vec![0_u8; record_len];
        // Two records deliberately reproduce the raw byte under their first
        // edge; the rest simply differ from both.
        data[0] = if matched_on_raw < 2 && raw_first != headerless_first {
            matched_on_raw += 1;
            raw_first
        } else {
            headerless_first ^ 0xFF
        };
        data[record_len - 1] = headerless_last ^ 0xFF;
        records.push((offset, data));
    }
    assert_eq!(matched_on_raw, 2, "fixture must plant two raw-edge matches");
    let patch = build_ips(&records, None);
    assert_eq!(
        decide(&temp, &rom, &patch, HEADER_LEN, true),
        Some(PatchBasis::Headerless)
    );
}

#[test]
fn a_patch_created_against_headerless_bytes_is_recognised_as_headerless() {
    // The end-to-end shape: author a patch the way a hacker does - against the
    // headerless ROM - then hand the probe the headered dump a user actually
    // has.
    let temp = TestDir::new();
    let body = rom_body(BODY_LEN, 7);
    let mut modified = body.clone();
    for (index, offset) in [0x40_usize, 0x1800, 0x3000, 0x6000].iter().enumerate() {
        modified[*offset..*offset + 16].copy_from_slice(&[0xE0 | index as u8; 16]);
    }

    let original_path = temp.child("original.sfc");
    let modified_path = temp.child("modified.sfc");
    let patch_path = temp.child("update.ips");
    fs::write(&original_path, &body).expect("original fixture");
    fs::write(&modified_path, &modified).expect("modified fixture");

    let handler = IpsPatchHandler::new(&IPS);
    handler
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

    let mut headered = vec![0_u8; HEADER_LEN];
    headered.extend_from_slice(&body);
    let rom_path = temp.child("dump.smc");
    fs::write(&rom_path, &headered).expect("dump fixture");

    assert_eq!(
        probe_and_decide(&patch_path, &rom_path, HEADER_LEN, true),
        Some(PatchBasis::Headerless)
    );
}

#[test]
fn a_patch_that_is_not_ips_is_not_probed() {
    let temp = TestDir::new();
    let rom_path = temp.child("rom.sfc");
    let patch_path = temp.child("update.bps");
    fs::write(&rom_path, headered_rom(8)).expect("rom fixture");
    fs::write(&patch_path, b"BPS1\0\0\0\0").expect("patch fixture");

    let probe = probe_patch_basis(&patch_path, &rom_path, HEADER_LEN as u64, true).expect("probe");
    assert!(probe.is_none());
}

#[test]
fn a_header_covering_the_whole_input_leaves_no_candidate() {
    let temp = TestDir::new();
    let rom_path = temp.child("rom.sfc");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, vec![0_u8; HEADER_LEN]).expect("rom fixture");
    fs::write(&patch_path, build_ips(&[(0x10, vec![0xAA; 4])], None)).expect("patch fixture");

    let probe = probe_patch_basis(&patch_path, &rom_path, HEADER_LEN as u64, true).expect("probe");
    assert!(probe.is_none());
}

#[test]
fn overlapping_records_void_the_edge_rule() {
    // The edge rule only describes records a trimming differ produced, and such
    // a differ never writes one byte twice. The same fixture as above, with the
    // records packed close enough to overlap, must decide nothing.
    let temp = TestDir::new();
    let rom = headered_rom(6);
    let record_len = 8_usize;
    let mut records = Vec::new();
    let mut matched_on_raw = 0;
    for index in 0..12_u32 {
        // Half a record apart, so every record shares bytes with its neighbour.
        let offset = 0x1000 + index * 4;
        let at = offset as usize;
        let raw_first = rom[at];
        let headerless_first = rom[HEADER_LEN + at];
        let headerless_last = rom[HEADER_LEN + at + record_len - 1];
        let mut data = vec![0_u8; record_len];
        data[0] = if matched_on_raw < 2 && raw_first != headerless_first {
            matched_on_raw += 1;
            raw_first
        } else {
            headerless_first ^ 0xFF
        };
        data[record_len - 1] = headerless_last ^ 0xFF;
        records.push((offset, data));
    }
    assert_eq!(matched_on_raw, 2, "fixture must plant two raw-edge matches");
    let patch = build_ips(&records, None);
    assert_eq!(decide(&temp, &rom, &patch, HEADER_LEN, true), None);
}

#[test]
fn overlap_after_the_edge_sample_cap_still_voids_the_edge_rule() {
    let temp = TestDir::new();
    let rom = headered_rom(9);
    let mut records = Vec::with_capacity(4097);
    for index in 0..4096_u32 {
        records.push((0x1000 + index * 4, vec![0xAA]));
    }
    records.push((0x1000, vec![0xBB]));

    let patch = build_ips(&records, None);
    let rom_path = temp.child("rom.sfc");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, &rom).expect("rom fixture");
    fs::write(&patch_path, patch).expect("patch fixture");
    let probe = probe_patch_basis(&patch_path, &rom_path, HEADER_LEN as u64, true)
        .expect("probe")
        .expect("patch is IPS and the header leaves a headerless candidate");
    assert!(probe.overlapping_records);
    assert!(decide_basis(&probe).basis().is_none());
}

/// A probe whose two candidates carry the same edge counts, so no rule fires
/// unless a test changes one of the fields.
fn alike_probe(records: usize, untrimmed: usize) -> BasisProbe {
    let evidence = BasisEvidence {
        source_len: 0x8000,
        comparable_records: records,
        untrimmed_records: untrimmed,
        ..BasisEvidence::default()
    };
    BasisProbe {
        raw: evidence,
        headerless: evidence,
        records,
        overlapping_records: false,
        header_is_copier_junk: true,
    }
}

#[test]
fn basis_labels_name_the_two_candidates() {
    assert_eq!(PatchBasis::Raw.label(), "raw");
    assert_eq!(PatchBasis::Headerless.label(), "headerless");
}

#[test]
fn a_patch_with_no_records_decides_nothing() {
    let decision = decide_basis(&alike_probe(0, 0));

    assert_eq!(decision.basis(), None);
    assert_eq!(decision.reason(), "patch has no records");
}

#[test]
fn edges_that_look_alike_on_both_candidates_decide_nothing() {
    let decision = decide_basis(&alike_probe(12, 3));

    assert_eq!(decision.basis(), None);
    assert_eq!(
        decision.reason(),
        "record edges look alike on both candidates (3 raw, 3 headerless untrimmed)"
    );
}

#[test]
fn a_decided_basis_reports_the_rule_that_fired() {
    let mut probe = alike_probe(12, 0);
    probe.headerless.untrimmed_records = 4;

    let decision = decide_basis(&probe);
    assert_eq!(decision.basis(), Some(PatchBasis::Raw));
    assert_eq!(
        decision.reason(),
        "every record edge differs from the raw bytes, against 4 untrimmed on the other candidate"
    );
}

#[test]
fn gap_records_on_the_shorter_candidate_choose_the_raw_basis() {
    let mut probe = alike_probe(12, 0);
    probe.headerless.gap_records = 2;

    let decision = decide_basis(&probe);
    assert_eq!(decision.basis(), Some(PatchBasis::Raw));
    assert_eq!(
        decision.reason(),
        "2 record(s) start past the end of the headerless bytes"
    );
}

#[test]
fn too_few_comparable_records_leaves_the_edge_rule_silent() {
    let decision = decide_basis(&alike_probe(4, 0));

    assert_eq!(decision.basis(), None);
    assert_eq!(
        decision.reason(),
        "too few records lie inside both candidates to compare edges"
    );
}

#[test]
fn the_edge_rule_needs_eight_comparable_records_on_each_candidate() {
    for (raw_records, headerless_records) in [(7, 8), (8, 7), (0, 8), (8, 0)] {
        let mut probe = alike_probe(8, 0);
        probe.raw.comparable_records = raw_records;
        probe.headerless.comparable_records = headerless_records;
        probe.headerless.untrimmed_records = 4;
        let decision = decide_basis(&probe);
        assert_eq!(decision.basis(), None, "{raw_records}/{headerless_records}");
        assert_eq!(
            decision.reason(),
            "too few records lie inside both candidates to compare edges"
        );
    }

    let mut probe = alike_probe(8, 0);
    probe.headerless.untrimmed_records = 4;
    assert_eq!(decide_basis(&probe).basis(), Some(PatchBasis::Raw));
}

#[test]
fn only_the_first_4096_records_are_compared_for_edges() {
    let temp = TestDir::new();
    let rom = headered_rom(11);
    let records: Vec<(u32, Vec<u8>)> = (0..4097_u32)
        .map(|index| (0x1000 + index * 4, vec![0xAA]))
        .collect();
    let rom_path = temp.child("rom.sfc");
    let patch_path = temp.child("update.ips");
    fs::write(&rom_path, &rom).expect("rom fixture");
    fs::write(&patch_path, build_ips(&records, None)).expect("patch fixture");

    let probe = probe_patch_basis(&patch_path, &rom_path, HEADER_LEN as u64, true)
        .expect("probe")
        .expect("patch is IPS and the header leaves a headerless candidate");
    assert_eq!(probe.records, 4097);
    assert_eq!(probe.raw.comparable_records, 4096);
    assert_eq!(probe.headerless.comparable_records, 4096);
}

#[test]
fn the_sampling_notice_is_logged_only_when_records_exceed_the_comparison_cap() {
    let rom = headered_rom(12);
    for (record_count, logged) in [(3_u32, false), (4096, false), (4097, true)] {
        let temp = TestDir::new();
        let records: Vec<(u32, Vec<u8>)> = (0..record_count)
            .map(|index| (0x1000 + index * 4, vec![0xAA]))
            .collect();
        let rom_path = temp.child("rom.sfc");
        let patch_path = temp.child("update.ips");
        fs::write(&rom_path, &rom).expect("rom fixture");
        fs::write(&patch_path, build_ips(&records, None)).expect("patch fixture");

        let (probe, events) =
            captured_events(|| probe_patch_basis(&patch_path, &rom_path, HEADER_LEN as u64, true));
        probe.expect("probe").expect("patch is IPS");
        assert_eq!(
            events
                .iter()
                .any(|event| event.contains("comparing only the first records")),
            logged,
            "{record_count} records: {events:?}"
        );
    }
}

fn evidence_for(source_len: u64) -> BasisEvidence {
    BasisEvidence {
        source_len,
        ..BasisEvidence::default()
    }
}

fn record(offset: u64, len: u64, first: u8, last: u8) -> IpsProbeRecord {
    IpsProbeRecord {
        offset,
        len,
        first,
        last,
    }
}

/// Probes a 14-byte ROM with a 4-byte header (raw source 14 bytes, headerless 10) patched by one
/// record of `len` bytes at `offset`, with `first` and `last` as its edge bytes.
fn probe_one_record(offset: u32, len: usize, first: u8, last: u8, rom: &[u8]) -> BasisProbe {
    let temp = TestDir::new();
    let rom_path = temp.child("rom.sfc");
    let patch_path = temp.child("update.ips");
    let mut data = vec![0xEE; len];
    data[0] = first;
    data[len - 1] = last;
    fs::write(&rom_path, rom).expect("rom fixture");
    fs::write(&patch_path, build_ips(&[(offset, data)], None)).expect("patch fixture");
    probe_patch_basis(&patch_path, &rom_path, 4, true)
        .expect("probe")
        .expect("patch is IPS and the header leaves a headerless candidate")
}

#[test]
fn geometry_counts_gaps_past_the_end_and_writes_below_the_header() {
    let rom = [0u8; 14];
    // (offset, raw gaps, raw header writes, headerless gaps)
    for (offset, raw_gaps, raw_header_writes, headerless_gaps) in [
        (3, 0, 1, 0),
        (4, 0, 0, 0),
        (10, 0, 0, 0),
        (11, 0, 0, 1),
        (14, 0, 0, 1),
        (15, 1, 0, 1),
    ] {
        let probe = probe_one_record(offset, 1, 0, 0, &rom);
        assert_eq!(
            (
                probe.raw.gap_records,
                probe.raw.header_writes,
                probe.headerless.gap_records,
                probe.headerless.header_writes,
            ),
            (raw_gaps, raw_header_writes, headerless_gaps, 0),
            "offset {offset}"
        );
    }
}

#[test]
fn edges_compare_only_records_wholly_inside_the_source() {
    let temp = TestDir::new();
    let path = temp.child("source.bin");
    fs::write(&path, [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]).expect("fixture");
    let mut source = ProbeReader::open(&path).expect("open");

    let mut evidence = evidence_for(10);
    // Ends exactly at the source end: comparable, last byte 19 matches.
    accumulate_edges(&mut evidence, &record(8, 2, 0, 19), 0, &mut source).expect("edges");
    assert_eq!(
        (evidence.comparable_records, evidence.untrimmed_records),
        (1, 1)
    );
    // One byte past the end: skipped.
    accumulate_edges(&mut evidence, &record(9, 2, 19, 19), 0, &mut source).expect("edges");
    assert_eq!(
        (evidence.comparable_records, evidence.untrimmed_records),
        (1, 1)
    );
    // Zero-length record: skipped.
    accumulate_edges(&mut evidence, &record(5, 0, 15, 15), 0, &mut source).expect("edges");
    assert_eq!(
        (evidence.comparable_records, evidence.untrimmed_records),
        (1, 1)
    );
}

#[test]
fn edges_read_the_first_and_last_byte_of_the_record_span() {
    // Byte i of the 12-byte ROM is 10 + i; the headerless candidate starts 2 bytes in.
    let rom: Vec<u8> = (10..22).collect();
    let untrimmed = |offset, len, first, last| {
        let temp = TestDir::new();
        let rom_path = temp.child("rom.sfc");
        let patch_path = temp.child("update.ips");
        let mut data = vec![0xEE; len];
        data[0] = first;
        data[len - 1] = last;
        fs::write(&rom_path, &rom).expect("rom fixture");
        fs::write(&patch_path, build_ips(&[(offset, data)], None)).expect("patch fixture");
        let probe = probe_patch_basis(&patch_path, &rom_path, 2, true)
            .expect("probe")
            .expect("probe applies");
        (
            probe.raw.untrimmed_records,
            probe.headerless.untrimmed_records,
        )
    };
    // Record spans 2..5: only the last byte (14 at offset 4) matches the raw ROM.
    assert_eq!(untrimmed(2, 3, 0, 14), (1, 0));
    // Neither edge matches the bytes just outside or inside the span.
    assert_eq!(untrimmed(2, 3, 13, 15), (0, 0));
    // The headerless candidate shifts the span: offsets 1..3 land on file bytes 3..5.
    assert_eq!(untrimmed(1, 2, 0, 14), (0, 1));
}
