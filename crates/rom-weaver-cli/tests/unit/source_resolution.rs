use std::sync::atomic::{AtomicU32, Ordering};

use rom_weaver_core::{
    CancellationToken, NoninteractivePrompter, NoopProgressSink, Selection, SelectionList,
};

use super::*;

/// Monotonic suffix so parallel tests in this file never share a scratch dir.
static SCRATCH_COUNTER: AtomicU32 = AtomicU32::new(0);

fn scratch_dir(label: &str) -> PathBuf {
    let unique = SCRATCH_COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "rw-source-resolution-{label}-{}-{unique}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("scratch dir");
    dir
}

/// Answers every prompt with a fixed index, or cancels when none is set.
struct FixedPrompter {
    index: Option<usize>,
}

impl SelectionPrompter for FixedPrompter {
    fn select(&self, _heading: &str, _candidates: &[PromptCandidate]) -> Selection {
        match self.index {
            Some(index) => Selection::Selected(index),
            None => Selection::Cancelled,
        }
    }

    fn select_many(&self, _heading: &str, _candidates: &[PromptCandidate]) -> SelectionList {
        match self.index {
            Some(index) => SelectionList::Selected(vec![index]),
            None => SelectionList::Cancelled,
        }
    }

    fn confirm(&self, _heading: &str, _details: &[String]) -> bool {
        false
    }
}

fn noninteractive_app() -> CliApp {
    CliApp::new(
        Arc::new(NoopProgressSink),
        Arc::new(NoninteractivePrompter),
        false,
        false,
        false,
    )
}

fn interactive_app(index: Option<usize>) -> CliApp {
    CliApp::new(
        Arc::new(NoopProgressSink),
        Arc::new(FixedPrompter { index }),
        false,
        true,
        false,
    )
}

fn candidate(name: &str, ignored: bool) -> ChecksumExtractCandidate {
    ChecksumExtractCandidate {
        source: PathBuf::from("/staged").join(name),
        display_name: name.to_string(),
        ignored,
    }
}

fn labels() -> AutoExtractResolutionLabels<'static> {
    AutoExtractResolutionLabels {
        command: "checksum",
        family: OperationFamily::Container,
        format: None,
        source_label: "checksum input",
        temp_prefix: "rw-test-auto-extract",
    }
}

fn options(
    kind_filter: ArchiveEntryKindFilter,
    mode: AutoExtractMode,
) -> AutoExtractResolutionOptions<'static> {
    AutoExtractResolutionOptions {
        labels: labels(),
        select: &[],
        select_top_level_only: false,
        group_disc_payloads: false,
        no_extract: false,
        no_ignore: false,
        kind_filter,
        mode,
        stop_on_single_payload_codec: false,
        split_bin: false,
        parent: None,
    }
}

fn no_filter() -> ArchiveEntryKindFilter {
    ArchiveEntryKindFilter::new(false, false)
}

/// Pack `inputs` into `output` with the registry's zip handler, the same route
/// `weave create --weave` uses.
fn make_zip(app: &CliApp, output: &Path, inputs: &[PathBuf], context: &OperationContext) {
    let handler = app
        .containers
        .find_creatable_by_name("zip")
        .expect("zip handler");
    handler
        .create(
            &ContainerCreateRequest {
                rvz_block_size: None,
                archive_names: None,
                inputs: inputs.to_vec(),
                output: output.to_path_buf(),
                format: "zip".to_string(),
                codec: None,
                level: None,
                parent: None,
                overwrite: false,
            },
            context,
        )
        .expect("zip create");
}

#[test]
fn no_extract_returns_the_source_untouched() {
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let resolved = app
        .resolve_source_with_auto_extract(
            Path::new("/games/archive.zip"),
            &[],
            &context,
            labels(),
            AutoExtractResolutionFlags {
                no_extract: true,
                no_ignore: false,
                kind_filter: no_filter(),
                stop_on_single_payload_codec: false,
            },
            false,
        )
        .expect("no-extract short circuits");
    assert_eq!(resolved.source, PathBuf::from("/games/archive.zip"));
    assert_eq!(resolved.extracted_archives, 0);
    assert!(resolved.cleanup_paths.is_empty());
}

#[test]
fn a_source_no_handler_matches_is_returned_as_is() {
    let dir = scratch_dir("no-handler");
    let rom = dir.join("game.nes");
    fs::write(&rom, [0x00_u8; 16]).expect("rom");
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let resolved = app
        .resolve_source_with_auto_extract(
            &rom,
            &[],
            &context,
            labels(),
            AutoExtractResolutionFlags {
                no_extract: false,
                no_ignore: false,
                kind_filter: no_filter(),
                stop_on_single_payload_codec: false,
            },
            false,
        )
        .expect("plain file resolves to itself");
    assert_eq!(resolved.source, rom);
    assert_eq!(resolved.extracted_archives, 0);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_archive_resolves_to_its_single_extracted_payload() {
    let dir = scratch_dir("single-archive");
    let rom = dir.join("game.nes");
    fs::write(&rom, [0x11_u8; 32]).expect("rom");
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let archive = dir.join("games.zip");
    make_zip(&app, &archive, &[rom], &context);

    let resolved = app
        .resolve_source_with_auto_extract(
            &archive,
            &[],
            &context,
            labels(),
            AutoExtractResolutionFlags {
                no_extract: false,
                no_ignore: false,
                kind_filter: no_filter(),
                stop_on_single_payload_codec: false,
            },
            false,
        )
        .expect("archive resolves");
    assert_eq!(resolved.extracted_archives, 1);
    assert_eq!(
        resolved.source.file_name().and_then(|name| name.to_str()),
        Some("game.nes")
    );
    assert_eq!(fs::read(&resolved.source).expect("payload"), [0x11_u8; 32]);
    assert_eq!(resolved.cleanup_paths.len(), 1);
    CliApp::cleanup_temp_paths(&resolved.cleanup_paths);
    assert!(resolved.cleanup_paths.iter().all(|path| !path.exists()));
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_cancelled_nested_extract_reports_the_cancel() {
    let dir = scratch_dir("nested-cancel");
    let rom = dir.join("game.nes");
    fs::write(&rom, [0x24_u8; 8]).expect("rom");
    let app = noninteractive_app();
    let inner = dir.join("inner.zip");
    make_zip(&app, &inner, &[rom], &app.context(ThreadBudget::Fixed(1)));
    let cancel = CancellationToken::new();
    cancel.cancel();
    let cancelled = OperationContext::new(
        ThreadBudget::Fixed(1),
        dir.clone(),
        Arc::new(NoopProgressSink),
        cancel,
    );

    let error = app
        .extract_nested_archives(
            crate::nested_extract::NestedExtractRequest {
                root_source: &dir.join("outer.zip"),
                root_candidates: std::slice::from_ref(&inner),
                preserve_nested_formats: &[],
                kind_filter: no_filter(),
                ignore_common_files: false,
                overwrite: false,
            },
            &cancelled,
        )
        .err()
        .expect("a cancelled nested extract must not finish");
    assert!(matches!(error, RomWeaverError::Cancelled), "{error:?}");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn nested_archives_are_unwrapped_until_a_plain_payload_is_reached() {
    let dir = scratch_dir("nested-archives");
    let rom = dir.join("game.nes");
    fs::write(&rom, [0x22_u8; 8]).expect("rom");
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let inner = dir.join("inner.zip");
    make_zip(&app, &inner, &[rom], &context);
    let outer = dir.join("outer.zip");
    make_zip(&app, &outer, &[inner], &context);

    let resolved = app
        .resolve_source_with_auto_extract(
            &outer,
            &[],
            &context,
            labels(),
            AutoExtractResolutionFlags {
                no_extract: false,
                no_ignore: false,
                kind_filter: no_filter(),
                stop_on_single_payload_codec: false,
            },
            false,
        )
        .expect("nested archives resolve");
    assert_eq!(resolved.extracted_archives, 2);
    assert_eq!(
        resolved.source.file_name().and_then(|name| name.to_str()),
        Some("game.nes")
    );
    CliApp::cleanup_temp_paths(&resolved.cleanup_paths);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn single_step_mode_stops_after_one_extraction() {
    let dir = scratch_dir("single-step");
    let rom = dir.join("game.nes");
    fs::write(&rom, [0x33_u8; 8]).expect("rom");
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let inner = dir.join("inner.zip");
    make_zip(&app, &inner, &[rom], &context);
    let outer = dir.join("outer.zip");
    make_zip(&app, &outer, &[inner], &context);

    let resolved = app
        .resolve_source_with_auto_extract_with_mode(
            &outer,
            &context,
            options(no_filter(), AutoExtractMode::SingleStep),
        )
        .expect("single-step resolves");
    assert_eq!(resolved.extracted_archives, 1);
    assert_eq!(
        resolved.source.file_name().and_then(|name| name.to_str()),
        Some("inner.zip"),
        "single-step stops at the first extracted layer"
    );
    CliApp::cleanup_temp_paths(&resolved.cleanup_paths);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn nesting_deeper_than_the_depth_limit_is_refused() {
    let dir = scratch_dir("depth-limit");
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let rom = dir.join("game.nes");
    fs::write(&rom, [0x44_u8; 4]).expect("rom");

    // One layer past MAX_NESTED_EXTRACT_DEPTH, each wrapping exactly one entry
    // so every layer resolves unambiguously up to the refusal.
    let mut current = rom;
    for level in 0..=MAX_NESTED_EXTRACT_DEPTH {
        let layer_dir = dir.join(format!("layer{level}"));
        fs::create_dir_all(&layer_dir).expect("layer dir");
        let archive = layer_dir.join("layer.zip");
        make_zip(&app, &archive, &[current], &context);
        current = archive;
    }

    let error = app
        .resolve_source_with_auto_extract(
            &current,
            &[],
            &context,
            labels(),
            AutoExtractResolutionFlags {
                no_extract: false,
                no_ignore: false,
                kind_filter: no_filter(),
                stop_on_single_payload_codec: false,
            },
            false,
        )
        .expect_err("depth limit");
    assert!(
        error
            .to_string()
            .contains(&format!("exceeded max depth of {MAX_NESTED_EXTRACT_DEPTH}")),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_kind_filter_that_matches_nothing_lists_the_rejected_candidates() {
    let error = noninteractive_app()
        .filter_kind_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![candidate("notes.txt", false), candidate("cover.png", false)],
            ArchiveEntryKindFilter::new(true, false),
        )
        .expect_err("nothing matches --filter rom");
    let message = error.to_string();
    assert!(message.contains("--filter rom"), "{message}");
    assert!(
        message.contains("`notes.txt`, `cover.png`"),
        "the rejected candidates are listed: {message}"
    );
}

#[test]
fn a_disabled_kind_filter_keeps_every_candidate() {
    let candidates = vec![candidate("notes.txt", false), candidate("game.nes", false)];
    let kept = noninteractive_app()
        .filter_kind_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            candidates.clone(),
            no_filter(),
        )
        .expect("a disabled filter keeps everything");
    assert_eq!(kept.len(), candidates.len());
}

#[test]
fn a_kind_filter_prefers_payloads_over_the_container_fallback() {
    let kept = noninteractive_app()
        .filter_kind_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![
                candidate("game.nes", false),
                candidate("inner.zip", false),
                candidate("notes.txt", false),
            ],
            ArchiveEntryKindFilter::new(true, false),
        )
        .expect("rom payload matches");
    let names: Vec<&str> = kept
        .iter()
        .map(|candidate| candidate.display_name.as_str())
        .collect();
    assert_eq!(names, vec!["game.nes"]);
}

#[test]
fn a_kind_filter_falls_back_to_nested_containers_when_no_payload_matches() {
    let kept = noninteractive_app()
        .filter_kind_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![candidate("inner.zip", false), candidate("notes.txt", false)],
            ArchiveEntryKindFilter::new(true, false),
        )
        .expect("container fallback matches");
    let names: Vec<&str> = kept
        .iter()
        .map(|candidate| candidate.display_name.as_str())
        .collect();
    assert_eq!(names, vec!["inner.zip"]);
}

#[test]
fn no_ignore_keeps_the_ignored_candidates_in_play() {
    let app = noninteractive_app();
    let (kept, selected) = app
        .filter_ignored_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![candidate(".DS_Store", true), candidate("game.nes", false)],
            "checksum input",
            true,
            true,
        )
        .expect("--no-ignore passes everything through");
    assert_eq!(kept.len(), 2);
    assert!(!selected, "nothing was interactively selected");
}

#[test]
fn ignored_candidates_are_dropped_when_a_real_one_survives() {
    let app = noninteractive_app();
    let (kept, selected) = app
        .filter_ignored_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![candidate(".DS_Store", true), candidate("game.nes", false)],
            "checksum input",
            false,
            true,
        )
        .expect("ignore filters apply");
    assert_eq!(
        kept.iter()
            .map(|candidate| candidate.display_name.as_str())
            .collect::<Vec<_>>(),
        vec!["game.nes"]
    );
    assert!(!selected);
}

#[test]
fn an_all_ignored_set_without_a_prompt_names_the_escape_flags() {
    let app = noninteractive_app();
    let error = app
        .filter_ignored_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![candidate(".DS_Store", true)],
            "checksum input",
            false,
            true,
        )
        .expect_err("everything was ignored");
    let message = error.to_string();
    assert!(message.contains("--no-ignore"), "{message}");
    assert!(message.contains("--select <pattern>"), "{message}");
}

#[test]
fn an_all_ignored_set_can_be_resolved_by_the_prompt() {
    let app = interactive_app(Some(1));
    let (kept, selected) = app
        .filter_ignored_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![candidate("._first", true), candidate(".DS_Store", true)],
            "checksum input",
            false,
            true,
        )
        .expect("the prompt picks one ignored candidate");
    assert_eq!(
        kept.iter()
            .map(|candidate| candidate.display_name.as_str())
            .collect::<Vec<_>>(),
        vec![".DS_Store"]
    );
    assert!(
        selected,
        "an interactively picked candidate skips the kind filter"
    );
}

#[test]
fn cancelling_the_ignored_prompt_fails_the_resolution() {
    let app = interactive_app(None);
    let error = app
        .filter_ignored_auto_extract_candidates(
            Path::new("/games/archive.zip"),
            vec![candidate(".DS_Store", true)],
            "checksum input",
            false,
            true,
        )
        .expect_err("cancelled prompt");
    assert!(
        error
            .to_string()
            .contains("interactive selection was cancelled"),
        "{error}"
    );
}

#[test]
fn a_single_candidate_needs_no_prompt() {
    let app = noninteractive_app();
    let selected = app
        .select_auto_extract_candidate(
            Path::new("/games/archive.zip"),
            vec![candidate("game.nes", false)],
            "checksum input",
            true,
        )
        .expect("one candidate resolves");
    assert_eq!(selected.display_name, "game.nes");
}

#[test]
fn ambiguous_candidates_without_a_prompt_ask_for_select() {
    let app = noninteractive_app();
    let error = app
        .select_auto_extract_candidate(
            Path::new("/games/archive.zip"),
            vec![candidate("one.nes", false), candidate("two.nes", false)],
            "checksum input",
            true,
        )
        .expect_err("ambiguous candidates");
    let message = error.to_string();
    assert!(message.contains("`one.nes`, `two.nes`"), "{message}");
    assert!(message.contains("Pass --select <pattern>"), "{message}");
}

#[test]
fn ambiguous_candidates_are_settled_by_the_prompt() {
    let app = interactive_app(Some(1));
    let selected = app
        .select_auto_extract_candidate(
            Path::new("/games/archive.zip"),
            vec![candidate("one.nes", false), candidate("two.nes", false)],
            "checksum input",
            true,
        )
        .expect("the prompt picks one");
    assert_eq!(selected.display_name, "two.nes");
}

#[test]
fn cancelling_the_ambiguous_prompt_fails_the_resolution() {
    let app = interactive_app(None);
    let error = app
        .select_auto_extract_candidate(
            Path::new("/games/archive.zip"),
            vec![candidate("one.nes", false), candidate("two.nes", false)],
            "checksum input",
            true,
        )
        .expect_err("cancelled prompt");
    assert!(
        error
            .to_string()
            .contains("interactive selection was cancelled"),
        "{error}"
    );
}

#[test]
fn an_extraction_that_produced_nothing_is_reported() {
    let dir = scratch_dir("empty-extract");
    let out_dir = dir.join("staged");
    fs::create_dir_all(&out_dir).expect("staging dir");
    let app = noninteractive_app();
    let error = app
        .resolve_auto_extract_candidate(
            Path::new("/games/archive.zip"),
            &out_dir,
            options(no_filter(), AutoExtractMode::Recursive),
            true,
        )
        .expect_err("no files were produced");
    assert!(
        error
            .to_string()
            .contains("payload extraction produced no files"),
        "{error}"
    );
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn resolving_a_candidate_applies_the_ignore_then_kind_filters() {
    let dir = scratch_dir("candidate-filters");
    let out_dir = dir.join("staged");
    fs::create_dir_all(&out_dir).expect("staging dir");
    fs::write(out_dir.join(".DS_Store"), b"ignored").expect("ignored file");
    fs::write(out_dir.join("notes.txt"), b"text").expect("text file");
    fs::write(out_dir.join("game.nes"), [0x55_u8; 4]).expect("rom file");
    let app = noninteractive_app();

    let selected = app
        .resolve_auto_extract_candidate(
            Path::new("/games/archive.zip"),
            &out_dir,
            options(
                ArchiveEntryKindFilter::new(true, false),
                AutoExtractMode::Recursive,
            ),
            true,
        )
        .expect("the rom is the only survivor");
    assert_eq!(selected.display_name, "game.nes");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn named_candidates_win_and_unmatched_names_keep_them_all() {
    let keep = |select: &[&str]| {
        let select = select.iter().map(ToString::to_string).collect::<Vec<_>>();
        let candidates = vec![candidate("disc.bin", false), candidate("disc.cue", false)];
        CliApp::prefer_named_candidates(Path::new("disc.chd"), candidates, &select)
            .into_iter()
            .map(|candidate| candidate.display_name)
            .collect::<Vec<_>>()
    };
    assert_eq!(keep(&["disc.cue"]), ["disc.cue"]);
    assert_eq!(keep(&["disc.*"]), ["disc.bin", "disc.cue"]);
    assert_eq!(keep(&[]), ["disc.bin", "disc.cue"]);
    // The archive spells this name `di:sc.bin`, but the extracted file does not.
    assert_eq!(keep(&["di:sc.bin"]), ["disc.bin", "disc.cue"]);
}

#[test]
fn cleanup_removes_directories_and_files_and_ignores_what_is_gone() {
    let dir = scratch_dir("cleanup");
    let nested = dir.join("staged/deeper");
    fs::create_dir_all(&nested).expect("nested dir");
    let file = nested.join("payload.bin");
    fs::write(&file, b"payload").expect("payload");
    let loose = dir.join("loose.bin");
    fs::write(&loose, b"loose").expect("loose");
    let absent = dir.join("absent.bin");

    CliApp::cleanup_temp_paths(&[dir.join("staged"), loose.clone(), absent.clone()]);

    assert!(!dir.join("staged").exists());
    assert!(!loose.exists());
    assert!(!absent.exists());
    assert!(dir.exists(), "only the named paths are removed");
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn exact_member_keeps_literal_brackets_and_rejects_prefixes() {
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let dir = scratch_dir("exact-member");
    let literal = dir.join("game [!].bin");
    let wildcard_match = dir.join("game !.bin");
    fs::write(&literal, b"literal target").expect("literal member");
    fs::write(&wildcard_match, b"different target").expect("wildcard member");
    let archive = dir.join("roms.zip");
    make_zip(&app, &archive, &[literal, wildcard_match], &context);
    let flags = AutoExtractResolutionFlags {
        no_extract: false,
        no_ignore: true,
        kind_filter: no_filter(),
        stop_on_single_payload_codec: false,
    };
    let resolved = app
        .resolve_exact_member_source(&archive, "game [!].bin", &context, labels(), flags)
        .expect("exact member");
    assert_eq!(
        fs::read(&resolved.source).expect("member bytes"),
        b"literal target"
    );
    CliApp::cleanup_temp_paths(&resolved.cleanup_paths);
    let error = app
        .resolve_exact_member_source(&archive, "game", &context, labels(), flags)
        .expect_err("a prefix is not a member");
    assert!(error.to_string().contains("expected one exact member"));
    fs::remove_dir_all(dir).expect("cleanup");
}

#[test]
fn exact_member_peels_stream_wrappers_but_requires_a_member() {
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let dir = scratch_dir("exact-stream-member");
    let source = dir.join("game.bin");
    fs::write(&source, b"target bytes").expect("ROM");
    let archive = dir.join("roms.zip");
    make_zip(&app, &archive, std::slice::from_ref(&source), &context);
    let flags = AutoExtractResolutionFlags {
        no_extract: false,
        no_ignore: true,
        kind_filter: no_filter(),
        stop_on_single_payload_codec: false,
    };
    for (input, name, should_resolve) in [
        (&archive, "roms.zip.gz", true),
        (&source, "game.bin.gz", false),
        (&archive, "roms.zip.lz4", true),
        (&source, "game.bin.lz4", false),
    ] {
        let compressed = dir.join(name);
        if name.ends_with(".lz4") {
            let mut encoder =
                lz4_flex::frame::FrameEncoder::new(File::create(&compressed).expect("lz4 file"));
            encoder
                .write_all(&fs::read(input).expect("lz4 input"))
                .expect("lz4 encode");
            encoder.finish().expect("lz4 finish");
        } else {
            let mut encoder = flate2::write::GzEncoder::new(
                File::create(&compressed).expect("gzip file"),
                flate2::Compression::default(),
            );
            encoder
                .write_all(&fs::read(input).expect("gzip input"))
                .expect("gzip encode");
            encoder.finish().expect("gzip finish");
        }
        let result =
            app.resolve_exact_member_source(&compressed, "game.bin", &context, labels(), flags);
        if should_resolve {
            let resolved = result.expect("wrapped archive member");
            assert_eq!(
                fs::read(&resolved.source).expect("member bytes"),
                b"target bytes"
            );
            CliApp::cleanup_temp_paths(&resolved.cleanup_paths);
        } else {
            assert!(
                result.is_err(),
                "decompressing a raw file does not resolve a member"
            );
        }
    }
    fs::remove_dir_all(dir).expect("cleanup");
}

#[test]
fn exact_member_rejects_raw_input_and_disabled_extraction() {
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let dir = scratch_dir("exact-member-unavailable");
    let source = dir.join("game.bin");
    fs::write(&source, b"raw ROM bytes").expect("ROM");
    for no_extract in [false, true] {
        let error = app
            .resolve_exact_member_source(
                &source,
                "game.bin",
                &context,
                labels(),
                AutoExtractResolutionFlags {
                    no_extract,
                    no_ignore: true,
                    kind_filter: no_filter(),
                    stop_on_single_payload_codec: false,
                },
            )
            .expect_err("explicit member must resolve");
        assert!(error.to_string().contains("game.bin"));
    }
    fs::remove_dir_all(dir).expect("cleanup");
}

#[test]
fn ppf_disc_grouping_normalizes_sheet_track_paths() {
    let root = scratch_dir("ppf-disc-normalized-refs");
    fs::create_dir(root.join("subdir")).expect("subdir");
    fs::write(root.join("track01.bin"), b"track one").expect("track one");
    fs::write(root.join("track02.bin"), b"track two").expect("track two");
    fs::write(root.join("disc.cue"),
        "FILE \"./track01.bin\" BINARY\n TRACK 01 MODE1/2352\n INDEX 01 00:00:00\nFILE \"subdir/../track02.bin\" BINARY\n TRACK 02 AUDIO\n INDEX 01 00:00:00\n",
    ).expect("sheet");
    let app = noninteractive_app();
    let candidates = app
        .collect_checksum_extract_candidates(&root)
        .expect("candidates");
    let grouped = CliApp::group_disc_extract_candidates(candidates, false).expect("grouped disc");
    let paths = grouped
        .iter()
        .map(|candidate| candidate.display_name.as_str())
        .collect::<Vec<_>>();
    assert_eq!(paths, ["disc.cue"]);
    fs::remove_dir_all(root).expect("cleanup fixture");
}

#[test]
fn a_split_7z_volume_is_a_7z_stem_with_a_numbered_extension() {
    assert!(is_split_7z_volume(Path::new("game.7z.001")));
    assert!(is_split_7z_volume(Path::new("GAME.7Z.0001")));
    for other in [
        "game.7z.zip",
        "game.zip.001",
        "game.7z.01",
        "game.7z.abc",
        "game.7z",
    ] {
        assert!(!is_split_7z_volume(Path::new(other)), "{other}");
    }
}

#[test]
fn only_a_split_7z_volume_is_reported_as_an_unsupported_split_set() {
    let dir = scratch_dir("split-7z");
    let app = noninteractive_app();
    let context = app.context(ThreadBudget::Fixed(1));
    let probe_error = |name: &str, format: &str| {
        let source = dir.join(name);
        fs::write(&source, b"not an archive").expect("broken archive");
        let handler = app.containers.find_by_name(format).expect("handler");
        probe_auto_extract_source(handler.as_ref(), &source, &context, labels())
            .expect_err("probe failure")
            .to_string()
    };

    let split = "split 7z volume sets are unsupported";
    assert!(probe_error("game.7z.001", "7z").contains(split));
    assert!(!probe_error("game.7z", "7z").contains(split));
    assert!(!probe_error("game.7z.001", "zip").contains(split));
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn auto_extract_allows_exactly_the_depth_limit() {
    let source = Path::new("layer.zip");
    assert_eq!(
        auto_extract_next_depth(source, MAX_NESTED_EXTRACT_DEPTH - 1, "input").expect("last layer"),
        MAX_NESTED_EXTRACT_DEPTH
    );
    assert!(auto_extract_next_depth(source, MAX_NESTED_EXTRACT_DEPTH, "input").is_err());
}
