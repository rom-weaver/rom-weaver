use std::{
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};

use rom_weaver_core::{
    DEFAULT_BLOCK_CACHE_MAX_BLOCKS, DEFAULT_BLOCK_CACHE_SIZE_BYTES, PatchApplyRequest,
    PatchCreateRequest, PatchHandler, PatchValidateRequest, ProbeConfidence, RomWeaverError,
    SharedBlockCacheReader, ThreadCapability, UnsupportedOp,
};

use super::{
    HdiffCompression, HdiffPatchHandler, HdiffSf20RleDecoder, ParsedHdiff13, ParsedHdiffSf20,
    build_uncompressed_hdiff13_patch, decode_hdiff_varint, hdiff13_apply_thread_capability,
    hdiffsf20_apply_thread_capability, read_rle_varint, read_u8_slice, read_var_u64,
    read_var_u64_tagged_slice, write_var_u64,
};
use crate::{
    HDIFFPATCH,
    test_support::{TestDir, finishes_within_deadline, test_context_with_threads, with_temp_file},
};

/// The bytes of a patch, and what the shipped parser read from a file that holds them.
struct ParsedPatchFile {
    bytes: Vec<u8>,
    variant: super::ParsedPatchVariant,
}

fn parse_hdiff_patch_view(bytes: &[u8]) -> rom_weaver_core::Result<super::ParsedPatchVariant> {
    with_temp_file(bytes, super::parse_hdiff_patch_file)
}

fn parse_hdiff_patch_bytes(bytes: Vec<u8>) -> rom_weaver_core::Result<ParsedPatchFile> {
    let variant = parse_hdiff_patch_view(&bytes)?;
    Ok(ParsedPatchFile { bytes, variant })
}

/// Source data in a file, which the cached reader opens at its first read.
struct OldDataFile {
    data: super::HdiffOldData,
    _temp: TestDir,
}

impl std::ops::Deref for OldDataFile {
    type Target = super::HdiffOldData;

    fn deref(&self) -> &Self::Target {
        &self.data
    }
}

fn old_data(bytes: &[u8]) -> OldDataFile {
    let temp = TestDir::new();
    let path = temp.child("source.bin");
    fs::write(&path, bytes).expect("source file");
    let data = super::HdiffOldData::from_path(&path).expect("source reader");
    OldDataFile { data, _temp: temp }
}

/// Runs `read` with a reader over a file that holds `bytes`, as an apply reads its patch.
fn with_patch_reader<T>(
    bytes: &[u8],
    read: impl FnOnce(&Arc<SharedBlockCacheReader>, u64) -> T,
) -> T {
    with_temp_file(bytes, |path| {
        let reader = SharedBlockCacheReader::open(
            path,
            DEFAULT_BLOCK_CACHE_SIZE_BYTES,
            DEFAULT_BLOCK_CACHE_MAX_BLOCKS,
        )
        .expect("patch file");
        read(&Arc::new(reader), bytes.len() as u64)
    })
}

fn read_hdiff13_chunks(
    patch: &[u8],
    header: &ParsedHdiff13,
    parallel_chunks: bool,
) -> rom_weaver_core::Result<super::Hdiff13Chunks> {
    with_patch_reader(patch, |reader, patch_len| {
        super::read_hdiff13_chunks_from_patch_reader(reader, patch_len, header, parallel_chunks)
    })
}

fn apply_hdiff13_with_chunk_parallelism(
    old_data: &super::HdiffOldData,
    patch: &[u8],
    header: &ParsedHdiff13,
    parallel_chunks: bool,
) -> rom_weaver_core::Result<Vec<u8>> {
    let chunks = read_hdiff13_chunks(patch, header, parallel_chunks)?;
    let mut output = Vec::new();
    super::apply_hdiff13_with_chunks(old_data, header, chunks, &mut output)?;
    Ok(output)
}

fn apply_hdiff13(
    old: &[u8],
    patch: &[u8],
    header: &ParsedHdiff13,
) -> rom_weaver_core::Result<Vec<u8>> {
    apply_hdiff13_with_chunk_parallelism(&old_data(old), patch, header, false)
}

fn read_hdiffsf20_diff(patch: &[u8], header: &ParsedHdiffSf20) -> rom_weaver_core::Result<Vec<u8>> {
    with_patch_reader(patch, |reader, patch_len| {
        super::read_hdiffsf20_diff_from_patch_reader(reader, patch_len, header)
    })
}

fn apply_hdiffsf20_with_step_parallelism(
    old_data: &super::HdiffOldData,
    patch: &[u8],
    header: &ParsedHdiffSf20,
    enable_parallel_steps: bool,
) -> rom_weaver_core::Result<super::HdiffSf20ApplyOutput> {
    with_patch_reader(patch, |reader, patch_len| {
        super::apply_hdiffsf20_with_step_parallelism_from_reader(
            old_data,
            reader,
            patch_len,
            header,
            enable_parallel_steps,
        )
    })
}

fn apply_hdiffsf20(
    old: &[u8],
    patch: &[u8],
    header: &ParsedHdiffSf20,
) -> rom_weaver_core::Result<Vec<u8>> {
    Ok(apply_hdiffsf20_with_step_parallelism(&old_data(old), patch, header, false)?.output)
}

fn read_hdiff_chunk(
    patch: &[u8],
    start: usize,
    plain_size: u64,
    compressed_size: u64,
    compression: HdiffCompression,
    label: &'static str,
) -> rom_weaver_core::Result<Vec<u8>> {
    with_patch_reader(patch, |reader, patch_len| {
        super::read_hdiff_chunk_from_reader(
            reader,
            patch_len,
            start,
            plain_size,
            compressed_size,
            compression,
            label,
        )
    })
}

#[test]
fn create_is_reported_as_unsupported() {
    let temp = TestDir::new();
    let patch_path = temp.child("update.hdiff");
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    fs::write(&source_path, b"source").expect("source");
    fs::write(&target_path, b"target").expect("target");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path.clone(),
                output: patch_path.clone(),
                format: "hdiffpatch".into(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("create report");

    assert_eq!(report.status, rom_weaver_core::OperationStatus::Unsupported);
    assert!(
        report.label.contains("patch creation is disabled"),
        "unexpected label: {}",
        report.label
    );
}

#[test]
fn parse_reports_hdiff13_details() {
    let temp = TestDir::new();
    let patch_path = temp.child("probe.hdiff");

    let patch = build_uncompressed_hdiff13_patch(b"old", b"newer bytes").expect("patch");
    fs::write(&patch_path, patch).expect("fixture");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");

    assert!(report.label.contains("HDIFF13"));
    assert!(report.label.contains("cover_count=0"));
}

#[test]
fn apply_rejects_source_size_mismatch() {
    let temp = TestDir::new();
    let patch = build_uncompressed_hdiff13_patch(b"old-size", b"patched").expect("patch");

    let patch_path = temp.child("mismatch.hdiff");
    let input_path = temp.child("input.bin");
    let output_path = temp.child("output.bin");

    fs::write(&patch_path, patch).expect("patch");
    fs::write(&input_path, b"tiny").expect("input");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("mismatch");

    assert!(error.to_string().contains("input size mismatch; expected"));
}

#[test]
fn validate_checks_the_patch_without_writing_output() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.hdiff");

    let source = b"source bytes";
    fs::write(&input_path, source).expect("input");
    fs::write(
        &patch_path,
        build_uncompressed_hdiff13_patch(source, b"patched bytes").expect("patch bytes"),
    )
    .expect("patch");

    let report = HdiffPatchHandler::new(&HDIFFPATCH)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("validate");

    assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
    assert!(report.label.contains("validated HDiffPatch/HPatchZ patch"));
}

#[test]
fn apply_hdiff13_zero_cover_round_trip() {
    let old = b"hello old world";
    let new = b"completely new bytes";
    let patch = build_uncompressed_hdiff13_patch(old, new).expect("patch");
    let parsed = parse_hdiff_patch_bytes(patch).expect("parse");

    let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
        panic!("expected hdiff13");
    };

    let output = apply_hdiff13(old, &parsed.bytes, &header).expect("apply");
    assert_eq!(output, new);
}

/// The rle control stream `hdiffz` writes for output that is entirely `new_data_diff`:
/// one rle0 run over every output byte.
fn rle0_ctrl_spanning(len: usize) -> Vec<u8> {
    let mut ctrl = Vec::new();
    super::write_rle_ctrl(&mut ctrl, 0, u64::try_from(len).expect("run length"));
    ctrl
}

fn build_zstd_hdiff13_patch(old: &[u8], new: &[u8]) -> Vec<u8> {
    let compressed = rom_weaver_core::codecs::encode_zstd(new, 3).expect("zstd encode");
    assert!(
        compressed.len() < new.len(),
        "fixture should be compressible"
    );

    let rle_ctrl = rle0_ctrl_spanning(new.len());
    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&zstd");
    patch.push(0);

    write_var_u64(&mut patch, u64::try_from(new.len()).expect("new size"));
    write_var_u64(&mut patch, u64::try_from(old.len()).expect("old size"));
    write_var_u64(&mut patch, 0); // cover_count
    write_var_u64(&mut patch, 0); // cover_buf_size
    write_var_u64(&mut patch, 0); // compress_cover_buf_size
    write_var_u64(&mut patch, rle_ctrl.len() as u64);
    write_var_u64(&mut patch, 0); // compress_rle_ctrl_buf_size
    write_var_u64(&mut patch, 0); // rle_code_buf_size
    write_var_u64(&mut patch, 0); // compress_rle_code_buf_size
    write_var_u64(&mut patch, u64::try_from(new.len()).expect("new diff size"));
    write_var_u64(
        &mut patch,
        u64::try_from(compressed.len()).expect("compressed size"),
    );
    patch.extend_from_slice(&rle_ctrl);
    patch.extend_from_slice(&compressed);

    patch
}

fn build_identity_hdiff13_patch_with_cover_and_rle(source: &[u8]) -> Vec<u8> {
    let source_len = u64::try_from(source.len()).expect("source size");
    let mut cover = Vec::new();
    cover.push(0); // old sign=0, old_delta=0
    write_var_u64(&mut cover, 0); // copy_length
    write_var_u64(&mut cover, source_len); // cover_length

    let mut rle_ctrl = Vec::new();
    super::write_rle_ctrl(&mut rle_ctrl, 3, 1); // unrle copy, length 1
    super::write_rle_ctrl(&mut rle_ctrl, 0, source_len - 1); // rle0 for the rest

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&nocomp");
    patch.push(0);
    write_var_u64(&mut patch, source_len); // new_data_size
    write_var_u64(&mut patch, source_len); // old_data_size
    write_var_u64(&mut patch, 1); // cover_count
    write_var_u64(&mut patch, u64::try_from(cover.len()).expect("cover size"));
    write_var_u64(&mut patch, 0); // compress_cover_buf_size
    write_var_u64(&mut patch, rle_ctrl.len() as u64);
    write_var_u64(&mut patch, 0); // compress_rle_ctrl_buf_size
    write_var_u64(&mut patch, 1); // rle_code_buf_size
    write_var_u64(&mut patch, 0); // compress_rle_code_buf_size
    write_var_u64(&mut patch, 0); // new_data_diff_size
    write_var_u64(&mut patch, 0); // compress_new_data_diff_size
    patch.extend_from_slice(&cover);
    patch.extend_from_slice(&rle_ctrl);
    patch.push(0x00); // copy byte: add 0, leaves the first byte unchanged
    patch
}

fn append_sf20_zero_delta_cover(out: &mut Vec<u8>, cover_len: usize) {
    out.push(0); // old sign=0, old_delta=0
    write_var_u64(out, 0); // new_gap
    write_var_u64(out, u64::try_from(cover_len).expect("cover len"));
}

fn build_hdiffsf20_nocomp_identity_two_steps(source: &[u8]) -> Vec<u8> {
    assert!(source.len() >= 2, "fixture requires at least two bytes");
    let split = source.len() / 2;
    let tail = source.len() - split;
    assert!(split > 0 && tail > 0, "fixture split invalid");

    let mut payload = Vec::new();

    let mut cover1 = Vec::new();
    append_sf20_zero_delta_cover(&mut cover1, split);
    let mut rle1 = Vec::new();
    write_var_u64(&mut rle1, u64::try_from(split).expect("split"));
    write_var_u64(
        &mut payload,
        u64::try_from(cover1.len()).expect("cover1 len"),
    );
    write_var_u64(&mut payload, u64::try_from(rle1.len()).expect("rle1 len"));
    payload.extend_from_slice(&cover1);
    payload.extend_from_slice(&rle1);

    let mut cover2 = Vec::new();
    append_sf20_zero_delta_cover(&mut cover2, tail);
    let mut rle2 = Vec::new();
    write_var_u64(&mut rle2, u64::try_from(tail).expect("tail"));
    write_var_u64(
        &mut payload,
        u64::try_from(cover2.len()).expect("cover2 len"),
    );
    write_var_u64(&mut payload, u64::try_from(rle2.len()).expect("rle2 len"));
    payload.extend_from_slice(&cover2);
    payload.extend_from_slice(&rle2);

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFFSF20&nocomp");
    patch.push(0);
    write_var_u64(&mut patch, u64::try_from(source.len()).expect("new size"));
    write_var_u64(&mut patch, u64::try_from(source.len()).expect("old size"));
    write_var_u64(&mut patch, 2); // cover_count
    write_var_u64(&mut patch, 256); // step_mem_size
    write_var_u64(
        &mut patch,
        u64::try_from(payload.len()).expect("payload size"),
    );
    write_var_u64(&mut patch, 0); // compressed_size
    patch.extend_from_slice(&payload);
    patch
}

fn build_hdiffsf20_nocomp_identity_single_step_two_covers(source: &[u8]) -> Vec<u8> {
    assert!(source.len() >= 2, "fixture requires at least two bytes");
    let split = source.len() / 2;
    let tail = source.len() - split;
    assert!(split > 0 && tail > 0, "fixture split invalid");

    let mut cover = Vec::new();
    append_sf20_zero_delta_cover(&mut cover, split);
    append_sf20_zero_delta_cover(&mut cover, tail);

    let mut rle = Vec::new();
    write_var_u64(&mut rle, u64::try_from(split).expect("split"));
    write_var_u64(&mut rle, 0); // len_value for the second cover transition
    write_var_u64(&mut rle, u64::try_from(tail).expect("tail"));

    let mut payload = Vec::new();
    write_var_u64(&mut payload, u64::try_from(cover.len()).expect("cover len"));
    write_var_u64(&mut payload, u64::try_from(rle.len()).expect("rle len"));
    payload.extend_from_slice(&cover);
    payload.extend_from_slice(&rle);

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFFSF20&nocomp");
    patch.push(0);
    write_var_u64(&mut patch, u64::try_from(source.len()).expect("new size"));
    write_var_u64(&mut patch, u64::try_from(source.len()).expect("old size"));
    write_var_u64(&mut patch, 2); // cover_count
    write_var_u64(&mut patch, 256); // step_mem_size
    write_var_u64(
        &mut patch,
        u64::try_from(payload.len()).expect("payload size"),
    );
    write_var_u64(&mut patch, 0); // compressed_size
    patch.extend_from_slice(&payload);
    patch
}

#[test]
fn apply_hdiff13_zstd_zero_cover_round_trip() {
    let old = b"01234567890123456789";
    let new = b"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    let patch = build_zstd_hdiff13_patch(old, new);
    let parsed = parse_hdiff_patch_bytes(patch).expect("parse");

    let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
        panic!("expected hdiff13");
    };
    assert_eq!(header.compression.as_str(), "zstd");

    let output = apply_hdiff13(old, &parsed.bytes, &header).expect("apply");
    assert_eq!(output, new);
}

#[test]
fn apply_reports_parallel_execution_for_multi_chunk_hdiff13() {
    let temp = TestDir::new();
    let input_path = temp.child("source.bin");
    let patch_path = temp.child("patch.hdiff");
    let output_path = temp.child("output.bin");

    let source = vec![0x5au8; 1024];
    let patch = build_identity_hdiff13_patch_with_cover_and_rle(&source);
    fs::write(&input_path, &source).expect("source");
    fs::write(&patch_path, patch).expect("patch");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("apply");

    let execution = report.thread_execution.expect("thread execution");
    assert!(execution.used_parallelism);
    assert!(execution.effective_threads > 1);
    assert_eq!(fs::read(output_path).expect("output"), source);
}

#[test]
fn apply_reports_single_thread_execution_when_no_chunk_has_data() {
    let temp = TestDir::new();
    let input_path = temp.child("source.bin");
    let patch_path = temp.child("patch.hdiff");
    let output_path = temp.child("output.bin");

    let source = b"input bytes".to_vec();
    let output = Vec::new();
    let patch = build_uncompressed_hdiff13_patch(&source, &output).expect("patch");
    fs::write(&input_path, &source).expect("source");
    fs::write(&patch_path, patch).expect("patch");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path.clone(),
            },
            &test_context_with_threads(&temp, 8),
        )
        .expect("apply");

    let execution = report.thread_execution.expect("thread execution");
    assert_eq!(execution.effective_threads, 1);
    assert!(!execution.used_parallelism);
    assert_eq!(fs::read(output_path).expect("output"), output);
}

#[test]
fn apply_hdiffsf20_reports_parallel_execution_for_multi_step_patch() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let input_path = temp.child("source.bin");
        let patch_path = temp.child("patch.hpatchz");
        let output_path = temp.child("output.bin");
        let source = vec![0x5au8; 1024];
        fs::write(&input_path, &source).expect("source");
        fs::write(
            &patch_path,
            build_hdiffsf20_nocomp_identity_two_steps(&source),
        )
        .expect("patch");

        let handler = HdiffPatchHandler::new(&HDIFFPATCH);
        let report = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 8),
            )
            .expect("apply");

        let execution = report.thread_execution.expect("thread execution");
        assert!(execution.used_parallelism);
        assert!(execution.effective_threads > 1);
        assert_eq!(fs::read(output_path).expect("output"), source);
    });
}

#[test]
fn apply_hdiffsf20_reports_parallel_fallback_for_single_step_patch() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let input_path = temp.child("source.bin");
        let patch_path = temp.child("patch.hpatchz");
        let output_path = temp.child("output.bin");
        let source = vec![0x33u8; 1024];
        fs::write(&input_path, &source).expect("source");
        fs::write(
            &patch_path,
            build_hdiffsf20_nocomp_identity_single_step_two_covers(&source),
        )
        .expect("patch");

        let handler = HdiffPatchHandler::new(&HDIFFPATCH);
        let report = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 8),
            )
            .expect("apply");

        let execution = report.thread_execution.expect("thread execution");
        assert!(!execution.used_parallelism);
        assert!(execution.thread_fallback);
        assert!(
            execution
                .thread_fallback_reason
                .as_deref()
                .unwrap_or_default()
                .contains("no independent step-level parallel work")
        );
        assert_eq!(execution.effective_threads, 1);
        assert_eq!(fs::read(output_path).expect("output"), source);
    });
}

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("fixtures")
        .join("hdiffpatch")
        .join(name)
}

#[test]
fn apply_upstream_hdiff13_codec_fixtures() {
    let source = fs::read(fixture_path("source.bin")).expect("source fixture");
    let expected = fs::read(fixture_path("target.bin")).expect("target fixture");
    let fixtures = [
        ("upstream-hdiff13-zstd.hdiff", "zstd"),
        ("upstream-hdiff13-zlib.hdiff", "zlib"),
        ("upstream-hdiff13-bz2.hdiff", "bz2"),
        ("upstream-hdiff13-lzma.hdiff", "lzma"),
        ("upstream-hdiff13-lzma2.hdiff", "lzma2"),
    ];

    for (fixture, compression) in fixtures {
        let patch = fs::read(fixture_path(fixture)).expect("patch fixture");
        let parsed = parse_hdiff_patch_bytes(patch).expect("parse fixture");
        let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
            panic!("expected HDIFF13 variant for {fixture}");
        };

        assert_eq!(header.compression.as_str(), compression);
        let output = apply_hdiff13(&source, &parsed.bytes, &header)
            .unwrap_or_else(|error| panic!("failed to apply {fixture}: {error}"));
        assert_eq!(output, expected, "unexpected output for {fixture}");
    }
}

#[test]
fn apply_upstream_hdiffsf20_zstd_fixture() {
    finishes_within_deadline(|| {
        let source = fs::read(fixture_path("source.bin")).expect("source fixture");
        let expected = fs::read(fixture_path("target.bin")).expect("target fixture");
        let patch = fs::read(fixture_path("upstream-hdiffsf20-zstd.hpatchz")).expect("fixture");
        let parsed = parse_hdiff_patch_bytes(patch).expect("parse fixture");

        let super::ParsedPatchVariant::SingleStream20(header) = parsed.variant else {
            panic!("expected HDIFFSF20 variant");
        };
        assert_eq!(header.compression.as_str(), "zstd");

        let output = apply_hdiffsf20(&source, &parsed.bytes, &header).expect("apply");
        assert_eq!(output, expected);

        // The handler reads the compressor name through the file parser.
        for threads in [1, 4] {
            let output = apply_patch_file(
                &fixture_path("source.bin"),
                &fixture_path("upstream-hdiffsf20-zstd.hpatchz"),
                threads,
            )
            .unwrap_or_else(|error| panic!("{threads} thread(s): {error}"));
            assert_eq!(output, expected, "{threads} thread(s)");
        }
    });
}

#[test]
fn capabilities_mark_threaded_output_with_create_disabled() {
    let capabilities = HdiffPatchHandler::new(&HDIFFPATCH).capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(!capabilities.create);
    assert!(!capabilities.threaded_scan);
    assert!(!capabilities.threaded_diff);
    assert!(capabilities.threaded_output);
}

fn bzip2_encode(payload: &[u8]) -> Vec<u8> {
    use std::io::Write;

    use bzip2::{Compression, write::BzEncoder};

    let mut encoder = BzEncoder::new(Vec::new(), Compression::new(9));
    encoder.write_all(payload).expect("bzip2 write");
    encoder.finish().expect("bzip2 finish")
}

fn build_bz2_hdiff13_patch(old: &[u8], new: &[u8]) -> Vec<u8> {
    let compressed = bzip2_encode(new);

    let rle_ctrl = rle0_ctrl_spanning(new.len());
    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&bz2");
    patch.push(0);

    write_var_u64(&mut patch, u64::try_from(new.len()).expect("new size"));
    write_var_u64(&mut patch, u64::try_from(old.len()).expect("old size"));
    write_var_u64(&mut patch, 0); // cover_count
    write_var_u64(&mut patch, 0); // cover_buf_size
    write_var_u64(&mut patch, 0); // compress_cover_buf_size
    write_var_u64(&mut patch, rle_ctrl.len() as u64);
    write_var_u64(&mut patch, 0); // compress_rle_ctrl_buf_size
    write_var_u64(&mut patch, 0); // rle_code_buf_size
    write_var_u64(&mut patch, 0); // compress_rle_code_buf_size
    write_var_u64(&mut patch, u64::try_from(new.len()).expect("new diff size"));
    write_var_u64(
        &mut patch,
        u64::try_from(compressed.len()).expect("compressed size"),
    );
    patch.extend_from_slice(&rle_ctrl);
    patch.extend_from_slice(&compressed);
    patch
}

#[test]
fn apply_hdiff13_bz2_zero_cover_round_trip() {
    let old = b"01234567890123456789";
    let new = b"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
    let patch = build_bz2_hdiff13_patch(old, new);
    let parsed = parse_hdiff_patch_bytes(patch).expect("parse");

    let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
        panic!("expected hdiff13");
    };
    assert_eq!(header.compression.as_str(), "bz2");

    let output = apply_hdiff13(old, &parsed.bytes, &header).expect("apply");
    assert_eq!(output, new);
}

fn build_hdiff13_single_cover_with_rle(
    old_len: usize,
    new_len: usize,
    cover_length: u64,
    rle_ctrl: &[u8],
    rle_code: &[u8],
) -> Vec<u8> {
    let mut cover = Vec::new();
    cover.push(0); // old sign=0, old_delta=0
    write_var_u64(&mut cover, 0); // copy_length
    write_var_u64(&mut cover, cover_length); // cover_length

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&nocomp");
    patch.push(0);
    write_var_u64(&mut patch, u64::try_from(new_len).expect("new size"));
    write_var_u64(&mut patch, u64::try_from(old_len).expect("old size"));
    write_var_u64(&mut patch, 1); // cover_count
    write_var_u64(&mut patch, u64::try_from(cover.len()).expect("cover size"));
    write_var_u64(&mut patch, 0); // compress_cover_buf_size
    write_var_u64(
        &mut patch,
        u64::try_from(rle_ctrl.len()).expect("rle ctrl size"),
    );
    write_var_u64(&mut patch, 0); // compress_rle_ctrl_buf_size
    write_var_u64(
        &mut patch,
        u64::try_from(rle_code.len()).expect("rle code size"),
    );
    write_var_u64(&mut patch, 0); // compress_rle_code_buf_size
    write_var_u64(&mut patch, 0); // new_data_diff_size
    write_var_u64(&mut patch, 0); // compress_new_data_diff_size
    patch.extend_from_slice(&cover);
    patch.extend_from_slice(rle_ctrl);
    patch.extend_from_slice(rle_code);
    patch
}

#[test]
fn apply_hdiff13_rle_explicit_set_value_adds_constant_to_cover() {
    // rle ctrl byte 0x83 => rle_type=2 (set from rle_code), length=4; rle_code
    // delta of 1 is added to every covered byte.
    let old = b"ABCD";
    let patch = build_hdiff13_single_cover_with_rle(
        old.len(),
        old.len(),
        u64::try_from(old.len()).expect("cover length"),
        &[0x83],
        &[1],
    );
    let parsed = parse_hdiff_patch_bytes(patch).expect("parse");

    let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
        panic!("expected hdiff13");
    };

    let output = apply_hdiff13(old, &parsed.bytes, &header).expect("apply");
    assert_eq!(output, b"BCDE");
}

#[test]
fn apply_hdiff13_rle_implicit_set_value_wraps_cover_bytes() {
    // rle ctrl byte 0x43 => rle_type=1 (implicit set_value = 0u8.wrapping_sub(1)
    // = 255), length=4; adding 255 wrapping subtracts one from every byte. No
    // rle_code is consumed for the implicit-value path.
    let old = b"BCDE";
    let patch = build_hdiff13_single_cover_with_rle(
        old.len(),
        old.len(),
        u64::try_from(old.len()).expect("cover length"),
        &[0x43],
        &[],
    );
    let parsed = parse_hdiff_patch_bytes(patch).expect("parse");

    let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
        panic!("expected hdiff13");
    };

    let output = apply_hdiff13(old, &parsed.bytes, &header).expect("apply");
    assert_eq!(output, b"ABCD");
}

fn build_hdiffsf20_single_cover_value_rle(source: &[u8], deltas: &[u8]) -> Vec<u8> {
    assert_eq!(
        source.len(),
        deltas.len(),
        "value-phase fixture needs one delta per source byte"
    );
    let cover_len = source.len();

    let mut cover = Vec::new();
    append_sf20_zero_delta_cover(&mut cover, cover_len);

    let mut rle = Vec::new();
    write_var_u64(&mut rle, 0); // len_zero: no verbatim bytes
    write_var_u64(&mut rle, u64::try_from(cover_len).expect("len_value")); // len_value
    rle.extend_from_slice(deltas);

    let mut payload = Vec::new();
    write_var_u64(&mut payload, u64::try_from(cover.len()).expect("cover len"));
    write_var_u64(&mut payload, u64::try_from(rle.len()).expect("rle len"));
    payload.extend_from_slice(&cover);
    payload.extend_from_slice(&rle);

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFFSF20&nocomp");
    patch.push(0);
    write_var_u64(&mut patch, u64::try_from(source.len()).expect("new size"));
    write_var_u64(&mut patch, u64::try_from(source.len()).expect("old size"));
    write_var_u64(&mut patch, 1); // cover_count
    write_var_u64(&mut patch, 256); // step_mem_size
    write_var_u64(
        &mut patch,
        u64::try_from(payload.len()).expect("payload size"),
    );
    write_var_u64(&mut patch, 0); // compressed_size
    patch.extend_from_slice(&payload);
    patch
}

#[test]
fn apply_hdiffsf20_value_phase_rle_from_temp_file() {
    finishes_within_deadline(|| {
        let temp = TestDir::new();
        let input_path = temp.child("source.bin");
        let patch_path = temp.child("patch.hpatchz");
        let output_path = temp.child("output.bin");

        let source = vec![0x10u8, 0x20, 0x30, 0x40];
        let deltas = [1u8, 2, 3, 4];
        let expected = vec![0x11u8, 0x22, 0x33, 0x44];

        fs::write(&input_path, &source).expect("source");
        fs::write(
            &patch_path,
            build_hdiffsf20_single_cover_value_rle(&source, &deltas),
        )
        .expect("patch");

        let handler = HdiffPatchHandler::new(&HDIFFPATCH);
        let report = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path,
                    patches: vec![patch_path],
                    output: output_path.clone(),
                },
                &test_context_with_threads(&temp, 4),
            )
            .expect("apply");

        assert!(report.label.contains("applied"), "label: {}", report.label);
        assert_eq!(fs::read(output_path).expect("output"), expected);
    });
}

#[test]
fn probe_reports_extension_confidence() {
    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    assert_eq!(
        handler.probe(Path::new("update.hdiff")),
        ProbeConfidence::Extension
    );
}

#[test]
fn compression_names_map_to_canonical_labels() {
    for (text, expected, label) in [
        ("", HdiffCompression::NoComp, "nocomp"),
        ("nocomp", HdiffCompression::NoComp, "nocomp"),
        ("zstd", HdiffCompression::Zstd, "zstd"),
        (" zlib ", HdiffCompression::Zlib, "zlib"),
        ("bz2", HdiffCompression::Bz2, "bz2"),
        ("pbz2", HdiffCompression::Bz2, "bz2"),
        ("lzma", HdiffCompression::Lzma, "lzma"),
        ("LZMA2", HdiffCompression::Lzma2, "lzma2"),
    ] {
        let parsed = HdiffCompression::parse(text).expect("compression");
        assert_eq!(parsed, expected, "{text}");
        assert_eq!(parsed.as_str(), label, "{text}");
    }
}

#[test]
fn compression_parser_rejects_unknown_names() {
    let error = HdiffCompression::parse("nosuchcodec").expect_err("unknown compression");
    let message = error.to_string();
    assert!(
        message.contains("HDIFF_COMPRESSION_UNRECOGNIZED"),
        "{message}"
    );
    assert!(message.contains("compression=nosuchcodec"), "{message}");
}

#[test]
fn slice_reads_report_the_end_of_the_buffer() {
    let mut index = 0usize;
    let error = super::read_u8_slice(&[], &mut index, "probe").expect_err("end of buffer");
    let message = error.to_string();
    assert!(message.contains("HDIFF_READ_UNEXPECTED_EOF"), "{message}");
    assert!(message.contains("label=probe"), "{message}");
}

#[test]
fn slice_varints_decode_multi_byte_values() {
    let mut encoded = Vec::new();
    write_var_u64(&mut encoded, 300);
    assert!(encoded.len() > 1, "fixture must need a continuation byte");

    let mut index = 0usize;
    assert_eq!(
        super::read_var_u64(&encoded, &mut index, "probe").expect("varint"),
        300
    );
    assert_eq!(index, encoded.len());
}

#[test]
fn tagged_slice_varints_reject_tag_widths_over_six_bits() {
    let mut index = 0usize;
    let error =
        super::read_var_u64_tagged_slice(&[0], &mut index, 7, 0, "probe").expect_err("tag bits");
    assert!(
        error
            .to_string()
            .contains("HDiffPatch varint tag_bits must be <= 6")
    );
}

#[test]
fn add_usize_u64_reports_an_addition_overflow() {
    assert_eq!(super::add_usize_u64(4, 6, "probe").expect("sum"), 10);
    let error = super::add_usize_u64(usize::MAX, 1, "probe").expect_err("overflow");
    assert!(error.to_string().contains("HDIFF_USIZE_ADD_OVERFLOW"));
}

#[test]
fn null_terminated_header_reads_report_bad_shapes() {
    let read = |bytes: &[u8]| {
        let mut parser = super::HdiffFileParser::new(bytes, bytes.len() as u64);
        parser
            .read_null_terminated_bytes(1024)
            .map(|header| (header, parser.offset))
    };
    assert_eq!(
        read(b"HDIFF13&nocomp\0rest").expect("header"),
        (b"HDIFF13&nocomp".to_vec(), 15)
    );
    assert!(
        read(b"no terminator")
            .expect_err("missing terminator")
            .to_string()
            .contains("HDIFF_READ_UNEXPECTED_EOF")
    );
    // The header is raw bytes: patch.c only reads the compressor name for compressed chunks.
    assert_eq!(
        read(&[0xFF, 0xFE, 0x00]).expect("non utf8"),
        (vec![0xFF, 0xFE], 3)
    );
}

#[test]
fn bool_bytes_read_any_non_zero_value_as_true() {
    let mut parser = super::HdiffFileParser::new([0u8, 2].as_slice(), 2);
    assert!(!parser.read_bool("probe").expect("false"));
    assert!(parser.read_bool("probe").expect("true"));
    assert_eq!(parser.offset, 2);
}

#[test]
fn rle_varints_decode_multi_byte_lengths() {
    let mut index = 0usize;
    assert_eq!(
        super::read_rle_varint(&[0x82, 0x2C], &mut index, "probe").expect("varint"),
        300
    );
    assert_eq!(index, 2);
}

#[test]
fn take_new_diff_reports_a_source_that_ends_early() {
    let mut source = *b"ab";
    let mut index = 0usize;
    let error =
        super::take_new_diff(&mut source, &mut index, 4, "probe").expect_err("source ends early");
    let message = error.to_string();
    assert!(
        message.contains("HDIFF_NEW_DIFF_UNEXPECTED_EOF"),
        "{message}"
    );
    assert!(message.contains("source_len=2"), "{message}");
}

#[test]
fn file_parser_reports_the_end_of_the_patch() {
    let mut parser = super::HdiffFileParser::new(b"".as_slice(), 0);
    let error = parser.read_u8("probe").expect_err("end of patch");
    assert!(error.to_string().contains("HDIFF_READ_UNEXPECTED_EOF"));
}

#[test]
fn file_parser_rejects_tag_widths_over_six_bits() {
    let mut parser = super::HdiffFileParser::new([0u8; 4].as_slice(), 4);
    let error = parser
        .read_var_u64_tagged(7, 0, "probe")
        .expect_err("tag bits");
    assert!(
        error
            .to_string()
            .contains("HDiffPatch varint tag_bits must be <= 6")
    );
}

#[test]
fn file_parser_decodes_multi_byte_varints_and_bools() {
    let mut encoded = Vec::new();
    write_var_u64(&mut encoded, 300);
    encoded.push(1);
    let len = encoded.len() as u64;

    let mut parser = super::HdiffFileParser::new(encoded.as_slice(), len);
    assert_eq!(parser.read_var_u64("probe").expect("varint"), 300);
    assert!(parser.read_bool("flag").expect("bool"));
}

#[test]
fn file_parser_rejects_headers_longer_than_the_scan_limit() {
    let mut parser = super::HdiffFileParser::new(b"ABCD".as_slice(), 4);
    let error = parser
        .read_null_terminated_bytes(4)
        .expect_err("no terminator within the limit");
    assert!(
        error
            .to_string()
            .contains("HDiffPatch header was missing null terminator")
    );
}

#[test]
fn file_parser_reads_non_utf8_headers_as_raw_bytes() {
    let mut parser = super::HdiffFileParser::new([0xFFu8, 0x00].as_slice(), 2);
    assert_eq!(
        parser.read_null_terminated_bytes(1024).expect("raw header"),
        vec![0xFF]
    );
}

#[test]
fn in_memory_old_data_reports_ranges_past_its_end() {
    let old = self::old_data(b"abcd");
    assert_eq!(old.len(), 4);
    let mut output = [0u8; 2];
    old.read_into(1, &mut output).expect("range");
    assert_eq!(&output, b"bc");
    assert!(
        old.read_into(3, &mut [0u8; 4])
            .expect_err("past end")
            .to_string()
            .contains("HDiffPatch source range exceeded bounds")
    );
    assert!(
        old.read_into(usize::MAX, &mut [0u8; 2])
            .expect_err("overflow")
            .to_string()
            .contains("HDiffPatch source range overflowed")
    );
}

#[test]
fn cached_old_data_reports_ranges_past_its_end() {
    let temp = TestDir::new();
    let old_path = temp.child("old.bin");
    fs::write(&old_path, b"abcd").expect("fixture");

    let old = super::HdiffOldData::from_path(&old_path).expect("old data");
    assert_eq!(old.len(), 4);
    let mut output = [0u8; 2];
    old.read_into(1, &mut output).expect("range");
    assert_eq!(&output, b"bc");
    assert!(
        old.read_into(3, &mut [0u8; 4])
            .expect_err("past end")
            .to_string()
            .contains("HDiffPatch source range exceeded bounds")
    );
    assert!(
        old.read_into(usize::MAX, &mut [0u8; 2])
            .expect_err("overflow")
            .to_string()
            .contains("HDiffPatch source range overflowed")
    );
}

fn build_hdiff19_patch(
    is_input_dir: u8,
    is_output_dir: u8,
    input_sum_size: u64,
    output_sum_size: u64,
) -> Vec<u8> {
    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF19&nocomp");
    patch.push(0);
    patch.push(is_input_dir);
    patch.push(is_output_dir);
    write_var_u64(&mut patch, 2); // input_dir_count
    write_var_u64(&mut patch, input_sum_size);
    write_var_u64(&mut patch, 3); // output_dir_count
    write_var_u64(&mut patch, output_sum_size);
    patch
}

fn build_hdiffsf20_header(
    new_data_size: u64,
    old_data_size: u64,
    cover_count: u64,
    payload: &[u8],
) -> Vec<u8> {
    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFFSF20&nocomp");
    patch.push(0);
    write_var_u64(&mut patch, new_data_size);
    write_var_u64(&mut patch, old_data_size);
    write_var_u64(&mut patch, cover_count);
    write_var_u64(&mut patch, 256); // step_mem_size
    write_var_u64(&mut patch, payload.len() as u64);
    write_var_u64(&mut patch, 0); // compressed_size
    patch.extend_from_slice(payload);
    patch
}

/// An HDIFF13 patch whose four `nocomp` chunks are written verbatim, so a test
/// can pair deliberately inconsistent header sizes with real chunk bytes.
struct Hdiff13Parts<'a> {
    new_data_size: u64,
    old_data_size: u64,
    cover_count: u64,
    cover: &'a [u8],
    rle_ctrl: &'a [u8],
    rle_code: &'a [u8],
    new_diff: &'a [u8],
}

fn build_hdiff13_parts(parts: &Hdiff13Parts<'_>) -> Vec<u8> {
    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&nocomp");
    patch.push(0);
    write_var_u64(&mut patch, parts.new_data_size);
    write_var_u64(&mut patch, parts.old_data_size);
    write_var_u64(&mut patch, parts.cover_count);
    write_var_u64(&mut patch, parts.cover.len() as u64);
    write_var_u64(&mut patch, 0);
    write_var_u64(&mut patch, parts.rle_ctrl.len() as u64);
    write_var_u64(&mut patch, 0);
    write_var_u64(&mut patch, parts.rle_code.len() as u64);
    write_var_u64(&mut patch, 0);
    write_var_u64(&mut patch, parts.new_diff.len() as u64);
    write_var_u64(&mut patch, 0);
    patch.extend_from_slice(parts.cover);
    patch.extend_from_slice(parts.rle_ctrl);
    patch.extend_from_slice(parts.rle_code);
    patch.extend_from_slice(parts.new_diff);
    patch
}

fn parsed_hdiff13(patch: Vec<u8>) -> (Vec<u8>, super::ParsedHdiff13) {
    let parsed = parse_hdiff_patch_bytes(patch).expect("parse");
    let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
        panic!("expected an HDIFF13 patch");
    };
    (parsed.bytes, header)
}

/// A single stored (uncompressed) DEFLATE block. The crate exposes no deflate
/// encoder, and a stored block is the smallest stream a test can write by hand.
fn stored_deflate_block(payload: &[u8]) -> Vec<u8> {
    let len = u16::try_from(payload.len()).expect("stored block length");
    let mut block = vec![0x01];
    block.extend_from_slice(&len.to_le_bytes());
    block.extend_from_slice(&(!len).to_le_bytes());
    block.extend_from_slice(payload);
    block
}

fn zlib_stream(payload: &[u8]) -> Vec<u8> {
    let mut stream = vec![0x78, 0x01];
    stream.extend_from_slice(&stored_deflate_block(payload));
    let mut low = 1u32;
    let mut high = 0u32;
    for byte in payload {
        low = (low + u32::from(*byte)) % 65521;
        high = (high + low) % 65521;
    }
    stream.extend_from_slice(&((high << 16) | low).to_be_bytes());
    stream
}

#[test]
fn parse_rejects_headers_without_a_compression_field() {
    let temp = TestDir::new();
    let patch_path = temp.child("incomplete.hdiff");
    let mut bytes = b"HDIFF13".to_vec();
    bytes.push(0);
    fs::write(&patch_path, &bytes).expect("fixture");

    assert!(
        parse_hdiff_patch_view(&bytes)
            .expect_err("incomplete header")
            .to_string()
            .contains("HDiffPatch header is incomplete")
    );
    assert!(
        super::parse_hdiff_patch_file(&patch_path)
            .expect_err("incomplete header")
            .to_string()
            .contains("HDiffPatch header is incomplete")
    );
}

#[test]
fn parse_rejects_an_unsupported_magic() {
    let temp = TestDir::new();
    let patch_path = temp.child("magic.hdiff");
    let mut bytes = b"HDIFF99&nocomp".to_vec();
    bytes.push(0);
    fs::write(&patch_path, &bytes).expect("fixture");

    for error in [
        parse_hdiff_patch_view(&bytes).expect_err("unsupported magic"),
        super::parse_hdiff_patch_file(&patch_path).expect_err("unsupported magic"),
    ] {
        let message = error.to_string();
        assert!(message.contains("HDIFF_MAGIC_UNSUPPORTED"), "{message}");
        assert!(message.contains("magic=HDIFF99"), "{message}");
    }
}

#[test]
fn parse_reads_hdiff19_directory_headers() {
    let bytes = build_hdiff19_patch(1, 1, 128, 256);
    let super::ParsedPatchVariant::Directory19(header) =
        parse_hdiff_patch_view(&bytes).expect("parse")
    else {
        panic!("expected an HDIFF19 patch");
    };
    assert_eq!(header.old_data_size, 128);
    assert_eq!(header.new_data_size, 256);
    assert_eq!(header.compression.as_str(), "nocomp");
}

#[test]
fn parse_names_the_hdiff19_layout_when_either_side_is_not_a_directory() {
    let temp = TestDir::new();
    let patch_path = temp.child("flat.hdiff");
    for (is_input_dir, is_output_dir, layout) in [
        (0, 0, "HDIFF19 file-to-file diff"),
        (0, 1, "HDIFF19 file-to-directory diff"),
        (1, 0, "HDIFF19 directory-to-file diff"),
    ] {
        let bytes = build_hdiff19_patch(is_input_dir, is_output_dir, 128, 256);
        fs::write(&patch_path, &bytes).expect("fixture");

        for error in [
            parse_hdiff_patch_view(&bytes).expect_err("non-directory"),
            super::parse_hdiff_patch_file(&patch_path).expect_err("non-directory"),
        ] {
            match error {
                RomWeaverError::Unsupported(UnsupportedOp::HdiffLayout { layout: found }) => {
                    assert_eq!(found, layout);
                }
                other => panic!("{layout}: expected unsupported layout, got {other}"),
            }
        }
    }
}

#[test]
fn parse_reports_hdiff19_directory_details() {
    let temp = TestDir::new();
    let patch_path = temp.child("dir.hdiff");
    fs::write(&patch_path, build_hdiff19_patch(1, 1, 128, 256)).expect("fixture");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(report.label.contains("HDIFF19"), "{}", report.label);
    assert!(
        report.label.contains("directory patch; apply unsupported"),
        "{}",
        report.label
    );
}

#[test]
fn parse_reports_hdiffsf20_details() {
    let temp = TestDir::new();
    let patch_path = temp.child("sf20.hdiff");
    let source = b"single stream fixture";
    fs::write(
        &patch_path,
        build_hdiffsf20_nocomp_identity_two_steps(source),
    )
    .expect("fixture");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let report = handler
        .parse(&patch_path, &test_context_with_threads(&temp, 1))
        .expect("parse");
    assert!(report.label.contains("HDIFFSF20"), "{}", report.label);
    assert!(report.label.contains("cover_count=2"), "{}", report.label);
}

#[test]
fn apply_rejects_directory_patches() {
    let temp = TestDir::new();
    let patch_path = temp.child("dir.hdiff");
    let input_path = temp.child("input.bin");
    let output_path = temp.child("output.bin");
    fs::write(&patch_path, build_hdiff19_patch(1, 1, 4, 4)).expect("patch");
    fs::write(&input_path, b"abcd").expect("input");

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    let error = handler
        .apply(
            &PatchApplyRequest {
                input: input_path,
                patches: vec![patch_path],
                output: output_path,
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("directory patch");
    assert!(
        matches!(
            error,
            RomWeaverError::Unsupported(UnsupportedOp::HdiffDirectoryPatch)
        ),
        "{error}"
    );
}

#[test]
fn parse_file_reports_a_patch_that_ends_inside_the_header() {
    let temp = TestDir::new();
    let patch_path = temp.child("truncated.hdiff");
    let mut bytes = b"HDIFF13&nocomp".to_vec();
    bytes.push(0);
    write_var_u64(&mut bytes, 16);
    fs::write(&patch_path, bytes).expect("fixture");

    let error = super::parse_hdiff_patch_file(&patch_path).expect_err("truncated header");
    assert!(error.to_string().contains("HDIFF_READ_UNEXPECTED_EOF"));
}

#[test]
fn hdiff13_apply_rejects_a_source_whose_size_differs_from_the_header() {
    let (bytes, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: 4,
        old_data_size: 8,
        cover_count: 0,
        cover: &[],
        rle_ctrl: &[],
        rle_code: &[],
        new_diff: b"ABCD",
    }));

    let error = apply_hdiff13(b"ab", &bytes, &header).expect_err("source size mismatch");
    let message = error.to_string();
    assert!(message.contains("HDIFF_SOURCE_SIZE_MISMATCH"), "{message}");
    assert!(message.contains("expected=8"), "{message}");
    assert!(message.contains("actual=2"), "{message}");
}

#[test]
fn hdiff13_apply_rejects_an_output_size_that_cannot_be_allocated() {
    let (bytes, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: u64::MAX,
        old_data_size: 2,
        cover_count: 0,
        cover: &[],
        rle_ctrl: &[],
        rle_code: &[],
        new_diff: &[],
    }));

    let error = apply_hdiff13(b"ab", &bytes, &header).expect_err("unallocatable output");
    assert!(
        error.to_string().contains("exceeds allocatable memory"),
        "{error}"
    );
}

#[test]
fn hdiff13_apply_checks_missing_diff_at_the_maximum_allocatable_output_size() {
    let (bytes, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: isize::MAX as u64,
        old_data_size: 0,
        cover_count: 0,
        cover: &[],
        rle_ctrl: &[],
        rle_code: &[],
        new_diff: &[],
    }));

    let error = apply_hdiff13(&[], &bytes, &header).expect_err("missing new data diff");
    let message = error.to_string();
    assert!(
        message.contains("HDIFF_NEW_DIFF_UNEXPECTED_EOF"),
        "{message}"
    );
    assert!(message.contains("label=new_data_diff tail"), "{message}");
    assert!(
        message.contains(&format!("len={}", isize::MAX)),
        "{message}"
    );
}

#[test]
fn hdiff13_apply_rejects_a_cover_that_moves_before_the_start_of_the_source() {
    let mut cover = vec![0x81u8];
    write_var_u64(&mut cover, 0);
    write_var_u64(&mut cover, 1);
    let (bytes, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: 1,
        old_data_size: 4,
        cover_count: 1,
        cover: &cover,
        rle_ctrl: &[],
        rle_code: &[],
        new_diff: &[],
    }));

    let error = apply_hdiff13(b"abcd", &bytes, &header).expect_err("old position underflow");
    assert!(
        error
            .to_string()
            .contains("HDiffPatch cover old position underflowed")
    );
}

#[test]
fn hdiff13_apply_rejects_a_cover_that_reads_past_the_source() {
    let mut cover = vec![0x00u8];
    write_var_u64(&mut cover, 0);
    write_var_u64(&mut cover, 8);
    let (bytes, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: 8,
        old_data_size: 4,
        cover_count: 1,
        cover: &cover,
        rle_ctrl: &[],
        rle_code: &[],
        new_diff: &[],
    }));

    let error = apply_hdiff13(b"abcd", &bytes, &header).expect_err("cover past source end");
    let message = error.to_string();
    assert!(
        message.contains("HDIFF_COVER_EXCEEDED_OLD_BOUNDS"),
        "{message}"
    );
    assert!(message.contains("old_len=4"), "{message}");
}

#[test]
fn hdiff13_apply_fills_the_gap_before_a_cover_from_the_new_data_diff() {
    let mut cover = vec![0x00u8];
    write_var_u64(&mut cover, 2); // copy_length: two new bytes precede the cover
    write_var_u64(&mut cover, 2); // cover_length
    let (bytes, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: 4,
        old_data_size: 2,
        cover_count: 1,
        cover: &cover,
        rle_ctrl: &rle0_ctrl_spanning(4),
        rle_code: &[],
        new_diff: b"XY",
    }));

    assert_eq!(
        apply_hdiff13(b"ab", &bytes, &header).expect("apply"),
        b"XYab"
    );
}

#[test]
fn hdiff13_apply_rejects_an_output_shorter_than_the_covers_produce() {
    let mut cover = vec![0x00u8];
    write_var_u64(&mut cover, 0);
    write_var_u64(&mut cover, 4);
    let (bytes, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: 2,
        old_data_size: 4,
        cover_count: 1,
        cover: &cover,
        rle_ctrl: &[],
        rle_code: &[],
        new_diff: &[],
    }));

    let error = apply_hdiff13(b"abcd", &bytes, &header).expect_err("output size mismatch");
    let message = error.to_string();
    assert!(message.contains("HDIFF_OUTPUT_SIZE_MISMATCH"), "{message}");
    assert!(message.contains("expected=2"), "{message}");
}

#[test]
fn hdiff13_streaming_rejects_output_beyond_the_declared_size() {
    struct BoundedWriter {
        written: usize,
        limit: usize,
    }

    impl std::io::Write for BoundedWriter {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            assert!(
                bytes.len() <= self.limit - self.written,
                "HDIFF13 wrote beyond new_data_size"
            );
            self.written += bytes.len();
            Ok(bytes.len())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    let mut covers = vec![0, 0, 4];
    for _ in 1..1000 {
        covers.extend_from_slice(&[0x84, 0, 4]);
    }
    for (cover_count, cover, new_diff) in [
        (1000, covers.as_slice(), b"".as_slice()),
        (1, [0, 5, 0].as_slice(), b"12345".as_slice()),
        (1, [0, 2, 4].as_slice(), b"12".as_slice()),
    ] {
        let (patch, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
            new_data_size: 4,
            old_data_size: 4,
            cover_count,
            cover,
            rle_ctrl: &rle0_ctrl_spanning(4000),
            rle_code: &[],
            new_diff,
        }));
        let chunks = read_hdiff13_chunks(&patch, &header, false).expect("chunks");
        let mut output = BoundedWriter {
            written: 0,
            limit: 4,
        };
        let old = self::old_data(b"abcd");

        let error = super::apply_hdiff13_with_chunks(&old, &header, chunks, &mut output)
            .expect_err("output size mismatch");

        assert!(output.written <= output.limit);
        let message = error.to_string();
        assert!(message.contains("HDIFF_OUTPUT_SIZE_MISMATCH"), "{message}");
        assert!(message.contains("expected=4"), "{message}");
        assert_eq!(output.written, if cover_count == 1000 { 4 } else { 0 });
    }
}

#[test]
fn hdiff13_rejects_output_position_overflow_with_the_size_mismatch_code() {
    for (first_cover, gap, length) in [
        (false, u64::MAX, 0),
        (false, 1, u64::MAX),
        (true, u64::MAX, 0),
    ] {
        let mut cover = if first_cover {
            vec![0, 0, 4, 0x84]
        } else {
            vec![0]
        };
        write_var_u64(&mut cover, gap);
        write_var_u64(&mut cover, length);
        let (patch, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
            new_data_size: 4,
            old_data_size: 4,
            cover_count: if first_cover { 2 } else { 1 },
            cover: &cover,
            rle_ctrl: &rle0_ctrl_spanning(4),
            rle_code: &[],
            new_diff: &[],
        }));

        let error = apply_hdiff13(b"abcd", &patch, &header).expect_err("output position overflow");
        let message = error.to_string();
        assert!(message.contains("HDIFF_OUTPUT_SIZE_MISMATCH"), "{message}");
        assert!(message.contains("expected=4"), "{message}");
    }
}

#[test]
fn hdiff13_validate_rejects_repeated_covers_beyond_the_declared_size() {
    let temp = TestDir::new();
    let input_path = temp.child("input.bin");
    let patch_path = temp.child("update.hdiff");
    let mut covers = vec![0, 0, 4];
    for _ in 1..1000 {
        covers.extend_from_slice(&[0x84, 0, 4]);
    }
    fs::write(&input_path, b"abcd").expect("input");
    fs::write(
        &patch_path,
        build_hdiff13_parts(&Hdiff13Parts {
            new_data_size: 4,
            old_data_size: 4,
            cover_count: 1000,
            cover: &covers,
            rle_ctrl: &rle0_ctrl_spanning(4000),
            rle_code: &[],
            new_diff: &[],
        }),
    )
    .expect("patch");

    let error = HdiffPatchHandler::new(&HDIFFPATCH)
        .validate(
            &PatchValidateRequest {
                input: input_path,
                patches: vec![patch_path],
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect_err("output size mismatch");
    let message = error.to_string();
    assert!(message.contains("HDIFF_OUTPUT_SIZE_MISMATCH"), "{message}");
    assert!(message.contains("expected=4"), "{message}");
}

#[test]
fn hdiff13_chunks_read_in_parallel_match_the_serial_read() {
    let source = b"parallel chunk fixture bytes";
    let (bytes, header) = parsed_hdiff13(build_identity_hdiff13_patch_with_cover_and_rle(source));
    let old_data = self::old_data(source);

    let serial = apply_hdiff13_with_chunk_parallelism(&old_data, &bytes, &header, false)
        .expect("serial chunk read");
    let parallel = apply_hdiff13_with_chunk_parallelism(&old_data, &bytes, &header, true)
        .expect("parallel chunk read");

    assert_eq!(serial, source);
    assert_eq!(parallel, serial);
}

#[test]
fn chunk_reads_report_ranges_past_the_patch_and_compressed_nocomp_chunks() {
    assert_eq!(
        read_hdiff_chunk(b"abcd", 1, 2, 0, HdiffCompression::NoComp, "cover").expect("chunk"),
        b"bc"
    );
    assert!(
        read_hdiff_chunk(b"abcd", 0, 8, 0, HdiffCompression::NoComp, "cover")
            .expect_err("past patch end")
            .to_string()
            .contains("HDIFF_CHUNK_EXCEEDED_PATCH_LENGTH")
    );
    assert!(
        read_hdiff_chunk(b"abcd", 0, 8, 4, HdiffCompression::NoComp, "cover")
            .expect_err("compressed nocomp chunk")
            .to_string()
            .contains("HDIFF_CHUNK_COMPRESSED_BYTES_WITH_NOCOMP")
    );
}

#[test]
fn reader_chunk_reads_report_ranges_past_the_patch_and_compressed_nocomp_chunks() {
    let temp = TestDir::new();
    let patch_path = temp.child("chunks.bin");
    fs::write(&patch_path, b"abcd").expect("fixture");
    let reader = Arc::new(
        SharedBlockCacheReader::open(
            &patch_path,
            DEFAULT_BLOCK_CACHE_SIZE_BYTES,
            DEFAULT_BLOCK_CACHE_MAX_BLOCKS,
        )
        .expect("reader"),
    );

    assert_eq!(
        super::read_hdiff_chunk_from_reader(&reader, 4, 1, 2, 0, HdiffCompression::NoComp, "cover")
            .expect("chunk"),
        b"bc"
    );
    assert!(
        super::read_hdiff_chunk_from_reader(&reader, 4, 0, 8, 0, HdiffCompression::NoComp, "cover")
            .expect_err("past patch end")
            .to_string()
            .contains("HDIFF_CHUNK_EXCEEDED_PATCH_LENGTH")
    );
    assert!(
        super::read_hdiff_chunk_from_reader(&reader, 8, 0, 8, 4, HdiffCompression::NoComp, "cover")
            .expect_err("compressed nocomp chunk")
            .to_string()
            .contains("HDIFF_CHUNK_COMPRESSED_BYTES_WITH_NOCOMP")
    );
}

#[test]
fn payload_decompression_rejects_nocomp_chunks() {
    let error = super::decompress_hdiff_payload(HdiffCompression::NoComp, b"", 0, "cover")
        .expect_err("nocomp payload");
    assert!(
        error
            .to_string()
            .contains("HDIFF_CHUNK_COMPRESSED_BYTES_WITH_NOCOMP")
    );
}

#[test]
fn zstd_decompression_reports_a_codec_failure() {
    let error = super::decompress_hdiff_payload(HdiffCompression::Zstd, b"not zstd", 4, "cover")
        .expect_err("bad zstd payload");
    let message = error.to_string();
    assert!(message.contains("HDIFF_DECODE_FAILED"), "{message}");
    assert!(message.contains("codec=zstd"), "{message}");
}

#[test]
fn zlib_decompression_reads_the_window_bits_prefix() {
    let payload = b"hello hdiffpatch world";
    let expected_len = payload.len() as u64;

    let mut raw_deflate = vec![0xF1]; // window_bits -15: a raw deflate stream
    raw_deflate.extend_from_slice(&stored_deflate_block(payload));
    assert_eq!(
        super::decompress_hdiff_payload(
            HdiffCompression::Zlib,
            &raw_deflate,
            expected_len,
            "cover"
        )
        .expect("raw deflate"),
        payload
    );

    let mut wrapped = vec![15u8]; // window_bits 15: a zlib-wrapped stream
    wrapped.extend_from_slice(&zlib_stream(payload));
    assert_eq!(
        super::decompress_hdiff_payload(HdiffCompression::Zlib, &wrapped, expected_len, "cover")
            .expect("zlib"),
        payload
    );
}

#[test]
fn zlib_decompression_reports_prefix_and_codec_failures() {
    assert!(
        super::decompress_hdiff_payload(HdiffCompression::Zlib, b"", 0, "cover")
            .expect_err("missing prefix")
            .to_string()
            .contains("HDIFF_ZLIB_WINDOW_BITS_PREFIX_MISSING")
    );
    assert!(
        super::decompress_hdiff_payload(HdiffCompression::Zlib, &[0u8, 1, 2], 4, "cover")
            .expect_err("unsupported window bits")
            .to_string()
            .contains("HDIFF_ZLIB_WINDOW_BITS_UNSUPPORTED")
    );
    assert!(
        super::decompress_hdiff_payload(HdiffCompression::Zlib, &[0xF1, 0xFF, 0xFF], 4, "cover")
            .expect_err("bad deflate")
            .to_string()
            .contains("codec=zlib(deflate)")
    );
    assert!(
        super::decompress_hdiff_payload(HdiffCompression::Zlib, &[0x0F, 0xFF, 0xFF], 4, "cover")
            .expect_err("bad zlib")
            .to_string()
            .contains("codec=zlib")
    );
}

#[test]
fn bz2_decompression_reports_a_codec_failure() {
    let error = super::decompress_hdiff_payload(HdiffCompression::Bz2, b"not bz2", 4, "cover")
        .expect_err("bad bz2 payload");
    assert!(error.to_string().contains("codec=bz2"), "{error}");
}

#[test]
fn lzma_decompression_validates_the_props_prefix() {
    for (payload, code) in [
        (vec![], "HDIFF_LZMA_PROPS_MISSING"),
        (vec![0u8], "HDIFF_LZMA_PROPS_SIZE_ZERO"),
        (vec![9u8, 1, 2], "HDIFF_LZMA_PROPS_EXCEEDED_PAYLOAD"),
        (vec![3u8, 1, 2, 3], "HDIFF_LZMA_PROPS_TOO_SHORT"),
    ] {
        let error = super::decompress_hdiff_payload(HdiffCompression::Lzma, &payload, 4, "cover")
            .expect_err(code);
        assert!(error.to_string().contains(code), "{error}");
    }
}

#[test]
fn lzma_decompression_reports_a_codec_failure() {
    let mut payload = vec![5u8, 0x5D, 0x00, 0x00, 0x10, 0x00];
    payload.extend_from_slice(b"garbage");
    let error = super::decompress_hdiff_payload(HdiffCompression::Lzma, &payload, 16, "cover")
        .expect_err("bad lzma payload");
    assert!(error.to_string().contains("codec=lzma"), "{error}");
}

#[test]
fn lzma2_decompression_validates_the_property_byte() {
    assert!(
        super::decompress_hdiff_payload(HdiffCompression::Lzma2, b"", 4, "cover")
            .expect_err("missing property byte")
            .to_string()
            .contains("HDIFF_LZMA2_PROPS_MISSING")
    );
    let error = super::decompress_hdiff_payload(HdiffCompression::Lzma2, &[0x00, 0xFF], 4, "cover")
        .expect_err("bad lzma2 payload");
    assert!(error.to_string().contains("codec=lzma2"), "{error}");
}

#[test]
fn lzma2_dictionary_sizes_follow_the_property_byte() {
    assert_eq!(
        super::decode_lzma2_dict_size(0, "cover").expect("smallest dictionary"),
        4096
    );
    assert_eq!(
        super::decode_lzma2_dict_size(1, "cover").expect("odd property"),
        6144
    );
    assert_eq!(
        super::decode_lzma2_dict_size(40, "cover").expect("largest dictionary"),
        u32::MAX
    );
    assert!(
        super::decode_lzma2_dict_size(0x40, "cover")
            .expect_err("reserved flag bits")
            .to_string()
            .contains("HDIFF_LZMA2_PROPERTY_FLAG_BITS_UNSUPPORTED")
    );
    assert!(
        super::decode_lzma2_dict_size(41, "cover")
            .expect_err("above the maximum")
            .to_string()
            .contains("HDIFF_LZMA2_PROPERTY_MAX_EXCEEDED")
    );
}

/// One HDIFFSF20 step: `cover_buf_size`, `rle_buf_size`, the cover block, the
/// rle block, then the step's gap bytes.
fn sf20_step_payload(cover: &[u8], rle: &[u8], gap: &[u8]) -> Vec<u8> {
    let mut payload = Vec::new();
    write_var_u64(&mut payload, cover.len() as u64);
    write_var_u64(&mut payload, rle.len() as u64);
    payload.extend_from_slice(cover);
    payload.extend_from_slice(rle);
    payload.extend_from_slice(gap);
    payload
}

fn sf20_cover(sign_and_delta: u8, new_gap: u64, cover_length: u64) -> Vec<u8> {
    let mut cover = vec![sign_and_delta];
    write_var_u64(&mut cover, new_gap);
    write_var_u64(&mut cover, cover_length);
    cover
}

fn parsed_hdiffsf20(patch: Vec<u8>) -> (Vec<u8>, super::ParsedHdiffSf20) {
    let parsed = parse_hdiff_patch_bytes(patch).expect("parse");
    let super::ParsedPatchVariant::SingleStream20(header) = parsed.variant else {
        panic!("expected an HDIFFSF20 patch");
    };
    (parsed.bytes, header)
}

#[test]
fn sf20_step_parsing_rejects_a_step_buffer_past_the_payload() {
    let mut payload = Vec::new();
    write_var_u64(&mut payload, 64);
    write_var_u64(&mut payload, 0);

    let error = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 8,
            new_data_size: 8,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect_err("step past payload");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 step buffer exceeded payload")
    );
}

#[test]
fn sf20_step_parsing_rejects_a_step_with_no_decodable_covers() {
    let payload = sf20_step_payload(&[], &[], &[]);
    let error = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 8,
            new_data_size: 8,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect_err("no covers");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 step declared no decodable covers")
    );
}

#[test]
fn sf20_step_parsing_rejects_a_cover_that_moves_before_the_start_of_the_source() {
    let payload = sf20_step_payload(&sf20_cover(0x81, 0, 1), &[], &[]);
    let error = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 8,
            new_data_size: 8,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect_err("old position");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 old position underflowed")
    );
}

#[test]
fn sf20_step_parsing_rejects_a_cover_that_reads_past_the_source() {
    let payload = sf20_step_payload(&sf20_cover(0x00, 0, 16), &[], &[]);
    let error = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 8,
            new_data_size: 8,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect_err("cover past source");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 cover exceeded source bounds")
    );
}

#[test]
fn sf20_step_parsing_rejects_gap_bytes_past_the_payload() {
    let payload = sf20_step_payload(&sf20_cover(0x00, 64, 1), &[], &[]);
    let error = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 8,
            new_data_size: 128,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect_err("gap past payload");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 gap bytes exceeded payload")
    );
}

#[test]
fn sf20_step_parsing_rejects_covers_that_produce_more_than_the_declared_output() {
    let payload = sf20_step_payload(&sf20_cover(0x00, 0, 8), &[], &[]);
    let error = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 8,
            new_data_size: 4,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect_err("output size");
    let message = error.to_string();
    assert!(
        message.contains("HDIFFSF20_OUTPUT_SIZE_MISMATCH"),
        "{message}"
    );
    assert!(message.contains("actual=8"), "{message}");
}

#[test]
fn sf20_step_parsing_rejects_covers_that_produce_less_than_the_declared_output() {
    let payload = sf20_step_payload(&sf20_cover(0x00, 0, 4), &[], &[]);
    let error = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 8,
            new_data_size: 8,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect_err("short output");
    let message = error.to_string();
    assert!(
        message.contains("HDIFFSF20_OUTPUT_SIZE_MISMATCH"),
        "{message}"
    );
    assert!(message.contains("actual=4"), "{message}");
}

#[test]
fn sf20_step_parsing_reports_the_step_layout() {
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 4); // len_zero covering the whole cover
    let payload = sf20_step_payload(&sf20_cover(0x00, 0, 4), &rle, &[]);

    let plan = super::parse_hdiffsf20_steps(
        &payload,
        super::Sf20PlanLimits {
            old_len: 4,
            new_data_size: 4,
            cover_count: 1,
            step_mem_size: 256,
        },
    )
    .expect("plan");
    assert_eq!(plan.steps.len(), 1);
    assert_eq!(plan.steps[0].output_start, 0);
    assert_eq!(plan.steps[0].output_len, 4);
    assert_eq!(plan.steps[0].covers.len(), 1);
}

#[test]
fn sf20_step_rendering_rejects_ranges_past_the_payload() {
    let step = super::Sf20StepPlan {
        output_start: 0,
        output_len: 1,
        rle_range: 0..8,
        gap_range: 0..0,
        covers: Vec::new(),
    };
    let old = self::old_data(b"abcd");

    let error = super::render_hdiffsf20_step(&old, b"ab", &step, &mut vec![0; step.output_len])
        .expect_err("past payload");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 step referenced bytes past payload")
    );
}

#[test]
fn sf20_step_rendering_rejects_a_gap_buffer_that_ends_early() {
    let step = super::Sf20StepPlan {
        output_start: 0,
        output_len: 4,
        rle_range: 0..1,
        gap_range: 1..1,
        covers: vec![super::Sf20CoverPlan {
            old_start: 0,
            cover_len: 2,
            gap_len: 2,
        }],
    };
    let old = self::old_data(b"abcd");

    let error = super::render_hdiffsf20_step(&old, &[0x02], &step, &mut vec![0; step.output_len])
        .expect_err("short gap buffer");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 step gap bytes ended unexpectedly")
    );
}

#[test]
fn sf20_step_rendering_rejects_a_cover_past_the_source() {
    let step = super::Sf20StepPlan {
        output_start: 0,
        output_len: 8,
        rle_range: 0..0,
        gap_range: 0..0,
        covers: vec![super::Sf20CoverPlan {
            old_start: 0,
            cover_len: 8,
            gap_len: 0,
        }],
    };
    let old = self::old_data(b"abcd");

    let error = super::render_hdiffsf20_step(&old, b"", &step, &mut vec![0; step.output_len])
        .expect_err("cover past source");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 cover exceeded source bounds")
    );
}

#[test]
fn sf20_step_rendering_rejects_leftover_gap_bytes() {
    let step = super::Sf20StepPlan {
        output_start: 0,
        output_len: 2,
        rle_range: 0..1,
        gap_range: 1..3,
        covers: vec![super::Sf20CoverPlan {
            old_start: 0,
            cover_len: 2,
            gap_len: 0,
        }],
    };
    let old = self::old_data(b"abcd");

    let error = super::render_hdiffsf20_step(
        &old,
        &[0x02, b'X', b'Y'],
        &step,
        &mut vec![0; step.output_len],
    )
    .expect_err("leftover gap bytes");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 step left unused gap bytes")
    );
}

#[test]
fn sf20_step_rendering_rejects_a_step_shorter_than_its_declared_length() {
    let step = super::Sf20StepPlan {
        output_start: 0,
        output_len: 3,
        rle_range: 0..1,
        gap_range: 1..1,
        covers: vec![super::Sf20CoverPlan {
            old_start: 0,
            cover_len: 2,
            gap_len: 0,
        }],
    };
    let old = self::old_data(b"abcd");

    let error = super::render_hdiffsf20_step(&old, &[0x02], &step, &mut vec![0; step.output_len])
        .expect_err("rendered size mismatch");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 rendered step size mismatch")
    );
}

#[test]
fn sf20_step_writes_reject_length_and_range_mismatches() {
    let step = super::Sf20StepPlan {
        output_start: 0,
        output_len: 2,
        rle_range: 0..1,
        gap_range: 1..1,
        covers: vec![super::Sf20CoverPlan {
            old_start: 0,
            cover_len: 2,
            gap_len: 0,
        }],
    };
    let old = self::old_data(b"abcd");
    let mut output = [0u8; 4];

    assert!(
        super::render_hdiffsf20_step(&old, &[2], &step, &mut output[..3])
            .expect_err("length mismatch")
            .to_string()
            .contains("HDIFFSF20 rendered step length mismatch")
    );
    super::render_hdiffsf20_step(&old, &[2], &step, &mut output[..2]).expect("step write");
    assert_eq!(&output, b"ab\0\0");

    let past_end = super::Sf20StepPlan {
        covers: vec![super::Sf20CoverPlan {
            old_start: 0,
            cover_len: 3,
            gap_len: 0,
        }],
        ..step
    };
    assert!(
        super::render_hdiffsf20_step(&old, &[3], &past_end, &mut output[..2])
            .expect_err("past target end")
            .to_string()
            .contains("HDIFFSF20 step output exceeded target size")
    );
}

#[test]
fn sf20_payload_reads_report_a_payload_past_the_patch() {
    let mut patch = build_hdiffsf20_header(4, 4, 1, b"ABCD");
    patch.truncate(patch.len() - 2);
    let (bytes, header) = parsed_hdiffsf20(patch);

    let error = read_hdiffsf20_diff(&bytes, &header).expect_err("payload past patch end");
    assert!(
        error
            .to_string()
            .contains("HDIFF_CHUNK_EXCEEDED_PATCH_LENGTH")
    );
}

#[test]
fn sf20_payload_reads_decompress_a_compressed_payload() {
    let plain = b"single stream payload bytes bytes bytes bytes";
    let compressed = rom_weaver_core::codecs::encode_zstd(plain, 3).expect("zstd encode");

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFFSF20&zstd");
    patch.push(0);
    write_var_u64(&mut patch, plain.len() as u64);
    write_var_u64(&mut patch, 4);
    write_var_u64(&mut patch, 1);
    write_var_u64(&mut patch, 256);
    write_var_u64(&mut patch, plain.len() as u64);
    write_var_u64(&mut patch, compressed.len() as u64);
    patch.extend_from_slice(&compressed);

    let (bytes, header) = parsed_hdiffsf20(patch);
    assert_eq!(
        read_hdiffsf20_diff(&bytes, &header).expect("payload"),
        plain
    );
}

#[test]
fn sf20_apply_copies_the_tail_bytes_carried_by_a_final_zero_length_cover() {
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 2); // len_zero covering the single cover
    let covers = [sf20_cover(0x00, 0, 2), sf20_cover(0x00, 2, 0)].concat();
    let payload = sf20_step_payload(&covers, &rle, b"TL");
    let (bytes, header) = parsed_hdiffsf20(build_hdiffsf20_header(4, 4, 2, &payload));

    assert_eq!(
        apply_hdiffsf20(b"abcd", &bytes, &header).expect("apply"),
        b"abTL"
    );
}

#[test]
fn sf20_parallel_and_serial_step_rendering_agree() {
    let source = b"single stream fixture bytes";
    let (bytes, header) = parsed_hdiffsf20(build_hdiffsf20_nocomp_identity_two_steps(source));
    let old = self::old_data(source);

    let serial =
        apply_hdiffsf20_with_step_parallelism(&old, &bytes, &header, false).expect("serial steps");
    let parallel =
        apply_hdiffsf20_with_step_parallelism(&old, &bytes, &header, true).expect("parallel steps");

    assert!(!serial.used_parallelism);
    assert!(parallel.used_parallelism);
    assert_eq!(serial.output, source);
    assert_eq!(parallel.output, serial.output);
}

#[test]
fn sf20_rle_decoder_reports_a_value_buffer_that_ends_early() {
    let bytes = [0x00u8, 0x04, 1, 2];
    let mut decoder = super::HdiffSf20RleDecoder::new(&bytes);
    let mut target = [0u8; 4];

    let error = decoder.add(&mut target).expect_err("short value buffer");
    assert!(
        error
            .to_string()
            .contains("HDIFFSF20 rle data ended unexpectedly")
    );
}

#[test]
fn sf20_rle_decoder_skips_a_zero_run_then_adds_a_value_run() {
    // zero run of 1, value run of 2 carrying [5, 6].
    let target = finishes_within_deadline(|| {
        let bytes = [1u8, 2, 5, 6];
        let mut decoder = super::HdiffSf20RleDecoder::new(&bytes);
        let mut target = [0u8; 3];
        decoder.add(&mut target).expect("rle");
        target
    });
    assert_eq!(target, [0, 5, 6]);
}

#[test]
fn sf20_steps_must_start_at_or_after_the_previous_step_end() {
    let limits = super::Sf20PlanLimits {
        old_len: 0,
        new_data_size: 0,
        cover_count: 0,
        step_mem_size: 0,
    };
    let mut parser = super::Sf20PlanParser::new(&[], limits);
    parser.check_step_follows_previous(0).expect("first step");
    parser.steps.push(super::Sf20StepPlan {
        output_start: 4,
        output_len: 6,
        rle_range: 0..0,
        gap_range: 0..0,
        covers: Vec::new(),
    });

    let overlap = parser
        .check_step_follows_previous(9)
        .expect_err("start inside the previous step");
    assert!(
        overlap
            .to_string()
            .contains("HDIFFSF20 step output ranges overlapped"),
        "{overlap}"
    );
    parser
        .check_step_follows_previous(10)
        .expect("adjacent step");
    parser.check_step_follows_previous(15).expect("later step");
}

#[test]
fn hdiff13_rle_reports_a_code_buffer_that_ends_early() {
    // rle_type 3 (copy) runs: 0xC3 is length 4, 0xC0 length 1, 0xC1 length 2.
    let cases: [(&str, &[u8], &[u8], usize); 2] = [
        ("one run longer than the code", &[0xC3], &[1, 2], 4),
        (
            "second run after a partly used code",
            &[0xC0, 0xC1],
            &[1, 2],
            3,
        ),
    ];
    for (label, ctrl, code, target_len) in cases {
        let mut target = vec![0u8; target_len];
        let mut decoder = super::HdiffRleDecoder::new(ctrl, code);

        let error = decoder.add(&mut target).expect_err(label);
        assert!(
            error
                .to_string()
                .contains("HDiffPatch rle_code ended unexpectedly"),
            "{label}: {error}"
        );
    }
}

#[test]
fn hdiff13_rle_applies_a_set_run_then_a_copy_run() {
    let mut target = [0u8; 4];
    // set-value run of 2, then a copy run of 2
    let mut decoder = super::HdiffRleDecoder::new(&[0x81, 0xC1], &[5, 7, 9]);

    decoder.add(&mut target).expect("rle");

    assert_eq!(target, [5, 5, 7, 9]);
    assert_eq!(decoder.ctrl_index, 2);
    assert_eq!(decoder.code_index, 3);
    decoder.finish().expect("streams fully consumed");
}

#[test]
fn hdiff13_rle_reports_control_bytes_that_run_out_before_the_target_is_full() {
    let mut target = [1u8, 2, 3, 4];
    let mut decoder = super::HdiffRleDecoder::new(&[], &[]);

    let error = decoder.add(&mut target).expect_err("no control bytes");
    assert!(
        error
            .to_string()
            .contains("HDiffPatch rle_ctrl ended unexpectedly")
    );
}

#[test]
fn hdiff13_streams_exact_buffer_sized_covers_without_empty_writes() {
    struct ChunkWriter<'a> {
        expected: &'a [u8],
        position: usize,
    }

    impl std::io::Write for ChunkWriter<'_> {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            assert!(!bytes.is_empty(), "unexpected empty output write");
            let remaining = self.expected.len() - self.position;
            assert_eq!(bytes.len(), remaining.min(1_048_576), "output chunk size");
            let end = self.position + bytes.len();
            assert_eq!(bytes, &self.expected[self.position..end], "output bytes");
            self.position = end;
            Ok(bytes.len())
        }

        fn write_all(&mut self, bytes: &[u8]) -> std::io::Result<()> {
            self.write(bytes).map(|_| ())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    for source_len in [1_048_576, 2_097_152] {
        let mut source = vec![0x12; source_len];
        source[..1_048_576].fill(0xfe);
        let mut cover = vec![0];
        write_var_u64(&mut cover, 0);
        write_var_u64(&mut cover, source_len as u64);
        let (patch, header) = parsed_hdiff13(build_hdiff13_parts(&Hdiff13Parts {
            new_data_size: source_len as u64,
            old_data_size: source_len as u64,
            cover_count: 1,
            cover: &cover,
            rle_ctrl: &rle0_ctrl_spanning(source_len),
            rle_code: &[],
            new_diff: &[],
        }));
        let chunks = read_hdiff13_chunks(&patch, &header, false).expect("chunks");
        let mut output = ChunkWriter {
            expected: &source,
            position: 0,
        };
        let old = self::old_data(&source);

        let written = super::apply_hdiff13_with_chunks(&old, &header, chunks, &mut output)
            .expect("stream exact buffer boundaries");

        assert_eq!(written, source_len);
        assert_eq!(output.position, source_len);
    }
}

#[test]
fn hdiff13_streams_rle_across_gaps_cover_buffers_and_tail() {
    let temp = TestDir::new();
    let input_path = temp.child("source.bin");
    let patch_path = temp.child("stream.hdiff");
    let output_path = temp.child("output.bin");
    let source = vec![0xfe; 2 * 1024 * 1024 + 19];
    let mut cover = vec![0];
    write_var_u64(&mut cover, 3);
    write_var_u64(&mut cover, source.len() as u64);
    let new_len = source.len() + 7;
    let set_len = 1024 * 1024 + 4;
    let mut rle_code = vec![1];
    rle_code.extend(vec![2; new_len - set_len]);
    let patch = build_hdiff13_parts(&Hdiff13Parts {
        new_data_size: new_len as u64,
        old_data_size: source.len() as u64,
        cover_count: 1,
        cover: &cover,
        rle_ctrl: &[0xa0, 0xc0, 0x80, 0x03, 0xe0, 0xc0, 0x80, 0x15],
        rle_code: &rle_code,
        new_diff: b"XYZtail",
    });
    fs::write(&input_path, &source).expect("source");
    fs::write(&patch_path, patch).expect("patch");
    let mut expected = b"XYZ".to_vec();
    expected.extend_from_slice(&source);
    expected.extend_from_slice(b"tail");
    // Only the covered bytes take the rle delta; the 3 gap bytes and the 4 tail bytes
    // come straight from new_data_diff.
    let covered = 3..expected.len() - 4;
    for index in covered {
        expected[index] = expected[index].wrapping_add(if index < set_len { 1 } else { 2 });
    }

    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    for threads in [1, 4] {
        let context = test_context_with_threads(&temp, threads);
        let report = handler
            .apply(
                &PatchApplyRequest {
                    input: input_path.clone(),
                    patches: vec![patch_path.clone()],
                    output: output_path.clone(),
                },
                &context,
            )
            .expect("stream apply");
        assert_eq!(fs::read(&output_path).expect("output"), expected);
        assert!(report.label.contains(&format!("output {new_len} byte(s)")));
        let report = handler
            .validate(
                &PatchValidateRequest {
                    input: input_path.clone(),
                    patches: vec![patch_path.clone()],
                },
                &context,
            )
            .expect("validate");
        assert!(
            report
                .label
                .contains(&format!("output would be {new_len} byte(s)"))
        );
    }
}

#[test]
fn hdiff13_streaming_propagates_output_write_errors() {
    let patch = build_uncompressed_hdiff13_patch(b"old", b"new bytes").expect("patch");
    let (patch, header) = parsed_hdiff13(patch);
    let chunks = read_hdiff13_chunks(&patch, &header, false).expect("chunks");
    let old = self::old_data(b"old");
    let mut target = [0u8; 2];
    let mut output = std::io::Cursor::new(target.as_mut_slice());
    let error = super::apply_hdiff13_with_chunks(&old, &header, chunks, &mut output)
        .expect_err("short output");
    assert!(
        error.to_string().contains("failed to write whole buffer"),
        "{error}"
    );
}

#[test]
fn sf20_parallel_steps_preserve_gaps_value_rle_empty_steps_and_tail() {
    let first = sf20_step_payload(&sf20_cover(0, 2, 2), &[0, 2, 1, 255], b"XY");
    let middle = sf20_step_payload(&sf20_cover(0, 1, 4), &[4], b"Z");
    let tail_only = sf20_step_payload(&sf20_cover(0, 1, 0), &[], b"T");
    let payload = [first, middle, tail_only].concat();
    let (bytes, header) = parsed_hdiffsf20(build_hdiffsf20_header(10, 6, 3, &payload));
    let old = self::old_data(b"abcdef");
    for parallel in [false, true] {
        let applied =
            apply_hdiffsf20_with_step_parallelism(&old, &bytes, &header, parallel).expect("apply");
        assert_eq!(applied.output, b"XYbaZcdefT");
        assert_eq!(applied.used_parallelism, parallel);
    }
}

#[test]
fn streamed_apply_and_validate_match_upstream_hdiff13_codec_fixtures() {
    let temp = TestDir::new();
    let source_path = fixture_path("source.bin");
    let expected = fs::read(fixture_path("target.bin")).expect("target fixture");
    let output = temp.child("output.bin");
    let handler = HdiffPatchHandler::new(&HDIFFPATCH);
    for fixture in [
        "upstream-hdiff13-zstd.hdiff",
        "upstream-hdiff13-zlib.hdiff",
        "upstream-hdiff13-bz2.hdiff",
        "upstream-hdiff13-lzma.hdiff",
        "upstream-hdiff13-lzma2.hdiff",
    ] {
        for threads in [1, 4] {
            let context = test_context_with_threads(&temp, threads);
            handler
                .apply(
                    &PatchApplyRequest {
                        input: source_path.clone(),
                        patches: vec![fixture_path(fixture)],
                        output: output.clone(),
                    },
                    &context,
                )
                .unwrap_or_else(|error| panic!("{fixture}: {error}"));
            assert_eq!(fs::read(&output).expect("output"), expected, "{fixture}");
            handler
                .validate(
                    &PatchValidateRequest {
                        input: source_path.clone(),
                        patches: vec![fixture_path(fixture)],
                    },
                    &context,
                )
                .unwrap_or_else(|error| panic!("{fixture} validate: {error}"));
        }
    }
}

#[test]
fn streamed_apply_can_replace_its_source_file() {
    let temp = TestDir::new();
    let input = temp.child("source.bin");
    let patch = temp.child("update.hdiff");
    let source = vec![0x5a; 2 * 1024 * 1024 + 1];
    fs::write(&input, &source).expect("source");
    fs::write(
        &patch,
        build_identity_hdiff13_patch_with_cover_and_rle(&source),
    )
    .expect("patch");
    HdiffPatchHandler::new(&HDIFFPATCH)
        .apply(
            &PatchApplyRequest {
                input: input.clone(),
                patches: vec![patch],
                output: input.clone(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect("in-place apply");
    assert_eq!(fs::read(input).expect("output"), source);
}

#[test]
fn streamed_apply_keeps_existing_output_when_a_cover_is_malformed() {
    let temp = TestDir::new();
    let input = temp.child("source.bin");
    let patch = temp.child("update.hdiff");
    let output = temp.child("output.bin");
    fs::write(&input, b"abcd").expect("source");
    fs::write(&output, b"keep existing output").expect("existing output");
    let cover = [0, 2, 8];
    fs::write(
        &patch,
        build_hdiff13_parts(&Hdiff13Parts {
            new_data_size: 10,
            old_data_size: 4,
            cover_count: 1,
            cover: &cover,
            rle_ctrl: &rle0_ctrl_spanning(10),
            rle_code: &[],
            new_diff: b"XY",
        }),
    )
    .expect("patch");
    let error = HdiffPatchHandler::new(&HDIFFPATCH)
        .apply(
            &PatchApplyRequest {
                input,
                patches: vec![patch],
                output: output.clone(),
            },
            &test_context_with_threads(&temp, 4),
        )
        .expect_err("source bounds");
    assert!(
        error
            .to_string()
            .contains("HDIFF_COVER_EXCEEDED_OLD_BOUNDS"),
        "{error}"
    );
    assert_eq!(
        fs::read(output).expect("existing output"),
        b"keep existing output"
    );
}

// quality-reason: StagedOutput only detects hard links on Unix; elsewhere it replaces by rename (see rom-weaver-core output_replace.rs and its matching cfg(unix) test).
#[cfg(unix)]
#[test]
fn streamed_apply_preserves_hard_links_when_output_aliases_the_source() {
    let temp = TestDir::new();
    let input = temp.child("source.bin");
    let output = temp.child("alias.bin");
    let patch = temp.child("update.hdiff");
    fs::write(&input, b"abcd").expect("source");
    fs::hard_link(&input, &output).expect("output hard link");
    fs::write(
        &patch,
        build_hdiff13_single_cover_with_rle(4, 4, 4, &[0x83], &[1]),
    )
    .expect("patch");
    HdiffPatchHandler::new(&HDIFFPATCH)
        .apply(
            &PatchApplyRequest {
                input: input.clone(),
                patches: vec![patch],
                output: output.clone(),
            },
            &test_context_with_threads(&temp, 1),
        )
        .expect("apply through hard link");
    assert_eq!(fs::read(input).expect("source alias"), b"bcde");
    assert_eq!(fs::read(output).expect("output"), b"bcde");
}

fn apply_patch_file(
    input: &Path,
    patch: &Path,
    threads: usize,
) -> rom_weaver_core::Result<Vec<u8>> {
    let temp = TestDir::new();
    let output = temp.child("output.bin");
    HdiffPatchHandler::new(&HDIFFPATCH).apply(
        &PatchApplyRequest {
            input: input.to_path_buf(),
            patches: vec![patch.to_path_buf()],
            output: output.clone(),
        },
        &test_context_with_threads(&temp, threads),
    )?;
    Ok(fs::read(output).expect("output"))
}

fn write_patch_and_apply(
    old: &[u8],
    patch: &[u8],
    threads: usize,
) -> rom_weaver_core::Result<Vec<u8>> {
    let temp = TestDir::new();
    let input = temp.child("input.bin");
    let patch_path = temp.child("patch.hdiff");
    fs::write(&input, old).expect("input");
    fs::write(&patch_path, patch).expect("patch");
    apply_patch_file(&input, &patch_path, threads)
}

/// Replaces the compressor name of an `HDIFF13&nocomp` / `HDIFFSF20&nocomp` header.
fn with_compressor_name(patch: &[u8], magic: &str, name: &str) -> Vec<u8> {
    let prefix = format!("{magic}&nocomp\0");
    assert!(patch.starts_with(prefix.as_bytes()), "unexpected header");
    let mut renamed = format!("{magic}&{name}\0").into_bytes();
    renamed.extend_from_slice(&patch[prefix.len()..]);
    renamed
}

// crafted-accept-*.ref is the output hpatchz produced for the matching .hdiff.
const CRAFTED_ACCEPTED_PATCHES: [&str; 28] = [
    "h13_base",
    "h13_cover_rle_add",
    "h13_cover_rle_unrle",
    "h13_empty_new",
    "h13_extra_fields",
    "h13_gap_rle_nonzero",
    "h13_neg_delta_overlap",
    "h13_newsize_small",
    "h13_tail_rle_nonzero",
    "h13_type_brotli",
    "h13_type_bzip2",
    "h13_type_lz4",
    "h13_type_lzham",
    "h13_type_nocomp",
    "h13_type_NOCOMP",
    "h13_type_pbzip2",
    "h13_type_pzlib",
    "h13_type_tuz",
    "h13_type_unknowncodec",
    "h13_type_zstd_extra",
    "h13_type_ZSTD",
    "h13_zero_len_cover_at_eof",
    "sf20_base",
    "sf20_cc0_newsize0",
    "sf20_rle_vals",
    "sf20_type_nocomp",
    "sf20_type_zstd",
    "sf20_type_ZSTD",
];

// Patches the reference hpatchz rejects (patch.c structural checks).
const CRAFTED_REJECTED_PATCHES: [&str; 17] = [
    "h13_cc_too_small",
    "h13_rle_empty",
    "h13_rle_short",
    "h13_rle_ends_at_cover",
    "h13_rle_long",
    "h13_trail_cover",
    "h13_trail_file",
    "h13_trail_newdiff",
    "h13_trail_rlecode",
    "h13_trail_rlectrl_extra",
    "h13_varint_overflow_newsize",
    "sf20_cc0_newsize5",
    "sf20_comp_gt_unc",
    "sf20_extra_cover_bytes",
    "sf20_stepmem_small",
    "sf20_tail_after_covers",
    "sf20_trailing_byte",
];

#[test]
fn crafted_patches_the_reference_applies_produce_its_output() {
    let old = fixture_path("crafted-old.bin");
    for name in CRAFTED_ACCEPTED_PATCHES {
        let patch = fixture_path(&format!("crafted-accept-{name}.hdiff"));
        let expected = fs::read(fixture_path(&format!("crafted-accept-{name}.ref")))
            .expect("reference output");
        for threads in [1, 4] {
            let output = apply_patch_file(&old, &patch, threads)
                .unwrap_or_else(|error| panic!("{name} ({threads} thread(s)): {error}"));
            assert_eq!(output, expected, "{name} ({threads} thread(s))");
        }
    }
}

#[test]
fn crafted_patches_the_reference_rejects_are_rejected() {
    let old = fixture_path("crafted-old.bin");
    for name in CRAFTED_REJECTED_PATCHES {
        let patch = fixture_path(&format!("crafted-reject-{name}.hdiff"));
        for threads in [1, 4] {
            assert!(
                apply_patch_file(&old, &patch, threads).is_err(),
                "{name} ({threads} thread(s)) must be rejected"
            );
        }
    }
}

#[test]
fn hdiff13_raw_chunks_ignore_an_unusable_compressor_name() {
    let old = b"source";
    let new = b"replacement";
    let patch = build_uncompressed_hdiff13_patch(old, new).expect("patch");
    for name in [
        "lz4", "brotli", "lzham", "tuz", "7zXZ", "pzlib", "bzip2", "mystery",
    ] {
        let renamed = with_compressor_name(&patch, "HDIFF13", name);
        assert_eq!(
            write_patch_and_apply(old, &renamed, 1)
                .unwrap_or_else(|error| panic!("{name}: {error}")),
            new,
            "{name}"
        );
    }
}

#[test]
fn hdiffsf20_raw_payload_ignores_an_unusable_compressor_name() {
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 4); // len_zero covering the whole cover
    let payload = sf20_step_payload(&sf20_cover(0x00, 0, 4), &rle, &[]);
    let patch = build_hdiffsf20_header(4, 4, 1, &payload);
    for name in ["lz4", "brotli", "7zXZ", "mystery"] {
        let renamed = with_compressor_name(&patch, "HDIFFSF20", name);
        assert_eq!(
            write_patch_and_apply(b"abcd", &renamed, 1)
                .unwrap_or_else(|error| panic!("{name}: {error}")),
            b"abcd",
            "{name}"
        );
    }
}

#[test]
fn raw_patches_ignore_a_compressor_name_that_is_not_utf8() {
    let old = b"abcd";
    let hdiff13 = build_uncompressed_hdiff13_patch(b"old", b"replacement").expect("patch");
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 4);
    let payload = sf20_step_payload(&sf20_cover(0x00, 0, 4), &rle, &[]);
    let sf20 = build_hdiffsf20_header(4, 4, 1, &payload);
    for (magic, patch, old, expected) in [
        (
            "HDIFF13",
            hdiff13,
            b"old".as_slice(),
            b"replacement".as_slice(),
        ),
        ("HDIFFSF20", sf20, old.as_slice(), old.as_slice()),
    ] {
        for name in [&[0xFFu8][..], b"zs\xC3", b"\xFE\xFFnocomp"] {
            let prefix = format!("{magic}&nocomp\0");
            let mut renamed = format!("{magic}&").into_bytes();
            renamed.extend_from_slice(name);
            renamed.push(0);
            renamed.extend_from_slice(&patch[prefix.len()..]);

            assert_eq!(
                write_patch_and_apply(old, &renamed, 1)
                    .unwrap_or_else(|error| panic!("{magic} {name:?}: {error}")),
                expected,
                "{magic} {name:?}"
            );

            let temp = TestDir::new();
            let patch_path = temp.child("raw.hdiff");
            fs::write(&patch_path, &renamed).expect("patch");
            let report = HdiffPatchHandler::new(&HDIFFPATCH)
                .parse(&patch_path, &test_context_with_threads(&temp, 1))
                .unwrap_or_else(|error| panic!("{magic} {name:?}: {error}"));
            assert_eq!(report.status, rom_weaver_core::OperationStatus::Succeeded);
        }
    }
}

#[test]
fn hdiff13_compressed_chunk_with_a_name_that_is_not_utf8_is_unrecognized() {
    let patch = build_zstd_hdiff13_patch(b"old", &vec![b'A'; 4096]);
    let prefix = b"HDIFF13&zstd\0";
    let mut renamed = b"HDIFF13&\xFF\xFEzstd\0".to_vec();
    renamed.extend_from_slice(&patch[prefix.len()..]);
    let error = write_patch_and_apply(b"old", &renamed, 1).expect_err("non-UTF-8 plugin name");
    let message = error.to_string();
    assert!(
        message.contains("HDIFF_COMPRESSION_UNRECOGNIZED"),
        "{message}"
    );
    assert!(!message.contains("non-UTF8"), "{message}");
}

#[test]
fn hdiff13_compressed_chunk_with_a_defined_but_undecodable_plugin_is_not_supported() {
    let patch = build_zstd_hdiff13_patch(b"old", &vec![b'A'; 4096]);
    for name in ["lz4", "brotli", "lzham", "tuz", "7zXZ"] {
        let renamed = {
            let prefix = b"HDIFF13&zstd\0";
            let mut renamed = format!("HDIFF13&{name}\0").into_bytes();
            renamed.extend_from_slice(&patch[prefix.len()..]);
            renamed
        };
        let error = write_patch_and_apply(b"old", &renamed, 1).expect_err("undecodable plugin");
        assert!(
            matches!(
                &error,
                RomWeaverError::Unsupported(UnsupportedOp::HdiffCompression { compression })
                    if compression.eq_ignore_ascii_case(name)
            ),
            "{name}: {error}"
        );
    }
    let renamed = {
        let mut renamed = b"HDIFF13&mystery\0".to_vec();
        renamed.extend_from_slice(&patch[b"HDIFF13&zstd\0".len()..]);
        renamed
    };
    let error = write_patch_and_apply(b"old", &renamed, 1).expect_err("unknown plugin");
    assert!(error.to_string().contains("HDIFF_COMPRESSION_UNRECOGNIZED"));
}

#[test]
fn hdiff13_compressed_chunks_accept_the_reference_plugin_aliases() {
    let old = b"01234567890123456789";
    let new = b"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
    let patch = build_bz2_hdiff13_patch(old, new);
    for name in ["bzip2", "pbzip2"] {
        let mut renamed = format!("HDIFF13&{name}\0").into_bytes();
        renamed.extend_from_slice(&patch[b"HDIFF13&bz2\0".len()..]);
        assert_eq!(
            write_patch_and_apply(old, &renamed, 1).expect(name),
            new,
            "{name}"
        );
    }
}

#[test]
fn hdiff13_gap_and_tail_bytes_skip_the_rle_delta() {
    // Output is [gap XY][cover over "ab"][tail TL] in the first case and [cover][tail] in the
    // second; one rle "set +5" run spans every output byte, but only covered bytes take it
    // (patch.c copies gap and tail bytes from new_data_diff and only skips the rle over them).
    let mut rle_ctrl = Vec::new();
    super::write_rle_ctrl(&mut rle_ctrl, 2, 4);
    let mut gap_cover = vec![0x00u8];
    write_var_u64(&mut gap_cover, 2); // two new bytes precede the cover
    write_var_u64(&mut gap_cover, 2);
    let mut tail_cover = vec![0x00u8];
    write_var_u64(&mut tail_cover, 0);
    write_var_u64(&mut tail_cover, 2);
    for (cover, new_diff, expected) in [(&gap_cover, b"XY", b"XYfg"), (&tail_cover, b"TL", b"fgTL")]
    {
        let patch = build_hdiff13_parts(&Hdiff13Parts {
            new_data_size: 4,
            old_data_size: 2,
            cover_count: 1,
            cover,
            rle_ctrl: &rle_ctrl,
            rle_code: &[5],
            new_diff,
        });
        for threads in [1, 4] {
            assert_eq!(
                write_patch_and_apply(b"ab", &patch, threads).expect("apply"),
                expected,
                "{threads} thread(s)"
            );
        }
    }
}

#[test]
fn hdiff13_rejects_streams_that_are_not_consumed_exactly() {
    let mut cover = vec![0x00u8];
    write_var_u64(&mut cover, 0);
    write_var_u64(&mut cover, 2);
    let mut two_covers = cover.clone();
    two_covers.extend_from_slice(&[0x00, 0, 0]); // a second, empty cover
    let rle0 = rle0_ctrl_spanning(2);
    let mut rle0_then_extra = rle0.clone();
    rle0_then_extra.push(0x00);
    let valid = Hdiff13Parts {
        new_data_size: 2,
        old_data_size: 2,
        cover_count: 1,
        cover: &cover,
        rle_ctrl: &rle0,
        rle_code: &[],
        new_diff: &[],
    };
    assert_eq!(
        write_patch_and_apply(b"ab", &build_hdiff13_parts(&valid), 1).expect("valid control"),
        b"ab"
    );

    let cases = [
        (
            "cover bytes beyond cover_count",
            Hdiff13Parts {
                cover: &two_covers,
                ..valid
            },
            "HDIFF_STREAM_NOT_CONSUMED",
        ),
        (
            "unused new_data_diff byte",
            Hdiff13Parts {
                new_diff: b"Z",
                ..valid
            },
            "HDIFF_STREAM_NOT_CONSUMED",
        ),
        (
            "unused rle_code byte",
            Hdiff13Parts {
                rle_code: &[0],
                ..valid
            },
            "HDIFF_STREAM_NOT_CONSUMED",
        ),
        (
            "unused rle_ctrl record",
            Hdiff13Parts {
                rle_ctrl: &rle0_then_extra,
                ..valid
            },
            "HDIFF_STREAM_NOT_CONSUMED",
        ),
        (
            "partly consumed rle streams",
            Hdiff13Parts {
                rle_ctrl: &[0xC1, 0x00], // a copy run of 2, then an unused rle0 record
                rle_code: &[1, 2, 3, 4, 5],
                ..valid
            },
            "rle_ctrl_left=1, rle_code_left=3",
        ),
        (
            "rle_ctrl shorter than the output",
            Hdiff13Parts {
                rle_ctrl: &[],
                ..valid
            },
            "rle_ctrl ended unexpectedly",
        ),
    ];
    for (label, parts, expected_message) in cases {
        let error = write_patch_and_apply(b"ab", &build_hdiff13_parts(&parts), 1).expect_err(label);
        let message = error.to_string();
        assert!(message.contains(expected_message), "{label}: {message}");
    }

    let mut trailing = build_hdiff13_parts(&valid);
    trailing.push(0);
    let error = write_patch_and_apply(b"ab", &trailing, 1).expect_err("trailing byte");
    assert!(
        error.to_string().contains("HDIFF_TRAILING_BYTES"),
        "{error}"
    );
}

#[test]
fn hdiff_varints_that_would_drop_set_bits_fail() {
    // 2^70 + 4: the leading group of the first byte is shifted out of the top of a u64.
    let mut overflowing = vec![0x81u8];
    overflowing.extend_from_slice(&[0x80; 9]);
    overflowing.push(0x04);
    let mut index = 0usize;
    let error = super::read_rle_varint(&overflowing, &mut index, "probe").expect_err("2^70 + 4");
    assert!(error.to_string().contains("overflowed"), "{error}");
    let mut index = 0usize;
    let error = super::read_var_u64(&overflowing, &mut index, "probe").expect_err("2^70 + 4");
    assert!(error.to_string().contains("overflowed"), "{error}");

    // u64::MAX still fits, and 2^64 is the first value that does not.
    let mut max = vec![0x81u8];
    max.extend_from_slice(&[0xff; 8]);
    max.push(0x7f);
    let mut index = 0usize;
    assert_eq!(
        super::read_var_u64(&max, &mut index, "probe").expect("u64::MAX"),
        u64::MAX
    );
    let mut too_big = vec![0x82u8];
    too_big.extend_from_slice(&[0x80; 8]);
    too_big.push(0x00);
    let mut index = 0usize;
    assert!(super::read_var_u64(&too_big, &mut index, "probe").is_err());
}

#[test]
fn hdiffsf20_rejects_a_zero_length_cover_that_is_not_the_last_cover() {
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 4);
    let covers = [sf20_cover(0x00, 0, 0), sf20_cover(0x00, 0, 4)].concat();
    let payload = sf20_step_payload(&covers, &rle, &[]);
    let patch = build_hdiffsf20_header(4, 4, 2, &payload);
    let error = write_patch_and_apply(b"abcd", &patch, 1).expect_err("early zero-length cover");
    assert!(error.to_string().contains("zero-length cover"), "{error}");
}

#[test]
fn hdiffsf20_reports_the_payload_bytes_left_after_the_last_cover() {
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 4);
    let mut payload = sf20_step_payload(&sf20_cover(0x00, 0, 4), &rle, &[]);
    payload.extend_from_slice(b"xyz");
    let patch = build_hdiffsf20_header(4, 4, 1, &payload);
    let error = write_patch_and_apply(b"abcd", &patch, 1).expect_err("trailing payload bytes");
    let message = error.to_string();
    assert!(message.contains("HDIFF_STREAM_NOT_CONSUMED"), "{message}");
    assert!(message.contains("bytes_left=3"), "{message}");
}

#[test]
fn hdiffsf20_accepts_a_final_step_whose_only_cover_is_empty() {
    // A zero-length cover with no gap adds no output, so the final step produces nothing.
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 4);
    let first = sf20_step_payload(&sf20_cover(0x00, 0, 4), &rle, &[]);
    let empty_last = sf20_step_payload(&sf20_cover(0x00, 0, 0), &[], &[]);
    let patch = build_hdiffsf20_header(4, 4, 2, &[first, empty_last].concat());
    for threads in [1, 4] {
        assert_eq!(
            write_patch_and_apply(b"abcd", &patch, threads)
                .unwrap_or_else(|error| panic!("{threads} thread(s): {error}")),
            b"abcd"
        );
    }
}

#[test]
fn zstd_chunks_may_use_a_window_beyond_the_library_default() {
    // A raw-block zstd frame whose Window_Descriptor (0x90) declares a 2^28 window,
    // above the library default limit of 2^27 but within the HDiffPatch plugin's 2^30.
    let mut frame = vec![0x28, 0xB5, 0x2F, 0xFD, 0x00, 0x90];
    frame.extend_from_slice(&[0x21, 0x00, 0x00]); // last raw block of 4 bytes
    frame.extend_from_slice(b"WXYZ");
    let rle_ctrl = rle0_ctrl_spanning(4);

    let mut patch = Vec::new();
    patch.extend_from_slice(b"HDIFF13&zstd\0");
    for value in [4, 3, 0, 0, 0] {
        write_var_u64(&mut patch, value); // new, old, cover_count, cover size, compressed cover
    }
    write_var_u64(&mut patch, rle_ctrl.len() as u64);
    for value in [0, 0, 0, 4, frame.len() as u64] {
        write_var_u64(&mut patch, value);
    }
    patch.extend_from_slice(&rle_ctrl);
    patch.extend_from_slice(&frame);

    assert_eq!(
        write_patch_and_apply(b"old", &patch, 1).expect("apply"),
        b"WXYZ"
    );
}

#[test]
fn unsupported_but_valid_hdiffz_layouts_are_reported_as_unsupported_not_corrupt() {
    let mut windowed = b"HDIFFW26\x51\x00zstd&xxh128\0".to_vec();
    windowed.extend_from_slice(&[0; 16]);
    let mut endsley = b"ENDSLEY/BSDIFF43".to_vec();
    endsley.extend_from_slice(&[0xf4, 0x3a, 0x03, 0, 0, 0, 0, 0, b'B', b'Z', b'h', b'9']);
    for (label, patch) in [("HDIFFW26", windowed), ("ENDSLEY/BSDIFF43", endsley)] {
        let temp = TestDir::new();
        let patch_path = temp.child("layout.hdiff");
        fs::write(&patch_path, &patch).expect("patch");
        let error = HdiffPatchHandler::new(&HDIFFPATCH)
            .parse(&patch_path, &test_context_with_threads(&temp, 1))
            .expect_err(label);
        assert!(
            matches!(
                &error,
                RomWeaverError::Unsupported(UnsupportedOp::HdiffLayout { layout })
                    if layout.starts_with(label)
            ),
            "{label}: {error}"
        );
        let message = error.to_string();
        assert!(message.contains("not supported"), "{label}: {message}");
        assert!(!message.contains("incomplete"), "{label}: {message}");
        assert!(!message.contains("non-UTF8"), "{label}: {message}");
    }
}

#[test]
fn hdiffsf20_rejects_header_sizes_the_reference_refuses() {
    let mut rle = Vec::new();
    write_var_u64(&mut rle, 4);
    let payload = sf20_step_payload(&sf20_cover(0x00, 0, 4), &rle, &[]);
    let build = |step_mem_size: u64, uncompressed_size: u64, compressed_size: u64| {
        let mut patch = b"HDIFFSF20&zstd\0".to_vec();
        for value in [4, 4, 1, step_mem_size, uncompressed_size, compressed_size] {
            write_var_u64(&mut patch, value);
        }
        patch.extend_from_slice(&payload);
        patch
    };
    let payload_len = payload.len() as u64;
    // step_mem_size may exceed min(new size, payload size) by at most 4 MiB.
    let step_mem_limit = 4 + 4 * 1024 * 1024;

    assert_eq!(
        write_patch_and_apply(b"abcd", &build(step_mem_limit, payload_len, 0), 1)
            .expect("step_mem_size at the limit"),
        b"abcd"
    );
    for (label, patch) in [
        (
            "step_mem_size past the limit",
            build(step_mem_limit + 1, payload_len, 0),
        ),
        (
            "compressed_size above uncompressed_size",
            build(256, payload_len, payload_len + 1),
        ),
    ] {
        let error = write_patch_and_apply(b"abcd", &patch, 1).expect_err(label);
        let message = error.to_string();
        assert!(
            message.contains("HDIFFSF20_HEADER_SIZES_INCONSISTENT"),
            "{label}: {message}"
        );
    }
}

#[test]
fn apply_hdiff13_cover_copy_finishes_after_the_last_old_byte() {
    let source = vec![0x5au8; 1024];
    let patch = build_identity_hdiff13_patch_with_cover_and_rle(&source);
    let expected = source.clone();

    let output = finishes_within_deadline(move || {
        let parsed = parse_hdiff_patch_bytes(patch).expect("parse");
        let super::ParsedPatchVariant::SingleFile13(header) = parsed.variant else {
            panic!("expected hdiff13");
        };
        apply_hdiff13(&source, &parsed.bytes, &header).expect("apply")
    });
    assert_eq!(output, expected);
}

fn hdiff13_header_with_chunks(chunk_sizes: [u64; 4]) -> ParsedHdiff13 {
    ParsedHdiff13 {
        compression: HdiffCompression::NoComp,
        old_data_size: 0,
        new_data_size: 0,
        cover_count: 0,
        cover_buf_size: chunk_sizes[0],
        compress_cover_buf_size: 0,
        rle_ctrl_buf_size: chunk_sizes[1],
        compress_rle_ctrl_buf_size: 0,
        rle_code_buf_size: chunk_sizes[2],
        compress_rle_code_buf_size: 0,
        new_data_diff_size: chunk_sizes[3],
        compress_new_data_diff_size: 0,
        header_end: 0,
    }
}

#[test]
fn hdiff13_thread_capability_needs_two_non_empty_chunks() {
    assert_eq!(
        hdiff13_apply_thread_capability(&hdiff13_header_with_chunks([0, 0, 0, 0])),
        ThreadCapability::single_threaded()
    );
    assert_eq!(
        hdiff13_apply_thread_capability(&hdiff13_header_with_chunks([0, 9, 0, 0])),
        ThreadCapability::single_threaded()
    );
    assert_eq!(
        hdiff13_apply_thread_capability(&hdiff13_header_with_chunks([3, 9, 0, 0])),
        ThreadCapability::parallel(Some(2))
    );
    assert_eq!(
        hdiff13_apply_thread_capability(&hdiff13_header_with_chunks([3, 9, 1, 4])),
        ThreadCapability::parallel(Some(4))
    );
}

#[test]
fn hdiffsf20_thread_capability_needs_two_covers_and_caps_at_64() {
    let header = |cover_count| ParsedHdiffSf20 {
        compression: HdiffCompression::NoComp,
        old_data_size: 0,
        new_data_size: 0,
        cover_count,
        step_mem_size: 0,
        uncompressed_size: 0,
        compressed_size: 0,
        diff_data_pos: 0,
    };
    assert_eq!(
        hdiffsf20_apply_thread_capability(&header(1)),
        ThreadCapability::single_threaded()
    );
    assert_eq!(
        hdiffsf20_apply_thread_capability(&header(2)),
        ThreadCapability::parallel(Some(2))
    );
    assert_eq!(
        hdiffsf20_apply_thread_capability(&header(100)),
        ThreadCapability::parallel(Some(64))
    );
}

#[test]
fn sf20_rle_decoder_keeps_a_zero_run_longer_than_the_target() {
    // Zero run of 1, value run of 1 (0xAA), then a zero run of 5 that spans two calls.
    let (first, second) = finishes_within_deadline(|| {
        let bytes = [0x01, 0x01, 0xAA, 0x05];
        let mut decoder = HdiffSf20RleDecoder::new(&bytes);
        let mut first = [0u8; 3];
        decoder.add(&mut first).expect("first add");
        let mut second = [9u8; 4];
        decoder.add(&mut second).expect("second add");
        (first, second)
    });
    assert_eq!(first, [0x00, 0xAA, 0x00]);
    assert_eq!(second, [9, 9, 9, 9]);
}

#[test]
fn sf20_rle_decoder_keeps_a_value_run_longer_than_the_target() {
    // Zero run of 1, then a value run of 5 that spans two calls.
    let (first, second) = finishes_within_deadline(|| {
        let bytes = [0x01, 0x05, 0x0A, 0x0B, 0x0C, 0x0D, 0x0E];
        let mut decoder = HdiffSf20RleDecoder::new(&bytes);
        let mut first = [1u8; 3];
        decoder.add(&mut first).expect("first add");
        let mut second = [1u8; 3];
        decoder.add(&mut second).expect("second add");
        (first, second)
    });
    assert_eq!(first, [0x01, 0x0B, 0x0C]);
    assert_eq!(second, [0x0D, 0x0E, 0x0F]);
}

#[test]
fn sf20_rle_decoder_does_not_read_past_a_fully_consumed_target() {
    let result = finishes_within_deadline(|| {
        let bytes = [0x00, 0x02, 0x07, 0x08];
        let mut decoder = HdiffSf20RleDecoder::new(&bytes);
        let mut target = [0u8; 2];
        decoder.add(&mut target).expect("add");
        // An empty target needs nothing, so the exhausted stream is not read.
        decoder.add(&mut []).expect("empty add");
        target
    });
    assert_eq!(result, [0x07, 0x08]);
}

#[test]
fn slice_readers_return_bytes_and_advance_the_index() {
    let mut index = 0usize;
    assert_eq!(
        read_u8_slice(&[7, 8], &mut index, "probe").expect("first"),
        7
    );
    assert_eq!(index, 1);
    assert_eq!(
        read_u8_slice(&[7, 8], &mut index, "probe").expect("second"),
        8
    );
    assert_eq!(index, 2);
    let error = read_u8_slice(&[7, 8], &mut index, "probe").expect_err("past the end");
    assert!(
        error.to_string().contains("HDIFF_READ_UNEXPECTED_EOF"),
        "{error}"
    );

    // 0x81 carries a continuation bit and payload 1; 0x00 ends the value: 1 << 7.
    let mut index = 0usize;
    assert_eq!(
        read_var_u64(&[0x81, 0x00, 0x7F], &mut index, "probe").expect("varint"),
        128
    );
    assert_eq!(index, 2);
    let mut index = 0usize;
    assert_eq!(
        read_rle_varint(&[0x81, 0x00], &mut index, "probe").expect("rle varint"),
        128
    );
    // Two tag bits, so 0b0110_0001 is tag 01, continuation, payload 1; then 0x05.
    let mut index = 0usize;
    assert_eq!(
        read_var_u64_tagged_slice(&[0x05], &mut index, 2, 0b0110_0001, "probe").expect("tagged"),
        (1 << 7) | 5
    );
    assert_eq!(index, 1);
}

#[test]
fn hdiff_varint_reads_the_first_byte_only_without_tag_bits() {
    let untagged = decode_hdiff_varint(0, 0xFF, || Ok(0x05)).expect("untagged");
    assert_eq!(untagged, 5);

    // With tag bits the caller already supplied the first byte; reading again is a bug.
    let tagged = decode_hdiff_varint(3, 0b0100_0011, || {
        Err(RomWeaverError::Validation(
            "first byte must not be read".into(),
        ))
    })
    .expect("tagged");
    assert_eq!(tagged, 3);

    // Six tag bits leave one payload bit and a continuation bit.
    let widest = decode_hdiff_varint(6, 0b1100_0001, || Ok(0)).expect("six tag bits");
    assert_eq!(widest, 1);
    let error = decode_hdiff_varint(7, 0, || Ok(0)).expect_err("seven tag bits");
    assert!(
        error.to_string().contains("tag_bits must be <= 6"),
        "{error}"
    );
}
