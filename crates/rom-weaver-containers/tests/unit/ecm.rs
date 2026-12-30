use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use md5::{Digest, Md5};
use rom_weaver_core::{
    ArchiveEntryKindFilter, CancellationToken, ContainerExtractRequest, ContainerProbeRequest,
    NoopProgressSink, OperationContext, ThreadBudget,
};

use super::EcmDecoder;
use crate::ContainerRegistry;
use crate::cd_sector::edc_update;
use crate::test_support::TempPath;

/// Encoded by `bin2ecm` from ecm-tools 1.03; see `tests/fixtures/ecm/README.md`.
const MIXED_SECTORS_ECM: &[u8] = include_bytes!("../fixtures/ecm/mixed-sectors.bin.ecm");
/// Length and MD5 of the image `ecm2bin` decodes from [`MIXED_SECTORS_ECM`].
const UNECM_OUTPUT_LEN: usize = 23_519;
const UNECM_OUTPUT_MD5: &str = "58839997221845e0db4184fffc7b65e9";
/// Offset of the first mode 1 record's stored user data: magic, the raw record's header and 40
/// bytes, the mode 1 header, then 3 address bytes.
const FIRST_MODE1_USER_DATA_OFFSET: usize = 4 + 2 + 40 + 1 + 3;

fn temp_dir(label: &str) -> TempPath {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let path = std::env::temp_dir().join(format!(
        "rom-weaver-ecm-{label}-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    fs::create_dir_all(&path).expect("create temp dir");
    TempPath::new(path)
}

fn context(temp_root: &Path) -> OperationContext {
    OperationContext::new(
        ThreadBudget::Fixed(1),
        temp_root.to_path_buf(),
        Arc::new(NoopProgressSink),
        CancellationToken::new(),
    )
}

fn extract_request(source: &Path, out_dir: &Path) -> ContainerExtractRequest {
    ContainerExtractRequest {
        source: source.to_path_buf(),
        selections: Vec::new(),
        kind_filter: ArchiveEntryKindFilter::default(),
        out_dir: out_dir.to_path_buf(),
        split_bin: false,
        ignore_common_files: false,
        overwrite: true,
        parent: None,
        containing_archive: None,
    }
}

fn write_source(dir: &Path, bytes: &[u8]) -> PathBuf {
    let source = dir.join("disc.bin.ecm");
    fs::write(&source, bytes).expect("write ecm source");
    source
}

fn md5_hex(bytes: &[u8]) -> String {
    Md5::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[test]
fn extract_matches_unecm_output_for_every_record_type() {
    let dir = temp_dir("extract");
    let source = write_source(&dir, MIXED_SECTORS_ECM);
    let registry = ContainerRegistry::new();
    let handler = registry.probe(&source).expect("probe ecm source");
    assert_eq!(handler.descriptor().name, "ecm");

    // The forced request replaces an existing output.
    let out_dir = dir.join("out");
    fs::create_dir_all(&out_dir).expect("create output dir");
    fs::write(out_dir.join("disc.bin"), b"existing").expect("seed existing output");
    handler
        .extract(&extract_request(&source, &out_dir), &context(&dir))
        .expect("extract ecm");

    let decoded = fs::read(out_dir.join("disc.bin")).expect("read decoded image");
    assert_eq!(decoded.len(), UNECM_OUTPUT_LEN);
    assert_eq!(md5_hex(&decoded), UNECM_OUTPUT_MD5);
    assert_eq!(fs::read_dir(&out_dir).expect("list output dir").count(), 1);
}

#[test]
fn probe_details_reports_decoded_size_and_prefix_reads_decode() {
    let dir = temp_dir("probe");
    let source = write_source(&dir, MIXED_SECTORS_ECM);
    let registry = ContainerRegistry::new();
    let handler = registry.find_by_name("ecm").expect("ecm handler");
    let request = ContainerProbeRequest {
        source: source.clone(),
        split_bin: false,
        parent: None,
    };
    let report = handler
        .probe_details(&request, &context(&dir))
        .expect("probe ecm details");
    assert!(
        report
            .label
            .contains(&format!("{UNECM_OUTPUT_LEN} bytes uncompressed")),
        "{}",
        report.label
    );

    let out_dir = dir.join("out");
    handler
        .extract(&extract_request(&source, &out_dir), &context(&dir))
        .expect("extract ecm");
    let decoded = fs::read(out_dir.join("disc.bin")).expect("read decoded image");
    // Ends partway through the second mode 1 sector.
    let prefix_len = 4000;
    let prefixes = handler
        .read_entry_prefixes(
            &request,
            &["disc.bin".to_string()],
            prefix_len,
            &context(&dir),
        )
        .expect("read ecm prefix");
    assert_eq!(prefixes["disc.bin"], decoded[..prefix_len]);
}

#[test]
fn prefix_reads_skip_unlisted_entries_and_empty_requests() {
    let dir = temp_dir("prefix-skip");
    let source = write_source(&dir, MIXED_SECTORS_ECM);
    let registry = ContainerRegistry::new();
    let handler = registry.find_by_name("ecm").expect("ecm handler");
    let request = ContainerProbeRequest {
        source,
        split_bin: false,
        parent: None,
    };
    for (entry, max_len) in [("disc.bin", 0), ("other.bin", 16)] {
        let prefixes = handler
            .read_entry_prefixes(&request, &[entry.to_string()], max_len, &context(&dir))
            .expect("read ecm prefix");
        assert!(prefixes.is_empty(), "`{entry}` up to {max_len} bytes");
    }
}

#[test]
fn extract_with_an_unmatched_selection_writes_nothing() {
    let dir = temp_dir("unmatched");
    let source = write_source(&dir, MIXED_SECTORS_ECM);
    let registry = ContainerRegistry::new();
    let handler = registry.find_by_name("ecm").expect("ecm handler");
    let out_dir = dir.join("out");
    let mut request = extract_request(&source, &out_dir);

    request.selections = vec!["other.bin".to_string()];
    let error = handler
        .extract(&request, &context(&dir))
        .expect_err("the stream has no such entry");
    assert!(error.to_string().contains("other.bin"), "{error}");
    assert_eq!(fs::read_dir(&out_dir).expect("list output dir").count(), 0);

    request.selections = vec!["disc.bin".to_string()];
    handler
        .extract(&request, &context(&dir))
        .expect("extract the selected payload");
    assert!(out_dir.join("disc.bin").is_file());
}

#[test]
fn validate_extract_checks_the_selection_and_the_existing_output() {
    let dir = temp_dir("validate");
    let source = write_source(&dir, MIXED_SECTORS_ECM);
    let registry = ContainerRegistry::new();
    let handler = registry.find_by_name("ecm").expect("ecm handler");
    let out_dir = dir.join("out");
    fs::create_dir_all(&out_dir).expect("create output dir");
    let mut request = extract_request(&source, &out_dir);
    request.overwrite = false;
    handler
        .validate_extract(&request, &context(&dir))
        .expect("a free output path is accepted");

    request.selections = vec!["other.bin".to_string()];
    let error = handler
        .validate_extract(&request, &context(&dir))
        .expect_err("the stream has no such entry");
    assert!(error.to_string().contains("other.bin"), "{error}");

    request.selections.clear();
    fs::write(out_dir.join("disc.bin"), b"existing").expect("seed existing output");
    handler
        .validate_extract(&request, &context(&dir))
        .expect_err("an existing output is refused without overwrite");
    request.overwrite = true;
    handler
        .validate_extract(&request, &context(&dir))
        .expect("overwrite accepts an existing output");
}

#[test]
fn raw_record_longer_than_the_read_buffer_decodes_across_reads() {
    let raw: Vec<u8> = (0..5000u32).map(|index| (index % 251) as u8).collect();
    let mut image = b"ECM\0".to_vec();
    // Raw record of 5000 bytes: stored count 4999 as 5 + 7 + 7 bits.
    image.extend_from_slice(&[0x9C, 0x9C, 0x01]);
    image.extend_from_slice(&raw);
    image.extend_from_slice(&[0xFC, 0xFF, 0xFF, 0xFF, 0x3F]);
    image.extend_from_slice(&edc_update(0, &raw).to_le_bytes());

    let mut decoder = EcmDecoder::new(image.as_slice()).expect("ecm signature");
    let mut decoded = Vec::new();
    let mut buffer = [0u8; 1000];
    loop {
        let read = decoder
            .read_decoded(&mut buffer)
            .expect("decode raw record");
        if read == 0 {
            break;
        }
        decoded.extend_from_slice(&buffer[..read]);
    }
    assert_eq!(decoded, raw);
}

#[test]
fn extract_rejects_damaged_input_without_leaving_output() {
    let mut flipped_user_data = MIXED_SECTORS_ECM.to_vec();
    flipped_user_data[FIRST_MODE1_USER_DATA_OFFSET] ^= 0x01;
    let mut wrong_checksum = MIXED_SECTORS_ECM.to_vec();
    *wrong_checksum.last_mut().expect("fixture is not empty") ^= 0x01;
    let truncated_record = MIXED_SECTORS_ECM[..MIXED_SECTORS_ECM.len() / 2].to_vec();
    let missing_checksum = MIXED_SECTORS_ECM[..MIXED_SECTORS_ECM.len() - 2].to_vec();
    // The fifth header byte sets bit 32 of the stored count, one bit past a u32.
    let oversized_count = b"ECM\0\xFC\xFF\xFF\xFF\x40".to_vec();
    let cases: [(&str, Vec<u8>, &str); 5] = [
        ("flipped user data", flipped_user_data, "checksum mismatch"),
        ("wrong stored checksum", wrong_checksum, "checksum mismatch"),
        ("truncated record", truncated_record, "ends before"),
        ("missing checksum", missing_checksum, "ends before"),
        (
            "oversized count",
            oversized_count,
            "does not fit in 32 bits",
        ),
    ];

    let registry = ContainerRegistry::new();
    let handler = registry.find_by_name("ecm").expect("ecm handler");
    for (label, bytes, expected) in cases {
        let dir = temp_dir("damaged");
        let source = write_source(&dir, &bytes);
        let out_dir = dir.join("out");
        let error = handler
            .extract(&extract_request(&source, &out_dir), &context(&dir))
            .expect_err(label)
            .to_string();
        assert!(error.contains(expected), "{label}: {error}");
        assert!(!out_dir.join("disc.bin").exists(), "{label}: output kept");

        // A forced extract over an existing output keeps that output when decoding fails.
        fs::write(out_dir.join("disc.bin"), b"existing").expect("seed existing output");
        handler
            .extract(&extract_request(&source, &out_dir), &context(&dir))
            .expect_err(label);
        let kept: Vec<_> = fs::read_dir(&out_dir)
            .expect("list output dir")
            .map(|entry| entry.expect("output entry").file_name())
            .collect();
        assert_eq!(kept, ["disc.bin"], "{label}: output dir");
        assert_eq!(
            fs::read(out_dir.join("disc.bin")).expect("read existing output"),
            b"existing",
            "{label}: existing output replaced"
        );
    }
}

#[test]
fn extract_rejects_missing_signature_before_creating_output() {
    let dir = temp_dir("signature");
    let source = write_source(&dir, b"ECM!not an ecm image");
    let out_dir = dir.join("out");
    let registry = ContainerRegistry::new();
    let handler = registry.find_by_name("ecm").expect("ecm handler");
    let error = handler
        .extract(&extract_request(&source, &out_dir), &context(&dir))
        .expect_err("bad signature")
        .to_string();
    assert!(error.contains("not an ecm image"), "{error}");
    assert!(!out_dir.join("disc.bin").exists());
}
