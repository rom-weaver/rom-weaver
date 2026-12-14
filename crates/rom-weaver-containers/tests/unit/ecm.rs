use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use md5::{Digest, Md5};
use rom_weaver_core::{
    ArchiveEntryKindFilter, CancellationToken, ContainerExtractRequest, ContainerProbeRequest,
    NoopProgressSink, OperationContext, ThreadBudget,
};

use crate::ContainerRegistry;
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

    let out_dir = dir.join("out");
    handler
        .extract(&extract_request(&source, &out_dir), &context(&dir))
        .expect("extract ecm");

    let decoded = fs::read(out_dir.join("disc.bin")).expect("read decoded image");
    assert_eq!(decoded.len(), UNECM_OUTPUT_LEN);
    assert_eq!(md5_hex(&decoded), UNECM_OUTPUT_MD5);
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
fn extract_rejects_damaged_input_without_leaving_output() {
    let mut flipped_user_data = MIXED_SECTORS_ECM.to_vec();
    flipped_user_data[FIRST_MODE1_USER_DATA_OFFSET] ^= 0x01;
    let mut wrong_checksum = MIXED_SECTORS_ECM.to_vec();
    *wrong_checksum.last_mut().expect("fixture is not empty") ^= 0x01;
    let truncated_record = MIXED_SECTORS_ECM[..MIXED_SECTORS_ECM.len() / 2].to_vec();
    let missing_checksum = MIXED_SECTORS_ECM[..MIXED_SECTORS_ECM.len() - 2].to_vec();
    // A stored count of 2^32: the fifth header byte carries one bit too many.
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
