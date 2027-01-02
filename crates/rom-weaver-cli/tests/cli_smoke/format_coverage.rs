// Registry-driven coverage gate plus end-to-end extract tests for formats that had no
// content-verified CLI test.
//
// The gate reads `formats --json` and fails when a registered container or patch format has no
// entry in the coverage tables below. Every named test must exist in the test sources, so
// renaming or deleting one breaks the gate. The gate checks that a test exists, not what it
// asserts; `nfs` and `tgc` point at container-crate unit tests, not a CLI extract.

use super::shared::*;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

fn extract_only_fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/extract-only")
        .join(name)
}

fn find_file(root: &Path, name: &str) -> Option<PathBuf> {
    for entry in fs::read_dir(root).ok()? {
        let path = entry.ok()?.path();
        if path.is_dir() {
            if let Some(found) = find_file(&path, name) {
                return Some(found);
            }
        } else if path.file_name().is_some_and(|file| file == name) {
            return Some(path);
        }
    }
    None
}

fn extract_to(source: &Path, out_dir: &Path) -> Value {
    let output = command_stdout(
        &[
            "extract",
            "--no-ignore",
            "--input",
            source.to_str().expect("path"),
            "--output",
            out_dir.to_str().expect("path"),
            "--jsonl",
        ],
        0,
    );
    parse_json_lines(&output).pop().expect("terminal event")
}

/// Extract-only container formats: each fixture was produced by the reference tool for the
/// format (bzip2, xz, tar, gzip, lz4, zstd, Info-ZIP) from `payload.txt`.
const EXTRACT_ONLY_FIXTURES: &[(&str, &str)] = &[
    ("zipx", "payload.zipx"),
    ("tar", "payload.tar"),
    ("tar.gz", "payload.tar.gz"),
    ("tar.bz2", "payload.tar.bz2"),
    ("tar.xz", "payload.tar.xz"),
    ("gz", "payload.txt.gz"),
    ("bz2", "payload.txt.bz2"),
    ("xz", "payload.txt.xz"),
    ("zst", "payload.txt.zst"),
    ("lz4", "payload.txt.lz4"),
];

#[test]
fn extract_only_formats_extract_reference_tool_fixtures_byte_exact() {
    let expected = fs::read(extract_only_fixture("payload.txt")).expect("payload");
    for (format, fixture) in EXTRACT_ONLY_FIXTURES {
        let temp = setup_temp_dir();
        let source = temp.child(fixture);
        fs::copy(extract_only_fixture(fixture), source.path()).expect("copy fixture");
        let out_dir = temp.child("extract");
        let terminal = extract_to(source.path(), out_dir.path());
        assert_eq!(
            terminal["format"], *format,
            "{format}: a sibling handler took {fixture}"
        );
        let extracted = find_file(out_dir.path(), "payload.txt")
            .unwrap_or_else(|| panic!("{format}: no payload.txt extracted from {fixture}"));
        assert_eq!(
            fs::read(extracted).expect("extracted payload"),
            expected,
            "{format}: extracted bytes differ from the {fixture} source"
        );
    }
}

#[test]
fn xiso_extract_yields_the_source_image_byte_exact() {
    let temp = setup_temp_dir();
    let tree = temp.child("tree");
    let image = temp.child("game.xiso");
    write_xiso_fixture_from_directory(tree.path(), image.path());
    let out_dir = temp.child("extract");
    extract_to(image.path(), out_dir.path());
    let extracted = find_file(out_dir.path(), "game.iso").expect("game.iso extracted");
    assert_eq!(
        fs::read(extracted).expect("extracted image"),
        fs::read(image.path()).expect("source image")
    );
}

/// The XGD3 offset of the game partition in a full Xbox 360-era dump. It is the smallest of the
/// video partition offsets, so it keeps the fixture small.
const XGD3_PARTITION_OFFSET: u64 = 34_078_720;

/// Every path in an XDVDFS image, with the content of each file and `None` for a directory.
fn xdvdfs_tree(image: &Path) -> std::collections::BTreeMap<String, Option<Vec<u8>>> {
    let reader = std::io::BufReader::new(File::open(image).expect("xdvdfs image"));
    let mut device = XdvdfsOffsetWrapper::new(reader).expect("offset wrapper");
    let volume =
        rom_weaver_containers::xdvdfs::read::read_volume(&mut device).expect("xdvdfs volume");
    let entries = volume
        .root_table
        .file_tree(&mut device)
        .expect("xdvdfs file tree");
    entries
        .into_iter()
        .map(|(parent, entry)| {
            let name = entry.name_str::<std::io::Error>().expect("entry name");
            let path = format!("{parent}/{name}");
            let data = (!entry.node.dirent.is_directory()).then(|| {
                entry
                    .node
                    .dirent
                    .read_data_all(&mut device)
                    .expect("file data")
                    .into_vec()
            });
            (path, data)
        })
        .collect()
}

/// Writing an XISO says that the source cannot be rebuilt from it.
fn assert_xiso_loss_warning(terminal: &Value) {
    let warnings = &terminal["details"]["warnings"];
    assert!(
        warnings.as_array().is_some_and(|warnings| warnings
            .iter()
            .any(|warning| warning == rom_weaver_containers::XISO_REBUILD_WARNING)),
        "{terminal}"
    );
}

/// An XISO with nested, multi-sector, and empty entries.
fn write_xiso_tree_fixture(temp: &assert_fs::TempDir, image: &Path) {
    let tree = temp.child("tree");
    fs::create_dir_all(tree.path().join("media").join("deep")).expect("nested directory");
    fs::create_dir_all(tree.path().join("empty")).expect("empty directory");
    let large: Vec<u8> = (0..70_000_u32).map(|index| (index % 251) as u8).collect();
    fs::write(
        tree.path().join("media").join("deep").join("big.bin"),
        large,
    )
    .expect("large file");
    fs::write(tree.path().join("zero.dat"), b"").expect("empty file");
    write_xiso_fixture_from_directory(tree.path(), image);
}

#[test]
fn xiso_compress_keeps_the_file_tree_through_extract() {
    let temp = setup_temp_dir();
    let game = temp.child("game.xiso");
    write_xiso_tree_fixture(&temp, game.path());
    let expected = xdvdfs_tree(game.path());
    assert_eq!(
        expected.get("/default.xbe"),
        Some(&Some(b"XBE-STUB".to_vec()))
    );
    assert!(expected.contains_key("/media/deep/big.bin"), "{expected:?}");

    // A full dump holds the game partition after a video partition.
    let dump = temp.child("dump.iso");
    let mut dump_file = File::create(dump.path()).expect("dump");
    dump_file
        .seek(std::io::SeekFrom::Start(XGD3_PARTITION_OFFSET))
        .expect("seek past the video partition");
    dump_file
        .write_all(&fs::read(game.path()).expect("game partition"))
        .expect("game partition copy");
    drop(dump_file);

    let output = temp.child("out.xiso");
    let stdout = command_stdout(
        &[
            "compress",
            "--input",
            dump.path().to_str().expect("path"),
            "--format",
            "xiso",
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    let terminal = parse_single_json_line(&stdout);
    assert_eq!(terminal["command"], "compress", "{terminal}");
    assert_eq!(terminal["format"], "xiso", "{terminal}");
    assert_eq!(terminal["status"], "succeeded", "{terminal}");
    assert_xiso_loss_warning(&terminal);

    let written = fs::read(output.path()).expect("xiso output");
    assert_eq!(&written[32 * 2048..][..20], b"MICROSOFT*XBOX*MEDIA");
    assert!((written.len() as u64) < XGD3_PARTITION_OFFSET);
    assert_eq!(xdvdfs_tree(output.path()), expected);

    let out_dir = temp.child("extract");
    extract_to(output.path(), out_dir.path());
    let extracted = find_file(out_dir.path(), "out.iso").expect("out.iso extracted");
    assert_eq!(xdvdfs_tree(&extracted), expected);
}

#[test]
fn xiso_compress_takes_the_format_from_the_output_name() {
    let temp = setup_temp_dir();
    let game = temp.child("game.iso");
    write_xiso_tree_fixture(&temp, game.path());
    for name in ["plain.xiso", "double.xiso.iso"] {
        let output = temp.child(name);
        let args = [
            "compress",
            "--input",
            game.path().to_str().expect("path"),
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ];
        let mut dry_run = args.to_vec();
        dry_run.push("--dry-run");
        assert_xiso_loss_warning(&parse_single_json_line(&command_stdout(&dry_run, 0)));
        assert!(!output.path().exists(), "{name}: a dry run wrote");
        command_stdout(&args, 0);
        assert_eq!(
            xdvdfs_tree(output.path()),
            xdvdfs_tree(game.path()),
            "{name}"
        );
    }
}

#[test]
fn xiso_compress_refuses_what_it_cannot_rebuild_and_writes_nothing() {
    let temp = setup_temp_dir();
    let game = temp.child("game.iso");
    write_xiso_tree_fixture(&temp, game.path());
    let other = temp.child("other.iso");
    fs::write(other.path(), vec![0x42_u8; 128 * 1024]).expect("not an Xbox disc");
    let output = temp.child("out.xiso");
    let game = game.path().to_str().expect("path");
    let other = other.path().to_str().expect("path");
    let target = output.path().to_str().expect("path");
    for (args, message) in [
        (vec!["--input", other], "not an Xbox XDVDFS image"),
        (
            vec!["--input", game, "--input", other],
            "exactly one Xbox disc image",
        ),
        (
            vec!["--input", game, "--codec", "zstd"],
            "takes no codec or level",
        ),
    ] {
        for dry_run in [false, true] {
            let mut command = vec!["compress", "--output", target, "--json"];
            command.extend(args.iter().copied());
            if dry_run {
                command.push("--dry-run");
            }
            let text = parse_single_json_line(&command_stdout(&command, 1)).to_string();
            assert!(text.contains(message), "{message}: {text}");
            assert!(!output.path().exists(), "{message}: left an output");
        }
    }
}

#[test]
fn compress_accepts_a_level_under_a_format_alias() {
    let temp = setup_temp_dir();
    let input = temp.child("payload.bin");
    fs::write(input.path(), vec![0x42_u8; 4096]).expect("payload");
    let output = temp.child("out.7z");
    command_stdout(
        &[
            "compress",
            "--input",
            input.path().to_str().expect("path"),
            "--format",
            "7zip",
            "--level",
            "max",
            "--output",
            output.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
}

#[test]
fn compress_uses_the_same_level_under_a_format_alias() {
    let temp = setup_temp_dir();
    let input = temp.child("game.3ds");
    // Repeats at many distances, so that a higher level finds more of them.
    let mut source = pseudo_random_bytes(64 * 1024, 7)
        .chunks(64)
        .cycle()
        .take(8 * 1024)
        .enumerate()
        .flat_map(|(index, chunk)| [&index.to_le_bytes()[..3], &chunk[index % 32..]].concat())
        .collect::<Vec<_>>();
    source[0x100..0x104].copy_from_slice(b"NCSD");
    fs::write(input.path(), source).expect("game");

    for (name, alias, extension) in [("7z", "7zip", "7z"), ("z3ds", "3ds", "zcci")] {
        let compress = |format: &str, level: &str| {
            let output = temp.child(format!("{format}-{level}.{extension}"));
            command_stdout(
                &[
                    "compress",
                    "--input",
                    input.path().to_str().expect("path"),
                    "--format",
                    format,
                    "--level",
                    level,
                    "--output",
                    output.path().to_str().expect("path"),
                    "--json",
                ],
                0,
            );
            fs::read(output.path()).expect("output")
        };
        let [smallest, largest] = ["max", "min"].map(|level| compress(name, level));
        assert!(smallest.len() < largest.len(), "{name} ignores --level");
        assert!(compress(alias, "max") == smallest, "{alias} --level max");
        assert!(compress(alias, "min") == largest, "{alias} --level min");
    }
}

#[test]
fn patch_apply_writes_the_patched_files_to_an_xiso_output() {
    let temp = setup_temp_dir();
    let game = temp.child("game.xiso");
    write_xiso_tree_fixture(&temp, game.path());
    let bytes = fs::read(game.path()).expect("game");
    let offset = bytes
        .windows(8)
        .position(|window| window == b"XBE-STUB")
        .expect("xbe data");
    let mut ips = b"PATCH".to_vec();
    ips.extend_from_slice(&u32::try_from(offset).expect("offset").to_be_bytes()[1..]);
    ips.extend_from_slice(&[0, 1, b'Y']);
    ips.extend_from_slice(b"EOF");
    let patch = temp.child("patch.ips");
    fs::write(patch.path(), ips).expect("patch");

    let output = temp.child("patched.xiso");
    let args = [
        "patch",
        "apply",
        "--input",
        game.path().to_str().expect("path"),
        "--patch",
        patch.path().to_str().expect("path"),
        "--output",
        output.path().to_str().expect("path"),
        "--jsonl",
    ];
    let mut dry_run = args.to_vec();
    dry_run.push("--dry-run");
    for command in [dry_run.as_slice(), args.as_slice()] {
        let events = parse_json_lines(&command_stdout(command, 0));
        assert_xiso_loss_warning(events.last().expect("terminal event"));
    }

    let mut expected = xdvdfs_tree(game.path());
    expected.insert("/default.xbe".to_string(), Some(b"YBE-STUB".to_vec()));
    assert_eq!(xdvdfs_tree(output.path()), expected);
}

fn ecm_fixture() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../rom-weaver-containers/tests/fixtures/ecm/mixed-sectors.bin.ecm")
}

/// Digests of the image `ecm2bin` (ecm-tools 1.03) decodes from the ECM fixture.
const UNECM_OUTPUT_SHA256: &str =
    "3de75f0a44b3a24e9dea8e1ad4336868b414e8ff3bd8b8c7c922cbe66cc0e530";
const UNECM_OUTPUT_MD5: &str = "58839997221845e0db4184fffc7b65e9";

#[test]
fn ecm_extract_matches_unecm_output() {
    let temp = setup_temp_dir();
    let source = temp.child("Disc (USA).bin.ecm");
    fs::copy(ecm_fixture(), source.path()).expect("copy ecm fixture");
    let out_dir = temp.child("extract");
    let terminal = extract_to(source.path(), out_dir.path());
    assert_eq!(terminal["format"], "ecm");
    let extracted = find_file(out_dir.path(), "Disc (USA).bin").expect("Disc (USA).bin extracted");
    let digest = Sha256::digest(fs::read(extracted).expect("extracted image"));
    let digest: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    assert_eq!(digest, UNECM_OUTPUT_SHA256);
}

#[test]
fn checksum_reads_the_image_inside_an_ecm_file() {
    let temp = setup_temp_dir();
    let source = temp.child("disc.bin.ecm");
    fs::copy(ecm_fixture(), source.path()).expect("copy ecm fixture");
    let stdout = String::from_utf8(command_stdout(
        &["checksum", "--input", source.path().to_str().expect("path")],
        0,
    ))
    .expect("utf-8 stdout");
    assert!(stdout.contains(UNECM_OUTPUT_MD5), "{stdout}");
}

/// Every test source a coverage entry may name.
const TEST_SOURCES: &[&str] = &[
    include_str!("cia.rs"),
    include_str!("compress.rs"),
    include_str!("format_coverage.rs"),
    include_str!("patch.rs"),
    include_str!("pbp.rs"),
    include_str!("probe_extract.rs"),
    include_str!("rvz_z3ds.rs"),
    include_str!("wbfs_split.rs"),
    include_str!("chd.rs"),
    include_str!("../../../rom-weaver-containers/tests/unit/handlers.rs"),
    include_str!("../../../rom-weaver-containers/tests/unit/nod_tgc.rs"),
    include_str!("../../../rom-weaver-containers/tests/unit/nod_nfs.rs"),
];

fn test_exists(name: &str) -> bool {
    // `round_trip_test!` generates its functions, so accept a macro invocation as well.
    let function = format!("fn {name}(");
    let generated = format!("round_trip_test!(\n    {name},");
    TEST_SOURCES
        .iter()
        .any(|source| source.contains(&function) || source.contains(&generated))
}

/// Container formats: the named test extracts (and for creatable formats, compresses) real data
/// and compares bytes. `nfs`, `tgc` and maxcso-style
/// `cso` images are covered by the container-crate unit tests only.
const CONTAINER_EXTRACT: &[(&str, &str)] = &[
    ("zip", "archive_container_formats_round_trip"),
    ("7z", "archive_container_formats_round_trip"),
    (
        "zipx",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    ("rar", "extract_rar_reports_thread_fallback_in_json"),
    (
        "tar",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "tar.gz",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "tar.bz2",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "tar.xz",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "gz",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "bz2",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "xz",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "zst",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    (
        "lz4",
        "extract_only_formats_extract_reference_tool_fixtures_byte_exact",
    ),
    ("ecm", "ecm_extract_matches_unecm_output"),
    ("cso", "cso_extract_round_trips_to_iso_output"),
    ("zso", "cso_and_zso_compress_probe_and_extract_round_trip"),
    ("pbp", "extract_pbp_select_cue_emits_matching_bin_pair"),
    ("chd", "chd_compress_and_extract_raw_round_trip"),
    ("gc-ciso", "gamecube_ciso_extracts_and_converts_byte_exact"),
    ("gcz", "gcz_extract_round_trips_to_iso"),
    ("wia", "compress_wia_rejects_create_but_extract_round_trips"),
    (
        "tgc",
        "block_reader_rebuilds_the_original_gcm_byte_for_byte",
    ),
    (
        "nfs",
        "read_block_decrypts_mapped_sectors_and_zeroes_unmapped_ones",
    ),
    ("wbfs", "split_wbfs_sets_extract_byte_exactly"),
    ("rvz", "rvz_compress_and_extract_round_trips"),
    ("z3ds", "z3ds_compress_probe_and_extract_round_trip"),
    (
        "cia",
        "cia_extract_writes_a_cartridge_image_with_the_same_partitions",
    ),
    ("xiso", "xiso_extract_yields_the_source_image_byte_exact"),
];

/// Creatable container formats: the named test compresses and extracts back to the input.
const CONTAINER_CREATE: &[(&str, &str)] = &[
    ("zip", "archive_container_formats_round_trip"),
    ("7z", "archive_container_formats_round_trip"),
    ("chd", "chd_compress_and_extract_raw_round_trip"),
    ("rvz", "rvz_compress_and_extract_round_trips"),
    ("z3ds", "z3ds_compress_probe_and_extract_round_trip"),
    ("wbfs", "wbfs_compress_and_extract_round_trips"),
    ("cso", "cso_and_zso_compress_probe_and_extract_round_trip"),
    ("zso", "cso_and_zso_compress_probe_and_extract_round_trip"),
    ("pbp", "pbp_compress_probe_and_extract_round_trip"),
    ("xiso", "xiso_compress_keeps_the_file_tree_through_extract"),
];

/// Patch formats that can be created: the named test runs `patch create` then `patch apply` and
/// compares the output bytes.
const PATCH_ROUND_TRIP: &[(&str, &str)] = &[
    ("IPS", "patch_create_succeeds_for_ips_and_round_trips"),
    ("IPS32", "patch_create_succeeds_for_ips32_and_round_trips"),
    ("SOLID", "patch_create_succeeds_for_solid_and_round_trips"),
    ("BPS", "patch_create_succeeds_for_bps_and_round_trips"),
    ("UPS", "patch_create_succeeds_for_ups_and_round_trips"),
    ("VCDIFF", "patch_create_succeeds_for_vcdiff_and_round_trips"),
    ("xdelta", "patch_create_succeeds_for_xdelta_and_round_trips"),
    ("GDIFF", "patch_create_succeeds_for_gdiff_and_round_trips"),
    ("APS", "patch_create_succeeds_for_aps_and_round_trips"),
    ("APSGBA", "patch_create_succeeds_for_apsgba_and_round_trips"),
    ("RUP", "patch_create_succeeds_for_rup_and_round_trips"),
    ("PPF", "patch_create_succeeds_for_ppf_and_round_trips"),
    ("PAT", "patch_create_succeeds_for_pat_and_round_trips"),
    ("EBP", "patch_create_succeeds_for_ebp_and_round_trips"),
    (
        "BDF/BSDIFF40",
        "patch_create_succeeds_for_bdf_and_round_trips",
    ),
    ("MOD", "patch_create_succeeds_for_mod_and_round_trips"),
    ("DLDI", "patch_create_succeeds_for_dldi_and_round_trips"),
    ("DPS", "patch_create_succeeds_for_dps_and_round_trips"),
];

/// Apply-only patch formats (the registry cannot create them): the named test applies a patch
/// and checks the result.
const PATCH_APPLY_ONLY: &[(&str, &str)] = &[
    (
        "HDiffPatch/HPatchZ",
        "patch_apply_hdiffpatch_reports_parallel_execution_for_multi_chunk_patch",
    ),
    ("BSP", "patch_apply_succeeds_for_valid_bsp_patch"),
];

fn registry_names(report: &Value, section: &str, flag: &str) -> Vec<String> {
    report[section]
        .as_array()
        .unwrap_or_else(|| panic!("formats report has no {section}"))
        .iter()
        .filter(|entry| entry[flag] == true)
        .map(|entry| entry["name"].as_str().expect("format name").to_owned())
        .collect()
}

fn assert_covered(kind: &str, registry: &[String], table: &[(&str, &str)]) {
    for name in registry {
        assert!(
            table.iter().any(|(covered, _)| covered == name),
            "{kind} format {name:?} is registered but has no entry in the coverage table; add a \
             content-verifying test and list it"
        );
    }
    for (covered, test) in table {
        assert!(
            registry.iter().any(|name| name == covered),
            "{kind} coverage table names {covered:?}, which the registry no longer reports"
        );
        assert!(
            test_exists(test),
            "{kind} {covered:?} points at test {test:?}, which no longer exists"
        );
    }
}

#[test]
fn every_registered_format_has_a_content_verifying_test() {
    let report = parse_single_json_line(&command_stdout(&["formats", "--json"], 0));
    assert_covered(
        "container extract",
        &registry_names(&report, "containers", "extract"),
        CONTAINER_EXTRACT,
    );
    assert_covered(
        "container create",
        &registry_names(&report, "containers", "create"),
        CONTAINER_CREATE,
    );
    assert_covered(
        "patch create",
        &registry_names(&report, "patches", "create"),
        PATCH_ROUND_TRIP,
    );
    let apply_only = registry_names(&report, "patches", "apply")
        .into_iter()
        .filter(|name| !PATCH_ROUND_TRIP.iter().any(|(covered, _)| covered == name))
        .collect::<Vec<_>>();
    assert_covered("patch apply-only", &apply_only, PATCH_APPLY_ONLY);
}
