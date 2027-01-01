import { ENGINE_CRASH_MESSAGE_REGEX, OUT_OF_MEMORY_MESSAGE_REGEX } from "../../lib/errors.ts";
import { createLogger } from "../../lib/logging.ts";
import { markWasmFinished } from "../../lib/perf/op-perf-marks.ts";
import { toThreadBudget } from "../../lib/runtime/compression-thread-budget.ts";
import {
  estimateOpWorkingSetBytes,
  estimateScheduledThreads,
  isMobileRuntime,
  resolveAppleMobileSharedMemoryMaximumPages,
  resolveMemoryCeilingBytes,
} from "../../lib/runtime/op-memory-estimate.ts";
import { perfNow, recordCommandLatency } from "../../lib/runtime/perf-latency.ts";
import { toRomWeaverOptions } from "../../lib/runtime/run-options.ts";
import { getDefaultBrowserThreadCount } from "../../platform/shared/compression-options.ts";
import type { LogLevel } from "../../types/logging.ts";
import type { RuntimeThreadBudgetInput, WorkflowRuntimeLog } from "../../types/workflow-runtime-adapter.ts";
import type {
  RomWeaverBrowserOpfsRunOptions,
  RomWeaverRunInput,
  RomWeaverRunJsonEvent,
  RomWeaverRunJsonOptions,
  RomWeaverRunJsonResult,
} from "../../wasm/index.ts";
import {
  collectRomWeaverRunInputPaths,
  createRomWeaverCommand,
  readRomWeaverRequestedThreadCount,
  readRomWeaverRunInputCommand,
  romWeaverCommandSupportsThreads,
  withRomWeaverForcedThreads,
} from "../../wasm/index.ts";
import browserWasmUrl from "../../wasm/rom-weaver-app.wasm?url";
import browserSaveWasmUrl from "../../wasm/rom-weaver-save.wasm?url";
import browserOpfsProxyWorkerUrl from "../../wasm/workers/browser-opfs-proxy-worker.ts?worker&url";
import browserRunnerWorkerUrl from "../../wasm/workers/browser-runner-worker.ts?worker&url";
import browserThreadWorkerUrl from "../../wasm/workers/browser-wasi-thread-worker.ts?worker&url";
import { createBrowserWorkerClient } from "../../wasm/workers/browser-worker-client.ts";
import { registerRomWeaverShutdown, waitForRomWeaverShutdown } from "../../wasm/browser-opfs-shutdown.ts";
import { formatCommandForTrace } from "../../wasm/workers/worker-trace-format.ts";
import { registerBrowserOpfsRunScratch } from "../../storage/browser/browser-opfs-cleanup.ts";
import { createVfsPathId } from "../../storage/vfs/path-id.ts";
import { APP_VERSION } from "../../webapp/build-version.ts";
import { getManagedOpfsFileHandle, removeManagedOpfsPath } from "../protocol/opfs-path.ts";
import { getStagedInputMs } from "../protocol/browser-opfs-source-ref.ts";
import { type BrowserVirtualFile, getActiveBrowserVirtualFiles } from "../protocol/browser-virtual-files.ts";
import { isBrowserRuntime } from "../shared/runtime-env.ts";
import { WORKER_OPFS_MOUNTPOINT } from "../shared/worker-storage/storage-layout.ts";
import {
  markRomWeaverRunnerStale,
  registerRunnerLifecycle,
  resolveInputSelection,
  resetRomWeaverRunner,
  setInputSelectionHandler,
  type InputSelectionHandler,
} from "./runner-control.ts";
import {
  getRomWeaverRunEventDetails,
  getRomWeaverRunEventElapsedMs,
  isRomWeaverTerminalRunEvent,
} from "./rom-weaver-run-events.ts";
import { getRomWeaverFailureMessage, withRomWeaverFailure } from "./runner-errors.ts";
import { createRunnerPool, type RunnerPool } from "./runner-pool.ts";
import { createOperationScheduler, type OperationScheduler } from "./runner-scheduler.ts";

type RomWeaverRunnerRunJsonOptions = RomWeaverRunJsonOptions<RomWeaverRunJsonEvent, RuntimeValue> &
  RomWeaverBrowserOpfsRunOptions & { signal?: AbortSignal };
type RomWeaverRunnerRunJsonResult = RomWeaverRunJsonResult<RomWeaverRunJsonEvent, RuntimeValue>;

type RomWeaverWorkerClient = {
  init: (...args: unknown[]) => Promise<RomWeaverRunnerReadyMetadata>;
  dispose?: () => Promise<void>;
  terminate?: () => void;
  whenClosed?: () => Promise<void>;
  runJson: (
    commandOrRequest: RomWeaverRunInput,
    options?: RomWeaverRunnerRunJsonOptions,
  ) => Promise<RomWeaverRunnerRunJsonResult>;
};

type RomWeaverRunnerReadyMetadata = {
  mode: string;
  threaded: boolean;
  wasmUrl: string | null;
};

type RomWeaverRunner = {
  dispose?: () => Promise<void>;
  ready: RomWeaverRunnerReadyMetadata;
  runJson: (
    commandOrRequest: RomWeaverRunInput,
    options?: RomWeaverRunnerRunJsonOptions,
  ) => Promise<RomWeaverRunnerRunJsonResult>;
  terminate?: () => void;
};

type BrowserWasmAssetSelection = {
  opfsProxyWorkerUrl?: string;
  threadWorkerUrl?: string;
  wasmUrl?: string;
};

type RunnerCreateOptions = { threads?: RuntimeValue };

// Keep about half the thread budget as idle runners, with a floor of two and this cap.
// The scheduler separately limits active operations by the thread budget.
const MAX_WARM_IDLE_RUNNERS = 8;
// Every admitted operation holds its own runner: a worker plus a WASM heap and a thread-pool shell set.
// A large drop must queue behind this cap, or dozens of simultaneous runners exhaust the page's memory
// and address space (a 14-file identify drop crashed the tab) even though thread-less ops reserve no threads.
const MAX_CONCURRENT_RUNNERS = 8;
// Operations whose working-set estimate reaches this size count as heavy. Each run gets its own WASM memory.
// A large run's memory can wait for garbage collection in the runner's workers.
// So idle trimming keeps a lighter runner.
const IDLE_RECYCLE_MIN_OP_BYTES = 32 * 1024 * 1024;
// Desktop keeps idle runners for bursts, then trims to one runner after this long without a release. Each idle
// runner holds a worker, its OPFS proxy and thread-shell workers, and shared proxy buffers.
const DESKTOP_IDLE_TRIM_DELAY_MS = 30_000;
const DESKTOP_IDLE_TRIM_KEEP = 1;
// Mobile WebKit reserves each runner's whole shared-memory maximum (the mobile memory ceiling) up front,
// so a phone's 4-6 thread budget would still reserve several GiB. Mobile also keeps only one warm runner.
const MAX_MOBILE_CONCURRENT_RUNNERS = 2;
const resolveMaxConcurrentRunners = (threadBudget: number, root?: Parameters<typeof isMobileRuntime>[0]): number =>
  Math.min(threadBudget, isMobileRuntime(root) ? MAX_MOBILE_CONCURRENT_RUNNERS : MAX_CONCURRENT_RUNNERS);
const resolveWarmIdleRunners = (): number => {
  // WASM heaps never shrink. Mobile keeps one runner because shared-memory reservations leave little headroom.
  if (isMobileRuntime()) return 1;
  return Math.max(2, Math.min(MAX_WARM_IDLE_RUNNERS, Math.ceil(getDefaultBrowserThreadCount() / 2)));
};

// New runners use warmup's resolved auto thread count, so their worker-shell pools are ready for the first command.
let runnerCreateThreads: RuntimeValue | undefined;
let runnerWarmupPromise: Promise<RomWeaverRunnerReadyMetadata> | null = null;

let runnerPool: RunnerPool<RomWeaverRunner, RunnerCreateOptions> | null = null;
let operationScheduler: OperationScheduler | null = null;

// Bound graceful disposal so a worker blocked in a synchronous wait cannot block a reset.
const RUNNER_DISPOSE_GRACE_MS = 2000;

// Page-thread cache entries are keyed by URL. The app module and its save part each have one.
const cachedBrowserWasmModules = new Map<string, WebAssembly.Module>();

// Coalesce concurrent first compiles for the same URL.
const inflightBrowserWasmCompiles = new Map<string, Promise<WebAssembly.Module>>();

const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();

// Cache events use the page-thread logger, where the user's log-level setting applies.
const logger = createLogger("rom-weaver-runner");
const emitWasmCacheTrace = (message: string, details?: Record<string, unknown>) => logger.trace(message, details);

const compileBrowserWasmModule = async (wasmUrl: string): Promise<WebAssembly.Module> => {
  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`failed to fetch wasm module from ${wasmUrl}: ${response.status} ${response.statusText}`);
  }
  if (typeof WebAssembly.compileStreaming === "function") {
    try {
      return await WebAssembly.compileStreaming(response.clone());
    } catch {
      // Fall through to non-streaming compile (e.g. when the response MIME type is not application/wasm).
    }
  }
  return WebAssembly.compile(await response.arrayBuffer());
};

// Compile and cache the module on first use. A failure leaves the worker-side wasmUrl fallback available.
const getCachedBrowserWasmModule = async (wasmUrl?: string): Promise<WebAssembly.Module | undefined> => {
  if (!wasmUrl) return undefined;
  const cached = cachedBrowserWasmModules.get(wasmUrl);
  if (cached) {
    emitWasmCacheTrace("wasm module cache hit (skipping fetch+compile)", { wasmUrl });
    return cached;
  }
  // Concurrent preload shares the in-flight compile.
  const inflight = inflightBrowserWasmCompiles.get(wasmUrl);
  if (inflight) {
    emitWasmCacheTrace("wasm module compile in flight; awaiting shared page-thread compile", { wasmUrl });
    try {
      return await inflight;
    } catch {
      return undefined;
    }
  }
  emitWasmCacheTrace("wasm module cache miss; compiling on page thread", { wasmUrl });
  const startedAt = nowMs();
  const promise = compileBrowserWasmModule(wasmUrl);
  inflightBrowserWasmCompiles.set(wasmUrl, promise);
  try {
    const module = await promise;
    cachedBrowserWasmModules.set(wasmUrl, module);
    emitWasmCacheTrace("wasm module compiled and cached", {
      compileMs: Number((nowMs() - startedAt).toFixed(1)),
      wasmUrl,
    });
    return module;
  } catch (error) {
    emitWasmCacheTrace("wasm module compile failed; falling back to worker-side compile", {
      message: error instanceof Error ? error.message : String(error),
      wasmUrl,
    });
    return undefined;
  } finally {
    inflightBrowserWasmCompiles.delete(wasmUrl);
  }
};

/** Downloads and compiles the part of the app module that only save commands use. A failure leaves it to the first save. */
const preloadRomWeaverSavePart = async () => {
  if (!canUseThreadedBrowserWasm()) return;
  await getCachedBrowserWasmModule(browserSaveWasmUrl);
};

const describeVirtualFilesForTrace = (files: BrowserVirtualFile[]) => {
  let proxyCount = 0;
  let totalBytes = 0;
  for (const file of files) {
    if (file.useProxyHandle) proxyCount += 1;
    if (file.source) {
      const source = file.source as Blob | Uint8Array | ArrayBuffer;
      totalBytes +=
        source instanceof Uint8Array || source instanceof ArrayBuffer ? source.byteLength : source.size || 0;
    }
  }
  return {
    count: files.length,
    proxyCount,
    totalBytes,
  };
};

const emitRunnerTraceLine = (options: RomWeaverRunnerRunJsonOptions | undefined, message: string) => {
  options?.onTraceNonJsonLine?.(`[browser-runner] ${message}`);
};

const collectReferencedVirtualFilePaths = (
  commandOrRequest: RomWeaverRunInput,
  options?: RomWeaverRunnerRunJsonOptions,
) => {
  return new Set(
    collectRomWeaverRunInputPaths(commandOrRequest, {
      knownInputPaths: options?.knownInputPaths,
    }),
  );
};

const selectActiveVirtualFilesForRun = (
  activeVirtualFiles: BrowserVirtualFile[],
  commandOrRequest: RomWeaverRunInput,
  options?: RomWeaverRunnerRunJsonOptions,
) => {
  const command = readRomWeaverRunInputCommand(commandOrRequest);
  const referencedPaths = collectReferencedVirtualFilePaths(commandOrRequest, options);
  if (command.type === "compress" && [...referencedPaths].some((path) => /\.(cue|gdi)$/i.test(path))) {
    return activeVirtualFiles;
  }
  if (!referencedPaths.size) return activeVirtualFiles;
  return activeVirtualFiles.filter((file) => referencedPaths.has(file.path));
};

const resolveBrowserWasmUrl = async () => browserWasmUrl;

const resolveBrowserThreadWorkerUrl = async () => browserThreadWorkerUrl;

const resolveBrowserOpfsProxyWorkerUrl = async () => browserOpfsProxyWorkerUrl;

const resolveBrowserRunnerWorkerUrl = async () => browserRunnerWorkerUrl;

const canUseThreadedBrowserWasm = (root: typeof globalThis = globalThis) => {
  return typeof root.SharedArrayBuffer === "function" && root.crossOriginIsolated === true;
};

const resolveBrowserWasmAsset = async (): Promise<BrowserWasmAssetSelection> => {
  if (!canUseThreadedBrowserWasm()) {
    throw new Error("rom-weaver browser runtime requires SharedArrayBuffer and cross-origin isolation (COOP/COEP).");
  }
  const [wasmUrl, threadWorkerUrl, opfsProxyWorkerUrl] = await Promise.all([
    resolveBrowserWasmUrl(),
    resolveBrowserThreadWorkerUrl(),
    resolveBrowserOpfsProxyWorkerUrl(),
  ]);
  return { opfsProxyWorkerUrl, threadWorkerUrl, wasmUrl };
};

const normalizeRunnerDefaultThreads = (threads?: RuntimeValue) => {
  // Seed the warm worker pool with the same auto count that commands resolve at run time.
  if (threads === undefined || threads === null) return getDefaultBrowserThreadCount();
  const raw = String(threads).trim();
  if (!raw || raw.toLowerCase() === "auto") return getDefaultBrowserThreadCount();
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) return undefined;
  return parsed;
};

const createBrowserRunnerInitOptions = (
  wasmAsset: BrowserWasmAssetSelection,
  options?: { threads?: RuntimeValue },
  wasmModule?: WebAssembly.Module,
) => {
  const defaultThreads = normalizeRunnerDefaultThreads(options?.threads);
  const sharedMemoryMaximumPages = resolveAppleMobileSharedMemoryMaximumPages();
  return {
    runtimeMounts: [WORKER_OPFS_MOUNTPOINT],
    // Pass a cached module when available. wasmUrl remains the worker-side compile fallback.
    ...(wasmModule ? { module: wasmModule } : {}),
    ...(wasmAsset.wasmUrl ? { wasmUrl: wasmAsset.wasmUrl } : {}),
    ...(wasmAsset.threadWorkerUrl ? { threadWorkerUrl: wasmAsset.threadWorkerUrl } : {}),
    ...(wasmAsset.opfsProxyWorkerUrl ? { opfsProxyWorkerUrl: wasmAsset.opfsProxyWorkerUrl } : {}),
    ...(defaultThreads ? { defaultThreads } : {}),
    ...(sharedMemoryMaximumPages ? { sharedMemoryMaximumPages } : {}),
    workGuestPath: WORKER_OPFS_MOUNTPOINT,
  };
};

/** Resolves a mid-run candidate selection request `{mode, heading, candidates:[{value,label}]}` to
 * the chosen 0-based indices (an empty array cancels). Single-select prompts resolve to one index;
 * multi-select prompts may resolve to several. Runs on the main thread. */
const createBrowserRunner = async (options?: { threads?: RuntimeValue }): Promise<RomWeaverRunner> => {
  const runnerWorkerUrl = await resolveBrowserRunnerWorkerUrl();
  const client = createBrowserWorkerClient({ workerUrl: runnerWorkerUrl }) as unknown as RomWeaverWorkerClient;
  try {
    (client as { setSelectionHandler?: (handler: InputSelectionHandler) => void }).setSelectionHandler?.(
      resolveInputSelection,
    );
    const wasmAsset = await resolveBrowserWasmAsset();
    const wasmModule = await getCachedBrowserWasmModule(wasmAsset.wasmUrl);
    const ready = await client.init(createBrowserRunnerInitOptions(wasmAsset, options, wasmModule));
    const selectedWasmUrl = wasmAsset.wasmUrl ?? ready.wasmUrl ?? "";
    publishRomWeaverWasmDiagnostic({
      context: "rom-weaver browser runner",
      contextUrl: selectedWasmUrl,
      reason: "cross-origin isolated",
      threaded: ready.threaded,
      url: ready.wasmUrl || selectedWasmUrl,
    });
    return {
      dispose: async () => {
        const closed = client.whenClosed?.();
        if (closed) registerRomWeaverShutdown(closed);
        // Always terminate after the bounded cleanup to release the grown WASM heap.
        const graceful = client.dispose?.().catch(() => undefined);
        if (graceful) {
          await Promise.race([graceful, new Promise((resolve) => setTimeout(resolve, RUNNER_DISPOSE_GRACE_MS))]);
        }
        client.terminate?.();
        await client.whenClosed?.();
      },
      ready,
      runJson: (commandOrRequest, options) => client.runJson(commandOrRequest, options),
      terminate: () => client.terminate?.(),
    };
  } catch (error) {
    client.terminate?.();
    throw error;
  }
};

const getRunnerPool = (): RunnerPool<RomWeaverRunner, RunnerCreateOptions> => {
  if (!runnerPool) {
    runnerPool = createRunnerPool<RomWeaverRunner, RunnerCreateOptions>({
      create: (createOptions) => createBrowserRunner(createOptions),
      dispose: (runner) => runner.dispose?.() ?? Promise.resolve(),
      heavyWorkloadBytes: IDLE_RECYCLE_MIN_OP_BYTES,
      maxIdle: resolveWarmIdleRunners(),
      terminate: (runner) => runner.terminate?.(),
    });
    registerRunnerLifecycle({
      disposeAll: (options) => {
        clearDesktopIdleRunnerTrim();
        return runnerPool?.disposeAll(options) ?? Promise.resolve();
      },
      markAllStale: () => runnerPool?.markAllStale(),
    });
  }
  return runnerPool;
};

const getOperationScheduler = (): OperationScheduler => {
  if (!operationScheduler) {
    // Limit operations by the thread budget. The thread gate keeps their total request within it, so full-budget work runs alone.
    const threadBudget = getDefaultBrowserThreadCount();
    operationScheduler = createOperationScheduler({
      maxConcurrency: resolveMaxConcurrentRunners(threadBudget),
      memoryCeiling: resolveMemoryCeilingBytes(),
      // Rust plans I/O batches from browser memory, thread limits, and source sizes. Its planner command bypasses this scheduler.
      planBatch: (jobSizes, planOptions) =>
        invokeRomWeaverPlanExtractBatchWorker({
          jobSizes,
          memoryCeilingBytes: planOptions.memoryCeilingBytes,
          threads: planOptions.threadBudget,
        }),
      totalThreadBudget: threadBudget,
    });
  }
  return operationScheduler;
};

// The staging layer records all simultaneous source sizes before admission, so the first plan sees the full drop.
const noteRomWeaverIoBatch = (jobSizes: number[]) => {
  getOperationScheduler().noteIoBatch(Array.isArray(jobSizes) ? jobSizes : []);
};

// Keep one idle runner and release the rest without resetting the kept runner's worker or thread-pool state.
// The pool keeps the most recently used light runner. After warmup, that is the one that just ran extraction.
// With no light runner, it keeps the heavy runner with the smallest workload.
const recycleWarmRomWeaverRunner = async (threads?: RuntimeValue) => {
  if (!isBrowserRuntime()) return;
  const pool = getRunnerPool();
  if (pool.busyCount !== 0 || pool.idleCount === 0) return;
  runnerCreateThreads = threads ?? runnerCreateThreads;
  await pool.trimIdle(1);
};

// Recycle after a heavy operation during an idle gap. Debouncing preserves light-operation bursts, which rely on OOM handling.
const IDLE_RECYCLE_DEBOUNCE_MS = 600;
let idleRecycleTimer: ReturnType<typeof setTimeout> | null = null;
let idleRecycleInFlight = false;
const scheduleIdleRecycle = (operationBytes: number) => {
  if (!isBrowserRuntime()) return;
  if (operationBytes < IDLE_RECYCLE_MIN_OP_BYTES) return;
  if (idleRecycleTimer) clearTimeout(idleRecycleTimer);
  idleRecycleTimer = setTimeout(() => {
    idleRecycleTimer = null;
    if (idleRecycleInFlight || !runnerPool || runnerPool.busyCount !== 0) return;
    idleRecycleInFlight = true;
    void recycleWarmRomWeaverRunner()
      .catch(() => undefined)
      .finally(() => {
        idleRecycleInFlight = false;
      });
  }, IDLE_RECYCLE_DEBOUNCE_MS);
};

// Mobile evicts idle runners to release their shared-memory reservation. Queued work re-arms the debounce.
const MOBILE_IDLE_EVICTION_DEBOUNCE_MS = 250;
let mobileIdleEvictionTimer: ReturnType<typeof setTimeout> | null = null;
const scheduleMobileIdleRunnerEviction = () => {
  if (mobileIdleEvictionTimer) clearTimeout(mobileIdleEvictionTimer);
  mobileIdleEvictionTimer = setTimeout(() => {
    mobileIdleEvictionTimer = null;
    const pool = runnerPool;
    if (!pool || pool.idleCount === 0) return;
    // Pool idleness can occur between staging operations. Wait for queued work, then dispose only idle runners.
    const scheduler = operationScheduler;
    const schedulerDrained = !scheduler || (scheduler.inFlightCount === 0 && scheduler.waitingCount === 0);
    if (pool.busyCount !== 0 || !schedulerDrained) {
      logger.trace("mobile idle runner eviction deferred: work still queued", {
        busy: pool.busyCount,
        inFlight: scheduler ? scheduler.inFlightCount : 0,
        waiting: scheduler ? scheduler.waitingCount : 0,
      });
      scheduleMobileIdleRunnerEviction();
      return;
    }
    logger.trace("mobile idle runner eviction: releasing warm shared-memory reservation", {
      idle: pool.idleCount,
    });
    void pool.disposeIdle().catch(() => undefined);
  }, MOBILE_IDLE_EVICTION_DEBOUNCE_MS);
};

// Desktop trims idle runners after a quiet period. Every release re-arms the timer, so bursts keep warm runners.
// Once releases stop, the lightest runner stays for the next operation.
// A running long job does not delay the trim, which touches only idle runners.
let desktopIdleTrimTimer: ReturnType<typeof setTimeout> | null = null;
const scheduleDesktopIdleRunnerTrim = () => {
  if (desktopIdleTrimTimer) clearTimeout(desktopIdleTrimTimer);
  desktopIdleTrimTimer = setTimeout(() => {
    desktopIdleTrimTimer = null;
    const pool = runnerPool;
    if (!pool || pool.idleCount === 0) return;
    // Wait while queued or just-admitted work is about to take an idle runner.
    const scheduler = operationScheduler;
    if (scheduler && (scheduler.waitingCount > 0 || scheduler.inFlightCount > pool.busyCount)) {
      scheduleDesktopIdleRunnerTrim();
      return;
    }
    logger.trace("desktop idle runner trim", {
      busy: pool.busyCount,
      idle: pool.idleCount,
      keep: DESKTOP_IDLE_TRIM_KEEP,
    });
    void pool.trimIdle(DESKTOP_IDLE_TRIM_KEEP).catch(() => undefined);
  }, DESKTOP_IDLE_TRIM_DELAY_MS);
};

const clearDesktopIdleRunnerTrim = () => {
  if (desktopIdleTrimTimer) clearTimeout(desktopIdleTrimTimer);
  desktopIdleTrimTimer = null;
};

const FATAL_OPFS_PROXY_MESSAGE_REGEX = /^OPFS proxy (?:request timed out|is poisoned|died mid-request)$/;

// Classification MUST use messages because structured cloning drops custom Error names on resolved results.
const isRunnerUnrecoverableError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  return (
    ENGINE_CRASH_MESSAGE_REGEX.test(error.message) ||
    OUT_OF_MEMORY_MESSAGE_REGEX.test(error.message) ||
    (error.name === "RangeError" && /memory/i.test(error.message)) ||
    FATAL_OPFS_PROXY_MESSAGE_REGEX.test(error.message)
  );
};

// A just-closed handle is released a moment later, so the background scratch removal retries while it is busy.
const SCRATCH_REMOVE_BUSY_RETRY_DELAYS_MS = [50, 100, 200, 400, 800, 1600, 3200];

const createRunnerAbortError = () => {
  const error = new Error("Workflow was cancelled") as Error & { code?: string };
  error.name = "AbortError";
  error.code = "CANCELLED";
  return error;
};

// Stop waiting for the engine once the run is cancelled. The awaited work goes on, because other runs can share it.
const waitUnlessAborted = <T>(pending: Promise<T>, signal: AbortSignal | undefined): Promise<T> => {
  if (!signal) return pending;
  // A signal that aborted before this call sends no event.
  if (signal.aborted) return Promise.reject(createRunnerAbortError());
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(createRunnerAbortError());
    signal.addEventListener("abort", abort, { once: true });
    void pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
};

// Read the terminal event's WASM duration for the UI and compare it with round-trip time to expose browser overhead.
const readWasmReportedElapsedMs = (result: RomWeaverRunnerRunJsonResult): number | undefined => {
  const events = Array.isArray(result?.events) ? result.events : [];
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event && isRomWeaverTerminalRunEvent(event)) {
      const elapsed = getRomWeaverRunEventElapsedMs(event);
      return typeof elapsed === "number" ? elapsed : undefined;
    }
  }
  return undefined;
};

type RomWeaverRunnerLease = Awaited<ReturnType<RunnerPool<RomWeaverRunner, RunnerCreateOptions>["acquire"]>>;

/** Take a runner for one run. A cancelled run stops waiting, and its runner ends if it still arrives. */
const acquireRunnerLease = async (signal: AbortSignal | undefined): Promise<RomWeaverRunnerLease> => {
  // Wait for warmup to release its lease so the first operation can reuse that runner.
  if (runnerWarmupPromise)
    await waitUnlessAborted(
      runnerWarmupPromise.catch(() => undefined),
      signal,
    );
  if (signal?.aborted) throw createRunnerAbortError();
  // Without a warm runner this loads the engine too.
  const acquiring = getRunnerPool().acquire({ threads: runnerCreateThreads });
  return waitUnlessAborted(acquiring, signal).catch((error: unknown) => {
    if (signal?.aborted)
      void acquiring.then(
        (late) => late.terminate(),
        () => undefined,
      );
    throw error;
  });
};

/** Takes what one run needs: a runner, and the save part for a save command. The two download together. */
const acquireRunEngine = async (commandType: string, signal: AbortSignal | undefined) => {
  if (signal?.aborted) throw createRunnerAbortError();
  const loadingSavePart = commandType === "save" ? getCachedBrowserWasmModule(browserSaveWasmUrl) : undefined;
  const lease = await acquireRunnerLease(signal);
  // Only a cancelled run rejects here, and the check below handles it.
  const saveModule = loadingSavePart
    ? await waitUnlessAborted(loadingSavePart, signal).catch(() => undefined)
    : undefined;
  if (signal?.aborted) {
    lease.terminate();
    throw createRunnerAbortError();
  }
  return { lease, saveOptions: loadingSavePart ? { saveModule, saveWasmUrl: browserSaveWasmUrl } : {} };
};

const noteRunScratchCleanup = (
  result: RomWeaverRunnerRunJsonResult,
  opfsRunId: string,
  releaseRunScratch: () => void,
) => {
  if (result.scratchCleanupFailed) logger.debug("Run scratch cleanup failed; retained for Reset", { opfsRunId });
  if (result.ok && !result.scratchCleanupFailed) releaseRunScratch();
};

/** Remove a compress run's temp directory. A failure is logged, never thrown. */
const removeRunScratch = async (lease: RomWeaverRunnerLease, scratchPath: string, succeeded: boolean) => {
  try {
    if (succeeded) {
      // A finished run closed its own temp files, so the runner stays warm and the scratch directory goes in the
      // background, retrying while a just-closed handle is still being released.
      void removeManagedOpfsPath(scratchPath, undefined, {
        busyRetryDelaysMs: SCRATCH_REMOVE_BUSY_RETRY_DELAYS_MS,
      }).catch((error: unknown) => {
        logger.warn("compress scratch cleanup failed", { scratchPath, message: String(error) });
      });
    } else {
      // A failed or cancelled run may leave unlinked spool files open, so end the runner and wait for its proxy
      // to close them before removing the directory.
      lease.terminate();
      await waitForRomWeaverShutdown();
      await removeManagedOpfsPath(scratchPath, undefined, {
        busyRetryDelaysMs: SCRATCH_REMOVE_BUSY_RETRY_DELAYS_MS,
        ignoreErrors: false,
      });
    }
  } catch (error) {
    logger.warn("compress scratch cleanup failed", { scratchPath, message: String(error) });
  }
};

/** Return a runner after its run. End it if the device should not keep it warm. */
const releaseRunnerLease = (
  lease: RomWeaverRunnerLease,
  {
    operationBytes,
    operationThreads,
    options,
  }: { operationBytes: number; operationThreads: number; options: RomWeaverRunnerRunJsonOptions | undefined },
) => {
  if (isMobileRuntime()) {
    // Mobile releases runners after heavy or threaded work. Light-operation runners remain for a short burst, then idle eviction releases them.
    const mobileHeavyOp = operationBytes >= IDLE_RECYCLE_MIN_OP_BYTES || operationThreads > 1;
    if (mobileHeavyOp) {
      emitRunnerTraceLine(
        options,
        `runJson mobile heavy op; terminating runner bytes=${operationBytes} threads=${operationThreads}`,
      );
      lease.terminate();
    } else {
      emitRunnerTraceLine(
        options,
        `runJson mobile light op; reusing warm runner bytes=${operationBytes} threads=${operationThreads}`,
      );
      lease.release();
      scheduleMobileIdleRunnerEviction();
    }
  } else {
    // Return a usable runner to the pool. A terminated or stale runner is disposed.
    lease.release();
    // Restore a clean-heap baseline during the next idle gap so the next heavy operation does not start near its cap.
    scheduleIdleRecycle(operationBytes);
    scheduleDesktopIdleRunnerTrim();
  }
};

const runRomWeaverJson = async (commandOrRequest: RomWeaverRunInput, options?: RomWeaverRunnerRunJsonOptions) => {
  const { signal, ...runOptionOverrides } = options || {};
  const activeVirtualFiles = getActiveBrowserVirtualFiles();
  const scopedActiveVirtualFiles = selectActiveVirtualFilesForRun(activeVirtualFiles, commandOrRequest, options);
  const configuredVirtualFiles = runOptionOverrides.virtualFiles;
  // Cached OPFS mounts hold sync access handles. Release them before UI-side VFS writes and downloads.
  const defaultInvalidateMountCacheAfterRun = true;
  const runOptions: RomWeaverRunnerRunJsonOptions =
    scopedActiveVirtualFiles.length > 0
      ? {
          ...runOptionOverrides,
          virtualFiles: [
            ...scopedActiveVirtualFiles,
            ...(Array.isArray(configuredVirtualFiles) ? configuredVirtualFiles : []),
          ],
        }
      : {
          ...runOptionOverrides,
        };
  if (!Object.hasOwn(runOptions, "invalidateMountCacheAfterRun")) {
    runOptions.invalidateMountCacheAfterRun = defaultInvalidateMountCacheAfterRun;
  }
  // The app prompts when a container has multiple entries and the command has no explicit selection.
  if (!Object.hasOwn(runOptions, "interactiveSelectionEnabled")) {
    (runOptions as { interactiveSelectionEnabled?: boolean }).interactiveSelectionEnabled = true;
  }
  emitRunnerTraceLine(
    options,
    `runJson preparing command=${formatCommandForTrace(readRomWeaverRunInputCommand(commandOrRequest))} activeVirtualFiles=${JSON.stringify(
      describeVirtualFilesForTrace(activeVirtualFiles),
    )} scopedVirtualFiles=${JSON.stringify(
      describeVirtualFilesForTrace(scopedActiveVirtualFiles),
    )} configuredVirtualFiles=${Array.isArray(configuredVirtualFiles) ? configuredVirtualFiles.length : 0} invalidateMountCacheAfterRun=${String(runOptions.invalidateMountCacheAfterRun)}`,
  );
  const command = readRomWeaverRunInputCommand(commandOrRequest);
  const operationPaths = collectReferencedVirtualFilePaths(commandOrRequest, options);
  // Include the source preparation time recorded on the page thread when a referenced input was staged.
  const stagedInputMs = getStagedInputMs(operationPaths);
  if (typeof stagedInputMs === "number") {
    (runOptions as { stagingMs?: number }).stagingMs = stagedInputMs;
  }
  const threadBudget = getDefaultBrowserThreadCount();
  // Probe and list reserve no workers. Estimate other commands so a single-threaded operation does not reserve the full budget.
  const requestedThreads = readRomWeaverRequestedThreadCount(commandOrRequest, { defaultThreads: threadBudget });
  const requested = romWeaverCommandSupportsThreads(command) ? (requestedThreads ?? threadBudget) : 0;
  const inputBytes = describeVirtualFilesForTrace(scopedActiveVirtualFiles).totalBytes;
  const operationThreads = estimateScheduledThreads(commandOrRequest, inputBytes, requested);
  // Reserve the estimated working set from staged input sizes to prevent overlap that exhausts device memory.
  const operationBytes = estimateOpWorkingSetBytes(command, inputBytes);

  // Each compress MUST own its temp directory so cancellation can remove unlinked spool files after proxy closure.
  const createRunScratchDir = async (): Promise<string | null> => {
    if (command.type !== "compress") return null;
    const scratchPath = `/work/rw-tmp-${createVfsPathId()}`;
    try {
      // Creating a file makes the parent directory; the guest needs the directory to exist before the run.
      await getManagedOpfsFileHandle(`${scratchPath}/.keep`, { create: true });
      return scratchPath;
    } catch (error) {
      emitRunnerTraceLine(options, `runJson scratch dir unavailable; using default temp ${String(error)}`);
      return null;
    }
  };

  const createLeaseRunOptions = (scratchPath: string | null, opfsRunId: string): RomWeaverRunnerRunJsonOptions => {
    const leaseRunOptions: RomWeaverRunnerRunJsonOptions = scratchPath
      ? ({
          ...runOptions,
          env: { ...(runOptions as { env?: Record<string, string> }).env, TMPDIR: scratchPath },
        } as RomWeaverRunnerRunJsonOptions)
      : runOptions;
    leaseRunOptions.env = {
      ...leaseRunOptions.env,
      ROM_WEAVER_OPFS_RUN_ID: opfsRunId,
      // The module's crate version is pinned (scripts/wasm/wasm-version-pin.mjs), so the page supplies it.
      ...(APP_VERSION ? { ROM_WEAVER_APP_VERSION: APP_VERSION } : {}),
    };
    return leaseRunOptions;
  };

  // Force the scheduler's per-operation allotment so concurrent WASI pools do not each claim the full budget.
  const createDispatchInput = (assignedThreads: number): RomWeaverRunInput => {
    const forcedThreads = Math.max(1, Math.floor(assignedThreads));
    const dispatchInput =
      romWeaverCommandSupportsThreads(command) && forcedThreads < threadBudget
        ? withRomWeaverForcedThreads(commandOrRequest, forcedThreads)
        : commandOrRequest;
    if (dispatchInput !== commandOrRequest) {
      emitRunnerTraceLine(
        options,
        `runJson thread allotment threadsPerOp=${forcedThreads} threadBudget=${threadBudget}`,
      );
    }
    return dispatchInput;
  };

  const dispatchRun = async (assignedThreads: number): Promise<RomWeaverRunnerRunJsonResult> => {
    const { lease, saveOptions } = await acquireRunEngine(command.type, signal);
    lease.noteWorkload(operationBytes);
    emitRunnerTraceLine(
      options,
      `runJson dispatch mode=${lease.runner.ready.mode} threaded=${String(lease.runner.ready.threaded)}`,
    );
    let removeAbortListener: (() => void) | undefined;
    const scratchPath = await createRunScratchDir();
    const opfsRunId = createVfsPathId();
    const releaseRunScratch = registerBrowserOpfsRunScratch(opfsRunId);
    const leaseRunOptions = { ...createLeaseRunOptions(scratchPath, opfsRunId), ...saveOptions };
    const recycleUnrecoverableError = (error: unknown) => {
      if (isRunnerUnrecoverableError(error)) {
        emitRunnerTraceLine(options, "runJson unrecoverable failure; terminating runner");
        lease.terminate();
      }
    };
    let outcome: { result: RomWeaverRunnerRunJsonResult } | { error: unknown };
    try {
      const result = await new Promise<RomWeaverRunnerRunJsonResult>((resolve, reject) => {
        let settled = false;
        const abortRun = () => {
          if (settled) return;
          settled = true;
          // Abort only this operation's runner. Pooled siblings retain their workers and keep running.
          emitRunnerTraceLine(options, "runJson aborted; terminating active runner");
          lease.terminate();
          reject(createRunnerAbortError());
        };
        if (signal) {
          signal.addEventListener("abort", abortRun, { once: true });
          removeAbortListener = () => signal.removeEventListener("abort", abortRun);
          // A cancel while the scratch directory was created fired before this listener existed.
          if (signal.aborted) {
            abortRun();
            return;
          }
        }
        const dispatchInput = createDispatchInput(assignedThreads);
        lease.runner.runJson(dispatchInput, leaseRunOptions).then(
          (result) => {
            if (settled) return;
            noteRunScratchCleanup(result, opfsRunId, releaseRunScratch);
            settled = true;
            // Start the perceived-latency tail that ends when the result paints.
            markWasmFinished();
            if (!result.ok) recycleUnrecoverableError(result.error);
            resolve(result);
          },
          (error) => {
            if (settled) return;
            settled = true;
            reject(error);
          },
        );
      });
      outcome = { result };
    } catch (error) {
      outcome = { error };
      recycleUnrecoverableError(error);
    } finally {
      removeAbortListener?.();
    }
    try {
      if (scratchPath) await removeRunScratch(lease, scratchPath, "result" in outcome && Boolean(outcome.result.ok));
    } finally {
      releaseRunnerLease(lease, { operationBytes, operationThreads, options });
    }
    if ("error" in outcome) throw outcome.error;
    return outcome.result;
  };

  // Measure perceived latency from scheduler admission until the worker reply. A thread-capable command closes the user-facing drop-to-done interval.
  const submittedAtMs = perfNow();
  const threadCapable = romWeaverCommandSupportsThreads(command);
  // Batch planning bypasses the scheduler to avoid re-entry. Extract, ingest, and checksum use its Rust plan for memory and overlap.
  const ioCommand = command.type === "extract" || command.type === "ingest" || command.type === "checksum";
  const result =
    command.type === "plan-extract-batch"
      ? await dispatchRun(operationThreads)
      : await getOperationScheduler().schedule(
          {
            bytes: operationBytes,
            io: ioCommand,
            jobSizeBytes: inputBytes,
            label: command.type,
            paths: operationPaths,
            signal,
            threads: operationThreads,
          },
          dispatchRun,
        );
  recordCommandLatency({
    commandType: command.type,
    submittedAtMs,
    threadCapable,
    wasmElapsedMs: readWasmReportedElapsedMs(result),
  });
  return result;
};

/** One concurrently-runnable group of a {@link RomWeaverBatchPlan}: the original job indices that may
 * run together and the worker-thread count each should use (the Rust planner's even split of the
 * budget for the group). */
type RomWeaverBatchPlanWave = { jobs: number[]; threadsPerJob: number };
/** A concurrent extraction schedule from the Rust planner: ordered waves run one after another, the
 * jobs within a wave run together. Mirrors Rust `BatchPlan`; parsed loosely (no typegen dependency). */
type RomWeaverBatchPlan = { waves: RomWeaverBatchPlanWave[] };

const asPlanRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : null;

const parseRomWeaverBatchPlanWave = (value: unknown): RomWeaverBatchPlanWave | null => {
  const wave = asPlanRecord(value);
  if (!wave) return null;
  const jobs: number[] = [];
  for (const jobValue of Array.isArray(wave.jobs) ? wave.jobs : []) {
    const job = Number(jobValue);
    if (Number.isInteger(job) && job >= 0) jobs.push(job);
  }
  return {
    jobs,
    threadsPerJob: Math.max(1, Math.floor(Number(wave.threads_per_job)) || 1),
  };
};

const parseRomWeaverBatchPlan = (details: unknown): RomWeaverBatchPlan | undefined => {
  const plan = asPlanRecord(asPlanRecord(details)?.extract_batch_plan);
  if (!plan) return undefined;
  const waves = (Array.isArray(plan.waves) ? plan.waves : []).flatMap((value) => {
    const wave = parseRomWeaverBatchPlanWave(value);
    return wave ? [wave] : [];
  });
  return { waves };
};

// Run Rust batch planning outside the scheduler because scheduler admission calls it. Keeping it here avoids a runner-to-command module cycle.
const invokeRomWeaverPlanExtractBatchWorker = async (input: {
  jobSizes: number[];
  logLevel?: LogLevel | string;
  maxConcurrency?: number;
  memoryCeilingBytes?: number;
  onLog?: (log: WorkflowRuntimeLog) => void;
  signal?: AbortSignal;
  threads?: RuntimeThreadBudgetInput;
}): Promise<RomWeaverBatchPlan> => {
  const jobSizes = (Array.isArray(input.jobSizes) ? input.jobSizes : []).map((size) =>
    BigInt(Math.max(0, Math.floor(Number(size) || 0))),
  );
  const threadArg = toThreadBudget(input.threads);
  const command = createRomWeaverCommand("plan-extract-batch", {
    job_sizes: jobSizes,
    ...(threadArg ? { threads: threadArg } : {}),
    ...(typeof input.maxConcurrency === "number" && input.maxConcurrency > 0
      ? { max_concurrency: Math.floor(input.maxConcurrency) }
      : {}),
    ...(typeof input.memoryCeilingBytes === "number" && input.memoryCeilingBytes > 0
      ? { memory_ceiling_bytes: BigInt(Math.floor(input.memoryCeilingBytes)) }
      : {}),
  });
  const result = await runRomWeaverJson(
    command,
    toRomWeaverOptions({ logLevel: input.logLevel, onLog: input.onLog, signal: input.signal }),
  );
  if (!(result.ok && result.exitCode === 0)) {
    throw withRomWeaverFailure(new Error(getRomWeaverFailureMessage(result, "Extract batch planning failed")), result);
  }
  const events = Array.isArray(result.events) ? result.events : [];
  const terminal = events.length ? events.at(-1) : null;
  const plan = parseRomWeaverBatchPlan(terminal ? getRomWeaverRunEventDetails(terminal) : undefined);
  if (!plan) throw withRomWeaverFailure(new Error("Extract batch plan was missing or malformed"), result);
  return plan;
};

// Normalize a warmup thread seed for change detection.
const normalizeThreadsSeed = (value: RuntimeValue | undefined): string =>
  value == null ? "" : String(value).trim().toLowerCase();

const warmupRomWeaverRunner = (threads?: RuntimeValue) => {
  const warmupPromise = (async () => {
    if (!isBrowserRuntime()) throw new Error("rom-weaver wasm runner is only available in browser runtimes");
    // A changed thread budget MUST replace idle runners because acquire otherwise reuses their old-sized pools.
    const seedChanged = normalizeThreadsSeed(runnerCreateThreads) !== normalizeThreadsSeed(threads);
    runnerCreateThreads = threads;
    if (seedChanged) markRomWeaverRunnerStale();
    const lease = await getRunnerPool().acquire({ threads });
    try {
      return lease.runner.ready;
    } finally {
      lease.release();
    }
  })();
  runnerWarmupPromise = warmupPromise;
  const clearWarmup = () => {
    if (runnerWarmupPromise === warmupPromise) runnerWarmupPromise = null;
  };
  void warmupPromise.then(clearWarmup, clearWarmup);
  return warmupPromise;
};

const getRomWeaverRunnerMetadata = async () => {
  if (!isBrowserRuntime()) throw new Error("rom-weaver wasm runner is only available in browser runtimes");
  const lease = await getRunnerPool().acquire({ threads: runnerCreateThreads });
  try {
    return lease.runner.ready;
  } finally {
    lease.release();
  }
};

const publishRomWeaverWasmDiagnostic = (message: {
  context?: string;
  contextUrl?: string;
  reason?: string;
  threaded: boolean;
  url: string;
}) => {
  if (typeof BroadcastChannel !== "function") return;
  try {
    const channel = new BroadcastChannel("rom-weaver-runtime-diagnostics");
    channel.postMessage({
      id: `rom-weaver-runner:${message.url}`,
      kind: "wasm",
      name: getResourceName(message.url),
      ...message,
    });
    channel.close();
  } catch {
    // diagnostics are best-effort
  }
};

const getResourceName = (urlLike: string) => {
  try {
    const url = new URL(urlLike, globalThis.location?.href || "http://localhost/");
    return url.pathname.split("/").filter(Boolean).pop() || "rom-weaver-app.wasm";
  } catch {
    return urlLike.split("/").filter(Boolean).pop() || "rom-weaver-app.wasm";
  }
};

export {
  getRomWeaverFailureMessage,
  getRomWeaverRunnerMetadata,
  noteRomWeaverIoBatch,
  preloadRomWeaverSavePart,
  recycleWarmRomWeaverRunner,
  resetRomWeaverRunner,
  resolveMaxConcurrentRunners,
  runRomWeaverJson,
  setInputSelectionHandler,
  warmupRomWeaverRunner,
  withRomWeaverFailure,
};
