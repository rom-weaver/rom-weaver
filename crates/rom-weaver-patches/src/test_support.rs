use std::{
    env, fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Arc,
    sync::atomic::{AtomicU64, Ordering},
    sync::{Once, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use rom_weaver_core::{
    CancellationToken, NoopProgressSink, OperationContext, OperationReport, PatchApplyRequest,
    PatchChecksumValidation, PatchCreateRequest, PatchHandler, ProgressSink, ThreadBudget,
};

static NEXT_TEST_DIR_ID: AtomicU64 = AtomicU64::new(0);
static TEST_CLOCK: OnceLock<Instant> = OnceLock::new();
static LAST_TEST_ACTIVITY_MILLIS: AtomicU64 = AtomicU64::new(0);
static STALL_WATCHDOG: Once = Once::new();

/// A test that loops forever occupies one of the few test threads, and enough of them keep every
/// later test, including ones with their own deadline, from starting. The first `TestDir`
/// starts a watchdog that ends the process when no `TestDir` has been created or dropped for
/// this long; a healthy run finishes a test every few milliseconds.
const STALL_LIMIT: Duration = Duration::from_secs(45);

fn test_clock() -> Instant {
    *TEST_CLOCK.get_or_init(Instant::now)
}

fn note_test_activity() {
    let elapsed = u64::try_from(test_clock().elapsed().as_millis()).unwrap_or(u64::MAX);
    LAST_TEST_ACTIVITY_MILLIS.store(elapsed, Ordering::Relaxed);
}

fn start_stall_watchdog() {
    STALL_WATCHDOG.call_once(|| {
        std::thread::spawn(|| {
            loop {
                std::thread::sleep(Duration::from_secs(1));
                let last = Duration::from_millis(LAST_TEST_ACTIVITY_MILLIS.load(Ordering::Relaxed));
                if test_clock().elapsed().saturating_sub(last) > STALL_LIMIT {
                    // Written to the real stderr: libtest captures `eprintln!` and the exit discards it.
                    let _ = writeln!(
                        std::io::stderr(),
                        "no test started or finished for {} seconds; a test is stuck in a loop",
                        STALL_LIMIT.as_secs()
                    );
                    std::process::exit(101);
                }
            }
        });
    });
}

pub(crate) struct TestDir {
    path: PathBuf,
}

impl TestDir {
    pub(crate) fn new() -> Self {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        start_stall_watchdog();
        note_test_activity();
        let sequence = NEXT_TEST_DIR_ID.fetch_add(1, Ordering::Relaxed);
        let path = env::temp_dir().join(format!(
            "rom-weaver-patches-tests-{}-{timestamp}-{sequence}",
            std::process::id(),
        ));
        fs::create_dir_all(&path).expect("temp dir");
        Self { path }
    }

    pub(crate) fn child(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }

    pub(crate) fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
        note_test_activity();
    }
}

pub(crate) fn test_context_with_threads(temp: &TestDir, threads: usize) -> OperationContext {
    test_context_with_threads_named(temp, threads, "temp")
}

/// A context with a private temp root under the system temp dir that reports progress to `sink`.
pub(crate) fn test_context_with_sink(
    threads: usize,
    sink: Arc<dyn ProgressSink>,
) -> OperationContext {
    OperationContext::new_with_private_temp_root(
        ThreadBudget::Fixed(threads),
        &env::temp_dir(),
        "rom-weaver-patches-tests-context",
        sink,
        CancellationToken::new(),
    )
}

/// The normalized `details.patch.endpoints` array of a parse/describe report.
pub(crate) fn report_endpoints(
    report: &rom_weaver_core::OperationReport,
) -> Vec<serde_json::Value> {
    report
        .details
        .as_ref()
        .expect("report details")
        .get("patch")
        .and_then(|patch| patch.get("endpoints"))
        .and_then(|endpoints| endpoints.as_array())
        .cloned()
        .expect("details.patch.endpoints")
}

pub(crate) fn test_context_with_threads_named(
    temp: &TestDir,
    threads: usize,
    temp_name: &str,
) -> OperationContext {
    build_context(temp.child(temp_name), threads)
}

pub(crate) fn test_context_with_threads_in_root(
    temp: &TestDir,
    threads: usize,
) -> OperationContext {
    build_context(temp.path().to_path_buf(), threads)
}

fn build_context(temp_root: PathBuf, threads: usize) -> OperationContext {
    // Patch-apply unit tests exercise the parallel streaming path (thread budgets, ordered writes,
    // overlap fallback). Production now applies in memory by default (covered end-to-end by
    // cli_smoke), so force the streaming path here to keep that coverage. A test that wants the
    // in-memory path can override via `with_patch_apply_in_memory_limit`.
    OperationContext::new(
        ThreadBudget::Fixed(threads),
        temp_root,
        Arc::new(NoopProgressSink),
        CancellationToken::new(),
    )
    .with_patch_apply_in_memory_limit(0)
}

/// One `PatchHandler::create` -> `apply` round-trip exercised by the per-format
/// unit tests. Captures the shared skeleton (write `source`/`target` fixtures,
/// `create` the patch, `apply` it, and assert the applied output equals
/// `target`) while leaving each test's unique extra assertions (thread-execution
/// checks, patch-byte inspection) to the caller via the returned create report.
pub(crate) struct RoundTripCase<'a> {
    /// Original input bytes written to `source.bin`.
    pub source: &'a [u8],
    /// Modified bytes written to `target.bin` and expected after apply.
    pub target: &'a [u8],
    /// `--format` value passed to `PatchCreateRequest`.
    pub format: &'a str,
    /// Extension for the generated patch file (e.g. `"ups"`, `"bdf"`).
    pub patch_extension: &'a str,
    /// Thread budget used when creating the patch.
    pub create_threads: usize,
    /// Thread budget used when applying the patch.
    pub apply_threads: usize,
    /// When `true`, re-apply the patch to the freshly produced output and
    /// assert the result equals `source` (symmetric formats only).
    pub reverse: bool,
    /// Optional assertion over the freshly created patch bytes (e.g. magic).
    pub patch_assert: Option<fn(&[u8])>,
    /// When `true`, build operation contexts rooted at the temp dir itself
    /// (`test_context_with_threads_in_root`) rather than a `temp` subdir.
    pub in_root: bool,
    /// Optional patch-checksum-validation override applied to the `apply`
    /// (and reverse-apply) contexts only. `None` keeps the context default.
    pub apply_checksum_validation: Option<PatchChecksumValidation>,
}

impl<'a> RoundTripCase<'a> {
    /// A round-trip with the common defaults: `create_threads = 8`,
    /// `apply_threads = 4`, no reverse apply. Callers tweak fields as needed.
    pub(crate) fn new(source: &'a [u8], target: &'a [u8], format: &'a str) -> Self {
        Self {
            source,
            target,
            format,
            patch_extension: "patch",
            create_threads: 8,
            apply_threads: 4,
            reverse: false,
            patch_assert: None,
            in_root: false,
            apply_checksum_validation: None,
        }
    }
}

/// Run a `create` -> `apply` round-trip for `handler` and assert the applied
/// output is byte-identical to `case.target` (and, when `case.reverse`, that a
/// re-apply reproduces `case.source`). Returns the `create` report so callers
/// can layer their own assertions (thread execution, emitted patch bytes).
pub(crate) fn assert_round_trip(
    handler: &dyn PatchHandler,
    case: &RoundTripCase<'_>,
) -> OperationReport {
    let temp = TestDir::new();
    let source_path = temp.child("source.bin");
    let target_path = temp.child("target.bin");
    let patch_path = temp.child(&format!("update.{}", case.patch_extension));
    let output_path = temp.child("output.bin");

    fs::write(&source_path, case.source).expect("source fixture");
    fs::write(&target_path, case.target).expect("target fixture");

    let make_context = |threads: usize| {
        if case.in_root {
            test_context_with_threads_in_root(&temp, threads)
        } else {
            test_context_with_threads(&temp, threads)
        }
    };
    let apply_context = |threads: usize| {
        let context = make_context(threads);
        match case.apply_checksum_validation {
            Some(validation) => context.with_patch_checksum_validation(validation),
            None => context,
        }
    };

    let create_report = handler
        .create(
            &PatchCreateRequest {
                original: source_path.clone(),
                modified: target_path,
                output: patch_path.clone(),
                format: case.format.to_string(),
            },
            &make_context(case.create_threads),
        )
        .expect("create");

    if let Some(check) = case.patch_assert {
        check(&fs::read(&patch_path).expect("patch bytes"));
    }

    handler
        .apply(
            &PatchApplyRequest {
                input: source_path,
                patches: vec![patch_path.clone()],
                output: output_path.clone(),
            },
            &apply_context(case.apply_threads),
        )
        .expect("apply");

    assert_eq!(fs::read(&output_path).expect("output"), case.target);

    if case.reverse {
        let reverse_output = temp.child("reverse.bin");
        handler
            .apply(
                &PatchApplyRequest {
                    input: output_path,
                    patches: vec![patch_path],
                    output: reverse_output.clone(),
                },
                &apply_context(case.apply_threads),
            )
            .expect("reverse apply");
        assert_eq!(
            fs::read(&reverse_output).expect("reverse output"),
            case.source
        );
    }

    create_report
}

// quality-reason: Unix mode and inode assertions MUST detect permission regressions under root.
#[cfg(unix)]
pub(crate) fn assert_read_only_input_apply(
    handler: &dyn PatchHandler,
    source: &[u8],
    patch: &[u8],
    target: &[u8],
    mode: u32,
) {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    for threads in [1, 8] {
        for existing in [false, true] {
            let temp = TestDir::new();
            let input = temp.child("source.bin");
            let output = temp.child("output.bin");
            let patch_path = temp.child("update.patch");
            fs::write(&input, source).expect("source");
            fs::set_permissions(&input, fs::Permissions::from_mode(mode)).expect("input mode");
            fs::write(&patch_path, patch).expect("patch");
            let before = existing.then(|| {
                fs::write(&output, vec![0xff; target.len() + 32]).expect("existing output");
                fs::set_permissions(&output, fs::Permissions::from_mode(0o604))
                    .expect("output mode");
                fs::metadata(&output).expect("existing output metadata")
            });

            handler
                .apply(
                    &PatchApplyRequest {
                        input: input.clone(),
                        patches: vec![patch_path],
                        output: output.clone(),
                    },
                    &test_context_with_threads(&temp, threads),
                )
                .expect("apply from read-only input");

            assert_eq!(fs::read(&output).expect("patched bytes"), target);
            assert_eq!(fs::read(&input).expect("source bytes"), source);
            assert_eq!(
                fs::metadata(&input).expect("input metadata").mode() & 0o777,
                mode
            );
            let after = fs::metadata(&output).expect("output metadata");
            if let Some(before) = before {
                assert_eq!(after.mode(), before.mode(), "existing output mode");
                assert_eq!(after.ino(), before.ino(), "existing output inode");
                assert_eq!(after.uid(), before.uid(), "existing output owner");
                assert_eq!(after.gid(), before.gid(), "existing output group");
            } else {
                assert_eq!(after.mode() & 0o777, mode | 0o600, "owner rw output");
            }
            fs::OpenOptions::new()
                .read(true)
                .write(true)
                .open(&output)
                .expect("output can be reopened for reading and writing");
        }
    }
}

/// Asserts that `result` failed with the "implausible output size" validation
/// code (the guard against corrupt offset/size fields) and left no output file.
pub(crate) fn assert_implausible_output_rejected(
    result: rom_weaver_core::Result<OperationReport>,
    output: &Path,
) {
    match result {
        Err(rom_weaver_core::RomWeaverError::ValidationCode(error)) => {
            assert_eq!(error.code(), "patch.output_size_implausible", "{error}");
            assert!(
                error.to_string().contains("probably corrupt"),
                "unclear message: {error}"
            );
        }
        other => panic!("expected the implausible-output validation error, got {other:?}"),
    }
    assert!(!output.exists(), "no output may be left behind");
}

/// Ends the test process when the owning test is still running 45 seconds after `start`. Tests
/// that drive a loop which stops advancing would otherwise occupy every libtest thread, so no
/// deadline-guarded test could start to report the failure.
pub(crate) struct HangGuard {
    done: std::sync::mpsc::Sender<()>,
}

impl HangGuard {
    pub(crate) fn start() -> Self {
        let (done, finished) = std::sync::mpsc::channel::<()>();
        let name = std::thread::current()
            .name()
            .unwrap_or("<unnamed>")
            .to_owned();
        std::thread::spawn(move || {
            let outcome = finished.recv_timeout(std::time::Duration::from_secs(45));
            if outcome == Err(std::sync::mpsc::RecvTimeoutError::Timeout) {
                let _ = writeln!(
                    std::io::stderr(),
                    "test `{name}`: did not finish within 45 seconds"
                );
                std::process::exit(101)
            }
        });
        Self { done }
    }
}

impl Drop for HangGuard {
    fn drop(&mut self) {
        let _ = self.done.send(());
    }
}

/// Runs `work` on a helper thread and returns its result. A loop that stops advancing would hang
/// the whole test run, so a missed 20 s deadline ends the test process. A panic in `work`
/// is re-raised, so an ordinary assertion failure fails only its own test.
pub(crate) fn finishes_within_deadline<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> T {
    let (sender, receiver) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        let _ = sender.send(work());
    });
    match receiver.recv_timeout(std::time::Duration::from_secs(20)) {
        Ok(value) => {
            worker.join().expect("worker finished after sending");
            value
        }
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
            // Written to the real stderr: libtest captures `eprintln!` and the exit discards it.
            let _ = writeln!(
                std::io::stderr(),
                "test `{}`: work did not finish within 20 seconds",
                std::thread::current().name().unwrap_or("<unnamed>")
            );
            std::process::exit(101)
        }
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => match worker.join() {
            Err(panic) => std::panic::resume_unwind(panic),
            Ok(()) => panic!("worker ended without a result"),
        },
    }
}

/// Round-trips a target a few bytes longer than the 4 MiB scan chunk through `create` with one
/// thread (streaming scan) and with eight (chunked parallel scan), then applies each patch.
pub(crate) fn assert_streaming_and_parallel_round_trips(
    handler: &dyn PatchHandler,
    format: &str,
    patch_extension: &str,
) {
    const CHUNK: usize = 4 * 1024 * 1024;
    let source = vec![1u8; CHUNK + 16];
    let mut target = source.clone();
    for position in [3, CHUNK - 1, CHUNK, CHUNK + 9] {
        target[position] = 7;
    }
    for threads in [1, 8] {
        let mut case = RoundTripCase::new(&source, &target, format);
        case.patch_extension = patch_extension;
        case.create_threads = threads;
        assert_round_trip(handler, &case);
    }
}

/// Calls `create` with 8 threads on an 8-byte original and a target of one 4 MiB scan chunk, then
/// one byte more, and asserts the scan used 1 thread, then 2.
pub(crate) fn assert_scan_threads_follow_four_mebibyte_chunks(
    handler: &dyn PatchHandler,
    format: &str,
    patch_extension: &str,
) {
    const CHUNK: usize = 4 * 1024 * 1024;
    let temp = TestDir::new();
    let original_path = temp.child("plan-original.bin");
    let modified_path = temp.child("plan-modified.bin");
    fs::write(&original_path, vec![1u8; 8]).expect("original");
    for (target_len, expected_threads) in [(CHUNK, 1), (CHUNK + 1, 2)] {
        fs::write(&modified_path, vec![7u8; target_len]).expect("modified");
        let report = handler
            .create(
                &PatchCreateRequest {
                    original: original_path.clone(),
                    modified: modified_path.clone(),
                    output: temp.child(&format!("plan-{target_len}.{patch_extension}")),
                    format: format.into(),
                },
                &test_context_with_threads(&temp, 8),
            )
            .expect("create");
        let execution = report.thread_execution.expect("thread execution");
        assert_eq!(
            execution.effective_threads, expected_threads,
            "{target_len}"
        );
    }
}

/// Runs `work` with a thread-local `tracing` subscriber and returns its result with one rendered
/// line per event emitted on this thread (message and `name=value` fields). Behavior that only
/// changes what is logged can be told apart by nothing else.
pub(crate) fn captured_events<R>(work: impl FnOnce() -> R) -> (R, Vec<String>) {
    use std::sync::Mutex;
    use tracing::{
        Event, Metadata, Subscriber,
        field::{Field, Visit},
        span::{Attributes, Id, Record},
    };

    #[derive(Clone, Default)]
    struct Messages(Arc<Mutex<Vec<String>>>);

    /// One event rendered as its fields in declaration order: `name=value`, with the message bare.
    #[derive(Default)]
    struct Rendered(Vec<String>);

    impl Visit for Rendered {
        fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
            if field.name() == "message" {
                self.0.push(format!("{value:?}"));
            } else {
                self.0.push(format!("{}={value:?}", field.name()));
            }
        }
    }

    impl Subscriber for Messages {
        fn max_level_hint(&self) -> Option<tracing::level_filters::LevelFilter> {
            Some(tracing::level_filters::LevelFilter::TRACE)
        }
        fn enabled(&self, _metadata: &Metadata<'_>) -> bool {
            true
        }
        fn new_span(&self, _span: &Attributes<'_>) -> Id {
            Id::from_u64(1)
        }
        fn record(&self, _span: &Id, _values: &Record<'_>) {}
        fn record_follows_from(&self, _span: &Id, _follows: &Id) {}
        fn event(&self, event: &Event<'_>) {
            let mut rendered = Rendered::default();
            event.record(&mut rendered);
            self.0
                .lock()
                .expect("event messages")
                .push(rendered.0.join(" "));
        }
        fn enter(&self, _span: &Id) {}
        fn exit(&self, _span: &Id) {}
    }

    let messages = Messages::default();
    // A second distinct dispatch MUST stay alive to avoid tracing-core's thread-local
    // callsite-interest fast path: https://github.com/rom-weaver/rom-weaver/issues/1520.
    let _cross_thread_interest = tracing::Dispatch::new(messages.clone());
    let result = tracing::subscriber::with_default(messages.clone(), work);
    let events = messages.0.lock().expect("event messages").clone();
    (result, events)
}
