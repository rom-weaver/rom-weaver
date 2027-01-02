use rom_weaver_core::OperationFamily;
use serde_json::json;

use super::super::HumanStyle;
use super::*;

/// Every renderer writes through `Surface` to stdout, so these tests pin the
/// pure formatting helpers directly and check that incomplete report details
/// cannot panic the command dispatcher.
fn surface() -> Surface {
    Surface::new(HumanStyle::Simple, Some(false))
}

fn event(command: &str, label: &str, details: Option<Value>) -> ProgressEvent {
    ProgressEvent {
        command: command.to_string(),
        family: OperationFamily::Container,
        stage: "run".to_string(),
        label: label.to_string(),
        details,
        ..ProgressEvent::from_thread_execution(None)
    }
}

#[test]
fn explicit_outputs_are_silent_and_generated_names_remain_results() {
    let file = json!({ "path": "game.bps" });
    assert!(OutputSelection::default().shows_file(&file));
    let explicit = OutputSelection {
        explicit_output: Some("game.bps".into()),
        ..OutputSelection::default()
    };
    assert!(!explicit.shows_file(&file));
    assert!(explicit.shows_file(&json!({ "path": "game-patched.bps" })));
    let in_place = OutputSelection {
        suppress_files: true,
        ..OutputSelection::default()
    };
    assert!(!in_place.shows_file(&file));
}

#[cfg(unix)]
#[test]
fn non_utf8_explicit_output_matches_its_lossy_emitted_path() {
    use std::{ffi::OsString, os::unix::ffi::OsStringExt};

    let name = OsString::from_vec(b"bad\xff\xfe.zip".to_vec());
    let explicit = OutputSelection {
        explicit_output: Some(name.into()),
        ..OutputSelection::default()
    };
    assert!(!explicit.shows_file(&json!({ "path": "bad\u{FFFD}\u{FFFD}.zip" })));
    assert!(explicit.shows_file(&json!({ "path": "other.zip" })));
}

#[test]
fn elapsed_below_a_second_stays_in_milliseconds() {
    assert_eq!(format_elapsed_ms(0), "0ms");
    assert_eq!(format_elapsed_ms(999), "999ms");
}

#[test]
fn elapsed_under_a_minute_reads_as_tenths_of_a_second() {
    assert_eq!(format_elapsed_ms(1_000), "1.0s");
    assert_eq!(format_elapsed_ms(59_949), "59.9s");
}

#[test]
fn elapsed_under_an_hour_reads_as_minutes_and_padded_seconds() {
    assert_eq!(format_elapsed_ms(60_000), "1m 00s");
    assert_eq!(format_elapsed_ms(3_599_000), "59m 59s");
}

#[test]
fn elapsed_past_an_hour_reads_as_hours_minutes_and_seconds() {
    assert_eq!(format_elapsed_ms(3_600_000), "1h 00m 00s");
    assert_eq!(format_elapsed_ms(45_296_000), "12h 34m 56s");
}

#[test]
fn humanize_key_preserves_parent_context() {
    assert_eq!(humanize_key("repaired_files"), "Repaired files");
    assert_eq!(
        humanize_key("container.entry_count"),
        "Container / Entry count"
    );
    assert_eq!(humanize_key(""), "");
}

#[test]
fn scalar_renders_strings_numbers_and_booleans_only() {
    assert_eq!(scalar(&json!("text")), Some("text".to_string()));
    assert_eq!(scalar(&json!(42)), Some("42".to_string()));
    assert_eq!(scalar(&json!(true)), Some("true".to_string()));
    assert_eq!(scalar(&json!(null)), None);
    assert_eq!(scalar(&json!([1, 2])), None);
    assert_eq!(scalar(&json!({ "a": 1 })), None);
}

#[test]
fn a_bytes_suffixed_number_is_humanized() {
    assert_eq!(
        scalar_for_key("size_bytes", &json!(1_500_000)),
        Some(humanize_bytes(1_500_000))
    );
    assert_eq!(
        scalar_for_key("size_bytes", &json!("not a number")),
        Some("not a number".to_string()),
        "a non-numeric *_bytes value falls through to the plain scalar"
    );
    assert_eq!(
        scalar_for_key("count", &json!(1_500_000)),
        Some("1500000".to_string())
    );
}

#[test]
fn string_and_size_fields_fall_back_to_a_dash() {
    let entry = json!({ "file_name": "game.nes", "size_bytes": 2048 });
    assert_eq!(string_field(&entry, "file_name"), "game.nes");
    assert_eq!(size_field(&entry, "size_bytes"), humanize_bytes(2048));
    assert_eq!(string_field(&entry, "missing"), "-");
    assert_eq!(size_field(&entry, "missing"), "-");
    assert_eq!(
        string_field(&json!({ "file_name": 7 }), "file_name"),
        "-",
        "a non-string value is not rendered as a name"
    );
}

#[test]
fn emitted_file_rows_prefer_the_destination_path() {
    let file = json!({
        "file_name": "game.nes",
        "path": "/roms/extracted/game.nes",
        "size_bytes": 2048,
        "kind": "rom",
    });
    assert_eq!(
        emitted_file_row(&file, false),
        vec!["/roms/extracted/game.nes".to_string()]
    );
    assert_eq!(
        emitted_file_row(&json!({ "file_name": "game.nes" }), false)[0],
        "game.nes",
        "the old file-name-only detail remains readable"
    );
}

#[test]
fn collect_pairs_flattens_nested_objects_and_humanizes_byte_counts() {
    let value = json!({
        "format": "chd",
        "container": { "entry_count": 3, "total_bytes": 2048 },
    });
    let mut pairs = Vec::new();
    collect_pairs("", value.as_object().expect("object"), &mut pairs);
    assert_eq!(
        pairs,
        vec![
            ("Container / Entry count".to_string(), "3".to_string()),
            ("Container / Total bytes".to_string(), humanize_bytes(2048)),
            ("Format".to_string(), "chd".to_string()),
        ]
    );
}

#[test]
fn collect_pairs_keeps_object_and_empty_arrays_visible() {
    let value = json!({
        "codecs": ["zstd", "lzma", 7, true],
        "objects": [{ "a": 1 }],
        "nulls": [null],
        "flag": false,
        "absent": null,
    });
    let mut pairs = Vec::new();
    collect_pairs("", value.as_object().expect("object"), &mut pairs);
    let rendered: Vec<(&str, &str)> = pairs
        .iter()
        .map(|(key, value)| (key.as_str(), value.as_str()))
        .collect();
    assert_eq!(
        rendered,
        vec![
            ("Codecs", "zstd, lzma, 7, true"),
            ("Flag", "false"),
            ("Nulls", "none"),
            ("Objects[1] / A", "1"),
        ],
        "arrays of objects and empty values remain visible in a human summary"
    );
}

#[test]
fn empty_details_report_that_the_label_must_be_rendered() {
    assert!(
        !render_object(&surface(), &json!({})),
        "the caller uses this false result to show the event label"
    );
}

#[test]
fn dry_run_pairs_show_planned_destinations_and_no_side_effects() {
    let details = json!({
        "dry_run": true,
        "command": "compress",
        "input": "/roms/game.iso",
        "output": "/roms/game.chd",
        "writes": ["/roms/game.chd"],
        "downloads": [],
        "read_only": false,
    });
    assert_eq!(
        dry_run_pairs(details.as_object().expect("plan object")),
        vec![
            ("Input".to_string(), "/roms/game.iso".to_string()),
            ("Output".to_string(), "/roms/game.chd".to_string()),
            ("Writes".to_string(), "/roms/game.chd".to_string()),
            ("Downloads".to_string(), "none".to_string()),
            ("Read only".to_string(), "no".to_string()),
        ]
    );
}

#[test]
fn dry_run_pairs_show_unknown_outputs_only_when_true() {
    let pairs = |unknown: bool| {
        let details = json!({
            "dry_run": true,
            "command": "tools",
            "writes": ["restored.bin"],
            "downloads": [],
            "read_only": false,
            "outputs_unknown": unknown,
        });
        dry_run_pairs(details.as_object().expect("plan object"))
    };
    let unknown = ("Outputs unknown".to_string(), "true".to_string());
    assert!(!pairs(false).iter().any(|(key, _)| key == "Outputs unknown"));
    assert!(pairs(true).contains(&unknown), "{:?}", pairs(true));
}

#[test]
fn dry_run_pairs_mark_read_only_plans_with_no_writes() {
    let details = json!({
        "dry_run": true,
        "command": "checksum",
        "writes": [],
        "downloads": [],
        "read_only": true,
    });
    assert_eq!(
        dry_run_pairs(details.as_object().expect("plan object")),
        vec![
            ("Writes".to_string(), "none".to_string()),
            ("Downloads".to_string(), "none".to_string()),
            ("Read only".to_string(), "yes".to_string()),
        ]
    );
}

#[test]
fn dry_run_requires_the_explicit_detail_flag() {
    assert!(is_dry_run(&event(
        "compress",
        "dry run: would write; nothing written",
        Some(json!({ "dry_run": true })),
    )));
    assert!(!is_dry_run(&event(
        "compress",
        "dry run: would write; nothing written",
        Some(json!({})),
    )));
}

#[test]
fn emitted_file_results_keep_requested_checksums_and_probe_fields() {
    let file = json!({
        "path": " game.bin ",
        "kind": "bin",
        "platform": "nes",
        "checksums": { "crc32": "deadbeef" },
    });
    assert_eq!(
        emitted_file_row(&file, false),
        vec![" game.bin ", "crc32=deadbeef"]
    );
    assert_eq!(
        emitted_file_row(&file, true),
        vec![" game.bin ", "bin", "platform=nes", "crc32=deadbeef"]
    );
}

#[test]
fn probe_results_exclude_recommendations_without_hiding_header_information() {
    let details = json!({
        "platform": "nes",
        "rom_header": { "profile": "ines", "stripped_bytes": 16 },
        "recommended_compress_format": "7z",
        "reason": "generic archive",
    });
    assert_eq!(
        probe_pairs(&details),
        vec![
            ("Platform".into(), "nes".into()),
            ("Rom header / Profile".into(), "ines".into()),
            ("Rom header / Stripped bytes".into(), humanize_bytes(16)),
        ]
    );
}

#[test]
fn save_edit_preview_is_distinct_from_a_completed_write() {
    let preview = ProgressEvent {
        stage: "preview".to_string(),
        ..event("save-set", "Save edit preview is valid", None)
    };
    assert!(is_save_preview(&preview));
    assert!(!is_save_preview(&ProgressEvent {
        stage: "set".to_string(),
        ..preview
    }));
}

#[test]
fn checksum_digests_ignore_label_context_and_use_structured_values() {
    let checksum = event(
        "checksum",
        "range=0..1024 sha1=old; sha1 reused from chd raw_sha1 metadata",
        Some(json!({ "checksums": { "sha1": "correct" } })),
    );
    assert_eq!(
        checksum_pairs(&checksum),
        vec![("SHA1".to_string(), "correct".to_string())]
    );
}

#[test]
fn checksum_label_fallback_excludes_suffixes_range_and_cache() {
    let checksum = event(
        "checksum",
        "range=0..1024 cache=hit crc32=deadbeef; checksum source resolved via 1 container extract step(s)",
        None,
    );
    assert_eq!(
        checksum_pairs(&checksum),
        vec![("CRC32".to_string(), "deadbeef".to_string())]
    );
}

#[test]
fn nested_arrays_keep_each_result_and_distinguish_matching_field_names() {
    let details = json!({
        "patches": [
            { "source": { "size_bytes": 1024 }, "target": { "size_bytes": 2048 } },
            { "source": { "size_bytes": 2048 }, "target": { "size_bytes": 3072 } },
        ],
        "options": {},
    });
    let mut pairs = Vec::new();
    collect_pairs("", details.as_object().expect("details object"), &mut pairs);
    assert_eq!(
        pairs,
        vec![
            ("Options".to_string(), "none".to_string()),
            (
                "Patches[1] / Source / Size bytes".to_string(),
                humanize_bytes(1024)
            ),
            (
                "Patches[1] / Target / Size bytes".to_string(),
                humanize_bytes(2048)
            ),
            (
                "Patches[2] / Source / Size bytes".to_string(),
                humanize_bytes(2048)
            ),
            (
                "Patches[2] / Target / Size bytes".to_string(),
                humanize_bytes(3072)
            ),
        ]
    );
}

#[test]
fn normal_summaries_omit_execution_telemetry_without_hiding_plan_budgets() {
    let details = json!({
        "extraction": {
            "written_bytes": 1024,
            "requested_threads": 4,
            "effective_threads": 4,
            "thread_mode": "fixed",
            "used_parallelism": true,
            "thread_fallback": false,
            "thread_fallback_reason": "none",
        },
        "extract_batch_plan": { "threads_per_job": 4 },
    });
    let mut pairs = Vec::new();
    collect_pairs("", details.as_object().expect("details object"), &mut pairs);
    assert_eq!(
        pairs,
        vec![
            (
                "Extract batch plan / Threads per job".to_string(),
                "4".to_string()
            ),
            (
                "Extraction / Written bytes".to_string(),
                humanize_bytes(1024)
            ),
        ]
    );
}

#[test]
fn dry_run_without_a_no_write_label_gets_a_clear_notice() {
    assert!(needs_no_files_written_notice("trim simulation complete"));
    assert!(!needs_no_files_written_notice(
        "dry run: would write `/roms/game.chd`; nothing written"
    ));
    assert!(!needs_no_files_written_notice(
        "dry run: checksum only reads; no changes planned"
    ));
}

#[test]
fn collect_pairs_prefixes_nested_keys_for_uniqueness() {
    let value = json!({ "outer": { "inner": { "leaf_bytes": 1024 } } });
    let mut pairs = Vec::new();
    collect_pairs("root", value.as_object().expect("object"), &mut pairs);
    assert_eq!(
        pairs,
        vec![(
            "Root / Outer / Inner / Leaf bytes".to_string(),
            humanize_bytes(1024)
        )]
    );
}

#[test]
fn identify_rows_keep_alternate_names_and_distinguish_dump_variants() {
    let matches = json!([
        { "name": "Game", "platform": "nes", "region": "USA", "revision": "1", "variant": "raw", "alternate_names": ["Alternate", "Game"], "expected_components": [{ "crc32": "deadbeef" }] },
        { "name": "Game", "platform": "nes", "region": "USA", "revision": "2", "variant": "raw", "expected_components": [{ "crc32": "12345678" }] },
    ]);
    let rows = identify_rows(matches.as_array().expect("matches"));
    assert_eq!(rows.len(), 2);
    assert!(rows[0].contains(&"also=Alternate".to_string()));
    assert!(rows[0].contains(&"revision=1".to_string()));
    assert!(rows[1].contains(&"revision=2".to_string()));
    assert!(rows[0].contains(&"crc32=deadbeef".to_string()));
    assert!(rows[1].contains(&"crc32=12345678".to_string()));
}

#[test]
fn every_success_shape_renders_without_the_expected_details() {
    // Renderers MUST accept missing optional details without panicking.
    let surface = surface();
    let shapes = [
        event("probe", "probe label", None),
        event("probe", "probe label", Some(json!("not an object"))),
        event("probe", "probe label", Some(json!({ "other": 1 }))),
        event("extract", "extract label", None),
        event(
            "extract",
            "extract label",
            Some(json!({ "emitted_files": 3 })),
        ),
        event("compress", "compress label", Some(json!({}))),
        event("patch-apply", "apply label", None),
        event("patch-create", "create label", None),
        event(
            "patch-create",
            "create label",
            Some(json!({ "patch_create_format_candidates": { "other": 1 } })),
        ),
        event("checksum", "no tokens here", None),
        event("checksum", "novalue", None),
        event("identify", String::new().as_str(), None),
        event("formats", "formats label", Some(json!([1, 2, 3]))),
    ];
    for shape in shapes {
        render_success(&surface, &shape, &OutputSelection::default());
    }
}

#[test]
fn every_success_shape_renders_with_its_expected_details() {
    let surface = surface();
    let shapes = [
        event(
            "probe",
            "probe label",
            Some(json!({
                "container": {
                    "entry_records": [
                        { "file_name": "a.bin", "size_bytes": 1024 },
                        { "size_bytes": 2048 },
                        { "file_name": "c.bin" },
                    ]
                }
            })),
        ),
        event(
            "probe",
            "probe label",
            Some(json!({ "container": { "compress_recommendation": "chd" } })),
        ),
        event(
            "probe",
            "probe label",
            Some(json!({ "patch": { "format": "bps", "size_bytes": 4096 } })),
        ),
        event(
            "extract",
            "extract label",
            Some(json!({
                "emitted_files": [
                    { "file_name": "a.bin", "size_bytes": 1024, "kind": "rom" },
                    { "file_name": "b.bin" },
                ]
            })),
        ),
        event("checksum", "crc32=deadbeef range=0-1023 cache=hit", None),
        event(
            "patch-create",
            "create label",
            Some(json!({
                "patch_create_format_candidates": {
                    "default": "bps",
                    "formats": ["bps", "ips", 7]
                }
            })),
        ),
        event(
            "patch-create",
            "create label",
            Some(json!({ "patch_create_format_candidates": { "default": "bps" } })),
        ),
        ProgressEvent {
            elapsed_ms: Some(1_234),
            ..event(
                "identify",
                "identify label",
                Some(json!({ "system": "nes" })),
            )
        },
    ];
    for shape in shapes {
        render_success(&surface, &shape, &OutputSelection::default());
    }
}

#[test]
fn created_save_preview_is_not_a_completed_write() {
    let preview = ProgressEvent {
        stage: "preview".to_string(),
        ..event("save-create", "Save edit preview is valid", None)
    };
    assert!(is_save_preview(&preview));
    assert!(!is_save_preview(&ProgressEvent {
        stage: "create".to_string(),
        ..preview
    }));
}

#[test]
fn checksum_variant_results_keep_each_nonraw_digest_and_label() {
    let checksum = event(
        "checksum",
        "",
        Some(json!({
            "checksum_variants": [
                { "id": "raw", "label": "Raw", "checksums": { "crc32": "primary" } },
                { "id": "remove_header", "label": "Header removed", "checksums": { "crc32": "headerless", "sha1": "headerless-sha1" } },
            ],
        })),
    );
    assert_eq!(
        checksum_variant_pairs(&checksum),
        vec![
            ("Header removed / CRC32".into(), "headerless".into()),
            ("Header removed / SHA1".into(), "headerless-sha1".into()),
        ]
    );
}

#[test]
fn command_spelling_only_splits_command_groups() {
    for (command, spelling) in [
        ("patch-apply", "patch apply"),
        ("save-list-games", "save list-games"),
        ("header-n64-byte-order", "header n64-byte-order"),
        ("plan-extract-batch", "plan-extract-batch"),
        ("compress", "compress"),
    ] {
        assert_eq!(command_spelling(command), spelling);
    }
}

#[test]
fn verify_verdict_drops_hashes_and_the_repeated_warning() {
    let intact = event(
        "verify",
        "`a and matched the b.chd` is intact: decoded all 2 hunks and matched the data sha1 aa and the overall sha1 bb",
        Some(json!({ "chd": { "sha1_verified": true } })),
    );
    assert_eq!(
        verify_verdict(&intact, true),
        "`a and matched the b.chd` is intact: decoded all 2 hunks and matched the checksums in its header"
    );
    let unchecked = event(
        "verify",
        "decoded all 2 hunks of `a and matched the b.chd`; warning: no sha1",
        Some(json!({ "chd": { "sha1_verified": false }, "warnings": ["no sha1"] })),
    );
    assert_eq!(
        verify_verdict(&unchecked, false),
        "decoded all 2 hunks of `a and matched the b.chd`"
    );
}

#[test]
fn database_change_line_counts_packs_and_built_in_platforms() {
    let mut change = event(
        "database",
        "label",
        Some(json!({
            "imported": [
                { "platform": "Sony PlayStation", "games": 2 },
                { "platform": "Sega Saturn", "games": 3 },
            ],
            "skipped_opengood": ["Nintendo 64"],
        })),
    );
    assert_eq!(
        database_change_line(&change),
        "installed 2 packs (5 game(s)); left 1 platform(s) that rom-weaver already covers"
    );
    change.details = Some(json!({ "platform": "Sega Saturn" }));
    assert_eq!(database_change_line(&change), "label");
}

#[test]
fn only_a_save_set_that_changed_nothing_is_an_unchanged_copy() {
    let details = |changed: Value| {
        Some(json!({ "save_editor": { "result": { "preview": { "changed": changed } } } }))
    };
    for (command, changed, expected) in [
        ("save-set", json!(false), true),
        ("save-set", json!(true), false),
        ("save-set", Value::Null, false),
        ("save-create", json!(false), false),
    ] {
        assert_eq!(
            is_unchanged_save_copy(&event(command, "saved", details(changed.clone()))),
            expected,
            "{command} changed={changed}"
        );
    }
    assert!(!is_unchanged_save_copy(&event("save-set", "saved", None)));
}

/// Renderers write to the process's stdout, so this test reruns itself in a child to read it.
#[test]
fn a_command_without_its_own_renderer_prints_its_label_and_details() {
    const CHILD: &str = "ROM_WEAVER_RENDER_TEST_CHILD";
    if std::env::var_os(CHILD).is_some() {
        let ingest = event(
            "ingest",
            "ingested game.zip",
            Some(json!({ "rom_count": 2 })),
        );
        render_success(&surface(), &ingest, &OutputSelection::default());
        return;
    }
    let (_, module) = module_path!().split_once("::").expect("module");
    let test = "a_command_without_its_own_renderer_prints_its_label_and_details";
    let output = std::process::Command::new(std::env::current_exe().expect("test binary"))
        .args([&format!("{module}::{test}"), "--exact", "--nocapture"])
        .env(CHILD, "1")
        .output()
        .expect("child test");
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(output.status.success(), "{stdout}");
    assert!(stdout.contains("ingested game.zip\n"), "{stdout}");
    assert!(stdout.contains("Rom count"), "{stdout}");
}
