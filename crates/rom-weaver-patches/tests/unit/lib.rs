use std::{
    env, fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use super::{
    IN_MEMORY_APPLY_LIMIT_BYTES, PatchRegistry, can_apply_in_memory, copy_input_to_output,
    explicitly_unsupported_patch_reason_for_name, explicitly_unsupported_patch_reason_for_path,
    read_original_modified_chunk,
};
use crate::test_support::{TestDir, test_context_with_threads};

fn temp_file_path(label: &str) -> PathBuf {
    temp_file_path_with_extension(label, "ips")
}

fn temp_file_path_with_extension(label: &str, extension: &str) -> PathBuf {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("time")
        .as_nanos();
    env::temp_dir().join(format!(
        "rom-weaver-patches-probe-{label}-{}-{timestamp}.{extension}",
        std::process::id(),
    ))
}

fn assert_probe_for_fixture(
    path: PathBuf,
    fixture: &[u8],
    expected_handler_name: &str,
    probe_message: &str,
) {
    fs::write(&path, fixture).expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect(probe_message);
    assert_eq!(handler.descriptor().name, expected_handler_name);

    let _ = fs::remove_file(path);
}

#[test]
fn registry_contains_planned_formats() {
    let registry = PatchRegistry::new();
    let names = registry
        .handlers()
        .iter()
        .map(|handler| handler.descriptor().name)
        .collect::<Vec<_>>();
    let mut expected = vec!["IPS", "IPS32", "SOLID", "BPS", "UPS"];
    expected.extend(["VCDIFF", "xdelta", "GDIFF"]);
    expected.extend(["HDiffPatch/HPatchZ"]);
    expected.extend([
        "APS",
        "APSGBA",
        "NINJA1",
        "RUP",
        "PPF",
        "PAT",
        "EBP",
        "BDF/BSDIFF40",
        "MOD",
        "DLDI",
        "DPS",
    ]);
    expected.insert(
        expected.iter().position(|name| *name == "MOD").unwrap(),
        "BSP",
    );
    assert_eq!(names, expected);
}

#[test]
fn find_by_output_extension_resolves_by_extension_only() {
    let registry = PatchRegistry::new();
    let resolved_name = |path: &str| {
        registry
            .find_by_output_extension(std::path::Path::new(path))
            .map(|handler| handler.descriptor().name)
    };
    assert_eq!(resolved_name("patch.bps"), Some("BPS"));
    // xdelta registers several output extensions.
    assert_eq!(resolved_name("patch.xdelta"), Some("xdelta"));
    // Unknown / extensionless names resolve to nothing.
    assert_eq!(resolved_name("patch.unknownext"), None);
    assert_eq!(resolved_name("patch"), None);
}

#[test]
fn aps_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("aps").expect("aps handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(capabilities.create);
}

#[test]
fn bdf_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("bdf").expect("bdf handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(capabilities.create);
}

#[test]
fn bsp_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("bsp").expect("bsp handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(!capabilities.create);
}

#[test]
fn ebp_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("ebp").expect("ebp handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(capabilities.create);
}

#[test]
fn pat_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("pat").expect("pat handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(capabilities.create);
}

#[test]
fn dldi_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("dldi").expect("dldi handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(capabilities.create);
}

#[test]
fn dps_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("dps").expect("dps handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(capabilities.create);
}

#[test]
fn gdiff_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("gdiff").expect("gdiff handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(capabilities.create);
}

#[test]
fn hdiffpatch_is_wired_to_supported_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .find_by_name("hdiffpatch")
        .expect("hdiffpatch handler");
    let capabilities = handler.capabilities();
    assert!(capabilities.parse);
    assert!(capabilities.apply);
    assert!(!capabilities.create);
}

#[test]
fn probe_routes_aps_extension_to_aps_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.probe(Path::new("update.aps")).expect("aps probe");
    assert_eq!(handler.descriptor().name, "APS");
}

#[test]
fn probe_routes_apsgba_extension_to_apsgba_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .probe(Path::new("update.apsgba"))
        .expect("apsgba probe");
    assert_eq!(handler.descriptor().name, "APSGBA");
}

#[test]
fn probe_prefers_aps_n64_signature_over_apsgba_extension() {
    let path = temp_file_path_with_extension("aps10-over-apsgba-ext", "apsgba");
    fs::write(&path, b"APS10\0\0\0\0").expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("aps probe");
    assert_eq!(handler.descriptor().name, "APS");

    let _ = fs::remove_file(path);
}

#[test]
fn probe_prefers_apsgba_signature_over_aps_extension() {
    let path = temp_file_path_with_extension("aps1-over-aps-ext", "aps");
    fs::write(&path, b"APS1\0\0\0\0").expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("apsgba probe");
    assert_eq!(handler.descriptor().name, "APSGBA");

    let _ = fs::remove_file(path);
}

/// Writes `source.bin`, `target.bin` and an APSGBA `patch.bin` made by the registry's own handler.
fn write_apsgba_fixture(temp: &TestDir, source_len: usize, target_len: usize) {
    let source: Vec<u8> = (0..source_len).map(|index| (index % 251) as u8).collect();
    let mut target = source.clone();
    target.resize(target_len, 0xA5);
    target[0] ^= 0xFF;
    fs::write(temp.child("source.bin"), &source).expect("source");
    fs::write(temp.child("target.bin"), &target).expect("target");
    PatchRegistry::new()
        .find_by_name("apsgba")
        .expect("apsgba handler")
        .create(
            &rom_weaver_core::PatchCreateRequest {
                original: temp.child("source.bin"),
                modified: temp.child("target.bin"),
                output: temp.child("patch.bin"),
                format: "APSGBA".into(),
            },
            &test_context_with_threads(temp, 1),
        )
        .expect("create apsgba patch");
}

#[test]
fn probe_routes_an_apsgba_patch_whose_source_size_spells_aps10_to_apsgba() {
    // Source sizes 0x30 and 0x10030 make the GBA header start "APS10", the N64 magic.
    for (source_len, target_len) in [(0x30, 0x30 + 200), (0x10030, 0x10030 + 5)] {
        let temp = TestDir::new();
        write_apsgba_fixture(&temp, source_len, target_len);
        let patch = temp.child("patch.bin");
        assert_eq!(&fs::read(&patch).expect("patch")[..5], b"APS10");

        let registry = PatchRegistry::new();
        let handler = registry.probe(&patch).expect("apsgba probe");
        assert_eq!(
            handler.descriptor().name,
            "APSGBA",
            "source size {source_len:#x}"
        );

        let output = temp.child("output.bin");
        handler
            .apply(
                &rom_weaver_core::PatchApplyRequest {
                    input: temp.child("source.bin"),
                    patches: vec![patch],
                    output: output.clone(),
                },
                &test_context_with_threads(&temp, 1),
            )
            .expect("the probed handler applies the patch");
        assert_eq!(
            fs::read(output).expect("output"),
            fs::read(temp.child("target.bin")).expect("target")
        );
    }
}

#[test]
fn probe_routes_a_header_only_aps10_looking_file_to_apsgba() {
    let mut bytes = b"APS1".to_vec();
    bytes.extend_from_slice(&0x30_u32.to_le_bytes());
    bytes.extend_from_slice(&0x30_u32.to_le_bytes());
    assert_probe_for_fixture(
        temp_file_path_with_extension("aps10-header-only", "bin"),
        &bytes,
        "APSGBA",
        "apsgba probe",
    );
}

#[test]
fn probe_keeps_an_n64_aps_patch_that_is_exactly_one_apsgba_record_long() {
    // Type 0 header (61 bytes), then plain records filling the file to 12 + 65544 bytes.
    let mut bytes = b"APS10".to_vec();
    bytes.extend_from_slice(&[0, 0]);
    bytes.extend_from_slice(&[b' '; 50]);
    bytes.extend_from_slice(&0x1_0000_u32.to_le_bytes());
    let mut offset = 0_u32;
    while bytes.len() < 12 + 65544 {
        let data_len = (12 + 65544 - bytes.len() - 5).min(255);
        bytes.extend_from_slice(&offset.to_le_bytes());
        bytes.push(data_len as u8);
        bytes.extend(std::iter::repeat_n(0x11, data_len));
        offset += data_len as u32;
    }
    assert_eq!(bytes.len(), 12 + 65544);
    assert_probe_for_fixture(
        temp_file_path_with_extension("aps10-n64-lookalike-length", "bin"),
        &bytes,
        "APS",
        "aps probe",
    );
}

#[test]
fn probe_routes_solid_extension_to_solid_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .probe(Path::new("update.solid"))
        .expect("solid probe");
    assert_eq!(handler.descriptor().name, "SOLID");
}

#[test]
fn probe_routes_ips32_extension_to_ips32_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .probe(Path::new("update.ips32"))
        .expect("ips32 probe");
    assert_eq!(handler.descriptor().name, "IPS32");
}

#[test]
fn probe_routes_ips_extension_with_ips32_signature_to_ips32_handler() {
    let path = temp_file_path("ips32-magic");
    fs::write(&path, b"IPS32EEOF").expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("ips32 probe");
    assert_eq!(handler.descriptor().name, "IPS32");

    let _ = fs::remove_file(path);
}

#[test]
fn probe_routes_ips_extension_with_double_ips_signature_to_ips_handler() {
    let path = temp_file_path("double-ips");
    assert_probe_for_fixture(path, b"PATCHEOFPATCHEOF", "IPS", "ips probe");
}

#[test]
fn probe_routes_ips_extension_with_single_ips_signature_to_ips_handler() {
    let path = temp_file_path("single-ips");
    assert_probe_for_fixture(path, b"PATCHEOF", "IPS", "ips probe");
}

#[test]
fn probe_routes_unknown_extension_with_bps_signature_to_bps_handler() {
    let path = temp_file_path_with_extension("bps-signature", "bin");
    fs::write(&path, b"BPS1\0\0\0\0").expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("bps probe");
    assert_eq!(handler.descriptor().name, "BPS");

    let _ = fs::remove_file(path);
}

#[test]
fn probe_routes_xdelta_compat_extensions_with_vcdiff_signature_to_xdelta_handler() {
    for extension in ["xdelta", "delta", "dat"] {
        let path = temp_file_path_with_extension("xdelta-compat-signature", extension);
        fs::write(&path, [0xD6, 0xC3, 0xC4, 0x00, 0x00]).expect("fixture");

        let registry = PatchRegistry::new();
        let handler = registry.probe(&path).expect("xdelta probe");
        assert_eq!(handler.descriptor().name, "xdelta", "{extension}");

        let _ = fs::remove_file(path);
    }
}

#[test]
fn probe_routes_unknown_extension_with_ninja1_signature_to_ninja1_handler() {
    let path = temp_file_path_with_extension("ninja1-signature", "bin");
    fs::write(&path, b"NINJA1\0\0\0\0").expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("ninja1 probe");
    assert_eq!(handler.descriptor().name, "NINJA1");

    let _ = fs::remove_file(path);
}

#[test]
fn probe_routes_unknown_extension_with_double_ips_signature_to_ips_handler() {
    let path = temp_file_path_with_extension("double-ips-signature", "bin");
    assert_probe_for_fixture(path, b"PATCHEOFPATCHEOF", "IPS", "ips probe");
}

#[test]
fn probe_uses_ebp_extension_for_ambiguous_patch_signature() {
    let path = temp_file_path_with_extension("patch-signature-ebp", "ebp");
    fs::write(&path, b"PATCHEOF").expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("ebp probe");
    assert_eq!(handler.descriptor().name, "EBP");

    let _ = fs::remove_file(path);
}

#[test]
fn probe_routes_dps_extension_to_dps_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.probe(Path::new("update.dps")).expect("dps probe");
    assert_eq!(handler.descriptor().name, "DPS");
}

#[test]
fn probe_routes_gdiff_extension_to_gdiff_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .probe(Path::new("update.gdiff"))
        .expect("gdiff probe");
    assert_eq!(handler.descriptor().name, "GDIFF");
}

#[test]
fn probe_routes_hdiff_extension_to_hdiff_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .probe(Path::new("update.hdiff"))
        .expect("hdiff probe");
    assert_eq!(handler.descriptor().name, "HDiffPatch/HPatchZ");
}

#[test]
fn probe_routes_hpatchz_extension_to_hdiff_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .probe(Path::new("update.hpatchz"))
        .expect("hpatchz probe");
    assert_eq!(handler.descriptor().name, "HDiffPatch/HPatchZ");
}

#[test]
fn probe_routes_pat_extension_to_pat_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.probe(Path::new("update.pat")).expect("pat probe");
    assert_eq!(handler.descriptor().name, "PAT");
}

#[test]
fn probe_routes_ffp_extension_to_pat_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.probe(Path::new("update.ffp")).expect("ffp probe");
    assert_eq!(handler.descriptor().name, "PAT");
}

#[test]
fn probe_routes_unknown_extension_with_pat_content_to_pat_handler() {
    let path = temp_file_path_with_extension("pat-signature", "txt");
    fs::write(&path, b"comment\n00000000 61 41\n").expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("pat probe");
    assert_eq!(handler.descriptor().name, "PAT");

    let _ = fs::remove_file(path);
}

#[test]
fn probe_routes_unknown_extension_with_gdiff_signature_to_gdiff_handler() {
    let path = temp_file_path_with_extension("gdiff-signature", "bin");
    fs::write(&path, [0xD1, 0xFF, 0xD1, 0xFF, 4, 0]).expect("fixture");

    let registry = PatchRegistry::new();
    let handler = registry.probe(&path).expect("gdiff probe");
    assert_eq!(handler.descriptor().name, "GDIFF");

    let _ = fs::remove_file(path);
}

#[test]
fn probe_routes_dldi_extension_to_dldi_handler() {
    let registry = PatchRegistry::new();
    let handler = registry
        .probe(Path::new("update.dldi"))
        .expect("dldi probe");
    assert_eq!(handler.descriptor().name, "DLDI");
}

#[test]
fn probe_routes_mod_extension_to_mod_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.probe(Path::new("update.mod")).expect("mod probe");
    assert_eq!(handler.descriptor().name, "MOD");
}

#[test]
fn probe_routes_bsp_extension_to_bsp_handler() {
    let registry = PatchRegistry::new();
    for path in ["update.bsp", "update.bspatch"] {
        let handler = registry.probe(Path::new(path)).expect("bsp probe");
        assert_eq!(handler.descriptor().name, "BSP");
    }
}

#[test]
fn probe_does_not_route_bspatch40_extension() {
    let registry = PatchRegistry::new();
    assert!(registry.probe(Path::new("update.bspatch40")).is_none());
}

#[test]
fn probe_does_not_route_pds_extensions() {
    let registry = PatchRegistry::new();
    for path in ["update.pds", "update.PDS"] {
        assert!(registry.probe(Path::new(path)).is_none());
    }
}

#[test]
fn find_by_name_does_not_route_bspatch40_alias() {
    let registry = PatchRegistry::new();
    assert!(registry.find_by_name("bspatch40").is_none());
}

#[test]
fn find_by_name_does_not_route_pds_name() {
    let registry = PatchRegistry::new();
    assert!(registry.find_by_name("pds").is_none());
    assert!(registry.find_by_name("PDS").is_none());
}

#[test]
fn unsupported_reason_reports_pds_name_and_path() {
    assert_eq!(
        super::explicitly_unsupported_patch_reason_for_name("pds"),
        Some(super::PDS_UNSUPPORTED_REASON)
    );
    assert_eq!(
        super::explicitly_unsupported_patch_reason_for_name("PDS"),
        Some(super::PDS_UNSUPPORTED_REASON)
    );
    assert_eq!(
        super::explicitly_unsupported_patch_reason_for_path(Path::new("update.pds")),
        Some(super::PDS_UNSUPPORTED_REASON)
    );
    assert_eq!(
        super::explicitly_unsupported_patch_reason_for_path(Path::new("update.PDS")),
        Some(super::PDS_UNSUPPORTED_REASON)
    );
}

#[test]
fn find_by_name_routes_pmsr_alias_to_mod_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("pmsr").expect("pmsr alias");
    assert_eq!(handler.descriptor().name, "MOD");
}

#[test]
fn find_by_name_routes_dps_name_to_dps_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("dps").expect("dps name");
    assert_eq!(handler.descriptor().name, "DPS");
}

#[test]
fn find_by_name_routes_gdiff_name_to_gdiff_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("gdiff").expect("gdiff name");
    assert_eq!(handler.descriptor().name, "GDIFF");
}

#[test]
fn find_by_name_routes_hdiff_aliases_to_hdiff_handler() {
    let registry = PatchRegistry::new();
    for alias in ["hdiffpatch", "hpatchz", "hdiff", "hpatch"] {
        let handler = registry.find_by_name(alias).expect("hdiff alias");
        assert_eq!(handler.descriptor().name, "HDiffPatch/HPatchZ");
    }
}

#[test]
fn find_by_name_routes_bsp_name_to_bsp_handler() {
    let registry = PatchRegistry::new();
    for alias in ["bsp", "bspatch"] {
        let handler = registry.find_by_name(alias).expect("bsp name");
        assert_eq!(handler.descriptor().name, "BSP");
    }
}

#[test]
fn find_by_name_routes_pat_aliases_to_pat_handler() {
    let registry = PatchRegistry::new();
    for alias in ["pat", "ffp", "fireflower"] {
        let handler = registry.find_by_name(alias).expect("pat alias");
        assert_eq!(handler.descriptor().name, "PAT");
    }
}

#[test]
fn find_by_name_routes_dldi_name_to_dldi_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("dldi").expect("dldi name");
    assert_eq!(handler.descriptor().name, "DLDI");
}

#[test]
fn find_by_name_does_not_route_double_ips_aliases() {
    let registry = PatchRegistry::new();
    for alias in ["double-ips", "doubleips"] {
        assert!(registry.find_by_name(alias).is_none());
    }
}

#[test]
fn find_by_name_routes_solid_name_to_solid_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("solid").expect("solid name");
    assert_eq!(handler.descriptor().name, "SOLID");
}

#[test]
fn find_by_name_routes_solid_aliases_to_solid_handler() {
    let registry = PatchRegistry::new();
    for alias in ["solidpatch", "solid-patch"] {
        let handler = registry.find_by_name(alias).expect("solid alias");
        assert_eq!(handler.descriptor().name, "SOLID");
    }
}

#[test]
fn find_by_name_routes_ips32_name_to_ips32_handler() {
    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("ips32").expect("ips32");
    assert_eq!(handler.descriptor().name, "IPS32");
}

#[test]
fn ninja1_handler_reports_unsupported_for_every_operation() {
    use rom_weaver_core::{OperationStatus, PatchApplyRequest, PatchCreateRequest};

    use crate::test_support::{TestDir, test_context_with_threads};

    // NINJA1 is recognized (its magic routes here) but unsupported: every operation must return a
    // well-formed `Unsupported` report rather than erroring or pretending to succeed. This path is
    // otherwise only exercised end-to-end, where a regression would surface as an opaque failure.
    let temp = TestDir::new();
    let patch_path = temp.child("update.bin");
    fs::write(&patch_path, b"NINJA1\0\0\0\0").expect("fixture");
    let input_path = temp.child("input.bin");
    fs::write(&input_path, [0x00, 0x01, 0x02]).expect("fixture");
    let output_path = temp.child("output.bin");

    let registry = PatchRegistry::new();
    let handler = registry.find_by_name("ninja1").expect("ninja1 handler");
    let context = test_context_with_threads(&temp, 1);

    let capabilities = handler.capabilities();
    assert!(!capabilities.parse);
    assert!(!capabilities.apply);
    assert!(!capabilities.create);

    let parse_report = handler.parse(&patch_path, &context).expect("parse report");
    assert_eq!(parse_report.status, OperationStatus::Unsupported);
    assert_eq!(parse_report.format.as_deref(), Some("NINJA1"));
    assert!(parse_report.label.contains("NINJA1"));

    let apply_report = handler
        .apply(
            &PatchApplyRequest {
                input: input_path.clone(),
                patches: vec![patch_path.clone()],
                output: output_path.clone(),
            },
            &context,
        )
        .expect("apply report");
    assert_eq!(apply_report.status, OperationStatus::Unsupported);

    let create_report = handler
        .create(
            &PatchCreateRequest {
                original: input_path,
                modified: patch_path,
                output: output_path,
                format: "NINJA1".into(),
            },
            &context,
        )
        .expect("create report");
    assert_eq!(create_report.status, OperationStatus::Unsupported);
}

/// Every signature the registry routes on that no other test already covers,
/// paired with the handler name it must resolve to. Each fixture carries an
/// unknown extension so only the leading magic can decide.
const SIGNATURE_ROUTES: &[(&str, &[u8], &str)] = &[
    ("ups", b"UPS1\0\0\0\0", "UPS"),
    ("vcdiff", &[0xD6, 0xC3, 0xC4, 0x00, 0x00], "VCDIFF"),
    ("hdiff", b"HDIFF13&\0\0\0", "HDiffPatch/HPatchZ"),
    ("rup", b"NINJA2\0\0\0\0", "RUP"),
    ("ppf1", b"PPF10\0\0\0\0", "PPF"),
    ("ppf2", b"PPF20\0\0\0\0", "PPF"),
    ("ppf3", b"PPF30\0\0\0\0", "PPF"),
    ("solid", b"SP\x04\0\0\0\0\0", "SOLID"),
    ("mod", b"PMSR\0\0\0\0", "MOD"),
    ("bsdiff", b"BSDIFF40\0\0\0", "BDF/BSDIFF40"),
];

#[test]
fn probe_routes_every_remaining_signature_to_its_handler() {
    for (label, fixture, expected) in SIGNATURE_ROUTES {
        let path = temp_file_path_with_extension(label, "bin");
        assert_probe_for_fixture(path, fixture, expected, label);
    }
}

#[test]
fn probe_signature_matches_magic_but_never_falls_back_to_the_extension() {
    let registry = PatchRegistry::new();

    let path = temp_file_path_with_extension("probe-signature-magic", "bin");
    fs::write(&path, b"UPS1\0\0\0\0").expect("fixture");
    let handler = registry.probe_signature(&path).expect("ups signature");
    assert_eq!(handler.descriptor().name, "UPS");
    let _ = fs::remove_file(&path);

    // A recognised extension with no matching magic is an extension-only match,
    // which `probe_signature` deliberately refuses so container probing can run.
    assert!(registry.probe_signature(Path::new("update.aps")).is_none());
}

#[test]
fn probe_signature_prefix_matches_magic_from_bytes_without_a_file() {
    let registry = PatchRegistry::new();
    let label = Path::new("patch");

    let ips = registry
        .probe_signature_prefix(label, b"PATCH\0\0\0\0\x01\x01EOF")
        .expect("ips magic");
    assert_eq!(ips.descriptor().name, "IPS");
    let bps = registry
        .probe_signature_prefix(label, b"BPS1\0")
        .expect("bps magic");
    assert_eq!(bps.descriptor().name, "BPS");
    assert!(
        registry
            .probe_signature_prefix(label, b"raw ROM payload")
            .is_none()
    );
    assert!(registry.probe_signature_prefix(label, b"").is_none());
}

#[test]
fn probe_reports_no_handler_for_bytes_and_an_extension_it_does_not_know() {
    let path = temp_file_path_with_extension("unknown-signature", "bin");
    fs::write(&path, b"NOTAPATCHATALL\0\0").expect("fixture");

    let registry = PatchRegistry::new();
    assert!(registry.probe(&path).is_none());

    let _ = fs::remove_file(path);
}

#[test]
fn probe_reports_no_handler_for_a_file_it_cannot_read() {
    let registry = PatchRegistry::new();
    let missing = temp_file_path_with_extension("never-created", "bin");

    assert!(registry.probe_signature(&missing).is_none());
}

#[test]
fn the_default_registry_matches_a_freshly_built_one() {
    let defaulted = PatchRegistry::default();
    let built = PatchRegistry::new();
    assert_eq!(defaulted.handlers().len(), built.handlers().len());
    for (left, right) in defaulted.handlers().iter().zip(built.handlers()) {
        assert_eq!(left.descriptor().name, right.descriptor().name);
    }
}

#[test]
fn pds_is_reported_as_explicitly_unsupported_by_name_and_by_path() {
    let by_name = explicitly_unsupported_patch_reason_for_name("PDS").expect("pds reason");
    assert!(by_name.to_ascii_lowercase().contains("pds"), "{by_name}");
    assert_eq!(
        explicitly_unsupported_patch_reason_for_path(Path::new("Some.Patch.PDS")),
        Some(by_name)
    );

    assert!(explicitly_unsupported_patch_reason_for_name("ips").is_none());
    assert!(explicitly_unsupported_patch_reason_for_path(Path::new("update.ips")).is_none());
    assert!(explicitly_unsupported_patch_reason_for_path(Path::new("..")).is_none());
}

#[test]
fn sparse_apply_default_selection_boundaries() {
    use crate::test_support::{TestDir, test_context_with_threads};

    let temp = TestDir::new();
    let context =
        test_context_with_threads(&temp, 1).with_patch_apply_in_memory_limit(256 * 1024 * 1024);
    let in_memory = |size, records| {
        super::can_apply_sparse_in_memory(&context, size, size, records, super::SPARSE_STREAMING)
    };
    let min_bytes = 32 * 1024 * 1024;

    assert!(in_memory(min_bytes - 1, 4096));
    assert!(!in_memory(min_bytes, 4095));
    assert!(!in_memory(min_bytes, 4096));
    assert!(in_memory(min_bytes, 4097));
}

#[test]
fn sparse_apply_pat_selection_boundaries() {
    use crate::test_support::{TestDir, test_context_with_threads};

    let temp = TestDir::new();
    let context =
        test_context_with_threads(&temp, 1).with_patch_apply_in_memory_limit(256 * 1024 * 1024);
    let in_memory = |size, records| {
        super::can_apply_sparse_in_memory(
            &context,
            size,
            size,
            records,
            super::PAT_SPARSE_STREAMING,
        )
    };
    let min_bytes = 64 * 1024 * 1024;

    assert!(in_memory(min_bytes - 1, 4096));
    assert!(!in_memory(min_bytes, 4095));
    assert!(!in_memory(min_bytes, 4096));
    assert!(in_memory(min_bytes, 4097));
}

#[test]
fn sparse_apply_apsgba_selection_boundaries() {
    use crate::test_support::{TestDir, test_context_with_threads};

    let temp = TestDir::new();
    let context =
        test_context_with_threads(&temp, 1).with_patch_apply_in_memory_limit(256 * 1024 * 1024);
    let in_memory = |size, records| {
        super::can_apply_sparse_in_memory(
            &context,
            size,
            size,
            records,
            super::APSGBA_SPARSE_STREAMING,
        )
    };
    let min_bytes = 32 * 1024 * 1024;

    assert!(in_memory(min_bytes - 1, 256));
    assert!(!in_memory(min_bytes, 255));
    assert!(!in_memory(min_bytes, 256));
    assert!(in_memory(min_bytes, 257));
}

#[test]
fn sparse_apply_defaults_preserve_untouched_bytes() {
    use crate::test_support::{TestDir, test_context_with_threads};
    use rom_weaver_core::{PatchApplyRequest, PatchChecksumValidation};

    let temp = TestDir::new();
    let registry = PatchRegistry::new();
    for format in ["PPF", "MOD", "PAT", "APS", "APSGBA"] {
        let len = if format == "PAT" { 64 } else { 32 } * 1024 * 1024u32 + 65536;
        let input = temp.child(&format!("{format}-source.bin"));
        let output = temp.child(&format!("{format}-output.bin"));
        let patch_path = temp.child("update.patch");
        fs::File::create(&input)
            .expect("create input")
            .set_len(u64::from(len))
            .expect("size input");
        let original_permissions = fs::metadata(&input).expect("input metadata").permissions();
        let mut read_only = original_permissions.clone();
        read_only.set_readonly(true);
        fs::set_permissions(&input, read_only).expect("read-only input");
        let changes = [(0u32, 0xa5u8), (len - 1, 0x5a)];
        let mut patch = Vec::new();
        match format {
            "PPF" => {
                patch.extend_from_slice(b"PPF30\x02");
                patch.resize(60, 0);
                for (offset, byte) in changes {
                    patch.extend_from_slice(&u64::from(offset).to_le_bytes());
                    patch.extend_from_slice(&[1, byte]);
                }
            }
            "MOD" => {
                patch.extend_from_slice(b"PMSR");
                patch.extend_from_slice(&2u32.to_be_bytes());
                for (offset, byte) in changes {
                    patch.extend_from_slice(&offset.to_be_bytes());
                    patch.extend_from_slice(&1u32.to_be_bytes());
                    patch.push(byte);
                }
            }
            "PAT" => {
                for (offset, byte) in changes {
                    patch.extend_from_slice(format!("{offset:08X} 00 {byte:02X}\n").as_bytes());
                }
            }
            "APS" => {
                patch.extend_from_slice(b"APS10");
                patch.resize(57, 0);
                patch.extend_from_slice(&len.to_le_bytes());
                for (offset, byte) in changes {
                    patch.extend_from_slice(&offset.to_le_bytes());
                    patch.extend_from_slice(&[1, byte]);
                }
            }
            "APSGBA" => {
                patch.extend_from_slice(b"APS1");
                patch.extend_from_slice(&len.to_le_bytes());
                patch.extend_from_slice(&len.to_le_bytes());
                let source = vec![0; 65536];
                let source_crc = rom_weaver_checksum::crc16_ccitt_bytes(&source);
                for (offset, byte) in changes {
                    let start = offset / 65536 * 65536;
                    let mut data = source.clone();
                    data[(offset - start) as usize] = byte;
                    let target_crc = rom_weaver_checksum::crc16_ccitt_bytes(&data);
                    patch.extend_from_slice(&start.to_le_bytes());
                    patch.extend_from_slice(&source_crc.to_le_bytes());
                    patch.extend_from_slice(&target_crc.to_le_bytes());
                    patch.extend_from_slice(&data);
                }
            }
            _ => unreachable!(),
        }
        fs::write(&patch_path, patch).expect("write patch");
        let mut context =
            test_context_with_threads(&temp, 8).with_patch_apply_in_memory_limit(256 * 1024 * 1024);
        if format == "MOD" {
            context = context.with_patch_checksum_validation(PatchChecksumValidation::Ignore);
        }
        let report = registry
            .find_by_name(format)
            .expect("handler")
            .apply(
                &PatchApplyRequest {
                    input: input.clone(),
                    patches: vec![patch_path],
                    output: output.clone(),
                },
                &context,
            )
            .expect("apply sparse patch from read-only input");
        let output_permissions = fs::metadata(&output)
            .expect("output metadata")
            .permissions();
        assert!(!output_permissions.readonly(), "{format} output writable");
        // quality-reason: Unix mode bits MUST catch read-only outputs even under root.
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let input_mode = fs::metadata(&input)
                .expect("input metadata")
                .permissions()
                .mode();
            assert_eq!(
                output_permissions.mode(),
                input_mode | 0o200,
                "{format} adds only owner-write"
            );
            assert_eq!(
                output_permissions.mode() & 0o022,
                0,
                "{format} group/other write bits"
            );
        }
        fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(&output)
            .expect("output writable");
        assert!(
            fs::metadata(&input)
                .expect("input metadata")
                .permissions()
                .readonly()
        );
        assert_eq!(
            report.thread_execution.expect("execution").used_parallelism,
            format != "PPF",
            "{format} apply path"
        );
        let actual = fs::read(&output).expect("read output");
        assert_eq!(actual.len(), len as usize, "{format} output length");
        assert_eq!(actual[0], 0xa5, "{format} first change");
        assert_eq!(actual[actual.len() - 1], 0x5a, "{format} last change");
        assert!(actual[1..actual.len() - 1].iter().all(|byte| *byte == 0));
        fs::set_permissions(&input, original_permissions).expect("restore input permissions");
    }
}

mod plausible_output_size {
    use super::super::{ensure_plausible_output_size, plausible_output_limit};
    use crate::test_support::TestDir;
    use rom_weaver_core::RomWeaverError;

    const FLOOR: u64 = 1 << 30;

    /// A patch file of exactly `len` bytes; the guard reads its size from disk.
    fn patch_of_len(temp: &TestDir, len: usize) -> std::path::PathBuf {
        let path = temp.child("guard.patch");
        std::fs::write(&path, vec![0_u8; len]).expect("patch fixture");
        path
    }

    fn check(output: u64, source: u64, patch: &std::path::Path) -> Result<(), RomWeaverError> {
        ensure_plausible_output_size("IPS32", output, source, patch)
    }

    #[test]
    fn floor_applies_when_source_and_patch_are_small() {
        let temp = TestDir::new();
        let patch = patch_of_len(&temp, 16);
        assert_eq!(plausible_output_limit(512, 16), FLOOR);
        check(FLOOR, 512, &patch).expect("exactly the floor is plausible");
        let error = check(FLOOR + 1, 512, &patch).expect_err("one byte past the floor");
        assert!(
            matches!(error, RomWeaverError::ValidationCode(_)),
            "{error}"
        );
    }

    #[test]
    fn scaled_limit_applies_when_it_exceeds_the_floor() {
        let temp = TestDir::new();
        let patch = patch_of_len(&temp, 16);
        let source = 20_000_000_u64;
        let limit = 64 * (source + 16);
        assert!(limit > FLOOR);
        assert_eq!(plausible_output_limit(source, 16), limit);
        check(limit, source, &patch).expect("exactly the scaled limit");
        check(FLOOR + 1, source, &patch).expect("above the floor but within the scaled limit");
        check(limit + 1, source, &patch).expect_err("one byte past the scaled limit");
    }

    #[test]
    fn rejection_carries_the_stable_code_and_size_fields() {
        let temp = TestDir::new();
        let patch = patch_of_len(&temp, 16);
        let output = FLOOR + 5;
        let error = check(output, 512, &patch).expect_err("implausible");
        let RomWeaverError::ValidationCode(coded) = &error else {
            panic!("expected a coded validation error: {error}");
        };
        assert_eq!(coded.code(), "patch.output_size_implausible");
        let message = error.to_string();
        for expected in [
            format!("IPS32 patch would write a {output} byte output"),
            format!("more than the {FLOOR} byte limit for a 512 byte source and 16 byte patch"),
            "probably corrupt".to_string(),
            "format=IPS32".to_string(),
            format!("output_size={output}"),
            format!("limit={FLOOR}"),
            "source_size=512".to_string(),
            "patch_size=16".to_string(),
        ] {
            assert!(
                message.contains(&expected),
                "{expected} missing from {message}"
            );
        }
    }

    #[test]
    fn zero_and_small_outputs_are_plausible() {
        let temp = TestDir::new();
        let patch = patch_of_len(&temp, 0);
        check(0, 0, &patch).expect("empty output");
        check(1, 0, &patch).expect("tiny output");
        check(4096, 512, &patch).expect("small output");
    }
}

#[test]
fn unregistered_create_format_message_names_the_request_and_lists_create_formats() {
    let registry = PatchRegistry::new();
    assert!(
        registry
            .handlers()
            .iter()
            .any(|handler| !handler.capabilities().create),
        "the registry must hold an apply-only handler for this test to mean anything"
    );

    let message = registry.unregistered_create_format_message("xyzzy");

    assert_eq!(
        message,
        "requested patch format is not registered: `xyzzy`; supported create formats are \
         IPS, IPS32, SOLID, BPS, UPS, VCDIFF, xdelta, GDIFF, APS, APSGBA, RUP, PPF, PAT, EBP, \
         BDF/BSDIFF40, MOD, DLDI, DPS"
    );
}

#[test]
fn unregistered_create_format_message_suggests_the_closest_create_format_for_a_typo() {
    let registry = PatchRegistry::new();

    let message = registry.unregistered_create_format_message("bpz");

    assert!(
        message.starts_with(
            "requested patch format is not registered: `bpz`; supported create formats are "
        ),
        "{message}"
    );
    assert!(message.ends_with("; did you mean `BPS`?"), "{message}");
}

#[test]
fn in_memory_apply_needs_both_lengths_within_the_limit() {
    let limit = IN_MEMORY_APPLY_LIMIT_BYTES;
    assert!(can_apply_in_memory(limit, limit));
    assert!(!can_apply_in_memory(limit + 1, 0));
    assert!(!can_apply_in_memory(0, limit + 1));
}

#[cfg(unix)]
#[test]
fn copied_read_only_inputs_gain_owner_read_write() {
    use std::os::unix::fs::PermissionsExt;

    let temp = TestDir::new();
    let input = temp.child("input.bin");
    let output = temp.child("output.bin");
    fs::write(&input, b"abc").expect("input");
    fs::set_permissions(&input, fs::Permissions::from_mode(0o400)).expect("chmod");
    copy_input_to_output(&input, &output).expect("copy");
    let mode = fs::metadata(&output)
        .expect("metadata")
        .permissions()
        .mode();
    assert_eq!(mode & 0o600, 0o600);
    assert_eq!(fs::read(&output).expect("output"), b"abc");
}

#[test]
fn original_bytes_stop_at_the_original_length_and_are_zero_filled() {
    let temp = TestDir::new();
    let original = temp.child("original.bin");
    let modified = temp.child("modified.bin");
    fs::write(&original, [1, 2, 3, 4, 5]).expect("original");
    fs::write(&modified, [9, 8, 7, 6, 5, 4, 3, 2]).expect("modified");
    let (original_bytes, modified_bytes) =
        read_original_modified_chunk(&original, 5, &modified, 2, 6).expect("chunk");
    assert_eq!(original_bytes, [3, 4, 5, 0]);
    assert_eq!(modified_bytes, [7, 6, 5, 4]);
}

#[test]
fn an_empty_chunk_never_opens_the_original() {
    let temp = TestDir::new();
    let missing = temp.child("missing.bin");
    let modified = temp.child("modified.bin");
    fs::write(&modified, [9, 8, 7]).expect("modified");
    let (original_bytes, modified_bytes) =
        read_original_modified_chunk(&missing, 5, &modified, 2, 2).expect("chunk");
    assert!(original_bytes.is_empty());
    assert!(modified_bytes.is_empty());
}

#[test]
fn a_chunk_starting_at_or_past_the_original_length_is_zero_filled_without_opening_it() {
    let temp = TestDir::new();
    let missing = temp.child("missing.bin");
    let modified = temp.child("modified.bin");
    fs::write(&modified, [9, 8, 7, 6, 5, 4, 3, 2]).expect("modified");
    for start in [5, 6] {
        let (original_bytes, modified_bytes) =
            read_original_modified_chunk(&missing, 5, &modified, start, 8).expect("chunk");
        assert_eq!(original_bytes, vec![0; 8 - start as usize]);
        assert_eq!(modified_bytes.len(), 8 - start as usize);
    }
}
