use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use rom_weaver_core::{
    ArchiveEntryKindFilter, ContainerCapabilities, ContainerCreateRequest, ContainerExtractRequest,
    ContainerHandler, ContainerHandlerOperations, ContainerListEntry, ContainerProbeRequest,
    FormatDescriptor, NoopProgressSink, OperationContext, OperationFamily, OperationReport,
    PromptCandidate, Result, RomWeaverError, Selection, SelectionList, SelectionPrompter,
    ThreadBudget, ThreadCapability,
};
use serde_json::json;

use super::selection_resolution::{SelectionExtract, SelectionResolutionOptions};
use super::{
    CliApp, Commands, CompressCommand, CompressionLevelProfile, ContainerRegistry, ExtractCommand,
    LogLevel, N64ByteOrder, N64ByteOrderTransform, RomWeaverWeave, ThreadArgs, log_filter_spec,
};
use rom_weaver_checksum::checksum_hex_len;

#[test]
fn dependency_trace_keeps_application_logging_at_warning() {
    assert_eq!(
        log_filter_spec(None, true, None).as_deref(),
        Some("warn,nod=trace")
    );
}

#[test]
fn dependency_trace_augments_configured_filter() {
    assert_eq!(
        log_filter_spec(None, true, Some("rom_weaver_app=info".to_string())).as_deref(),
        Some("rom_weaver_app=info,nod=trace")
    );
}

#[test]
fn explicit_log_level_targets_application_crates() {
    assert_eq!(
        log_filter_spec(Some(LogLevel::Debug), false, None).as_deref(),
        Some(
            "rom_weaver_app=debug,rom_weaver_core=debug,rom_weaver_containers=debug,rom_weaver_patches=debug,rom_weaver_checksum=debug,rom_weaver_save=debug"
        )
    );
}

#[test]
fn explicit_off_log_level_still_allows_dependency_trace() {
    assert_eq!(
        log_filter_spec(Some(LogLevel::Off), true, None).as_deref(),
        Some("off,nod=trace")
    );
}

static TEST_CONTAINER_DESCRIPTOR: FormatDescriptor = FormatDescriptor {
    family: OperationFamily::Container,
    name: "test-container",
    aliases: &[],
    extensions: &[".test"],
};

struct TestListHandler {
    entries: Vec<ContainerListEntry>,
}

impl ContainerHandlerOperations for TestListHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        &TEST_CONTAINER_DESCRIPTOR
    }

    fn probe_details(
        &self,
        _request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        Ok(OperationReport::succeeded(
            OperationFamily::Container,
            Some(self.descriptor().name.to_string()),
            "probe",
            "test probe",
            Some(100.0),
            context.single_thread_execution(),
        ))
    }

    fn list_entry_records(
        &self,
        _request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        Ok(self.entries.clone())
    }

    fn extract(
        &self,
        _request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        Ok(OperationReport::succeeded(
            OperationFamily::Container,
            Some(self.descriptor().name.to_string()),
            "extract",
            "test extract",
            Some(100.0),
            context.single_thread_execution(),
        ))
    }

    fn create(
        &self,
        _request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        Ok(OperationReport::unsupported(
            OperationFamily::Container,
            Some(self.descriptor().name.to_string()),
            "create",
            "test create unsupported",
            context.single_thread_execution(),
        ))
    }
}

impl ContainerHandler for TestListHandler {
    fn capabilities(&self) -> ContainerCapabilities {
        ContainerCapabilities {
            probe_details: true,
            extract: true,
            create: false,
            extract_threads: ThreadCapability::single_threaded(),
            create_threads: ThreadCapability::single_threaded(),
        }
    }
}

struct SelectionFallbackHandler {
    inner: TestListHandler,
    first_error: &'static str,
    extract_requests: Mutex<Vec<Vec<String>>>,
}

impl SelectionFallbackHandler {
    fn new(first_error: &'static str) -> Self {
        Self {
            inner: TestListHandler {
                entries: vec![
                    ContainerListEntry {
                        path: "first.nes".to_string(),
                        size: Some(1),
                    },
                    ContainerListEntry {
                        path: "second.nes".to_string(),
                        size: Some(2),
                    },
                ],
            },
            first_error,
            extract_requests: Mutex::new(Vec::new()),
        }
    }
}

impl ContainerHandlerOperations for SelectionFallbackHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.inner.descriptor()
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.inner.probe_details(request, context)
    }

    fn list_entries(
        &self,
        _request: &ContainerProbeRequest,
        _context: &OperationContext,
    ) -> Result<Vec<String>> {
        Ok(self
            .inner
            .entries
            .iter()
            .map(|entry| entry.path.clone())
            .collect())
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let mut requests = self.extract_requests.lock().expect("lock extract requests");
        requests.push(request.selections.clone());
        if requests.len() == 1 {
            return Err(RomWeaverError::Validation(self.first_error.to_string()));
        }
        self.inner.extract(request, context)
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.inner.create(request, context)
    }
}

impl ContainerHandler for SelectionFallbackHandler {
    fn capabilities(&self) -> ContainerCapabilities {
        self.inner.capabilities()
    }
}

struct TestPrompter {
    selected: Vec<usize>,
}

impl SelectionPrompter for TestPrompter {
    fn select(&self, _heading: &str, _candidates: &[PromptCandidate]) -> Selection {
        self.selected
            .first()
            .copied()
            .map(Selection::Selected)
            .unwrap_or(Selection::Cancelled)
    }

    fn select_many(&self, _heading: &str, _candidates: &[PromptCandidate]) -> SelectionList {
        if self.selected.is_empty() {
            SelectionList::Cancelled
        } else {
            SelectionList::Selected(self.selected.clone())
        }
    }

    fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
        false
    }
}

fn test_app_with_prompt(selected: Vec<usize>) -> CliApp {
    CliApp::new(
        Arc::new(NoopProgressSink),
        Arc::new(TestPrompter { selected }),
        false,
        true,
        false,
    )
}

fn run_selection_fallback(
    app: &CliApp,
    handler: &SelectionFallbackHandler,
    selections: &[String],
) -> Result<OperationReport> {
    let context = app.context(ThreadBudget::Fixed(1));
    app.extract_with_selection_fallback(
        handler,
        Path::new("input.test"),
        SelectionExtract {
            out_dir: Path::new("output"),
            selections,
            kind_filter: ArchiveEntryKindFilter::new(false, false),
            split_bin: false,
            ignore_common_files: false,
            overwrite: false,
            source_label: "extract input",
            allow_multi_select: false,
            parent: None,
        },
        &context,
    )
}

#[test]
fn selection_fallback_retries_with_prompted_entry() {
    let app = test_app_with_prompt(vec![1]);
    let handler = SelectionFallbackHandler::new("requested selections were not found");
    let initial = vec!["missing.nes".to_string()];

    run_selection_fallback(&app, &handler, &initial).expect("selection fallback should retry");

    let requests = handler
        .extract_requests
        .lock()
        .expect("lock extract requests");
    assert_eq!(*requests, vec![initial, vec!["second.nes".to_string()]]);
}

#[test]
fn selection_fallback_reports_prompt_cancellation() {
    let app = test_app_with_prompt(Vec::new());
    let handler = SelectionFallbackHandler::new("requested selections were not found");
    let initial = vec!["missing.nes".to_string()];

    let error = run_selection_fallback(&app, &handler, &initial).expect_err("cancel should fail");
    assert_eq!(
        error.code(),
        Some(rom_weaver_core::ERROR_CODE_SELECTION_CANCELLED)
    );
    assert!(
        error
            .to_string()
            .contains("interactive selection was cancelled")
    );
    assert_eq!(
        *handler
            .extract_requests
            .lock()
            .expect("lock extract requests"),
        vec![initial]
    );
}

#[test]
fn selection_fallback_preserves_non_selection_errors() {
    let app = test_app_with_prompt(vec![1]);
    let handler = SelectionFallbackHandler::new("input read failed");
    let initial = vec!["missing.nes".to_string()];

    let error = run_selection_fallback(&app, &handler, &initial)
        .expect_err("input error should pass through");
    assert!(matches!(
        error,
        RomWeaverError::Validation(message) if message == "input read failed"
    ));
    assert_eq!(
        handler
            .extract_requests
            .lock()
            .expect("lock extract requests")
            .len(),
        1
    );
}

#[test]
fn extract_payload_selection_keeps_one_rom_from_several() {
    // Several loose ROMs are competing input candidates; the user keeps exactly ONE, so the
    // resolver is single-select and returns only the chosen ROM (the prompter is primed with two
    // indexes to prove only the first is honoured for a single-select ROM disambiguation).
    let app = test_app_with_prompt(vec![2, 0]);
    let context = app.context(ThreadBudget::Fixed(1));
    let handler = TestListHandler {
        entries: vec![
            ContainerListEntry {
                path: "disc1.nes".to_string(),
                size: Some(1),
            },
            ContainerListEntry {
                path: "disc2.nes".to_string(),
                size: Some(2),
            },
            ContainerListEntry {
                path: "disc3.nes".to_string(),
                size: Some(3),
            },
        ],
    };

    let selected = app
        .resolve_extract_payload_selections(
            &handler,
            Path::new("weave.test"),
            SelectionResolutionOptions {
                kind_filter: ArchiveEntryKindFilter::new(false, false),
                split_bin: false,
                ignore_common_files: true,
                source_label: "extract input",
            },
            &context,
        )
        .expect("selection");

    assert_eq!(selected, vec!["disc3.nes"]);
}

#[test]
fn extract_payload_selection_keeps_one_disc_from_two() {
    // Two complete discs (each a `.cue` + its `(Track N)` bins) are two logical ROMs. Keeping one
    // returns the WHOLE chosen disc - its sheet and every track - so it extracts together.
    let app = test_app_with_prompt(vec![1]);
    let context = app.context(ThreadBudget::Fixed(1));
    let handler = TestListHandler {
        entries: vec![
            ContainerListEntry {
                path: "Alpha.cue".to_string(),
                size: Some(1),
            },
            ContainerListEntry {
                path: "Alpha (Track 1).bin".to_string(),
                size: Some(10),
            },
            ContainerListEntry {
                path: "Beta.cue".to_string(),
                size: Some(1),
            },
            ContainerListEntry {
                path: "Beta (Track 1).bin".to_string(),
                size: Some(20),
            },
        ],
    };

    let selected = app
        .resolve_extract_payload_selections(
            &handler,
            Path::new("two-discs.test"),
            SelectionResolutionOptions {
                kind_filter: ArchiveEntryKindFilter::new(false, false),
                split_bin: false,
                ignore_common_files: true,
                source_label: "extract input",
            },
            &context,
        )
        .expect("selection");

    // Index 1 is the Beta disc; both its sheet and track come along.
    assert_eq!(selected, vec!["Beta.cue", "Beta (Track 1).bin"]);
}

#[test]
fn extract_payload_selection_prompts_for_disc_plus_loose_rom() {
    // A disc alongside a loose ROM is two logical ROMs even though only one carries a sheet; the
    // resolver prompts and keeps the chosen unit (here the whole disc).
    let app = test_app_with_prompt(vec![0]);
    let context = app.context(ThreadBudget::Fixed(1));
    let handler = TestListHandler {
        entries: vec![
            ContainerListEntry {
                path: "Game.cue".to_string(),
                size: Some(1),
            },
            ContainerListEntry {
                path: "Game (Track 1).bin".to_string(),
                size: Some(10),
            },
            ContainerListEntry {
                path: "Bonus.nes".to_string(),
                size: Some(5),
            },
        ],
    };

    let selected = app
        .resolve_extract_payload_selections(
            &handler,
            Path::new("disc-plus-rom.test"),
            SelectionResolutionOptions {
                kind_filter: ArchiveEntryKindFilter::new(false, false),
                split_bin: false,
                ignore_common_files: true,
                source_label: "extract input",
            },
            &context,
        )
        .expect("selection");

    assert_eq!(selected, vec!["Game.cue", "Game (Track 1).bin"]);
}

#[test]
fn extract_payload_selection_patch_filter_keeps_multiple() {
    // Patches are not ROMs: a `--filter patch` extract stays MULTI-select so several patches can be
    // pulled at once (the prompter's full index list is honoured).
    let app = test_app_with_prompt(vec![0, 2]);
    let context = app.context(ThreadBudget::Fixed(1));
    let handler = TestListHandler {
        entries: vec![
            ContainerListEntry {
                path: "first.bps".to_string(),
                size: Some(1),
            },
            ContainerListEntry {
                path: "second.bps".to_string(),
                size: Some(2),
            },
            ContainerListEntry {
                path: "third.bps".to_string(),
                size: Some(3),
            },
        ],
    };

    let selected = app
        .resolve_extract_payload_selections(
            &handler,
            Path::new("patches.test"),
            SelectionResolutionOptions {
                kind_filter: ArchiveEntryKindFilter::new(false, true),
                split_bin: false,
                ignore_common_files: true,
                source_label: "extract input",
            },
            &context,
        )
        .expect("selection");

    assert_eq!(selected, vec!["first.bps", "third.bps"]);
}

#[test]
fn extract_payload_selection_keeps_single_logical_payload_whole() {
    let app = test_app_with_prompt(vec![0]);
    let context = app.context(ThreadBudget::Fixed(1));
    let handler = TestListHandler {
        entries: vec![ContainerListEntry {
            path: "only-disc.cue".to_string(),
            size: Some(10),
        }],
    };

    let selected = app
        .resolve_extract_payload_selections(
            &handler,
            Path::new("single.test"),
            SelectionResolutionOptions {
                kind_filter: ArchiveEntryKindFilter::new(false, false),
                split_bin: false,
                ignore_common_files: true,
                source_label: "extract input",
            },
            &context,
        )
        .expect("selection");

    assert!(selected.is_empty());
}

#[test]
fn extract_payload_selection_collapses_multi_track_disc_without_prompting() {
    // A multi-track disc lists a `.cue` sheet plus several `.bin` tracks. Even though the
    // tracks would each be a payload candidate, the sheet collapses them into one logical
    // ROM, so no ambiguity prompt fires. The prompter is primed to pick a track to prove the
    // resolver never consults it.
    let app = test_app_with_prompt(vec![0]);
    let context = app.context(ThreadBudget::Fixed(1));
    let handler = TestListHandler {
        entries: vec![
            ContainerListEntry {
                path: "disc.cue".to_string(),
                size: Some(1),
            },
            ContainerListEntry {
                path: "track01.bin".to_string(),
                size: Some(20),
            },
            ContainerListEntry {
                path: "track02.bin".to_string(),
                size: Some(30),
            },
        ],
    };

    let selected = app
        .resolve_extract_payload_selections(
            &handler,
            Path::new("disc.test"),
            SelectionResolutionOptions {
                kind_filter: ArchiveEntryKindFilter::new(true, false),
                split_bin: false,
                ignore_common_files: true,
                source_label: "extract input",
            },
            &context,
        )
        .expect("selection");

    // Empty => extract the whole container (the single logical disc), no per-track prompt.
    assert!(selected.is_empty());
}

/// Compress `inputs` into a `zip` container at `output`, asserting the fixture build succeeds.
fn compress_zip_fixture(app: &CliApp, inputs: &[PathBuf], output: &Path) {
    compress_fixture(app, inputs, output, "zip");
}

fn compress_fixture(app: &CliApp, inputs: &[PathBuf], output: &Path, format: &str) {
    let outcome = app.run(Commands::Compress(CompressCommand {
        rvz_block_size: None,
        input: inputs.to_vec(),
        entry_names: Vec::new(),
        format: Some(format.to_string()),
        output: output.to_path_buf(),
        codec: Vec::new(),
        level: None,
        parent: None,
        force: false,
        dry_run: false,
        threading: ThreadArgs {
            threads: ThreadBudget::Fixed(1),
        },
    }));
    assert_eq!(
        outcome.exit_code, 0,
        "{format} fixture compression should succeed"
    );
}

#[test]
fn ingest_mixed_archive_preserves_rom_selection_cancellation() {
    std::thread::Builder::new()
        .stack_size(32 * 1024 * 1024)
        .spawn(|| {
            let temp = assert_fs::TempDir::new().expect("fixture directory");
            let first = temp.path().join("first.nes");
            let second = temp.path().join("second.nes");
            let patch = temp.path().join("change.ips");
            std::fs::write(&first, b"first ROM payload").expect("first ROM");
            std::fs::write(&second, b"second ROM payload").expect("second ROM");
            std::fs::write(&patch, b"PATCH\x00\x00\x00\x00\x01\x01EOF").expect("IPS patch");
            let archive = temp.path().join("mixed.zip");
            let cancelled = test_app_with_prompt(Vec::new());
            compress_zip_fixture(&cancelled, &[first, second, patch], &archive);
            let command = |output: &str| {
                Commands::Ingest(super::IngestCommand {
                    input: archive.clone(),
                    output: temp.path().join(output),
                    database: Vec::new(),
                    select: Vec::new(),
                    hack_links: None,
                    sidecar_names: Vec::new(),
                    sidecar_only: false,
                    input_name: None,
                    no_ignore: false,
                    no_nested_extract: false,
                    preserve_nested_formats: Vec::new(),
                    split_bin: None,
                    checksum: Vec::new(),
                    force: false,
                    threading: ThreadArgs {
                        threads: ThreadBudget::Fixed(1),
                    },
                })
            };
            assert_eq!(
                test_app_with_prompt(vec![0])
                    .run(command("selected"))
                    .exit_code,
                0,
                "selecting a ROM from the mixed archive should succeed"
            );
            assert_ne!(
                cancelled.run(command("cancelled")).exit_code,
                0,
                "cancelling ROM selection must not succeed as a patch-only archive"
            );
        })
        .expect("spawn ingest cancellation test")
        .join()
        .expect("ingest cancellation test");
}

/// Recursively locate a file named `name` anywhere under `root`, panicking if it is absent.
fn find_emitted_file(root: &Path, name: &str) -> PathBuf {
    let mut stack = vec![root.to_path_buf()];
    while let Some(directory) = stack.pop() {
        for entry in std::fs::read_dir(&directory).expect("read extracted directory") {
            let path = entry.expect("directory entry").path();
            if path.is_dir() {
                stack.push(path);
            } else if path.file_name().and_then(|value| value.to_str()) == Some(name) {
                return path;
            }
        }
    }
    panic!("expected to find `{name}` under `{}`", root.display());
}

/// Library and wasm callers skip clap, so the extract command itself MUST reject `ra`.
#[test]
fn extract_rejects_the_ra_checksum_without_clap() {
    std::thread::Builder::new()
        .stack_size(32 * 1024 * 1024)
        .spawn(extract_rejects_the_ra_checksum_body)
        .expect("spawn extract test thread")
        .join()
        .expect("extract test thread");
}

fn extract_rejects_the_ra_checksum_body() {
    let app = test_app_with_prompt(Vec::new());
    let nonce = REPAIR_TEST_FILE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!("rw-extract-ra-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("create fixture dir");
    let rom = dir.join("sample.nes");
    std::fs::write(&rom, b"NES\x1a\x01\x00\x00\x00").expect("rom fixture");
    let archive = dir.join("sample.zip");
    compress_zip_fixture(&app, &[rom], &archive);
    for (index, (checksum, checksum_rom)) in [
        (vec!["crc32"], vec![]),
        (vec!["ra"], vec![]),
        (vec![], vec!["RA"]),
    ]
    .into_iter()
    .enumerate()
    {
        let outcome = app.run(Commands::Extract(ExtractCommand {
            input: archive.clone(),
            select: Vec::new(),
            filter: Vec::new(),
            output: dir.join(format!("out{index}")),
            split_bin: false,
            parent: None,
            no_ignore: false,
            no_nested_extract: false,
            force: false,
            checksum: checksum.iter().map(ToString::to_string).collect(),
            checksum_rom: checksum_rom.iter().map(ToString::to_string).collect(),
            probe: false,
            file_names: Default::default(),
            clean_names: false,
            threading: ThreadArgs {
                threads: ThreadBudget::Fixed(1),
            },
        }));
        let rejects_ra = index != 0;
        assert_eq!(outcome.exit_code != 0, rejects_ra, "case {index}");
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn nested_extract_auto_extracts_all_branches_without_prompting() {
    // The libarchive zip compress/extract paths are stack-heavy; run on a generous stack like the
    // real binary does, rather than the constrained default test-thread stack.
    std::thread::Builder::new()
        .stack_size(32 * 1024 * 1024)
        .spawn(nested_extract_auto_extracts_all_branches_body)
        .expect("spawn nested extract test thread")
        .join()
        .expect("nested extract test thread");
}

fn nested_extract_auto_extracts_all_branches_body() {
    // A prompter that cancels every request: if any level prompts for a payload selection the
    // extraction fails, so a successful run proves nested descent never prompted.
    let app = test_app_with_prompt(Vec::new());

    let nonce = REPAIR_TEST_FILE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let dir =
        std::env::temp_dir().join(format!("rw-nested-branches-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("create nested fixture dir");

    let alpha = dir.join("alpha.nes");
    let beta = dir.join("beta.nes");
    std::fs::write(&alpha, b"alpha payload").expect("alpha fixture");
    std::fs::write(&beta, b"beta payload").expect("beta fixture");

    // inner.zip exposes two ambiguous payload branches; previously this prompted while descending.
    let inner_zip = dir.join("inner.zip");
    compress_zip_fixture(&app, &[alpha, beta], &inner_zip);

    // outer.zip wraps the nested container so the descent reaches inner.zip's ambiguous branches.
    let outer_zip = dir.join("outer.zip");
    compress_zip_fixture(&app, &[inner_zip], &outer_zip);

    let out_dir = dir.join("extracted");
    let outcome = app.run(Commands::Extract(ExtractCommand {
        input: outer_zip,
        select: Vec::new(),
        filter: Vec::new(),
        output: out_dir.clone(),
        split_bin: false,
        parent: None,
        no_ignore: false,
        no_nested_extract: false,
        force: false,
        checksum: Vec::new(),
        checksum_rom: Vec::new(),
        probe: false,
        file_names: Default::default(),
        clean_names: false,
        threading: ThreadArgs {
            threads: ThreadBudget::Fixed(1),
        },
    }));

    assert_eq!(
        outcome.exit_code, 0,
        "nested extraction must auto-extract every branch instead of prompting"
    );

    let alpha_out = find_emitted_file(&out_dir, "alpha.nes");
    let beta_out = find_emitted_file(&out_dir, "beta.nes");
    assert_eq!(
        std::fs::read(&alpha_out).expect("alpha output"),
        b"alpha payload"
    );
    assert_eq!(
        std::fs::read(&beta_out).expect("beta output"),
        b"beta payload"
    );

    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn emitted_rom_extensions_cover_3ds_family_inputs() {
    for extension in [".3ds", ".3dsx", ".app", ".cci", ".cia", ".cxi"] {
        assert!(
            super::output_details::EMITTED_ROM_EXTENSIONS.contains(&extension),
            "missing {extension}"
        );
    }
}

#[test]
fn empty_changed_file_scan_preserves_handler_emitted_details() {
    let details = json!({
        "emitted_files": [
            {
                "checksums": { "sha1": "0123456789abcdef0123456789abcdef01234567" },
                "file_name": "Crash-QOL.bps",
                "path": "/work/Crash-QOL.bps",
                "size_bytes": 406
            }
        ]
    });

    assert_eq!(
        CliApp::emitted_file_detail_paths(Some(&details)),
        vec![PathBuf::from("/work/Crash-QOL.bps")]
    );

    let emitted = CliApp::build_or_existing_emitted_file_detail_values(Some(&details), &[], None);
    assert_eq!(emitted.len(), 1);
    assert_eq!(emitted[0]["file_name"], "Crash-QOL.bps");
    assert_eq!(emitted[0]["size_bytes"], 406);
    assert_eq!(
        emitted[0]["checksums"]["sha1"],
        "0123456789abcdef0123456789abcdef01234567"
    );
}

#[test]
fn nested_probe_skips_known_leaf_outputs_only_when_kind_filtered() {
    let no_filter = ArchiveEntryKindFilter::new(false, false);
    let rom_filter = ArchiveEntryKindFilter::new(true, false);

    assert!(CliApp::should_probe_nested_candidate(
        Path::new("disc.iso"),
        no_filter
    ));
    assert!(!CliApp::should_probe_nested_candidate(
        Path::new("disc.iso"),
        rom_filter
    ));
    assert!(!CliApp::should_probe_nested_candidate(
        Path::new("track.bin"),
        rom_filter
    ));
    assert!(CliApp::should_probe_nested_candidate(
        Path::new("inner.zip"),
        rom_filter
    ));
    assert!(CliApp::should_probe_nested_candidate(
        Path::new("inner.rvz"),
        rom_filter
    ));
    assert!(CliApp::should_probe_nested_candidate(
        Path::new("payload.unknown"),
        rom_filter
    ));
}

#[test]
fn patch_apply_archive_entry_name_preserves_source_extension() {
    assert_eq!(
        CliApp::patch_apply_archive_entry_file_name(Path::new("patched"), Path::new("source.gba")),
        std::ffi::OsString::from("patched.gba")
    );
    assert_eq!(
        CliApp::patch_apply_archive_entry_file_name(
            Path::new("patched.gba.7z"),
            Path::new("source.gba")
        ),
        std::ffi::OsString::from("patched.gba")
    );
    assert_eq!(
        CliApp::patch_apply_archive_entry_file_name(
            Path::new("patched.7z"),
            Path::new("source.gba")
        ),
        std::ffi::OsString::from("patched.gba")
    );
}

#[test]
fn patch_apply_output_mode_uses_leaf_extension_only_for_raw_output() {
    let app = noninteractive_app();
    let raw = app
        .resolve_patch_apply_compression_options(
            false,
            None,
            Vec::new(),
            None,
            Path::new("patched.sfc"),
            Path::new("game.sfc"),
        )
        .expect("matching ROM extension selects raw output");
    assert!(!raw.enabled);

    let container = app
        .resolve_patch_apply_compression_options(
            false,
            None,
            Vec::new(),
            None,
            Path::new("patched.zip"),
            Path::new("game.sfc"),
        )
        .expect("registered container extension selects compression");
    assert!(container.enabled);

    let unknown = app
        .resolve_patch_apply_compression_options(
            false,
            None,
            Vec::new(),
            None,
            Path::new("patched.unknown"),
            Path::new("game.sfc"),
        )
        .expect_err("unknown extension must fail closed");
    assert!(
        unknown
            .to_string()
            .contains("neither a registered container")
    );

    let ambiguous = app
        .resolve_patch_apply_compression_options(
            false,
            None,
            Vec::new(),
            None,
            Path::new("patched.bin"),
            Path::new("game.bin"),
        )
        .expect_err("ambiguous extension must fail closed");
    assert!(
        ambiguous
            .to_string()
            .contains("ambiguous between a raw ROM and a disc image")
    );
}

#[test]
fn patch_apply_explicit_level_forces_container_resolution() {
    let app = noninteractive_app();
    let options = app
        .resolve_patch_apply_compression_options(
            false,
            None,
            Vec::new(),
            Some(CompressionLevelProfile::High),
            Path::new("patched.zip"),
            Path::new("game.sfc"),
        )
        .expect("explicit level parses");
    assert!(options.enabled);
    let error = app
        .resolve_patch_apply_compression_options(
            false,
            None,
            Vec::new(),
            Some(CompressionLevelProfile::High),
            Path::new("patched.sfc"),
            Path::new("game.sfc"),
        )
        .expect_err("explicit level must not silently select raw output");
    assert!(error.to_string().contains("not a supported format"));
}

#[test]
fn patch_apply_rejects_invalid_codec_before_compression() {
    let app = noninteractive_app();
    let error = app
        .resolve_patch_apply_compression_options(
            false,
            Some("zip".to_string()),
            vec!["not-a-codec".to_string()],
            None,
            Path::new("patched.zip"),
            Path::new("game.sfc"),
        )
        .expect_err("invalid codec must fail during planning");
    assert!(error.to_string().contains("unsupported zip codec"));
}

#[test]
fn patch_apply_rejects_invalid_chd_codec_order_before_compression() {
    let app = noninteractive_app();
    let error = app
        .resolve_patch_apply_compression_options(
            false,
            Some("chd".to_string()),
            vec!["zstd,avhuff".to_string()],
            None,
            Path::new("patched.chd"),
            Path::new("game.bin"),
        )
        .expect_err("invalid CHD codec order must fail during planning");
    assert!(
        error
            .to_string()
            .contains("avhuff` must be the first codec")
    );
}

#[test]
fn patch_apply_inferred_publish_uses_create_new_collision_safety() {
    let nonce = REPAIR_TEST_FILE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let directory =
        std::env::temp_dir().join(format!("rw-output-publish-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&directory).expect("create output fixture directory");
    let source = directory.join("staged.bin");
    let input = directory.join("game.sfc");
    let existing = directory.join("game-patched.sfc");
    std::fs::write(&source, b"patched bytes").expect("write staged output");
    std::fs::write(&existing, b"keep this file").expect("write collision fixture");
    let mut destination = existing.clone();

    CliApp::publish_inferred_patch_apply_output(&source, &mut destination, &input)
        .expect("publish collision-safe output");
    assert_eq!(destination, directory.join("game-patched-1.sfc"));
    assert_eq!(
        std::fs::read(&existing).expect("existing output"),
        b"keep this file"
    );
    assert_eq!(
        std::fs::read(destination).expect("published output"),
        b"patched bytes"
    );

    std::fs::remove_dir_all(directory).expect("remove output fixture directory");
}

#[test]
fn patch_apply_inferred_publish_falls_back_when_hard_links_are_unsupported() {
    let nonce = REPAIR_TEST_FILE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let directory = std::env::temp_dir().join(format!(
        "rw-output-publish-fallback-{}-{nonce}",
        std::process::id()
    ));
    let staged = directory.join("staged.bin");
    let destination = directory.join("output.bin");
    std::fs::create_dir_all(&directory).expect("create output fixture directory");
    std::fs::write(&staged, b"complete").expect("write staged output");

    CliApp::install_staged_no_overwrite_with(&staged, &destination, |_, _| {
        Err(std::io::Error::new(
            std::io::ErrorKind::Unsupported,
            "hard links unsupported",
        ))
    })
    .expect("copy fallback");

    assert_eq!(
        std::fs::read(&destination).expect("read fallback output"),
        b"complete"
    );
    std::fs::remove_dir_all(directory).expect("remove output fixture directory");
}

#[test]
fn patch_apply_inferred_publish_cleans_failed_private_stage() {
    let nonce = REPAIR_TEST_FILE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let directory = std::env::temp_dir().join(format!(
        "rw-output-publish-failure-{}-{nonce}",
        std::process::id()
    ));
    std::fs::create_dir_all(&directory).expect("create output fixture directory");
    let source = directory.join("source.sfc");
    let occupied = directory.join("game-patched.sfc");
    std::fs::write(&source, b"patched bytes").expect("write staged source fixture");
    std::fs::create_dir(&occupied).expect("create occupied destination fixture");
    let mut destination = occupied.clone();

    // Fail after staging; an absent parent also prevents a collision retry from succeeding.
    let error = CliApp::publish_inferred_patch_apply_output(
        &source,
        &mut destination,
        &directory.join("missing-parent").join("game.sfc"),
    )
    .expect_err("occupied destination must fail to publish");
    assert!(
        matches!(
            &error,
            RomWeaverError::IoPath { op: rom_weaver_core::IoOp::Create, path, .. }
                if path == &destination
        ),
        "{error:?}"
    );
    assert!(occupied.is_dir());
    assert_eq!(
        std::fs::read(&source).expect("read staged source fixture"),
        b"patched bytes"
    );
    assert_eq!(
        std::fs::read_dir(&directory)
            .expect("read output fixture directory")
            .count(),
        2,
        "failed publish must remove its private staging file"
    );

    std::fs::remove_dir_all(directory).expect("remove output fixture directory");
}

#[test]
fn patch_apply_default_output_path_avoids_existing_sibling() {
    let nonce = REPAIR_TEST_FILE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let directory = std::env::temp_dir().join(format!(
        "rw-output-inference-{}-{nonce}",
        std::process::id()
    ));
    std::fs::create_dir_all(&directory).expect("create output fixture directory");
    let input = directory.join("game.sfc");
    let existing = directory.join("game-patched.sfc");
    std::fs::write(&existing, b"sentinel").expect("write collision fixture");

    let inferred = CliApp::default_patch_apply_output_path(&input, &input)
        .expect("infer collision-safe sibling");
    assert_eq!(inferred, directory.join("game-patched-1.sfc"));

    std::fs::remove_dir_all(directory).expect("remove output fixture directory");
}

static REPAIR_TEST_FILE_COUNTER: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);

fn write_repair_test_file(name: &str, bytes: &[u8]) -> PathBuf {
    let nonce = REPAIR_TEST_FILE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let path =
        std::env::temp_dir().join(format!("rw-repair-{}-{nonce}-{name}", std::process::id()));
    std::fs::write(&path, bytes).expect("write repair fixture");
    path
}

fn n64_byte_swapped(bytes: &[u8]) -> Vec<u8> {
    let mut swapped = bytes.to_vec();
    for word in swapped.chunks_exact_mut(4) {
        word.swap(0, 1);
        word.swap(2, 3);
    }
    swapped
}

fn n64_little_endian(bytes: &[u8]) -> Vec<u8> {
    let mut little_endian = bytes.to_vec();
    for word in little_endian.chunks_exact_mut(4) {
        word.reverse();
    }
    little_endian
}

#[test]
fn header_repair_normalizes_v64_input_to_z64() {
    let z64: [u8; 16] = [
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let v64 = n64_byte_swapped(&z64);

    let v64_path = write_repair_test_file("input.v64", &v64);
    let normalized_path = write_repair_test_file("normalized.z64", &[]);

    let detected = CliApp::normalize_n64_to_big_endian_to_temp(&v64_path, &normalized_path)
        .expect("normalize N64 byte order");

    assert_eq!(detected, Some(N64ByteOrder::ByteSwapped));
    assert_eq!(
        std::fs::read(&normalized_path).expect("read normalized output"),
        z64.to_vec()
    );

    let _ = std::fs::remove_file(v64_path);
    let _ = std::fs::remove_file(normalized_path);
}

#[test]
fn header_repair_normalizes_n64_input_to_z64() {
    let z64: [u8; 16] = [
        0x80, 0x37, 0x12, 0x40, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b,
    ];
    let n64 = n64_little_endian(&z64);

    let n64_path = write_repair_test_file("input.n64", &n64);
    let normalized_path = write_repair_test_file("normalized.z64", &[]);

    let detected = CliApp::normalize_n64_to_big_endian_to_temp(&n64_path, &normalized_path)
        .expect("normalize N64 byte order");

    assert_eq!(detected, Some(N64ByteOrder::LittleEndian));
    assert_eq!(
        std::fs::read(&normalized_path).expect("read normalized output"),
        z64.to_vec()
    );

    let _ = std::fs::remove_file(n64_path);
    let _ = std::fs::remove_file(normalized_path);
}

#[test]
fn header_repair_leaves_z64_input_in_place() {
    let z64: [u8; 8] = [0x80, 0x37, 0x12, 0x40, 0xde, 0xad, 0xbe, 0xef];

    let z64_path = write_repair_test_file("input.z64", &z64);
    let normalized_path = write_repair_test_file("normalized.z64", &[]);

    let detected = CliApp::normalize_n64_to_big_endian_to_temp(&z64_path, &normalized_path)
        .expect("normalize N64 byte order");

    assert_eq!(detected, None);
    assert_eq!(
        std::fs::read(&z64_path).expect("read z64 input"),
        z64.to_vec()
    );
    assert_eq!(
        std::fs::read(&normalized_path).expect("read untouched temp output"),
        Vec::<u8>::new()
    );

    let _ = std::fs::remove_file(z64_path);
    let _ = std::fs::remove_file(normalized_path);
}

#[test]
fn header_repair_finalize_restores_original_n64_order() {
    let z64: [u8; 16] = [
        0x80, 0x37, 0x12, 0x40, 0xde, 0xad, 0xbe, 0xef, 0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc,
        0xfe,
    ];
    let expected_v64 = n64_byte_swapped(&z64);

    let staged_path = write_repair_test_file("staged.z64", &z64);
    let output_path = write_repair_test_file("output.v64", &[]);

    CliApp::finalize_patch_apply_output(
        &staged_path,
        &output_path,
        false,
        None,
        false,
        false,
        crate::header_detection_and_finalize::PatchApplyFinalizeOptions {
            repair_hint_path: None,
            restore_n64_order: Some(N64ByteOrderTransform {
                from: N64ByteOrder::BigEndian,
                to: N64ByteOrder::ByteSwapped,
            }),
        },
    )
    .expect("restore N64 byte order");

    assert_eq!(
        std::fs::read(&output_path).expect("read restored output"),
        expected_v64
    );

    let _ = std::fs::remove_file(staged_path);
    let _ = std::fs::remove_file(output_path);
}

// Golden cases shared with the TypeScript conformance test
// (`sidecar-patch-resolution.browser.test.js`) so the native matcher and the browser's
// Ingest sidecar preflight can never drift on the RetroArch `<rom-stem>.<patch-ext>` convention.
#[test]
fn libretro_sidecar_matches_basename_stem_and_order() {
    let rom = "weave/game.bin";
    let cases: [(&str, Option<u32>); 7] = [
        ("weave/game.ips", Some(0)),         // stem match, no order suffix
        ("weave/game.bin.ips1", Some(1)),    // full-name match + order 1
        ("weave/game [Hack].ips2", Some(2)), // bracket label stripped, order 2
        ("weave/game.bspatch3", Some(3)),    // different patch ext, order 3
        ("elsewhere/game.ips", None),        // wrong directory
        ("weave/other.ips", None),           // wrong basename
        ("weave/game.txt", None),            // not a patch extension
    ];
    for (patch, expected) in cases {
        assert_eq!(
            CliApp::entry_matches_libretro_sidecar(rom, patch),
            expected,
            "sidecar match for `{patch}`"
        );
    }
}

// --------------------------------------------------------------------------------------------
// patch-validate helper coverage. `parse_patch_apply_checksum_values`,
// `validate_patch_input_size`, and `validate_patch_apply_expected_checksums`
// back the weave check-token parser (`weave_entry_checks` -> `--output-check` and the per-patch
// check flags) and have no other in-source tests. (`checksum_hex_len` is covered in
// rom-weaver-checksum; the assertions below are a CLI-side smoke check.) Each error case asserts the matched
// `RomWeaverError` variant plus the guard message so the intended branch is the one hit.
// --------------------------------------------------------------------------------------------

#[test]
fn parse_patch_apply_checksum_values_accepts_and_normalizes_valid_pairs() {
    let values = CliApp::parse_patch_apply_checksum_values(
        &[
            "CRC32=0xDEADBEEF".to_string(),
            "  md5 = D41D8CD98F00B204E9800998ECF8427E ".to_string(),
        ],
        "--output-check",
    )
    .expect("valid checksum pairs should parse");

    // Algorithm is lowercased, a `0x` prefix is stripped, the hex value is lowercased, and
    // surrounding whitespace is trimmed.
    assert_eq!(values.get("crc32").map(String::as_str), Some("deadbeef"));
    assert_eq!(
        values.get("md5").map(String::as_str),
        Some("d41d8cd98f00b204e9800998ecf8427e")
    );
}

#[test]
fn parse_patch_apply_checksum_values_deduplicates_matching_repeats() {
    let values = CliApp::parse_patch_apply_checksum_values(
        &["crc32=deadbeef".to_string(), "CRC32=DEADBEEF".to_string()],
        "--output-check",
    )
    .expect("identical repeats should dedupe");
    assert_eq!(values.len(), 1);
    assert_eq!(values.get("crc32").map(String::as_str), Some("deadbeef"));
}

#[test]
fn parse_patch_apply_checksum_values_rejects_malformed_inputs() {
    // (input, message fragment) pairs, each landing on a distinct guard.
    let cases = [
        (vec!["   ".to_string()], "cannot be empty"),
        (vec!["crc32deadbeef".to_string()], "expected ALGO=HEX"),
        (vec!["=deadbeef".to_string()], "algorithm is missing before"),
        (
            vec!["sha9=deadbeef".to_string()],
            "unsupported checksum algorithm",
        ),
        (vec!["crc32=".to_string()], "value is missing after"),
        (vec!["crc32=xyz12345".to_string()], "must be hexadecimal"),
        (vec!["crc32=dead".to_string()], "expects 8 hex characters"),
        (
            vec!["crc32=deadbeef".to_string(), "crc32=feedface".to_string()],
            "conflicting values",
        ),
    ];
    for (input, fragment) in cases {
        let error = CliApp::parse_patch_apply_checksum_values(&input, "--output-check")
            .expect_err("malformed checksum value should fail");
        assert!(
            matches!(error, RomWeaverError::ValidationCode(ref coded)
                if coded.code() == rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS
                    && coded.message().is_some_and(|message| message.contains(fragment))),
            "input {input:?} expected `{fragment}`, got: {error:?}"
        );
    }
}

#[test]
fn checksum_hex_len_maps_supported_algorithms() {
    assert_eq!(checksum_hex_len("crc16"), Some(4));
    assert_eq!(checksum_hex_len("crc32"), Some(8));
    assert_eq!(checksum_hex_len("crc32c"), Some(8));
    assert_eq!(checksum_hex_len("adler32"), Some(8));
    assert_eq!(checksum_hex_len("md5"), Some(32));
    assert_eq!(checksum_hex_len("sha1"), Some(40));
    assert_eq!(checksum_hex_len("sha256"), Some(64));
    assert_eq!(checksum_hex_len("blake3"), Some(64));
    assert_eq!(checksum_hex_len("nope"), None);
}

#[test]
fn validate_patch_input_size_enforces_exact_and_minimum() {
    let path = write_repair_test_file("patch-validate-size.bin", &[0u8; 64]);

    // Exact-size match returns a descriptive label.
    let label = CliApp::validate_patch_size(&path, "input", Some(64), None)
        .expect("matching size should pass");
    assert!(label.contains("size=64"), "label: {label}");

    // Exact-size mismatch is rejected.
    let error = CliApp::validate_patch_size(&path, "input", Some(128), None)
        .expect_err("size mismatch should fail");
    assert!(
        matches!(error, RomWeaverError::ValidationCode(ref coded)
            if coded.code() == rom_weaver_core::ERROR_CODE_PATCH_SIZE_MISMATCH
                && coded.message().is_some_and(|message| message.contains("input size mismatch"))),
        "unexpected error: {error:?}"
    );

    // Below the minimum is rejected; at-or-above passes.
    let error = CliApp::validate_patch_size(&path, "input", None, Some(65))
        .expect_err("below minimum should fail");
    assert!(
        matches!(error, RomWeaverError::ValidationCode(ref coded)
            if coded.code() == rom_weaver_core::ERROR_CODE_PATCH_SIZE_MISMATCH
                && coded.message().is_some_and(|message| message.contains("below required minimum"))),
        "unexpected error: {error:?}"
    );
    let label = CliApp::validate_patch_size(&path, "input", None, Some(64))
        .expect("at minimum should pass");
    assert!(label.contains("min_size=64"), "label: {label}");

    let _ = std::fs::remove_file(path);
}

#[test]
fn validate_patch_apply_expected_checksums_uses_hints_for_match_and_mismatch() {
    use std::collections::BTreeMap;

    let app = test_app_with_prompt(Vec::new());
    let context = app.context(ThreadBudget::Fixed(1));
    // The hash hints stand in for cached input checksums, so the source bytes are never read by
    // the checksum engine for these algorithms. The file still must exist for the metadata path.
    let path = write_repair_test_file("patch-validate-checksum.bin", &[0xAB, 0xCD]);

    let mut expected = BTreeMap::new();
    expected.insert("crc32".to_string(), "deadbeef".to_string());
    let mut hints = BTreeMap::new();
    hints.insert("crc32".to_string(), "deadbeef".to_string());

    let label = CliApp::validate_patch_apply_expected_checksums(
        &path, &expected, &hints, "input", &context,
    )
    .expect("matching hint should pass");
    assert!(label.contains("crc32=deadbeef"), "label: {label}");

    // A hint that disagrees with the expected value trips the mismatch guard.
    let mut wrong_hints = BTreeMap::new();
    wrong_hints.insert("crc32".to_string(), "feedface".to_string());
    let error = CliApp::validate_patch_apply_expected_checksums(
        &path,
        &expected,
        &wrong_hints,
        "input",
        &context,
    )
    .expect_err("mismatching hint should fail");
    assert!(
        error.code() == Some(rom_weaver_core::ERROR_CODE_PATCH_CHECKSUM_MISMATCH)
            && error.to_string().contains("checksum mismatch for crc32"),
        "unexpected error: {error:?}"
    );

    // No expected checksums short-circuits to an empty label without touching the engine.
    let empty = BTreeMap::new();
    let label =
        CliApp::validate_patch_apply_expected_checksums(&path, &empty, &hints, "input", &context)
            .expect("no expected checksums should pass");
    assert!(label.is_empty(), "label should be empty, got: {label}");

    let _ = std::fs::remove_file(path);
}

fn weave_for_selection() -> RomWeaverWeave {
    crate::weave_parse::parse_weave_bytes(
        br#"{ "version": 1, "patches": [
            { "path": "main.ips",     "name": "Main hack" },
            { "path": "balance.ips",  "name": "Rebalance" },
            { "path": "extra.ips",    "name": "Extra maps", "optional": true },
            { "path": "debug.ips",    "name": "Debug menu", "optional": true }
        ] }"#,
    )
    .expect("selection weave parses")
}

fn noninteractive_app() -> CliApp {
    CliApp::new(
        Arc::new(NoopProgressSink),
        Arc::new(TestPrompter { selected: vec![] }),
        false,
        false,
        false,
    )
}

#[test]
fn weave_selection_defaults_to_required_and_default() {
    let app = noninteractive_app();
    let selected = app
        .select_weave_patches(&weave_for_selection(), &[], &[])
        .expect("selection succeeds");
    assert_eq!(selected, vec![0, 1]);
}

#[test]
fn weave_selection_with_includes_optional_and_disabled() {
    let app = noninteractive_app();
    let selected = app
        .select_weave_patches(
            &weave_for_selection(),
            &["extra*".to_string(), "debug.ips".to_string()],
            &[],
        )
        .expect("selection succeeds");
    assert_eq!(selected, vec![0, 1, 2, 3]);
}

#[test]
fn weave_selection_without_excludes_default() {
    let app = noninteractive_app();
    let selected = app
        .select_weave_patches(&weave_for_selection(), &[], &["Rebalance".to_string()])
        .expect("selection succeeds");
    assert_eq!(selected, vec![0]);
}

#[test]
fn weave_selection_without_can_disable_any_patch() {
    let app = noninteractive_app();
    let selected = app
        .select_weave_patches(&weave_for_selection(), &[], &["main*".to_string()])
        .expect("every patch is toggleable");
    assert_eq!(selected, vec![1]);
}

#[test]
fn weave_selection_interactive_prompt_picks_subset() {
    // Every entry is offered. Picking position 1 selects only `balance`.
    let app = test_app_with_prompt(vec![1]);
    let selected = app
        .select_weave_patches(&weave_for_selection(), &[], &[])
        .expect("selection succeeds");
    assert_eq!(
        selected,
        vec![1],
        "interactive selection controls every patch"
    );
}

#[test]
fn weave_selection_interactive_cancel_keeps_defaults() {
    // Cancel (or an empty pick - the protocol folds both into Cancelled) must
    // fall back to the boolean defaults rather than aborting the run.
    let app = test_app_with_prompt(vec![]);
    let selected = app
        .select_weave_patches(&weave_for_selection(), &[], &[])
        .expect("cancel does not abort");
    assert_eq!(selected, vec![0, 1]);
}

#[test]
fn weave_selection_flags_suppress_prompt() {
    // An interactive session with --with flags must not prompt; the scripted
    // prompter would pick position 0 (balance) if consulted.
    let app = test_app_with_prompt(vec![0]);
    let selected = app
        .select_weave_patches(&weave_for_selection(), &["extra*".to_string()], &[])
        .expect("selection succeeds");
    assert_eq!(selected, vec![0, 1, 2]);
}

#[test]
fn legacy_bundle_command_tag_and_fields_keep_serialized_contract() {
    let command: Commands = serde_json::from_value(serde_json::json!({
        "type": "bundle", "args": {"type": "create", "args": {
            "output": "rom-weaver-weave.json", "bundle": "release.zip",
            "bundle_rom": "game.bin", "no_bundle_rom": true
        }}
    }))
    .expect("legacy command");
    let value = serde_json::to_value(command).expect("canonical command");
    assert_eq!(value["type"], "bundle");
    let args = &value["args"]["args"];
    assert_eq!(args["bundle"], "release.zip");
    assert_eq!(args["bundle_rom"], "game.bin");
    assert_eq!(args["no_bundle_rom"], true);
    assert!(args.get("weave").is_none());
    let apply: super::PatchApplyCommand = serde_json::from_value(serde_json::json!({
        "input": "game.bin", "bundle": "rom-weaver-bundle.json"
    }))
    .expect("legacy apply field");
    let value = serde_json::to_value(apply).expect("canonical apply");
    assert_eq!(value["bundle"], "rom-weaver-bundle.json");
    assert!(value.get("weave").is_none());
}

#[test]
fn old_bundle_source_and_typed_result_contracts_remain_usable() {
    let recipe: super::RomWeaverBundle = serde_json::from_value(serde_json::json!({
        "version": 1, "patches": [{ "path": "a.ips" }]
    }))
    .expect("recipe");
    let command = super::BundleCreateCommand {
        bundle: Some(PathBuf::from("release.zip")),
        bundle_rom: Some(PathBuf::from("game.bin")),
        no_bundle_rom: false,
        ..serde_json::from_value(serde_json::json!({"output": "recipe.json"})).expect("create")
    };
    let command = super::Commands::Bundle(super::BundleCommands::Create(Box::new(command)));
    assert!(matches!(
        command,
        super::Commands::Bundle(super::BundleCommands::Create(_))
    ));
    let serialized = serde_json::to_value(command).expect("command");
    assert_eq!(serialized["type"], "bundle");
    assert_eq!(serialized["args"]["args"]["bundle"], "release.zip");
    let result = super::BundleCreateResult {
        bundle_path: "recipe.json".to_string(),
        archive_path: None,
        bundle: recipe.clone(),
        warnings: Vec::new(),
    };
    let mut serialized = serde_json::to_value(result).expect("result");
    serialized["weave"] = serialized["bundle"].clone();
    serialized["weave_path"] = serialized["bundle_path"].clone();
    let restored: super::BundleCreateResult =
        serde_json::from_value(serialized).expect("old typed reader");
    assert_eq!(restored.bundle, recipe);
    assert_eq!(restored.bundle_path, "recipe.json");
    let schema: serde_json::Value =
        serde_json::from_str(super::BUNDLE_JSON_SCHEMA).expect("schema");
    assert_eq!(schema["$id"], super::BUNDLE_JSON_SCHEMA_URL);
    assert_ne!(super::BUNDLE_JSON_SCHEMA_URL, super::WEAVE_JSON_SCHEMA_URL);
}

#[test]
fn extract_payload_selection_ignores_directory_entries_without_prompting() {
    let app = test_app_with_prompt(vec![0]);
    let context = app.context(ThreadBudget::Fixed(1));
    let handler = TestListHandler {
        entries: vec![
            ContainerListEntry {
                path: "Game/".to_string(),
                size: None,
            },
            ContainerListEntry {
                path: "Game/Game.sfc".to_string(),
                size: Some(100),
            },
        ],
    };
    let selected = app
        .resolve_extract_payload_selections(
            &handler,
            Path::new("folder.zip"),
            SelectionResolutionOptions {
                kind_filter: ArchiveEntryKindFilter::new(true, false),
                split_bin: false,
                ignore_common_files: true,
                source_label: "extract input",
            },
            &context,
        )
        .unwrap();
    assert!(
        selected.is_empty(),
        "unexpected prompt selection: {selected:?}"
    );
}

/// Writes one fixture per ROM name; a `.zip` name becomes an archive holding a single `inner.nes`.
fn write_signature_sidecar_roms(app: &CliApp, dir: &Path, rom_names: &[&str]) -> Vec<PathBuf> {
    rom_names
        .iter()
        .map(|name| {
            let path = dir.join(name);
            if name.ends_with(".zip") {
                let inner = dir.join("inner.nes");
                std::fs::write(&inner, b"nested ROM payload").unwrap();
                compress_zip_fixture(app, &[inner], &path);
                return path;
            }
            let bytes: &[u8] = if name.ends_with(".cue") {
                b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n"
            } else if *name == "raw" {
                b"PAT weak signature raw ROM payload"
            } else {
                b"raw ROM payload"
            };
            std::fs::write(&path, bytes).unwrap();
            path
        })
        .collect()
}

/// File names (relative to `dir`, `/`-separated) of every file under `dir`; empty when it is absent.
fn output_file_names(dir: &Path) -> Vec<String> {
    fn walk(root: &Path, dir: &Path, names: &mut Vec<String>) {
        let Ok(read_dir) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in read_dir.flatten() {
            let path = entry.path();
            if path.is_dir() {
                walk(root, &path, names);
            } else {
                names.push(
                    path.strip_prefix(root)
                        .unwrap()
                        .to_string_lossy()
                        .replace('\\', "/"),
                );
            }
        }
    }
    let mut names = Vec::new();
    walk(dir, dir, &mut names);
    names
}

/// Delegates to a real handler but, like handlers without prefix reads, never exposes entry
/// prefixes, so unnamed entries can only be classified after they are extracted.
struct NoPrefixHandler(Arc<dyn ContainerHandler>);

impl ContainerHandlerOperations for NoPrefixHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.0.descriptor()
    }

    fn probe(&self, source: &Path) -> rom_weaver_core::ProbeConfidence {
        self.0.probe(source)
    }

    fn probe_details(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.0.probe_details(request, context)
    }

    fn list_entries(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<String>> {
        self.0.list_entries(request, context)
    }

    fn list_entry_records(
        &self,
        request: &ContainerProbeRequest,
        context: &OperationContext,
    ) -> Result<Vec<ContainerListEntry>> {
        self.0.list_entry_records(request, context)
    }

    fn extract(
        &self,
        request: &ContainerExtractRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.0.extract(request, context)
    }

    fn create(
        &self,
        request: &ContainerCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.0.create(request, context)
    }
}

impl ContainerHandler for NoPrefixHandler {
    fn capabilities(&self) -> ContainerCapabilities {
        self.0.capabilities()
    }
}

/// Output files a chosen prompt entry may leave behind. A disc keeps both tracks; a selected nested
/// archive stays beside the ROM it yielded (`extra.zip`, `extra/inner.nes`).
fn selected_output_files(entry: &str) -> Vec<String> {
    if entry == "game.cue" {
        return vec!["game.cue".to_string(), "game.bin".to_string()];
    }
    match entry.strip_suffix(".zip") {
        Some(stem) => vec![entry.to_string(), format!("{stem}/inner.nes")],
        None => vec![entry.to_string()],
    }
}

/// The prompt MUST precede any extraction: nothing may sit in the output tree while it is open.
/// Without prefix reads the leaves are extracted to be classified, which proves a run took the
/// extract-then-delete path.
///
/// A named patch beside the unnamed entries is extracted by its own pass before the prompt, which
/// is pinned to the named patch so the unnamed entries wait for the choice like any other run.
fn assert_prompt_extraction_order(
    files_at_prompt: &[Vec<String>],
    prefix_reads: bool,
    named_patch: bool,
) {
    for files in files_at_prompt {
        if named_patch {
            assert!(
                files.iter().any(|name| name == "hack.ips"),
                "the named patch pass must run first: {files:?}"
            );
            assert!(
                !prefix_reads || files.len() == 1,
                "only the named patch may be extracted before the prompt: {files:?}"
            );
        } else if prefix_reads {
            assert!(files.is_empty(), "extracted before the prompt: {files:?}");
        } else {
            assert!(!files.is_empty(), "fallback did not extract first");
        }
    }
}

fn assert_rom_prompt_names(calls: &[Vec<String>], logical: &[&str]) {
    if logical.len() <= 1 {
        assert!(calls.is_empty(), "unexpected ROM prompt: {calls:?}");
        return;
    }
    assert_eq!(calls.len(), 1, "ROMs must still prompt");
    assert_eq!(calls[0], logical, "prompt names must be archive-relative");
    assert!(
        calls[0].iter().all(|name| !name.ends_with("patch")),
        "{calls:?}"
    );
}

/// Every expected patch file is reported, valid, and byte-identical to what the archive held.
fn assert_sidecar_patches(ingest: &serde_json::Value, patch_files: &[&str], patch_bytes: &[u8]) {
    let patches = ingest["patches"].as_array().unwrap();
    assert_eq!(patches.len(), patch_files.len(), "{patches:?}");
    let mut patch_names: Vec<_> = patches
        .iter()
        .map(|patch| patch["file_name"].as_str().unwrap())
        .collect();
    patch_names.sort_unstable();
    let mut expected_patches = patch_files.to_vec();
    expected_patches.sort_unstable();
    assert_eq!(patch_names, expected_patches);
    for patch in patches {
        assert_eq!(patch["is_valid_patch"], true);
        assert_eq!(
            std::fs::read(patch["leaf_path"].as_str().unwrap()).unwrap(),
            patch_bytes
        );
    }
}

fn check_ingest_interactive_signature_sidecar(
    rom_names: &[&str],
    selected: Option<usize>,
    output_mode: &str,
) {
    check_ingest_interactive_signature_sidecar_with(rom_names, selected, output_mode, true);
}

fn check_ingest_interactive_signature_sidecar_with(
    rom_names: &[&str],
    selected: Option<usize>,
    output_mode: &str,
    prefix_reads: bool,
) {
    check_ingest_interactive_sidecar_archive(rom_names, selected, output_mode, prefix_reads, false);
}

/// Adds a named `hack.ips` beside the unnamed signature patch, so the named-patch pass runs.
fn check_ingest_interactive_named_patch(
    rom_names: &[&str],
    selected: Option<usize>,
    prefix_reads: bool,
) {
    check_ingest_interactive_sidecar_archive(rom_names, selected, "absolute", prefix_reads, true);
}

fn check_ingest_interactive_sidecar_archive(
    rom_names: &[&str],
    selected: Option<usize>,
    output_mode: &str,
    prefix_reads: bool,
    named_patch: bool,
) {
    struct JsonLines(Mutex<String>);
    impl rom_weaver_core::ProgressSink for JsonLines {
        fn emit(&self, event: rom_weaver_core::ProgressEvent) {
            let mut lines = self.0.lock().unwrap();
            lines.push_str(&serde_json::to_string(&event).unwrap());
            lines.push('\n');
        }
    }
    struct Prompt {
        selected: Option<usize>,
        calls: Mutex<Vec<Vec<String>>>,
        output: Mutex<PathBuf>,
        files_at_prompt: Mutex<Vec<Vec<String>>>,
    }
    impl SelectionPrompter for Prompt {
        fn select(&self, _heading: &str, candidates: &[PromptCandidate]) -> Selection {
            self.files_at_prompt
                .lock()
                .unwrap()
                .push(output_file_names(&self.output.lock().unwrap()));
            self.calls.lock().unwrap().push(
                candidates
                    .iter()
                    .map(|candidate| candidate.value.clone())
                    .collect(),
            );
            self.selected
                .map(Selection::Selected)
                .unwrap_or(Selection::Cancelled)
        }
        fn select_many(&self, _heading: &str, _candidates: &[PromptCandidate]) -> SelectionList {
            panic!("ROM selection must be single-select");
        }
        fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
            false
        }
    }
    let cwd = std::env::current_dir().unwrap();
    let temp = assert_fs::TempDir::new().unwrap();
    let events = Arc::new(JsonLines(Mutex::new(String::new())));
    let prompt = Arc::new(Prompt {
        selected,
        calls: Mutex::new(Vec::new()),
        output: Mutex::new(PathBuf::new()),
        files_at_prompt: Mutex::new(Vec::new()),
    });
    let app = CliApp::new(events.clone(), prompt.clone(), true, true, false);
    let mut members = write_signature_sidecar_roms(&app, temp.path(), rom_names);
    let patch = temp.path().join("patch");
    let patch_bytes = b"PATCH\x00\x00\x00\x00\x01\x01EOF";
    std::fs::write(&patch, patch_bytes).unwrap();
    members.push(patch);
    if named_patch {
        let named = temp.path().join("hack.ips");
        std::fs::write(&named, patch_bytes).unwrap();
        members.push(named);
    }
    let archive = temp.path().join("mixed.zip");
    compress_zip_fixture(&app, &members, &archive);
    events.0.lock().unwrap().clear();
    let output = match output_mode {
        "relative" => {
            let root = cwd.ancestors().last().unwrap();
            let parents: PathBuf = cwd.ancestors().skip(1).map(|_| "..").collect();
            parents
                .join(temp.path().strip_prefix(root).unwrap())
                .join("out")
        }
        #[cfg(unix)]
        "symlink" => {
            let actual = temp.path().join("actual");
            std::fs::create_dir(&actual).unwrap();
            let link = temp.path().join("link");
            std::os::unix::fs::symlink(actual, &link).unwrap();
            link.join("out")
        }
        "absolute" => temp.path().join("out"),
        mode => panic!("unexpected output mode: {mode}"),
    };
    *prompt.output.lock().unwrap() = output.clone();
    let app = if prefix_reads {
        app
    } else {
        let mut app = CliApp::new(events.clone(), prompt.clone(), true, true, false);
        let zip = app.containers.find_by_name("zip").expect("zip handler");
        app.containers = ContainerRegistry::from_handlers(vec![Arc::new(NoPrefixHandler(zip))]);
        app
    };
    let outcome = app.run(Commands::Ingest(super::IngestCommand {
        input: archive,
        output: output.clone(),
        database: Vec::new(),
        select: Vec::new(),
        hack_links: None,
        sidecar_names: Vec::new(),
        sidecar_only: false,
        input_name: None,
        no_ignore: false,
        no_nested_extract: false,
        preserve_nested_formats: Vec::new(),
        split_bin: None,
        checksum: vec!["crc32".to_string()],
        force: false,
        threading: ThreadArgs {
            threads: ThreadBudget::Fixed(1),
        },
    }));
    let calls = prompt.calls.lock().unwrap();
    // A disc (`game.cue` + `game.bin`) is one logical ROM: one prompt entry that keeps both files.
    let has_disc = rom_names.contains(&"game.cue");
    let logical: Vec<&str> = rom_names
        .iter()
        .copied()
        .filter(|name| !(has_disc && *name == "game.bin"))
        .collect();
    assert_rom_prompt_names(&calls, &logical);
    let lines = events.0.lock().unwrap();
    let events: Vec<serde_json::Value> = lines
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_prompt_extraction_order(
        &prompt.files_at_prompt.lock().unwrap(),
        prefix_reads,
        named_patch,
    );
    // Files a patch may leave in the output tree: the unnamed one from the ROM pass (or the
    // fallback extraction) and the named one from its own pass.
    let patch_files: &[&str] = if named_patch {
        &["patch", "hack.ips"]
    } else {
        &["patch"]
    };
    if selected.is_none() && !calls.is_empty() {
        assert_ne!(outcome.exit_code, 0);
        assert!(events.last().unwrap()["details"].get("ingest").is_none());
        // Without prefix reads the ROMs were extracted to be classified; cancelling MUST NOT leave
        // them behind (the unnamed patch is not a ROM and stays).
        let left = output_file_names(&output);
        assert!(
            left.iter()
                .all(|name| name == "hack.ips" || (!prefix_reads && name == "patch")),
            "a cancelled prompt must leave no ROM extracted: {left:?}"
        );
        return;
    }
    assert_eq!(outcome.exit_code, 0, "{events:?}");
    let ingest = &events.last().unwrap()["details"]["ingest"];
    assert_eq!(ingest["kind"], "rom");
    let selected_disc = selected.is_some_and(|index| has_disc && logical[index] == "game.cue");
    let expected_assets = if calls.is_empty() {
        rom_names.len()
    } else if selected_disc {
        2
    } else {
        1
    };
    assert_eq!(ingest["assets"].as_array().unwrap().len(), expected_assets);
    if let Some(index) = selected {
        if !selected_disc {
            let expected_name = if logical[index].ends_with(".zip") {
                "inner.nes"
            } else {
                logical[index]
            };
            assert_eq!(ingest["assets"][0]["file_name"], expected_name);
        }
        if !calls.is_empty() {
            let allowed = selected_output_files(logical[index]);
            let extracted = output_file_names(&output);
            assert!(
                extracted
                    .iter()
                    .all(|name| patch_files.contains(&name.as_str()) || allowed.contains(name)),
                "unselected ROMs must not remain in the output tree: {extracted:?}"
            );
        }
    }
    let manifests: Vec<_> = events
        .iter()
        .filter(|event| event["stage"] == "patch-manifest")
        .collect();
    assert_eq!(manifests.len(), 1, "{events:?}");
    assert_eq!(
        manifests[0]["details"]["patch_manifest"]["patches"],
        ingest["patches"]
    );
    assert_sidecar_patches(ingest, patch_files, patch_bytes);
    eprintln!(
        "interactive JSONL: {} ROM assets, {} valid sidecars, {} prompts",
        expected_assets,
        patch_files.len(),
        calls.len()
    );
}

/// Containers that cannot read entry prefixes extract first and classify afterwards; the ROMs that
/// were extracted only to be classified MUST NOT survive the selection.
#[test]
fn ingest_interactive_without_prefix_reads_deletes_unselected_roms() {
    check_ingest_interactive_signature_sidecar_with(
        &["first.nes", "second.nes"],
        Some(1),
        "absolute",
        false,
    );
    #[cfg(unix)]
    check_ingest_interactive_signature_sidecar_with(
        &["first.nes", "second.nes", "third.nes"],
        Some(0),
        "symlink",
        false,
    );
    // A chosen disc keeps its sibling track; the unchosen ROM goes.
    check_ingest_interactive_signature_sidecar_with(
        &["game.cue", "game.bin", "other.nes"],
        Some(0),
        "absolute",
        false,
    );
    check_ingest_interactive_signature_sidecar_with(
        &["game.cue", "game.bin", "other.nes"],
        Some(1),
        "absolute",
        false,
    );
    check_ingest_interactive_signature_sidecar_with(
        &["first.nes", "second.nes"],
        None,
        "absolute",
        false,
    );
}

/// A named patch beside extension-less raw dumps: the named-patch pass extracts the unnamed entries
/// before the prompt, so the ones that are not chosen MUST be deleted again.
#[test]
fn ingest_interactive_named_patch_beside_unnamed_roms_keeps_only_the_selection() {
    for prefix_reads in [true, false] {
        check_ingest_interactive_named_patch(&["Game A", "Game B"], Some(0), prefix_reads);
        check_ingest_interactive_named_patch(&["Game A", "Game B"], Some(1), prefix_reads);
        check_ingest_interactive_named_patch(&["Game A", "Game B"], None, prefix_reads);
    }
}

/// A named ROM beside an unnamed one, with a named patch present.
#[test]
fn ingest_interactive_named_patch_beside_named_and_unnamed_rom() {
    for prefix_reads in [true, false] {
        check_ingest_interactive_named_patch(&["first.nes", "Game B"], Some(0), prefix_reads);
        check_ingest_interactive_named_patch(&["first.nes", "Game B"], Some(1), prefix_reads);
        check_ingest_interactive_named_patch(&["first.nes", "Game B"], None, prefix_reads);
    }
}

/// Pre-extraction classification covers discs too: the chosen disc extracts whole, nothing else.
#[test]
fn ingest_interactive_disc_choice_extracts_only_the_chosen_group() {
    check_ingest_interactive_signature_sidecar(
        &["game.cue", "game.bin", "other.nes"],
        Some(0),
        "absolute",
    );
    check_ingest_interactive_signature_sidecar(
        &["game.cue", "game.bin", "other.nes"],
        Some(1),
        "absolute",
    );
}

#[test]
fn ingest_interactive_signature_sidecar_does_not_prompt_for_one_rom() {
    check_ingest_interactive_signature_sidecar(&["game.bin"], None, "absolute");
}

#[test]
fn ingest_interactive_signature_sidecar_keeps_disc_together() {
    check_ingest_interactive_signature_sidecar(&["game.cue", "game.bin"], None, "absolute");
}

#[test]
fn ingest_interactive_signature_sidecar_survives_rom_choice_and_cancellation() {
    check_ingest_interactive_signature_sidecar(&["first.nes", "second.nes"], Some(1), "absolute");
    check_ingest_interactive_signature_sidecar(&["first.nes", "second.nes"], None, "absolute");
    check_ingest_interactive_signature_sidecar(&["game.bin", "raw"], Some(1), "absolute");
}

#[test]
fn ingest_interactive_relative_output_uses_archive_names() {
    check_ingest_interactive_signature_sidecar(&["first.nes", "second.nes"], Some(1), "relative");
}

#[cfg(unix)]
#[test]
fn ingest_interactive_symlink_output_uses_archive_names() {
    check_ingest_interactive_signature_sidecar(&["first.nes", "second.nes"], Some(1), "symlink");
}

fn check_ingest_interactive_nested_archive(extra: Option<&'static str>) {
    std::thread::Builder::new()
        .stack_size(32 * 1024 * 1024)
        .spawn(move || check_ingest_interactive_nested_archive_body(extra))
        .unwrap()
        .join()
        .unwrap();
}

fn check_ingest_interactive_nested_archive_body(extra: Option<&str>) {
    struct JsonLines(Mutex<Vec<serde_json::Value>>);
    impl rom_weaver_core::ProgressSink for JsonLines {
        fn emit(&self, event: rom_weaver_core::ProgressEvent) {
            self.0
                .lock()
                .unwrap()
                .push(serde_json::to_value(event).unwrap());
        }
    }
    struct Prompt {
        calls: Mutex<Vec<Vec<String>>>,
    }
    impl SelectionPrompter for Prompt {
        fn select(&self, _heading: &str, candidates: &[PromptCandidate]) -> Selection {
            self.calls.lock().unwrap().push(
                candidates
                    .iter()
                    .map(|candidate| candidate.label.clone())
                    .collect(),
            );
            Selection::Cancelled
        }
        fn select_many(&self, _heading: &str, _candidates: &[PromptCandidate]) -> SelectionList {
            panic!("an archive with nested containers must not prompt");
        }
        fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
            false
        }
    }
    let temp = assert_fs::TempDir::new().unwrap();
    let output = temp.path().join("out");
    let prompt = Arc::new(Prompt {
        calls: Mutex::new(Vec::new()),
    });
    let events = Arc::new(JsonLines(Mutex::new(Vec::new())));
    let app = CliApp::new(events.clone(), prompt.clone(), true, true, false);
    let roms = ["alpha.nes", "beta.nes"].map(|name| {
        let path = temp.path().join(name);
        std::fs::write(&path, b"raw ROM payload").unwrap();
        path
    });
    let inner = temp.path().join("inner.zip");
    compress_zip_fixture(&app, &roms, &inner);
    let mut members = vec![inner];
    if let Some(name) = extra {
        let path = temp.path().join(name);
        if name.ends_with(".zip") {
            compress_zip_fixture(&app, &roms, &path);
        } else {
            std::fs::write(&path, b"license text").unwrap();
        }
        members.push(path);
    }
    let archive = temp.path().join("outer.zip");
    compress_zip_fixture(&app, &members, &archive);
    let outcome = app.run(Commands::Ingest(super::IngestCommand {
        input: archive,
        output,
        database: Vec::new(),
        select: Vec::new(),
        hack_links: None,
        sidecar_names: Vec::new(),
        sidecar_only: false,
        input_name: None,
        no_ignore: false,
        no_nested_extract: false,
        preserve_nested_formats: Vec::new(),
        split_bin: None,
        checksum: vec!["crc32".to_string()],
        force: false,
        threading: ThreadArgs {
            threads: ThreadBudget::Fixed(1),
        },
    }));
    let calls = prompt.calls.lock().unwrap();
    assert!(
        calls.is_empty(),
        "nested descent must not prompt: {calls:?}"
    );
    let events = events.0.lock().unwrap();
    assert_eq!(outcome.exit_code, 0, "{events:?}");
    let ingest = &events.last().unwrap()["details"]["ingest"];
    // Nothing is dropped: both ROMs of every nested archive, and every other entry, are kept.
    let expected_assets = match extra {
        None => 2,
        Some("other.zip") => 4,
        Some(_) => 3,
    };
    assert_eq!(ingest["assets"].as_array().unwrap().len(), expected_assets);
    assert!(ingest["patches"].as_array().unwrap().is_empty());
}

#[test]
fn ingest_interactive_nested_roms_do_not_prompt() {
    check_ingest_interactive_nested_archive(None);
}

#[test]
fn ingest_interactive_known_archives_keep_every_nested_rom_without_prompting() {
    check_ingest_interactive_nested_archive(Some("other.zip"));
}

#[test]
fn ingest_interactive_unnamed_entry_beside_nested_archive_is_kept_without_prompting() {
    check_ingest_interactive_nested_archive(Some("extra"));
}

/// A stream wrapper holds one payload, not other archives: a zip of gzip-wrapped ROMs keeps the
/// keep-one prompt instead of taking the keep-everything route for nested archives.
#[test]
fn ingest_interactive_stream_wrapped_roms_keep_their_prompt() {
    std::thread::Builder::new()
        .stack_size(32 * 1024 * 1024)
        .spawn(check_ingest_interactive_stream_wrapped_roms)
        .unwrap()
        .join()
        .unwrap();
}

fn check_ingest_interactive_stream_wrapped_roms() {
    struct JsonLines(Mutex<Vec<serde_json::Value>>);
    impl rom_weaver_core::ProgressSink for JsonLines {
        fn emit(&self, event: rom_weaver_core::ProgressEvent) {
            self.0
                .lock()
                .unwrap()
                .push(serde_json::to_value(event).unwrap());
        }
    }
    struct Prompt(Mutex<usize>);
    impl SelectionPrompter for Prompt {
        fn select(&self, _heading: &str, _candidates: &[PromptCandidate]) -> Selection {
            *self.0.lock().unwrap() += 1;
            Selection::Selected(0)
        }
        fn select_many(&self, _heading: &str, _candidates: &[PromptCandidate]) -> SelectionList {
            panic!("ROM selection must be single-select");
        }
        fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
            false
        }
    }
    let temp = assert_fs::TempDir::new().unwrap();
    let prompt = Arc::new(Prompt(Mutex::new(0)));
    let events = Arc::new(JsonLines(Mutex::new(Vec::new())));
    let app = CliApp::new(events.clone(), prompt.clone(), true, true, false);
    let wrapped = ["alpha.nes", "beta.nes"].map(|name| {
        let gz = temp.path().join(format!("{name}.gz"));
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::new(6));
        std::io::Write::write_all(&mut encoder, b"raw ROM payload").unwrap();
        std::fs::write(&gz, encoder.finish().unwrap()).unwrap();
        gz
    });
    let archive = temp.path().join("outer.zip");
    compress_zip_fixture(&app, &wrapped, &archive);
    let outcome = app.run(Commands::Ingest(super::IngestCommand {
        input: archive,
        output: temp.path().join("out"),
        database: Vec::new(),
        select: Vec::new(),
        hack_links: None,
        sidecar_names: Vec::new(),
        sidecar_only: false,
        input_name: None,
        no_ignore: false,
        no_nested_extract: false,
        preserve_nested_formats: Vec::new(),
        split_bin: None,
        checksum: vec!["crc32".to_string()],
        force: false,
        threading: ThreadArgs {
            threads: ThreadBudget::Fixed(1),
        },
    }));
    let events = events.0.lock().unwrap();
    assert_eq!(outcome.exit_code, 0, "{events:?}");
    assert_eq!(
        *prompt.0.lock().unwrap(),
        1,
        "wrapped ROMs must still prompt"
    );
    let ingest = &events.last().unwrap()["details"]["ingest"];
    assert_eq!(ingest["assets"].as_array().unwrap().len(), 1, "{ingest}");
}

/// Runs an interactive ingest of `input`. Returns the names each prompt offered, the asset names, and
/// the output files. Every prompt takes the first entry.
fn ingest_with_prompts(
    input: &Path,
    output: &Path,
    no_ignore: bool,
    prefix_reads: bool,
) -> (Vec<Vec<String>>, Vec<String>, Vec<String>) {
    struct LastEvent(Mutex<serde_json::Value>);
    impl rom_weaver_core::ProgressSink for LastEvent {
        fn emit(&self, event: rom_weaver_core::ProgressEvent) {
            *self.0.lock().unwrap() = serde_json::to_value(event).unwrap();
        }
    }
    struct Prompt(Mutex<Vec<Vec<String>>>);
    impl SelectionPrompter for Prompt {
        fn select(&self, _heading: &str, candidates: &[PromptCandidate]) -> Selection {
            let names = candidates.iter().map(|entry| entry.value.clone());
            self.0.lock().unwrap().push(names.collect());
            Selection::Selected(0)
        }
        fn select_many(&self, _heading: &str, _candidates: &[PromptCandidate]) -> SelectionList {
            panic!("ROM selection must be single-select");
        }
        fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
            false
        }
    }
    let prompt = Arc::new(Prompt(Mutex::new(Vec::new())));
    let last = Arc::new(LastEvent(Mutex::new(serde_json::Value::Null)));
    let mut app = CliApp::new(last.clone(), prompt.clone(), true, true, false);
    if !prefix_reads {
        let zip = app.containers.find_by_name("zip").expect("zip handler");
        app.containers = ContainerRegistry::from_handlers(vec![Arc::new(NoPrefixHandler(zip))]);
    }
    let outcome = app.run(Commands::Ingest(super::IngestCommand {
        input: input.to_path_buf(),
        output: output.to_path_buf(),
        database: Vec::new(),
        select: Vec::new(),
        hack_links: None,
        sidecar_names: Vec::new(),
        sidecar_only: false,
        input_name: None,
        no_ignore,
        no_nested_extract: false,
        preserve_nested_formats: Vec::new(),
        split_bin: None,
        checksum: vec!["crc32".to_string()],
        force: false,
        threading: ThreadArgs {
            threads: ThreadBudget::Fixed(1),
        },
    }));
    let event = last.0.lock().unwrap();
    assert_eq!(outcome.exit_code, 0, "{event}");
    let mut assets: Vec<_> = event["details"]["ingest"]["assets"]
        .as_array()
        .unwrap()
        .iter()
        .map(|asset| asset["file_name"].as_str().unwrap().to_string())
        .collect();
    assets.sort_unstable();
    let mut files = output_file_names(output);
    files.sort_unstable();
    (prompt.0.lock().unwrap().clone(), assets, files)
}

/// `README.md` has a Mega Drive ROM extension, so only `--no-ignore` offers it as a ROM. This holds
/// whether ROMs are classified by name, from an unnamed entry's start, or after extraction.
#[test]
fn ingest_interactive_offers_common_files_only_with_no_ignore() {
    for (unnamed_patch, prefix_reads) in [(false, true), (true, true), (true, false)] {
        let case = format!("unnamed patch: {unnamed_patch}, prefix reads: {prefix_reads}");
        let temp = assert_fs::TempDir::new().unwrap();
        let app = test_app_with_prompt(Vec::new());
        let mut members = write_signature_sidecar_roms(&app, temp.path(), &["game.nes"]);
        let readme = temp.path().join("README.md");
        std::fs::write(&readme, b"how to play").unwrap();
        members.push(readme);
        if unnamed_patch {
            let patch = temp.path().join("patch");
            std::fs::write(&patch, b"PATCH\x00\x00\x00\x00\x01\x01EOF").unwrap();
            members.push(patch);
        }
        let archive = temp.path().join("game.zip");
        compress_zip_fixture(&app, &members, &archive);

        let (prompts, assets, files) =
            ingest_with_prompts(&archive, &temp.path().join("default"), false, prefix_reads);
        assert!(prompts.is_empty(), "{case}: {prompts:?}");
        assert_eq!(assets, ["game.nes"], "{case}");
        assert!(
            !files.contains(&"README.md".to_string()),
            "{case}: {files:?}"
        );

        let (prompts, ..) =
            ingest_with_prompts(&archive, &temp.path().join("all"), true, prefix_reads);
        assert_eq!(prompts, [["game.nes", "README.md"]], "{case}");
    }
}

/// Only a multi-track CD offers a choice: one `.bin` or one per track.
#[test]
fn ingest_asks_how_to_split_only_a_chd_with_several_tracks() {
    let one = "  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n";
    let two = "  TRACK 02 AUDIO\n    INDEX 00 00:00:04\n    INDEX 01 00:00:06\n";
    for (name, tracks, prompts_expected) in [
        ("single", one.to_string(), 0),
        ("double", format!("{one}{two}"), 1),
    ] {
        let temp = assert_fs::TempDir::new().unwrap();
        let bin: Vec<u8> = (0..8 * 2352).map(|index| (index % 173) as u8).collect();
        std::fs::write(temp.path().join("disc.bin"), bin).unwrap();
        let cue = temp.path().join("disc.cue");
        std::fs::write(&cue, format!("FILE \"disc.bin\" BINARY\n{tracks}")).unwrap();
        let chd = temp.path().join("disc.chd");
        compress_fixture(&test_app_with_prompt(Vec::new()), &[cue], &chd, "chd");

        let (prompts, ..) = ingest_with_prompts(&chd, &temp.path().join("out"), false, true);
        assert_eq!(prompts.len(), prompts_expected, "{name}: {prompts:?}");
        if prompts_expected == 1 {
            assert_eq!(prompts[0], ["merged", "split"]);
        }
    }
}

#[test]
fn unselected_leaf_cleanup_keeps_an_emptied_output_directory() {
    let temp = assert_fs::TempDir::new().unwrap();
    let out = temp.path().join("out");
    std::fs::create_dir(&out).unwrap();
    std::fs::write(out.join("drop.nes"), b"rom").unwrap();
    let out = std::fs::canonicalize(&out).unwrap();
    let path = rom_weaver_core::emitted_path_key(&out.join("drop.nes").to_string_lossy());

    CliApp::remove_unselected_leaves(&out, &[json!({ "path": path })], &[]);

    assert!(output_file_names(&out).is_empty());
    assert!(out.is_dir());
}

#[test]
fn unselected_leaf_cleanup_stays_inside_the_output_directory() {
    let temp = assert_fs::TempDir::new().unwrap();
    let out = temp.path().join("out");
    let outside = temp.path().join("outside.nes");
    std::fs::create_dir_all(out.join("deep/er")).unwrap();
    std::fs::create_dir_all(out.join("kept-dir")).unwrap();
    for file in [
        out.join("drop.nes"),
        out.join("deep/er/drop.nes"),
        out.join("keep.nes"),
        out.join("kept-dir/drop.nes"),
        out.join("kept-dir/keep.nes"),
        outside.clone(),
    ] {
        std::fs::write(file, b"rom").unwrap();
    }
    let out = std::fs::canonicalize(&out).unwrap();
    let outside = std::fs::canonicalize(&outside).unwrap();
    // Leaf paths carry the emitted-path key, as extraction reports them (no `\\?\` prefix on
    // Windows).
    let leaf =
        |path: &Path| json!({ "path": rom_weaver_core::emitted_path_key(&path.to_string_lossy()) });
    let dropped = [
        leaf(&out.join("drop.nes")),
        leaf(&out.join("deep/er/drop.nes")),
        leaf(&out.join("kept-dir/drop.nes")),
        // The kept set wins over a path that was also reported as dropped.
        leaf(&out.join("keep.nes")),
        leaf(&outside),
        leaf(&out.join("../outside.nes")),
        leaf(&out),
    ];
    let kept = [
        leaf(&out.join("keep.nes")),
        leaf(&out.join("kept-dir/keep.nes")),
    ];

    CliApp::remove_unselected_leaves(&out, &dropped, &kept);

    let mut left = output_file_names(&out);
    left.sort_unstable();
    assert_eq!(left, ["keep.nes", "kept-dir/keep.nes"]);
    assert!(!out.join("deep").exists(), "emptied parents are pruned");
    assert!(out.join("kept-dir").is_dir(), "non-empty parents stay");
    assert!(out.is_dir(), "the output directory itself stays");
    assert!(outside.is_file(), "files outside the output directory stay");
}

#[test]
fn extensionless_documentation_files_do_not_make_a_patch_archive_a_rom() {
    let entry = |path: &str| ContainerListEntry {
        path: path.to_string(),
        size: Some(1),
    };
    let entries = [entry("hack.bps"), entry("README"), entry("docs/LICENSE")];
    let (is_rom, summaries, has_rom, has_patch) =
        CliApp::classify_container_entries(&entries, true);
    assert!(!is_rom && !has_rom && has_patch);
    let kinds: Vec<_> = summaries
        .iter()
        .map(|summary| summary.kind.as_deref().unwrap())
        .collect();
    assert_eq!(kinds, ["patch", "common", "common"]);

    // `--no-ignore` stops treating them as common files, and they still are not ROMs.
    let (is_rom, summaries, has_rom, _) = CliApp::classify_container_entries(&entries, false);
    assert!(!is_rom && !has_rom);
    assert!(
        summaries
            .iter()
            .all(|summary| summary.kind.as_deref() != Some("common"))
    );
}

#[test]
fn markdown_documentation_beside_a_rom_is_a_common_file() {
    let entry = |path: &str| ContainerListEntry {
        path: path.to_string(),
        size: Some(1),
    };
    let entries = [
        entry("game.sfc"),
        entry("LICENSE.md"),
        entry("notes.markdown"),
    ];
    let (is_rom, summaries, has_rom, has_patch) =
        CliApp::classify_container_entries(&entries, true);
    assert!(is_rom && has_rom && !has_patch);
    let kinds: Vec<_> = summaries
        .iter()
        .map(|summary| summary.kind.as_deref().unwrap())
        .collect();
    assert_eq!(kinds, ["rom", "common", "common"]);
}

/// The webapp has no `convert`. It sends this command, which the command line does not offer.
#[test]
fn header_n64_byte_order_runs_from_a_json_command() {
    let temp = assert_fs::TempDir::new().unwrap();
    let mut z64 = vec![0_u8; 0x1000];
    z64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    z64[0x20..0x28].copy_from_slice(b"N64 TEST");
    let input = temp.path().join("game.z64");
    std::fs::write(&input, &z64).unwrap();
    for (order, width) in [("v64", 2), ("n64", 4), ("z64", 1)] {
        let output = temp.path().join(format!("out.{order}"));
        let command: Commands = serde_json::from_value(json!({
            "type": "header",
            "args": {
                "type": "n64-byte-order",
                "args": { "input": input, "output": output, "to": order },
            },
        }))
        .unwrap();
        let outcome = test_app_with_prompt(Vec::new()).run(command);
        assert_eq!(outcome.status, rom_weaver_core::OperationStatus::Succeeded);
        let expected = z64
            .chunks(width)
            .flat_map(|word| word.iter().rev().copied())
            .collect::<Vec<_>>();
        assert!(std::fs::read(&output).unwrap() == expected, "{order}");
    }
}

/// The shared option structs are flattened, so their keys must stay beside the command's own.
#[test]
fn shared_options_keep_their_flat_json_keys() {
    let round_trip = |command: serde_json::Value| {
        let command: Commands = serde_json::from_value(command).expect("a command");
        serde_json::to_value(command).expect("a serialized command")
    };
    for (sent, kept) in [
        (json!({ "threads": 4 }), json!(4)),
        (json!({ "threads": "4" }), json!(4)),
        (json!({ "threads": "auto" }), json!("auto")),
        (json!({}), json!("auto")),
    ] {
        let with = |mut args: serde_json::Value| {
            args.as_object_mut()
                .unwrap()
                .extend(sent.as_object().unwrap().clone());
            args
        };
        let extract = round_trip(json!({
            "type": "extract",
            "args": with(json!({ "input": "a.zip", "output": "out" })),
        }));
        assert_eq!(extract["args"]["threads"], kept, "{sent}");

        let header = round_trip(json!({
            "type": "header",
            "args": {
                "type": "n64-byte-order",
                "args": with(json!({
                    "input": "a.z64", "output": "b.v64", "to": "v64", "select": ["a"], "force": true,
                })),
            },
        }));
        assert_eq!(
            header["args"]["args"],
            json!({
                "input": "a.z64", "output": "b.v64", "to": "v64", "select": ["a"],
                "no_extract": false, "no_ignore": false, "threads": kept, "force": true,
            }),
        );
    }
    for threads in [json!(0), json!(-1), json!("many"), json!(null)] {
        serde_json::from_value::<Commands>(json!({
            "type": "extract",
            "args": { "input": "a.zip", "output": "out", "threads": threads },
        }))
        .expect_err("a bad thread count");
    }

    for args in [
        json!({ "input": "a.sav", "game": "g", "rom_sha1": "aa" }),
        json!({ "input": "a.sav", "game": null, "rom_sha1": null }),
    ] {
        let command = json!({ "type": "save", "args": { "type": "identify", "args": args } });
        assert_eq!(round_trip(command.clone()), command);
    }
    let bare = round_trip(
        json!({ "type": "save", "args": { "type": "identify", "args": { "input": "a.sav" } } }),
    );
    assert_eq!(bare["args"]["args"]["game"], json!(null));

    let remove = json!({ "type": "remove", "args": { "system": "snes", "database_dir": "packs" } });
    let remove: super::IdentifyDatabaseCommands =
        serde_json::from_value(remove).expect("a command");
    assert_eq!(
        serde_json::to_value(remove).expect("a serialized command")["args"],
        json!({ "system": "snes", "database_dir": "packs" }),
    );
}

#[test]
fn a_file_cut_short_while_it_is_hashed_is_an_error() {
    let temp = assert_fs::TempDir::new().expect("temp dir");
    let source = temp.path().join("game.bin");
    std::fs::write(&source, vec![7_u8; 4 << 20]).expect("write ROM");
    let app = test_app_with_prompt(Vec::new());
    let context = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.path().join("work"),
        Arc::new(NoopProgressSink),
        rom_weaver_core::CancellationToken::new(),
    );
    let request = rom_weaver_core::ChecksumRequest {
        source: source.clone(),
        algorithms: vec!["crc32".to_string()],
        start: None,
        length: None,
    };
    let hash = |cut: bool| {
        app.run_checksum_variants_with_progress(
            &request,
            &context,
            "checksum",
            "checksum",
            None,
            &mut |progress| {
                // The first report comes after the first of four reads.
                if cut && progress.processed_bytes < progress.total_bytes {
                    std::fs::File::options()
                        .write(true)
                        .open(&source)
                        .and_then(|file| file.set_len(2 << 20))
                        .expect("cut the file short");
                }
            },
        )
    };

    hash(false).expect("a whole file");
    let error = hash(true).expect_err("half a file has another hash");

    assert!(error.to_string().contains("ended before"), "{error}");
}
